# Facturación electrónica GTI v4.4 (solo sandbox) en el POS de Grupo Minorica

Se trabaja sobre este mismo proyecto, con cambios aditivos. No se publica, no se usa producción y no se envía nada a GTI durante el desarrollo: la emisión queda con un interruptor apagado hasta que usted lo encienda.

## Lo que encontré en la auditoría

Seguridad y flujos rotos hoy
- Cobrar no funciona: las reglas de acceso de facturas, líneas, pagos, cortes de caja, categorías y solicitudes de ajuste llaman a `has_role`, que las cuentas con sesión no pueden ejecutar. Afecta también reportes, dashboard y aprobaciones.
- Asignar o quitar roles desde Usuarios falla: la pantalla escribe directo en `user_roles`, que solo permite lectura.
- El cajero puede leer el precio de costo: la tabla `products` completa es legible por cualquier rol.
- La venta se arma en el navegador: totales calculados en el cliente y tres escrituras separadas (factura, líneas, pagos) sin transacción ni protección contra doble clic.
- "Facturación Electrónica" (`/emisor`) guarda en el navegador, no en la base, pide un certificado que GTI no requiere y trae una URL que no es la de GTI.

Datos y modelo
- 12 productos, todos al 13 %, sin CABYS; unidades en texto (Unidad, Kilogramo, Libra, Paquete). 0 ventas, 0 comprobantes, 0 supermercados, 0 emisor; 4 perfiles sin sucursal.
- El precio actual es neto antes de IVA (el cobro suma el impuesto encima). Se mantiene esa semántica; no hay cambio global de precios.
- No existe el concepto de caja/terminal ni sucursal en la venta. Hay una sola empresa (un emisor).
- `comprobantes_electronicos` y `comprobantes_logs` existen vacías, con estados en español que no cubren ISSUED/UNKNOWN.
- Pagos: solo efectivo, tarjeta y dividido. Descuento: un porcentaje global.
- Detalles: los montos se muestran como "₡$" en Facturación; el botón Imprimir no hace nada.

CABYS
- La página oficial del BCCR no entregó un archivo descargable desde aquí (muestra "no hay datos disponibles" y las rutas directas dan 404). El servicio oficial de Hacienda (`api.hacienda.go.cr/fe/cabys`) sí responde por código y por texto, con descripción, categorías y tarifa.

## Supuestos que aplicaré (corríjame si alguno no es cierto)

- Una sola empresa emisora; cada supermercado es una sucursal GTI y cada caja una terminal.
- El cajero sigue viendo solo sus propias ventas, como hoy.
- El contador conserva lectura de ventas y comprobantes (su pantalla ya lo usa), sin escritura.

## Etapas

### 1. Reparar acceso y separar roles
- Reescribir las reglas de `invoices`, `invoice_items`, `payment_details`, `cash_cuts`, `categories` e `inventory_adjustment_requests` con el mismo patrón ya usado (consulta a `user_roles`), sin ampliar permisos.
- Cajero: deja de leer `products` directo; usa `pos_products()` que devuelve solo código, nombre, precio, unidad, existencias e impuesto. `products` queda para admin e inventario.
- Roles: función de servidor `admin-set-user-role` con verificación de administrador; `user_roles` sigue sin escritura directa.
- Rutas: guardas por rol en cada ruta (acceso directo por URL redirige), además del menú.
- Revisar `seed-demo-users` y el registro abierto de cuentas; cerrarlos si están expuestos.

### 2. Sucursales, cajas y configuración GTI
- `supermarkets`: nuevas columnas `gti_sucursal` y `codigo_actividad`.
- Nueva tabla `cash_registers` (supermercado, nombre, `gti_terminal`, activa) y `profiles.cash_register_id`.
- `emisor_config`: `gti_num_cuenta`, `gti_usuario`, `emision_habilitada` (apagado por defecto). Ambiente limitado a sandbox y URL base fija en el servidor (lista permitida con solo pruebas.gticr.com). La pantalla pasa a guardar en la base, se llama "Configuración GTI" y pierde el campo de certificado.
- La clave va como secreto del backend `GTI_SANDBOX_CLAVE`; nunca en tablas, navegador ni registros.

