# Acceso de cajeros limitado por IP

## Objetivo y decisiones confirmadas

Restringir el acceso operativo de los cajeros a una sola lista general de IPs públicas permitidas, compartida por todos los supermercados. Los locales tienen IP fija.

El administrador gestionará la lista. Administradores, inventario y contadores conservarán su acceso actual sin esta restricción. Para cuentas con varios roles, se mantendrá la prioridad actual: administrador, contador, inventario y cajero; el bloqueo corresponderá a las cuentas cuyo rol principal sea cajero, calculado también en el servidor.

## Situación revisada

- El ingreso actual utiliza correo y contraseña; la aplicación carga los roles después de autenticar.
- Facturación y cortes consultan y guardan directamente en Lovable Cloud.
- Las políticas consultadas permiten determinadas operaciones sobre facturas y cortes por identidad del usuario, sin condición de IP. Ocultar la pantalla no impediría llamadas directas.
- La documentación consultada no confirma una fuente de IP original no falsificable para las funciones ni una restricción por IP integrada en el inicio de sesión.

## Plan de implementación

### 1. Verificar la fuente de IP antes de activar la protección

Confirmar el mecanismo de entrada que identifica la IP pública real del solicitante y qué información controla la infraestructura, no el navegador. Verificar que una cabecera enviada por el cliente no pueda sustituir esa IP.

Esta es una condición de seguridad, no un detalle opcional. Si Lovable Cloud no ofrece una fuente verificable, detener la activación y presentar una alternativa con una entrada de red controlada. No contratar ni conectar servicios externos sin aprobación adicional, y no entregar un bloqueo únicamente visual como protección segura.

La autenticación por contraseña y el permiso para operar son distintos: el objetivo mínimo es impedir acceso a datos y operaciones de caja desde una IP no autorizada, aunque alguien obtenga una sesión válida. No prometer que el servicio de autenticación rechazará la contraseña por IP sin confirmar que lo permite.

### 2. Agregar la configuración para el administrador

Crear una pantalla «Seguridad de acceso» con:

- Lista general de IPs públicas autorizadas, con una descripción opcional del local.
- Agregar y eliminar direcciones, validando IPv4 e IPv6 y evitando duplicados.
- Estado de la restricción y activación explícita después de guardar al menos una IP válida.
- Advertencia al quitar la última dirección mientras esté activa: los cajeros quedarían bloqueados.

No asignar estas IPs a supermercados individuales. No precargar direcciones inventadas ni activar la restricción antes de que el administrador ingrese las reales.

### 3. Aplicar el control en el servidor

Con la fuente de IP verificada:

- Validar sesión y rol en el servidor antes de cualquier acceso de caja.
- Comprobar la IP en cada solicitud protegida; no aceptar una IP declarada por el navegador ni un permiso portátil que sirva desde otra red.
- Denegar operaciones de caja si la IP no está autorizada o no puede comprobarse cuando la restricción esté activa.
- Proteger consultas de productos para caja, facturas, líneas, pagos, historial y cortes, incluyendo llamadas directas que eviten la interfaz.
- Mantener intactos los permisos legítimos de los demás roles y del administrador.

### 4. Adaptar la experiencia del cajero

Antes de mostrar facturación, comprobar el permiso de acceso. Desde una IP no autorizada, mostrar «Esta red no está autorizada para el acceso de cajeros» y permitir cerrar sesión o volver a comprobar.

Revalidar al restaurar la sesión y al realizar operaciones. Si cambia la red o se elimina una IP permitida, rechazar la siguiente solicitud protegida y retirar el acceso a la pantalla de caja. No mostrar «Bienvenido» antes de aprobar la comprobación.

Mantener la interfaz actual de facturación y cortes, los colones y las reglas comerciales existentes. La integración GTI fase 2 queda fuera del alcance.

### 5. Probar antes de activar

Conservar pruebas para:

- Cajero desde IP permitida: acceso y operaciones autorizados.
- Cajero desde IP no permitida: bloqueo de pantalla, lecturas y escrituras.
- Cabeceras de IP falsificadas: no conceden acceso.
- Solicitudes directas con sesión válida: no eluden el control.
- Sesión restaurada desde otra red: bloqueo.
- IP eliminada: la siguiente operación falla sin guardar parcialmente una venta.
- IP no comprobable y restricción activa: denegación.
- Administrador, inventario y contador: mantienen sus permisos existentes.
- Solo el administrador puede modificar la lista y su activación.
- IPv4, IPv6 y direcciones duplicadas: validación correcta.

Comprobar la experiencia en el navegador y la protección en el servidor. La prueba real de IP deberá realizarse desde una red autorizada y otra no autorizada; una prueba simulada no sustituye esa comprobación.

## Detalles técnicos

- Guardar la configuración en tablas de Lovable Cloud: una configuración global y una lista de IPs. Aplicar permisos de lectura y modificación solo para administradores; el servidor consultará la lista para decidir el acceso del cajero.
- Conservar `user_roles` como fuente de roles; nunca usar el almacenamiento del navegador como autorización.
- Si las consultas directas no disponen de IP verificable, canalizar el acceso de caja mediante funciones protegidas y retirar los permisos directos equivalentes del cajero con políticas que cubran todas las rutas. Mantener el acceso mínimo necesario para identificar la sesión y sus roles.
- Validar cada operación permitida en el servidor y no ofrecer un intermediario genérico que acepte nombres arbitrarios de tablas o consultas.
- Al canalizar la creación de ventas, guardar factura, líneas y pagos como una única operación para evitar registros parciales, conservando las reglas comerciales vigentes y la actualización de inventario.
- No dar por confiable `X-Forwarded-For` u otra cabecera sin verificar las garantías de la infraestructura. No usar un servicio de consulta de IP desde el navegador como frontera de seguridad.

## Condiciones para terminar

La protección solo se declarará lista cuando la fuente de IP sea verificable, las llamadas directas no permitan evadirla y las pruebas pasen. La activación queda pendiente de las IPs públicas reales que ingrese el administrador y de la comprobación desde las redes de los locales.
