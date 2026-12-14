import json
import os
from types import SimpleNamespace
from uuid import UUID

import pytest
from community_helpers import provision, review_question
from sqlalchemy import func, select
from test_manual_questions_database import body
from test_materials import clients as clients

from app.database import SessionLocal
from app.models.question import Question, QuestionOption, QuestionVersion

pytestmark = pytest.mark.skipif(os.getenv("RUN_DB_TESTS") != "1", reason="Requires PostgreSQL")


@pytest.fixture
def questions(clients):
    owner, member, outsider, course = clients
    return SimpleNamespace(
        owner=owner,
        member=member,
        outsider=outsider,
        course=course,
        bank=f"/courses/{course}/questions",
    )


def created(d):
    """One draft of each classic type, by the course owner."""
    for type_ in ("MULTIPLE_CHOICE", "TRUE_FALSE", "SHORT_ANSWER"):
        response = d.owner.post(d.bank, json=body(type_))
        assert response.status_code == 201, response.text
    return d.owner.get(d.bank).json()


def test_full_lifecycle_versions_and_member_redaction(questions):
    d = questions
    rows = created(d)
    for row in rows:
        path = f"/questions/{row['id']}"
        assert review_question(d.owner, path + "/approve").status_code == 409
        assert (
            review_question(d.owner, path + "/reject", json={"reason": "not yet"}).status_code
            == 409
        )
        assert d.owner.post(path + "/submit").json()["status"] == "PENDING_REVIEW"
        assert d.member.get(path).status_code == 404
        assert d.owner.patch(path, json={"stem": "no"}).status_code == 409
        assert review_question(d.owner, path + "/reject", json={"reason": " "}).status_code == 422
        rejected = review_question(
            d.owner, path + "/reject", json={"reason": "Needs precision"}
        ).json()
        assert rejected["reviewed_at"] and rejected["rejection_reason"]
        assert d.member.get(path).status_code == 404
        assert review_question(d.owner, path + "/approve").status_code == 409
        edited = d.owner.patch(path, json={"stem": row["stem"] + " Revised"}).json()
        assert edited["status"] == "DRAFT" and edited["reviewed_at"] is None
        assert edited["rejection_reason"] is None and edited["reviewed_by_user_id"] is None
        d.owner.post(path + "/submit")
        approved = review_question(d.owner, path + "/approve").json()
        assert approved["status"] == "APPROVED" and approved["reviewed_at"]
        public = d.member.get(path)
        assert public.status_code == 200
        for key in [
            "is_correct",
            "correct_boolean",
            "reference_answer",
            "explanation",
            "reviewed_at",
            "rejection_reason",
        ]:
            assert key not in public.text
        assert d.member.get(path + "/versions").status_code == 403
        assert d.member.patch(path, json={"stem": "no"}).status_code == 403
        for action in ["submit", "approve", "archive"]:
            assert d.member.post(path + "/" + action).status_code == 403
        assert d.member.post(path + "/reject", json={"reason": "no"}).status_code == 403
        assert d.owner.patch(path, json={"stem": "no"}).status_code == 409
        assert review_question(d.owner, path + "/archive").json()["status"] == "ARCHIVED"
        assert d.member.get(path).status_code == 404
        for action in ["submit", "approve", "archive"]:
            response = (
                d.owner.post(path + "/submit")
                if action == "submit"
                else review_question(d.owner, path + "/" + action)
            )
            assert response.status_code == 409
        assert d.owner.patch(path, json={"stem": "no"}).status_code == 409
        versions = d.owner.get(path + "/versions").json()
        assert [v["version_number"] for v in versions] == list(range(1, 8))
        assert [v["reason"] for v in versions] == [
            "CREATED",
            "SUBMITTED",
            "REJECTED",
            "EDITED",
            "SUBMITTED",
            "APPROVED",
            "ARCHIVED",
        ]
        assert versions[0]["snapshot"] == row
    assert d.member.get(d.bank).json() == []
    assert len(d.owner.get(d.bank + "?status=ARCHIVED&limit=2").json()) == 2


