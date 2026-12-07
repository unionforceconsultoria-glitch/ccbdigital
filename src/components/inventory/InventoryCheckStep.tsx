import React, { useMemo, useState } from "react";
import {
  ScanBarcode,
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ArrowRight,
  Camera,
  Minus,
  Plus,
  Save,
  MapPin,
  Check,
  ChevronDown,
  ChevronUp,
  Tag,
} from "lucide-react";
import {
  type GrupoInventario,
  type InventarioItem,
  type InventarioRecord,
  type StatusEtiqueta,
  ETIQUETA_LABELS,
  agruparItensParaConferencia,
  encontrarItemPorCodigo,
  somenteAlfanumerico,
  filtrarBensMoveisInventario,
} from "@/lib/inventoryUtils";
import { useUpdateGrupoQuantidade, useUpdateInventarioItem } from "@/lib/inventoryStorage";
import { playConfirmSound } from "@/lib/inventorySounds";
import BarcodeScannerModal from "./BarcodeScannerModal";

interface InventoryCheckStepProps {
  inventario: InventarioRecord;
  itens: InventarioItem[];
  onAdvance: () => void;
  onBackToImport: () => void;
}

const ETIQUETA_OPTIONS: StatusEtiqueta[] = [
  "presente_legivel",
  "ausente",
  "danificada",
  "ilegivel",
  "necessita_substituicao",
];

