const MAX_BASE64_PDF_BYTES = 4 * 1024 * 1024;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Cria o payload de OCR a partir do Blob, e não do ArrayBuffer entregue ao pdf.js.
 * O pdf.js pode transferir/desconectar esse buffer, principalmente durante a leitura
 * de PDFs digitalizados em navegadores móveis.
 */
function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error("Não foi possível ler o PDF selecionado."));
    };
    reader.onerror = () => reject(new Error("Não foi possível ler o PDF selecionado."));
    reader.readAsArrayBuffer(blob);
  });
}

export async function criarPayloadOcrPdf(
  pdfBlob: Blob,
  filename: string,
  fileUrl: string,
): Promise<{ fileBase64?: string; fileUrl: string; filename: string }> {
  const freshBuffer = await blobToArrayBuffer(pdfBlob);
  return {
    fileBase64: freshBuffer.byteLength <= MAX_BASE64_PDF_BYTES
      ? arrayBufferToBase64(freshBuffer)
      : undefined,
    fileUrl,
    filename,
  };
}
