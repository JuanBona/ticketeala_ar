"""Extracción de campos: del texto del OCR a los campos del comprobante, con su confianza (D50).

Parte 1 del paso 6: CUIT del emisor, tipo, punto de venta, número, fecha, CAE y su vencimiento.
Los importes y la razón social todavía no se extraen y van nulos.
"""

from dataclasses import dataclass

from verifier.contract import CurrencyField, ReadField, ReadFields, ReceiptTypeField
from verifier.extraction.cae import extract_cae, extract_cae_expiration
from verifier.extraction.issuer_cuit import extract_issuer_cuit
from verifier.extraction.receipt_dates import extract_issue_date
from verifier.extraction.receipt_number import extract_receipt_number
from verifier.extraction.receipt_type import extract_receipt_type
from verifier.extraction.text_layout import FoundValue
from verifier.extraction.word_confidence import LocatedWord, locate_words, span_confidence
from verifier.ocr.base import OcrText


@dataclass(frozen=True)
class ExtractedField:
    """Valor en el formato del contrato y confianza de 0 a 1; los dos nulos si no se leyó."""

    value: str | None
    confidence: float | None


NOT_READ = ExtractedField(value=None, confidence=None)


@dataclass(frozen=True)
class ExtractedFields:
    """Lo que se sacó del texto. La letra del tipo no está en el contrato (D32 guarda el código)."""

    cuit: ExtractedField
    receipt_letter: ExtractedField
    receipt_type: ExtractedField
    point_of_sale: ExtractedField
    receipt_number: ExtractedField
    date: ExtractedField
    cae: ExtractedField
    cae_expiration: ExtractedField


def extract_fields(text: OcrText) -> ExtractedFields:
    """12.5: los campos del comprobante, cada uno con la confianza de sus palabras (D50)."""
    full_text = text.full_text
    words = locate_words(text)
    receipt_type = extract_receipt_type(full_text)
    receipt_number = extract_receipt_number(full_text)
    return ExtractedFields(
        cuit=_with_confidence(extract_issuer_cuit(full_text), words),
        receipt_letter=_with_confidence(receipt_type.letter, words),
        receipt_type=_with_confidence(receipt_type.code, words),
        point_of_sale=_with_confidence(receipt_number.point_of_sale, words),
        receipt_number=_with_confidence(receipt_number.number, words),
        date=_with_confidence(extract_issue_date(full_text), words),
        cae=_with_confidence(extract_cae(full_text), words),
        cae_expiration=_with_confidence(extract_cae_expiration(full_text), words),
    )


def to_read_fields(fields: ExtractedFields, currency: str) -> ReadFields:
    """Los campos del contrato; sin QR, la moneda es la que declaró el empleado (D31)."""
    not_read = ReadField(value=None, confidence=None)
    return ReadFields(
        date=_read_field(fields.date),
        cuit=_read_field(fields.cuit),
        business_name=not_read,
        receipt_type=ReceiptTypeField(
            value=fields.receipt_type.value, confidence=fields.receipt_type.confidence
        ),
        point_of_sale=_read_field(fields.point_of_sale),
        receipt_number=_read_field(fields.receipt_number),
        total=not_read,
        net=not_read,
        vat=not_read,
        untaxed=not_read,
        exempt=not_read,
        other_taxes=not_read,
        currency=CurrencyField(value=currency, confidence=None),
        cae=_read_field(fields.cae),
        cae_expiration=_read_field(fields.cae_expiration),
        foreign_tax_id=not_read,
    )


def _with_confidence(found: FoundValue | None, words: tuple[LocatedWord, ...]) -> ExtractedField:
    if found is None:
        return NOT_READ
    return ExtractedField(value=found.value, confidence=span_confidence(words, found.span))


def _read_field(field: ExtractedField) -> ReadField:
    return ReadField(value=field.value, confidence=field.confidence)
