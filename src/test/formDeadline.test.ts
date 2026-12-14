import { describe, expect, it } from "vitest";
import {
  buildReferenceMonthFromMonth,
  evaluateFormDeadline,
  getDefaultReferenceMonth,
  getOpeningNoticeStatus,
  isFormulario148,
} from "@/lib/formDeadline";

const brtDate = (isoWithoutTz: string) => new Date(`${isoWithoutTz}-03:00`);

describe("regra de prazo, bloqueio e mês de referência para todos os formulários", () => {
  it("identifica corretamente o formulário 14.8", () => {
    expect(isFormulario148("14.8 Movimento mensal de bens")).toBe(true);
    expect(isFormulario148("14.1 Declaração de bens móveis")).toBe(false);
    expect(isFormulario148("14.9 Declaração de bens móveis N.F")).toBe(false);
  });

  it("permite envio regular até o dia 5 do mês seguinte para qualquer formulário", () => {
    for (const form of [
      "14.8 Movimento mensal de bens",
      "14.1 Declaração de bens móveis",
      "14.9 Declaração de bens móveis N.F",
    ]) {
      const res = evaluateFormDeadline(form, "2026-11", brtDate("2026-12-05T23:59:00"));
      expect(res.blocked).toBe(false);
      expect(res.inGracePeriod).toBe(false);
    }
  });

  it("mostra atenção entre os dias 6 e 10 sem bloquear para qualquer formulário", () => {
    const day6 = evaluateFormDeadline(
      "14.1 Declaração de bens móveis",
      "2026-11",
      brtDate("2026-12-06T00:01:00"),
    );
    expect(day6.blocked).toBe(false);
    expect(day6.inGracePeriod).toBe(true);

    const day10 = evaluateFormDeadline(
      "14.8 Movimento mensal de bens",
      "2026-11",
      brtDate("2026-12-10T23:59:59"),
    );
    expect(day10.blocked).toBe(false);
    expect(day10.inGracePeriod).toBe(true);
  });

  it("bloqueia TODOS os formulários atrasados após o dia 10 do mês seguinte, inclusive na virada de ano", () => {
    for (const form of [
      "14.8 Movimento mensal de bens",
      "14.1 Declaração de bens móveis",
      "14.9 Declaração de bens móveis N.F",
      "",
    ]) {
      const day11 = evaluateFormDeadline(form, "2026-11", brtDate("2026-12-11T00:00:00"));
      expect(day11.blocked).toBe(true);
    }

    const decAtJan10 = evaluateFormDeadline(
      "14.1 Declaração de bens móveis",
      "2026-12",
      brtDate("2027-01-10T18:00:00"),
    );
    expect(decAtJan10.blocked).toBe(false);

    const decAtJan11 = evaluateFormDeadline(
      "14.1 Declaração de bens móveis",
      "2026-12",
      brtDate("2027-01-11T08:00:00"),
    );
    expect(decAtJan11.blocked).toBe(true);
  });

  it("define mês de referência como mês anterior até dia 10 e mês atual após dia 10", () => {
    expect(getDefaultReferenceMonth(brtDate("2026-12-01T08:00:00"))).toBe("2026-11");
    expect(getDefaultReferenceMonth(brtDate("2026-12-10T23:59:00"))).toBe("2026-11");
    expect(getDefaultReferenceMonth(brtDate("2026-12-11T00:01:00"))).toBe("2026-12");
    expect(getDefaultReferenceMonth(brtDate("2026-12-14T20:00:00"))).toBe("2026-12");

    // Virada de ano
    expect(getDefaultReferenceMonth(brtDate("2027-01-10T12:00:00"))).toBe("2026-12");
    expect(getDefaultReferenceMonth(brtDate("2027-01-11T12:00:00"))).toBe("2027-01");
  });

  it("monta YYYY-MM usando apenas o mês escolhido e o ano atual no horário de Brasília", () => {
    expect(buildReferenceMonthFromMonth("11", brtDate("2026-12-14T20:00:00"))).toBe("2026-11");
    expect(buildReferenceMonthFromMonth("12", brtDate("2026-12-14T20:00:00"))).toBe("2026-12");
    expect(buildReferenceMonthFromMonth("01", brtDate("2027-01-05T10:00:00"))).toBe("2027-01");
    expect(buildReferenceMonthFromMonth("12", brtDate("2027-01-05T10:00:00"))).toBe("2026-12");
    expect(buildReferenceMonthFromMonth("12", brtDate("2027-01-11T10:00:00"))).toBe("2027-12");
  });

  it("gera status correto para o aviso de abertura sem restringir apenas ao 14.8", () => {
    const info = getOpeningNoticeStatus(brtDate("2026-12-05T10:00:00"));
    const warning = getOpeningNoticeStatus(brtDate("2026-12-08T10:00:00"));
    const blocked = getOpeningNoticeStatus(brtDate("2026-12-14T10:00:00"));

    expect(info.severity).toBe("info");
    expect(warning.severity).toBe("warning");
    expect(blocked.severity).toBe("blocked");
    expect(warning.description).not.toContain("14.8");
    expect(blocked.title).not.toContain("14.8");
    expect(blocked.description).not.toContain("14.8");
  });
});
