import React, { useEffect, useRef, useState } from "react";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import { X, Camera, AlertCircle, ImagePlus, Loader2 } from "lucide-react";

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

const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({ onScan, onClose }) => {
  const containerId = useRef(`qr-reader-${Math.random().toString(36).slice(2, 8)}`);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onScanRef = useRef(onScan);
  const scannedRef = useRef(false);
  const lastReadRef = useRef("");
  const repeatedReadsRef = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [readingPhoto, setReadingPhoto] = useState(false);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    let active = true;
    const scanner = new Html5Qrcode(containerId.current, {
      formatsToSupport: FORMATS,
      useBarCodeDetectorIfSupported: true,
      verbose: false,
    });
    scannerRef.current = scanner;

    scanner
      .start(
        {
          facingMode: "environment",
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        {
          fps: 12,
          // Usa quase toda a largura disponível: códigos de barras longos precisam
          // aparecer por inteiro, sem ficar cortados pela antiga janela fixa de 250 px.
          qrbox: (viewfinderWidth, viewfinderHeight) => ({
            width: Math.floor(viewfinderWidth * 0.94),
            height: Math.min(viewfinderHeight, Math.max(160, Math.floor(viewfinderHeight * 0.62))),
          }),
          aspectRatio: 1.333333,
          disableFlip: true,
        },
        (decodedText) => {
          if (!active || scannedRef.current || !codigoFoiLido(decodedText)) return;

          // Exige duas leituras idênticas para evitar aceitar um frame incompleto.
          if (lastReadRef.current === decodedText) {
            repeatedReadsRef.current += 1;
          } else {
            lastReadRef.current = decodedText;
            repeatedReadsRef.current = 1;
          }
          if (repeatedReadsRef.current < 2) return;

          scannedRef.current = true;
          const codigoCompleto = decodedText.trim();
          scanner.stop().catch(() => {}).finally(() => {
            if (active) onScanRef.current(codigoCompleto);
          });
        },
        () => {
          /* Ignora frames sem leitura. */
        },
      )
      .catch((err) => {
        if (!active) return;
        console.error("Erro câmera:", err);
        setError("Não foi possível abrir a câmera. Verifique a permissão do navegador, tente ler por uma foto ou use a busca manual.");
      });

    return () => {
      active = false;
      if (scanner.isScanning) {
        scanner.stop().catch(() => {});
      }
    };
  }, []);

  const lerCodigoPorFoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !scannerRef.current) return;

    setError(null);
    setReadingPhoto(true);
    const scanner = scannerRef.current;

    try {
      if (scanner.isScanning) await scanner.stop();
      // A foto é processada em resolução maior que um frame da câmera e o
      // retorno da biblioteca contém o texto completo, sem cortar prefixos.
      const decodedText = await scanner.scanFile(file, false);
      if (!codigoFoiLido(decodedText)) throw new Error("Código vazio");
      scannedRef.current = true;
      onScanRef.current(decodedText.trim());
    } catch (err) {
      console.error("Erro ao ler código por foto:", err);
      setError("Não foi possível ler o código nessa foto. Tire outra foto com a etiqueta inteira, nítida e bem iluminada, ou digite o código na busca manual.");
      if (!scanner.isScanning && !scannedRef.current) {
        try {
          await scanner.start(
            { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
            {
              fps: 12,
              qrbox: (width, height) => ({
                width: Math.floor(width * 0.94),
                height: Math.min(height, Math.max(160, Math.floor(height * 0.62))),
              }),
              aspectRatio: 1.333333,
              disableFlip: true,
            },
            (decodedText) => {
              if (scannedRef.current || !codigoFoiLido(decodedText)) return;
              scannedRef.current = true;
              onScanRef.current(decodedText.trim());
            },
            () => {},
          );
        } catch {
          // O erro original da foto já orienta o usuário.
        }
      }
    } finally {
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
            <div className="bg-destructive/10 text-destructive rounded-xl p-4 text-sm flex items-start gap-2">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <p>{error}</p>
            </div>
          )}

          <div
            id={containerId.current}
            className="w-full rounded-xl overflow-hidden bg-foreground/10 min-h-[280px]"
          />
          <p className="text-xs text-muted-foreground text-center">
            Centralize a etiqueta inteira, inclusive o código da igreja, a barra e o número do item. Mantenha o celular firme e afaste até o código caber por completo.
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
