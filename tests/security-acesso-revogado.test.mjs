import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import {
  revogarCacheDoAparelho, lerRevogacaoPendente, concluirRevogacaoPendente, descartarRevogacaoPendente, liberarCacheRevogado,
  acessoCortado, perfilValeNaEmpresa, devolverFotosDaFicha,
  CHAVE_REVOGACAO_PENDENTE, executarSaida, prepararSaida, marcarDonoCacheLocal, higienizarCachePermissoes,
} from "../src/lib/saidaSegura.js";
import { mesclarRdosDaNuvem } from "../src/lib/store.js";

/* VULN-06 da auditoria de dez/2026 — quem foi desativado continuava com os dados.
   O servidor já estava certo e tem teste próprio em outros arquivos daqui
   (perfilAtivo nas regras; politicaColecao e podeUsarAssistente nas APIs). O que
   faltava era o APARELHO: a sessão era fechada, a sincronização parava, e o cache
   com salários, CPF, PIX, presenças e anexos ficava inteiro no localStorage e no
   cache do Firestore. A higiene de cache que existia nunca rodava nesse caminho,
   porque ela exige usuário em sessão e é exatamente ele que foi anulado. */

function contexto({ comSessao = false } = {}) {
  const dom = new JSDOM("", { url: "https://exemplo.invalid" });
  const storage = dom.window.localStorage;
  storage.setItem("empresaA_trabalhadores", JSON.stringify([{ id: "t1", nome: "João", cpf: "000", pix: "x", diaria: 180 }]));
  storage.setItem("empresaA_historico", JSON.stringify({ "2026-12-01": { t1: "Presente" } }));
  storage.setItem("empresaA_adiantamentos", JSON.stringify([{ id: "a1", valor: 200 }]));
  storage.setItem("empresaA_usuarioLogado", JSON.stringify({ firebaseUid: "pessoaA" }));
  storage.setItem("empresaB_trabalhadores", JSON.stringify([{ id: "outra" }]));
  storage.setItem("kmzero_tema", "escuro");
  storage.setItem("_kmzero_sessao", "1");
  storage.setItem("_kmzero_empresaId", "empresaA");
  storage.setItem("_kmzero_push_token", "tok");
  const chamadas = [];
  let atual = comSessao ? { uid: "outraPessoa" } : null;
  const opcoes = {
    storage,
    sessao: dom.window.sessionStorage,
    apagarAnexos: async id => { chamadas.push("anexos:" + id); },
    apagarCopias: async id => { chamadas.push("copias:" + id); },
    comTrava: async fn => fn(),
    firebase: {
      usuarioAtual: () => atual,
      limparCacheFirestoreParaSaida: async () => { chamadas.push("cacheFirestore"); },
    },
  };
  return { dom, storage, chamadas, opcoes };
}

const chavesDe = (storage, prefixo) => {
  const fora = [];
  for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k && k.startsWith(prefixo)) fora.push(k); }
  return fora;
};

test("revogar apaga o cache da empresa e não toca em outra empresa nem no tema", () => {
  const c = contexto();
  const r = revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage: c.storage, agora: () => Date.parse("2026-12-23T12:00:00") });
  assert.equal(r.ok, true);
  assert.equal(r.chaves, 4);
  assert.deepEqual(chavesDe(c.storage, "empresaA_"), []);
  assert.equal(c.storage.getItem("empresaA_trabalhadores"), null);
  assert.equal(c.storage.getItem("empresaA_historico"), null);
  assert.equal(c.storage.getItem("empresaA_adiantamentos"), null);
  // o aparelho continua sendo o da pessoa: outra empresa e preferências ficam
  assert.ok(c.storage.getItem("empresaB_trabalhadores"));
  assert.equal(c.storage.getItem("kmzero_tema"), "escuro");
});

test("revogar derruba a sessão e o token de avisos deste aparelho", () => {
  const c = contexto();
  revogarCacheDoAparelho({ empresaId: "empresaA", storage: c.storage });
  assert.equal(c.storage.getItem("_kmzero_sessao"), null);
  assert.equal(c.storage.getItem("_kmzero_empresaId"), null);
  assert.equal(c.storage.getItem("_kmzero_push_token"), null); // senão seguiria recebendo avisos
});

