"""Tipo de comprobante: la letra impresa y el código de ARCA sin ceros a la izquierda (D32, D50)."""

import re
from dataclasses import dataclass

from verifier.extraction.text_layout import FoundValue, TextSpan, fold
from verifier.fiscal.receipt_types import (
    ARCA_CODES_BY_KIND_AND_LETTER,
    LETTERS_BY_ARCA_CODE,
    ReceiptKind,
)

_KIND = (
    r"\b(?P<kind>tique[ \t]*-?[ \t]*factura|factura|nota[ \t]+de[ \t]+d[eé]bito"
    r"|nota[ \t]+de[ \t]+cr[eé]dito|recibo)\b"
)
_KIND_AND_LETTER = re.compile(_KIND + r"[ \t]*(?-i:(?P<letter>[ABC]))\b", re.IGNORECASE)
_KIND_ALONE = re.compile(_KIND, re.IGNORECASE)
_LETTER_LINE = re.compile(r"^[ \t]*(?P<letter>[ABC])[ \t]*$", re.MULTILINE)
# "Codigo: 011", "(Cod. 006)", "CODIGO 06"; sin cruzar de línea y no "Cód. 105861" de un artículo.
_CODE = re.compile(r"\bc[oó]d(?:igo|\.)?[ \t]*:?[ \t]*(?P<code>[0-9]{1,3})(?![0-9])", re.IGNORECASE)


@dataclass(frozen=True)
class ReceiptTypeReading:
    """La letra (que el contrato no guarda) y el código de ARCA; cualquiera puede faltar."""

    letter: FoundValue | None
    code: FoundValue | None


@dataclass(frozen=True)
class KindAndLetter:
    kind: ReceiptKind | None
    letter: FoundValue | None


def extract_receipt_type(full_text: str) -> ReceiptTypeReading:
    """D50: gana el código impreso. Sin código, se deduce de la clase y la letra con la tabla de
    ARCA; sin letra, se deduce del código impreso."""
    printed_code = _printed_code(full_text)
    kind_and_letter = _kind_and_letter(full_text)
    letter = kind_and_letter.letter
    if letter is None and printed_code is not None:
        letter = _letter_from_code(printed_code)
    code = printed_code if printed_code is not None else _code_from_letter(kind_and_letter)
    return ReceiptTypeReading(letter, code)


def _printed_code(full_text: str) -> FoundValue | None:
    match = _CODE.search(full_text)
    if match is None or int(match["code"]) == 0:
        return None
    return FoundValue(str(int(match["code"])), TextSpan(match.start("code"), match.end("code")))


def _kind_and_letter(full_text: str) -> KindAndLetter:
    """La letra pegada a la clase ("FACTURA B") o, si la clase está sola, una línea con solo la
    letra ("FACTURA" y más abajo "B")."""
    joined = _KIND_AND_LETTER.search(full_text)
    if joined is not None:
        return KindAndLetter(_kind(joined), _letter(joined))
    alone = _KIND_ALONE.search(full_text)
    if alone is None:
        return KindAndLetter(None, None)
    letter_line = _LETTER_LINE.search(full_text)
    return KindAndLetter(_kind(alone), None if letter_line is None else _letter(letter_line))


def _kind(match: re.Match[str]) -> ReceiptKind:
    words = re.sub(r"[ \t-]+", " ", fold(match["kind"]))
    return ReceiptKind(words)


def _letter(match: re.Match[str]) -> FoundValue:
    return FoundValue(match["letter"], TextSpan(match.start("letter"), match.end("letter")))


def _code_from_letter(kind_and_letter: KindAndLetter) -> FoundValue | None:
    if kind_and_letter.kind is None or kind_and_letter.letter is None:
        return None
    code = ARCA_CODES_BY_KIND_AND_LETTER[(kind_and_letter.kind, kind_and_letter.letter.value)]
    return FoundValue(code, kind_and_letter.letter.span)


def _letter_from_code(code: FoundValue) -> FoundValue | None:
    letter = LETTERS_BY_ARCA_CODE.get(code.value)
    return None if letter is None else FoundValue(letter, code.span)
