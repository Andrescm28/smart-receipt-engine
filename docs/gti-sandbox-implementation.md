# GTI v4.4 — implementación en Smart Receipt Engine

## Entregado

- Cobro mediante `pos_create_sale`: operación atómica, precios y totales calculados en PostgreSQL, clave única por operación, bloqueo transaccional contra doble clic/concurrencia.
- Comprobante TEST vinculado a venta, sucursal, caja y cajero cuando la configuración y clasificación fiscal están completas; si la emisión está apagada, se conserva el cobro local de productos históricos.
- `gti-emit`, `gti-status`, `gti-reconcile`: sesión y rol verificados, URL GTI fija en sandbox, clave solo del servidor, claim exclusivo, snapshot inmutable, historial duradero y sin reenvío automático de UNKNOWN.
- Bandeja paginada con filtros y detalle, cronología, consulta GTI/Hacienda, XML firmado descargable cuando exista, PDF opcional, decisiones de conciliación auditadas.
- Cajas y terminales; asignación al personal. Configuración GTI persistida, interruptor apagado, sin manejo de certificados.
- Clasificación CABYS en productos; importación XLSX/CSV con vista previa, lotes idempotentes, versión y conteos; alta puntual verificada contra Hacienda.
- NC total sobre FE: una nota por original, tope total, devolución única de existencias y fecha original extraída del XML firmado. NC parcial/sobre TE y servicios quedan bloqueados.
- Costos ocultos al cajero por RLS; operaciones directas de escritura de ventas cerradas; reglas de roles reparadas; registro público cerrado y función demo retirada.
- Reportes agregados sobre todas las ventas visibles. Recibo local imprimible y moneda ₡.

## Verificado (sin emisiones GTI)

- 74 pruebas Vitest antes del último test de fecha XML: constructor exacto del JSON provisto (total 7901, IVA 301), FE/NC, pagos, redondeo, consultas, 202 sin éxito, UNKNOWN, concurrencia de envío simulada, filtros CABYS y pruebas anteriores de IP.
- `deno check`: cinco funciones del servidor comprobadas.
- Navegador: cuatro cuentas existentes; bandeja/filtros, configuración apagada, catálogo vacío, 12 productos sin clasificación, cajas/usuarios, restricciones por URL y checkout con RPC simulada. No se guardaron ventas reales en esas pruebas.
- API: lecturas y validaciones con cuatro roles, costos protegidos, claim privado, funciones sin sesión reciben 401.
- PostgreSQL local aislado, con las migraciones reales y auth simulado: dos solicitudes paralelas generan una venta/un movimiento; pago incorrecto revierte todo; costos/escrituras/roles protegidos; UNKNOWN no se toma; snapshot e historial inmutables; máximo cinco consultas; comprobante TEST asociado; NC exige fecha XML y devuelve inventario una sola vez.
- Revisión independiente: detectó diferencia de redondeo cliente/servidor. Corregida con cálculo en céntimos y tests de medio céntimo.
- Errores corregidos: importación del lector XLSX, tipos de filtros, concatenación del array de configuración, redondeo del checkout.

## Configuración pendiente del usuario

1. Archivo oficial BCCR vigente. La página no entregó descarga desde aquí. Conteo real en Cloud: **0 códigos CABYS**; no se presentó un catálogo ficticio. Use Catálogo CABYS → importar archivo oficial y revise la vista previa.
2. Cuenta y usuario GTI sandbox en Configuración GTI. Clave en Configuración del proyecto → Secretos: `GTI_SANDBOX_CLAVE`. No enviarla por chat. La clave ya quedó guardada mediante el formulario seguro `GTI_SANDBOX_CLAVE` el 24/12/2026; no se probó contra GTI.
3. Supermercados, números de sucursal GTI, actividad económica, cajas y terminales; asignarlos a los usuarios.
4. Completar CABYS, tarifa y unidad de los 12 productos históricos. Los precios actuales son netos antes de IVA y no se cambiaron. Libra no se convierte automáticamente.
5. Mantener apagada la emisión durante desarrollo. No se contactó GTI ni se publicó la app.

## Límites abiertos

- No se ejercitó un envío real, ni emisión, consulta o PDF contra GTI. No se fabricaron comprobantes ni aceptación de Hacienda.
- XML respuesta de Hacienda y formatos/códigos no documentados no se interpretan; se conserva respuesta saneada. Solo el XML firmado reconocible se extrae actualmente.
- Importación del XLSX oficial y descarga de XML/PDF real aún no verificadas; esperan esos archivos/respuestas.
- Modelo actual: una empresa emisora, inventario global compartido y admin de todo el negocio. No incorpora un sistema multiempresa ni inventario por sucursal.
- Lovable Cloud es una instancia compartida entre preview y publicado: los cambios de esquema/roles se aplicaron allí; no se publicó código frontend, no se utilizó GTI producción y no se modificaron ventas/stock existentes.
- Restricción de IP de cajeros sigue pendiente de una fuente de IP verificable.

