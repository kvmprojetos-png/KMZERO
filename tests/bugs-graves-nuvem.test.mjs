import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { EMAIL_DEV } from '../src/components/menuGrupos.js';
import { criarRastreio, mesclarPedidosDaNuvem, mesclarPresencasDaNuvem, semRemovidos } from '../src/lib/espelhoNuvem.js';
import { nuvem, outroAparelho, rede, idsNoServidor, sdk } from './apoio/firestoreFalso.mjs';

/* Bugs graves 8 a 10 da varredura de dez/2026: apagar lançamentos, restaurar backup e o que é apagado em outro
   aparelho; e os menores 21 e 22, que dependem da nuvem (transferência de um dia e situação dos equipamentos). O app inteiro abre no jsdom, logado como dono, contra um Firestore em memória. Nada sai desta máquina. */

const E = 'empresas/emp1';
const DONO = { nome: 'Dona', email: EMAIL_DEV, // "Limpar banco" só aparece no menu do desenvolvedor
  perfil: 'gestor', acessos: null, ativo: true, empresaId: 'emp1' };
const OBRA = { id: 1, nome: 'Obra A', local: 'X', status: 'Ativa' };
const ANA = { id: 10, nome: 'Ana', cargo: 'Pedreiro', obraId: 1, diaria: '100' };
const pedido = (id, mais = {}) => ({ id, obraId: 1, status: 'Aguardando', data: '10/12/2026', itens: [{ material: 'Cimento', qtd: '10' }], ...mais });
const rdo = (id, mais = {}) => ({ id, numero: id, obraId: 1, data: '10/12/2026', dataIso: '2026-12-10', presencas: { 10: 'Presente' }, atualizadoEm: 1000, ...mais });

const dom = new JSDOM('<div id="root"></div>', { url: 'https://exemplo.invalid/app/' });
const w = dom.window;
const avisos = [], perguntas = [], erros = [], fotosEnviadas = [], copias = [];
let servicoDeCopia = 'ok'; // 'ok' | 'falha' | 'sem-conferencia' | 'fora'
Object.assign(globalThis, {
  window: w, document: w.document, HTMLElement: w.HTMLElement, localStorage: w.localStorage, sessionStorage: w.sessionStorage, location: w.location, history: w.history,
  FileReader: w.FileReader, IS_REACT_ACT_ENVIRONMENT: true, confirm: m => { perguntas.push(m); return true; }, alert: m => { avisos.push(m); },
  ResizeObserver: class { observe() {} disconnect() {} unobserve() {} }, __firestoreFalso: sdk,
  MessageChannel: class { port1 = {}; port2 = { postMessage: () => setImmediate(() => this.port1.onmessage?.({})) }; },
  fetch: async (url, o = {}) => {
    if (url === '/api/seguranca' && o.method === 'POST') {
      if (servicoDeCopia === 'fora' || !nuvem.online) throw new TypeError('Failed to fetch');
      const pedido = JSON.parse(o.body);
      copias.push({ ...pedido, noServidor: [...nuvem.servidor.keys()].length });
      if (servicoDeCopia === 'falha') return { ok: false, status: 500, json: async () => ({ erro: 'A proteção não foi concluída.' }) };
      return { ok: true, status: 200, json: async () => ({ ok: true, backup: { id: 'b1', verificado: servicoDeCopia === 'ok', contagens: { documentos: 9 } } }) };
    }
    if (url !== '/api/foto' || o.method !== 'POST') return { ok: false, status: 404, json: async () => ({}) };
    const { foto } = JSON.parse(o.body);
    fotosEnviadas.push(foto.id);
    const fotoPath = `empresas/emp1/fotosObras/${foto.id}.jpg`;
    const { foto: _bytes, ...registro } = foto;
    outroAparelho.gravar(`empresas/emp1/fotosObras/${foto.id}`, { ...registro, fotoPath }); // quem registra é o servidor
    return { ok: true, json: async () => ({ fotoPath }) };
  },
});
// Prazos longos do app (15 s ou mais) não seguram o processo depois do último teste
const relogio = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...a) => { const t = relogio(f, ms, ...a); if (ms >= 10000) t.unref(); return t; };
w.confirm = globalThis.confirm; w.alert = globalThis.alert; w.scrollTo = () => {}; w.fetch = globalThis.fetch;
w.matchMedia = globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
w.HTMLElement.prototype.scrollIntoView = () => {};
console.error = (...a) => { erros.push(a.map(String).join(' ')); };

const pasta = await mkdtemp(join(tmpdir(), 'kmzero-app-'));
const saida = join(pasta, 'app.mjs');
await build({
  stdin: { resolveDir: fileURLToPath(new URL('../src/', import.meta.url)), loader: 'js', contents: `
    export { default as App } from './KMZeroApp.jsx';
    export { createElement, act } from 'react';
    export { createRoot } from 'react-dom/client';` },
  bundle: true, format: 'esm', platform: 'node', outfile: saida, jsx: 'automatic', logLevel: 'error',
  define: { 'import.meta.env': '{}', __APP_VERSION__: '"teste"' },
  loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.css': 'empty' },
  plugins: [{ name: 'nuvem-falsa', setup(b) {
    b.onResolve({ filter: /^firebase(\/.*)?$/ }, a => ({ path: a.path, namespace: 'falso' }));
    b.onLoad({ filter: /.*/, namespace: 'falso' }, a => ({ loader: 'js', contents: a.path === 'firebase/firestore' ? 'module.exports = globalThis.__firestoreFalso;'
      : 'module.exports = { getApp: () => ({}), getStorage: () => ({}), getMessaging: () => null, isSupported: async () => false };' }));
    b.onLoad({ filter: /src[\\/]firebase\.js$/ }, async a => {
      const nomes = [...(await readFile(a.path, 'utf8')).matchAll(/export (?:async function|function) (\w+)/g)].map(m => m[1]);
      const reais = { usuarioAtual: '() => eu', aguardarSessao: 'async () => eu' };
      return { loader: 'js', contents: `const eu = { uid: 'uDona', email: '${EMAIL_DEV}', getIdToken: async () => 'a.b.c' };
        ${nomes.map(n => `export const ${n} = ${reais[n] || 'async () => null'};`).join('\n')}
        export const auth = { currentUser: eu }, db = {}, firebaseApp = {}, firebaseConfig = {};` };
    });
  } }],
});
const { App, createElement, act, createRoot } = await import(pathToFileURL(saida).href);

