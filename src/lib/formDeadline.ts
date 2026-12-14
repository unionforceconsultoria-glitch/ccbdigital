export const PRAZO_RECOMENDADO_DIA = 5;
export const LIMITE_BLOQUEIO_DIA = 10;

export interface BrazilDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export interface FormDeadlineStatus {
  is148: boolean;
  blocked: boolean;
  inGracePeriod: boolean;
  cutoffDateLabel: string;
  recommendedDateLabel: string;
  message: string;
}

export interface OpeningNoticeStatus {
  severity: "info" | "warning" | "blocked";
  title: string;
  description: string;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

export function getBrazilDateParts(now: Date = new Date()): BrazilDateParts {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);

    const year = Number(parts.find((p) => p.type === "year")?.value);
    const month = Number(parts.find((p) => p.type === "month")?.value);
    const day = Number(parts.find((p) => p.type === "day")?.value);
    if (year && month && day) {
      return { year, month, day };
    }
  } catch {
    // Fallback fixo em UTC-3 (horário oficial de Brasília)
  }

  const brt = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  return {
    year: brt.getUTCFullYear(),
    month: brt.getUTCMonth() + 1,
    day: brt.getUTCDate(),
  };
}

export function isFormulario148(tipoFormulario: string): boolean {
  return /(?:^|\b)14\.8(?:\b|$)/.test(tipoFormulario.trim());
}

/**
 * Até o dia 10 (horário de Brasília), retorna o mês anterior (YYYY-MM).
 * Após o dia 10 (a partir do dia 11), retorna o mês atual (YYYY-MM).
 */
export function getDefaultReferenceMonth(now: Date = new Date()): string {
  const { year, month, day } = getBrazilDateParts(now);
  if (day <= LIMITE_BLOQUEIO_DIA) {
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    return `${prevYear}-${pad2(prevMonth)}`;
  }
  return `${year}-${pad2(month)}`;
}

/**
 * Monta o mês de referência (YYYY-MM) a partir apenas do mês ("01".."12"),
 * usando o ano atual no horário de Brasília (com ajuste seguro para dezembro entre 01/01 e 10/01).
 */
export function buildReferenceMonthFromMonth(monthValue: string, now: Date = new Date()): string {
  const { year, month, day } = getBrazilDateParts(now);
  const parsed = Number(monthValue);
  const mm = pad2(Number.isFinite(parsed) && parsed >= 1 && parsed <= 12 ? parsed : month);
  if (month === 1 && day <= LIMITE_BLOQUEIO_DIA && mm === "12") {
    return `${year - 1}-12`;
  }
  return `${year}-${mm}`;
}

export function getDeadlineDatesForMonth(mesReferencia: string): {
  refYear: number;
  refMonth: number;
  dueYear: number;
  dueMonth: number;
  recommendedDateLabel: string;
  cutoffDateLabel: string;
} | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec((mesReferencia || "").trim());
  if (!match) return null;

  const refYear = Number(match[1]);
  const refMonth = Number(match[2]);
  const dueYear = refMonth === 12 ? refYear + 1 : refYear;
  const dueMonth = refMonth === 12 ? 1 : refMonth + 1;

  return {
    refYear,
    refMonth,
    dueYear,
    dueMonth,
    recommendedDateLabel: `${pad2(PRAZO_RECOMENDADO_DIA)}/${pad2(dueMonth)}/${dueYear}`,
    cutoffDateLabel: `${pad2(LIMITE_BLOQUEIO_DIA)}/${pad2(dueMonth)}/${dueYear}`,
  };
}

export function evaluateFormDeadline(
  tipoFormulario: string,
  mesReferencia: string,
  now: Date = new Date(),
): FormDeadlineStatus {
  const is148 = isFormulario148(tipoFormulario);
  const dates = getDeadlineDatesForMonth(mesReferencia);
  if (!dates) {
    return {
      is148,
      blocked: false,
      inGracePeriod: false,
      cutoffDateLabel: "",
      recommendedDateLabel: "",
      message: "",
    };
  }

  const today = getBrazilDateParts(now);
  const todayKey = today.year * 10000 + today.month * 100 + today.day;
  const idealKey = dates.dueYear * 10000 + dates.dueMonth * 100 + PRAZO_RECOMENDADO_DIA;
  const cutoffKey = dates.dueYear * 10000 + dates.dueMonth * 100 + LIMITE_BLOQUEIO_DIA;
  const refLabel = `${pad2(dates.refMonth)}/${dates.refYear}`;
  const nomeForm = tipoFormulario.trim();

  if (todayKey > cutoffKey) {
    return {
      is148,
      blocked: true,
      inGracePeriod: false,
      cutoffDateLabel: dates.cutoffDateLabel,
      recommendedDateLabel: dates.recommendedDateLabel,
      message: nomeForm
        ? `Envio bloqueado: o formulário ${nomeForm} referente a ${refLabel} está atrasado. O prazo de envio era até o dia ${PRAZO_RECOMENDADO_DIA} (${dates.recommendedDateLabel}), com bloqueio automático após o dia ${LIMITE_BLOQUEIO_DIA} (${dates.cutoffDateLabel}).`
        : `Envio bloqueado: o prazo para envio dos formulários referentes a ${refLabel} já encerrou. O envio era até o dia ${PRAZO_RECOMENDADO_DIA} (${dates.recommendedDateLabel}), com bloqueio automático após o dia ${LIMITE_BLOQUEIO_DIA} (${dates.cutoffDateLabel}).`,
    };
  }

  if (todayKey > idealKey) {
    return {
      is148,
      blocked: false,
      inGracePeriod: true,
      cutoffDateLabel: dates.cutoffDateLabel,
      recommendedDateLabel: dates.recommendedDateLabel,
      message: `Atenção: o prazo ideal para envio dos formulários de ${refLabel} era até o dia ${PRAZO_RECOMENDADO_DIA} (${dates.recommendedDateLabel}). Você ainda pode enviar até o dia ${LIMITE_BLOQUEIO_DIA} (${dates.cutoffDateLabel}); após essa data o envio atrasado será bloqueado.`,
    };
  }

  return {
    is148,
    blocked: false,
    inGracePeriod: false,
    cutoffDateLabel: dates.cutoffDateLabel,
    recommendedDateLabel: dates.recommendedDateLabel,
    message: "",
  };
}

export const evaluateForm148Deadline = evaluateFormDeadline;

export function getOpeningNoticeStatus(now: Date = new Date()): OpeningNoticeStatus {
  const { day } = getBrazilDateParts(now);

  if (day <= PRAZO_RECOMENDADO_DIA) {
    return {
      severity: "info",
      title: "Prazo regular em aberto",
      description: `Hoje é dia ${pad2(day)}. Todos os formulários devem ser enviados até o dia ${PRAZO_RECOMENDADO_DIA} de cada mês.`,
    };
  }

  if (day <= LIMITE_BLOQUEIO_DIA) {
    return {
      severity: "warning",
      title: "Atenção ao prazo final",
      description: `Hoje é dia ${pad2(day)}. O prazo ideal até o dia ${PRAZO_RECOMENDADO_DIA} já passou; todos os formulários do mês anterior serão bloqueados automaticamente após o dia ${LIMITE_BLOQUEIO_DIA}.`,
    };
  }

  return {
    severity: "blocked",
    title: "Bloqueio ativo para formulários atrasados",
    description: `Hoje é dia ${pad2(day)}. O envio em atraso de todos os formulários do mês anterior está bloqueado após o dia ${LIMITE_BLOQUEIO_DIA}. O mês de referência já está atualizado para o mês atual.`,
  };
}
