import random

import pytest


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
