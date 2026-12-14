import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useAuth } from "@/context/AuthContext";
import { useNavigate } from "react-router-dom";
import {
  LogOut,
  LayoutDashboard,
  Printer,
  BarChart3,
  FolderUp,
  FolderOpen,
  Church,
  MessageCircle,
  ClipboardList,
  FileSignature,
  Menu,
  X,
  ChevronDown,
} from "lucide-react";
import AdminDashboard from "@/components/admin/AdminDashboard";
import AdminPrinting from "@/components/admin/AdminPrinting";
import AdminDistribution from "@/components/admin/AdminDistribution";
import AdminDocuments from "@/components/admin/AdminDocuments";
import AdminFileManager from "@/components/admin/AdminFileManager";
import AdminIgrejas from "@/components/admin/AdminIgrejas";
import AdminCobranca from "@/components/admin/AdminCobranca";
import AdminInventario from "@/components/admin/AdminInventario";
import AdminConselhoFiscal from "@/components/admin/AdminConselhoFiscal";

const tabs = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "arquivos", label: "Arquivos", icon: FolderOpen },
  { id: "impressao", label: "Impressão", icon: Printer },
  { id: "distribuicao", label: "Distribuição", icon: BarChart3 },
  { id: "documentos", label: "Documentos", icon: FolderUp },
  { id: "igrejas", label: "Igrejas", icon: Church },
  { id: "cobranca", label: "Cobrança", icon: MessageCircle },
  { id: "conselho", label: "Conselho", icon: FileSignature },
  { id: "inventario", label: "Inventário", icon: ClipboardList },
] as const;

type TabId = (typeof tabs)[number]["id"];

const AdminArea: React.FC = () => {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<TabId>("dashboard");
  const [menuOpen, setMenuOpen] = useState(false);

  const currentTab = tabs.find((t) => t.id === activeTab) ?? tabs[0];
  const CurrentIcon = currentTab.icon;

  const handleSelectTab = (tabId: TabId) => {
    setActiveTab(tabId);
    setMenuOpen(false);
  };

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

  return (
    <div className="min-h-screen bg-secondary">
      {/* Header */}
      <div className="bg-primary px-4 py-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="md:hidden text-primary-foreground p-2 -ml-1 rounded-xl bg-white/10 hover:bg-white/20 transition-colors"
            aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </motion.button>
          <div className="min-w-0">
            <h1 className="text-primary-foreground font-bold text-lg tracking-tight truncate">
              Painel Administrativo
            </h1>
            <p className="text-primary-foreground/70 text-sm truncate">
              Patrimônio CCB Digital · v3.5
            </p>
          </div>
        </div>
        <motion.button
          whileTap={{ scale: 0.96 }}
          onClick={handleLogout}
          className="text-primary-foreground/80 hover:text-primary-foreground p-2 shrink-0"
          title="Sair"
          aria-label="Sair"
        >
          <LogOut className="w-5 h-5" />
        </motion.button>
      </div>

      {/* Barra compacta no mobile com indicador da aba atual + recolhimento automático */}
      <div className="md:hidden bg-background border-b border-border relative z-30">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          className="w-full px-4 py-3 flex items-center justify-between text-sm font-bold text-primary"
        >
          <span className="flex items-center gap-2">
            <CurrentIcon className="w-5 h-5" />
            {currentTab.label}
          </span>
          <span className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
            {menuOpen ? "Fechar" : "Menu"}
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-200 ${menuOpen ? "rotate-180" : ""}`}
            />
          </span>
        </button>

        <AnimatePresence>
          {menuOpen && (
            <>
              <div
                className="fixed inset-0 top-[116px] bg-foreground/30 z-20"
                onClick={() => setMenuOpen(false)}
              />
              <motion.nav
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18 }}
                className="relative z-30 overflow-hidden bg-background border-t border-border shadow-lg"
                aria-label="Menu administrativo"
              >
                <div className="p-2 space-y-1">
                  {tabs.map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => handleSelectTab(tab.id)}
                        className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-semibold transition-colors ${
                          isActive
                            ? "bg-primary text-primary-foreground"
                            : "text-foreground hover:bg-secondary"
                        }`}
                      >
                        <Icon className="w-5 h-5 shrink-0" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </motion.nav>
            </>
          )}
        </AnimatePresence>
      </div>

      {/* Tabs tradicionais no desktop/tablet */}
      <div className="hidden md:block bg-background border-b border-border overflow-x-auto">
        <div className="max-w-[800px] mx-auto flex">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => handleSelectTab(tab.id)}
                className={`flex-1 min-w-0 flex flex-col items-center gap-1 py-3 px-2 text-xs font-semibold transition-colors relative ${
                  isActive ? "text-primary" : "text-muted-foreground"
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="truncate">{tab.label}</span>
                {isActive && (
                  <motion.div
                    layoutId="tab-indicator"
                    className="absolute bottom-0 left-2 right-2 h-[3px] bg-primary rounded-t-full"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      <div className="max-w-[800px] mx-auto p-4">
        {activeTab === "dashboard" && <AdminDashboard />}
        {activeTab === "arquivos" && <AdminFileManager />}
        {activeTab === "impressao" && <AdminPrinting />}
        {activeTab === "distribuicao" && <AdminDistribution />}
        {activeTab === "documentos" && <AdminDocuments />}
        {activeTab === "igrejas" && <AdminIgrejas />}
        {activeTab === "cobranca" && <AdminCobranca />}
        {activeTab === "conselho" && <AdminConselhoFiscal />}
        {activeTab === "inventario" && <AdminInventario />}
      </div>
    </div>
  );
};

export default AdminArea;
