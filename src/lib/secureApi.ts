import { supabase } from "@/integrations/supabase/client";

const ADMIN_TOKEN_KEY = "ccb_admin_access_token";
const CONSELHO_TOKEN_KEY = "ccb_conselho_access_token";
const INVENTORY_KEYS = "ccb_inventory_access_keys";

function readInventoryKeys(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(INVENTORY_KEYS) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function getAdminToken(): string | null {
  try {
    return localStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAdminToken(token: string): void {
  try {
    localStorage.setItem(ADMIN_TOKEN_KEY, token);
  } catch {}
}

export function clearAdminToken(): void {
  try {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {}
}

export function getConselhoToken(): string | null {
  try {
    return localStorage.getItem(CONSELHO_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setConselhoToken(token: string): void {
  try {
    localStorage.setItem(CONSELHO_TOKEN_KEY, token);
  } catch {}
}

export function clearConselhoToken(): void {
  try {
    localStorage.removeItem(CONSELHO_TOKEN_KEY);
  } catch {}
}

export function getInventoryAccessToken(inventarioId: string): string | null {
  return readInventoryKeys()[inventarioId] || null;
}

export function hasInventoryAccess(inventarioId: string): boolean {
  return Boolean(getInventoryAccessToken(inventarioId));
}

export function setInventoryAccessToken(inventarioId: string, token: string): void {
  try {
    const keys = readInventoryKeys();
    keys[inventarioId] = token;
    localStorage.setItem(INVENTORY_KEYS, JSON.stringify(keys));
  } catch {}
}

export function removeInventoryAccessToken(inventarioId: string): void {
  try {
    const keys = readInventoryKeys();
    delete keys[inventarioId];
    localStorage.setItem(INVENTORY_KEYS, JSON.stringify(keys));
  } catch {}
}

export async function callSecureApi<T>(
  action: string,
  payload: Record<string, unknown> = {},
  inventarioId?: string,
): Promise<T> {
  const body: Record<string, unknown> = { action, ...payload };
  const adminToken = getAdminToken();
  if (adminToken) body.adminToken = adminToken;
  const conselhoToken = getConselhoToken();
  if (conselhoToken) body.conselhoToken = conselhoToken;
  if (inventarioId) {
    const accessToken = getInventoryAccessToken(inventarioId);
    if (accessToken) body.accessToken = accessToken;
  }

  const { data, error } = await supabase.functions.invoke("secure-api", { body });
  if (error) {
    let message = "Não foi possível concluir a operação protegida.";
    try {
      const context = (error as { context?: Response }).context;
      if (context) {
        const text = await context.text();
        const parsed = JSON.parse(text);
        message = parsed?.error || parsed?.message || message;
      }
    } catch {}
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}
