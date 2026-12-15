import { PDFDocument, PageSizes, StandardFonts, rgb } from "pdf-lib";
import { saveAs } from "file-saver";
import {
  isEnvioElegivelConselho,
  type ConselhoAssinatura,
} from "@/lib/conselhoStorage";
import { ensureCleanSignaturePngBytes } from "@/lib/signatureDigitizer";

export interface EnvioDocumento {
  id: string;
  arquivo_nome: string;
  arquivo_url: string;
  igreja_nome: string;
  tipo_formulario: string;
  protocolo?: string;
  mes_referencia?: string;
  assinaturasConselho?: ConselhoAssinatura[];
}

/**
 * Aplica um filtro de digitalização profissional na imagem:
 * - Branqueia fundos cinzas/amarelados e remove sombras de foto de celular
 * - Realça o contraste e nitidez de textos, canetas e carimbos
 * - Garante que o documento fique limpo para impressão e arquivo
 */
export async function enhanceImageForPrint(imageUrl: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";

    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Não foi possível inicializar canvas 2D"));
          return;
        }

        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        ctx.drawImage(img, 0, 0);

        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = imgData.data;

        // Amostragem rápida para estimar o tom médio de papel/fundo
        let sumLight = 0;
        let lightSamples = 0;
        const step = Math.max(4, Math.floor(data.length / 40000));
        for (let i = 0; i < data.length; i += step * 4) {
          const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          if (lum > 120) {
            sumLight += lum;
            lightSamples++;
          }
        }

        const avgPaperLum = lightSamples > 0 ? sumLight / lightSamples : 200;
        // Ponto de corte para considerar o pixel como papel branco
        const paperThreshold = Math.min(235, Math.max(175, avgPaperLum - 15));

        // Aplicação do filtro de digitalização nítida
        const contrast = 1.25;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;

          if (lum >= paperThreshold) {
            // Fundo da folha: branco puro (#ffffff) para impressão nítida e economia de tinta
            data[i] = 255;
            data[i + 1] = 255;
            data[i + 2] = 255;
          } else {
            // Texto, carimbo e assinaturas: realce de contraste
            const factor = Math.min(1, lum / paperThreshold);
            // Curva de contraste para escurecer traços
            const darkened = Math.pow(factor, contrast) * 255;
            const ratio = lum > 0 ? darkened / lum : 1;

            // Mantém as cores (ex: caneta azul, carimbo vermelho) preservando nitidez
            data[i] = Math.min(255, Math.max(0, Math.round(r * ratio)));
            data[i + 1] = Math.min(255, Math.max(0, Math.round(g * ratio)));
            data[i + 2] = Math.min(255, Math.max(0, Math.round(b * ratio)));
          }
        }

        ctx.putImageData(imgData, 0, 0);

        // Exporta como JPEG de alta qualidade
        canvas.toBlob(
          async (blob) => {
            if (!blob) {
              reject(new Error("Falha ao converter imagem para blob"));
              return;
            }
            const buffer = await blob.arrayBuffer();
            resolve(new Uint8Array(buffer));
          },
          "image/jpeg",
          0.92
        );
      } catch (err) {
        reject(err);
      }
    };

    img.onerror = () => reject(new Error("Falha ao carregar imagem para processamento"));
    img.src = imageUrl;
  });
}

/**
 * Gera um documento PDF unificado no formato A4 oficial,
 * padronizando PDFs e imagens com enquadramento perfeito sem cortes.
 */
