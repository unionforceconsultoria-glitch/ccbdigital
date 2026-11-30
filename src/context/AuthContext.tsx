import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { callSecureApi, clearAdminToken, getAdminToken, setAdminToken } from "@/lib/secureApi";

type UserRole = "user" | "admin" | null;

interface AuthContextType {
  isAuthenticated: boolean;
  role: UserRole;
  loading: boolean;
  login: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [role, setRole] = useState<UserRole>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const validate = async () => {
      const token = getAdminToken();
      if (!token) {
        if (active) setLoading(false);
        return;
      }
      try {
        const result = await callSecureApi<{ valid: boolean }>("admin-validate");
        if (!active) return;
        if (result.valid) setRole("admin");
        else clearAdminToken();
      } catch {
        if (active) clearAdminToken();
      } finally {
        if (active) setLoading(false);
      }
    };
    void validate();
    return () => { active = false; };
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    try {
      const result = await callSecureApi<{ token: string }>("admin-login", { username, password });
      if (!result.token) return { ok: false, error: "Não foi possível iniciar a sessão." };
      setAdminToken(result.token);
      setRole("admin");
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Credenciais inválidas." };
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await callSecureApi("admin-logout");
    } catch {}
    clearAdminToken();
    setRole(null);
  }, []);

  return (
    <AuthContext.Provider value={{ isAuthenticated: role === "admin", role, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
};
