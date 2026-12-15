import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { igrejas as igrejasFixas, type Igreja } from "@/data/churches";
import { callSecureApi } from "@/lib/secureApi";
import { uploadProtectedFile } from "@/lib/secureUpload";

export interface Envio {
  id: string;
  igreja_id: number;
  igreja_nome: string;
  tipo_formulario: string;
  nome_responsavel: string;
  arquivo_nome: string;
  arquivo_url: string;
  data_envio: string;
  mes_referencia: string;
  protocolo: string;
}

export interface DocumentoAdmin {
  id: string;
  nome: string;
  categoria: string;
  arquivo_url: string;
  data_upload: string;
}

export interface IgrejaCustom {
  id: string;
  nome: string;
  distribuicao: string;
}

export interface IgrejaOverride {
  id: number;
  nome: string | null;
  distribuicao: string | null;
  hidden: boolean;
}

export function gerarProtocolo(): string {
  const year = new Date().getFullYear();
  const num = Math.floor(Math.random() * 10000);
  return `CCB-${year}-${String(num).padStart(4, "0")}`;
}

export function getMesReferencia(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function getMesAnterior(): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

async function uploadFile(file: File, folder: "envios" | "admin"): Promise<string> {
  const rawExt = (file.name.split('.').pop() || '').toLowerCase();
  const ext =
    (/^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : '') ||
    MIME_EXT[file.type] ||
    'bin';
  return uploadProtectedFile(file, folder, `documento.${ext}`);
}

// Hooks para Envios
export const useEnvios = () => {
  return useQuery({
    queryKey: ["envios"],
    queryFn: async () => {
      const result = await callSecureApi<{ envios: Envio[] }>("envios-list");
      return result.envios || [];
    },
  });
};

type NovoEnvioInput = Omit<Envio, "id" | "protocolo" | "data_envio"> & { file?: File };

function useAddEnvioWithAction(
  action: "envios-create" | "envios-create-admin",
  folder: "envios" | "admin",
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (envio: NovoEnvioInput) => {
      let arquivo_url = envio.arquivo_url;
      if (envio.file) arquivo_url = await uploadFile(envio.file, folder);
      const body = {
        igreja_id: envio.igreja_id,
        igreja_nome: envio.igreja_nome,
        tipo_formulario: envio.tipo_formulario,
        nome_responsavel: envio.nome_responsavel,
        arquivo_nome: envio.arquivo_nome,
        arquivo_url,
        mes_referencia: envio.mes_referencia || getMesReferencia(),
        protocolo: gerarProtocolo(),
      };
      try {
        const result = await callSecureApi<{ envio: Envio }>(action, body);
        return result.envio;
      } catch (err: any) {
        const msg = String(err?.message || "");
        if (action === "envios-create-admin" && msg.includes("Operação não reconhecida")) {
          try {
            const fallback = await callSecureApi<{ envio: Envio }>("envios-create", {
              ...body,
              adminBypassDeadline: true,
            });
            return fallback.envio;
          } catch (fbErr: any) {
            const fbMsg = String(fbErr?.message || "");
            if (fbMsg.includes("Envio bloqueado")) {
              throw new Error(
                "Para enviar meses anteriores após o dia 10, publique a atualização da Edge Function 'secure-api' no Lovable.",
              );
            }
            throw fbErr;
          }
        }
        throw err;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["envios"] });
      queryClient.invalidateQueries({ queryKey: ["conselho_envios"] });
    },
  });
}

export const useAddEnvio = () => useAddEnvioWithAction("envios-create", "envios");

export const useAddEnvioAdmin = () => useAddEnvioWithAction("envios-create-admin", "admin");

export const useRemoveEnvio = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await callSecureApi("envios-delete", { id });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["envios"] });
    },
  });
};

// Hooks para Documentos Admin
export const useDocumentosAdmin = () => {
  return useQuery({
    queryKey: ["documentos"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('documentos_admin')
        .select('*')
        .order('nome', { ascending: true });
      if (error) throw error;
      return (data || []) as DocumentoAdmin[];
    },
  });
};

