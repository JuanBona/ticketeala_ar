"""QR fiscales sintéticos para los tests: el JSON de ARCA y la URL que lo lleva en base64."""

import base64
import json
from typing import Any

ARCA_HOST = "www.arca.gob.ar"
ARCA_QR_PATH = "/fe/qr/"


def synthetic_arca_json() -> dict[str, Any]:
    """El JSON del QR del ejemplo de 12.5 (resultado-verificado.json); datos sintéticos."""
    return {
        "ver": 1,
        "fecha": "2026-10-25",
        "cuit": 30111111118,
        "ptoVta": 3,
        "tipoCmp": 1,
        "nroCmp": 1234,
        "importe": 48320.0,
        "moneda": "PES",
        "ctz": 1,
        "tipoDocRec": 80,
        "nroDocRec": 30222222229,
        "tipoCodAut": "E",
        "codAut": 76432109876543,
    }


def arca_qr_url(arca_json: dict[str, Any], host: str = ARCA_HOST) -> str:
    """La URL que codifica el QR: {URL}?p={JSON en base64}, como pide la especificación de ARCA."""
    return qr_url_with_parameter(base64.b64encode(json.dumps(arca_json).encode()).decode(), host)


def qr_url_with_parameter(parameter: str, host: str = ARCA_HOST) -> str:
    """Una URL con el formato de ARCA y el parámetro p dado tal cual, para probar p rotos."""
    return f"https://{host}{ARCA_QR_PATH}?p={parameter}"
