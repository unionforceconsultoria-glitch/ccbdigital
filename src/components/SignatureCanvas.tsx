import React, { useRef, useState, useEffect, useCallback } from "react";
import { Eraser, PenTool, Type } from "lucide-react";

interface SignatureCanvasProps {
  label: string;
  signerName?: string;
  value: string | null;
  onChange: (dataUrl: string | null) => void;
}

/**
 * Gera uma imagem PNG transparente a partir de um nome digitado em estilo manuscrito.
 */
function renderTypedSignatureDataUrl(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return null;

  const canvas = document.createElement("canvas");
  canvas.width = 520;
  canvas.height = 120;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Ajusta tamanho da fonte para caber confortavelmente na largura
  let fontSize = 44;
  do {
    ctx.font = `italic ${fontSize}px "Brush Script MT", "Segoe Script", "Apple Chancery", Georgia, cursive`;
    if (ctx.measureText(trimmed).width <= canvas.width - 32 || fontSize <= 20) {
      break;
    }
    fontSize -= 2;
  } while (fontSize > 20);

  ctx.fillStyle = "#111827";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(trimmed, canvas.width / 2, canvas.height / 2);

  return canvas.toDataURL("image/png");
}

export const SignatureCanvas: React.FC<SignatureCanvasProps> = ({
  label,
  signerName = "",
  value,
  onChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawingRef = useRef(false);
  const hasStrokeRef = useRef(false);
  const [mode, setMode] = useState<"draw" | "type">("draw");
  const [typedName, setTypedName] = useState(signerName);
  const [hasDrawing, setHasDrawing] = useState(false);

  // Sincroniza nome sugerido quando estiver no modo "Digitar nome" e o usuário ainda não editou manualmente
  useEffect(() => {
    if (signerName && !typedName) {
      setTypedName(signerName);
    }
  }, [signerName]);

  // Atualiza a assinatura automática quando muda para o modo "type" ou digita o nome
  useEffect(() => {
    if (mode === "type") {
      onChange(renderTypedSignatureDataUrl(typedName));
    }
  }, [mode, typedName]);

  const getPointerPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode !== "draw") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getPointerPos(e);
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111827";
    ctx.beginPath();
    ctx.moveTo(x, y);
    isDrawingRef.current = true;
    hasStrokeRef.current = true;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || mode !== "draw") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { x, y } = getPointerPos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const finishStroke = useCallback(() => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas || !hasStrokeRef.current) return;
    setHasDrawing(true);
    onChange(canvas.toDataURL("image/png"));
  }, [onChange]);

  const clearSignature = () => {
    if (mode === "draw") {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      hasStrokeRef.current = false;
      setHasDrawing(false);
      onChange(null);
    } else {
      setTypedName("");
      onChange(null);
    }
  };

  const switchMode = (nextMode: "draw" | "type") => {
    setMode(nextMode);
    if (nextMode === "draw") {
      if (hasDrawing && canvasRef.current) {
        onChange(canvasRef.current.toDataURL("image/png"));
      } else {
        onChange(null);
      }
    } else {
      const initial = typedName || signerName;
      if (!typedName && signerName) setTypedName(signerName);
      onChange(renderTypedSignatureDataUrl(initial));
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-border bg-secondary/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-foreground">{label}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => switchMode("draw")}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
              mode === "draw"
                ? "bg-primary text-primary-foreground"
                : "bg-background text-muted-foreground hover:text-foreground border border-border"
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            Desenhar
          </button>
          <button
            type="button"
            onClick={() => switchMode("type")}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
              mode === "type"
                ? "bg-primary text-primary-foreground"
                : "bg-background text-muted-foreground hover:text-foreground border border-border"
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            Via Nome
          </button>
          <button
            type="button"
            onClick={clearSignature}
            className="px-2 py-1 rounded-lg text-xs font-medium text-muted-foreground hover:text-destructive hover:bg-destructive/10 flex items-center gap-1 transition-colors"
            title="Limpar assinatura"
          >
            <Eraser className="w-3.5 h-3.5" />
            Limpar
          </button>
        </div>
      </div>

      {mode === "draw" ? (
        <div className="relative bg-white rounded-lg border border-dashed border-border overflow-hidden">
          <canvas
            ref={canvasRef}
            width={520}
            height={140}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
            className="w-full h-28 touch-none cursor-crosshair block"
          />
          {!hasDrawing && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-muted-foreground/60">
              Assine aqui com o dedo ou mouse
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <input
            type="text"
            value={typedName}
            onChange={(e) => setTypedName(e.target.value)}
            placeholder="Digite o nome para assinatura"
            className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm focus:border-primary focus:outline-none"
          />
          {value && (
            <div className="bg-white rounded-lg border border-border p-2 flex items-center justify-center h-16">
              <img
                src={value}
                alt="Pré-visualização da assinatura"
                className="max-h-12 object-contain"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
