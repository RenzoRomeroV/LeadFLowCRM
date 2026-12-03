# RQ2026-1001: Módulo de Publicidad — Design

**Intent:** Port LeadFlow's "Publicidad" module into CRM-Nuevo: create an ad post for a product
(AI-written prompt, image/short-video, platform selection), schedule it, publish it to the
account's connected Facebook Page and/or Instagram (via [[Conectar Redes Sociales]], already
built), and see how it performed. Built in phases, same convention as LeadFlow's own
"Asesoras Comerciales" RQ.

**Why now:** the user's next priority after "Conectar Redes Sociales" — that feature is the
prerequisite this depends on (an account needs a connected Facebook Page before any of this is
useful).

## Goals
- Per-account **product catalog** (name, price, currency, image, description) — doesn't exist in
  CRM-Nuevo today.
- **Create a post**: pick a product, an AI-assisted prompt, body text; attach media as either a
  manually-uploaded image, an AI-generated image, or a short "Ken Burns"-style animated clip over
  a generated image (not real AI video — same technique LeadFlow uses).
- **Preview** before publishing; **choose** Facebook, Instagram, or both.
- **Schedule** for a future date/time (same sweeper pattern as LeadFlow's own "Programar fecha",
  shipped today) or **publish immediately**.
- **Library**: list posts by status (draft/scheduled/published), **edit**, **delete**,
  **reschedule**.
- **Performance**: a dedicated view with charts (reach, engagement — exact metrics decided when
  Phase E is planned) per post, using the account's real Graph API Insights data.

## Non-goals (this RQ)
- **"Promocionar" (paid Boost/ads)** — explicitly deferred, **all pending**, per the user
  (2026-11-24). LeadFlow itself only has this working for Solmit's own ad account (Meta never
  approved `ads_management` for real clients) — building it now would be effort spent on a path
  that doesn't work for real users yet. Revisit once/if that permission is ever approved, or the
  user asks for it explicitly.
- Real AI-generated video (the "video corto" is a Ken Burns animation over a still image, exactly
  like LeadFlow — no new video-generation API).
- Multi-product posts, product variants, a full e-commerce catalog (LeadFlow's own `products`
  table carries variants/custom fields for its CRM deal line-items — out of scope here; this
  catalog exists only to feed ad copy/images).

## Constraints
- **Reuse the AI config that already exists** (`ai_configs`, `Settings → Agentes de IA`) for image
  generation — confirmed by the user ("agrega la misma que agregue en el módulo de Agentes de
  IA"). Today that account's config is `provider: 'openai'`, which also grants access to OpenAI's
  image-generation endpoint under the same stored key — no new credential/provider to configure.
- Publishing uses the Facebook Page / Instagram tokens from `social_accounts` (built in "Conectar
  Redes Sociales") — never asks for credentials of its own.
- Media storage follows the existing account-scoped bucket convention
  (`src/lib/storage/upload-media.ts`, path `<bucket>/account-<account_id>/...`, RLS matches on
  that path segment) — new bucket, same pattern, not a new convention.
- Scheduling reuses the sweeper pattern already proven today in LeadFlow (fresh DB session per
  sweep, never crashes the whole worker on one failed post, partial-failure-safe across accounts).
- Charts reuse the project's existing Recharts/Tremor components (`src/components/tremor/`) —
  no new charting library.

## Approach — phased, one plan per phase (same structure as LeadFlow's own Asesoras Comerciales)

- **Fase A — Catálogo de productos + crear publicidad (borrador).** New `products` table
  (name, sku?, description, price, currency — defaults to the account's `default_currency`,
  active, image). New `social_posts` table (draft only in this phase): product_id, prompt, body
  text, media (manual upload only this phase), status='draft'. Settings/nav entry for "Productos"
  CRUD; new "Publicidad" page with a creation form + a draft list. No AI generation, no
  publishing, no scheduling yet — this phase proves the data model and the manual flow end to
  end.
- **Fase B — Generación de imagen con IA + video corto.** Server route that calls OpenAI's image
  API using the account's existing `ai_configs` credentials; a "Generate" option in the creation
  form alongside "Upload"; Ken Burns video rendering over a generated image (library/approach
  TBD at Fase B planning time — LeadFlow's own implementation is the reference).
- **Fase C — Publicar de verdad.** Platform picker (Facebook / Instagram / both) on the creation
  form; Graph API calls to actually publish (Page photo/feed post for Facebook; the two-step
  container-then-publish flow for Instagram); Library gains real status (published), edit,
  delete.
- **Fase D — Programar fecha.** `scheduled_at` on `social_posts` (mirrors LeadFlow's own
  migration shape), a sweeper worker (Vercel Cron or a scheduled Edge Function — exact mechanism
  decided at Fase D planning time, since CRM-Nuevo has no long-running worker process the way
  LeadFlow's Docker Compose stack does), reschedule/cancel.
- **Fase E — Rendimiento.** A dedicated performance view per post (Graph API Insights: reach,
  impressions, engagement — exact metric set decided at Fase E planning time) with charts.
- **Boost/"Promocionar"**: no phase — stays a documented pending item (see Non-goals).

Each phase gets its own implementation plan when it's reached, same as every other
RQ in this project. **Fase A is next.**

## Amendment (2026-11-24, after seeing Fase A built) — re-scoped based on LeadFlow screenshots

The user reviewed Fase A against LeadFlow's actual "Crear anuncio" modal (4 steps: Idea → Diseño →
Programación → Calendario) and asked for two changes, confirmed via follow-up questions:

- **Products move out of Publicidad.** The catalog lives as a new "Productos" tab inside
  **Agentes de IA** (next to Playground/Configuración/Uso), not inside Publicidad. Publicidad
  reads from it (a combo/picker), it doesn't manage it.
- **The creation modal becomes the 4-step wizard** (Idea/Diseño/Programación/Calendario),
  pulling forward the VISUAL shape of Fase B (image/video choice, AI "Generar" button, style/
  palette/tone) and part of Fase C (Facebook/Instagram preview toggle) — confirmed with the user:
  build the full 4-step UI now, but the AI "Generar" call itself stays a stub (disabled/
  "próximamente") until Fase B actually wires real OpenAI image generation. Scheduling/platform
  choice get captured as real data now (new columns), since recording that intent is honest work
  today even though the sweeper/publish mechanism that acts on it is still Fase C/D.
- Default Publicidad view: a card grid (not a table) + "Crear publicidad" button opening the
  wizard — confirmed with the user, reasoning being this is visual content (image + text).

## What's left to the builder (per phase, at planning time)
- Fase A: exact product form fields/validation, exact "Publicidad" page layout (the existing
  Settings-panel visual conventions apply).
- Fase B: which OpenAI image model/size/prompt-construction strategy; the Ken Burns rendering
  approach (client-side canvas vs. a server-side render step).
- Fase C: exact Graph API call shapes for Facebook Page publish and the Instagram
  container-then-publish flow; how a post's `social_accounts` platform(s) get selected/stored.
- Fase D: the scheduling delivery mechanism, since CRM-Nuevo is serverless (Vercel) and has no
  equivalent to LeadFlow's always-on Docker worker.
- Fase E: the exact metric set and chart types for the performance view.
