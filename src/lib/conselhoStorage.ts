import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callSecureApi } from "@/lib/secureApi";
import { uploadProtectedFile } from "@/lib/secureUpload";
import type { Envio } from "@/lib/storage";

export const TOTAL_CONSELHO_MEMBROS = 3;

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
 * para sair nítida na parte de trás do formulário impresso.
 */
export async function normalizeSignatureImage(file: File | Blob): Promise<File> {
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new window.Image();
        const timer = setTimeout(() => reject(new Error("timeout")), 15000);
        el.onload = () => {
          clearTimeout(timer);
          resolve(el);
        };
        el.onerror = () => {
          clearTimeout(timer);
          reject(new Error("decode"));
        };
        el.src = url;
      });

      const maxW = 800;
      const maxH = 320;
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (!w || !h) throw new Error("empty");
      const scale = Math.min(1, maxW / w, maxH / h);
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("ctx");
      ctx.drawImage(img, 0, 0, w, h);

      const imageData = ctx.getImageData(0, 0, w, h);
      const d = imageData.data;
      for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3];
        if (a < 20) {
          d[i + 3] = 0;
          continue;
        }
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (lum >= 225) {
          d[i + 3] = 0;
        }
      }
      ctx.putImageData(imageData, 0, 0);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/png"),
      );
      if (blob && blob.size > 0) {
        return new File([blob], "assinatura.png", { type: "image/png" });
      }
    } finally {
      URL.revokeObjectURL(url);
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
