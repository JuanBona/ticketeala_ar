"""extract_fields sobre las grabaciones sintéticas del repo: coincide con sus campos correctos."""

import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from ocr_doubles import RECORDINGS_DIRECTORY, SYNTHETIC_RECORDING

from verifier.extraction.fields import ExtractedFields, extract_fields, to_read_fields
from verifier.ocr.fake import FakeOcr

REAL_VISION_RECORDING = RECORDINGS_DIRECTORY / "factura-c-05903-00000062-sintetica.json"
ANY_IMAGE = np.zeros((10, 10), np.uint8)
# Campo del contrato → atributo de ExtractedFields, para los 7 campos de la parte 1.
EXTRACTED_CONTRACT_FIELDS = {
    "cuit": "cuit",
    "tipo_comprobante": "receipt_type",
    "punto_venta": "point_of_sale",
    "numero_comprobante": "receipt_number",
    "fecha": "date",
    "cae": "cae",
    "cae_vencimiento": "cae_expiration",
}


def expected_fields(recording: Path) -> dict[str, Any]:
    return json.loads(recording.read_text(encoding="utf-8"))["campos"]


def extracted_from(recording: Path) -> ExtractedFields:
    return extract_fields(FakeOcr(recording).read(ANY_IMAGE).text)


@pytest.mark.parametrize("recording", [SYNTHETIC_RECORDING, REAL_VISION_RECORDING])
@pytest.mark.parametrize("contract_name", EXTRACTED_CONTRACT_FIELDS)
def test_extracted_field_matches_the_recorded_correct_value(
    recording: Path, contract_name: str
) -> None:
    extracted = getattr(extracted_from(recording), EXTRACTED_CONTRACT_FIELDS[contract_name])

    assert extracted.value == expected_fields(recording)[contract_name]["valor"]


def test_receiver_cuit_of_a_real_vision_recording_is_not_taken() -> None:
    # La factura C trae "Receptor" y más abajo "Documento: CUIT 30118375579".
    assert extracted_from(REAL_VISION_RECORDING).cuit.value == "30377637166"


def test_letter_is_extracted_besides_the_code() -> None:
    assert extracted_from(REAL_VISION_RECORDING).receipt_letter.value == "C"


def test_fields_from_vision_carry_the_confidence_of_their_words() -> None:
    confidence = extracted_from(REAL_VISION_RECORDING).cae.confidence

    assert confidence is not None
    assert 0 < confidence <= 1


def test_fields_from_a_recording_without_words_have_no_confidence() -> None:
    assert extracted_from(SYNTHETIC_RECORDING).cuit.confidence is None


def test_contract_fields_take_the_declared_currency() -> None:
    read_fields = to_read_fields(extracted_from(SYNTHETIC_RECORDING), "USD")

    assert read_fields.currency.value == "USD"


def test_contract_fields_leave_the_amounts_unread() -> None:
    read_fields = to_read_fields(extracted_from(SYNTHETIC_RECORDING), "ARS")

    assert read_fields.total.value is None
    assert read_fields.net.value is None
    assert read_fields.vat.value is None
