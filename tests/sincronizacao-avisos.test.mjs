import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

/* useSyncColecao com os avisos da nuvem entregues à mão. No Firestore o aviso é montado antes e entregue depois: a pessoa pode
   mudar, apagar ou criar nesse meio tempo. Aqui cada teste escolhe a ordem, sem depender de tempo. Nada sai desta máquina. */
const w = new JSDOM('<div id="root"></div>', { url: 'https://exemplo.invalid/app/' }).window;
Object.assign(globalThis, { window: w, document: w.document, HTMLElement: w.HTMLElement, localStorage: w.localStorage, IS_REACT_ACT_ENVIRONMENT: true,
  MessageChannel: class { port1 = {}; port2 = { postMessage: () => setImmediate(() => this.port1.onmessage?.({})) }; } }); // o do Node seguraria o processo aberto
console.error = () => {};

let escuta = null, gravacoes = [];
const relogio = globalThis.setTimeout, desliga = globalThis.clearTimeout, tentativas = new Map(); // a espera de 10 s para tentar de novo, na mão
globalThis.setTimeout = (f, ms, ...a) => { if (ms !== 10000) return relogio(f, ms, ...a); const r = {}; tentativas.set(r, f); return r; };
globalThis.clearTimeout = r => { if (!tentativas.delete(r)) desliga(r); };
const id = caminho => Number(caminho.split('/').pop());
globalThis.__firestoreFalso = {
  getFirestore: () => ({}), collection: (_, ...p) => p.join('/'), doc: (_, ...p) => p.join('/'), query: alvo => alvo, where: () => null, or: () => null, deleteField: () => null,
  onSnapshot(_, opcoes, cb) { escuta = cb; return () => { if (escuta === cb) escuta = null; }; },
  writeBatch() {
    const op = {};
    return { set: (c, d) => Object.assign(op, { id: id(c), valor: d.valor }), delete: c => Object.assign(op, { id: id(c), valor: null }),
      commit: () => new Promise((ok, nao) => gravacoes.push({ ...op, ok, recusa: (code = 'permission-denied') => nao(Object.assign(new Error(code), { code })) })) };
  },
};
const pasta = await mkdtemp(join(tmpdir(), 'kmzero-sincro-')), saida = join(pasta, 'x.mjs');
await build({
  stdin: { resolveDir: fileURLToPath(new URL('../src/', import.meta.url)), loader: 'js', contents: `
    export { useSyncColecao } from './lib/cloudSync.js';
    export { setEmpresaId, setPerfilDados } from './lib/store.js';
    export { createElement, act, useState, useEffect, useLayoutEffect } from 'react';
    export { createRoot } from 'react-dom/client';` },
  bundle: true, format: 'esm', platform: 'node', outfile: saida, logLevel: 'error', define: { 'import.meta.env': '{}' },
  plugins: [{ name: 'nuvem-falsa', setup(b) {
    b.onResolve({ filter: /^firebase(\/.*)?$/ }, a => ({ path: a.path, namespace: 'falso' }));
    b.onLoad({ filter: /.*/, namespace: 'falso' }, a => ({ loader: 'js', contents: a.path === 'firebase/firestore' ? 'module.exports = globalThis.__firestoreFalso;' : 'module.exports = { getApp: () => ({}), getStorage: () => ({}) };' }));
    b.onLoad({ filter: /src[\\/]firebase\.js$/ }, () => ({ loader: 'js', contents: 'export const usuarioAtual = () => null;' }));
  } }],
});
const { useSyncColecao, setEmpresaId, setPerfilDados, createElement, act, useState, useEffect, useLayoutEffect, createRoot } = await import(pathToFileURL(saida).href);
test.after(() => rm(pasta, { recursive: true, force: true }));

