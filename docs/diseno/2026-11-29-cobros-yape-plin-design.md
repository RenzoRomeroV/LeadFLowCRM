# Cobros por el chat (Yape/Plin), verificación de precios y continuidad — Diseño

**Estado:** borrador para aprobación del usuario (2026-11-29).

## Intención
Que el bot de cada cliente de LeadFlow pueda **cobrar por WhatsApp con Yape o Plin** sin que una persona tenga que mandar el QR a mano, y que **ningún pago se dé por recibido sin que una persona de la empresa lo confirme**. A la vez, que el bot **nunca dé un precio dudoso** y que **retome la conversación** cuando el cliente vuelve días después. Hay usuarios que usan el CRM solo para citas y control de clientes: para ellos todo esto debe estar **apagado y no verse**.

## Objetivos
1. Módulo de cobros **activable por cuenta**, con permisos separados (enviar métodos de pago, revisar comprobantes con IA).
2. El bot envía el **QR + texto** de Yape/Plin cuando el cliente pide cómo pagar.
3. Cuando llega un **comprobante (imagen)**, la IA hace una **revisión previa** (si está permitido) y **un encargado confirma** con botones; el bot avisa al cliente el resultado.
4. Un **estado del pago por conversación** que el bot lee al retomar (aunque una persona haya atendido entre medio).
5. **Precios consistentes:** Productos es la fuente oficial; el CRM avisa contradicciones al guardar y, si aparecen en plena conversación, pregunta al encargado antes de responder.
6. **Continuidad:** si el cliente responde días después (por ejemplo, a una plantilla de seguimiento), el bot sigue la conversación con contexto.

## No objetivos
- Pasarelas (Mercado Pago, Culqi…): fase posterior, fuera de este diseño.
- Boleta/factura electrónica (SUNAT).
- Verificar el pago contra el banco o la app de Yape (no hay API pública): siempre confirma una persona.
- Cobrar a los clientes de LeadFlow (suscripción de Solmit).

## Anti-objetivos
- Que el bot diga "pago recibido" sin la confirmación de una persona.
- Que el bot dé un precio cuando las fuentes se contradicen.
- Que un comprobante reutilizado (mismo número de operación) pase desapercibido.
- Que el cliente quede sin respuesta mientras se valida.
- Que una cuenta que no activó cobros vea opciones o reciba QR.

## Cómo funciona hoy (lo relevante)
- `/agents` tiene pestañas Playground, Configuración (`ai-config.tsx`, con la base de conocimiento), Productos (`products-section.tsx`, compartido con Publicidad) y Uso. La configuración se guarda vía `POST /api/ai/config` (admin).
- `products` (064): nombre, precio, moneda, activo. **No llega al prompt del chat**: `buildSystemPrompt` (`src/lib/ai/defaults.ts`) solo recibe instrucciones (`system_prompt`), extractos de conocimiento y disponibilidad.
- Base de conocimiento: `ai_knowledge_documents`/`chunks`, recuperación k=5 por el último mensaje del cliente.
- Auto-respuesta (`src/lib/ai/auto-reply.ts`): se salta si hay asesor asignado, si está en pausa/handoff, si `ai_reply_count >= máximo` (por defecto 3), etc. El contador solo se reinicia al **reanudar la IA** manualmente.
- **Imágenes:** una imagen sin texto deja el texto vacío y la IA no se llama; el contexto de la IA solo incluye mensajes de texto. Las imágenes entrantes se guardan en el bucket público `chat-media` (`messages.media_url`).
- **Proveedores de IA solo texto** (`src/lib/ai/providers/*`): no hay entrada de imágenes.
- Envío de imágenes: `engineSendMedia` (`src/lib/flows/meta-send.ts`) existe.
- Botones interactivos: `engineSendInteractiveButtons` y enrutamiento por prefijo del id (ejemplo: citas, `appointment_confirm:`).
- Estado por conversación: `conversations.pending_appointment` (JSONB) es el modelo existente.
- Notificaciones: tabla `notifications` (tipos `conversation_assigned`, `deal_stage_moved`); inserción del lado servidor como en `notifyDealMoved`.
- Plantillas: CRM-Nuevo ya guarda el **texto renderizado** de la plantilla enviada (`templateContentText`); el "(plantilla: …)" visto en la bandeja viene de datos importados del LeadFlow viejo.
- Ventana de 24 h: no hay helper de servidor; existe `conversations.last_inbound_at` (059).

