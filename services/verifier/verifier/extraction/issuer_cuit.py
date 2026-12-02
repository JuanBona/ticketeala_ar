"""CUIT del emisor: se elige por etiquetas y posición; el dígito verificador solo desempata (D50).

Si el elegido no cumple el dígito verificador se devuelve igual, para que S04 lo marque (12.5).
"""

import re
from dataclasses import dataclass

from verifier.extraction.text_layout import FoundValue, TextLines, TextSpan, fold
from verifier.fiscal.cuit import is_valid_cuit

# 2-8-1 dígitos, juntos o separados por guion o espacio; [0-9] y no \d: solo dígitos ASCII.
_CUIT = re.compile(r"(?<![0-9])([0-9]{2})[- ]?([0-9]{8})[- ]?([0-9])(?![0-9])")
_RECEIVER_LABEL = re.compile(r"\b(receptor|cliente|senor|senores|sr|sres|documento|comprador)\b")
_ISSUER_MARK = re.compile(r"ingresos brutos|ingr?\.? brutos|\biibb\b|inicio de act|in\. de act")
RECEIVER_LABEL_PREVIOUS_LINES = 1
ISSUER_MARK_LINES_AROUND = 2


@dataclass(frozen=True)
class CuitCandidate:
    """Un CUIT leído y lo que dice su entorno."""

    found: FoundValue
    near_issuer_mark: bool


def extract_issuer_cuit(full_text: str) -> FoundValue | None:
    """D50: se descartan los CUIT con etiqueta de receptor en su línea o en la anterior. Gana el
    que tiene cerca una marca del emisor (Ingresos Brutos, Inicio de actividades); entre iguales,
    el que cumple el dígito verificador, y si sigue el empate, el primero del texto."""
    lines = TextLines(full_text)
    candidates = [
        _candidate(lines, match)
        for match in _CUIT.finditer(full_text)
        if not _has_receiver_label(lines, match.start())
    ]
    if not candidates:
        return None
    # min devuelve el primero entre los empatados, así que el orden del texto es el último criterio.
    return min(candidates, key=_rank).found


def _rank(candidate: CuitCandidate) -> tuple[bool, bool]:
    """Menor es mejor: primero con marca del emisor, después con dígito verificador válido."""
    return (not candidate.near_issuer_mark, not is_valid_cuit(candidate.found.value))


def _candidate(lines: TextLines, match: re.Match[str]) -> CuitCandidate:
    span = TextSpan(match.start(), match.end())
    near_mark = _ISSUER_MARK.search(lines.around(span, ISSUER_MARK_LINES_AROUND)) is not None
    return CuitCandidate(FoundValue("".join(match.groups()), span), near_mark)


def _has_receiver_label(lines: TextLines, position: int) -> bool:
    line = lines.line_of(position)
    previous = [
        lines.line_text(number)
        for number in range(max(0, line - RECEIVER_LABEL_PREVIOUS_LINES), line)
    ]
    context = fold("\n".join([*previous, lines.prefix(position)]))
    return _RECEIVER_LABEL.search(context) is not None
