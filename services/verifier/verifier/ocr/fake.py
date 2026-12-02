"""OCR falso: devuelve una respuesta grabada, para probar sin red ni costo (D28).

La grabación es un JSON con "respuesta_ocr", la respuesta cruda de Google Vision: de ahí sale el
texto con el mismo lector que usa el adaptador real, y de ese texto, los campos (D50). Es el formato
que guarda tools/record_vision.py. Si además trae "campos", son los valores correctos que usan los
tests; el OCR falso no los mira.
"""

import json
from pathlib import Path

from verifier.image.base import Image
from verifier.ocr.base import OcrReading
from verifier.ocr.vision_response import parse_vision_response


class InvalidRecordingError(ValueError):
    """La grabación no existe o no tiene el formato esperado."""


class FakeOcr:
    """Devuelve la misma lectura para cualquier imagen; la grabación se valida al crearlo."""

    def __init__(self, recording_path: Path) -> None:
        self._reading = _load_recording(recording_path)

    def read(self, image: Image) -> OcrReading:
        """La lectura grabada; la imagen no se mira."""
        return self._reading


def _load_recording(path: Path) -> OcrReading:
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
        raw_response = document["respuesta_ocr"]
    except (OSError, json.JSONDecodeError) as error:
        raise InvalidRecordingError(
            f"No se pudo leer la grabación del OCR {path}: {error}"
        ) from error
    except KeyError as error:
        raise InvalidRecordingError(f"A la grabación del OCR {path} le falta {error}") from error
    if not isinstance(raw_response, dict):
        raise InvalidRecordingError(
            f"En la grabación del OCR {path}, respuesta_ocr no es un objeto JSON"
        )
    return OcrReading(raw_response=raw_response, text=parse_vision_response(raw_response))
