# Login LeadFlow (y pantallas de autenticación) — Diseño corto

**Aprobado por el usuario el 2026-11-28**, sobre la maqueta "Mismo diseño del LeadFlow viejo, con mejoras pequeñas".

## Intención
Hoy el login del CRM es una tarjeta genérica de la plantilla ("Bienvenido de nuevo" + "Crear cuenta"). Se quiere el login del LeadFlow viejo, que tus clientes ya conocen: foto del equipo con el titular a la izquierda y el formulario blanco a la derecha, con pequeñas mejoras. Las cuentas las crea **solo el SuperAdmin**, así que no hay registro público.

## Qué se construye
- **Marco compartido `AuthShell`:**
  - **Panel izquierdo** (se oculta en celular): foto `public/img/login-team.jpg` (Unsplash, de uso libre, guardada en el proyecto), degradado azul marino, logo blanco (`leadflow-logo-dark.png`), chip "CRM impulsado por IA", titular "Automatiza tu prospección con inteligencia." y bajada "Descubre, califica y contacta a cientos de leads en piloto automático, asegurando mayor conversión para tu equipo de ventas.". Animación suave: la foto se acerca despacio y los textos entran con un fundido.
  - **Panel derecho:** formulario siempre en colores claros (clase `.force-light`, aunque el CRM esté en modo oscuro). En celular muestra el logo arriba. Pie: "© {año} LeadFlow. Todos los derechos reservados.".
- **Login:**
  - Título "Bienvenido a LeadFlow" y bajada "Ingresa a tu cuenta para gestionar tus leads automatizados".
  - Campos "Correo electrónico" (con ícono) y "Contraseña" (con ojito para mostrar u ocultar).
  - "Recordarme" guarda el correo en el navegador (`localStorage`) y lo precarga la próxima vez, igual que el viejo.
  - Botón "Iniciar sesión" con degradado azul a verde azulado.
  - **Sin "Crear cuenta"**, salvo cuando se entra con invitación (`?invite=`): un invitado nuevo necesita crear su contraseña.
- **Mismo marco** en olvidé contraseña, nueva contraseña, MFA alta, MFA verificación, registro por invitación y `/join/[token]`. Su contenido y su lógica no cambian.
- **`/signup` sin `?invite=` redirige a `/login`** (middleware).

## Fuera de alcance
- Bloquear el registro también en Supabase (la API sigue aceptando altas). Hoy el bloqueo es solo de pantalla; endurecerlo es un RQ aparte.
- Cambiar la lógica de autenticación, MFA o invitaciones.

## Approaches
1. **Igual al viejo con mejoras pequeñas** (elegido): probado y conocido por tus clientes; es lo más simple.
2. Panel vivo del embudo (tarjetas animadas): más moderno, pero más trabajo.
3. Tarjeta flotante sobre aurora, o chat animado: descartados por el usuario.

## Decisiones de diseño
- El formulario se fuerza en claro con `.force-light` sobre los tokens de `html[data-mode="light"]`.
- La foto se descarga y se sirve desde `public/` en vez de cargarse desde Unsplash.
- La invitación conserva "Crear cuenta" en el login.