Para repetir pruebas locales: `bun run test --maxWorkers=2` y `nix shell nixpkgs#postgresql -c bash scripts/test-pos-local.sh`. El script crea una base temporal bajo /tmp y no puede apuntar a Cloud.

## Actualización 2026-12-24

- Desplegadas las funciones `gti-status` (corrección de consulta XML), `gti-emit`, `gti-reconcile`, `cabys-add-code` y `admin-create-user`. La emisión sigue apagada; no se contactó GTI.
- Segundo intento de descarga oficial CABYS: las rutas directas del BCCR devuelven 404 y la página oficial indica «no hay datos disponibles». No se usaron copias de terceros. Conteo real: **0 códigos**.
- La importación ahora reconoce el formato del libro oficial: hoja «Catálogo», encabezado en la segunda fila, código en «Categoría 9», descripción en «Descripción (categoría 9)», categorías 1–8 e «Impuesto» como texto («13%», «Exento») o celda de porcentaje de Excel. Sin verificar todavía con el archivo real.
- 77 pruebas Vitest en verde.

- Navegador: vista previa de un XLSX local simulado con dos hojas, encabezados del formato BCCR, porcentaje Excel y exclusión de vehículos. No se confirmó importación ni se guardaron códigos.
- Clave `GTI_SANDBOX_CLAVE` guardada mediante formulario seguro; emisión sigue apagada y no se probó contra GTI.

## Actualización 2026-12-25: catálogo CABYS cargado

- Archivo oficial subido por el usuario (`2025-04-01-catalogo-de-bienes-servicios-1.xlsx`, hoja «Catálogo», 20 506 códigos). Su hoja de modificaciones llega hasta el 01/06/2026.
- El filtro dejó de buscar palabras en las descripciones (incluía metales, vehículos y electricidad) y ahora acepta grupos oficiales por prefijo de código, listados en `CABYS_RULES` de `src/lib/cabys-import.ts` y visibles en la pantalla. Fuera: semillas para siembra, tabaco, industria, construcción, maquinaria, vehículos, servicios y medicamentos.
- Importación real hecha desde la pantalla como administrador: **2 786 códigos** (frescos 1 010, procesados 1 219, bebidas 48, higiene/limpieza/cuidado personal 182, hogar 256, papel/útiles/libros 69, mascotas 2); tarifas 13 % 1 996, 1 % 763, 2 % 1, 0 % 26; 0 errores. Una segunda importación dejó 2 786 «sin cambios».
- Muestra de 50 códigos comparada con el servicio oficial de Hacienda: tarifas idénticas.
- 79 pruebas Vitest en verde. Ningún producto recibió código automáticamente (0 de 12 clasificados).

## Actualización 2026-12-25: preparación de la primera prueba

- Datos guardados (verificados por el usuario en el portal GTI): emisor LOS JUNCALES J A SOCIEDAD ANONIMA, cédula jurídica 3101357375, cuenta GTI 102779, correo, Alajuela/Alajuela/San Isidro, dirección y teléfono. Vacíos a propósito: usuario GTI de pruebas, actividad económica. Emisión apagada.
- Una sucursal con nombre provisional «Sucursal principal — pendiente confirmación GTI» (sin número de sucursal ni actividad), «Caja 1» activa sin terminal GTI, Cajero Demo asignado a ambas. Los demás usuarios quedan sin caja.
- `cash_registers.gti_terminal` admite vacío; sin terminal no se prepara comprobante y el interruptor de emisión se rechaza (también sin número de sucursal o actividad).
- `pos_create_sale`: la caja sale del perfil del usuario; el cajero no puede indicar otra, ni cobrar sin caja activa de su sucursal activa. El navegador ya no envía la caja.
- «Prueba GTI» (`/gti-test`, solo admin) + función `gti-test`: `preflight` no escribe ni contacta GTI; `send` exige la palabra ENVIAR, verificación completa y crea con `gti_test_create` (solo servidor) un comprobante `SRE-PRB-…` aislado, sin venta ni inventario; una sola prueba sin resolver a la vez; no cuenta en el resumen contable ni admite nota de crédito.
- Protocolo: la app usa únicamente el servicio REST JSON `…/AplicacionFEPruebas/ApiCargaFactura/api/Documentos`. El servicio XML/SOAP `…/WSCargaFactura/Pruebas/` no se usa ni se asume equivalente. El REST fue validado antes por el usuario con la cuenta 4423; con la cuenta 102779 no está validado. No se contactó GTI.
- Verificado: 98 pruebas Vitest, 10 bloques SQL en PostgreSQL local aislado, y navegador/API con admin y cajero (bloqueos de la verificación, envío rechazado, interruptor rechazado, función privada, cajero sin acceso). 0 comprobantes y 0 ventas creados.
- Hallazgo sin corregir: los 12 productos de demostración tienen precios de ₡0,60 a ₡5,50 (valores de la etapa en dólares) y todos IVA 13 %; al clasificarlos, la tarifa oficial del CABYS puede ser distinta.

## Configuración de la primera prueba (25/12/2026, orden del usuario)

