import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tratarFoto } from "../api/foto.js";
import { podeApagarFoto } from "../api/_lib/fotosPrivadas.js";
import { excluirEmpresa, ErroExclusao } from "../api/_lib/excluirEmpresa.js";
import { tratarExclusao } from "../api/excluir-empresa.js";
import { normalizarConfirmacao, confirmacaoEsperada } from "../src/lib/exclusaoEmpresa.js";

/* LGPD-03 / BUG-11 e LGPD-02 da auditoria de dez/2026.
   Antes: nenhuma foto enviada podia ser apagada (regras write: if false, Storage fechado,
   API só com GET e POST); nenhuma empresa podia ser excluída (empresas/{id} delete: false,
   e o "Reset Total" só limpava o aparelho — tudo voltava da nuvem); e a política de
   privacidade prometia exclusão "em até 30 dias", dizia não haver compartilhamento além do
   Google (a Groq recebe dados do assistente) e não ter dado de saúde sem consentimento
   (há ASO e atestados). Todos os colaboradores aqui são falsos e ficam em memória. */

const TOKEN = "header.payload.signature";
const ler = f => readFileSync(new URL("../" + f, import.meta.url), "utf8");
function resposta() { return { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v; }, status(v) { this.statusCode = v; return this; }, json(v) { this.body = v; return this; }, send(v) { this.body = v; return this; } }; }

/* ── apagar foto ──────────────────────────────────────────────────────── */

const OBJ = "empresas/empresa-a/fotosObras/foto-1.jpg";
const REG = "empresas/empresa-a/fotosObras/foto-1";
function fotoMundo({ perfil = {}, registro = {}, objeto = true, erroObjeto = null, revogado = false } = {}) {
  const docs = new Map([["usuarios/alice", { empresaId: "empresa-a", perfil: "encarregado", obraId: 7, ativo: true, ...perfil }]]);
  if (registro !== null) docs.set(REG, { id: "foto-1", obraId: 7, autorUid: "alice", ...registro });
  const objetos = new Set(objeto ? [OBJ] : []);
  const log = [];
  const ref = path => ({ id: path.split("/").at(-1), collection: n => colecao(path + "/" + n),
    async get() { return { exists: docs.has(path), data: () => docs.get(path) }; },
    async delete() { log.push("registro"); docs.delete(path); } });
  const colecao = path => ({ doc: id => ref(path + "/" + id) });
  const bucket = { file: name => ({ name, async delete() {
    if (erroObjeto) throw erroObjeto;
    if (!objetos.has(name)) throw Object.assign(new Error("nao existe"), { code: 404 });
    log.push("bytes"); objetos.delete(name);
  } }) };
  const verificacoes = [];
  const auth = { async verifyIdToken(token, revogacao) { verificacoes.push(revogacao); if (revogado) throw Object.assign(new Error("x"), { code: "auth/id-token-revoked" }); return { uid: "alice" }; } };
  return { admin: { db: { collection: n => colecao(n) }, auth, bucket }, docs, objetos, log, verificacoes };
}
const pedidoApagar = (q = {}) => ({ method: "DELETE", headers: { authorization: "Bearer " + TOKEN }, query: { empresaId: "empresa-a", fotoId: "foto-1", ...q } });

test("quem enviou a foto apaga: bytes primeiro, registro depois", async () => {
  const m = fotoMundo();
  const r = resposta();
  await tratarFoto(m.admin, pedidoApagar(), r);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(m.log, ["bytes", "registro"]);
  assert.equal(m.objetos.has(OBJ), false);
  assert.equal(m.docs.has(REG), false);
  assert.deepEqual(m.verificacoes, [true]); // token revogado conta
});

test("encarregado não apaga foto de outra pessoa", async () => {
  const m = fotoMundo({ registro: { autorUid: "bob" } });
  const r = resposta();
  await tratarFoto(m.admin, pedidoApagar(), r);
  assert.equal(r.statusCode, 403);
  assert.deepEqual(m.log, []);
  assert.ok(m.objetos.has(OBJ) && m.docs.has(REG));
});

