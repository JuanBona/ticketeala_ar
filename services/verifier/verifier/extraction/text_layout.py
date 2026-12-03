"""Posiciones dentro del texto del OCR: dónde está un valor y qué etiquetas tiene cerca (D50)."""

import unicodedata
from bisect import bisect_right
from dataclasses import dataclass

NEWLINE = "\n"
NONSPACING_MARK = "Mn"  # categoría Unicode de las tildes separadas de su letra


@dataclass(frozen=True)
class TextSpan:
    """Un tramo de OcrText.full_text: desde start (incluido) hasta end (excluido)."""

    start: int
    end: int


@dataclass(frozen=True)
class FoundValue:
    """Un valor ya en el formato del contrato y el tramo del texto de donde salió."""

    value: str
    span: TextSpan


def fold(text: str) -> str:
    """Minúsculas y sin tildes, para buscar etiquetas: "Emisión" → "emision"."""
    decomposed = unicodedata.normalize("NFD", text.lower())
    return "".join(
        character for character in decomposed if unicodedata.category(character) != NONSPACING_MARK
    )


class TextLines:
    """Las líneas del texto del OCR, para ubicar un valor y mirar las líneas de alrededor."""

    def __init__(self, full_text: str) -> None:
        self.full_text = full_text
        self._starts = [0] + [
            index + 1 for index, character in enumerate(full_text) if character == NEWLINE
        ]

    @property
    def count(self) -> int:
        return len(self._starts)

    def line_of(self, position: int) -> int:
        """Número de línea (desde 0) del carácter en position."""
        return bisect_right(self._starts, position) - 1

    def line_text(self, line: int) -> str:
        """El texto de la línea, sin el salto de línea."""
        end = self._starts[line + 1] - 1 if line + 1 < self.count else len(self.full_text)
        return self.full_text[self._starts[line] : end]

    def prefix(self, position: int) -> str:
        """Lo que hay en la línea de position antes de ese carácter."""
        return self.full_text[self._starts[self.line_of(position)] : position]

    def around(self, span: TextSpan, lines_around: int) -> str:
        """Plegado (fold): las líneas del tramo y lines_around líneas antes y después."""
        first = max(0, self.line_of(span.start) - lines_around)
        last = min(self.count - 1, self.line_of(span.end) + lines_around)
        return fold(NEWLINE.join(self.line_text(line) for line in range(first, last + 1)))