test("revogar NÃO exige cópia confirmada, ao contrário da saída segura", async () => {
  const c = contexto();
  marcarDonoCacheLocal("empresaA", "pessoaA", c.storage);
  // a saída segura recusa sem a confirmação da pessoa...
  const plano = await prepararSaida({
    empresaId: "empresaA", uid: "pessoaA",
    perfil: { firebaseUid: "pessoaA", empresaId: "empresaA", ativo: true, perfil: "gestor", acessos: null },
    storage: c.storage, online: true, lerAnexos: async () => [],
    ...c.opcoes, firebase: { ...c.opcoes.firebase, aguardarGravacoesFirebase: async () => {}, logoutFirebase: async () => ({ ok: true }) },
  });
  const negada = await executarSaida({ plano, ...c.opcoes, firebase: { ...c.opcoes.firebase, aguardarGravacoesFirebase: async () => {}, logoutFirebase: async () => ({ ok: true }) } });
  assert.equal(negada.ok, false);
  assert.ok(c.storage.getItem("empresaA_trabalhadores"));
  // ...e a revogação apaga mesmo assim: seria o próprio desativado a confirmar a cópia
  assert.equal(revogarCacheDoAparelho({ empresaId: "empresaA", storage: c.storage }).ok, true);
  assert.equal(c.storage.getItem("empresaA_trabalhadores"), null);
});

test("revogar nunca lança: falhar aqui não pode impedir o logout", () => {
  const c = contexto();
  for (const eid of [undefined, null, "", "demo", "nao valido!", 42]) {
    const r = revogarCacheDoAparelho({ empresaId: eid, storage: c.storage });
    assert.equal(r.ok, false, String(eid));
  }
  // nada foi apagado por engano
  assert.ok(c.storage.getItem("empresaA_trabalhadores"));
  assert.doesNotThrow(() => revogarCacheDoAparelho());
});

test("a marca de pendência sobrevive para a parte que exige recarga", () => {
  const c = contexto();
  revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage: c.storage });
  const p = lerRevogacaoPendente(c.storage);
  assert.equal(p.empresaId, "empresaA");
  assert.equal(p.uid, "pessoaA");
  assert.ok(Number.isFinite(p.em));
});

test("marca corrompida não trava a abertura: é descartada", () => {
  const c = contexto();
  c.storage.setItem(CHAVE_REVOGACAO_PENDENTE, "{isto nao e json");
  assert.equal(lerRevogacaoPendente(c.storage), null);
  assert.equal(c.storage.getItem(CHAVE_REVOGACAO_PENDENTE), null);
  c.storage.setItem(CHAVE_REVOGACAO_PENDENTE, JSON.stringify({ empresaId: "demo" }));
  assert.equal(lerRevogacaoPendente(c.storage), null);
});

test("concluir limpa cache do Firestore e cópias, e tira a marca; anexo fica, porque só existe aqui", async () => {
  const c = contexto();
  revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage: c.storage });
  assert.equal(liberarCacheRevogado("empresaA", c.storage), true); // nada esperando na fila de envio
  const r = await concluirRevogacaoPendente(c.opcoes);
  assert.equal(r.limpou, true);
  assert.equal(r.recarregar, true);
  assert.deepEqual(c.chamadas, ["cacheFirestore", "copias:empresaA"]);
  assert.equal(c.storage.getItem(CHAVE_REVOGACAO_PENDENTE), null);
});

test("empresa excluída pelo dono: sai tudo deste aparelho, inclusive anexo e o que não subiu", async () => {
  const c = contexto();
  c.storage.setItem("empresaA_rdos", JSON.stringify([{ id: 1, texto: "não subiu" }]));
  revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", tudo: true, storage: c.storage });
  assert.deepEqual(chavesDe(c.storage, "empresaA_"), []);
  assert.equal(lerRevogacaoPendente(c.storage).tudo, true);
  await concluirRevogacaoPendente(c.opcoes);
  assert.deepEqual(c.chamadas, ["cacheFirestore", "anexos:empresaA", "copias:empresaA"]);
  assert.deepEqual(chavesDe(c.storage, "empresaA_"), []);
});

/* ── só o servidor corta, e o que não subiu fica ─────── */

test("sem resposta do servidor ninguém é cortado: 'não existe' vindo do cache é falta de sinal", () => {
  const ativo = { empresaId: "empresaA", ativo: true };
  // celular sem sinal e sem o perfil no cache: o SDK entrega null na hora
  assert.equal(acessoCortado(null, "empresaA", false), false);
  assert.equal(acessoCortado(undefined, "empresaA", undefined), false);
  assert.equal(acessoCortado({ ...ativo, ativo: false }, "empresaA", false), false);
  // o servidor respondeu: aí vale
  assert.equal(acessoCortado(null, "empresaA", true), true);
  assert.equal(acessoCortado({ ...ativo, ativo: false }, "empresaA", true), true);
  assert.equal(acessoCortado({ ...ativo, empresaId: "outra" }, "empresaA", true), true);
  assert.equal(acessoCortado(ativo, "empresaA", true), false);
  // sem saber a empresa da sessão não há o que comparar
  assert.equal(acessoCortado(ativo, null, true), false);
  assert.equal(perfilValeNaEmpresa(ativo, "empresaA"), true);
  assert.equal(perfilValeNaEmpresa(ativo, null), false);
  assert.equal(perfilValeNaEmpresa(null, "empresaA"), false);
});

