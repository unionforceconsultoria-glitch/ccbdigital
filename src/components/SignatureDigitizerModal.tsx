import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Crop,
  Eraser,
  ImagePlus,
  Loader2,
  PenTool,
  RotateCw,
  ScanLine,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Maximize2,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  canvasToPngFile,
  computeInkBounds,
  loadImageElement,
  renderDigitizedSignatureCanvas,
  type SignatureCropRect,
  type SignatureInkColor,
  type SignatureStrokeWeight,
} from "@/lib/signatureDigitizer";

export interface SignatureDigitizerResult {
  file: File;
  previewUrl: string;
}

interface SignatureDigitizerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialSource?: File | string | null;
  initialTab?: "photo" | "draw";
  onConfirm: (result: SignatureDigitizerResult) => void;
}

type DragMode = "move" | "nw" | "ne" | "sw" | "se" | null;

const FULL_CROP: SignatureCropRect = { x: 0.05, y: 0.15, width: 0.9, height: 0.7 };
const MIN_CROP_SIZE = 0.08;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

const SignatureDigitizerModal: React.FC<SignatureDigitizerModalProps> = ({
  open,
  onOpenChange,
  initialSource = null,
  initialTab = "photo",
  onConfirm,
}) => {
  const [activeTab, setActiveTab] = useState<"photo" | "draw">(initialTab);
  const [source, setSource] = useState<File | string | null>(initialSource);
  const [rotatedPreviewUrl, setRotatedPreviewUrl] = useState<string | null>(null);
  const [loadingSource, setLoadingSource] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [crop, setCrop] = useState<SignatureCropRect>(FULL_CROP);
  const [sensitivity, setSensitivity] = useState<number>(55);
  const [inkColor, setInkColor] = useState<SignatureInkColor>("black");
  const [strokeWeight, setStrokeWeight] = useState<SignatureStrokeWeight>("normal");
  const [removeHorizontalLines, setRemoveHorizontalLines] = useState<boolean>(false);

  const [digitizedUrl, setDigitizedUrl] = useState<string | null>(null);
  const [hasInk, setHasInk] = useState<boolean>(false);
  const [confirming, setConfirming] = useState<boolean>(false);

  // Drawing pad state
  const [drawColor, setDrawColor] = useState<"black" | "blue">("black");
  const [hasDrawnInk, setHasDrawnInk] = useState<boolean>(false);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  // Refs for image processing & crop interaction
  const loadedImgRef = useRef<HTMLImageElement | null>(null);
  const loadedCleanupRef = useRef<(() => void) | null>(null);
  const cropStageRef = useRef<HTMLDivElement | null>(null);
  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const dragStateRef = useRef<{
    mode: DragMode;
    startClientX: number;
    startClientY: number;
    startCrop: SignatureCropRect;
  }>({
    mode: null,
    startClientX: 0,
    startClientY: 0,
    startCrop: FULL_CROP,
  });

  // Reset state whenever the modal opens with a new source/tab
  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setSource(initialSource ?? null);
    setRotation(0);
    setCrop(FULL_CROP);
    setSensitivity(55);
    setInkColor("black");
    setStrokeWeight("normal");
    setRemoveHorizontalLines(false);
    setLoadError(null);
    setHasDrawnInk(false);
  }, [open, initialSource, initialTab]);

  // Load source image into HTMLImageElement
  useEffect(() => {
    if (!open || !source) {
      loadedCleanupRef.current?.();
      loadedCleanupRef.current = null;
      loadedImgRef.current = null;
      setRotatedPreviewUrl(null);
      setDigitizedUrl(null);
      setHasInk(false);
      return;
    }

    let cancelled = false;
    setLoadingSource(true);
    setLoadError(null);

    loadImageElement(source)
      .then(({ img, cleanup }) => {
        if (cancelled) {
          cleanup();
          return;
        }
        loadedCleanupRef.current?.();
        loadedImgRef.current = img;
        loadedCleanupRef.current = cleanup;
        setLoadingSource(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadingSource(false);
        setLoadError(
          err?.message ||
            "Não foi possível abrir esta imagem. Envie novamente a foto da assinatura.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [open, source]);

  // Cleanup object URL on unmount
  useEffect(() => {
    return () => {
      loadedCleanupRef.current?.();
    };
  }, []);

  // Render rotated source preview for the crop stage
  useEffect(() => {
    const img = loadedImgRef.current;
    if (!img || loadingSource) {
      setRotatedPreviewUrl(null);
      return;
    }

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const rotW = rotation === 90 || rotation === 270 ? natH : natW;
    const rotH = rotation === 90 || rotation === 270 ? natW : natH;
    const scale = Math.min(1, 900 / Math.max(rotW, rotH));
    const w = Math.max(1, Math.round(rotW * scale));
    const h = Math.max(1, Math.round(rotH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.translate(w / 2, h / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    const drawW = rotation === 90 || rotation === 270 ? h : w;
    const drawH = rotation === 90 || rotation === 270 ? w : h;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

    setRotatedPreviewUrl(canvas.toDataURL("image/jpeg", 0.88));
  }, [rotation, loadingSource, source]);

  // Run live signature digitization whenever crop/options change (debounced slightly for smooth dragging)
  useEffect(() => {
    const img = loadedImgRef.current;
    if (!open || activeTab !== "photo" || !img || loadingSource) {
      return;
    }

    const timer = window.setTimeout(() => {
      try {
        const { canvas, hasInk: detected } = renderDigitizedSignatureCanvas(img, {
          crop,
          rotation,
          sensitivity,
          inkColor,
          strokeWeight,
          removeHorizontalLines,
          forceReprocess: true,
          maxWidth: 800,
          maxHeight: 300,
        });
        setHasInk(detected);
        setDigitizedUrl(detected ? canvas.toDataURL("image/png") : null);
      } catch (err) {
        console.error("Erro na prévia da digitalização:", err);
        setHasInk(false);
        setDigitizedUrl(null);
      }
    }, 45);

    return () => window.clearTimeout(timer);
  }, [
    open,
    activeTab,
    loadingSource,
    source,
    crop,
    rotation,
    sensitivity,
    inkColor,
    strokeWeight,
    removeHorizontalLines,
  ]);

  // Crop pointer handlers
  const beginCropDrag = (mode: DragMode, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCrop: { ...crop },
    };
  };

  const onCropPointerMove = (e: React.PointerEvent) => {
    const { mode, startClientX, startClientY, startCrop } = dragStateRef.current;
    if (!mode || !cropStageRef.current) return;

    const rect = cropStageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = (e.clientX - startClientX) / rect.width;
    const dy = (e.clientY - startClientY) / rect.height;

    if (mode === "move") {
      const nextX = clamp(startCrop.x + dx, 0, 1 - startCrop.width);
      const nextY = clamp(startCrop.y + dy, 0, 1 - startCrop.height);
      setCrop({ ...startCrop, x: nextX, y: nextY });
      return;
    }

    let left = startCrop.x;
    let top = startCrop.y;
    let right = startCrop.x + startCrop.width;
    let bottom = startCrop.y + startCrop.height;

    if (mode === "nw" || mode === "sw") {
      left = clamp(startCrop.x + dx, 0, right - MIN_CROP_SIZE);
    }
    if (mode === "ne" || mode === "se") {
      right = clamp(startCrop.x + startCrop.width + dx, left + MIN_CROP_SIZE, 1);
    }
    if (mode === "nw" || mode === "ne") {
      top = clamp(startCrop.y + dy, 0, bottom - MIN_CROP_SIZE);
    }
    if (mode === "sw" || mode === "se") {
      bottom = clamp(startCrop.y + startCrop.height + dy, top + MIN_CROP_SIZE, 1);
    }

    setCrop({
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    });
  };

  const endCropDrag = () => {
    dragStateRef.current.mode = null;
  };

  const handlePickNewPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Selecione uma imagem PNG, JPG ou WEBP.");
      return;
    }
    setSource(file);
    setRotation(0);
    setCrop(FULL_CROP);
    setLoadError(null);
  };

  // Drawing pad helpers
  const clearDrawCanvas = useCallback(() => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawnInk(false);
  }, []);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleDrawPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    isDrawingRef.current = true;
    lastPointRef.current = pt;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = drawColor === "blue" ? "#10347A" : "#111827";
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
    ctx.fill();
    setHasDrawnInk(true);
  };

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !lastPointRef.current) return;
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const pt = getCanvasPoint(e);
    ctx.strokeStyle = drawColor === "blue" ? "#10347A" : "#111827";
    ctx.lineWidth = 4.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPointRef.current = pt;
    setHasDrawnInk(true);
  };

  const handleDrawPointerUp = () => {
    isDrawingRef.current = false;
    lastPointRef.current = null;
  };

  const handleConfirm = async () => {
    setConfirming(true);
    try {
      if (activeTab === "photo") {
        const img = loadedImgRef.current;
        if (!img) {
          toast.error("Selecione a foto da assinatura primeiro.");
          return;
        }
        const { canvas, hasInk: detected } = renderDigitizedSignatureCanvas(img, {
          crop,
          rotation,
          sensitivity,
          inkColor,
          strokeWeight,
          removeHorizontalLines,
          forceReprocess: true,
          maxWidth: 900,
          maxHeight: 340,
        });
        if (!detected) {
          toast.error("Nenhum traço de assinatura encontrado. Ajuste o recorte ou a sensibilidade.");
          return;
        }
        const file = await canvasToPngFile(canvas, "assinatura-digitalizada.png");
        const previewUrl = canvas.toDataURL("image/png");
        onConfirm({ file, previewUrl });
        onOpenChange(false);
        return;
      }

      // Draw tab
      const canvas = drawCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const bounds = computeInkBounds(imgData.data, canvas.width, canvas.height, 20);
      if (!bounds) {
        toast.error("Faça sua assinatura no quadro acima antes de salvar.");
        return;
      }

      const pad = 16;
      const trimX = Math.max(0, bounds.minX - pad);
      const trimY = Math.max(0, bounds.minY - pad);
      const trimW = Math.min(canvas.width - trimX, bounds.maxX - bounds.minX + 1 + pad * 2);
      const trimH = Math.min(canvas.height - trimY, bounds.maxY - bounds.minY + 1 + pad * 2);

      const trimmed = document.createElement("canvas");
      trimmed.width = trimW;
      trimmed.height = trimH;
      const tCtx = trimmed.getContext("2d");
      if (!tCtx) return;
      tCtx.drawImage(canvas, trimX, trimY, trimW, trimH, 0, 0, trimW, trimH);

      const file = await canvasToPngFile(trimmed, "assinatura-digitalizada.png");
      const previewUrl = trimmed.toDataURL("image/png");
      onConfirm({ file, previewUrl });
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível digitalizar a assinatura.");
    } finally {
      setConfirming(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-primary">
            <Sparkles className="w-5 h-5" />
            Digitalizar Assinatura
          </DialogTitle>
          <DialogDescription>
            Recorte apenas a assinatura desejada para remover o fundo da foto e deixar somente o traço limpo no formulário 14.8.
          </DialogDescription>
        </DialogHeader>

        {/* Seletor de modo */}
        <div className="grid grid-cols-2 gap-2 bg-secondary p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab("photo")}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === "photo"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ScanLine className="w-4 h-4" />
            Digitalizar Foto
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("draw")}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === "draw"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <PenTool className="w-4 h-4" />
            Assinar na Tela
          </button>
        </div>

        <input
          ref={filePickerRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={handlePickNewPhoto}
          className="hidden"
        />

        {activeTab === "photo" ? (
          <div className="space-y-4">
            {!source ? (
              <button
                type="button"
                onClick={() => filePickerRef.current?.click()}
                className="w-full py-10 px-4 rounded-2xl border-2 border-dashed border-primary/30 bg-secondary/40 hover:bg-secondary/70 transition-colors flex flex-col items-center justify-center gap-2 text-center"
              >
                <ImagePlus className="w-8 h-8 text-primary" />
                <span className="text-sm font-bold text-foreground">
                  Selecionar foto da assinatura
                </span>
                <span className="text-xs text-muted-foreground max-w-sm">
                  Pode enviar uma foto do papel mesmo que tenha mais de uma assinatura ou textos — você seleciona apenas a assinatura desejada.
                </span>
              </button>
            ) : loadingSource ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="w-6 h-6 animate-spin text-primary" />
                Carregando imagem para digitalização...
              </div>
            ) : loadError ? (
              <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive space-y-2">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  {loadError}
                </p>
                <button
                  type="button"
                  onClick={() => filePickerRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-background border border-border text-foreground font-semibold"
                >
                  Escolher outra foto
                </button>
              </div>
            ) : (
              <>
                {/* 1. Área de recorte da foto */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Crop className="w-3.5 h-3.5 text-primary" />
                      1. Selecione somente a assinatura na foto
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270))
                        }
                        className="px-2.5 py-1 rounded-lg bg-secondary hover:bg-muted text-[11px] font-semibold flex items-center gap-1"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        Girar
                      </button>
                      <button
                        type="button"
                        onClick={() => setCrop({ x: 0, y: 0, width: 1, height: 1 })}
                        className="px-2.5 py-1 rounded-lg bg-secondary hover:bg-muted text-[11px] font-semibold flex items-center gap-1"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                        Tudo
                      </button>
                      <button
                        type="button"
                        onClick={() => filePickerRef.current?.click()}
                        className="px-2.5 py-1 rounded-lg bg-secondary hover:bg-muted text-[11px] font-semibold flex items-center gap-1"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        Trocar foto
                      </button>
                    </div>
                  </div>

                  {rotatedPreviewUrl && (
                    <div className="flex justify-center bg-slate-900/90 rounded-xl p-2 overflow-hidden">
                      <div
                        ref={cropStageRef}
                        className="relative inline-block select-none touch-none max-w-full"
                        onPointerMove={onCropPointerMove}
                        onPointerUp={endCropDrag}
                        onPointerCancel={endCropDrag}
                      >
                        <img
                          src={rotatedPreviewUrl}
                          alt="Foto da assinatura para recorte"
                          draggable={false}
                          className="block max-h-[260px] max-w-full w-auto h-auto rounded pointer-events-none"
                        />

                        {/* Área escurecida fora do recorte */}
                        <div
                          className="absolute inset-0 pointer-events-none"
                          style={{
                            background: "rgba(15, 23, 42, 0.48)",
                            clipPath: `polygon(
                              0% 0%, 100% 0%, 100% 100%, 0% 100%,
                              0% ${crop.y * 100}%,
                              ${crop.x * 100}% ${crop.y * 100}%,
                              ${crop.x * 100}% ${(crop.y + crop.height) * 100}%,
                              ${(crop.x + crop.width) * 100}% ${(crop.y + crop.height) * 100}%,
                              ${(crop.x + crop.width) * 100}% ${crop.y * 100}%,
                              0% ${crop.y * 100}%
                            )`,
                          }}
                        />

                        {/* Retângulo de seleção arrastável */}
                        <div
                          onPointerDown={(e) => beginCropDrag("move", e)}
                          className="absolute border-2 border-primary bg-transparent cursor-move shadow-[0_0_0_1px_rgba(255,255,255,0.75)]"
                          style={{
                            left: `${crop.x * 100}%`,
                            top: `${crop.y * 100}%`,
                            width: `${crop.width * 100}%`,
                            height: `${crop.height * 100}%`,
                          }}
                        >
                          {/* Cantos para redimensionar */}
                          {(
                            [
                              { mode: "nw", cls: "-top-2 -left-2 cursor-nwse-resize" },
                              { mode: "ne", cls: "-top-2 -right-2 cursor-nesw-resize" },
                              { mode: "sw", cls: "-bottom-2 -left-2 cursor-nesw-resize" },
                              { mode: "se", cls: "-bottom-2 -right-2 cursor-nwse-resize" },
                            ] as const
                          ).map((handle) => (
                            <div
                              key={handle.mode}
                              onPointerDown={(e) => beginCropDrag(handle.mode, e)}
                              className={`absolute w-5 h-5 rounded-full bg-primary border-2 border-white shadow ${handle.cls}`}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    Arraste o retângulo ou os pontos azuis nos cantos para enquadrar apenas a assinatura, deixando de fora textos, linhas extras ou outras assinaturas.
                  </p>
                </div>

                {/* 2. Prévia digitalizada (somente traço) */}
                <div className="space-y-2">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-primary" />
                    2. Resultado digitalizado (sem fundo de foto)
                  </span>

                  <div className="rounded-xl border border-border bg-white p-4 flex flex-col items-center justify-center min-h-[126px]">
                    {hasInk && digitizedUrl ? (
                      <>
                        <img
                          src={digitizedUrl}
                          alt="Assinatura digitalizada"
                          className="max-h-20 max-w-full object-contain"
                        />
                        <div className="w-56 border-t border-slate-400 mt-1.5 pt-1 text-center text-[10px] font-medium text-slate-600">
                          Membro do Conselho
                        </div>
                      </>
                    ) : (
                      <div className="text-center text-xs text-amber-700 flex flex-col items-center gap-1">
                        <AlertTriangle className="w-5 h-5 text-amber-600" />
                        <span>
                          Nenhum traço detectado na área selecionada. Ajuste o recorte ou aumente a sensibilidade abaixo.
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. Ajustes finos */}
                <div className="bg-secondary/60 rounded-xl p-3 space-y-3 border border-border">
                  <div>
                    <div className="flex items-center justify-between text-xs font-semibold mb-1">
                      <span className="text-foreground">Limpeza do fundo / Sensibilidade</span>
                      <span className="text-muted-foreground tabular-nums">{sensitivity}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={90}
                      step={1}
                      value={sensitivity}
                      onChange={(e) => setSensitivity(Number(e.target.value))}
                      className="w-full accent-primary cursor-pointer"
                    />
                    <div className="flex justify-between text-[10px] text-muted-foreground">
                      <span>Remover mais fundo/sombra</span>
                      <span>Manter traços mais claros</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <span className="text-[11px] font-semibold text-muted-foreground block mb-1">
                        Cor do traço
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: "black", label: "Preto" },
                            { id: "blue", label: "Azul" },
                            { id: "original", label: "Original" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setInkColor(opt.id)}
                            className={`py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                              inkColor === opt.id
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-background text-foreground border-border hover:bg-muted"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="text-[11px] font-semibold text-muted-foreground block mb-1">
                        Espessura do traço
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: "thin", label: "Fino" },
                            { id: "normal", label: "Normal" },
                            { id: "bold", label: "Forte" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setStrokeWeight(opt.id)}
                            className={`py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                              strokeWeight === opt.id
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-background text-foreground border-border hover:bg-muted"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={removeHorizontalLines}
                      onChange={(e) => setRemoveHorizontalLines(e.target.checked)}
                      className="w-4 h-4 accent-primary"
                    />
                    Remover linha horizontal impressa sob a assinatura
                  </label>
                </div>
              </>
            )}
          </div>
        ) : (
          /* Aba: Assinar diretamente na tela */
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDrawColor("black")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                    drawColor === "black"
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-foreground border-border"
                  }`}
                >
                  Caneta Preta
                </button>
                <button
                  type="button"
                  onClick={() => setDrawColor("blue")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                    drawColor === "blue"
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-foreground border-border"
                  }`}
                >
                  Caneta Azul
                </button>
              </div>
              <button
                type="button"
                onClick={clearDrawCanvas}
                className="px-3 py-1.5 rounded-lg bg-secondary hover:bg-muted text-xs font-semibold flex items-center gap-1.5"
              >
                <Eraser className="w-3.5 h-3.5" />
                Limpar
              </button>
            </div>

            <div className="relative rounded-xl border-2 border-dashed border-border bg-white overflow-hidden">
              <canvas
                ref={drawCanvasRef}
                width={900}
                height={320}
                onPointerDown={handleDrawPointerDown}
                onPointerMove={handleDrawPointerMove}
                onPointerUp={handleDrawPointerUp}
                onPointerCancel={handleDrawPointerUp}
                className="w-full h-48 sm:h-56 touch-none cursor-crosshair block"
              />
              <div className="pointer-events-none absolute inset-x-10 bottom-8 border-t border-slate-300 text-center pt-1 text-[10px] text-slate-400">
                Assine acima da linha com o dedo ou mouse
              </div>
            </div>
          </div>
        )}

        {/* Rodapé */}
        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="px-4 py-2.5 rounded-xl bg-secondary hover:bg-muted text-xs font-bold text-foreground"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={
              confirming ||
              (activeTab === "photo" ? !hasInk || loadingSource : !hasDrawnInk)
            }
            className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center gap-2 hover:brightness-110 disabled:opacity-50"
          >
            {confirming ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            Usar Assinatura Digitalizada
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default SignatureDigitizerModal;
