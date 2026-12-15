export interface SignatureCropRect {
  /** Normalized 0..1 coordinates on the rotated source image */
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SignatureInkColor = "black" | "blue" | "original";
export type SignatureStrokeWeight = "thin" | "normal" | "bold";

export interface DigitizeSignatureOptions {
  crop?: SignatureCropRect;
  rotation?: 0 | 90 | 180 | 270;
  /** 0 (mais limpeza de fundo) a 100 (mantém traços mais claros). Padrão: 55 */
  sensitivity?: number;
  inkColor?: SignatureInkColor;
  strokeWeight?: SignatureStrokeWeight;
  removeHorizontalLines?: boolean;
  /** Se falso, preserva PNGs já transparentes sem reprocessar */
  forceReprocess?: boolean;
  maxWidth?: number;
  maxHeight?: number;
}

export interface SignaturePixelResult {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  hasInk: boolean;
  wasAlreadyTransparent: boolean;
}

const INK_RGB: Record<Exclude<SignatureInkColor, "original">, [number, number, number]> = {
  black: [17, 24, 39], // #111827
  blue: [16, 52, 122], // #10347A
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Detecta se a imagem já é um PNG transparente limpo (ex.: já digitalizada ou desenhada na tela).
 */
export function isAlreadyTransparentSignature(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): boolean {
  const totalPixels = width * height;
  if (totalPixels === 0) return false;

  let transparentCount = 0;
  let visibleInkCount = 0;
  const step = Math.max(1, Math.floor(totalPixels / 15000));
  let sampled = 0;

  for (let p = 0; p < totalPixels; p += step) {
    const a = data[p * 4 + 3];
    sampled++;
    if (a < 25) {
      transparentCount++;
    } else if (a >= 40) {
      visibleInkCount++;
    }
  }

  if (sampled === 0) return false;
  const transparentRatio = transparentCount / sampled;
  return transparentRatio >= 0.45 && visibleInkCount > 0;
}

/**
 * Núcleo puro de extração de assinatura (testável sem DOM/Canvas).
 * Estima a iluminação local do papel por blocos + interpolação bilinear para
 * remover fundos de foto, sombras e textura de papel, preservando apenas o traço da assinatura.
 */
export function extractSignaturePixels(
  input: Uint8ClampedArray,
  width: number,
  height: number,
  options: Pick<
    DigitizeSignatureOptions,
    "sensitivity" | "inkColor" | "strokeWeight" | "removeHorizontalLines" | "forceReprocess"
  > = {},
): SignaturePixelResult {
  const output = new Uint8ClampedArray(input);
  const totalPixels = width * height;

  if (totalPixels === 0) {
    return {
      data: output,
      width,
      height,
      bounds: null,
      hasInk: false,
      wasAlreadyTransparent: false,
    };
  }

  const sensitivity = clamp(options.sensitivity ?? 55, 0, 100);
  const inkColor = options.inkColor ?? "black";
  const strokeWeight = options.strokeWeight ?? "normal";
  const removeHorizontalLines = options.removeHorizontalLines ?? false;
  const forceReprocess = options.forceReprocess ?? false;

  const alreadyTransparent = isAlreadyTransparentSignature(input, width, height);

  if (alreadyTransparent && !forceReprocess) {
    const bounds = computeInkBounds(output, width, height, 20);
    return {
      data: output,
      width,
      height,
      bounds,
      hasInk: bounds !== null,
      wasAlreadyTransparent: true,
    };
  }

  // Se a imagem já é transparente e estamos reprocessando (ex.: usuário trocando cor/espessura),
  // aplica cor e espessura preservando a transparência existente.
  if (alreadyTransparent && forceReprocess) {
    const alphaBuf = new Uint8ClampedArray(totalPixels);
    for (let p = 0; p < totalPixels; p++) {
      alphaBuf[p] = input[p * 4 + 3];
    }

    const adjustedAlpha = applyStrokeWeight(alphaBuf, width, height, strokeWeight);
    colorizeOutput(output, input, adjustedAlpha, totalPixels, inkColor);
    const bounds = computeInkBounds(output, width, height, 20);
    return {
      data: output,
      width,
      height,
      bounds,
      hasInk: bounds !== null,
      wasAlreadyTransparent: true,
    };
  }

  // 1. Luminância ponderada para realçar tinta preta e azul contra papel branco/acinzentado
  const lum = new Float32Array(totalPixels);
  for (let p = 0; p < totalPixels; p++) {
    const i = p * 4;
    const a = input[i + 3];
    if (a < 20) {
      lum[p] = 255;
    } else {
      const r = input[i];
      const g = input[i + 1];
      const b = input[i + 2];
      // Composição com branco para pixels semi-transparentes e peso maior em R/G para destacar caneta azul
      const alphaNorm = a / 255;
      const wr = r * alphaNorm + 255 * (1 - alphaNorm);
      const wg = g * alphaNorm + 255 * (1 - alphaNorm);
      const wb = b * alphaNorm + 255 * (1 - alphaNorm);
      lum[p] = 0.4 * wr + 0.45 * wg + 0.15 * wb;
    }
  }

  // 2. Estimativa local de iluminação do papel (grade de blocos com percentil 85 + suavização 3x3)
  const blockSize = clamp(Math.round(Math.min(width, height) / 12), 12, 42);
  const gridW = Math.max(1, Math.ceil(width / blockSize));
  const gridH = Math.max(1, Math.ceil(height / blockSize));
  const rawBg = new Float32Array(gridW * gridH);

  const hist = new Uint32Array(256);
  for (let gy = 0; gy < gridH; gy++) {
    const y0 = gy * blockSize;
    const y1 = Math.min(height, y0 + blockSize);
    for (let gx = 0; gx < gridW; gx++) {
      const x0 = gx * blockSize;
      const x1 = Math.min(width, x0 + blockSize);
      hist.fill(0);
      let count = 0;
      for (let y = y0; y < y1; y++) {
        const rowOffset = y * width;
        for (let x = x0; x < x1; x++) {
          const bin = clamp(Math.round(lum[rowOffset + x]), 0, 255);
          hist[bin]++;
          count++;
        }
      }
      // Percentil 85: representa o tom real do papel naquela região, ignorando traços escuros de caneta
      const target = Math.max(1, Math.floor(count * 0.85));
      let acc = 0;
      let p85 = 220;
      for (let b = 0; b < 256; b++) {
        acc += hist[b];
        if (acc >= target) {
          p85 = b;
          break;
        }
      }
      rawBg[gy * gridW + gx] = p85;
    }
  }

  // Suavização 3x3 da grade de fundo (2 passadas) para eliminar transições bruscas
  let smoothBg = rawBg;
  for (let pass = 0; pass < 2; pass++) {
    const nextBg = new Float32Array(gridW * gridH);
    for (let gy = 0; gy < gridH; gy++) {
      for (let gx = 0; gx < gridW; gx++) {
        let sum = 0;
        let wSum = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = clamp(gy + dy, 0, gridH - 1);
          for (let dx = -1; dx <= 1; dx++) {
            const nx = clamp(gx + dx, 0, gridW - 1);
            const weight = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
            sum += smoothBg[ny * gridW + nx] * weight;
            wSum += weight;
          }
        }
        nextBg[gy * gridW + gx] = sum / wSum;
      }
    }
    smoothBg = nextBg;
  }

  // 3. Conversão de contraste local para máscara alfa anti-aliased
  // sensitivity 0..100: valores maiores retêm traços mais claros; menores limpam sombras mais pesadas
  const tNorm = sensitivity / 100;
  const lowCut = 0.24 - tNorm * 0.195; // 55 -> ~0.133
  const highCut = 0.46 - tNorm * 0.27; // 55 -> ~0.311
  const minAbsDiff = 24 - tNorm * 16; // 55 -> ~15.2 níveis de cinza abaixo do papel local
  const span = Math.max(0.05, highCut - lowCut);

  const alphaBuf = new Uint8ClampedArray(totalPixels);

  for (let y = 0; y < height; y++) {
    const fy = (y + 0.5) / blockSize - 0.5;
    const gy0 = clamp(Math.floor(fy), 0, gridH - 1);
    const gy1 = clamp(gy0 + 1, 0, gridH - 1);
    const ty = clamp(fy - gy0, 0, 1);

    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const fx = (x + 0.5) / blockSize - 0.5;
      const gx0 = clamp(Math.floor(fx), 0, gridW - 1);
      const gx1 = clamp(gx0 + 1, 0, gridW - 1);
      const tx = clamp(fx - gx0, 0, 1);

      const b00 = smoothBg[gy0 * gridW + gx0];
      const b10 = smoothBg[gy0 * gridW + gx1];
      const b01 = smoothBg[gy1 * gridW + gx0];
      const b11 = smoothBg[gy1 * gridW + gx1];
      const localBg =
        (b00 * (1 - tx) + b10 * tx) * (1 - ty) + (b01 * (1 - tx) + b11 * tx) * ty;

      const p = rowOffset + x;
      const diff = localBg - lum[p];
      if (diff <= minAbsDiff * 0.55) {
        alphaBuf[p] = 0;
        continue;
      }

      const rel = diff / Math.max(localBg, 65);
      if (rel <= lowCut || diff < minAbsDiff) {
        alphaBuf[p] = 0;
      } else if (rel >= highCut) {
        alphaBuf[p] = 255;
      } else {
        const ramp = (rel - lowCut) / span;
        alphaBuf[p] = clamp(Math.round(Math.pow(ramp, 0.9) * 255), 0, 255);
      }
    }
  }

  // 4. Remoção opcional de linhas horizontais (pauta / linha impressa de assinatura)
  if (removeHorizontalLines && width >= 40 && height >= 16) {
    suppressHorizontalRuleLines(alphaBuf, width, height);
  }

  // 5. Limpeza de ruído isolado (poeira/textura de papel de 1 pixel)
  despeckleAlpha(alphaBuf, width, height);

  // 6. Ajuste de espessura do traço
  const finalAlpha = applyStrokeWeight(alphaBuf, width, height, strokeWeight);

  // 7. Colorização final do traço
  colorizeOutput(output, input, finalAlpha, totalPixels, inkColor);

  const bounds = computeInkBounds(output, width, height, 24);
  return {
    data: output,
    width,
    height,
    bounds,
    hasInk: bounds !== null,
    wasAlreadyTransparent: false,
  };
}

