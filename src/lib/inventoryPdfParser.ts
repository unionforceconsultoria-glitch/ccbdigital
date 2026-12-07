import { ehBemImovelDesconsiderado, type ExtractedInventoryItem } from "@/lib/inventoryUtils";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  decodePDFRawStream,
} from "pdf-lib";

export interface PdfTextToken {
  str: string;
  x: number;
  y: number;
}

interface ColumnLayout {
  headerY: number;
  codeEndX: number;
  nomeStartX: number;
  nomeEndX: number;
  localidadeStartX: number;
  localidadeEndX: number;
  depStartX: number;
  depEndX: number;
}

const CODE_PATTERN = /^(\d{1,3}[-/]\d{3,6})\s*\/\s*(\d{1,8})$/;
const CHURCH_CODE_IN_LOCALIDADE = /(\d{2}[-/]\d{3,6})/;
const FOOTER_SKIP_RE = /\b(total|cnpj|página|pagina|relatório de bens|relatorio de bens|emissão|emissao|emitido em|siga\s*-)\b/i;

export function classificarCategoriaPorDescricao(descricao: string): string {
  const d = descricao.toLowerCase();
  if (/\b(extintor|alarme|câmera|camera|cftv|hidrante|emergência|emergencia|cofre)\b/.test(d)) return "Segurança";
  if (/\b(som|caixa de som|microfone|mesa de som|amplificador|pedestal|alto[- ]?falante|equalizador|sonoriz)\b/.test(d)) return "Som e Áudio";
  if (/\b(órgão|orgao|estante.*music|partitura|instrumento|piano|violino|violão|violao|hinário|hinario)\b/.test(d)) return "Instrumentos";
  if (/\b(ventilador|ar[- ]?condicionado|climatizador|exaustor|aquecedor|circulador)\b/.test(d)) return "Climatização";
  if (/\b(geladeira|refrigerador|fogão|fogao|bebedouro|purificador|micro[- ]?ondas|cafeteira|freezer|liquidificador|forno)\b/.test(d)) return "Eletrodomésticos";
  if (/\b(computador|notebook|impressora|monitor|roteador|nobreak|teclado|mouse|projetor|datashow|switch|tv|televis)\b/.test(d)) return "Informática";
  if (/\b(terreno|imóvel|imovel|edifica|instalaç|instalac|benfeitoria|portão|portao|construç|construc)\b/.test(d)) return "Imóveis e Instalações";
  if (/\b(furadeira|escada|roçadeira|rocadeira|cortador|ferramenta|lavadora|aspirador|compressor|mangueira)\b/.test(d)) return "Ferramentas";
  if (/\b(banco|genuflex|cadeira|mesa|armário|armario|estante|balcão|balcao|bancada|prateleira|tribuna|púlpito|pulpito|escrivaninha|sofá|sofa|poltrona|rack|quadro|lousa|cortina|tapete)\b/.test(d)) return "Mobiliário";
  return "Geral";
}

