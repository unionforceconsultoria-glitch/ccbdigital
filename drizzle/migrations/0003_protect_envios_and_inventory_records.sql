ALTER TABLE public.inventarios
  ADD COLUMN IF NOT EXISTS access_token_hash TEXT;

CREATE TABLE public.admin_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.admin_sessions TO service_role;
ALTER TABLE public.admin_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_sessions FROM anon, authenticated;
CREATE INDEX admin_sessions_expires_at_idx ON public.admin_sessions (expires_at);

DROP POLICY IF EXISTS "Public can view envios" ON public.envios;
DROP POLICY IF EXISTS "Public can submit valid envios" ON public.envios;
DROP POLICY IF EXISTS "Admins can update envios" ON public.envios;
DROP POLICY IF EXISTS "Admins can delete envios" ON public.envios;
DROP POLICY IF EXISTS "Admins can view envios" ON public.envios;
DROP POLICY IF EXISTS "Admins can insert envios" ON public.envios;

CREATE POLICY "Admins can view envios"
ON public.envios FOR SELECT TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Admins can insert envios"
ON public.envios FOR INSERT TO authenticated
WITH CHECK ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Admins can update envios"
ON public.envios FOR UPDATE TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)))
WITH CHECK ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Admins can delete envios"
ON public.envios FOR DELETE TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));

DROP POLICY IF EXISTS "App can view inventarios" ON public.inventarios;
DROP POLICY IF EXISTS "App can insert inventarios" ON public.inventarios;
DROP POLICY IF EXISTS "App can update inventarios" ON public.inventarios;
DROP POLICY IF EXISTS "App can delete inventarios" ON public.inventarios;
CREATE POLICY "Admins can manage inventarios"
ON public.inventarios FOR ALL TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)))
WITH CHECK ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));

DROP POLICY IF EXISTS "App can view inventario_itens" ON public.inventario_itens;
DROP POLICY IF EXISTS "App can insert inventario_itens" ON public.inventario_itens;
DROP POLICY IF EXISTS "App can update inventario_itens" ON public.inventario_itens;
DROP POLICY IF EXISTS "App can delete inventario_itens" ON public.inventario_itens;
CREATE POLICY "Admins can manage inventario_itens"
ON public.inventario_itens FOR ALL TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)))
WITH CHECK ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));

DROP POLICY IF EXISTS "App can view inventario_bens_extras" ON public.inventario_bens_extras;
DROP POLICY IF EXISTS "App can insert inventario_bens_extras" ON public.inventario_bens_extras;
DROP POLICY IF EXISTS "App can update inventario_bens_extras" ON public.inventario_bens_extras;
DROP POLICY IF EXISTS "App can delete inventario_bens_extras" ON public.inventario_bens_extras;
CREATE POLICY "Admins can manage inventario_bens_extras"
ON public.inventario_bens_extras FOR ALL TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)))
WITH CHECK ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));

DROP POLICY IF EXISTS "App can view inventario_historico_alteracoes" ON public.inventario_historico_alteracoes;
DROP POLICY IF EXISTS "App can insert inventario_historico_alteracoes" ON public.inventario_historico_alteracoes;
CREATE POLICY "Admins can view inventario_historico_alteracoes"
ON public.inventario_historico_alteracoes FOR SELECT TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Admins can insert inventario_historico_alteracoes"
ON public.inventario_historico_alteracoes FOR INSERT TO authenticated
WITH CHECK ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));

REVOKE ALL ON public.envios FROM anon, authenticated;
REVOKE ALL ON public.inventarios FROM anon, authenticated;
REVOKE ALL ON public.inventario_itens FROM anon, authenticated;
REVOKE ALL ON public.inventario_bens_extras FROM anon, authenticated;
REVOKE ALL ON public.inventario_historico_alteracoes FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.envios TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inventarios TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inventario_itens TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inventario_bens_extras TO authenticated;
GRANT SELECT, INSERT ON public.inventario_historico_alteracoes TO authenticated;

GRANT ALL ON public.envios TO service_role;
GRANT ALL ON public.inventarios TO service_role;
GRANT ALL ON public.inventario_itens TO service_role;
GRANT ALL ON public.inventario_bens_extras TO service_role;
GRANT ALL ON public.inventario_historico_alteracoes TO service_role;