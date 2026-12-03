"""CUIT del emisor: etiquetas y posición; el dígito verificador solo desempata (D50, S04).

CUITs inventados: 30712345671, 20123456786 y 27987654320 cumplen el dígito verificador;
30712345672 no.
"""

from verifier.extraction.issuer_cuit import extract_issuer_cuit


def issuer_cuit(full_text: str) -> str | None:
    found = extract_issuer_cuit(full_text)
    return None if found is None else found.value


def test_cuit_with_dashes_is_returned_without_them() -> None:
    assert issuer_cuit("COMERCIO INVENTADO\nCUIT: 30-71234567-1") == "30712345671"


def test_cuit_without_separators_is_read() -> None:
    assert issuer_cuit("CUIT: 30712345671") == "30712345671"


def test_cuit_separated_by_spaces_is_read() -> None:
    assert issuer_cuit("COMERCIO INVENTADO\n20 12345678 6\nIVA RESPONSABLE") == "20123456786"


def test_text_without_eleven_digits_is_not_a_candidate() -> None:
    assert issuer_cuit("Consumidor Final\nCUIT: 1--1") is None


def test_digits_inside_a_longer_number_are_not_a_cuit() -> None:
    assert issuer_cuit("1 x $100.00 / 779123456789") is None


def test_receiver_cuit_under_documento_is_discarded() -> None:
    text = "Emisor\nCUIT: 30712345671\nReceptor\nDocumento: CUIT 20123456786"

    assert issuer_cuit(text) == "30712345671"


def test_receiver_cuit_is_discarded_even_when_it_comes_first() -> None:
    text = "Cliente: CUIT 20123456786\nCOMERCIO INVENTADO\nCUIT 30-71234567-1"

    assert issuer_cuit(text) == "30712345671"


def test_only_receiver_cuit_gives_no_issuer() -> None:
    assert issuer_cuit("Receptor\nDocumento: CUIT 20123456786") is None


def test_cuit_near_gross_income_wins_over_an_earlier_one_without_titles() -> None:
    text = "20-12345678-6\nCOMERCIO INVENTADO\n30-71234567-1\nIngresos Brutos: 901-123456-7"

    assert issuer_cuit(text) == "30712345671"


def test_cuit_near_start_of_activities_wins() -> None:
    text = "27-98765432-0\nCOMERCIO INVENTADO\n30-71234567-1\nInicio de Actividades: 01/02/2010"

    assert issuer_cuit(text) == "30712345671"


def test_check_digit_breaks_a_tie_between_unlabeled_cuits() -> None:
    text = "30-71234567-2\nCOMERCIO INVENTADO\n20-12345678-6"

    assert issuer_cuit(text) == "20123456786"


def test_issuer_chosen_by_label_is_returned_even_with_a_wrong_check_digit() -> None:
    text = "CUIT: 30-71234567-2\nIngresos Brutos: 901-123456-7\nReceptor\nCUIT: 20123456786"

    assert issuer_cuit(text) == "30712345672"


def test_without_labels_or_valid_digit_the_first_cuit_wins() -> None:
    text = "30-71234567-2\nCOMERCIO INVENTADO\n20-12345678-7"

    assert issuer_cuit(text) == "30712345672"
