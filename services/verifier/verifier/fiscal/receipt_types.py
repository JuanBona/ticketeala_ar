"""Códigos de ARCA del tipo de comprobante: clase A para S06 (D18, D32, D38) y código por clase y
letra para la extracción (D50).

Fuente: ARCA, "Tablas del SISTEMA" del Libro IVA Digital, punto 3 "Tipo de Comprobante"
(https://www.afip.gob.ar/iva/documentos/Libro-IVA-Digital-Tablas-del-Sistema.pdf, PDF del
26/02/2025). La tabla lleva ceros a la izquierda; acá van sin ellos, como tipoCmp del QR y D32.

Clase A para S06, filas tal como figuran:

    001  FACTURAS A
    002  NOTAS DE DEBITO A
    003  NOTAS DE CREDITO A
    004  RECIBOS A
    005  NOTAS DE VENTA AL CONTADO A
    081  TIQUE FACTURA A CONTROLADORES FISCALES
    112  TIQUE NOTA DE CREDITO A
    115  TIQUE NOTA DE DEBITO A
    201  FACTURA DE CRÉDITO ELECTRÓNICA MIPYMES (FCE) A
    202  NOTA DE DÉBITO ELECTRÓNICA MIPYMES (FCE) A
    203  NOTA DE CRÉDITO ELECTRÓNICA MIPYMES (FCE) A

Son los comprobantes clase A con IVA discriminado que puede rendir un viajero. Quedan afuera:
- las liquidaciones y comprobantes sectoriales clase A (pesca, granos, tabaco, avícola, pecuario,
  ej.: 023, 024, 027, 060, 063, 150, 157);
- 017 (liquidación de servicios públicos clase A);
- 034 y 039 (comprobantes A genéricos de la R.G. 1415, sin un formato fijo de conceptos);
- la clase M (051 a 059 y 118 a 120): D18 habla de factura A.

Para deducir el código de un comprobante que imprime la clase y la letra pero no el código (D50),
además de 001 a 004 y 081 se usan estas filas, tal como figuran:

    006  FACTURAS B                 011  FACTURAS C
    007  NOTAS DE DEBITO B          012  NOTAS DE DEBITO C
    008  NOTAS DE CREDITO B         013  NOTAS DE CREDITO C
    009  RECIBOS B                  015  RECIBOS C
    082  TIQUE - FACTURA B          111  TIQUE FACTURA C
"""

from enum import StrEnum

CLASS_A_CODES: frozenset[str] = frozenset(
    {"1", "2", "3", "4", "5", "81", "112", "115", "201", "202", "203"}
)


class ReceiptKind(StrEnum):
    """Clase de comprobante tal como se imprime, sin tildes y en minúsculas."""

    INVOICE = "factura"
    DEBIT_NOTE = "nota de debito"
    CREDIT_NOTE = "nota de credito"
    RECEIPT = "recibo"
    TICKET_INVOICE = "tique factura"


ARCA_CODES_BY_KIND_AND_LETTER: dict[tuple[ReceiptKind, str], str] = {
    (ReceiptKind.INVOICE, "A"): "1",
    (ReceiptKind.DEBIT_NOTE, "A"): "2",
    (ReceiptKind.CREDIT_NOTE, "A"): "3",
    (ReceiptKind.RECEIPT, "A"): "4",
    (ReceiptKind.INVOICE, "B"): "6",
    (ReceiptKind.DEBIT_NOTE, "B"): "7",
    (ReceiptKind.CREDIT_NOTE, "B"): "8",
    (ReceiptKind.RECEIPT, "B"): "9",
    (ReceiptKind.INVOICE, "C"): "11",
    (ReceiptKind.DEBIT_NOTE, "C"): "12",
    (ReceiptKind.CREDIT_NOTE, "C"): "13",
    (ReceiptKind.RECEIPT, "C"): "15",
    (ReceiptKind.TICKET_INVOICE, "A"): "81",
    (ReceiptKind.TICKET_INVOICE, "B"): "82",
    (ReceiptKind.TICKET_INVOICE, "C"): "111",
}

LETTERS_BY_ARCA_CODE: dict[str, str] = {
    code: letter for (_, letter), code in ARCA_CODES_BY_KIND_AND_LETTER.items()
}
