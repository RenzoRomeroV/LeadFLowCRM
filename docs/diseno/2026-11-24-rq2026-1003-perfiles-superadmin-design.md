# RQ2026-1003 — Perfiles: rol SuperAdministrador

## Intent y por qué

Solmit vende LeadFlow como producto SaaS a varios clientes (plan base
S/80/mes), pagando la IA de su propio bolsillo. Hoy el equipo de Solmit
no tiene ninguna forma, dentro de CRM-Nuevo, de ver todos sus clientes
a la vez: ni cuánto les cuesta la IA de cada uno, ni si su WhatsApp/bot
está funcionando, ni gestionar su cuenta (resetear contraseña,
suspenderla). Este RQ agrega un rol "SuperAdministrador" — exclusivo
del equipo de Solmit — con 4 módulos: Usuarios, Salud, Consumo y
Estadísticas.

## Lo que ya existe y cómo cambia el planteamiento original

- **Nada de esto existe hoy en CRM-Nuevo** — ni seguimiento de costo de
  IA (`ai_usage_log` solo guarda tokens, nunca costo; ver
  `033_ai_reply_polish.sql`), ni generación/video de Publicidad logean
  nada (`071_ai_usage_log_ad_modes.sql` lo dice explícitamente: se
  factura por imagen, no por token, y no se registra). Ni rol ni tabla
  ni endpoint cross-cuenta de ningún tipo.
- **El LeadFlow viejo SÍ tiene un "Back Office" ya construido** casi
  idéntico a lo pedido — módulos de Usuarios, Salud y Consumo
  funcionando, con exactamente la idea de "cuota S/80 vs costo real =
  margen" que preguntaste. Ahí confirmamos que la política correcta
  (ya confirmada contigo) es **nunca cortar el servicio** — el margen
  es solo un dato para que decidas tú. Lo que el viejo NO tiene: envío
  de recibo por correo, y el módulo de Estadísticas (ranking de
  usuarios) — esas dos piezas son 100% nuevas, ni siquiera ahí existen.
- **Corrección arquitectónica importante**: en CRM-Nuevo cada cuenta
  está completamente aislada por RLS (`is_account_member`) — nadie
  puede leer otra cuenta hoy, con ningún rol. Un SuperAdmin que vea
  TODAS las cuentas es una pieza de arquitectura nueva, no un simple
  "port". Se construye así: una tabla de allowlist
  (`platform_admins`), y **todas** las rutas de SuperAdmin usan el
  cliente de servicio (`service-role`, el mismo patrón ya usado para
  los endpoints públicos de Leads Web) — nunca se expone una política
  RLS cross-cuenta al navegador. El chequeo "¿sos SuperAdmin?" vive en
  el servidor, en cada ruta.
- **MFA**: confirmado contigo — no se puede "activar" el MFA de otro
  usuario (es TOTP, atado a su celular). Lo que se construye es un
  flag `mfa_required` por cuenta: la próxima vez que ese usuario
  inicia sesión, el sistema lo obliga a vincular su código antes de
  dejarlo entrar. **Encontrado en la revisión del diseño**: esto no es
  un detalle chico — hoy CRM-Nuevo no tiene NADA de TOTP/MFA
  construido (ni enrolamiento con QR, ni verificación, ni códigos de
  recuperación). Es una funcionalidad completa por sí sola, del mismo
  tamaño que un módulo entero. Como me dijiste que lo que más te
  importa es Consumo, la muevo a su propia fase al final (Fase E),
  después de los módulos que sí priorizaste — Fase A arranca con solo
  el CRUD de Usuarios (sin la parte de MFA) para no bloquear lo
  importante detrás de una pieza grande y secundaria.
- **Meta Ads** — en mi primer borrador incluí el gasto en Meta Ads
  dentro de Consumo, copiando el reporte del LeadFlow viejo. Correción
  mía: según lo que ya sabemos de Publicidad, cada cliente paga sus
  propios anuncios desde SU PROPIA cuenta de Meta, no Solmit — ese
  gasto no afecta tu margen, así que lo saco del alcance de Consumo
  por completo. Si más adelante quieres verlo igual (sin que afecte el
  margen), es un RQ aparte — traerlo requeriría que cada cliente te dé
  permiso sobre su cuenta de anuncios, que es un flujo nuevo, no solo
  una consulta.
- **Reset de contraseña**: el viejo muestra una contraseña temporal en
  pantalla para que el SuperAdmin la reenvíe a mano. Mi propuesta
  (más simple y más segura, aprovechando que Supabase ya lo soporta):
  el SuperAdmin aprieta "Resetear contraseña" y el sistema le manda
  al cliente un correo con el link de recuperación estándar de
  Supabase — nadie en Solmit ve ni maneja la contraseña del cliente.
