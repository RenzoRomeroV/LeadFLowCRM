# Disparador "Sin respuesta del cliente" — diseño corto

**Fecha:** 2026-11-30 · **Pedido del usuario:** recrear la automatización "SEGUIMIENTO 3 HORAS" de Gabriel Ledesma (LeadFlow viejo) en CRM-Nuevo.

## Intención
En LeadFlow viejo, la automatización con disparador `no_reply_timeout` (`{hours: 3}`) mandaba un mensaje de reenganche cuando el negocio (bot o agente) fue el último en escribir y el cliente llevaba N horas sin responder. CRM-Nuevo solo tiene disparadores por evento; falta este.

## Comportamiento
- Tipo de disparador nuevo: `no_reply_timeout`, config `{ hours: number }` entero 1–23 (más de 23 h cae fuera de la ventana de 24 h de Meta y el texto libre sería rechazado).
- Se evalúa en el barrido del cron de automatizaciones (`/api/automations/cron`, cada minuto). Por cada automatización activa con este disparador, en SU cuenta:
  conversaciones `open`, cuyo **último mensaje es del negocio** (agent/bot/IA, no fallido; el cliente no escribió después), con ese último mensaje hace ≥ `hours` y < 24 h, cuyo canal sea WhatsApp.
- **Una vez por silencio**: dedupe por (automatización, conversación, fecha del último mensaje). Si el cliente responde y vuelve a callar, el ancla cambia y puede volver a disparar. Tabla nueva vía migración 102 con índice único y claim atómico (insert … on conflict do nothing) antes de ejecutar.
- No dispara si la IA está en pausa por traspaso a humano? → **Sí dispara** (LeadFlow no lo miraba; el seguimiento es del negocio). No dispara en conversaciones cerradas.
- Ejecuta los pasos normales de la automatización (enviar mensaje, etiqueta, plantilla, esperar, condición…) con el motor existente, con el contacto y la conversación como contexto.
- Nunca lanza; límite por corrida; errores con `console.error('[automations] …')`.

## UI
Constructor de automatizaciones: opción "Sin respuesta del cliente" con campo "Horas sin respuesta" (1–23) y ayuda "Se envía una vez si el último mensaje fue tuyo y el cliente no respondió en ese tiempo. Máximo 23 h por la regla de 24 h de WhatsApp." es/en.

## Datos
Después de desplegar: crear en la cuenta "Gabriel Ledesma" la automatización "SEGUIMIENTO 3 HORAS", activa, `no_reply_timeout {hours:3}`, un paso `send_message` con el texto original:
"Hola 😊 ¿Sigues interesad@ en nuestra tortita de causa? Tenemos opciones deliciosas para compartir. 💛 ¿Qué tamaño te gustaría?"

## Enfoques
1. **Disparador nuevo con barrido en el cron (elegido)** — igual que LeadFlow, una regla simple de configurar.
2. "Mensaje recibido → esperar 3 h → condición" — no existe condición "el cliente respondió desde…", y se dispararía con cada mensaje entrante, no con el silencio tras el mensaje del negocio.