const espera = ms => act(async () => new Promise(r => setTimeout(r, ms)));
async function ate(cond, oque) {
  for (let i = 0; i < 100; i++) { if (await cond()) return; await espera(20); }
  assert.fail(`não aconteceu: ${oque}\n${erros.slice(-3).join('\n').slice(0, 600)}`);
}
const local = chave => JSON.parse(localStorage.getItem(`emp1_${chave}`) || 'null');
const ids = lista => (lista || []).map(x => x.id).sort((a, b) => a - b);
let raiz = null, ouvintes = 10; // o encarregado acompanha menos coleções que o escritório
async function fecharApp() { if (raiz) await act(async () => raiz.unmount()); raiz = null; await espera(5); }
async function abrirApp() {
  raiz = createRoot(document.getElementById('root'));
  await act(async () => raiz.render(createElement(App)));
  await ate(() => local('pedidos') && nuvem.ouvintes.size > ouvintes, 'app aberto e ligado à nuvem');
  await espera(60);
}
/* Aparelho com sessão já aberta; semente = documentos no servidor, noAparelho = o que está no localStorage */
async function preparar(semente = {}, noAparelho = {}) {
  await fecharApp();
  Object.assign(nuvem, { servidor: new Map(), cache: new Map(), pendente: new Map(), fila: [], online: true, recusa: () => false });
  nuvem.ouvintes.clear();
  [avisos, perguntas, erros, fotosEnviadas, copias].forEach(l => { l.length = 0; });
  servicoDeCopia = 'ok';
  localStorage.clear();
  const docs = { 'usuarios/uDona': DONO, [E]: { gestorUid: 'uDona', razaoSocial: 'Teste' }, [`${E}/obras/1`]: OBRA, [`${E}/trabalhadores/10`]: ANA, ...semente };
  Object.entries(docs).forEach(([c, d]) => nuvem.servidor.set(c, structuredClone(d)));
  rede(true);
  localStorage.setItem('_kmzero_empresaId', 'emp1');
  Object.entries({ usuarioLogado: { ...DONO, id: 'uDona', firebaseUid: 'uDona' }, ...noAparelho }).forEach(([k, v]) => localStorage.setItem(`emp1_${k}`, JSON.stringify(v)));
  await abrirApp();
}
const botao = re => [...document.querySelectorAll('button,a,[role=button]')].find(b => re.test(b.textContent.trim()));
async function clicar(re) {
  await ate(() => botao(re), `botão ${re} na tela`);
  await act(async () => botao(re).click());
  await espera(10);
}
async function escrever(el, valor) {
  const Tipo = el.tagName === 'TEXTAREA' ? w.HTMLTextAreaElement : w.HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(Tipo.prototype, 'value').set.call(el, valor); el.dispatchEvent(new w.Event('input', { bubbles: true })); });
}
test.after(async () => { await fecharApp(); w.close(); await rm(pasta, { recursive: true, force: true }); });

const PRESENCAS = Object.fromEntries(['2026-12-09', '2026-12-10'].map(d => [`${E}/presencas/${d}_10`, { data: d, trabId: 10, obraId: 1, status: 'Presente' }]));
const colecao = nome => idsNoServidor(`${E}/${nome}`);

// ── 10: apagado em outro aparelho ───────────────────────────
test('10: presença, pedido e RDO apagados em outro aparelho somem deste', async () => {
  await preparar({ [`${E}/pedidos/1`]: pedido(1), [`${E}/pedidos/2`]: pedido(2), [`${E}/rdos/5`]: rdo(5), [`${E}/rdos/6`]: rdo(6), ...PRESENCAS });
  await ate(() => local('rdos')?.length === 2 && local('pedidos')?.length === 2 && Object.keys(local('historico')).length === 2, 'tudo chegou');
  await act(async () => { outroAparelho.apagar(`${E}/pedidos/1`); outroAparelho.apagar(`${E}/rdos/5`); outroAparelho.apagar(`${E}/presencas/2026-12-09_10`); });
  await ate(() => local('pedidos').length === 1 && local('rdos').length === 1, 'saíram deste aparelho');
  assert.deepEqual(ids(local('pedidos')), [2]);
  assert.deepEqual(ids(local('rdos')), [6]);
  assert.deepEqual(local('historico'), { '2026-12-10': { 10: 'Presente' } });
});

test('10: apagado enquanto este aparelho estava fechado some ao abrir', async () => {
  await preparar({ [`${E}/pedidos/1`]: pedido(1), [`${E}/pedidos/2`]: pedido(2) });
  await ate(() => local('pedidos')?.length === 2, 'pedidos chegaram');
  await fecharApp();
  outroAparelho.apagar(`${E}/pedidos/1`);
  nuvem.cache.clear(); // nem o cache do Firestore lembra: valem os códigos guardados
  rede(true);
  await abrirApp();
  await ate(() => local('pedidos').length === 1, 'pedido apagado saiu');
  assert.deepEqual(ids(local('pedidos')), [2]);
});

test('10: o que só existe neste aparelho, ou foi visto sem internet, nunca some', async () => {
  await preparar({ [`${E}/pedidos/1`]: pedido(1) }, { pedidos: [pedido(1), pedido(99)] }); // 99 nunca subiu
  await espera(60);
  assert.deepEqual(ids(local('pedidos')), [1, 99]);
  await act(async () => rede(false));
  await act(async () => outroAparelho.apagar(`${E}/pedidos/1`));
  await espera(30);
  assert.deepEqual(ids(local('pedidos')), [1, 99], 'sem internet nada é apagado');
  await act(async () => rede(true));
  await ate(() => local('pedidos').length === 1, 'com a internet de volta, sai');
  assert.deepEqual(ids(local('pedidos')), [99]);
});

test('10: regras puras — gravação pendente ou recusada não conta como apagada; nada novo devolve o mesmo objeto', () => {
  const r = criarRastreio(['1']);
  assert.deepEqual(r.receber(['2'], ['2'], true).sumiram, [], 'cache não apaga');
  assert.deepEqual(r.receber(['1', '2'], ['2']).sumiram, []);
  assert.deepEqual(r.receber(['1'], []).sumiram, [], 'a 2 foi recusada pela nuvem: continua só aqui');
  assert.deepEqual(r.receber([], []).sumiram, ['1']);
  assert.deepEqual(r.receber([], []).sumiram, [], 'avisa uma vez');
  const lista = [pedido(2), pedido(1)], hist = { '2026-12-10': { 10: 'Falta' } };
  assert.equal(mesclarPedidosDaNuvem(lista, [pedido(1)]), lista);
  assert.equal(semRemovidos(lista, ['7']), lista);
  assert.equal(mesclarPresencasDaNuvem(hist, [{ data: '2026-12-10', trabId: 10, status: 'Falta' }], ['2026-12-10_77', 'lixo']), hist);
  assert.deepEqual(mesclarPresencasDaNuvem(hist, [], ['2026-12-10_10']), {});
  assert.deepEqual(hist, { '2026-12-10': { 10: 'Falta' } }, 'não altera o original');
});

// ── 8: apagar lançamentos ───────────────────────────────────
const LANCAMENTOS = {
  [`${E}/pedidos/1`]: pedido(1), [`${E}/rdos/5`]: rdo(5), ...PRESENCAS,
  [`${E}/diario/3`]: { id: 3, obraId: 1, texto: 'Anotação', data: '10/12/2026' }, [`${E}/adiantamentos/4`]: { id: 4, trabId: 10, valor: 50, data: '10/12/2026' },
  [`${E}/mensagens/m1`]: { id: 'm1', de: 'uDona', para: 'uOutro', texto: 'Oi', ts: 1, lida: false },
};
async function apagarLancamentos(palavra = 'teste') { // com a nuvem, confirma com o nome da empresa
  await clicar(/^Limpar banco$/);
  await clicar(/Apagar Lançamentos/);
  await clicar(/Prosseguir com a limpeza/);
  await escrever(document.querySelector('input[placeholder="Digite Teste"]'), palavra);
  await clicar(/CONFIRMAR E ZERAR/);
}

test('8: apagar lançamentos tira tudo da nuvem e nada volta', async () => {
  await preparar({ ...LANCAMENTOS, ...Object.fromEntries(Array.from({ length: 230 }, (_, i) => [`${E}/presencas/2026-11-10_${1000 + i}`, { data: '2026-11-10', trabId: 1000 + i, status: 'Presente' }])) });
  await ate(() => local('diario')?.length === 1 && local('rdos')?.length === 1, 'tudo chegou');
  await apagarLancamentos();
  await ate(() => avisos.some(a => /Lançamentos apagados/.test(a)), 'aviso de conclusão');
  await espera(80);
  for (const nome of ['pedidos', 'rdos', 'presencas', 'diario', 'adiantamentos']) assert.deepEqual(colecao(nome), [], `${nome} na nuvem`);
  assert.deepEqual([local('pedidos'), local('rdos'), local('historico')], [[], [], {}]);
  assert.deepEqual(colecao('obras'), ['1'], 'cadastros ficam');
  assert.deepEqual(colecao('mensagens'), ['m1'], 'mensagens não podem ser apagadas pelas regras');
  assert.match(avisos.at(-1), /Continuam: as mensagens/);
  assert.deepEqual(copias.map(c => [c.empresaId, c.acao]), [['emp1', 'backup']], 'uma cópia, da empresa certa');
  assert.ok(copias[0].noServidor > 230, 'a cópia foi tirada com tudo ainda na nuvem');
  await fecharApp(); await abrirApp();
  assert.deepEqual([local('pedidos'), local('rdos'), local('historico')], [[], [], {}], 'ao reabrir, continua vazio');
});

