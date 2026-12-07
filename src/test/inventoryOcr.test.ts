import { describe, expect, it } from "vitest";
import { criarPayloadOcrPdf } from "@/lib/inventoryOcr";

describe("envio de PDF digitalizado para OCR", () => {
  it("preserva todos os bytes mesmo quando a leitura local desconecta o buffer original", async () => {
    const originalBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 0, 255]);
    const expectedBytes = originalBytes.slice();
    const pdfBlob = new Blob([expectedBytes], { type: "application/pdf" });

    structuredClone(originalBytes.buffer, { transfer: [originalBytes.buffer] });
    expect(originalBytes.buffer.byteLength).toBe(0);

    const payload = await criarPayloadOcrPdf(pdfBlob, "inventario.pdf", "https://exemplo.test/inventario.pdf");

    expect(payload.filename).toBe("inventario.pdf");
    expect(payload.fileUrl).toBe("https://exemplo.test/inventario.pdf");
    expect(payload.fileBase64).toBeDefined();
    expect(Array.from(Uint8Array.from(atob(payload.fileBase64!), (char) => char.charCodeAt(0)))).toEqual(
      Array.from(expectedBytes),
    );
  });

  it("usa o endereço do arquivo sem base64 quando o PDF excede 4 MB", async () => {
    const pdfBlob = new Blob([new Uint8Array(4 * 1024 * 1024 + 1)], { type: "application/pdf" });

    const payload = await criarPayloadOcrPdf(pdfBlob, "grande.pdf", "https://exemplo.test/grande.pdf");

    expect(payload.fileBase64).toBeUndefined();
    expect(payload.fileUrl).toBe("https://exemplo.test/grande.pdf");
  });
});
