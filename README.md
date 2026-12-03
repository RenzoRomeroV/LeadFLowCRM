<p align="center">
  <img src="public/img/leadflow-logo.png" alt="LeadFlow" width="360">
</p>

<h1 align="center">LeadFlow CRM</h1>

<p align="center">
  <b>Capta. Conecta. Convierte.</b><br>
  CRM para WhatsApp Business: del primer clic al cierre de la venta.
</p>

<p align="center">
  <img src="public/img/logoSolmit2.png" alt="Solmit" width="180"><br>
  <sub>Desarrollado por <b>Solmit</b></sub>
</p>

---

## Contenido

- [¿Qué es LeadFlow CRM?](#qué-es-leadflow-crm)
- [Módulos](#módulos)
- [Stack](#stack)
- [Requisitos](#requisitos)
- [Levantar el proyecto en local](#levantar-el-proyecto-en-local)
- [Variables de entorno](#variables-de-entorno)
- [Comandos](#comandos)
- [Cómo funciona](#cómo-funciona)
- [Producción con Docker](#producción-con-docker)
- [Estructura de carpetas](#estructura-de-carpetas)

## ¿Qué es LeadFlow CRM?

LeadFlow es un CRM multiempresa pensado para negocios que venden por **WhatsApp**. Cada empresa conecta su número de WhatsApp Business, su página de Facebook y su Instagram. Desde un solo lugar su equipo:

- atiende todas las conversaciones en una bandeja compartida,
- ordena sus clientes en contactos y embudos de venta,
- responde con agentes de IA y automatizaciones,
- publica publicidad en Facebook e Instagram y mide qué publicación trae más ventas,
- consigue clientes nuevos con el Captador de clientes (Google Maps).

## Módulos

| Módulo | Qué hace |
|---|---|
| **Panel** | Resumen del negocio: conversaciones, leads, ventas y rendimiento del equipo. |
| **Bandeja de entrada** | Chat de WhatsApp compartido por el equipo: asignación de conversaciones, respuestas rápidas, notas, archivos y plantillas. |
| **Contactos** | Base de clientes con etiquetas, campos personalizados, importación por CSV e historial. |
| **Embudos de venta** | Pipelines tipo Kanban con etapas, montos y movimiento automático según la conversación. |
| **Difusiones** | Envíos masivos con plantillas aprobadas por Meta, filtrados por etiquetas o campos. |
| **Automatizaciones y Flujos** | Reglas y flujos de mensajes que se ejecutan solos: bienvenida, seguimiento, recordatorios. |
| **Agentes de IA** | Asistentes que responden por WhatsApp con la información del negocio (OpenAI, Anthropic o compatibles), crean oportunidades y marcan ventas. |
| **Calendario** | Citas sincronizadas con Google Calendar. |
| **Publicidad** | Diseñador de anuncios con IA, publicación en Facebook e Instagram, botón **Promocionar**, **Rendimiento** (leads y ventas por publicación, costo por venta) y **Ranking** con podio. |
| **Captador de clientes** | Busca negocios en Google Maps por rubro y zona, los muestra en un mapa y les escribe por WhatsApp con mensajes según la oferta. |
| **Leads web** | Recibe los leads de formularios y páginas web. |
| **Tracking Solmit** | Analítica de visitas de los sitios web (páginas, clics, origen y mapa de visitantes). |
| **Cobros** | Cobros por Yape/Plin con lectura de comprobantes y recordatorios automáticos. |
| **Primeros pasos** | Guía de configuración inicial para cada empresa nueva. |
| **Configuración** | Equipo y roles, WhatsApp (Embedded Signup), redes sociales, IA, etiquetas, respuestas rápidas y más. |
| **Superadmin** | Administración de todas las empresas, planes y acceso como otra cuenta (soporte). |

## Stack

- **Next.js 16** (App Router) + **React 19** + **TypeScript**
- **Supabase**: Postgres, Auth, Storage y Row Level Security (cada empresa solo ve sus datos)
- **Tailwind CSS v4** + componentes base-ui / shadcn, gráficos Tremor y mapas Leaflet
- **next-intl**: español e inglés
- **Meta Graph API**: WhatsApp Cloud API, Facebook Pages e Instagram
- **Vitest** + Testing Library
- **Docker** para producción

## Requisitos

- **Node.js 22.12 o superior** y npm
- Un proyecto de **Supabase** (o Supabase local con la CLI)
- Una **app de Meta** (Facebook Developers) con WhatsApp, Facebook Login e Instagram, si vas a conectar WhatsApp y redes
- Opcional: claves de Google (Calendar y Places), Resend (correos) e IPinfo (tracking)

## Levantar el proyecto en local

```bash
# 1. Clonar e instalar dependencias
git clone https://github.com/RenzoRomeroV/LeadFLowCRM.git
cd LeadFLowCRM
git checkout cmr-new
npm install

# 2. Variables de entorno
cp .env.local.example .env.local
#    → completa .env.local (ver la tabla de abajo)

# 3. Base de datos: aplicar las migraciones de supabase/migrations
npx supabase login
npx supabase link --project-ref <id-de-tu-proyecto>
npx supabase db push

# 4. Levantar en modo desarrollo
npm run dev
```

Abre <http://localhost:3000>. El primer usuario se crea desde Supabase Auth o por invitación de un administrador. El registro público está desactivado.

> **Base de datos local (opcional):** con Docker instalado, `npx supabase start` levanta Postgres y `npx supabase db reset` aplica todas las migraciones desde cero. Después usa la URL y las claves que te muestra la CLI en `.env.local`.

## Variables de entorno

Van en `.env.local` (local) o en el `.env` del servidor. **Nunca subas este archivo al repositorio.**

| Variable | Para qué sirve |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto de Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clave pública (anon) de Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave de servicio de Supabase (solo servidor) |
| `ENCRYPTION_KEY` | 64 caracteres hex; cifra los tokens de Meta y las API keys guardadas (`openssl rand -hex 32`) |
| `NEXT_PUBLIC_SITE_URL` | URL pública del CRM (ej. `https://leadflow.midominio.com`) |
| `NEXT_PUBLIC_APP_LOCALE` | Idioma de la interfaz: `es` o `en` |
| `META_APP_ID` / `NEXT_PUBLIC_META_APP_ID` | ID de la app de Meta |
| `META_APP_SECRET` | Secreto de la app de Meta |
| `META_WEBHOOK_VERIFY_TOKEN` | Token para verificar el webhook de WhatsApp |
| `NEXT_PUBLIC_META_WHATSAPP_CONFIG_ID` | Configuración de Embedded Signup (conectar WhatsApp) |
| `META_PLATFORM_BUSINESS_ID` | Portfolio comercial de la plataforma (Embedded Signup) |
| `AUTOMATION_CRON_SECRET` | Secreto de los procesos programados (cron) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google Calendar |
| `GOOGLE_PLACES_API_KEY` | Captador de clientes (Google Maps) |
| `PROSPECTING_MONTHLY_PAGE_CAP` | Tope mensual de búsquedas en Google Maps |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` | Envío de correos (invitaciones) |
| `IPINFO_TOKEN` | Ubicación de visitantes en Tracking Solmit |
| `ALLOWED_INVITE_HOSTS` | Dominios permitidos en los enlaces de invitación |

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo en <http://localhost:3000> |
| `npm run build` | Build de producción |
| `npm run start` | Sirve el build de producción |
| `npm test` | Ejecuta todos los tests (Vitest) |
| `npm run test:watch` | Tests en modo observación |
| `npm run typecheck` | Revisión de tipos de TypeScript |
| `npm run lint` | ESLint |
| `npm run format` | Formatea el código con Prettier |

## Cómo funciona

```
 WhatsApp / Facebook / Instagram            Navegador (equipo de ventas)
              │                                        │
              ▼                                        ▼
   /api/whatsapp/webhook  ──►  Next.js (páginas + API routes)  ◄──  cron cada minuto
              │                          │
              ▼                          ▼
     Meta Graph API  ◄──────────  Supabase (Postgres + RLS + Storage)
```

- **Mensajes entrantes:** Meta envía cada mensaje de WhatsApp al webhook `/api/whatsapp/webhook`. El CRM lo guarda, crea o actualiza el contacto y registra de qué anuncio o publicación vino el lead. Luego dispara las automatizaciones y el agente de IA si está activo.
- **Mensajes salientes:** la bandeja, las difusiones y los agentes envían por la WhatsApp Cloud API con el token de cada empresa. Los tokens se guardan cifrados con `ENCRYPTION_KEY`.
- **Multiempresa:** cada tabla tiene `account_id` y las políticas RLS de Supabase limitan cada usuario a los datos de su empresa. Los roles (administrador, agente, etc.) controlan qué puede hacer cada uno.
- **Procesos programados:** un cron llama cada minuto, con el header `x-cron-secret`, a:
  - `/api/automations/cron`
  - `/api/flows/cron`
  - `/api/publicidad/scheduled-sweep` (publicaciones programadas)
  - `/api/payments/cron` (cobros)
  - `/api/prospecting/cron` (captador)
- **Publicidad:** cada publicación lleva un código de referencia en su enlace de WhatsApp. Así, cuando alguien escribe desde Facebook o Instagram (orgánico o promocionado), el lead y la venta quedan atribuidos a esa publicación. Con eso se calculan el Rendimiento y el Ranking.
- **Idioma:** la interfaz se arma en español o inglés según `NEXT_PUBLIC_APP_LOCALE`. Los textos están en `messages/es.json` y `messages/en.json`.

## Producción con Docker

```bash
# En el servidor, con el .env.local (o .env.production) completo:
docker compose up -d --build
```

- La app escucha en el puerto `3000` del contenedor (`HOST_PORT` cambia el puerto publicado).
- Las variables `NEXT_PUBLIC_*` se incluyen al momento del build, así que si cambian hay que reconstruir con `--build`.
- En [deploy/leadflow-server/](deploy/leadflow-server/) están:
  - el `docker-compose.yml` del servidor,
  - el gateway (nginx),
  - el `crontab` con los procesos programados,
  - los scripts de puesta en marcha y de vuelta atrás.
- El webhook de Meta debe apuntar a `https://<tu-dominio>/api/whatsapp/webhook`, con el mismo `META_WEBHOOK_VERIFY_TOKEN`.

## Estructura de carpetas

```
src/
  app/(dashboard)/   Páginas del CRM (bandeja, contactos, publicidad, prospección, ...)
  app/(auth)/        Login, recuperación de contraseña
  app/api/           API routes (webhook de WhatsApp, crons, publicidad, ...)
  components/        Componentes de interfaz por módulo
  lib/               Lógica de negocio (WhatsApp, Meta, IA, publicidad, prospección, ...)
supabase/migrations/ Migraciones SQL de la base de datos (en orden)
messages/            Textos de la interfaz (es / en)
public/img/          Logos e imágenes
deploy/              Configuración del servidor de producción
mcp-server/          Servidor MCP para consultar el CRM desde clientes MCP
docs/                Documentación de módulos y diseños
```

---

<p align="center">
  <img src="public/img/logoSolmit2.png" alt="Solmit" width="120"><br>
  © Solmit. Ver <a href="LICENSE">LICENSE</a>.
</p>
