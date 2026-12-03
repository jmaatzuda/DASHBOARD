# Pulso comercial

Dashboard de ventas con Supabase Auth, PostgreSQL y Render.

## Ejecutar

Define las variables de entorno `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY`. Ejecuta `npm ci`, `npm run build` y luego `npm start` con Node.js 22 o superior. Render usa `npm ci && npm run build`, `npm start` y la ruta `/health`.

Aplica en orden los archivos de `supabase/migrations`. Despliega `dashboard-invite` como Edge Function. La función comprueba cada acceso autenticado con Supabase Auth y exige rol administrativo. El nombre de servicio Render esperado es `dashboard-comercial-<primeros 8 caracteres de la referencia Supabase>`. Si utilizas otro dominio, actualiza el origen permitido de la función y configura el dominio en las URL de autenticación de Supabase.

## Datos y permisos

- `orders` relaciona clientes y ubicaciones. `lines` relaciona pedidos y productos. Los catálogos vinculan clientes con segmentos, ubicaciones con regiones y productos con subcategorías y categorías.
- La base histórica solo proporciona el año. Los archivos nuevos admiten fechas completas. Introduce fechas ISO para evitar ambigüedades.
- Los lectores consultan y exportan. Los editores crean, corrigen, importan y revisan pedidos repetidos. Los administradores gestionan catálogos, accesos, archivo, restauración e historial.
- El primer administrador se incorpora mediante una invitación de una sola vez. Para los demás, guarda su correo y perfil en **Usuarios** y genera un enlace privado de invitación. Hay un límite de diez usuarios activos.
- Para habilitar la recuperación por correo a todos los usuarios, configura un proveedor SMTP en Supabase Auth y añade el dominio de Render a las URL de redirección permitidas.
- Una importación guardada añade los pedidos nuevos y registra los ya existentes para revisión. Revisar un pedido no reemplaza sus líneas. El administrador puede archivar registros y restaurarlos. Los movimientos quedan en el historial.
- Las tablas comerciales se mantienen en un esquema privado. Las funciones de la API comprueban el rol activo para cada operación. Render recibe únicamente la configuración publicable.
