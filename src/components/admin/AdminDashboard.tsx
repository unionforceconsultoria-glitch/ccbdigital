import React, { useMemo, useState } from "react";
import { useEnvios, getMesAnterior, useIgrejas } from "@/lib/storage";
import {
  useConselhoAssinaturasAdmin,
  groupAssinaturasByEnvio,
  TOTAL_CONSELHO_MEMBROS,
  isEnvioElegivelConselho,
} from "@/lib/conselhoStorage";
import { Church, ChevronDown, FileDown, FileSignature, ArrowRight, CheckCircle2, Clock } from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

const meses = [
  { value: "01", label: "Janeiro" },
  { value: "02", label: "Fevereiro" },
  { value: "03", label: "Março" },
  { value: "04", label: "Abril" },
  { value: "05", label: "Maio" },
  { value: "06", label: "Junho" },
  { value: "07", label: "Julho" },
  { value: "08", label: "Agosto" },
  { value: "09", label: "Setembro" },
  { value: "10", label: "Outubro" },
  { value: "11", label: "Novembro" },
  { value: "12", label: "Dezembro" },
];

const getYears = () => {
  const current = new Date().getFullYear();
  return [current - 1, current, current + 1];
};

const AdminDashboard: React.FC = () => {
  const { data: envios = [] } = useEnvios();
  const { data: igrejas = [] } = useIgrejas();
  const { data: assinaturas = [] } = useConselhoAssinaturasAdmin();
  const mesAtualDefault = getMesAnterior();
  const [mesSelecionado, setMesSelecionado] = useState(mesAtualDefault);

  const [anoStr, mesStr] = mesSelecionado.split("-");
  const mesLabel = meses.find((m) => m.value === mesStr)?.label || mesStr;

  const assinaturasMap = useMemo(() => groupAssinaturasByEnvio(assinaturas), [assinaturas]);

  const mesElegivelConselho = isEnvioElegivelConselho(mesSelecionado);

  const enviosConselhoMes = useMemo(
    () =>
      mesElegivelConselho
        ? envios.filter((e) => e.mes_referencia === mesSelecionado)
        : [],
    [envios, mesSelecionado, mesElegivelConselho],
  );

  const fluxoConselho = useMemo(() => {
    let pendentes = 0;
    let prontos = 0;
    const itens = enviosConselhoMes.map((e) => {
      const list = assinaturasMap.get(e.id) || [];
      const count = list.length;
      const pronto = count >= TOTAL_CONSELHO_MEMBROS;
      if (pronto) prontos++;
      else pendentes++;
      return { envio: e, count, pronto };
    });
    return {
      totalEnviados: enviosConselhoMes.length,
      pendentes,
      prontos,
      itens,
    };
  }, [enviosConselhoMes, assinaturasMap]);

  const igrejasQueEnviaram = new Set(
    envios.filter((e) => e.mes_referencia === mesSelecionado).map((e) => e.igreja_id)
  );

  const totalIgrejas = igrejas.length;
  const enviados = igrejasQueEnviaram.size;
  const pendentes = totalIgrejas - enviados;

  const gerarPDF = () => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();

    // Header band
    doc.setFillColor(30, 30, 30);
    doc.rect(0, 0, pageWidth, 28, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.setFont("helvetica", "bold");
    doc.text("Patrimônio CCB Digital", 14, 12);
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text("Relatório de Envio de Formulários", 14, 20);

    // Subtitle
    doc.setTextColor(40, 40, 40);
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text(`Mês de Referência: ${mesLabel} / ${anoStr}`, 14, 40);

    // Summary
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(80, 80, 80);
    doc.text(`Total de igrejas: ${totalIgrejas}`, 14, 48);
    doc.text(`Enviados: ${enviados}`, 70, 48);
    doc.text(`Pendentes: ${pendentes}`, 120, 48);

    const enviadasList = igrejas.filter((i) => igrejasQueEnviaram.has(i.id));
    const pendentesList = igrejas.filter((i) => !igrejasQueEnviaram.has(i.id));

    autoTable(doc, {
      startY: 56,
      head: [["#", "Igreja (Enviou)"]],
      body: enviadasList.map((i, idx) => [idx + 1, i.nome]),
      theme: "grid",
      headStyles: { fillColor: [34, 139, 87], textColor: 255, fontStyle: "bold" },
      styles: { fontSize: 9, cellPadding: 2.5 },
      alternateRowStyles: { fillColor: [245, 245, 245] },
    });

    const lastY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

    autoTable(doc, {
      startY: lastY + 8,
      head: [["#", "Igreja (Pendente)"]],
      body: pendentesList.map((i, idx) => [idx + 1, i.nome]),
      theme: "grid",
      headStyles: { fillColor: [180, 40, 40], textColor: 255, fontStyle: "bold" },
      styles: { fontSize: 9, cellPadding: 2.5 },
      alternateRowStyles: { fillColor: [245, 245, 245] },
    });

    // Footer with page numbers
    const pageCount = doc.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      const h = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(120, 120, 120);
      doc.text(
        `Gerado em ${new Date().toLocaleString("pt-BR")}`,
        14,
        h - 8
      );
      doc.text(`Página ${i} de ${pageCount}`, pageWidth - 14, h - 8, { align: "right" });
    }

    doc.save(`relatorio-envios-${mesSelecionado}.pdf`);
  };

  return (
    <div className="space-y-4">
      {/* Month selector */}
      <div className="bg-background rounded-2xl card-shadow p-4">
        <label className="text-xs font-semibold text-muted-foreground mb-2 block">Mês de Referência</label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <select
              value={mesStr}
              onChange={(e) => setMesSelecionado(`${anoStr}-${e.target.value}`)}
              className="w-full touch-target px-4 rounded-xl bg-secondary border-0 text-sm appearance-none cursor-pointer"
            >
              {meses.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          </div>
          <div className="relative w-28">
            <select
              value={anoStr}
              onChange={(e) => setMesSelecionado(`${e.target.value}-${mesStr}`)}
              className="w-full touch-target px-4 rounded-xl bg-secondary border-0 text-sm appearance-none cursor-pointer"
            >
              {getYears().map((y) => (
                <option key={y} value={String(y)}>{y}</option>
              ))}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          </div>
        </div>
      </div>

      {/* PDF Report Button */}
      <button
        onClick={gerarPDF}
        className="w-full touch-target bg-primary text-primary-foreground rounded-2xl card-shadow font-semibold flex items-center justify-center gap-2 hover:bg-primary/90 transition-colors py-3"
      >
        <FileDown className="w-5 h-5" />
        Gerar Relatório em PDF
      </button>

      {/* Counters */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-background rounded-2xl card-shadow p-4 text-center">
          <p className="text-3xl font-bold text-primary tabular-nums">{totalIgrejas}</p>
          <p className="text-xs font-semibold text-muted-foreground mt-1">Total</p>
        </div>
        <div className="bg-background rounded-2xl card-shadow p-4 text-center">
          <p className="text-3xl font-bold text-success tabular-nums">{enviados}</p>
          <p className="text-xs font-semibold text-muted-foreground mt-1">Enviados</p>
        </div>
        <div className="bg-background rounded-2xl card-shadow p-4 text-center">
          <p className="text-3xl font-bold text-destructive tabular-nums">{pendentes}</p>
          <p className="text-xs font-semibold text-muted-foreground mt-1">Pendentes</p>
        </div>
      </div>

      {/* Fluxo do Conselho Fiscal (Todos os Formulários desde 11/2026) */}
      <div className="bg-background rounded-2xl card-shadow p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-primary flex items-center gap-2 text-sm sm:text-base">
            <FileSignature className="w-5 h-5" />
            Conselho Fiscal — {mesLabel} / {anoStr}
          </h3>
        </div>

        <div className="grid grid-cols-3 gap-2 items-stretch">
          <div className="bg-secondary/70 rounded-xl p-3 text-center relative border border-border">
            <p className="text-2xl font-bold text-primary tabular-nums">{fluxoConselho.totalEnviados}</p>
            <p className="text-[11px] font-bold text-foreground mt-0.5">1. Enviados</p>
            <p className="text-[10px] text-muted-foreground">Todos os formulários</p>
            <ArrowRight className="hidden sm:block w-4 h-4 text-muted-foreground absolute -right-3 top-1/2 -translate-y-1/2 z-10 bg-background rounded-full" />
          </div>

          <div className="bg-amber-50 dark:bg-amber-950/30 rounded-xl p-3 text-center relative border border-amber-200 dark:border-amber-800">
            <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
              {fluxoConselho.pendentes}
            </p>
            <p className="text-[11px] font-bold text-foreground mt-0.5">2. Pendentes</p>
            <p className="text-[10px] text-muted-foreground">Aguardando 3 assin.</p>
            <ArrowRight className="hidden sm:block w-4 h-4 text-muted-foreground absolute -right-3 top-1/2 -translate-y-1/2 z-10 bg-background rounded-full" />
          </div>

          <div className="bg-green-50 dark:bg-green-950/30 rounded-xl p-3 text-center border border-green-200 dark:border-green-800">
            <p className="text-2xl font-bold text-green-600 dark:text-green-400 tabular-nums">
              {fluxoConselho.prontos}
            </p>
            <p className="text-[11px] font-bold text-foreground mt-0.5">3. Concluídos</p>
            <p className="text-[10px] text-muted-foreground">Prontos p/ impressão</p>
          </div>
        </div>

        {fluxoConselho.itens.length > 0 ? (
          <div className="space-y-1.5 pt-1 max-h-60 overflow-y-auto">
            {fluxoConselho.itens.map(({ envio, count, pronto }) => (
              <div
                key={envio.id}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-secondary/50 text-xs gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {pronto ? (
                    <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
                  ) : (
                    <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <span className="font-semibold text-foreground truncate block">{envio.igreja_nome}</span>
                    <span className="text-[10px] text-muted-foreground truncate block">
                      {envio.tipo_formulario} · <span className="font-mono">{envio.protocolo}</span>
                    </span>
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                    pronto
                      ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300"
                      : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                  }`}
                >
                  {pronto
                    ? `Pronto p/ impressão (${count}/${TOTAL_CONSELHO_MEMBROS})`
                    : `Pendente (${count}/${TOTAL_CONSELHO_MEMBROS})`}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground text-center py-2">
            {mesElegivelConselho
              ? `Nenhum formulário enviado em ${mesLabel}/${anoStr}.`
              : "Assinaturas do Conselho Fiscal liberadas para todos os formulários a partir de Novembro/2026."}
          </p>
        )}
      </div>

      {/* Church list */}
      <div className="bg-background rounded-2xl card-shadow p-4">
        <h3 className="font-bold text-primary mb-3 flex items-center gap-2">
          <Church className="w-5 h-5" />
          Status das Igrejas — {mesLabel} / {anoStr}
        </h3>
        <div className="space-y-1">
          {igrejas.map((igreja) => {
            const enviou = igrejasQueEnviaram.has(igreja.id);
            return (
              <div
                key={igreja.id}
                className="flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-secondary transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {enviou ? (
                    <span className="w-3 h-3 rounded-full bg-success animate-pulse-dot shrink-0" />
                  ) : (
                    <span className="w-3 h-3 rounded-full bg-destructive shrink-0" />
                  )}
                  <span className="text-sm font-medium truncate">{igreja.nome}</span>
                </div>
                <span className="text-xs text-muted-foreground shrink-0 ml-2">
                  {igreja.distribuicao}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default AdminDashboard;