export async function generateUnifiedA4Pdf(
  documentos: EnvioDocumento[],
  onProgress?: (current: number, total: number, message: string) => void
): Promise<Uint8Array> {
  const mergedPdf = await PDFDocument.create();
  const total = documentos.length;

  for (let idx = 0; idx < total; idx++) {
    const doc = documentos[idx];
    const isImage = /\.(jpg|jpeg|png|webp|bmp|gif)$/i.test(doc.arquivo_nome);

    onProgress?.(
      idx + 1,
      total,
      `Processando ${idx + 1} de ${total}: ${doc.igreja_nome} (${isImage ? "digitalizando foto" : "ajustando PDF"})...`
    );

    try {
      if (isImage) {
        // Processa imagem com filtro de nitidez estilo scanner
        let imageBytes: Uint8Array;
        try {
          imageBytes = await enhanceImageForPrint(doc.arquivo_url);
        } catch {
          // Se o filtro em canvas falhar (ex: CORS rígido), baixa direto
          const res = await fetch(doc.arquivo_url);
          imageBytes = new Uint8Array(await res.arrayBuffer());
        }

        // Tenta embed como JPEG ou PNG
        let embeddedImage;
        try {
          embeddedImage = await mergedPdf.embedJpg(imageBytes);
        } catch {
          embeddedImage = await mergedPdf.embedPng(imageBytes);
        }

        const imgWidth = embeddedImage.width;
        const imgHeight = embeddedImage.height;

        // Se a foto foi tirada na horizontal, usa A4 paisagem; se vertical, A4 retrato
        const isLandscape = imgWidth > imgHeight;
        const pageSize = isLandscape
          ? [PageSizes.A4[1], PageSizes.A4[0]] // [841.89, 595.28]
          : PageSizes.A4; // [595.28, 841.89]

        const page = mergedPdf.addPage(pageSize as [number, number]);
        const pageW = page.getWidth();
        const pageH = page.getHeight();

        // Margem de segurança de 15pt (~5.3mm) para não cortar em nenhuma impressora física
        const margin = 15;
        const maxW = pageW - margin * 2;
        const maxH = pageH - margin * 2;

        const scale = Math.min(maxW / imgWidth, maxH / imgHeight);
        const drawW = imgWidth * scale;
        const drawH = imgHeight * scale;
        const drawX = (pageW - drawW) / 2;
        const drawY = (pageH - drawH) / 2;

        page.drawImage(embeddedImage, {
          x: drawX,
          y: drawY,
          width: drawW,
          height: drawH,
        });
      } else {
        // Documento já é um PDF: baixa e mescla páginas com qualidade vetorial original
        const res = await fetch(doc.arquivo_url);
        const pdfBytes = await res.arrayBuffer();
        const existingPdf = await PDFDocument.load(pdfBytes);
        const copiedPages = await mergedPdf.copyPages(
          existingPdf,
          existingPdf.getPageIndices()
        );

        for (const copiedPage of copiedPages) {
          mergedPdf.addPage(copiedPage);
        }
      }

      if (
        isEnvioElegivelConselho(doc.mes_referencia) ||
        (doc.assinaturasConselho && doc.assinaturasConselho.length > 0)
      ) {
        await appendConselhoBackPage(mergedPdf, doc);
      }
    } catch (err) {
      console.error(`Erro ao processar documento ${doc.arquivo_nome}:`, err);
    }
  }

  return await mergedPdf.save();
}

