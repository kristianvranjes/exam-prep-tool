import pytest
from pydantic import ValidationError

from app.schemas.question import content_adapter


def content(kind: str, *texts: str) -> dict[str, object]:
    if kind == "MATCH":
        pairs = [{"left": text, "right": f"r{i}"} for i, text in enumerate(texts)]
        return {"type": kind, "stem": "Spojite.", "pairs": pairs}
    options = [{"text": text, "is_correct": i == 0} for i, text in enumerate(texts)]
    return {"type": kind, "stem": "Koji zapis?", "options": options}


@pytest.mark.parametrize("kind", ["MULTIPLE_CHOICE", "MULTIPLE_SELECT", "MATCH"])
def test_letter_case_makes_answers_different_but_spaces_do_not(kind: str) -> None:
    content_adapter.validate_python(content(kind, "`%Lf`", "`%lf`"))
    with pytest.raises(ValidationError, match="Duplicate"):
        content_adapter.validate_python(content(kind, "`%f  %d`", "`%f %d` "))