test("escritório com a área Campo apaga a foto de qualquer um", async () => {
  const m = fotoMundo({ perfil: { perfil: "gestor", acessos: ["visao", "campo"] }, registro: { autorUid: "bob" } });
  const r = resposta();
  await tratarFoto(m.admin, pedidoApagar(), r);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(m.log, ["bytes", "registro"]);
});

test("sem acesso à foto não apaga: só financeiro, desativado, outra empresa, outra obra", async () => {
  for (const perfil of [
    { perfil: "gestor", acessos: ["financeiro"] },
    { ativo: false },
    { empresaId: "empresa-b" },
    { obraId: 8 },
  ]) {
    const m = fotoMundo({ perfil });
    const r = resposta();
    await tratarFoto(m.admin, pedidoApagar(), r);
    assert.equal(r.statusCode, 403, JSON.stringify(perfil));
    assert.deepEqual(m.log, [], JSON.stringify(perfil));
  }
});

test("foto antiga sem autor: só o escritório apaga", () => {
  const reg = { obraId: 7 };
  assert.equal(podeApagarFoto({ empresaId: "a", perfil: "encarregado", obraId: 7 }, "a", reg, "alice"), false);
  assert.equal(podeApagarFoto({ empresaId: "a", perfil: "gestor" }, "a", reg, "alice"), true);
  assert.equal(podeApagarFoto({ empresaId: "a", perfil: "encarregado", obraId: 7 }, "a", { obraId: 7, autorUid: "" }, ""), false);
});

test("registro inexistente: 404 sem tocar em nada", async () => {
  const m = fotoMundo({ registro: null });
  const r = resposta();
  await tratarFoto(m.admin, pedidoApagar(), r);
  assert.equal(r.statusCode, 404);
  assert.ok(m.objetos.has(OBJ));
});

test("bytes já sumidos: o registro sai e repetir termina", async () => {
  const m = fotoMundo({ objeto: false });
  const r = resposta();
  await tratarFoto(m.admin, pedidoApagar(), r);
  assert.equal(r.statusCode, 200);
  assert.equal(m.docs.has(REG), false);
});

test("falha ao apagar os bytes: o registro FICA, para ninguém perder o rastro do arquivo", async () => {
  const m = fotoMundo({ erroObjeto: Object.assign(new Error("falha"), { code: 503 }) });
  const r = resposta();
  await tratarFoto(m.admin, pedidoApagar(), r);
  assert.equal(r.statusCode, 500);
  assert.ok(m.docs.has(REG));
});

test("sessão revogada não apaga", async () => {
  const m = fotoMundo({ revogado: true });
  const r = resposta();
  await tratarFoto(m.admin, pedidoApagar(), r);
  assert.equal(r.statusCode, 401);
  assert.deepEqual(m.log, []);
});

test("método desconhecido anuncia DELETE no Allow", async () => {
  const r = resposta();
  await tratarFoto(fotoMundo().admin, { method: "PUT", headers: {}, query: {} }, r);
  assert.equal(r.statusCode, 405);
  assert.equal(r.headers.Allow, "GET, POST, DELETE");
});

/* ── excluir a empresa ───────────────────────────────────────────────── */

