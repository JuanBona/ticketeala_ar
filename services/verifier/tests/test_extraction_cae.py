"""CAE (14 dígitos después de su etiqueta) y su vencimiento (12.5, D50). Valores inventados."""

from verifier.extraction.cae import extract_cae, extract_cae_expiration


def cae(full_text: str) -> str | None:
    found = extract_cae(full_text)
    return None if found is None else found.value


def cae_expiration(full_text: str) -> str | None:
    found = extract_cae_expiration(full_text)
    return None if found is None else found.value


def test_cae_after_its_label_is_read() -> None:
    assert cae("CAE: 71234567890123") == "71234567890123"


def test_cae_with_number_sign_label_is_read() -> None:
    assert cae("CAE N°: 71234567890123") == "71234567890123"


def test_cae_with_dotted_label_is_read() -> None:
    assert cae("C.A.E. 71234567890123") == "71234567890123"


def test_fourteen_digits_without_label_are_not_a_cae() -> None:
    assert cae("AID: A0000000031010\nEAN 71234567890123") is None


def test_cae_with_wrong_length_is_not_read() -> None:
    assert cae("CAE: 7123456789012") is None


def test_expiration_on_the_line_below_the_cae_is_read() -> None:
    assert cae_expiration("CAE 71234567890123\nVto: 19/04/2026") == "2026-04-19"


def test_expiration_labeled_with_cae_is_read() -> None:
    assert cae_expiration("Fecha de Vto. de CAE: 19/04/2026") == "2026-04-19"


def test_expiration_as_utc_timestamp_is_read_in_argentine_time() -> None:
    text = "CAE: 71234567890123\nFecha de vencimiento del CAE 2026-04-19T03\n00:00.000Z"

    assert cae_expiration(text) == "2026-04-19"


def test_payment_due_date_is_not_the_cae_expiration() -> None:
    text = "Vencimiento: 30/04/2026\nCAE: 71234567890123\nVencimiento CAE: 19/04/2026"

    assert cae_expiration(text) == "2026-04-19"


def test_issue_date_below_the_cae_is_not_its_expiration() -> None:
    assert cae_expiration("CAE: 71234567890123\nFecha: 09/04/2026") is None
