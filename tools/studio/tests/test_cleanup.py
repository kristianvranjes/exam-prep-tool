from studio.cleanup import (
    Vocabulary,
    restore_diacritics,
    strip_answer,
    unknown_terms,
)

SLIDES = [
    "Leksički analizator čita znakove i gradi tokene. Leksički analizator je prvi korak.",
    "Sintaksna analiza koristi gramatiku. Što je gramatika? Gramatika opisuje jezik.",
    "Što radi parser? Parser gradi stablo izvođenja. Što je token?",
]


def test_an_answer_after_the_question_leaves_the_stem_and_becomes_the_key() -> None:
    assert strip_answer("Parser gradi stablo izvođenja? Točno", "true_false") == (
        "Parser gradi stablo izvođenja?",
        "Točno",
    )
    assert strip_answer("Parser gradi stablo.\n(netočno)", "true_false") == (
        "Parser gradi stablo.",
        "netočno",
    )
    assert strip_answer("Pitanje o tokenu? Tocno.", "choice") == ("Pitanje o tokenu?", "Tocno")
    assert strip_answer("Što je token? Točan odgovor: c", "choice") == (
        "Što je token?",
        "Točan odgovor: c",
    )


def test_a_stem_that_only_ends_in_such_a_word_is_left_alone() -> None:
    stem = "Zaokružite tvrdnju koja vrijedi za izraz koji je točno"
    assert strip_answer(stem, "true_false") == (stem, None)
    # One letter or "da/ne" is an answer only on a question that is true or false.
    assert strip_answer("Koji je odgovor? Ne", "choice") == ("Koji je odgovor? Ne", None)
    assert strip_answer("Parser je dio prevoditelja? Da", "true_false")[1] == "Da"
    # A bare answer is not a stem.
    assert strip_answer("Točno", "true_false") == ("Točno", None)


def test_words_get_the_diacritics_the_slides_write_them_with() -> None:
    vocabulary = Vocabulary.build(SLIDES)
    assert (
        restore_diacritics("Sto radi leksicki analizator?", vocabulary)
        == "Što radi leksički analizator?"
    )
    assert restore_diacritics("Leksicki Analizator", vocabulary) == "Leksički Analizator"
    # Code and words the slides do not know stay as they are.
    assert restore_diacritics("Xyzzy `leksicki` ostaje", vocabulary) == "Xyzzy `leksicki` ostaje"
    assert (
        restore_diacritics("```\nleksicki\n``` leksicki", vocabulary)
        == "```\nleksicki\n``` leksički"
    )


def test_a_word_the_slides_write_both_ways_is_not_guessed() -> None:
    vocabulary = Vocabulary.build(["sto sto sto stoji", "što što"])
    assert restore_diacritics("sto", vocabulary) == "sto"


def test_words_the_slides_never_use_are_reported() -> None:
    vocabulary = Vocabulary.build(SLIDES)
    # Inflected forms of known words and short words are fine; an invented term is not.
    assert unknown_terms("Sto je gramatici i tokena?", vocabulary) == []
    assert unknown_terms("Sto radi kvantni prevoditelj i bufferizacija?", vocabulary) == [
        "kvantni",
        "prevoditelj",
        "bufferizacija",
    ]
    assert unknown_terms("``` bufferizacija ``` token", vocabulary) == []
