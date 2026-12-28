import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import {
  numeroBR, valorDigitado, saldoDoVale, descontadoDoVale, valesDaFolha, descontarVales,
  aplicarDescontosVales, desfazerDescontosDaFolha,
} from '../src/lib/folha.js';

/* Bugs graves 1 a 7 da varredura de dez/2026 (fechamento do dia, folha e vales).
   As telas são as reais, compiladas com esbuild e usadas no jsdom; dados fictícios, sem Firebase nem rede.
   Bugs 8 a 10 (nuvem): bugs-graves-nuvem.test.mjs. */

const dom = new JSDOM('<div id="root"></div>', { url: 'https://exemplo.invalid/app/' });
const w = dom.window;
const avisos = [];
Object.assign(globalThis, {
  window: w, document: w.document, HTMLElement: w.HTMLElement, localStorage: w.localStorage, FileReader: w.FileReader,
  IS_REACT_ACT_ENVIRONMENT: true, confirm: m => { avisos.push(m); return true; }, alert: m => { avisos.push(m); },
  ResizeObserver: class { observe() {} disconnect() {} unobserve() {} },
});
w.confirm = globalThis.confirm; w.alert = globalThis.alert; w.scrollTo = () => {};
w.matchMedia = globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
w.HTMLElement.prototype.scrollIntoView = () => {};
// O act do React abre um MessageChannel por chamada e não fecha: o de verdade seguraria o processo do teste
globalThis.MessageChannel = class { port1 = {}; port2 = { postMessage: () => setImmediate(() => this.port1.onmessage?.({})) }; };
// Foto falsa que demora a carregar: abre a janela em que o segundo toque gerava outro RDO
globalThis.Image = w.Image = class { width = 100; height = 100; set src(_) { setTimeout(() => this.onload?.(), 120); } };
w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_, k) => k === 'measureText' ? () => ({ width: 10 }) : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,AA==';

