import { describe, expect, it } from "vitest";
import {
  extractSignaturePixels,
  isAlreadyTransparentSignature,
} from "@/lib/signatureDigitizer";

function createShadowedPaperBuffer(width: number, height: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Simula foto de celular com papel mais claro à esquerda (~215) e sombra à direita (~145)
      const paperLum = Math.round(215 - (x / Math.max(1, width - 1)) * 70);
      const i = (y * width + x) * 4;
      buf[i] = paperLum;
      buf[i + 1] = paperLum - 3;
      buf[i + 2] = paperLum - 8;
      buf[i + 3] = 255;
    }
  }
  return buf;
}

describe("signatureDigitizer", () => {
  it("remove fundo de foto com sombra desigual mantendo apenas o traço da assinatura", () => {
    const w = 120;
    const h = 60;
    const img = createShadowedPaperBuffer(w, h);

    // Desenha um traço contínuo de caneta azul (3px de espessura) cruzando luz e sombra
    for (let x = 20; x < 100; x++) {
      const cy = Math.round(30 + Math.sin(x * 0.15) * 10);
      for (let dy = -1; dy <= 1; dy++) {
        const y = cy + dy;
        const i = (y * w + x) * 4;
        img[i] = 25;
        img[i + 1] = 45;
        img[i + 2] = 115;
        img[i + 3] = 255;
      }
    }

    const res = extractSignaturePixels(img, w, h, {
      sensitivity: 55,
      inkColor: "black",
      strokeWeight: "normal",
    });

    expect(res.hasInk).toBe(true);
    expect(res.wasAlreadyTransparent).toBe(false);
    expect(res.bounds).not.toBeNull();

    // Fundo tanto na parte clara (x=5, y=5) quanto na parte sombreada (x=115, y=5) deve ficar 100% transparente
    expect(res.data[(5 * w + 5) * 4 + 3]).toBe(0);
    expect(res.data[(5 * w + 115) * 4 + 3]).toBe(0);

    // Centro do traço na parte clara e na parte sombreada deve ficar visível e preto (#111827)
    const sampleLightY = Math.round(30 + Math.sin(30 * 0.15) * 10);
    const lightIdx = (sampleLightY * w + 30) * 4;
    expect(res.data[lightIdx + 3]).toBeGreaterThan(200);
    expect(res.data[lightIdx]).toBe(17);

    const sampleShadowY = Math.round(30 + Math.sin(90 * 0.15) * 10);
    const shadowIdx = (sampleShadowY * w + 90) * 4;
    expect(res.data[shadowIdx + 3]).toBeGreaterThan(200);

    // Bounding box deve enquadrar apenas o traço (sem incluir margens da foto)
    expect(res.bounds!.minX).toBeGreaterThanOrEqual(18);
    expect(res.bounds!.maxX).toBeLessThanOrEqual(102);
  });

  it("preserva PNG que já possui fundo transparente quando forceReprocess é falso", () => {
    const w = 60;
    const h = 30;
    const img = new Uint8ClampedArray(w * h * 4); // tudo alpha = 0

    // Desenha traço pequeno opaco
    for (let x = 10; x < 40; x++) {
      const i = (15 * w + x) * 4;
      img[i] = 10;
      img[i + 1] = 20;
      img[i + 2] = 90;
      img[i + 3] = 255;
    }

    expect(isAlreadyTransparentSignature(img, w, h)).toBe(true);
    const res = extractSignaturePixels(img, w, h, { forceReprocess: false });
    expect(res.wasAlreadyTransparent).toBe(true);
    expect(res.hasInk).toBe(true);
    expect(res.data[(15 * w + 20) * 4 + 2]).toBe(90);
  });

  it("remove linha horizontal impressa sob a assinatura quando ativado", () => {
    const w = 120;
    const h = 60;
    const img = createShadowedPaperBuffer(w, h);

    // Linha horizontal fina impressa em y=45 atravessando quase toda a largura
    for (let x = 5; x < 115; x++) {
      const i = (45 * w + x) * 4;
      img[i] = 40;
      img[i + 1] = 40;
      img[i + 2] = 40;
      img[i + 3] = 255;
    }

    // Traço vertical da assinatura cruzando x=60
    for (let y = 20; y < 52; y++) {
      for (let dx = -1; dx <= 1; dx++) {
        const i = (y * w + (60 + dx)) * 4;
        img[i] = 20;
        img[i + 1] = 20;
        img[i + 2] = 20;
        img[i + 3] = 255;
      }
    }

    const res = extractSignaturePixels(img, w, h, {
      removeHorizontalLines: true,
      sensitivity: 55,
    });

    // Trecho isolado da linha horizontal em x=15 deve sumir
    expect(res.data[(45 * w + 15) * 4 + 3]).toBe(0);
    // Cruzamento da assinatura em x=60 deve permanecer intacto
    expect(res.data[(45 * w + 60) * 4 + 3]).toBeGreaterThan(200);
    expect(res.data[(30 * w + 60) * 4 + 3]).toBeGreaterThan(200);
  });
});
