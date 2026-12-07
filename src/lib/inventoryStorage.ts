import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { gerarProtocolo } from "@/lib/storage";
import {
  type InventarioRecord,
  type InventarioItem,
  type BemExtra,
  type ExtractedInventoryItem,
  type StatusConferencia,
  type StatusEtiqueta,
  type MetodoConferencia,
  type TipoProcedimento,
  normalizarChaveGrupo,
  calcularResumoInventario,
} from "@/lib/inventoryUtils";
import {
  callSecureApi,
  removeInventoryAccessToken,
  setInventoryAccessToken,
} from "@/lib/secureApi";

function safeId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function uploadInventoryPdf(file: File | Blob, folder: "originais" | "relatorios", fileNameHint: string): Promise<string> {
  const cleanHint = fileNameHint.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 60) || "inventario.pdf";
  const path = `inventarios/${folder}/${safeId()}-${cleanHint.endsWith(".pdf") ? cleanHint : `${cleanHint}.pdf`}`;
  const { error } = await supabase.storage.from("documentos").upload(path, file, {
    contentType: "application/pdf",
    cacheControl: "3600",
    upsert: false,
  });
  if (error) throw error;
  const { data } = supabase.storage.from("documentos").getPublicUrl(path);
  return data.publicUrl;
}

export async function extrairItensDoPdf(params: {
  fileUrl?: string;
  fileBase64?: string;
  filename: string;
}): Promise<{ itens: ExtractedInventoryItem[]; observacoes_documento: string | null }> {
  const { data, error } = await supabase.functions.invoke("parse-inventory-pdf", { body: params });
  if (error) {
    let message = "Não foi possível interpretar o PDF automaticamente no servidor.";
    try {
      const context = (error as { context?: Response }).context;
      if (context) {
        const text = await context.text();
        const parsed = JSON.parse(text);
        message = parsed?.error || parsed?.message || message;
      } else if (error.message && !/non-2xx/i.test(error.message)) {
        message = error.message;
      }
    } catch {
      if (error.message && !/non-2xx/i.test(error.message)) {
        message = error.message;
      }
    }
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return {
    itens: Array.isArray(data?.itens) ? data.itens : [],
    observacoes_documento: data?.observacoes_documento ?? null,
  };
}

export const useInventarios = (igrejaId?: number) => {
  return useQuery({
    queryKey: ["inventarios", igrejaId ?? "all"],
    queryFn: async () => {
      const result = await callSecureApi<{ inventarios: InventarioRecord[] }>("inventarios-list", {
        igreja_id: igrejaId,
      });
      return result.inventarios || [];
    },
  });
};

export const useInventarioDetalhe = (inventarioId: string | null) => {
  return useQuery({
    queryKey: ["inventario_detalhe", inventarioId],
    enabled: Boolean(inventarioId),
    queryFn: async () => {
      const result = await callSecureApi<{
        inventario: InventarioRecord;
        itens: InventarioItem[];
        bensExtras: BemExtra[];
      }>("inventario-detail", { id: inventarioId! }, inventarioId!);
      return { inventario: result.inventario, itens: result.itens || [], bensExtras: result.bensExtras || [] };
    },
  });
};

export const useAllInventarioItens = () => {
  return useQuery({
    queryKey: ["inventario_itens_all"],
    queryFn: async () => {
      const result = await callSecureApi<{ itens: InventarioItem[]; bensExtras: BemExtra[] }>("inventario-itens-all");
      return { itens: result.itens || [], bensExtras: result.bensExtras || [] };
    },
  });
};

export const useCreateInventario = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      igreja_id: number;
      igreja_nome: string;
      responsavel: string;
      tipo_procedimento: TipoProcedimento;
      data_inventario?: string;
    }) => {
      const result = await callSecureApi<{ inventario: InventarioRecord; accessToken: string }>("inventario-create", {
        ...input,
        responsavel: input.responsavel.trim(),
        data_inventario: input.data_inventario || new Date().toISOString().slice(0, 10),
      });
      setInventoryAccessToken(result.inventario.id, result.accessToken);
      return result.inventario;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["inventarios"] }),
  });
};

export const useUpdateInventario = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      igreja_id: number;
      igreja_nome: string;
      responsavel: string;
      data_inventario: string;
      status?: "em_andamento" | "concluido";
    }) => {
      const result = await callSecureApi<{ inventario: InventarioRecord }>("inventario-update", input, input.id);
      return result.inventario;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["inventarios"] });
      qc.invalidateQueries({ queryKey: ["inventario_detalhe", vars.id] });
    },
  });
};

