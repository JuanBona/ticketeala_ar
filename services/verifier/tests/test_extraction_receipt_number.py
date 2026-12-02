"""Punto de venta y número del comprobante, sin ceros a la izquierda (12.5). Valores inventados."""

from verifier.extraction.receipt_number import extract_receipt_number


def point_of_sale_and_number(full_text: str) -> tuple[str | None, str | None]:
    reading = extract_receipt_number(full_text)
    point_of_sale = None if reading.point_of_sale is None else reading.point_of_sale.value
    number = None if reading.number is None else reading.number.value
    return point_of_sale, number


def test_joined_point_of_sale_and_number_lose_leading_zeros() -> None:
    assert point_of_sale_and_number("0012-00003456") == ("12", "3456")


def test_five_digit_point_of_sale_after_a_label_is_read() -> None:
    assert point_of_sale_and_number("Nro. T.: 01234-00005678") == ("1234", "5678")


def test_point_of_sale_and_number_on_the_same_line_with_labels() -> None:
    text = "Punto de Venta: 0003 Comp. Nro: 00001234"

    assert point_of_sale_and_number(text) == ("3", "1234")


def test_number_on_the_line_below_the_point_of_sale() -> None:
    text = "Punto de venta AFIP: 00321\n6: 00004321"

    assert point_of_sale_and_number(text) == ("321", "4321")


def test_cuit_with_dashes_is_not_a_receipt_number() -> None:
    assert point_of_sale_and_number("CUIT: 30-71234567-1") == (None, None)


def test_number_far_below_the_point_of_sale_is_not_taken() -> None:
    text = "Punto de venta: 00321\nCOMERCIO\nTerminal 00004321"

    assert point_of_sale_and_number(text) == ("321", None)


def test_text_without_numbers_gives_nothing() -> None:
    assert point_of_sale_and_number("COMERCIO INVENTADO") == (None, None)
