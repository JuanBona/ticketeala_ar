"""Dobles del OCR para los tests: uno que cuenta las llamadas, otro que no lee algunos campos y
otro que no responde."""

from dataclasses import replace
from pathlib import Path

from verifier.contract import ReadField
from verifier.image.base import Image
from verifier.ocr.base import OcrReading, OcrUnavailableError
from verifier.ocr.fake import FakeOcr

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


class OcrWithReadFields:
    """La grabación sintética con algunos campos cambiados ({"total": None}: total ilegible).

    Las claves son los nombres del modelo (total, date, cuit, foreign_tax_id, …).
    """

    def __init__(self, values: dict[str, str | None]) -> None:
        self._fake = FakeOcr(SYNTHETIC_RECORDING)
        self._values = values

    def read(self, image: Image) -> OcrReading:
        reading = self._fake.read(image)
        changed = {
            name: ReadField(value=value, confidence=None if value is None else 1.0)
            for name, value in self._values.items()
        }
        return replace(reading, read_fields=reading.read_fields.model_copy(update=changed))


class UnavailableOcr:
    """Un proveedor caído (UC-02 5a)."""

    def read(self, image: Image) -> OcrReading:
        raise OcrUnavailableError("El OCR no respondió en 30 segundos")