function suppressHorizontalRuleLines(
  alpha: Uint8ClampedArray,
  width: number,
  height: number,
): void {
  const minRun = Math.max(30, Math.floor(width * 0.45));
  const candidateRows = new Uint8Array(height);

  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    let run = 0;
    let maxRun = 0;
    for (let x = 0; x < width; x++) {
      if (alpha[row + x] >= 40) {
        run++;
        if (run > maxRun) maxRun = run;
      } else {
        run = 0;
      }
    }
    if (maxRun >= minRun) {
      candidateRows[y] = 1;
    }
  }

  // Remove apenas trechos finos (1-3px de altura) que não tenham traço vertical cruzando acima/abaixo
  for (let y = 2; y < height - 2; y++) {
    if (!candidateRows[y]) continue;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (alpha[row + x] === 0) continue;
      const above = alpha[(y - 2) * width + x] >= 50 || alpha[(y - 3 < 0 ? 0 : y - 3) * width + x] >= 50;
      const below = alpha[(y + 2) * width + x] >= 50 || alpha[(y + 3 >= height ? height - 1 : y + 3) * width + x] >= 50;
      if (!above && !below) {
        alpha[row + x] = 0;
      }
    }
  }
}

function despeckleAlpha(alpha: Uint8ClampedArray, width: number, height: number): void {
  if (width < 3 || height < 3) return;
  const copy = new Uint8ClampedArray(alpha);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      if (copy[idx] === 0) continue;
      let neighbors = 0;
      if (copy[idx - width - 1] > 35) neighbors++;
      if (copy[idx - width] > 35) neighbors++;
      if (copy[idx - width + 1] > 35) neighbors++;
      if (copy[idx - 1] > 35) neighbors++;
      if (copy[idx + 1] > 35) neighbors++;
      if (copy[idx + width - 1] > 35) neighbors++;
      if (copy[idx + width] > 35) neighbors++;
      if (copy[idx + width + 1] > 35) neighbors++;
      if (neighbors <= 1 && copy[idx] < 210) {
        alpha[idx] = 0;
      }
    }
  }
}

