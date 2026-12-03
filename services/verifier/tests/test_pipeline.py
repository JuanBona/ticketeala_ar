"""Pipeline del motor: S01, preprocesamiento, OCR, señales y puntaje en el orden de D20."""

import json
import re
from typing import Any

import pytest
from contract_schema import RESULT_DEFINITION, validation_errors
from fiscal_qr_samples import arca_qr_url, qr_url_with_parameter, synthetic_arca_json
from ocr_doubles import CountingOcr, OcrWithText, UnavailableOcr, synthetic_text_without
from synthetic_images import (
    SMALL_QR_MODULE_PIXELS,
    receipt_photo_png,
    receipt_photo_with_qr_png,
)

from verifier.contract import RESULT_ADAPTER, Request, Result
from verifier.ocr.base import OcrUnavailableError
from verifier.parameters import InvalidParametersError
from verifier.pipeline import ImageDecodeError, verify
from verifier.signals.evaluation import NOT_IMPLEMENTED_DETAIL

# La nitidez va de 0 a 100 (D40): con mínimo 0 toda foto pasa y con 101 ninguna.
PASSING_MINIMUM = 0.0
FAILING_MINIMUM = 101.0
LAST_ATTEMPT = 3  # intentos_maximos_imagen de pedido-cola.json
UNIMPLEMENTED_SIGNALS = ["S02", "S03", "S07", "S08", "S09", "S10", "S11", "S12"]


def build_request(document: dict[str, Any], sharpness_minimum: float) -> Request:
    """El pedido con la nitidez mínima de S01 dada y sin mínimo de iluminación."""
    document["parametros"]["senales"]["S01"]["umbral"] = sharpness_minimum
    document["parametros"]["senales"]["S01"]["umbral_advertencia"] = PASSING_MINIMUM
    return Request.model_validate_json(json.dumps(document))


def as_document(result: Result) -> dict[str, Any]:
    """El resultado como JSON del contrato, con los nombres en español."""
    return RESULT_ADAPTER.dump_python(result, mode="json")


