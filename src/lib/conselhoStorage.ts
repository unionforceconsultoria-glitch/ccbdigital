import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callSecureApi } from "@/lib/secureApi";
import { uploadProtectedFile } from "@/lib/secureUpload";
import { digitizeSignatureImage } from "@/lib/signatureDigitizer";
import type { Envio } from "@/lib/storage";

export const TOTAL_CONSELHO_MEMBROS = 3;
export const CONSELHO_INICIO_MES_REFERENCIA = "2026-11";

export function isMesReferenciaValido(mesReferencia?: string | null): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(mesReferencia || "").trim());
}

export function isEnvioElegivelConselho(mesReferencia?: string | null): boolean {
  const mes = String(mesReferencia || "").trim();
  if (!isMesReferenciaValido(mes)) return false;
  return mes >= CONSELHO_INICIO_MES_REFERENCIA;
}

export interface ConselhoMembro {
  id: string;
  nome: string;
  username: string;
  ordem: number;
  assinatura_url: string | null;
  ativo: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ConselhoAssinatura {
  id: string;
  envio_id: string;
  membro_id: string;
  membro_nome: string;
  membro_ordem: number;
  assinatura_url: string;
  observacao?: string | null;
  assinado_em: string;
}

/**
 * Converte a foto/imagem de assinatura enviada em PNG limpo com fundo transparente
 * (estimativa adaptativa de iluminação + recorte automático do traço)
 * para sair nítida na parte de trás do formulário impresso.
 */
export async function normalizeSignatureImage(file: File | Blob): Promise<File> {
  try {
    const result = await digitizeSignatureImage(file, {
      sensitivity: 55,
      inkColor: "black",
      strokeWeight: "normal",
      forceReprocess: false,
      maxWidth: 900,
      maxHeight: 340,
    });
    if (result.hasInk && result.file.size > 0) {
      return result.file;
    }
  } catch {
    // Fallback para arquivo original se a conversão em canvas falhar
  }

  if (file instanceof File) return file;
  return new File([file], "assinatura.png", { type: file.type || "image/png" });
}

export async function uploadSignatureImage(file: File | Blob): Promise<string> {
  const prepared = await normalizeSignatureImage(file);
  const rawExt = (prepared.name.split(".").pop() || "png").toLowerCase();
  const ext = ["png", "jpg", "jpeg", "webp"].includes(rawExt) ? rawExt : "png";
  return uploadProtectedFile(prepared, "assinaturas", `assinatura.${ext}`);
}

// =================== Hooks Admin ===================

export const useConselhoMembros = () => {
  return useQuery({
    queryKey: ["conselho_membros"],
    queryFn: async () => {
      const result = await callSecureApi<{ membros: ConselhoMembro[] }>("conselho-membros-list");
      return result.membros || [];
    },
    retry: false,
  });
};

export const useUpsertConselhoMembro = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id?: string;
      nome: string;
      username: string;
      password?: string;
      ordem: number;
      assinatura_url?: string | null;
      ativo?: boolean;
      signatureFile?: File | Blob | null;
    }) => {
      let assinaturaUrl = input.assinatura_url;
      if (input.signatureFile) {
        assinaturaUrl = await uploadSignatureImage(input.signatureFile);
      }
      const result = await callSecureApi<{ membro: ConselhoMembro }>("conselho-membro-upsert", {
        id: input.id,
        nome: input.nome,
        username: input.username,
        password: input.password,
        ordem: input.ordem,
        assinatura_url: assinaturaUrl,
        ativo: input.ativo ?? true,
      });
      return result.membro;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["conselho_membros"] });
    },
  });
};

export const useDeleteConselhoMembro = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await callSecureApi("conselho-membro-delete", { id });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["conselho_membros"] });
    },
  });
};

export const useConselhoAssinaturasAdmin = () => {
  return useQuery({
    queryKey: ["conselho_assinaturas_admin"],
    queryFn: async () => {
      const result = await callSecureApi<{ assinaturas: ConselhoAssinatura[] }>(
        "conselho-assinaturas-list",
      );
      return result.assinaturas || [];
    },
    retry: false,
  });
};

// =================== Hooks Conselho Fiscal ===================

export const useConselhoEnvios = (mesReferencia?: string) => {
  return useQuery({
    queryKey: ["conselho_envios", mesReferencia || "all"],
    queryFn: async () => {
      const result = await callSecureApi<{
        envios: Envio[];
        assinaturas: ConselhoAssinatura[];
      }>("conselho-envios-list", mesReferencia ? { mes_referencia: mesReferencia } : {});
      return {
        envios: result.envios || [],
        assinaturas: result.assinaturas || [],
      };
    },
    retry: false,
  });
};

export const useAssinarEnvioConselho = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { envio_id: string; observacao?: string }) => {
      const result = await callSecureApi<{ assinatura: ConselhoAssinatura }>("conselho-assinar", {
        envio_id: input.envio_id,
        observacao: input.observacao,
      });
      return result.assinatura;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["conselho_envios"] });
      qc.invalidateQueries({ queryKey: ["conselho_assinaturas_admin"] });
    },
  });
};

export const useAtualizarMinhaAssinatura = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File | Blob) => {
      const assinaturaUrl = await uploadSignatureImage(file);
      const result = await callSecureApi<{ membro: ConselhoMembro }>("conselho-minha-assinatura", {
        assinatura_url: assinaturaUrl,
      });
      return result.membro;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["conselho_envios"] });
      qc.invalidateQueries({ queryKey: ["conselho_assinaturas_admin"] });
    },
  });
};

export function groupAssinaturasByEnvio(
  assinaturas: ConselhoAssinatura[],
): Map<string, ConselhoAssinatura[]> {
  const map = new Map<string, ConselhoAssinatura[]>();
  for (const ass of assinaturas) {
    const list = map.get(ass.envio_id) || [];
    list.push(ass);
    map.set(ass.envio_id, list);
  }
  for (const [key, list] of map.entries()) {
    list.sort((a, b) => a.membro_ordem - b.membro_ordem || a.assinado_em.localeCompare(b.assinado_em));
    map.set(key, list);
  }
  return map;
}
