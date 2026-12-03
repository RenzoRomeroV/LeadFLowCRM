# Prospección automática (Google Maps → WhatsApp / llamadas) — diseño

Fecha: 2026-12-02 · Estado: borrador para revisión

## 1. Intención

Solmit vende software, automatización (chatbots WhatsApp, reservas) y páginas web. Hoy no tiene una forma
sistemática de encontrar negocios que lo necesiten. Este RQ agrega al CRM un módulo **Prospección** que:

1. Busca negocios en Google Maps por rubro y zona (ej. "barberías en Miraflores").
2. Arma un listado revisable con lo que Google sabe de cada uno (teléfono, web, calificación, reseñas,
   horario) y una **oferta sugerida** según esos datos (sin web → página web; muchas reseñas → automatización).
3. Separa **celulares** (lista para WhatsApp) de **fijos** (lista de llamadas para la asesora de Solmit).
4. Envía a los celulares aprobados una **plantilla de marketing aprobada por Meta**, **uno cada 5 minutos**,
   solo en horario laboral, desde el **número principal** de WhatsApp de la cuenta.
5. Cuando el negocio responde, entra el **chatbot del CRM** sabiendo de qué campaña y oferta viene, con el
   objetivo de agendar una demo; el lead entra al pipeline.

Es primero para uso de Solmit; si funciona, el jefe invertirá para potenciarlo (más volumen, más fuentes) y
quizá ofrecerlo a clientes del CRM.

## 2. Objetivos, no-objetivos, anti-objetivos

**Objetivos**
- Encontrar prospectos reales y contactables con datos para personalizar el mensaje.
- Contactarlos por WhatsApp sin poner en riesgo el número principal.
- Que la asesora tenga una lista de llamadas con toda la información de cada negocio y registre el resultado.
- Medir: enviados, respondieron, interesados, demos, exclusiones, costo de búsquedas.

**No-objetivos (por ahora)**
- Otras fuentes (LinkedIn, Facebook, scraping de directorios). Prohibido por términos o fuera de alcance.
- Correo electrónico como canal (posible Fase 4).
- Que la IA lea las reseñas para personalizar (Fase 4; pide campos más caros de Google).
- Varios números de WhatsApp por cuenta. **Decisión del usuario: todo sale del número principal**, para que el
  lead converse siempre con el mismo número.
- Clave de Google por cuenta (UI). Mientras sea solo para Solmit, se usa una clave global del servidor.

**Anti-objetivos (sería un fracaso aunque "funcione")**
- Que la calidad del número principal llegue a ROJO o Meta lo restrinja.
- Escribir de nuevo a alguien que dijo "No, gracias" (en cualquier campaña futura).
- Enviar fuera de horario, en ráfagas, o dos veces al mismo negocio.
- Gastar en Google sin control (búsquedas sin límite).

## 3. Restricciones

- **Meta:** el primer mensaje a quien no escribió en 24 h debe ser una **plantilla aprobada** (categoría
  marketing, se cobra por mensaje). Las plantillas las crea el usuario en el CRM / WhatsApp Manager.
- **Calidad del número:** Meta no da el número de bloqueos/reportes, solo la **calidad** (GREEN/YELLOW/RED) y el
  **límite de mensajes**. El CRM ya los lee: `getPhoneNumberHealth` en `src/lib/whatsapp/meta-api.ts` +
  `parseQualityRating` en `src/lib/whatsapp/phone-health.ts`.
- **Legal (Perú):** Ley 29733 de datos personales y registro "Gracias No Insista" (Indecopi). El mensaje se
  identifica como Solmit, ofrece salida ("No, gracias") y la exclusión es permanente. La revisión legal es del
  usuario; el sistema solo garantiza la exclusión y el horario.
- **Google Places API (New):** clave en `GOOGLE_PLACES_API_KEY` (servidor; ya creada, restringida a Places API
  (New), proyecto LeadFlow, alerta de presupuesto 10 USD). Text Search devuelve hasta 20 resultados por página y
  hasta 3 páginas (60) por consulta; cada página es una petición facturada. Teléfono, web y calificación son
  campos del SKU más caro: pedir solo los campos necesarios (field mask).
- **Teléfonos Perú:** celular = 9 dígitos que empiezan con 9 (con o sin +51). Todo lo demás (01-…, fijos de
  provincia) va a llamadas. Solo se busca en Perú (`regionCode: PE`) en esta versión.
