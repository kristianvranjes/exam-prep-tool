import os
import random
from datetime import UTC, datetime, timedelta

import pytest
from test_exam_scopes_database import draft, unit
from test_materials import clients as clients
from test_practice_modes_database import add_progress, start, started, stems

pytestmark = pytest.mark.skipif(os.getenv("RUN_DB_TESTS") != "1", reason="Requires PostgreSQL")


def seeded(monkeypatch, seed):
    monkeypatch.setattr("app.services.quiz_selection.new_rng", lambda: random.Random(seed))


def test_recommended_practice_prefers_new_questions_over_review(clients, monkeypatch):
    owner, member, _, course = clients
    topic = unit(owner, course, "Topic")
    ids = {stem: draft(member, course, stem, [topic]) for stem in [f"Q{i}?" for i in range(1, 10)]}
    yesterday = datetime.now(UTC) - timedelta(days=1)
    for stem in [f"Q{i}?" for i in range(1, 7)]:
        add_progress(member, ids[stem], yesterday)
    seeded(monkeypatch, 3)

    # Six of nine are due; three have never been shown. A third of 6 may be review, the new
    # ones all come, and the remaining place goes back to review.
    session = stems(started(member, course, 6, "ADAPTIVE"))
    assert {"Q7?", "Q8?", "Q9?"} <= set(session)
    assert len([stem for stem in session if stem not in {"Q7?", "Q8?", "Q9?"}]) == 3
    # Without enough new questions only the review share is guaranteed, never all of it.
    again = stems(started(member, course, 3, "ADAPTIVE"))
    assert len(again) == 3 and set(again).isdisjoint(session)


def test_course_practice_is_a_random_draw(clients, monkeypatch):
    owner, member, _, course = clients
    topic = unit(owner, course, "Topic")
    everything = {draft(member, course, f"Q{i}?", [topic]) for i in range(1, 13)}
    drawn = set()
    for seed in range(8):
        seeded(monkeypatch, seed)
        session = started(member, course, 4, "STANDARD")
        ids = [question["source_question_id"] for question in session["questions"]]
        assert len(set(ids)) == 4 and set(ids) <= everything
        drawn.add(tuple(ids))
    # The oldest four are no longer always the answer.
    assert len(drawn) > 1


def test_several_units_are_mixed_but_each_is_represented_evenly(clients, monkeypatch):
    owner, member, _, course = clients
    units = {name: unit(owner, course, name) for name in ["U1", "U2", "U3", "U4"]}
    for name, unit_id in units.items():
        for index in range(1, 4):
            draft(member, course, f"{name}-{index}?", [unit_id])
    seeded(monkeypatch, 5)

    session = stems(started(member, course, 8, "STANDARD", unit_ids=list(units.values())))
    labels = [stem.split("-")[0] for stem in session]
    assert {name: labels.count(name) for name in units} == {name: 2 for name in units}
    # Not unit after unit: the session is shuffled.
    assert labels != sorted(labels)


def test_a_session_may_be_longer_than_twenty_questions(clients):
    owner, member, _, course = clients
    topic = unit(owner, course, "Topic")
    for index in range(1, 26):
        draft(member, course, f"Q{index}?", [topic])
    assert len(stems(started(member, course, 25, "STANDARD"))) == 25
    refused = start(member, course, 26, "STANDARD")
    assert refused.status_code == 409


def choice_question(client, course, topic, kind):
    options = [{"text": f"Odgovor {n}", "is_correct": n == 1} for n in range(1, 6)]
    if kind == "MULTIPLE_SELECT":
        options[1]["is_correct"] = True
    body = {"type": kind, "stem": f"{kind}?", "unit_ids": [topic], "options": options}
    response = client.post(f"/courses/{course}/questions", json=body)
    assert response.status_code == 201, response.text


@pytest.mark.parametrize("kind", ["MULTIPLE_CHOICE", "MULTIPLE_SELECT"])
def test_answers_are_listed_in_a_random_order_that_a_reload_keeps(clients, monkeypatch, kind):
    owner, member, _, course = clients
    topic = unit(owner, course, "Topic")
    choice_question(member, course, topic, kind)
    original = [f"Odgovor {n}" for n in range(1, 6)]
    shown = set()
    for seed in range(6):
        monkeypatch.setattr(
            "app.services.quizzes.option_rng", lambda seed=seed: random.Random(seed)
        )
        response = member.post(
            f"/courses/{course}/attempts",
            json={"count": 1, "question_types": [kind], "selection_mode": "STANDARD"},
        )
        assert response.status_code == 201, response.text
        attempt = response.json()
        options = attempt["questions"][0]["options"]
        # Each answer keeps the position that answers and the key refer to; only the order moves.
        assert {option["position"]: option["text"] for option in options} == dict(
            enumerate(original)
        )
        shown.add(tuple(option["text"] for option in options))
        reloaded = member.get(f"/courses/{course}/attempts/{attempt['id']}").json()
        assert reloaded["questions"][0]["options"] == options
    assert len(shown) > 1
