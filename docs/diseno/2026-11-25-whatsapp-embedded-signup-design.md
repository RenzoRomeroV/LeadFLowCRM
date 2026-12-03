# WhatsApp Embedded Signup (port desde LeadFlow-Automator) — Diseño

## Intención y por qué

Hoy, "Conectar WhatsApp" en CRM-Nuevo (`src/components/settings/whatsapp-config.tsx`) es un
formulario técnico: el cliente debe copiar a mano su `phone_number_id`, `waba_id`, `access_token`
y `verify_token` desde Meta for Developers. En la práctica esto confunde a clientes no técnicos y
genera fricción en el onboarding.

LeadFlow-Automator (el sistema viejo, todavía en producción real) resuelve esto con el **Embedded
Signup** real de Meta: un botón que abre un popup de Meta donde el cliente solo inicia sesión y
confirma su número — Meta se encarga del resto. El jefe del usuario ya conoce y espera esta
experiencia porque la vio funcionar en LeadFlow viejo. El pedido es portar ese mismo flujo,
probado en producción, a CRM-Nuevo.

**Restricción que manda todo el diseño:** CRM-Nuevo ya tiene clientes reales usando el formulario
manual hoy. El port debe ser 100% aditivo — ningún cliente ya conectado debe notar el cambio, ni
se le debe pedir reconectar.

## Contexto actual (confirmado por código)

- `POST /api/whatsapp/config` (`src/app/api/whatsapp/config/route.ts`) ya implementa el pipeline
  completo: verifica el número con Meta (`verifyPhoneNumber`), si hay `waba_id` confirma que el
  número pertenece a ese WABA, registra el número para webhooks (`registerPhoneNumber` +
  PIN), suscribe el WABA al App (`subscribeWabaToApp`), encripta credenciales
  (`encrypt`/`resolveVerifyTokenForSave`) y hace upsert en `whatsapp_config` (una fila por
  `account_id`).
- CRM-Nuevo ya tiene un flujo OAuth real para Facebook/Instagram (`src/lib/social/meta-api.ts`,
  `src/app/api/social/callback/route.ts`) — pero es un **redirect flow clásico** (`redirect_uri`
  obligatorio, cookie de `state`). Embedded Signup es arquitectónicamente distinto: un popup
  `FB.login()` sin `redirect_uri`, que nunca sale del SDK.
- `META_APP_ID` / `META_APP_SECRET` ya existen server-side en CRM-Nuevo (mismos nombres que
  LeadFlow viejo) pero **no** hay ninguna variante `NEXT_PUBLIC_` — necesaria porque `FB.init`
  corre en el navegador. Tampoco existe ningún `config_id` de WhatsApp todavía.
- En LeadFlow viejo, el `config_id` de WhatsApp vive bajo el **mismo App de Meta** que ya usa
  Publicidad — decisión que el usuario confirmó replicar aquí.

## Goals

- Agregar un botón "Conectar con un clic" que abre el popup real de Meta (Embedded Signup) para
  nuevas conexiones de WhatsApp.
- El backend descubre el WABA/número de forma segura consultando a Meta directamente
  (`/debug_token`), nunca confiando en lo que el navegador reporta.
- Reusar el pipeline de verificación/registro/suscripción/guardado que ya existe y está probado
  en producción (`route.ts` del formulario manual), en vez de duplicarlo.
- El popup y el formulario manual escriben en la misma tabla (`whatsapp_config`), con el mismo
  contrato — ambos caminos terminan siendo indistinguibles para el resto del sistema (webhook,
  envío de mensajes, Salud, etc.).

## Non-goals

- No se reemplaza nada para cuentas que ya tienen una fila en `whatsapp_config` conectada y
  funcionando — el popup es solo para conexiones nuevas o una reconexión que el usuario elija
  voluntariamente desde "opciones avanzadas".
- No se migra el "catalog auto-provisioning" que LeadFlow viejo hace después del signup (crear
  catálogo de productos en Meta) — es una feature de e-commerce aparte, no bloquea "conectar
  WhatsApp".
