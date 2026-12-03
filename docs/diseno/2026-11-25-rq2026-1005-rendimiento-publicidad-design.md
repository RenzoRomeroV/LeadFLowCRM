# RQ2026-1005: Rendimiento de Publicidad (Fase 1 — atribución WhatsApp + CPA manual) — Design

**Intent:** el jefe del usuario quiere ver, por anuncio de Facebook/Instagram, cuántos leads
generó, cuáles se convirtieron en venta, y el costo de adquisición — para decidir en qué anuncio
seguir invirtiendo y en cuál no. Esta fase construye la parte que **no depende de ningún permiso
nuevo de Meta**: atribución automática de leads de WhatsApp a un anuncio específico, gasto
ingresado a mano, y un tablero de comparación. La conexión real a la cuenta de anuncios de Meta
(gasto real en vivo, crear el anuncio desde el botón "Promocionar") queda para una Fase 2 aparte,
bloqueada por la aprobación de Meta de `ads_management`/`ads_read`.

**Por qué ahora:** pedido directo del usuario — "ya enfoquemos primero en lo de marketing, el
jefe lo quiere ver y lo necesita" — con el alcance acotado a WhatsApp primero; la atribución de
Leads Web queda pendiente de decidir después.

## Contexto encontrado (no asumido)

- CRM-Nuevo hoy (`social_posts`, `src/lib/social/meta-api.ts`) solo publica contenido orgánico y
  trae métricas de alcance/engagement orgánico (Page Insights) — **cero** datos de gasto, **cero**
  vínculo entre un lead/contacto/negocio y el anuncio/post del que vino.
- El sistema anterior del usuario (LeadFlow-Automator, repo aparte) ya probó en producción que
  Meta manda gratis, en el **primer mensaje entrante** de una conversación de WhatsApp que vino de
  un anuncio "Click to WhatsApp", un objeto `referral` con el ID real del anuncio, su texto/imagen
  y un código de clic (`ctwa_clid`) — sin pedir ningún permiso adicional. Eso ya está probado y
  funciona.
- Pero ese sistema **nunca desglosó por anuncio individual** — todo lead de anuncio pagado caía en
  una sola categoría genérica "Anuncio (Meta)". Ese es exactamente el hueco que esta fase cierra:
  agrupar por el ID real del anuncio, no por "vino de un anuncio" en general.
- Ese mismo sistema sí dejó un criterio bueno para no inflar números, confirmado por decisión
  explícita del usuario (2026-11-20): un negocio **abierto** solo cuenta como "interesado" si tuvo
  actividad reciente; si es viejo y sin seguimiento, se cuenta aparte. Se reutiliza igual aquí.
- "Promocionar" (crear el anuncio real desde el CRM) ya estaba explícitamente fuera de alcance en
  el RQ2026-1001 original, por la misma razón: Meta no ha aprobado `ads_management` para clientes
  reales todavía.

## Goals

- Capturar automáticamente, en el primer mensaje entrante de cada conversación nueva de WhatsApp
  que vino de un anuncio "Click to WhatsApp", los datos reales de ESE anuncio (id, texto, tipo de
  medio, código de clic) — sin que el usuario haga nada.
- Agrupar y mostrar, **por anuncio individual** (no todo junto): leads generados, interesados
  (negocio abierto con actividad reciente), ganados, perdidos.
- Permitir al usuario ingresar/editar cuánto gastó en cada anuncio detectado, y ponerle una
  etiqueta legible si quiere (el `headline` que manda Meta ya sirve de nombre por defecto).
- Calcular costo de adquisición: gasto ÷ leads, y gasto ÷ ventas ganadas.
- Un tablero "Rendimiento" dentro de Publicidad: tabla + gráfico comparando anuncios entre sí, para
  decidir en cuál seguir invirtiendo.

## Non-goals (esta fase)

- No se conecta ninguna cuenta de anuncios de Meta real (necesita `ads_read`, Fase 2).
- No se crea ningún anuncio real desde "Promocionar" (necesita `ads_management`, Fase 2 — mismo
  bloqueo ya documentado en RQ2026-1001).
- No se construye atribución orgánica vía código de referencia en el texto del post (el truco
  `(ref: XXXXXX)` que usaba el sistema viejo) — funciona mal en Instagram (el texto no es
  clickeable, limitación de la plataforma) y no fue pedido; se puede evaluar después si hace falta
  medir también publicaciones orgánicas sin pagar.