function joinTokensInOrder(tokens: PdfTextToken[]): string {
  if (tokens.length === 0) return "";
  // Agrupa por linha (y descendente, tolerância de 3px) e ordena por x ascendente
  const sorted = [...tokens].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfTextToken[][] = [];
  for (const tok of sorted) {
    const lastLine = lines[lines.length - 1];
    if (lastLine && Math.abs(lastLine[0]!.y - tok.y) <= 3) {
      lastLine.push(tok);
    } else {
      lines.push([tok]);
    }
  }
  return lines
    .map((line) =>
      line
        .sort((a, b) => a.x - b.x)
        .map((t) => t.str.trim())
        .join(" "),
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function detectColumnLayout(tokens: PdfTextToken[]): ColumnLayout | null {
  // Procura cabeçalho da tabela CCB ("Nome", "Fornecedor", "Localidade", "Dependência")
  const nomeTokens = tokens.filter((t) => /^nome$/i.test(t.str.trim()));
  for (const nomeTok of nomeTokens) {
    const row = tokens.filter((t) => Math.abs(t.y - nomeTok.y) <= 4);
    const fornecedor = row.find((t) => /^fornecedor$/i.test(t.str.trim()));
    const localidade = row.find((t) => /^localidade$/i.test(t.str.trim()));
    const conta = row.find((t) => /^conta$/i.test(t.str.trim()));
    const dep = row.find((t) => /^depend[êe]ncia$/i.test(t.str.trim()));
    const dtAq = row
      .filter((t) => /^(dt\.?|aquisi[çc][ãa]o)/i.test(t.str.trim()) && t.x > (dep?.x ?? 0))
      .sort((a, b) => a.x - b.x)[0];
    if (fornecedor && localidade && dep) {
      return {
        headerY: nomeTok.y,
        codeEndX: nomeTok.x - 4,
        nomeStartX: nomeTok.x - 4,
        nomeEndX: fornecedor.x - 12,
        localidadeStartX: localidade.x - 5,
        localidadeEndX: (conta?.x ?? localidade.x + 50) - 5,
        depStartX: dep.x - 5,
        depEndX: (dtAq?.x ?? dep.x + 65) - 5,
      };
    }
  }
  return null;
}

function restaurarCodigoIgreja(rawCode: string, localidadeText: string, headerChurchCode: string | null): string {
  const match = rawCode.match(CODE_PATTERN);
  if (!match) return rawCode;
  let igrejaPart = match[1]!;
  const itemPart = match[2]!;

  const refChurch = localidadeText.match(CHURCH_CODE_IN_LOCALIDADE)?.[1] ?? headerChurchCode;
  if (refChurch && refChurch !== igrejaPart && refChurch.endsWith(igrejaPart)) {
    igrejaPart = refChurch;
  }
  return `${igrejaPart} / ${itemPart}`;
}

function extrairObsLocalizacao(descricao: string, dependencia: string): string | null {
  const obsMatch = descricao.match(/\bOBS\s*:\s*([^.;]+?)(?:\.|$)/i);
  if (obsMatch && obsMatch[1]?.trim()) {
    return obsMatch[1].trim();
  }
  return dependencia || null;
}

/**
 * Extrai itens diretamente das páginas de texto do PDF oficial da CCB ("Relatório de Bens Imobilizado").
 * Função pura — aceita os tokens de cada página para permitir testes unitários rápidos.
 */
export function parseCcbReportPages(pagesTokens: PdfTextToken[][]): ExtractedInventoryItem[] {
  let layout: ColumnLayout | null = null;
  let headerChurchCode: string | null = null;
  const results: ExtractedInventoryItem[] = [];

  for (let pageIdx = 0; pageIdx < pagesTokens.length; pageIdx++) {
    const tokens = pagesTokens[pageIdx] ?? [];
    if (tokens.length === 0) continue;

    const detected = detectColumnLayout(tokens);
    if (detected) {
      layout = detected;
      // Captura código da igreja no cabeçalho da página ("BR 22-4471")
      const headerText = joinTokensInOrder(tokens.filter((t) => t.y > detected.headerY + 5));
      const churchMatch = headerText.match(CHURCH_CODE_IN_LOCALIDADE);
      if (churchMatch?.[1]) {
        headerChurchCode = churchMatch[1];
      }
    }

    if (!layout) continue;

    const maxY = detected ? detected.headerY - 3 : Infinity;
    const bodyTokens = tokens.filter((t) => t.y < maxY);

    // Encontra todas as linhas-âncora pela coluna Código (x < codeEndX)
    const codeTokens = bodyTokens.filter((t) => t.x < layout!.codeEndX);
    const codeLines: { y: number; text: string }[] = [];
    const sortedCode = [...codeTokens].sort((a, b) => b.y - a.y || a.x - b.x);
    for (const tok of sortedCode) {
      const last = codeLines[codeLines.length - 1];
      if (last && Math.abs(last.y - tok.y) <= 2.5) {
        last.text = `${last.text} ${tok.str.trim()}`.replace(/\s+/g, " ").trim();
      } else {
        codeLines.push({ y: tok.y, text: tok.str.trim() });
      }
    }

    const anchors = codeLines.filter((l) => CODE_PATTERN.test(l.text));
    if (anchors.length === 0) continue;

    // Identifica limite inferior de rodapé ("Total", "SIGA -", "Emitido em", "Folha")
    const footerToken = bodyTokens
      .filter(
        (t) =>
          /^(total$|siga\s*-|emitido em|folha\s+\d)/i.test(t.str.trim()) &&
          t.y < anchors[anchors.length - 1]!.y - 3,
      )
      .sort((a, b) => b.y - a.y)[0];
    const footerY = footerToken ? footerToken.y + 3 : 20;

    for (let i = 0; i < anchors.length; i++) {
      const anchor = anchors[i]!;
      const nextAnchor = anchors[i + 1];
      const bandTop = anchor.y + 3.5;
      const bandBottom = nextAnchor ? nextAnchor.y + 3.5 : Math.max(footerY, anchor.y - 36);

      const bandTokens = bodyTokens.filter((t) => t.y <= bandTop && t.y > bandBottom);

      const nomeRaw = joinTokensInOrder(
        bandTokens.filter(
          (t) =>
            t.x >= layout!.nomeStartX &&
            t.x < layout!.nomeEndX &&
            !FOOTER_SKIP_RE.test(t.str),
        ),
      );
      if (!nomeRaw || FOOTER_SKIP_RE.test(nomeRaw) || ehBemImovelDesconsiderado(nomeRaw)) continue;

      const localidadeText = joinTokensInOrder(
        bandTokens.filter((t) => t.x >= layout!.localidadeStartX && t.x < layout!.localidadeEndX),
      );
      const dependenciaText = joinTokensInOrder(
        bandTokens.filter((t) => t.x >= layout!.depStartX && t.x < layout!.depEndX),
      )
        .replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, "")
        .replace(/\s+/g, " ")
        .trim();

      const codigo = restaurarCodigoIgreja(anchor.text, localidadeText, headerChurchCode);
      const localizacao = extrairObsLocalizacao(nomeRaw, dependenciaText);
      const categoria = classificarCategoriaPorDescricao(nomeRaw);

      results.push({
        codigo_patrimonial: codigo,
        descricao: nomeRaw,
        categoria,
        localizacao,
        quantidade: 1,
      });
    }
  }

  return results;
}

/**
 * Fallback local genérico para PDFs de inventário com layout diferente do padrão SIGA
 * (ex.: planilhas exportadas ou tabelas sem todas as colunas padrão).
 */
export function parseGenericInventoryPages(pagesTokens: PdfTextToken[][]): ExtractedInventoryItem[] {
  const results: ExtractedInventoryItem[] = [];
  const lineCodeRe = /(\d{1,3}[-/]\d{3,6}\s*\/\s*\d{1,8})/;

  for (const tokens of pagesTokens) {
    if (!tokens || tokens.length === 0) continue;
    const sorted = [...tokens].sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: PdfTextToken[][] = [];

    for (const tok of sorted) {
      const lastLine = lines[lines.length - 1];
      if (lastLine && Math.abs(lastLine[0]!.y - tok.y) <= 3.5) {
        lastLine.push(tok);
      } else {
        lines.push([tok]);
      }
    }

    for (const line of lines) {
      const ordered = [...line].sort((a, b) => a.x - b.x);
      const fullLine = ordered.map((t) => t.str.trim()).join(" ").replace(/\s+/g, " ").trim();
      if (!fullLine || FOOTER_SKIP_RE.test(fullLine)) continue;

      const codeMatch = fullLine.match(lineCodeRe);
      if (!codeMatch) continue;

      const codigo = codeMatch[1]!.replace(/\s+/g, " ").trim();
      const rest = fullLine.replace(codeMatch[0], "").replace(/\s+/g, " ").trim();
      const descricao = rest
        .replace(/\b(Ativo|Depreciado|Baixado)\b$/i, "")
        .replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, "")
        .replace(/\s+/g, " ")
        .trim();

      if (!descricao || ehBemImovelDesconsiderado(descricao)) continue;

      results.push({
        codigo_patrimonial: codigo,
        descricao,
        categoria: classificarCategoriaPorDescricao(descricao),
        localizacao: extrairObsLocalizacao(descricao, ""),
        quantidade: 1,
      });
    }
  }

  return results;
}