test('8: apagado aqui com o envio ainda a caminho não fica preso na lista deste aparelho', async () => {
  const despesa = id => ({ id, obraId: 1, valor: 9, categoria: 'Outros', data: '10/12/2026' });
  await preparar({ [`${E}/despesasAvulsas/2`]: despesa(2) }, { despesasAvulsas: [despesa(20)] });
  await ate(() => colecao('despesasAvulsas').length === 2 && local('despesasAvulsas')?.length === 2, 'as duas nos dois lados');
  await fecharApp();
  localStorage.setItem('emp1_despesasAvulsas', JSON.stringify([despesa(21), despesa(20), despesa(2)]));
  const lote = sdk.writeBatch, presas = []; // internet lenta: a confirmação do envio demora
  sdk.writeBatch = (...x) => { const b = lote(...x); return { ...b, commit: () => b.commit().then(() => new Promise(ok => presas.push(ok))) }; };
  try {
    await abrirApp();
    await ate(() => colecao('despesasAvulsas').length === 3, 'a nova foi enviada');
    await apagarLancamentos();
    await ate(() => colecao('despesasAvulsas').length === 0 && local('despesasAvulsas').length === 0, 'apagadas');
    // o aviso da criação, ainda com a despesa, só chega agora; o seguinte já vem sem ela
    await act(async () => outroAparelho.gravar(`${E}/despesasAvulsas/21`, despesa(21))); await espera(20);
    await act(async () => outroAparelho.apagar(`${E}/despesasAvulsas/21`)); await espera(40);
    assert.deepEqual(local('despesasAvulsas'), []);
  } finally { sdk.writeBatch = lote; presas.forEach(ok => ok()); }
});

test('8: sem internet avisa e não apaga nada, nem aqui nem na nuvem', async () => {
  await preparar(LANCAMENTOS);
  await ate(() => local('diario')?.length === 1 && local('rdos')?.length === 1, 'tudo chegou');
  await act(async () => rede(false));
  await apagarLancamentos();
  await ate(() => /Sem conexão com a nuvem/.test(document.body.textContent), 'erro na tela');
  assert.equal(avisos.length, 0);
  assert.deepEqual([ids(local('pedidos')), ids(local('rdos')), ids(local('diario'))], [[1], [5], [3]]);
  await act(async () => rede(true));
  await espera(30);
  assert.deepEqual([colecao('pedidos'), colecao('rdos'), colecao('diario')], [['1'], ['5'], ['3']]);
});

for (const [estado, motivo] of [['falha', /A proteção não foi concluída/], ['sem-conferencia', /Não foi possível guardar a cópia/], ['fora', /Sem conexão com a nuvem/]]) {
  test(`8: sem a cópia de segurança conferida (${estado}) nada é apagado, nem aqui nem na nuvem`, async () => {
    await preparar(LANCAMENTOS);
    await ate(() => local('diario')?.length === 1 && local('rdos')?.length === 1, 'tudo chegou');
    servicoDeCopia = estado;
    await apagarLancamentos();
    await ate(() => motivo.test(document.body.textContent) && /nada foi apagado/.test(document.body.textContent), 'motivo na tela');
    await espera(60);
    assert.equal(avisos.length, 0);
    assert.deepEqual([colecao('pedidos'), colecao('rdos'), colecao('diario'), colecao('presencas').length], [['1'], ['5'], ['3'], 2]);
    assert.deepEqual([ids(local('pedidos')), ids(local('rdos')), ids(local('diario'))], [[1], [5], [3]]);
  });
}

test('8: a palavra ZERAR não basta: com a nuvem é o nome da empresa', async () => {
  await preparar(LANCAMENTOS);
  await ate(() => local('diario')?.length === 1 && local('rdos')?.length === 1, 'tudo chegou');
  await apagarLancamentos('ZERAR');
  await ate(() => /Digite exatamente: Teste/.test(document.body.textContent), 'pede o nome');
  await espera(30);
  assert.equal(copias.length, 0);
  assert.deepEqual([colecao('pedidos'), colecao('rdos'), colecao('diario')], [['1'], ['5'], ['3']]);
});

test('8: quem não é o dono da empresa não apaga os lançamentos de todos', async () => {
  await preparar({ ...LANCAMENTOS, [E]: { gestorUid: 'uOutro', razaoSocial: 'Teste' } });
  await ate(() => local('diario')?.length === 1 && local('rdos')?.length === 1, 'tudo chegou');
  await clicar(/^Limpar banco$/);
  await ate(() => /Só o dono da empresa pode apagar os lançamentos/.test(document.body.textContent), 'motivo na tela');
  assert.equal(botao(/Apagar Lançamentos/).disabled, true);
  await act(async () => botao(/Apagar Lançamentos/).click());
  await espera(20);
  assert.ok(!botao(/Prosseguir com a limpeza/));
});

// ── revisão de 23/12: cortar o acesso não pode levar trabalho que não subiu ──
/* Celular com trabalho feito sem sinal: o pedido 99 e o RDO 88 nunca chegaram à nuvem */
const SO_AQUI = { pedidos: [pedido(1), pedido(99)], rdos: [rdo(5), rdo(88)], historico: { [new Date().toISOString().slice(0, 10)]: { 10: 'Presente' } } };
const sessaoAberta = () => localStorage.getItem('_kmzero_sessao') === '1' && !!local('usuarioLogado');

test('sem sinal e sem o perfil no cache, o app NÃO corta o acesso nem limpa o aparelho', async () => {
  await preparar({ [`${E}/pedidos/1`]: pedido(1), [`${E}/rdos/5`]: rdo(5) }, SO_AQUI);
  await ate(() => local('trabalhadores')?.length === 1, 'cadastros chegaram');
  // o cache do Firestore se perde (memória cheia, iPhone) e o sinal cai: o SDK responde "não existe" do cache
  await act(async () => { nuvem.cache.clear(); rede(false); });
  await espera(80);
  assert.ok(sessaoAberta(), 'a pessoa continua dentro do app');
  assert.deepEqual([ids(local('pedidos')), ids(local('rdos'))], [[1, 99], [5, 88]]);
  assert.equal(local('trabalhadores').length, 1);
  assert.equal(localStorage.getItem('_kmzero_revogacao_pendente'), null, 'nenhuma limpeza marcada para depois');
  // o sinal volta e tudo segue
  await act(async () => rede(true));
  await espera(60);
  assert.ok(sessaoAberta());
  assert.deepEqual([ids(local('pedidos')), ids(local('rdos'))], [[1, 99], [5, 88]]);
});

