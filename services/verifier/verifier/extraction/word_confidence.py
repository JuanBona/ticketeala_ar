"""Confianza de un campo a partir de la confianza de las palabras de Google Vision (S02, D50)."""

from dataclasses import dataclass

from verifier.extraction.text_layout import TextSpan
from verifier.ocr.base import OcrText


@dataclass(frozen=True)
class LocatedWord:
    """Una palabra de Vision y el tramo de full_text donde quedó."""

    span: TextSpan
    confidence: float


def locate_words(text: OcrText) -> tuple[LocatedWord, ...]:
    """Ubica cada palabra en full_text buscándolas en orden: Vision arma el texto con las mismas
    palabras en el orden de lectura. Una palabra que no aparece se saltea sin mover la búsqueda."""
    located = []
    cursor = 0
    for word in text.words:
        start = text.full_text.find(word.text, cursor) if word.text else -1
        if start < 0:
            continue
        end = start + len(word.text)
        located.append(LocatedWord(TextSpan(start, end), word.confidence))
        cursor = end
    return tuple(located)


def span_confidence(words: tuple[LocatedWord, ...], span: TextSpan) -> float | None:
    """D50: la menor confianza de las palabras que tocan el valor, porque S02 controla la confianza
    mínima por campo (D29). Nula si ninguna palabra lo toca (respuesta sin palabras)."""
    touching = [
        word.confidence
        for word in words
        if word.span.start < span.end and span.start < word.span.end
    ]
    return min(touching) if touching else None
