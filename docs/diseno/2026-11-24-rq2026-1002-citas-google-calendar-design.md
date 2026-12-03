# RQ2026-1002: Agendar citas por Google Calendar — Design

## Intent

Port LeadFlow's chatbot appointment-booking module into CRM-Nuevo: a business connects its Google
Calendar, sets its availability (timezone, days/hours, slot duration), and from then on both a human
agent (manual booking UI) and the WhatsApp chatbot (via AI tool-calling) can book, reschedule and
cancel appointments, visible in a new Calendario module above Agentes de IA.

## Research findings (LeadFlow backend + CRM-Nuevo readiness)

- LeadFlow's chatbot does **not** book directly. It has one tool, `book_appointment`, which only
  validates the slot and stores a draft; the bot then sends WhatsApp interactive confirm buttons, and
  a separate confirmation handler creates the real Google Calendar event. Added after a real incident
  (the model booking a slot the customer hadn't actually confirmed). **Confirmed with the user: port
  this same two-step design**, not instant booking.
- LeadFlow computes availability as business-hours-minus-live-Google-freebusy, on demand — no stored
  slots table. The local `crm_appointments` table is the source of truth for listing/calendar (never
  queried live from Google). Both are replicated here.
- LeadFlow has **no** "rescheduled" status (it cancels + rebooks with a sentinel-text hack) and
  **no** reschedule/cancel email at all — the only email in the whole flow is Google Calendar's own
  native attendee invite. CRM-Nuevo today sends **zero** transactional email (team invites are shared
  via copyable link). Both the `rescheduled` status and the reason-email are new work, not a port —
  the status gets a real enum value here instead of LeadFlow's hack, and email needs a new provider
  (Resend) wired up.
- CRM-Nuevo's multi-provider AI engine (`src/lib/ai/generate.ts` + provider adapters) has **no**
  function/tool-calling support at all today — plain text completion only. This is the single biggest
  piece of new architecture this RQ needs, shared by both OpenAI and Anthropic adapters.
- Google Calendar scopes (`calendar.events`, `calendar.freebusy`, userinfo email) are sensitive scopes
  subject to Google's OAuth app verification for use beyond a short test-user list — same kind of
  constraint Meta's app review was for WhatsApp Embedded Signup earlier this session. Not a blocker to
  start building against the user's own test account, but worth knowing before rolling out to real
  clients.

## Phases (each gets its own implementation pass + TDD + final review, same discipline as RQ2026-1001)

- **Fase A — Google connection + availability.** New "Google" tab in Settings, under Redes Sociales.
  OAuth connect/disconnect, availability form (timezone, work days, open/close time, slot duration).
- **Fase B — Calendario module + manual booking.** New nav item above Agentes de IA. Week view + list
  view of local `appointments` table (confirmed/completed/rescheduled/cancelled, visually distinct).
  "Nueva cita" modal (manual booking with email invite). Click an appointment → right-side detail
  sheet (client info, Meet link + join button, remind/reschedule/cancel — reason captured, email
  sending deferred to Fase C).
- **Fase C — Email notifications.** Resend integration; reschedule/cancel emails carrying the reason
  captured in Fase B.
- **Fase D — Chatbot tool-calling.** Function/tool-calling added to the AI engine (OpenAI + Anthropic
  adapters). `book_appointment` tool mirroring LeadFlow's validate-then-WhatsApp-confirm flow.

## Non-goals (this RQ)

- Per-service-type appointment durations (LeadFlow has one global duration; matching that).
- A stored/cached slots table — availability is always computed on demand against live Google
  freebusy, same as LeadFlow.
- Reading/showing events Google Calendar already had before this feature connected (only appointments
  created through this module are tracked locally and shown in the Calendario module).

## What's left to the builder (per phase, at implementation time)

- Fase A: exact DB schema for `google_calendar_accounts`, exact OAuth scope strings, Google API client
  shape (mirroring `src/lib/social/meta-api.ts`'s style).
- Fase B: exact `appointments` table schema, calendar UI library/approach (none exists in CRM-Nuevo
  today — build a lightweight custom week grid, no new charting/calendar dependency unless a clear
  need appears), detail-sheet component shape.
- Fase C: Resend wiring, email template content.
- Fase D: tool-calling wire shape per provider, exact system-prompt availability injection (mirroring
  LeadFlow's "recurring hours sentence + exact per-day detail block" approach).
