"""Interfaz del OCR: el pipeline no sabe qué proveedor hay detrás (12.4, D28, D47)."""

from dataclasses import dataclass
from enum import IntEnum
from typing import Protocol

from verifier.contract import OcrResponse, ReadFields
from verifier.image.base import Image


class OcrUnavailableError(RuntimeError):
    """El proveedor de OCR no respondió (UC-02 5a). En la cola, el trabajo se reintenta (D30)."""


class TextOrientation(IntEnum):
    """Grados que el texto está girado en sentido horario dentro de la imagen (D47)."""

    UPRIGHT = 0
    ROTATED_90 = 90
    ROTATED_180 = 180
    ROTATED_270 = 270


@dataclass(frozen=True)
class OcrWord:
    """Una palabra leída y la confianza que le da el proveedor, de 0 a 1 (S02)."""

    text: str
    confidence: float


@dataclass(frozen=True)
class OcrText:
    """Lo que leyó el OCR, antes de extraer campos: texto, palabras y orientación (D47).

    La orientación es None si la respuesta no trae bloques para deducirla.
    """

    full_text: str
    words: tuple[OcrWord, ...]
    orientation: TextOrientation | None


@dataclass(frozen=True)
class OcrReading:
    """Respuesta cruda del proveedor (va al resultado), los campos del comprobante y el texto leído.

    Mientras no haya extracción, read_fields son los campos grabados del OCR falso; Google Vision
    los deja vacíos. El próximo paso los extrae de text y read_fields sale de acá.
    """

    raw_response: OcrResponse
    read_fields: ReadFields
    text: OcrText


class OcrProvider(Protocol):
    """Un proveedor de OCR: Google Vision (D47) o el falso con respuestas grabadas."""

    def read(self, image: Image) -> OcrReading:
        """Lee la imagen ya preprocesada; lanza OcrUnavailableError si el proveedor no responde."""
        ...