- Stack: Next.js 16, Supabase (RLS por `is_account_member`), cron cada minuto en `crm-cron`
  (`deploy/leadflow-server/crontab`, header `x-cron-secret`), migraciones numeradas (la siguiente es **106**),
  `redeem-invitation-migration.test.ts` exige revisar toda tabla nueva con `account_id`.

## 4. Enfoques considerados

| Enfoque | Pros | Contras |
|---|---|---|
| **A. Módulo propio "Prospección" con su cola y envío por goteo en el servidor (cron)** — elegido | Pausa entre envíos real (5 min), horario, pausa por calidad; no depende de tener el navegador abierto; tablas propias para fijos/llamadas | Más código nuevo |
| B. Reusar Difusiones tal cual (importar el listado como contactos y lanzar una difusión) | Casi sin código | Las difusiones envían en ráfaga desde el navegador (10 cada 1 s); sin pausa de 5 min, sin horario, sin pausa por calidad; mezcla prospectos con contactos reales |
| C. Herramienta externa (Apify / n8n) + CSV | Rápido de probar | Fuera del CRM, sin chatbot con contexto, sin métricas, términos dudosos |

Se elige **A**, reutilizando piezas existentes: `sendTemplateMessage` y `resolveTemplateRow` (envío de
plantillas), `findOrCreateContact` / `findExistingContact` (contactos), `ad_attributions` +
`loadAdContextText` (contexto para el chatbot, ya usado para publicaciones), `ensureDealForInbound` (pipeline),
`getPhoneNumberHealth` (calidad), y el patrón de `scheduled-sweep` (cron con reclamo atómico).

## 5. Diseño

### 5.1 Acceso
- Módulo visible solo para la **cuenta de Solmit**: la que tiene `accounts.leads_web_user_id` configurado (la
  misma marca que ya habilita Leads Web y Tracking Solmit), para **todos sus miembros** (la asesora incluida).
  Así otros clientes del CRM no gastan la clave de Google de Solmit. Rol mínimo: admin para buscar, campañas y
  ritmo; agente para aprobar/descartar y trabajar la lista de llamadas; viewer solo lectura.
- El ritmo (pausa, límite diario, horario) y la pausa por calidad viven en una fila por cuenta
  (`prospecting_settings`), no en la campaña (ver decisión 8.1): una pausa por calidad detiene todos los envíos
  de la cuenta.
- Entrada en el menú: **Prospección**, con pestañas **Buscar · WhatsApp · Llamadas · Campañas · Resultados**.

### 5.2 Datos (migración 106)

`prospect_searches` — una por búsqueda: `id, account_id, query` (rubro), `location` (zona),
`pages_fetched` (peticiones facturadas), `results_count, new_count, created_by, created_at`.

`prospects` — un negocio:
- Identidad: `id, account_id, search_id, place_id` (**único por cuenta**: no se repite un negocio).
- Datos Google: `name, category, address, phone_raw, phone_normalized, phone_kind ('mobile'|'landline'|'none'),
  website, rating, reviews_count, google_maps_url, business_status, opening_hours_text`.
- Oferta: `offer ('web'|'automation')`, elegida por regla (5.3) y editable.
- Estado WhatsApp (celulares): `status 'new'|'approved'|'discarded'|'queued'|'sent'|'replied'|'interested'|
  'not_interested'|'opted_out'|'failed'`, `campaign_id, sent_at, whatsapp_message_id, error, contact_id`.
- Estado llamada (fijos, y celulares que el usuario mande a llamadas): `call_status 'pending'|'no_answer'|
  'interested'|'not_interested'|'call_back'`, `call_notes, call_back_at, called_by, called_at`.

`prospect_opt_outs` — exclusión permanente: `account_id, phone_normalized` (único), `reason, created_at`.
Se consulta antes de cada envío y al importar resultados (quedan como `opted_out`).

`prospect_campaigns` (Fase 2): `id, account_id, name, template_name, template_language, offer,
interval_minutes` (def. 5), `daily_limit` (def. 30, ver 5.5), `window_start/window_end` (def. 09:00–18:00),
`window_days` (def. lun–sáb), `timezone` (def. America/Lima), `status 'draft'|'running'|'paused'|'finished'`,
`pause_reason, last_sent_at, last_quality, last_quality_checked_at, created_by, created_at`.