function mundo({ empresa = { gestorUid: "dono", nomeFantasia: "Construtora Alfa" }, lapide = null, semPerfilDono = false, falhaRevogar = false } = {}) {
  const docs = new Map();
  if (empresa) docs.set("empresas/emp-a", empresa);
  docs.set("empresas/emp-a/obras/1", { nome: "Obra" });
  docs.set("empresas/emp-a/trabalhadores/t1", { cpf: "000", pix: "x" });
  docs.set("empresas/emp-a/_backups/b1", { path: "_backups/emp-a/b1.json.gz" });
  docs.set("empresas/emp-b", { gestorUid: "outro" });
  docs.set("empresas/emp-b/trabalhadores/t9", { cpf: "999" });
  if (!semPerfilDono) docs.set("usuarios/dono", { empresaId: "emp-a", perfil: "gestor", ativo: true });
  docs.set("usuarios/campo", { empresaId: "emp-a", perfil: "encarregado", ativo: true });
  docs.set("usuarios/colega", { empresaId: "emp-a", perfil: "gestor", ativo: true });
  docs.set("usuarios/de-b", { empresaId: "emp-b", perfil: "gestor", ativo: true });
  docs.set("convites/x@ex.test", { empresaId: "emp-a" });
  docs.set("convites/y@ex.test", { empresaId: "emp-b" });
  if (lapide) docs.set("empresasExcluidas/emp-a", lapide);
  const objetos = new Set(["empresas/emp-a/fotosObras/f1.jpg", "empresas/emp-a/fotosObras/f2.jpg", "_backups/emp-a/b1.json.gz",
    "empresas/emp-b/fotosObras/g1.jpg", "_backups/emp-b/b9.json.gz", "_backups/emp-ab/parecido.json.gz"]);
  const log = [];
  const snap = path => ({ id: path.split("/").at(-1), exists: docs.has(path), data: () => docs.get(path), ref: ref(path) });
  const ref = path => ({ path, async get() { return snap(path); },
    async set(data, opcoes) { log.push("lapide:" + (data.etapa || "")); docs.set(path, opcoes?.merge ? { ...(docs.get(path) || {}), ...data } : data); },
    async delete() { log.push("doc:" + path); docs.delete(path); },
    async listCollections() {
      const nomes = new Set([...docs.keys()].filter(k => k.startsWith(path + "/")).map(k => k.slice(path.length + 1).split("/")[0]));
      return [...nomes].map(n => ({ path: path + "/" + n }));
    } });
  const db = {
    doc: ref,
    collection: nome => ({ where: (campo, op, valor) => ({ async get() {
      return { docs: [...docs.keys()].filter(k => k.split("/").length === 2 && k.startsWith(nome + "/") && docs.get(k)[campo] === valor).map(snap) };
    } }) }),
    batch() { const refs = []; return { delete: r => refs.push(r), commit: async () => { for (const r of refs) await r.delete(); } }; },
    async recursiveDelete(r) { log.push("arvore:" + r.path); for (const k of [...docs.keys()]) if (k === r.path || k.startsWith(r.path + "/")) docs.delete(k); },
  };
  const bucket = { async getFiles({ prefix }) {
    return [[...objetos].filter(n => n.startsWith(prefix)).map(name => ({ name, async delete() { log.push("arquivo:" + name); objetos.delete(name); } }))];
  } };
  const auth = {
    async revokeRefreshTokens(uid) { if (falhaRevogar) throw new Error("fora do ar"); log.push("sessao:" + uid); },
    async verifyIdToken(token, revogacao) { assert.equal(revogacao, true); return { uid: "dono" }; },
  };
  return { db, bucket, auth, docs, objetos, log };
}
const pedir = (m, extra = {}) => excluirEmpresa({ db: m.db, auth: m.auth, bucket: m.bucket, empresaId: "emp-a", uid: "dono",
  confirmacao: "Construtora Alfa", backupBaixado: true, agora: () => 1000, ...extra });
const intacta = m => {
  assert.ok(m.docs.has("empresas/emp-a/trabalhadores/t1"));
  assert.ok(m.objetos.has("empresas/emp-a/fotosObras/f1.jpg"));
  assert.ok(m.docs.has("usuarios/campo"));
  assert.equal(m.docs.has("empresasExcluidas/emp-a"), false);
};
const recusa = async (promessa, status) => {
  await assert.rejects(promessa, e => e instanceof ErroExclusao && e.status === status);
};

test("só o dono exclui: colega com acesso total é recusado sem tocar em nada", async () => {
  const m = mundo();
  await recusa(pedir(m, { uid: "colega" }), 403);
  intacta(m);
});

test("dono desativado não exclui", async () => {
  const m = mundo();
  m.docs.set("usuarios/dono", { empresaId: "emp-a", perfil: "gestor", ativo: false });
  await recusa(pedir(m), 403);
  intacta(m);
});

