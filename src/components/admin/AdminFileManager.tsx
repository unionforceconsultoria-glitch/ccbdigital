import React, { useRef, useState } from "react";
import { useIgrejas, useEnvios, useRemoveEnvio, useAddEnvioAdmin, type Envio } from "@/lib/storage";
import { tiposFormulario } from "@/data/churches";
import { getDefaultReferenceMonth } from "@/lib/formDeadline";
import { convertImageToScannedPdf } from "@/lib/scanToPdf";
import { downloadAsPdf } from "@/lib/downloadAsPdf";
import {
  ChevronRight,
  ChevronDown,
  FileText,
  Trash2,
  FolderOpen,
  Church,
  Calendar,
  Eye,
  Download,
  Upload,
  Plus,
  X,
  ExternalLink,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";

const mesesNomes: Record<string, string> = {
  "01": "Janeiro", "02": "Fevereiro", "03": "Março", "04": "Abril",
  "05": "Maio", "06": "Junho", "07": "Julho", "08": "Agosto",
  "09": "Setembro", "10": "Outubro", "11": "Novembro", "12": "Dezembro",
};

const isImageFile = (name: string) => /\.(jpg|jpeg|png|webp|bmp|gif)$/i.test(name);

const AdminFileManager: React.FC = () => {
  const { data: envios = [] } = useEnvios();
  const { data: igrejas = [] } = useIgrejas();
  const removeEnvio = useRemoveEnvio();
  const addEnvioAdmin = useAddEnvioAdmin();

  const [openIgreja, setOpenIgreja] = useState<number | null>(null);
  const [openMonth, setOpenMonth] = useState<string | null>(null);
  const [previewEnvio, setPreviewEnvio] = useState<Envio | null>(null);

  // Formulário exclusivo do Administrador para envio em qualquer igreja/mês
  const [showAdminSend, setShowAdminSend] = useState(false);
  const [igrejaId, setIgrejaId] = useState("");
  const [mesReferencia, setMesReferencia] = useState(() => getDefaultReferenceMonth());
  const [tipoFormulario, setTipoFormulario] = useState("");
  const [nomeResponsavel, setNomeResponsavel] = useState("Administração");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [isPreparingFile, setIsPreparingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDelete = (id: string) => {
    if (!window.confirm("Deseja realmente excluir este documento?")) return;
    removeEnvio.mutate(id);
  };

  const handleAdminFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (file.type.startsWith("image/")) {
      setIsPreparingFile(true);
      try {
        const { pdfFile } = await convertImageToScannedPdf(file);
        setArquivo(pdfFile);
      } catch {
        setArquivo(file);
      } finally {
        setIsPreparingFile(false);
      }
      return;
    }

    setArquivo(file);
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!igrejaId || !mesReferencia || !tipoFormulario || !nomeResponsavel.trim() || !arquivo) {
      toast.error("Preencha igreja, mês, formulário, responsável e anexe o arquivo.");
      return;
    }

    const igreja = igrejas.find((i) => i.id === Number(igrejaId));
    if (!igreja) {
      toast.error("Selecione uma igreja válida.");
      return;
    }

    try {
      const created = await addEnvioAdmin.mutateAsync({
        igreja_id: igreja.id,
        igreja_nome: igreja.nome,
        tipo_formulario: tipoFormulario,
        nome_responsavel: nomeResponsavel.trim(),
        arquivo_nome: arquivo.name,
        arquivo_url: "",
        mes_referencia: mesReferencia,
        file: arquivo,
      });

      toast.success(`Formulário enviado para ${igreja.nome} (${created.protocolo})!`);
      setOpenIgreja(igreja.id);
      setOpenMonth(`${igreja.id}-${mesReferencia}`);
      setArquivo(null);
      setTipoFormulario("");
      setShowAdminSend(false);
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível enviar o formulário.");
    }
  };

  const abrirEnvioRapidoIgreja = (targetIgrejaId: number) => {
    setIgrejaId(String(targetIgrejaId));
    setShowAdminSend(true);
  };

  // Group envios by igreja
  const byIgreja = igrejas.map((igreja) => {
    const igEnvios = envios.filter((e) => e.igreja_id === igreja.id);
    const byMonth: Record<string, typeof igEnvios> = {};
    igEnvios.forEach((e) => {
      if (!byMonth[e.mes_referencia]) byMonth[e.mes_referencia] = [];
      byMonth[e.mes_referencia].push(e);
    });
    return { igreja, envios: igEnvios, byMonth };
  });

  const formatMonthLabel = (mes: string) => {
    const [y, m] = (mes || "").split("-");
    if (!y || !m) return mes;
    return `${mesesNomes[m] || m} / ${y}`;
  };

  return (
    <div className="space-y-3">
      {/* Cabeçalho com botão exclusivo de envio pelo Admin */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-primary flex items-center gap-2">
          <FolderOpen className="w-5 h-5" />
          Arquivos por Igreja
        </h3>
        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          onClick={() => setShowAdminSend((v) => !v)}
          className="px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs sm:text-sm font-bold flex items-center gap-1.5 hover:brightness-110 transition-all shadow-sm"
        >
          {showAdminSend ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          {showAdminSend ? "Fechar envio" : "Enviar Formulário (ADM)"}
        </motion.button>
      </div>

      {/* Formulário administrativo para enviar para qualquer igreja e mês */}
      <AnimatePresence>
        {showAdminSend && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            onSubmit={handleAdminSubmit}
            className="overflow-hidden bg-card rounded-2xl card-shadow border border-primary/20"
          >
            <div className="p-4 space-y-3">
              <div className="flex items-start gap-2.5 bg-primary/10 rounded-xl p-3 text-xs text-foreground">
                <ShieldCheck className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-primary">Envio Administrativo Liberado</p>
                  <p className="text-muted-foreground mt-0.5">
                    Apenas o administrador pode enviar formulários para qualquer igreja e qualquer mês, sem bloqueio de prazo.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">Igreja</label>
                  <select
                    value={igrejaId}
                    onChange={(e) => setIgrejaId(e.target.value)}
                    className="w-full touch-target px-3 rounded-xl bg-secondary border border-input text-sm"
                  >
                    <option value="">Selecione a igreja</option>
                    {igrejas.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.nome}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    Mês de Referência (qualquer mês)
                  </label>
                  <input
                    type="month"
                    value={mesReferencia}
                    onChange={(e) => setMesReferencia(e.target.value)}
                    className="w-full touch-target px-3 rounded-xl bg-secondary border border-input text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    Tipo de Formulário
                  </label>
                  <select
                    value={tipoFormulario}
                    onChange={(e) => setTipoFormulario(e.target.value)}
                    className="w-full touch-target px-3 rounded-xl bg-secondary border border-input text-sm"
                  >
                    <option value="">Selecione o formulário</option>
                    {tiposFormulario.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    Nome do Responsável
                  </label>
                  <input
                    type="text"
                    value={nomeResponsavel}
                    onChange={(e) => setNomeResponsavel(e.target.value)}
                    placeholder="Nome do responsável"
                    className="w-full touch-target px-3 rounded-xl bg-secondary border border-input text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-foreground block mb-1">
                  Arquivo (PDF ou Imagem)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isPreparingFile || addEnvioAdmin.isPending}
                    className="px-3.5 py-2.5 rounded-xl bg-secondary hover:bg-muted border border-input text-xs font-bold flex items-center gap-2 transition-colors"
                  >
                    {isPreparingFile ? (
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    ) : (
                      <Upload className="w-4 h-4 text-primary" />
                    )}
                    {isPreparingFile
                      ? "Preparando PDF..."
                      : arquivo
                      ? "Trocar arquivo"
                      : "Selecionar PDF ou Foto"}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={handleAdminFilePick}
                    className="hidden"
                  />
                  {arquivo && (
                    <span className="text-xs text-foreground font-medium truncate max-w-[240px]">
                      {arquivo.name}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="submit"
                  disabled={addEnvioAdmin.isPending || isPreparingFile}
                  className="flex-1 touch-target bg-primary text-primary-foreground rounded-xl text-sm font-bold flex items-center justify-center gap-2 hover:brightness-110 transition-all disabled:opacity-60"
                >
                  {addEnvioAdmin.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      ENVIANDO...
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4" />
                      ENVIAR FORMULÁRIO
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Lista de Igrejas e Arquivos */}
      <div className="space-y-2">
        {byIgreja.map(({ igreja, envios: igEnvios, byMonth }) => {
          const isOpen = openIgreja === igreja.id;
          const months = Object.keys(byMonth).sort().reverse();

          return (
            <div key={igreja.id} className="bg-card rounded-xl card-shadow overflow-hidden">
              <div className="flex items-center justify-between pr-2">
                <button
                  onClick={() => setOpenIgreja(isOpen ? null : igreja.id)}
                  className="flex-1 flex items-center justify-between px-4 py-3 text-left hover:bg-secondary/50 transition-colors min-w-0"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Church className="w-4 h-4 text-primary shrink-0" />
                    <span className="text-sm font-semibold truncate">{igreja.nome}</span>
                    <span className="text-xs text-muted-foreground shrink-0">
                      ({igEnvios.length} {igEnvios.length === 1 ? "arquivo" : "arquivos"})
                    </span>
                  </div>
                  {isOpen ? (
                    <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => abrirEnvioRapidoIgreja(igreja.id)}
                  className="p-2 text-primary hover:bg-primary/10 rounded-lg transition-colors shrink-0"
                  title={`Enviar formulário para ${igreja.nome}`}
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <AnimatePresence>
                {isOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    {months.length === 0 ? (
                      <p className="text-muted-foreground text-xs text-center py-4 px-4">
                        Nenhum arquivo enviado.
                      </p>
                    ) : (
                      <div className="px-3 pb-3 space-y-1">
                        {months.map((month) => {
                          const monthKey = `${igreja.id}-${month}`;
                          const isMonthOpen = openMonth === monthKey;

                          return (
                            <div key={month} className="bg-secondary rounded-lg overflow-hidden">
                              <button
                                onClick={() => setOpenMonth(isMonthOpen ? null : monthKey)}
                                className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-muted/50 transition-colors"
                              >
                                <div className="flex items-center gap-2">
                                  <Calendar className="w-3.5 h-3.5 text-primary" />
                                  <span className="text-xs font-semibold">{formatMonthLabel(month)}</span>
                                  <span className="text-xs text-muted-foreground">
                                    ({byMonth[month].length})
                                  </span>
                                </div>
                                {isMonthOpen ? (
                                  <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />
                                )}
                              </button>

                              <AnimatePresence>
                                {isMonthOpen && (
                                  <motion.div
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: "auto", opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    transition={{ duration: 0.15 }}
                                    className="overflow-hidden"
                                  >
                                    <div className="px-2 pb-2 space-y-1">
                                      {byMonth[month].map((envio) => (
                                        <div
                                          key={envio.id}
                                          className="flex items-center justify-between bg-background rounded-lg px-3 py-2 gap-2"
                                        >
                                          <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-2">
                                              <FileText className="w-3.5 h-3.5 text-primary shrink-0" />
                                              <span className="text-xs font-medium truncate">
                                                {envio.tipo_formulario}
                                              </span>
                                            </div>
                                            <p className="text-[10px] text-muted-foreground mt-0.5 ml-5.5 truncate">
                                              {envio.protocolo} · {envio.nome_responsavel}
                                            </p>
                                          </div>

                                          <div className="flex items-center gap-1 shrink-0">
                                            <button
                                              type="button"
                                              onClick={() => setPreviewEnvio(envio)}
                                              className="text-primary hover:bg-primary/10 p-1.5 rounded-lg transition-colors"
                                              title="Visualizar documento"
                                            >
                                              <Eye className="w-4 h-4" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                downloadAsPdf(envio.arquivo_url, envio.arquivo_nome).catch(() =>
                                                  window.open(envio.arquivo_url, "_blank"),
                                                )
                                              }
                                              className="text-muted-foreground hover:text-foreground hover:bg-muted p-1.5 rounded-lg transition-colors"
                                              title="Baixar documento"
                                            >
                                              <Download className="w-4 h-4" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleDelete(envio.id)}
                                              className="text-destructive hover:bg-destructive/10 p-1.5 rounded-lg transition-colors"
                                              title="Excluir documento"
                                            >
                                              <Trash2 className="w-4 h-4" />
                                            </button>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>

      {/* Modal de Visualização de Documento */}
      <AnimatePresence>
        {previewEnvio && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setPreviewEnvio(null)}
          >
            <motion.div
              initial={{ y: 30, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 30, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-card w-full sm:max-w-3xl rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]"
            >
              <div className="bg-primary text-primary-foreground px-4 py-3.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="font-bold text-sm sm:text-base truncate">
                    {previewEnvio.igreja_nome} — {formatMonthLabel(previewEnvio.mes_referencia)}
                  </h4>
                  <p className="text-xs text-primary-foreground/80 truncate">
                    {previewEnvio.tipo_formulario} · {previewEnvio.protocolo} ·{" "}
                    {previewEnvio.nome_responsavel}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewEnvio(null)}
                  className="p-1.5 hover:bg-white/10 rounded-lg shrink-0"
                  aria-label="Fechar visualização"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-auto bg-secondary/40 p-3 min-h-[320px] flex items-center justify-center">
                {isImageFile(previewEnvio.arquivo_nome) ? (
                  <img
                    src={previewEnvio.arquivo_url}
                    alt={previewEnvio.arquivo_nome}
                    className="max-w-full max-h-[65vh] object-contain rounded-lg shadow"
                  />
                ) : (
                  <iframe
                    src={previewEnvio.arquivo_url}
                    title={previewEnvio.arquivo_nome}
                    className="w-full h-[65vh] rounded-lg bg-white border border-border"
                  />
                )}
              </div>

              <div className="border-t border-border p-3 bg-background flex flex-wrap gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => window.open(previewEnvio.arquivo_url, "_blank")}
                  className="px-3.5 py-2 rounded-xl bg-secondary hover:bg-muted text-foreground text-xs font-bold flex items-center gap-1.5"
                >
                  <ExternalLink className="w-4 h-4" />
                  Abrir em nova aba
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadAsPdf(previewEnvio.arquivo_url, previewEnvio.arquivo_nome).catch(() =>
                      window.open(previewEnvio.arquivo_url, "_blank"),
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold flex items-center gap-1.5 hover:brightness-110"
                >
                  <Download className="w-4 h-4" />
                  Baixar PDF
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default AdminFileManager;
