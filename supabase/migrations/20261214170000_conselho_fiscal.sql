-- Tabelas para assinatura digital dos formulários 14.8 pelo Conselho Fiscal (3 membros)

CREATE TABLE IF NOT EXISTS public.conselho_membros (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  ordem INTEGER NOT NULL DEFAULT 1,
  assinatura_url TEXT,
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.conselho_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  membro_id UUID NOT NULL REFERENCES public.conselho_membros(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.conselho_assinaturas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  envio_id UUID NOT NULL REFERENCES public.envios(id) ON DELETE CASCADE,
  membro_id UUID NOT NULL REFERENCES public.conselho_membros(id) ON DELETE CASCADE,
  membro_nome TEXT NOT NULL,
  membro_ordem INTEGER NOT NULL,
  assinatura_url TEXT NOT NULL,
  observacao TEXT,
  assinado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (envio_id, membro_id)
);

CREATE INDEX IF NOT EXISTS conselho_sessions_expires_at_idx ON public.conselho_sessions (expires_at);
CREATE INDEX IF NOT EXISTS conselho_assinaturas_envio_id_idx ON public.conselho_assinaturas (envio_id);
CREATE INDEX IF NOT EXISTS conselho_assinaturas_membro_id_idx ON public.conselho_assinaturas (membro_id);

ALTER TABLE public.conselho_membros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conselho_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conselho_assinaturas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.conselho_membros FROM anon, authenticated;
REVOKE ALL ON public.conselho_sessions FROM anon, authenticated;
REVOKE ALL ON public.conselho_assinaturas FROM anon, authenticated;

GRANT ALL ON public.conselho_membros TO service_role;
GRANT ALL ON public.conselho_sessions TO service_role;
GRANT ALL ON public.conselho_assinaturas TO service_role;