test("sem confirmar o backup, nada acontece", async () => {
  const m = mundo();
  await recusa(pedir(m, { backupBaixado: false }), 400);
  await recusa(pedir(m, { backupBaixado: "true" }), 400);
  intacta(m);
});

test("o nome tem de bater, sem diferença de maiúsculas e espaços", async () => {
  const m = mundo();
  await recusa(pedir(m, { confirmacao: "Construtora Beta" }), 400);
  intacta(m);
  const r = await pedir(m, { confirmacao: "  construtora   ALFA " });
  assert.equal(r.ok, true);
});

test("empresa renomeada em Sistema → Empresa: vale o nome que a tela mostra e o do cadastro", async () => {
  for (const nome of ["Alfa Obras", "Construtora Alfa"]) {
    const m = mundo();
    m.docs.set("empresas/emp-a/config/empresa", { razaoSocial: "Alfa Obras" });
    await recusa(pedir(m, { confirmacao: "Outra" }), 400);
    intacta(m);
    assert.equal((await pedir(m, { confirmacao: nome })).ok, true, nome);
  }
});

test("quem aceita convite ou regrava dado durante a exclusão também sai", async () => {
  const m = mundo();
  const apagarArquivos = m.bucket.getFiles;
  let entrou = false;
  m.bucket.getFiles = async (...a) => {
    if (!entrou) { entrou = true; m.docs.set("usuarios/novato", { empresaId: "emp-a", perfil: "encarregado", ativo: true }); }
    return apagarArquivos(...a);
  };
  // o aparelho aberto do escritório regrava o cadastro logo depois que a coleção some
  const apagarArvore = m.db.recursiveDelete;
  m.db.recursiveDelete = async r => { await apagarArvore(r); if (m.docs.has("usuarios/dono")) m.docs.set("empresas/emp-a/config/empresa", { razaoSocial: "Alfa" }); };
  await pedir(m);
  assert.deepEqual([...m.docs.keys()].filter(k => k.startsWith("empresas/emp-a") || m.docs.get(k).empresaId === "emp-a"), []);
});

test("interrompida no meio, o dono continua dono: a empresa e o perfil dele são os últimos a sair", async () => {
  const m = mundo();
  let quedas = 0;
  const apagarArvore = m.db.recursiveDelete;
  m.db.recursiveDelete = async r => { if (++quedas === 2) throw new Error("tempo esgotado"); return apagarArvore(r); };
  await assert.rejects(pedir(m), /tempo esgotado/);
  assert.equal(m.docs.get("empresas/emp-a").gestorUid, "dono");
  assert.ok(m.docs.has("usuarios/dono"));
  assert.equal((await pedir(m)).ok, true);
  assert.equal(m.docs.has("usuarios/dono"), false);
});

test("simular em texto não vira exclusão de verdade", async () => {
  for (const simular of ["true", 1, null]) {
    const m = mundo();
    const r = resposta();
    await tratarExclusao(m, { method: "POST", headers: { authorization: "Bearer " + TOKEN }, body: { empresaId: "emp-a", confirmacao: "Construtora Alfa", backupBaixado: true, simular } }, r);
    assert.equal(r.statusCode, 400);
    intacta(m);
  }
});

test("empresa sem nome cadastrado pede a palavra EXCLUIR", async () => {
  assert.equal(confirmacaoEsperada({}), "EXCLUIR");
  assert.equal(confirmacaoEsperada({ razaoSocial: "Alfa LTDA" }), "Alfa LTDA");
  const m = mundo({ empresa: { gestorUid: "dono" } });
  await recusa(pedir(m), 400);
  assert.equal((await pedir(m, { confirmacao: "excluir" })).ok, true);
});

test("simular conta o que sai e não apaga nada", async () => {
  const m = mundo();
  const r = await pedir(m, { simular: true });
  assert.deepEqual(r, { ok: true, simulado: true, pessoas: 3, convites: 1 });
  assert.deepEqual(m.log, []);
  intacta(m);
});

