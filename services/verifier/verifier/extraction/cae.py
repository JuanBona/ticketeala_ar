"""CAE (14 dígitos después de su etiqueta, 12.5) y su fecha de vencimiento (D50)."""

import re

from verifier.extraction.receipt_dates import DatedText, FoundDate
from verifier.extraction.text_layout import FoundValue, TextLines, TextSpan

_CAE = re.compile(
    r"(?<![a-z])c\.?\s?a\.?\s?e\.?(?![a-z])[^0-9\n]{0,12}(?P<cae>[0-9]{14})(?![0-9])",
    re.IGNORECASE,
)
_EXPIRATION_LABEL = re.compile(r"\b(vto|venc\w*)\b")
_CAE_LABEL = re.compile(r"\bc\.?a\.?e\b")
LABEL_PREVIOUS_LINES = 1
EXPIRATION_LINES_BELOW_CAE = 2


def extract_cae(full_text: str) -> FoundValue | None:
    """El primer número de 14 dígitos que sigue a "CAE", "C.A.E." o "CAE N°"."""
    match = _CAE.search(full_text)
    if match is None:
        return None
    return FoundValue(match["cae"], TextSpan(match.start("cae"), match.end("cae")))


def extract_cae_expiration(full_text: str) -> FoundValue | None:
    """D50: la primera fecha con etiqueta de vencimiento que nombra al CAE ("Vencimiento CAE") o
    que está hasta 2 líneas debajo del CAE ("CAE 7…" y abajo "Vto: …")."""
    dated = DatedText(full_text)
    cae = extract_cae(full_text)
    for found in dated.dates:
        label = dated.label(found, LABEL_PREVIOUS_LINES)
        if not _EXPIRATION_LABEL.search(label):
            continue
        if _CAE_LABEL.search(label) or _just_below(dated.lines, cae, found):
            return FoundValue(found.value.isoformat(), found.span)
    return None


def _just_below(lines: TextLines, cae: FoundValue | None, found: FoundDate) -> bool:
    if cae is None or found.span.start < cae.span.end:
        return False
    distance = lines.line_of(found.span.start) - lines.line_of(cae.span.end)
    return distance <= EXPIRATION_LINES_BELOW_CAE