const InventoryCheckStep: React.FC<InventoryCheckStepProps> = ({
  inventario,
  itens,
  onAdvance,
  onBackToImport,
}) => {
  const [showCamera, setShowCamera] = useState(false);
  const [scanCodeInput, setScanCodeInput] = useState("");
  const [scanFeedback, setScanFeedback] = useState<{
    type: "confirmed" | "duplicate" | "not_found";
    code: string;
    item?: InventarioItem;
  } | null>(null);

  const [busca, setBusca] = useState("");
  const [depFiltro, setDepFiltro] = useState("TODAS");
  const [statusFiltro, setStatusFiltro] = useState<"todos" | "pendentes" | "conferidos">("todos");
  const [expandedGroupKey, setExpandedGroupKey] = useState<string | null>(null);

  const updateItem = useUpdateInventarioItem();
  const updateGrupo = useUpdateGrupoQuantidade();

  const itensMoveis = useMemo(() => filtrarBensMoveisInventario(itens), [itens]);
  const grupos = useMemo(() => agruparItensParaConferencia(itensMoveis), [itensMoveis]);
  const conferidos = itensMoveis.filter((i) => i.status_conferencia !== "pendente").length;
  const progresso = itensMoveis.length > 0 ? Math.round((conferidos / itensMoveis.length) * 100) : 0;

  const dependencias = useMemo(() => {
    const deps = new Set<string>();
    for (const g of grupos) {
      deps.add(g.dependencias || "Sem dependência");
    }
    return Array.from(deps).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [grupos]);

  const gruposFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const qAlnum = somenteAlfanumerico(q);

    return grupos.filter((g) => {
      const depLabel = g.dependencias || "Sem dependência";
      if (depFiltro !== "TODAS" && depLabel !== depFiltro) return false;

      if (statusFiltro === "pendentes" && g.todos_conferidos) return false;
      if (statusFiltro === "conferidos" && !g.todos_conferidos) return false;

      if (q) {
        const matchDesc = g.descricao.toLowerCase().includes(q);
        const matchDep = depLabel.toLowerCase().includes(q);
        const matchCode = g.itens.some(
          (i) =>
            (i.codigo_patrimonial || "").toLowerCase().includes(q) ||
            (qAlnum.length > 0 && somenteAlfanumerico(i.codigo_patrimonial || "").includes(qAlnum)),
        );
        if (!matchDesc && !matchDep && !matchCode) return false;
      }

      return true;
    });
  }, [grupos, depFiltro, statusFiltro, busca]);

  // Escaneia etiqueta estritamente contra os itens do anexo importado neste inventário
  const localizarEConferirCodigo = (rawCode: string) => {
    const codigoCompleto = rawCode.trim();
    if (!codigoCompleto) return;

    const match = encontrarItemPorCodigo(itensMoveis, codigoCompleto);
    if (!match) {
      setScanCodeInput(codigoCompleto);
      setScanFeedback({ type: "not_found", code: codigoCompleto });
      return;
    }

    if (match.status_conferencia === "encontrado") {
      setScanFeedback({ type: "duplicate", code: codigoCompleto, item: match });
      setScanCodeInput("");
      return;
    }

    playConfirmSound();
    const updatedItem: InventarioItem = {
      ...match,
      status_conferencia: "encontrado",
      status_etiqueta: "presente_legivel",
    };
    setScanFeedback({ type: "confirmed", code: codigoCompleto, item: updatedItem });
    setScanCodeInput("");

    updateItem.mutate({
      itemId: match.id,
      inventarioId: inventario.id,
      status_conferencia: "encontrado",
      status_etiqueta: "presente_legivel",
      quantidade_encontrada: match.quantidade_esperada || 1,
      metodo_conferencia: "etiqueta",
      observacoes: match.observacoes,
    });
  };

  const handleBarcodeRead = (rawCode: string) => {
    setShowCamera(false);
    localizarEConferirCodigo(rawCode);
  };

  const handleCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    localizarEConferirCodigo(scanCodeInput);
  };

  const toggleGrupo = (g: GrupoInventario) => {
    playConfirmSound();
    const novaQtd = g.todos_conferidos && g.diferenca === 0 ? 0 : g.quantidade_esperada;
    updateGrupo.mutate({
      inventarioId: inventario.id,
      itens: g.itens,
      quantidadeEncontradaTotal: novaQtd,
    });
  };

  const ajustarQuantidadeGrupo = (g: GrupoInventario, novaQtd: number) => {
    playConfirmSound();
    updateGrupo.mutate({
      inventarioId: inventario.id,
      itens: g.itens,
      quantidadeEncontradaTotal: Math.max(0, novaQtd),
    });
  };

  const salvarItemIndividual = (
    item: InventarioItem,
    status: "encontrado" | "nao_encontrado",
    etiqueta: StatusEtiqueta,
  ) => {
    playConfirmSound();
    updateItem.mutate({
      itemId: item.id,
      inventarioId: inventario.id,
      status_conferencia: status,
      status_etiqueta: status === "encontrado" ? etiqueta : item.status_etiqueta,
      quantidade_encontrada: status === "encontrado" ? item.quantidade_esperada || 1 : 0,
      metodo_conferencia: "manual",
      observacoes: item.observacoes,
    });
  };

  return (
    <div className="space-y-4">
      {showCamera && (
        <BarcodeScannerModal
          onScan={handleBarcodeRead}
          onClose={() => setShowCamera(false)}
        />
      )}

      {/* Progresso */}
      <div className="bg-card rounded-2xl card-shadow p-4 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-primary">Conferência do Inventário</span>
          <span className="text-muted-foreground font-semibold tabular-nums">
            {conferidos} / {itensMoveis.length} ({progresso}%)
          </span>
        </div>
        <div className="w-full h-2.5 bg-secondary rounded-full overflow-hidden">
          <div
            className="h-full bg-success transition-all duration-300 rounded-full"
            style={{ width: `${progresso}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <Save className="w-3.5 h-3.5 text-success" />
            Salvo automaticamente
          </span>
          <button type="button" onClick={onBackToImport} className="underline hover:text-foreground">
            Trocar / editar anexo
          </button>
        </div>
      </div>

      {/* Leitura rápida de etiqueta (sempre ligada ao anexo enviado) */}
      <div className="bg-card rounded-2xl card-shadow p-4 space-y-3">
        <button
          type="button"
          onClick={() => setShowCamera(true)}
          className="w-full touch-target bg-primary text-primary-foreground font-bold rounded-xl text-sm flex items-center justify-center gap-2 hover:brightness-110 transition-all"
        >
          <Camera className="w-5 h-5" />
          ESCANEAR ETIQUETA (CÂMERA)
        </button>

        <form onSubmit={handleCodeSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <ScanBarcode className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={scanCodeInput}
              onChange={(e) => setScanCodeInput(e.target.value)}
              placeholder="Ou digite / bipe o código da etiqueta..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-secondary border border-border text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
          <button
            type="submit"
            disabled={!scanCodeInput.trim()}
            className="px-4 py-2.5 rounded-xl bg-foreground text-background font-bold text-xs disabled:opacity-50"
          >
            Ticar
          </button>
        </form>

        {scanFeedback && (
          <div className="rounded-xl p-3 border border-border bg-secondary/50 space-y-2 text-xs">
            {scanFeedback.type === "not_found" && (
              <div className="flex items-start gap-2 text-destructive">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Etiqueta "{scanFeedback.code}" não encontrada no anexo enviado</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    O escaneamento confere apenas os bens presentes no PDF anexado para este inventário.
                  </p>
                </div>
              </div>
            )}

            {(scanFeedback.type === "confirmed" || scanFeedback.type === "duplicate") &&
              scanFeedback.item && (
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 text-success">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">
                          {scanFeedback.type === "duplicate"
                            ? "Patrimônio já estava conferido"
                            : "Patrimônio conferido ✓"}
                        </p>
                        <p className="text-foreground font-semibold mt-0.5">
                          {scanFeedback.item.codigo_patrimonial} — {scanFeedback.item.descricao}
                        </p>
                        {scanFeedback.item.localizacao && (
                          <p className="text-[11px] text-muted-foreground">
                            Dependência: {scanFeedback.item.localizacao}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Tag className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                    <select
                      value={scanFeedback.item.status_etiqueta}
                      onChange={(e) => {
                        const nextEtq = e.target.value as StatusEtiqueta;
                        const item = scanFeedback.item!;
                        setScanFeedback({
                          ...scanFeedback,
                          item: { ...item, status_etiqueta: nextEtq },
                        });
                        salvarItemIndividual(item, "encontrado", nextEtq);
                      }}
                      className="flex-1 h-9 px-2.5 rounded-lg bg-card border border-border text-xs"
                      aria-label="Situação da etiqueta lida"
                    >
                      {ETIQUETA_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          Etiqueta: {ETIQUETA_LABELS[opt]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
          </div>
        )}
      </div>

      {/* Filtros simples */}
      <div className="bg-card rounded-2xl card-shadow p-3.5 space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar bem, dependência ou código..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-secondary border border-border text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(["todos", "pendentes", "conferidos"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFiltro(st)}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                statusFiltro === st
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-muted-foreground hover:text-foreground"
              }`}
            >
              {st === "todos"
                ? `Todos (${grupos.length})`
                : st === "pendentes"
                  ? "Faltam"
                  : "Conferidos"}
            </button>
          ))}
        </div>

        {dependencias.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setDepFiltro("TODAS")}
              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                depFiltro === "TODAS"
                  ? "bg-primary/15 border-primary text-primary"
                  : "bg-secondary border-border text-muted-foreground"
              }`}
            >
              Todas dependências
            </button>
            {dependencias.map((dep) => (
              <button
                key={dep}
                type="button"
                onClick={() => setDepFiltro(dep)}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                  depFiltro === dep
                    ? "bg-primary/15 border-primary text-primary"
                    : "bg-secondary border-border text-muted-foreground"
                }`}
              >
                {dep}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Checklist simplificada: sempre mostra Dependência e Quantidade quando > 1 */}
      <div className="space-y-2.5">
        {gruposFiltrados.length === 0 ? (
          <div className="bg-card rounded-2xl card-shadow p-6 text-center text-xs text-muted-foreground">
            Nenhum bem encontrado com esse filtro.
          </div>
        ) : (
          gruposFiltrados.map((g) => {
            const isCheckedOk = g.todos_conferidos && g.diferenca === 0;
            const hasAnyChecked = g.conferidos_count > 0 && g.quantidade_encontrada > 0;
            const isExpanded = expandedGroupKey === g.grupo_chave;
            const currentQtd =
              g.conferidos_count > 0 ? g.quantidade_encontrada : 0;

            return (
              <div
                key={g.grupo_chave}
                className={`bg-card rounded-2xl card-shadow p-3.5 border transition-colors ${
                  isCheckedOk
                    ? "border-success/50 bg-success/5"
                    : hasAnyChecked
                      ? "border-warning/50"
                      : "border-transparent"
                }`}
              >
                <div className="flex items-start gap-3">
                  {/* Checkbox simples para ticar */}
                  <button
                    type="button"
                    onClick={() => toggleGrupo(g)}
                    className={`mt-0.5 w-7 h-7 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors ${
                      isCheckedOk
                        ? "bg-success border-success text-success-foreground"
                        : hasAnyChecked
                          ? "bg-warning border-warning text-foreground"
                          : "border-muted-foreground/40 bg-secondary"
                    }`}
                    aria-label={`Ticar ${g.descricao}`}
                    title={isCheckedOk ? "Desmarcar item" : "Marcar como conferido"}
                  >
                    {isCheckedOk ? (
                      <Check className="w-4 h-4 stroke-[3]" />
                    ) : hasAnyChecked ? (
                      <span className="text-[11px] font-bold tabular-nums">{currentQtd}</span>
                    ) : null}
                  </button>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <p className="font-bold text-sm text-foreground leading-snug break-words">
                      {g.descricao}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {/* Dependência sempre exibida */}
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-secondary text-foreground text-[11px] font-semibold">
                        <MapPin className="w-3 h-3 text-primary shrink-0" />
                        {g.dependencias || "Sem dependência"}
                      </span>

                      {/* Quantidade sempre exibida quando > 1 */}
                      {g.quantidade_esperada > 1 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary/10 text-primary text-[11px] font-bold tabular-nums">
                          Qtd: {g.quantidade_esperada}
                          {g.conferidos_count > 0 && ` · Conferidos: ${currentQtd}/${g.quantidade_esperada}`}
                        </span>
                      ) : (
                        g.itens[0]?.codigo_patrimonial && (
                          <span className="text-[11px] text-muted-foreground font-mono">
                            {g.itens[0].codigo_patrimonial}
                          </span>
                        )
                      )}
                    </div>
                  </div>

                  {/* Ajuste rápido de quantidade quando houver mais de 1 bem */}
                  {g.quantidade_esperada > 1 && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => ajustarQuantidadeGrupo(g, currentQtd - 1)}
                        disabled={currentQtd <= 0}
                        className="w-8 h-8 rounded-lg bg-secondary border border-border flex items-center justify-center disabled:opacity-40"
                        aria-label="Diminuir quantidade"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => ajustarQuantidadeGrupo(g, currentQtd + 1)}
                        className="w-8 h-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center"
                        aria-label="Aumentar quantidade"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Opção secundária para detalhar códigos ou status da etiqueta */}
                <div className="mt-2 pl-10">
                  <button
                    type="button"
                    onClick={() => setExpandedGroupKey(isExpanded ? null : g.grupo_chave)}
                    className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-1"
                  >
                    {isExpanded ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5" />
                        Ocultar detalhes ({g.itens.length})
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5" />
                        {g.itens.length > 1
                          ? `Ver códigos / etiquetas (${g.itens.length})`
                          : "Situação da etiqueta / Não encontrado"}
                      </>
                    )}
                  </button>

                  {isExpanded && (
                    <div className="mt-2 space-y-2">
                      {g.itens.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-xl bg-secondary/60 border border-border p-2.5 space-y-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-foreground">
                              {item.codigo_patrimonial || "Sem código"}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                item.status_conferencia === "encontrado"
                                  ? "bg-success/15 text-success"
                                  : item.status_conferencia === "nao_encontrado"
                                    ? "bg-destructive/15 text-destructive"
                                    : "bg-card text-muted-foreground"
                              }`}
                            >
                              {item.status_conferencia === "encontrado"
                                ? "Encontrado"
                                : item.status_conferencia === "nao_encontrado"
                                  ? "Não encontrado"
                                  : "Pendente"}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <select
                              value={item.status_etiqueta}
                              onChange={(e) =>
                                salvarItemIndividual(
                                  item,
                                  "encontrado",
                                  e.target.value as StatusEtiqueta,
                                )
                              }
                              className="flex-1 h-8 px-2 rounded-lg bg-card border border-border text-[11px]"
                              aria-label="Situação da etiqueta"
                            >
                              {ETIQUETA_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  Etiqueta: {ETIQUETA_LABELS[opt]}
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              onClick={() => salvarItemIndividual(item, "encontrado", item.status_etiqueta)}
                              className="h-8 px-2.5 rounded-lg bg-success/15 text-success font-bold text-[11px] flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              OK
                            </button>
                            <button
                              type="button"
                              onClick={() => salvarItemIndividual(item, "nao_encontrado", item.status_etiqueta)}
                              className="h-8 px-2.5 rounded-lg bg-destructive/15 text-destructive font-bold text-[11px] flex items-center gap-1"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Falta
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <button
        type="button"
        onClick={onAdvance}
        className="w-full touch-target bg-foreground text-background font-bold rounded-xl text-sm flex items-center justify-center gap-2 hover:brightness-110 transition-all"
      >
        AVANÇAR PARA BENS EXTRAS E FINALIZAÇÃO
        <ArrowRight className="w-5 h-5" />
      </button>
    </div>
  );
};

export default InventoryCheckStep;