RLS: lectura/escritura para miembros de la cuenta; envío y cron con `supabaseAdmin()`. Actualizar
`redeem_invitation` (o la lista de tablas sin datos de dominio) según `redeem-invitation-migration.test.ts`.

### 5.3 Búsqueda (Fase 1)
- Formulario: **rubro** (texto libre + chips sugeridos: restaurantes, cafeterías, barberías, salones y spas,
  clínicas dentales, veterinarias, gimnasios, academias, inmobiliarias, hoteles y hostales) y **zona** (distrito
  o ciudad). Consulta a Google: `"<rubro> en <zona>, Perú"`, `languageCode es`, `regionCode PE`.
- Field mask: `displayName, primaryTypeDisplayName, formattedAddress, nationalPhoneNumber,
  internationalPhoneNumber, websiteUri, rating, userRatingCount, businessStatus, googleMapsUri,
  regularOpeningHours.weekdayDescriptions, id`. Hasta 3 páginas (60 resultados), el usuario elige 20/40/60.
- Se descartan: `businessStatus` ≠ OPERATIONAL, `place_id` ya existente en la cuenta, teléfonos que ya son
  contacto del CRM (se marcan "ya es contacto", no se importan como nuevos), y los excluidos (opt-out).
- **Regla de oferta:** sin `websiteUri` → `web`; con web → `automation`. Editable por fila.
- **Control de gasto:** tope mensual de peticiones a Google por cuenta, `PROSPECTING_MONTHLY_PAGE_CAP`
  (def. 300). La pantalla muestra "búsquedas usadas este mes: N / tope". Al llegar al tope, no busca.
- Llamada a Google siempre desde el servidor (ruta API); la clave nunca llega al navegador.

### 5.4 Listados (Fase 1)
- **WhatsApp:** celulares `new` con datos, oferta, mensaje que recibiría (vista previa de la plantilla con las
  variables). Acciones: aprobar / descartar (individual y masivo), cambiar oferta, mover a llamadas, exportar CSV.
- **Llamadas (asesora):** fijos (y los movidos). Muestra nombre, rubro, dirección, teléfono, web sí/no,
  calificación y reseñas, horario, enlace a Google Maps, oferta y un **guion corto** según la oferta. La asesora
  marca el resultado (no contestó / interesado / no interesado / volver a llamar + fecha) y notas.
  "Interesado" crea el contacto en el CRM (etiqueta `Prospección`) y su negocio en el pipeline.
  "No interesado" agrega el teléfono a exclusiones.

### 5.5 Campañas y envío por goteo (Fase 2)
- Crear campaña: nombre, plantilla aprobada (lista de `message_templates` con estado aprobado), oferta (filtra
  qué prospectos aprobados entran), ritmo. Variables: `{{1}}` = nombre del negocio, `{{2}}` = calificación
  (ej. "4.9"); si la plantilla tiene otras, se mapean a campos del prospecto.
- **Cron** `POST /api/prospecting/cron` cada minuto (agregar a `crontab`, mismo `x-cron-secret`). Por cada
  campaña `running`:
  1. Dentro de la ventana horaria y día permitidos (zona horaria de la campaña); si no, nada.
  2. `now - last_sent_at ≥ interval_minutes` y enviados hoy < `daily_limit`; si no, nada.
  3. Calidad: si `last_quality_checked_at` tiene > 30 min, consultar `getPhoneNumberHealth`. **YELLOW → pausar**
     (`pause_reason = 'quality_yellow'`), **RED → pausar todas las campañas de la cuenta**. Avisar al usuario
     (notificación del CRM si existe; si no, banner en el módulo).
  4. Tasa de rechazo del día (no interesados + exclusiones) / enviados del día > 15 % con ≥ 10 enviados →
     pausar (`pause_reason = 'opt_out_rate'`).
  5. Reclamar atómicamente el siguiente prospecto `approved` de la campaña (orden: más reseñas primero),
     verificar exclusiones otra vez, crear/buscar el contacto, enviar con `sendTemplateMessage` (botones
     quick-reply con payload `PROSPECT_YES:<prospect_id>` / `PROSPECT_NO:<prospect_id>`), guardar el mensaje en
     la conversación igual que hace una difusión, marcar `sent` + `whatsapp_message_id`, y registrar
     `ad_attributions` (`ad_id = prospect:<campaign_id>`, `headline = "Prospección: <oferta>"`, `body` = texto de
     la plantilla ya armado, `media_type = 'prospecting'`) para que el chatbot sepa de dónde viene.
  6. Error de Meta: `failed` + error; error de "no es WhatsApp" → mover a llamadas.
