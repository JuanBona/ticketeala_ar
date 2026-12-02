"""Confianza de un campo: la menor de las palabras de Vision que forman su valor (D50)."""

from verifier.extraction.text_layout import TextSpan
from verifier.extraction.word_confidence import locate_words, span_confidence
from verifier.ocr.base import OcrText, OcrWord


def ocr_text(full_text: str, words: list[tuple[str, float]]) -> OcrText:
    return OcrText(
        full_text=full_text,
        words=tuple(OcrWord(text=text, confidence=confidence) for text, confidence in words),
        orientation=None,
    )


def test_field_confidence_is_the_lowest_of_its_words() -> None:
    text = ocr_text("CUIT: 30-71234567-1", [("CUIT", 0.99), (":", 0.98), ("30-71234567-1", 0.8)])
    value_start = text.full_text.index("30")

    confidence = span_confidence(locate_words(text), TextSpan(value_start, len(text.full_text)))

    assert confidence == 0.8


def test_value_split_in_several_words_takes_the_lowest() -> None:
    text = ocr_text("CAE 12345678 901234", [("CAE", 0.99), ("12345678", 0.9), ("901234", 0.6)])
    value_start = text.full_text.index("1")

    confidence = span_confidence(locate_words(text), TextSpan(value_start, len(text.full_text)))

    assert confidence == 0.6


def test_label_words_do_not_count() -> None:
    text = ocr_text("Fecha: 09/04/2026", [("Fecha", 0.2), (":", 0.3), ("09/04/2026", 0.95)])
    value_start = text.full_text.index("09")

    confidence = span_confidence(locate_words(text), TextSpan(value_start, len(text.full_text)))

    assert confidence == 0.95


def test_repeated_word_is_located_in_reading_order() -> None:
    text = ocr_text("0003 0003", [("0003", 0.5), ("0003", 0.9)])

    confidence = span_confidence(locate_words(text), TextSpan(5, 9))

    assert confidence == 0.9


def test_response_without_words_gives_no_confidence() -> None:
    text = ocr_text("CUIT: 30-71234567-1", [])

    confidence = span_confidence(locate_words(text), TextSpan(6, 19))

    assert confidence is None
