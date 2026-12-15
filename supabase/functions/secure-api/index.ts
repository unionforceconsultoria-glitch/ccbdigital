import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const db = createClient(
  Deno.env.get("SUPABASE_URL") || "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
  { auth: { persistSession: false, autoRefreshToken: false } },
);

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function requiredText(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== "string") throw new HttpError(`Informe ${label}.`);
  const text = value.trim();
  if (text.length < min || text.length > max) throw new HttpError(`Verifique ${label}.`);
  return text;
}

function optionalText(value: unknown, max = 500): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") throw new HttpError("Um dos campos enviados é inválido.");
  const text = value.trim();
  if (text.length > max) throw new HttpError("Um dos campos excede o tamanho permitido.");
  return text || null;
}

function requiredUuid(value: unknown, label = "o identificador"): string {
  const text = requiredText(value, label, 36, 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)) {
    throw new HttpError("Identificador inválido.");
  }
  return text;
}

function requiredIgrejaId(value: unknown): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id === 0) throw new HttpError("Selecione uma igreja válida.");
  return id;
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function isAdmin(token: unknown): Promise<boolean> {
  if (typeof token !== "string" || token.length < 32 || token.length > 128) return false;
  const tokenHash = await sha256(token);
  const { data, error } = await db
    .from("admin_sessions")
    .select("id, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (error || !data) return false;
  if (new Date(data.expires_at).getTime() <= Date.now()) {
    await db.from("admin_sessions").delete().eq("id", data.id);
    return false;
  }
  return true;
}

async function requireAdmin(token: unknown): Promise<void> {
  if (!(await isAdmin(token))) throw new HttpError("Sua sessão administrativa expirou. Entre novamente.", 401);
}

async function hashPassword(password: string): Promise<string> {
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const salt = Array.from(saltBytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  const hash = await sha256(`${salt}:${password}`);
  return `${salt}:${hash}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, expected] = String(stored || "").split(":");
  if (!salt || !expected) return false;
  const actual = await sha256(`${salt}:${password}`);
  return actual === expected;
}

interface ConselhoMemberRow {
  id: string;
  nome: string;
  username: string;
  ordem: number;
  assinatura_url: string | null;
  ativo: boolean;
}

async function getConselhoMemberFromToken(token: unknown): Promise<ConselhoMemberRow | null> {
  if (typeof token !== "string" || token.length < 32 || token.length > 128) return null;
  const tokenHash = await sha256(token);
  const { data: session, error } = await db
    .from("conselho_sessions")
    .select("id, membro_id, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (error || !session) return null;
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await db.from("conselho_sessions").delete().eq("id", session.id);
    return null;
  }
  const { data: membro, error: memError } = await db
    .from("conselho_membros")
    .select("id, nome, username, ordem, assinatura_url, ativo")
    .eq("id", session.membro_id)
    .maybeSingle();
  if (memError || !membro || !membro.ativo) return null;
  return membro as ConselhoMemberRow;
}

async function requireConselho(token: unknown): Promise<ConselhoMemberRow> {
  const member = await getConselhoMemberFromToken(token);
  if (!member) throw new HttpError("Sua sessão do Conselho Fiscal expirou ou o acesso está inativo. Entre novamente.", 401);
  return member;
}

function validSignatureUrl(url: unknown): string | null {
  const text = optionalText(url, 1000);
  if (!text) return null;
  if (!text.startsWith("https://wypeqsycmckfmotjllpm.supabase.co/storage/v1/object/public/documentos/")) {
    throw new HttpError("A assinatura precisa estar armazenada no bucket de documentos.");
  }
  return text;
}

async function canAccessInventory(inventoryId: string, body: Record<string, unknown>): Promise<boolean> {
  if (await isAdmin(body.adminToken)) return true;
  if (typeof body.accessToken !== "string" || body.accessToken.length < 32 || body.accessToken.length > 128) return false;
  const { data, error } = await db.from("inventarios").select("access_token_hash").eq("id", inventoryId).single();
  if (error || !data?.access_token_hash) return false;
  return data.access_token_hash === await sha256(body.accessToken);
}

async function requireInventoryAccess(inventoryId: string, body: Record<string, unknown>): Promise<void> {
  if (!(await canAccessInventory(inventoryId, body))) {
    throw new HttpError("Este inventário está protegido. Abra-o no aparelho em que foi criado ou peça acesso ao administrador.", 403);
  }
}

async function addHistory(inventoryId: string, acao: string, detalhes: string, autor?: unknown) {
  const { error } = await db.from("inventario_historico_alteracoes").insert({
    inventario_id: inventoryId,
    acao,
    detalhes,
    autor: optionalText(autor, 120),
  });
  if (error) throw new HttpError("Não foi possível registrar o histórico.", 500);
}

function validEnvio(input: Record<string, unknown>) {
  const arquivoUrl = requiredText(input.arquivo_url, "o endereço do arquivo", 10, 1000);
  if (!arquivoUrl.startsWith("https://wypeqsycmckfmotjllpm.supabase.co/storage/v1/object/public/documentos/")) {
    throw new HttpError("O arquivo precisa pertencer ao armazenamento de documentos.");
  }
  const mes = requiredText(input.mes_referencia, "o mês de referência", 7, 7);
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new HttpError("Mês de referência inválido.");
  const protocolo = requiredText(input.protocolo, "o protocolo", 13, 13);
  if (!/^CCB-[0-9]{4}-[0-9]{4}$/.test(protocolo)) throw new HttpError("Protocolo inválido.");
  return {
    igreja_id: requiredIgrejaId(input.igreja_id),
    igreja_nome: requiredText(input.igreja_nome, "o nome da igreja", 1, 200),
    tipo_formulario: requiredText(input.tipo_formulario, "o tipo de formulário", 1, 120),
    nome_responsavel: requiredText(input.nome_responsavel, "o nome do responsável", 2, 120),
    arquivo_nome: requiredText(input.arquivo_nome, "o nome do arquivo", 1, 255),
    arquivo_url: arquivoUrl,
    mes_referencia: mes,
    protocolo,
  };
}

const PRAZO_RECOMENDADO_DIA = 5;
const LIMITE_BLOQUEIO_DIA = 10;

function getBrazilDateParts(now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const year = Number(parts.find((p) => p.type === "year")?.value);
    const month = Number(parts.find((p) => p.type === "month")?.value);
    const day = Number(parts.find((p) => p.type === "day")?.value);
    if (year && month && day) return { year, month, day };
  } catch {
    // Fallback UTC-3 (Brasília)
  }
  const brt = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  return {
    year: brt.getUTCFullYear(),
    month: brt.getUTCMonth() + 1,
    day: brt.getUTCDate(),
  };
}

function assertFormNotLate(tipoFormulario: string, mesReferencia: string, now = new Date()) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(mesReferencia);
  if (!match) return;
  const refYear = Number(match[1]);
  const refMonth = Number(match[2]);
  const dueYear = refMonth === 12 ? refYear + 1 : refYear;
  const dueMonth = refMonth === 12 ? 1 : refMonth + 1;
  const today = getBrazilDateParts(now);
  const todayKey = today.year * 10000 + today.month * 100 + today.day;
  const cutoffKey = dueYear * 10000 + dueMonth * 100 + LIMITE_BLOQUEIO_DIA;
  if (todayKey > cutoffKey) {
    const pad2 = (n: number) => String(n).padStart(2, "0");
    const nomeForm = tipoFormulario.trim() || "selecionado";
    throw new HttpError(
      `Envio bloqueado: o formulário ${nomeForm} referente a ${pad2(refMonth)}/${refYear} está em atraso (prazo até o dia ${PRAZO_RECOMENDADO_DIA} e bloqueio após o dia ${LIMITE_BLOQUEIO_DIA}/${pad2(dueMonth)}/${dueYear}).`,
      403,
    );
  }
}

async function createEnvio(
  input: Record<string, unknown>,
  options?: { bypassDeadline?: boolean },
) {
  const row = validEnvio(input);
  if (!options?.bypassDeadline) {
    assertFormNotLate(row.tipo_formulario, row.mes_referencia);
  }
  const { data, error } = await db.from("envios").insert(row).select().single();
  if (error) throw new HttpError("Não foi possível registrar o envio.", 500);
  return data;
}

async function syncResumo(inventoryId: string) {
  const [itensRes, extrasRes] = await Promise.all([
    db.from("inventario_itens").select("*").eq("inventario_id", inventoryId),
    db.from("inventario_bens_extras").select("*").eq("inventario_id", inventoryId),
  ]);
  if (itensRes.error || extrasRes.error) throw new HttpError("Não foi possível atualizar o resumo.", 500);
  const itens = itensRes.data || [];
  const extras = extrasRes.data || [];
  const encontrados = itens.filter((i) =>
    i.status_conferencia === "encontrado" ||
    (i.status_conferencia === "divergencia" && (i.quantidade_encontrada ?? 0) > 0)
  );
  const grupos = new Map<string, { esperado: number; encontrado: number; conferidos: number }>();
  for (const item of itens) {
    const group = grupos.get(item.grupo_chave) || { esperado: 0, encontrado: 0, conferidos: 0 };
    group.esperado += item.quantidade_esperada || 1;
    if (item.quantidade_encontrada !== null && item.quantidade_encontrada !== undefined) {
      group.encontrado += item.quantidade_encontrada;
    } else if (item.status_conferencia === "encontrado") {
      group.encontrado += item.quantidade_esperada || 1;
    }
    if (item.status_conferencia !== "pendente") group.conferidos += 1;
    grupos.set(item.grupo_chave, group);
  }
  const conferidos = itens.filter((i) => i.status_conferencia !== "pendente").length;
  const resumo = {
    total_itens: itens.length,
    conferidos,
    pendentes: itens.length - conferidos,
    encontrados: encontrados.length,
    nao_encontrados: itens.filter((i) => i.status_conferencia === "nao_encontrado").length,
    divergencias: Array.from(grupos.values()).filter((g) => g.conferidos > 0 && g.encontrado - g.esperado !== 0).length,
    sem_etiqueta: encontrados.filter((i) => i.status_etiqueta === "ausente").length,
    etiquetas_danificadas: encontrados.filter((i) => ["danificada", "ilegivel", "necessita_substituicao"].includes(i.status_etiqueta)).length,
    bens_extras: extras.reduce((sum, item) => sum + (item.quantidade || 1), 0),
  };
  const { error } = await db.from("inventarios").update({ resumo_json: resumo }).eq("id", inventoryId);
  if (error) throw new HttpError("Não foi possível salvar o resumo.", 500);
  return resumo;
}

const statusConferencia = new Set(["pendente", "encontrado", "nao_encontrado", "divergencia"]);
const statusEtiqueta = new Set(["presente_legivel", "ausente", "danificada", "ilegivel", "necessita_substituicao"]);
const metodos = new Set(["quantidade", "etiqueta", "manual"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    const body = await req.json() as Record<string, unknown>;
    const action = requiredText(body.action, "a operação", 2, 60);

    if (action === "storage-upload-grant") {
      const folder = requiredText(body.folder, "a área do arquivo", 1, 20);
      const filename = requiredText(body.filename, "o nome do arquivo", 1, 255);
      const ext = filename.split(".").pop()?.toLowerCase() || "";
      let prefix: string;
      if (folder === "envios" || folder === "admin") {
        if (folder === "admin") await requireAdmin(body.adminToken);
        if (!["pdf", "jpg", "jpeg", "png", "heic", "heif", "webp"].includes(ext)) {
          throw new HttpError("Formato de arquivo não permitido.");
        }
        prefix = folder;
      } else if (folder === "assinaturas") {
        const adminOk = await isAdmin(body.adminToken);
        const conselhoMember = adminOk ? null : await getConselhoMemberFromToken(body.conselhoToken);
        if (!adminOk && !conselhoMember) {
          throw new HttpError("Sua sessão expirou. Entre novamente para enviar a assinatura.", 401);
        }
        if (!["png", "jpg", "jpeg", "webp"].includes(ext)) {
          throw new HttpError("Envie a assinatura em formato PNG, JPG ou WEBP.");
        }
        prefix = "assinaturas";
      } else if (folder === "originais" || folder === "relatorios") {
        const inventoryId = requiredUuid(body.inventarioId, "o inventário");
        await requireInventoryAccess(inventoryId, body);
        if (ext !== "pdf") throw new HttpError("Selecione um arquivo em formato PDF.");
        prefix = `inventarios/${folder}/${inventoryId}`;
      } else {
        throw new HttpError("Área de arquivo inválida.");
      }
      // The caller cannot choose an existing path or authorize overwrites.
      const path = `${prefix}/${crypto.randomUUID()}.${ext}`;
      const { data, error } = await db.storage.from("documentos").createSignedUploadUrl(path, { upsert: false });
      if (error || !data) throw new HttpError("Não foi possível autorizar o envio do arquivo.", 500);
      return json({ path: data.path, token: data.token });
    }

    if (action === "admin-login") {
      const username = requiredText(body.username, "o usuário", 1, 60);
      const password = requiredText(body.password, "a senha", 1, 120);
      const expected = Deno.env.get("CCB_ADMIN_PASSWORD");
      if (!expected || username !== "Admin" || password !== expected) {
        throw new HttpError("Credenciais inválidas.", 401);
      }
      const token = randomToken();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await db.from("admin_sessions").delete().lt("expires_at", new Date().toISOString());
      const { error } = await db.from("admin_sessions").insert({ token_hash: await sha256(token), expires_at: expiresAt });
      if (error) throw new HttpError("Não foi possível iniciar a sessão.", 500);
      return json({ token, expiresAt });
    }

    if (action === "admin-validate") {
      return json({ valid: await isAdmin(body.adminToken) });
    }

    if (action === "admin-logout") {
      if (typeof body.adminToken === "string" && body.adminToken.length >= 32) {
        await db.from("admin_sessions").delete().eq("token_hash", await sha256(body.adminToken));
      }
      return json({ ok: true });
    }

    if (action === "envios-list") {
      await requireAdmin(body.adminToken);
      const { data, error } = await db.from("envios").select("*").order("data_envio", { ascending: false });
      if (error) throw new HttpError("Não foi possível carregar os envios.", 500);
      return json({ envios: data || [] });
    }

    if (action === "envios-create") {
      const adminBypass = body.adminBypassDeadline === true && (await isAdmin(body.adminToken));
      return json({ envio: await createEnvio(body, { bypassDeadline: adminBypass }) });
    }

    if (action === "envios-create-admin") {
      await requireAdmin(body.adminToken);
      return json({ envio: await createEnvio(body, { bypassDeadline: true }) });
    }

    if (action === "envios-delete") {
      await requireAdmin(body.adminToken);
      const id = requiredUuid(body.id, "o envio");
      const { error } = await db.from("envios").delete().eq("id", id);
      if (error) throw new HttpError("Não foi possível excluir o envio.", 500);
      return json({ ok: true });
    }

    if (action === "inventarios-list") {
      const admin = await isAdmin(body.adminToken);
      const fields = admin
        ? "*"
        : "id, igreja_id, igreja_nome, data_inventario, status, resumo_json, created_at, updated_at";
      let query = db.from("inventarios").select(fields).order("data_inventario", { ascending: false }).order("created_at", { ascending: false });
      if (body.igreja_id !== undefined && body.igreja_id !== null) query = query.eq("igreja_id", requiredIgrejaId(body.igreja_id));
      const { data, error } = await query;
      if (error) throw new HttpError("Não foi possível carregar os inventários.", 500);
      const inventarios = admin ? data || [] : (data || []).map((inv) => ({
        ...inv,
        responsavel: "",
        tipo_procedimento: "anual",
        pdf_original_url: null,
        pdf_original_nome: null,
        relatorio_final_url: null,
        arquivado_documentos: false,
        envio_documento_id: null,
        dados_extraidos_json: [],
      }));
      return json({ inventarios });
    }

    if (action === "inventario-create") {
      const input = {
        igreja_id: requiredIgrejaId(body.igreja_id),
        igreja_nome: requiredText(body.igreja_nome, "o nome da igreja", 1, 200),
        responsavel: requiredText(body.responsavel, "o responsável", 2, 120),
        tipo_procedimento: body.tipo_procedimento === "semestral" ? "semestral" : "anual",
        data_inventario: requiredText(body.data_inventario, "a data", 10, 10),
        status: "em_andamento",
      };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input.data_inventario)) throw new HttpError("Data do inventário inválida.");
      const accessToken = randomToken();
      const { data, error } = await db.from("inventarios").insert({ ...input, access_token_hash: await sha256(accessToken) }).select().single();
      if (error) throw new HttpError("Não foi possível criar o inventário.", 500);
      await addHistory(data.id, "criado", `Inventário ${input.tipo_procedimento} iniciado para ${input.igreja_nome}.`, input.responsavel);
      return json({ inventario: data, accessToken });
    }

    if (action === "inventario-detail") {
      const id = requiredUuid(body.id, "o inventário");
      await requireInventoryAccess(id, body);
      const [invRes, itensRes, extrasRes, historicoRes] = await Promise.all([
        db.from("inventarios").select("*").eq("id", id).single(),
        db.from("inventario_itens").select("*").eq("inventario_id", id).order("descricao", { ascending: true }),
        db.from("inventario_bens_extras").select("*").eq("inventario_id", id).order("created_at", { ascending: false }),
        db.from("inventario_historico_alteracoes").select("*").eq("inventario_id", id).order("created_at", { ascending: false }),
      ]);
      if (invRes.error || itensRes.error || extrasRes.error || historicoRes.error) throw new HttpError("Não foi possível abrir o inventário.", 500);
      return json({ inventario: invRes.data, itens: itensRes.data || [], bensExtras: extrasRes.data || [], historico: historicoRes.data || [] });
    }

    if (action === "inventario-itens-all") {
      await requireAdmin(body.adminToken);
      const [itensRes, extrasRes] = await Promise.all([
        db.from("inventario_itens").select("*"),
        db.from("inventario_bens_extras").select("*"),
      ]);
      if (itensRes.error || extrasRes.error) throw new HttpError("Não foi possível carregar os bens.", 500);
      return json({ itens: itensRes.data || [], bensExtras: extrasRes.data || [] });
    }

    if (action === "inventario-update") {
      const id = requiredUuid(body.id, "o inventário");
      await requireInventoryAccess(id, body);
      const patch: Record<string, unknown> = {
        igreja_id: requiredIgrejaId(body.igreja_id),
        igreja_nome: requiredText(body.igreja_nome, "o nome da igreja", 1, 200),
        responsavel: requiredText(body.responsavel, "o responsável", 2, 120),
        data_inventario: requiredText(body.data_inventario, "a data", 10, 10),
      };
      if (body.status !== undefined) {
        if (body.status !== "em_andamento" && body.status !== "concluido") throw new HttpError("Situação inválida.");
        patch.status = body.status;
      }
      const { data, error } = await db.from("inventarios").update(patch).eq("id", id).select().single();
      if (error) throw new HttpError("Não foi possível editar o inventário.", 500);
      await addHistory(id, "editado", `Dados atualizados: ${patch.igreja_nome} (${patch.data_inventario}) — ${patch.responsavel}.`, patch.responsavel);
      return json({ inventario: data });
    }

    if (action === "inventario-delete") {
      const id = requiredUuid(body.id, "o inventário");
      await requireInventoryAccess(id, body);
      const { error } = await db.from("inventarios").delete().eq("id", id);
      if (error) throw new HttpError("Não foi possível excluir o inventário.", 500);
      return json({ ok: true });
    }

    if (action === "inventario-save-items") {
      const id = requiredUuid(body.inventarioId, "o inventário");
      await requireInventoryAccess(id, body);
      if (!Array.isArray(body.rows) || body.rows.length > 5000) throw new HttpError("A lista de bens é inválida.");
      const rows = body.rows.map((raw: unknown) => {
        if (!raw || typeof raw !== "object") throw new HttpError("Um dos bens é inválido.");
        const item = raw as Record<string, unknown>;
        const quantidade = Number(item.quantidade_esperada);
        if (!Number.isSafeInteger(quantidade) || quantidade < 1 || quantidade > 1000000) throw new HttpError("Quantidade inválida.");
        return {
          inventario_id: id,
          codigo_patrimonial: optionalText(item.codigo_patrimonial, 120),
          descricao: requiredText(item.descricao, "a descrição do bem", 1, 500),
          categoria: requiredText(item.categoria || "Geral", "a categoria", 1, 120),
          localizacao: optionalText(item.localizacao, 300),
          grupo_chave: requiredText(item.grupo_chave, "o grupo do bem", 1, 700),
          quantidade_esperada: quantidade,
          status_conferencia: "pendente",
          status_etiqueta: "presente_legivel",
        };
      });
      const { error: delError } = await db.from("inventario_itens").delete().eq("inventario_id", id);
      if (delError) throw new HttpError("Não foi possível substituir os bens anteriores.", 500);
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await db.from("inventario_itens").insert(rows.slice(i, i + 200));
        if (error) throw new HttpError("Não foi possível salvar os bens do inventário.", 500);
      }
      const pdfUrl = optionalText(body.pdfUrl, 1000);
      if (pdfUrl && !pdfUrl.startsWith("https://wypeqsycmckfmotjllpm.supabase.co/storage/v1/object/public/documentos/inventarios/")) {
        throw new HttpError("O PDF precisa pertencer à área de inventários.");
      }
      const resumo = { total_itens: rows.length, conferidos: 0, pendentes: rows.length, encontrados: 0, nao_encontrados: 0, divergencias: 0, sem_etiqueta: 0, etiquetas_danificadas: 0, bens_extras: 0 };
      const { error } = await db.from("inventarios").update({
        pdf_original_url: pdfUrl,
        pdf_original_nome: optionalText(body.pdfNome, 255),
        dados_extraidos_json: Array.isArray(body.itens) ? body.itens : [],
        resumo_json: resumo,
      }).eq("id", id);
      if (error) throw new HttpError("Não foi possível salvar o PDF do inventário.", 500);
      await addHistory(id, "pdf_importado", `${rows.length} registros carregados${body.pdfNome ? ` do PDF ${String(body.pdfNome)}` : ""}.`, body.responsavel);
      return json({ ok: true });
    }

    if (action === "item-update") {
      const inventoryId = requiredUuid(body.inventarioId, "o inventário");
      const itemId = requiredUuid(body.itemId, "o bem");
      await requireInventoryAccess(inventoryId, body);
      if (!statusConferencia.has(String(body.status_conferencia)) || !statusEtiqueta.has(String(body.status_etiqueta)) || !metodos.has(String(body.metodo_conferencia))) {
        throw new HttpError("Situação de conferência inválida.");
      }
      const quantidade = body.quantidade_encontrada === null ? null : Number(body.quantidade_encontrada);
      if (quantidade !== null && (!Number.isSafeInteger(quantidade) || quantidade < 0 || quantidade > 1000000)) throw new HttpError("Quantidade encontrada inválida.");
      const { error } = await db.from("inventario_itens").update({
        status_conferencia: body.status_conferencia,
        status_etiqueta: body.status_etiqueta,
        quantidade_encontrada: quantidade,
        metodo_conferencia: body.metodo_conferencia,
        observacoes: optionalText(body.observacoes, 1000),
        conferido_em: new Date().toISOString(),
      }).eq("id", itemId).eq("inventario_id", inventoryId);
      if (error) throw new HttpError("Não foi possível confirmar o bem.", 500);
      await syncResumo(inventoryId);
      return json({ ok: true });
    }

    if (action === "grupo-update") {
      const inventoryId = requiredUuid(body.inventarioId, "o inventário");
      await requireInventoryAccess(inventoryId, body);
      if (!Array.isArray(body.updates) || body.updates.length < 1 || body.updates.length > 5000) throw new HttpError("Grupo de bens inválido.");
      if (body.statusEtiqueta !== undefined && !statusEtiqueta.has(String(body.statusEtiqueta))) throw new HttpError("Situação da etiqueta inválida.");
      const buckets = new Map<string, { ids: string[]; quantidade: number; status: string }>();
      for (const raw of body.updates) {
        if (!raw || typeof raw !== "object") throw new HttpError("Atualização de bem inválida.");
        const update = raw as Record<string, unknown>;
        const itemId = requiredUuid(update.id, "o bem");
        const quantidade = Number(update.quantidade_encontrada);
        const status = String(update.status_conferencia);
        if (!Number.isSafeInteger(quantidade) || quantidade < 0 || quantidade > 1000000 || !statusConferencia.has(status) || status === "pendente") {
          throw new HttpError("Atualização de quantidade inválida.");
        }
        const key = `${status}:${quantidade}`;
        const bucket = buckets.get(key) || { ids: [], quantidade, status };
        bucket.ids.push(itemId);
        buckets.set(key, bucket);
      }
      const now = new Date().toISOString();
      for (const bucket of buckets.values()) {
        const patch: Record<string, unknown> = {
          quantidade_encontrada: bucket.quantidade,
          status_conferencia: bucket.status,
          metodo_conferencia: "quantidade",
          conferido_em: now,
        };
        if (body.statusEtiqueta) patch.status_etiqueta = body.statusEtiqueta;
        const { error } = await db.from("inventario_itens").update(patch).in("id", bucket.ids).eq("inventario_id", inventoryId);
        if (error) throw new HttpError("Não foi possível confirmar o grupo.", 500);
      }
      await syncResumo(inventoryId);
      return json({ ok: true });
    }

    if (action === "extra-add") {
      const inventoryId = requiredUuid(body.inventarioId, "o inventário");
      await requireInventoryAccess(inventoryId, body);
      const quantidade = Number(body.quantidade);
      if (!Number.isSafeInteger(quantidade) || quantidade < 1 || quantidade > 1000000) throw new HttpError("Quantidade inválida.");
      const descricao = requiredText(body.descricao, "a descrição", 1, 500);
      const { error } = await db.from("inventario_bens_extras").insert({
        inventario_id: inventoryId,
        descricao,
        quantidade,
        codigo_patrimonial: optionalText(body.codigo_patrimonial, 120),
        localizacao: optionalText(body.localizacao, 300),
        observacoes: optionalText(body.observacoes, 1000),
      });
      if (error) throw new HttpError("Não foi possível adicionar o bem extra.", 500);
      await syncResumo(inventoryId);
      await addHistory(inventoryId, "bem_extra_adicionado", `Bem extra adicionado: ${descricao} (Qtd: ${quantidade}).`, body.autor);
      return json({ ok: true });
    }

    if (action === "extra-remove") {
      const inventoryId = requiredUuid(body.inventarioId, "o inventário");
      const id = requiredUuid(body.id, "o bem extra");
      await requireInventoryAccess(inventoryId, body);
      const { error } = await db.from("inventario_bens_extras").delete().eq("id", id).eq("inventario_id", inventoryId);
      if (error) throw new HttpError("Não foi possível excluir o bem extra.", 500);
      await syncResumo(inventoryId);
      return json({ ok: true });
    }

    if (action === "inventario-sync-resumo") {
      const inventoryId = requiredUuid(body.inventarioId, "o inventário");
      await requireInventoryAccess(inventoryId, body);
      return json({ resumo: await syncResumo(inventoryId) });
    }

    if (action === "inventario-concluir") {
      const inventoryId = requiredUuid(body.inventarioId, "o inventário");
      await requireInventoryAccess(inventoryId, body);
      const relatorioUrl = requiredText(body.relatorioUrl, "o relatório", 10, 1000);
      if (!relatorioUrl.startsWith("https://wypeqsycmckfmotjllpm.supabase.co/storage/v1/object/public/documentos/inventarios/relatorios/")) {
        throw new HttpError("O relatório precisa pertencer à área de inventários.");
      }
      const { data: inventario, error: invError } = await db.from("inventarios").select("*").eq("id", inventoryId).single();
      if (invError || !inventario) throw new HttpError("Inventário não encontrado.", 404);
      let envioId = inventario.envio_documento_id;
      let arquivado = inventario.arquivado_documentos;
      if (body.arquivarEmDocumentos === true && !arquivado) {
        const envio = await createEnvio({
          igreja_id: inventario.igreja_id,
          igreja_nome: inventario.igreja_nome,
          tipo_formulario: "14.5 Ata de inventário de bens móveis",
          nome_responsavel: inventario.responsavel,
          arquivo_nome: requiredText(body.fileName, "o nome do relatório", 1, 255),
          arquivo_url: relatorioUrl,
          mes_referencia: inventario.data_inventario.slice(0, 7),
          protocolo: requiredText(body.protocolo, "o protocolo", 13, 13),
        });
        envioId = envio.id;
        arquivado = true;
        await addHistory(inventoryId, "arquivado_documentos", `Relatório arquivado em Documentos (Protocolo ${envio.protocolo}).`, inventario.responsavel);
      }
      await syncResumo(inventoryId);
      const { error } = await db.from("inventarios").update({ status: "concluido", relatorio_final_url: relatorioUrl, arquivado_documentos: arquivado, envio_documento_id: envioId }).eq("id", inventoryId);
      if (error) throw new HttpError("Não foi possível concluir o inventário.", 500);
      await addHistory(inventoryId, "concluido", "Inventário concluído e relatório final gerado.", inventario.responsavel);
      return json({ relatorioUrl, arquivado });
    }

    // =================== Conselho Fiscal ===================

    if (action === "conselho-login") {
      const username = requiredText(body.username, "o usuário", 2, 60).toLowerCase();
      const password = requiredText(body.password, "a senha", 1, 120);
      const { data: membro, error } = await db
        .from("conselho_membros")
        .select("id, nome, username, password_hash, ordem, assinatura_url, ativo")
        .eq("username", username)
        .maybeSingle();
      if (error || !membro || !membro.ativo || !(await verifyPassword(password, membro.password_hash))) {
        throw new HttpError("Usuário ou senha do Conselho Fiscal inválidos.", 401);
      }
      const token = randomToken();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await db.from("conselho_sessions").delete().lt("expires_at", new Date().toISOString());
      const { error: sessError } = await db.from("conselho_sessions").insert({
        membro_id: membro.id,
        token_hash: await sha256(token),
        expires_at: expiresAt,
      });
      if (sessError) throw new HttpError("Não foi possível iniciar a sessão do Conselho Fiscal.", 500);
      return json({
        token,
        expiresAt,
        membro: {
          id: membro.id,
          nome: membro.nome,
          username: membro.username,
          ordem: membro.ordem,
          assinatura_url: membro.assinatura_url,
          ativo: membro.ativo,
        },
      });
    }

    if (action === "conselho-validate") {
      const membro = await getConselhoMemberFromToken(body.conselhoToken);
      return json({ valid: Boolean(membro), membro });
    }

    if (action === "conselho-logout") {
      if (typeof body.conselhoToken === "string" && body.conselhoToken.length >= 32) {
        await db.from("conselho_sessions").delete().eq("token_hash", await sha256(body.conselhoToken));
      }
      return json({ ok: true });
    }

    if (action === "conselho-membros-list") {
      await requireAdmin(body.adminToken);
      const { data, error } = await db
        .from("conselho_membros")
        .select("id, nome, username, ordem, assinatura_url, ativo, created_at, updated_at")
        .order("ordem", { ascending: true })
        .order("nome", { ascending: true });
      if (error) throw new HttpError("Não foi possível carregar os membros do Conselho Fiscal.", 500);
      return json({ membros: data || [] });
    }

    if (action === "conselho-membro-upsert") {
      await requireAdmin(body.adminToken);
      const id = body.id ? requiredUuid(body.id, "o membro") : null;
      const nome = requiredText(body.nome, "o nome do membro", 2, 120);
      const username = requiredText(body.username, "o usuário de acesso", 3, 60).toLowerCase().replace(/\s+/g, "");
      if (!/^[a-z0-9._-]{3,60}$/.test(username)) {
        throw new HttpError("O usuário deve conter apenas letras, números, ponto, traço ou sublinhado.");
      }
      const ordem = Number(body.ordem);
      if (!Number.isSafeInteger(ordem) || ordem < 1 || ordem > 3) {
        throw new HttpError("A posição do membro deve ser 1, 2 ou 3.");
      }
      const assinaturaUrl = validSignatureUrl(body.assinatura_url);
      const ativo = body.ativo !== false;

      if (id) {
        const patch: Record<string, unknown> = {
          nome,
          username,
          ordem,
          ativo,
          updated_at: new Date().toISOString(),
        };
        if (body.assinatura_url !== undefined) patch.assinatura_url = assinaturaUrl;
        if (typeof body.password === "string" && body.password.trim().length > 0) {
          patch.password_hash = await hashPassword(requiredText(body.password, "a senha", 4, 120));
        }
        const { data, error } = await db
          .from("conselho_membros")
          .update(patch)
          .eq("id", id)
          .select("id, nome, username, ordem, assinatura_url, ativo, created_at, updated_at")
          .single();
        if (error) {
          if (error.code === "23505") throw new HttpError("Já existe um membro com esse usuário de acesso.");
          throw new HttpError("Não foi possível atualizar o membro do Conselho Fiscal.", 500);
        }
        return json({ membro: data });
      }

      const password = requiredText(body.password, "a senha", 4, 120);
      const passwordHash = await hashPassword(password);
      const { data, error } = await db
        .from("conselho_membros")
        .insert({
          nome,
          username,
          password_hash: passwordHash,
          ordem,
          assinatura_url: assinaturaUrl,
          ativo,
        })
        .select("id, nome, username, ordem, assinatura_url, ativo, created_at, updated_at")
        .single();
      if (error) {
        if (error.code === "23505") throw new HttpError("Já existe um membro com esse usuário de acesso.");
        throw new HttpError("Não foi possível cadastrar o membro do Conselho Fiscal.", 500);
      }
      return json({ membro: data });
    }

    if (action === "conselho-membro-delete") {
      await requireAdmin(body.adminToken);
      const id = requiredUuid(body.id, "o membro");
      const { error } = await db.from("conselho_membros").delete().eq("id", id);
      if (error) throw new HttpError("Não foi possível excluir o membro do Conselho Fiscal.", 500);
      return json({ ok: true });
    }

    if (action === "conselho-minha-assinatura") {
      const membro = await requireConselho(body.conselhoToken);
      const assinaturaUrl = validSignatureUrl(body.assinatura_url);
      if (!assinaturaUrl) throw new HttpError("Envie a imagem da sua assinatura.");
      const { data, error } = await db
        .from("conselho_membros")
        .update({ assinatura_url: assinaturaUrl, updated_at: new Date().toISOString() })
        .eq("id", membro.id)
        .select("id, nome, username, ordem, assinatura_url, ativo")
        .single();
      if (error) throw new HttpError("Não foi possível salvar sua assinatura.", 500);
      return json({ membro: data });
    }

    if (action === "conselho-envios-list") {
      await requireConselho(body.conselhoToken);
      const CONSELHO_INICIO_MES = "2026-11";
      const mes = optionalText(body.mes_referencia, 7);
      if (mes && !/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(mes)) {
        throw new HttpError("Mês de referência inválido.");
      }
      if (mes && mes < CONSELHO_INICIO_MES) {
        return json({ envios: [], assinaturas: [] });
      }

      // Busca todas as páginas para não perder formulários quando o histórico crescer.
      const pageSize = 500;
      const enviosData: Record<string, unknown>[] = [];
      for (let from = 0; ; from += pageSize) {
        let enviosQuery = db
          .from("envios")
          .select("*")
          .gte("mes_referencia", CONSELHO_INICIO_MES);
        if (mes) enviosQuery = enviosQuery.eq("mes_referencia", mes);
        const { data, error } = await enviosQuery
          .order("data_envio", { ascending: false })
          .order("id", { ascending: false })
          .range(from, from + pageSize - 1);
        if (error) throw new HttpError("Não foi possível carregar os formulários para assinatura.", 500);
        enviosData.push(...(data || []));
        if (!data || data.length < pageSize) break;
      }

      // Lotes menores evitam exceder o tamanho da requisição ao consultar muitos envios.
      const envioIds = enviosData.map((envio) => String(envio.id));
      const assinaturas: unknown[] = [];
      const signatureBatchSize = 100;
      for (let from = 0; from < envioIds.length; from += signatureBatchSize) {
        const { data, error } = await db
          .from("conselho_assinaturas")
          .select("*")
          .in("envio_id", envioIds.slice(from, from + signatureBatchSize))
          .order("membro_ordem", { ascending: true })
          .order("assinado_em", { ascending: true });
        if (error) throw new HttpError("Não foi possível carregar as assinaturas.", 500);
        assinaturas.push(...(data || []));
      }
      return json({ envios: enviosData, assinaturas });
    }

    if (action === "conselho-assinar") {
      const membro = await requireConselho(body.conselhoToken);
      const envioId = requiredUuid(body.envio_id, "o formulário");
      if (!membro.assinatura_url) {
        throw new HttpError("Cadastre ou faça o upload da sua assinatura antes de assinar os formulários.");
      }
      const { data: envio, error: envError } = await db
        .from("envios")
        .select("id, tipo_formulario, mes_referencia")
        .eq("id", envioId)
        .maybeSingle();
      if (envError || !envio) throw new HttpError("Formulário não encontrado.", 404);
      if (String(envio.mes_referencia || "") < "2026-11") {
        throw new HttpError("Formulários anteriores a 11/2026 já foram assinados anteriormente pelo Conselho Fiscal.");
      }

      const observacao = optionalText(body.observacao, 500);
      const { data, error } = await db
        .from("conselho_assinaturas")
        .upsert(
          {
            envio_id: envioId,
            membro_id: membro.id,
            membro_nome: membro.nome,
            membro_ordem: membro.ordem,
            assinatura_url: membro.assinatura_url,
            observacao,
            assinado_em: new Date().toISOString(),
          },
          { onConflict: "envio_id,membro_id" },
        )
        .select()
        .single();
      if (error) throw new HttpError("Não foi possível registrar sua assinatura.", 500);
      return json({ assinatura: data });
    }

    if (action === "conselho-assinaturas-list") {
      await requireAdmin(body.adminToken);
      const { data, error } = await db
        .from("conselho_assinaturas")
        .select("*")
        .order("membro_ordem", { ascending: true })
        .order("assinado_em", { ascending: true });
      if (error) throw new HttpError("Não foi possível carregar as assinaturas do Conselho Fiscal.", 500);
      return json({ assinaturas: data || [] });
    }

    throw new HttpError("Operação não reconhecida.", 404);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error("secure-api failed", error instanceof Error ? error.message : "unknown");
    return json({ error: "Não foi possível concluir a operação protegida." }, 500);
  }
});
