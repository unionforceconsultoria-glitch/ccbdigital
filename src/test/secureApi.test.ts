import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: invokeMock } },
}));

import {
  callSecureApi,
  clearAdminToken,
  getInventoryAccessToken,
  hasInventoryAccess,
  removeInventoryAccessToken,
  setAdminToken,
  setInventoryAccessToken,
} from "@/lib/secureApi";

describe("chaves de acesso protegidas", () => {
  beforeEach(() => {
    localStorage.clear();
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
  });

  it("mantém chaves diferentes para cada inventário e remove somente a chave escolhida", () => {
    setInventoryAccessToken("inventario-a", "chave-a-com-32-caracteres-0001");
    setInventoryAccessToken("inventario-b", "chave-b-com-32-caracteres-0002");

    expect(getInventoryAccessToken("inventario-a")).toBe("chave-a-com-32-caracteres-0001");
    expect(getInventoryAccessToken("inventario-b")).toBe("chave-b-com-32-caracteres-0002");

    removeInventoryAccessToken("inventario-a");
    expect(hasInventoryAccess("inventario-a")).toBe(false);
    expect(hasInventoryAccess("inventario-b")).toBe(true);
  });

  it("envia a sessão administrativa e a chave do inventário correto ao servidor", async () => {
    setAdminToken("sessao-admin-de-teste");
    setInventoryAccessToken("inventario-a", "chave-a-com-32-caracteres-0001");
    setInventoryAccessToken("inventario-b", "chave-b-com-32-caracteres-0002");

    await callSecureApi("inventario-detail", { id: "inventario-b" }, "inventario-b");

    expect(invokeMock).toHaveBeenCalledWith("secure-api", {
      body: {
        action: "inventario-detail",
        id: "inventario-b",
        adminToken: "sessao-admin-de-teste",
        accessToken: "chave-b-com-32-caracteres-0002",
      },
    });
  });

  it("não envia uma sessão administrativa depois que ela é removida", async () => {
    setAdminToken("sessao-admin-de-teste");
    clearAdminToken();

    await callSecureApi("inventarios-list");

    const body = invokeMock.mock.calls[0][1].body;
    expect(body).toEqual({ action: "inventarios-list" });
    expect(body.adminToken).toBeUndefined();
  });
});