def test_transition_rollback(questions, monkeypatch):
    from app.services.questions import service

    d = questions
    row = created(d)[0]

    def fail_version(*args):
        raise RuntimeError("secret")

    monkeypatch.setattr(service, "add_version", fail_version)
    assert d.owner.post(f"/questions/{row['id']}/submit").status_code == 503
    assert d.owner.get(f"/questions/{row['id']}").json() == row
    assert len(d.owner.get(f"/questions/{row['id']}/versions").json()) == 1


@pytest.mark.parametrize("status", ["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED", "ARCHIVED"])
def test_complete_transition_matrix(questions, status):
    d = questions
    row = created(d)[0]
    path = f"/questions/{row['id']}"
    allowed = {
        ("DRAFT", "submit"),
        ("PENDING_REVIEW", "approve"),
        ("PENDING_REVIEW", "reject"),
        ("APPROVED", "archive"),
    }
    for action in ["submit", "approve", "reject", "archive", "edit"]:
        with SessionLocal() as db:
            db.get(Question, UUID(row["id"])).status = status
            db.commit()
        assert d.member.get(path).status_code == (200 if status == "APPROVED" else 404)
        assert d.member.get(path + "/versions").status_code == (
            403 if status == "APPROVED" else 404
        )
        assert d.outsider.get(path).status_code == 404
        assert d.outsider.get(path + "/versions").status_code == 404
        assert len(d.owner.get(d.bank + f"?status={status}").json()) >= 1
        if action == "edit":
            result = d.owner.patch(path, json={"stem": row["stem"]})
            valid = status in ("DRAFT", "REJECTED")
        else:
            result = (
                d.owner.post(path + "/submit")
                if action == "submit"
                else review_question(d.owner, path + "/" + action, json={"reason": "Needs rework"})
            )
            valid = (status, action) in allowed
        assert result.status_code == (200 if valid else 409), result.text


def test_concurrent_review_reloads_stale_question(questions):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event

    from sqlalchemy import event

    from app.database import engine
    from app.models import User
    from app.services.questions.service import transition

    d = questions
    row = created(d)[0]
    path = f"/questions/{row['id']}"
    d.owner.post(path + "/submit")
    faculty = d.owner.get(f"/courses/{d.course}").json()["faculty_id"]
    provision(d.outsider, faculty)
    reviewer_id = UUID(d.outsider.get("/auth/me").json()["id"])
    waiting = Event()

    def reached_lock(conn, cursor, statement, parameters, context, executemany):
        if "FOR UPDATE" in statement:
            waiting.set()

    with ThreadPoolExecutor(max_workers=1) as pool, SessionLocal() as db:
        db.scalar(select(Question).where(Question.id == UUID(row["id"])).with_for_update())
        user = db.get(User, reviewer_id)
        event.listen(engine, "before_cursor_execute", reached_lock)
        future = pool.submit(d.outsider.post, path + "/reject", json={"reason": "Concurrent"})
        try:
            assert waiting.wait(10)
            # The other transaction has already loaded PENDING_REVIEW and is blocked.
            assert transition(db, user, UUID(row["id"]), "approve").status == "APPROVED"
            assert future.result(timeout=15).status_code == 409
        finally:
            db.rollback()
            event.remove(engine, "before_cursor_execute", reached_lock)
    versions = d.owner.get(path + "/versions").json()
    assert [v["reason"] for v in versions] == ["CREATED", "SUBMITTED", "APPROVED"]
    assert d.owner.get(path).json()["status"] == "APPROVED"


def test_edits_validate_whole_content(questions):
    d = questions
    rows = created(d)
    row = next(r for r in rows if r["type"] == "MULTIPLE_CHOICE")
    path = f"/questions/{row['id']}"
    for patch in [
        {"options": [{"text": "only", "is_correct": True}]},
        {"correct_answer": True},
        {"status": "APPROVED"},
        {"stem": None},
    ]:
        assert d.owner.patch(path, json=patch).status_code == 422
        assert d.owner.get(path).json() == row
    other = next(r for r in rows if r["id"] != row["id"])
    assert (
        d.owner.patch(path, json={"stem": "  " + other["stem"].upper() + "  "}).status_code == 409
    )
    patch = {
        "options": [{"text": "First", "is_correct": False}, {"text": "Second", "is_correct": True}],
        "difficulty": 5,
        "explanation": "Reviewed explanation",
    }
    edited = d.owner.patch(path, json=patch).json()
    assert edited["options"][1]["is_correct"] and edited["difficulty"] == 5
    for item in rows:
        p = f"/questions/{item['id']}"
        d.owner.post(p + "/submit")
        review_question(d.owner, p + "/approve")
    assert d.member.get(d.bank + "?status=DRAFT&limit=2").json() == []
    public = d.member.get(d.bank + "?status=APPROVED&limit=2").json()
    assert len(public) == 2 and all(q["status"] == "APPROVED" for q in public)
    assert "is_correct" not in json.dumps(public)
    assert d.member.get(d.bank + "?limit=2&offset=2").json()[0]["id"] not in {
        q["id"] for q in public
    }
    for item in rows:
        review_question(d.owner, f"/questions/{item['id']}/archive")
    # Archived questions free their text for new ones.
    assert len(created(d)) == 6


