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