async function appendConselhoBackPage(
  mergedPdf: PDFDocument,
  doc: EnvioDocumento,
): Promise<void> {
  const page = mergedPdf.addPage(PageSizes.A4);
  const pageW = page.getWidth();
  const pageH = page.getHeight();
  const fontRegular = await mergedPdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await mergedPdf.embedFont(StandardFonts.HelveticaBold);

  const margin = 42;
  const contentW = pageW - margin * 2;

  // Cabeçalho do verso
  page.drawRectangle({
    x: 0,
    y: pageH - 76,
    width: pageW,
    height: 76,
    color: rgb(0.11, 0.21, 0.36),
  });

  page.drawText("CONSELHO FISCAL - ASSINATURAS DO FORMULARIO", {
    x: margin,
    y: pageH - 36,
    size: 13,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText("Verso oficial de conferencia e validacao digital - Patrimonio CCB Digital", {
    x: margin,
    y: pageH - 56,
    size: 9.5,
    font: fontRegular,
    color: rgb(0.86, 0.91, 0.98),
  });

  // Dados do formulário
  const infoBoxTop = pageH - 96;
  const infoBoxH = 74;
  page.drawRectangle({
    x: margin,
    y: infoBoxTop - infoBoxH,
    width: contentW,
    height: infoBoxH,
    color: rgb(0.96, 0.97, 0.99),
    borderColor: rgb(0.8, 0.84, 0.9),
    borderWidth: 1,
  });

  const assinaturas = (doc.assinaturasConselho || []).slice().sort(
    (a, b) => a.membro_ordem - b.membro_ordem || a.assinado_em.localeCompare(b.assinado_em),
  );

  page.drawText(`Igreja: ${doc.igreja_nome}`, {
    x: margin + 12,
    y: infoBoxTop - 20,
    size: 10.5,
    font: fontBold,
    color: rgb(0.12, 0.14, 0.18),
  });
  page.drawText(`Formulario: ${doc.tipo_formulario}`, {
    x: margin + 12,
    y: infoBoxTop - 38,
    size: 9.5,
    font: fontRegular,
    color: rgb(0.25, 0.28, 0.34),
  });
  page.drawText(
    `Mes de referencia: ${doc.mes_referencia || "-"}   |   Protocolo: ${doc.protocolo || "-"}   |   Assinaturas: ${assinaturas.length}/3`,
    {
      x: margin + 12,
      y: infoBoxTop - 56,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.25, 0.28, 0.34),
    },
  );

  // 3 quadros de assinatura na parte de trás
  const cardsStartTop = infoBoxTop - infoBoxH - 26;
  const cardGap = 18;
  const cardH = 185;

  for (let slot = 1; slot <= 3; slot++) {
    const ass = assinaturas[slot - 1];
    const cardBottom = cardsStartTop - slot * cardH - (slot - 1) * cardGap;

    page.drawRectangle({
      x: margin,
      y: cardBottom,
      width: contentW,
      height: cardH,
      color: rgb(1, 1, 1),
      borderColor: ass ? rgb(0.55, 0.72, 0.6) : rgb(0.82, 0.84, 0.88),
      borderWidth: 1,
    });

    page.drawText("Membro do Conselho", {
      x: margin + 14,
      y: cardBottom + cardH - 20,
      size: 10,
      font: fontBold,
      color: rgb(0.11, 0.21, 0.36),
    });

    const lineY = cardBottom + 44;
    page.drawLine({
      start: { x: margin + 40, y: lineY },
      end: { x: margin + contentW - 40, y: lineY },
      thickness: 0.9,
      color: rgb(0.35, 0.38, 0.45),
    });

    if (ass) {
      try {
        const res = await fetch(ass.assinatura_url);
        if (res.ok) {
          const rawBytes = new Uint8Array(await res.arrayBuffer());
          const contentType = res.headers.get("content-type") || "image/png";
          const bytes = await ensureCleanSignaturePngBytes(rawBytes, contentType);
          let sigImg;
          try {
            sigImg = await mergedPdf.embedPng(bytes);
          } catch {
            sigImg = await mergedPdf.embedJpg(bytes);
          }
          const maxSigW = contentW - 120;
          const maxSigH = 92;
          const scale = Math.min(maxSigW / sigImg.width, maxSigH / sigImg.height, 1);
          const drawW = sigImg.width * scale;
          const drawH = sigImg.height * scale;
          page.drawImage(sigImg, {
            x: (pageW - drawW) / 2,
            y: lineY + 6,
            width: drawW,
            height: drawH,
          });
        }
      } catch (err) {
        console.warn("Não foi possível embutir imagem da assinatura no PDF:", err);
      }

      const dataFmt = new Date(ass.assinado_em).toLocaleString("pt-BR");
      page.drawText(ass.membro_nome, {
        x: margin + 40,
        y: cardBottom + 27,
        size: 10,
        font: fontBold,
        color: rgb(0.12, 0.14, 0.18),
      });
      page.drawText(`Assinado digitalmente em ${dataFmt}`, {
        x: margin + 40,
        y: cardBottom + 13,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.38, 0.42, 0.48),
      });
    } else {
      page.drawText("Aguardando assinatura do Conselho Fiscal", {
        x: margin + 40,
        y: lineY + 26,
        size: 9.5,
        font: fontRegular,
        color: rgb(0.55, 0.58, 0.64),
      });
      page.drawText("Sem assinatura registrada", {
        x: margin + 40,
        y: cardBottom + 24,
        size: 9,
        font: fontRegular,
        color: rgb(0.55, 0.58, 0.64),
      });
    }
  }

  page.drawText(
    `Documento gerado para impressao pela Administracao em ${new Date().toLocaleString("pt-BR")}`,
    {
      x: margin,
      y: 22,
      size: 8,
      font: fontRegular,
      color: rgb(0.5, 0.52, 0.58),
    },
  );
}

/**
 * Abre o PDF unificado na visualização do navegador e aciona a impressão
 */
export async function printUnifiedA4(
  documentos: EnvioDocumento[],
  onProgress?: (current: number, total: number, message: string) => void
): Promise<void> {
  const pdfBytes = await generateUnifiedA4Pdf(documentos, onProgress);
  const blob = new Blob([pdfBytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);

  // Abre em uma nova aba com o visualizador de PDF padrão do navegador
  const win = window.open(url, "_blank");
  if (!win) {
    // Caso o navegador bloqueie popups, baixa automaticamente
    saveAs(blob, "Documentos_CCB_Digital_A4.pdf");
  }
}

/**
 * Baixa o PDF unificado A4 no computador
 */
export async function downloadUnifiedA4(
  documentos: EnvioDocumento[],
  nomeArquivo = "Documentos_CCB_Digital_A4.pdf",
  onProgress?: (current: number, total: number, message: string) => void
): Promise<void> {
  const pdfBytes = await generateUnifiedA4Pdf(documentos, onProgress);
  const blob = new Blob([pdfBytes as BlobPart], { type: "application/pdf" });
  saveAs(blob, nomeArquivo);
}
