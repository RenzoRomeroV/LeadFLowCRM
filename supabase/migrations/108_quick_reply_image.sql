-- 108 — Imagen opcional en respuestas rápidas.
-- A text quick reply may carry one image (public chat-media URL under the
-- account's folder); the inbox stages it as an image with the text as its
-- caption. Validated in the API (src/lib/quick-replies/media.ts). Existing
-- RLS on quick_replies already covers the new column.

alter table quick_replies add column if not exists media_url text;

comment on column quick_replies.media_url is
  'Optional image (public chat-media URL in account-<id>/) sent with the text as caption.';