setEmpresaId('emp1');
setPerfilDados({ firebaseUid: 'uDona', perfil: 'gestor', empresaId: 'emp1' });
let raiz = null, mudar = null, aoDesenhar = null, aoTocar = null;
function Tela() {
  const [itens, setItens] = useState(() => JSON.parse(localStorage.getItem('vales') || '[]'));
  mudar = setItens;
  useSyncColecao('adiantamentos', itens, setItens, true);
  useLayoutEffect(() => { aoDesenhar?.(); });
  useEffect(() => { localStorage.setItem('vales', JSON.stringify(itens)); }, [itens]);
  return createElement('button', { onClick: () => aoTocar?.() });
}
const vale = (n, valor, mais = {}) => ({ id: n, valor, ...mais });
const montado = (docs, { cache = false, fila = [] } = {}) => ({ metadata: { fromCache: cache }, docs: docs.map(d => ({ id: String(d.id), data: () => ({ ...d }), metadata: { hasPendingWrites: fila.includes(d.id) } })) });
const avisa = (docs, o) => act(async () => escuta(montado(docs, o)));
const troca = fn => act(async () => mudar(fn));
const naTela = () => JSON.parse(localStorage.getItem('vales')).map(v => [v.id, v.valor, ...(v.recibo ? ['recibo'] : [])]).sort((a, b) => a[0] - b[0]);
const enviados = () => gravacoes.map(g => [g.id, g.valor]);
const dezSegundos = () => act(async () => { const vez = [...tentativas.values()]; tentativas.clear(); vez.forEach(f => f()); });
const fechar = () => act(async () => { raiz?.unmount(); raiz = null; });
const abrir = () => act(async () => { raiz = createRoot(document.getElementById('root')); raiz.render(createElement(Tela)); });
async function comecar(...vales) {
  await fechar(); localStorage.clear(); gravacoes = []; aoDesenhar = null; tentativas.clear();
  await abrir(); await avisa(vales); gravacoes = [];
}

test('aviso atrasado não desfaz a edição nem manda o valor antigo de volta', async () => {
  await comecar(vale(1, 100));
  await troca(l => l.map(v => vale(v.id, 150)));
  await avisa([vale(1, 100), vale(9, 70)]); // montado antes da edição, com o vale que outro aparelho acabou de lançar
  assert.deepEqual(naTela(), [[1, 150], [9, 70]]);
  await avisa([vale(1, 150), vale(9, 70)], { fila: [1] });
  await avisa([vale(1, 180), vale(9, 70)]); // depois disso o que vem de outro aparelho volta a valer
  assert.deepEqual(naTela(), [[1, 180], [9, 70]]);
  assert.deepEqual(enviados(), [[1, 150]]);
});

test('aviso atrasado não traz de volta o que foi apagado, nem o que foi criado e apagado em seguida', async () => {
  await comecar(vale(1, 100), vale(2, 200));
  await troca(l => l.filter(v => v.id !== 2));
  await troca(l => [...l, vale(3, 300)]);
  await troca(l => l.filter(v => v.id !== 3));
  await avisa([vale(1, 100), vale(2, 200)]);                         // montado antes de tudo
  await avisa([vale(1, 100), vale(3, 300)], { fila: [3] });          // montado antes de apagar o 3
  await avisa([vale(1, 100)], { cache: true });                      // o sinal caiu: aviso do cache não tira nada da lista
  assert.deepEqual(naTela(), [[1, 100]]);
  assert.deepEqual(enviados(), [[2, null], [3, 300], [3, null]]);
});

test('recibo do vale recém-lançado continua no aparelho quando chega um aviso montado antes dele', async () => {
  await comecar(vale(1, 100));
  await troca(l => [...l, vale(2, 200, { recibo: 'data:image/png;base64,AAAA' })]);
  await avisa([vale(1, 100)]);
  gravacoes[0].ok();
  await avisa([vale(1, 100), vale(2, 200)]);
  assert.deepEqual(naTela(), [[1, 100], [2, 200, 'recibo']]);
});

test('aviso que chega antes de a tela redesenhar não engole a mudança', async () => {
  await comecar(vale(1, 100), vale(2, 200));
  await act(async () => {
    mudar(l => l.filter(v => v.id !== 2).map(v => vale(v.id, 150)));
    escuta(montado([vale(1, 100), vale(2, 200), vale(9, 70)])); // só o 9 é novidade
  });
  assert.deepEqual(naTela(), [[1, 150], [9, 70]]);
  assert.deepEqual(enviados(), [[1, 150], [2, null]]);
});