test('cache do Firestore perdido e sinal que cai na abertura: a cópia velha daqui não passa por cima da nova da nuvem', async () => {
  await preparar({ [`${E}/trabalhadores/10`]: { ...ANA, diaria: '180' }, [`${E}/config/empresa`]: { id: 'empresa', razaoSocial: 'Teste', cafe: '7' } });
  await ate(() => local('trabalhadores')?.[0]?.diaria === '180' && local('empresa')?.cafe === '7', 'cadastros chegaram');
  await fecharApp();
  // com este aparelho fechado o escritório muda a diária e o preço; aqui só o acesso foi conferido antes de o sinal cair
  nuvem.servidor.set(`${E}/trabalhadores/10`, { ...ANA, diaria: '200' });
  nuvem.servidor.set(`${E}/config/empresa`, { id: 'empresa', razaoSocial: 'Teste', cafe: '9' });
  nuvem.cache = new Map([...nuvem.servidor].filter(([c]) => c === 'usuarios/uDona' || c === E));
  nuvem.online = false;
  localStorage.setItem('emp1_diario', JSON.stringify([{ id: 50, obraId: 1, texto: 'feito sem sinal', ts: 1 }]));
  await abrirApp();
  assert.deepEqual(nuvem.fila.flatMap(f => f.ops.map(o => o.caminho)), [`${E}/diario/50`], 'só espera para subir o que a nuvem nunca teve');
  await act(async () => rede(true));
  await ate(() => local('trabalhadores')?.[0]?.diaria === '200' && local('empresa')?.cafe === '9', 'o aparelho pega o que é novo');
  await espera(60);
  assert.deepEqual([nuvem.servidor.get(`${E}/trabalhadores/10`).diaria, nuvem.servidor.get(`${E}/config/empresa`).cafe, colecao('diario')], ['200', '9', ['50']]);
});

test('aparelho só com cache em memória: o que foi EDITADO sem sinal sobe mesmo se o sinal cair de novo na abertura', async () => {
  await preparar({ [`${E}/config/empresa`]: { id: 'empresa', razaoSocial: 'Teste', cafe: '7' } });
  await ate(() => local('trabalhadores')?.length === 1 && local('empresa')?.cafe === '7', 'cadastros chegaram');
  await act(async () => rede(false));
  await clicar(/^Empresa$/);
  await escrever([...document.querySelectorAll('input')].find(i => i.value === 'Teste'), 'Teste Ltda');
  await clicar(/SALVAR|Salvar/);
  await ate(() => local('empresa')?.razaoSocial === 'Teste Ltda', 'edição guardada no aparelho');
  await fecharApp();
  // sem IndexedDB a fila e o cache somem com a página; enquanto isso o escritório muda a diária
  Object.assign(nuvem, { fila: [], pendente: new Map() });
  nuvem.servidor.set(`${E}/trabalhadores/10`, { ...ANA, diaria: '200' });
  nuvem.cache = new Map([...nuvem.servidor].filter(([c]) => c === 'usuarios/uDona' || c === E));
  await abrirApp();
  assert.deepEqual(nuvem.fila.flatMap(f => f.ops.map(o => o.caminho)), [`${E}/config/empresa`], 'só espera para subir o que foi mudado aqui');
  await act(async () => rede(true));
  await ate(() => local('trabalhadores')?.[0]?.diaria === '200', 'a mudança do escritório chegou');
  await espera(60);
  assert.deepEqual([nuvem.servidor.get(`${E}/config/empresa`).razaoSocial, local('empresa').razaoSocial, nuvem.servidor.get(`${E}/trabalhadores/10`).diaria], ['Teste Ltda', 'Teste Ltda', '200']);
  assert.deepEqual(local('_syncIds_pendentes_config'), [], 'confirmado: não espera mais');
});

// Edita a empresa sem sinal e fecha o app: a mudança fica na fila do Firestore e anotada como não confirmada
async function editarEmpresaSemSinal() {
  await preparar({ [`${E}/config/empresa`]: { id: 'empresa', razaoSocial: 'Teste', cafe: '7' } });
  await ate(() => local('trabalhadores')?.length === 1 && local('empresa')?.cafe === '7', 'cadastros chegaram');
  await act(async () => rede(false));
  await clicar(/^Empresa$/);
  await escrever([...document.querySelectorAll('input')].find(i => i.value === 'Teste'), 'Teste Ltda');
  await clicar(/SALVAR|Salvar/);
  await ate(() => local('empresa')?.razaoSocial === 'Teste Ltda', 'edição guardada no aparelho');
  await fecharApp();
  nuvem.fila.forEach(f => { f.resolve = f.reject = () => {}; }); // a fila fica no aparelho, mas quem esperava a resposta fechou junto com o app
}
async function abrirSemSinalESemCache() {
  await fecharApp();
  rede(false);
  Object.assign(nuvem, { fila: [], pendente: new Map(), cache: new Map([...nuvem.servidor].filter(([c]) => c === 'usuarios/uDona' || c === E)) });
  await abrirApp();
}

test('editado sem sinal continua esperando depois de uma abertura sem sinal com o cache bom: sobe mesmo se o cache se perder depois', async () => {
  await editarEmpresaSemSinal();
  await abrirApp();
  assert.deepEqual(local('_syncIds_pendentes_config'), ['empresa'], 'o servidor ainda não confirmou');
  await abrirSemSinalESemCache();
  await act(async () => rede(true));
  await espera(100);
  assert.deepEqual([nuvem.servidor.get(`${E}/config/empresa`).razaoSocial, local('empresa').razaoSocial], ['Teste Ltda', 'Teste Ltda']);
});

test('editado sem sinal que a fila já entregou não espera mais: não sobe de novo por cima do que o escritório mudou depois', async () => {
  await editarEmpresaSemSinal();
  await abrirApp();
  await act(async () => rede(true)); // a fila da abertura anterior sobe com o app aberto; nenhum dado muda na tela
  await espera(60);
  assert.equal(nuvem.servidor.get(`${E}/config/empresa`).razaoSocial, 'Teste Ltda');
  assert.deepEqual(local('_syncIds_pendentes_config'), [], 'confirmado: não espera mais');
  await fecharApp();
  nuvem.servidor.set(`${E}/config/empresa`, { ...nuvem.servidor.get(`${E}/config/empresa`), razaoSocial: 'Mudada no escritório' });
  await abrirSemSinalESemCache();
  await act(async () => rede(true));
  await espera(100);
  assert.deepEqual([nuvem.servidor.get(`${E}/config/empresa`).razaoSocial, local('empresa').razaoSocial], ['Mudada no escritório', 'Mudada no escritório']);
});

test('registro que a nuvem recusa, num aparelho que abriu com envio esperando: sai da lista e não é reenviado sem parar', async () => {
  await preparar();
  await ate(() => local('trabalhadores')?.length === 1, 'cadastros chegaram');
  await fecharApp();
  localStorage.setItem('emp1_movimentacoes', JSON.stringify([{ id: 50, trabId: 10, obraOrigem: 1, obraDestino: 2, status: 'Aguardando', ts: 1 }]));
  await abrirSemSinalESemCache(); // manda para a fila e anota que falta subir
  await espera(40);
  assert.deepEqual(local('_syncIds_pendentes_movimentacoes'), ['50']);
  await abrirSemSinalESemCache();
  await espera(40);
  await fecharApp();
  Object.assign(nuvem, { fila: [], pendente: new Map() });
  let recusas = 0; // enquanto isso o escritório já tinha transferido a pessoa
  nuvem.recusa = c => c.startsWith(`${E}/movimentacoes/`) && ++recusas > 0;
  rede(true);
  await abrirApp();
  for (let i = 0; i < 12; i++) await espera(15);
  assert.equal(recusas, 1, 'enviado uma vez só');
  assert.deepEqual([local('movimentacoes'), local('_syncIds_pendentes_movimentacoes')], [[], []]);
});