test("exclusão completa: árvore, fotos, backups do servidor, perfis e convites — e só desta empresa", async () => {
  const m = mundo();
  const r = await pedir(m);
  assert.deepEqual({ ...r, sessoes: undefined }, { ok: true, pessoas: 3, convites: 1, arquivos: 3, sessoes: undefined });
  for (const k of m.docs.keys()) assert.ok(!k.startsWith("empresas/emp-a"), "sobrou " + k);
  for (const u of ["dono", "campo", "colega"]) assert.equal(m.docs.has("usuarios/" + u), false);
  assert.equal(m.docs.has("convites/x@ex.test"), false);
  for (const o of m.objetos) assert.ok(!o.startsWith("empresas/emp-a/") && !o.startsWith("_backups/emp-a/"), "sobrou " + o);
  // a outra empresa, e um prefixo parecido, ficam
  assert.ok(m.docs.has("empresas/emp-b/trabalhadores/t9"));
  assert.ok(m.docs.has("usuarios/de-b") && m.docs.has("convites/y@ex.test"));
  assert.ok(m.objetos.has("empresas/emp-b/fotosObras/g1.jpg") && m.objetos.has("_backups/emp-b/b9.json.gz"));
  assert.ok(m.objetos.has("_backups/emp-ab/parecido.json.gz"));
  assert.equal(m.docs.get("empresasExcluidas/emp-a").etapa, "concluida");
});

test("ordem: lápide antes de tudo, sessões só depois de concluída", async () => {
  const m = mundo();
  await pedir(m);
  assert.equal(m.log[0], "lapide:iniciada");
  const i = rotulo => m.log.findIndex(l => l.startsWith(rotulo));
  assert.ok(i("arquivo:") > 0);
  assert.ok(i("arvore:empresas/emp-a") > i("arquivo:"));
  assert.ok(i("doc:usuarios/") > i("arvore:"));
  assert.ok(m.log.indexOf("lapide:concluida") > i("doc:usuarios/"));
  assert.ok(i("sessao:") > m.log.indexOf("lapide:concluida"));
  assert.deepEqual(m.log.filter(l => l.startsWith("sessao:")).sort(), ["sessao:campo", "sessao:colega", "sessao:dono"]);
});

test("encerrar sessões é melhor esforço: falhar ali não desfaz a exclusão", async () => {
  const m = mundo({ falhaRevogar: true });
  const r = await pedir(m);
  assert.equal(r.ok, true);
  assert.equal(r.sessoes, 0);
  assert.equal(m.docs.get("empresasExcluidas/emp-a").etapa, "concluida");
});

test("retomada: interrompida depois de apagar a empresa, o mesmo dono termina pela lápide", async () => {
  const m = mundo({ empresa: null, semPerfilDono: true, lapide: { porUid: "dono", confirmacao: "Construtora Alfa", etapa: "iniciada" } });
  const r = await pedir(m);
  assert.equal(r.ok, true);
  assert.equal(m.log.includes("lapide:iniciada"), false); // não recomeça a lápide
  assert.equal(m.docs.has("usuarios/campo"), false);
  assert.equal(m.docs.get("empresasExcluidas/emp-a").etapa, "concluida");
});

test("retomada não serve a outra pessoa, e exclusão concluída não se repete", async () => {
  const a = mundo({ empresa: null, lapide: { porUid: "dono", confirmacao: "Construtora Alfa", etapa: "iniciada" } });
  await recusa(pedir(a, { uid: "colega" }), 403);
  const b = mundo({ empresa: null, lapide: { porUid: "dono", confirmacao: "Construtora Alfa", etapa: "concluida" } });
  await recusa(pedir(b), 410);
});

test("ids inválidos e a empresa de demonstração são recusados antes de qualquer leitura", async () => {
  for (const empresaId of ["", "demo", "a/b", "../x", null]) {
    const m = mundo();
    await recusa(pedir(m, { empresaId }), 400);
    intacta(m);
  }
});

