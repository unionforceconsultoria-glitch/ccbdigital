import React, { useCallback, useEffect, useRef, useState } from "react";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import { X, Camera, AlertCircle, ImagePlus, Loader2, RefreshCw } from "lucide-react";

interface BarcodeScannerModalProps {
  onScan: (code: string) => void;
  onClose: () => void;
}

const FORMATS = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.UPC_EAN_EXTENSION,
  Html5QrcodeSupportedFormats.DATA_MATRIX,
  Html5QrcodeSupportedFormats.PDF_417,
];

function codigoFoiLido(code: string): boolean {
  return code.trim().length > 0;
}

function buildScannerConfig(withConstraints: boolean) {
  const base = {
    fps: 12,
    // Faixa retangular estreita: captura apenas o código apontado no centro
    // e evita ler etiquetas vizinhas próximas (acima ou abaixo).
    qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
      width: Math.min(viewfinderWidth - 20, Math.max(200, Math.floor(viewfinderWidth * 0.86))),
      height: Math.min(86, Math.max(58, Math.floor(viewfinderHeight * 0.22))),
    }),
    disableFlip: true,
  };

  if (!withConstraints) return base;

  return {
    ...base,
    videoConstraints: {
      facingMode: "environment",
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
  };
}

function describeCameraError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || "");
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return "A câmera exige acesso seguro (HTTPS). Use o link HTTPS do site ou leia o código por uma foto abaixo.";
  }
  if (/NotAllowedError|Permission|denied/i.test(msg)) {
    return "Permissão da câmera negada no navegador. Libere a câmera nas configurações do site ou use 'Ler o código por uma foto' abaixo.";
  }
  if (/NotFoundError|Requested device not found|no camera/i.test(msg)) {
    return "Nenhuma câmera foi encontrada neste dispositivo. Use 'Ler o código por uma foto' ou a busca manual.";
  }
  if (/NotReadableError|TrackStartError|in use/i.test(msg)) {
    return "A câmera está sendo usada por outro aplicativo. Feche o outro app e toque em 'Tentar abrir câmera novamente'.";
  }
  return "Não foi possível abrir a câmera. Verifique a permissão do navegador, tente ler por uma foto ou use a busca manual.";
}

