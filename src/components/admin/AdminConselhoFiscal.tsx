import React, { useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  FileSignature,
  Plus,
  Pencil,
  Trash2,
  Upload,
  CheckCircle2,
  AlertCircle,
  Loader2,
  UserCheck,
  Wand2,
  Sparkles,
  PenTool,
} from "lucide-react";
import { toast } from "sonner";
import SignatureDigitizerModal from "@/components/SignatureDigitizerModal";
import {
  useConselhoMembros,
  useUpsertConselhoMembro,
  useDeleteConselhoMembro,
  TOTAL_CONSELHO_MEMBROS,
  type ConselhoMembro,
} from "@/lib/conselhoStorage";

const AdminConselhoFiscal: React.FC = () => {
  const { data: membros = [], isLoading, error: loadError } = useConselhoMembros();
  const upsertMembro = useUpsertConselhoMembro();
  const deleteMembro = useDeleteConselhoMembro();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [ordem, setOrdem] = useState<number>(1);
  const [ativo, setAtivo] = useState(true);
  const [assinaturaUrl, setAssinaturaUrl] = useState<string | null>(null);
  const [signatureFile, setSignatureFile] = useState<File | null>(null);
  const [signaturePreview, setSignaturePreview] = useState<string | null>(null);
  const [creatingTestBatch, setCreatingTestBatch] = useState(false);
  const [digitizerOpen, setDigitizerOpen] = useState(false);
  const [digitizerSource, setDigitizerSource] = useState<File | string | null>(null);
  const [digitizerTab, setDigitizerTab] = useState<"photo" | "draw">("photo");

  const fileInputRef = useRef<HTMLInputElement>(null);

  const resetForm = () => {
    setEditingId(null);
    setNome("");
    setUsername("");
    setPassword("");
    const nextOrdem =
      [1, 2, 3].find((o) => !membros.some((m) => m.ordem === o)) ?? 1;
    setOrdem(nextOrdem);
    setAtivo(true);
    setAssinaturaUrl(null);
    setSignatureFile(null);
    setSignaturePreview(null);
  };

  const handleEdit = (m: ConselhoMembro) => {
    setEditingId(m.id);
    setNome(m.nome);
    setUsername(m.username);
    setPassword("");
    setOrdem(m.ordem);
    setAtivo(m.ativo);
    setAssinaturaUrl(m.assinatura_url);
    setSignatureFile(null);
    setSignaturePreview(m.assinatura_url);
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Selecione uma imagem PNG, JPG ou WEBP da assinatura.");
      return;
    }
    setDigitizerSource(file);
    setDigitizerTab("photo");
    setDigitizerOpen(true);
  };

  const handleOpenDrawSignature = () => {
    setDigitizerSource(null);
    setDigitizerTab("draw");
    setDigitizerOpen(true);
  };

  const handleRedigitizeCurrent = () => {
    if (!signatureFile && !signaturePreview) return;
    setDigitizerSource(signatureFile || signaturePreview);
    setDigitizerTab("photo");
    setDigitizerOpen(true);
  };

  const handleDigitizedConfirm = ({ file, previewUrl }: { file: File; previewUrl: string }) => {
    setSignatureFile(file);
    setSignaturePreview(previewUrl);
    toast.success("Assinatura digitalizada! Clique em salvar para confirmar.");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim() || !username.trim()) {
      toast.error("Informe o nome e o usuário de acesso.");
      return;
    }
    if (!editingId && password.trim().length < 4) {
      toast.error("Defina uma senha com pelo menos 4 caracteres.");
      return;
    }
    if (editingId && password.trim().length > 0 && password.trim().length < 4) {
      toast.error("A nova senha deve ter pelo menos 4 caracteres.");
      return;
    }

    const resolvedOrdem = editingId
      ? ordem
      : ([1, 2, 3].find((o) => !membros.some((m) => m.ordem === o)) ?? 1);

    try {
      await upsertMembro.mutateAsync({
        id: editingId || undefined,
        nome: nome.trim(),
        username: username.trim().toLowerCase(),
        password: password.trim() || undefined,
        ordem: resolvedOrdem,
        assinatura_url: editingId ? assinaturaUrl : undefined,
        ativo,
        signatureFile,
      });
      toast.success(
        editingId
          ? "Membro do Conselho atualizado!"
          : "Membro do Conselho cadastrado!",
      );
      resetForm();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao salvar membro do Conselho Fiscal.");
    }
  };

  const handleDelete = async (m: ConselhoMembro) => {
    if (!window.confirm(`Deseja excluir "${m.nome}" do Conselho Fiscal?`)) return;
    try {
      await deleteMembro.mutateAsync(m.id);
      if (editingId === m.id) resetForm();
      toast.success("Membro removido.");
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível excluir.");
    }
  };

  const handleCreateTestMembers = async () => {
    const missingSlots = [1, 2, 3].filter((s) => !membros.some((m) => m.ordem === s));
    if (missingSlots.length === 0) {
      toast.info("Os 3 membros já estão cadastrados.");
      return;
    }
    setCreatingTestBatch(true);
    try {
      for (const slot of missingSlots) {
        await upsertMembro.mutateAsync({
          nome: `Conselheiro Teste ${slot}`,
          username: `conselho${slot}`,
          password: `teste${slot}23`,
          ordem: slot,
          ativo: true,
        });
      }
      toast.success(
        "Membros de teste criados! Senhas iniciais: teste123 / teste223 / teste323.",
      );
    } catch (err: any) {
      toast.error(err?.message || "Erro ao criar membros de teste.");
    } finally {
      setCreatingTestBatch(false);
    }
  };

  const ativosCount = membros.filter((m) => m.ativo).length;

  return (
    <div className="space-y-4">
      <div className="bg-background rounded-2xl card-shadow p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-primary flex items-center gap-2">
              <FileSignature className="w-5 h-5" />
              Conselho Fiscal ({ativosCount}/{TOTAL_CONSELHO_MEMBROS} ativos)
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Cadastre os 3 membros que assinam todos os tipos de formulários enviados no sistema, em qualquer mês de referência. Depois você pode editar os nomes definitivos.
            </p>
          </div>
          {membros.length < TOTAL_CONSELHO_MEMBROS && !loadError && (
            <button
              type="button"
              onClick={handleCreateTestMembers}
              disabled={creatingTestBatch}
              className="px-3 py-2 rounded-xl bg-secondary hover:bg-muted text-foreground text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-60"
            >
              {creatingTestBatch ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Wand2 className="w-4 h-4 text-primary" />
              )}
              Criar 3 Membros de Teste
            </button>
          )}
        </div>

        {loadError && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Backend do Conselho Fiscal ainda não sincronizado</p>
              <p className="mt-0.5">
                Aplique a migração SQL <code className="font-mono">20261214170000_conselho_fiscal.sql</code> e publique a Edge Function <code className="font-mono">secure-api</code> no Supabase/Lovable para ativar o cadastro.
              </p>
            </div>
          </div>
        )}

        {/* Formulário de cadastro/edição */}
        <form onSubmit={handleSubmit} className="bg-secondary/60 rounded-xl p-3.5 space-y-3 border border-border">
          <p className="text-xs font-bold text-foreground uppercase tracking-wide">
            {editingId ? "Editar Membro" : "Cadastrar Membro"}
          </p>

          <div>
            <label className="text-xs font-semibold text-muted-foreground block mb-1">
              Nome completo
            </label>
            <input
              type="text"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Ex.: Nome do membro do Conselho"
              className="w-full touch-target px-3 rounded-xl bg-background border border-input text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-1">
                Usuário de Acesso
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Ex.: conselho1"
                className="w-full touch-target px-3 rounded-xl bg-background border border-input text-sm"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-1">
                {editingId ? "Nova Senha (opcional)" : "Senha de Acesso"}
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={editingId ? "Deixe vazio para manter" : "Mínimo 4 caracteres"}
                className="w-full touch-target px-3 rounded-xl bg-background border border-input text-sm"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-muted-foreground block mb-1">
              Assinatura Digitalizada (somente traço, sem fundo de foto)
            </label>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2.5 rounded-xl bg-background border border-input hover:bg-muted text-xs font-bold flex items-center gap-2 transition-colors"
              >
                <Upload className="w-4 h-4 text-primary" />
                {signaturePreview ? "Enviar nova foto" : "Enviar foto e digitalizar"}
              </button>
              <button
                type="button"
                onClick={handleOpenDrawSignature}
                className="px-3.5 py-2.5 rounded-xl bg-background border border-input hover:bg-muted text-xs font-bold flex items-center gap-2 transition-colors"
              >
                <PenTool className="w-4 h-4 text-primary" />
                Assinar na tela
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFilePick}
                className="hidden"
              />

              {signaturePreview && (
                <div className="bg-white border border-border rounded-xl px-3 py-1.5 flex items-center gap-2.5">
                  <img
                    src={signaturePreview}
                    alt="Prévia da assinatura digitalizada"
                    className="h-10 max-w-[160px] object-contain"
                  />
                  <button
                    type="button"
                    onClick={handleRedigitizeCurrent}
                    className="px-2 py-1 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-[11px] font-bold flex items-center gap-1"
                    title="Recortar e remover fundo da assinatura"
                  >
                    <Sparkles className="w-3 h-3" />
                    Digitalizar
                  </button>
                </div>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              Ao enviar uma foto, você poderá recortar apenas a assinatura e remover o fundo automaticamente. Se preferir, o próprio membro pode digitalizar após entrar.
            </p>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={ativo}
              onChange={(e) => setAtivo(e.target.checked)}
              className="w-4 h-4 accent-primary"
            />
            Acesso ativo
          </label>

          <div className="flex gap-2 pt-1">
            <motion.button
              type="submit"
              whileTap={{ scale: 0.97 }}
              disabled={upsertMembro.isPending}
              className="flex-1 touch-target bg-primary text-primary-foreground rounded-xl text-sm font-bold flex items-center justify-center gap-2 hover:brightness-110 transition-all disabled:opacity-60"
            >
              {upsertMembro.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : editingId ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              {editingId ? "Salvar Alterações" : "Cadastrar Membro"}
            </motion.button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-4 touch-target bg-background border border-border rounded-xl text-xs font-bold text-foreground hover:bg-muted"
              >
                Cancelar
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Lista de membros cadastrados */}
      <div className="bg-background rounded-2xl card-shadow p-4 space-y-2.5">
        <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-primary" />
          Membros Cadastrados
        </h4>

        {isLoading && (
          <p className="text-xs text-muted-foreground py-4 text-center">Carregando membros...</p>
        )}

        {!isLoading && membros.length === 0 && (
          <p className="text-xs text-muted-foreground py-4 text-center">
            Nenhum membro cadastrado ainda. Cadastre acima ou clique em "Criar 3 Membros de Teste".
          </p>
        )}

        <div className="space-y-2">
          {membros.map((m) => (
            <div
              key={m.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-secondary/70 rounded-xl p-3 border border-border"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="w-8 h-8 rounded-full bg-primary/15 text-primary flex items-center justify-center shrink-0 mt-0.5">
                  <UserCheck className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-foreground truncate">
                    {m.nome}
                    {!m.ativo && (
                      <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-destructive/15 text-destructive">
                        Inativo
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] font-semibold text-primary">
                    Membro do Conselho
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Usuário: <span className="font-mono font-semibold text-foreground">{m.username}</span>
                  </p>
                  {m.assinatura_url ? (
                    <div className="mt-1.5 inline-flex items-center gap-2 bg-white border border-border rounded-lg px-2 py-1">
                      <img
                        src={m.assinatura_url}
                        alt={`Assinatura ${m.nome}`}
                        className="h-7 max-w-[120px] object-contain"
                      />
                      <span className="text-[10px] font-semibold text-green-700">Assinatura salva</span>
                    </div>
                  ) : (
                    <span className="inline-block mt-1 text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                      Sem assinatura enviada ainda
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                <button
                  type="button"
                  onClick={() => handleEdit(m)}
                  className="px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs font-semibold flex items-center gap-1 hover:bg-muted"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(m)}
                  className="p-1.5 rounded-lg text-destructive hover:bg-destructive/10"
                  title="Excluir membro"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
      <SignatureDigitizerModal
        open={digitizerOpen}
        onOpenChange={setDigitizerOpen}
        initialSource={digitizerSource}
        initialTab={digitizerTab}
        onConfirm={handleDigitizedConfirm}
      />
    </div>
  );
};

export default AdminConselhoFiscal;