## Approaches considerados
1. **Bot con herramienta "enviar métodos de pago" + flujo de comprobante determinista + confirmación humana con botones** (elegido). El bot decide *cuándo* el cliente quiere pagar; lo sensible (estado, confirmación, mensajes de resultado) lo maneja código, no la IA.
2. Solo instrucciones en el prompt ("si piden Yape, manda el QR"): el bot no puede enviar imágenes por sí solo y no deja estado; descartado.
3. Validación 100 % por IA: anti-objetivo (la IA no distingue un Yape falso bien hecho).

## Diseño — Fase 1: Cobros con Yape/Plin

### Datos (migración 099)
- `payment_settings` (una fila por cuenta, `account_id` único): `enabled` (default false), `bot_sends_methods` (false), `ai_reviews_vouchers` (false), `approver_user_ids uuid[]` (encargados; auth user ids), `backup_user_id uuid null`, `retry_minutes int default 5`, `approver_timeout_minutes int default 10`, `amount_tolerance numeric default 0`, `confirm_stage_id uuid null → pipeline_stages on delete set null`, `confirm_tag_id uuid null → tags on delete set null`, mensajes editables: `pending_message`, `confirmed_message`, `not_received_message`, `handoff_message`; `result_template_name text null` (plantilla aprobada para avisar el resultado fuera de la ventana de 24 h). RLS: lectura miembros; escritura admin.
- `payment_methods`: `id, account_id, kind ('yape'|'plin'), phone, holder_name, qr_image_path, instructions, active, position`. RLS igual.
- `payments` (un intento de cobro): `id, account_id, conversation_id, contact_id, deal_id null, method_kind null, concept text null, expected_amount numeric null, amount numeric null` (monto final que confirma el encargado), `currency, status ('awaiting_voucher','in_review','confirmed','not_received','cancelled','voided'), voucher_message_ids uuid[]` (todas las imágenes recibidas para este intento), `ai_check jsonb null` (monto, destinatario, fecha/hora, número de operación, app, señales raras), `operation_number text null`, `retry_count int default 0`, `next_check_at timestamptz null`, `methods_sent_at timestamptz null`, `confirmed_by uuid null`, `confirmed_at`, `decided_at`, `voided_by`, `voided_at`, `created_at`, `updated_at`.
  - **Máquina de estados:** `awaiting_voucher → in_review → confirmed | not_received`; `cancelled` y `voided` (anular un confirmado, Fase 3) también son finales. No se vuelve de `in_review` a `awaiting_voucher`. El "pago actual" de una conversación es el último con estado `awaiting_voucher` o `in_review`.
  - **Número de operación:** lo lee la IA (si revisa) y el encargado lo puede **escribir o corregir al confirmar**. **Índice único parcial** `(account_id, operation_number) where status = 'confirmed'` → un comprobante no puede confirmarse dos veces. Además, si el número aparece en otro intento no cancelado, se muestra una **advertencia** (no bloquea).
- Tipo de notificación nuevo `payment_review`.
- Bucket para QR: el bucket público `chat-media`, ruta `account-<id>/payment-qr/<método>-<ts>.<ext>`, porque WhatsApp descarga la imagen por URL pública. La subida pasa por una ruta API de admin (cliente service role), así no depende de políticas de storage.
- **Encargados:** deben ser miembros de la cuenta con rol agente o superior. Si la lista está vacía, se usan los admins (con un aviso en la pestaña).

### Pestaña "Métodos de pago" en Agentes de IA (solo admins)
- Interruptor maestro **"Cobrar por el chat"**. Apagado: no se muestra nada más y el bot no recibe herramientas ni instrucciones de cobro.
- Encendido: métodos Yape/Plin (número, titular tal como sale en la app, imagen del QR, texto de instrucciones), los dos permisos, encargados y respaldo, tiempos, tolerancia, "al confirmar" (etapa, etiqueta, mensaje), mensajes editables y plantilla para fuera de la ventana de 24 h.

### Comportamiento del bot según permisos
| Cobros | Enviar métodos | Revisar con IA | Cliente pide cómo pagar | Llega un comprobante |
|---|---|---|---|---|
| off | — | — | Responde con su conocimiento; nunca QR | Imagen normal |
| on | off | off | Mensaje de handoff y pasa el chat al encargado (IA en pausa) | Pasa al encargado |
| on | on | off | Envía QR + texto, crea `payments(awaiting_voucher)` | "Un asesor validará tu pago", `in_review`, asigna encargado, IA en pausa |
| on | on | on | Envía QR + texto | IA revisa, `in_review`, aviso con su revisión al encargado, mensaje de "validando" al cliente |