test('dois avisos seguidos: o aparelho não manda o dado velho por cima do novo', async () => {
  await comecar(vale(1, 100));
  await fechar(); await abrir();
  aoDesenhar = () => { aoDesenhar = null; escuta(montado([vale(1, 900)])); }; // o do servidor chega assim que a tela mostra o do cache
  await avisa([vale(1, 100), vale(2, 5)], { cache: true });
  assert.equal(naTela()[0][1], 900);
  assert.deepEqual(enviados(), []);
});

test('sem banco local no aparelho, vale lançado e não confirmado não se perde ao fechar o app', async () => {
  await comecar(vale(1, 100));
  await troca(l => [...l, vale(2, 200)]);
  await avisa([vale(1, 100), vale(2, 200)], { fila: [2] }); // o servidor ainda não respondeu
  await fechar(); await abrir();                            // a fila se perdeu
  await avisa([vale(1, 100)]);
  assert.deepEqual(naTela(), [[1, 100], [2, 200]]);
  assert.deepEqual(enviados(), [[2, 200], [2, 200]]);
  // confirmado: se sumir da nuvem com o app fechado, foi apagado em outro aparelho
  await avisa([vale(1, 100), vale(2, 200)], { fila: [2] });
  await act(async () => gravacoes[1].ok());
  await fechar(); await abrir(); await avisa([vale(1, 100)]);
  assert.deepEqual(naTela(), [[1, 100]]);
  assert.equal(gravacoes.length, 2);
});

test('sem banco local, o que o servidor já confirmou conta como visto mesmo com outro ainda a caminho', async () => {
  await comecar(vale(1, 100));
  await troca(l => [...l, vale(2, 200), vale(3, 300)]);
  await avisa([vale(1, 100), vale(2, 200), vale(3, 300)], { fila: [2, 3] });
  await act(async () => gravacoes[0].ok()); // o 3 ficou esperando sinal, e o app fechou
  await fechar(); await abrir();
  await avisa([vale(1, 100)]);              // com ele fechado, outro aparelho apagou o 2
  assert.deepEqual(naTela(), [[1, 100], [3, 300]]);
  assert.deepEqual(enviados(), [[2, 200], [3, 300], [3, 300]]);
});

test('edição recusada volta para o que está na nuvem e não é reenviada', async () => {
  await comecar(vale(1, 100));
  await troca(l => l.map(v => vale(v.id, 150)));
  await avisa([vale(1, 150)], { fila: [1] });
  await act(async () => gravacoes[0].recusa());
  await avisa([vale(1, 100)]);
  assert.deepEqual(naTela(), [[1, 100]]);
  assert.deepEqual(enviados(), [[1, 150]]);
});

test('toque que passa na frente do aviso não sobe o valor velho dos outros registros', async () => {
  await comecar(vale(1, 100), vale(5, 500));
  globalThis.IS_REACT_ACT_ENVIRONMENT = false; // sem act: o React agenda como no navegador, e o toque sai antes do aviso
  aoTocar = () => mudar(l => [...l, vale(10, 10)]);
  escuta(montado([vale(1, 900), vale(9, 70)])); // outro aparelho mudou o 1, apagou o 5 e lançou o 9
  document.querySelector('button').click();
  await new Promise(r => relogio(r, 60));
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  assert.deepEqual(naTela(), [[1, 900], [9, 70], [10, 10]]);
  assert.deepEqual(enviados(), [[10, 10]]);
});

test('lista trocada inteira no mesmo instante não esconde o que acabou de chegar', async () => {
  await comecar(vale(1, 100));
  await act(async () => { escuta(montado([vale(1, 100), vale(9, 70)])); mudar([vale(1, 100), vale(10, 10)]); });
  await avisa([vale(1, 100), vale(9, 70), vale(10, 10)], { fila: [10] });
  assert.deepEqual(naTela(), [[1, 100], [9, 70], [10, 10]]);
  assert.deepEqual(enviados(), [[10, 10]]);
});

