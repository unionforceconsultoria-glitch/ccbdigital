import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CalendarClock, AlertTriangle, Lock, Info, X } from "lucide-react";
import { getOpeningNoticeStatus, LIMITE_BLOQUEIO_DIA, PRAZO_RECOMENDADO_DIA } from "@/lib/formDeadline";

interface Props {
  open: boolean;
  onClose: () => void;
}

const PrazoAvisoModal: React.FC<Props> = ({ open, onClose }) => {
  const status = getOpeningNoticeStatus();

  const statusStyles = {
    info: {
      box: "bg-primary/10 border-primary/25 text-foreground",
      icon: Info,
      iconColor: "text-primary",
    },
    warning: {
      box: "bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100",
      icon: AlertTriangle,
      iconColor: "text-amber-600 dark:text-amber-400",
    },
    blocked: {
      box: "bg-destructive/10 border-destructive/30 text-foreground",
      icon: Lock,
      iconColor: "text-destructive",
    },
  }[status.severity];

  const StatusIcon = statusStyles.icon;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[60] bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: "spring", stiffness: 260, damping: 24 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="prazo-aviso-titulo"
            className="bg-card w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl flex flex-col"
          >
            <div className="bg-primary text-primary-foreground px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-5 h-5" />
                <h2 id="prazo-aviso-titulo" className="font-bold text-base">
                  Aviso Importante · Prazo de Envio
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1 hover:opacity-80"
                aria-label="Fechar aviso"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-sm">
              <div className="bg-secondary/80 rounded-xl p-4 space-y-2 border border-border">
                <p className="font-bold text-foreground text-base leading-snug">
                  Todos os formulários devem ser enviados até o dia {PRAZO_RECOMENDADO_DIA} de cada mês.
                </p>
                <p className="text-muted-foreground leading-relaxed">
                  Após o dia <span className="font-bold text-foreground">{LIMITE_BLOQUEIO_DIA}</span>, o sistema fica bloqueado automaticamente para envios em atraso de{" "}
                  <span className="font-bold text-foreground">todos os formulários</span> do mês anterior.
                </p>
              </div>

              <div className={`rounded-xl p-3.5 border flex items-start gap-2.5 ${statusStyles.box}`}>
                <StatusIcon className={`w-5 h-5 shrink-0 mt-0.5 ${statusStyles.iconColor}`} />
                <div className="min-w-0">
                  <p className="font-bold text-xs uppercase tracking-wide">{status.title}</p>
                  <p className="text-xs mt-0.5 leading-relaxed">{status.description}</p>
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                Até o dia {LIMITE_BLOQUEIO_DIA}, o mês de referência exibe o mês anterior; após o dia {LIMITE_BLOQUEIO_DIA}, passa automaticamente para o mês atual.
              </p>
            </div>

            <div className="border-t border-border p-4 bg-background">
              <button
                type="button"
                onClick={onClose}
                className="w-full touch-target bg-primary text-primary-foreground font-bold rounded-xl hover:brightness-110 transition-all"
              >
                ENTENDI
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default PrazoAvisoModal;