test("nunca apaga arquivo fora do prefixo da empresa", async () => {
  const m = mundo();
  m.bucket.getFiles = async () => [[{ name: "empresas/emp-b/fotosObras/g1.jpg", async delete() { throw new Error("não podia"); } }]];
  await assert.rejects(pedir(m), /fora da empresa/);
  assert.ok(m.objetos.has("empresas/emp-b/fotosObras/g1.jpg"));
});

test("a normalização do nome é a mesma no app e no servidor", () => {
  assert.equal(normalizarConfirmacao("  Construções   SÃO José "), "construções são josé");
  assert.equal(normalizarConfirmacao(null), "");
  assert.ok(ler("api/_lib/excluirEmpresa.js").includes('from "../../src/lib/exclusaoEmpresa.js"'));
  assert.ok(ler("src/screens/sistema.jsx").includes('import { normalizarConfirmacao } from "../lib/exclusaoEmpresa.js";'));
});

test("endpoint: só POST, chaves conhecidas, sessão conferida com revogação", async () => {
  const m = mundo();
  const r1 = resposta();
  await tratarExclusao(m, { method: "GET", headers: {} }, r1);
  assert.equal(r1.statusCode, 405);
  const r2 = resposta();
  await tratarExclusao(m, { method: "POST", headers: { authorization: "Bearer " + TOKEN }, body: { empresaId: "emp-a", confirmacao: "x", apagarTudo: true } }, r2);
  assert.equal(r2.statusCode, 400);
  const r3 = resposta();
  await tratarExclusao(m, { method: "POST", headers: { authorization: "Bearer " + TOKEN }, body: { empresaId: "emp-a", confirmacao: "Construtora Alfa", backupBaixado: true } }, r3);
  assert.equal(r3.statusCode, 200);
  assert.equal(r3.body.ok, true);
  assert.equal(r3.headers["Cache-Control"], "private, no-store");
});

/* ── fiação: regras, app, tela ────────────────────────────────────────── */

test("regras: a lápide reserva o ID e só o servidor a escreve", () => {
  const regras = ler("firestore.rules");
  assert.ok(regras.includes("&& !exists(/databases/$(database)/documents/empresasExcluidas/$(empresaId));"));
  const i = regras.indexOf("match /empresasExcluidas/{empresaId} {");
  assert.ok(i > 0);
  assert.ok(regras.slice(i, i + 120).includes("allow read, write: if false;"));
  // continua sem exclusão de empresa pelo cliente
  const emp = regras.slice(regras.indexOf("match /empresas/{empresaId} {"));
  assert.ok(emp.slice(0, 1200).includes("allow delete: if false;"));
});

test("a função de exclusão tem tempo para empresas grandes", () => {
  const v = JSON.parse(ler("vercel.json"));
  assert.equal(v.functions["api/excluir-empresa.js"].maxDuration, 300);
});

test("galeria: foto enviada pode ser apagada, e o app apaga na nuvem", () => {
  const midia = ler("src/screens/midia.jsx");
  assert.equal(midia.includes("ainda não está disponível"), false);
  assert.equal(midia.includes("disabled={fotoExpandidaNaNuvem}"), false);
  assert.ok(midia.includes("const ok = await onRemover(fotoExpandida);"));
  const app = ler("src/KMZeroApp.jsx");
  assert.ok(app.includes("onRemover={removerFotoObra}"));
  assert.ok(app.includes("const r = await apagarFotoNuvem(f.id);"));
});