test('dois registros com o mesmo código: sobe o último e não fica regravando', async () => {
  await comecar(vale(1, 100));
  await troca(l => [...l, vale(2, 200), vale(2, 250)]);
  await avisa([vale(1, 100), vale(2, 250)], { fila: [2] });
  await act(async () => gravacoes[0].ok());
  await avisa([vale(1, 100), vale(2, 250)]);
  assert.deepEqual(enviados(), [[2, 250]]);
  assert.deepEqual(naTela(), [[1, 100], [2, 250]]);
});

test('aparelho que não conseguiu guardar tenta de novo, sem desfazer a edição', async () => {
  await comecar(vale(1, 100), vale(2, 200));
  await troca(l => l.map(v => v.id === 1 ? vale(1, 150) : v));
  await act(async () => gravacoes[0].recusa('unavailable')); // o banco do aparelho falhou: nada foi para a fila
  await avisa([vale(1, 100), vale(2, 222)]);
  assert.deepEqual(naTela(), [[1, 150], [2, 222]]);
  assert.deepEqual(enviados(), [[1, 150], [1, 150]]);        // a passada do aviso já tentou de novo
  await act(async () => gravacoes[1].recusa('unavailable'));
  await dezSegundos();                                       // e, sem aviso nenhum, tenta sozinho
  assert.deepEqual(enviados(), [[1, 150], [1, 150], [1, 150]]);
  await avisa([vale(1, 150), vale(2, 222)], { fila: [1] });
  await act(async () => gravacoes[2].ok());
  await avisa([vale(1, 180), vale(2, 222)]);
  assert.deepEqual(naTela(), [[1, 180], [2, 222]]);
  assert.equal(gravacoes.length, 3);
});

test('memória do aparelho cheia: as tentativas não se multiplicam', async () => {
  await comecar(vale(1, 100), vale(2, 200), vale(3, 300));
  await troca(l => l.map(v => vale(v.id, v.valor + 50)));
  for (const total of [3, 6, 9]) {
    assert.equal(gravacoes.length, total);
    for (const g of gravacoes.slice(-3)) await act(async () => g.recusa('unavailable'));
    assert.equal(tentativas.size, 1); // uma para todos: com uma por registro eram 3, depois 9, depois 27
    await dezSegundos();
  }
  assert.deepEqual(naTela(), [[1, 150], [2, 250], [3, 350]]);
});

test('registro novo que o aparelho não guardou continua na lista quando a permissão da pessoa muda', async () => {
  const perfil = mais => setPerfilDados({ firebaseUid: 'uDona', perfil: 'gestor', empresaId: 'emp1', ...mais });
  for (const falhaAntes of [true, false]) {
    perfil(); await comecar(vale(1, 100));
    await troca(l => [...l, vale(2, 200, { recibo: 'data:image/png;base64,AAAA' })]);
    const falha = () => act(async () => gravacoes[0].recusa('unavailable'));
    if (falhaAntes) await falha();
    perfil({ obraId: 7 }); await troca(l => [...l]); // a tela redesenha e a escuta recomeça
    if (!falhaAntes) await falha();
    await avisa([vale(1, 100)]);
    assert.deepEqual(naTela(), [[1, 100], [2, 200, 'recibo']]);
    await act(async () => gravacoes.at(-1).ok()); // o aparelho voltou a guardar
    await avisa([vale(1, 110), vale(2, 200)]);
    assert.deepEqual(naTela(), [[1, 110], [2, 200, 'recibo']]);
    assert.equal(gravacoes.length, falhaAntes ? 3 : 2);
  }
  perfil();
});

