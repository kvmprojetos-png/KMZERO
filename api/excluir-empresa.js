import { getStorage } from "firebase-admin/storage";
import { firebaseAdmin } from "./_lib/firebaseAdmin.js";
import { excluirEmpresa, ErroExclusao } from "./_lib/excluirEmpresa.js";
import { BUCKET_FOTOS } from "../src/lib/fotoCaminho.js";

// Exclusão definitiva da empresa pelo dono. Regras e ordem: _lib/excluirEmpresa.js.
const LOGIN = new Set(["auth/argument-error", "auth/invalid-id-token", "auth/id-token-expired", "auth/id-token-revoked", "auth/user-disabled", "auth/user-not-found"]);
const CHAVES = ["empresaId", "confirmacao", "backupBaixado", "simular"];
const BEARER = /^Bearer ([A-Za-z0-9_-]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+)$/i;

function pedido(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Vary", "Authorization");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); res.status(405).json({ erro: "Use POST." }); return null; }
  const h = req.headers?.authorization;
  const token = typeof h === "string" && h.length <= 16384 ? BEARER.exec(h)?.[1] : null;
  if (!token) { res.status(401).json({ erro: "Entre na sua conta." }); return null; }
  const b = req.body;
  if (!b || typeof b !== "object" || Array.isArray(b) || Object.keys(b).some(k => !CHAVES.includes(k))
    || typeof b.empresaId !== "string" || typeof b.confirmacao !== "string" || b.confirmacao.length > 300
    || (b.simular !== undefined && typeof b.simular !== "boolean") // "true" em texto não pode virar exclusão de verdade
    || Number(req.headers?.["content-length"] || 0) > 4000) {
    res.status(400).json({ erro: "Pedido de exclusão inválido." }); return null;
  }
  return { token, empresaId: b.empresaId, confirmacao: b.confirmacao, backupBaixado: b.backupBaixado === true, simular: b.simular === true };
}

export default async function handler(req, res) {
  if (!pedido(req, res)) return;
  let admin;
  try { admin = { ...firebaseAdmin(), bucket: getStorage().bucket(BUCKET_FOTOS) }; }
  catch { return res.status(503).json({ erro: "Exclusão indisponível no servidor." }); }
  return tratarExclusao(admin, req, res);
}

export async function tratarExclusao({ db, auth, bucket }, req, res, { agora = () => Date.now() } = {}) {
  const p = pedido(req, res);
  if (!p) return;
  try {
    const eu = await auth.verifyIdToken(p.token, true);
    const r = await excluirEmpresa({ db, auth, bucket, empresaId: p.empresaId, uid: eu.uid,
      confirmacao: p.confirmacao, backupBaixado: p.backupBaixado, simular: p.simular, agora });
    return res.status(200).json(r);
  } catch (e) {
    if (LOGIN.has(e.code)) return res.status(401).json({ erro: "Sessão expirada. Entre novamente." });
    if (e instanceof ErroExclusao) return res.status(e.status).json({ erro: e.message });
    console.error("excluir-empresa:", e.code || "falha-interna");
    return res.status(500).json({ erro: "A exclusão foi interrompida. Tente de novo: ela continua de onde parou." });
  }
}
