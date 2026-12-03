"""Crea el proveedor de OCR que eligió la configuración: el falso o Google Vision (D28, D47)."""

from verifier.ocr.base import OcrProvider
from verifier.ocr.fake import FakeOcr
from verifier.ocr.vision import create_vision_ocr
from verifier.settings import FakeOcrSettings, OcrSettings


def create_ocr_provider(settings: OcrSettings) -> OcrProvider:
    """D47: Google Vision con su tiempo máximo; si no, el OCR falso con su grabación."""
    if isinstance(settings, FakeOcrSettings):
        return FakeOcr(settings.recording)
    return create_vision_ocr(settings.timeout_seconds)
