import { downloadAsPdf } from "@/lib/downloadAsPdf";
import React, { useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { tiposFormulario } from "@/data/churches";
import { useAddEnvio, useDocumentosAdmin, useIgrejas } from "@/lib/storage";
import { Camera, Upload, FileText, CheckCircle2, Download, ChevronDown, Shield, Loader2, Check, HelpCircle, Share2, Copy, ClipboardList, CalendarClock, Lock, AlertTriangle } from "lucide-react";
import { ScanLine } from "lucide-react";
import ProtocolStamp from "@/components/ProtocolStamp";
import TutorialModal from "@/components/TutorialModal";
import PrazoAvisoModal from "@/components/PrazoAvisoModal";
import DocumentScanner from "@/components/DocumentScanner";
import InventoryModule from "@/components/inventory/InventoryModule";
import { convertImageToScannedPdf } from "@/lib/scanToPdf";
import {
  buildReferenceMonthFromMonth,
  evaluateFormDeadline,
  getDefaultReferenceMonth,
  getOpeningNoticeStatus,
  LIMITE_BLOQUEIO_DIA,
  PRAZO_RECOMENDADO_DIA,
} from "@/lib/formDeadline";

// Garante um nome de arquivo válido em qualquer plataforma (iOS às vezes envia "image.heic" ou sem nome)
const nomeJpeg = (original: string) => {
  const base = (original || "foto").replace(/\.[^.]+$/, "").replace(/[^\w\-. ]+/g, "_").trim();
  return `${base || "foto"}.jpg`;
};

// Decodifica imagem de forma compatível (iPhone/HEIC, Android, desktop)
const decodeImage = async (
  file: File
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> => {
  // createImageBitmap é o caminho mais confiável no iOS 15+ e Android
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file);
      return {
        width: bmp.width,
        height: bmp.height,
        draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h),
        cleanup: () => bmp.close?.(),
      };
    } catch {
      /* segue para o fallback */
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      const timer = setTimeout(() => reject(new Error("timeout")), 20000);
      el.onload = () => { clearTimeout(timer); resolve(el); };
      el.onerror = () => { clearTimeout(timer); reject(new Error("decode")); };
      el.src = url;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
};

