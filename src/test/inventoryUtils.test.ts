import { describe, it, expect } from "vitest";
import {
  agruparItensParaConferencia,
  classificarResultados,
  calcularResumoInventario,
  normalizarChaveGrupo,
  encontrarItemPorCodigo,
  parseCodigoPatrimonial,
  marcarPendentesComoNaoEncontrados,
  ehBemImovelDesconsiderado,
  filtrarBensMoveisInventario,
  type InventarioItem,
  type BemExtra,
} from "@/lib/inventoryUtils";
import { parseCcbReportPages } from "@/lib/inventoryPdfParser";
import { playCompletionSound, playConfirmSound } from "@/lib/inventorySounds";

function makeItem(overrides: Partial<InventarioItem> & { id: string; descricao: string }): InventarioItem {
  const categoria = overrides.categoria ?? "Mobiliário";
  const localizacao = overrides.localizacao ?? null;
  return {
    inventario_id: "inv-1",
    codigo_patrimonial: null,
    categoria,
    localizacao,
    grupo_chave: normalizarChaveGrupo(overrides.descricao, categoria, localizacao),
    quantidade_esperada: 1,
    quantidade_encontrada: null,
    status_conferencia: "pendente",
    status_etiqueta: "presente_legivel",
    metodo_conferencia: null,
    observacoes: null,
    conferido_em: null,
    ...overrides,
  };
}

