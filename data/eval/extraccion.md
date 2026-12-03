# Exactitud de la extracción de campos (paso 6, parte 1)

Medido el 02/12/2026 con `tools/eval_extraction.py` sobre respuestas reales
de Google Vision (imagen con CLAHE, la que manda el pipeline). Las grabaciones y los
valores correctos quedan fuera del repositorio: acá van solo números agregados.

- **Ajuste:** fotos que se miraron para escribir y corregir los patrones. Incluye los 3
  tickets reales de ajuste: sí se usaron para ajustar.
- **Prueba:** fotos que no se miraron mientras se ajustaba. Se midieron una sola vez, al
  final, con los patrones ya congelados. Son todas las fotos de las facturas sintéticas
  06635-00019036, 07025-00019657, 08792-00003961, 08945-00002164, 09261-00011059 y los tickets reales
  real-carrefour, real-el-chanar.
- Un campo está bien si coincide exactamente con el valor correcto en el formato del
  contrato. Si el valor correcto está vacío (un ticket sin CAE), está bien solo si no se
  extrajo nada. La letra solo se evalúa en las sintéticas: el CSV de tickets no la trae.
- "Movidas o borrosas": variantes de foto `movida` y `borrosa` del set sintético;
  "legibles", todas las demás (normal, ángulo, fondo, sombra, flash, etc.).
- Los importes no se extraen todavía (parte 2).

## Ajuste

| Campo | Total (31 fotos) | Sintéticas (28 fotos) | Sintéticas legibles (20 fotos) | Sintéticas movidas o borrosas (8 fotos) | Reales (3 fotos) |
|---|---|---|---|---|---|
| cuit | 25/31 (81 %) | 22/28 (79 %) | 19/20 (95 %) | 3/8 (38 %) | 3/3 (100 %) |
| letra | 26/28 (93 %) | 26/28 (93 %) | 20/20 (100 %) | 6/8 (75 %) | — |
| codigo | 29/31 (94 %) | 26/28 (93 %) | 20/20 (100 %) | 6/8 (75 %) | 3/3 (100 %) |
| punto_venta | 27/31 (87 %) | 24/28 (86 %) | 20/20 (100 %) | 4/8 (50 %) | 3/3 (100 %) |
| numero | 26/31 (84 %) | 23/28 (82 %) | 20/20 (100 %) | 3/8 (38 %) | 3/3 (100 %) |
| fecha | 25/31 (81 %) | 22/28 (79 %) | 19/20 (95 %) | 3/8 (38 %) | 3/3 (100 %) |
| cae | 26/31 (84 %) | 23/28 (82 %) | 20/20 (100 %) | 3/8 (38 %) | 3/3 (100 %) |
| cae_vencimiento | 27/31 (87 %) | 24/28 (86 %) | 20/20 (100 %) | 4/8 (50 %) | 3/3 (100 %) |
| todos los campos bien | 22/31 (71 %) | 19/28 (68 %) | 18/20 (90 %) | 1/8 (12 %) | 3/3 (100 %) |

## Prueba

| Campo | Total (17 fotos) | Sintéticas (15 fotos) | Sintéticas legibles (10 fotos) | Sintéticas movidas o borrosas (5 fotos) | Reales (2 fotos) |
|---|---|---|---|---|---|
| cuit | 13/17 (76 %) | 11/15 (73 %) | 10/10 (100 %) | 1/5 (20 %) | 2/2 (100 %) |
| letra | 13/15 (87 %) | 13/15 (87 %) | 10/10 (100 %) | 3/5 (60 %) | — |
| codigo | 15/17 (88 %) | 13/15 (87 %) | 10/10 (100 %) | 3/5 (60 %) | 2/2 (100 %) |
| punto_venta | 12/17 (71 %) | 11/15 (73 %) | 10/10 (100 %) | 1/5 (20 %) | 1/2 (50 %) |
| numero | 12/17 (71 %) | 11/15 (73 %) | 10/10 (100 %) | 1/5 (20 %) | 1/2 (50 %) |
| fecha | 12/17 (71 %) | 10/15 (67 %) | 10/10 (100 %) | 0/5 (0 %) | 2/2 (100 %) |
| cae | 13/17 (76 %) | 11/15 (73 %) | 10/10 (100 %) | 1/5 (20 %) | 2/2 (100 %) |
| cae_vencimiento | 14/17 (82 %) | 12/15 (80 %) | 10/10 (100 %) | 2/5 (40 %) | 2/2 (100 %) |
| todos los campos bien | 11/17 (65 %) | 10/15 (67 %) | 10/10 (100 %) | 0/5 (0 %) | 1/2 (50 %) |

## Cómo repetirlo

```
python tools/eval_extraction.py <grabaciones-vision> --facturas <facturas.json> --tickets <esperados-tickets-reales.csv> --conjunto todos --markdown ../../data/eval/extraccion.md
```
