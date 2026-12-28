/* O app inteiro no jsdom, logado como dono, contra o Firestore em memória (firestoreFalso.mjs). Nada sai desta máquina.
   prepararApp(`export { TelaX } from './screens/x.jsx';`) devolve preparar (servidor + aparelho), abrir e fechar o app, clicar,
   escrever, local... e, em T, as telas pedidas, que o teste também pode montar sozinhas. Uma chamada por arquivo de teste. */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { EMAIL_DEV } from '../../src/components/menuGrupos.js';
import { nuvem, rede, sdk } from './firestoreFalso.mjs';

export const E = 'empresas/emp1';
export const DONO = { nome: 'Dona', email: EMAIL_DEV, perfil: 'gestor', acessos: null, ativo: true, empresaId: 'emp1' }; // telas do desenvolvedor também

export async function prepararApp(telas = '') {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://exemplo.invalid/app/' }), w = dom.window;
  const avisos = [], perguntas = [], erros = [], pedidos = [];
  const rota = { atender: async () => ({ ok: false, status: 404, json: async () => ({}) }) }; // o teste troca para responder às funções do servidor
  Object.assign(globalThis, {
    window: w, document: w.document, HTMLElement: w.HTMLElement, localStorage: w.localStorage, sessionStorage: w.sessionStorage, location: w.location, history: w.history,
    FileReader: w.FileReader, getComputedStyle: w.getComputedStyle.bind(w), IS_REACT_ACT_ENVIRONMENT: true, __firestoreFalso: sdk,
    confirm: m => { perguntas.push(m); return true; }, alert: m => { avisos.push(m); },
    ResizeObserver: class { observe() {} disconnect() {} unobserve() {} },
    MessageChannel: class { port1 = {}; port2 = { postMessage: () => setImmediate(() => this.port1.onmessage?.({})) }; },
    fetch: async (url, o = {}) => { pedidos.push({ url, o }); return rota.atender(url, o); },
  });
  // Prazos longos do app não seguram o processo depois do último teste
  const relogio = globalThis.setTimeout;
  globalThis.setTimeout = (f, ms, ...a) => { const t = relogio(f, ms, ...a); if (ms >= 8000) t.unref(); return t; };
  w.confirm = globalThis.confirm; w.alert = globalThis.alert; w.scrollTo = () => {}; w.fetch = globalThis.fetch;
  w.matchMedia = globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  console.error = (...a) => { erros.push(a.map(String).join(' ')); };

  const pasta = await mkdtemp(join(tmpdir(), 'kmzero-app-')), saida = join(pasta, 'app.mjs');
  await build({
    stdin: { resolveDir: fileURLToPath(new URL('../../src/', import.meta.url)), loader: 'js', contents: `
      export { default as App } from './KMZeroApp.jsx'; ${telas}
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
  const T = await import(pathToFileURL(saida).href), { act } = T;
  const espera = ms => act(async () => new Promise(r => setTimeout(r, ms)));
  async function ate(cond, oque) {
    for (let i = 0; i < 150; i++) { if (await cond()) return; await espera(20); }
    assert.fail(`não aconteceu: ${oque}\n${erros.slice(-3).join('\n').slice(0, 600)}`);
  }
  const local = chave => JSON.parse(localStorage.getItem(`emp1_${chave}`) || 'null');
  const texto = () => document.body.textContent;
  const botao = re => [...document.querySelectorAll('button,a,[role=button]')].find(b => re.test(b.textContent.trim()));
  let raiz = null;
  async function fecharTela() { if (raiz) await act(async () => raiz.unmount()); raiz = null; document.getElementById('km-confirm-overlay')?.remove(); await espera(5); }
  async function montar(Tela, props) {
    await fecharTela();
    [avisos, perguntas].forEach(l => { l.length = 0; });
    raiz = T.createRoot(document.getElementById('root'));
    const desenhar = p => act(async () => raiz.render(T.createElement(Tela, p)));
    await desenhar(props);
    return desenhar;
  }
  /* Aparelho com a sessão já aberta; semente = documentos no servidor, noAparelho = o que está no localStorage */
  async function preparar(semente = {}, noAparelho = {}) {
    await fecharTela();
    Object.assign(nuvem, { servidor: new Map(), cache: new Map(), pendente: new Map(), fila: [], online: true, recusa: () => false });
    nuvem.ouvintes.clear();
    erros.length = pedidos.length = 0;
    localStorage.clear(); w.sessionStorage.clear();
    const docs = { 'usuarios/uDona': DONO, [E]: { gestorUid: 'uDona', razaoSocial: 'Teste' }, [`${E}/obras/1`]: { id: 1, nome: 'Obra A', local: 'X', status: 'Ativa' }, ...semente };
    Object.entries(docs).forEach(([c, d]) => nuvem.servidor.set(c, structuredClone(d)));
    rede(true);
    localStorage.setItem('_kmzero_empresaId', 'emp1');
    Object.entries({ usuarioLogado: { ...DONO, id: 'uDona', firebaseUid: 'uDona' }, ...noAparelho }).forEach(([k, v]) => localStorage.setItem(`emp1_${k}`, JSON.stringify(v)));
    await montar(T.App, {});
    await ate(() => local('pedidos') && nuvem.ouvintes.size > 10, 'app aberto e ligado à nuvem');
    await espera(60);
  }
  return {
    T, avisos, perguntas, erros, pedidos, rota, act, espera, ate, local, texto, botao, montar, preparar, fecharTela,
    noServidor: caminho => nuvem.servidor.get(`${E}/${caminho}`),
    async clicar(re) {
      await ate(() => botao(re), `botão ${re} na tela`);
      await act(async () => botao(re).click());
      await espera(10);
    },
    async escrever(el, valor) {
      assert.ok(el, 'campo não está na tela');
      const Tipo = { SELECT: w.HTMLSelectElement, TEXTAREA: w.HTMLTextAreaElement }[el.tagName] || w.HTMLInputElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(Tipo.prototype, 'value').set.call(el, valor);
        el.dispatchEvent(new w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      });
    },
    async encerrar() { await fecharTela(); w.close(); await rm(pasta, { recursive: true, force: true }); },
  };
}
