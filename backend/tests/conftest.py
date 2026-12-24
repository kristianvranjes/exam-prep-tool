import random
from uuid import UUID

import pytest
from community_helpers import create_course
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.database import SessionLocal, engine
from app.main import app
from app.models import CourseMembership


class InOrder(random.Random):
    """A source of chance that never reorders, so tests that pin an order do not depend on luck.

    Selection takes questions from its candidates in creation order and lists them as chosen.
    Tests of the randomness itself replace `new_rng` with a seeded `random.Random`.
    """

    def shuffle(self, x) -> None:  # type: ignore[override]
        return None


@pytest.fixture(autouse=True)
def selection_in_order(monkeypatch):
    monkeypatch.setattr("app.services.quiz_selection.new_rng", InOrder)
    monkeypatch.setattr("app.services.quizzes.option_rng", InOrder)


@pytest.fixture
def clients():
    """A course owner, a member, a person without the course, and the course ID."""
    with engine.begin() as connection:
        connection.execute(text("TRUNCATE course_memberships, courses, users CASCADE"))
    with TestClient(app) as owner, TestClient(app) as member, TestClient(app) as stranger:
        for client, name in ((owner, "owner"), (member, "member"), (stranger, "stranger")):
            response = client.post(
                "/auth/register",
                json={
                    "email": f"{name}@example.com",
                    "password": "correct horse",
                    "display_name": name,
                },
            )
            assert response.status_code == 201
        course_id = create_course(
            owner,
            json={"name": "Materials", "faculty_id": owner.get("/faculties").json()[0]["id"]},
        ).json()["id"]
        member_id = member.get("/auth/me").json()["id"]
        with SessionLocal() as db:
            db.add(
                CourseMembership(course_id=UUID(course_id), user_id=UUID(member_id), role="MEMBER")
            )
            db.commit()
        yield owner, member, stranger, course_id
