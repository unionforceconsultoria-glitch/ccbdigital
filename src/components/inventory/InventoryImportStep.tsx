import React, { useRef, useState } from "react";
import { FileUp, Loader2, CheckCircle2, AlertCircle, Layers, ArrowRight } from "lucide-react";
import {
  type ExtractedInventoryItem,
  type InventarioRecord,
  normalizarChaveGrupo,
  obterDescricaoGrupo,
  formatarDependenciasGrupo,
  filtrarBensMoveisInventario,
} from "@/lib/inventoryUtils";
import { uploadInventoryPdf, extrairItensDoPdf, useSaveExtractedItems } from "@/lib/inventoryStorage";
import { extrairItensDoPdfLocal } from "@/lib/inventoryPdfParser";
import { criarPayloadOcrPdf } from "@/lib/inventoryOcr";

interface InventoryImportStepProps {
  inventario: InventarioRecord;
  initialItems?: ExtractedInventoryItem[];
  onDone: () => void;
}

const InventoryImportStep: React.FC<InventoryImportStepProps> = ({ inventario, initialItems = [], onDone }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [itens, setItens] = useState<ExtractedInventoryItem[]>(initialItems);
  const [pdfUrl, setPdfUrl] = useState<string | null>(inventario.pdf_original_url);
  const [pdfNome, setPdfNome] = useState<string | null>(inventario.pdf_original_nome);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");
  const [obsDoc, setObsDoc] = useState<string | null>(null);
  const saveItems = useSaveExtractedItems();

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      inputEl.value = "";
      setError("Selecione um arquivo em formato PDF.");
      return;
    }

    setError("");
    setObsDoc(null);
    setLoadingPdf(true);
    try {
      setStatusMsg("Lendo PDF...");
      setPdfNome(file.name);

      // Lê os bytes ANTES de limpar inputEl.value (no Android Chrome, limpar antes invalida o handle content://)
      let buffer = await file.arrayBuffer();
      if (!buffer || buffer.byteLength === 0) {
        buffer = await new Response(file).arrayBuffer();
      }
      if (!buffer || buffer.byteLength === 0) {
        throw new Error("Não foi possível ler os bytes do arquivo PDF selecionado. Tente salvá-lo em 'Downloads' e selecionar novamente.");
      }

      const pdfBlob = new Blob([buffer], { type: "application/pdf" });
      const uploadPromise = uploadInventoryPdf(pdfBlob, "originais", file.name, inventario.id);
      const localResult = await extrairItensDoPdfLocal(buffer);

      if (localResult.itens.length > 0) {
        setItens(localResult.itens);
        setObsDoc(localResult.observacoes_documento);
        const url = await uploadPromise;
        setPdfUrl(url);
      } else {
        setStatusMsg("Aplicando OCR no PDF digitalizado...");
        const url = await uploadPromise;
        setPdfUrl(url);

        // O pdf.js pode desconectar o buffer original; o Blob mantém uma cópia
        // íntegra para a leitura alternativa por OCR em Android e iPhone.
        const payload = await criarPayloadOcrPdf(pdfBlob, file.name, url);

        try {
          const result = await extrairItensDoPdf(payload);
          const moveis = filtrarBensMoveisInventario(result.itens);
          setItens(moveis);
          setObsDoc(result.observacoes_documento);
          if (moveis.length === 0) {
            setError("Nenhum bem móvel foi identificado automaticamente no PDF. Confira o arquivo e tente importar novamente.");
          }
        } catch (ocrErr) {
          const msg = ocrErr instanceof Error ? ocrErr.message : "Não foi possível ler este PDF automaticamente.";
          setError(`${msg} Confira o arquivo e tente importar outro PDF.`);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao processar o PDF.");
    } finally {
      inputEl.value = "";
      setLoadingPdf(false);
      setStatusMsg("");
    }
  };

  const handleConfirm = async () => {
    const validos = itens.filter((i) => i.descricao.trim().length > 0);
    if (validos.length === 0) {
      setError("Importe um PDF válido com os bens patrimoniais antes de iniciar a conferência.");
      return;
    }
    setError("");
    try {
      await saveItems.mutateAsync({
        inventarioId: inventario.id,
        responsavel: inventario.responsavel,
        pdfUrl,
        pdfNome,
        itens: validos,
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar os itens do inventário.");
    }
  };

  // Prévia de agrupamento automático
  const gruposPreview = React.useMemo(() => {
    const map = new Map<string, { descricao: string; categoria: string; total: number; itens: ExtractedInventoryItem[] }>();
    for (const item of itens) {
      if (!item.descricao.trim()) continue;
      const key = normalizarChaveGrupo(item.descricao, item.categoria, item.localizacao);
      const existing = map.get(key);
      const qty = Math.max(1, Number(item.quantidade) || 1);
      if (existing) {
        existing.total += qty;
        existing.itens.push(item);
      } else {
        map.set(key, {
          descricao: obterDescricaoGrupo(item.descricao),
          categoria: item.categoria || "Geral",
          total: qty,
          itens: [item],
        });
      }
    }
    return Array.from(map.values())
      .map((g) => ({
        descricao: g.descricao,
        categoria: g.categoria,
        total: g.total,
        dependencias: formatarDependenciasGrupo(g.itens),
      }))
      .sort((a, b) => b.total - a.total);
  }, [itens]);

  return (
    <div className="space-y-4">
      {/* Importação do PDF */}
      <div className="bg-card rounded-2xl card-shadow p-5 space-y-3">
        <h3 className="text-base font-bold text-primary">1. Importar PDF do Inventário Original</h3>
        <p className="text-xs text-muted-foreground">
          Envie o PDF do inventário patrimonial da igreja ({inventario.igreja_nome}). O sistema extrai os códigos, descrições, categorias e agrupa bens repetidos automaticamente.
        </p>

        <input ref={fileRef} type="file" accept="application/pdf,.pdf" onChange={handlePdfUpload} className="hidden" />

        <button
          type="button"
          disabled={loadingPdf}
          onClick={() => fileRef.current?.click()}
          className="w-full touch-target bg-primary text-primary-foreground font-bold rounded-xl text-sm flex items-center justify-center gap-2 hover:brightness-110 transition-all disabled:opacity-60"
        >
          {loadingPdf ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              {statusMsg || "Processando PDF..."}
            </>
          ) : (
            <>
              <FileUp className="w-5 h-5" />
              {pdfNome ? "IMPORTAR OUTRO PDF" : "SELECIONAR PDF DO INVENTÁRIO"}
            </>
          )}
        </button>

        {pdfNome && !loadingPdf && (
          <div className="flex items-center gap-2 text-xs text-foreground bg-secondary px-3 py-2 rounded-xl">
            <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
            <span className="truncate font-medium">PDF carregado: {pdfNome}</span>
          </div>
        )}

        {obsDoc && (
          <p className="text-xs text-muted-foreground bg-secondary/70 px-3 py-2 rounded-xl">{obsDoc}</p>
        )}

        {error && (
          <div className="flex items-start gap-2 text-xs text-destructive bg-destructive/10 px-3 py-2.5 rounded-xl">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Agrupamento Automático e Iniciar Conferência */}
      {gruposPreview.length > 0 && (
        <div className="bg-card rounded-2xl card-shadow p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-primary flex items-center gap-2">
              <Layers className="w-4 h-4" />
              Agrupamento Automático ({gruposPreview.length} grupos)
            </h3>
            <span className="text-xs text-muted-foreground font-semibold tabular-nums">
              {itens.length} registros
            </span>
          </div>
          <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
            {gruposPreview.map((g, idx) => (
              <div key={idx} className="flex items-center justify-between bg-secondary/70 rounded-xl px-3 py-2 text-xs">
                <div className="min-w-0 pr-2">
                  <p className="font-semibold text-foreground truncate">{g.descricao}</p>
                  <p className="text-muted-foreground truncate">
                    {g.categoria}
                    {g.dependencias ? ` · Dep.: ${g.dependencias}` : ""}
                  </p>
                </div>
                <span className="font-bold text-primary shrink-0 tabular-nums">
                  Qtd: {g.total}
                </span>
              </div>
            ))}
          </div>

          <button
            type="button"
            disabled={saveItems.isPending || itens.length === 0}
            onClick={handleConfirm}
            className="w-full touch-target bg-primary text-primary-foreground font-bold rounded-xl text-sm flex items-center justify-center gap-2 hover:brightness-110 transition-all disabled:opacity-50"
          >
            {saveItems.isPending ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                SALVANDO ITENS...
              </>
            ) : (
              <>
                INICIAR CONFERÊNCIA ({itens.length} REGISTROS)
                <ArrowRight className="w-5 h-5" />
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};

export default InventoryImportStep;