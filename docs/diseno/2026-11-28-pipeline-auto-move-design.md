# Pipeline automático (el bot crea y mueve negocios) — Diseño

**Estado:** borrador para aprobación del usuario (2026-11-28).

## Intención
Hoy el chatbot conversa y agenda citas, pero el Pipeline se mueve solo a mano: nadie crea el negocio cuando llega un lead por WhatsApp y nadie lo avanza cuando el cliente muestra interés. El usuario quiere que **el bot ayude al cliente final (la empresa que usa LeadFlow)** a mantener su embudo al día sin trabajo manual, sin que el bot haga desastres.

## Objetivos
1. **Crear el negocio solo** cuando un contacto sin negocio abierto escribe por WhatsApp, en la primera etapa del pipeline que el admin elija.
2. **Mover el negocio solo cuando se agenda una cita** con el bot (hecho seguro, sin IA), a la etapa que el admin elija.
3. **La IA avanza el negocio** según reglas escritas por el admin en cada etapa ("¿Cuándo pasa un lead aquí?").
4. **Candados:** solo hacia adelante; nunca Ganado/Perdido; si un humano mueve el negocio, la IA ya no lo toca; cada movimiento deja historial con el motivo; se puede deshacer con un clic; el responsable recibe una notificación.
5. Todo configurable por pipeline y **apagado por defecto** (no cambia nada para cuentas existentes hasta que el admin lo active).

## No objetivos
- Que el bot marque negocios como Ganado o Perdido (`deals.status`). Eso lo decide siempre una persona.
- Mover negocios hacia atrás.
- Puntuación de leads (lead scoring) o predicciones.
- Mover por citas creadas a mano en el Calendario: esas citas no guardan el contacto (`appointments.contact_id` es nulo en `POST /api/appointments`). Se puede agregar después.
- Cambiar cómo responde la IA (respuestas, handoff, agendar cita).

## Anti-objetivos (sería un fracaso aunque "funcione")
- Que la IA mueva negocios por lo que el **cliente final** le pida ("ponme como ganado"): solo cuentan las reglas del admin y la lista de etapas permitidas.
- Que un negocio salte de etapa sin que nadie pueda ver por qué.
- Que la IA pelee con el equipo: mover algo que un humano acaba de acomodar.
- Que una falla de la IA (sin API key, error del proveedor, respuesta rara) rompa el procesamiento del mensaje o la respuesta automática.

## Cómo funciona hoy (lo relevante)
- `pipelines` (sin columnas de configuración), `pipeline_stages` (`position` = orden; sin marca de ganado/perdido), `deals` (`stage_id`, `contact_id`, `conversation_id` opcional, `status` open/won/lost, `assigned_to`).
- No hay historial de movimientos. El equipo mueve negocios **desde el navegador** con `supabase.from('deals').update({ stage_id })` (`src/app/(dashboard)/pipelines/page.tsx:210-226`), solo con RLS.
- Cada mensaje entrante se procesa en `src/app/api/whatsapp/webhook/route.ts` dentro de `after()` (máx. 60 s): contacto → conversación → mensaje → `claimFirstInboundMessage` (atómico) → flujos → automatizaciones → respuesta IA (`dispatchInboundToAiReply`, `src/lib/ai/auto-reply.ts`).
- La IA usa la API key de cada cuenta (`ai_configs`; OpenAI, Anthropic u OpenAI-compatible, `src/lib/ai/generate.ts`). Soporta herramientas, pero solo usa **la primera** y en ese turno no hay texto; por eso **no** se agrega una herramienta nueva a la respuesta.
- Las citas del bot se confirman en `handleAppointmentConfirmationReply` (`src/lib/ai/appointment-confirmation.ts`) e insertan `appointments` con `contact_id`.
- Notificaciones: tabla `notifications` (tipo solo `conversation_assigned`, creada por trigger).
- Leads Web ya crea negocios (`src/app/api/public/leads-web/capture/route.ts`, `createDealIfMissing`): mismo criterio de duplicado que usaremos.

## Approaches considerados
1. **Reglas por etapa + llamada IA aparte + movimientos seguros sin IA + candados** (elegido por el usuario). Cada empresa arma su embudo en lenguaje normal; lo seguro no depende de la IA; la decisión de la IA está acotada a etapas permitidas y siempre deja rastro.
2. **Solo automatizaciones** (acción nueva "mover negocio" con disparadores fijos). Predecible, pero no entiende la conversación ("preguntó por precios") y obliga a armar muchas reglas.
3. **Herramienta "mover negocio" dentro de la respuesta de la IA.** Descartado: hoy la respuesta usa solo una herramienta y ese turno queda sin texto; mezclarlo rompería las respuestas y el agendamiento.

## Diseño

### 1. Datos (migración `097_pipeline_auto_move.sql`)
- `pipelines`:
  - `ai_auto_move boolean not null default false` — "El bot puede mover negocios".
  - `auto_create_from_whatsapp boolean not null default false` — "Crear un negocio cuando alguien sin negocio escribe por WhatsApp". **Como máximo uno por cuenta** (índice único parcial `(account_id) where auto_create_from_whatsapp`).
  - `appointment_stage_id uuid null references pipeline_stages(id) on delete set null` — "Etapa cuando agenda una cita".