function applyStrokeWeight(
  alpha: Uint8ClampedArray,
  width: number,
  height: number,
  weight: SignatureStrokeWeight,
): Uint8ClampedArray {
  if (weight === "normal") return alpha;
  const out = new Uint8ClampedArray(alpha.length);

  if (weight === "thin") {
    for (let i = 0; i < alpha.length; i++) {
      const a = alpha[i];
      out[i] = a < 35 ? 0 : clamp(Math.round(Math.pow(a / 255, 1.35) * 255), 0, 255);
    }
    return out;
  }

  // bold: dilatação suave de 1px nas 4 direções cardinais para dar corpo a caneta fina
  out.set(alpha);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      const maxNeighbor = Math.max(
        alpha[idx - 1],
        alpha[idx + 1],
        alpha[idx - width],
        alpha[idx + width],
      );
      const boosted = Math.round(maxNeighbor * 0.78);
      if (boosted > out[idx]) {
        out[idx] = boosted;
      }
    }
  }
  return out;
}

function colorizeOutput(
  output: Uint8ClampedArray,
  input: Uint8ClampedArray,
  alpha: Uint8ClampedArray,
  totalPixels: number,
  inkColor: SignatureInkColor,
): void {
  if (inkColor === "original") {
    for (let p = 0; p < totalPixels; p++) {
      const i = p * 4;
      const a = alpha[p];
      if (a === 0) {
        output[i] = 0;
        output[i + 1] = 0;
        output[i + 2] = 0;
        output[i + 3] = 0;
      } else {
        // Escurece ligeiramente o tom original da caneta para não ficar lavado na impressão
        output[i] = Math.round(input[i] * 0.78);
        output[i + 1] = Math.round(input[i + 1] * 0.78);
        output[i + 2] = Math.round(input[i + 2] * 0.78);
        output[i + 3] = a;
      }
    }
    return;
  }

  const [tr, tg, tb] = INK_RGB[inkColor];
  for (let p = 0; p < totalPixels; p++) {
    const i = p * 4;
    const a = alpha[p];
    if (a === 0) {
      output[i] = 0;
      output[i + 1] = 0;
      output[i + 2] = 0;
      output[i + 3] = 0;
    } else {
      output[i] = tr;
      output[i + 1] = tg;
      output[i + 2] = tb;
      output[i + 3] = a;
    }
  }
}