def signals_by_code(document: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {signal["codigo"]: signal for signal in document["senales"]}


def test_verified_result_matches_the_contract_schema(queue_request_document: dict[str, Any]) -> None:
    request = build_request(queue_request_document, PASSING_MINIMUM)

    document = as_document(verify(request, receipt_photo_png(), CountingOcr()))

    assert document["estado"] == "verificado"
    assert validation_errors(document, RESULT_DEFINITION) == []


def test_verified_result_brings_the_twelve_signals_in_order(
    queue_request_document: dict[str, Any],
) -> None:
    request = build_request(queue_request_document, PASSING_MINIMUM)

    document = as_document(verify(request, receipt_photo_png(), CountingOcr()))

    assert [signal["codigo"] for signal in document["senales"]] == [
        f"S{number:02d}" for number in range(1, 13)
    ]


@pytest.mark.parametrize("code", UNIMPLEMENTED_SIGNALS)
def test_unimplemented_signal_is_not_applicable(
    queue_request_document: dict[str, Any], code: str
) -> None:
    request = build_request(queue_request_document, PASSING_MINIMUM)

    signal = signals_by_code(as_document(verify(request, receipt_photo_png(), CountingOcr())))[code]

    assert signal["resultado"] == "no_aplica"
    assert signal["detalle"] == NOT_IMPLEMENTED_DETAIL


def test_raw_ocr_response_goes_into_the_result(queue_request_document: dict[str, Any]) -> None:
    request = build_request(queue_request_document, PASSING_MINIMUM)

    document = as_document(verify(request, receipt_photo_png(), CountingOcr()))

    assert "COMERCIO SINTETICO SRL" in document["respuesta_ocr"]["fullTextAnnotation"]["text"]


def test_fields_are_extracted_from_the_ocr_text(queue_request_document: dict[str, Any]) -> None:
    request = build_request(queue_request_document, PASSING_MINIMUM)

    document = as_document(verify(request, receipt_photo_png(), CountingOcr()))

    # factura-a-sintetica.json dice "CUIT: 30-11111111-8" y "CAE N°: 76432109876543".
    assert document["campos"]["cuit"]["valor"] == "30111111118"
    assert document["campos"]["cae"]["valor"] == "76432109876543"


def test_amounts_are_not_extracted_yet(queue_request_document: dict[str, Any]) -> None:
    request = build_request(queue_request_document, PASSING_MINIMUM)

    document = as_document(verify(request, receipt_photo_png(), CountingOcr()))

    assert document["campos"]["total"] == {"valor": None, "confianza": None}


def test_currency_without_qr_is_the_declared_one(queue_request_document: dict[str, Any]) -> None:
    queue_request_document["contexto"]["moneda_declarada"] = "USD"
    request = build_request(queue_request_document, PASSING_MINIMUM)

    document = as_document(verify(request, receipt_photo_png(), CountingOcr()))

    assert document["campos"]["moneda"] == {"valor": "USD", "confianza": None}


def test_result_with_an_arca_qr_matches_the_contract_schema(
    queue_request_document: dict[str, Any],
) -> None:
    request = build_request(queue_request_document, PASSING_MINIMUM)
    photo = receipt_photo_with_qr_png(arca_qr_url(synthetic_arca_json()))

    document = as_document(verify(request, photo, CountingOcr()))

    assert document["qr"] == synthetic_arca_json()
    assert validation_errors(document, RESULT_DEFINITION) == []


def test_currency_comes_from_the_qr_and_not_from_the_declared_one(
    queue_request_document: dict[str, Any],
) -> None:
    queue_request_document["contexto"]["moneda_declarada"] = "USD"
    request = build_request(queue_request_document, PASSING_MINIMUM)
    photo = receipt_photo_with_qr_png(arca_qr_url(synthetic_arca_json() | {"moneda": "PES"}))

    document = as_document(verify(request, photo, CountingOcr()))

    assert document["campos"]["moneda"] == {"valor": "ARS", "confianza": None}


def test_small_qr_is_read_in_the_enlarged_photo(queue_request_document: dict[str, Any]) -> None:
    request = build_request(queue_request_document, PASSING_MINIMUM)
    photo = receipt_photo_with_qr_png(arca_qr_url(synthetic_arca_json()), SMALL_QR_MODULE_PIXELS)

    document = as_document(verify(request, photo, CountingOcr()))

    assert document["qr"] == synthetic_arca_json()


def test_broken_qr_does_not_stop_the_verification(queue_request_document: dict[str, Any]) -> None:
    queue_request_document["contexto"]["moneda_declarada"] = "USD"
    request = build_request(queue_request_document, PASSING_MINIMUM)
    photo = receipt_photo_with_qr_png(qr_url_with_parameter("esto*no*es*base64"))

    document = as_document(verify(request, photo, CountingOcr()))

    assert document["estado"] == "verificado"
    assert document["qr"] is None
    assert document["campos"]["moneda"] == {"valor": "USD", "confianza": None}


@pytest.mark.parametrize(
    ("field_name", "line_label"),
    [("total", "Importe Total"), ("fecha", "Fecha de Emision"), ("cuit", "CUIT:")],
)
def test_missing_key_field_takes_the_decision_to_review(
    queue_request_document: dict[str, Any], field_name: str, line_label: str
) -> None:
    request = build_request(queue_request_document, PASSING_MINIMUM)
    unreadable_field = OcrWithText(synthetic_text_without(line_label))

    document = as_document(verify(request, receipt_photo_png(), unreadable_field))

    # Hasta la parte 2 de la extracción el total sale siempre nulo, así que sin fecha o sin CUIT
    # también da revision por el total; D48 por campo se prueba en test_scoring.
    assert document["campos"][field_name]["valor"] is None
    assert document["decision"] == "revision"


def test_photo_read_by_vision_is_at_least_review_until_amounts_are_extracted(
    queue_request_document: dict[str, Any],
) -> None:
    request = build_request(queue_request_document, PASSING_MINIMUM)

    document = as_document(verify(request, receipt_photo_png(), CountingOcr()))

    # La fecha y el CUIT se leen, pero el total no se extrae hasta la parte 2: D48 da revision.
    assert document["campos"]["total"]["valor"] is None
    assert document["decision"] == "revision"


def test_forced_photo_with_a_missing_key_field_is_reviewed(
    queue_request_document: dict[str, Any],
) -> None:
    queue_request_document["intento"] = LAST_ATTEMPT
    request = build_request(queue_request_document, FAILING_MINIMUM)
    unreadable_total = OcrWithText(synthetic_text_without("Importe Total"))

    document = as_document(verify(request, receipt_photo_png(), unreadable_total))

    assert document["calidad_imagen"]["forzada"] is True
    assert document["decision"] == "revision"


def test_failed_s01_before_the_last_attempt_rejects_the_image_without_calling_the_ocr(
    queue_request_document: dict[str, Any],
) -> None:
    request = build_request(queue_request_document, FAILING_MINIMUM)
    ocr = CountingOcr()

    document = as_document(verify(request, receipt_photo_png(), ocr))

    assert document["estado"] == "imagen_rechazada"
    assert ocr.calls == 0
    assert validation_errors(document, RESULT_DEFINITION) == []


def test_failed_s01_on_the_last_attempt_is_processed_and_marked_forced(
    queue_request_document: dict[str, Any],
) -> None:
    queue_request_document["intento"] = LAST_ATTEMPT
    request = build_request(queue_request_document, FAILING_MINIMUM)

    document = as_document(verify(request, receipt_photo_png(), CountingOcr()))

    assert document["estado"] == "verificado"
    assert document["calidad_imagen"]["forzada"] is True
    # D21 lo baja a revision; hasta la parte 2, D48 también (sin total). D21 sola se prueba en
    # test_scoring (test_forced_image_lowers_accepted_to_review).
    assert document["decision"] == "revision"


def test_verified_result_brings_a_dhash_valid_against_the_schema(
    queue_request_document: dict[str, Any],
) -> None:
    request = build_request(queue_request_document, PASSING_MINIMUM)

    document = as_document(verify(request, receipt_photo_png(), CountingOcr()))

    assert re.fullmatch(r"[0-9a-f]{16}", document["dhash"])
    assert validation_errors(document, RESULT_DEFINITION) == []


def test_forced_photo_result_also_brings_a_dhash(queue_request_document: dict[str, Any]) -> None:
    queue_request_document["intento"] = LAST_ATTEMPT
    request = build_request(queue_request_document, FAILING_MINIMUM)

    document = as_document(verify(request, receipt_photo_png(), CountingOcr()))

    assert document["calidad_imagen"]["forzada"] is True
    assert re.fullmatch(r"[0-9a-f]{16}", document["dhash"])


def test_forced_photo_detail_does_not_ask_for_another_photo(
    queue_request_document: dict[str, Any],
) -> None:
    queue_request_document["intento"] = LAST_ATTEMPT
    request = build_request(queue_request_document, FAILING_MINIMUM)

    s01 = signals_by_code(as_document(verify(request, receipt_photo_png(), CountingOcr())))["S01"]

    assert s01["resultado"] == "falla"
    assert "sacá otra foto" not in s01["detalle"]


def test_ocr_failure_is_reported_as_ocr_unavailable(queue_request_document: dict[str, Any]) -> None:
    request = build_request(queue_request_document, PASSING_MINIMUM)

    with pytest.raises(OcrUnavailableError):
        verify(request, receipt_photo_png(), UnavailableOcr())


def test_bytes_that_are_not_an_image_are_rejected(queue_request_document: dict[str, Any]) -> None:
    request = build_request(queue_request_document, PASSING_MINIMUM)

    with pytest.raises(ImageDecodeError, match="11 bytes"):
        verify(request, b"no es foto!", CountingOcr())


def test_parameters_breaking_rn22_are_rejected(queue_request_document: dict[str, Any]) -> None:
    queue_request_document["parametros"]["umbral_aceptacion"] = 50
    request = build_request(queue_request_document, PASSING_MINIMUM)

    with pytest.raises(InvalidParametersError, match="RN22"):
        verify(request, receipt_photo_png(), CountingOcr())
