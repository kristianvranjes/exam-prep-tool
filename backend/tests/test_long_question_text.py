import os

import pytest
from alembic.config import Config
from pydantic import TypeAdapter, ValidationError
from sqlalchemy import text
from test_materials import clients as clients

from alembic import command
from app.database import engine
from app.schemas.question import Option, OptionText, Pair, Stem

db_only = pytest.mark.skipif(os.getenv("RUN_DB_TESTS") != "1", reason="Requires PostgreSQL")

NL = chr(10)
TABLE = (
    "Zadana je tablica:"
    + NL * 2
    + "| A | B | F |"
    + NL
    + "|---|---|---|"
    + NL
    + "| 0 | 0 | 1 |"
    + NL
    + "| 0 | 1 | 0 |"
    + NL * 2
    + "Koliko je F za A = 0, B = 1?"
)


def long_stem(seed: int, length: int = 2000) -> str:
    """Text that is hard to compress and takes three bytes a character: it fills an index key."""
    return "".join(chr(0x2200 + (i * 7919 + seed) % 256) for i in range(length))


def test_a_stem_may_hold_a_table_or_code_but_an_option_stays_shorter() -> None:
    stem, option = TypeAdapter(Stem), TypeAdapter(OptionText)
    assert stem.validate_python("x" * 2000) == "x" * 2000
    with pytest.raises(ValidationError):
        stem.validate_python("x" * 2001)
    assert option.validate_python("y" * 1000) == "y" * 1000
    with pytest.raises(ValidationError):
        option.validate_python("y" * 1001)
    assert Option(text="y" * 1000, is_correct=True).text == "y" * 1000
    assert Pair(left="a" * 1000, right="b" * 1000).left == "a" * 1000
    with pytest.raises(ValidationError):
        Pair(left="a" * 1001, right="b")


def create(client, course, stem, topic=None):
    body = {
        "type": "TRUE_FALSE",
        "stem": stem,
        "correct_answer": True,
        "unit_ids": [topic] if topic else [],
    }
    return client.post(f"/courses/{course}/questions", json=body)


@db_only
def test_a_long_stem_is_stored_and_still_refused_as_a_duplicate(clients):
    _, member, _, course = clients
    assert create(member, course, TABLE).status_code == 201
    heavy = long_stem(1)
    first = create(member, course, heavy)
    assert first.status_code == 201, first.text
    assert first.json()["stem"] == heavy
    # The same long text again is the same question; text that differs only at the end is not.
    assert create(member, course, heavy).status_code == 409
    assert create(member, course, heavy[:-1] + "!").status_code == 201
    assert create(member, course, long_stem(1, 2001)).status_code == 422


@db_only
def test_0039_roundtrip_refuses_while_a_long_stem_exists(clients):
    _, member, _, course = clients
    assert create(member, course, long_stem(2, 500)).status_code == 201
    config = Config("alembic.ini")
    try:
        with pytest.raises(RuntimeError, match="longer than 400"):
            command.downgrade(config, "0038")
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM questions WHERE char_length(stem) > 400"))
        for _ in range(2):
            command.downgrade(config, "0038")
            with engine.connect() as conn:
                assert conn.scalar(text("SELECT version_num FROM alembic_version")) == "0038"
                indexes = dict(
                    conn.execute(
                        text(
                            "SELECT indexname, indexdef FROM pg_indexes "
                            "WHERE indexname LIKE 'uq_question_%stem'"
                        )
                    ).all()
                )
            assert all("md5" not in definition for definition in indexes.values())
            command.upgrade(config, "head")
    finally:
        command.upgrade(config, "head")