- **Suspender / eliminar**: "eliminar" acá es eliminar una CUENTA
  cliente completa (un tenant), no solo un miembro dentro de una
  cuenta compartida (eso ya existe, es distinto). Mi propuesta:
  "suspender" bloquea el login de esa cuenta; "eliminar" es un
  soft-delete (se marca inactiva, nunca se borran los datos) —
  coherente con cómo ya se maneja todo lo demás en este proyecto
  (nunca un DELETE físico de datos de cliente). **Encontrado en la
  revisión**: `middleware.ts` ya tiene un historial de fragilidad
  documentado (issue #288 de rotación de cookies) y hoy NO hace
  ninguna consulta a la base de datos — agregarle una consulta en cada
  request para revisar "¿está suspendido?" sería meterle ese mismo
  riesgo. Mi decisión: el chequeo de suspensión se hace en
  `requireRole`/`getCurrentAccount` (que ya hacen una consulta a la
  base por request de todos modos) y en el login, NO en el
  middleware — una cuenta recién suspendida deja de poder hacer
  cualquier acción en el momento, pero una sesión ya abierta en una
  pestaña podría tardar hasta el próximo refresh de token en expirar
  del todo (igual de rápido que cualquier otro cambio de rol hoy).
- **Auditoría del propio SuperAdmin**: como van a ser varias personas
  de Solmit con este rol tocando cuentas de clientes, Fase A agrega
  una tabla simple `platform_admin_actions` (quién, qué acción, sobre
  qué cuenta, cuándo) — se llena sola en cada acción del módulo de
  Usuarios, sin pantalla propia por ahora (se puede consultar
  directo en la base si hace falta).

## Goals

- **Módulo Usuarios**: listar todas las cuentas/clientes, ver sus
  datos y un registro de sus acciones recientes, editar sus datos,
  exigir MFA en el próximo login, resetear contraseña (por correo),
  suspender, eliminar (soft).
- **Módulo Salud**: por cada cuenta — ¿WhatsApp conectado?, ¿hubo
  fallos recientes de IA/WhatsApp?, última actividad del bot.
- **Módulo Consumo**: costo real de IA por cuenta (chat, imagen,
  video, plantillas), convertido a soles, contra su cuota mensual
  (S/80 por defecto, editable por cuenta) → margen. Como hoy NO se
  registra ningún costo de imagen/video (confirmado: `ai_usage_log`
  solo guarda tokens de chat/draft), esta fase incluye instrumentar
  esos dos tipos de llamada para que empiecen a loguear su costo —
  no es solo construir el reporte, es completar el dato que falta.
  Acción "Recibo" (envía por correo un desglose del gasto del mes).
  Acción "Detalle" (ver el desglose completo, llamada por llamada).
- **Módulo Estadísticas**: ranking de cuentas por actividad (mensajes
  enviados), por leads capturados, por negocios ganados (ventas).
- Una sola API key de Solmit compartida entre todas las cuentas
  (confirmado) — el control de gasto es responsabilidad de este
  módulo, no del proveedor de IA.

## Non-goals

- No se cobra ni se corta el servicio automáticamente por exceder la
  cuota — solo se reporta el margen (confirmado).
- No se migran usuarios/datos del LeadFlow viejo — es una cuenta nueva
  en este CRM.
- No se rastrea gasto de Meta Ads (cada cliente paga el suyo desde su
  propia cuenta — no afecta tu margen) ni se integra un gateway de
  pago real — "Recibo" es informativo, no un cobro real.
- No se construye un sistema de permisos granular por módulo (como el
  viejo `module_permissions.py`) — SuperAdmin es un rol binario: lo
  tenés o no. Si hace falta granularidad después, es un RQ aparte.

## Approaches

Portar la lógica de negocio ya probada del Back Office viejo (el
cálculo de margen, los tipos de costo) pero construir la capa de
acceso cross-cuenta de cero, con el patrón "nunca RLS cross-cuenta en
el navegador" que ya usamos en Leads Web — es el único camino sensato
dado que la arquitectura de aislamiento por cuenta de CRM-Nuevo es
genuinamente distinta a la del LeadFlow viejo (que no tiene RLS).

## Fases (incluidas todas en este RQ, construidas en orden)

Reordenadas para que lo que más te importa (Consumo) no quede detrás
de la pieza más grande y menos prioritaria (MFA):

1. **Fase A — Fundación SuperAdmin + Usuarios**: tabla
   `platform_admins` + tabla de auditoría `platform_admin_actions`,
   helper de autorización, área `/superadmin` en el nav (visible solo
   si sos SuperAdmin), listado de cuentas/clientes, edición de datos,
   reset de contraseña por correo, suspender, eliminar (soft). (Sin la
   parte de MFA — ver Fase E.)
2. **Fase B — Salud**: estado de WhatsApp + tasa de fallos de IA
   reciente por cuenta.
3. **Fase C — Consumo** (la que más te importa): instrumentar el
   costo de imagen/video (hoy no se registra), costo por tipo de IA,
   cuota editable, margen, recibo por correo, detalle.
4. **Fase D — Estadísticas**: ranking de cuentas.
5. **Fase E — MFA obligatorio**: enrolamiento TOTP con QR, verificación
   y códigos de recuperación (no existe nada de esto hoy) + el flag
   "obligar en el próximo login" del módulo de Usuarios.

## Lo que queda al builder

- Nombre y forma exacta de `platform_admins` (cómo se otorga el rol —
  propongo: una fila por `user_id`, sin UI para auto-otorgarse,
  gestionada directamente en la base de datos por ahora, ya que seremos
  pocas personas de Solmit).
- Tabla de precios por modelo/proveedor para calcular `cost_usd` (texto
  exacto de qué modelos cuestan cuánto — tomar de la tabla de precios
  del LeadFlow viejo como punto de partida).
- Tasa de cambio USD→PEN: fija y editable en Configuración del
  SuperAdmin (no un feed en vivo).
- Forma exacta de "última actividad del bot" / "tasa de fallos" para el
  módulo de Salud.
- Definición exacta de "venta" para el ranking de Estadísticas (negocio
  en la última etapa del pipeline, o un campo de estado = ganado).
