import { describe, expect, it } from "vitest";
import {
  CONSELHO_INICIO_MES_REFERENCIA,
  isEnvioElegivelConselho,
} from "@/lib/conselhoStorage";

describe("regra de elegibilidade do Conselho Fiscal", () => {
  it("libera todos os formulários a partir de 2026-11 em diante", () => {
    expect(CONSELHO_INICIO_MES_REFERENCIA).toBe("2026-11");
    expect(isEnvioElegivelConselho("2026-11")).toBe(true);
    expect(isEnvioElegivelConselho("2026-12")).toBe(true);
    expect(isEnvioElegivelConselho("2027-01")).toBe(true);
  });

  it("exclui meses anteriores a 2026-11 (já assinados anteriormente) e formatos inválidos", () => {
    expect(isEnvioElegivelConselho("2026-10")).toBe(false);
    expect(isEnvioElegivelConselho("2026-01")).toBe(false);
    expect(isEnvioElegivelConselho("2025-12")).toBe(false);
    expect(isEnvioElegivelConselho("2026-00")).toBe(false);
    expect(isEnvioElegivelConselho("2026-13")).toBe(false);
    expect(isEnvioElegivelConselho("")).toBe(false);
    expect(isEnvioElegivelConselho(null)).toBe(false);
    expect(isEnvioElegivelConselho("invalido")).toBe(false);
  });
});
