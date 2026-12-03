"""Lectura del QR fiscal de ARCA: un QR ajeno o roto se ignora, como si no hubiera QR."""

import base64

import numpy as np
from fiscal_qr_samples import arca_qr_url, qr_url_with_parameter, synthetic_arca_json
from synthetic_images import PAPER_GRAY, SMALL_QR_MODULE_PIXELS, qr_code, side_by_side

from verifier.fiscal.qr import qr_search_images, read_fiscal_qr

BLANK_PAPER = np.full((300, 300, 3), PAPER_GRAY, np.uint8)


def test_valid_arca_qr_returns_the_arca_json_as_is() -> None:
    arca_json = synthetic_arca_json()

    fiscal_qr = read_fiscal_qr([qr_code(arca_qr_url(arca_json))])

    assert fiscal_qr is not None
    assert fiscal_qr.arca_json == arca_json


def test_afip_domain_is_also_accepted() -> None:
    url = arca_qr_url(synthetic_arca_json(), host="www.afip.gob.ar")

    assert read_fiscal_qr([qr_code(url)]) is not None


def test_arca_pesos_become_ars() -> None:
    arca_json = synthetic_arca_json() | {"moneda": "PES"}

    fiscal_qr = read_fiscal_qr([qr_code(arca_qr_url(arca_json))])

    assert fiscal_qr is not None
    assert fiscal_qr.currency == "ARS"


def test_iso_currency_code_in_the_qr_is_kept_as_is() -> None:
    arca_json = synthetic_arca_json() | {"moneda": "ARS"}  # así lo trae un ticket real

    fiscal_qr = read_fiscal_qr([qr_code(arca_qr_url(arca_json))])

    assert fiscal_qr is not None
    assert fiscal_qr.currency == "ARS"


def test_unknown_three_letter_currency_code_has_no_iso_currency() -> None:
    arca_json = synthetic_arca_json() | {"moneda": "XYZ"}

    fiscal_qr = read_fiscal_qr([qr_code(arca_qr_url(arca_json))])

    assert fiscal_qr is not None
    assert fiscal_qr.currency is None


def test_arca_currency_code_outside_the_table_has_no_iso_currency() -> None:
    arca_json = synthetic_arca_json() | {"moneda": "003"}  # francos franceses: ya no existen

    fiscal_qr = read_fiscal_qr([qr_code(arca_qr_url(arca_json))])

    assert fiscal_qr is not None
    assert fiscal_qr.currency is None


def test_receipt_type_loses_its_leading_zeros() -> None:
    arca_json = synthetic_arca_json() | {"tipoCmp": "001"}

    fiscal_qr = read_fiscal_qr([qr_code(arca_qr_url(arca_json))])

    assert fiscal_qr is not None
    assert fiscal_qr.receipt_type == "1"


def test_qr_from_another_domain_is_ignored() -> None:
    url = arca_qr_url(synthetic_arca_json(), host="surus.lat")

    assert read_fiscal_qr([qr_code(url)]) is None


def test_domain_that_only_starts_like_arca_is_ignored() -> None:
    url = arca_qr_url(synthetic_arca_json(), host="www.afip.gob.ar.example.com")

    assert read_fiscal_qr([qr_code(url)]) is None


def test_parameter_that_is_not_base64_is_ignored() -> None:
    url = qr_url_with_parameter("esto*no*es*base64")

    assert read_fiscal_qr([qr_code(url)]) is None


def test_broken_json_is_ignored() -> None:
    broken = base64.b64encode(b'{"ver": 1, "fecha": ').decode()

    assert read_fiscal_qr([qr_code(qr_url_with_parameter(broken))]) is None


def test_json_without_a_mandatory_field_is_ignored() -> None:
    arca_json = synthetic_arca_json()
    del arca_json["codAut"]

    assert read_fiscal_qr([qr_code(arca_qr_url(arca_json))]) is None


def test_photo_without_qr_has_no_fiscal_qr() -> None:
    assert read_fiscal_qr([BLANK_PAPER]) is None


def test_arca_qr_is_found_next_to_another_qr() -> None:
    # Muchos tickets traen además el QR de un medio de pago.
    payment_qr = qr_code("https://pago.example.com/abc")
    image = side_by_side(payment_qr, qr_code(arca_qr_url(synthetic_arca_json())))

    assert read_fiscal_qr([image]) is not None


def test_second_image_is_read_when_the_first_has_no_qr() -> None:
    images = [BLANK_PAPER, qr_code(arca_qr_url(synthetic_arca_json()))]

    assert read_fiscal_qr(images) is not None


def test_small_qr_is_not_read_in_the_photo_as_is() -> None:
    small_qr = qr_code(arca_qr_url(synthetic_arca_json()), SMALL_QR_MODULE_PIXELS)

    assert read_fiscal_qr([BLANK_PAPER, small_qr]) is None


def test_small_qr_is_read_in_the_enlarged_photo() -> None:
    small_qr = qr_code(arca_qr_url(synthetic_arca_json()), SMALL_QR_MODULE_PIXELS)

    fiscal_qr = read_fiscal_qr(qr_search_images(BLANK_PAPER, small_qr))

    assert fiscal_qr is not None
    assert fiscal_qr.arca_json == synthetic_arca_json()