- **Productos llega al prompt ya en la Fase 1** (lista de productos activos con precio y moneda, como fuente oficial), para que el bot cotice y sepa el monto. La verificación de contradicciones sigue en la Fase 2.
- **Detectar que el cliente quiere pagar:** herramienta nueva `send_payment_methods({ amount?: number, concept?: string, method?: 'yape' | 'plin' })` que la IA llama (se pasa solo si cobros y "enviar métodos" están activos). Como hoy solo se usa una herramienta por turno, el turno que llama a la herramienta no lleva texto: el código envía el QR y el texto configurado, con el monto y concepto si los hay ("Yapea S/ 150 por Plan anual a *Sosaz S.A.*"). Si el cliente nombró un método, se envía ese; si no, se envían todos los activos (un mensaje con imagen por método). Con "enviar métodos" apagado pero cobros encendido, el prompt indica derivar (handoff) ante preguntas de pago.
- **Monto esperado:** el `amount` de la herramienta; si no viene, el valor del negocio abierto del contacto (si es > 0); si no, `null` (la IA solo lee el monto del comprobante y el encargado confirma el monto final).
- **Asignación:** si la conversación ya tiene un asesor asignado, se mantiene y se notifica a los encargados; si no, se asigna al primer encargado de la lista y se notifica a todos los encargados. "IA en pausa" = `ai_autoreply_disabled = true` (el mismo mecanismo del handoff).

### Comprobante (imagen entrante)
- Solo se trata una imagen como posible comprobante si cobros está activo **y** la conversación tiene un pago `awaiting_voucher`/`in_review` **o** se enviaron métodos de pago en las últimas 24 h. Cualquier otra imagen es una imagen normal (no se gasta una llamada de visión en cada foto). La revisión corre al final del procesamiento del mensaje, como la decisión de pipeline, para no retrasar nada más.
- Si llega una **segunda imagen** con el pago en `in_review`, se agrega a `voucher_message_ids` y se vuelve a notificar al encargado. Si llega después de un estado final (`confirmed`/`not_received`), se crea un **nuevo** intento en `in_review`.
- Cuando corresponde:
  - Con "revisar con IA": la IA (visión) extrae monto, destinatario, fecha/hora, número de operación y app; compara contra el titular configurado, el monto esperado (± tolerancia) y la fecha (hoy); marca señales raras; si el número de operación ya existe en la cuenta, lo marca como **repetido** (y no permite confirmarlo sin una advertencia explícita).
  - Estado `in_review`; mensaje "validando" al cliente; conversación asignada al encargado (o respaldo) y IA en pausa; notificación `payment_review` con el resumen.
- **Visión:** extender los proveedores (`openai`, `anthropic`, `openai_compatible`) con una llamada de visión aparte (no cambia `generateReply`); la imagen se pasa por su URL pública de `chat-media`. Estas llamadas, como la decisión de pipeline, **no** cuentan para el consumo del cliente (consistente con la decisión anterior); se registra una línea de log.

### Confirmación por el encargado
- En la conversación, banner del pago en revisión con la revisión de la IA y botones **[✅ Confirmar pago] [❌ No llegó]** (encargados y admins).
- **Confirmar:** abre un pequeño formulario con **monto** (precargado con lo que leyó la IA o el esperado) y **número de operación** (precargado, editable); `confirmed`, `amount`, `confirmed_by`, `confirmed_at`; mover el negocio abierto a `confirm_stage_id` (vía `move_deal_stage` con actor `system`, motivo "Pago Yape S/ X confirmado por <nombre>"); etiqueta; mensaje `confirmed_message` al cliente (o plantilla si la ventana venció).
- **No llegó:** primera vez → `retry_count+1`, `next_check_at = ahora + retry_minutes`; al vencer, se vuelve a notificar al encargado ("¿Ya llegó el Yape de Ana?"). Segunda vez "No llegó" → `not_received`; mensaje `not_received_message` al cliente; la conversación sigue asignada a la persona; el negocio no se mueve.
- **Encargado no responde** en `approver_timeout_minutes` → notificar al respaldo (o a los admins).
- Los reintentos/escaladas por tiempo se procesan con un endpoint programado (cron, cada minuto) que revisa `next_check_at`; el plan elige el mecanismo existente del repo. `last_inbound_at` ya lo actualiza un trigger con cada mensaje del cliente, así que el comprobante reabre la ventana de 24 h.

### Retomar con la IA
- Al reanudar la IA en una conversación, el prompt recibe una línea con el **estado del pago actual** (p. ej. "El pago de S/ 150 por Yape fue confirmado por el equipo") para que el bot continúe sin volver a pedir el pago.

