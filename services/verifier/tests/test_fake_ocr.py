"""OCR falso: devuelve una respuesta grabada de Google Vision, sin red ni costo (D28)."""

import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from ocr_doubles import RECORDINGS_DIRECTORY, SYNTHETIC_RECORDING

from verifier.ocr.fake import FakeOcr, InvalidRecordingError

ANY_IMAGE = np.zeros((10, 10), np.uint8)


def write_recording(directory: Path, document: dict[str, Any]) -> Path:
    path = directory / "grabacion.json"
    path.write_text(json.dumps(document), encoding="utf-8")
    return path


def test_fake_ocr_returns_the_recorded_raw_response() -> None:
    ocr = FakeOcr(SYNTHETIC_RECORDING)

    reading = ocr.read(ANY_IMAGE)

    assert "COMERCIO SINTETICO SRL" in reading.raw_response["fullTextAnnotation"]["text"]


def test_fake_ocr_returns_the_text_read_from_its_recorded_response() -> None:
    ocr = FakeOcr(SYNTHETIC_RECORDING)

    reading = ocr.read(ANY_IMAGE)

    assert reading.text.full_text.startswith("COMERCIO SINTETICO SRL\nFACTURA A")


def test_fake_ocr_replays_a_real_vision_recording_with_its_words() -> None:
    # Factura sintética del dataset mauroibz/facturas-argentinas de Hugging Face.
    ocr = FakeOcr(RECORDINGS_DIRECTORY / "factura-c-05903-00000062-sintetica.json")

    reading = ocr.read(ANY_IMAGE)

    assert len(reading.text.words) > 0


def test_recording_without_fields_is_accepted(tmp_path: Path) -> None:
    text = "COMERCIO INVENTADO\nCUIT: 30-71234567-1"
    path = write_recording(tmp_path, {"respuesta_ocr": {"fullTextAnnotation": {"text": text}}})

    reading = FakeOcr(path).read(ANY_IMAGE)

    assert reading.text.full_text == text


def test_recording_without_raw_response_is_rejected_with_its_path(tmp_path: Path) -> None:
    path = write_recording(tmp_path, {"campos": {}})

    with pytest.raises(InvalidRecordingError, match="grabacion.json"):
        FakeOcr(path)


def test_recording_whose_raw_response_is_not_an_object_is_rejected(tmp_path: Path) -> None:
    path = write_recording(tmp_path, {"respuesta_ocr": "texto suelto"})

    with pytest.raises(InvalidRecordingError, match="respuesta_ocr"):
        FakeOcr(path)


def test_missing_recording_is_rejected_with_its_path(tmp_path: Path) -> None:
    with pytest.raises(InvalidRecordingError, match="no-existe.json"):
        FakeOcr(tmp_path / "no-existe.json")