function bytesToLatin1(bytes: Uint8Array): string {
  let out = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return out;
}

function parseToUnicodeCMap(cmapStr: string): Map<number, string> {
  const map = new Map<number, string>();
  for (const m of cmapStr.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const line of m[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      const gid = parseInt(line[1], 16);
      const hex = line[2];
      let text = "";
      for (let i = 0; i < hex.length; i += 4) {
        text += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
      }
      map.set(gid, text);
    }
  }
  for (const m of cmapStr.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const line of m[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      const start = parseInt(line[1], 16);
      const end = parseInt(line[2], 16);
      let dst = parseInt(line[3], 16);
      for (let gid = start; gid <= end; gid++, dst++) {
        map.set(gid, String.fromCharCode(dst));
      }
    }
  }
  return map;
}

function decodeHexWithMap(hex: string, map?: Map<number, string>): string {
  if (!map || map.size === 0) {
    let out = "";
    const step = hex.length >= 4 && hex.slice(0, 2) === "00" ? 4 : 2;
    for (let i = 0; i + step <= hex.length; i += step) {
      out += String.fromCharCode(parseInt(hex.slice(i, i + step), 16));
    }
    return out;
  }
  let out = "";
  for (let i = 0; i + 4 <= hex.length; i += 4) {
    out += map.get(parseInt(hex.slice(i, i + 4), 16)) ?? "";
  }
  return out;
}

