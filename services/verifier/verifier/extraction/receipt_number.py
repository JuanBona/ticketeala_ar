"""Punto de venta y número del comprobante, sin ceros a la izquierda (12.5, clave fiscal de S07)."""

import re
from dataclasses import dataclass

from verifier.extraction.text_layout import FoundValue, TextLines, TextSpan

# "0012-00003456" o "01234-00005678": 4 o 5 dígitos de punto de venta y 8 de número.
_JOINED = re.compile(r"(?<![0-9])(?P<point>[0-9]{4,5}) ?- ?(?P<number>[0-9]{8})(?![0-9])")
_POINT_OF_SALE = re.compile(
    r"punto\s+de\s+venta[^0-9\n]*(?P<point>[0-9]{1,5})(?![0-9])", re.IGNORECASE
)
_NUMBER = re.compile(r"(?<![0-9])(?P<number>[0-9]{8})(?![0-9])")
NUMBER_LINES_BELOW_POINT_OF_SALE = 1


@dataclass(frozen=True)
class ReceiptNumberReading:
    """Punto de venta y número; cualquiera de los dos puede faltar."""

    point_of_sale: FoundValue | None
    number: FoundValue | None


def extract_receipt_number(full_text: str) -> ReceiptNumberReading:
    """Primero el formato junto ("0012-00003456"). Si no está, el número que sigue a "Punto de
    venta", en su misma línea o en la de abajo."""
    joined = _JOINED.search(full_text)
    if joined is not None:
        return ReceiptNumberReading(_found(joined, "point"), _found(joined, "number"))
    point_of_sale = _POINT_OF_SALE.search(full_text)
    if point_of_sale is None:
        return ReceiptNumberReading(None, None)
    return ReceiptNumberReading(
        _found(point_of_sale, "point"), _number_after(full_text, point_of_sale.end())
    )


def _number_after(full_text: str, position: int) -> FoundValue | None:
    number = _NUMBER.search(full_text, position)
    if number is None:
        return None
    lines = TextLines(full_text)
    if lines.line_of(number.start()) - lines.line_of(position) > NUMBER_LINES_BELOW_POINT_OF_SALE:
        return None
    return _found(number, "number")


def _found(match: re.Match[str], group: str) -> FoundValue:
    return FoundValue(str(int(match[group])), TextSpan(match.start(group), match.end(group)))