### 3. Venta atómica e idempotente
- `invoices`: `client_request_id` (único), `supermarket_id`, `cash_register_id`, `document_type` (TE/FE), datos de receptor.
- `invoice_items`: descuento por línea en monto, código y detalle de descuento, CABYS, códigos de impuesto y unidad congelados al momento de la venta.
- `payment_details.method` admite los medios 1, 2, 3, 4, 5, 6, 7 y 99.
- Función `pos_create_sale(request_id, caja, líneas, pagos, tipo, receptor)`: valida rol y caja, toma precios e impuestos de la base, calcula todo con decimales exactos, exige que los pagos sumen el total, crea venta + líneas + pagos + comprobante PENDING en una sola transacción. Repetir el mismo `request_id` devuelve la misma venta: sin doble venta ni doble descuento de existencias. Las escrituras directas del cajero a esas tablas se cierran.
- Checkout: selector Tiquete/Factura, receptor (tipo 1 física / 2 jurídica, validación de formato), descuento por línea, medios adicionales. Se conserva el diseño actual.

### 4. Emisión GTI y registro duradero
- `comprobantes_electronicos` (ampliada): `invoice_id`, `supermarket_id`, `cash_register_id`, `cashier_id`, `status` (PENDING, PROCESSING, ISSUED, UNKNOWN, ACCEPTED, REJECTED, ERROR), `idempotency_key` único, `numero_factura_interno` único, `request_fiscal` inmutable, `gti_num_carga`, `gti_num_doc`, `gti_id_documento`, `consecutivo` (20), `clave_numerica` (50), estado y respuesta de Hacienda, XML firmado y XML de respuesta, `ambiente` = TEST, `comprobante_original_id`, bloqueo (`locked_at`, `locked_by`). La columna `estado` anterior queda marcada como obsoleta.
- `comprobantes_logs` (ampliada) como historial de intentos: acción, inicio/fin, HTTP status, NumCarga, Estado, Error, Fecha, código/detalle por respuesta, respuesta JSON íntegra saneada. Solo inserción.
- Funciones de servidor: `gti-emit`, `gti-status` (ConsultaDocumento, EstadoHacienda, XML, PDF opcional) y `gti-reconcile` (solo admin, auditada). Todas verifican sesión, rol y pertenencia del comprobante antes de usar privilegios elevados; redactan la clave y la query en los registros.
- Reglas: toma exclusiva del comprobante con bloqueo transaccional (PENDING → PROCESSING) antes de llamar; el intento se guarda antes del envío. ISSUED solo con código 0 en `Respuestas`; un 202 no cuenta como éxito. Timeout o respuesta indeterminada → UNKNOWN, sin reenvío automático: se consulta y, si queda ambiguo, pasa al admin. Una consulta negativa no se toma como prueba de no emisión (GTI duplicó el mismo NumeroFactura en sus pruebas). ACCEPTED/REJECTED solo con respuesta confirmada de Hacienda; "101" se mantiene pendiente; códigos desconocidos se guardan tal cual. Los consecutivos los asigna GTI. Límite de consulta negativa (5 en 10 min) persistido por comprobante.
- Constructor del JSON compartido y puro: `MedioPagos`, `TipoMedioPago` como texto, `CantDeci` 2, totales separando mercancía/servicio y gravado/exento.

### 5. Notas de crédito
- Función `pos_create_credit_note` solo admin: referencia al original (tipo, consecutivo/clave, fecha real), motivo, montos positivos, tope reembolsable y bloqueo contra duplicados; devuelve existencias con un movimiento de inventario.
- Habilitada: anulación total sobre FE (lo validado). NC parcial y sobre TE quedan construidas pero apagadas y rotuladas "no validado en sandbox".

