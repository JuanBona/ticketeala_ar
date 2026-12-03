"""Dobles del OCR para los tests: uno que cuenta las llamadas, otro que lee un texto dado y otro
que no responde."""

import json
from pathlib import Path

from verifier.image.base import Image
from verifier.ocr.base import OcrReading, OcrUnavailableError
from verifier.ocr.fake import FakeOcr
from verifier.ocr.vision_response import parse_vision_response

RECORDINGS_DIRECTORY = Path(__file__).resolve().parents[1] / "verifier" / "ocr" / "recordings"
SYNTHETIC_RECORDING = RECORDINGS_DIRECTORY / "factura-a-sintetica.json"


class CountingOcr:
    """El OCR falso con la grabación sintética, que además cuenta cuántas veces se lo llamó."""

    def __init__(self) -> None:
        self._fake = FakeOcr(SYNTHETIC_RECORDING)
        self.calls = 0

    def read(self, image: Image) -> OcrReading:
        self.calls += 1
        return self._fake.read(image)


class OcrWithText:
    """Un OCR que lee el texto dado, sin palabras: los campos extraídos tienen confianza nula."""

    def __init__(self, full_text: str) -> None:
        raw_response = {"fullTextAnnotation": {"text": full_text}}
        self._reading = OcrReading(
            raw_response=raw_response, text=parse_vision_response(raw_response)
        )

    def read(self, image: Image) -> OcrReading:
        return self._reading


def synthetic_text_without(label: str) -> str:
    """El texto de la grabación sintética sin la línea que empieza con label ("CUIT:")."""
    recording = json.loads(SYNTHETIC_RECORDING.read_text(encoding="utf-8"))
    full_text: str = recording["respuesta_ocr"]["fullTextAnnotation"]["text"]
    kept_lines = [line for line in full_text.splitlines() if not line.startswith(label)]
    return "\n".join(kept_lines)


class UnavailableOcr:
    """Un proveedor caído (UC-02 5a)."""

    def read(self, image: Image) -> OcrReading:
        raise OcrUnavailableError("El OCR no respondió en 30 segundos")
