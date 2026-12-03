-- social_posts gets:
--  * design_session: the AI designer's memory for the post (brief, chat,
--    reference images) so editing it later restores the conversation
--    (src/lib/ai/design-session.ts).
--  * whatsapp_number + ref_code: the "Escríbenos por WhatsApp" link added
--    to the caption at publish time; the webhook reads ref_code back from
--    the lead's first message to attribute the post and product
--    (src/lib/publicidad/whatsapp-link.ts, post-referral.ts).
-- Additive only: no existing row changes.
alter table public.social_posts add column if not exists design_session jsonb;
alter table public.social_posts add column if not exists whatsapp_number text;
alter table public.social_posts add column if not exists ref_code text;

create unique index if not exists social_posts_account_ref_code_key
  on public.social_posts (account_id, ref_code)
  where ref_code is not null;
