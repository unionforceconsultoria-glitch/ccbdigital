import { PDFDocument, PDFPage, PDFFont, StandardFonts, rgb } from "pdf-lib";

export type TipoMovimentacao = "TR" | "DR" | "CP" | "TE" | "OB" | "PE" | "CR" | "VD";

export const TIPOS_MOVIMENTACAO: {
  codigo: TipoMovimentacao;
  grupo: "Entradas" | "Saídas" | "Venda";
  label: string;
}[] = [
  { codigo: "TR", grupo: "Entradas", label: "TR - Transferência recebida" },
  { codigo: "DR", grupo: "Entradas", label: "DR - Doação recebida" },
  { codigo: "CP", grupo: "Entradas", label: "CP - Compra" },
  { codigo: "TE", grupo: "Saídas", label: "TE - Transferência enviada" },
  { codigo: "OB", grupo: "Saídas", label: "OB - Obsolescência" },
  { codigo: "PE", grupo: "Saídas", label: "PE - Perda / extravio" },
  { codigo: "CR", grupo: "Saídas", label: "CR - Crime" },
  { codigo: "VD", grupo: "Venda", label: "VD - Venda" },
];

export interface ItemMovimentacao148 {
  tipo: TipoMovimentacao;
  quant: string;
  descricao: string;
  documento: string;
  valor: string;
  dependencia: string;
}

export interface DadosFormulario148 {
  dataEmissao: string;
  administracaoSetor: string;
  numeroCasaOracao: string;
  nomeCasaOracao: string;
  competencia: string;
  houveMovimentacao: boolean;
  valorVenda?: string;
  itens: ItemMovimentacao148[];
  observacoes: string;
  anciaoNome: string;
  anciaoAssinaturaDataUrl: string | null;
  responsavelNome: string;
  responsavelAssinaturaDataUrl: string | null;
}

// Coordenadas Y de cada uma das 19 linhas da tabela "C - DADOS DA MOVIMENTAÇÃO"
// extraídas do template oficial Formulário 14.8 (A4 595.2 x 841.92 pts).
const ROW_BOTTOM_Y = [
  592.73, 572.57, 552.17, 531.74, 511.34, 491.18, 470.78, 450.36, 429.96, 409.56,
  389.4, 368.98, 348.58, 328.18, 307.78, 287.59, 267.19, 246.79, 226.39,
];

function sanitizeWinAnsi(text: string): string {
  return (text || "")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .trim();
}

function fitTextInWidth(
  text: string,
  font: PDFFont,
  maxWidth: number,
  initialSize: number,
  minSize = 6.5
): { text: string; size: number } {
  const clean = sanitizeWinAnsi(text);
  if (!clean) return { text: "", size: initialSize };

  let size = initialSize;
  while (size > minSize && font.widthOfTextAtSize(clean, size) > maxWidth) {
    size -= 0.5;
  }

  let output = clean;
  if (font.widthOfTextAtSize(output, size) > maxWidth) {
    while (output.length > 1 && font.widthOfTextAtSize(output + "...", size) > maxWidth) {
      output = output.slice(0, -1);
    }
    output = output.trimEnd() + "...";
  }

  return { text: output, size };
}

function drawFittedCellText(
  page: PDFPage,
  text: string,
  font: PDFFont,
  x: number,
  y: number,
  maxWidth: number,
  initialSize = 9.5,
  centered = false
) {
  const fitted = fitTextInWidth(text, font, maxWidth, initialSize);
  if (!fitted.text) return;

  let drawX = x;
  if (centered) {
    const w = font.widthOfTextAtSize(fitted.text, fitted.size);
    drawX = x + Math.max(0, (maxWidth - w) / 2);
  }

  page.drawText(fitted.text, {
    x: drawX,
    y,
    size: fitted.size,
    font,
    color: rgb(0.08, 0.08, 0.12),
  });
}

function drawWrappedMultiline(
  page: PDFPage,
  text: string,
  font: PDFFont,
  x: number,
  startY: number,
  maxWidth: number,
  size = 9,
  lineHeight = 11.5,
  maxLines = 4
) {
  const paragraphs = (text || "").split(/\r?\n/);
  const lines: string[] = [];

  for (const rawPara of paragraphs) {
    const para = sanitizeWinAnsi(rawPara);
    if (!para) {
      lines.push("");
      continue;
    }
    const words = para.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }

  lines.slice(0, maxLines).forEach((line, idx) => {
    if (!line) return;
    page.drawText(line, {
      x,
      y: startY - idx * lineHeight,
      size,
      font,
      color: rgb(0.08, 0.08, 0.12),
    });
  });
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1] || "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function drawSignatureInBox(
  pdfDoc: PDFDocument,
  page: PDFPage,
  dataUrl: string | null,
  box: { x: number; y: number; width: number; height: number }
) {
  if (!dataUrl) return;
  const pngBytes = dataUrlToUint8Array(dataUrl);
  const pngImage = await pdfDoc.embedPng(pngBytes);

  const scale = Math.min(box.width / pngImage.width, box.height / pngImage.height);
  const drawWidth = pngImage.width * scale;
  const drawHeight = pngImage.height * scale;
  const offsetX = box.x + (box.width - drawWidth) / 2;
  const offsetY = box.y + (box.height - drawHeight) / 2;

  page.drawImage(pngImage, {
    x: offsetX,
    y: offsetY,
    width: drawWidth,
    height: drawHeight,
  });
}

