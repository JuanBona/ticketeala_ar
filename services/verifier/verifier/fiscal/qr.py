"""Lee el QR fiscal de ARCA de la foto del comprobante (12.5, etapa 2; UC-02 paso 6).

Especificación: ARCA, "Especificaciones del QR incluido en las facturas electrónicas", versión 1
del JSON (https://www.afip.gob.ar/fe/qr/documentos/QRespecificaciones.pdf, consultada el
25/11/2026):

    El código QR deberá codificar el siguiente texto: {URL}?p={DATOS_CMPBASE64}
    {URL}=https://www.arca.gob.ar/fe/qr/
    {DATOS_CMPBASE64}=JSON con datos del comprobante codificado en Base64

El ejemplo del mismo documento usa https://www.afip.gob.ar/fe/qr/, el dominio anterior, y las
facturas emitidas antes del cambio de nombre lo siguen trayendo: se aceptan los dos.
Campos OBLIGATORIOS del JSON: ver, fecha (AAAA-MM-DD), cuit, ptoVta, tipoCmp, nroCmp, importe,
moneda (3 caracteres, tabla de monedas de ARCA), ctz, tipoCodAut ("E" CAE, "A" CAEA) y codAut.
DE CORRESPONDER: tipoDocRec y nroDocRec.

Un QR de otro dominio, un p que no es base64 o un JSON roto se ignoran, como si no hubiera QR:
nunca interrumpen la verificación.
"""

import base64
import binascii
import json
import logging
import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from typing import Any
from urllib.parse import unquote, urlsplit

import cv2

from verifier.fiscal.currencies import iso_currency
from verifier.image.base import Image

logger = logging.getLogger(__name__)

ARCA_DOMAINS = ("arca.gob.ar", "afip.gob.ar")
URL_SCHEMES = ("https", "http")
DATA_PARAMETER = "p"
MANDATORY_FIELDS = (
    "ver",
    "fecha",
    "cuit",
    "ptoVta",
    "tipoCmp",
    "nroCmp",
    "importe",
    "moneda",
    "ctz",
    "tipoCodAut",
    "codAut",
)
RECEIPT_TYPE_PATTERN = re.compile(r"^[0-9]{1,3}$")  # "Numérico hasta 3 dígitos"
CURRENCY_CODE_LENGTH = 3
BASE64_BLOCK = 4
URL_SAFE_TO_STANDARD = str.maketrans("-_", "+/")
# El QR de un ticket real escaneado solo se leyó con la foto 1,5 veces más grande y
# interpolación cúbica: con lineal, o ampliando la imagen del OCR, no.
QR_ENLARGE_FACTOR = 1.5


class NotFiscalQrError(ValueError):
    """El texto del QR no es un QR fiscal de ARCA válido; el motivo va en el mensaje."""


@dataclass(frozen=True)
class FiscalQr:
    """El QR fiscal decodificado.

    arca_json es el JSON tal como lo define ARCA (Resultado.qr, VERIFICACION_COMPROBANTE.datos_qr).
    receipt_type es tipoCmp sin ceros a la izquierda (D32); currency, la moneda en ISO 4217, o
    None si el código de ARCA no está en la tabla (D31).
    """

    arca_json: dict[str, Any]
    receipt_type: str
    currency: str | None


def qr_search_images(ocr_image: Image, photo: Image) -> Iterator[Image]:
    """UC-02 paso 6: dónde se busca el QR, en orden: la imagen del OCR, la foto original y la foto
    ampliada.

    Es un generador: la ampliación solo se calcula si en las dos primeras no hubo QR de ARCA.
    """
    yield ocr_image
    yield photo
    yield cv2.resize(
        photo, None, fx=QR_ENLARGE_FACTOR, fy=QR_ENLARGE_FACTOR, interpolation=cv2.INTER_CUBIC
    )


def read_fiscal_qr(images: Iterable[Image]) -> FiscalQr | None:
    """UC-02 paso 6: el primer QR de ARCA válido, probando las imágenes en orden; None si no hay."""
    for image in images:
        for text in find_qr_texts(image):
            try:
                return parse_fiscal_qr(text)
            except NotFiscalQrError as error:
                logger.info("QR ignorado: %s", error)
    return None