- **Rampa recomendada** (valores por defecto, editables): primera semana 30/día; luego 50; luego 100 si la
  calidad sigue verde. Con 5 min de pausa y 9 h de ventana, el máximo físico es ~108/día.
- Botones de campaña: iniciar, pausar, reanudar (reanudar tras pausa por calidad pide confirmación y muestra la
  calidad actual).

### 5.6 Respuestas (Fase 2–3)
- Webhook (`src/app/api/whatsapp/webhook/route.ts`): si `interactiveReplyId` empieza con `PROSPECT_`:
  - `PROSPECT_NO` → prospecto `not_interested`, teléfono a `prospect_opt_outs`, respuesta breve de cortesía
    ("Entendido, gracias por su tiempo. No volveremos a escribirle."), **sin chatbot**.
  - `PROSPECT_YES` → prospecto `interested` y **llamar explícitamente al chatbot** (hoy el auto-reply ignora
    mensajes interactivos; hace falta una rama propia, como la de los botones de citas).
- Texto libre de un prospecto con `status = sent` → `replied`; frases claras de rechazo ("no me interesa",
  "no gracias", "stop", "no escriban", "baja") → `opted_out` + exclusión + cortesía; si no, sigue el chatbot.
- El chatbot recibe el origen por `loadAdContextText` (ya existe). El texto de contexto de prospección agrega el
  **objetivo**: entender cómo atienden hoy, mostrar un ejemplo y **agendar una demo** (el CRM ya agenda con Google
  Calendar si la cuenta lo tiene conectado).
- Pipeline: `ensureDealForInbound` ya crea el negocio al primer mensaje entrante.

### 5.7 Resultados (Fase 3)
Por campaña y total: enviados, entregados, leídos, respondieron, interesados, no interesados/exclusiones, demos
agendadas, calidad actual, peticiones a Google del mes. Llamadas: por resultado y por asesora.

## 6. Plantillas (las crea el usuario; texto sugerido)

**A — automatización** (`prospeccion_automatizacion`, marketing, es):
> Hola, {{1}} 👋 Vimos que tienen {{2}} ⭐ en Google, ¡felicitaciones! Somos Solmit: automatizamos la atención
> por WhatsApp (reservas, pedidos y respuestas 24/7) para que no se pierda ningún cliente aunque estén ocupados.
> ¿Le muestro en 2 minutos cómo funcionaría en su negocio?
> Botones: [Sí, quiero ver] [No, gracias]

**B — página web** (`prospeccion_web`, marketing, es):
> Hola, {{1}} 👋 Encontramos su negocio en Google Maps y notamos que aún no tiene página web. En Solmit creamos
> webs y sistemas para que sus clientes lo encuentren y reserven en línea. ¿Le enviamos un ejemplo hecho para su
> rubro?
> Botones: [Sí, envíenme] [No, gracias]

## 7. Fases y criterios de aceptación

**Fase 1 — Búsqueda y listados (no envía nada)**
- Buscar "barberías en Miraflores" trae hasta 60 negocios operativos, sin repetidos ni contactos existentes ni
  excluidos, separados en WhatsApp (celulares) y Llamadas (fijos), con oferta sugerida.
- Aprobar/descartar/mover/exportar CSV; la asesora registra resultados y notas; "Interesado" crea contacto +
  negocio en el pipeline.
- Tope mensual de peticiones visible y respetado; la clave nunca sale del servidor.

**Fase 2 — Campañas por goteo**
- Una campaña con 3 prospectos aprobados envía uno cada 5 min, solo dentro del horario, y se detiene en el
  límite diario.
- Calidad YELLOW pausa la campaña; RED pausa todas; tasa de rechazo > 15 % pausa.
- "No, gracias" excluye para siempre; una campaña nueva nunca vuelve a enviarle.

**Fase 3 — Chatbot, pipeline y resultados**
- "Sí" activa el chatbot con el contexto de la campaña y el objetivo de agendar demo.
- Pantalla de resultados con las métricas de 5.7.

## 8. Decisiones tomadas tras la revisión (decisión del diseñador, corregibles)

1. **Ritmo y límite diario son por número (cuenta), no por campaña.** Las campañas `running` de una cuenta
   comparten una sola cola: el cron envía como máximo 1 mensaje cada `interval_minutes` por cuenta y respeta un
   único límite diario por cuenta (se toma el menor de las campañas activas); entre campañas se alterna. La tasa
   de rechazo (15 %) también se mide por cuenta. Motivo: lo que se protege es el número.
