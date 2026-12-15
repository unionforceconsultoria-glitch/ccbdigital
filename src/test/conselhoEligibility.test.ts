import { describe, expect, it } from "vitest";
import { isMesReferenciaValido } from "@/lib/conselhoStorage";

describe("meses liberados para o Conselho Fiscal", () => {
  it("aceita qualquer mês válido, inclusive anteriores a novembro de 2026", () => {
    expect(isMesReferenciaValido("2026-01")).toBe(true);
    expect(isMesReferenciaValido("2026-10")).toBe(true);
    expect(isMesReferenciaValido("2026-11")).toBe(true);
    expect(isMesReferenciaValido("2026-12")).toBe(true);
    expect(isMesReferenciaValido("2027-01")).toBe(true);
  });

  it("rejeita apenas meses ausentes ou em formato inválido", () => {
    expect(isMesReferenciaValido("2026-00")).toBe(false);
    expect(isMesReferenciaValido("2026-13")).toBe(false);
    expect(isMesReferenciaValido("")).toBe(false);
    expect(isMesReferenciaValido(null)).toBe(false);
    expect(isMesReferenciaValido("invalido")).toBe(false);
  });
});