### Ventana de 24 h
- Helper de servidor `isWithinCustomerWindow(conversation)` con `last_inbound_at`.
- Si hay que avisar el resultado y la ventana venció: con `result_template_name` → enviar la plantilla; sin plantilla → notificar al asignado: "No pude avisarle a <cliente> el resultado de su pago porque venció la ventana de 24 h. Envía una plantilla o llama al <número>."

## Diseño — Fase 2: Precios consistentes
- (Productos ya llega al prompt desde la Fase 1.)
- **Al guardar** instrucciones, conocimiento o un producto: revisión con IA que busca precios del mismo producto en las tres fuentes y guarda las contradicciones; aviso en `/agents` con acciones "Usar el precio de Productos en todo", "Elegir otro" o "Ignorar".
- **En conversación:** si la IA detecta que el precio pedido se contradice entre fuentes, no lo da: responde "Déjame confirmar el precio actualizado" y pide al encargado con botones (los precios encontrados + "Otro" + "Lo atiendo yo"); con la respuesta, contesta al cliente y ofrece actualizar las fuentes. Sin respuesta en el tiempo configurado → pasa el chat a una persona. Variantes (entero vs ¼) y ofertas con fecha vigente no son contradicciones.
- Opción en la pestaña Productos: "Verificar precios antes de responder" (encendido por defecto) y qué hacer si no coinciden.

## Diseño — Fase 3: Continuidad y seguimiento
- **Reinicio del contador de respuestas:** cuando el cliente escribe después de que la ventana de 24 h había vencido (nueva sesión), `ai_reply_count` vuelve a 0 (salvo que la IA esté en pausa por una persona). Así el bot contesta a quien responde a una plantilla de seguimiento.
- **Seguimiento automático** (permiso): si se envió un precio o el QR y el cliente no respondió, un recordatorio dentro de la ventana; pasadas 24 h, la plantilla de seguimiento configurada.
- **Aviso al encargado por WhatsApp** (opcional, requiere plantilla de utilidad aprobada y el número del encargado).
- **Historial de pagos** en contacto y negocio, y "Cobrado este mes" en el Panel; **anular** un pago confirmado con registro.

## Restricciones
- Next.js 16, Supabase con RLS, i18n es/en con paridad, Vitest (TDD). Migraciones aplicadas en Supabase antes de desplegar.
- Todo apagado por defecto; nada cambia para cuentas que no activen cobros.
- Ningún paso nuevo puede romper el webhook (todo con try/catch y logs `[payments]`).

## Riesgos
- **Comprobantes falsos:** la IA solo prevalida; confirma una persona; número de operación repetido detectado por índice único.
- **La IA no detecta la intención de pago o la confunde:** la herramienta solo envía información (QR), no confirma nada; el riesgo es bajo.
- **Costo de visión:** una llamada por comprobante; sin límite de cobro al cliente (decisión previa), vigilado por logs.
- **Imágenes privadas:** los comprobantes ya se guardan en `chat-media` (público por diseño del repo); no se agrega exposición nueva, pero se documenta.

## Lo que queda para quien construya
- Texto exacto de los prompts (herramienta, visión, precios) y diseño visual del banner y la pestaña.
- Mecanismo de cron (Vercel Cron u otro existente) para reintentos y escaladas.

## Decisiones de diseño (revisar)
- **Aviso al encargado solo dentro del CRM en la Fase 1**; WhatsApp al encargado pasa a la Fase 3 (necesita plantilla aprobada).
- **Una segunda respuesta "No llegó"** (tras la espera) cierra el intento como `not_received`.
- **Cuándo una imagen es posible comprobante:** solo con un pago abierto o métodos enviados en las últimas 24 h (para no gastar visión en cada foto).
- **Productos en el prompt desde la Fase 1** y herramienta con `amount`/`concept`/`method`, para saber el monto esperado.
- **Con Yape y Plin activos** se envían los dos QR, salvo que el cliente pida uno.
- **Asignación:** se respeta al asesor ya asignado; si no hay, se asigna al primer encargado y se notifica a todos. Sin encargados, se usan los admins.
- **El encargado confirma el monto final y el número de operación** (precargados por la IA). El número no se puede confirmar dos veces (índice único sobre confirmados); en otros intentos solo advierte.
- **Segunda imagen** durante la revisión se suma al mismo intento; después de un estado final, abre un intento nuevo.
- **Estado `voided` y columnas de monto final/fechas desde la Fase 1**, para que la Fase 3 (historial, "Cobrado este mes", anular) no requiera rehacer la tabla.
- **Las llamadas de visión no cuentan** para el consumo del cliente, igual que la decisión de pipeline.
- **Orden de fases:** 1 cobros, 2 precios, 3 continuidad y seguimiento.