- La primera prueba usa EXCLUSIVAMENTE la cuenta sandbox REST 4423 (ERIC GERARDO VARGAS MOLINA, cédula física 204590239, usuario 204590239), sucursal GTI 3, terminal 1, actividad 4711.1: la combinación ya probada contra `…/ApiCargaFactura/api/Documentos/CargarDocumento`. La cuenta 102779 de Los Juncales NO se usa en pruebas.
- Se actualizaron las filas existentes (no se duplicó nada): un emisor, «Sucursal 3 — Pruebas» (nombre interno, no oficial), «Caja 1» terminal 1, Cajero Demo asignado. Emisión global apagada.
- `products.is_test` (migración `0011_test_only_products`): un producto de prueba no sale en `pos_products`, cualquier línea de venta con él se rechaza por disparador, solo el administrador cambia la marca y no cuenta en «Stock bajo».
- Producto `PRUEBA-ARROZ`: ₡1000 netos, IVA 1 % (tarifa 2), unidad 1, CABYS 2316100000100 (verificado en el catálogo cargado, tarifa 1 %), sin existencias. «Arroz Blanco 1kg» no se tocó: no corresponde inequívocamente al arroz fortificado. Los 12 productos reales siguen sin clasificar.
- La verificación previa muestra «Validez de la clave» como aviso hasta que GTI emita un documento de esa cuenta: la presencia de `GTI_SANDBOX_CLAVE` no prueba que sea de la cuenta 4423. Un rechazo HTTP 401/403 deja la prueba en ERROR (no UNKNOWN) y permite otra tras actualizar el secreto.
- Tras el envío, la pantalla resume estado/código/detalle de GTI, consecutivo y clave; la respuesta completa (redactada) queda en el comprobante y su historial.
- Comprobado sin contactar GTI: verificación previa lista con 1 PRUEBA-ARROZ → total ₡1010; envío sin la palabra exacta rechazado; cajero en Caja 1 sin ver el producto de prueba y sin poder venderlo ni elegir otra caja. 100 Vitest y 11 bloques SQL locales en verde.

## IVA derivado del CABYS (26/12/2026)

- Migración `0012_cabys_is_the_source_of_product_vat`: `cabys_codes.tax_raw` guarda la celda original «Impuesto» del archivo oficial (comparada código por código con el XLSX: 2 786 coincidencias). `cabys_tarifa_code(rate, raw)` da el código de tarifa GTI: 1 %→2, 2 %→3, 4 %→4, 13 %→8, 0,5 %→9 y 0 solo si la celda dice «Exento»→10; cualquier otro caso no tiene código y bloquea la emisión.
- El disparador `products_fiscal_stamp` reemplaza `tax_rate`, `tax_code`, `tax_rate_code` y el sello de confirmación con lo que da el código CABYS; lo que envíe el cliente se descarta. Sin código: 13 % general y sin clasificación. Código inactivo: no se puede asignar, y si se retira después el producto queda sin clasificar.
- `cabys_codes_sync_products` propaga en la misma transacción un cambio de tarifa o de vigencia a los productos que usan el código. `product_tax_changes` (solo lectura para admin, inventario y contador; no se modifica ni borra) guarda antes, después, motivo, versión y usuario. Precios, existencias, líneas de venta y comprobantes no se tocan: las líneas conservan su propia tarifa.
- `cabys_search_fiscal` devuelve además el código de tarifa; `cabys_import_batch` guarda `tax_raw`. Los códigos agregados desde el servicio de Hacienda con 0 no traen la etiqueta «Exento» y quedan bloqueados hasta la siguiente importación del catálogo.
- Pantalla Productos: sin campo de IVA; al elegir CABYS muestra código, descripción oficial, IVA, código de impuesto y código de tarifa en solo lectura; la unidad fiscal se sigue eligiendo. No existe importación masiva de productos; cualquier vía futura pasa por el mismo disparador.
- Productos de demostración clasificados: BEB001→2449001000000 (13 %), BEB002→2441002020000 (13 %), GRA002→0170102000500 (1 %, kg), LAC001→2211001030000 (1 %), LIM001→3532201050000 (13 %), PAN001→2349002010700 (1 %). Pendientes por falta de dato físico: ACE001, CAR001, FRU001, GRA001, LAC002, SNK001.
- Pruebas: 12 bloques SQL locales (el 12 cubre tasas forzadas, carga manipulada de venta, exento frente a 0 sin explicar, propagación e historial), 101 Vitest, y comprobación en la app real por API y navegador sin guardar productos ni contactar GTI.
- A pedido del usuario (solo para pruebas) se clasificaron los 6 productos de demostración restantes con el código más plausible, sin dato físico verificado: ACE001→2169199000200 (13 %), CAR001→2112100030100 (13 %, kg), FRU001→0131200020200 (1 %, unidad fiscal 1: la libra no tiene unidad GTI validada), GRA001→2316100000100 (1 %, kg), LAC002→2223001000200 (13 %), SNK001→2349002011200 (13 %). Revisar antes de vender productos reales.