/* Celular de encarregado: 3 RDOs, 2 já na nuvem; 2 pedidos, 1 na nuvem; foto que não subiu. */
function comTrabalhoSemSinal() {
  const c = contexto();
  const poe = (k, v) => c.storage.setItem("empresaA_" + k, JSON.stringify(v));
  poe("rdos", [{ id: 1, obs: "a" }, { id: 2, obs: "b" }, { id: 3, obs: "feito sem sinal" }]);
  poe("_syncIds_rdos@7", ["1", "2"]);
  poe("pedidos", [{ id: 10 }, { id: 11, itens: "feito sem sinal" }]);
  poe("_syncIds_pedidos@7", ["10"]);
  poe("diario", [{ id: 20, texto: "nunca ouviu a nuvem" }]);
  poe("fotosObras", [{ id: 30, foto: "data:image/jpeg;base64,AAA" }, { id: 31, foto: "data:image/jpeg;base64,BBB", fotoPath: "x" }, { id: 32, fotoUrl: "https://exemplo.invalid/f" }]);
  poe("_syncIds_trabalhadoresCampo", ["t1"]);
  poe("trabalhadores", [{ id: "t1", nome: "João", cpf: "000", salario: 2500 }, { id: "t2", nome: "cadastrado sem sinal" }]);
  poe("historico", { "2026-12-01": { t1: "Presente" }, "2026-12-22": { t1: "Presente" }, "2026-12-23": { t1: "Falta" } });
  poe("empresa", { nome: "Construtora", cnpj: "00" });
  poe("folhasSalvas", [{ id: 40, liquido: 1000 }]);
  return c;
}
const lerJson = (c, k) => JSON.parse(c.storage.getItem("empresaA_" + k));
const EM_23 = () => Date.parse("2026-12-23T12:00:00");

test("acesso cortado de verdade: o que a nuvem não tem fica guardado; o espelho e os dados pessoais saem", () => {
  const c = comTrabalhoSemSinal();
  const r = revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage: c.storage, agora: EM_23 });
  assert.equal(r.ok, true);
  assert.deepEqual(lerJson(c, "rdos"), [{ id: 3, obs: "feito sem sinal" }]);
  assert.deepEqual(lerJson(c, "pedidos"), [{ id: 11, itens: "feito sem sinal" }]);
  assert.deepEqual(lerJson(c, "diario"), [{ id: 20, texto: "nunca ouviu a nuvem" }]);
  assert.deepEqual(lerJson(c, "fotosObras").map(f => f.id), [30]);
  assert.deepEqual(lerJson(c, "trabalhadores"), [{ id: "t2", nome: "cadastrado sem sinal" }]);
  assert.deepEqual(Object.keys(lerJson(c, "historico")), ["2026-12-22", "2026-12-23"]);
  // salário, CPF, vale, folha e cadastro da empresa: nada fica
  for (const k of ["adiantamentos", "folhasSalvas", "empresa", "usuarioLogado"]) assert.equal(c.storage.getItem("empresaA_" + k), null, k);
  assert.ok(!JSON.stringify(Object.values(chavesDe(c.storage, "empresaA_").map(k => c.storage.getItem(k)))).includes("2500"));
});

test("RDO que a nuvem já tinha e foi editado sem sinal nos últimos dias fica; o antigo sai", async () => {
  const c = contexto();
  const em = quando => Date.parse(quando + "T12:00:00");
  const rdos = [
    { id: 1, obs: "antigo", ts: em("2026-12-01") },
    { id: 2, obs: "antigo, editado sem sinal", ts: em("2026-12-01"), atualizadoEm: em("2026-12-22") },
    { id: 3, obs: "do dia", ts: em("2026-12-23") },
    { id: 4, obs: "antigo, editado há tempo", ts: em("2026-12-01"), atualizadoEm: em("2026-12-05") },
  ];
  c.storage.setItem("empresaA_rdos", JSON.stringify(rdos));
  c.storage.setItem("empresaA__syncIds_rdos@7", JSON.stringify(["1", "2", "3", "4"]));
  revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage: c.storage, agora: EM_23 });
  assert.deepEqual(lerJson(c, "rdos"), [rdos[1], rdos[2]]);
  await concluirRevogacaoPendente(c.opcoes);
  assert.deepEqual(lerJson(c, "rdos"), [rdos[1], rdos[2]], "a segunda parte da limpeza não leva");
  // readmitido: a nuvem ainda tem o texto velho, e a edição dele continua valendo
  const volta = mesclarRdosDaNuvem(lerJson(c, "rdos"), [{ ...rdos[1], obs: "velho", atualizadoEm: em("2026-12-02") }]);
  assert.equal(volta.find(r => r.id === 2).obs, "antigo, editado sem sinal");
});