describe("Inventário Patrimonial — regras de agrupamento e classificação", () => {
  it("agrupa 80 bancos de madeira idênticos preservando códigos individuais sem juntar bens diferentes", () => {
    const bancos = Array.from({ length: 80 }, (_, idx) =>
      makeItem({
        id: `b-${idx + 1}`,
        codigo_patrimonial: `PAT-${String(idx + 1).padStart(4, "0")}`,
        descricao: "Banco de madeira",
        categoria: "Mobiliário",
      }),
    );
    const cadeira = makeItem({
      id: "c-1",
      codigo_patrimonial: "PAT-0900",
      descricao: "Banco de madeira infantil",
      categoria: "Mobiliário",
    });

    const grupos = agruparItensParaConferencia([...bancos, cadeira]);
    expect(grupos).toHaveLength(2);

    const grupoBancos = grupos.find((g) => g.descricao === "Banco de madeira")!;
    expect(grupoBancos.quantidade_esperada).toBe(80);
    expect(grupoBancos.itens).toHaveLength(80);
    expect(grupoBancos.itens[0]!.codigo_patrimonial).toBe("PAT-0001");
    expect(grupoBancos.itens[79]!.codigo_patrimonial).toBe("PAT-0080");
  });

  it("classifica bem encontrado sem etiqueta como ENCONTRADO e pendência de etiqueta, nunca como não encontrado", () => {
    const itemSemEtiqueta = makeItem({
      id: "i-1",
      codigo_patrimonial: "PAT-100",
      descricao: "Mesa de som 16 canais",
      categoria: "Som",
      status_conferencia: "encontrado",
      status_etiqueta: "ausente",
      quantidade_encontrada: 1,
    });
    const itemNaoEncontrado = makeItem({
      id: "i-2",
      codigo_patrimonial: "PAT-101",
      descricao: "Microfone sem fio",
      categoria: "Som",
      status_conferencia: "nao_encontrado",
      quantidade_encontrada: 0,
    });
    const itemDanificado = makeItem({
      id: "i-3",
      codigo_patrimonial: "PAT-102",
      descricao: "Ventilador de parede",
      categoria: "Climatização",
      status_conferencia: "encontrado",
      status_etiqueta: "danificada",
      quantidade_encontrada: 1,
    });
    const extra: BemExtra = {
      id: "ex-1",
      inventario_id: "inv-1",
      descricao: "Bebedouro industrial",
      quantidade: 1,
      codigo_patrimonial: null,
      localizacao: "Cozinha",
      observacoes: "Sem plaqueta",
    };

    const cl = classificarResultados([itemSemEtiqueta, itemNaoEncontrado, itemDanificado], [extra]);
    expect(cl.encontrados.map((i) => i.id)).toContain("i-1");
    expect(cl.naoEncontrados.map((i) => i.id)).not.toContain("i-1");
    expect(cl.semEtiqueta.map((i) => i.id)).toEqual(["i-1"]);
    expect(cl.naoEncontrados.map((i) => i.id)).toEqual(["i-2"]);
    expect(cl.etiquetasDanificadasOuIlegiveis.map((i) => i.id)).toEqual(["i-3"]);
    expect(cl.bensExtras).toHaveLength(1);

    const resumo = calcularResumoInventario([itemSemEtiqueta, itemNaoEncontrado, itemDanificado], [extra]);
    expect(resumo.encontrados).toBe(2);
    expect(resumo.nao_encontrados).toBe(1);
    expect(resumo.sem_etiqueta).toBe(1);
    expect(resumo.etiquetas_danificadas).toBe(1);
    expect(resumo.bens_extras).toBe(1);
  });

  it("reconhece o código da etiqueta CCB (ex.: '22-4471 / 000001') com ou sem pontuação/espaços ou pelo sequencial", () => {
    const itens = [
      makeItem({ id: "1", codigo_patrimonial: "22-4471 / 000001", descricao: "56 - EXTINTOR PÓ QUÍMICO SECO 4KG" }),
      makeItem({ id: "2", codigo_patrimonial: "22-4471 / 000002", descricao: "4 - CADEIRA MADEIRA ASSENTO ESTOFADO" }),
    ];

    expect(encontrarItemPorCodigo(itens, "22-4471 / 000001")?.id).toBe("1");
    expect(encontrarItemPorCodigo(itens, "22-4471/000001")?.id).toBe("1");
    expect(encontrarItemPorCodigo(itens, "22/4471 / 001")?.id).toBe("1");
    expect(encontrarItemPorCodigo(itens, "22/4471/1")?.id).toBe("1");
    expect(encontrarItemPorCodigo(itens, "224471000001")?.id).toBe("1");
    expect(encontrarItemPorCodigo(itens, "  22-4471 / 000001\n")?.id).toBe("1");
    expect(encontrarItemPorCodigo(itens, "*22-4471/000001*")?.id).toBe("1");
    expect(encontrarItemPorCodigo(itens, "000002")?.id).toBe("2");
    expect(encontrarItemPorCodigo(itens, "2")?.id).toBe("2");
    expect(encontrarItemPorCodigo(itens, "999999")).toBeUndefined();
  });

  it("separa código da igreja e código do item e não confunde etiquetas de outra igreja", () => {
    expect(parseCodigoPatrimonial("22-4471 / 000001")).toEqual({
      codigoIgreja: "22-4471",
      codigoItem: "000001",
    });
    expect(parseCodigoPatrimonial("22/4472/002")).toEqual({
      codigoIgreja: "22-4472",
      codigoItem: "002",
    });
    expect(parseCodigoPatrimonial("22-4479 / 000001")).toEqual({
      codigoIgreja: "22-4479",
      codigoItem: "000001",
    });
    expect(parseCodigoPatrimonial("001")).toEqual({
      codigoIgreja: null,
      codigoItem: "001",
    });

    const itensIgreja4471 = [
      makeItem({ id: "1", codigo_patrimonial: "22-4471 / 000001", descricao: "EXTINTOR" }),
      makeItem({ id: "2", codigo_patrimonial: "22-2925 / 000152", descricao: "BANCO DE MADEIRA" }),
    ];
    expect(encontrarItemPorCodigo(itensIgreja4471, "22-4472 / 000001")).toBeUndefined();
    expect(encontrarItemPorCodigo(itensIgreja4471, "22/4472/001")).toBeUndefined();
    expect(encontrarItemPorCodigo(itensIgreja4471, "22-2925 / 000152 127")?.id).toBe("2");
    expect(encontrarItemPorCodigo(itensIgreja4471, "222925000152127")?.id).toBe("2");
  });

  it("unifica bens repetidos somente quando pertencem à mesma dependência e têm a mesma descrição", () => {
    const itens = [
      makeItem({
        id: "b1",
        codigo_patrimonial: "22-2925 / 000149",
        descricao: "13 - BEBEDOURO D'ÁGUA / PURIFICADOR DE ÁGUA 100 LITROS",
        localizacao: "SANITARIO FEMININO",
      }),
      makeItem({
        id: "b2",
        codigo_patrimonial: "22-2925 / 000150",
        descricao: "13 - BEBEDOURO D'ÁGUA / PURIFICADOR DE ÁGUA 100 LITROS",
        localizacao: "SANITARIO MASCULINO",
      }),
      makeItem({
        id: "b3",
        codigo_patrimonial: "22-2925 / 000152",
        descricao: "1 - BANCO DE MADEIRA / GENUFLEXÓRIO COM 2,69M DE COMPRIMENTO",
        localizacao: "SALAO DE CULTO",
      }),
      makeItem({
        id: "b4",
        codigo_patrimonial: "22-2925 / 000153",
        descricao: "1 - BANCO DE MADEIRA / GENUFLEXÓRIO COM 2,69M DE COMPRIMENTO",
        localizacao: "SALAO DE CULTO",
      }),
      makeItem({
        id: "b5",
        codigo_patrimonial: "22-2925 / 000159",
        descricao: "1 - BANCO DE MADEIRA / GENUFLEXÓRIO COM 2,69M DE COMPRIMENTO",
        localizacao: "ATRIO ESQUERDO",
      }),
    ];

    const grupos = agruparItensParaConferencia(itens);
    expect(grupos).toHaveLength(4);

    const bancosSalao = grupos.find(
      (g) => g.dependencias === "SALAO DE CULTO" && g.descricao.includes("2,69M"),
    )!;
    expect(bancosSalao.quantidade_esperada).toBe(2);
    expect(bancosSalao.itens.map((i) => i.codigo_patrimonial)).toEqual([
      "22-2925 / 000152",
      "22-2925 / 000153",
    ]);

    const bancoAtrio = grupos.find((g) => g.dependencias === "ATRIO ESQUERDO")!;
    expect(bancoAtrio.quantidade_esperada).toBe(1);

    const bebedouroFem = grupos.find((g) => g.dependencias === "SANITARIO FEMININO")!;
    const bebedouroMasc = grupos.find((g) => g.dependencias === "SANITARIO MASCULINO")!;
    expect(bebedouroFem.quantidade_esperada).toBe(1);
    expect(bebedouroMasc.quantidade_esperada).toBe(1);
  });

  it("extrai itens localmente do PDF CCB restaurando código da igreja e removendo datas da dependência", () => {
    const pageTokens = [
      { str: "BR", x: 65, y: 481 },
      { str: "22-4471", x: 76, y: 481 },
      { str: "ódigo", x: 8, y: 434 },
      { str: "Nome", x: 66, y: 434 },
      { str: "Fornecedor", x: 257, y: 434 },
      { str: "Localidade", x: 386, y: 434 },
      { str: "Conta", x: 436, y: 434 },
      { str: "Dependência", x: 519, y: 434 },
      { str: "Dt.", x: 582, y: 434 },
      { str: "Aquisição", x: 594, y: 434 },
      // Linha 1 (código com primeiro dígito cortado na margem esquerda)
      { str: "2-4471", x: 7, y: 422 },
      { str: "/", x: 31, y: 422 },
      { str: "000001", x: 36, y: 422 },
      { str: "56 - EXTINTOR PÓ QUÍMICO SECO 4KG", x: 66, y: 422 },
      { str: "NENHUM", x: 248, y: 422 },
      { str: "BR 22-4471", x: 387, y: 422 },
      { str: "SALAO DE CULTO", x: 519, y: 422 },
      { str: "05/08/2009", x: 592, y: 422 },
      // Linha 2 (banco com OBS: SALINHA DE ORAÇÃO)
      { str: "2-4471", x: 7, y: 405 },
      { str: "/", x: 31, y: 405 },
      { str: "000006", x: 36, y: 405 },
      { str: "1 - BANCO DE MADEIRA 2,34M OBS: SALINHA DE ORAÇÃO", x: 66, y: 405 },
      { str: "NENHUM", x: 248, y: 405 },
      { str: "BR 22-4471", x: 387, y: 405 },
      { str: "SALAO DE CULTO", x: 519, y: 405 },
    ];

    const itens = parseCcbReportPages([pageTokens]);
    expect(itens).toHaveLength(2);
    expect(itens[0]).toEqual({
      codigo_patrimonial: "22-4471 / 000001",
      descricao: "56 - EXTINTOR PÓ QUÍMICO SECO 4KG",
      categoria: "Segurança",
      localizacao: "SALAO DE CULTO",
      quantidade: 1,
    });
    expect(itens[1]).toEqual({
      codigo_patrimonial: "22-4471 / 000006",
      descricao: "1 - BANCO DE MADEIRA 2,34M OBS: SALINHA DE ORAÇÃO",
      categoria: "Mobiliário",
      localizacao: "SALINHA DE ORAÇÃO",
      quantidade: 1,
    });
  });

  it("considera itens pendentes (não selecionados) como não encontrados na finalização", () => {
    const pendente = makeItem({ id: "p-1", codigo_patrimonial: "22-2925 / 000010", descricao: "EXTINTOR" });
    const encontrado = makeItem({
      id: "e-1",
      codigo_patrimonial: "22-2925 / 000011",
      descricao: "VENTILADOR",
      status_conferencia: "encontrado",
      quantidade_encontrada: 1,
    });

    const consolidados = marcarPendentesComoNaoEncontrados([pendente, encontrado]);
    expect(consolidados[0]!.status_conferencia).toBe("nao_encontrado");
    expect(consolidados[0]!.quantidade_encontrada).toBe(0);
    expect(consolidados[1]!.status_conferencia).toBe("encontrado");

    const cl = classificarResultados(consolidados, []);
    expect(cl.naoEncontrados.map((i) => i.id)).toEqual(["p-1"]);
    expect(cl.encontrados.map((i) => i.id)).toEqual(["e-1"]);
  });

  it("desconsidera Reforma, Construção, Benfeitorias e Terreno do inventário de bens móveis", () => {
    const itens = [
      makeItem({ id: "1", codigo_patrimonial: "22-2925 / 000142", descricao: "50 - TERRENO TERRENO SANTA ANA" }),
      makeItem({ id: "2", codigo_patrimonial: "22-2925 / 000143", descricao: "60 - CONSTRUÇÃO CONSTRUCAO ESTANCIA SANTA ANA" }),
      makeItem({ id: "3", codigo_patrimonial: "22-2925 / 000144", descricao: "70 - REFORMA REFORMA ESTANCIA SANTA ANA" }),
      makeItem({ id: "4", codigo_patrimonial: "22-2925 / 002460", descricao: "70 - REFORMA ENCERRAMENTO REFORMA" }),
      makeItem({ id: "5", codigo_patrimonial: "22-2925 / 002490", descricao: "71 - BENFEITORIAS NO IMÓVEL" }),
      makeItem({ id: "6", codigo_patrimonial: "22-2925 / 002486", descricao: "18.002 - MICROFONE S/FIO" }),
    ];

    expect(ehBemImovelDesconsiderado("70 - REFORMA ENCERRAMENTO REFORMA")).toBe(true);
    expect(ehBemImovelDesconsiderado("60 - CONSTRUÇÃO")).toBe(true);
    expect(ehBemImovelDesconsiderado("BENFEITORIAS")).toBe(true);
    expect(ehBemImovelDesconsiderado("50 - TERRENO")).toBe(true);
    expect(ehBemImovelDesconsiderado("18.002 - MICROFONE S/FIO")).toBe(false);

    const moveis = filtrarBensMoveisInventario(itens);
    expect(moveis.map((i) => i.id)).toEqual(["6"]);
    expect(agruparItensParaConferencia(itens)).toHaveLength(1);
  });

  it("executa os sons de confirmação e conclusão sem erro mesmo em ambiente sem Web Audio", () => {
    expect(() => playConfirmSound()).not.toThrow();
    expect(() => playCompletionSound()).not.toThrow();
  });
});