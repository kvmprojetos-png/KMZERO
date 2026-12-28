/* Telas reais no jsdom, compiladas com esbuild, sem Firebase nem rede. prepararTelas(`export { TelaX } from './screens/x.jsx';`)
   devolve T (as telas) e as mãos do teste: montar, clicar, mudar, texto, botoes, pdf... */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

export async function prepararTelas(telas) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://exemplo.invalid/app/' });
  const w = dom.window;
  const avisos = [];
  Object.assign(globalThis, {
    window: w, document: w.document, HTMLElement: w.HTMLElement, localStorage: w.localStorage, FileReader: w.FileReader,
    getComputedStyle: w.getComputedStyle.bind(w), IS_REACT_ACT_ENVIRONMENT: true,
    confirm: m => { avisos.push(m); return true; }, alert: m => { avisos.push(m); },
    ResizeObserver: class { observe() {} disconnect() {} unobserve() {} },
    // O act do React abre um MessageChannel por chamada e não fecha: o de verdade seguraria o processo do teste
    MessageChannel: class { port1 = {}; port2 = { postMessage: () => setImmediate(() => this.port1.onmessage?.({})) }; },
  });
  w.confirm = globalThis.confirm; w.alert = globalThis.alert; w.scrollTo = () => {};
  w.matchMedia = globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  w.HTMLElement.prototype.scrollIntoView = () => {};

  const pasta = await mkdtemp(join(tmpdir(), 'kmzero-telas-'));
  const saida = join(pasta, 'telas.mjs');
  await build({
    stdin: { resolveDir: fileURLToPath(new URL('../../src/', import.meta.url)), loader: 'js', contents: `${telas}
      export { createElement, act } from 'react';
      export { createRoot } from 'react-dom/client';` },
    bundle: true, format: 'esm', platform: 'node', outfile: saida, jsx: 'automatic', logLevel: 'error',
    define: { 'import.meta.env': '{}', __APP_VERSION__: '"teste"' },
    loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.css': 'empty' },
    plugins: [{ name: 'sem-nuvem', setup(b) {
      b.onResolve({ filter: /^(firebase(\/.*)?|recharts)$/ }, a => ({ path: a.path, namespace: 'vazio' }));
      b.onLoad({ filter: /.*/, namespace: 'vazio' }, () => ({ contents: 'module.exports = {};', loader: 'js' }));
      b.onLoad({ filter: /src[\\/]firebase\.js$/ }, async a => {
        const nomes = new Set([...(await readFile(a.path, 'utf8')).matchAll(/export (?:const|let|async function|function) (\w+)/g)].map(m => m[1]));
        ['auth', 'db', 'firebaseApp', 'firebaseConfig'].forEach(n => nomes.add(n));
        return { contents: [...nomes].map(n => `export const ${n} = null;`).join('\n'), loader: 'js' };
      });
    } }],
  });
  const T = await import(pathToFileURL(saida).href);
  const { act } = T;
  let raiz;
  const espera = ms => act(async () => new Promise(r => setTimeout(r, ms)));
  const texto = () => document.body.textContent;
  const botoes = re => [...document.querySelectorAll('button')].filter(b => re.test(b.textContent));
  return {
    T, avisos, espera, texto, botoes,
    async montar(Tela, props) {
      if (raiz) await act(async () => raiz.unmount());
      avisos.length = 0;
      raiz = T.createRoot(document.getElementById('root'));
      const desenhar = p => act(async () => raiz.render(T.createElement(Tela, p)));
      await desenhar(props);
      return desenhar;
    },
    async clicar(re) {
      const b = botoes(re)[0];
      assert.ok(b, `botão ${re} não está na tela`);
      await act(async () => b.click());
      await espera(5);
    },
    async mudar(el, valor) {
      assert.ok(el, 'campo não está na tela');
      const Tipo = { SELECT: w.HTMLSelectElement, TEXTAREA: w.HTMLTextAreaElement }[el.tagName] || w.HTMLInputElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(Tipo.prototype, 'value').set.call(el, valor);
        el.dispatchEvent(new w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      });
    },
    seletorCom: re => [...document.querySelectorAll('select')].filter(s => [...s.options].some(o => re.test(o.textContent))).pop(),
    // O texto do último documento gerado (folha, RDO...), já fechado o visualizador
    documento() {
      const html = w.__kmzeroUltimoDocumento?.html;
      w.__kmzeroUltimoDocumento = null;
      document.getElementById('km-doc-viewer')?.remove();
      assert.ok(html, 'nenhum documento foi gerado');
      return new JSDOM(html).window.document;
    },
    async fechar() {
      if (raiz) await act(async () => raiz.unmount());
      w.close();
      await rm(pasta, { recursive: true, force: true });
    },
  };
}
