"""Mide la exactitud de la extracción de campos sobre grabaciones de Google Vision (paso 6, D50).

Uso (con el .venv del verificador):
    python tools/eval_extraction.py <carpeta_grabaciones> --facturas <facturas.json>
        --tickets <esperados.csv> [--conjunto ajuste|prueba|todos] [--markdown <extraccion.md>]

Busca las grabaciones (<nombre>.json de tools/record_vision.py) en la carpeta y sus subcarpetas.
Una foto sintética se llama <documento_id>_<variante> y sus valores correctos salen de
facturas.json; un ticket real se llama real-<comercio> y los suyos salen del CSV (separado por ";").

Las fotos de prueba (TEST_INVOICES y TEST_TICKETS) no se usan para ajustar los patrones: con
--conjunto ajuste, el valor por defecto, ni se abren. En la consola imprime ✓/✗ por foto y por
campo, sin valores. Con --markdown escribe solo números agregados (exactitud por campo), así que
puede entrar al repositorio; exige --conjunto todos.
"""

import argparse
import csv
import json
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from verifier.extraction.fields import ExtractedFields, extract_fields
from verifier.ocr.vision_response import parse_vision_response

TEST_INVOICES = frozenset(
    {"07025-00019657", "08792-00003961", "08945-00002164", "09261-00011059", "06635-00019036"}
)
TEST_TICKETS = frozenset({"real-carrefour", "real-el-chanar"})
TICKET_PREFIX = "real-"
TUNING_SET = "ajuste"
TEST_SET = "prueba"
ALL_SETS = "todos"
SYNTHETIC = "sintéticas"
REAL = "reales"
BLURRED_VARIANTS = frozenset({"movida", "borrosa"})  # variantes de foto del set sintético
# Nombre del campo en la tabla → atributo de ExtractedFields.
FIELDS = {
    "cuit": "cuit",
    "letra": "receipt_letter",
    "codigo": "receipt_type",
    "punto_venta": "point_of_sale",
    "numero": "receipt_number",
    "fecha": "date",
    "cae": "cae",
    "cae_vencimiento": "cae_expiration",
}
Expected = dict[str, str | None]  # un campo ausente no se evalúa (el CSV no trae la letra)


@dataclass(frozen=True)
class PhotoResult:
    """Qué campos salieron bien en una foto: True, False, o ausente si no se evalúa."""

    name: str
    evaluation_set: str
    origin: str
    correct: dict[str, bool]


def main() -> None:
    arguments = _parse_arguments()
    if arguments.markdown is not None and arguments.conjunto != ALL_SETS:
        raise SystemExit("--markdown necesita --conjunto todos: reporta ajuste y prueba juntos")
    results = evaluate(arguments)
    _print_photos(results)
    _print_summary(results)
    if arguments.markdown is not None:
        # newline="\n": en Windows, write_text pasaría a CRLF y el repositorio usa LF.
        arguments.markdown.write_text(
            render_markdown(results, _command(arguments)), encoding="utf-8", newline="\n"
        )
        print(f"Escrito {arguments.markdown}")


def evaluate(arguments: argparse.Namespace) -> list[PhotoResult]:
    """Compara lo extraído de cada grabación del conjunto pedido con sus valores correctos."""
    invoices = _expected_invoices(arguments.facturas)
    tickets = _expected_tickets(arguments.tickets, arguments.conjunto)
    results = []
    for recording in _recordings(arguments.grabaciones, arguments.conjunto):
        expected = _expected_for(recording.stem, invoices, tickets)
        if expected is None:
            print(f"{recording.stem}: sin valores correctos, se saltea")
            continue
        extracted = extract_fields(_ocr_text(recording))
        results.append(_photo_result(recording.stem, expected, extracted))
    return results


def evaluation_set_of(name: str) -> str:
    """ajuste o prueba, según el nombre de la foto."""
    if name in TEST_TICKETS or name.split("_")[0] in TEST_INVOICES:
        return TEST_SET
    return TUNING_SET


def _recordings(folder: Path, chosen_set: str) -> Iterator[Path]:
    if not folder.is_dir():
        raise SystemExit(f"No existe la carpeta de grabaciones: {folder}")
    for recording in sorted(folder.rglob("*.json"), key=lambda path: path.stem):
        if chosen_set in (ALL_SETS, evaluation_set_of(recording.stem)):
            yield recording