export function computeInkBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  minAlpha = 20,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (data[(row + x) * 4 + 3] >= minAlpha) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return { minX, minY, maxX, maxY };
}

export async function loadImageElement(source: File | Blob | string): Promise<{
  img: HTMLImageElement;
  cleanup: () => void;
}> {
  let objectUrl: string | null = null;
  const src =
    typeof source === "string"
      ? source
      : ((objectUrl = URL.createObjectURL(source)), objectUrl);

  const cleanup = () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  };

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      if (typeof source === "string" && !source.startsWith("data:") && !source.startsWith("blob:")) {
        el.crossOrigin = "anonymous";
      }
      const timer = setTimeout(() => reject(new Error("Tempo esgotado ao carregar imagem.")), 15000);
      el.onload = () => {
        clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        clearTimeout(timer);
        reject(new Error("Não foi possível carregar a imagem da assinatura."));
      };
      el.src = src;
    });
    return { img, cleanup };
  } catch (err) {
    cleanup();
    throw err;
  }
}

/**
 * Renderiza a imagem rotacionada (0/90/180/270) e recortada em um canvas e extrai apenas
 * o traço da assinatura com fundo 100% transparente e recorte automático das margens.
 */
export function renderDigitizedSignatureCanvas(
  img: HTMLImageElement,
  options: DigitizeSignatureOptions = {},
): { canvas: HTMLCanvasElement; hasInk: boolean; wasAlreadyTransparent: boolean } {
  const rotation = options.rotation ?? 0;
  const maxW = options.maxWidth ?? 900;
  const maxH = options.maxHeight ?? 340;

  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) {
    throw new Error("Imagem de assinatura inválida ou vazia.");
  }

  const rotatedW = rotation === 90 || rotation === 270 ? natH : natW;
  const rotatedH = rotation === 90 || rotation === 270 ? natW : natH;

  // Limita dimensão de trabalho para manter processamento instantâneo (<40ms) no celular
  const workScale = Math.min(1, 1400 / Math.max(rotatedW, rotatedH));
  const fullW = Math.max(1, Math.round(rotatedW * workScale));
  const fullH = Math.max(1, Math.round(rotatedH * workScale));

  const rotatedCanvas = document.createElement("canvas");
  rotatedCanvas.width = fullW;
  rotatedCanvas.height = fullH;
  const rCtx = rotatedCanvas.getContext("2d");
  if (!rCtx) throw new Error("Contexto 2D indisponível.");

  rCtx.save();
  rCtx.translate(fullW / 2, fullH / 2);
  rCtx.rotate((rotation * Math.PI) / 180);
  const drawW = rotation === 90 || rotation === 270 ? fullH : fullW;
  const drawH = rotation === 90 || rotation === 270 ? fullW : fullH;
  rCtx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  rCtx.restore();

  // Recorte escolhido pelo usuário (normalizado 0..1)
  const crop = options.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const sx = clamp(Math.round(crop.x * fullW), 0, fullW - 1);
  const sy = clamp(Math.round(crop.y * fullH), 0, fullH - 1);
  const sw = clamp(Math.round(crop.width * fullW), 1, fullW - sx);
  const sh = clamp(Math.round(crop.height * fullH), 1, fullH - sy);

  const workCanvas = document.createElement("canvas");
  workCanvas.width = sw;
  workCanvas.height = sh;
  const wCtx = workCanvas.getContext("2d");
  if (!wCtx) throw new Error("Contexto 2D indisponível.");
  wCtx.drawImage(rotatedCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  const imageData = wCtx.getImageData(0, 0, sw, sh);
  const processed = extractSignaturePixels(imageData.data, sw, sh, options);

  const outputPixels = new Uint8ClampedArray(processed.data.length);
  outputPixels.set(processed.data);
  const outData = new ImageData(outputPixels, sw, sh);
  wCtx.putImageData(outData, 0, 0);

  if (!processed.bounds) {
    return {
      canvas: workCanvas,
      hasInk: false,
      wasAlreadyTransparent: processed.wasAlreadyTransparent,
    };
  }

  // Auto-trim nas bordas do traço com respiro equilibrado
  const pad = Math.max(10, Math.round(Math.max(processed.bounds.maxX - processed.bounds.minX, processed.bounds.maxY - processed.bounds.minY) * 0.04));
  const trimX = Math.max(0, processed.bounds.minX - pad);
  const trimY = Math.max(0, processed.bounds.minY - pad);
  const trimW = Math.min(sw - trimX, processed.bounds.maxX - processed.bounds.minX + 1 + pad * 2);
  const trimH = Math.min(sh - trimY, processed.bounds.maxY - processed.bounds.minY + 1 + pad * 2);

  const finalScale = Math.min(1, maxW / trimW, maxH / trimH);
  const outW = Math.max(1, Math.round(trimW * finalScale));
  const outH = Math.max(1, Math.round(trimH * finalScale));

  const finalCanvas = document.createElement("canvas");
  finalCanvas.width = outW;
  finalCanvas.height = outH;
  const fCtx = finalCanvas.getContext("2d");
  if (!fCtx) throw new Error("Contexto 2D indisponível.");
  fCtx.imageSmoothingEnabled = true;
  fCtx.imageSmoothingQuality = "high";
  fCtx.drawImage(workCanvas, trimX, trimY, trimW, trimH, 0, 0, outW, outH);

  return {
    canvas: finalCanvas,
    hasInk: true,
    wasAlreadyTransparent: processed.wasAlreadyTransparent,
  };
}

