import { describe, expect, it } from "vitest";
import { evaluateForm148Deadline, getOpeningNoticeStatus, isFormulario148 } from "@/lib/formDeadline";

const brtDate = (isoWithoutTz: string) => new Date(`${isoWithoutTz}-03:00`);

describe("regra de prazo e bloqueio do formulário 14.8", () => {
  it("identifica corretamente apenas o formulário 14.8", () => {
    expect(isFormulario148("14.8 Movimento mensal de bens")).toBe(true);
    expect(isFormulario148("14.1 Declaração de bens móveis")).toBe(false);
    expect(isFormulario148("14.9 Declaração de bens móveis N.F")).toBe(false);
  });

  it("permite envio regular até o dia 5 do mês seguinte", () => {
    const res = evaluateForm148Deadline(
      "14.8 Movimento mensal de bens",
      "2026-11",
      brtDate("2026-12-05T23:59:00"),
    );
    expect(res.blocked).toBe(false);
    expect(res.inGracePeriod).toBe(false);
  });

  it("mostra atenção entre os dias 6 e 10 sem bloquear", () => {
    const day6 = evaluateForm148Deadline(
      "14.8 Movimento mensal de bens",
      "2026-11",
      brtDate("2026-12-06T00:01:00"),
    );
    expect(day6.blocked).toBe(false);
    expect(day6.inGracePeriod).toBe(true);

    const day10 = evaluateForm148Deadline(
      "14.8 Movimento mensal de bens",
      "2026-11",
      brtDate("2026-12-10T23:59:59"),
    );
    expect(day10.blocked).toBe(false);
    expect(day10.inGracePeriod).toBe(true);
  });

  it("bloqueia 14.8 atrasado após o dia 10 do mês seguinte, inclusive na virada de ano", () => {
    const day11 = evaluateForm148Deadline(
      "14.8 Movimento mensal de bens",
      "2026-11",
      brtDate("2026-12-11T00:00:00"),
    );
    expect(day11.blocked).toBe(true);

    const decAtJan10 = evaluateForm148Deadline(
      "14.8 Movimento mensal de bens",
      "2026-12",
      brtDate("2027-01-10T18:00:00"),
    );
    expect(decAtJan10.blocked).toBe(false);

    const decAtJan11 = evaluateForm148Deadline(
      "14.8 Movimento mensal de bens",
      "2026-12",
      brtDate("2027-01-11T08:00:00"),
    );
    expect(decAtJan11.blocked).toBe(true);
  });

  it("não bloqueia outros formulários após o dia 10", () => {
    const res = evaluateForm148Deadline(
      "14.1 Declaração de bens móveis",
      "2026-11",
      brtDate("2026-12-14T15:00:00"),
    );
    expect(res.blocked).toBe(false);
    expect(res.inGracePeriod).toBe(false);
  });

  it("gera status correto para o aviso de abertura", () => {
    expect(getOpeningNoticeStatus(brtDate("2026-12-05T10:00:00")).severity).toBe("info");
    expect(getOpeningNoticeStatus(brtDate("2026-12-08T10:00:00")).severity).toBe("warning");
    expect(getOpeningNoticeStatus(brtDate("2026-12-14T10:00:00")).severity).toBe("blocked");
  });
});