### 6. Catálogo CABYS
- Tablas `cabys_versions`, `cabys_codes` (código de 13 dígitos como texto, descripción oficial, tarifa, categorías, versión, origen, índice de búsqueda) y `cabys_import_runs` (conteos y errores).
- Reglas de filtro en un archivo revisable por categorías CABYS (alimentos, lácteos, bebidas, limpieza, cuidado personal, mascotas, hogar, papel y útiles, libros; excluye construcción, maquinaria, vehículos y servicios profesionales).
- Al implementar reintento la descarga del XLSX oficial del BCCR; si se obtiene, importo el subconjunto con script idempotente y reporto el conteo real. Si no, queda la importación XLSX/CSV para el admin (vista previa de reglas, deduplicación, actualización segura) y le pediré subir el archivo oficial; no cargo un catálogo parcial como si fuera completo.
- Agregar un código puntual autorizado: se verifica contra el servicio oficial de Hacienda antes de guardarlo.
- Productos: `cabys_code`, `tax_code`, `tax_rate_code`, `gti_unit_code`, `is_service`, `fiscal_confirmed_at`. Buscador por código o descripción que sugiere tarifa y clasificación para confirmar. Los 12 productos actuales quedan marcados "sin clasificar"; no se asigna nada automáticamente y no se puede emitir con ellos hasta completarlos. "Libra" requiere que usted defina su unidad GTI.

### 7. Módulo "Facturación electrónica" (admin; contador en lectura)
- Tabla paginada con filtros: fecha, tipo TE/FE/NC, sucursal/caja, cajero, número interno, consecutivo, clave, receptor y estado.
- Detalle: líneas, impuestos, descuentos, medios de pago, datos GTI, cronología de intentos, consulta de estado, descarga de XML cuando exista, PDF opcional, errores con acción sugerida y conciliación de UNKNOWN con registro de quién y por qué.
- Tres estados visibles por separado: venta local, emisión GTI, aceptación Hacienda. Etiqueta TEST siempre visible. No se importan pruebas de Postman.
- Cajero: en su recibo solo ve un estado simple (enviado / en revisión / con error).

### 8. Revisión global y pruebas
- Corregir "₡$", botón Imprimir, estados de error y carga, etiquetas y foco en formularios, reportes y dashboard tras la reparación de acceso.
- Pruebas sin tocar GTI: el JSON validado (total 7901, impuestos 301) reproducido exactamente; FE con receptor; NC con referencia; pagos que no suman; doble clic y envíos paralelos; timeout → UNKNOWN sin reenvío; 202 sin código 0; redacción de clave; acceso por rol a tablas, funciones y URLs con las cuatro cuentas.

## Riesgos y dependencias

- Clave de GTI: deberá agregarla usted en Configuración del proyecto → Secretos como `GTI_SANDBOX_CLAVE`. Sin ella todo queda listo pero sin enviar.
- Datos que necesito de usted: número de sucursal y terminal GTI por supermercado y caja (probado: 3 y 1), código de actividad (probado: 4711.1) y la unidad para "Libra".
- Catálogo CABYS: depende de obtener el archivo oficial; si no, de que usted lo suba.
- Cerrar la escritura directa de ventas cambia cómo cobra la app; se hace junto con la nueva función para no dejar el cobro sin camino.
- La restricción de cajeros por IP sigue pendiente y no forma parte de este trabajo.
- Las cuentas demo tienen contraseñas conocidas; conviene cambiarlas antes de usar datos reales.

## Detalles técnicos

- Migraciones solo aditivas; columnas reemplazadas se marcan `DEPRECATED` con comentario, sin borrar.
- Reglas de acceso con `EXISTS` sobre `user_roles` y `(select auth.uid())`; funciones `SECURITY DEFINER` con `search_path` fijo y `EXECUTE` solo para `authenticated`.
- Dinero en `numeric` en la base y enteros de céntimos en el constructor; impuesto por línea = redondeo a 2 de (bruto − descuento) × porcentaje.
- Índices: únicos en `client_request_id`, `idempotency_key`, `numero_factura_interno`; búsqueda por trigramas en CABYS; (`status`, fecha) y (`cashier_id`, fecha) en comprobantes.
