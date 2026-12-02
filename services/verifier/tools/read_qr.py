"""Lee el QR fiscal de una carpeta de fotos, como el pipeline, para medir cuánto lee OpenCV.

Uso (con el .venv del verificador):
    python tools/read_qr.py <carpeta_fotos> [<carpeta_salida>]

Por foto busca QR en la imagen preprocesada (enderezada y con CLAHE, la que va al OCR) y en la foto
original, igual que el pipeline, y muestra cuántos QR leyó en cada una, a qué dominio apuntan, si
alguno es un QR fiscal de ARCA válido y, si no, por qué se ignoró. Al final, un resumen: fotos con
algún QR (aunque no sea de ARCA) y fotos con QR de ARCA. Con carpeta de salida, además qr.csv.

Del QR solo se muestra el dominio, no la URL: trae CUIT, importe y CAE del comprobante.
La carpeta de salida tiene que estar fuera del repositorio: las fotos reales no se suben.
"""

import argparse
import csv
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from verifier.fiscal.qr import FiscalQr, NotFiscalQrError, find_qr_texts, parse_fiscal_qr
from verifier.image.base import Image
from verifier.image.paper import find_paper
from verifier.image.preprocess import enhance_contrast, straighten_receipt
from verifier.pipeline import decode_image

REPOSITORY_ROOT = Path(__file__).resolve().parents[3]
IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png"}
TABLE_FILE_NAME = "qr.csv"
TABLE_COLUMNS = (
    "archivo",
    "qr_preprocesada",
    "qr_original",
    "dominios",
    "arca",
    "arca_en",
    "tipo_comprobante",
    "moneda",
    "motivo",
)
PREPROCESSED = "preprocesada"
ORIGINAL = "original"
NOT_A_URL = "(no es una URL)"


@dataclass(frozen=True)
class Attempt:
    """Lo que se leyó en una de las dos imágenes: los textos de los QR y el QR de ARCA, si hay."""

    name: str
    texts: list[str]
    fiscal_qr: FiscalQr | None
    ignored_reasons: list[str]


@dataclass(frozen=True)
class PhotoReading:
    file_name: str
    preprocessed: Attempt
    original: Attempt

    @property
    def fiscal_attempt(self) -> Attempt | None:
        """El intento que usaría el pipeline: primero la preprocesada, después la original."""
        for attempt in (self.preprocessed, self.original):
            if attempt.fiscal_qr is not None:
                return attempt
        return None

    @property
    def found_any_qr(self) -> bool:
        return bool(self.preprocessed.texts or self.original.texts)


def main() -> None:
    arguments = _parse_arguments()
    readings = [read_photo(photo) for photo in _photos(arguments.photos)]
    _print_table(readings)
    _print_summary(readings)
    if arguments.output is not None:
        _require_outside_repository(arguments.output)
        arguments.output.mkdir(parents=True, exist_ok=True)
        _write_table(readings, arguments.output / TABLE_FILE_NAME)
        print(f"\nTabla guardada en {arguments.output / TABLE_FILE_NAME}")


def read_photo(photo_path: Path) -> PhotoReading:
    """Las dos lecturas del pipeline (UC-02 paso 6): imagen preprocesada y foto original."""
    photo = decode_image(photo_path.read_bytes())
    preprocessed = enhance_contrast(straighten_receipt(photo, find_paper(photo)).image)
    return PhotoReading(
        file_name=photo_path.name,
        preprocessed=_attempt(PREPROCESSED, preprocessed),
        original=_attempt(ORIGINAL, photo),
    )


def _attempt(name: str, image: Image) -> Attempt:
    texts = find_qr_texts(image)
    fiscal_qr = None
    ignored_reasons = []
    for text in texts:
        try:
            fiscal_qr = parse_fiscal_qr(text)
            break
        except NotFiscalQrError as error:
            ignored_reasons.append(str(error))
    return Attempt(name, texts, fiscal_qr, ignored_reasons)


def _parse_arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("photos", type=Path, help="carpeta con las fotos (.jpg, .jpeg, .png)")
    parser.add_argument(
        "output", type=Path, nargs="?", help="carpeta para qr.csv, fuera del repositorio"
    )
    return parser.parse_args()


def _require_outside_repository(output: Path) -> None:
    """La tabla habla de comprobantes reales: no puede quedar adentro del repositorio."""
    resolved = output.resolve()
    if resolved.is_relative_to(REPOSITORY_ROOT):
        raise SystemExit(
            f"La carpeta de salida {resolved} está dentro del repositorio ({REPOSITORY_ROOT}). "
            "Elegí una carpeta fuera del repositorio."
        )


def _photos(folder: Path) -> list[Path]:
    if not folder.is_dir():
        raise SystemExit(f"No existe la carpeta de fotos: {folder}")
    photos = sorted(path for path in folder.iterdir() if path.suffix.lower() in IMAGE_SUFFIXES)
    if not photos:
        raise SystemExit(f"No hay fotos .jpg, .jpeg ni .png en {folder}")
    return photos


def _row(reading: PhotoReading) -> list[str]:
    """Una fila de la tabla, igual en pantalla y en qr.csv."""
    fiscal_attempt = reading.fiscal_attempt
    fiscal_qr = None if fiscal_attempt is None else fiscal_attempt.fiscal_qr
    return [
        reading.file_name,
        str(len(reading.preprocessed.texts)),
        str(len(reading.original.texts)),
        " ".join(sorted(_hosts(reading))) or "-",
        "si" if fiscal_qr is not None else "no",
        "-" if fiscal_attempt is None else fiscal_attempt.name,
        "-" if fiscal_qr is None else fiscal_qr.receipt_type,
        "-" if fiscal_qr is None else (fiscal_qr.currency or "fuera de la tabla"),
        "" if fiscal_qr is not None else _ignored_reason(reading),
    ]


def _hosts(reading: PhotoReading) -> set[str]:
    texts = reading.preprocessed.texts + reading.original.texts
    return {urlsplit(text.strip()).hostname or NOT_A_URL for text in texts}


def _ignored_reason(reading: PhotoReading) -> str:
    reasons = reading.preprocessed.ignored_reasons + reading.original.ignored_reasons
    if reasons:
        return "; ".join(dict.fromkeys(reasons))
    return "no se encontró ningún QR"


def _print_table(readings: list[PhotoReading]) -> None:
    print(" | ".join(TABLE_COLUMNS))
    for reading in readings:
        print(" | ".join(_row(reading)))


def _print_summary(readings: list[PhotoReading]) -> None:
    """Cuánto lee OpenCV: fotos con algún QR, en qué imagen, y cuántas con QR de ARCA."""
    with_any_qr = [reading for reading in readings if reading.found_any_qr]
    only_original = [reading for reading in with_any_qr if not reading.preprocessed.texts]
    with_arca = [reading for reading in readings if reading.fiscal_attempt is not None]
    print(f"\nFotos: {len(readings)}")
    print(f"Con algún QR (aunque no sea de ARCA): {len(with_any_qr)}")
    print(f"  leído en la preprocesada: {len(with_any_qr) - len(only_original)}")
    print(f"  leído solo en la original: {len(only_original)}")
    print(f"Con QR de ARCA válido: {len(with_arca)}")


def _write_table(readings: list[PhotoReading], path: Path) -> None:
    with path.open("w", newline="", encoding="utf-8") as table:
        writer = csv.writer(table)
        writer.writerow(TABLE_COLUMNS)
        writer.writerows(_row(reading) for reading in readings)


if __name__ == "__main__":
    main()