def find_qr_texts(image: Image) -> list[str]:
    """Los textos de todos los QR legibles de la imagen.

    Se leen todos porque muchos tickets traen además el QR de un medio de pago. El detector Aruco
    de OpenCV lee QR que el detector clásico no decodifica según su contenido (el del ejemplo de
    12.5 falla con el clásico y no con este) y es más rápido en fotos de 12 MP.
    """
    found, texts, _, _ = cv2.QRCodeDetectorAruco().detectAndDecodeMulti(image)
    if not found:
        return []
    return [text for text in texts if text]


def parse_fiscal_qr(text: str) -> FiscalQr:
    """Interpreta el texto de un QR según la especificación de ARCA.

    Lanza NotFiscalQrError, con el motivo, si el texto no es un QR fiscal de ARCA válido.
    """
    parameter = _data_parameter(text)
    return fiscal_qr_from_arca_json(_json_from_base64(parameter))


def fiscal_qr_from_arca_json(arca_json: object) -> FiscalQr:
    """El QR a partir del JSON ya decodificado; NotFiscalQrError si no cumple la especificación."""
    if not isinstance(arca_json, dict):
        raise NotFiscalQrError(f"El JSON del QR no es un objeto: es {type(arca_json).__name__}")
    missing = ", ".join(field for field in MANDATORY_FIELDS if field not in arca_json)
    if missing:
        raise NotFiscalQrError(f"Al JSON del QR le faltan campos obligatorios: {missing}")
    return FiscalQr(
        arca_json=arca_json,
        receipt_type=_receipt_type(arca_json["tipoCmp"]),
        currency=iso_currency(_currency_code(arca_json["moneda"])),
    )


def _data_parameter(text: str) -> str:
    """El valor de p de una URL de ARCA, sin decodificar el base64."""
    url = urlsplit(text.strip())
    host = url.hostname or ""
    if url.scheme not in URL_SCHEMES or not _is_arca_host(host):
        raise NotFiscalQrError(f"El QR no es de ARCA: apunta a '{host or text[:40]}'")
    # parse_qs no sirve: convierte "+" en espacio y el base64 estándar usa "+".
    for pair in url.query.split("&"):
        name, separator, value = pair.partition("=")
        if separator and name == DATA_PARAMETER:
            return unquote(value)
    raise NotFiscalQrError(f"El QR de ARCA no trae el parámetro {DATA_PARAMETER}")


def _is_arca_host(host: str) -> bool:
    """El dominio de ARCA o un subdominio; el punto evita que pase 'afip.gob.ar.example.com'."""
    return any(host == domain or host.endswith(f".{domain}") for domain in ARCA_DOMAINS)


def _json_from_base64(parameter: str) -> object:
    """Decodifica p: base64 (con o sin relleno, alfabeto estándar o para URL) y después JSON."""
    compact = "".join(parameter.split()).translate(URL_SAFE_TO_STANDARD)
    padded = compact + "=" * (-len(compact) % BASE64_BLOCK)
    try:
        decoded = base64.b64decode(padded, validate=True)
    except binascii.Error as error:
        raise NotFiscalQrError(f"El parámetro p del QR no es base64: {error}") from error
    try:
        return json.loads(decoded.decode("utf-8"))
    except (ValueError, RecursionError) as error:
        raise NotFiscalQrError(f"El JSON del QR no se puede leer: {error}") from error


def _receipt_type(value: object) -> str:
    """D32: tipoCmp sin ceros a la izquierda ("001" y 1 dan "1")."""
    is_number_or_text = isinstance(value, int | str) and not isinstance(value, bool)
    text = str(value).strip() if is_number_or_text else ""
    if not RECEIPT_TYPE_PATTERN.match(text) or int(text) == 0:
        raise NotFiscalQrError(f"tipoCmp del QR no es un código de ARCA: {value!r}")
    return str(int(text))


def _currency_code(value: object) -> str:
    """La moneda del QR tal como la escribe ARCA (3 caracteres, ej.: PES)."""
    code = value.strip().upper() if isinstance(value, str) else ""
    if len(code) != CURRENCY_CODE_LENGTH:
        raise NotFiscalQrError(f"moneda del QR no es un código de 3 caracteres: {value!r}")
    return code
