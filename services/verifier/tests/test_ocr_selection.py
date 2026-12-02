"""Elección del proveedor de OCR según la configuración (D28, D47)."""

from ocr_doubles import SYNTHETIC_RECORDING

from verifier.ocr.fake import FakeOcr
from verifier.ocr.selection import create_ocr_provider
from verifier.settings import FakeOcrSettings


def test_fake_settings_create_the_fake_ocr() -> None:
    provider = create_ocr_provider(FakeOcrSettings(recording=SYNTHETIC_RECORDING))

    assert isinstance(provider, FakeOcr)
