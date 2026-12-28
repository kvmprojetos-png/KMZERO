import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import * as React from 'react';
import * as ReactDOM from 'react-dom/client';
import { criarNavegador } from './apoio/navegadorDeAbas.mjs';

/* Foto que só existe no aparelho (recibo, cupom, ficha, logotipo, fotos do RDO) com o KMZERO aberto em duas abas. Cada aba roda
   a sua cópia do store.js e do cloudSync.js, com a sua cópia do localStorage (navegadorDeAbas.mjs), e as duas ouvem a mesma nuvem
   falsa. O teste escolhe quando cada aviso chega. Nada sai desta máquina. */
const w = new JSDOM('<div id="root"></div>', { url: 'https://exemplo.invalid/app/' }).window;
const alertas = [];
Object.assign(globalThis, { window: w, document: w.document, HTMLElement: w.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true, alert: m => alertas.push(m),
  __react: { react: React.default || React, 'react-dom/client': ReactDOM.default || ReactDOM }, __abasDoTeste: {},
  MessageChannel: class { port1 = {}; port2 = { postMessage: () => setImmediate(() => this.port1.onmessage?.({})) }; } });
console.error = () => {};
const avisosDoApp = [];
console.warn = (...a) => { avisosDoApp.push(a.map(String).join(' ')); };
const { act, createElement, useState, useEffect, useLayoutEffect } = globalThis.__react.react, { createRoot } = globalThis.__react['react-dom/client'];

const pasta = await mkdtemp(join(tmpdir(), 'kmzero-abas-')), saida = join(pasta, 'x.mjs');
await build({
  stdin: { resolveDir: fileURLToPath(new URL('../src/', import.meta.url)), loader: 'js', contents: `
    export { useSyncColecao } from './lib/cloudSync.js';
    export { store, setEmpresaId, setPerfilDados, suspenderPersistencia, setModoDemo, ouvirFotosDasAbas, jsonParaNuvem, rdoParaNuvem, trocarRdoEditado } from './lib/store.js';` },
  bundle: true, format: 'esm', platform: 'node', outfile: saida, logLevel: 'error', define: { 'import.meta.env': '{}', localStorage: '__LS' },
  banner: { js: `const __ABA = globalThis.__abasDoTeste[new URL(import.meta.url).searchParams.get('aba')]; const __LS = __ABA.localStorage;` },
  plugins: [{ name: 'aba', setup(b) {
    b.onResolve({ filter: /^(firebase|react|react-dom)(\/.*)?$/ }, a => ({ path: a.path, namespace: 'falso' }));
    b.onLoad({ filter: /.*/, namespace: 'falso' }, a => ({ loader: 'js', contents: /^react/.test(a.path) ? `module.exports = globalThis.__react[${JSON.stringify(a.path)}];`
      : a.path === 'firebase/firestore' ? 'module.exports = __ABA.firestore;' : 'module.exports = { getApp: () => ({}), getStorage: () => ({}) };' }));
    b.onLoad({ filter: /src[\\/]firebase\.js$/ }, () => ({ loader: 'js', contents: 'export const usuarioAtual = () => null;' }));
  } }],
});
test.after(() => rm(pasta, { recursive: true, force: true }));

const DONO = { firebaseUid: 'uDona', perfil: 'gestor', ativo: true, empresaId: 'emp1' };
const foto = (nome, tamanho = 60) => `data:image/jpeg;base64,${nome}${'x'.repeat(tamanho)}`;
const cheio = v => JSON.stringify(v ?? null).includes('"data:');

/* A nuvem das duas abas: o que uma grava aparece para as duas (o Firestore reparte o banco local entre as abas) quando o teste
   entrega. Cada gravação vira um aviso com a nuvem daquele instante: a aba pode receber primeiro o que já ficou velho */