test("cupom, nota, comprovante e logotipo só existem no aparelho: o registro que os carrega fica", () => {
  const c = contexto();
  const poe = (k, v) => c.storage.setItem("empresaA_" + k, JSON.stringify(v));
  const FOTO = "data:image/jpeg;base64,AAA";
  for (const colecao of ["abastecimentos", "recebimentos", "despesasAvulsas", "diario", "rdos"]) {
    poe(colecao, [{ id: 1, foto: FOTO }, { id: 2, texto: "sem foto" }, { id: 3, fotos: [FOTO, null] }]);
    poe("_syncIds_" + colecao, ["1", "2", "3"]);
  }
  poe("empresa", { razaoSocial: "Construtora", cnpj: "00", logo: FOTO });
  poe("trabalhadores", [{ id: "t1", nome: "João", cpf: "000", foto: FOTO }]);
  poe("_syncIds_trabalhadores", ["t1"]);
  revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage: c.storage });
  for (const colecao of ["abastecimentos", "recebimentos", "despesasAvulsas", "diario", "rdos"]) assert.deepEqual(lerJson(c, colecao).map(x => x.id), [1, 3], colecao);
  assert.deepEqual(lerJson(c, "empresa"), { logo: FOTO });
  assert.equal(c.storage.getItem("empresaA_trabalhadores"), null, "ficha com CPF sai mesmo com foto");
});

test("a foto da ficha e dos documentos fica guardada sem os dados da pessoa, e volta para a ficha", async () => {
  const c = contexto();
  const FOTO = "data:image/jpeg;base64,AAA", CPF = "data:image/jpeg;base64,BBB";
  const poe = (k, v) => c.storage.setItem("empresaA_" + k, JSON.stringify(v));
  const ficha = { id: 1, nome: "João", cpf: "000", pix: "x", diaria: 2500 };
  poe("trabalhadores", [{ ...ficha, foto: FOTO, docCpf: CPF }, { ...ficha, id: 2 }, { ...ficha, id: 3, foto: FOTO }]);
  poe("_syncIds_trabalhadores", ["1", "2", "3"]);
  const guardada = [{ id: 1, foto: FOTO, docCpf: CPF }, { id: 3, foto: FOTO }];
  revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage: c.storage });
  assert.equal(lerJson(c, "trabalhadores"), null, "salário, CPF e PIX saem");
  assert.deepEqual(lerJson(c, "_fotosFicha"), guardada);
  await concluirRevogacaoPendente(c.opcoes);
  assert.deepEqual(lerJson(c, "_fotosFicha"), guardada, "a segunda parte da limpeza não leva");

  // quem cuida da equipe entra de novo: a nuvem traz as fichas, e a foto volta para a dela
  const daNuvem = [{ ...ficha, diaria: 2600 }, { ...ficha, id: 2 }];
  const comFoto = devolverFotosDaFicha("empresaA", daNuvem, c.storage);
  assert.deepEqual(comFoto, [{ ...ficha, diaria: 2600, foto: FOTO, docCpf: CPF }, daNuvem[1]]);
  assert.deepEqual(lerJson(c, "_fotosFicha"), guardada, "enquanto a lista gravada não tiver a foto, ela continua guardada");
  poe("trabalhadores", comFoto);
  assert.equal(devolverFotosDaFicha("empresaA", comFoto, c.storage), comFoto, "nada a fazer: mesma lista");
  assert.deepEqual(lerJson(c, "_fotosFicha"), [guardada[1]], "fica só a de quem ainda não voltou");
  poe("trabalhadores", [...comFoto, { ...ficha, id: 3, foto: CPF }]); // foto nova, tirada depois
  devolverFotosDaFicha("empresaA", comFoto, c.storage);
  assert.equal(c.storage.getItem("empresaA__fotosFicha"), null, "a foto nova vale; a guardada sai");

  poe("_fotosFicha", guardada);
  revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", tudo: true, storage: c.storage });
  assert.equal(c.storage.getItem("empresaA__fotosFicha"), null, "empresa excluída: sai tudo");
});

