-- ============================================================
-- 098_deals_realtime
--
-- Tablero de Pipelines en tiempo real: cuando el bot crea o mueve un
-- negocio (o un compañero arrastra una tarjeta), la pantalla se actualiza
-- sola. Para eso `deals` debe estar en la publicación de Supabase
-- Realtime. La RLS de `deals` sigue aplicando: cada miembro solo recibe
-- los negocios de su cuenta. Idempotente.
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'deals'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE deals;
  END IF;
END $$;
