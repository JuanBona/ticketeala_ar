# Hoja de ruta del verificador

Orden de los pasos del plan aprobado para `services/verifier`. Cada paso es una sesión, una rama
y un PR. Se habla de "Paso N", no de "PR N", para no confundirlo con los números de GitHub.
La última columna es el paso de la sección "Motor" de `PROMPTS.md` que cubre cada uno.

| Paso | Estado | Rama | Incluye | Paso de PROMPTS.md |
|---|---|---|---|---|
| 1 | Hecho (PR #6) | `feat/verifier-contract` | `docs/contratos/verifier.schema.json`, ejemplos sintéticos, tests del contrato, D27 a D30 | 1 |
| 1 (ajustes) | Hecho (PR #10) | `fix/verifier-contract-review` | Ajustes al contrato: techo de la nitidez, moneda declarada (D31), código de ARCA del tipo de comprobante (D32) | — |
| 2 | Hecho (PR #15) | `feat/verifier-core` | Modelos del contrato, carga de parámetros con RN22, registro de señales (D29), puntaje y decisión (D20, D21, D37), `config/parametros_v1.json`, `GET /health` | 2, y la parte de puntaje y decisión del 8 |
| 3 | Hecho (PR #17) | `feat/verifier-fiscal-checks` | Importes en formato argentino, dígito verificador del CUIT, S04, S05 y S06. Cumple el hito de la iteración 1 (el motor valida aritmética y CAE, 8/11) | 3 |
| 4 | Hecho (PR #18) | `feat/verifier-image` | S01 (nitidez de Crete y brillo medio sobre la región del papel, D39 y D40) y preprocesamiento: papel por color, perspectiva y CLAHE; `tools/inspect_images.py` para calibrar | 4 |
| 4 (ajustes) | Hecho (PR #19) | `fix/verifier-contract-sharpness` | Contrato a la nitidez de Crete (D40): descripción y techo 100 de `nitidez`, ejemplos, comentario de `calidad_imagen` | — |
| 5 | Hecho (PR #20) | `feat/verifier-transport` | Pipeline, `POST /verify`, worker de Redis Streams, almacenamiento S3 y OCR falso. Destraba la integración con la API | La parte de `POST /verify` del 8 |
| 6 | En curso | `feat/verifier-ocr` | Adaptador de Google Vision, extracción de campos, QR fiscal (con la especificación de ARCA citada), S02 y S03 | 5 y 6 |
| 6 (parte 1) | Hecho (PR #44) | `feat/verifier-qr` | Lectura del QR fiscal de ARCA con OpenCV (tercer intento con la foto ampliada 1,5 veces), moneda del QR (D31, también con el código ISO directo), regla de campos clave (D48) y D47 (Google Vision); `tools/read_qr.py` para probar con fotos | 6 |
| 6 (parte 2) | Hecho (PR #46) | `feat/verifier-vision` | Adaptador de Google Vision (D47): texto, palabras con confianza y orientación; tiempo máximo y errores como `OcrUnavailableError`; `OCR_PROVIDER` elige falso o Vision; `tools/record_vision.py`; reglas del `.gitignore` para claves. Falta la extracción de campos | 5 |
| 6 (extracción, parte 1) | En curso | `feat/verifier-extraction` | `extract_fields` sobre el texto de Vision (D50): CUIT del emisor, tipo (letra y código), punto de venta, número, fecha, CAE y su vencimiento, con la confianza de sus palabras. El pipeline la usa y `OcrReading.read_fields` desaparece. `tools/eval_extraction.py` y [`data/eval/extraccion.md`](../../data/eval/extraccion.md): con las fotos legibles, todos los campos bien en 28 de 30 sintéticas. Faltan los importes y la razón social (parte 2) | 6 |
| 7 | Pendiente | `feat/verifier-duplicates-trip` | S07, S08 (el dHash ya se calcula, PR #28, D42), haversine, S09, S10, S11 y S12 | 7 (S12 no está en ningún prompt: viene del plan) |
| 8 | Pendiente | `feat/verifier-eval` | `eval/run_eval.py` y las métricas de UC-09 | 9 |

**Consecuencias del orden:**
- En el paso 5 todavía no hay extracción real. Por eso la interfaz de OCR y el adaptador falso
  entran en ese paso, y las respuestas grabadas traen los campos ya extraídos. En el paso 6 la
  extracción pasa a leer el texto real (hecho en la parte 1 de la extracción, D50).
- Hasta que llegue su paso, cada señal no implementada da `no_aplica` con el detalle "Señal todavía
  no implementada". Así el resultado trae siempre las 12 señales y cumple el contrato. Esa regla se
  borra en el paso 7.

## Pendientes

- **S01 sigue sin umbral (calibración del 25/11/2026):** con 57 fotos (43 legibles, 12 ilegibles
  por movimiento), ninguna medida de nitidez separa las dos clases. La actual queda en −13,03 puntos
  de margen, la medida solo cerca del texto en −7,69 y la de trazos finos a 1000 px, la más cercana,
  en −2,05. Tampoco hay fotos ilegibles por falta de luz para fijar el brillo mínimo. `umbral` y
  `umbral_advertencia` siguen nulos (D24), y S01 da `no_aplica` (D29). Detalle, tabla y cómo
  repetirlo en [`data/eval/calibracion-s01.md`](../../data/eval/calibracion-s01.md).
  - Se revisa en el paso 8 con más fotos. Si una medida separa con al menos 2 puntos de margen, va
    en una rama aparte con una decisión que modifique D39 y D40; después Juan Cruz carga los
    umbrales en una versión nueva de parámetros (D24).
  - Para el brillo mínimo hacen falta fotos oscuras que no se lean.
- **Paso 6/8:** recalibrar S01 usando como criterio si Google Vision extrae bien los campos (las
  facturas sintéticas tienen el JSON con los valores correctos), en lugar del juicio a ojo.
  Candidata: la variante de trazos de
  [`data/eval/calibracion-s01.md`](../../data/eval/calibracion-s01.md). Si se cambia la medida,
  revisar D39 y D40.
- **Detección del papel en facturas A4:** el mínimo de 3 % de tinta queda justo con poco texto, y
  una foto movida lo pierde (04900_movida y 08792_movida, 2,9 %); con mesa blanca, el papel y la
  mesa forman una sola región; los pliegues se toman como tinta. Ver
  [`data/eval/calibracion-s01.md`](../../data/eval/calibracion-s01.md).
- **S01 no detecta falta de resolución:** en boleto-lejos el papel ocupa el 17 % de la foto y el
  CUIT casi no se lee, pero la nitidez da como legible (al llevar el papel a 1000 px se pierde esa
  información). Boleto-angulo también es ilegible: el papel ocupa el 41 % de la foto, pero por la
  perspectiva el CUIT queda chico y lejos. Un mínimo de tamaño del papel no alcanza. Primero, en
  el paso 6, ver si S02 (confianza del OCR por campo) atrapa estos casos; si no, evaluar en la
  iteración 3 un control del tamaño del texto en píxeles.
- ~~**Paso 6:** convertir la moneda del QR de ARCA (`PES`, `DOL`, …) a ISO 4217 (`ARS`, `USD`, …),
  como exige `campos.moneda` (D31).~~ Hecho en el paso 6, parte 1 (`verifier/fiscal/currencies.py`).
- **Paso 6:** ~~leer la orientación del texto que devuelve Google Vision~~ (hecho: `OcrText.orientation`,
  por mayoría de los bloques, D47). Falta usarla: el paso 4 no gira las fotos sacadas de costado.
- **Paso 6, extracción:** ~~el pipeline todavía toma `read_fields` de `OcrReading`~~ (hecho: los
  campos salen de `OcrReading.text` con `extract_fields`, D50; los `campos` de las grabaciones son
  los valores esperados de los tests).
- **Paso 6, extracción (parte 2):** importes (total, neto, IVA, no gravado, exento, otros tributos)
  y razón social, con una decisión que modifique D38. Hasta entonces el resultado los trae nulos y
  S06 da `no_aplica`. Reportar en `data/eval/extraccion.md` con el mismo conjunto de prueba.
  - Mientras tanto, con D48, toda foto leída con Vision queda como mínimo en revisión, porque el
    total sale nulo (lo fija `test_photo_read_by_vision_is_at_least_review_until_amounts_are_extracted`).
  - Por eso, hasta la parte 2, los casos de D48 del pipeline (sin fecha, sin CUIT) dan revisión por
    el total y no por el campo que sacan. D48 por campo se prueba en `test_scoring.py`, igual que
    los dos casos que necesitan total (todos los campos clave → aceptado; comprobante del exterior
    con id fiscal y sin CUIT → aceptado). En la parte 2 esos casos vuelven al pipeline.
- **Extracción en un ticket de prueba:** en `real-carrefour`, el punto de venta y el número salieron
  mal en la medición final. Por la regla del conjunto de prueba no se miró por qué. Para corregirlo
  sin perder una medición honesta, hacen falta tickets nuevos que se sumen a la prueba.
- **Extracción y fotos movidas:** en las sintéticas movidas o borrosas, Vision lee mal los dígitos
  (1 de 13 fotos con todos los campos bien). No es un problema de patrones: lo tienen que atajar S01
  y S02 calibradas. Con estas grabaciones ya se puede usar la exactitud de campos como criterio de
  legibilidad para calibrar S01 (ver el pendiente de los pasos 6 y 8).
- **Paso 6/8:** comparar CLAHE contra la foto enderezada por exactitud de campos cuando exista la
  extracción (medición previa con 6 fotos: diferencia chica, a favor de la enderezada); si conviene,
  cambiar D39 con una decisión nueva.
- **Tamaño de `respuesta_ocr`:** la respuesta cruda de Vision pesa ~1 MB por comprobante (casi todo
  por los símbolos); proponer a Juan guardar solo palabras, confianza y cajas, en un PR de contrato
  aparte.
- **Claves por contenido:** el `.gitignore` solo ataja claves de cuenta de servicio por el nombre. Para
  atajar una clave renombrada hace falta un hook o un escaneo de secretos en CI (CI es de Juan Cruz).
- **Paso 6:** OCR caído con QR legible (UC-02 5a, D30): seguir con los datos del QR y dejar S02 en
  falla. En el paso 5 no hay QR, así que un OCR caído siempre se reintenta y tras N entregas da
  `error`.
- **Paso 6:** ~~un tiempo máximo para la llamada al OCR real; si se pasa, `OcrUnavailableError`~~
  (hecho: `OCR_VISION_TIMEOUT_SECONDS`, sin reintento interno; reintenta el worker, D30).
- **Paso 6 (extracción), importes de los tickets reales:** traen importes como "48210.00",
  "37,915.40" y "125,380.00" (punto decimal, con o sin coma de miles), que D38 hoy rechaza porque
  toma el punto siempre como separador de miles y rechaza el formato de EE. UU. Aceptarlos requiere
  una decisión nueva que modifique D38.
- **Paso 6 (extracción), varios "Total" en un mismo ticket:** antes y después de descuentos, y en
  dos monedas. Hay que definir cuál es el total del comprobante.
- **Costo del tercer intento del QR (foto ampliada 1,5 veces):** en fotos de celular de 12 MP suma
  unos 0,9 s (máximo 1,1 s) y lo paga toda foto sin QR de ARCA en las dos primeras imágenes; en
  escaneos, unos 0,15 s. Queda así porque el worker es asincrónico: revisar con datos reales si
  molesta.
- ~~**Paso 6:** QR que no es de ARCA (las facturas sintéticas apuntan a surus.lat): ignorarlo para los
  campos.~~ Hecho en el paso 6, parte 1: se ignora. Falta decidir, al implementar S03, si da
  `no_aplica` o `advertencia`; hoy D30 solo permite `advertencia` en S06 y S10, así que elegir
  `advertencia` requiere cambiar D30.
- ~~**Paso 6:** hoy una foto ilegible puede salir aceptada, porque S01 y S02 están sin umbral (D24)
  y, si el OCR no lee los campos, S04 a S06 dan `no_aplica`, así que nada resta puntos.~~ Hecho en
  el paso 6, parte 1, con la regla de campos clave (D48): sin total, fecha o emisor, la decisión es
  como mínimo revisión. Calibrar S01 y S02 con Vision sigue en los pendientes de S01.
- **Paso 6:** girar la imagen del dHash según la orientación que lee Google Vision: hoy se calcula
  (PR #28, D42) sin orientar, y una refoto girada cambia el hash y no se detectaría como similar.
- **Paso 7:** la comparación del dHash con `dhash_previos` (S08). El paso 7 solo compara: el hash
  ya viene en el resultado.
- **Paso 7:** S08 llena `similar_a` en el resultado verificado (D43, opcional en el contrato):
  sumarlo a `VerifiedResult` en `contract.py` cuando S08 compare hashes.
- **Paso 7/8:** medir con fotos reales la distancia del dHash entre comprobantes distintos del mismo
  comercio (mismo formato), porque con 9×8 pueden dar hashes cercanos y S08 marcaría una
  refotografía que no es; si pasa, calibrar el umbral de S08 o combinar con la clave fiscal.
- **Credenciales de S3 de solo lectura para el motor (D23):** hoy usa las mismas que la API
  (`S3_ACCESS_KEY` de `infra/.env`). El motor solo baja fotos y no debería poder escribirlas ni
  borrarlas.

**Propuestas a Juan Cruz, sin respuesta todavía:**
- **Claves fiscales en un hash de Redis.** Hoy `claves_fiscales_previas` manda todas las claves
  activas en cada trabajo, y el mensaje crece con el historial. La API mantendría el hash (alta al
  verificar, baja con la baja lógica): clave fiscal → `gasto_id`. El motor lo consultaría con `HGET`.
  - Hace falta un hash y no un set: el resultado necesita `duplicado_de`, y `SISMEMBER` solo dice
    si la clave existe.
  - `docs/motor-verificacion.md` todavía dice "set".
- **S11 con lo consumido del viaje.** Comparar contra el tope lo ya rendido en el viaje para ese tipo
  de gasto más este comprobante, no cada comprobante por separado. Así, la suma de los comprobantes
  de ese tipo no puede superar el tope del viaje sin que nadie lo vea.
