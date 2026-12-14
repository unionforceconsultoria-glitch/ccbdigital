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

export function evaluateForm148Deadline(
  tipoFormulario: string,
  mesReferencia: string,
  now: Date = new Date(),
): FormDeadlineStatus {
  if (!isFormulario148(tipoFormulario)) {
    return {
      is148: false,
      blocked: false,
      inGracePeriod: false,
      cutoffDateLabel: "",
      recommendedDateLabel: "",
      message: "",
    };
  }

  const dates = getDeadlineDatesForMonth(mesReferencia);
  if (!dates) {
    return {
      is148: true,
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

  if (todayKey > cutoffKey) {
    return {
      is148: true,
      blocked: true,
      inGracePeriod: false,
      cutoffDateLabel: dates.cutoffDateLabel,
      recommendedDateLabel: dates.recommendedDateLabel,
      message: `Envio bloqueado: o formulário 14.8 referente a ${refLabel} está atrasado. O prazo de envio era até o dia ${PRAZO_RECOMENDADO_DIA} (${dates.recommendedDateLabel}), com bloqueio automático após o dia ${LIMITE_BLOQUEIO_DIA} (${dates.cutoffDateLabel}).`,
    };
  }

  if (todayKey > idealKey) {
    return {
      is148: true,
      blocked: false,
      inGracePeriod: true,
      cutoffDateLabel: dates.cutoffDateLabel,
      recommendedDateLabel: dates.recommendedDateLabel,
      message: `Atenção: o prazo ideal para envio do formulário 14.8 (${refLabel}) era até o dia ${PRAZO_RECOMENDADO_DIA} (${dates.recommendedDateLabel}). Você ainda pode enviar até o dia ${LIMITE_BLOQUEIO_DIA} (${dates.cutoffDateLabel}); após essa data o envio atrasado será bloqueado.`,
    };
  }

  return {
    is148: true,
    blocked: false,
    inGracePeriod: false,
    cutoffDateLabel: dates.cutoffDateLabel,
    recommendedDateLabel: dates.recommendedDateLabel,
    message: "",
  };
}

export function getOpeningNoticeStatus(now: Date = new Date()): OpeningNoticeStatus {
  const { day } = getBrazilDateParts(now);

  if (day <= PRAZO_RECOMENDADO_DIA) {
    return {
      severity: "info",
      title: "Prazo regular em aberto",
      description: `Hoje é dia ${pad2(day)}. Os formulários devem ser enviados até o dia ${PRAZO_RECOMENDADO_DIA} de cada mês.`,
    };
  }

  if (day <= LIMITE_BLOQUEIO_DIA) {
    return {
      severity: "warning",
      title: "Atenção ao prazo final",
      description: `Hoje é dia ${pad2(day)}. O prazo ideal até o dia ${PRAZO_RECOMENDADO_DIA} já passou; o formulário 14.8 do mês anterior será bloqueado após o dia ${LIMITE_BLOQUEIO_DIA}.`,
    };
  }

  return {
    severity: "blocked",
    title: "Bloqueio ativo para 14.8 atrasado",
    description: `Hoje é dia ${pad2(day)}. Envios atrasados do formulário 14.8 estão bloqueados após o dia ${LIMITE_BLOQUEIO_DIA}.`,
  };
}