test("reativado, o encarregado volta a ver o ponto que não tinha subido, mesmo com a equipe ainda na nuvem", () => {
  for (const equipe of [null, []]) { // depois do corte a lista não existe; entrar e perder o sinal a grava vazia
    const { storage } = contexto();
    const dia = "2026-12-20", ponto = { [dia]: { t1: "Presente" } };
    storage.setItem("empresaA_trabalhadores", JSON.stringify([{ id: "t1", nome: "João", obraId: 1 }]));
    storage.setItem("empresaA__syncIds_trabalhadoresCampo", JSON.stringify(["t1"]));
    storage.setItem("empresaA_historico", JSON.stringify(ponto));
    revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage, agora: () => Date.parse(`${dia}T18:00:00Z`) });
    assert.equal(storage.getItem("empresaA_trabalhadores"), null, "a equipe sai no corte");
    if (equipe) storage.setItem("empresaA_trabalhadores", JSON.stringify(equipe));
    const perfil = { perfil: "encarregado", obraId: 1, ativo: true, empresaId: "empresaA", firebaseUid: "pessoaA" };
    assert.deepEqual(higienizarCachePermissoes(perfil, { storage }).permitidos.historico, ponto);
  }
});

test("encarregado que muda de obra não fica com o ponto da equipe da obra antiga", async () => {
  const ponto = { "2026-12-24": { t1: "Presente", t2: "Falta" } }, { storage } = contexto();
  storage.setItem("empresaA_trabalhadores", JSON.stringify([{ id: "t1", nome: "João", obraId: 1 }, { id: "t2", nome: "Bia", obraId: 1 }]));
  storage.setItem("empresaA_historico", JSON.stringify(ponto));
  const perfil = { perfil: "encarregado", obraId: 2, ativo: true, empresaId: "empresaA", firebaseUid: "pessoaA" };
  assert.deepEqual(higienizarCachePermissoes(perfil, { storage }).permitidos.historico, { "2026-12-24": {} });
});

test("cronograma feito sem sinal e rascunho do relato ficam; cronograma que a nuvem já tem sai", () => {
  const { storage } = contexto();
  storage.setItem("empresaA_cronogramas", JSON.stringify({ 1: [{ id: 1, nome: "Fundação" }], 2: [{ id: 1, nome: "Nova" }] }));
  storage.setItem("empresaA__syncIds_cronogramas", JSON.stringify(["1"]));
  storage.setItem("empresaA__rascunhoRelato", JSON.stringify({ obraId: 1, dataIso: "2026-12-20", texto: "relato pela metade" }));
  revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage });
  assert.deepEqual(JSON.parse(storage.getItem("empresaA_cronogramas")), { 2: [{ id: 1, nome: "Nova" }] });
  assert.equal(JSON.parse(storage.getItem("empresaA__rascunhoRelato")).texto, "relato pela metade");
});

test("só o logotipo fica da Empresa, sem a marca de edição por enviar: ele não pode subir no lugar dela", () => {
  const { storage } = contexto();
  storage.setItem("empresaA_empresa", JSON.stringify({ razaoSocial: "TREZE", cnpj: "11", logo: "data:image/png;base64,AA==" }));
  storage.setItem("empresaA__syncIds_pendentes_config", JSON.stringify(["empresa"]));
  storage.setItem("empresaA__syncIds_pendentes_diario", JSON.stringify(["7"]));
  revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage });
  assert.deepEqual(JSON.parse(storage.getItem("empresaA_empresa")), { logo: "data:image/png;base64,AA==" });
  assert.equal(storage.getItem("empresaA__syncIds_pendentes_config"), null);
  assert.equal(storage.getItem("empresaA__syncIds_pendentes_diario"), '["7"]');
});

