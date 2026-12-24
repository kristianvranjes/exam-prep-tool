import os
from uuid import uuid4

import pytest
from community_helpers import review_question
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_materials import clients as clients
from test_quiz_import import document

from app.database import SessionLocal
from app.main import app
from app.models.question import Question, QuestionOption, QuestionVersion

pytestmark = pytest.mark.skipif(os.getenv("RUN_DB_TESTS") != "1", reason="Requires PostgreSQL")


def test_import_review(clients):
    owner, member, stranger, course = clients
    path = f"/courses/{course}/questions/import"
    with TestClient(app) as anonymous:
        assert anonymous.post(path, json=document()).status_code == 401
    assert stranger.post(path, json=document()).status_code == 404
    assert owner.post(f"/courses/{uuid4()}/questions/import", json=document()).status_code == 404
    result = owner.post(path, json=document())
    assert result.status_code == 201, result.text
    rows = result.json()
    assert len(rows) == 3
    assert member.get(f"/courses/{course}/questions").json() == []
    for row in rows:
        assert row["status"] == "DRAFT" and row["source"] == "USER"
        q = f"/questions/{row['id']}"
        assert review_question(owner, q + "/approve").status_code == 409
        assert member.post(q + "/submit").status_code in (403, 404)
        assert owner.patch(q, json={"stem": row["stem"] + " Edited"}).status_code == 200
        assert owner.post(q + "/submit").status_code == 200
        assert review_question(owner, q + "/reject", json={"reason": "Recheck"}).status_code == 200
        assert (
            owner.patch(q, json={"explanation": "Checked original material"}).json()["status"]
            == "DRAFT"
        )
        assert owner.post(q + "/submit").status_code == 200
        assert review_question(owner, q + "/approve").json()["status"] == "APPROVED"
        public = member.get(q).json()
        assert "reference_answer" not in public and "explanation" not in public
        assert owner.get(q + "/versions").json()[0]["reason"] == "CREATED"


def counts():
    with SessionLocal() as db:
        return tuple(
            db.scalar(select(func.count()).select_from(model))
            for model in (Question, QuestionOption, QuestionVersion)
        )


def test_invalid_and_conflicting_import_is_atomic(clients):
    owner, _, _, course = clients
    path = f"/courses/{course}/questions/import"
    invalid = document()
    invalid["questions"][-1]["status"] = "APPROVED"
    assert owner.post(path, json=invalid).status_code == 422
    assert counts() == (0, 0, 0)
    assert owner.post(path, json=document()).status_code == 201
    before = counts()
    conflict = document()
    conflict["questions"][0]["stem"] = "New question written before the conflict"
    assert owner.post(path, json=conflict).status_code == 409
    assert counts() == before


def test_a_student_cannot_flood_the_review_queue(clients):
    owner, member, _, course = clients
    path = f"/courses/{course}/questions/import"

    def file(name, count):
        questions = [
            {"type": "TRUE_FALSE", "stem": f"{name} {i}", "correct_answer": True}
            for i in range(count)
        ]
        return {"version": "quiz-import-v2", "questions": questions}

    def send(client, name, count, **params):
        return client.post(path, json=file(name, count), params=params)

    assert send(member, "waiting", 51, import_as="PENDING_REVIEW").status_code == 409
    assert counts()[0] == 0
    assert send(member, "waiting", 50, import_as="PENDING_REVIEW").status_code == 201
    draft = send(member, "draft", 1).json()[0]["id"]
    assert member.post(f"/questions/{draft}/submit").status_code == 409
    bulk = {"question_ids": [draft], "action": "submit"}
    assert member.post(f"/courses/{course}/questions/transition", json=bulk).status_code == 409
    assert send(member, "drafts", 450).status_code == 409
    assert send(member, "drafts", 449).status_code == 201
    one = {"type": "TRUE_FALSE", "stem": "One more", "correct_answer": True}
    assert member.post(f"/courses/{course}/questions", json=one).status_code == 409
    # The course owner prepares whole exams and has no such limit.
    assert send(owner, "owner", 51, import_as="PENDING_REVIEW").status_code == 201
