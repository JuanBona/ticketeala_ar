"""Fechas del comprobante: formatos argentinos e ISO, y cuál es la de emisión (D50)."""

from verifier.extraction.receipt_dates import extract_issue_date


def issue_date(full_text: str) -> str | None:
    found = extract_issue_date(full_text)
    return None if found is None else found.value


def test_slash_date_is_day_first() -> None:
    assert issue_date("Fecha: 09/04/2026") == "2026-04-09"


def test_dotted_date_is_read() -> None:
    assert issue_date("Fecha: 07.08.2026") == "2026-08-07"


def test_two_digit_year_is_in_the_two_thousands() -> None:
    assert issue_date("Fecha: 05-03-26") == "2026-03-05"


def test_iso_date_is_read() -> None:
    assert issue_date("Fecha: 2026-06-15") == "2026-06-15"


def test_utc_timestamp_is_moved_to_argentine_time() -> None:
    assert issue_date("Fecha: 2026-06-15T02:30:00.000Z") == "2026-06-14"


def test_utc_timestamp_split_across_lines_is_read() -> None:
    assert issue_date("Fecha: 2026-06-15T03\n00:00.000Z") == "2026-06-15"


def test_impossible_date_is_discarded() -> None:
    assert issue_date("Fecha: 31/02/2026") is None


def test_date_on_the_line_below_the_label_is_read_without_the_time() -> None:
    assert issue_date("FECHA HORA\n07.08.2026 10:30") == "2026-08-07"


def test_date_two_lines_below_the_label_is_read() -> None:
    assert issue_date("FECHA\nHORA\n07.08.2026\n10:30") == "2026-08-07"


def test_labeled_date_wins_over_an_earlier_unlabeled_one() -> None:
    assert issue_date("Ref 01/01/2026\nFecha: 09/04/2026") == "2026-04-09"


def test_cae_expiration_is_not_the_issue_date() -> None:
    assert issue_date("Vencimiento CAE: 19/04/2026\nFecha: 09/04/2026") == "2026-04-09"


def test_payment_due_date_is_not_the_issue_date() -> None:
    assert issue_date("Vto. pago: 30/04/2026\n09/04/2026") == "2026-04-09"


def test_billing_period_is_not_the_issue_date() -> None:
    assert issue_date("Periodo: 01/03/2026 31/03/2026\nFecha: 09/04/2026") == "2026-04-09"


def test_start_of_activities_is_not_the_issue_date() -> None:
    assert issue_date("Fecha Inicio Actividad 01/02/2010\nFecha: 09/04/2026") == "2026-04-09"


def test_abbreviated_start_of_activities_is_not_the_issue_date() -> None:
    assert issue_date("Ini. act. 01/02/2010\n09/04/2026") == "2026-04-09"


def test_factura_above_the_date_does_not_skip_it() -> None:
    # "FACTURA" contiene "act", pero la exclusión es por palabra entera.
    assert issue_date("FACTURA B\n09/04/2026") == "2026-04-09"


def test_without_labels_the_first_date_not_excluded_wins() -> None:
    assert issue_date("FACTURA\n09/04/2026\nN°\n01/02/2010") == "2026-04-09"


def test_text_without_dates_gives_no_date() -> None:
    assert issue_date("COMERCIO INVENTADO") is None