test("ficou envio esperando na fila: o cache do Firestore, onde ela mora, espera 30 dias pela volta da pessoa", async () => {
  const c = contexto(), hora = 36e5;
  c.storage.setItem("empresaA_historico", JSON.stringify({ [new Date().toLocaleDateString("sv")]: { t1: "Presente" } }));
  revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage: c.storage });
  c.storage.setItem("empresaA_trabalhadores", JSON.stringify([{ id: "t1", cpf: "000" }])); // outra aba regravou
  const r = await concluirRevogacaoPendente(c.opcoes);
  assert.deepEqual([r.ok, r.limpou, !!r.recarregar, r.motivo], [true, false, false, "fila"]);
  assert.deepEqual(c.chamadas, [], "apagar o cache apagaria ponto, pedido e RDO que só existem aqui");
  assert.equal(c.storage.getItem("empresaA_trabalhadores"), null, "o que a tela lê sai do mesmo jeito");
  assert.ok(lerJson(c, "historico"));
  const marca = lerRevogacaoPendente(c.storage);
  c.storage.setItem(CHAVE_REVOGACAO_PENDENTE, JSON.stringify({ ...marca, em: Date.now() - 30 * 24 * hora + hora }));
  assert.equal((await concluirRevogacaoPendente(c.opcoes)).motivo, "fila");
  c.storage.setItem(CHAVE_REVOGACAO_PENDENTE, JSON.stringify({ ...marca, em: Date.now() - 30 * 24 * hora - hora }));
  assert.equal((await concluirRevogacaoPendente(c.opcoes)).limpou, true);
  assert.deepEqual(c.chamadas, ["cacheFirestore", "copias:empresaA"]);
  // só libera antes disso quem confirmou a fila vazia, e da mesma empresa
  revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage: c.storage });
  assert.equal(liberarCacheRevogado("empresaB", c.storage), false);
  assert.equal(lerRevogacaoPendente(c.storage).filaVazia, undefined);
});

test("corte: para de enviar antes de sair, e só diz que a fila está vazia quando o Firestore confirma, na conta dela", async () => {
  // o firebase.js de verdade, com o SDK trocado por um diário das chamadas
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL("../src/firebase.js", import.meta.url))], bundle: true, write: false, format: "esm", logLevel: "error",
    plugins: [{ name: "sdk", setup(b) {
      b.onResolve({ filter: /^firebase\// }, a => ({ path: a.path, namespace: "sdk" }));
      b.onLoad({ filter: /.*/, namespace: "sdk" }, () => ({ loader: "js", contents: "module.exports = globalThis.__sdkDoCorte;" }));
    } }],
  });
  const diario = [], conta = { uid: "u1" };
  let fila;
  const faz = nome => async () => { diario.push(nome); };
  globalThis.__sdkDoCorte = {
    initializeApp: () => ({}), getAuth: () => auth, GoogleAuthProvider: class { setCustomParameters() {} },
    initializeFirestore: () => ({}), persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}),
    disableNetwork: faz("para"), enableNetwork: faz("religa"), waitForPendingWrites: () => { diario.push("fila?"); return fila(); },
    signOut: async a => { diario.push("sai"); a.currentUser = null; },
  };
  const auth = { currentUser: conta };
  const { logoutFirebase } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  const sair = async (naFila, op) => { diario.length = 0; auth.currentUser = conta; fila = naFila; const r = await logoutFirebase(op); await new Promise(f => setTimeout(f, 5)); return r; };
  const vazia = async () => {}, esperando = () => new Promise(() => {});
  assert.deepEqual([await sair(vazia, { cortado: true }), diario], [{ ok: true, filaVazia: true }, ["para", "fila?", "sai", "religa"]]);
  assert.deepEqual([await sair(esperando, { cortado: true }), diario], [{ ok: true, filaVazia: false }, ["para", "fila?", "sai", "religa"]]);
  assert.equal((await sair(async () => { throw new Error("cache fechado"); }, { cortado: true })).filaVazia, false);
  assert.equal((await sair(async () => { auth.currentUser = null; }, { cortado: true })).filaVazia, false, "outra aba já saiu: a fila que se vê é a de ninguém");
  assert.deepEqual([(await sair(esperando)).ok, diario], [true, ["sai"]]); // saída comum não muda
  delete globalThis.__sdkDoCorte;
});

test("a segunda parte da limpeza não leva o que ficou guardado, nem semanas depois", async () => {
  const c = comTrabalhoSemSinal();
  revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage: c.storage, agora: () => Date.parse("2020-03-10T12:00:00") });
  c.storage.setItem("empresaA_historico", JSON.stringify({ "2020-03-09": { t1: "Presente" } }));
  await concluirRevogacaoPendente(c.opcoes);
  assert.deepEqual(lerJson(c, "rdos").map(x => x.id), [3]);
  assert.deepEqual(lerJson(c, "pedidos").map(x => x.id), [11]);
  assert.deepEqual(lerJson(c, "historico"), { "2020-03-09": { t1: "Presente" } });
  assert.equal(c.storage.getItem(CHAVE_REVOGACAO_PENDENTE), null);
});

