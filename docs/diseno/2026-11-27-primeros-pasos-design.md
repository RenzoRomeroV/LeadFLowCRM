# Primeros pasos — guía de conexión para que el CRM funcione al 100 % — Diseño

## Intención y por qué

El cliente configura su CRM **solo, sin ayuda de Solmit**. Hoy no tiene forma de enterarse de todo lo que
puede conectar: el Panel muestra una lista de "primeros pasos" (`src/components/dashboard/setup-checklist.tsx`)
con solo 4 pasos genéricos (WhatsApp, contactos, plantilla aprobada, invitar compañero) y **desaparece
apenas llega la primera conversación** (`needsSetup = !hasConversations`, `src/lib/dashboard/overview.ts`).
Así, un cliente que ya recibe mensajes nunca descubre que puede conectar Google Calendar para sus citas,
Facebook/Instagram para publicar, o un agente de IA que responda solo.

Se quiere un **lugar permanente** que diga qué le falta conectar, por qué le sirve cada cosa (una frase
corta: "qué ganas si lo conectas") con el **logo oficial** de cada integración, un botón que lo lleve
directo a donde se conecta, y un **contador en el menú lateral** que le recuerde los pendientes
(la "campanita" que pidió el usuario).

## Goals

- Nueva página **"Primeros pasos"** con todos los pasos agrupados en **Esencial / Recomendado / Opcional**,
  barra de progreso, una descripción corta por paso y un botón que lleva a la pestaña exacta donde se conecta.
- **Ítem nuevo en el menú lateral** con un contador de pasos pendientes (Esencial + Recomendado no
  completados), con el mismo estilo de contador que ya usa "Notificaciones" en `src/components/layout/sidebar.tsx`.
- Estado de cada paso **calculado en vivo** desde lo que realmente está conectado: si el cliente
  desconecta Google, el paso vuelve a aparecer pendiente.
- **Logos oficiales** con sus colores de marca para WhatsApp, Google Calendar, Facebook e Instagram.
- Paso opcional descartable con **"No lo uso"** y paso manual **"Ya lo hice"** para lo que no se puede
  detectar; ambos se guardan **por cuenta**, así que valen para todos los administradores de esa cuenta.
- La tarjeta del Panel se queda como **atajo**: mientras haya pendientes Esencial/Recomendado, muestra
  el progreso y un botón "Ver primeros pasos" que lleva a la página nueva.

## Non-goals

- No usar la tabla `notifications` ni la campana de notificaciones: hoy acepta un solo tipo de aviso
  (`conversation_assigned`, `supabase/migrations/027_notifications.sql`), y un aviso leído desaparece,
  que es justo el problema que se quiere evitar.
- No incluir **difusión por WhatsApp** (el usuario la descartó: no es importante para el CRM).
- No incluir "añadir contactos" ni "Leads Web" en la lista nueva. Los contactos llegan solos con los
  mensajes, y Leads Web solo aplica a clientes con landings.
- No detectar el método de pago vía API de Meta (no hay una señal confiable): es un paso manual.
- No mostrar el avance de cada cliente en SuperAdmin (el cliente lo hace solo; puede venir después).

## Anti-goals

- Que se muestre como pendiente algo que ya está conectado, o como listo algo que no lo está: el estado
  sale de los datos reales, nunca de un clic.
- Que se moleste a los **agentes** con pendientes que no pueden resolver (solo los administradores
  pueden conectar integraciones).
- Que el contador sea permanente aunque el cliente ya decidió no usar algo: lo opcional se puede descartar.

## Los pasos

| Grupo | id | Paso | Descripción corta (es) | Listo cuando | Botón lleva a |
|---|---|---|---|---|---|
| Esencial | `whatsapp` | Conecta tu WhatsApp | Recibe y responde los mensajes de tus clientes en la bandeja de entrada. | existe fila de `whatsapp_config` de la cuenta con `status = 'connected'` | `/settings?tab=whatsapp` |
| Esencial | `payment` | Agrega tu método de pago en WhatsApp Manager | Sin una tarjeta, Meta no te deja enviar plantillas a tus clientes. | el administrador marcó **"Ya lo hice"**, **o** la cuenta ya envió con éxito al menos un mensaje de plantilla (estado enviado/entregado/leído), porque eso prueba que el pago funciona | link externo a WhatsApp Manager (`https://business.facebook.com/wa/manage/home/`) en pestaña nueva + botón "Ya lo hice" |
| Esencial | `template` | Consigue una plantilla aprobada | Te permite escribirle primero a un cliente, o retomar una conversación después de 24 horas. | hay al menos una `message_templates` aprobada (mismo criterio que hoy usa `hasApprovedTemplate`) | `/settings?tab=templates` |
| Recomendado | `google_calendar` | Conecta Google Calendar | Agenda citas desde el CRM y deja que tu agente de IA las reserve solo. | existe fila de `google_calendar_accounts` de la cuenta con `active = true` | `/settings?tab=google` |
| Recomendado | `facebook` | Conecta tu página de Facebook | Publica tus anuncios en tu página sin salir del CRM. | existe fila de `social_accounts` con `platform = 'facebook'` | `/settings?tab=social` |
| Recomendado | `instagram` | Conecta tu Instagram | Publica también en Instagram desde el mismo lugar. | existe fila de `social_accounts` con `platform = 'instagram'` | `/settings?tab=social` |
| Recomendado | `ai_agent` | Activa tu agente de IA | Responde automáticamente a tus clientes las 24 horas. | existe `ai_configs` de la cuenta con `is_active = true` **y** `auto_reply_enabled = true` (solo `is_active` deja sugerencias de borrador, no responde solo) | `/agents` |
| Opcional | `first_post` | Crea tu primera publicación | Prepara un anuncio para Facebook o Instagram desde Publicidad. | existe al menos un `social_posts` de la cuenta, en cualquier estado | `/publicidad` |
| Opcional | `team` | Invita a tu equipo | Reparte las conversaciones entre tus vendedores. | la cuenta tiene más de 1 miembro (mismo criterio que hoy `memberCount > 1`) | `/settings?tab=members` |

