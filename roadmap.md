# Facturación electrónica GTI v4.4 (solo sandbox)

- [x] Reparar reglas de acceso por rol y separar datos del cajero.
- [x] Estructura: cajas, sucursales GTI, comprobantes, historial de intentos, CABYS.
- [x] Venta atómica e idempotente en el servidor.
- [ ] Funciones de servidor GTI (emitir, consultar, conciliar) con emisión apagada.
- [ ] Checkout, productos (CABYS), supermercados/cajas, usuarios, configuración GTI.
- [ ] Módulo «Facturación electrónica» y catálogo CABYS (importación).
- [ ] Pruebas locales/mocks, revisión por rol y de rutas.
- [ ] Clave de GTI: espera que el usuario la guarde como secreto `GTI_SANDBOX_CLAVE`.
- [ ] Catálogo CABYS oficial: espera el archivo oficial del BCCR si no se logra descargar.
- [ ] Primera emisión real en sandbox: espera que el usuario encienda la emisión.

# Acceso de cajeros por IP

- [ ] Implementar y activar el control de caja: espera una fuente de IP verificable o aprobación para una entrada de red controlada.
- [ ] Comprobar desde redes autorizadas y no autorizadas: espera el control seguro y las IPs reales de los locales.
