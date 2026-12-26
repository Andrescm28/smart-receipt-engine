# Facturación electrónica GTI v4.4 (solo sandbox)

- [x] Reparar reglas de acceso por rol y separar datos del cajero.
- [x] Estructura: cajas, sucursales GTI, comprobantes, historial de intentos, CABYS.
- [x] Venta atómica e idempotente en el servidor.
- [x] Funciones de servidor GTI (emitir, consultar, conciliar) con emisión apagada. No se contactó GTI.
- [x] Checkout, productos (CABYS), supermercados/cajas, usuarios, configuración GTI.
- [x] Módulo «Facturación electrónica» e importación CABYS con vista previa. Conteo real del catálogo: 0.
- [x] Pruebas locales/mocks, revisión por rol y rutas; prueba PostgreSQL local (concurrencia, rollback, permisos, claim, UNKNOWN, notas de crédito).
- [ ] Verificación de una emisión integrada con GTI: no se hará durante el desarrollo; espera autorización explícita del usuario.
- [ ] XML respuesta Hacienda y códigos/formatos no validados: espera documentación o respuestas reales autorizadas.
- [x] Importador compatible con hoja Catálogo y columnas Categoría 9 / Descripción (categoría 9); 77 pruebas y vista previa XLSX simulada verificadas, sin guardar códigos.
- [x] Importación del XLSX oficial hecha desde la pantalla del catálogo: 2 786 códigos guardados de 20 506; repetirla no duplicó ninguno.
- [x] Clave de GTI guardada mediante formulario seguro como `GTI_SANDBOX_CLAVE`; emisión sigue apagada.
- [x] Catálogo CABYS cargado (cambios hasta 01/06/2026); filtro por grupos oficiales del catálogo.
- [x] El IVA de cada producto sale solo de su código CABYS (servidor); nadie lo digita; los cambios del catálogo se propagan con historial.
- [x] 6 productos de demostración clasificados (Coca Cola, Agua, Frijoles, Leche, Detergente, Pan).
- [x] Aceite, Pechuga de pollo, Banano, Arroz blanco, Yogurt y Galletas clasificados con un código plausible a pedido del usuario (solo pruebas; revisar antes de vender productos reales).
- [x] Emisor de pruebas guardado (ERIC GERARDO VARGAS MOLINA, cuenta sandbox 4423, usuario 204590239), «Sucursal 3 — Pruebas» (sucursal 3, actividad 4711.1), «Caja 1» (terminal 1) y cajero asignado; emisión apagada.
- [x] Pantalla «Prueba GTI» (admin): verificación previa, vista del documento y envío confirmado de un comprobante aislado sin venta ni inventario.
- [x] Caja/sucursal del cobro derivadas del usuario en el servidor; terminal GTI puede quedar vacía y bloquea la emisión.
- [x] Producto de prueba PRUEBA-ARROZ (₡1000 + 1 %, CABYS 2316100000100), marcado como prueba: oculto en caja y no vendible. Verificación previa completa con él (total ₡1010), sin enviar.
- [x] Primera prueba en sandbox enviada por el administrador el 26/12/2026: tiquete SRE-PRB-TE-0000000001 emitido por GTI (consecutivo 00300001040000003251, ₡1010).
- [ ] Datos de producción de Los Juncales (cuenta 102779: usuario, sucursal, terminal, actividad): espera datos oficiales; no se usan en pruebas.

# Acceso de cajeros por IP

- [ ] Implementar y activar el control de caja: espera una fuente de IP verificable o aprobación para una entrada de red controlada.
- [ ] Comprobar desde redes autorizadas y no autorizadas: espera el control seguro y las IPs reales de los locales.
