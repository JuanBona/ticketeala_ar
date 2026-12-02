"""Lectura de la respuesta de Google Vision: texto, palabras y orientación del texto (D47).

La grabación real es de una factura sintética: la C 05903-00000062 del dataset
mauroibz/facturas-argentinas de Hugging Face, impresa y fotografiada.
"""

import json
from typing import Any

import pytest
from ocr_doubles import RECORDINGS_DIRECTORY

from verifier.ocr.base import OcrWord, TextOrientation
from verifier.ocr.vision_response import parse_vision_response

VISION_RECORDING = RECORDINGS_DIRECTORY / "factura-c-05903-00000062-sintetica.json"
# Lo que dio Vision al grabarla (tools/record_vision.py, imagen con CLAHE).
RECORDED_WORD_COUNT = 209

# Un bloque de 100 × 20 px cuyo texto, leído derecho, va de izquierda a derecha.
UPRIGHT_CORNERS = [(10, 10), (110, 10), (110, 30), (10, 30)]
# El mismo bloque con el texto girado en sentido horario: el vértice 0 sigue siendo la esquina
# superior izquierda del texto leído derecho (y crece hacia abajo en la imagen).
CORNERS_BY_ORIENTATION = {
    TextOrientation.UPRIGHT: UPRIGHT_CORNERS,
    TextOrientation.ROTATED_90: [(30, 10), (30, 110), (10, 110), (10, 10)],
    TextOrientation.ROTATED_180: [(110, 30), (10, 30), (10, 10), (110, 10)],
    TextOrientation.ROTATED_270: [(10, 110), (10, 10), (30, 10), (30, 110)],
}


def vertices(corners: list[tuple[int, int]]) -> list[dict[str, int]]:
    return [{"x": x, "y": y} for x, y in corners]


def word(text: str, confidence: float) -> dict[str, Any]:
    return {"symbols": [{"text": letter} for letter in text], "confidence": confidence}


def block(corners: list[tuple[int, int]], words: list[dict[str, Any]]) -> dict[str, Any]:
    return {"boundingBox": {"vertices": vertices(corners)}, "paragraphs": [{"words": words}]}


def response(text: str, blocks: list[dict[str, Any]]) -> dict[str, Any]:
    return {"fullTextAnnotation": {"text": text, "pages": [{"blocks": blocks}]}}


def recorded_vision_response() -> dict[str, Any]:
    return json.loads(VISION_RECORDING.read_text(encoding="utf-8"))["respuesta_ocr"]


def test_recorded_invoice_text_includes_its_cae() -> None:
    parsed = parse_vision_response(recorded_vision_response())

    assert "CAE: 35096104362262" in parsed.full_text


def test_recorded_invoice_words_carry_a_confidence_between_zero_and_one() -> None:
    parsed = parse_vision_response(recorded_vision_response())

    assert len(parsed.words) == RECORDED_WORD_COUNT
    assert all(0.0 <= word.confidence <= 1.0 for word in parsed.words)


def test_recorded_upright_invoice_is_read_as_upright() -> None:
    parsed = parse_vision_response(recorded_vision_response())

    assert parsed.orientation is TextOrientation.UPRIGHT


def test_full_text_is_the_annotation_text() -> None:
    parsed = parse_vision_response(response("FACTURA A\nTOTAL", []))

    assert parsed.full_text == "FACTURA A\nTOTAL"


def test_words_are_read_with_their_confidence() -> None:
    words = [word("TOTAL", 0.98), word("48.320,00", 0.87)]

    parsed = parse_vision_response(response("TOTAL 48.320,00", [block(UPRIGHT_CORNERS, words)]))

    assert parsed.words == (OcrWord("TOTAL", 0.98), OcrWord("48.320,00", 0.87))


def test_omitted_word_confidence_counts_as_zero() -> None:
    no_confidence = {"symbols": [{"text": "X"}]}

    parsed = parse_vision_response(response("X", [block(UPRIGHT_CORNERS, [no_confidence])]))

    assert parsed.words == (OcrWord("X", 0.0),)


@pytest.mark.parametrize("orientation", list(TextOrientation))
def test_orientation_follows_the_rotated_blocks(orientation: TextOrientation) -> None:
    corners = CORNERS_BY_ORIENTATION[orientation]

    parsed = parse_vision_response(response("TOTAL", [block(corners, [word("TOTAL", 0.9)])]))

    assert parsed.orientation is orientation


def test_orientation_is_the_one_of_most_blocks() -> None:
    sideways = CORNERS_BY_ORIENTATION[TextOrientation.ROTATED_90]
    blocks = [block(sideways, []), block(sideways, []), block(UPRIGHT_CORNERS, [])]

    parsed = parse_vision_response(response("", blocks))

    assert parsed.orientation is TextOrientation.ROTATED_90


def test_omitted_coordinates_count_as_zero() -> None:
    # protobuf omite los ceros en JSON: {"y": 20} es (0, 20). El texto va hacia abajo: 90°.
    sideways = {"boundingBox": {"vertices": [{}, {"y": 20}, {"y": 20}, {}]}, "paragraphs": []}

    parsed = parse_vision_response(response("", [sideways]))

    assert parsed.orientation is TextOrientation.ROTATED_90


def test_orientation_is_unknown_without_blocks() -> None:
    parsed = parse_vision_response({"fullTextAnnotation": {"text": "TOTAL"}})

    assert parsed.orientation is None


def test_empty_response_has_no_text() -> None:
    parsed = parse_vision_response({})

    assert (parsed.full_text, parsed.words, parsed.orientation) == ("", (), None)