- `pipeline_stages.auto_move_criteria text null` — "¿Cuándo pasa un lead aquí?". **Vacío = la IA nunca mueve a esta etapa** (así Ganado/Perdido quedan protegidos con solo dejarlos vacíos).
- Tabla nueva `deal_stage_events` (historial):
  `id`, `account_id`, `deal_id → deals on delete cascade`, `from_stage_id` (null al crear), `to_stage_id`, `actor text check in ('ai','system','user')`, `actor_user_id uuid null`, `reason text null`, `created_at`. RLS: lectura para miembros de la cuenta; escritura solo por trigger/funciones (no desde el navegador).
- `deals.ai_stage_locked boolean not null default false` — se pone en `true` cuando una persona mueve el negocio; desde ahí la IA no lo mueve (los movimientos seguros sí, solo hacia adelante).
- **Trigger** `AFTER UPDATE OF stage_id ON deals`: si `auth.uid()` no es nulo (movimiento desde la app) registra un evento `actor='user'` y marca `ai_stage_locked = true` (en un `BEFORE` para no hacer doble update). Así los movimientos manuales quedan en el historial **sin tocar el código del tablero**.
- **Función** `move_deal_stage(p_deal_id, p_to_stage_id, p_actor, p_reason)` `SECURITY DEFINER`, solo para el service role. En una sola transacción valida y mueve:
  - la etapa destino es del mismo pipeline del negocio;
  - el negocio está `open`;
  - solo hacia adelante (`position` destino > actual);
  - si `p_actor = 'ai'`: el pipeline tiene `ai_auto_move`, la etapa destino tiene criterio y el negocio no está bloqueado;
  - registra el evento con el motivo. Devuelve si movió o por qué no.
- Tipo de notificación nuevo `deal_stage_moved` (se amplía el `CHECK`).

### 2. Crear el negocio con un mensaje entrante (decisión del usuario: también leads antiguos)
En el webhook, en **cada** mensaje entrante (no solo el primero de la conversación), **después** de las automatizaciones: si la cuenta tiene un pipeline con `auto_create_from_whatsapp` y el contacto **no tiene ningún negocio abierto en ningún pipeline** (así no se duplica con Leads Web ni con la acción `create_deal` de una automatización), se crea el negocio en la etapa de menor `position`, con `contact_id`, `conversation_id`, título = nombre del contacto o teléfono, moneda de la cuenta, `status='open'`. Así los contactos que ya existían entran al embudo la próxima vez que escriben. Se registra un evento `actor='system'`, motivo "Escribió por WhatsApp". Una falla aquí se registra en el log y **no** detiene el resto del procesamiento. La comprobación es una consulta barata por mensaje; dos mensajes simultáneos del mismo contacto podrían crear dos negocios (mismo riesgo aceptado que Leads Web), así que la creación pasa por una función SQL que bloquea por contacto (`pg_advisory_xact_lock` sobre el `contact_id`) y vuelve a comprobar antes de insertar.

### 3. Mover al agendar una cita
En `handleAppointmentConfirmationReply`, después de insertar la cita: para cada negocio abierto del contacto en un pipeline con `appointment_stage_id`, llamar `move_deal_stage(..., actor='system', reason='Agendó una cita para el <fecha>')`. Solo hacia adelante; ignora el bloqueo humano (es un hecho, no una opinión de la IA). También al reprogramar no se mueve (ya estaba en esa etapa o más adelante).

### 4. La IA decide si avanzar
- **Cuándo (decisión del usuario: siempre):** en el webhook, después del paso de respuesta IA, para **todo** mensaje de texto entrante, **responda o no el bot**: también si un asesor tomó el chat, si la IA está en pausa/handoff, si llegó al máximo de respuestas, si una automatización o un flujo consumió el mensaje, o si la respuesta automática está apagada. Se evalúa solo si: la cuenta tiene una configuración de IA con proveedor y API key (`ai_configs.is_active`; **no** depende de `auto_reply_enabled`); el contacto tiene negocios abiertos en pipelines con `ai_auto_move`; el negocio no está bloqueado; hay al menos una etapa **más adelante** con criterio. Si no se cumple, no se llama a la IA (sin costo).
- **Qué se le manda:** los últimos ~20 mensajes de la conversación (cliente, bot y equipo), la etapa actual y la lista de etapas permitidas (solo las de adelante con criterio: id, nombre, criterio). Instrucción del sistema fija (no la del agente), que deja claro que el pedido del cliente no cuenta, solo los criterios.
- **Qué devuelve:** JSON `{ "stage_id": string|null, "confidence": 0-1, "reason": string }`. Se valida: `stage_id` debe estar en la lista permitida; se mueve solo si `confidence ≥ 0.7`. Cualquier otra cosa = no mover.
- **Llamada:** nuevo `src/lib/pipelines/ai-stage-decision.ts` que reutiliza `generate.ts` con la misma configuración de la cuenta (proveedor/modelo/API key), con tiempo límite de 15 s.
- **Consumo (decisión del usuario: no cuenta):** estas llamadas **no** se escriben en `ai_usage_log`, así no suman al consumo mensual del cliente (S/80) ni a su límite; Solmit absorbe el costo. Para poder vigilarlo, cada decisión deja una línea de log del servidor (`[pipeline-auto-move]` con cuenta, tokens y resultado), sin datos del mensaje.
- **Mover:** `move_deal_stage(..., actor='ai', reason)`. Máximo 3 negocios por contacto por mensaje.
- Errores (sin key, timeout, JSON inválido): se registran y no se mueve nada; la respuesta al cliente ya salió antes.