- No se decide en este documento el plan de reemplazo final de LeadFlow viejo por CRM-Nuevo
  (mismas URLs/BD/servidor) — confirmado que **todavía no ocurrió**, así que este port usa la
  configuración de Meta propia de CRM-Nuevo, aislada de la de LeadFlow viejo.
- No se migra Google Calendar ni Conectar Redes Sociales — esas ya están portadas en CRM-Nuevo.

## Anti-goals

- Que una cuenta ya conectada quede sin servicio, pierda su token, o se le pida re-autenticar
  porque se desplegó este cambio.
- Que el popup y el formulario manual terminen con comportamientos distintos ante el mismo error
  de Meta (p. ej. número no verificado) — deben compartir la misma capa de manejo de errores
  (`explainMetaError`/`metaErrorPayload`) que ya existe.

## Constraints

- Embedded Signup NUNCA debe enviar `redirect_uri` en el intercambio de código
  (`GET /oauth/access_token`) — enviar cualquier valor, incluso vacío, produce el error 191 (ya
  documentado como gotcha conocido, confirmado también en el código de LeadFlow viejo).
- El WABA/`phone_number_id` reales se obtienen SIEMPRE del lado servidor vía `/debug_token` con el
  token de la app — nunca se confía en un `waba_id` que el frontend pase como "pista".
- El popup escucha `window.postMessage` tipo `WA_EMBEDDED_SIGNUP` con evento `FINISH` **o**
  `FINISH_ONLY_WABA` (LeadFlow viejo tuvo un bug real por chequear solo `FINISH`).
- El `config_id` de WhatsApp se crea bajo el mismo App de Meta que ya usa Publicidad en CRM-Nuevo
  (decisión del usuario). Si ese App ID resulta ser distinto del que usa LeadFlow viejo, no hay
  problema — son sistemas separados hoy.
- Para probar el flujo de verdad (que llegue un mensaje entrante), Meta necesita alcanzar una URL
  pública — localhost no sirve. Se usará un túnel (ngrok) o el servidor de desarrollo accesible
  que ya se usa para verificación en este proyecto.

## Approaches (decididos con el usuario)

1. **App de Meta: compartido con Publicidad** (elegido) vs. App nuevo y separado. Se eligió
   compartir, replicando el patrón ya probado en LeadFlow viejo — menos apps que administrar, y
   el webhook compartido (`/api/whatsapp/webhook`) ya soporta múltiples Apps vía
   `META_APP_SECRET` como lista separada por comas (ver `.env.local.example`), así que agregar
   este App (si no coincide con uno ya listado) es aditivo, no disruptivo.
2. **UI: popup como principal, formulario manual como respaldo** (elegido) vs. reemplazo total.
   El formulario queda detrás de un acordeón "opciones avanzadas / conexión manual" para
   reconexiones problemáticas o casos que Embedded Signup no cubre.

## Diseño

### Frontend

- `ConnectWhatsAppButton` (nuevo componente) — solo se muestra cuando **no** hay configuración
  existente (`!config`) o cuando el usuario abre explícitamente "reconectar" desde opciones
  avanzadas. Carga el SDK de Facebook de forma perezosa (mismo patrón que
  `ConnectWhatsAppPanel.tsx` de LeadFlow viejo: inyecta `connect.facebook.net/.../sdk.js`, init
  con `NEXT_PUBLIC_META_APP_ID`), y dispara `FB.login(cb, { config_id:
  NEXT_PUBLIC_META_WHATSAPP_CONFIG_ID, response_type: "code", override_default_response_type:
  true })`.
- Escucha `window.postMessage` para `WA_EMBEDDED_SIGNUP` (`FINISH` y `FINISH_ONLY_WABA`) para
  capturar el `waba_id` que Meta reporta como pista (nunca se confía en él solo, el backend lo
  reconfirma).
- Al recibir el `code` del callback de `FB.login`, hace `POST
  /api/whatsapp/embedded-signup/complete` con `{ code, waba_id? }`.
- `whatsapp-config.tsx` se reorganiza: si no hay config, muestra `ConnectWhatsAppButton` arriba y
  el formulario manual completo colapsado bajo un `<Accordion>` "Conexión manual (avanzado)". Si
  ya hay config (cuenta existente), el comportamiento es exactamente el actual — sin cambios.