test("readmitido: a marca antiga some, e só a dele; não pode apagar o trabalho feito depois", async () => {
  const c = contexto();
  revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage: c.storage });
  assert.equal(descartarRevogacaoPendente("empresaA", "outraPessoa", c.storage), false);
  assert.equal(descartarRevogacaoPendente("empresaB", "pessoaA", c.storage), false);
  assert.equal(descartarRevogacaoPendente("empresaA", null, c.storage), false);
  assert.ok(c.storage.getItem(CHAVE_REVOGACAO_PENDENTE));
  assert.equal(descartarRevogacaoPendente("empresaA", "pessoaA", c.storage), true);
  c.storage.setItem("empresaA_rdos", JSON.stringify([{ id: 99 }]));
  const r = await concluirRevogacaoPendente(c.opcoes); // abertura seguinte, sem sessão
  assert.equal(r.limpou, false);
  assert.deepEqual(lerJson(c, "rdos"), [{ id: 99 }]);
  assert.deepEqual(c.chamadas, []);
});

test("concluir sem marca nenhuma não mexe em nada", async () => {
  const c = contexto();
  const r = await concluirRevogacaoPendente(c.opcoes);
  assert.deepEqual(r, { ok: true, limpou: false });
  assert.deepEqual(c.chamadas, []);
});

test("outra conta já em sessão: adia em vez de derrubar a sessão nova", async () => {
  const c = contexto({ comSessao: true });
  revogarCacheDoAparelho({ empresaId: "empresaA", storage: c.storage });
  const r = await concluirRevogacaoPendente(c.opcoes);
  assert.equal(r.limpou, false);
  assert.equal(r.motivo, "sessao-ativa");
  assert.deepEqual(c.chamadas, []); // terminate(db) derrubaria quem entrou
  assert.ok(c.storage.getItem(CHAVE_REVOGACAO_PENDENTE)); // a marca fica para depois
});

test("outra pessoa passou a usar o aparelho depois do corte: a limpeza antiga não leva o trabalho dela", async () => {
  for (const [onde, preparar] of [
    ["mesma empresa", st => { marcarDonoCacheLocal("empresaA", "pessoaNova", st); st.setItem("_kmzero_empresaId", "empresaA"); }],
    ["outra empresa", st => { marcarDonoCacheLocal("empresaB", "pessoaA", st); st.setItem("_kmzero_empresaId", "empresaB"); }],
  ]) {
    const c = contexto();
    revogarCacheDoAparelho({ empresaId: "empresaA", uid: "pessoaA", storage: c.storage });
    preparar(c.storage);
    c.storage.setItem("empresaA_trabalhadores", JSON.stringify([{ id: "t9", foto: "data:image/png;base64,AA==" }]));
    c.storage.setItem("empresaA__syncIds_trabalhadores", JSON.stringify(["t9"]));
    const r = await concluirRevogacaoPendente(c.opcoes);
    assert.equal(r.motivo, "outra-conta", onde);
    assert.deepEqual(c.chamadas, [], onde + ": o cache do Firestore pode ter envio dela na fila");
    assert.ok(c.storage.getItem("empresaA_trabalhadores"), onde);
    assert.equal(lerRevogacaoPendente(c.storage), null, onde + ": a marca não fica esperando");
  }
});

test("outra aba aberta: a marca fica e a abertura segue", async () => {
  const c = contexto();
  revogarCacheDoAparelho({ empresaId: "empresaA", storage: c.storage });
  liberarCacheRevogado("empresaA", c.storage);
  const r = await concluirRevogacaoPendente({ ...c.opcoes, comTrava: async () => { throw new Error("Feche as outras abas"); } });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "tentar-depois");
  assert.equal(r.recarregar, false);
  assert.ok(c.storage.getItem(CHAVE_REVOGACAO_PENDENTE));
});

test("falha depois do terminate pede recarga: o SDK já não serve nesta página", async () => {
  const c = contexto();
  revogarCacheDoAparelho({ empresaId: "empresaA", storage: c.storage });
  liberarCacheRevogado("empresaA", c.storage);
  const erro = new Error("cache nao limpo");
  erro.recarregar = true;
  const r = await concluirRevogacaoPendente({ ...c.opcoes, comTrava: async () => { throw erro; } });
  assert.equal(r.recarregar, true);
  assert.ok(c.storage.getItem(CHAVE_REVOGACAO_PENDENTE));
  // recarregou e o cache continua sem limpar (IndexedDB com defeito): não recarrega sem parar, a entrada precisa abrir
  const denovo = await concluirRevogacaoPendente({ ...c.opcoes, comTrava: async () => { throw erro; } });
  assert.equal(!!denovo.recarregar, false);
  assert.ok(c.storage.getItem(CHAVE_REVOGACAO_PENDENTE), "a limpeza fica para a próxima vez que o app for aberto");
  c.dom.window.sessionStorage.clear(); // app fechado e aberto de novo, agora com o cache em ordem
  assert.equal((await concluirRevogacaoPendente(c.opcoes)).limpou, true);
});