def _ocr_text(recording: Path) -> Any:
    document = json.loads(recording.read_text(encoding="utf-8"))
    return parse_vision_response(document["respuesta_ocr"])


def _expected_for(
    name: str, invoices: dict[str, Expected], tickets: dict[str, Expected]
) -> Expected | None:
    if name.startswith(TICKET_PREFIX):
        return tickets.get(name)
    return invoices.get(name.split("_")[0])


def _expected_invoices(path: Path) -> dict[str, Expected]:
    """Valores correctos de las facturas sintéticas, en el formato del contrato (D31, D32)."""
    invoices = json.loads(path.read_text(encoding="utf-8"))
    return {invoice["documento_id"]: _invoice_expected(invoice) for invoice in invoices}


def _invoice_expected(invoice: dict[str, Any]) -> Expected:
    authorization = invoice["autorizacion"]
    return {
        "cuit": invoice["emisor"]["cuit"],
        "letra": invoice["tipo_comprobante"],
        "codigo": _without_leading_zeros(invoice["codigo_tipo_comprobante"]),
        "punto_venta": _without_leading_zeros(invoice["punto_de_venta"]),
        "numero": _without_leading_zeros(invoice["numero_comprobante"]),
        "fecha": invoice["fecha_emision"],
        "cae": authorization["codigo"],
        "cae_vencimiento": authorization["vencimiento"],
    }


def _expected_tickets(path: Path, chosen_set: str) -> dict[str, Expected]:
    """Valores correctos de los tickets reales; en el ajuste no se guardan los de prueba."""
    with path.open(encoding="utf-8", newline="") as file:
        rows = list(csv.DictReader(file, delimiter=";"))
    tickets = {}
    for row in rows:
        name = Path(row["foto"]).stem
        if chosen_set == TUNING_SET and name in TEST_TICKETS:
            continue
        tickets[name] = _ticket_expected(row)
    return tickets


def _ticket_expected(row: dict[str, str]) -> Expected:
    return {
        "cuit": row["cuit_emisor"] or None,
        "codigo": _without_leading_zeros(row["tipo_comprobante"]),
        "punto_venta": _without_leading_zeros(row["punto_venta"]),
        "numero": _without_leading_zeros(row["numero_comprobante"]),
        "fecha": row["fecha"] or None,
        "cae": row["cae"] or None,
        "cae_vencimiento": row["cae_vencimiento"] or None,
    }


def _without_leading_zeros(value: str | int | None) -> str | None:
    if value is None or value == "":
        return None
    return str(int(value))


def _photo_result(name: str, expected: Expected, extracted: ExtractedFields) -> PhotoResult:
    """Un campo está bien si coincide; si el correcto es nulo, solo si tampoco se extrajo nada."""
    correct = {
        field: getattr(extracted, attribute).value == expected[field]
        for field, attribute in FIELDS.items()
        if field in expected
    }
    origin = REAL if name.startswith(TICKET_PREFIX) else SYNTHETIC
    return PhotoResult(name, evaluation_set_of(name), origin, correct)


def accuracy_rows(results: list[PhotoResult]) -> list[tuple[str, int, int]]:
    """Por campo: cuántas fotos lo tienen bien y en cuántas se evaluó."""
    rows = []
    for field in FIELDS:
        evaluated = [result.correct[field] for result in results if field in result.correct]
        rows.append((field, sum(evaluated), len(evaluated)))
    return rows


def all_correct_count(results: list[PhotoResult]) -> int:
    return sum(all(result.correct.values()) for result in results)


def render_markdown(results: list[PhotoResult], command: str) -> str:
    """El informe para data/eval/extraccion.md: solo números agregados, ajuste y prueba aparte."""
    tuning = [result for result in results if result.evaluation_set == TUNING_SET]
    test = [result for result in results if result.evaluation_set == TEST_SET]
    lines = [
        *_markdown_introduction(),
        *_markdown_set("Ajuste", tuning),
        *_markdown_set("Prueba", test),
        "## Cómo repetirlo",
        "",
        "```",
        command,
        "```",
        "",
    ]
    return "\n".join(lines)