Textos en inglés: traducción directa, en `messages/en.json` y `messages/es.json` (paridad obligatoria).
Cada paso tiene `title`, `description` y `action` (texto del botón, p. ej. "Conectar", "Crear", "Invitar").

Reglas:
- **Contador del menú** = pasos de Esencial + Recomendado no completados. Lo Opcional nunca suma al contador.
- **"No lo uso"**: en **todos** los pasos Recomendado y Opcional (un cliente puede no usar citas, redes o
  IA). Los pasos Esencial `whatsapp` y `template` no se pueden descartar. Un paso descartado se muestra al
  final, atenuado, con "Mostrar de nuevo", y deja de contar.
- **"Ya lo hice"**: solo en `payment`. Se puede deshacer.
- Cuando todo Esencial + Recomendado está listo o descartado: el contador desaparece del menú, la tarjeta
  del Panel deja de mostrarse y la página muestra un estado "¡Tu CRM está listo!" con la lista completa.

## Approaches (elegido por el usuario: A)

- **A. Módulo propio "Primeros pasos" (elegido).** Página nueva y un ítem en el menú con contador. Es
  siempre visible y no desaparece. Su costo: una ruta nueva y un ítem de menú más.
- B. Sección "Lo que te falta" dentro de Configuración → Resumen, con contador en "Configuración". Es más
  barato, pero queda escondido donde el cliente entra poco. Descartada.
- C. Avisos en la campana de notificaciones. Exige migración y genera avisos que se leen y se olvidan, que
  es el mismo problema de hoy. Descartada.

## Decisiones del cómo

- **Quién lo ve:** solo roles con permiso de administrar la cuenta (owner/admin, ver `src/lib/auth/roles`).
  Los agentes no ven el ítem del menú ni la tarjeta del Panel, y si abren la URL ven un mensaje de "pídele
  a un administrador". (Decisión de diseño.)
- **Dónde se guardan "No lo uso" / "Ya lo hice":** por cuenta, en la base de datos (p. ej. columnas
  `accounts.setup_dismissed text[]` y `accounts.setup_confirmed text[]` con los `id` de los pasos), con una
  migración nueva y RLS acorde: lectura para miembros de la cuenta, escritura solo admins. No en
  `localStorage`, porque debe valer para todos los admins y entre dispositivos. (Decisión de diseño.)
  Las escrituras pasan por una **ruta de API validada** (p. ej. `POST /api/onboarding/steps`, solo admin)
  que rechaza ids desconocidos y aplica las reglas: "Ya lo hice" solo en `payment`, y "No lo uso" solo en
  pasos Recomendado/Opcional. Así RLS no queda como única barrera contra valores arbitrarios. Revisar
  durante el build que ninguna función `SECURITY DEFINER` que copie filas de `accounts`
  (p. ej. `redeem_invitation`) se rompa con las columnas nuevas. (Decisión de diseño.)
- **Botones hacia `/agents` y `/publicidad`:** las rutas destino no cambian; solo la página y el contador
  tienen la restricción de admin. (Decisión de diseño.)
- **Cálculo del estado:** una función pura `setupChecklist(state) → pasos con { id, group, done,
  dismissed }` (testeable) más un endpoint o consulta que arma el `state` desde las tablas de arriba. El
  contador del menú consume el mismo cálculo; no se duplican reglas.
- **Logos:** SVG oficiales con colores de marca (WhatsApp, Google Calendar, Facebook, Instagram) como
  componentes locales, tomados de Simple Icons (licencia CC0), sin agregar dependencias. Los pasos que no
  son de una marca (plantilla, IA, publicación, equipo) usan íconos `lucide-react` como el resto del CRM.
- **Panel:** `setup-checklist.tsx` pasa a ser un resumen compacto (progreso + próximo paso + "Ver primeros
  pasos") que reutiliza la misma función. Su condición de visibilidad deja de ser `!hasConversations` y
  pasa a ser "hay pendientes Esencial/Recomendado". `needsSetup` sigue decidiendo si el Panel muestra la
  vista de bienvenida en vez de los KPIs: ese comportamiento no cambia.
- **Ruta:** `/primeros-pasos` dentro del grupo `(dashboard)`, protegida como el resto (agregarla a los
  `protectedPaths` del middleware si aplica). Ítem del menú justo encima de "Configuración".

## Lo que queda al builder

- Ícono del ítem de menú y el layout exacto de la página (seguir las tarjetas y estilos existentes;
  debe verse bien a 375 px).
- Si el estado se arma con un endpoint `GET /api/onboarding/status` o con consultas desde el cliente
  (el Panel hoy usa `src/lib/dashboard/overview.ts`; reutilizar ese patrón si encaja).
- Cuándo refrescar el contador del menú (al montar y al volver a la pestaña es suficiente; no hace falta
  tiempo real).
- Texto exacto del estado "¡Tu CRM está listo!".
- Nombres exactos de las columnas, siempre que se respeten las reglas de arriba.
