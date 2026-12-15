export interface Igreja {
  id: number;
  nome: string;
}

export const igrejas: Igreja[] = ([
  { id: 1, nome: "Eldorado" },
  { id: 2, nome: "G. Campos" },
  { id: 3, nome: "Jd. Estrela" },
  { id: 4, nome: "Pq. Industrial" },
  { id: 5, nome: "Jd. Braga" },
  { id: 6, nome: "Cidadania" },
  { id: 7, nome: "Bela Vista" },

  { id: 8, nome: "Ipigua" },
  { id: 9, nome: "Santa Ana" },
  { id: 10, nome: "Floresta Parque" },
  { id: 11, nome: "Jd. Jaguare" },
  { id: 12, nome: "S. Felicio" },
  { id: 13, nome: "São Pedro" },
  { id: 14, nome: "Santa Clara" },
  { id: 15, nome: "Cidade Alta (N. Esperança)" },

  { id: 16, nome: "Central" },
  { id: 17, nome: "Vila Imperial Benjamim" },
  { id: 18, nome: "Solo Sagrado" },
  { id: 19, nome: "Jd. Alice" },
  { id: 20, nome: "Sto. Antônio" },
  { id: 21, nome: "Cond. Alvorada" },
  { id: 22, nome: "Jd. Maracanã" },

  { id: 23, nome: "Jd. Caetano" },
  { id: 24, nome: "Hospedaria" },
  { id: 25, nome: "Jd. Urano" },
  { id: 26, nome: "Jd. S. Francisco" },
  { id: 27, nome: "Cond. Navarrete" },
  { id: 28, nome: "Cidade Jardim" },
  { id: 29, nome: "Luz da Esperança" },

  { id: 30, nome: "Maquininha" },
  { id: 31, nome: "Talhados" },
  { id: 32, nome: "Planalto" },
  { id: 33, nome: "São Tomaz (Cond. N. S. Aparecida)" },
  { id: 34, nome: "Cond. Todos os Santos" },
  { id: 35, nome: "Res. Doca Vetorazo" },
  { id: 36, nome: "Sala de Costura" },
  { id: 37, nome: "Marialda Mello" },

  { id: 38, nome: "Eng. Schmidt" },
  { id: 39, nome: "Vila Toninho" },
  { id: 40, nome: "Cristo Rei" },
  { id: 41, nome: "Amoras II" },
  { id: 42, nome: "Santa Maria" },
  { id: 43, nome: "São Carlos" },
  { id: 44, nome: "Maria Serante" },
  { id: 45, nome: "Parque da Fraternidade" },
] as Igreja[]).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

export const tiposFormulario = [
  "14.1 Declaração de bens móveis",
  "14.2 Ocorrência de entrada de bens móveis",
  "14.3 Declaração saída de bens móveis",
  "14.4 Declaração de retirada de bens",
  "14.5 Ata de inventário de bens móveis",
  "14.6 Alteração de cadastro de bens",
  "14.7 Movimentação interna de bens",
  "14.8 Movimento mensal de bens",
  "14.9 Declaração de bens móveis N.F",
];
