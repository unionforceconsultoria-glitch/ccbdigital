import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useIgrejas } from "@/lib/storage";
import { SignatureCanvas } from "@/components/SignatureCanvas";
import {
  generateForm148Pdf,
  ItemMovimentacao148,
  TipoMovimentacao,
  TIPOS_MOVIMENTACAO,
} from "@/lib/form148Pdf";

const MESES_EXTENSO: Record<string, string> = {
  "01": "Janeiro",
  "02": "Fevereiro",
  "03": "Março",
  "04": "Abril",
  "05": "Maio",
  "06": "Junho",
  "07": "Julho",
  "08": "Agosto",
  "09": "Setembro",
  "10": "Outubro",
  "11": "Novembro",
  "12": "Dezembro",
};

function formatarCompetencia(mesIso: string): string {
  const [ano, mes] = mesIso.split("-");
  const nome = MESES_EXTENSO[mes];
  return nome && ano ? `${nome} de ${ano}` : mesIso;
}

function formatarDataHoje(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

const createEmptyItem = (): ItemMovimentacao148 => ({
  tipo: "CP",
  quant: "1",
  descricao: "",
  documento: "",
  valor: "",
  dependencia: "",
});

const Form148Page: React.FC = () => {
  const navigate = useNavigate();
  const { data: igrejas = [] } = useIgrejas();

  const defaultDate = new Date();
  defaultDate.setMonth(defaultDate.getMonth() - 1);
  const defaultMesIso = `${defaultDate.getFullYear()}-${String(
    defaultDate.getMonth() + 1
  ).padStart(2, "0")}`;

  const [igrejaId, setIgrejaId] = useState("");
  const [administracaoSetor, setAdministracaoSetor] = useState("SJ Rio Preto");
  const [numeroCasaOracao, setNumeroCasaOracao] = useState("");
  const [nomeCasaOracao, setNomeCasaOracao] = useState("");
  const [mesReferencia, setMesReferencia] = useState(defaultMesIso);
  const [dataEmissao, setDataEmissao] = useState(formatarDataHoje);

  const [houveMovimentacao, setHouveMovimentacao] = useState(false);
  const [valorVenda, setValorVenda] = useState("");
  const [itens, setItens] = useState<ItemMovimentacao148[]>([createEmptyItem()]);
  const [observacoes, setObservacoes] = useState("");

  const [responsavelNome, setResponsavelNome] = useState("");
  const [responsavelAssinatura, setResponsavelAssinatura] = useState<string | null>(null);

  const [anciaoNome, setAnciaoNome] = useState("");
  const [anciaoAssinatura, setAnciaoAssinatura] = useState<string | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);

  const handleSelectIgreja = (idStr: string) => {
    setIgrejaId(idStr);
    const found = igrejas.find((i) => i.id === Number(idStr));
    if (found) {
      setNomeCasaOracao(found.nome);
    }
  };

  const updateItem = (index: number, patch: Partial<ItemMovimentacao148>) => {
    setItens((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  };

  const addItem = () => {
    if (itens.length >= 19) {
      toast.error("O Formulário 14.8 comporta até 19 linhas por página.");
      return;
    }
    setItens((prev) => [...prev, createEmptyItem()]);
  };

  const removeItem = (index: number) => {
    setItens((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev));
  };

  const validateAndBuildPdf = async () => {
    if (!nomeCasaOracao.trim()) {
      toast.error("Informe ou selecione o Nome da Casa de Oração.");
      return null;
    }
    if (!responsavelNome.trim()) {
      toast.error("Informe o nome do Responsável pelas informações.");
      return null;
    }

    if (houveMovimentacao) {
      const validItens = itens.filter((it) => it.descricao.trim());
      if (validItens.length === 0) {
        toast.error(
          "Informe a descrição de pelo menos um item movimentado ou selecione 'Não houve movimentação'."
        );
        return null;
      }
    }

    setIsGenerating(true);
    try {
      const validItens = houveMovimentacao
        ? itens.filter((it) => it.descricao.trim())
        : [];

      const { pdfBytes, file } = await generateForm148Pdf({
        dataEmissao,
        administracaoSetor,
        numeroCasaOracao,
        nomeCasaOracao,
        competencia: formatarCompetencia(mesReferencia),
        houveMovimentacao,
        valorVenda,
        itens: validItens,
        observacoes,
        anciaoNome,
        anciaoAssinaturaDataUrl: anciaoAssinatura,
        responsavelNome,
        responsavelAssinaturaDataUrl: responsavelAssinatura,
      });

      return { pdfBytes, file };
    } catch (err: any) {
      console.error(err);
      toast.error(err?.message || "Erro ao gerar o PDF do Formulário 14.8.");
      return null;
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadOnly = async () => {
    const result = await validateAndBuildPdf();
    if (!result) return;

    const url = URL.createObjectURL(result.file);
    const a = document.createElement("a");
    a.href = url;
    a.download = result.file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success("Formulário 14.8 gerado e baixado com sucesso!");
  };

  const handleUseAndSend = async () => {
    const result = await validateAndBuildPdf();
    if (!result) return;

    toast.success("Formulário 14.8 preenchido! Agora clique em ENVIAR DOCUMENTO.");
    navigate("/", {
      state: {
        prefilledForm148: {
          file: result.file,
          igrejaId,
          mesReferencia,
          tipoFormulario: "14.8 Movimento mensal de bens",
          nomeResponsavel: responsavelNome.trim(),
        },
      },
    });
  };

  const hasVenda = houveMovimentacao && itens.some((i) => i.tipo === "VD");

  return (
    <div className="min-h-screen bg-background pb-10">
      {/* Header */}
      <div className="bg-primary px-4 py-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="text-primary-foreground/85 hover:text-primary-foreground p-1.5 rounded-lg hover:bg-white/10 transition-colors"
          title="Voltar"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-primary-foreground font-bold text-base sm:text-lg tracking-tight">
            Formulário 14.8 Digital
          </h1>
          <p className="text-primary-foreground/75 text-xs sm:text-sm">
            Movimento Mensal de Bens · Preenchimento e Assinatura
          </p>
        </div>
      </div>

      <div className="max-w-[540px] mx-auto p-4 space-y-4">
        {/* Seção A: Localidade Emissora */}
        <div className="bg-card rounded-2xl card-shadow p-5 space-y-4">
          <h2 className="text-base font-bold text-primary flex items-center gap-2">
            <FileText className="w-5 h-5" />
            A · Localidade Emissora
          </h2>

          <div>
            <label className="block text-sm font-semibold text-foreground mb-1.5">
              Selecionar Casa de Oração (lista do sistema)
            </label>
            <select
              value={igrejaId}
              onChange={(e) => handleSelectIgreja(e.target.value)}
              className="w-full touch-target px-4 rounded-xl bg-secondary border border-border focus:border-primary focus:outline-none text-sm"
            >
              <option value="">Selecione a Casa de Oração</option>
              {igrejas.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.nome}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Nome da Casa de Oração *
              </label>
              <input
                type="text"
                value={nomeCasaOracao}
                onChange={(e) => setNomeCasaOracao(e.target.value)}
                placeholder="Ex.: Ipiguá"
                className="w-full px-3 py-2.5 rounded-xl bg-secondary border border-border focus:border-primary focus:outline-none text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Nº da Casa de Oração
              </label>
              <input
                type="text"
                value={numeroCasaOracao}
                onChange={(e) => setNumeroCasaOracao(e.target.value)}
                placeholder="Ex.: 220609"
                className="w-full px-3 py-2.5 rounded-xl bg-secondary border border-border focus:border-primary focus:outline-none text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Administração / Setor
              </label>
              <input
                type="text"
                value={administracaoSetor}
                onChange={(e) => setAdministracaoSetor(e.target.value)}
                placeholder="Ex.: SJ Rio Preto"
                className="w-full px-3 py-2.5 rounded-xl bg-secondary border border-border focus:border-primary focus:outline-none text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Competência (Mês/Ano)
              </label>
              <input
                type="month"
                value={mesReferencia}
                onChange={(e) => setMesReferencia(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-secondary border border-border focus:border-primary focus:outline-none text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-foreground mb-1">
                Data de Emissão
              </label>
              <input
                type="text"
                value={dataEmissao}
                onChange={(e) => setDataEmissao(e.target.value)}
                placeholder="DD/MM/AAAA"
                className="w-full px-3 py-2.5 rounded-xl bg-secondary border border-border focus:border-primary focus:outline-none text-sm"
              />
            </div>
          </div>
        </div>

        {/* Seção B & C: Movimentação de Bens */}
        <div className="bg-card rounded-2xl card-shadow p-5 space-y-4">
          <h2 className="text-base font-bold text-primary">
            B / C · Movimentação de Bens Móveis
          </h2>
          <p className="text-xs text-muted-foreground">
            Informe se houve entrada, saída ou venda de bens móveis na Casa de Oração neste mês.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setHouveMovimentacao(false)}
              className={`p-3.5 rounded-xl border text-left transition-all ${
                !houveMovimentacao
                  ? "border-primary bg-primary/10 ring-2 ring-primary/20"
                  : "border-border bg-secondary/40 hover:bg-secondary"
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm text-foreground">
                <CheckCircle2
                  className={`w-4 h-4 ${
                    !houveMovimentacao ? "text-primary" : "text-muted-foreground"
                  }`}
                />
                Não houve movimentação
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Preenche automaticamente “Não Houve Movimentação”.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setHouveMovimentacao(true)}
              className={`p-3.5 rounded-xl border text-left transition-all ${
                houveMovimentacao
                  ? "border-primary bg-primary/10 ring-2 ring-primary/20"
                  : "border-border bg-secondary/40 hover:bg-secondary"
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm text-foreground">
                <Plus
                  className={`w-4 h-4 ${
                    houveMovimentacao ? "text-primary" : "text-muted-foreground"
                  }`}
                />
                Houve movimentação
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Informar os itens movimentados no mês.
              </p>
            </button>
          </div>

          {houveMovimentacao && (
            <div className="space-y-3 pt-1">
              {itens.map((item, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-border bg-secondary/30 p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-primary">
                      Item #{idx + 1}
                    </span>
                    {itens.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        className="text-destructive text-xs flex items-center gap-1 hover:underline"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remover
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="block text-[11px] font-semibold mb-1">
                        Tipo de Movimentação
                      </label>
                      <select
                        value={item.tipo}
                        onChange={(e) =>
                          updateItem(idx, {
                            tipo: e.target.value as TipoMovimentacao,
                          })
                        }
                        className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs"
                      >
                        {TIPOS_MOVIMENTACAO.map((t) => (
                          <option key={t.codigo} value={t.codigo}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold mb-1">
                        Quant
                      </label>
                      <input
                        type="text"
                        value={item.quant}
                        onChange={(e) => updateItem(idx, { quant: e.target.value })}
                        placeholder="Ex.: 1"
                        className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold mb-1">
                      Descrição do bem (marca/modelo) *
                    </label>
                    <input
                      type="text"
                      value={item.descricao}
                      onChange={(e) => updateItem(idx, { descricao: e.target.value })}
                      placeholder="Ex.: Cadeira estofada azul / Microfone Shure"
                      className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold mb-1">
                        Documento
                      </label>
                      <input
                        type="text"
                        value={item.documento}
                        onChange={(e) => updateItem(idx, { documento: e.target.value })}
                        placeholder="NF / Termo"
                        className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold mb-1">
                        Valor (R$)
                      </label>
                      <input
                        type="text"
                        value={item.valor}
                        onChange={(e) => updateItem(idx, { valor: e.target.value })}
                        placeholder="0,00"
                        className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold mb-1">
                        Dependência
                      </label>
                      <input
                        type="text"
                        value={item.dependencia}
                        onChange={(e) =>
                          updateItem(idx, { dependencia: e.target.value })
                        }
                        placeholder="Salão / Copa"
                        className="w-full px-2.5 py-2 rounded-lg bg-background border border-border text-xs"
                      />
                    </div>
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={addItem}
                className="w-full py-2.5 rounded-xl border border-dashed border-primary/50 text-primary text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-primary/5 transition-colors"
              >
                <Plus className="w-4 h-4" />
                Adicionar outro item
              </button>

              {hasVenda && (
                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1">
                    Valor total da venda (R$)
                  </label>
                  <input
                    type="text"
                    value={valorVenda}
                    onChange={(e) => setValorVenda(e.target.value)}
                    placeholder="Ex.: 250,00"
                    className="w-full px-3 py-2 rounded-xl bg-secondary border border-border text-sm"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Seção D: Observações */}
        <div className="bg-card rounded-2xl card-shadow p-5 space-y-2">
          <label className="block text-base font-bold text-primary">
            D · Observações (opcional)
          </label>
          <textarea
            rows={3}
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
            placeholder="Observações adicionais, se houver..."
            className="w-full px-3 py-2.5 rounded-xl bg-secondary border border-border focus:border-primary focus:outline-none text-sm resize-none"
          />
        </div>

        {/* Assinaturas na tela */}
        <div className="bg-card rounded-2xl card-shadow p-5 space-y-4">
          <h2 className="text-base font-bold text-primary">
            Assinaturas (na tela ou via nome)
          </h2>

          {/* Responsável pelas informações */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-foreground">
              Responsável pelas informações (Nome completo) *
            </label>
            <input
              type="text"
              value={responsavelNome}
              onChange={(e) => setResponsavelNome(e.target.value)}
              placeholder="Nome do responsável"
              className="w-full px-3 py-2.5 rounded-xl bg-secondary border border-border focus:border-primary focus:outline-none text-sm"
            />
            <SignatureCanvas
              label="Assinatura — Responsável pelas informações"
              signerName={responsavelNome}
              value={responsavelAssinatura}
              onChange={setResponsavelAssinatura}
            />
          </div>

          {/* Ancião / Diácono */}
          <div className="space-y-2 pt-2 border-t border-border">
            <label className="block text-xs font-semibold text-foreground">
              Ancião / Diácono (opcional)
            </label>
            <input
              type="text"
              value={anciaoNome}
              onChange={(e) => setAnciaoNome(e.target.value)}
              placeholder="Nome do Ancião ou Diácono"
              className="w-full px-3 py-2.5 rounded-xl bg-secondary border border-border focus:border-primary focus:outline-none text-sm"
            />
            <SignatureCanvas
              label="Assinatura — Ancião / Diácono (opcional)"
              signerName={anciaoNome}
              value={anciaoAssinatura}
              onChange={setAnciaoAssinatura}
            />
          </div>
        </div>

        {/* Botões finais */}
        <div className="space-y-2.5">
          <motion.button
            type="button"
            whileTap={{ scale: 0.98 }}
            disabled={isGenerating}
            onClick={handleUseAndSend}
            className="w-full touch-target bg-primary text-primary-foreground font-bold rounded-xl text-base py-3.5 flex items-center justify-center gap-2 shadow-md hover:brightness-110 disabled:opacity-70 transition-all"
          >
            {isGenerating ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Send className="w-5 h-5" />
            )}
            GERAR PDF E IR PARA ENVIO
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.98 }}
            disabled={isGenerating}
            onClick={handleDownloadOnly}
            className="w-full touch-target bg-secondary text-foreground border border-border font-bold rounded-xl text-sm py-3 flex items-center justify-center gap-2 hover:bg-muted disabled:opacity-70 transition-all"
          >
            <Download className="w-4 h-4" />
            BAIXAR PDF PREENCHIDO
          </motion.button>
        </div>
      </div>
    </div>
  );
};

export default Form148Page;