test('despesa com foto salva bem quando chega novidade da nuvem: a foto, que só existe neste aparelho, não se perde', async () => {
  const foto = 'data:image/png;base64,AAAA', despesa = (id, valor, mais = {}) => ({ id, obraId: 1, valor, categoria: 'Outros', data: '10/12/2026', ...mais });
  await preparar({ [`${E}/despesasAvulsas/2`]: despesa(2, 70) });
  await ate(() => local('despesasAvulsas')?.length === 1, 'despesa da nuvem chegou');
  await fecharApp();
  localStorage.setItem('emp1_despesasAvulsas', JSON.stringify([despesa(20, 33, { comprovante: foto }), despesa(2, 70)]));
  // o Firestore leva um instante para pôr a gravação na fila dele, e nesse meio chega a mudança de outro aparelho
  const lote = sdk.writeBatch; let soltar; const aCaminho = new Promise(r => { soltar = r; });
  sdk.writeBatch = (...x) => { const b = lote(...x); return { ...b, commit: async () => { await aCaminho; return b.commit(); } }; };
  try {
    await abrirApp();
    await espera(40);
    assert.deepEqual(colecao('despesasAvulsas'), ['2'], 'a nova ainda está a caminho');
    await act(async () => outroAparelho.gravar(`${E}/despesasAvulsas/2`, despesa(2, 71)));
    await espera(40);
    soltar();
    await ate(() => colecao('despesasAvulsas').length === 2 && local('despesasAvulsas')?.length === 2, 'as duas nos dois lados');
    await espera(40);
  } finally { sdk.writeBatch = lote; }
  assert.deepEqual(local('despesasAvulsas').map(d => [d.id, d.valor, !!d.comprovante]).sort((x, y) => x[0] - y[0]), [[2, 71, false], [20, 33, true]]);
});

test('aparelho novo e sinal que cai na primeira abertura: o cadastro não sobe no lugar da Empresa inteira', async () => {
  await preparar({ [`${E}/config/empresa`]: { id: 'empresa', razaoSocial: 'Teste', cnpj: '11', cafe: '9' } });
  await ate(() => local('empresa')?.cafe === '9', 'empresa chegou');
  await fecharApp();
  ['empresa', '_syncIds_config', '_syncIds_pendentes_config'].forEach(k => localStorage.removeItem('emp1_' + k));
  await abrirSemSinalESemCache();
  await espera(80);
  await act(async () => rede(true));
  await espera(80);
  assert.deepEqual(nuvem.servidor.get(`${E}/config/empresa`), { id: 'empresa', razaoSocial: 'Teste', cnpj: '11', cafe: '9' });
  assert.equal(local('empresa')?.cafe, '9');
});

test('empresa sem razão social na nuvem continua recebendo a do cadastro, sem perder o resto', async () => {
  const ler = sdk.getDocsFromServer; // na internet de verdade a escuta, que começou antes, responde primeiro
  sdk.getDocsFromServer = async (...x) => { await new Promise(r => setTimeout(r, 40)); return ler(...x); };
  try {
    await preparar({ [`${E}/config/empresa`]: { id: 'empresa', cnpj: '11', cafe: '9' } });
    await ate(() => nuvem.servidor.get(`${E}/config/empresa`).razaoSocial === 'Teste', 'razão social completada');
  } finally { sdk.getDocsFromServer = ler; }
  assert.deepEqual([nuvem.servidor.get(`${E}/config/empresa`).cnpj, local('empresa').cafe], ['11', '9']);
});

test('aparelho novo: o CNPJ que o gestor apagou da Empresa não volta do cadastro antigo', async () => {
  const ler = sdk.getDocsFromServer, ouvir = sdk.onSnapshot; // no SDK de verdade a leitura e a escuta são a mesma consulta: respondem juntas, a escuta primeiro
  let chegou; const lista = new Promise(r => { chegou = r; });
  sdk.onSnapshot = (alvo, o, cb, ...x) => typeof o === 'function' || !alvo.caminho.endsWith('/config') ? ouvir(alvo, o, cb, ...x) : ouvir(alvo, o, s => { cb(s); chegou(); }, ...x);
  sdk.getDocsFromServer = async alvo => { if (alvo.caminho.endsWith('/config')) await lista; return ler(alvo); };
  const naNuvem = { id: 'empresa', razaoSocial: 'Teste', cnpj: '', cafe: '9' };
  try {
    await preparar({ [E]: { gestorUid: 'uDona', razaoSocial: 'Teste', cnpj: '99' }, [`${E}/config/empresa`]: naNuvem });
    await ate(() => local('empresa')?.cafe === '9', 'empresa chegou');
    await espera(80);
  } finally { Object.assign(sdk, { getDocsFromServer: ler, onSnapshot: ouvir }); }
  assert.deepEqual([nuvem.servidor.get(`${E}/config/empresa`), local('empresa').cnpj], [naNuvem, '']);
});

test('ganhou acesso à ficha inteira com o sinal caindo: a ficha reduzida do aparelho não apaga a diária nem o PIX da nuvem', async () => {
  await preparar({ [`${E}/trabalhadores/10`]: { ...ANA, diaria: '150', pix: 'p' } });
  await ate(() => local('trabalhadores')?.[0]?.pix === 'p', 'ficha chegou');
  await fecharApp();
  // o aparelho ficou como na época em que só lia a versão reduzida
  localStorage.setItem('emp1_trabalhadores', JSON.stringify([{ id: 10, nome: 'Ana', cargo: 'Pedreiro', obraId: 1 }]));
  localStorage.removeItem('emp1__syncIds_trabalhadores');
  localStorage.setItem('emp1__syncIds_trabalhadoresCampo', '["10"]');
  await abrirSemSinalESemCache();
  await espera(80);
  await act(async () => rede(true));
  await ate(() => local('trabalhadores')?.[0]?.diaria === '150', 'a ficha inteira chegou ao aparelho');
  await espera(80);
  const { diaria, pix } = nuvem.servidor.get(`${E}/trabalhadores/10`);
  assert.deepEqual([diaria, pix, local('trabalhadores')[0].pix], ['150', 'p', 'p']);
});

test('registro novo, feito sem sinal: se o app fecha entre a resposta do servidor e a confirmação do envio, ele fica no aparelho e sobe depois', async () => {
  const semMemoria = online => { nuvem.fila = []; nuvem.pendente = new Map(); nuvem.cache = new Map([...nuvem.servidor].filter(([c]) => c === 'usuarios/uDona' || c === E)); rede(online); };
  await preparar();
  localStorage.setItem('emp1_diario', JSON.stringify([{ id: 50, obraId: 1, texto: 'feito sem sinal', ts: 1 }]));
  for (let i = 0; i < 2; i++) { await fecharApp(); semMemoria(false); await abrirApp(); } // na segunda abertura sem sinal ele já é pendente
  assert.deepEqual(local('_syncIds_pendentes_diario'), ['50']);
  await act(async () => { nuvem.online = true; outroAparelho.gravar('outra/coisa', { a: 1 }); }); // o sinal volta: a leitura é respondida, o envio ainda não
  await espera(40);
  await fecharApp(); semMemoria(true);
  await abrirApp();
  await espera(100);
  assert.deepEqual([ids(local('diario')), colecao('diario')], [[50], ['50']]);
});

// ── 9: restaurar backup ─────────────────────────────────────
async function restaurar(dados, naTela = false) {
  if (!naTela) await clicar(/^Exportar dados$/);
  await clicar(/Ou colar texto JSON/);
  await escrever(document.querySelector('textarea'), JSON.stringify(dados));
  const b = [...document.querySelectorAll('button')].filter(x => /importar|restaurar|mesclar/i.test(x.textContent)).pop();
  assert.ok(b, 'botão de restaurar o texto colado');
  await act(async () => b.click());
}
const noServidor = caminho => nuvem.servidor.get(E + '/' + caminho);
const BACKUP = {
  obras: [OBRA], trabalhadores: [ANA], pedidos: [pedido(1, { status: 'Aprovado' }), pedido(2)], rdosEmitidos: [rdo(5, { clima: 'Sol' }), rdo(6)],
  historico: { '2026-12-10': { 10: 'Falta' } }, fotosObras: [{ id: 'f1', obraId: 1, data: '10/12/2026', foto: 'data:image/jpeg;base64,AA==' }],
};

