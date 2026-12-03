# Tracking Solmit — Etapa 2: registro propio por visitante

**Fecha:** 2026-11-30 · **Aprobado por el usuario** ("hagamos la etapa 2"). Decisiones por defecto (el usuario puede cambiarlas): aviso informativo de privacidad (A), geolocalización con ipinfo.io, detalle por visita 90 días.

## Intención
Ver a CADA visitante de solmitsac.net: a qué hora entró y salió (al segundo), cuánto se quedó, IP y ciudad, dispositivo/navegador, qué páginas vio y en qué hizo clic, si abrió el bot, si volvió otros días, y — cuando deja sus datos en el bot — su nombre unido a todo su recorrido. Al instante (sin el retraso de Google) y contando a quienes usan Brave/bloqueadores.

## Contrato web → CRM (lo implementan los dos lados)
`POST https://leadflow.solmitservices.net/api/public/site-events`
- Envío con `navigator.sendBeacon` (cuerpo `text/plain;charset=UTF-8` con JSON → petición simple, sin preflight) o `fetch(..., {keepalive:true, mode:'cors', headers:{'Content-Type':'text/plain;charset=UTF-8'}})` como respaldo.
- Cuerpo:
```json
{ "v": 1,
  "visitor_id": "uuid v4 (localStorage 'slm_vid', persistente)",
  "session_id": "uuid v4 (sessionStorage 'slm_sid'; nueva tras 30 min sin actividad)",
  "client_ip": "IP pública según https://api.ipify.org?format=json (opcional)",
  "referrer": "document.referrer (solo origen+ruta, sin query)",
  "utm": { "source": "", "medium": "", "campaign": "" },
  "screen": "1366x768", "lang": "es-PE",
  "events": [ { "type": "page_view|click|chat_open|heartbeat|leave|lead",
                "ts": 1764500000000, "path": "/nosotros.html", "title": "…",
                "link_text": "…", "link_section": "…", "link_url": "…", "link_type": "subpagina|interno|externo|whatsapp|email|telefono|boton",
                "active_ms": 15000 } ] }
```
- Máx. 50 eventos y 32 KB por envío; textos recortados (como en GA). Nunca valores de formularios.
- Respuesta `204`. CORS: orígenes de `LEADS_WEB_CORS_ORIGINS` (incluye solmitsac.net y www). Sin `Origin` → rechazar (solo navegadores). Límite por IP y por visitor_id.
- `heartbeat` cada 15 s solo con la pestaña visible; `leave` en `pagehide`/`visibilitychange=hidden`.
- El lead del bot (`/api/v1/comercial/public/project-lead`) agrega `visitor_id` y `session_id` al cuerpo.

## CRM-Nuevo
- **Migración 103** (idempotente; RLS activado sin políticas de navegador — solo service role):
  - `site_visitors (id uuid pk = visitor_id, account_id, first_seen_at, last_seen_at, sessions_count, lead_id → landing_leads null, name null)`.
  - `site_sessions (id uuid pk = session_id, visitor_id, account_id, started_at, last_seen_at, duration_s, active_s, ip, ip_source ('server'|'client'), city, region, country, device, browser, os, referrer, utm_source, utm_medium, utm_campaign, landing_path, pages_count, clicks_count, chat_opened, lead_id null)`.
  - `site_events (id bigserial, session_id, visitor_id, account_id, ts, type, path, title, link_text, link_section, link_url, link_type)`; índices por (account_id, ts desc) y session_id.
  - `site_ip_geo (ip pk, city, region, country, looked_up_at)` caché de geolocalización.
  - `landing_leads.visitor_id uuid null`, `landing_leads.session_id uuid null`.
- **Cuenta dueña:** la de Leads Web (`findLeadsWebAccount`).
- **IP:** la del servidor si es pública; si es privada (hoy llega 192.168.0.14 del proxy) se usa `client_ip` si es una IP pública válida (`ip_source='client'`). Sin IP válida → null.
- **Geo:** ipinfo.io (`https://ipinfo.io/{ip}/json`, token opcional `IPINFO_TOKEN`), con caché en `site_ip_geo` (30 días) y sin bloquear la respuesta (best effort; timeout 3 s).
- **Dispositivo/navegador/SO:** desde el User-Agent (parser propio simple, sin dependencia nueva).
- **Duración:** `duration_s` = último evento − primero; `active_s` = suma de `active_ms` de heartbeats.
- **Unión con el lead:** cuando llega un lead con `visitor_id`, se guarda en `landing_leads` y se marca `site_visitors.lead_id/name` y la sesión.
- **Retención:** barrido diario (en el cron existente) borra `site_events` y `site_sessions` de más de 90 días; `site_visitors` se conserva.
- **Módulo Tracking Solmit — sección nueva "Visitantes"** (registro propio, al instante):
  - KPI "En línea ahora" (sesiones con actividad < 2 min), visitantes únicos, sesiones, duración promedio real, % que abre el bot.
  - Lista de sesiones del rango, más recientes primero (paginada): hora de entrada → salida (HH:MM:SS Lima), duración, IP, ciudad/país, dispositivo + navegador + SO, origen (Google/directo/campaña), páginas vistas, clics, bot, insignias: 🔥 "volvió N veces", nombre si es lead.
  - Al abrir una sesión: línea de tiempo segundo a segundo (página vista, clic «texto» en sección → destino, abrió el bot, dejó sus datos, salió) y enlace al contacto si es lead.
  - "Visitantes calientes": volvieron ≥2 veces o abrieron el bot y no dejaron datos.
  - Acceso: mismo candado que el módulo (usuario de Leads Web).

## Web de Solmit (Solmit-Final)
- `src/sitetrack.js`: ids, cola, envío, heartbeat, leave; reutiliza los helpers de clic de `analytics.js` (clasificación y sección) — se dispara junto con GA, pero **no depende de que GA esté activo ni de que Brave lo bloquee**.
- Se carga en las 5 páginas (Inicio, Nosotros, Academia, Insights, Reclamos).
- `client_ip`: una consulta por sesión a api.ipify.org (timeout 2 s; si falla, se envía sin IP).
- Aviso de privacidad informativo (barra inferior, "Entendido", recordado en localStorage) en las 5 páginas, con enlace a la política (sección/página de privacidad existente o una nueva `privacidad.html` sencilla).
- `.htaccess` (CSP `connect-src`): agregar `https://api.ipify.org`.
- El lead del bot envía `visitor_id` y `session_id`.