test('lançado em outra aba do mesmo navegador conta como visto: apagado depois em outro aparelho, não volta', async () => {
  await comecar(vale(1, 100));
  await avisa([vale(1, 100), vale(9, 900)], { fila: [9] }); // a outra aba enviou; a confirmação não gera aviso aqui
  await fechar(); await abrir();
  await avisa([vale(1, 100)]);
  assert.deepEqual(naTela(), [[1, 100]]);
  assert.deepEqual(enviados(), []);
});

test('apagado sem sinal e devolvido pelo backup sobe de novo; exclusão recusada volta para a tela', async () => {
  for (const recusada of [false, true]) {
    await comecar(vale(1, 100), vale(2, 200));
    await fechar(); await abrir();
    await avisa([vale(1, 100), vale(2, 200)], { cache: true }); // aberto sem sinal, com tudo guardado aqui
    await troca(l => l.filter(v => v.id !== 2));
    await avisa([vale(1, 100)], { cache: true });
    if (recusada) {
      await act(async () => gravacoes[0].recusa());
      await avisa([vale(1, 100), vale(2, 200)]);
    } else {
      await act(async () => gravacoes[0].ok());                 // subiu; sem outra novidade, não vem aviso
      await troca(l => [...l, vale(2, 200)]);                   // Restaurar backup
      await avisa([vale(1, 100), vale(2, 200)], { fila: [2] });
    }
    assert.deepEqual(naTela(), [[1, 100], [2, 200]]);
    assert.deepEqual(enviados(), recusada ? [[2, null]] : [[2, null], [2, 200]]);
  }
});

test('apagado em outro aparelho não volta para a nuvem se o app fechar antes de gravar a lista sem ele', async () => {
  await comecar(vale(1, 100), vale(2, 50));
  const antes = localStorage.getItem('vales');
  await avisa([vale(2, 50)]);
  await fechar(); localStorage.setItem('vales', antes); // fechou entre o aviso e a gravação da lista nova
  await abrir(); await avisa([vale(2, 50)], { cache: true });
  await avisa([vale(2, 50)]);
  assert.deepEqual(naTela(), [[2, 50]]);
  assert.deepEqual(enviados(), []);
  // devolvido pelo backup, volta a contar como lançado aqui, mesmo se a fila se perder ao fechar
  await avisa([]); await troca(l => [...l, vale(2, 50)]);
  await fechar(); await abrir(); await avisa([]);
  assert.deepEqual(naTela(), [[2, 50]]);
  assert.deepEqual(enviados(), [[2, 50], [2, 50]]);
});

test('foto que só existe neste aparelho não devolve o registro para a nuvem, por cima do que outro aparelho mudou ou apagou', async () => {
  const guardada = campo => JSON.parse(localStorage.getItem('vales'))[0]?.[campo];
  for (const campo of ['foto', 'fotoCupom', 'docCtps', 'docCpf', 'docComprov']) { // na ficha e no cupom o campo sem foto é null
    const semFoto = { [campo]: null }, comFoto = { [campo]: 'data:image/jpeg;base64,AAAA' };
    await comecar(vale(1, 100, semFoto), vale(2, 200, semFoto));
    await troca(l => l.map(v => ({ ...v, ...comFoto })));
    await avisa([vale(1, 180, semFoto), vale(2, 200, semFoto)]);   // outro aparelho mudou o 1
    await avisa([vale(1, 190, semFoto)]);                          // mudou de novo, e apagou o 2
    assert.deepEqual(naTela(), [[1, 190]], campo);
    assert.equal(guardada(campo), comFoto[campo], 'a foto continua aqui');
    await fechar(); await abrir(); await avisa([vale(1, 190, semFoto)], { cache: true }); await avisa([vale(1, 190, semFoto)]);
    await troca(l => l.map(v => ({ ...v, ...semFoto })));          // a pessoa tira a foto
    await avisa([vale(1, 195, semFoto)]);
    assert.equal(guardada(campo), null);
    assert.deepEqual(enviados(), [], `${campo}: nada do registro mudou aqui`);
    await troca(l => l.map(v => ({ ...v, ...comFoto, valor: 300 }))); // agora sim
    assert.deepEqual(enviados(), [[1, 300]], campo);
  }
});
