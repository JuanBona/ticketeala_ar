"""Posiciones en el texto del OCR: etiquetas sin tildes y líneas alrededor de un valor (D50)."""

from verifier.extraction.text_layout import TextLines, TextSpan, fold

THREE_LINES = "COMERCIO INVENTADO\nCUIT: 30-71234567-1\nIngresos Brutos: 901-123456-7"


def test_fold_removes_accents_and_capitals() -> None:
    assert fold("Fecha de Emisión") == "fecha de emision"


def test_fold_turns_enie_into_n() -> None:
    assert fold("SEÑOR") == "senor"


def test_line_of_counts_lines_from_zero() -> None:
    lines = TextLines(THREE_LINES)

    assert lines.line_of(THREE_LINES.index("30-")) == 1


def test_line_of_the_first_character_is_zero() -> None:
    assert TextLines(THREE_LINES).line_of(0) == 0


def test_line_text_has_no_newline() -> None:
    assert TextLines(THREE_LINES).line_text(1) == "CUIT: 30-71234567-1"


def test_last_line_text_reaches_the_end() -> None:
    assert TextLines(THREE_LINES).line_text(2) == "Ingresos Brutos: 901-123456-7"


def test_prefix_is_what_comes_before_the_value_in_its_line() -> None:
    lines = TextLines(THREE_LINES)

    assert lines.prefix(THREE_LINES.index("30-")) == "CUIT: "


def test_around_includes_the_lines_before_and_after_folded() -> None:
    lines = TextLines(THREE_LINES)
    start = THREE_LINES.index("30-")

    around = lines.around(TextSpan(start, start + len("30-71234567-1")), 1)

    assert around == "comercio inventado\ncuit: 30-71234567-1\ningresos brutos: 901-123456-7"


def test_around_stops_at_the_edges_of_the_text() -> None:
    lines = TextLines(THREE_LINES)

    around = lines.around(TextSpan(0, len("COMERCIO INVENTADO")), 5)

    assert around == fold(THREE_LINES)


def test_text_without_newlines_is_one_line() -> None:
    assert TextLines("CUIT: 30-71234567-1").count == 1