### 5. Notificación
Cuando la IA o el sistema mueven un negocio, se crea una notificación `deal_stage_moved` para: el responsable del negocio (`assigned_to`); si no hay, el agente asignado a la conversación; si no hay, los admins de la cuenta. Título "🤖 {negocio} pasó a {etapa}", cuerpo = motivo. Al hacer clic abre el Pipeline.

### 6. Pantallas
- **Configuración del pipeline** (`src/components/pipelines/pipeline-settings.tsx`, solo admins):
  - Interruptor "El bot puede mover negocios en este pipeline" (avisa si la IA no está configurada en Agentes de IA).
  - Interruptor "Crear un negocio cuando alguien escribe por primera vez por WhatsApp" (al activarlo en uno, se apaga en el otro pipeline de la cuenta).
  - Selector "Cuando agenda una cita, mover a: [etapa] / No mover".
  - En cada etapa, campo "¿Cuándo pasa un lead aquí?" con ejemplos de ayuda. Texto de ayuda: "Déjalo vacío en Ganado y Perdido: el bot nunca moverá a esas etapas."
- **Tarjeta del negocio:** ícono 🤖 pequeño si el último movimiento fue del bot o del sistema; al pasar el mouse muestra el motivo.
- **Detalle del negocio** (formulario de edición): sección "Historial" con cada movimiento (quién, de qué etapa a cuál, motivo, cuándo) y botón **"Deshacer"** en el último movimiento del bot/sistema que tenga etapa anterior (lo devuelve a esa etapa como movimiento humano, por lo que queda bloqueado para la IA). **La creación del negocio no tiene "Deshacer"**: si se creó por error, se borra a mano como hoy. Opción "Dejar que el bot vuelva a mover este negocio" si está bloqueado. Ambos controles los puede usar **quien hoy puede mover negocios** (rol agente o superior, igual que la RLS de `deals`); son actualizaciones normales del negocio desde el navegador.
- Textos en español e inglés (paridad de i18n).

## Restricciones
- Next.js 16, Supabase con RLS, i18n es/en con test de paridad, Vitest (TDD).
- La migración se aplica en Supabase **antes** de desplegar el código (igual que la 096).
- Nada cambia para cuentas existentes hasta activar los interruptores.
- El costo extra de IA es una llamada corta por mensaje entrante, **solo** en pipelines con el interruptor activo y si hay etapas por delante con criterio. No se cobra al cliente.

## Riesgos y cómo se cubren
- **El cliente intenta manipular al bot** ("muéveme a Ganado"): la lista de etapas permitidas sale del servidor, solo hacia adelante y solo etapas con criterio; Ganado/Perdido vacíos; además la instrucción del sistema lo prohíbe.
- **Carreras** (dos mensajes seguidos): `move_deal_stage` valida y mueve en una transacción; si el negocio ya avanzó, el segundo movimiento se rechaza por "no es hacia adelante".
- **Tiempo del webhook** (60 s): la decisión IA corre después de la respuesta y tiene 15 s de límite.
- **Etapa borrada:** `appointment_stage_id` queda nulo (`on delete set null`); las etapas con negocios ya no se pueden borrar.

## Lo que queda para quien construya
- Texto exacto del prompt de decisión y ejemplos de criterio en la ayuda.
- Diseño visual fino del historial y del ícono 🤖.
- Si conviene cachear "¿hay etapas por delante con criterio?" por pipeline dentro del mismo procesamiento.

## Decisiones del usuario (2026-11-28)
- La IA mueve negocios **siempre**, responda o no el bot.
- Los contactos que ya existían reciben su negocio **la próxima vez que escriben**.
- Las llamadas de decisión **no cuentan** para el consumo de IA del cliente.

## Decisiones de diseño (revisar)
- **Sin duplicados entre orígenes:** no se crea negocio si el contacto ya tiene uno abierto en cualquier pipeline (Leads Web, automatización o manual).
- **"Deshacer" no aplica a la creación** del negocio; se borra a mano.
- **Quién usa "Deshacer"**: los mismos roles que hoy mueven negocios.
- **Umbral de confianza 0.7** y **últimos 20 mensajes** como contexto.
- **El bloqueo humano no frena los movimientos seguros** (crear negocio, cita): son hechos, y siempre son hacia adelante.
- **Un solo pipeline por cuenta** crea negocios con los mensajes de WhatsApp, para no duplicar negocios.
- **La notificación cae a los admins** si el negocio y la conversación no tienen responsable.
- **Las citas creadas a mano** no mueven negocios por ahora (no guardan el contacto).