function extractStreamTokens(
  streamStr: string,
  pageHeight: number,
  fontMaps: Record<string, Map<number, string>>,
): PdfTextToken[] {
  const isTopDown = /1\.?0*\s+0\.?0*\s+0\.?0*\s+-1\.?0*\s+[\d.-]+\s+[\d.-]+\s+cm/.test(streamStr);
  const tokens: PdfTextToken[] = [];
  let currentFont = "";

  for (const bt of streamStr.matchAll(/BT([\s\S]*?)ET/g)) {
    let x = 0;
    let y = 0;
    let tmFlipY = false;
    const tokenRe =
      /(\/[A-Za-z0-9_.-]+)\s+[-.\d]+\s+Tf|([-.\d]+)\s+([-.\d]+)\s+Td|1\s+0\s+0\s+(-?1)\s+([-.\d]+)\s+([-.\d]+)\s+Tm|<([0-9a-fA-F\s]+)>\s*Tj|\(([^)]*)\)\s*Tj|\[([^\]]+)\]\s*TJ/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(bt[1])) !== null) {
      if (m[1]) {
        currentFont = m[1];
      } else if (m[2] !== undefined) {
        x += parseFloat(m[2]);
        y += parseFloat(m[3]);
      } else if (m[4] !== undefined) {
        tmFlipY = m[4] === "-1";
        x = parseFloat(m[5]);
        y = parseFloat(m[6]);
      } else if (m[7] !== undefined) {
        const txt = decodeHexWithMap(m[7].replace(/\s+/g, ""), fontMaps[currentFont]);
        const finalY = isTopDown || tmFlipY ? pageHeight - y : y;
        if (txt.trim()) tokens.push({ x, y: finalY, str: txt });
      } else if (m[8] !== undefined) {
        const finalY = isTopDown || tmFlipY ? pageHeight - y : y;
        if (m[8].trim()) tokens.push({ x, y: finalY, str: m[8] });
      } else if (m[9] !== undefined) {
        let txt = "";
        for (const sub of m[9].matchAll(/<([0-9a-fA-F\s]+)>|\(([^)]*)\)/g)) {
          if (sub[1]) txt += decodeHexWithMap(sub[1].replace(/\s+/g, ""), fontMaps[currentFont]);
          else if (sub[2]) txt += sub[2];
        }
        const finalY = isTopDown || tmFlipY ? pageHeight - y : y;
        if (txt.trim()) tokens.push({ x, y: finalY, str: txt });
      }
    }
  }

  return tokens;
}

function collectFontMaps(
  doc: PDFDocument,
  resources: PDFDict | undefined,
): Record<string, Map<number, string>> {
  const fontMaps: Record<string, Map<number, string>> = {};
  if (!resources) return fontMaps;

  const fontsEntry = resources.get(PDFName.of("Font"));
  const fontsDict = fontsEntry ? doc.context.lookup(fontsEntry) : undefined;
  if (fontsDict instanceof PDFDict) {
    for (const [k, v] of fontsDict.entries()) {
      const fontObj = doc.context.lookup(v);
      if (fontObj instanceof PDFDict) {
        const toUniRef = fontObj.get(PDFName.of("ToUnicode"));
        if (toUniRef) {
          const stream = doc.context.lookup(toUniRef);
          if (stream instanceof PDFRawStream) {
            fontMaps[k.toString()] = parseToUnicodeCMap(
              bytesToLatin1(decodePDFRawStream(stream).decode()),
            );
          }
        }
      }
    }
  }
  return fontMaps;
}

