import React, { useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import {
  LogOut,
  FileSignature,
  Upload,
  Eye,
  CheckCircle2,
  Clock,
  ChevronDown,
  Loader2,
  AlertTriangle,
  Building2,
  Sparkles,
  PenTool,
} from "lucide-react";
import { toast } from "sonner";
import SignatureDigitizerModal from "@/components/SignatureDigitizerModal";
import { useAuth } from "@/context/AuthContext";
import {
  useConselhoEnvios,
  useAssinarEnvioConselho,
  useAtualizarMinhaAssinatura,
  groupAssinaturasByEnvio,
  TOTAL_CONSELHO_MEMBROS,
  isEnvioElegivelConselho,
} from "@/lib/conselhoStorage";
import { getMesAnterior } from "@/lib/storage";
import { tiposFormulario } from "@/data/churches";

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
  const c = new Date().getFullYear();
  return [c - 1, c, c + 1];
};

const ConselhoArea: React.FC = () => {
  const { conselhoMembro, setConselhoMembro, logout } = useAuth();
  const navigate = useNavigate();

  const defaultMes = getMesAnterior();

  const [mesSelecionado, setMesSelecionado] = useState(defaultMes);
  const [mostrarTodosMeses, setMostrarTodosMeses] = useState(false);
  const [filtroTipo, setFiltroTipo] = useState("");
  const [filtroStatus, setFiltroStatus] = useState<"todos" | "pendentes" | "assinados">("todos");
  const [signingId, setSigningId] = useState<string | null>(null);
  const [digitizerOpen, setDigitizerOpen] = useState(false);
  const [digitizerSource, setDigitizerSource] = useState<File | string | null>(null);
  const [digitizerTab, setDigitizerTab] = useState<"photo" | "draw">("photo");
  const sigInputRef = useRef<HTMLInputElement>(null);

  const { data, isLoading, error } = useConselhoEnvios(
    mostrarTodosMeses ? undefined : mesSelecionado,
  );
  const assinarEnvio = useAssinarEnvioConselho();
  const atualizarAssinatura = useAtualizarMinhaAssinatura();

  const mesElegivel = mostrarTodosMeses || isEnvioElegivelConselho(mesSelecionado);

  const envios = useMemo(
    () => (data?.envios || []).filter((e) => isEnvioElegivelConselho(e.mes_referencia)),
    [data?.envios],
  );
  const assinaturasMap = useMemo(
    () => groupAssinaturasByEnvio(data?.assinaturas || []),
    [data?.assinaturas],
  );

  const [anoStr, mesStr] = mesSelecionado.split("-");
  const mesLabel = meses.find((m) => m.value === mesStr)?.label || mesStr;

  const tiposDisponiveis = useMemo(() => {
    const set = new Set<string>(tiposFormulario);
    for (const e of envios) {
      if (e.tipo_formulario) set.add(e.tipo_formulario);
    }
    return Array.from(set);
  }, [envios]);

  const stats = useMemo(() => {
    let meusAssinados = 0;
    let concluidos = 0;
    for (const e of envios) {
      const list = assinaturasMap.get(e.id) || [];
      if (conselhoMembro && list.some((a) => a.membro_id === conselhoMembro.id)) {
        meusAssinados++;
      }
      if (list.length >= TOTAL_CONSELHO_MEMBROS) concluidos++;
    }
    return {
      total: envios.length,
      meusAssinados,
      meusPendentes: envios.length - meusAssinados,
      concluidos,
    };
  }, [envios, assinaturasMap, conselhoMembro]);

  const filteredEnvios = useMemo(() => {
    return envios.filter((e) => {
      if (filtroTipo && e.tipo_formulario !== filtroTipo) return false;
      if (!conselhoMembro) return true;
      const list = assinaturasMap.get(e.id) || [];
      const jaAssinei = list.some((a) => a.membro_id === conselhoMembro.id);
      if (filtroStatus === "pendentes") return !jaAssinei;
      if (filtroStatus === "assinados") return jaAssinei;
      return true;
    });
  }, [envios, assinaturasMap, conselhoMembro, filtroStatus, filtroTipo]);

  const handleUploadSignature = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Envie uma imagem PNG, JPG ou WEBP.");
      return;
    }
    setDigitizerSource(file);
    setDigitizerTab("photo");
    setDigitizerOpen(true);
  };

  const handleOpenDrawSignature = () => {
    setDigitizerSource(null);
    setDigitizerTab("draw");
    setDigitizerOpen(true);
  };

  const handleRedigitizeCurrent = () => {
    if (!conselhoMembro?.assinatura_url) return;
    setDigitizerSource(conselhoMembro.assinatura_url);
    setDigitizerTab("photo");
    setDigitizerOpen(true);
  };

  const handleDigitizedConfirm = async ({ file }: { file: File; previewUrl: string }) => {
    try {
      const updated = await atualizarAssinatura.mutateAsync(file);
      setConselhoMembro(updated);
      toast.success("Sua assinatura digitalizada foi salva com sucesso!");
    } catch (err: any) {
      toast.error(err?.message || "Erro ao enviar assinatura.");
    }
  };

  const handleAssinar = async (envioId: string, igrejaNome: string, tipoFormulario: string) => {
    if (!conselhoMembro?.assinatura_url) {
      toast.error("Faça primeiro o upload da sua assinatura acima.");
      return;
    }
    setSigningId(envioId);
    try {
      await assinarEnvio.mutateAsync({ envio_id: envioId });
      toast.success(`${tipoFormulario} (${igrejaNome}) assinado!`);
    } catch (err: any) {
      toast.error(err?.message || "Erro ao assinar formulário.");
    } finally {
      setSigningId(null);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

  return (
    <div className="min-h-screen bg-secondary">
      {/* Header */}
      <div className="bg-primary px-4 py-4 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-primary-foreground font-bold text-lg tracking-tight truncate">
            Conselho Fiscal · Assinaturas
          </h1>
          <p className="text-primary-foreground/80 text-xs sm:text-sm truncate">
            {conselhoMembro
              ? `Membro do Conselho · ${conselhoMembro.nome}`
              : "Patrimônio CCB Digital · v3.5"}
          </p>
        </div>
        <motion.button
          whileTap={{ scale: 0.96 }}
          onClick={handleLogout}
          className="text-primary-foreground/80 hover:text-primary-foreground p-2 shrink-0"
          title="Sair"
          aria-label="Sair"
        >
          <LogOut className="w-5 h-5" />
        </motion.button>
      </div>

      <div className="max-w-[760px] mx-auto p-4 space-y-4">
        {/* Card Minha Assinatura */}
        <div className="bg-background rounded-2xl card-shadow p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-primary flex items-center gap-2 text-base">
                <FileSignature className="w-5 h-5" />
                Minha Assinatura Digitalizada
              </h2>
              <p className="text-xs text-muted-foreground">
                Apenas o traço da assinatura (sem fundo de foto) será aplicado no verso dos formulários assinados.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => sigInputRef.current?.click()}
                disabled={atualizarAssinatura.isPending}
                className="px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold flex items-center gap-2 hover:brightness-110 disabled:opacity-60"
              >
                {atualizarAssinatura.isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                {conselhoMembro?.assinatura_url ? "Digitalizar Nova Foto" : "Digitalizar Foto"}
              </button>
              <button
                type="button"
                onClick={handleOpenDrawSignature}
                disabled={atualizarAssinatura.isPending}
                className="px-3.5 py-2 rounded-xl bg-secondary hover:bg-muted text-foreground text-xs font-bold flex items-center gap-2 disabled:opacity-60"
              >
                <PenTool className="w-4 h-4 text-primary" />
                Assinar na Tela
              </button>
            </div>
            <input
              ref={sigInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleUploadSignature}
              className="hidden"
            />
          </div>

          {conselhoMembro?.assinatura_url ? (
            <div className="bg-white border border-border rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
              <img
                src={conselhoMembro.assinatura_url}
                alt="Minha assinatura digitalizada"
                className="h-14 max-w-[240px] object-contain"
              />
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleRedigitizeCurrent}
                  disabled={atualizarAssinatura.isPending}
                  className="text-xs font-bold text-primary bg-primary/10 hover:bg-primary/20 px-2.5 py-1 rounded-full flex items-center gap-1 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Recortar / Limpar
                </button>
                <span className="text-xs font-bold text-green-700 bg-green-100 px-2.5 py-1 rounded-full">
                  Assinatura pronta ✓
                </span>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 p-3 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-100">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                Você ainda não tem assinatura cadastrada. Clique em <strong>Digitalizar Foto</strong> (para recortar e remover o fundo automaticamente) ou <strong>Assinar na Tela</strong> antes de assinar os formulários.
              </span>
            </div>
          )}
        </div>

        {/* Filtro de Mês, Tipo e Contadores */}
        <div className="bg-background rounded-2xl card-shadow p-4 space-y-3">
          <div className="flex flex-wrap gap-2 items-end justify-between">
            <div className="flex-1 min-w-[220px]">
              <div className="flex items-center justify-between mb-1.5 gap-2">
                <label className="text-xs font-semibold text-muted-foreground">
                  Mês de Referência
                </label>
                <button
                  type="button"
                  onClick={() => setMostrarTodosMeses((v) => !v)}
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full transition-colors ${
                    mostrarTodosMeses
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-primary hover:bg-muted"
                  }`}
                >
                  {mostrarTodosMeses ? "Mostrando todos os meses" : "Ver todos os meses"}
                </button>
              </div>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <select
                    aria-label="Mês"
                    value={mesStr}
                    disabled={mostrarTodosMeses}
                    onChange={(e) => setMesSelecionado(`${anoStr}-${e.target.value}`)}
                    className="w-full touch-target px-3 rounded-xl bg-secondary border-0 text-sm appearance-none cursor-pointer disabled:opacity-50"
                  >
                    {meses.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                </div>
                <div className="relative w-24">
                  <select
                    aria-label="Ano"
                    value={anoStr}
                    disabled={mostrarTodosMeses}
                    onChange={(e) => setMesSelecionado(`${e.target.value}-${mesStr}`)}
                    className="w-full touch-target px-3 rounded-xl bg-secondary border-0 text-sm appearance-none cursor-pointer disabled:opacity-50"
                  >
                    {getYears().map((y) => (
                      <option key={y} value={String(y)}>
                        {y}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                </div>
              </div>
            </div>

            <div className="flex gap-1.5 bg-secondary p-1 rounded-xl">
              {(
                [
                  { id: "todos", label: "Todos" },
                  { id: "pendentes", label: "Pendentes" },
                  { id: "assinados", label: "Assinados" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFiltroStatus(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    filtroStatus === f.id
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <select
              aria-label="Filtrar por tipo de formulário"
              value={filtroTipo}
              onChange={(e) => setFiltroTipo(e.target.value)}
              className="w-full touch-target px-3 rounded-xl bg-secondary border-0 text-xs sm:text-sm appearance-none cursor-pointer"
            >
              <option value="">Todos os tipos de formulários</option>
              {tiposDisponiveis.map((tipo) => (
                <option key={tipo} value={tipo}>
                  {tipo}
                </option>
              ))}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          </div>

          <div className="grid grid-cols-3 gap-2.5 pt-1">
            <div className="bg-secondary/70 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-primary tabular-nums">{stats.total}</p>
              <p className="text-[11px] font-semibold text-muted-foreground">Formulários</p>
            </div>
            <div className="bg-secondary/70 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-amber-600 tabular-nums">{stats.meusPendentes}</p>
              <p className="text-[11px] font-semibold text-muted-foreground">Falta Assinar</p>
            </div>
            <div className="bg-secondary/70 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-green-600 tabular-nums">{stats.concluidos}</p>
              <p className="text-[11px] font-semibold text-muted-foreground">Prontos (3/3)</p>
            </div>
          </div>
        </div>

        {/* Lista de Formulários */}
        <div data-testid="lista-formularios-conselho" className="space-y-3">
          <h3 className="font-bold text-sm text-foreground px-1">
            {mostrarTodosMeses
              ? "Todos os Formulários — A partir de 11/2026"
              : `Formulários — ${mesLabel} / ${anoStr}`}
          </h3>

          {error && (
            <div className="bg-destructive/10 border border-destructive/30 rounded-2xl p-4 text-xs text-destructive">
              Não foi possível carregar os formulários. Verifique sua conexão ou tente entrar novamente.
            </div>
          )}

          {isLoading && (
            <div className="bg-background rounded-2xl card-shadow p-8 text-center text-sm text-muted-foreground">
              Carregando formulários...
            </div>
          )}

          {!isLoading && !mesElegivel && (
            <div className="bg-background rounded-2xl card-shadow p-8 text-center text-sm text-muted-foreground">
              Formulários anteriores a <strong>Novembro/2026 (11/2026)</strong> já foram assinados anteriormente pelo Conselho Fiscal. O sistema exibe formulários a partir de <strong>11/2026</strong>.
            </div>
          )}

          {!isLoading && !error && mesElegivel && filteredEnvios.length === 0 && (
            <div className="bg-background rounded-2xl card-shadow p-8 text-center text-sm text-muted-foreground">
              Nenhum formulário encontrado neste filtro
              {mostrarTodosMeses ? " a partir de 11/2026." : ` para ${mesLabel}/${anoStr}.`}
            </div>
          )}

          {filteredEnvios.map((envio) => {
            const list = assinaturasMap.get(envio.id) || [];
            const minhaAssinatura = conselhoMembro
              ? list.find((a) => a.membro_id === conselhoMembro.id)
              : undefined;
            const totalAss = list.length;
            const completo = totalAss >= TOTAL_CONSELHO_MEMBROS;

            return (
              <div
                key={envio.id}
                className="bg-background rounded-2xl card-shadow p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-primary shrink-0" />
                      <h4 className="font-bold text-base text-foreground truncate">
                        {envio.igreja_nome}
                      </h4>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {envio.tipo_formulario} · Protocolo{" "}
                      <span className="font-mono font-semibold text-foreground">
                        {envio.protocolo}
                      </span>
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Ref.: {envio.mes_referencia} · Responsável: {envio.nome_responsavel} · Enviado em{" "}
                      {new Date(envio.data_envio).toLocaleDateString("pt-BR")}
                    </p>
                  </div>

                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-full shrink-0 ${
                      completo
                        ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                    }`}
                  >
                    {totalAss}/{TOTAL_CONSELHO_MEMBROS} assinaturas
                  </span>
                </div>

                {/* Progresso das 3 assinaturas */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[0, 1, 2].map((idx) => {
                    const ass = list[idx];
                    return (
                      <div
                        key={idx}
                        className={`rounded-xl p-2 border text-xs flex items-center gap-2 ${
                          ass
                            ? "bg-green-50/70 dark:bg-green-950/20 border-green-200 dark:border-green-900"
                            : "bg-secondary/60 border-border text-muted-foreground"
                        }`}
                      >
                        {ass ? (
                          <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
                        ) : (
                          <Clock className="w-4 h-4 text-muted-foreground shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground truncate">
                            {ass ? ass.membro_nome : "Membro do Conselho"}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            {ass
                              ? `Assinado ${new Date(ass.assinado_em).toLocaleDateString("pt-BR")}`
                              : "Pendente"}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Ações: Conferir e Assinar (Conselho não imprime) */}
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => window.open(envio.arquivo_url, "_blank")}
                    className="flex-1 touch-target bg-secondary hover:bg-muted text-foreground rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 px-3"
                  >
                    <Eye className="w-4 h-4" />
                    Abrir e Verificar Formulário
                  </button>

                  {minhaAssinatura ? (
                    <div className="flex-1 touch-target bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300 border border-green-300 dark:border-green-800 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 px-3">
                      <CheckCircle2 className="w-4 h-4" />
                      Assinado por você ✓
                    </div>
                  ) : (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      disabled={signingId === envio.id || !conselhoMembro?.assinatura_url}
                      onClick={() => handleAssinar(envio.id, envio.igreja_nome, envio.tipo_formulario)}
                      className="flex-1 touch-target bg-primary text-primary-foreground rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 px-3 hover:brightness-110 disabled:opacity-50"
                    >
                      {signingId === envio.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <FileSignature className="w-4 h-4" />
                      )}
                      Assinar Formulário
                    </motion.button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <SignatureDigitizerModal
        open={digitizerOpen}
        onOpenChange={setDigitizerOpen}
        initialSource={digitizerSource}
        initialTab={digitizerTab}
        onConfirm={handleDigitizedConfirm}
      />
    </div>
  );
};

export default ConselhoArea;
