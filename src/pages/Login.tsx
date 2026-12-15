import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { useAuth, type LoginMode } from "@/context/AuthContext";
import { LogIn, Eye, EyeOff, ArrowLeft, Shield, FileSignature } from "lucide-react";

const Login: React.FC = () => {
  const location = useLocation();
  const initialMode: LoginMode = location.pathname.includes("conselho") ? "conselho" : "admin";

  const [mode, setMode] = useState<LoginMode>(initialMode);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!username.trim() || !password.trim()) {
      setError("Preencha todos os campos.");
      return;
    }
    setLoading(true);
    const res = await login(username.trim(), password, mode);
    setLoading(false);
    if (res.ok) {
      navigate(res.role === "conselho" ? "/conselho" : "/admin");
    } else {
      setError(res.error || "Credenciais inválidas.");
    }
  };

  return (
    <div className="min-h-screen bg-primary flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.4, 0, 0.2, 1] }}
        className="w-full max-w-[420px] bg-card rounded-2xl card-shadow p-8"
      >
        {/* Back */}
        <button
          onClick={() => navigate("/")}
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Voltar
        </button>

        {/* Header */}
        <div className="text-center mb-6">
          <div className="w-16 h-16 bg-primary rounded-2xl flex items-center justify-center mx-auto mb-4">
            {mode === "conselho" ? (
              <FileSignature className="w-8 h-8 text-primary-foreground" />
            ) : (
              <span className="text-primary-foreground font-bold text-2xl">CCB</span>
            )}
          </div>
          <h1 className="text-2xl font-bold text-primary tracking-tight">
            {mode === "conselho" ? "Conselho Fiscal" : "Acesso Administrativo"}
          </h1>
          <p className="text-muted-foreground mt-2 text-base">
            Patrimônio CCB Digital · v3.5
          </p>
        </div>

        {/* Tipo de Acesso */}
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-secondary rounded-xl mb-5">
          <button
            type="button"
            onClick={() => {
              setMode("admin");
              setError("");
            }}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
              mode === "admin"
                ? "bg-background text-primary shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Shield className="w-4 h-4" />
            Administração
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("conselho");
              setError("");
            }}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
              mode === "conselho"
                ? "bg-background text-primary shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileSignature className="w-4 h-4" />
            Conselho Fiscal
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="username" className="block text-sm font-semibold text-foreground mb-2">Usuário</label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={mode === "conselho" ? "conselho1" : "Admin"}
              autoComplete="username"
              className="w-full touch-target px-4 rounded-xl bg-secondary border-0 border-b-2 border-transparent focus:border-primary focus:outline-none text-base transition-colors"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-semibold text-foreground mb-2">Senha</label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Digite sua senha"
                autoComplete="current-password"
                className="w-full touch-target px-4 pr-12 rounded-xl bg-secondary border-0 border-b-2 border-transparent focus:border-primary focus:outline-none text-base transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {error && (
            <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-destructive text-sm font-medium text-center">
              {error}
            </motion.p>
          )}

          <motion.button
            type="submit"
            disabled={loading}
            whileTap={{ scale: 0.96 }}
            className="w-full touch-target bg-primary text-primary-foreground font-bold rounded-xl text-lg flex items-center justify-center gap-2 mt-6 transition-all hover:brightness-110 disabled:opacity-60"
          >
            <LogIn className="w-5 h-5" />
            {loading ? "AGUARDE..." : "ENTRAR"}
          </motion.button>
        </form>
      </motion.div>
    </div>
  );
};

export default Login;