function criarNuvem() {
  const docs = new Map(), ouvintes = new Set(), envios = [];
  const nuvem = { docs, envios, ouvintes,
    avisar: o => o.fila.push([...docs].filter(([c]) => c.split('/')[0] === o.colecao).map(([c, d]) => [c.split('/')[1], structuredClone(d)])),
    da: aba => ({
      getFirestore: () => ({}), collection: (_, ...p) => p.join('/'), doc: (_, ...p) => p.join('/'), query: alvo => alvo, where: () => null, or: () => null, deleteField: () => null,
      onSnapshot(caminho, _opcoes, cb) { const o = { aba, colecao: caminho.split('/')[2], cb, fila: [] }; nuvem.avisar(o); ouvintes.add(o); return () => ouvintes.delete(o); },
      writeBatch() {
        const ops = [];
        return { set: (c, d) => ops.push([c, structuredClone(d)]), delete: c => ops.push([c, null]), commit: async () => {
          const minhas = ops.map(([c, d]) => [c.split('/').slice(2).join('/'), d]);
          minhas.forEach(([c, d]) => {
            d === null ? docs.delete(c) : docs.set(c, d);
            if (!/Campo\//.test(c)) envios.push({ aba: aba.nome, doc: c, dados: d });
          });
          // À própria aba o Firestore mostra sempre o que ela gravou, também no aviso que já estava a caminho
          ouvintes.forEach(o => { if (o.aba === aba) o.fila = o.fila.map(retrato => {
            const r = new Map(retrato);
            minhas.forEach(([c, d]) => { const [colecao, id] = c.split('/'); if (colecao === o.colecao) d === null ? r.delete(id) : r.set(id, structuredClone(d)); });
            return [...r];
          }); });
          ouvintes.forEach(o => { if (ops.some(([c]) => c.split('/')[2] === o.colecao)) nuvem.avisar(o); });
        } };
      },
    }),
    entregar(aba, soUm) {
      [...ouvintes].filter(o => !aba || o.aba === aba).forEach(o => o.fila.splice(0, soUm ? 1 : Infinity).forEach(retrato => {
        o.cb({ metadata: { fromCache: false, hasPendingWrites: false }, docs: retrato.map(([id, d]) => ({ id, data: () => structuredClone(d), metadata: { hasPendingWrites: false } })) });
      }));
    },
    parada: () => [...ouvintes].every(o => !o.fila.length),
  };
  return nuvem;
}

/* O pedaço do KMZeroApp que importa aqui: lê do aparelho, guarda a cada mudança, ouve as outras abas e espelha na nuvem */
function Tela({ aba, lista, sincroniza }) {
  const { store, useSyncColecao, ouvirFotosDasAbas } = aba.mod, objeto = lista === 'empresa';
  const [valor, setValor] = useState(objeto ? {} : []), [carregando, setCarregando] = useState(true);
  useEffect(() => { store.get(lista).then(v => { if (v) setValor(v); setCarregando(false); }); }, []);
  useEffect(() => { if (!carregando) store.set(lista, valor); }, [valor, carregando]);
  useEffect(() => (carregando ? undefined : ouvirFotosDasAbas({ [lista]: setValor }, aba.alvo)), [carregando]);
  // Empresa: um registro só, como empresaArr e setEmpresaArr do app
  const itens = !objeto ? valor : Object.keys(valor).length ? [{ id: 'empresa', ...valor }] : [];
  const setItens = !objeto ? setValor : f => setValor(e => {
    const arr = Object.keys(e).length ? [{ id: 'empresa', ...e }] : [], novo = f(arr);
    if (novo === arr) return e;
    const { id, ...resto } = novo.find(x => x.id === 'empresa') || {};
    return id ? resto : e;
  });
  useSyncColecao(objeto ? 'config' : lista, itens, setItens, !carregando && sincroniza);
  useLayoutEffect(() => { const f = aba.aoPintar; aba.aoPintar = null; f?.(); }); // depois de a tela mudar e antes de a lista ser guardada
  Object.assign(aba, { mudar: setValor, tela: valor });
  return null;
}

let nav = null, nuvem = null, lista = '', abertas = [], serie = 0;
async function abrir(nome, { perfil = DONO, sincroniza = lista !== 'rdos', aoLer } = {}) {
  const aba = Object.assign(nav.abrirAba(), { nome });
  if (aoLer) aba.aoPintar = () => { aba.aoPintar = () => aoLer(aba); }; // leu o aparelho e ainda não guardou nem ouve as outras
  aba.firestore = nuvem.da(aba);
  globalThis.__abasDoTeste[++serie] = aba;
  aba.mod = await import(`${pathToFileURL(saida).href}?aba=${serie}`);
  aba.mod.setEmpresaId('emp1'); aba.mod.setPerfilDados(perfil);
  aba.raiz = createRoot(document.createElement('div'));
  await act(async () => aba.raiz.render(createElement(Tela, { aba, lista, sincroniza })));
  abertas.push(aba);
  return aba;
}
async function fechar(aba) {
  await act(async () => aba.raiz.unmount());
  aba.fechar(); abertas = abertas.filter(a => a !== aba); nuvem.ouvintes.forEach(o => { if (o.aba === aba) nuvem.ouvintes.delete(o); });
}
const avisosDasAbas = () => act(async () => nav.entregar());
const avisosDaNuvem = aba => act(async () => nuvem.entregar(aba));
const umAvisoDaNuvem = aba => act(async () => nuvem.entregar(aba, true));
/* Entrega tudo até ninguém ter mais o que gravar. Se não parar, uma aba está brigando com a outra */
async function assentar() {
  for (let i = 0; i < 40; i++) {
    if (nav.parado && nuvem.parada()) return;
    await avisosDasAbas(); await avisosDaNuvem();
  }
  assert.fail('as abas não param de gravar');
}
async function comecar(nome, valor, { naNuvem = true, limite } = {}) {
  for (const a of [...abertas]) await fechar(a);
  lista = nome; nav = criarNavegador({ limite }); nuvem = criarNuvem(); alertas.length = avisosDoApp.length = 0;
  const semFoto = r => JSON.parse(JSON.stringify(r, (_, v) => (typeof v === 'string' && v.startsWith('data:') ? undefined : v)));
  nav.disco.set(`emp1_${lista}`, JSON.stringify(valor));
  if (naNuvem && lista !== 'rdos') (lista === 'empresa' ? [{ id: 'empresa', ...valor }] : valor).forEach(r => nuvem.docs.set(`${lista === 'empresa' ? 'config' : lista}/${r.id}`, semFoto(r)));
  const frente = await abrir('frente'), tras = await abrir('tras');
  await assentar();
  nuvem.envios.length = 0;
  return { frente, tras };
}
const noDisco = () => JSON.parse(nav.disco.get(`emp1_${lista}`));
const tiradas = () => Object.entries(JSON.parse(nav.disco.get('emp1__fotosTiradas') || '{}')).filter(([, hora]) => hora > 0).map(([marca]) => marca);
const registro = (v, id) => (Array.isArray(v) ? v.find(r => r.id === id) : v);
/* junto(): o que mais acontece no mesmo instante, antes de a tela guardar. depois: a pessoa age antes disso, e não em seguida */
const age = (aba, f, junto, depois) => act(async () => { if (!depois) junto?.(); aba.mudar(f); if (depois) junto?.(); });
const muda = (aba, id, mais, ...junto) => age(aba, v => (lista === 'empresa' ? { ...v, ...mais } : v.map(r => (r.id === id ? { ...r, ...mais } : r))), ...junto);
const cria = (aba, r, ...junto) => age(aba, l => [...l, r], ...junto);
const apaga = (aba, id, ...junto) => age(aba, l => l.filter(r => r.id !== id), ...junto);
/* A de trás guarda a lista inteira dela, por qualquer motivo que não tem a ver com a foto */
const guardaDeNovo = aba => act(async () => aba.mudar(v => (Array.isArray(v) ? [...v] : { ...v })));
async function reabrir() { for (const a of [...abertas]) await fechar(a); nav.entregar(); const a = await abrir('reaberta'); await assentar(); return a; }

const gasto = (id, mais = {}) => ({ id, valor: id * 10, descricao: `gasto ${id}`, foto: '', ...mais });
const CASOS = [
  ['despesasAvulsas', 'foto', [gasto(1), gasto(2)]],
  ['trabalhadores', 'foto', [{ id: 1, nome: 'Ana', diaria: '100', foto: null, docCpf: null }, { id: 2, nome: 'Bia', diaria: '120', foto: null, docCpf: null }]],
  ['trabalhadores', 'docCpf', [{ id: 1, nome: 'Ana', diaria: '100', foto: null, docCpf: null }]],
  ['diario', 'foto', [{ id: 1, texto: 'choveu', obraId: 1 }]],
  ['abastecimentos', 'fotoCupom', [{ id: 1, litros: 50, obraId: 1 }]],
  ['recebimentos', 'foto', [{ id: 1, nota: '123', obraId: 1 }]],
  ['empresa', 'logoBase64', { razaoSocial: 'Teste Ltda', cafe: 5, logoBase64: '' }],
];

for (const [nome, campo, inicio] of CASOS) test(`foto posta numa aba fica no aparelho e aparece na outra: ${nome}.${campo}`, async () => {
  const { frente, tras } = await comecar(nome, inicio), P = foto('nova');
  await muda(frente, 1, { [campo]: P });
  await assentar();
  assert.equal(registro(noDisco(), 1)[campo], P, 'guardada no aparelho');
  assert.equal(registro(tras.tela, 1)[campo], P, 'na tela da outra aba');
  await guardaDeNovo(tras); await assentar();
  assert.equal(registro(noDisco(), 1)[campo], P, 'a outra aba guardou a lista e a foto continua');
  assert.deepEqual(nuvem.envios.map(e => e.aba), registro(inicio, 1)[campo] === '' ? ['frente'] : [], 'só a aba que mudou envia, e só para trocar o "sem foto" que está na nuvem');
  assert.ok(!cheio([...nuvem.docs.values()]), 'a foto não sobe');
  assert.equal(registro((await reabrir()).tela, 1)[campo], P, 'continua depois de fechar e abrir');
});

test('despesa nova com recibo: a aba de trás recebe o registro sem a foto e não a apaga', async () => {
  const { frente, tras } = await comecar('despesasAvulsas', [gasto(1)]), P = foto('recibo');
  await cria(frente, gasto(3, { foto: P }));
  await assentar();
  assert.deepEqual(noDisco().map(r => [r.id, r.foto]), [[1, ''], [3, P]]);
  assert.equal(registro(tras.tela, 3).foto, P);
  assert.equal(nuvem.envios.length, 1);
});

test('a de trás guarda antes de receber o registro, e a da frente fecha: a foto espera por ele', async () => {
  const { frente, tras } = await comecar('despesasAvulsas', [gasto(1)]), P = foto('recibo');
  await cria(frente, gasto(3, { foto: P }));
  await avisosDasAbas();
  await fechar(frente);
  await guardaDeNovo(tras);
  await avisosDasAbas();
  assert.deepEqual(noDisco().map(r => r.id), [1], 'o registro nunca é copiado de uma aba para a outra');
  await assentar();
  assert.equal(registro(noDisco(), 3).foto, P, 'chegou pela nuvem e recebeu a foto dele');
  assert.equal(registro((await reabrir()).tela, 3).foto, P);
});

test('o aviso da nuvem chega antes do da outra aba: a foto que a de trás apagou volta', async () => {
  const { frente, tras } = await comecar('despesasAvulsas', [gasto(1)]), P = foto('recibo');
  await cria(frente, gasto(3, { foto: P }));
  await avisosDaNuvem(tras); // a cópia desta aba ainda não tem a gravação da outra
  assert.equal(registro(tras.tela, 3).foto, undefined);
  await assentar();
  assert.equal(registro(noDisco(), 3).foto, P);
  assert.equal(registro(tras.tela, 3).foto, P);
});

test('a da frente guarda a foto e fecha no instante em que a de trás está gravando: a foto que veio no aviso é reposta', async () => {
  const { frente, tras } = await comecar('despesasAvulsas', [gasto(1), gasto(2)]), P = foto('recibo');
  await muda(tras, 2, { valor: 99 });
  await muda(frente, 1, { foto: P });
  nav.sai(frente); await fechar(frente); nav.sai(tras); // a gravação da de trás, sem a foto, chega por último ao aparelho
  assert.ok(!cheio(noDisco()));
  await assentar();
  assert.deepEqual(noDisco().map(r => [r.valor, r.foto]), [[10, P], [99, '']]);
  assert.equal(tras.tela[0].foto, P);
});

test('aba atrasada que só acertou uma foto não regrava a lista velha dela por cima da nova', async () => {
  const P = foto('ana');
  const { frente, tras } = await comecar('trabalhadores', [{ id: 1, nome: 'Ana', diaria: '100', foto: P }]);
  await muda(frente, 1, { foto: null });
  await cria(frente, { id: 2, nome: 'Bia', diaria: '120', foto: foto('bia') });
  await avisosDasAbas();                          // a nuvem ainda não contou da Bia para a de trás
  assert.ok(!tras.tela[0].foto && tras.tela.length === 1);
  await fechar(tras); await avisosDasAbas();
  assert.deepEqual(noDisco().map(r => [r.id, r.foto]), [[1, null], [2, foto('bia')]]);
});

/* Aba que parou de ouvir a nuvem (a pessoa saiu e entrou de novo na outra). A lista dela é a de antes: guardá-la só porque uma foto saiu
   da tela tiraria do aparelho a despesa nova com o recibo, e traria de volta a apagada, que subiria de novo para todos */
for (const quem of ['a pessoa', 'outro aparelho']) for (const mais of [[], [4]]) test(`aba que parou de ouvir a nuvem não guarda a lista velha quando uma foto sai: ${quem}${mais.length ? ', com mais registros' : ''}`, async () => {
  const { frente, tras } = await comecar('despesasAvulsas', [gasto(1, { foto: foto('r1') }), gasto(2, { foto: foto('r2') })]), R = foto('r3');
  nuvem.ouvintes.forEach(o => { if (o.aba === tras) nuvem.ouvintes.delete(o); });
  await apaga(frente, 2); await assentar();
  for (const id of [3, ...mais]) { await cria(frente, gasto(id, { foto: R })); await assentar(); }
  if (quem === 'a pessoa') await muda(frente, 1, { foto: '' });
  else { nuvem.docs.set('despesasAvulsas/1', gasto(1, { valor: 77 })); nuvem.ouvintes.forEach(nuvem.avisar); }
  await assentar();
  const certo = [[1, ''], ...[3, ...mais].map(id => [id, R])], ver = l => l.map(r => [r.id, r.foto]).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(ver(noDisco()), certo, 'no aparelho');
  assert.equal(registro(tras.tela, 1).foto, undefined, 'a foto tirada sai da tela dela');
  await fechar(frente); await fechar(tras);
  assert.deepEqual(ver((await reabrir()).tela), certo, 'ao abrir de novo');
  assert.ok(!nuvem.docs.has('despesasAvulsas/2'), 'a apagada não sobe de novo');
});

test('foto trocada numa aba que fecha em seguida, com a outra gravando a antiga por cima: fica a nova', async () => {
  const P = foto('velha'), Q = foto('nova');
  const { frente, tras } = await comecar('despesasAvulsas', [gasto(1, { foto: P }), gasto(2, { foto: foto('b') })]);
  await muda(tras, 2, { foto: '' });              // também anota uma foto tirada: um caderno passa por cima do outro
  await muda(frente, 1, { foto: Q });
  while (nav.sai(frente)); await fechar(frente);
  while (nav.sai(tras));
  assert.equal(noDisco()[0].foto, P);
  await assentar();
  assert.deepEqual(noDisco().map(r => r.foto), [Q, '']);
  assert.deepEqual(tras.tela.map(r => r.foto), [Q, '']);
  assert.equal(tiradas().length, 2);
});

test('duas fotos postas ao mesmo tempo, uma em cada aba: ficam as duas', async () => {
  const { frente, tras } = await comecar('despesasAvulsas', [gasto(1), gasto(2)]), P = foto('um'), Q = foto('dois');
  await muda(frente, 1, { foto: P });
  await muda(tras, 2, { foto: Q });
  await assentar();
  assert.deepEqual(noDisco().map(r => r.foto), [P, Q]);
  for (const a of [frente, tras]) assert.deepEqual(a.tela.map(r => r.foto), [P, Q], a.nome);
  assert.equal(nuvem.envios.length, 2);
});

for (const [nome, campo, inicio] of CASOS.filter(c => ['despesasAvulsas', 'trabalhadores', 'empresa'].includes(c[0]))) test(`foto trocada ou tirada não volta pela outra aba: ${nome}.${campo}`, async () => {
  const P = foto('velha'), Q = foto('nova'), nada = nome === 'trabalhadores' ? null : '';
  const { frente, tras } = await comecar(nome, inicio);
  await muda(frente, 1, { [campo]: P }); await assentar();
  await muda(frente, 1, { [campo]: Q }); await assentar();
  assert.equal(registro(noDisco(), 1)[campo], Q);
  assert.equal(registro(tras.tela, 1)[campo], Q, 'a outra troca também');
  await guardaDeNovo(tras); await assentar();
  assert.equal(registro(noDisco(), 1)[campo], Q);

  await muda(frente, 1, { [campo]: nada }); await assentar();
  await guardaDeNovo(tras); await assentar();
  assert.ok(!registro(noDisco(), 1)[campo], 'tirada do aparelho');
  for (const a of [frente, tras]) assert.ok(!registro(a.tela, 1)[campo], `fora da tela: ${a.nome}`);

  // Tirou sem querer e pôs a MESMA de volta, agora pela outra aba
  await muda(tras, 1, { [campo]: Q }); await assentar();
  await guardaDeNovo(frente); await assentar();
  assert.equal(registro(noDisco(), 1)[campo], Q, 'a mesma foto posta de novo fica');
  assert.equal(registro(frente.tela, 1)[campo], Q);
  await muda(tras, 1, { [campo]: nada }); await assentar();
  assert.ok(!registro((await reabrir()).tela, 1)[campo], 'não volta ao reabrir');
});

test('tirada numa aba enquanto a outra guarda a lista: não volta, mesmo com os avisos fora de hora', async () => {
  const P = foto('velha');
  const { frente, tras } = await comecar('trabalhadores', [{ id: 1, nome: 'Ana', diaria: '100', foto: P }]);
  await muda(frente, 1, { foto: null });
  await guardaDeNovo(tras);                       // ainda não sabe
  await muda(tras, 1, { diaria: '110' });         // e muda outra coisa da mesma ficha
  await assentar();
  await guardaDeNovo(tras); await assentar();
  assert.ok(!noDisco()[0].foto);
  assert.ok(!tras.tela[0].foto && !frente.tela[0].foto);
});

// A tela ainda não guardou, e por isso ninguém anotou que a foto saiu
for (const [nome, campo, nada] of [['despesasAvulsas', 'foto', ''], ['trabalhadores', 'foto', null], ['abastecimentos', 'fotoCupom', null]]) for (const troca of [false, true]) for (const depois of [false, true])
  test(`foto ${troca ? 'trocada' : 'tirada'} no mesmo instante em que ${depois ? 'chega o' : 'chegou o'} aviso da outra aba: não volta: ${nome}.${campo}`, async () => {
    const P = foto('velha'), Q = foto('da outra'), fica = troca ? foto('nova') : nada;
    const { frente, tras } = await comecar(nome, [{ id: 1, obraId: 1, [campo]: P }, { id: 2, obraId: 1, [campo]: nada }]);
    await muda(tras, 2, { [campo]: Q });
    await muda(frente, 1, { [campo]: fica }, () => nav.entregar(), depois);
    await assentar();
    const certo = v => assert.deepEqual(v.map(r => r[campo] || ''), [fica || '', Q]);
    for (const a of [frente, tras]) certo(a.tela);
    certo(noDisco()); certo((await reabrir()).tela);
  });

for (const [nome, campo, inicio] of CASOS.filter(c => ['despesasAvulsas', 'empresa'].includes(c[0]))) for (const fecha of [false, true])
  test(`aviso atrasado da nuvem, de antes da foto nova, não a apaga${fecha ? ', nem com a aba dela já fechada' : ''}: ${nome}.${campo}`, async () => {
    const V = foto('velha'), P = foto('nova'), comFoto = Array.isArray(inicio) ? inicio.map((r, i) => (i ? r : { ...r, [campo]: V })) : { ...inicio, [campo]: V };
    const { frente, tras } = await comecar(nome, comFoto);
    await muda(frente, 1, { [campo]: '' });         // tirou e salvou
    await muda(frente, 1, { [campo]: P });          // pôs outra e salvou
    await avisosDasAbas(); await avisosDasAbas();
    assert.equal(registro(tras.tela, 1)[campo], P, 'a de trás já mostra a nova');
    await guardaDeNovo(tras);
    if (fecha) await fechar(frente);
    await umAvisoDaNuvem(tras);                     // a nuvem de quando ainda não havia foto
    assert.equal(registro(tras.tela, 1)[campo], '');
    await assentar();
    assert.equal(registro(noDisco(), 1)[campo], P, 'continua no aparelho');
    for (const a of abertas) assert.equal(registro(a.tela, 1)[campo], P, a.nome);
    assert.equal(tiradas().length, 1, 'só a velha foi tirada');
    assert.equal(registro((await reabrir()).tela, 1)[campo], P);
  });

for (const [nome, campo, inicio] of CASOS.filter(c => ['trabalhadores', 'abastecimentos'].includes(c[0]))) for (const desdeOInicio of [false, true])
  test(`foto tirada: a aba que ainda a tem não manda o registro de volta, por cima do que veio depois${desdeOInicio ? ' (foto que já estava no aparelho)' : ''}: ${nome}.${campo}`, async () => {
    const outro = nome === 'trabalhadores' ? 'diaria' : 'litros', P = foto('ficha');
    const { frente, tras } = await comecar(nome, desdeOInicio ? inicio.map((r, i) => (i ? r : { ...r, [campo]: P })) : inicio);
    if (!desdeOInicio) { await muda(frente, 1, { [campo]: P }); await assentar(); }
    assert.equal(registro(tras.tela, 1)[campo], P);
    assert.deepEqual(nuvem.envios, [], 'pôr a foto não manda nada');
    await muda(frente, 1, { [campo]: null, [outro]: 776 }); // o ✕ da ficha e o do cupom gravam null
    await muda(frente, 1, { [outro]: 777 });
    await umAvisoDaNuvem(tras);                     // chega só o primeiro, e a de trás ainda tem a foto
    assert.equal(registro(tras.tela, 1)[campo], P);
    await assentar();
    assert.deepEqual(nuvem.envios.map(e => [e.aba, e.dados[outro]]), [['frente', 776], ['frente', 777]], 'a de trás não manda nada');
    for (const a of abertas) { assert.equal(registro(a.tela, 1)[outro], 777, a.nome); assert.ok(!registro(a.tela, 1)[campo], a.nome); }
    assert.ok(!cheio(registro(noDisco(), 1)));
    await muda(tras, 1, { [campo]: P }); await assentar();
    assert.equal(registro(frente.tela, 1)[campo], P, 'posta de novo na de trás, aparece na da frente');
    await muda(frente, 1, { [campo]: null, [outro]: 778 }); await apaga(frente, 1);
    await umAvisoDaNuvem(tras); await assentar();
    assert.ok(!nuvem.docs.has(`${nome}/1`), 'apagado continua apagado');
    for (const a of abertas) assert.equal(registro(a.tela, 1), undefined, a.nome);
  });

for (const [nome, campo, inicio] of CASOS.filter(c => ['despesasAvulsas', 'trabalhadores', 'empresa'].includes(c[0]))) for (const tira of [false, true])
  test(`foto ${tira ? 'tirada' : 'trocada'}, a aba fecha e abre, e no meio a outra guarda a antiga: fica ${tira ? 'sem foto' : 'a nova'}: ${nome}.${campo}`, async () => {
    const V = foto('velha'), P = !tira ? foto('nova') : nome === 'trabalhadores' ? null : '', comFoto = Array.isArray(inicio) ? inicio.map((r, i) => (i ? r : { ...r, [campo]: V })) : { ...inicio, [campo]: V };
    const { frente, tras } = await comecar(nome, comFoto), grava = a => { while (nav.sai(a)); };
    await muda(frente, 1, { [campo]: P }); grava(frente);
    await muda(tras, 1, { obs: 'um' }); grava(tras); // ainda não foi avisada da troca
    assert.equal(registro(noDisco(), 1)[campo], V);
    await fechar(frente);
    const outra = await abrir('reaberta');           // lê a antiga, com a anotação de que ela saiu
    await avisosDaNuvem(outra); await muda(outra, 1, { obs: 'dois' }); grava(outra);
    while (nav.chega(tras));                         // a de trás só trata os avisos agora, com tudo isso já no aparelho
    await assentar();
    for (const v of [tras.tela, outra.tela, noDisco(), (await reabrir()).tela, noDisco()]) {
      assert.equal(registro(v, 1)[campo] || '', P || ''); assert.equal(registro(v, 1).obs, 'dois');
    }
  });

test('foto que está no aparelho apesar da anotação não some ao abrir, perde para a mais nova e sai quando a pessoa tira', async () => {
  const V = foto('velha'), P = foto('nova'), { frente } = await comecar('despesasAvulsas', [gasto(1, { foto: V })]);
  await muda(frente, 1, { foto: '' }); await assentar();
  const anotada = nav.disco.get('emp1__fotosTiradas');
  for (const a of [...abertas]) await fechar(a);
  nuvem.docs.set('despesasAvulsas/1', { id: 1, valor: 10, descricao: 'gasto 1' });
  nav.disco.set('emp1_despesasAvulsas', JSON.stringify([gasto(1, { foto: V })])); // voltou por fora do app
  let so = await abrir('uma'); await assentar(); await guardaDeNovo(so); await assentar();
  assert.equal(so.tela[0].foto, V); assert.equal(noDisco()[0].foto, V);
  so = await reabrir();
  assert.equal(so.tela[0].foto, V); assert.equal(noDisco()[0].foto, V);
  assert.equal(nav.disco.get('emp1__fotosTiradas'), anotada, 'a anotação não muda');
  await muda(so, 1, { foto: P }); await assentar();
  assert.equal(noDisco()[0].foto, P);
  await muda(so, 1, { foto: V }); await assentar();
  assert.equal(noDisco()[0].foto, V, 'posta de novo pela pessoa');
  await muda(so, 1, { foto: '' }); await assentar();
  assert.equal(noDisco()[0].foto, ''); assert.equal((await reabrir()).tela[0].foto, '');
});

test('duas abas abertas com a mesma foto anotada como tirada não ficam gravando uma por cima da outra', async () => {
  const V = foto('velha'), { frente } = await comecar('rdos', [{ id: 1, obraId: 1, fotoCapa: V }, { id: 2, obraId: 1 }]);
  await muda(frente, 1, { fotoCapa: '' }); await assentar();
  for (const a of [...abertas]) await fechar(a);
  nav.disco.set('emp1_rdos', JSON.stringify([{ id: 1, obraId: 1, fotoCapa: V }, { id: 2, obraId: 1 }])); // voltou por fora do app
  const uma = await abrir('uma'), duas = await abrir('duas');
  await assentar();
  const antes = nav.gravacoes;
  await muda(uma, 2, { texto: 'só nesta' });       // RDO não passa pela nuvem aqui: as listas ficam diferentes
  await assentar();
  assert.ok(nav.gravacoes - antes <= 2, `${nav.gravacoes - antes} gravações`);
  for (const a of [uma, duas]) assert.equal(registro(a.tela, 1).fotoCapa, V, a.nome);
  assert.equal(registro(noDisco(), 1).fotoCapa, V);
});

test('para a nuvem, foto que só existe aqui, campo null e campo ausente são a mesma coisa; vazio, endereço e o resto contam', async () => {
  const { frente: { mod: { jsonParaNuvem } } } = await comecar('trabalhadores', []);
  const base = jsonParaNuvem({ id: 1, nome: 'Ana' });
  for (const campo of ['foto', 'fotoCupom', 'docCtps', 'docCpf', 'docComprov']) {
    for (const v of [null, undefined, foto('x')]) assert.equal(jsonParaNuvem({ nome: 'Ana', [campo]: v, id: 1 }), base, `${campo} ${v}`);
    for (const v of ['', 'https://exemplo.invalid/f.jpg']) assert.notEqual(jsonParaNuvem({ id: 1, nome: 'Ana', [campo]: v }), base, `${campo} ${v}`);
  }
  assert.notEqual(jsonParaNuvem({ id: 1, nome: 'Ana', admissao: null }), base, 'null em campo que não é foto conta');
  const r = Object.freeze({ id: 1, nome: 'Ana', foto: null, docCpf: foto('x') });
  jsonParaNuvem(r);
  assert.deepEqual(r, { id: 1, nome: 'Ana', foto: null, docCpf: foto('x') }, 'o registro da tela não muda');
});

test('registro apagado numa aba não volta pela outra, com foto ou sem', async () => {
  const { frente, tras } = await comecar('despesasAvulsas', [gasto(1, { foto: foto('a') }), gasto(2, { foto: foto('b') })]);
  await apaga(frente, 1);
  await avisosDasAbas();
  await assentar();
  await guardaDeNovo(tras); await guardaDeNovo(frente); await assentar();
  assert.deepEqual(noDisco().map(r => r.id), [2]);
  assert.deepEqual(nuvem.envios.map(e => [e.aba, e.doc, e.dados]), [['frente', 'despesasAvulsas/1', null]]);
  assert.deepEqual((await reabrir()).tela.map(r => r.id), [2]);
});

test('a foto que chega pela outra aba não faz esta subir a versão antiga do registro', async () => {
  const { frente, tras } = await comecar('trabalhadores', [{ id: 1, nome: 'Ana', diaria: '100', foto: null }]);
  await muda(frente, 1, { foto: foto('ana'), diaria: '150' });
  await avisosDasAbas(); await avisosDasAbas();   // a de trás sabe da foto, mas ainda não da diária nova
  assert.equal(tras.tela[0].foto, foto('ana'));
  assert.equal(tras.tela[0].diaria, '100');
  await guardaDeNovo(tras);
  await assentar();
  assert.deepEqual(nuvem.envios.map(e => [e.aba, e.dados.diaria]), [['frente', '150']]);
  assert.equal(noDisco()[0].diaria, '150');
  assert.equal(noDisco()[0].foto, foto('ana'));
  assert.equal(tras.tela[0].foto, foto('ana'));
});

test('empresa ainda vazia nesta aba não vira uma empresa só com o logotipo', async () => {
  await comecar('empresa', {}, { naNuvem: false });
  const [frente, tras] = abertas;
  await act(async () => frente.mudar({ razaoSocial: 'Teste Ltda', cafe: 5, logoBase64: foto('logo') }));
  await avisosDasAbas(); await avisosDasAbas();
  assert.deepEqual(tras.tela, {});
  await assentar();
  assert.equal(nuvem.envios.length, 1);
  assert.deepEqual(nuvem.docs.get('config/empresa'), { id: 'empresa', razaoSocial: 'Teste Ltda', cafe: 5 });
  assert.deepEqual(noDisco(), { razaoSocial: 'Teste Ltda', cafe: 5, logoBase64: foto('logo') });
  assert.equal(tras.tela.logoBase64, foto('logo'));
});

test('formulário aberto antes da foto e salvo depois, na outra aba: a foto fica', async () => {
  const { frente, tras } = await comecar('recebimentos', [{ id: 1, nota: '123', obraId: 1 }]), aberto = { ...tras.tela[0], nota: '124' };
  await muda(frente, 1, { foto: foto('nota') }); await assentar();
  await fechar(frente);
  await act(async () => tras.mudar([aberto])); await assentar();
  assert.deepEqual(noDisco(), [{ id: 1, nota: '124', obraId: 1, foto: foto('nota') }]);
  assert.equal(tras.tela[0].foto, foto('nota'));
});

// ── RDO: as fotos ficam numa lista dentro do registro, e ele só sobe quando alguém o salva ──
const rdo = (id, mais = {}) => ({ id, numero: id, obraId: 1, data: '10/12/2026', ...mais });
test('fotos do RDO: a aba que recebeu o RDO sem elas não as apaga, e as novas se somam', async () => {
  const [A, B, C] = ['a', 'b', 'c'].map(n => foto(n));
  const { frente, tras } = await comecar('rdos', [rdo(1, { fotos: [A] })]);
  await cria(frente, rdo(2, { fotos: [B] }));
  await cria(tras, rdo(2, { qtdFotosNaGaleria: 1 }));   // o mesmo RDO, vindo da nuvem
  await assentar();
  assert.deepEqual(registro(noDisco(), 2).fotos, [B]);
  assert.deepEqual(registro(tras.tela, 2).fotos, [B]);
  await muda(frente, 1, { fotos: [A, C] });
  await guardaDeNovo(tras); await assentar();
  assert.deepEqual(registro(noDisco(), 1).fotos, [A, C]);
  assert.deepEqual(registro(tras.tela, 1).fotos, [A, C]);
});

test('limpeza do mês no celular: a foto que saiu do RDO não volta para esta aba, e as duas não ficam brigando', async () => {
  const { frente, tras } = await comecar('rdos', [rdo(1, { fotos: [foto('a'), foto('b')] }), rdo(2, { fotos: [foto('c')] })]);
  await act(async () => frente.mudar(l => l.map(r => { if (r.id !== 1) return r; const { fotos, ...resto } = r; return { ...resto, qtdFotosNaGaleria: 2 }; })));
  await assentar();
  const antes = nav.gravacoes;
  await guardaDeNovo(tras); await assentar();
  await guardaDeNovo(frente); await assentar();
  assert.equal(registro(frente.tela, 1).fotos, undefined);
  assert.deepEqual(registro(noDisco(), 2).fotos, [foto('c')]);
  assert.ok(nav.gravacoes - antes <= 6, `${nav.gravacoes - antes} gravações`);
  await fechar(tras); await guardaDeNovo(frente); await assentar();
  assert.equal(registro(noDisco(), 1).fotos, undefined, 'o espaço é liberado');
});

test('aba que ainda está na versão antiga apaga a foto: a aba nova repõe, sem repetir', async () => {
  const { frente, tras } = await comecar('despesasAvulsas', [gasto(1)]), P = foto('recibo');
  await fechar(tras);
  const antiga = nav.abrirAba(), dela = [{ id: 1, valor: 10, descricao: 'da aba antiga' }]; // o 1 veio da nuvem, sem a foto
  const gravaAntiga = async () => { antiga.localStorage.setItem('emp1_despesasAvulsas', JSON.stringify(dela)); const antes = nav.gravacoes; await avisosDasAbas(); await avisosDasAbas(); return nav.gravacoes - antes; };
  await muda(frente, 1, { foto: P });
  assert.equal(await gravaAntiga(), 1);
  assert.equal(noDisco()[0].foto, P, 'reposta antes mesmo de a nuvem avisar');
  dela.push(gasto(7)); // com registro novo na antiga, a lista desta aba está atrasada: guardá-la o tiraria do aparelho
  assert.equal(await gravaAntiga(), 0);
  assert.deepEqual(noDisco().map(r => r.id), [1, 7]);
  dela.forEach(r => nuvem.docs.set(`despesasAvulsas/${r.id}`, r)); // o que a aba antiga também mandou para a nuvem
  nuvem.ouvintes.forEach(nuvem.avisar);
  await assentar();
  assert.deepEqual(noDisco().map(r => [r.id, r.descricao, r.foto]), [[1, 'da aba antiga', P], [7, 'gasto 7', '']]);
});

test('memória do aparelho cheia: avisa como antes, o que estava guardado fica, e a foto trocada não é dada como tirada', async () => {
  const P = foto('velha'), Q = foto('nova', 5000);
  const { frente } = await comecar('despesasAvulsas', [gasto(1, { foto: P })], { limite: 3000 });
  await muda(frente, 1, { foto: Q }); await assentar();
  assert.equal(alertas.length, 1);
  assert.equal(noDisco()[0].foto, P);
  assert.deepEqual(tiradas(), []);
  assert.equal((await reabrir()).tela[0].foto, P);
  assert.equal(noDisco()[0].foto, P);
});

/* Memória cheia até a borda: sobram poucas letras no aparelho, contadas pela aba que mais ocupa */
const apertar = folga => { nav.limite = folga + Math.max(...nav.abas.map(a => [...a.vista].reduce((s, [c, v]) => s + c.length + v.length, 0))); };
const CHEIAS = [
  ['despesasAvulsas', 'foto', '', [gasto(1), gasto(2)]],
  ['trabalhadores', 'foto', null, [{ id: 1, nome: 'Ana', diaria: '100' }, { id: 2, nome: 'Bia', diaria: '120' }]],
  ['abastecimentos', 'fotoCupom', null, [{ id: 1, litros: 50, obraId: 1 }, { id: 2, litros: 60, obraId: 1 }]],
];
for (const [nome, campo, nada, base] of CHEIAS) test(`memória cheia até a borda: a foto tirada não volta e as abas param de gravar: ${nome}`, async () => {
  const P = foto('um', 3000), R = foto('dois', 3000);
  for (const folga of [0, 20, 70, 100, 200]) for (const quem of ['frente', 'tras']) {
    const abas = await comecar(nome, [{ ...base[0], [campo]: P }, { ...base[1], [campo]: R }]);
    apertar(folga);
    await muda(abas[quem], 1, { [campo]: nada }); await assentar();
    const certo = v => assert.deepEqual(v.map(r => r[campo] || ''), ['', R], `${folga} letras, tirada na aba ${quem}`);
    [noDisco(), abas.frente.tela, abas.tras.tela, (await reabrir()).tela].forEach(certo);
  }
});

test('memória cheia: a ficha nova que não coube fica no aparelho quando a pessoa tira a foto de outra, feche a aba que fechar', async () => {
  const P = foto('ana', 4000), R = foto('bia', 3000), C = foto('caio', 3000), nomes = v => v.map(r => [r.nome, r.foto || '']);
  for (const folga of [20, 60, 90]) for (const primeiro of ['frente', 'tras']) {
    const abas = await comecar('trabalhadores', [{ id: 1, nome: 'Ana', diaria: '100', foto: P }, { id: 2, nome: 'Bia', diaria: '120', foto: R }]);
    apertar(folga);
    await cria(abas.frente, { id: 3, nome: 'Caio', diaria: '90', foto: C }); await assentar();
    assert.ok(alertas.length, 'avisou que não coube');
    await muda(abas.frente, 1, { foto: null }); await assentar();
    const certo = v => assert.deepEqual(nomes(v), [['Ana', ''], ['Bia', R], ['Caio', C]], `${folga} letras, fecha primeiro a ${primeiro}`);
    certo(noDisco());
    await fechar(abas[primeiro]); await assentar();
    certo((await reabrir()).tela); certo(noDisco());
  }
});

/* A de trás ficou parada (o navegador congela a aba esquecida) e não sabe do registro novo. Ao voltar, a cópia dela do aparelho já é
   a de agora, e os avisos vêm em seguida. Ela tem uma foto que a outra largou na limpeza do mês: isso a faz querer gravar a
   lista dela, que é a velha */
test('aba parada que volta não tira do aparelho o registro com foto que a outra criou antes de fechar', async () => {
  for (const fechaLogo of [true, false]) {
    const P = foto('mes passado'), Q = foto('nova');
    const { frente, tras } = await comecar('diario', [{ id: 1, texto: 'choveu', obraId: 1, foto: P }]);
    await age(frente, l => l.map(({ foto: _, ...r }) => r));
    await cria(frente, { id: 2, texto: 'sol', obraId: 1, foto: Q });
    await fechar(frente);
    await act(async () => { while (nav.sai(frente)); while (nav.chega(tras)); while (nav.avisa(tras)); });
    await avisosDasAbas();
    assert.deepEqual(noDisco().map(r => [r.id, r.foto]), [[1, undefined], [2, Q]], 'a lista velha não passou por cima');
    if (!fechaLogo) { await assentar(); assert.deepEqual([noDisco(), tras.tela].map(v => v.map(r => [r.id, r.foto])), Array(2).fill([[1, P], [2, Q]])); }
    assert.equal(registro((await reabrir()).tela, 2).foto, Q);
    assert.equal(registro(noDisco(), 2).foto, Q);
  }
});

/* A aba parada acorda com vários avisos na fila, e o React junta as trocas de tela num desenho só. No Chrome a cópia dela do aparelho
   já é a última; no Safari a cópia anda aviso a aviso, e o último pode dizer que tudo voltou a ser como era */
const soNela = async aba => { for (let i = 0; i < 4; i++) { await act(async () => { nav.abas.forEach(a => { while (nav.sai(a)); }); do while (nav.avisa(aba)); while (nav.chega(aba)); }); await avisosDaNuvem(aba); } };
const acorda = (aba, umAUm) => act(async () => { nav.abas.forEach(a => { while (nav.sai(a)); }); if (!umAUm) while (nav.chega(aba)); do while (nav.avisa(aba)); while (nav.chega(aba)); });
for (const [nome, campo, nada, inicio] of CHEIAS) for (const umAUm of [true, false]) test(`aba parada que acorda com vários avisos fica com a foto certa: ${nome}, ${umAUm ? 'um a um' : 'cópia já nova'}`, async () => {
  const P = foto('certa'), Q = foto('errada');
  for (const fecha of [true, false]) for (const { antes, passos, depois } of [
    { antes: P, passos: [Q, P] },                    // trocou sem querer e pôs a mesma de volta
    { antes: P, passos: [nada, P] },                 // tirou sem querer e pôs a mesma de volta
    { antes: undefined, passos: [P, nada], depois: P }, // pôs e tirou; quem põe de novo é a pessoa na aba que acordou
  ]) {
    const { frente, tras } = await comecar(nome, inicio.map(r => (r.id === 1 && antes ? { ...r, [campo]: antes } : r)));
    for (const f of passos) { await muda(frente, 1, { [campo]: f }); await soNela(frente); }
    if (fecha) await fechar(frente);
    await acorda(tras, umAUm); await assentar();
    if (depois) { await muda(tras, 1, { [campo]: depois }); await assentar(); }
    const caso = `${passos.map(f => (f ? 'põe' : 'tira'))}, ${fecha ? 'a outra fechou' : 'a outra aberta'}`;
    assert.equal(registro(tras.tela, 1)[campo], P, `tela: ${caso}`);
    assert.equal(registro(noDisco(), 1)[campo], P, `aparelho: ${caso}`);
    assert.equal(registro((await reabrir()).tela, 1)[campo], P, `ao abrir de novo: ${caso}`);
  }
});

/* A aba esquecida acorda no Safari (a cópia dela anda aviso a aviso) e é fechada antes de ouvir a nuvem. Ela ainda lembra um recibo que
   outro aparelho mandou tirar: por causa dele não pode guardar a lista dela, que não tem as despesas novas */
test('aba parada que volta e é fechada na hora não leva embora os recibos novos', async () => {
  const P = foto('velha'), X = foto('nova 101'), Y = foto('nova 102');
  const tiraLa = () => { nuvem.docs.set('despesasAvulsas/1', gasto(1)); nuvem.ouvintes.forEach(nuvem.avisar); };
  for (const onde of ['nas duas desde o começo', 'posta na aba que parou', 'posta na outra']) for (const abriuDepois of [false, true]) {
    const abas = await comecar('despesasAvulsas', [gasto(1, { foto: onde === 'nas duas desde o começo' ? P : '' }), gasto(2)]), { tras } = abas;
    const caso = `${onde}, ${abriuDepois ? 'a outra fechou e abriu de novo' : 'as duas abertas desde o começo'}`;
    if (onde !== 'nas duas desde o começo') { await muda(onde === 'posta na outra' ? abas.frente : tras, 1, { foto: P }); await assentar(); }
    assert.deepEqual([abas.frente, tras].map(a => registro(a.tela, 1).foto), [P, P], caso);
    if (abriuDepois) await fechar(abas.frente);
    const frente = abriuDepois ? await abrir('frente') : abas.frente;
    await avisosDaNuvem(frente); await soNela(frente); // a que abre recebe primeiro a versão que o navegador guardou, com a foto valendo
    tiraLa();
    await avisosDaNuvem(frente); await soNela(frente);
    for (const [id, f] of [[101, X], [102, Y]]) { await cria(frente, gasto(id, { foto: f })); await soNela(frente); }
    await fechar(frente);
    await acorda(tras, true);
    const aberta = await reabrir(), fotos = l => [101, 102].map(id => registro(l, id)?.foto);
    assert.deepEqual([fotos(aberta.tela), fotos(noDisco())], [[X, Y], [X, Y]], caso);
  }
});

/* O mesmo no celular do encarregado: a limpeza do mês tira do registro a foto antiga, sem anotar. A aba esquecida ainda a lembra */
test('aba parada que volta depois da limpeza do mês e é fechada na hora não leva embora as fotos novas', async () => {
  const P = foto('mes passado'), X = foto('nova 101'), Y = foto('nova 102'), nota = (id, mais) => ({ id, texto: `nota ${id}`, obraId: 1, ...mais });
  for (const onde of ['nas duas desde o começo', 'posta na aba que parou']) {
    const { frente, tras } = await comecar('diario', [nota(1, onde === 'posta na aba que parou' ? {} : { foto: P }), nota(2)]);
    if (onde === 'posta na aba que parou') { await muda(tras, 1, { foto: P }); await assentar(); }
    await muda(frente, 2, { texto: 'nota 2 corrigida' }); await soNela(frente); // mais um aviso na fila: nele a outra mostra que também tem a foto
    await age(frente, l => l.map(({ foto: _, ...r }) => r)); await soNela(frente);
    for (const [id, f] of [[101, X], [102, Y]]) { await cria(frente, nota(id, { foto: f })); await soNela(frente); }
    await fechar(frente);
    await acorda(tras, true);
    const aberta = await reabrir(), fotos = l => [101, 102].map(id => registro(l, id)?.foto);
    assert.deepEqual([fotos(aberta.tela), fotos(noDisco())], [[X, Y], [X, Y]], onde);
  }
});

/* O recibo está nas duas abas e OUTRO aparelho manda tirar: sai das telas e do aparelho, e não volta quando ele põe o dele no lugar
   (foto não sobe: o registro chega sem o campo). A ordem da nuvem pode chegar primeiro a qualquer uma das duas */
const COM_ASPAS = [['despesasAvulsas', 'foto', P => [gasto(1, { foto: P }), gasto(2)]], ['empresa', 'logoBase64', P => ({ razaoSocial: 'Teste', logoBase64: P })]];
for (const [nome, campo, inicio] of COM_ASPAS) test(`foto que outro aparelho tirou não volta quando ele põe a dele: ${nome}`, async () => {
  const P = foto('antiga'), doc = nome === 'empresa' ? 'config/empresa' : `${nome}/1`;
  for (const onde of ['nas duas desde o começo', 'posta agora']) for (const primeiro of ['frente', 'tras']) for (const juntas of [true, false]) {
    const abas = await comecar(nome, inicio(onde === 'posta agora' ? '' : P)), caso = `${onde}, a nuvem chega antes à ${primeiro}, ${juntas ? 'as duas na mesma hora' : 'uma por vez'}`;
    if (onde === 'posta agora') { await muda(abas.frente, 1, { [campo]: P }); await assentar(); }
    const outroAparelho = async v => {
      const { [campo]: _, ...r } = nuvem.docs.get(doc);
      nuvem.docs.set(doc, v === undefined ? r : { ...r, [campo]: v }); nuvem.ouvintes.forEach(nuvem.avisar);
      for (const aba of primeiro === 'frente' ? [abas.frente, abas.tras] : [abas.tras, abas.frente]) { await avisosDaNuvem(aba); if (!juntas) await avisosDasAbas(); }
      await assentar();
    };
    const ondeTem = () => [['frente', abas.frente.tela], ['tras', abas.tras.tela], ['aparelho', noDisco()]].filter(([, v]) => cheio(v)).map(([n]) => n);
    assert.deepEqual(ondeTem(), ['frente', 'tras', 'aparelho'], caso);
    await outroAparelho('');
    assert.deepEqual(ondeTem(), [], `tirada lá: ${caso}`);
    await outroAparelho(undefined);
    assert.deepEqual(ondeTem(), [], `ele pôs a dele: ${caso}`);
    const aberta = await reabrir();
    assert.ok(!cheio(aberta.tela) && !cheio(noDisco()), `ao abrir de novo: ${caso}`);
  }
});
/* E a pessoa que tira sem querer e põe a mesma de volta não a perde: para a outra aba, o "tirar" que chega pela nuvem é o mesmo */
for (const [nome, campo, inicio] of COM_ASPAS) test(`tirar sem querer e pôr a mesma de volta, com a nuvem na frente dos avisos: ${nome}`, async () => {
  const P = foto('certa');
  for (const umAUm of [true, false]) for (const fecha of [true, false]) for (const quantos of [1, 2]) {
    const { frente, tras } = await comecar(nome, inicio(P)), caso = `${umAUm ? 'um a um' : 'cópia já nova'}, ${fecha ? 'a outra fechou' : 'a outra aberta'}, ${quantos} aviso(s) da nuvem antes`;
    await muda(frente, 1, { [campo]: '' }); await soNela(frente);
    await muda(frente, 1, { [campo]: P }); await soNela(frente);
    if (fecha) await fechar(frente);
    if (!umAUm) await act(async () => { nav.abas.forEach(a => { while (nav.sai(a)); }); while (nav.chega(tras)); });
    for (let i = 0; i < quantos; i++) await umAvisoDaNuvem(tras);
    await acorda(tras, umAUm); await assentar();
    assert.deepEqual([registro(tras.tela, 1)[campo], registro(noDisco(), 1)[campo]], [P, P], `tela e aparelho: ${caso}`);
    const aberta = await reabrir();
    assert.deepEqual([registro(aberta.tela, 1)[campo], registro(noDisco(), 1)[campo]], [P, P], `ao abrir de novo: ${caso}`);
  }
});

/* Aparelho sem IndexedDB: a aba que abre logo depois da foto lê a foto do aparelho e ainda recebe da nuvem a versão de antes dela. Isso
   não é outro aparelho tirando: a foto não pode sair da aba que a pôs */
for (const [nome, campo, inicio] of COM_ASPAS) test(`aba aberta com a nuvem ainda na versão de antes não tira a foto das outras: ${nome}`, async () => {
  const P = foto('recém-posta'), doc = nome === 'empresa' ? 'config/empresa' : `${nome}/1`;
  const { frente, tras } = await comecar(nome, inicio('')), antes = nuvem.docs.get(doc);
  await fechar(tras);
  await muda(frente, 1, { [campo]: P }); await soNela(frente);
  const depois = nuvem.docs.get(doc);
  nuvem.docs.set(doc, antes);
  const nova = await abrir('nova');
  await avisosDaNuvem(nova); await avisosDasAbas();
  nuvem.docs.set(doc, depois); [...nuvem.ouvintes].filter(o => o.aba === nova).forEach(nuvem.avisar);
  await assentar();
  assert.deepEqual([frente.tela, nova.tela, noDisco()].map(v => registro(v, 1)[campo]), [P, P, P]);
  assert.equal(registro((await reabrir()).tela, 1)[campo], P);
});

/* A foto está nas duas abas, outro aparelho manda tirar e a pessoa põe outra na da frente, com a de trás ainda sem saber da ordem.
   A de trás tem a antiga na memória: no lugar da nova ela não pode entrar */
for (const [nome, campo, inicio] of [['despesasAvulsas', 'foto', P => [gasto(1, { foto: P }), gasto(2)]], ['empresa', 'logoBase64', P => ({ razaoSocial: 'Teste', logoBase64: P })]])
  test(`foto posta no lugar da que outro aparelho tirou fica: ${nome}`, async () => {
    const P = foto('antiga'), N = foto('nova'), doc = nome === 'empresa' ? 'config/empresa' : `${nome}/1`;
    const soAvisos = aba => act(async () => { nav.abas.forEach(a => { while (nav.sai(a)); }); do while (nav.avisa(aba)); while (nav.chega(aba)); });
    for (const ordem of ['avisos antes', 'nuvem antes', 'cópia já nova', 'a de trás guarda na mesma hora']) for (const fecha of [true, false]) {
      const { frente, tras } = await comecar(nome, inicio(P)), caso = `${ordem}, ${fecha ? 'a outra fechou' : 'a outra aberta'}`;
      nuvem.docs.set(doc, { ...nuvem.docs.get(doc), [campo]: '' }); nuvem.ouvintes.forEach(nuvem.avisar);
      await avisosDaNuvem(frente); await soNela(frente);
      assert.equal(registro(frente.tela, 1)[campo], '', `saiu daqui: ${caso}`);
      if (ordem === 'a de trás guarda na mesma hora') { await soAvisos(tras); await soAvisos(frente); }
      await muda(frente, 1, { [campo]: N });
      if (ordem === 'a de trás guarda na mesma hora') { await muda(tras, 2, { valor: 99 }); await soNela(frente); }
      if (fecha) await fechar(frente); else await soNela(frente);
      if (ordem === 'nuvem antes') await avisosDaNuvem(tras);
      await acorda(tras, ordem !== 'cópia já nova'); await assentar();
      assert.deepEqual([registro(tras.tela, 1)[campo], registro(noDisco(), 1)[campo]], [N, N], `tela e aparelho: ${caso}`);
      const aberta = await reabrir();
      assert.deepEqual([registro(aberta.tela, 1)[campo], registro(noDisco(), 1)[campo]], [N, N], `ao abrir de novo: ${caso}`);
    }
  });

test('lista maior que a do aparelho não volta para ele: a outra aba recarregou com acesso menor', async () => {
  await comecar('despesasAvulsas', [gasto(1, { foto: foto('recibo') }), gasto(2, { foto: foto('fora do acesso novo') })]);
  const outra = nav.abrirAba(), antes = nav.gravacoes;
  outra.localStorage.setItem('emp1_despesasAvulsas', JSON.stringify([gasto(1)]));
  await avisosDasAbas(); await avisosDasAbas();
  assert.equal(nav.gravacoes - antes, 1, 'só a dela');
  assert.deepEqual(noDisco().map(r => r.id), [1]);
});

test('anotação que não cabe de jeito nenhum: as abas param de gravar, e as outras fotos ficam', async () => {
  const P = foto('ana', 3000), R = foto('bia', 3000);
  for (const nada of [null, '']) {
    const { frente, tras } = await comecar('trabalhadores', [{ id: 1, nome: 'Ana', foto: P }, { id: 2, nome: 'Bia', foto: R }]);
    let listas = 0;
    [frente, tras].forEach(a => {
      const grava = a.localStorage.setItem;
      a.localStorage.setItem = (c, v) => { if (c === 'emp1__fotosTiradas') throw new Error('cheio'); grava(c, v); };
      a.aoGravar = c => { if (c === 'emp1_trabalhadores') listas++; };
    });
    await muda(frente, 1, { foto: nada }); await assentar();
    assert.ok(listas <= 3, `a lista foi gravada ${listas} vezes`);
    [noDisco(), frente.tela, tras.tela].forEach(v => assert.equal(v[1].foto, R));
    assert.ok(!frente.tela[0].foto, 'para quem tirou, continua tirada');
  }
});

test('perfil sem acesso à equipe: a foto da ficha não entra na lista reduzida, nem a outra aba a põe lá', async () => {
  const ficha = { id: 1, nome: 'Ana', cargo: 'Pedreiro', obraId: 1, diaria: '100', foto: foto('ana') };
  const { frente } = await comecar('trabalhadores', [ficha]);
  const limitada = await abrir('limitada', { perfil: { ...DONO, acessos: ['obras'] }, sincroniza: false });
  await guardaDeNovo(limitada);
  assert.ok(!cheio(limitada.vista.get('emp1_trabalhadores')));
  await assentar();
  assert.deepEqual(noDisco(), [{ id: 1, nome: 'Ana', cargo: 'Pedreiro', obraId: 1 }], 'a aba que ainda não recarregou não devolve a foto');
  assert.equal(frente.tela[0].foto, foto('ana'));
});

test('perfil sem acesso à equipe: a foto posta na outra aba não aparece na tela dele', async () => {
  for (const copiaJaNova of [false, true]) {
    const { frente } = await comecar('trabalhadores', [{ id: 1, nome: 'Ana', cargo: 'Pedreiro', obraId: 1, diaria: '100', docCpf: null }]);
    const limitada = await abrir('limitada', { perfil: { ...DONO, acessos: ['obras'] }, sincroniza: false });
    await assentar();
    await muda(frente, 1, { docCpf: foto('cpf') });
    if (copiaJaNova) { await act(async () => { while (nav.sai(frente)); }); await muda(frente, 1, { diaria: '110' }); } // dois avisos: o primeiro já é passado
    await act(async () => { while (nav.sai(frente)); while (nav.chega(limitada)); while (nav.avisa(limitada)); });
    assert.ok(!cheio(limitada.tela), 'pelo aviso');
    await guardaDeNovo(limitada);
    assert.ok(!cheio(limitada.tela) && !cheio(limitada.vista.get('emp1_trabalhadores')), 'depois de guardar');
  }
});

test('gravação suspensa (acesso cortado, saída): esta aba não repõe nada no aparelho', async () => {
  const { frente, tras } = await comecar('despesasAvulsas', [gasto(1, { foto: foto('a') })]);
  frente.mod.suspenderPersistencia(true);
  tras.mod.suspenderPersistencia(true);
  const antes = nav.gravacoes;
  nav.abrirAba().localStorage.setItem('emp1_despesasAvulsas', JSON.stringify([gasto(1)]));
  await assentar();
  assert.equal(nav.gravacoes, antes + 1);
  assert.equal(noDisco()[0].foto, '');
});

/* Com o conserto, a aba de trás passou a ter as fotos do RDO fechado na outra: a conta delas não pode diminuir o que a nuvem já diz */
test('RDO: sobe o maior número de fotos, e a edição aberta antes delas não as tira', async () => {
  const { frente: { mod: { rdoParaNuvem, trocarRdoEditado } } } = await comecar('rdos', []), A = foto('a'), B = foto('b');
  for (const [r, quantas] of [[{ fotos: [A, B], qtdFotosNaGaleria: 3 }, 3], [{ fotos: [A, B], qtdFotosNaGaleria: 1 }, 2], [{ fotos: [A] }, 1], [{ qtdFotosNaGaleria: 3 }, 3], [{ fotos: null }, 0], [{}, 0]])
    assert.deepEqual(rdoParaNuvem({ id: 1, ...r }), { id: 1, qtdFotosNaGaleria: quantas });
  const outro = { id: 2, fotos: [B] }, lista = [{ id: 1, observacoes: '', fotos: [A, B] }, outro];
  assert.deepEqual(trocarRdoEditado(lista, { id: '1', observacoes: 'corrigido' }), [{ id: '1', observacoes: 'corrigido', fotos: [A, B] }, outro]);
  assert.deepEqual(trocarRdoEditado([{ id: 1 }, outro], { id: 1, clima: 'Bom', fotos: [A] }), [{ id: 1, clima: 'Bom', fotos: [A] }, outro]);
});

test('código repetido, registro sem código e lista estragada no aparelho: grava como sempre', async () => {
  const { frente } = await comecar('despesasAvulsas', [gasto(1)]);
  const estranhos = [gasto(5, { foto: foto('x') }), gasto(5), { descricao: 'sem código', foto: foto('y') }, null];
  await fechar(abertas[1]);
  frente.mod.store.set('despesasAvulsas', estranhos);
  assert.equal(frente.vista.get('emp1_despesasAvulsas'), JSON.stringify(estranhos));
  frente.localStorage.setItem('emp1_despesasAvulsas', '{"data: isto não é json');
  frente.localStorage.setItem('emp1__fotosTiradas', '{"quebrado');
  frente.mod.store.set('despesasAvulsas', [gasto(1, { foto: foto('z') })]);
  assert.equal(frente.vista.get('emp1_despesasAvulsas'), JSON.stringify([gasto(1, { foto: foto('z') })]));
});

test('duas empresas no mesmo navegador: o logotipo de uma não entra na outra', async () => {
  const { frente, tras } = await comecar('empresa', { razaoSocial: 'A' });
  nav.abrirAba().localStorage.setItem('emp2_empresa', JSON.stringify({ razaoSocial: 'B', logoBase64: foto('da B') }));
  await assentar();
  for (const aba of [frente, tras]) await muda(aba, 1, { razaoSocial: `A ${aba.nome}` });
  await assentar();
  assert.ok(![frente.tela, tras.tela, noDisco()].some(cheio));
});

test('gravação suspensa: o aviso do caderno não faz esta aba gravar o dela', async () => {
  const { frente, tras } = await comecar('trabalhadores', [{ id: 1, nome: 'Ana', docCpf: foto('cpf') }]);
  await muda(frente, 1, { docCpf: null }); await assentar();
  assert.equal(tiradas().length, 1);
  for (const aba of [frente, tras]) aba.mod.suspenderPersistencia(true);
  const antes = nav.gravacoes;
  nav.abrirAba().localStorage.setItem('emp1__fotosTiradas', '{"trabalhadores|9|foto|1.a":5}');
  await avisosDasAbas(); await avisosDasAbas();
  assert.equal(nav.gravacoes, antes + 1);
});

/* A pessoa acaba de pôr a foto e, antes de a tela guardar, chega o aviso da outra aba com a antiga */
test('foto posta no instante em que chega o aviso com a antiga: fica a nova', async () => {
  const V = foto('antiga'), N = foto('nova');
  const { frente, tras } = await comecar('trabalhadores', [{ id: 1, nome: 'Ana', docCpf: null }, { id: 2, nome: 'Bia', docCpf: null }]);
  await muda(frente, 1, { docCpf: V }); await assentar();
  await muda(frente, 2, { docCpf: foto('da Bia') });
  await act(async () => { while (nav.sai(frente)); while (nav.chega(tras)); });
  await muda(tras, 1, { docCpf: N }, () => { while (nav.avisa(tras)); }, true);
  await assentar();
  assert.deepEqual([frente.tela, tras.tela, noDisco()].map(l => registro(l, 1).docCpf), [N, N, N]);
  assert.equal(registro(noDisco(), 2).docCpf, foto('da Bia'));
});

/* A tela já mostra o que a pessoa fez e a lista ainda não foi guardada: chega o aviso da outra aba, com a foto de antes. O ajuste da tela
   só roda depois da gravação, e a foto antiga acabou de ser anotada como tirada. Com a outra já fechada, sumiam as duas */
for (const [nome, campo, nada, base] of [['trabalhadores', 'docCpf', null, { nome: 'Ana' }], ['despesasAvulsas', 'foto', '', { valor: 10 }], ['diario', 'foto', null, { texto: 'choveu' }]])
  for (const faz of ['troca', 'tira']) for (const doOutro of [undefined, foto('do 2')]) test(`aviso entre a tela mudar e a lista ser guardada: a foto antiga não volta: ${nome}, ${faz}${doOutro ? ', e vem outra junto' : ''}`, async () => {
    const V = foto('antiga'), fica = faz === 'troca' ? foto('nova') : nada;
    const { frente, tras } = await comecar(nome, [{ id: 1, ...base, [campo]: V }, { id: 2, ...base }]);
    await muda(frente, 2, doOutro ? { [campo]: doOutro } : { obs: 'x' });
    await act(async () => { while (nav.sai(frente)); while (nav.chega(tras)); });
    await fechar(frente);
    tras.aoPintar = () => { tras.mudar(l => [...l, { id: 3, ...base }]); while (nav.avisa(tras)); };
    await muda(tras, 1, { [campo]: fica }); await assentar();
    assert.deepEqual([tras.tela, noDisco()].map(l => registro(l, 1)[campo] || nada), [fica, fica]);
    assert.deepEqual([tras.tela, noDisco()].map(l => registro(l, 2)[campo]), [doOutro, doOutro]);
    assert.equal(registro((await reabrir()).tela, 1)[campo] || nada, fica, 'ao abrir de novo');
  });

/* A outra lança a despesa com recibo e fecha. Esta só viu o recibo pelo aviso, e uma aba ainda na versão velha grava a lista dela por
   cima. Quando a despesa chega pela nuvem, o recibo vem junto */
test('recibo de despesa que ainda não chegou aqui espera por ela, mesmo se outra aba passar por cima', async () => {
  const R = foto('recibo 3'), { frente, tras } = await comecar('despesasAvulsas', [gasto(1), gasto(2)]);
  await cria(frente, gasto(3, { foto: R }));
  await act(async () => { while (nav.sai(frente)); while (nav.chega(tras)); while (nav.avisa(tras)); });
  await fechar(frente);
  nav.abrirAba().localStorage.setItem('emp1_despesasAvulsas', JSON.stringify([gasto(1), gasto(2)]));
  await assentar();
  assert.deepEqual([tras.tela, noDisco()].map(l => registro(l, 3)?.foto), [R, R]);
});

/* Limpeza do mês, a pessoa restaura o backup e depois mexe na anotação: a foto que voltou não some de novo */
test('foto que saiu na limpeza do mês e voltou pelo backup fica', async () => {
  const P = foto('do mês'), { frente, tras } = await comecar('diario', [{ id: 1, obraId: 1, texto: 'choveu', foto: P }]);
  await fechar(tras);
  await age(frente, l => l.map(({ foto: _, ...r }) => r)); await assentar();
  assert.ok(!cheio(noDisco()), 'saiu');
  await muda(frente, 1, { foto: P }); await assentar();
  await muda(frente, 1, { texto: 'choveu muito' }); await assentar();
  assert.deepEqual([frente.tela, noDisco()].map(l => registro(l, 1).foto), [P, P]);
  assert.equal(registro((await reabrir()).tela, 1).foto, P);
});

/* Uma aba tira a foto e fecha; no mesmo instante a outra guarda a lista com ela. A anotação está no aparelho: a foto sai desta também */
test('foto tirada na aba que fecha sai da outra, mesmo que ela guarde a lista na mesma hora', async () => {
  for (const [campo, nada] of [['docCpf', null], ['foto', null]]) {
    const { frente, tras } = await comecar('trabalhadores', [{ id: 1, nome: 'Ana', [campo]: foto('dela') }, { id: 2, nome: 'Bia' }]);
    await muda(tras, 1, { [campo]: nada }); await muda(frente, 2, { nome: 'Bia Lima' });
    await act(async () => { while (nav.sai(tras)); while (nav.sai(frente)); });
    await fechar(tras); await assentar();
    assert.deepEqual([frente.tela, noDisco()].map(cheio), [false, false], campo);
    assert.ok(!cheio((await reabrir()).tela), `${campo}: ao abrir de novo`);
  }
});

test('uma aba só: a foto que outro aparelho mandou tirar sai do aparelho', async () => {
  for (const quando of ['já tinha', 'posta aqui', 'tirada com o app fechado']) {
    const { frente, tras } = await comecar('despesasAvulsas', [gasto(1, { foto: quando === 'posta aqui' ? '' : foto('dela') }), gasto(2)]);
    await fechar(tras);
    if (quando === 'posta aqui') { await muda(frente, 1, { foto: foto('dela') }); await assentar(); }
    if (quando === 'tirada com o app fechado') await fechar(frente);
    nuvem.docs.set('despesasAvulsas/1', gasto(1, { valor: 77 })); nuvem.ouvintes.forEach(nuvem.avisar);
    const aba = abertas[0] || await abrir('sozinha');
    await assentar();
    assert.deepEqual([aba.tela, noDisco()].map(l => [registro(l, 1).valor, registro(l, 1).foto]), [[77, ''], [77, '']], quando);
  }
});

/* Esta aba leu o aparelho e ainda não guardou nem ouve as outras: o aviso do que a outra grava nessa hora se perde */
for (const faz of ['põe', 'tira']) test(`a outra aba ${faz} a foto enquanto esta abre`, async () => {
  const P = foto('ficha'), ficha = f => [{ id: 1, nome: 'Ana', docCpf: f }], chaves = ['emp1__fotosTiradas', 'emp1_trabalhadores'], fim = faz === 'põe' ? P : null;
  const { frente, tras } = await comecar('trabalhadores', ficha(faz === 'põe' ? null : P)), antes = nav.disco.get(chaves[1]);
  await fechar(tras);
  await muda(frente, 1, { docCpf: fim }); await assentar(); await fechar(frente);
  const depois = chaves.map(c => nav.disco.get(c));
  nav.disco.delete(chaves[0]); nav.disco.set(chaves[1], antes);
  const nova = await abrir('nova', { aoLer: aba => {
    const outra = nav.abrirAba();
    chaves.forEach((c, i) => { if (depois[i]) outra.localStorage.setItem(c, depois[i]); });
    while (nav.sai(outra)); while (nav.chega(aba)); while (nav.avisa(aba));
  } });
  await assentar();
  assert.deepEqual([nova.tela, noDisco()].map(l => l[0].docCpf || null), [fim, fim]);
  assert.equal((await reabrir()).tela[0].docCpf || null, fim, 'ao abrir de novo');
});

/* Esta aba só viu o recibo na hora de guardar a lista dela por cima, e fecha antes de tratar o aviso. A nuvem trouxe a despesa a tempo */
test('recibo visto na hora de guardar vai com a despesa, mesmo que a aba feche antes do aviso', async () => {
  const R = foto('recibo 3'), { frente, tras } = await comecar('despesasAvulsas', [gasto(1), gasto(2)]);
  await cria(frente, gasto(3, { foto: R }));
  await act(async () => { while (nav.sai(frente)); while (nav.chega(tras)); });
  await fechar(frente);
  await muda(tras, 1, { valor: 5 }); await avisosDaNuvem(tras);
  assert.equal(registro((await reabrir()).tela, 3)?.foto, R);
  assert.equal(registro(noDisco(), 3)?.foto, R);
});

/* Três avisos tratados de uma vez, cada um com a cópia daquele instante. Os dois primeiros trazem fotos, e esta aba ainda não tem a ficha 3 */
test('fotos de vários avisos num desenho só da tela: a lista atrasada não vai por cima da ficha nova', async () => {
  const [A, B, C] = ['ana', 'bia', 'caio'].map(n => foto(n)), { frente, tras } = await comecar('trabalhadores', [{ id: 1, nome: 'Ana', docCpf: null }, { id: 2, nome: 'Bia', docCpf: null }]);
  await muda(frente, 1, { docCpf: A }); await muda(frente, 2, { docCpf: B }); await cria(frente, { id: 3, nome: 'Caio', docCpf: C });
  await acorda(tras, true);
  while (nav.sai(tras)); // o que ela tiver gravado
  assert.deepEqual(tras.tela.map(r => r.docCpf), [A, B]);
  assert.deepEqual(noDisco().map(r => r.docCpf), [A, B, C]);
  await fechar(frente); await assentar();
  assert.deepEqual([tras.tela, noDisco()].map(l => l.map(r => r.docCpf)), [[A, B, C], [A, B, C]]);
});

/* A outra pôs uma foto que esta ainda não mostrou, e a pessoa põe a dela aqui. O aviso chega antes, no mesmo instante, entre a tela mudar e
   a lista ser guardada, ou só depois. E a outra pode guardar a lista de novo por cima, sem ter visto */
test('foto posta por cima da que a outra aba acabou de pôr: fica a última', async () => {
  const V = foto('de lá'), N = foto('daqui');
  for (const quando of ['antes', 'junto', 'depois de a tela mudar', 'depois de guardar']) for (const porCima of [false, true]) for (const fecha of [false, true]) {
    const { frente, tras } = await comecar('trabalhadores', [{ id: 1, nome: 'Ana', docCpf: null }, { id: 2, nome: 'Bia', docCpf: null }]), avisa = () => { while (nav.avisa(tras)); };
    await muda(frente, 1, { docCpf: V });
    await act(async () => { while (nav.sai(frente)); while (nav.chega(tras)); if (quando === 'antes') avisa(); });
    if (quando === 'depois de a tela mudar') tras.aoPintar = avisa;
    await muda(tras, 1, { docCpf: N }, quando === 'junto' ? avisa : undefined, true);
    if (porCima) await muda(frente, 2, { nome: 'Bia Lima' });
    if (fecha) await fechar(frente);
    await act(async () => { while (nav.sai(tras)); while (nav.sai(frente)); });
    await assentar();
    const caso = `aviso ${quando}${porCima ? ', a outra guarda por cima' : ''}${fecha ? ' e fecha' : ''}`;
    for (const l of [...abertas.map(a => a.tela), noDisco(), (await reabrir()).tela, noDisco()]) assert.equal(registro(l, 1).docCpf, N, caso);
  }
});

/* O recibo da outra aba ainda esperava para aparecer aqui, porque a lista desta passou por cima dele no aparelho. A pessoa põe o dela, e a
   outra guarda de novo sem ter visto */
test('foto que esperava para aparecer não toma o lugar da que a pessoa pôs', async () => {
  const P = foto('de lá'), N = foto('daqui'), { frente, tras } = await comecar('despesasAvulsas', [gasto(1), gasto(2), gasto(3)]);
  await muda(frente, 1, { foto: P }); await muda(tras, 2, { valor: 22 });
  await act(async () => { while (nav.sai(frente)); while (nav.sai(tras)); while (nav.chega(tras)); while (nav.avisa(tras)); });
  assert.deepEqual([registro(tras.tela, 1).foto, registro(noDisco(), 1).foto], ['', '']);
  await muda(tras, 1, { foto: N }); await muda(frente, 3, { valor: 33 });
  await act(async () => { while (nav.sai(tras)); while (nav.sai(frente)); });
  assert.equal(registro(noDisco(), 1).foto, P, 'a outra guardou por cima');
  await assentar();
  assert.deepEqual([frente.tela, tras.tela, noDisco()].map(l => l.map(r => [r.foto, r.valor])), Array(3).fill([[N, 10], ['', 22], ['', 33]]));
});

/* Na outra aba a pessoa tira o recibo e põe outro. Esta já mostra o novo quando o "sem foto" do meio do caminho chega pela nuvem, bem na
   hora em que ela ia guardar outra coisa */
test('"sem foto" atrasado da nuvem no meio de uma gravação não tira o recibo novo', async () => {
  const Q = foto('novo'), { frente, tras } = await comecar('despesasAvulsas', [gasto(1, { foto: foto('velho') }), gasto(2)]);
  await muda(frente, 1, { foto: '' }); await muda(frente, 1, { foto: Q }); await avisosDasAbas();
  assert.equal(registro(tras.tela, 1).foto, Q);
  tras.aoPintar = () => nuvem.entregar(tras, true);
  await muda(tras, 2, { valor: 99 }); await assentar();
  assert.deepEqual([frente.tela, tras.tela, noDisco()].map(l => registro(l, 1).foto), [Q, Q, Q]);
  assert.equal(registro((await reabrir()).tela, 1).foto, Q);
});

test('relógio do computador acertado para trás: a foto posta de volta fica', async () => {
  const P = foto('ana'), { frente, tras } = await comecar('trabalhadores', [{ id: 1, nome: 'Ana', docCpf: P }]), agora = Date.now;
  await muda(frente, 1, { docCpf: null }); await assentar();
  Date.now = () => agora() - 864e5;
  try { await muda(frente, 1, { docCpf: P }); await assentar(); } finally { Date.now = agora; }
  assert.deepEqual([frente.tela, tras.tela, noDisco()].map(l => l[0].docCpf), [P, P, P]);
});

/* Todos os instantes em que o que a outra aba fez, e o que veio da nuvem, pode chegar enquanto a pessoa mexe aqui. São 11.664 casos: aqui
   passa uma amostra. INSTANTES=0/12, 1/12…: todos, em partes */
test('cada instante em que o aviso pode chegar enquanto a pessoa mexe: vale o que ela fez e o que a outra fez', async () => {
  const [V, N, X, Y] = ['antiga', 'nova', 'do 2', 'outra do 2'].map(n => foto(n)), [parte, partes] = (process.env.INSTANTES || '5/0').split('/').map(Number);
  const LISTAS = [['trabalhadores', 'docCpf', null, { nome: 'T' }, 'nome'], ['despesasAvulsas', 'foto', '', { descricao: 'D', valor: 10 }, 'descricao'], ['diario', 'foto', null, { texto: 'choveu', obraId: 1 }, 'texto']];
  const AQUI = ['troca', 'tira', 'põe', 'corrige', 'apaga', 'cria'], LA = ['guarda de novo', 'corrige o 2', 'põe no 2', 'troca no 2', 'tira do 2 e põe', 'cria o 4'];
  const QUANDO = ['antes', 'junto', 'depois de a tela mudar', 'depois de a tela mudar, com outra mudança na fila', 'um junto e os outros depois de a tela mudar, com outra mudança na fila', 'em seguida'], NUVEM = ['ainda não', 'antes', 'depois'], OUTRA = ['segue aberta', 'já fechou', 'fecha em seguida'];
  let conta = 0;
  for (const [nome, campo, nada, base, texto] of LISTAS) for (const aqui of AQUI) for (const la of LA) for (const quando of QUANDO) for (const daNuvem of NUVEM) for (const outra of OUTRA) for (const umAUm of [false, true]) {
    // Na amostra, mais dos casos em que já houve perda: foto trocada ou tirada, e o aviso entre a tela mudar e a lista ser guardada
    if (conta++ % (partes || (quando.startsWith('depois') && ['troca', 'tira'].includes(aqui) ? 13 : 137)) !== parte) continue;
    const caso = [nome, `aqui ${aqui}`, `lá ${la}`, `aviso ${quando}`, `nuvem ${daNuvem}`, `a outra ${outra}`, umAUm ? 'um a um' : 'cópia já nova'].join('; ');
    const { frente, tras } = await comecar(nome, [{ id: 1, ...base, [campo]: aqui === 'põe' ? nada : V }, { id: 2, ...base, [campo]: nada }]);
    const vale = new Map([[1, [base[texto], aqui === 'põe' ? '' : V]], [2, [base[texto], '']]]);
    if (la === 'guarda de novo') await guardaDeNovo(frente);
    if (la === 'corrige o 2') { await muda(frente, 2, { [texto]: 'de lá' }); vale.set(2, ['de lá', '']); }
    if (la === 'cria o 4') { await cria(frente, { id: 4, ...base, [campo]: X }); vale.set(4, [base[texto], X]); }
    for (const f of { 'põe no 2': [X], 'troca no 2': [X, Y], 'tira do 2 e põe': [X, nada, Y] }[la] || []) { await muda(frente, 2, { [campo]: f }); vale.set(2, [base[texto], f || '']); }
    while (nav.sai(frente));
    if (outra === 'já fechou') await fechar(frente);
    const chega = () => {
      if (daNuvem === 'antes') nuvem.entregar(tras);
      if (!umAUm) while (nav.chega(tras));
      do while (nav.avisa(tras)); while (nav.chega(tras));
      if (daNuvem === 'depois') nuvem.entregar(tras);
    };
    const soUm = () => { if (umAUm) nav.chega(tras); else while (nav.chega(tras)); nav.avisa(tras); };
    if (quando.includes('a tela mudar')) tras.aoPintar = () => { if (quando.endsWith('fila')) tras.mudar(l => [...l]); chega(); };
    const junto = quando === 'antes' || quando === 'junto' ? [chega, quando === 'junto'] : quando.startsWith('um junto') ? [soUm, true] : [];
    if (aqui === 'apaga') { await apaga(tras, 1, ...junto); vale.delete(1); }
    else if (aqui === 'cria') { await cria(tras, { id: 3, ...base, [campo]: N }, ...junto); vale.set(3, [base[texto], N]); }
    else if (aqui === 'corrige') { await muda(tras, 1, { [texto]: 'daqui' }, ...junto); vale.set(1, ['daqui', V]); }
    else { const f = aqui === 'tira' ? nada : N; await muda(tras, 1, { [campo]: f }, ...junto); vale.set(1, [base[texto], f || '']); }
    if (quando === 'em seguida') await act(async () => chega());
    if (outra === 'fecha em seguida') await fechar(frente);
    await assentar();
    const certo = [...vale].sort((x, y) => x[0] - y[0]), ler = l => l.map(r => [r.id, [r[texto], r[campo] || '']]).sort((x, y) => x[0] - y[0]);
    for (const [onde, l] of [...abertas.map(a => [a.nome, a.tela]), ['aparelho', noDisco()], ['ao abrir de novo', (await reabrir()).tela], ['aparelho, no fim', noDisco()]]) assert.deepEqual(ler(l), certo, `${onde}: ${caso}`);
    assert.deepEqual([...nuvem.docs].filter(([c]) => !/Campo\//.test(c)).map(([, d]) => [d.id, d[texto]]).sort((x, y) => x[0] - y[0]), certo.map(([id, [t]]) => [id, t]), `nuvem: ${caso}`);
  }
});

test('demonstração não usa nada disto', async () => {
  const { frente } = await comecar('despesasAvulsas', [gasto(1, { foto: foto('a') })]);
  frente.mod.setModoDemo(true);
  frente.mod.store.set('despesasAvulsas', [gasto(1)]);
  assert.equal(frente.vista.get('emp1_despesasAvulsas'), JSON.stringify([gasto(1)]));
  assert.equal(frente.vista.get('emp1__fotosTiradas') ?? null, null);
});

test('anotações de foto tirada: no máximo 300, e saem as mais antigas', async () => {
  const { frente, tras } = await comecar('despesasAvulsas', Array.from({ length: 320 }, (_, i) => gasto(i + 1, { foto: foto(`f${i}`) })));
  await fechar(tras);
  await act(async () => frente.mudar(l => l.map(r => ({ ...r, foto: '' })))); await assentar();
  assert.equal(tiradas().length, 300);
  assert.match(tiradas()[0], /^despesasAvulsas\|21\|foto\|\d+\.\w+$/);
  assert.match(tiradas().at(-1), /^despesasAvulsas\|320\|foto\|\d+\.\w+$/);
  assert.ok(!nav.disco.get('emp1__fotosTiradas').includes('data:'));
});

// ── Sorteio: ações nas duas abas com os avisos chegando em qualquer ordem ──
function sorteador(semente) { let s = semente >>> 0; return n => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor((s / 4294967296) * n); }; }

test('uma aba só: grava exatamente o texto que gravava antes', async () => {
  for (let semente = 1; semente <= 40; semente++) {
    const s = sorteador(semente * 7919);
    await comecar('despesasAvulsas', [gasto(1, { foto: foto('i') }), gasto(2)]);
    await fechar(abertas[1]);
    const [a] = abertas; let n = 10;
    a.aoGravar = (chave, valor) => { if (chave === 'emp1_despesasAvulsas') a.gravado = valor; };
    for (let i = 0; i < 12; i++) {
      const alvo = a.tela[s(a.tela.length || 1)]?.id, que = s(5);
      if (que === 0) await cria(a, gasto(++n, s(2) ? { foto: foto(`n${n}`) } : {}));
      else if (que === 1 && alvo) await muda(a, alvo, { foto: foto(`t${semente}.${i}`) });
      else if (que === 2 && alvo) await muda(a, alvo, { foto: '' });
      else if (que === 3 && alvo) await apaga(a, alvo);
      else if (alvo) await muda(a, alvo, { valor: i });
      if (s(2)) await assentar();
      if (a.gravado) assert.equal(a.gravado, JSON.stringify(a.tela), `semente ${semente}, passo ${i}`);
    }
  }
});

// SORTEIOS e DESDE: mais rodadas, à mão
const SORTEIOS = Number(process.env.SORTEIOS) || 45, DESDE = Number(process.env.DESDE) || 1;
const TIPOS = [
  { nome: 'despesasAvulsas', campo: 'foto', nada: '', outro: 'valor', novo: (id, foto) => gasto(id, { foto }), inicio: [gasto(1, { foto: foto('i') }), gasto(2), gasto(3, { foto: foto('j') })] },
  { nome: 'trabalhadores', campo: 'foto', nada: null, outro: 'diaria', novo: (id, foto) => ({ id, nome: `T${id}`, diaria: 100, foto }),
    inicio: [{ id: 1, nome: 'Ana', diaria: 90, foto: foto('i') }, { id: 2, nome: 'Bia', diaria: 80, foto: null }] },
  { nome: 'empresa', campo: 'logoBase64', nada: '', outro: 'cafe', inicio: { razaoSocial: 'Teste Ltda', cafe: 5, logoBase64: foto('i') } },
];
for (const [t, { nome, campo, nada, outro, novo, inicio }] of TIPOS.entries()) test(`sorteio com duas e três abas: a última ação da pessoa vale, no aparelho, nas telas e na nuvem: ${nome}`, async () => {
  for (let semente = DESDE + t; semente < DESDE + SORTEIOS; semente += TIPOS.length) {
    const s = sorteador(semente * 104729), aqui = `semente ${semente}`, uma = () => abertas[s(abertas.length)];
    await comecar(nome, inicio);
    if (s(3) === 0) { await abrir('terceira'); await assentar(); nuvem.envios.length = 0; }
    const ler = v => (Array.isArray(v) ? v : [{ id: 'empresa', ...v }]).map(r => [r.id, r[outro], r[campo] || '']).sort((x, y) => x[0] - y[0]);
    const vale = new Map(ler(noDisco()).map(([id, valor, f]) => [id, { valor, foto: f }]));
    const certo = () => [...vale].map(([id, v]) => [id, v.valor, v.foto]).sort((x, y) => x[0] - y[0]);
    // A foto tirada já saiu também pela nuvem (campo vazio): a versão "sem foto" que chega depois de uma foto nova a apaga, como entre dois aparelhos
    // Basta a pessoa estar vendo certo o registro em que mexe: a foto dos outros ainda pode estar a caminho
    const sabe = (a, id) => { const deste = l => JSON.stringify(l.find(r => r[0] === id)); return deste(ler(a.tela)) === deste(certo()) && [...nuvem.ouvintes].every(o => o.aba !== a || !o.fila.length); };
    // Entre uma ação e outra chega só uma parte dos avisos, em ordem sorteada. O que foi gravado chega ao aparelho antes da
    // próxima ação (leva um milésimo de segundo), também fora de ordem entre as abas
    const parte = async vezes => {
      for (let k = 0; k < vezes; k++) { const x = uma(), que = s(4); await act(async () => { [() => nav.sai(x), () => nav.chega(x), () => nav.avisa(x), () => nuvem.entregar(x, true)][que](); }); }
      while (nav.abas.some(a => a.saindo.length)) nav.sai(nav.abas[s(nav.abas.length)]);
    };
    // A que fecha já recebeu a nuvem: fechar no mesmo instante em que a outra criou um registro deixa a lista guardada sem ele até
    // a outra gravar de novo. É assim desde antes das fotos, e a aba não tem como saber se ele faltou ou se foi apagado
    // Duas não fecham no mesmo milésimo de segundo: a foto que só elas tinham pode estar a caminho de uma e já ter saído do aparelho pela outra
    let fechou = false;
    const assenta = async () => { await assentar(); fechou = false; };
    const fecha = async x => { if (fechou) await assenta(); await avisosDaNuvem(x); await fechar(x); while (nav.sai(x)); fechou = true; };
    let n = 100, acoes = 0;
    for (let i = 0; i < 10; i++) {
      const a = uma(), que = s(7);
      await parte(s(8));
      const ids = [...vale.keys()], alvo = ids[s(ids.length || 1)];
      if (que !== 6 && !sabe(a, que ? alvo : null)) await assenta(); // a pessoa age sobre o que está vendo
      // Metade das vezes os avisos das outras abas chegam no mesmo instante da ação, antes ou depois dela
      const avisos = () => { do while (nav.avisa(a)); while (nav.chega(a)); }, junto = [s(2) ? avisos : undefined, !!s(2)];
      // Ou entre a tela mudar e a lista ser guardada, com outra mudança da tela já na fila
      if (s(3) === 0) { const naFila = !!s(2), daNuvem = !!s(2); a.aoPintar = () => { if (naFila) a.mudar(l => (Array.isArray(l) ? [...l] : { ...l })); if (daNuvem) nuvem.entregar(a); avisos(); }; }
      if (que === 0 && novo) { const P = foto(`n${++n}`); await cria(a, novo(n, P), ...junto); vale.set(n, { foto: P, valor: novo(n, P)[outro] }); }
      else if (que === 1 && alvo) { const P = foto(`t${semente}.${i}`); await muda(a, alvo, { [campo]: P }, ...junto); vale.get(alvo).foto = P; }
      else if (que === 2 && alvo) { await muda(a, alvo, { [campo]: nada }, ...junto); vale.get(alvo).foto = ''; }
      else if (que === 3 && novo && ids.length > 1) { await apaga(a, alvo, ...junto); vale.delete(alvo); }
      else if (que === 4 && alvo) { await muda(a, alvo, { [outro]: 1000 + i }, ...junto); vale.get(alvo).valor = 1000 + i; }
      else if (que === 6) { await fecha(a); await abrir(`${a.nome}, de novo`); acoes--; }
      else { await guardaDeNovo(a); acoes--; }
      acoes++;
    }
    if (s(3) === 0) { await parte(s(4)); await fecha(uma()); }
    await assentar();
    for (const a of abertas) assert.deepEqual(ler(a.tela), certo(), `${a.nome}, ${aqui}`);
    assert.deepEqual([...nuvem.docs].filter(([c]) => !/Campo\//.test(c)).map(([, d]) => [d.id, d[outro]]).sort((x, y) => x[0] - y[0]), certo().map(([id, v]) => [id, v]), `nuvem, ${aqui}`);
    assert.ok(nuvem.envios.length <= acoes, `${nuvem.envios.length} envios para ${acoes} ações, ${aqui}`);
    assert.deepEqual(ler((await reabrir()).tela), certo(), `reaberto, ${aqui}`);
    assert.deepEqual(ler(noDisco()), certo(), `aparelho, ${aqui}`);
    assert.deepEqual(avisosDoApp, [], aqui);
  }
});