/* O que mudou na empresa DEPOIS do backup */
const ANA_HOJE = { ...ANA, diaria: '180', pix: 'novo' };
const MUDOU_DEPOIS = {
  [`${E}/pedidos/1`]: pedido(1, { status: 'Aprovado', valorTotal: 4350, prazoEntrega: '2026-12-28' }), [`${E}/rdos/5`]: rdo(5, { clima: 'Chuva', atualizadoEm: 5000 }),
  [`${E}/trabalhadores/10`]: ANA_HOJE, [`${E}/presencas/2026-12-10_10`]: { data: '2026-12-10', trabId: 10, obraId: 1, status: 'Presente', editadoPorGestor: true },
  [`${E}/adiantamentos/70`]: { id: 70, trabId: 10, valor: 200, data: '01/12/2026', descontadoEm: '15/12/2026', folhaId: 9 }, [`${E}/config/empresa`]: { id: 'empresa', razaoSocial: 'Teste', cafe: '9' },
};
const BACKUP_VELHO = { ...BACKUP, trabalhadores: [ANA, { id: 11, nome: 'Beto', obraId: 1, diaria: '90' }], pedidos: [pedido(1), pedido(2)],
  historico: { '2026-12-10': { 10: 'Falta', 11: 'Presente' } }, adiantamentos: [{ id: 70, trabId: 10, valor: 200, data: '01/12/2026' }], empresa: { razaoSocial: 'Teste', cafe: '7', almoco: '20' } };

test('9: restaurar backup traz o que falta e NÃO desfaz o que mudou depois dele', async () => {
  await preparar(MUDOU_DEPOIS);
  await ate(() => local('rdos')?.length === 1 && local('adiantamentos')?.length === 1, 'tudo chegou');
  const antes = Object.fromEntries(Object.keys(MUDOU_DEPOIS).map(c => [c, JSON.stringify(nuvem.servidor.get(c))]));
  await restaurar(BACKUP_VELHO);
  await ate(() => /Backup mesclado com sucesso/.test(document.body.textContent), 'mensagem de sucesso');
  await espera(60);
  assert.deepEqual([colecao('pedidos'), colecao('rdos'), colecao('trabalhadores'), colecao('presencas')], [['1', '2'], ['5', '6'], ['10', '11'], ['2026-12-10_10', '2026-12-10_11']]);
  assert.deepEqual(fotosEnviadas, ['f1']);
  for (const c of Object.keys(MUDOU_DEPOIS).filter(c => !c.endsWith('config/empresa'))) assert.equal(JSON.stringify(nuvem.servidor.get(c)), antes[c], c);
  const { cafe, almoco } = nuvem.servidor.get(`${E}/config/empresa`);
  assert.deepEqual([cafe, almoco], ['9', '20'], 'o preço de hoje fica; o que estava em branco é preenchido');
  assert.deepEqual([local('pedidos').find(p => p.id === 1).status, local('rdos').find(r => r.id === 5).clima, local('historico')['2026-12-10']], ['Aprovado', 'Chuva', { 10: 'Presente', 11: 'Presente' }]);
  assert.match(perguntas.at(-1), /6 registros que faltam aqui vão entrar/);
  assert.match(perguntas.at(-1), /6 registros mudaram depois do backup e ficam como estão hoje/);
});

test('9: trocar o que já existe pelo do arquivo é escolha de quem restaura, e aí vale para a empresa inteira', async () => {
  await preparar({ ...MUDOU_DEPOIS, [`${E}/rdos/5`]: rdo(5, { clima: 'Chuva', atualizadoEm: 9e15 }) }); // versão "do futuro" (relógio adiantado de outro aparelho)
  await ate(() => local('rdos')?.length === 1 && local('adiantamentos')?.length === 1, 'tudo chegou');
  await clicar(/^Exportar dados$/);
  await act(async () => document.querySelector('input[type=checkbox]').click());
  await restaurar(BACKUP_VELHO, true);
  await ate(() => /Backup mesclado com sucesso/.test(document.body.textContent), 'mensagem de sucesso');
  await espera(60);
  assert.match(perguntas.at(-1), /6 registros atuais VOLTAM a ser como no arquivo/);
  assert.equal(nuvem.servidor.get(`${E}/pedidos/1`).status, 'Aguardando');
  const subiu = nuvem.servidor.get(`${E}/rdos/5`);
  assert.equal(subiu.clima, 'Sol');
  assert.ok(subiu.atualizadoEm > 9e15, 'versão maior que a dos outros aparelhos, que então trocam a cópia deles');
  assert.equal(local('rdos').find(r => r.id === 5).clima, 'Sol', 'o eco da nuvem não desfaz');
  assert.deepEqual([noServidor('trabalhadores/10').diaria, noServidor('presencas/2026-12-10_10').status, noServidor('config/empresa').cafe], ['100', 'Falta', '7']);
});

test('9: sem internet a restauração para antes de mudar qualquer coisa', async () => {
  await preparar(MUDOU_DEPOIS);
  await ate(() => local('rdos')?.length === 1, 'tudo chegou');
  const daEmpresa = () => JSON.stringify(Object.entries(localStorage).filter(([k]) => /^emp1_[a-z]/.test(k)).sort());
  const antes = daEmpresa();
  await act(async () => rede(false));
  await restaurar(BACKUP_VELHO);
  await ate(() => /Tente de novo com internet/.test(document.body.textContent), 'aviso');
  assert.equal(perguntas.length, 0);
  assert.equal(daEmpresa(), antes);
  assert.equal(nuvem.fila.length, 0);
});

test('9: foto de ficha e comprovante, que só vivem no aparelho, voltam do arquivo sem mexer no resto da ficha', async () => {
  const FOTO = 'data:image/jpeg;base64,AA==';
  await preparar({ [`${E}/trabalhadores/10`]: ANA_HOJE });
  await ate(() => local('trabalhadores')?.[0]?.diaria === '180', 'ficha chegou');
  await restaurar({ obras: [OBRA], trabalhadores: [{ ...ANA, foto: FOTO }] });
  await ate(() => local('trabalhadores')?.[0]?.foto === FOTO, 'foto de volta');
  assert.match(perguntas.at(-1), /1 foto de ficha ou comprovante volta para este aparelho/);
  await espera(60);
  assert.deepEqual([local('trabalhadores')[0].diaria, noServidor('trabalhadores/10')], ['180', ANA_HOJE]);
});

test('9: se a nuvem recusar, a tela diz quantos registros ficaram só neste aparelho', async () => {
  await preparar();
  nuvem.recusa = caminho => caminho.startsWith(`${E}/rdos/`);
  await restaurar(BACKUP);
  await ate(() => /não aceitou 2 registro/.test(document.body.textContent), 'aviso com a quantidade');
  assert.ok(!/Backup mesclado com sucesso/.test(document.body.textContent));
  assert.deepEqual(ids(local('rdos')), [5, 6], 'e eles continuam aqui');
});

// ── 21: transferência "apenas hoje" ─────────────────────────
const diaLocal = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const OBRA_B = { id: 2, nome: 'Obra B', local: 'Y', status: 'Ativa' };