test("concluir varre de novo o que a sessão anterior tenha regravado", async () => {
  const c = contexto();
  revogarCacheDoAparelho({ empresaId: "empresaA", storage: c.storage });
  c.storage.setItem("empresaA_trabalhadores", JSON.stringify([{ id: "t1", cpf: "000" }]));
  await concluirRevogacaoPendente(c.opcoes);
  assert.equal(c.storage.getItem("empresaA_trabalhadores"), null);
});

/* ── fiação no app ───────────────────────────────────── */

const app = readFileSync(new URL("../src/KMZeroApp.jsx", import.meta.url), "utf8");

test("a revogação de sessão limpa o aparelho ANTES de anular o usuário", () => {
  const i = app.indexOf("const revogarSessaoLocal");
  assert.ok(i > 0);
  const fim = app.indexOf("await logoutFirebase({ cortado: true });", i);
  assert.ok(fim > i);
  assert.ok(app.slice(fim, fim + 200).includes("if (eidRevogado && saida?.filaVazia) liberarCacheRevogado(eidRevogado);"));
  const corpo = app.slice(i, fim);
  assert.ok(corpo.includes("revogarCacheDoAparelho({ empresaId: eidRevogado"));
  // depois de setUsuario(null) não há mais empresaId para montar o prefixo
  assert.ok(corpo.indexOf("revogarCacheDoAparelho") < corpo.indexOf("setUsuario(null)"));
  assert.ok(corpo.includes("getEmpresaId() || u?.empresaId"));
  assert.ok(corpo.includes("tudo: excluindoEmpresaRef.current")); // apagar tudo, só na exclusão da empresa
});

test("os três caminhos que cortam o acesso perguntam a origem da resposta", () => {
  const verificar = app.slice(app.indexOf("const verificarAcessoNuvem"), app.indexOf("const aplicarPerfilDoEscritorio"));
  assert.ok(verificar.includes("acessoCortado(p.perfil, u.empresaId || getEmpresaId(), p.doServidor)"));
  const escuta = app.slice(app.indexOf("return observarMeuPerfil("), app.indexOf("},[syncAtivo,usuario?.firebaseUid,empresaIdState]"));
  assert.ok(escuta.includes("(p, doServidor)"));
  assert.ok(escuta.includes("acessoCortado(p, eid, doServidor)"));
  const abertura = app.slice(app.indexOf("const cachedEmpresaId = "), app.indexOf('await store.get("obras")'));
  assert.ok(abertura.includes("acessoCortado(resultado.perfil, cachedEmpresaId, resultado.doServidor)"));
  // ninguém chama a revogação fora desses três pontos e da exclusão da empresa
  assert.equal(app.split("revogarSessaoLocal(").length - 1, 4);
  const loja = readFileSync(new URL("../src/lib/store.js", import.meta.url), "utf8");
  const f = loja.slice(loja.indexOf("export function observarMeuPerfil"), loja.indexOf("export const montarUsuarioLogin"));
  assert.ok(f.includes("includeMetadataChanges: true")); // sem isto a confirmação do servidor não chega
  assert.ok(f.includes("!snap.metadata.fromCache"));
  assert.ok(loja.includes("doServidor: !snap.metadata.fromCache"));
});

test("quem volta a ter acesso descarta a limpeza marcada antes", () => {
  const login = app.slice(app.indexOf("const login = async (u) =>"), app.indexOf("const telaInicial = "));
  assert.ok(login.indexOf("descartarRevogacaoPendente(eidNovo,u.firebaseUid)") > login.indexOf("conferirCacheAntesDeAbrir(u)"));
});

test("a abertura termina a revogação pendente sem travar", () => {
  assert.ok(app.includes("if (lerRevogacaoPendente()) {"));
  assert.ok(app.includes("const r = await concluirRevogacaoPendente();"));
  assert.ok(app.includes("if (r.recarregar) { window.location.reload(); return; }"));
  // a limpeza de saída é mais estrita e continua vindo antes
  assert.ok(app.indexOf("lerLimpezaPendente()") < app.indexOf("lerRevogacaoPendente()"));
});