export const useAddDocumentoAdmin = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (doc: Omit<DocumentoAdmin, "id" | "data_upload"> & { file?: File }) => {
      let arquivo_url = doc.arquivo_url;
      
      if (doc.file) {
        arquivo_url = await uploadFile(doc.file, 'admin');
      }
      
      const { data, error } = await supabase
        .from('documentos_admin')
        .insert({
          nome: doc.nome,
          categoria: doc.categoria || 'Outro',
          arquivo_url,
        })
        .select()
        .single();
      
      if (error) throw error;
      return data as DocumentoAdmin;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documentos"] });
    },
  });
};

export const useRemoveDocumentoAdmin = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('documentos_admin')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documentos"] });
    },
  });
};

// =================== Igrejas Custom / Overrides ===================

export const useIgrejasCustom = () => {
  return useQuery({
    queryKey: ["igrejas_custom"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('igrejas_custom')
        .select('id, nome, distribuicao')
        .order('nome', { ascending: true });
      if (error) throw error;
      return (data || []) as IgrejaCustom[];
    },
  });
};

export const useIgrejasOverrides = () => {
  return useQuery({
    queryKey: ["igrejas_overrides"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('igrejas_overrides')
        .select('id, nome, distribuicao, hidden');
      if (error) throw error;
      return (data || []) as IgrejaOverride[];
    },
  });
};

/**
 * Hook unificado: retorna a lista final de igrejas (estáticas + custom),
 * aplicando overrides e ocultações. Sempre ordenada por nome.
 * Igrejas customizadas recebem id negativo a partir de -1, derivado do índice
 * para se manter estável durante a sessão (o id real fica em `customId`).
 */
export interface IgrejaUnificada extends Igreja {
  isCustom?: boolean;
  customId?: string;
}

export const useIgrejas = () => {
  const customQ = useIgrejasCustom();
  const overridesQ = useIgrejasOverrides();

  const overridesMap = new Map<number, IgrejaOverride>(
    (overridesQ.data || []).map((o) => [o.id, o])
  );

  const baseFiltradas: IgrejaUnificada[] = igrejasFixas
    .filter((i) => !overridesMap.get(i.id)?.hidden)
    .map((i) => {
      const ov = overridesMap.get(i.id);
      return {
        id: i.id,
        nome: ov?.nome || i.nome,
      };
    });

  // ids negativos estáveis baseados no UUID (hash simples)
  const customs: IgrejaUnificada[] = (customQ.data || []).map((c, idx) => ({
    id: -(idx + 1) - 1000, // garante não colidir com fixas
    nome: c.nome,
    isCustom: true,
    customId: c.id,
  }));

  const todas = [...baseFiltradas, ...customs].sort((a, b) =>
    a.nome.localeCompare(b.nome, "pt-BR")
  );

  return {
    data: todas,
    isLoading: customQ.isLoading || overridesQ.isLoading,
  };
};

export const useAddIgrejaCustom = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { nome: string; distribuicao?: string }) => {
      const { data, error } = await supabase
        .from('igrejas_custom')
        .insert({ nome: input.nome, distribuicao: input.distribuicao ?? "" })
        .select()
        .single();
      if (error) throw error;
      return data as IgrejaCustom;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["igrejas_custom"] });
    },
  });
};

export const useUpdateIgrejaCustom = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; nome: string; distribuicao?: string }) => {
      const patch: { nome: string; distribuicao?: string } = { nome: input.nome };
      if (input.distribuicao !== undefined) patch.distribuicao = input.distribuicao;
      const { error } = await supabase
        .from('igrejas_custom')
        .update(patch)
        .eq('id', input.id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["igrejas_custom"] });
    },
  });
};

export const useRemoveIgrejaCustom = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('igrejas_custom')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["igrejas_custom"] });
    },
  });
};

export const useUpsertIgrejaOverride = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: number;
      nome?: string | null;
      distribuicao?: string | null;
      hidden?: boolean;
    }) => {
      const { error } = await supabase
        .from('igrejas_overrides')
        .upsert(
          {
            id: input.id,
            nome: input.nome ?? null,
            distribuicao: input.distribuicao ?? null,
            hidden: input.hidden ?? false,
          },
          { onConflict: 'id' }
        );
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["igrejas_overrides"] });
    },
  });
};

export const useRemoveIgrejaOverride = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const { error } = await supabase
        .from('igrejas_overrides')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["igrejas_overrides"] });
    },
  });
};
