# Módulo "Tracking Solmit" — diseño (Etapa 1)

**Fecha:** 2026-11-30 · **Pedido por:** el jefe de Solmit (vía el usuario) · **Base:** `Manual-Tracking-Solmit.md` (trabajo previo en LeadFlow viejo, nunca desplegado).

## Intención
El jefe quiere decidir si **sigue invirtiendo en la web de Solmit** (`solmitsac.net`). Necesita ver, sin salir del CRM:
cuántos visitantes llegan, cuántas páginas/secciones ven, **en qué hacen clic y dónde** (incluidos los enlaces que llevan a otras páginas: "Ver servicio" → AI-Native, Insurance AI…, productos, WhatsApp), y **si usan el bot**. Que se vea profesional: gráficos y mapa.

Solo la web de Solmit (no Koda/Nexa/landings con dominio propio). Solo visible para la cuenta **Administrador LeadFlow** (mismo criterio que Leads Web: `accounts.leads_web_user_id`).

## Etapa 1 (este diseño) / Etapa 2 (después)
- **Etapa 1:** datos agregados de Google Analytics 4 + leads del bot que ya llegan a CRM-Nuevo. Sin IP ni nombre de quien solo mira.
- **Etapa 2 (fuera de este diseño):** seguimiento propio por visitante (IP, ciudad, recorrido de cada lead). Requiere IP real desde el proxy `192.168.0.14` y aviso de privacidad/cookies.

## Qué muestra el módulo (de arriba a abajo)
1. **Encabezado:** rango de fechas (Hoy · 7 días · 30 días · 90 días · personalizado), "datos de Google Analytics, pueden tardar unas horas", última actualización.
2. **KPIs** (con variación % vs. el periodo anterior): Visitantes · Sesiones · Páginas vistas · Tiempo promedio · Clics · Chats iniciados · Leads del bot · Conversión visitas→leads.
3. **Visitas por día** (área/líneas: visitantes y sesiones) + **en vivo**: visitantes activos en los últimos 30 min (GA4 Realtime API).
4. **Embudo:** Visitaron → Hicieron clic → Abrieron el bot → Dejaron sus datos → Negocio en pipeline → Ganado.
5. **¿Dónde hacen clic?** Ranking de clics: texto del enlace/botón, **sección de la página** donde está (ej. "Servicios · Fábrica de Software AI-Native"), destino (página interna, otra página de Solmit, sitio externo, WhatsApp). Gráfico de barras + tabla.
6. **Secciones y páginas más vistas** (páginas reales: Inicio, Academia, Nosotros, Insights…, y secciones de la página de inicio si se registran).
7. **¿De dónde vienen?** Canal (Google, redes, directo, referidos, campañas) en dona + **dispositivo** (celular/computadora/tablet).
8. **Mapa:** visitantes por país y, para Perú, por departamento (burbujas en un mapa real, Leaflet + OpenStreetMap, sin API key). Tabla de ciudades al lado.
9. **El bot:** chats iniciados, % que deja datos, leads recientes (nombre, fecha, problema que contó según el resumen de la IA, estado en el pipeline, enlace al contacto).

## Datos — de dónde sale cada cosa
- **GA4 Data API** (propiedad `566084581`, cuenta de servicio `leadflow-ga4-reader@leadflow-504218…`, rol Lector — ya existe): visitantes, sesiones, vistas, tiempo, por día, por página, canal, dispositivo, país/región/ciudad, eventos.
- **GA4 Realtime API:** activos ahora.
- **Base de CRM-Nuevo:** `landing_leads` con `project` de Solmit + su contacto y negocio en pipeline (para embudo y lista de leads).
- Cálculo en el servidor, con caché de ~10 min por rango para no gastar cuota de Google.

## Cambio necesario en la web de Solmit (Solmit-Final)
Hoy la web solo envía `page_view` automático y `generate_lead`. Para "dónde hacen clic" se agrega en `src/analytics.js`:
- Un escuchador global de clics en enlaces y botones que envía `click_link` con: `link_text`, `link_url`, `link_section` (el título de la sección más cercana / atributo `data-track-section`), `link_type` (interno, subpágina Solmit, externo, whatsapp).
- `start_chat` cuando se abre el bot.
- El usuario sube el `dist/` como siempre.

**En GA4 (una sola vez):** registrar las dimensiones personalizadas de evento `link_text`, `link_section`, `link_type`, `link_url`; sin eso la API no devuelve esos valores. Lo hace el usuario en Administrar → Definiciones personalizadas, o se da rol Editor a la cuenta de servicio y se crean por API.

## Seguridad / configuración
- Llave JSON de la cuenta de servicio en `GA4_SERVICE_ACCOUNT_JSON` del `.env.production` (nunca en git). Hoy está en `AppData\Local\Temp` → moverla a un lugar seguro.
- Sin la configuración, el módulo muestra "falta configurar Google Analytics" y no rompe nada.
- La firma del token de Google se hace en el servidor (JWT con la llave privada); el navegador nunca ve la llave.

## Enfoques considerados
1. **GA4 + base propia (elegido para Etapa 1)** — rápido, sin tocar la red; responde "¿la web trae clientes?" y "¿dónde hacen clic?".
2. **Solo seguimiento propio** — daría IP, pero exige cambios de red y privacidad antes de mostrar nada.
3. **Incrustar el panel de Google Analytics** — no permite cruzar con leads/pipeline y el jefe tendría que entender GA.
