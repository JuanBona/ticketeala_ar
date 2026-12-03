"""Tipo de comprobante: letra y código de ARCA sin ceros a la izquierda (D32, D50)."""

from verifier.extraction.receipt_type import extract_receipt_type


def letter_and_code(full_text: str) -> tuple[str | None, str | None]:
    reading = extract_receipt_type(full_text)
    letter = None if reading.letter is None else reading.letter.value
    code = None if reading.code is None else reading.code.value
    return letter, code


def test_printed_code_loses_leading_zeros() -> None:
    assert letter_and_code("Factura C\nCodigo: 011") == ("C", "11")


def test_code_in_parentheses_is_read() -> None:
    assert letter_and_code("FACTURA B\nORIGINAL (Cod. 006)") == ("B", "6")


def test_short_code_is_read() -> None:
    assert letter_and_code("FACTURA\nB\nCODIGO 06") == ("B", "6")


def test_item_code_with_more_digits_is_not_the_receipt_code() -> None:
    assert letter_and_code("FACTURA A\nCód. 105861 IVA: 21.00 %") == ("A", "1")


def test_code_label_without_digits_on_its_line_is_ignored() -> None:
    assert letter_and_code("Factura A\nCodigo\nCAF-010") == ("A", "1")


def test_code_is_derived_from_the_letter_when_not_printed() -> None:
    assert letter_and_code("FACTURA B") == ("B", "6")


def test_ticket_invoice_code_is_derived() -> None:
    assert letter_and_code("TIQUE FACTURA B") == ("B", "82")


def test_credit_note_code_is_derived() -> None:
    assert letter_and_code("NOTA DE CREDITO A") == ("A", "3")


def test_letter_on_its_own_line_is_read() -> None:
    assert letter_and_code("FACTURA\n09/04/2026\nC") == ("C", "11")


def test_printed_code_wins_over_the_letter() -> None:
    assert letter_and_code("FACTURA A\nCodigo: 006") == ("A", "6")


def test_letter_is_derived_from_the_printed_code() -> None:
    assert letter_and_code("Factura\nComprobante\nCodigo: 006") == ("B", "6")


def test_text_without_type_gives_nothing() -> None:
    assert letter_and_code("COMERCIO INVENTADO") == (None, None)
