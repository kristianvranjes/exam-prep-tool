import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from test_exam_scopes_database import unit
from test_favorites_database import add, approved
from test_materials import clients as clients
from test_practice_modes_database import answer_and_submit, started

from app.database import engine
from app.main import app

pytestmark = pytest.mark.skipif(os.getenv("RUN_DB_TESTS") != "1", reason="Requires PostgreSQL")

# Asked of the database, not of the models, so a table the code forgets still shows up here.
PERSONAL = text("""
    SELECT c.conrelid::regclass::text, a.attname
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass AND c.confdeltype = 'c'
""")


def personal_rows(user_id):
    with engine.connect() as conn:
        return {
            table: conn.scalar(
                text(f"SELECT count(*) FROM {table} WHERE {column} = :id"), {"id": user_id}
            )
            for table, column in conn.execute(PERSONAL)
        }


def test_deleting_an_account_removes_the_person_and_keeps_the_course(clients):
    owner, member, stranger, course = clients
    lists = unit(owner, course, "Liste")
    question = approved(owner, course, "Which list?", [lists])
    assert add(member, course, question).status_code == 200
    answer_and_submit(member, course, started(member, course, 1, "STANDARD"), correct=[])
    assert member.put("/users/me/preferences", json={"palette": "night"}).status_code == 200
    report = {"reason": "INCORRECT_ANSWER", "details": "Two lists fit."}
    assert member.post(f"/questions/{question}/reports", json=report).status_code == 201
    login = {"email": "member@example.com", "password": "correct horse"}
    member_id = member.get("/auth/me").json()["id"]
    owner_id = owner.get("/auth/me").json()["id"]
    stranger_id = stranger.get("/auth/me").json()["id"]
    assert sum(rows > 0 for rows in personal_rows(member_id).values()) >= 5

    with TestClient(app) as phone:
        assert phone.post("/auth/login", json=login).status_code == 200
        assert member.delete("/auth/me").status_code == 204
        assert member.get("/auth/me").status_code == 401
        assert phone.get("/auth/me").status_code == 401
        assert phone.post("/auth/login", json=login).status_code == 401
    assert set(personal_rows(member_id).values()) == {0}
    with engine.connect() as conn:
        left = conn.execute(text("SELECT * FROM users WHERE id = :id"), {"id": member_id}).one()
        assert conn.scalar(text("SELECT count(*) FROM question_reports")) == 1
    assert left.email == f"deleted-{member_id}@deleted.invalid"
    assert (left.display_name, left.password_hash, left.google_sub, left.is_active) == (
        "Izbrisani korisnik",
        "",
        None,
        False,
    )

    # The e-mail is free again, and starts empty.
    again = member.post("/auth/register", json=login | {"display_name": "Ana"})
    assert again.status_code == 201 and again.json()["id"] != member_id
    assert member.get("/courses").json() == []

    # The author goes; the course and its questions stay for the others.
    assert stranger.post(f"/courses/{course}/join").status_code == 200
    assert owner.delete("/auth/me").status_code == 204
    assert set(personal_rows(owner_id).values()) == {0}
    assert personal_rows(stranger_id)["course_memberships"] == 1
    started(stranger, course, 1, "STANDARD")
    shown = stranger.get(f"/courses/{course}/units").json()
    assert [row["author"]["display_name"] for row in shown] == ["Izbrisani korisnik"]


def test_deleting_needs_a_session():
    with TestClient(app) as client:
        assert client.delete("/auth/me").status_code == 401