async function extractPagesTokensWithPdfLib(buffer: ArrayBuffer): Promise<PdfTextToken[][]> {
  const doc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const pagesTokens: PdfTextToken[][] = [];

  for (let p = 0; p < doc.getPageCount(); p++) {
    const page = doc.getPage(p);
    const { height: pageHeight } = page.getSize();
    const resources = page.node.Resources();
    const fontMaps = collectFontMaps(doc, resources);

    const contents = page.node.Contents();
    const refs = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
    let streamStr = "";
    for (const r of refs) {
      const obj = doc.context.lookup(r);
      if (obj instanceof PDFRawStream) {
        streamStr += bytesToLatin1(decodePDFRawStream(obj).decode()) + "\n";
      }
    }

    const tokens = extractStreamTokens(streamStr, pageHeight, fontMaps);

    // Também verifica Form XObjects caso o gerador do PDF encapsule o texto em /XObject
    if (resources) {
      const xobjEntry = resources.get(PDFName.of("XObject"));
      const xobjDict = xobjEntry ? doc.context.lookup(xobjEntry) : undefined;
      if (xobjDict instanceof PDFDict) {
        for (const [, v] of xobjDict.entries()) {
          const xobj = doc.context.lookup(v);
          if (xobj instanceof PDFRawStream && xobj.dict.get(PDFName.of("Subtype"))?.toString() === "/Form") {
            const xResEntry = xobj.dict.get(PDFName.of("Resources"));
            const xRes = xResEntry ? doc.context.lookup(xResEntry) : undefined;
            const xFonts = xRes instanceof PDFDict ? { ...fontMaps, ...collectFontMaps(doc, xRes) } : fontMaps;
            const xStr = bytesToLatin1(decodePDFRawStream(xobj).decode());
            tokens.push(...extractStreamTokens(xStr, pageHeight, xFonts));
          }
        }
      }
    }

    pagesTokens.push(tokens);
  }

  return pagesTokens;
}

/**
 * Lê o PDF localmente no navegador (~50-300ms): primeiro tenta com pdf-lib (sem worker externo)
 * e, se necessário, usa pdfjs-dist. Retorna lista vazia apenas quando o PDF for imagem digitalizada
 * ou de outro layout, acionando o fallback por IA/OCR no servidor.
 */
export async function extrairItensDoPdfLocal(
  fileOrBuffer: File | ArrayBuffer,
): Promise<{ itens: ExtractedInventoryItem[]; observacoes_documento: string | null }> {
  const buffer =
    fileOrBuffer instanceof ArrayBuffer ? fileOrBuffer : await fileOrBuffer.arrayBuffer();

  try {
    const pagesTokens = await extractPagesTokensWithPdfLib(buffer);
    const itensCcb = parseCcbReportPages(pagesTokens);
    const itens = itensCcb.length > 0 ? itensCcb : parseGenericInventoryPages(pagesTokens);
    if (itens.length > 0) {
      return {
        itens,
        observacoes_documento: `Leitura rápida concluída: ${itens.length} itens extraídos de ${pagesTokens.length} página(s).`,
      };
    }
  } catch (err) {
    console.warn("[inventoryPdfParser] Fallback para pdfjs-dist:", err);
  }

  try {
    const [pdfjsLib, workerMod] = await Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]);
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
    }

    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
    });
    const doc = await loadingTask.promise;

    const pagesTokens: PdfTextToken[][] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const tokens: PdfTextToken[] = [];
      for (const raw of content.items) {
        if ("str" in raw && typeof raw.str === "string" && raw.str.trim().length > 0) {
          tokens.push({
            str: raw.str,
            x: raw.transform[4] ?? 0,
            y: raw.transform[5] ?? 0,
          });
        }
      }
      pagesTokens.push(tokens);
    }

    const itensCcb = parseCcbReportPages(pagesTokens);
    const itens = itensCcb.length > 0 ? itensCcb : parseGenericInventoryPages(pagesTokens);
    if (itens.length > 0) {
      return {
        itens,
        observacoes_documento: `Leitura rápida concluída: ${itens.length} itens extraídos de ${doc.numPages} página(s).`,
      };
    }
    return { itens: [], observacoes_documento: null };
  } catch (err) {
    console.warn("[inventoryPdfParser] Fallback para OCR no servidor:", err);
    return { itens: [], observacoes_documento: null };
  }
}