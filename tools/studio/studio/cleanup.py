"""Deterministic clean-up of exam questions that students wrote down from memory.

Many past papers are not real papers: they are questions remembered after the exam, typed
without diacritics, sometimes with the answer ("Točno") left next to the question. A model
is asked to correct them, but it does so unevenly, so three rules do not depend on it:

* an answer written after a question is removed from the stem and becomes the key;
* a word the course's own slides write with diacritics gets them back;
* a word that appears nowhere on the slides is reported, so a reviewer sees terms the
  course does not have (a misremembered or invented term).

The slides are the only vocabulary: nothing here knows Croatian, so a word the slides never
use is left as it is and, if it is long, reported.
"""

import re
from collections import Counter
from dataclasses import dataclass, field

from studio.sources import fold

DIACRITICS = "čćšžđČĆŠŽĐ"
WORD = re.compile(r"[^\W\d_]+")
FENCE = re.compile(r"```.*?```|`[^`\n]*`", re.DOTALL)

# What a student writes after a question to say what the answer is. Preceded by the end of a
# sentence or a line break, so a stem that merely ends in "... je točno" is left alone.
_AFTER = r"(?:(?<=[?.!:;)\]\"”])|(?<=\n)|(?<=\s[-–—]))[ \t]*"
LONG_MARKER = re.compile(
    _AFTER + r"[(\[]?\s*(?:to[cč]no|neto[cč]no|to[cč]an|neto[cč]an|istina|istinito|la[zž]|la[zž]no"
    r"|true|false)(?:\s+odgovor)?\s*[)\]]?\s*[.!]?\s*\Z",
    re.IGNORECASE,
)
# One letter or "da/ne" says little by itself: only on a question that is true or false.
SHORT_MARKER = re.compile(_AFTER + r"[(\[]?\s*(?:da|ne|t|n)\s*[)\]]?\s*[.!]?\s*\Z", re.IGNORECASE)
# "Točan odgovor: c" after a choice question.
LETTER_MARKER = re.compile(
    _AFTER
    + r"[(\[]?\s*to[cč]an odgovor\s*[:\-]?\s*[a-h](?:\s*[,i]\s*[a-h])*\s*[)\]]?\s*[.!]?\s*\Z",
    re.IGNORECASE,
)


def strip_answer(stem: str, kind: str) -> tuple[str, str | None]:
    """The stem without a trailing answer, and that answer as written (None when there is none)."""
    patterns = [LETTER_MARKER, LONG_MARKER] + ([SHORT_MARKER] if kind == "true_false" else [])
    for pattern in patterns:
        match = pattern.search(stem)
        if match and stem[: match.start()].strip():
            return stem[: match.start()].rstrip(), match.group(0).strip(" \t()[]-–—.!:")
    return stem, None


def has_diacritic(word: str) -> bool:
    return any(c in DIACRITICS for c in word)


def outside_code(text: str) -> list[tuple[int, int]]:
    """The spans of `text` that are prose, not fenced or inline code."""
    spans, last = [], 0
    for match in FENCE.finditer(text):
        spans.append((last, match.start()))
        last = match.end()
    spans.append((last, len(text)))
    return spans


@dataclass
class Vocabulary:
    """The words of a course's slides: how often each is written, with and without diacritics."""

    forms: dict[str, Counter[str]] = field(default_factory=dict)  # folded -> written (lower case)
    prefixes: set[str] = field(default_factory=set)  # first five folded letters of long words

    @classmethod
    def build(cls, texts: list[str]) -> "Vocabulary":
        vocabulary = cls()
        for text in texts:
            for word in WORD.findall(text):
                if len(word) < 3:
                    continue
                key = fold(word)
                vocabulary.forms.setdefault(key, Counter())[word.lower()] += 1
                if len(key) >= 5:
                    vocabulary.prefixes.add(key[:5])
        return vocabulary

    def written(self, word: str) -> str | None:
        """The form the slides prefer when `word` is written without diacritics, else None."""
        forms = self.forms.get(fold(word))
        if not forms:
            return None
        best, count = forms.most_common(1)[0]
        if not has_diacritic(best):
            return None
        plain = forms.get(word.lower(), 0)
        # Seen at least twice, and clearly more often than the plain spelling (which may be absent).
        return best if count >= 2 and count >= 5 * plain else None

    def knows(self, word: str) -> bool:
        key = fold(word)
        return key in self.forms or key[:5] in self.prefixes


def _case(original: str, replacement: str) -> str:
    if original.isupper() and len(original) > 1:
        return replacement.upper()
    if original[:1].isupper():
        return replacement[:1].upper() + replacement[1:]
    return replacement


def restore_diacritics(text: str, vocabulary: Vocabulary) -> str:
    """Give words back the diacritics the course's slides write them with."""

    def fix(match: re.Match[str]) -> str:
        word = match.group(0)
        if len(word) < 3 or has_diacritic(word):
            return word
        better = vocabulary.written(word)
        return _case(word, better) if better else word

    parts, last = [], 0
    for start, end in outside_code(text):
        parts.append(text[last:start])
        parts.append(WORD.sub(fix, text[start:end]))
        last = end
    parts.append(text[last:])
    return "".join(parts)


def unknown_terms(text: str, vocabulary: Vocabulary, limit: int = 8) -> list[str]:
    """Long words of `text` that the slides never use, in order of appearance."""
    found: list[str] = []
    for start, end in outside_code(text):
        for word in WORD.findall(text[start:end]):
            if len(word) >= 6 and not vocabulary.knows(word) and word.lower() not in found:
                found.append(word.lower())
    return found[:limit]