2. **La rampa 30 → 50 → 100 es una recomendación**, no automática: `daily_limit` es un campo editable y la
   pantalla muestra la sugerencia según la calidad actual.
3. **Contacto al enviar, negocio en el pipeline solo si no rechaza.** Al enviar se crea/busca el contacto
   (hace falta para guardar el mensaje en su conversación) con la etiqueta `Prospección`. El webhook NO llama a
   `ensureDealForInbound` cuando el mensaje es `PROSPECT_NO` o una frase de rechazo de un prospecto; en
   cualquier otra respuesta sí.
4. **"Sí" respeta las reglas del chatbot.** Se invoca el auto-reply con sus chequeos normales (IA activa, no
   asignado a humano). Si la IA está apagada, la conversación queda sin leer para el equipo, como cualquier
   mensaje entrante.
5. **Teléfonos que ya son contacto del CRM** se guardan con `status = 'existing_contact'` (no aparecen en las
   listas, sí en los conteos de la búsqueda) para no volver a importarlos.
6. **Lista de llamadas compartida**: todos los agentes ven la lista completa; se registra `called_by`.
7. **Elegibilidad por calificación** (aprobado por el usuario 2026-12-02 como recomendación por defecto):
   sin web → oferta `web` (plantilla B), con o sin reseñas; con web y rating ≥ 4.0 y ≥ 20 reseñas → oferta
   `automation` (plantilla A); con web y por debajo de eso → va a **Llamadas** (no WhatsApp). Umbrales en
   constantes. Si la plantilla usa `{{2}}` y no hay rating, el prospecto no es elegible para esa plantilla.
8. **Alcance de "No, gracias"**: bloquea todo envío de prospección (`prospect_opt_outs`) y además etiqueta al
   contacto con **"No contactar"** para poder excluirlo en Difusiones con el filtro de etiquetas existente. No
   se modifican otros caminos de envío.
9. **Módulo propio**: "Prospección" es un módulo nuevo del menú (no dentro de Publicidad ni Difusiones).

## 9. Fase 2 (2026-12-03, aprobada por el usuario)

- **Rubros: selección múltiple** de una lista de ~30 rubros cortos (restaurantes, cafeterías, clínicas
  dentales, academias…) con **"Todos"** y **"Otro rubro"** libre. Sin excepciones de rubro.
- **Zona por ubigeo** (archivo del usuario, 1,874 distritos → `src/lib/prospecting/ubigeo-peru.json`):
  departamento (uno) → provincia (una) → **distritos múltiples** con "Todos".
- **Resultados: todos** (hasta 60 por combinación rubro × distrito, límite de Google; se detiene antes si
  Google no tiene más). Se elimina el selector 20/40/60.
- **Estimado antes de buscar** (combinaciones, búsquedas mínimas y máximas, lo que queda del tope) y
  **búsqueda en segundo plano** con progreso: la búsqueda es un trabajo (`prospect_searches`) que procesan
  la propia petición (`after()`) y el cron cada minuto, con bloqueo para que no lo procesen dos a la vez. Si
  se llega al tope mensual, el trabajo se detiene con estado `capped`. El tope queda en **300** (el usuario
  prefirió no subirlo; el tope no cambia lo que cobra Google).
- Cada prospecto guarda **rubro, distrito (ubigeo) y ubicación (lat/lng de Google)**.
- **Mapa en Resultados**: una burbuja por distrito (centro = promedio de las ubicaciones de sus negocios),
  tamaño por "Encontrados" o "Interesados" (selector), lista de distritos ordenada al lado.
- **Guía corta en cada pestaña** (cómo funciona), que se puede cerrar.
- Listas con "Ver más" (no se dibujan miles de filas) y filtro por distrito.

## 10. Lo que queda a criterio de quien construye
- Componentes de UI concretos, paginación de listas, textos exactos de la interfaz (es/en).
- Si el envío reutiliza `broadcast-core` (persistencia del mensaje en la conversación) o una función propia
  equivalente; el requisito es que el mensaje enviado aparezca en la conversación del contacto.
- Forma del aviso de pausa (notificación existente del CRM o banner del módulo).
- Lista exacta de frases de rechazo y si se normalizan sin tildes.