test("Limpar banco: com nuvem, o dono exclui de verdade; sem nuvem, o texto diz que é só o aparelho", () => {
  const tela = ler("src/screens/sistema.jsx");
  assert.ok(tela.includes("const r = await onExcluirEmpresa(senhaDigit);"));
  assert.ok(tela.includes("Só o dono da empresa pode excluí-la."));
  assert.ok(tela.includes("Baixei o backup e guardei o arquivo em lugar seguro."));
  assert.ok(tela.includes("Reset Total deste aparelho"));
  assert.ok(tela.includes("{etapa === 4 && !nuvem && ("));
  // "Apagar Lançamentos" não promete mais apagar fotos que voltavam da nuvem
  assert.equal(tela.includes("<li>Fotos da galeria</li>"), false);
  const app = ler("src/KMZeroApp.jsx");
  assert.ok(app.includes("ehDono={!!donoUid && donoUid === usuario?.firebaseUid}"));
  assert.ok(app.includes("const r = await excluirEmpresaNuvem({ confirmacao, backupBaixado: true });"));
  const onZerar = app.slice(app.indexOf("onZerar={() => {"), app.indexOf("onResetTotal={() => {"));
  assert.equal(onZerar.includes("setFotosObras([])"), false);
  // a própria exclusão derruba o perfil: a tela de entrada não diz "acesso desativado"
  assert.ok(app.includes("excluindoEmpresaRef.current"));
});

/* ── política de privacidade (LGPD-02) ────────────────────────────────── */

const politicas = () => {
  const tela = ler("src/screens/sistema.jsx");
  const ini = tela.indexOf("Política de Privacidade (LGPD)");
  return { tela: tela.slice(ini, tela.indexOf("Encarregado de dados (DPO)", ini)), pagina: ler("public/privacidade.html") };
};

test("política: não promete o que o código não faz", () => {
  for (const [onde, texto] of Object.entries(politicas())) {
    for (const falso of ["Não há outros compartilhamentos", "em até 30 dias", "sem consentimento expresso", "Utilizamos criptografia,"]) {
      assert.equal(texto.includes(falso), false, onde + ": " + falso);
    }
  }
});

test("política: declara o que o código faz, igual nas duas cópias", () => {
  for (const [onde, texto] of Object.entries(politicas())) {
    for (const verdade of [
      "a Groq, apenas quando alguém usa o assistente de obras ou o diário",   // api.groq.com
      "a Vercel, para hospedar o aplicativo",
      "Dados de saúde",                                                      // ASO e atestados
      "LGPD, art. 11, II, a",
      "tipo sanguíneo e alergias ou condições médicas são dados de saúde", // cadastro da equipe
      "LGPD, art. 11, II, e",
      "dados bancários e chave PIX",
      "ela não é gravada",                                                 // geolocalização só na tela
      "sem criptografia própria",                                            // localStorage
      "o dono pede pelo e-mail kvmprojetos@gmail.com",                       // o botão só aparece para o desenvolvedor
      "o escritório a apaga na Galeria",                                     // o encarregado não abre a Galeria
      "fica ali só o que ainda não chegou à nuvem",                          // saidaSegura.js
      "contato de emergência (nome, parentesco e telefone)",
      "a empresa é a controladora desses dados",
      "faça o pedido à empresa empregadora",
    ]) assert.ok(texto.includes(verdade), onde + ": " + verdade);
  }
});

test("as frases da política correspondem ao código", () => {
  // Groq de fato recebe dados
  assert.ok(ler("api/_lib/diarioIA.js").includes("api.groq.com"));
  // a localização da presença fica só no estado da tela
  const presenca = ler("src/screens/presenca.jsx");
  assert.ok(presenca.includes("const [localizacao, setLocalizacao] = useState(null);"));
  assert.equal(presenca.includes("localizacao:"), false);
  // os dados de saúde citados existem no cadastro e saem onde a política diz
  const equipe = ler("src/screens/equipe.jsx");
  assert.ok(equipe.includes("condicoesMedicas") && equipe.includes("tipoSanguineo"));
  const cracha = equipe.slice(equipe.indexOf("const cracha = `"), equipe.indexOf("const cracha = `") + 2500);
  assert.ok(cracha.includes("tipoSanguineo"));
  // "Limpar banco" (Excluir empresa) é do grupo Desenvolvedor: a política não pode mandar o dono procurar lá
  const menu = ler("src/components/menuGrupos.js");
  assert.ok(menu.slice(menu.indexOf("somenteEmail: EMAIL_DEV")).includes('label: "Limpar banco"'));
  for (const texto of Object.values(politicas())) assert.equal(texto.includes("Limpar banco"), false);
});