export const useDeleteInventario = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (inventarioId: string) => {
      await callSecureApi("inventario-delete", { id: inventarioId }, inventarioId);
      removeInventoryAccessToken(inventarioId);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventarios"] });
      qc.invalidateQueries({ queryKey: ["inventario_detalhe"] });
      qc.invalidateQueries({ queryKey: ["inventario_itens_all"] });
    },
  });
};

export const useSaveExtractedItems = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      inventarioId: string;
      responsavel: string;
      pdfUrl: string | null;
      pdfNome: string | null;
      itens: ExtractedInventoryItem[];
    }) => {
      const seenCodes = new Set<string>();
      const rows = input.itens.map((item) => {
        let code = item.codigo_patrimonial?.trim() || null;
        if (code) {
          const norm = code.toLowerCase();
          if (seenCodes.has(norm)) code = null;
          else seenCodes.add(norm);
        }
        const categoria = item.categoria?.trim() || "Geral";
        const descricao = item.descricao.trim();
        const localizacao = item.localizacao?.trim() || null;
        return {
          codigo_patrimonial: code,
          descricao,
          categoria,
          localizacao,
          grupo_chave: normalizarChaveGrupo(descricao, categoria, localizacao),
          quantidade_esperada: Math.max(1, Math.round(Number(item.quantidade) || 1)),
        };
      });
      await callSecureApi("inventario-save-items", {
        inventarioId: input.inventarioId,
        responsavel: input.responsavel,
        pdfUrl: input.pdfUrl,
        pdfNome: input.pdfNome,
        itens: input.itens,
        rows,
      }, input.inventarioId);
    },
    onSuccess: async (_d, vars) => {
      // Aguarda os bens salvos antes de abrir a conferência, evitando a lista vazia
      // temporária observada em conexões móveis mais lentas.
      await qc.invalidateQueries({ queryKey: ["inventario_detalhe", vars.inventarioId] });
      qc.invalidateQueries({ queryKey: ["inventarios"] });
      qc.invalidateQueries({ queryKey: ["inventario_itens_all"] });
    },
  });
};

export async function syncResumoInventario(inventarioId: string): Promise<void> {
  await callSecureApi("inventario-sync-resumo", { inventarioId }, inventarioId);
}

type DetalheCache = {
  inventario: InventarioRecord;
  itens: InventarioItem[];
  bensExtras: BemExtra[];
};

function syncResumoFromCacheInBackground(qc: ReturnType<typeof useQueryClient>, inventarioId: string): void {
  void callSecureApi("inventario-sync-resumo", { inventarioId }, inventarioId)
    .then(() => qc.invalidateQueries({ queryKey: ["inventarios"] }))
    .catch(() => {});
}

type ItemUpdateInput = {
  itemId: string;
  inventarioId: string;
  status_conferencia: StatusConferencia;
  status_etiqueta: StatusEtiqueta;
  quantidade_encontrada: number | null;
  metodo_conferencia: MetodoConferencia;
  observacoes?: string | null;
};

export const useUpdateInventarioItem = () => {
  const qc = useQueryClient();
  return useMutation({
    onMutate: async (input: ItemUpdateInput) => {
      const key = ["inventario_detalhe", input.inventarioId];
      const previous = qc.getQueryData<DetalheCache>(key);
      const now = new Date().toISOString();
      if (previous) {
        qc.setQueryData<DetalheCache>(key, {
          ...previous,
          itens: previous.itens.map((it) => it.id === input.itemId ? {
            ...it,
            status_conferencia: input.status_conferencia,
            status_etiqueta: input.status_etiqueta,
            quantidade_encontrada: input.quantidade_encontrada,
            metodo_conferencia: input.metodo_conferencia,
            observacoes: input.observacoes ?? it.observacoes,
            conferido_em: now,
          } : it),
        });
      }
      return { previous, key };
    },
    mutationFn: async (input: ItemUpdateInput) => {
      await callSecureApi("item-update", input, input.inventarioId);
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(ctx.key, ctx.previous);
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["inventarios"] });
      qc.invalidateQueries({ queryKey: ["inventario_itens_all"] });
    },
  });
};