const pasta = await mkdtemp(join(tmpdir(), 'kmzero-telas-'));
const saida = join(pasta, 'telas.mjs');
await build({
  stdin: { resolveDir: new URL('../src/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), loader: 'js', contents: `
    export { FluxoEncarregado, TelaFolhaQuinzenal } from './screens/presenca.jsx';
    export { TelaEquipe } from './screens/equipe.jsx';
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
test.after(async () => {
  if (raiz) await act(async () => raiz.unmount());
  w.close();
  await rm(pasta, { recursive: true, force: true });
});

const { act } = T;
const espera = ms => act(async () => new Promise(r => setTimeout(r, ms)));
let raiz;
async function montar(Tela, props) {
  if (raiz) await act(async () => raiz.unmount());
  avisos.length = 0;
  raiz = T.createRoot(document.getElementById('root'));
  const desenhar = p => act(async () => raiz.render(T.createElement(Tela, p)));
  await desenhar(props);
  return desenhar;
}
const texto = () => document.body.textContent;
const botoes = re => [...document.querySelectorAll('button')].filter(b => re.test(b.textContent));
async function clicar(re) {
  const b = botoes(re)[0];
  assert.ok(b, `botão ${re} não está na tela`);
  await act(async () => b.click());
  await espera(5);
}
async function mudar(el, valor) {
  const Tipo = { SELECT: w.HTMLSelectElement, TEXTAREA: w.HTMLTextAreaElement }[el.tagName] || w.HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(Tipo.prototype, 'value').set.call(el, valor);
    el.dispatchEvent(new w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
const seletorCom = re => [...document.querySelectorAll('select')].filter(s => [...s.options].some(o => re.test(o.textContent))).pop();

const OBRAS = [{ id: 1, nome: 'Obra A', local: 'X', status: 'Ativa' }, { id: 2, nome: 'Obra B', local: 'Y', status: 'Ativa' }];
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const HOJE = iso(new Date());

// ── 1 e 2: fechamento do dia ────────────────────────────────
async function abrirDia(extra = {}) {
  const r = { rdos: [] };
  await montar(T.FluxoEncarregado, {
    obra: OBRAS[0], trabalhadores: [{ id: 10, nome: 'Ana', cargo: 'Pedreiro', obraId: 1 }, { id: 11, nome: 'Bia', cargo: 'Servente', obraId: 1 }],
    equips: [], ativos: [], abastecimentos: [], pedidos: [], diario: [], usuario: { nome: 'Enc', perfil: 'encarregado', obraId: 1 }, empresa: {},
    historico: {}, rdosEmitidos: [], fotosObras: [], onBack() {}, onSavePresencas(p) { r.salvas = { ...p }; },
    onAutoEmitirRDO: x => r.rdos.push(x), onSalvarFotoObra() {}, ...extra,
  });
  return r;
}
async function irAteOFim() {
  for (let i = 0; i < 6 && !document.querySelector('textarea'); i++) {
    await act(async () => [...document.querySelectorAll('button')].pop().click());
  }
  assert.ok(document.querySelector('textarea'), 'chegou na etapa do relato');
}

test('1: reabrir o fechamento do dia mantém falta, atestado e horas já lançados', async () => {
  const lancado = { 10: 'Falta', 11: 'Meia' };
  const r = await abrirDia({
    historico: { [HOJE]: lancado },
    rdosEmitidos: [{ id: 900, numero: 7, obraId: 1, dataIso: HOJE, data: new Date().toLocaleDateString('pt-BR'), presencas: lancado, horasTrabalhadas: { 10: 0, 11: 3 }, relatoDia: 'Relato já salvo do dia de hoje, com bastante texto.' }],
  });
  await clicar(/CONFIRMAR PRESENÇA/);
  assert.equal(r.salvas[10], 'Falta');
  assert.equal(r.salvas[11], 'Meia');
  await irAteOFim();
  await clicar(/FINALIZAR DIA/);
  await clicar(/^CONFIRMAR$/);
  await espera(60);
  assert.equal(r.rdos.length, 1);
  assert.equal(r.rdos[0].numero, 7, 'atualiza o mesmo RDO');
  assert.equal(r.rdos[0].presencas[10], 'Falta');
  assert.equal(r.rdos[0].presencas[11], 'Meia');
  assert.equal(r.rdos[0].horasTrabalhadas[11], 3);
});

test('1: presença que chega da nuvem com a tela aberta entra, e a escolha feita aqui vence', async () => {
  const r = {};
  const props = {
    obra: OBRAS[0], trabalhadores: [{ id: 10, nome: 'Ana', cargo: 'Pedreiro', obraId: 1 }], equips: [], ativos: [], abastecimentos: [], pedidos: [], diario: [],
    usuario: { nome: 'Enc', perfil: 'encarregado', obraId: 1 }, empresa: {}, historico: {}, rdosEmitidos: [], fotosObras: [],
    onBack() {}, onSavePresencas(p) { r.salvas = { ...p }; }, onAutoEmitirRDO() {}, onSalvarFotoObra() {},
  };
  const desenhar = await montar(T.FluxoEncarregado, props);
  await desenhar({ ...props, historico: { [HOJE]: { 10: 'Atestado' } } });
  await clicar(/CONFIRMAR PRESENÇA/);
  assert.equal(r.salvas[10], 'Atestado');
});

test('2: finalizar duas vezes seguidas gera um RDO só', async () => {
  const r = await abrirDia();
  await clicar(/CONFIRMAR PRESENÇA/);
  const arquivo = document.querySelector('input[type=file]');
  assert.ok(arquivo, 'etapa de fotos');
  Object.defineProperty(arquivo, 'files', { value: [new w.File(['x'], 'a.jpg', { type: 'image/jpeg' })] });
  await act(async () => arquivo.dispatchEvent(new w.Event('change', { bubbles: true })));
  await espera(300);
  await irAteOFim();
  await mudar(document.querySelector('textarea'), 'Assentamos piso no bloco B durante o dia todo.');
  await clicar(/FINALIZAR DIA/);
  const confirmar = botoes(/^CONFIRMAR$/)[0];
  await act(async () => { confirmar.click(); confirmar.click(); }); // dois toques antes de a tela redesenhar
  assert.equal(r.rdos.length, 0, 'ainda carimbando a foto');
  assert.equal(botoes(/FINALIZAR DIA/).length, 0);
  assert.ok(botoes(/ENVIANDO O RELATÓRIO/)[0].disabled);
  await espera(600);
  assert.equal(r.rdos.length, 1);
});

// ── 3 a 6: folha ────────────────────────────────────────────
async function abrirFolha(props) {
  const r = { folhas: [], pagos: [], vales: props.adiantamentos || [] };
  const base = { obras: OBRAS, historico: {}, adiantamentos: [], empresa: {}, onBack() {}, ...props };
  let desenhar;
  const callbacks = {
    onSalvarFolha: f => r.folhas.push(f), onMarcarPago: (t, dia) => r.pagos.push([t.id, dia]),
    onMarcarValesDescontados: (d, info) => { r.vales = aplicarDescontosVales(r.vales, d, info); },
  };
  desenhar = await montar(T.TelaFolhaQuinzenal, { ...base, ...callbacks });
  r.atualizar = () => desenhar({ ...base, ...callbacks, adiantamentos: r.vales, folhasSalvas: r.folhas }); // o app devolve o estado novo à tela
  return r;
}
const DIARISTA = { id: 10, nome: 'Ana', cargo: 'Pedreiro', obraId: 1, diaria: '100' };
const DIAS_NOV = (de, ate) => Object.fromEntries(Array.from({ length: ate - de + 1 }, (_, i) => [`2026-11-${String(de + i).padStart(2, '0')}`, { 10: 'Presente' }]));

test('3: vale maior que o pagamento desconta só o que cabe e o resto passa para a próxima folha', async () => {
  const r = await abrirFolha({ historico: { [HOJE]: { 10: 'Presente' } }, trabalhadores: [DIARISTA], adiantamentos: [{ id: 77, trabId: 10, valor: 500, data: HOJE }] });
  assert.match(texto(), /resta R\$ 400\.00/);
  await clicar(/Arquivar esta folha/);
  const [item] = r.folhas[0].itens;
  assert.deepEqual([item.bruto, item.adiantDesconto, item.valeRestante, item.liquido], [100, 100, 400, 0]);
  assert.equal(r.vales[0].descontadoEm, undefined, 'o vale continua em aberto');
  assert.equal(saldoDoVale(r.vales[0]), 400);
  await r.atualizar();
  assert.match(texto(), /resta R\$ 400\.00/, 'a folha arquivada continua mostrando a conta que foi arquivada');
  // Próxima folha: o saldo entra mesmo com a data do vale fora do período
  const [vale] = valesDaFolha(r.vales, 10, '2099-01-01', '2099-01-15');
  assert.equal(vale.saldo, 400);
});

test('3: conta dos vales — do mais antigo ao mais novo, quitação e volta ao remover a folha', () => {
  const vales = [
    { id: 1, trabId: 10, valor: 80, data: '10/11/2026' }, { id: 2, trabId: 10, valor: 50.5, data: '2026-11-03' },
    { id: 3, trabId: 11, valor: 30, data: '2026-11-03' }, { id: 4, trabId: 10, valor: 99, data: '2026-10-01' },
    { id: 5, trabId: 10, valor: 40, data: '2026-11-04', descontadoEm: '15/11/2026', folhaId: 900, descontado: true },
  ];
  const daFolha = valesDaFolha(vales, '10', '2026-11-01', '2026-11-15');
  assert.deepEqual(daFolha.map(v => v.id), [2, 1], 'só vales dele, em aberto, no período; vale nunca visto por folha não é puxado de meses atrás');
  const conta = descontarVales(daFolha, 100);
  assert.deepEqual(conta, { descontado: 100, resta: 30.5, descontos: [{ id: 2, valor: 50.5 }, { id: 1, valor: 49.5 }] });
  const depois = aplicarDescontosVales(vales, conta.descontos, { folhaId: 901, folhaPeriodo: 'Nov', descontadoEm: '15/11/2026' });
  assert.equal(depois[1].descontadoEm, '15/11/2026');
  assert.equal(depois[0].descontadoEm, undefined);
  assert.equal(descontadoDoVale(depois[0]), 49.5);
  // Segunda folha: sai o resto e quita
  const segunda = descontarVales(valesDaFolha(depois, 10, '2026-11-16', '2026-11-30'), 1000);
  const fim = aplicarDescontosVales(depois, segunda.descontos, { folhaId: 902, folhaPeriodo: 'Nov 2', descontadoEm: '30/11/2026' });
  assert.equal(segunda.descontado, 30.5);
  assert.equal(fim[0].descontadoEm, '30/11/2026');
  assert.equal(valesDaFolha(fim, 10, '2026-12-01', '2026-12-15').length, 0, 'quitado não desconta de novo');
  // Remover a segunda folha devolve só o que ela descontou
  const volta = desfazerDescontosDaFolha(fim, 902);
  assert.equal(saldoDoVale(volta[0]), 30.5);
  assert.equal(saldoDoVale(volta[1]), 0);
  // Vale quitado antes desta correção (sem "descontos") segue quitado e reabre inteiro ao remover a folha dele
  assert.equal(saldoDoVale(vales[4]), 0);
  assert.equal(saldoDoVale(desfazerDescontosDaFolha(vales, 900)[4]), 40);
});

test('3: sem bruto nenhum, o vale do período não some: fica marcado para a próxima folha', () => {
  const vales = [{ id: 1, trabId: 10, valor: 200, data: '2026-11-05' }];
  const conta = descontarVales(valesDaFolha(vales, 10, '2026-11-01', '2026-11-15'), 0);
  const depois = aplicarDescontosVales(vales, conta.descontos, { folhaId: 1, descontadoEm: '15/11/2026' });
  assert.equal(conta.descontado, 0);
  assert.equal(valesDaFolha(depois, 10, '2026-11-16', '2026-11-30')[0].saldo, 200);
});

test('3: vale gravado como texto com vírgula é descontado pelo valor inteiro e só quita quando zera', async () => {
  const r = await abrirFolha({ historico: { [HOJE]: { 10: 'Presente' } }, trabalhadores: [DIARISTA], adiantamentos: [{ id: 78, trabId: 10, valor: '1.250,75', data: HOJE }] });
  await clicar(/Arquivar esta folha/);
  const [item] = r.folhas[0].itens;
  assert.deepEqual([item.adiantDesconto, item.valeRestante, item.liquido], [100, 1150.75, 0]);
  assert.equal(r.vales[0].descontadoEm, undefined, 'sem o desconto inteiro o vale não pode sair como quitado');
  assert.equal(saldoDoVale(r.vales[0]), 1150.75);
});

test('4: vale do fim de semana é descontado na folha por ciclo, uma vez só', async () => {
  const ciclo = ultimoPagamento => abrirFolha({
    historico: DIAS_NOV(9, 20), adiantamentos: [{ id: 1, trabId: 10, valor: 200, data: '14/11/2026' }], // sábado
    trabalhadores: [{ ...DIARISTA, tipoFolha: 'semanal', ultimoPagamento }],
  });
  let r = await ciclo('2026-11-06');
  await clicar(/Por [Cc]iclo/);
  await clicar(/Marcar pago/);
  assert.equal(saldoDoVale(r.vales[0]), 200, 'ciclo que termina na sexta 13: o sábado é do próximo');
  r = await ciclo('2026-11-13');
  await clicar(/Por [Cc]iclo/);
  await clicar(/Marcar pago/);
  assert.deepEqual(r.pagos, [[10, '2026-11-20']]);
  assert.equal(saldoDoVale(r.vales[0]), 0);
});

test('5: salário fixo no ciclo recebe os dias corridos (7 na semana, 14 na quinzena)', async () => {
  for (const [tipoFolha, bruto] of [['semanal', '700.00'], ['quinzenal', '1400.00']]) {
    await abrirFolha({ trabalhadores: [{ id: 10, nome: 'Ana', cargo: 'Mestre', obraId: 1, formaCalculo: 'mensal_fixo', salarioFixo: '3000', tipoFolha, ultimoPagamento: '2026-11-06' }] });
    await clicar(/Por [Cc]iclo/);
    assert.ok(texto().includes(`R$ ${bruto}`), `${tipoFolha}: esperado R$ ${bruto}`);
  }
});

test('5: quatro ciclos semanais seguidos pagam os 28 dias corridos, sem buraco de fim de semana', async () => {
  let total = 0;
  for (const ultimoPagamento of ['2026-10-30', '2026-11-06', '2026-11-13', '2026-11-20']) {
    await abrirFolha({ trabalhadores: [{ id: 10, nome: 'Ana', cargo: 'Mestre', obraId: 1, formaCalculo: 'mensal_fixo', salarioFixo: '3000', tipoFolha: 'semanal', ultimoPagamento }] });
    await clicar(/Por [Cc]iclo/);
    await clicar(/Marcar pago/);
    total += Number(avisos.join(' ').match(/líquido R\$ ([\d.]+)/)[1]);
  }
  // A semana que começa em 31/10 usa outubro (7/31 de 3.000 = 677,42); as outras três, novembro (7/30 = 700). Antes: 2.000
  assert.equal(total.toFixed(2), '2777.42');
});

test('6: arquivar uma obra não trava a outra nem outro regime, e quem já foi pago não entra de novo', async () => {
  const r = await abrirFolha({ historico: { [HOJE]: { 10: 'Presente', 20: 'Presente' } }, trabalhadores: [DIARISTA, { ...DIARISTA, id: 20, nome: 'Caio', obraId: 2 }] });
  await mudar(seletorCom(/Obra B/), '1');
  await clicar(/Arquivar esta folha/);
  await r.atualizar();
  assert.ok(botoes(/Folha arquivada/)[0].disabled, 'a mesma folha não arquiva duas vezes');
  await mudar(seletorCom(/Obra B/), '2');
  assert.equal(botoes(/Folha arquivada/).length, 0, 'a outra obra continua aberta');
  await clicar(/Arquivar esta folha/);
  assert.deepEqual(r.folhas.map(f => f.itens.map(i => i.trabId)), [[10], [20]]);
  await r.atualizar();
  await mudar(seletorCom(/Obra B/), 'todas');
  assert.ok(botoes(/Folha arquivada/)[0].disabled, 'todos já estão em folha arquivada deste período');
  await clicar(/Mensal/);
  assert.ok(!botoes(/Arquivar esta folha/)[0].disabled, 'outro regime é outra folha');
});

// ── 7: diária com vírgula ───────────────────────────────────
test('7: valor com vírgula não perde os centavos', () => {
  assert.deepEqual(['150,50', '150.5', 'R$ 1.250,50', 180, '', null, 'abc', '0'].map(numeroBR), [150.5, 150.5, 1250.5, 180, null, null, null, 0]);
  assert.deepEqual(['150,50', '1.250', '1.250,00', '150.5', '', 'abc', '150,505', '-10'].map(valorDigitado), [150.5, 1250, 1250, 150.5, '', null, null, null]);
});

test('7: diária "150,50" no cadastro rápido paga 150,50 na folha; valor inválido avisa', async () => {
  let novo = null;
  await montar(T.TelaEquipe, { obras: OBRAS, trabalhadores: [], usuarios: [], onBack() {}, onAdd: t => { novo = t; }, onRemove() {}, onVerDetalhe() {} });
  await clicar(/Adicionar Trabalhador/);
  const campo = p => [...document.querySelectorAll('input')].find(i => i.placeholder === p);
  await mudar(campo('Nome'), 'Zé');
  await mudar(seletorCom(/Pedreiro/), 'Pedreiro');
  await mudar(seletorCom(/Obra A/), '1');
  await mudar(campo('Ex.: 150,50'), 'cento e vinte');
  await clicar(/^SALVAR$/);
  assert.equal(novo, null);
  assert.match(avisos.join(' '), /Diária inválida/);
  await mudar(campo('Ex.: 150,50'), '150,50');
  await clicar(/^SALVAR$/);
  assert.equal(novo.diaria, '150.5');
  // Cadastro antigo, gravado com vírgula antes da correção
  const r = await abrirFolha({ historico: { [HOJE]: { 10: 'Presente' } }, trabalhadores: [{ ...DIARISTA, diaria: '150,50' }] });
  await clicar(/Arquivar esta folha/);
  assert.equal(r.folhas[0].itens[0].bruto, 150.5);
});