- No se atribuyen leads de **Leads Web** todavía — el usuario lo dejó pendiente de decidir aparte.
- El gasto es el que el usuario escribe a mano — no se valida contra Meta.
- El gasto es un total acumulado por anuncio, sin desglose por período/fecha (ver "Decisiones de
  diseño" — se puede agregar después).

## Anti-goals

- Que el usuario tenga que hacer algo extra para que la atribución de WhatsApp funcione (etiquetar
  manualmente cada conversación, pegar un código). Debe ser automática, usando lo que Meta ya manda
  gratis.
- Inflar el número de "interesados" contando cualquier trato abierto viejo sin seguimiento como si
  fuera uno activo.

## Constraints

- El objeto `referral` de Meta solo llega en el **primer** mensaje entrante de la conversación que
  vino del anuncio — no se repite después, así que hay que capturarlo en ese momento exacto o se
  pierde. No llega en absoluto para anuncios de ubicación "WhatsApp Status".
- El `source_id`/ad id del `referral` es el ID del **anuncio**, no necesariamente el mismo ID que
  `social_posts.facebook_post_id` (que es el post orgánico) — hoy no hay forma confiable de saber
  qué post originó qué anuncio sin la Marketing API conectada (Fase 2). El anuncio se trata como su
  propia entidad, vinculable a un post manualmente si el usuario quiere, nunca asumido automático.
- Mismo patrón de aislamiento por cuenta que todo lo demás en CRM-Nuevo: el gasto y la atribución
  son datos de la cuenta, nunca cruzados entre cuentas distintas.

## Approach

- **Captura**: extender `src/app/api/whatsapp/webhook/route.ts` para leer `message.referral`
  cuando esté presente, en **cada** mensaje entrante que lo traiga — no solo cuando la conversación
  se acaba de crear. Ver "Decisión de diseño" abajo sobre por qué.
- **Esquema nuevo**: tabla **nueva, de solo inserción**, `ad_attributions` (una fila por cada clic
  detectado: `account_id`, `contact_id`, `ad_id`, `headline`, `body`, `source_url`, `media_type`,
  `ctwa_clid`, `captured_at`) — no columnas en `conversations`. Más una tabla `ad_spend` con el
  gasto manual por `ad_id`, por cuenta (un valor editable, acumulado — ver non-goal nuevo abajo).
- **"Interesados" vs. frío**: mismo criterio ya probado — negocio con `status = 'open'` y
  `updated_at` dentro de una ventana configurable (ej. 14 días) cuenta como interesado; más viejo
  se cuenta aparte, nunca mezclado.
- **UI**: nueva pestaña/página "Rendimiento" dentro de Publicidad — tabla por anuncio (leads /
  interesados / ganados / perdidos / gasto / CPA) + gráfico de barras comparando anuncios, mismo
  patrón de tabla+gráfico Tremor ya usado en el módulo SuperAdmin esta sesión.

## Decisiones de diseño (resueltas tras la revisión del builder)

La revisión encontró un problema real en el primer borrador: atar la captura a "la conversación se
acaba de crear" significa que, como solo existe **una** fila de `conversations` por contacto para
siempre (nunca una segunda), un contacto que ya habló antes y después hace clic en un anuncio
**distinto** no generaría ninguna atribución nueva — justo el caso de "¿sigo invirtiendo en este
anuncio o ya no?" para alguien que vuelve a interesarse. Decisiones tomadas para resolverlo:

1. **Se captura cada clic de anuncio, no solo el primero por contacto.** La tabla `ad_attributions`
   es de solo inserción — cada mensaje entrante con `referral` genera una fila nueva, exista o no
   ya una conversación con ese contacto. "Leads de un anuncio" se cuenta como **contactos
   distintos** con al menos una fila para ese `ad_id` (un mismo contacto haciendo clic dos veces en
   el mismo anuncio no se cuenta dos veces).
2. **Atribución de negocios = último anuncio que tocó ese contacto ("last-touch").** Con pipelines
   múltiples, un contacto puede tener varios negocios abiertos en paralelo. En vez de intentar
   repartir cada negocio entre distintos clics (ambiguo y fácil de hacer mal), todos los negocios
   de un contacto cuentan hacia el **anuncio más reciente** que ese contacto haya clicado. Es el
   mismo modelo "last-touch" que usa cualquier herramienta de marketing cuando no hay forma de
   separar el negocio por canal exacto — más simple y predecible que intentarlo exacto y fallar en
   silencio.
3. **El gasto es un solo valor acumulado editable por anuncio, no por período.** La revisión notó
   que sin fecha, el CPA es un número de "todo el tiempo" y no muestra si un anuncio está mejorando
   o decayendo. Correcto, pero se deja fuera de esta fase a propósito — es la versión más simple
   que ya responde "¿este anuncio vale la pena?", y el desglose por período se puede agregar
   después si hace falta sin romper nada (se le agregaría una fecha a `ad_spend` más adelante).

## Lo que queda al builder

- Ventana exacta de "actividad reciente" para interesados (14 días propuesto, ajustable).
- Dónde vive exactamente la nueva pestaña "Rendimiento" dentro de la navegación de Publicidad.
