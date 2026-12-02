"""Adaptador de Google Vision sin red: un cliente falso devuelve una respuesta grabada (D47, D30).

La grabación es la respuesta real de Vision a una factura sintética: la C 05903-00000062 del
dataset mauroibz/facturas-argentinas de Hugging Face, impresa y fotografiada.
"""

import json
from typing import Any

import cv2
import numpy as np
import pytest
from google.api_core.exceptions import DeadlineExceeded, ServiceUnavailable
from google.cloud import vision
from ocr_doubles import RECORDINGS_DIRECTORY

from verifier.image.base import Image
from verifier.ocr.base import OcrUnavailableError
from verifier.ocr.vision import VisionOcr, encode_for_vision

VISION_RECORDING = RECORDINGS_DIRECTORY / "factura-c-05903-00000062-sintetica.json"
TIMEOUT_SECONDS = 12.5
ANY_IMAGE = np.full((40, 60, 3), 255, np.uint8)


def recorded_response() -> dict[str, Any]:
    document = json.loads(VISION_RECORDING.read_text(encoding="utf-8"))
    return document["respuesta_ocr"]


class RecordedClient:
    """Responde siempre lo mismo y guarda con qué argumentos se lo llamó."""

    def __init__(self, response: dict[str, Any]) -> None:
        self._response = vision.AnnotateImageResponse.from_json(json.dumps(response))
        self.calls: list[dict[str, Any]] = []

    def document_text_detection(self, image: vision.Image, **options: Any) -> Any:
        self.calls.append({"image": image, **options})
        return self._response


class FailingClient:
    """Lanza el error que le pasen, como el cliente real ante un timeout o una caída."""

    def __init__(self, error: Exception) -> None:
        self._error = error

    def document_text_detection(self, image: vision.Image, **options: Any) -> Any:
        raise self._error


def noise_image(side: int) -> Image:
    return np.random.default_rng(seed=7).integers(0, 256, (side, side, 3), dtype=np.uint8)


def test_reading_returns_the_recorded_text() -> None:
    ocr = VisionOcr(RecordedClient(recorded_response()), TIMEOUT_SECONDS)

    reading = ocr.read(ANY_IMAGE)

    assert reading.text.full_text == recorded_response()["fullTextAnnotation"]["text"]


def test_reading_keeps_the_raw_response_as_vision_json() -> None:
    ocr = VisionOcr(RecordedClient(recorded_response()), TIMEOUT_SECONDS)

    reading = ocr.read(ANY_IMAGE)

    assert reading.raw_response == recorded_response()


def test_reading_leaves_the_fields_unread_until_extraction() -> None:
    ocr = VisionOcr(RecordedClient(recorded_response()), TIMEOUT_SECONDS)

    reading = ocr.read(ANY_IMAGE)

    assert reading.read_fields.total.value is None
    assert reading.read_fields.cuit.value is None


def test_call_uses_the_configured_timeout_without_internal_retry() -> None:
    client = RecordedClient(recorded_response())

    VisionOcr(client, TIMEOUT_SECONDS).read(ANY_IMAGE)

    assert client.calls[0]["timeout"] == TIMEOUT_SECONDS
    assert client.calls[0]["retry"] is None


def test_call_sends_the_image_as_jpeg() -> None:
    client = RecordedClient(recorded_response())

    VisionOcr(client, TIMEOUT_SECONDS).read(ANY_IMAGE)

    assert client.calls[0]["image"].content.startswith(b"\xff\xd8")


def test_timeout_raises_ocr_unavailable() -> None:
    ocr = VisionOcr(FailingClient(DeadlineExceeded("tiempo agotado")), TIMEOUT_SECONDS)

    with pytest.raises(OcrUnavailableError, match="12.5"):
        ocr.read(ANY_IMAGE)


def test_service_error_raises_ocr_unavailable() -> None:
    ocr = VisionOcr(FailingClient(ServiceUnavailable("servicio caído")), TIMEOUT_SECONDS)

    with pytest.raises(OcrUnavailableError, match="servicio caído"):
        ocr.read(ANY_IMAGE)


def test_error_inside_the_response_raises_ocr_unavailable() -> None:
    response = {"error": {"code": 3, "message": "Bad image data."}}
    ocr = VisionOcr(RecordedClient(response), TIMEOUT_SECONDS)

    with pytest.raises(OcrUnavailableError, match="Bad image data."):
        ocr.read(ANY_IMAGE)


def test_large_image_is_shrunk_below_the_maximum_size() -> None:
    maximum_bytes = 50_000

    encoded = encode_for_vision(noise_image(600), maximum_bytes)

    assert len(encoded) <= maximum_bytes


def test_small_image_keeps_its_size() -> None:
    encoded = encode_for_vision(ANY_IMAGE, maximum_bytes=50_000)

    decoded = cv2.imdecode(np.frombuffer(encoded, np.uint8), cv2.IMREAD_COLOR)
    assert decoded.shape == ANY_IMAGE.shape