/**
 * Gera o PDF preenchido e assinado usando exatamente o modelo oficial do Formulário 14.8.
 */
export async function generateForm148Pdf(
  dados: DadosFormulario148,
  templateUrl = "/templates/formulario-14-8.pdf"
): Promise<{ pdfBytes: Uint8Array; file: File }> {
  const response = await fetch(templateUrl);
  if (!response.ok) {
    throw new Error("Não foi possível carregar o modelo oficial do Formulário 14.8.");
  }

  const templateBytes = await response.arrayBuffer();
  const pdfDoc = await PDFDocument.load(templateBytes);
  const page = pdfDoc.getPage(0);

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Cabeçalho: Data Emissão
  drawFittedCellText(page, dados.dataEmissao, fontRegular, 470, 790.3, 80, 9.5);

  // Seção A: Localidade Emissora
  drawFittedCellText(page, dados.administracaoSetor, fontRegular, 39, 708, 138, 10);
  drawFittedCellText(page, dados.numeroCasaOracao, fontRegular, 187, 708, 89, 10, true);
  drawFittedCellText(page, dados.nomeCasaOracao, fontRegular, 287, 708, 152, 10);
  drawFittedCellText(page, dados.competencia, fontRegular, 450, 708, 100, 9.5);

  // Seção B: Valor da venda (se informado)
  if (dados.houveMovimentacao && dados.valorVenda?.trim()) {
    drawFittedCellText(page, dados.valorVenda, fontRegular, 342, 647, 96, 8.5);
  }

  // Seção C: Dados da Movimentação
  if (!dados.houveMovimentacao || dados.itens.length === 0) {
    drawFittedCellText(
      page,
      "Não Houve Movimentação",
      fontBold,
      123,
      ROW_BOTTOM_Y[0] + 6.5,
      234,
      10.5,
      true
    );
  } else {
    dados.itens.slice(0, ROW_BOTTOM_Y.length).forEach((item, idx) => {
      const baselineY = ROW_BOTTOM_Y[idx] + 6.5;
      drawFittedCellText(page, item.tipo, fontBold, 36, baselineY, 38, 9, true);
      drawFittedCellText(page, item.quant, fontRegular, 78, baselineY, 38, 9, true);
      drawFittedCellText(page, item.descricao, fontRegular, 123, baselineY, 234, 9);
      drawFittedCellText(page, item.documento, fontRegular, 365, baselineY, 52, 8.5, true);
      drawFittedCellText(page, item.valor, fontRegular, 424, baselineY, 54, 8.5, true);
      drawFittedCellText(page, item.dependencia, fontRegular, 484, baselineY, 68, 8.5);
    });
  }

  // Seção D: Observações
  if (dados.observacoes.trim()) {
    drawWrappedMultiline(page, dados.observacoes, fontRegular, 40, 196, 508, 9, 12, 4);
  }

  // Rodapé: Nomes e Assinaturas
  drawFittedCellText(page, dados.anciaoNome, fontRegular, 101, 123.5, 204, 9);
  await drawSignatureInBox(pdfDoc, page, dados.anciaoAssinaturaDataUrl, {
    x: 100,
    y: 86,
    width: 206,
    height: 30,
  });

  drawFittedCellText(page, dados.responsavelNome, fontRegular, 315, 123.5, 235, 9);
  await drawSignatureInBox(pdfDoc, page, dados.responsavelAssinaturaDataUrl, {
    x: 314,
    y: 86,
    width: 236,
    height: 30,
  });

  const pdfBytes = await pdfDoc.save();

  const slugIgreja = sanitizeWinAnsi(dados.nomeCasaOracao || "ccb")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  const slugComp = sanitizeWinAnsi(dados.competencia || "mensal")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  const fileName = `formulario_14_8_${slugIgreja || "igreja"}_${slugComp || "mes"}.pdf`;

  const blob = new Blob([new Uint8Array(pdfBytes)], { type: "application/pdf" });
  const file = new File([blob], fileName, {
    type: "application/pdf",
    lastModified: Date.now(),
  });

  return { pdfBytes, file };
}
