"""Fechas del comprobante en formato argentino o ISO, y cuál es la de emisión (D50).

Siempre día, mes y año (formato argentino). Un año de 2 dígitos es del siglo XXI. Una fecha ISO con
hora en UTC ("Z") se pasa a la hora de Argentina antes de quedarse con el día: una medianoche
argentina se imprime como las 03:00 UTC.
"""

import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, timezone

from verifier.extraction.text_layout import FoundValue, TextLines, TextSpan, fold

ARGENTINA_TIME = timezone(timedelta(hours=-3))
TWO_DIGIT_YEAR_CENTURY = 2000
DATE_LABEL_PREVIOUS_LINES = 2
EXCLUSION_PREVIOUS_LINES = 1

_DAY_FIRST = re.compile(
    r"(?<![0-9])(?P<day>[0-9]{1,2})(?P<separator>[./-])(?P<month>[0-9]{1,2})(?P=separator)"
    r"(?P<year>[0-9]{4}|[0-9]{2})(?![0-9])"
)
# La hora puede venir partida en dos líneas: "2026-06-15T03" y "00:00.000Z".
_ISO = re.compile(
    r"(?<![0-9])(?P<year>[0-9]{4})-(?P<month>[0-9]{2})-(?P<day>[0-9]{2})"
    r"(?:T(?P<hour>[0-9]{2})(?:[:\s]+[0-9]{2}){0,2}(?:\.[0-9]+)?(?P<utc>Z)?)?(?![0-9])"
)
_ISSUE_LABEL = re.compile(r"\bfecha\b")
_NOT_ISSUE_LABEL = re.compile(r"\b(vto|venc\w*|desde|hasta|periodo|inicio|act)\b")


@dataclass(frozen=True)
class FoundDate:
    """Una fecha leída, ya validada, y el tramo del texto donde está."""

    value: date
    span: TextSpan


def find_dates(full_text: str) -> list[FoundDate]:
    """Todas las fechas válidas del texto, en orden de lectura; 31/02 no es una fecha."""
    found = [
        FoundDate(value, TextSpan(match.start(), match.end()))
        for pattern in (_DAY_FIRST, _ISO)
        for match in pattern.finditer(full_text)
        if (value := _to_date(match)) is not None
    ]
    return sorted(found, key=lambda found_date: found_date.span.start)


class DatedText:
    """El texto del OCR con sus fechas ya encontradas, para leer la etiqueta de cada una."""

    def __init__(self, full_text: str) -> None:
        self.lines = TextLines(full_text)
        self.dates = find_dates(full_text)
        self._lines_with_dates = {self.lines.line_of(found.span.start) for found in self.dates}

    def label(self, found: FoundDate, lines_above: int) -> str:
        """Plegado: lo que hay antes de la fecha en su línea y hasta lines_above líneas de arriba.
        Una línea de arriba que tiene su propia fecha corta la búsqueda: su etiqueta es de esa."""
        line = self.lines.line_of(found.span.start)
        parts = [self.lines.prefix(found.span.start)]
        for number in range(line - 1, max(-1, line - 1 - lines_above), -1):
            if number in self._lines_with_dates:
                break
            parts.insert(0, self.lines.line_text(number))
        return fold("\n".join(parts))


def extract_issue_date(full_text: str) -> FoundValue | None:
    """D50: la primera fecha con "Fecha" en su línea o en las 2 de arriba; si no hay, la primera.
    En los dos casos se saltean las de vencimiento, período e inicio de actividades."""
    dated = DatedText(full_text)
    candidates = [
        found
        for found in dated.dates
        if not _NOT_ISSUE_LABEL.search(dated.label(found, EXCLUSION_PREVIOUS_LINES))
    ]
    labeled = [
        found
        for found in candidates
        if _ISSUE_LABEL.search(dated.label(found, DATE_LABEL_PREVIOUS_LINES))
    ]
    chosen = (labeled or candidates or [None])[0]
    return None if chosen is None else FoundValue(chosen.value.isoformat(), chosen.span)


def _to_date(match: re.Match[str]) -> date | None:
    year = int(match["year"])
    if len(match["year"]) == 2:
        year += TWO_DIGIT_YEAR_CENTURY
    try:
        value = date(year, int(match["month"]), int(match["day"]))
    except ValueError:
        return None
    groups = match.groupdict()
    if groups.get("utc") and groups.get("hour"):
        return _argentine_day(value, int(groups["hour"]))
    return value


def _argentine_day(utc_day: date, utc_hour: int) -> date | None:
    try:
        moment = datetime(utc_day.year, utc_day.month, utc_day.day, utc_hour, tzinfo=UTC)
    except ValueError:
        return None
    return moment.astimezone(ARGENTINA_TIME).date()