### Backend

- Nuevo: `src/lib/whatsapp/embedded-signup.ts` — `exchangeEmbeddedSignupCode(code)` (llama
  `GET /oauth/access_token` con `client_id`/`client_secret`/`code`, **sin** `redirect_uri`) y
  `discoverWabaFromToken(appAccessToken)` (llama `/debug_token` y lee `granular_scopes`/
  `target_ids` — fuente de verdad del lado servidor, igual que LeadFlow viejo).
- Refactor (sin cambio de comportamiento): se extrae de `POST /api/whatsapp/config` la lógica de
  "verificar + registrar + suscribir + persistir" a una función compartida
  `saveWhatsAppConnection({ accountId, userId, phoneNumberId, wabaId, accessToken, verifyToken,
  pin, source })` en `src/lib/whatsapp/save-connection.ts`. El handler POST existente pasa a ser
  un wrapper fino sobre esta función — mismo comportamiento, mismas respuestas, mismos tests
  existentes en verde.
- Nuevo: `POST /api/whatsapp/embedded-signup/complete` — intercambia el code, descubre
  WABA/token vía Meta, genera un `verify_token` aleatorio y un PIN de 6 dígitos aleatorio
  (el cliente nunca los ve ni los necesita en este flujo — Meta ya validó la identidad vía el
  popup), y llama a `saveWhatsAppConnection(..., source: 'embedded_signup')`.
- Variables de entorno nuevas: `NEXT_PUBLIC_META_APP_ID` (mismo valor que el `META_APP_ID`
  server-side existente — un App ID no es secreto), `NEXT_PUBLIC_META_WHATSAPP_CONFIG_ID` (nuevo,
  se crea en Meta for Developers bajo el App compartido).

### Casos borde (decisiones del builder, revisadas tras el chequeo de diseño)

- **El número ya tiene un PIN de verificación en dos pasos de una conexión previa (p. ej. venía
  de otro proveedor).** `registerPhoneNumber` con el PIN aleatorio generado fallará con el error
  conocido de Meta "PIN mismatch" (código 133005, ya visto en el proveedor viejo). Cuando
  `saveWhatsAppConnection` reciba específicamente ese error durante un flujo
  `source: 'embedded_signup'`, no lo trata como fallo final: guarda igual las credenciales
  (como ya hace hoy para cualquier error de `/register`, vía `registration_error`) y la UI del
  popup muestra un único campo adicional — "Este número ya tiene un PIN configurado, ingrésalo
  para terminar" — en vez de forzar al cliente a abrir todo el formulario manual. Es una
  degradación parcial y puntual, no una vuelta completa al formulario técnico.
- **El WABA descubierto tiene cero, uno o varios números de teléfono.** Un número → se
  selecciona automáticamente (caso normal, un clic). Varios números → antes de llamar a
  `saveWhatsAppConnection`, se muestra un selector simple con los números que devuelve
  `listWabaPhoneNumbers` (nombre verificado + número) para que el cliente elija cuál conectar.
  Cero números → significa que el cliente cerró el popup antes de terminar la verificación del
  número (consistente con que `FINISH_ONLY_WABA` puede llegar sin un número aún utilizable); se
  muestra un mensaje explícito pidiendo reabrir el conector y completar la verificación del
  número en la ventana de Meta, nunca un error genérico.

## Qué queda para quien implemente

- Verificar en el handshake GET del webhook (`src/app/api/whatsapp/webhook/route.ts`) si el
  `verify_token` por-cuenta realmente participa en algo más allá de mostrarse en pantalla, para
  confirmar que generarlo aleatoriamente en el flujo de Embedded Signup no rompe nada.
- Confirmar en Meta for Developers (fuera de este repo) el App ID real que CRM-Nuevo usa hoy para
  Publicidad, y crear ahí el nuevo "WhatsApp Embedded Signup config" — esto es configuración en
  el dashboard de Meta, no código.
- Elegir una URL pública de prueba (ngrok o el entorno de desarrollo accesible) para registrar el
  webhook de ese App y probar un mensaje entrante real antes de dar el flujo por completo.
