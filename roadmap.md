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
- [ ] Clasificar los productos existentes con su código CABYS: espera que el administrador elija el código de cada producto.
- [ ] Primera emisión real en sandbox: espera que el usuario encienda la emisión.

# Acceso de cajeros por IP

- [ ] Implementar y activar el control de caja: espera una fuente de IP verificable o aprobación para una entrada de red controlada.
- [ ] Comprobar desde redes autorizadas y no autorizadas: espera el control seguro y las IPs reales de los locales.
