"""Adaptador de Google Vision: DOCUMENT_TEXT_DETECTION con una cuenta de servicio (D47).

Las credenciales las busca la librería de Google en GOOGLE_APPLICATION_CREDENTIALS: este módulo
nunca abre la clave. Sin reintentos internos: si Vision no responde, el worker reintenta (D30).
"""

import math
from typing import Any, Protocol

import cv2
from google.api_core.exceptions import GoogleAPIError
from google.auth.exceptions import GoogleAuthError
from google.cloud import vision

from verifier.contract import CurrencyField, ReadField, ReadFields, ReceiptTypeField
from verifier.image.base import Image
from verifier.ocr.base import OcrReading, OcrUnavailableError
from verifier.ocr.vision_response import parse_vision_response

JPEG_QUALITY = 90
# Vision acepta pedidos de hasta 10 MB de JSON, y la imagen va en base64 (4/3 de su tamaño).
MAXIMUM_REQUEST_IMAGE_BYTES = 7 * 1024 * 1024
# Achica un poco más que la proporción justa, porque el tamaño del JPEG no baja exacto con el área.
SHRINK_MARGIN = 0.9
# El OCR no lee la moneda: el pipeline siempre la reemplaza por la del QR o la declarada (D31).
UNREAD_CURRENCY = "ARS"


class TextDetectionClient(Protocol):
    """Lo que el adaptador usa de vision.ImageAnnotatorClient; los tests pasan uno falso."""

    def document_text_detection(self, image: vision.Image, **options: Any) -> Any:
        """Devuelve un vision.AnnotateImageResponse."""
        ...


class VisionOcr:
    """D47: lee el texto con Google Vision; los campos quedan sin leer hasta la extracción."""

    def __init__(self, client: TextDetectionClient, timeout_seconds: float) -> None:
        self._client = client
        self._timeout_seconds = timeout_seconds

    def read(self, image: Image) -> OcrReading:
        """UC-02 5a: un timeout, un error de Google o un error en la respuesta dan
        OcrUnavailableError, y el worker reintenta (D30)."""
        response = self._detect_text(vision.Image(content=encode_for_vision(image)))
        if response.error.message:
            raise OcrUnavailableError(
                f"Google Vision devolvió el error {response.error.code}: {response.error.message}"
            )
        raw_response = type(response).to_dict(
            response,
            preserving_proto_field_name=False,
            use_integers_for_enums=False,
            always_print_fields_with_no_presence=False,
        )
        return OcrReading(
            raw_response=raw_response,
            read_fields=unread_fields(),
            text=parse_vision_response(raw_response),
        )

    def _detect_text(self, image: vision.Image) -> Any:
        try:
            return self._client.document_text_detection(
                image, retry=None, timeout=self._timeout_seconds
            )
        except (GoogleAPIError, GoogleAuthError) as error:
            raise OcrUnavailableError(
                f"Google Vision no respondió en {self._timeout_seconds} segundos o dio error: "
                f"{error}"
            ) from error


def create_vision_ocr(timeout_seconds: float) -> VisionOcr:
    """El cliente real; toma la cuenta de servicio de GOOGLE_APPLICATION_CREDENTIALS (D47)."""
    return VisionOcr(vision.ImageAnnotatorClient(), timeout_seconds)


def encode_for_vision(image: Image, maximum_bytes: int = MAXIMUM_REQUEST_IMAGE_BYTES) -> bytes:
    """JPEG de la imagen; si pasa de maximum_bytes, se achica hasta que entre en un pedido."""
    encoded = _jpeg(image)
    while len(encoded) > maximum_bytes:
        scale = math.sqrt(maximum_bytes / len(encoded)) * SHRINK_MARGIN
        image = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        encoded = _jpeg(image)
    return encoded


def unread_fields() -> ReadFields:
    """Todos los campos sin leer: valor y confianza nulos (la moneda la completa el pipeline)."""
    unread = ReadField(value=None, confidence=None)
    names = [name for name in ReadFields.model_fields if name not in {"receipt_type", "currency"}]
    return ReadFields(
        **{name: unread for name in names},
        receipt_type=ReceiptTypeField(value=None, confidence=None),
        currency=CurrencyField(value=UNREAD_CURRENCY, confidence=None),
    )


def _jpeg(image: Image) -> bytes:
    succeeded, encoded = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY])
    if not succeeded:
        raise ValueError(f"No se pudo codificar a JPEG la imagen de {image.shape} para Vision")
    return encoded.tobytes()