export async function canvasToPngFile(
  canvas: HTMLCanvasElement,
  filename = "assinatura.png",
): Promise<File> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/png"),
  );
  if (!blob || blob.size === 0) {
    throw new Error("Falha ao gerar imagem PNG da assinatura.");
  }
  return new File([blob], filename, { type: "image/png" });
}

export async function digitizeSignatureImage(
  source: File | Blob | string,
  options: DigitizeSignatureOptions = {},
): Promise<{ file: File; dataUrl: string; width: number; height: number; hasInk: boolean }> {
  const { img, cleanup } = await loadImageElement(source);
  try {
    const { canvas, hasInk } = renderDigitizedSignatureCanvas(img, options);
    const file = await canvasToPngFile(canvas, "assinatura.png");
    const dataUrl = canvas.toDataURL("image/png");
    return {
      file,
      dataUrl,
      width: canvas.width,
      height: canvas.height,
      hasInk,
    };
  } finally {
    cleanup();
  }
}

/**
 * Converte bytes de uma assinatura antiga (foto com fundo) em PNG limpo transparente para impressão no PDF.
 * Se a assinatura já for um PNG transparente digitalizado, retorna os bytes originais intactos.
 */
export async function ensureCleanSignaturePngBytes(
  bytes: Uint8Array,
  mimeType = "image/png",
): Promise<Uint8Array> {
  try {
    const blob = new Blob([bytes as BlobPart], { type: mimeType });
    const { img, cleanup } = await loadImageElement(blob);
    try {
      const { canvas, hasInk, wasAlreadyTransparent } = renderDigitizedSignatureCanvas(img, {
        sensitivity: 55,
        inkColor: "black",
        strokeWeight: "normal",
        forceReprocess: false,
      });
      if (wasAlreadyTransparent || !hasInk) {
        return bytes;
      }
      const cleanBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/png"),
      );
      if (cleanBlob && cleanBlob.size > 0) {
        return new Uint8Array(await cleanBlob.arrayBuffer());
      }
    } finally {
      cleanup();
    }
  } catch {
    // Fallback seguro para os bytes originais caso o ambiente não suporte canvas
  }
  return bytes;
}