function calcularDistribuicaoGrupo(
  itens: InventarioItem[],
  quantidadeEncontradaTotal: number,
): Array<{ id: string; quantidade_encontrada: number; status_conferencia: StatusConferencia }> {
  let restante = Math.max(0, Math.round(quantidadeEncontradaTotal));
  return itens.map((item, i) => {
    const esperado = item.quantidade_esperada || 1;
    const isLast = i === itens.length - 1;
    const alocado = isLast ? restante : Math.min(esperado, restante);
    restante = Math.max(0, restante - alocado);
    const status: StatusConferencia = alocado === 0 ? "nao_encontrado" : alocado === esperado ? "encontrado" : "divergencia";
    return { id: item.id, quantidade_encontrada: alocado, status_conferencia: status };
  });
}

type GrupoUpdateInput = {
  inventarioId: string;
  itens: InventarioItem[];
  quantidadeEncontradaTotal: number;
  statusEtiqueta?: StatusEtiqueta;
};

export const useUpdateGrupoQuantidade = () => {
  const qc = useQueryClient();
  return useMutation({
    onMutate: async (input: GrupoUpdateInput) => {
      const key = ["inventario_detalhe", input.inventarioId];
      const previous = qc.getQueryData<DetalheCache>(key);
      const now = new Date().toISOString();
      const dist = calcularDistribuicaoGrupo(input.itens, input.quantidadeEncontradaTotal);
      const byId = new Map(dist.map((d) => [d.id, d]));
      if (previous) {
        qc.setQueryData<DetalheCache>(key, {
          ...previous,
          itens: previous.itens.map((it) => {
            const patch = byId.get(it.id);
            if (!patch) return it;
            return {
              ...it,
              quantidade_encontrada: patch.quantidade_encontrada,
              status_conferencia: patch.status_conferencia,
              status_etiqueta: input.statusEtiqueta ?? it.status_etiqueta,
              metodo_conferencia: "quantidade" as const,
              conferido_em: now,
            };
          }),
        });
      }
      return { previous, key };
    },
    mutationFn: async (input: GrupoUpdateInput) => {
      const updates = calcularDistribuicaoGrupo(input.itens, input.quantidadeEncontradaTotal);
      await callSecureApi("grupo-update", {
        inventarioId: input.inventarioId,
        updates,
        statusEtiqueta: input.statusEtiqueta,
      }, input.inventarioId);
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(ctx.key, ctx.previous);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventarios"] });
      qc.invalidateQueries({ queryKey: ["inventario_itens_all"] });
    },
  });
};

export const useAddBemExtra = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      inventarioId: string;
      descricao: string;
      quantidade: number;
      codigo_patrimonial?: string;
      localizacao?: string;
      observacoes?: string;
      autor?: string;
    }) => {
      await callSecureApi("extra-add", input, input.inventarioId);
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["inventario_detalhe", vars.inventarioId] });
      qc.invalidateQueries({ queryKey: ["inventarios"] });
      qc.invalidateQueries({ queryKey: ["inventario_itens_all"] });
    },
  });
};

export const useRemoveBemExtra = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; inventarioId: string }) => {
      await callSecureApi("extra-remove", input, input.inventarioId);
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["inventario_detalhe", vars.inventarioId] });
      qc.invalidateQueries({ queryKey: ["inventarios"] });
      qc.invalidateQueries({ queryKey: ["inventario_itens_all"] });
    },
  });
};

export const useConcluirInventario = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      inventario: InventarioRecord;
      relatorioBlob: Blob;
      arquivarEmDocumentos: boolean;
    }) => {
      const fileName = `inventario-${input.inventario.igreja_nome.replace(/[^a-zA-Z0-9]+/g, "_")}-${input.inventario.data_inventario}.pdf`;
      const relatorioUrl = await uploadInventoryPdf(input.relatorioBlob, "relatorios", fileName);
      return callSecureApi<{ relatorioUrl: string; arquivado: boolean }>("inventario-concluir", {
        inventarioId: input.inventario.id,
        relatorioUrl,
        arquivarEmDocumentos: input.arquivarEmDocumentos,
        fileName,
        protocolo: gerarProtocolo(),
      }, input.inventario.id);
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["inventario_detalhe", vars.inventario.id] });
      qc.invalidateQueries({ queryKey: ["inventarios"] });
      qc.invalidateQueries({ queryKey: ["envios"] });
    },
  });
};