test('21: aprovar transferência de um dia muda a obra na nuvem e leva junto o ponto de hoje', async () => {
  const hoje = diaLocal();
  await preparar({
    [E + '/obras/2']: OBRA_B, [E + '/presencas/' + hoje + '_10']: { data: hoje, trabId: 10, obraId: 1, status: 'Meia' },
    [E + '/movimentacoes/7']: { id: 7, numero: 1, trabId: 10, trabNome: 'Ana', obraOrigem: 1, obraDestino: 2, tipo: 'hoje', motivo: 'Reforço', status: 'Aguardando', data: '21/12/2026', ts: 1 },
  });
  await ate(() => local('historico')?.[hoje] && local('movimentacoes')?.length === 1, 'tudo chegou');
  await clicar(/^Movimentações/);
  await clicar(/^✓ APROVAR$/);
  await ate(() => noServidor('trabalhadoresCampo/10')?.obraId === 2, 'quem está na obra de destino já vê a pessoa');
  assert.deepEqual(noServidor('trabalhadores/10').obraTemporaria, { origem: 1, destino: 2, dia: hoje });
  await ate(() => noServidor('presencas/' + hoje + '_10').obraId === 2, 'ponto na obra de destino');
  const ponto = noServidor('presencas/' + hoje + '_10');
  assert.equal(ponto.status, 'Meia');
  assert.equal(ponto.editadoPorGestor, undefined, 'a marca travaria o ponto para o encarregado de destino');
  assert.equal(noServidor('movimentacoes/7').status, 'Aprovado');
  await espera(60);
  assert.equal(noServidor('trabalhadores/10').obraId, 2, 'no mesmo dia não volta');
});

test('21: transferir de vez leva o ponto de hoje para a obra nova sem destravar o que o escritório já corrigiu', async () => {
  const PONTO = `presencas/${diaLocal()}_10`, corrigido = { data: diaLocal(), trabId: 10, obraId: 1, status: 'Presente', criadoEm: 5, editadoPorGestor: true };
  await preparar({ [E + '/obras/2']: OBRA_B, [`${E}/${PONTO}`]: corrigido,
    [E + '/movimentacoes/8']: { id: 8, numero: 2, trabId: 10, trabNome: 'Ana', obraOrigem: 1, obraDestino: 2, tipo: 'permanente', motivo: 'Obra nova', status: 'Aguardando', data: '21/12/2026', ts: 1 } });
  await ate(() => local('historico')?.[diaLocal()] && local('movimentacoes')?.length === 1, 'tudo chegou');
  await clicar(/^Movimentações/);
  await clicar(/^✓ APROVAR$/);
  await ate(() => noServidor(PONTO).obraId === 2, 'ponto na obra nova');
  assert.deepEqual(noServidor(PONTO), { ...corrigido, obraId: 2 });
  assert.equal(noServidor('trabalhadores/10').obraTemporaria, undefined);
});

test('a foto da ficha guardada no corte de acesso volta quando o escritório entra de novo, e não sobe para a nuvem', async () => {
  const FOTO = 'data:image/jpeg;base64,AA==';
  await preparar({}, { _fotosFicha: [{ id: 10, foto: FOTO, docCpf: FOTO }] });
  await ate(() => local('trabalhadores')?.[0]?.foto === FOTO && local('_fotosFicha') === null, 'foto de volta na ficha');
  assert.deepEqual(local('trabalhadores')[0], { ...ANA, foto: FOTO, docCpf: FOTO });
  await espera(60);
  assert.deepEqual(noServidor('trabalhadores/10'), ANA);
});

test('21: no dia seguinte o app do escritório devolve a pessoa à obra de casa, na nuvem também', async () => {
  await preparar({ [E + '/obras/2']: OBRA_B, [E + '/trabalhadores/10']: { ...ANA, obraId: 2, obraTemporaria: { origem: 1, destino: 2, dia: diaLocal(-1) } } });
  await ate(() => noServidor('trabalhadores/10').obraId === 1, 'voltou');
  assert.equal(noServidor('trabalhadores/10').obraTemporaria, undefined);
  assert.equal(noServidor('trabalhadoresCampo/10').obraId, 1);
  assert.equal(noServidor('trabalhadores/10').diaria, '100', 'o resto da ficha não muda');
});

test('21: aparelho com a ficha atrasada devolve só a obra: diária nova e ciclo já pago ficam', async () => {
  const emprestada = { ...ANA, obraId: 2, obraTemporaria: { origem: 1, destino: 2, dia: diaLocal(-1) } };
  const daNuvem = { ...emprestada, diaria: '170', cicloPago: '2026-12-22' };
  await preparar({ [E + '/obras/2']: OBRA_B, [E + '/trabalhadores/10']: daNuvem },
    { trabalhadores: [{ ...emprestada, diaria: '150', cicloPago: '2026-12-15' }] });
  await ate(() => noServidor('trabalhadores/10').obraId === 1, 'voltou');
  await espera(60);
  const { obraTemporaria, ...resto } = daNuvem;
  assert.deepEqual(noServidor('trabalhadores/10'), { ...resto, obraId: 1 });
});

test('21: sem internet não mexe na ficha; quando o sinal volta, devolve', async () => {
  await preparar({ [E + '/obras/2']: OBRA_B });
  rede(false);
  await act(async () => outroAparelho.gravar(E + '/trabalhadores/10', { ...ANA, obraId: 2, obraTemporaria: { origem: 1, destino: 2, dia: diaLocal(-1) } }));
  await espera(40);
  assert.equal(noServidor('trabalhadores/10').obraId, 2);
  await act(async () => { rede(true); window.dispatchEvent(new w.Event('online')); });
  await ate(() => noServidor('trabalhadores/10').obraId === 1, 'voltou com o sinal');
});

test('foto tirada sem sinal sobe sozinha quando a internet volta, uma vez só', async () => {
  const foto = { id: 777, obraId: 1, obraNome: 'Obra A', foto: 'data:image/jpeg;base64,/9j/', data: '10/12/2026', hora: '10:00', autor: 'Dona', numero: 1 };
  const jaNaNuvem = { id: 778, obraId: 1, fotoPath: 'empresas/emp1/fotosObras/778.jpg', data: '10/12/2026' };
  await preparar({ [`${E}/fotosObras/778`]: jaNaNuvem }, { fotosObras: [foto, { ...jaNaNuvem, foto: 'data:image/jpeg;base64,/9j/' }] });
  assert.deepEqual(fotosEnviadas, []);
  await act(async () => window.dispatchEvent(new w.Event('online')));
  await ate(() => local('fotosObras').find(f => f.id === 777)?.fotoPath, 'foto confirmada');
  await act(async () => window.dispatchEvent(new w.Event('online')));
  await espera(40);
  assert.deepEqual(fotosEnviadas.map(Number), [777]);
});

test('ponto que a nuvem recusou não some calado: o encarregado é avisado, com o nome da pessoa', async () => {
  const enc = { nome: 'Enc', email: 'enc@exemplo.invalid', perfil: 'encarregado', obraId: 1, ativo: true, empresaId: 'emp1' };
  const campo = (id, nome) => ({ id, nome, cargo: 'Pedreiro', obraId: 1, ativo: true });
  ouvintes = 5;
  await preparar({ 'usuarios/uDona': enc, [E]: { gestorUid: 'uOutro', razaoSocial: 'Teste' }, [E + '/obrasCampo/1']: OBRA, [E + '/trabalhadoresCampo/10']: campo(10, 'Ana'), [E + '/trabalhadoresCampo/11']: campo(11, 'Beto') },
    { usuarioLogado: { ...enc, id: 'uDona', firebaseUid: 'uDona' } });
  ouvintes = 10;
  nuvem.recusa = caminho => caminho.endsWith('_11'); // Beto foi transferido; o celular ainda não sabe
  await ate(() => /Registrar/.test(document.body.textContent) && local('trabalhadores')?.length === 2, 'equipe chegou');
  await act(async () => [...document.querySelectorAll('div,button')].filter(e => /Registrar\s*Presença/.test(e.textContent)).pop().click());
  await clicar(/CONFIRMAR PRESENÇA/);
  await ate(() => avisos.some(a => /não aceitou o ponto de/.test(a)), 'aviso');
  assert.match(avisos.at(-1), /ponto de: Beto\./);
  assert.deepEqual(colecao('presencas'), [`${diaLocal()}_10`]);
});