// Função para comprimir fotos tiradas de celular antes de enviar.
// Em caso de qualquer falha (ex.: formato não suportado), retorna o arquivo original.
const compressImage = async (file: File): Promise<File> => {
  if (!file.type.startsWith("image/")) return file;

  let decoded: Awaited<ReturnType<typeof decodeImage>> | null = null;
  try {
    decoded = await decodeImage(file);
    const MAX = 1600;
    let width = decoded.width;
    let height = decoded.height;
    if (!width || !height) return file;
    if (width > height) {
      if (width > MAX) { height = Math.round((height * MAX) / width); width = MAX; }
    } else {
      if (height > MAX) { width = Math.round((width * MAX) / height); height = MAX; }
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    decoded.draw(ctx, width, height);

    const blob = await new Promise<Blob | null>((resolve) => {
      if (canvas.toBlob) {
        canvas.toBlob((b) => resolve(b), "image/jpeg", 0.75);
      } else {
        resolve(null);
      }
    });
    if (!blob || blob.size === 0) return file;

    return new File([blob], nomeJpeg(file.name), {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
  } catch (err) {
    console.warn("Falha ao comprimir imagem, enviando original", err);
    return file;
  } finally {
    decoded?.cleanup();
  }
};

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

const UserArea: React.FC = () => {
  const navigate = useNavigate();
  const defaultMonth = getDefaultReferenceMonth();

  const [igrejaId, setIgrejaId] = useState("");
  const [tipoFormulario, setTipoFormulario] = useState("");
  const [nomeResponsavel, setNomeResponsavel] = useState("");
  const [mesReferencia, setMesReferencia] = useState(defaultMonth);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [protocolo, setProtocolo] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [envioInfo, setEnvioInfo] = useState<{ igreja: string; mes: string; tipoFormulario: string } | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [categoriaFiltro, setCategoriaFiltro] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const [scanComplete, setScanComplete] = useState(false);
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null);
  const [scanProgressMsg, setScanProgressMsg] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [showPrazoModal, setShowPrazoModal] = useState(true);
  const [showScanner, setShowScanner] = useState(false);
  const [mainTab, setMainTab] = useState<"documentos" | "inventario">("documentos");
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const { data: documentosAdmin = [] } = useDocumentosAdmin();
  const { data: igrejas = [] } = useIgrejas();
  const addEnvio = useAddEnvio();
  const deadlineStatus = evaluateFormDeadline(tipoFormulario, mesReferencia);
  const openingNotice = getOpeningNoticeStatus();

  const formatarMes = (mes: string) => {
    const [ano, m] = mes.split("-");
    const nome = meses.find((x) => x.value === m)?.label || m;
    return `${nome}/${ano}`;
  };

  const gerarTextoCompartilhamento = () => {
    if (!protocolo || !envioInfo) return "";
    return `📄 Protocolo de Envio - Patrimônio CCB Digital\n\nIgreja: ${envioInfo.igreja}\nFormulário: ${envioInfo.tipoFormulario}\nMês de referência: ${formatarMes(envioInfo.mes)}\nProtocolo: ${protocolo}`;
  };

  const compartilharProtocolo = async () => {
    const texto = gerarTextoCompartilhamento();
    if (!texto) return;
    try {
      if (typeof navigator !== "undefined" && (navigator as any).share) {
        await (navigator as any).share({ title: "Protocolo de Envio", text: texto });
      } else {
        await navigator.clipboard.writeText(texto);
        setCopiado(true);
        setTimeout(() => setCopiado(false), 2000);
      }
    } catch {
      /* cancelado */
    }
  };

  const copiarProtocolo = async () => {
    const texto = gerarTextoCompartilhamento();
    if (!texto) return;
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* ignore */
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || !e.target.files[0]) return;
    const file = e.target.files[0];
    e.target.value = ""; // permite reabrir o mesmo arquivo
    setError("");

    if (file.type.startsWith("image/")) {
      setIsScanning(true);
      setScanComplete(false);
      setScanProgressMsg("Digitalizando foto e convertendo em PDF A4...");
      try {
        const { pdfFile, previewUrl } = await convertImageToScannedPdf(
          file,
          (msg) => setScanProgressMsg(msg)
        );
        setArquivo(pdfFile);
        setScanPreviewUrl(previewUrl);
        setScanComplete(true);
      } catch (err) {
        console.error("Erro na digitalização automática, usando fallback", err);
        try {
          const compressed = await compressImage(file);
          setArquivo(compressed);
          setScanPreviewUrl(URL.createObjectURL(compressed));
        } catch {
          setArquivo(file);
          setScanPreviewUrl(URL.createObjectURL(file));
        }
        setScanComplete(true);
      } finally {
        setIsScanning(false);
        setScanProgressMsg("");
      }
    } else {
      setArquivo(file);
      setScanPreviewUrl(null);
      setScanComplete(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const currentDeadline = evaluateFormDeadline(tipoFormulario, mesReferencia);
    if (currentDeadline.blocked) {
      setError(currentDeadline.message);
      return;
    }

    if (!igrejaId || !tipoFormulario || !nomeResponsavel.trim() || !arquivo) {
      setError("Preencha todos os campos e anexe um arquivo.");
      return;
    }

    const igreja = igrejas.find((i) => i.id === Number(igrejaId));
    if (!igreja) return;

    try {
      setIsUploading(true);
      const envio = await addEnvio.mutateAsync({
        igreja_id: igreja.id,
        igreja_nome: igreja.nome,
        tipo_formulario: tipoFormulario,
        nome_responsavel: nomeResponsavel.trim(),
        arquivo_nome: arquivo.name,
        arquivo_url: '',
        mes_referencia: mesReferencia,
        file: arquivo,
      });

      setProtocolo(envio.protocolo);
      setEnvioInfo({
        igreja: igreja.nome,
        mes: mesReferencia,
        tipoFormulario: envio.tipo_formulario || tipoFormulario,
      });
    } catch (err: any) {
      console.error(err);
      const msg = err?.message || err?.error_description || "";
      setError(
        msg
          ? `Erro ao enviar documento: ${msg}`
          : "Erro ao enviar documento. Verifique sua conexão e tente novamente."
      );
    } finally {
      setIsUploading(false);
    }
  };

  const resetForm = () => {
    setIgrejaId("");
    setTipoFormulario("");
    setNomeResponsavel("");
    setMesReferencia(defaultMonth);
    setArquivo(null);
    setScanPreviewUrl(null);
    setScanProgressMsg("");
    setProtocolo(null);
    setEnvioInfo(null);
    setCopiado(false);
    setError("");
    setIsScanning(false);
    setScanComplete(false);
  };

  return (
    <div className="min-h-screen bg-background">
      <PrazoAvisoModal open={showPrazoModal} onClose={() => setShowPrazoModal(false)} />
      <TutorialModal
        forceOpen={showTutorial}
        delayAutoOpen={showPrazoModal}
        onClose={() => setShowTutorial(false)}
      />
      {showScanner && (
        <DocumentScanner
          onCancel={() => setShowScanner(false)}
          onDone={(file) => {
            setShowScanner(false);
            setArquivo(file);
            setScanComplete(true);
            setIsScanning(false);
            setError("");
          }}
        />
      )}
      {/* Header */}
      <div className="bg-primary px-4 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-primary-foreground font-bold text-lg tracking-tight">
            Patrimônio CCB Digital
          </h1>
          <p className="text-primary-foreground/70 text-sm">Envio de Documentos · v3.5</p>
        </div>
        <div className="flex items-center gap-1">
        <motion.button
          whileTap={{ scale: 0.96 }}
          onClick={() => setShowTutorial(true)}
          className="text-primary-foreground/70 hover:text-primary-foreground p-2"
          title="Ver tutorial"
        >
          <HelpCircle className="w-5 h-5" />
        </motion.button>
        <motion.button
          whileTap={{ scale: 0.96 }}
          onClick={() => navigate("/admin/login")}
          className="text-primary-foreground/70 hover:text-primary-foreground p-2 flex items-center gap-1 text-xs font-medium"
          title="Acesso Administrativo e Conselho Fiscal"
        >
          <Shield className="w-5 h-5" />
        </motion.button>
        </div>
      </div>

      {/* Abas principais: DOCUMENTOS e INVENTÁRIO */}
      <div className="bg-card border-b border-border">
        <div className="max-w-[480px] mx-auto grid grid-cols-2">
          <button
            type="button"
            onClick={() => setMainTab("documentos")}
            className={`py-3.5 px-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 border-b-[3px] transition-colors ${
              mainTab === "documentos"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileText className="w-4 h-4" />
            DOCUMENTOS
          </button>
          <button
            type="button"
            onClick={() => setMainTab("inventario")}
            className={`py-3.5 px-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 border-b-[3px] transition-colors ${
              mainTab === "inventario"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            INVENTÁRIO
          </button>
        </div>
      </div>

      <div className="max-w-[480px] mx-auto p-4 space-y-4">
        {mainTab === "inventario" ? (
          <InventoryModule />
        ) : (
        <>
        <div
          className={`rounded-2xl p-4 border flex items-start gap-3 ${
            openingNotice.severity === "blocked"
              ? "bg-destructive/10 border-destructive/30 text-foreground"
              : openingNotice.severity === "warning"
              ? "bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100"
              : "bg-primary/10 border-primary/25 text-foreground"
          }`}
        >
          <CalendarClock
            className={`w-5 h-5 shrink-0 mt-0.5 ${
              openingNotice.severity === "blocked"
                ? "text-destructive"
                : openingNotice.severity === "warning"
                ? "text-amber-600 dark:text-amber-400"
                : "text-primary"
            }`}
          />
          <div className="text-xs sm:text-sm space-y-1">
            <p className="font-bold">
              Todos os formulários devem ser enviados até o dia {PRAZO_RECOMENDADO_DIA} de cada mês.
            </p>
            <p className="opacity-90">
              Após o dia {LIMITE_BLOQUEIO_DIA}, o envio em atraso de todos os formulários do mês anterior fica bloqueado no sistema.
            </p>
          </div>
        </div>
        <AnimatePresence mode="wait">
          {protocolo ? (
            <motion.div
              key="success"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="bg-card rounded-2xl card-shadow p-8 text-center"
            >
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", stiffness: 200, damping: 15, delay: 0.2 }}
              >
                <CheckCircle2 className="w-20 h-20 text-success mx-auto mb-4" />
              </motion.div>
              <h2 className="text-xl font-bold text-foreground mb-2">
                Documento enviado com sucesso!
              </h2>
              <p className="text-muted-foreground mb-6">
                Guarde seu protocolo para referência.
              </p>

              <ProtocolStamp protocolo={protocolo} />

              {envioInfo && (
                <div className="mt-4 text-sm text-muted-foreground space-y-1">
                  <p><span className="font-semibold text-foreground">Igreja:</span> {envioInfo.igreja}</p>
                  <p><span className="font-semibold text-foreground">Formulário:</span> {envioInfo.tipoFormulario}</p>
                  <p><span className="font-semibold text-foreground">Mês de referência:</span> {formatarMes(envioInfo.mes)}</p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 mt-6">
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={compartilharProtocolo}
                  className="touch-target bg-primary text-primary-foreground font-bold rounded-xl text-sm flex items-center justify-center gap-2 hover:brightness-110 transition-all"
                >
                  <Share2 className="w-4 h-4" />
                  COMPARTILHAR
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={copiarProtocolo}
                  className="touch-target bg-secondary text-foreground font-bold rounded-xl text-sm flex items-center justify-center gap-2 border border-border hover:brightness-95 transition-all"
                >
                  {copiado ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                  {copiado ? "COPIADO" : "COPIAR"}
                </motion.button>
              </div>

              <motion.button
                whileTap={{ scale: 0.96 }}
                onClick={resetForm}
                className="w-full touch-target bg-foreground text-background font-bold rounded-xl text-base mt-3 transition-all hover:brightness-110"
              >
                ENVIAR OUTRO DOCUMENTO
              </motion.button>
            </motion.div>
          ) : (
            <motion.form
              key="form"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              onSubmit={handleSubmit}
              className="bg-card rounded-2xl card-shadow p-6 space-y-4"
            >
              <h2 className="text-lg font-bold text-primary">Enviar Documento</h2>
              <p className="text-muted-foreground text-sm">
                Selecione sua igreja e anexe o formulário mensal.
              </p>

              {/* Igreja */}
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  Igreja
                </label>
                <div className="relative">
                  <select
                    value={igrejaId}
                    onChange={(e) => setIgrejaId(e.target.value)}
                    className="w-full touch-target px-4 rounded-xl bg-secondary border-0 border-b-2 border-transparent focus:border-primary focus:outline-none text-base appearance-none cursor-pointer transition-colors"
                  >
                    <option value="">Selecione a igreja</option>
                    {igrejas.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.nome}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none" />
                </div>
              </div>

              {/* Mês de Referência (somente mês; ano automático pelo horário de Brasília) */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-semibold text-foreground">
                    Mês de Referência
                  </label>
                  <span className="text-xs font-semibold text-muted-foreground bg-secondary px-2.5 py-0.5 rounded-full">
                    Ano {mesReferencia.split("-")[0]}
                  </span>
                </div>
                <div className="relative">
                  <select
                    value={mesReferencia.split("-")[1] || "01"}
                    onChange={(e) => setMesReferencia(buildReferenceMonthFromMonth(e.target.value))}
                    className="w-full touch-target px-4 rounded-xl bg-secondary border-0 border-b-2 border-transparent focus:border-primary focus:outline-none text-base appearance-none cursor-pointer transition-colors"
                  >
                    {meses.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none" />
                </div>
                {deadlineStatus.blocked && (
                  <div className="mt-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 flex items-start gap-2.5 text-destructive text-xs sm:text-sm font-medium">
                    <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{deadlineStatus.message}</span>
                  </div>
                )}
                {deadlineStatus.inGracePeriod && (
                  <div className="mt-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 flex items-start gap-2.5 text-amber-950 dark:text-amber-100 text-xs sm:text-sm font-medium">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <span>{deadlineStatus.message}</span>
                  </div>
                )}
              </div>

              {/* Tipo de Formulário */}
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  Tipo de Formulário
                </label>
                <div className="relative">
                  <select
                    value={tipoFormulario}
                    onChange={(e) => setTipoFormulario(e.target.value)}
                    className="w-full touch-target px-4 rounded-xl bg-secondary border-0 border-b-2 border-transparent focus:border-primary focus:outline-none text-base appearance-none cursor-pointer transition-colors"
                  >
                    <option value="">Selecione o formulário</option>
                    {tiposFormulario.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none" />
                </div>
              </div>

              {/* Nome do Responsável */}
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  Nome do Responsável
                </label>
                <input
                  type="text"
                  value={nomeResponsavel}
                  onChange={(e) => setNomeResponsavel(e.target.value)}
                  placeholder="Digite o nome completo"
                  className="w-full touch-target px-4 rounded-xl bg-secondary border-0 border-b-2 border-transparent focus:border-primary focus:outline-none text-base transition-colors"
                />
              </div>

              {/* Upload */}
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  Arquivo (PDF ou Imagem)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={(e) => {
                      e.preventDefault();
                      setError("");
                      cameraRef.current?.click();
                    }}
                    className="touch-target bg-primary text-primary-foreground rounded-xl flex flex-col items-center justify-center gap-1 text-xs font-bold hover:brightness-110 transition-all px-1"
                  >
                    <Camera className="w-5 h-5" />
                    Foto
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={(e) => {
                      e.preventDefault();
                      setError("");
                      setShowScanner(true);
                    }}
                    className="touch-target bg-foreground text-background rounded-xl flex flex-col items-center justify-center gap-1 text-xs font-bold hover:brightness-110 transition-all px-1"
                  >
                    <ScanLine className="w-5 h-5" />
                    Escanear
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={(e) => {
                      e.preventDefault();
                      setError("");
                      galleryRef.current?.click();
                    }}
                    className="touch-target bg-secondary text-foreground rounded-xl flex flex-col items-center justify-center gap-1 text-xs font-bold hover:brightness-95 transition-all border border-border px-1"
                  >
                    <Upload className="w-5 h-5" />
                    Arquivo
                  </motion.button>
                </div>
                <input
                  ref={cameraRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <input
                  ref={galleryRef}
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={handleFileChange}
                  className="hidden"
                />
                {arquivo && (
                  <div className="mt-2 relative overflow-hidden rounded-lg">
                    {/* Miniatura do documento digitalizado em A4 */}
                    {scanPreviewUrl ? (
                      <div
                        className="mx-auto bg-secondary rounded-xl overflow-hidden mb-2 border border-border shadow-sm p-1"
                        style={{ aspectRatio: "210 / 297", maxWidth: "230px" }}
                      >
                        <img
                          src={scanPreviewUrl}
                          alt="Documento digitalizado em A4"
                          className="w-full h-full object-contain rounded-lg"
                        />
                      </div>
                    ) : arquivo.type.startsWith("image/") ? (
                      <div
                        className="mx-auto bg-secondary rounded-xl overflow-hidden mb-2 border border-border shadow-sm p-1"
                        style={{ aspectRatio: "210 / 297", maxWidth: "230px" }}
                      >
                        <img
                          src={URL.createObjectURL(arquivo)}
                          alt="Pré-visualização"
                          className="w-full h-full object-contain rounded-lg"
                        />
                      </div>
                    ) : null}

                    <div
                      className={`flex items-center gap-2 text-sm text-foreground px-3 py-2.5 rounded-xl ${
                        scanComplete
                          ? "bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-900/50"
                          : "bg-secondary"
                      } transition-colors duration-300`}
                    >
                      {isScanning ? (
                        <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" />
                      ) : scanComplete ? (
                        <Check className="w-4 h-4 text-green-600 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-primary shrink-0" />
                      )}

                      <div className="flex-1 min-w-0">
                        <span className="truncate block font-medium text-xs sm:text-sm">
                          {arquivo.name}
                        </span>
                        {isScanning && scanProgressMsg && (
                          <span className="text-[11px] text-primary font-normal block truncate">
                            {scanProgressMsg}
                          </span>
                        )}
                      </div>

                      {scanComplete && (
                        <span className="ml-auto text-[11px] font-bold text-green-700 dark:text-green-300 bg-green-100 dark:bg-green-900/60 px-2 py-0.5 rounded-full whitespace-nowrap">
                          PDF A4 Pronto ✓
                        </span>
                      )}
                    </div>

                    {/* Scanning bar animation */}
                    {isScanning && (
                      <motion.div
                        initial={{ x: "-100%" }}
                        animate={{ x: "100%" }}
                        transition={{
                          duration: 1.2,
                          repeat: Infinity,
                          ease: "linear",
                        }}
                        className="absolute top-0 left-0 w-full h-full pointer-events-none"
                      >
                        <div className="w-1/3 h-full bg-gradient-to-r from-transparent via-primary/30 to-transparent" />
                      </motion.div>
                    )}
                  </div>
                )}
              </div>

              {error && (
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="text-destructive text-sm font-medium"
                >
                  {error}
                </motion.p>
              )}

              <motion.button
                type="submit"
                whileTap={{ scale: 0.96 }}
                disabled={isUploading || deadlineStatus.blocked}
                className={`w-full touch-target font-bold rounded-xl text-base sm:text-lg flex items-center justify-center gap-2 transition-all ${
                  deadlineStatus.blocked
                    ? "bg-destructive/15 text-destructive border border-destructive/30 cursor-not-allowed"
                    : "bg-primary text-primary-foreground hover:brightness-110 disabled:opacity-70"
                }`}
              >
                {deadlineStatus.blocked ? (
                  <>
                    <Lock className="w-5 h-5" />
                    ENVIO BLOQUEADO (PRAZO ENCERRADO)
                  </>
                ) : isUploading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    ENVIANDO...
                  </>
                ) : (
                  <>
                    <Upload className="w-5 h-5" />
                    ENVIAR DOCUMENTO
                  </>
                )}
              </motion.button>
            </motion.form>
          )}
        </AnimatePresence>

        {/* Baixar Formulários */}
        <div className="bg-card rounded-2xl card-shadow p-6 mt-4">
            <h2 className="text-lg font-bold text-primary mb-3 flex items-center gap-2">
              <Download className="w-5 h-5" />
              Baixar Formulários
            </h2>
            <p className="text-muted-foreground text-sm mb-3">
              Selecione a categoria para filtrar os documentos disponíveis.
            </p>

            {/* Filtro por categoria */}
            {(() => {
              const categorias = [...new Set(documentosAdmin.map((d) => d.categoria).filter(Boolean))];
              return categorias.length > 0 ? (
                <div className="flex flex-wrap gap-2 mb-3">
                  <button
                    onClick={() => setCategoriaFiltro("")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      categoriaFiltro === ""
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary text-foreground hover:bg-muted"
                    }`}
                  >
                    Todos
                  </button>
                  {categorias.map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setCategoriaFiltro(cat)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        categoriaFiltro === cat
                          ? "bg-primary text-primary-foreground"
                          : "bg-secondary text-foreground hover:bg-muted"
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              ) : null;
            })()}

            <div className="space-y-2">
              {documentosAdmin.length === 0 && (
                <p className="text-muted-foreground text-sm">Nenhum formulário disponível no momento.</p>
              )}
              {documentosAdmin
                .filter((doc) => !categoriaFiltro || doc.categoria === categoriaFiltro)
                .map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between bg-secondary/70 border-l-4 border-l-primary rounded-xl p-4 gap-4"
                  >
                    <div className="flex items-start gap-3 flex-1">
                      <div className="p-2 bg-primary/10 rounded-lg shrink-0 mt-0.5">
                        <FileText className="w-5 h-5 text-primary" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className="text-base font-bold text-foreground break-words leading-tight block">
                          {doc.nome}
                        </span>
                        {doc.categoria && (
                          <span className="inline-block mt-1.5 px-2 py-0.5 bg-background rounded text-xs font-medium text-muted-foreground">
                            {doc.categoria}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        try {
                          await downloadAsPdf(doc.arquivo_url, doc.nome);
                        } catch {
                          window.open(doc.arquivo_url, "_blank");
                        }
                      }}
                      className="w-full sm:w-auto touch-target bg-primary hover:bg-primary/95 text-primary-foreground rounded-xl px-4 py-3 flex items-center justify-center gap-2 text-sm font-bold shadow-sm transition-all"
                    >
                      <Download className="w-5 h-5" />
                      BAIXAR DOCUMENTO
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </>
        )}
      </div>
    </div>
  );
};

export default UserArea;