const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({ onScan, onClose }) => {
  const containerId = useRef(`qr-reader-${Math.random().toString(36).slice(2, 8)}`);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onScanRef = useRef(onScan);
  const activeRef = useRef(true);
  const scannedRef = useRef(false);
  const lastReadRef = useRef("");
  const repeatedReadsRef = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [startingCamera, setStartingCamera] = useState(true);
  const [readingPhoto, setReadingPhoto] = useState(false);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  const stopSafely = useCallback(async (scanner: Html5Qrcode | null) => {
    if (!scanner) return;
    try {
      if (scanner.isScanning) {
        await scanner.stop();
      }
    } catch {
      /* ignora se já parado */
    }
  }, []);

  const startCamera = useCallback(
    async (requireRepeatedReads: boolean) => {
      const scanner = scannerRef.current;
      if (!scanner || !activeRef.current || scannedRef.current) return;

      setError(null);
      setStartingCamera(true);

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setStartingCamera(false);
        setError("Este navegador não suporta abertura direta da câmera. Use 'Ler o código por uma foto' abaixo.");
        return;
      }

      const handleSuccess = (decodedText: string) => {
        if (!activeRef.current || scannedRef.current || !codigoFoiLido(decodedText)) return;

        if (requireRepeatedReads) {
          // Exige duas leituras idênticas para evitar aceitar um frame incompleto.
          if (lastReadRef.current === decodedText) {
            repeatedReadsRef.current += 1;
          } else {
            lastReadRef.current = decodedText;
            repeatedReadsRef.current = 1;
          }
          if (repeatedReadsRef.current < 2) return;
        }

        scannedRef.current = true;
        const codigoCompleto = decodedText.trim();
        void stopSafely(scanner).finally(() => {
          if (activeRef.current) onScanRef.current(codigoCompleto);
        });
      };

      const noop = () => {
        /* Ignora frames sem leitura. */
      };

      try {
        await stopSafely(scanner);

        // Tentativa 1: câmera traseira (sempre apenas 1 chave em cameraIdOrConfig conforme exige html5-qrcode)
        try {
          await scanner.start(
            { facingMode: "environment" },
            buildScannerConfig(true),
            handleSuccess,
            noop,
          );
          if (!activeRef.current) await stopSafely(scanner);
          return;
        } catch (firstErr) {
          if (!activeRef.current) return;
          const msg = firstErr instanceof Error ? firstErr.message : String(firstErr || "");
          if (/NotAllowedError|Permission|denied/i.test(msg)) {
            throw firstErr;
          }
        }

        // Tentativa 2: câmera traseira com configuração mínima (compatibilidade com aparelhos antigos/iOS)
        try {
          await scanner.start(
            { facingMode: "environment" },
            buildScannerConfig(false),
            handleSuccess,
            noop,
          );
          if (!activeRef.current) await stopSafely(scanner);
          return;
        } catch {
          if (!activeRef.current) return;
        }

        // Tentativa 3: seleciona explicitamente o deviceId da câmera traseira via getCameras()
        const cameras = await Html5Qrcode.getCameras();
        if (!cameras || cameras.length === 0) {
          throw new Error("NotFoundError");
        }
        const rearCamera =
          cameras.find((c) => /back|rear|traseira|environment/i.test(c.label)) ||
          cameras[cameras.length - 1]!;

        await scanner.start(
          rearCamera.id,
          buildScannerConfig(false),
          handleSuccess,
          noop,
        );
        if (!activeRef.current) await stopSafely(scanner);
      } catch (err) {
        if (!activeRef.current) return;
        console.error("Erro câmera:", err);
        setError(describeCameraError(err));
      } finally {
        if (activeRef.current) setStartingCamera(false);
      }
    },
    [stopSafely],
  );

  useEffect(() => {
    activeRef.current = true;
    scannedRef.current = false;
    lastReadRef.current = "";
    repeatedReadsRef.current = 0;

    const scanner = new Html5Qrcode(containerId.current, {
      formatsToSupport: FORMATS,
      useBarCodeDetectorIfSupported: true,
      verbose: false,
    });
    scannerRef.current = scanner;

    void startCamera(true);

    return () => {
      activeRef.current = false;
      void stopSafely(scanner).finally(() => {
        try {
          scanner.clear();
        } catch {
          /* ignora se já limpo */
        }
      });
    };
  }, [startCamera, stopSafely]);

  const lerCodigoPorFoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = event.currentTarget;
    const file = inputEl.files?.[0];
    if (!file || !scannerRef.current) return;

    setError(null);
    setReadingPhoto(true);
    const scanner = scannerRef.current;

    try {
      await stopSafely(scanner);
      // A foto é processada em resolução maior que um frame da câmera e o
      // retorno da biblioteca contém o texto completo, sem cortar prefixos.
      const decodedText = await scanner.scanFile(file, false);
      if (!codigoFoiLido(decodedText)) throw new Error("Código vazio");
      scannedRef.current = true;
      onScanRef.current(decodedText.trim());
    } catch (err) {
      console.error("Erro ao ler código por foto:", err);
      setError(
        "Não foi possível ler o código nessa foto. Tire outra foto com a etiqueta inteira, nítida e bem iluminada, ou digite o código na busca manual.",
      );
      if (!scannedRef.current && activeRef.current) {
        await startCamera(false);
      }
    } finally {
      inputEl.value = "";
      setReadingPhoto(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-foreground/90 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-[440px] bg-card rounded-2xl overflow-hidden card-shadow-lg max-h-full overflow-y-auto">
        <div className="bg-primary px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-primary-foreground font-bold text-sm">
            <Camera className="w-5 h-5" />
            Leitura da Etiqueta Completa
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-primary-foreground/80 hover:text-primary-foreground p-1"
            aria-label="Fechar leitor"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {error && (
            <div className="bg-destructive/10 text-destructive rounded-xl p-4 text-sm space-y-2.5">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <p>{error}</p>
              </div>
              <button
                type="button"
                onClick={() => void startCamera(true)}
                className="w-full py-2 px-3 rounded-lg bg-destructive text-destructive-foreground font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                TENTAR ABRIR CÂMERA NOVAMENTE
              </button>
            </div>
          )}

          <div className="relative w-full rounded-xl overflow-hidden bg-foreground/10 min-h-[200px]">
            <div id={containerId.current} className="w-full" />
            {!startingCamera && !error && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-[82%] h-0.5 bg-red-500/80 shadow-[0_0_6px_rgba(239,68,68,0.85)]" />
              </div>
            )}
            {startingCamera && !error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/70 text-foreground text-xs font-semibold">
                <Loader2 className="w-6 h-6 animate-spin text-primary" />
                Abrindo câmera...
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground text-center">
            Enquadre apenas 1 código de barras dentro do retângulo central. Outras etiquetas próximas ficam fora da área de leitura para evitar erros.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={lerCodigoPorFoto}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={readingPhoto}
            className="w-full touch-target bg-secondary text-foreground font-bold rounded-xl text-sm flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {readingPhoto ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImagePlus className="w-5 h-5" />}
            {readingPhoto ? "LENDO A FOTO..." : "LER O CÓDIGO POR UMA FOTO"}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full touch-target border border-border bg-card text-foreground font-bold rounded-xl text-sm"
          >
            FECHAR CÂMERA
          </button>
        </div>
      </div>
    </div>
  );
};

export default BarcodeScannerModal;
