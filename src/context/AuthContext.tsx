import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import {
  callSecureApi,
  clearAdminToken,
  clearConselhoToken,
  getAdminToken,
  getConselhoToken,
  setAdminToken,
  setConselhoToken,
} from "@/lib/secureApi";
import type { ConselhoMembro } from "@/lib/conselhoStorage";

type UserRole = "user" | "admin" | "conselho" | null;
export type LoginMode = "admin" | "conselho";

interface AuthContextType {
  isAuthenticated: boolean;
  role: UserRole;
  loading: boolean;
  conselhoMembro: ConselhoMembro | null;
  setConselhoMembro: React.Dispatch<React.SetStateAction<ConselhoMembro | null>>;
  login: (
    username: string,
    password: string,
    mode?: LoginMode,
  ) => Promise<{ ok: boolean; role?: UserRole; error?: string }>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [role, setRole] = useState<UserRole>(null);
  const [conselhoMembro, setConselhoMembro] = useState<ConselhoMembro | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const validate = async () => {
      const adminToken = getAdminToken();
      const conselhoToken = getConselhoToken();

      try {
        if (adminToken) {
          const result = await callSecureApi<{ valid: boolean }>("admin-validate");
          if (!active) return;
          if (result.valid) {
            setRole("admin");
            setLoading(false);
            return;
          }
          clearAdminToken();
        }

        if (conselhoToken) {
          const result = await callSecureApi<{ valid: boolean; membro?: ConselhoMembro | null }>(
            "conselho-validate",
          );
          if (!active) return;
          if (result.valid && result.membro) {
            setRole("conselho");
            setConselhoMembro(result.membro);
            setLoading(false);
            return;
          }
          clearConselhoToken();
        }
      } catch {
        if (active) {
          if (adminToken) clearAdminToken();
          if (conselhoToken) clearConselhoToken();
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void validate();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (username: string, password: string, mode: LoginMode = "admin") => {
    try {
      if (mode === "conselho") {
        const result = await callSecureApi<{ token: string; membro: ConselhoMembro }>("conselho-login", {
          username: username.trim().toLowerCase(),
          password,
        });
        if (!result.token || !result.membro) {
          return { ok: false, error: "Não foi possível iniciar a sessão do Conselho Fiscal." };
        }
        clearAdminToken();
        setConselhoToken(result.token);
        setConselhoMembro(result.membro);
        setRole("conselho");
        return { ok: true, role: "conselho" as const };
      }

      const result = await callSecureApi<{ token: string }>("admin-login", { username, password });
      if (!result.token) return { ok: false, error: "Não foi possível iniciar a sessão." };
      clearConselhoToken();
      setConselhoMembro(null);
      setAdminToken(result.token);
      setRole("admin");
      return { ok: true, role: "admin" as const };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Credenciais inválidas." };
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getAdminToken()) await callSecureApi("admin-logout");
    } catch {}
    try {
      if (getConselhoToken()) await callSecureApi("conselho-logout");
    } catch {}
    clearAdminToken();
    clearConselhoToken();
    setConselhoMembro(null);
    setRole(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated: role === "admin" || role === "conselho",
        role,
        loading,
        conselhoMembro,
        setConselhoMembro,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
};
