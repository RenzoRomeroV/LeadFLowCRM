# Perfil de WhatsApp Business — diseño corto

**Fecha:** 2026-11-29 · **Aprobado por el usuario:** sí ("si armalo y desarrolla, tienes mi aprobación")

## Intención
El admin edita desde CRM-Nuevo cómo ven su negocio los clientes en WhatsApp: foto, info (recado), descripción, correo, categoría y hasta 2 sitios web. Hoy solo se puede en LeadFlow viejo (Configuración → Perfil) o en Meta.

## Dónde va
Configuración → grupo **Espacio de trabajo** → ítem nuevo **"Perfil de WhatsApp"** justo debajo de **WhatsApp** (`?tab=whatsapp-profile`). Solo admins (igual que WhatsApp). No va en Apariencia: esa es personal del usuario.

## Comportamiento
- Sin número conectado: "Conecta tu número primero" + botón a `?tab=whatsapp`.
- Con número: formulario a la izquierda, vista previa "en vivo" a la derecha (foto, nombre verificado con check, "Cuenta de empresa", info, descripción, categoría, correo, webs). Aviso: "El nombre del negocio no se edita aquí — lo aprueba Meta".
- Guardar → POST a Meta y se relee el perfil. Cambiar foto → JPG/PNG, Resumable Upload con el App ID de la plataforma (`META_APP_ID`) → `profile_picture_handle`.
- Errores de Meta en español y legibles.

## Meta (Graph API)
- `GET /{phone_number_id}/whatsapp_business_profile?fields=about,address,description,email,profile_picture_url,websites,vertical` → `data[0]`.
- `POST /{phone_number_id}/whatsapp_business_profile` con `messaging_product: "whatsapp"` + solo los campos enviados. Strings vacíos se omiten (Graph los rechaza); `websites: []` sí es válido (quitar webs).
- Nombre mostrado: `GET /{phone_number_id}?fields=verified_name` (solo lectura).
- Límites: about 1–139, description ≤ 512, email ≤ 128, address ≤ 256, websites ≤ 2 (http/https, ≤ 256 c/u), vertical de la lista fija: UNDEFINED, OTHER, AUTO, BEAUTY, APPAREL, EDU, ENTERTAIN, EVENT_PLAN, FINANCE, GROCERY, GOVT, HOTEL, HEALTH, NONPROFIT, PROF_SERVICES, RETAIL, TRAVEL, RESTAURANT (con etiquetas es/en).

## No-objetivos
- Editar el nombre del negocio. Usar la foto como logo de publicidad.
- Guardar el perfil en nuestra BD (Meta es la fuente de verdad; sin migración).

## Enfoques considerados
1. **Ítem propio en Configuración (elegido)** — visible y separado de la conexión.
2. Pestaña dentro de la sección WhatsApp — un ítem menos, pero escondido.
3. Debajo de Apariencia — descartado: Apariencia es personal, el perfil es del negocio.