def _markdown_introduction() -> list[str]:
    return [
        "# Exactitud de la extracción de campos (paso 6, parte 1)",
        "",
        f"Medido el {date.today():%d/%m/%Y} con `tools/eval_extraction.py` sobre respuestas reales",
        "de Google Vision (imagen con CLAHE, la que manda el pipeline). Las grabaciones y los",
        "valores correctos quedan fuera del repositorio: acá van solo números agregados.",
        "",
        "- **Ajuste:** fotos que se miraron para escribir y corregir los patrones. Incluye los 3",
        "  tickets reales de ajuste: sí se usaron para ajustar.",
        "- **Prueba:** fotos que no se miraron mientras se ajustaba. Se midieron una sola vez, al",
        "  final, con los patrones ya congelados. Son todas las fotos de las facturas sintéticas",
        f"  {', '.join(sorted(TEST_INVOICES))} y los tickets reales",
        f"  {', '.join(sorted(TEST_TICKETS))}.",
        "- Un campo está bien si coincide exactamente con el valor correcto en el formato del",
        "  contrato. Si el valor correcto está vacío (un ticket sin CAE), está bien solo si no se",
        "  extrajo nada. La letra solo se evalúa en las sintéticas: el CSV de tickets no la trae.",
        "- \"Movidas o borrosas\": variantes de foto `movida` y `borrosa` del set sintético;",
        "  \"legibles\", todas las demás (normal, ángulo, fondo, sombra, flash, etc.).",
        "- Los importes no se extraen todavía (parte 2).",
        "",
    ]


def _markdown_set(title: str, results: list[PhotoResult]) -> list[str]:
    synthetic = [result for result in results if result.origin == SYNTHETIC]
    blurred = [result for result in synthetic if _variant(result.name) in BLURRED_VARIANTS]
    legible = [result for result in synthetic if result not in blurred]
    real = [result for result in results if result.origin == REAL]
    columns = [
        ("Total", results),
        ("Sintéticas", synthetic),
        ("Sintéticas legibles", legible),
        ("Sintéticas movidas o borrosas", blurred),
        ("Reales", real),
    ]
    header = " | ".join(f"{name} ({len(group)} fotos)" for name, group in columns)
    lines = [f"## {title}", "", f"| Campo | {header} |", "|---|" + "---|" * len(columns)]
    per_column = [accuracy_rows(group) for _, group in columns]
    for index, field in enumerate(FIELDS):
        cells = " | ".join(_cell(*rows[index][1:]) for rows in per_column)
        lines.append(f"| {field} | {cells} |")
    totals = " | ".join(_cell(all_correct_count(group), len(group)) for _, group in columns)
    lines += [f"| todos los campos bien | {totals} |", ""]
    return lines


def _variant(name: str) -> str:
    """La variante de una foto sintética: "05903-00000062_movida" → "movida"."""
    return name.rsplit("_", 1)[-1]


def _cell(correct: int, evaluated: int) -> str:
    if evaluated == 0:
        return "—"
    return f"{correct}/{evaluated} ({100 * correct / evaluated:.0f} %)"


def _print_photos(results: list[PhotoResult]) -> None:
    print(f"{'foto':<32} {'conjunto':<8} " + " ".join(f"{field[:6]:>6}" for field in FIELDS))
    for result in results:
        marks = " ".join(f"{_mark(result.correct.get(field)):>6}" for field in FIELDS)
        print(f"{result.name:<32} {result.evaluation_set:<8} {marks}")


def _mark(correct: bool | None) -> str:
    if correct is None:
        return "-"
    return "✓" if correct else "✗"


def _print_summary(results: list[PhotoResult]) -> None:
    print(f"\nExactitud por campo ({len(results)} fotos):")
    for field, correct, evaluated in accuracy_rows(results):
        print(f"  {field:<16} {_cell(correct, evaluated)}")
    print(f"  {'todos bien':<16} {_cell(all_correct_count(results), len(results))}")


def _command(arguments: argparse.Namespace) -> str:
    return (
        "python tools/eval_extraction.py <grabaciones-vision> --facturas <facturas.json> "
        f"--tickets <esperados-tickets-reales.csv> --conjunto {arguments.conjunto} "
        "--markdown ../../data/eval/extraccion.md"
    )


def _parse_arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("grabaciones", type=Path, help="carpeta con las grabaciones de Vision")
    parser.add_argument("--facturas", type=Path, required=True, help="facturas.json del dataset")
    parser.add_argument("--tickets", type=Path, required=True, help="CSV de los tickets reales")
    parser.add_argument(
        "--conjunto", choices=[TUNING_SET, TEST_SET, ALL_SETS], default=TUNING_SET
    )
    parser.add_argument("--markdown", type=Path, help="dónde escribir el informe agregado")
    return parser.parse_args()


if __name__ == "__main__":
    main()
