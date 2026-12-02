"""Códigos de moneda de ARCA convertidos a ISO 4217, para campos.moneda del resultado (D31).

Fuente: ARCA, Factura electrónica, "Tablas del sistema", tabla "Monedas"
(https://www.arca.gob.ar/fe/ayuda/tablas.asp, archivo "TABLA MONEDAS V.0 25082010.xls"). Es la
tabla que nombra la especificación del QR para el campo "moneda".

Solo van los códigos cuya moneda tiene hoy un código ISO 4217 vigente y sin dudas. Quedan afuera:
- 000 (otras monedas): no dice cuál es;
- las monedas que ya no existen: 003 a 008 (francos franceses, liras, pesetas, marcos alemanes,
  florines holandeses, francos belgas), 013 (escudos portugueses), 017 (chelines austríacos),
  022 (marcos finlandeses), 025 (dinar yugoslavo), 027 (dracma), 036 (sucre), 048 (francos belgas
  financieros), 050 (libras irlandesas) y 058 (ECU);
- 041 (derechos especiales de giro) y 049 (gramos de oro fino): no son monedas de pago;
- 023 (bolívar) y 028 (florín de las Antillas Holandesas): su código ISO cambió más de una vez y
  la tabla no dice cuál usa.
Con un código fuera de la tabla, la moneda del comprobante es la declarada, como sin QR (D31).

Algunos tickets reales traen en el QR el código ISO 4217 en vez del de ARCA ("ARS" en vez de
"PES"), aunque la especificación pide el de ARCA. Se acepta tal cual si es la moneda ISO de algún
código de la tabla; un código de tres letras desconocido sigue fuera.
"""

from collections.abc import Mapping

ARCA_TO_ISO_CURRENCY: Mapping[str, str] = {
    "PES": "ARS",  # PESOS
    "DOL": "USD",  # Dólar ESTADOUNIDENSE
    "002": "USD",  # Dólar EEUU LIBRE
    "009": "CHF",  # FRANCOS SUIZOS
    "010": "MXN",  # PESOS MEJICANOS
    "011": "UYU",  # PESOS URUGUAYOS
    "012": "BRL",  # REAL
    "014": "DKK",  # CORONAS DANESAS
    "015": "NOK",  # CORONAS NORUEGAS
    "016": "SEK",  # CORONAS SUECAS
    "018": "CAD",  # Dólar CANADIENSE
    "019": "JPY",  # YENS
    "021": "GBP",  # LIBRA ESTERLINA
    "024": "CZK",  # CORONA CHECA
    "026": "AUD",  # Dólar AUSTRALIANO
    "029": "PYG",  # GUARANI
    "030": "ILS",  # SHEKEL (ISRAEL)
    "031": "BOB",  # PESO BOLIVIANO
    "032": "COP",  # PESO COLOMBIANO
    "033": "CLP",  # PESO CHILENO
    "034": "ZAR",  # RAND (SUDAFRICANO)
    "035": "PEN",  # NUEVO SOL PERUANO
    "040": "RON",  # LEI RUMANOS
    "042": "DOP",  # PESOS DOMINICANOS
    "043": "PAB",  # BALBOAS PANAMEÑAS
    "044": "NIO",  # CORDOBAS NICARAGÜENSES
    "045": "MAD",  # DIRHAM MARROQUÍES
    "046": "EGP",  # LIBRAS EGIPCIAS
    "047": "SAR",  # RIYALS SAUDITAS
    "051": "HKD",  # Dólar DE HONG KONG
    "052": "SGD",  # Dólar DE SINGAPUR
    "053": "JMD",  # Dólar DE JAMAICA
    "054": "TWD",  # Dólar DE TAIWAN
    "055": "GTQ",  # QUETZAL (GUATEMALTECOS)
    "056": "HUF",  # FORINT (HUNGRIA)
    "057": "THB",  # BAHT (TAILANDIA)
    "059": "KWD",  # DINAR KUWAITI
    "060": "EUR",  # EURO
    "061": "PLN",  # ZLTYS POLACOS
    "062": "INR",  # RUPIAS HINDÚES
    "063": "HNL",  # LEMPIRAS HONDUREÑAS
    "064": "CNY",  # YUAN (Rep. Pop. China)
}


ISO_CURRENCIES = frozenset(ARCA_TO_ISO_CURRENCY.values())


def iso_currency(qr_code: str) -> str | None:
    """D31: el código ISO 4217 de la moneda del QR, o None si no está en la tabla.

    El QR puede traer el código de ARCA ("PES") o, en tickets que no cumplen la especificación,
    el ISO directo ("ARS").
    """
    if qr_code in ISO_CURRENCIES:
        return qr_code
    return ARCA_TO_ISO_CURRENCY.get(qr_code)