test('22: situação do equipamento marcada no fechamento sobe para a nuvem mudando só o status', async () => {
  const eq = { id: 5, nome: 'Betoneira', codigo: 'B1', obraId: 1, status: 'Disponível' };
  const enc = { nome: 'Enc', email: 'enc@exemplo.invalid', perfil: 'encarregado', obraId: 1, ativo: true, empresaId: 'emp1' };
  ouvintes = 5;
  await preparar({ 'usuarios/uDona': enc, [E]: { gestorUid: 'uOutro', razaoSocial: 'Teste' }, [E + '/equips/5']: eq, [E + '/obrasCampo/1']: OBRA, [E + '/trabalhadoresCampo/10']: { id: 10, nome: 'Ana', cargo: 'Pedreiro', obraId: 1, ativo: true } },
    { usuarioLogado: { ...enc, id: 'uDona', firebaseUid: 'uDona' } });
  ouvintes = 10;
  await ate(() => local('equips')?.length === 1 && /Registrar/.test(document.body.textContent), 'equipamento chegou');
  await act(async () => [...document.querySelectorAll('div,button')].filter(e => /Registrar\s*Presença/.test(e.textContent)).pop().click());
  await clicar(/CONFIRMAR PRESENÇA/);
  await clicar(/^AVANÇAR$/);
  await clicar(/^Disponível$/);
  await clicar(/^FINALIZAR DIA$/);
  assert.equal(noServidor('equips/5').status, 'Disponível', 'só grava ao confirmar o fechamento');
  await escrever(document.querySelector('#relato-dia'), 'Assentamos piso no bloco B durante o dia todo.');
  await clicar(/^FINALIZAR DIA$/);
  await clicar(/^CONFIRMAR$/);
  await ate(() => noServidor('equips/5').status === 'Em Uso', 'status na nuvem');
  assert.deepEqual(noServidor('equips/5'), { ...eq, status: 'Em Uso' });
});

// Por último: o corte suspende a gravação local até a página recarregar, e aqui os testes dividem a mesma página
test('desativado de verdade: sai na hora, o cadastro some do aparelho e o que não subiu fica guardado', async () => {
  await preparar({ [`${E}/pedidos/1`]: pedido(1), [`${E}/rdos/5`]: rdo(5), [`${E}/adiantamentos/4`]: { id: 4, trabId: 10, valor: 50, data: '10/12/2026' } }, SO_AQUI);
  await ate(() => local('adiantamentos')?.length === 1 && local('_syncIds_pedidos')?.length === 1 && local('_syncIds_rdos')?.length === 1, 'tudo chegou e foi confirmado');
  await act(async () => outroAparelho.gravar('usuarios/uDona', { ...DONO, ativo: false }));
  await ate(() => localStorage.getItem('_kmzero_sessao') === null, 'sessão encerrada');
  await espera(60);
  assert.deepEqual([ids(local('pedidos')), ids(local('rdos'))], [[99], [88]], 'só o que a nuvem não tinha');
  assert.deepEqual([local('trabalhadores'), local('adiantamentos'), local('usuarioLogado'), local('obras')], [null, null, null, null]);
  assert.deepEqual(colecao('pedidos'), ['1'], 'na nuvem nada muda');
});

// Continua do anterior, numa página nova. No jsdom reload() não troca a página: ela segue viva, como nos instantes antes de o navegador trocar
test('readmitido que volta pelo redirecionamento do Google: a página que pediu recarga não grava listas vazias por cima do que ficou guardado', async () => {
  await fecharApp();
  assert.equal(localStorage.getItem('_kmzero_empresaId'), null, 'o corte tirou a empresa do aparelho');
  outroAparelho.gravar('usuarios/uDona', DONO);
  const pagina = await import(`${pathToFileURL(saida).href}?volta`);
  raiz = pagina.createRoot(document.getElementById('root'));
  await pagina.act(async () => raiz.render(pagina.createElement(pagina.App)));
  await ate(() => localStorage.getItem('_kmzero_sessao') === '1', 'login concluído, recarga pedida');
  await espera(60);
  assert.deepEqual([ids(local('pedidos')), ids(local('rdos'))], [[99], [88]], 'o que só existe aqui continua');
});

// Cada um numa página nova: o corte de cima suspendeu a gravação naquela
async function abrirEmPaginaNova(nome, perfil, { online = true } = {}) {
  await fecharApp();
  localStorage.clear();
  const noAparelho = { usuarioLogado: { ...DONO, id: 'uDona', firebaseUid: 'uDona' }, trabalhadores: [{ ...ANA, cpf: '000', pix: 'chave' }], adiantamentos: [{ id: 4, trabId: 10, valor: 50, data: '10/12/2026' }],
    pedidos: SO_AQUI.pedidos, _syncIds_pedidos: ['1'], _syncIds_pendentes_trabalhadores: ['10'] };
  localStorage.setItem('_kmzero_empresaId', 'emp1');
  Object.entries(noAparelho).forEach(([k, v]) => localStorage.setItem(`emp1_${k}`, JSON.stringify(v)));
  Object.assign(nuvem, { servidor: new Map(), cache: new Map(), pendente: new Map(), fila: [] });
  Object.entries({ 'usuarios/uDona': perfil, [E]: { gestorUid: 'uOutro', razaoSocial: 'Teste' }, [`${E}/obrasCampo/1`]: OBRA, [`${E}/trabalhadoresCampo/10`]: { id: 10, nome: 'Ana', cargo: 'Pedreiro', obraId: 1 } })
    .forEach(([c, d]) => { nuvem.servidor.set(c, d); if (!online) nuvem.cache.set(c, d); });
  rede(online);
  const pagina = await import(`${pathToFileURL(saida).href}?${nome}`);
  raiz = pagina.createRoot(document.getElementById('root'));
  await pagina.act(async () => raiz.render(pagina.createElement(pagina.App)));
  await espera(150);
}

test('desativado com o app fechado: ao abrir, o cadastro sai do aparelho e o que não subiu fica; sem resposta do servidor nada é apagado', async () => {
  await abrirEmPaginaNova('fechado-sem-sinal', { ...DONO, ativo: false }, { online: false });
  assert.deepEqual([local('trabalhadores')?.[0]?.pix, ids(local('pedidos'))], ['chave', [1, 99]], 'cache não é resposta do servidor');
  await abrirEmPaginaNova('fechado', { ...DONO, ativo: false });
  assert.deepEqual([local('trabalhadores'), local('adiantamentos'), local('usuarioLogado'), localStorage.getItem('_kmzero_empresaId')], [null, null, null, null], 'sem CPF, PIX nem vale, e livre para outra conta');
  assert.deepEqual(ids(local('pedidos')), [99], 'só o que a nuvem não tinha');
});

test('quem passa a ver a ficha reduzida não guarda pendência da ficha inteira: ela subiria sem diária nem PIX', async () => {
  await abrirEmPaginaNova('reduzida', { ...DONO, perfil: 'encarregado', obraId: 1 });
  await ate(() => local('_syncIds_trabalhadoresCampo')?.length === 1, 'leu a versão reduzida');
  assert.deepEqual(local('_syncIds_pendentes_trabalhadores'), []);
});