def test_database_constraints_and_cascades(questions):
    from sqlalchemy import delete, insert, update
    from sqlalchemy.exc import IntegrityError

    d = questions
    rows = created(d)
    row = next(r for r in rows if r["type"] == "MULTIPLE_CHOICE")
    qid, user = UUID(row["id"]), UUID(row["created_by_user_id"])
    invalid = [
        update(Question).where(Question.id == qid).values(type="ESSAY"),
        update(Question).where(Question.id == qid).values(status="INVALID"),
        update(Question).where(Question.id == qid).values(source="UNKNOWN"),
        update(Question).where(Question.id == qid).values(difficulty=6),
        update(Question).where(Question.id == qid).values(correct_boolean=True),
        update(Question)
        .where(Question.id == qid)
        .values(type="SHORT_ANSWER", reference_answer=" "),
        update(Question).where(Question.id == qid).values(type="TRUE_FALSE"),
        insert(QuestionOption).values(question_id=qid, position=-1, text="a", is_correct=False),
        insert(QuestionOption).values(question_id=qid, position=0, text="a", is_correct=False),
        insert(QuestionVersion).values(
            question_id=qid,
            version_number=1,
            snapshot={},
            changed_by_user_id=user,
            reason="CREATED",
        ),
        insert(QuestionVersion).values(
            question_id=qid,
            version_number=0,
            snapshot={},
            changed_by_user_id=user,
            reason="CREATED",
        ),
        insert(QuestionVersion).values(
            question_id=qid,
            version_number=2,
            snapshot={},
            changed_by_user_id=user,
            reason="UNKNOWN",
        ),
    ]
    for statement in invalid:
        with SessionLocal() as db, pytest.raises(IntegrityError):
            db.execute(statement)
            db.commit()
    with SessionLocal() as db:
        db.execute(delete(Question).where(Question.id == qid))
        db.commit()
        for model in [QuestionOption, QuestionVersion]:
            assert (
                db.scalar(select(func.count()).select_from(model).where(model.question_id == qid))
                == 0
            )


def test_database_concurrent_duplicate_guard(questions):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event

    from sqlalchemy import event
    from sqlalchemy.exc import IntegrityError

    from app.database import engine

    d = questions
    row = created(d)[0]
    values = dict(
        course_id=UUID(d.course),
        created_by_user_id=UUID(row["created_by_user_id"]),
        type="TRUE_FALSE",
        correct_boolean=True,
        source="USER",
        status="DRAFT",
        stem="Concurrent stem",
        normalized_stem="concurrent stem",
    )
    waiting = Event()

    def insert_waiting(conn, cursor, statement, parameters, context, executemany):
        if statement.startswith("INSERT INTO questions"):
            waiting.set()

    def insert_duplicate():
        with SessionLocal() as db:
            db.add(Question(**values))
            with pytest.raises(IntegrityError):
                db.commit()

    with SessionLocal() as first, ThreadPoolExecutor(max_workers=1) as pool:
        first.add(Question(**values))
        first.flush()
        event.listen(engine, "before_cursor_execute", insert_waiting)
        future = pool.submit(insert_duplicate)
        try:
            assert waiting.wait(10)
            first.commit()
            future.result(timeout=15)
        finally:
            first.rollback()
            event.remove(engine, "before_cursor_execute", insert_waiting)
    with SessionLocal() as db:
        assert (
            db.scalar(
                select(func.count())
                .select_from(Question)
                .where(Question.normalized_stem == "concurrent stem")
            )
            == 1
        )
