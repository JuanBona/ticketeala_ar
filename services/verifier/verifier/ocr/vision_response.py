"""Lee la respuesta JSON de Google Vision: texto completo, palabras con confianza y orientación (D47).

Es el formato de la API REST (camelCase), el mismo que guardan las grabaciones. protobuf omite en
JSON los valores en cero: una coordenada o una confianza ausente vale 0.
"""

from collections import Counter
from collections.abc import Iterator
from typing import Any

from verifier.contract import OcrResponse
from verifier.ocr.base import OcrText, OcrWord, TextOrientation

JsonObject = dict[str, Any]
MINIMUM_VERTICES_FOR_DIRECTION = 2


def parse_vision_response(response: OcrResponse) -> OcrText:
    """D47: el texto que leyó Vision, sus palabras con confianza (S02) y la orientación del texto."""
    annotation = response.get("fullTextAnnotation", {})
    blocks = [
        block for page in annotation.get("pages", []) for block in page.get("blocks", [])
    ]
    return OcrText(
        full_text=annotation.get("text", ""),
        words=tuple(_words(blocks)),
        orientation=_majority_orientation(blocks),
    )


def _words(blocks: list[JsonObject]) -> Iterator[OcrWord]:
    for block in blocks:
        for paragraph in block.get("paragraphs", []):
            for word in paragraph.get("words", []):
                text = "".join(symbol.get("text", "") for symbol in word.get("symbols", []))
                yield OcrWord(text=text, confidence=float(word.get("confidence", 0.0)))


def _majority_orientation(blocks: list[JsonObject]) -> TextOrientation | None:
    """La orientación de la mayoría de los bloques; con empate, la del primero que aparece."""
    orientations = Counter(
        orientation for block in blocks if (orientation := _block_orientation(block)) is not None
    )
    if not orientations:
        return None
    return orientations.most_common(1)[0][0]


def _block_orientation(block: JsonObject) -> TextOrientation | None:
    """D47: el vértice 0 es la esquina superior izquierda del texto leído derecho, así que del
    vértice 0 al 1 se avanza en el sentido de la lectura."""
    vertices = block.get("boundingBox", {}).get("vertices", [])
    if len(vertices) < MINIMUM_VERTICES_FOR_DIRECTION:
        return None
    step_x = vertices[1].get("x", 0) - vertices[0].get("x", 0)
    step_y = vertices[1].get("y", 0) - vertices[0].get("y", 0)
    if step_x == 0 and step_y == 0:
        return None
    if abs(step_x) >= abs(step_y):
        return TextOrientation.UPRIGHT if step_x > 0 else TextOrientation.ROTATED_180
    # En la imagen, y crece hacia abajo: leer hacia abajo es texto girado 90° en sentido horario.
    return TextOrientation.ROTATED_90 if step_y > 0 else TextOrientation.ROTATED_270
