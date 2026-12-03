"""Manda las fotos de una carpeta a Google Vision y guarda la respuesta cruda de cada una (D47).

Uso (con el .venv del verificador y las variables de Vision de .env.example cargadas):
    python tools/record_vision.py <carpeta_fotos> <carpeta_salida> [--imagen clahe|enderezada]

Cada foto pasa por el preprocesamiento del pipeline (papel, enderezado y, con "clahe", CLAHE) y la
codificación del adaptador. Por foto guarda <nombre>.json con {"respuesta_ocr": …}, el formato del
OCR falso, y al final imprime cuántas palabras leyó Vision y su confianza promedio.

Cada foto es una llamada paga a Google (las primeras 1000 del mes son gratis). La carpeta de salida
tiene que estar fuera del repositorio. Solo pueden entrar al repo las grabaciones de facturas
sintéticas, copiadas a mano y con los "campos" correctos agregados.
"""

import argparse
import json
import os
from dataclasses import dataclass
from pathlib import Path
from statistics import mean

from repository_guard import require_outside_repository

from verifier.image.base import Image
from verifier.image.paper import find_paper
from verifier.image.preprocess import enhance_contrast, straighten_receipt
from verifier.ocr.base import OcrReading, OcrUnavailableError
from verifier.ocr.vision import VisionOcr, create_vision_ocr
from verifier.pipeline import decode_image
from verifier.settings import VISION_OCR_PROVIDER, VisionOcrSettings, load_ocr_settings

IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png"}
CONTRAST_ENHANCED = "clahe"
STRAIGHTENED_ONLY = "enderezada"


@dataclass(frozen=True)
class RecordingSummary:
    """Lo que se imprime por foto: palabras leídas, su confianza promedio y la orientación."""

    file_name: str
    word_count: int
    mean_confidence: float | None
    orientation: str


def main() -> None:
    arguments = _parse_arguments()
    require_outside_repository(arguments.output)
    photos = _photos(arguments.photos)
    ocr = _vision_ocr()
    print(f"Se van a mandar {len(photos)} fotos a Google Vision (imagen: {arguments.imagen}).")
    arguments.output.mkdir(parents=True, exist_ok=True)
    summaries = []
    for photo in photos:
        reading = read_photo(ocr, photo, arguments.imagen)
        if reading is None:
            continue
        _save_recording(reading, arguments.output / f"{photo.stem}.json")
        summaries.append(_summary(photo.name, reading))
    _print_summaries(summaries)


def read_photo(ocr: VisionOcr, photo: Path, image_kind: str) -> OcrReading | None:
    """Una llamada a Vision; si falla, lo avisa y devuelve None para seguir con la próxima foto."""
    try:
        return ocr.read(_prepared_image(photo, image_kind))
    except OcrUnavailableError as error:
        print(f"{photo.name}: sin respuesta de Vision: {error}")
        return None


def _save_recording(reading: OcrReading, destination: Path) -> None:
    recording = {"respuesta_ocr": reading.raw_response}
    destination.write_text(json.dumps(recording, ensure_ascii=False, indent=2), encoding="utf-8")


def _prepared_image(photo: Path, image_kind: str) -> Image:
    """Como el pipeline (D39): papel y enderezado; CLAHE solo con la versión "clahe"."""
    image = decode_image(photo.read_bytes())
    straightened = straighten_receipt(image, find_paper(image)).image
    if image_kind == STRAIGHTENED_ONLY:
        return straightened
    return enhance_contrast(straightened)


def _summary(file_name: str, reading: OcrReading) -> RecordingSummary:
    confidences = [word.confidence for word in reading.text.words]
    orientation = reading.text.orientation
    return RecordingSummary(
        file_name=file_name,
        word_count=len(confidences),
        mean_confidence=mean(confidences) if confidences else None,
        orientation="-" if orientation is None else f"{orientation.value}°",
    )


def _vision_ocr() -> VisionOcr:
    """Usa OCR_VISION_TIMEOUT_SECONDS y GOOGLE_APPLICATION_CREDENTIALS, como el motor."""
    settings = load_ocr_settings({**os.environ, "OCR_PROVIDER": VISION_OCR_PROVIDER})
    if not isinstance(settings, VisionOcrSettings):
        raise SystemExit(f"Se esperaba la configuración de Google Vision y llegó {settings}")
    return create_vision_ocr(settings.timeout_seconds)


def _parse_arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("photos", type=Path, help="carpeta con las fotos (.jpg, .jpeg, .png)")
    parser.add_argument("output", type=Path, help="carpeta de salida, fuera del repositorio")
    parser.add_argument(
        "--imagen",
        choices=[CONTRAST_ENHANCED, STRAIGHTENED_ONLY],
        default=CONTRAST_ENHANCED,
        help="clahe: la imagen que manda el pipeline; enderezada: la foto enderezada, sin CLAHE",
    )
    return parser.parse_args()


def _photos(folder: Path) -> list[Path]:
    if not folder.is_dir():
        raise SystemExit(f"No existe la carpeta de fotos: {folder}")
    photos = sorted(path for path in folder.iterdir() if path.suffix.lower() in IMAGE_SUFFIXES)
    if not photos:
        raise SystemExit(f"No hay fotos .jpg, .jpeg ni .png en {folder}")
    return photos


def _print_summaries(summaries: list[RecordingSummary]) -> None:
    print(f"{'archivo':<40} {'palabras':>8} {'confianza':>9} {'orientación':>11}")
    for summary in summaries:
        confidence = "-" if summary.mean_confidence is None else f"{summary.mean_confidence:.3f}"
        print(
            f"{summary.file_name:<40} {summary.word_count:>8} {confidence:>9} "
            f"{summary.orientation:>11}"
        )


if __name__ == "__main__":
    main()
