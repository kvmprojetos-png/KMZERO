import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { brutoSalarioFixo, valeSemData } from '../src/lib/folha.js';
import { contarPonto, custoDoMes, custosDaObra, estimativaDoCiclo, statusNaFolha, valorDoPedido } from '../src/lib/custos.js';
import { dataBr, dataIso, diasAte } from '../src/lib/datas.js';
import { transferir, voltarEmprestados, obraDeCasa } from '../src/lib/transferencias.js';
import { proximoPagamento } from '../src/lib/avisosRegras.js';

/* Bugs menores 11 a 27 da varredura de dez/2026. As contas são testadas direto; as telas são as reais, compiladas
   com esbuild e usadas no jsdom. Dados fictícios, sem Firebase nem rede. A volta automática da transferência e a
   situação dos equipamentos com a nuvem ligada estão em bugs-graves-nuvem.test.mjs. */

const dom = new JSDOM('<div id="root"></div>', { url: 'https://exemplo.invalid/app/' });
const w = dom.window;
const avisos = [];
Object.assign(globalThis, {
  window: w, document: w.document, HTMLElement: w.HTMLElement, localStorage: w.localStorage, FileReader: w.FileReader,
  getComputedStyle: w.getComputedStyle.bind(w), IS_REACT_ACT_ENVIRONMENT: true, confirm: m => { avisos.push(m); return true; }, alert: m => { avisos.push(m); },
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
    export { FluxoEncarregado, TelaFolhaQuinzenal, TelaDiario } from './screens/presenca.jsx';
    export { TelaFicha, TelaAdiantamentos, TelaFerias } from './screens/equipe.jsx';
    export { TelaCustos, TelaDespesasAvulsas } from './screens/financeiro.jsx';
    export { TelaObras } from './screens/obras.jsx';
    export { TelaPedidoDetalhe } from './screens/suprimentos.jsx';
    export { TelaEquipamentosGestao, TelaFerramentas, TelaMovEquip } from './screens/equipamentos.jsx';
    export { TelaProdutividade, gerarPDFRDORabnt } from './screens/rdo.jsx';
    export { TelaHome, gerarAlertas } from './screens/home.jsx';
    export { resumoRDO } from './components/PreviaRDO.jsx';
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

const campo = (sel, i = 0) => { const el = [...document.querySelectorAll(sel)][i]; assert.ok(el, 'campo ' + sel); return el; };
const dia = (n, base = new Date()) => { const d = new Date(base); d.setDate(d.getDate() + n); return iso(d); };
const br = s => s.split('-').reverse().join('/');
const confirmacao = () => document.getElementById('km-confirm-overlay');
const lixeiras = () => [...document.querySelectorAll('button')].filter(b => b.title === 'Remover' || b.textContent.includes('🗑'));
const sim = () => act(async () => document.getElementById('km-cnf-yes').click());
const FIXO = { id: 10, nome: 'Ana', cargo: 'Mestre', obraId: 1, formaCalculo: 'mensal_fixo', salarioFixo: '3000' };
const DIARISTA = { id: 11, nome: 'Bia', cargo: 'Servente', obraId: 1, diaria: '100' };

// ── 11 a 13: folha ──────────────────────────────────────────
test('11: salário fixo em período de mais de um mês paga cada mês, não um só', () => {
  const bruto = (iniIso, fimIso, faltas = 0) => brutoSalarioFixo({ salarioFixo: 3000, faltas, iniIso, fimIso }).bruto;
  assert.equal(bruto('2026-11-01', '2026-12-31'), 6000);
  assert.equal(bruto('2026-01-15', '2026-02-14'), 3000, 'um mês de aniversário a aniversário');
  assert.equal(bruto('2026-11-16', '2026-11-30'), 1500);
  assert.equal(bruto('2026-02-01', '2026-02-28'), 3000);
});

test('12: feriado nacional no fim de semana não vira dia pago a mais', () => {
  assert.equal(statusNaFolha('', '2026-11-15'), '', 'domingo');
  assert.equal(statusNaFolha('Feriado', '2026-11-15'), 'Feriado', 'lançado de propósito continua');
  assert.equal(statusNaFolha('Presente', '2026-11-15'), 'Presente');
  assert.equal(statusNaFolha('Falta', '2026-11-20'), 'Feriado', 'sexta');
  assert.equal(contarPonto(DIARISTA, () => '', '2026-11-01', '2026-11-30').feriados, 2, 'Finados (seg) e Consciência Negra (sex); a República caiu no domingo');
});

async function abrirFolha(trab, historico, mes = '10', ano = '2026') {
  const r = { folhas: [] };
  await montar(T.TelaFolhaQuinzenal, { obras: OBRAS, trabalhadores: trab, historico, adiantamentos: [], empresa: {}, onBack() {}, onSalvarFolha: f => r.folhas.push(f), onMarcarPago() {}, onMarcarValesDescontados() {} });
  await clicar(/Mensal/);
  await mudar(seletorCom(/Novembro/), mes);
  await mudar(seletorCom(/^2026$/), ano);
  return r;
}

test('12 e 13: folha mensal de novembro — domingo de feriado fora, e quem entrou dia 16 recebe meio mês', async () => {
  const historico = { '2026-11-16': { 10: 'Presente', 11: 'Presente' }, '2026-11-17': { 10: 'Presente', 11: 'Presente' } };
  const r = await abrirFolha([{ ...FIXO, admissao: '2026-11-16' }, { ...DIARISTA, pagaFeriado: true }], historico);
  assert.match(texto(), /desde a admissão em 16\/11\/2026/);
  await clicar(/Arquivar esta folha/);
  const de = id => r.folhas[0].itens.find(i => i.trabId === id);
  assert.equal(de(10).bruto, 1500);
  assert.equal(de(11).bruto, 400, '2 presenças + 2 feriados em dia de semana');
});

test('13: folha por ciclo também respeita a admissão', async () => {
  await montar(T.TelaFolhaQuinzenal, { obras: OBRAS, trabalhadores: [{ ...FIXO, tipoFolha: 'semanal', ultimoPagamento: '2026-11-06', admissao: '2026-11-11' }], historico: {}, adiantamentos: [], empresa: {}, onBack() {}, onSalvarFolha() {}, onMarcarPago() {}, onMarcarValesDescontados() {} });
  await clicar(/Por [Cc]iclo/);
  assert.ok(texto().includes('R$ 300.00'), 'de 11 a 13/11: 3 dias de 100');
});

// ── 14 a 17: custos, pedidos e despesas ─────────────────────
const NOV = { ano: 2026, mes: 10, hoje: '2026-12-21' };
const CUSTOS = {
  trabalhadores: [FIXO, DIARISTA, { ...DIARISTA, id: 12, obraId: 2 }],
  historico: { '2026-11-10': { 10: 'Presente', 11: 'Presente', 12: 'Presente' }, '2026-11-11': { 10: 'Presente', 11: 'Meia' } },
  abastecimentos: [{ id: 1, obraId: 1, data: '05/11/2026', valor: '200,50' }, { id: 2, obraId: 1, data: '05/10/2026', valor: 999 }],
  pedidos: [{ id: 1, obraId: 1, status: 'Aprovado', data: '05/11/2026', valor: 1000 }, { id: 2, obraId: 1, status: 'Aprovado', data: '2026-11-06' }, { id: 3, obraId: 1, status: 'Negado', data: '05/11/2026', valor: 7 }],
  rdos: [{ id: 1, obraId: 1, dataIso: '2026-11-10', totalAlimentacao: 46 }],
  despesas: [{ id: 1, obraId: 1, data: '12/11/2026', valor: 80 }, { id: 2, obraId: 1, data: 'ontem', valor: 5000 }],
};

test('14 e 16: custo da obra soma as cinco rubricas e o salário fixo não sai zerado', () => {
  const c = custosDaObra({ obraId: 1, ...NOV, ...CUSTOS });
  assert.deepEqual([c.maoObra, c.combustivel, c.materiais, c.alimentacao, c.despesas], [3000 + 100 + 50, 200.5, 1000, 46, 80]);
  assert.equal(c.total, 4476.5);
  assert.equal(c.comprasSemValor, 1);
  assert.equal(custoDoMes(FIXO, {}, 2026, 10, '2026-12-21').total, 0, 'sem ponto lançado não inventa salário');
});

test('14: Obra e Custos mostram o mesmo total no mesmo mês', async () => {
  const agora = new Date(), m = iso(agora).slice(0, 7);
  const comum = {
    obras: OBRAS, trabalhadores: [FIXO, DIARISTA], historico: { [HOJE]: { 10: 'Presente', 11: 'Presente' } }, ativos: [], equips: [], ferramentas: [], manutencoes: [], cronogramas: {}, recebimentos: [],
    abastecimentos: [{ id: 1, obraId: 1, data: br(HOJE), valor: 200 }], pedidos: [{ id: 1, obraId: 1, status: 'Aprovado', data: br(HOJE), valor: 1000, itens: [] }],
    rdosEmitidos: [{ id: 1, numero: 1, obraId: 1, dataIso: HOJE, data: br(HOJE), totalAlimentacao: 46 }], despesasAvulsas: [{ id: 1, obraId: 1, data: br(HOJE), valor: 80, categoria: 'Outros' }],
    usuario: { nome: 'G', perfil: 'gestor' }, onBack() {}, onNav() {},
  };
  const { total } = custosDaObra({ obraId: 1, ano: agora.getFullYear(), mes: agora.getMonth(), ...comum, rdos: comum.rdosEmitidos, despesas: comum.despesasAvulsas });
  assert.ok(total > 1326, m);
  const formas = [total.toFixed(2), total.toLocaleString('pt-BR', { minimumFractionDigits: 2 }), total.toLocaleString('pt-BR', { maximumFractionDigits: 0 }), total.toFixed(0)];
  await montar(T.TelaCustos, comum);
  assert.ok(formas.some(f => texto().includes(f)), 'Custos: ' + total);
  await montar(T.TelaObras, { ...comum, obraSelecionadaId: 1, onSelecionarObra() {} });
  assert.ok(formas.some(f => texto().includes(f)), 'Obra: ' + total);
  assert.match(texto(), /Despesas avulsas/);
});

test('15: o valor do pedido entra na aprovação, aceita vírgula e pode ser informado depois', async () => {
  const enviados = [];
  const p = { id: 1, numero: 1, obraId: 1, status: 'Aguardando', data: br(HOJE), solicitante: 'Enc', itens: [{ material: 'Cimento', qtd: '10', unidade: 'sc' }] };
  const props = { obras: OBRAS, empresa: {}, onBack() {}, onNegar() {}, onRemover() {}, onAprovar: (...a) => enviados.push(a), onEditar: x => enviados.push(['editou', x]) };
  await montar(T.TelaPedidoDetalhe, { ...props, pedido: p });
  await clicar(/APROVAR/i);
  await mudar(campo('[data-test="pedido-valor"]'), '1.250,50');
  await act(async () => botoes(/APROVAR/i).pop().click());
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].find(x => x && typeof x === 'object' && 'valor' in x)?.valor, 1250.5);
  await montar(T.TelaPedidoDetalhe, { ...props, pedido: { ...p, status: 'Aprovado' } });
  await clicar(/Informar valor/);
  await mudar(campo('[data-test="pedido-valor"]'), '300');
  await act(async () => botoes(/salvar/i).pop().click());
  assert.equal(enviados[1][1].valor, 300);
  assert.equal(enviados[1][1].status, 'Aprovado');
  assert.equal(valorDoPedido({ valor: 0 }), null);
});

test('17: despesa e vale exigem data de verdade; os antigos com data inválida aparecem com aviso', async () => {
  const novas = [];
  await montar(T.TelaDespesasAvulsas, { obras: OBRAS, despesas: [{ id: 1, obraId: 1, categoria: 'Outros', data: 'semana passada', valor: 70 }], onBack() {}, onAdd: d => novas.push(d), onEditar() {}, onRemover() {} });
  assert.match(texto(), /semana passada|data inválida/i);
  await clicar(/^\+ Nova/i);
  assert.ok(document.querySelector('input[type=date]'), 'campo de data');
  await montar(T.TelaDespesasAvulsas, { obras: OBRAS, despesas: [{ id: 2, obraId: 1, categoria: 'Outros', data: '05/12/0202', valor: 70 }], onBack() {}, onAdd() {}, onEditar() {}, onRemover() {} });
  assert.match(texto(), /1 despesa\(s\) com data inválida/, 'ano digitado pela metade');
  assert.deepEqual(['05/12/0202', '31/11/2026', '05/12/2026', '2026-12-05'].map(data => valeSemData({ data })), [true, true, false, false]);
  await montar(T.TelaAdiantamentos, { obras: OBRAS, trabalhadores: [DIARISTA], adiantamentos: [{ id: 1, trabId: 11, valor: 50, data: 'sexta' }], onBack() {}, onAdd: d => novas.push(d), onRemove() {} });
  assert.match(texto(), /não entra em nenhuma folha/);
});

// ── 18 e 19: PDF do RDO ─────────────────────────────────────
const pdf = extra => {
  w.__kmzeroUltimoDocumento = null;
  T.gerarPDFRDORabnt({ numero: 1, obra: OBRAS[0], data: '10/12/2026', clima: 'Bom', observacoes: '', trabalhadores: [], ativos: [], abastecimentos: [], pedidos: [], ocorrencias: [], encarregado: 'Enc', empresa: {}, ...extra });
  const d = new JSDOM(w.__kmzeroUltimoDocumento.html).window.document;
  document.getElementById('km-doc-viewer')?.remove();
  return { kpis: [...d.querySelectorAll('.kpi')].map(k => k.textContent), linhas: [...d.querySelectorAll('table.compacto')[0].querySelectorAll('tbody tr')].map(tr => [...tr.children].map(td => td.textContent)) };
};

test('18: PDF de RDO antigo lista quem estava nele, não a equipe de hoje da obra', async () => {
  const trabalhadores = [{ ...DIARISTA, nome: 'Bia mudou de obra', obraId: 2 }, { id: 30, nome: 'Novato', cargo: 'Pintor', obraId: 1 }];
  const presencas = { 11: 'Presente', 99: 'Falta' };
  const novo = pdf({ trabalhadores, presencas, presencasDoRdo: true });
  assert.deepEqual(novo.linhas.slice(0, 2).map(l => l[1]), ['Bia mudou de obra', 'Sem cadastro']);
  assert.deepEqual(novo.kpis, ['2Efetivo', '1Presentes', '1Faltas', '9 hTotal de horas'].map((x, i) => i === 3 ? novo.kpis[3] : x));
  assert.deepEqual(pdf({ trabalhadores, presencas: {} }).linhas.slice(0, 1).map(l => l[1]), ['Novato'], 'sem presenças no RDO: equipe atual');
});

test('19: meia diária aparece com metade da jornada e quem faltou fica com zero hora', () => {
  const trabalhadores = [FIXO, DIARISTA, { ...DIARISTA, id: 12, nome: 'Caio' }];
  const r = pdf({ trabalhadores, presencas: { 10: 'Presente', 11: 'Meia', 12: 'Falta' }, presencasDoRdo: true, horasTrabalhadas: { 10: 9, 11: 9, 12: 9 } }); // quinta: jornada de 9 h
  const horas = l => Number(l[5].replace(/[^\d,]/g, '').replace(',', '.'));
  assert.deepEqual(r.linhas.slice(0, 3).map(horas), [9, 4.5, 0]);
  assert.equal(horas(['', '', '', '', '', r.kpis[3].replace('Total de horas', '')]), 13.5);
  assert.match(r.kpis[1], /^2Presentes · 1 meia/);
  assert.match(r.linhas[1].at(-1), /Meia diária/);
});

// ── 20: datas ───────────────────────────────────────────────
test('20: data sem hora não perde um dia, e vencimento de hoje ainda não venceu', () => {
  assert.equal(dataBr('2026-12-21'), '21/12/2026');
  assert.equal(dataIso('21/12/2026, 10:30:00'), '2026-12-21');
  assert.deepEqual(['31/02/2026', 'ontem', '', null].map(dataIso), ['', '', '', '']);
  const noite = new Date(2026, 11, 21, 23, 50);
  assert.deepEqual([diasAte('2026-12-21', noite), diasAte('22/12/2026', noite), diasAte('2026-12-20', noite)], [0, 1, -1]);
  assert.ok(Number.isNaN(diasAte('')), 'sem data não é "vence em 0 dias"');
});

test('20: a tela de alertas abre com frota sem abastecer e ASO vencendo hoje', () => {
  const alertas = T.gerarAlertas({ obras: OBRAS, trabalhadores: [{ ...DIARISTA, asoValidade: HOJE }], equips: [], pedidos: [], historico: {}, ativos: [{ id: 1, nome: 'Retro', tipo: 'Máquina', status: 'Ativo' }], abastecimentos: [{ id: 1, ativoId: 1, data: br(dia(-40)) }] });
  assert.match(alertas.find(a => a.id === 'comb-1').titulo, /sem abastecer (39|40|41)d/);
  assert.ok(!alertas.some(a => /venci/i.test(a.titulo) && /Bia/.test(a.titulo)), 'vence hoje, não está vencido');
});

// ── 21: transferência "apenas hoje" ─────────────────────────
test('21: transferência de um dia muda a obra e volta; a definitiva fica', () => {
  const hoje = transferir(DIARISTA, { tipo: 'hoje', obraDestino: 2 }, '2026-12-21');
  assert.deepEqual([hoje.obraId, hoje.obraTemporaria], [2, { origem: 1, destino: 2, dia: '2026-12-21' }]);
  const lista = [hoje, FIXO];
  assert.equal(voltarEmprestados(lista, '2026-12-21'), lista, 'no mesmo dia nada muda');
  assert.deepEqual(voltarEmprestados(lista, '2026-12-22')[0], DIARISTA);
  assert.deepEqual(voltarEmprestados([{ ...hoje, obraId: 3 }], '2026-12-22')[0], { ...DIARISTA, obraId: 3 }, 'mudança feita depois vence');
  assert.deepEqual(transferir(hoje, { tipo: 'hoje', obraDestino: 3 }, '2026-12-21').obraTemporaria.origem, 1, 'emprestada de novo: a casa é a mesma');
  assert.deepEqual(transferir(hoje, { tipo: 'definitivo', obraDestino: 2 }, '2026-12-21'), { ...DIARISTA, obraId: 2 });
  const custos = obraId => custosDaObra({ obraId, ...NOV, trabalhadores: [hoje], historico: CUSTOS.historico }).maoObra;
  assert.deepEqual([custos(1) > 0, custos(2)], [true, 0], 'o mês continua na obra de casa');
});

test('21: obra corrigida na ficha durante o empréstimo vira a obra de casa', () => {
  const emprestada = transferir(DIARISTA, { tipo: 'hoje', obraDestino: 2 }, '2026-12-21');
  const corrigida = { ...emprestada, obraId: 3 }; // a ficha troca só a obra; a marca do empréstimo continua
  const amanha = obraDestino => voltarEmprestados([transferir(corrigida, { tipo: 'hoje', obraDestino }, '2026-12-21')], '2026-12-22')[0];
  assert.deepEqual([2, 1].map(o => amanha(o).obraId), [3, 3], 'emprestada de novo no mesmo dia: volta para a obra corrigida, não para a antiga');
  assert.deepEqual([obraDeCasa(emprestada), obraDeCasa(corrigida)], [1, 3], 'folha e custos seguem a correção');
});

// ── 22 e 27: fechamento do dia ──────────────────────────────
test('22: situação do equipamento marcada no fechamento do dia é salva', async () => {
  const salvos = [], rdos = [];
  await montar(T.FluxoEncarregado, {
    obra: OBRAS[0], trabalhadores: [DIARISTA], equips: [{ id: 5, nome: 'Betoneira', obraId: 1, status: 'Disponível' }, { id: 6, nome: 'Serra', obraId: 2, status: 'Disponível' }], ativos: [], abastecimentos: [], pedidos: [], diario: [],
    usuario: { nome: 'Enc', perfil: 'encarregado', obraId: 1 }, empresa: {}, historico: {}, rdosEmitidos: [], fotosObras: [],
    onBack() {}, onSavePresencas() {}, onAutoEmitirRDO: x => rdos.push(x), onSalvarFotoObra() {}, onSalvarStatusEquips: s => salvos.push(s),
  });
  await clicar(/CONFIRMAR PRESENÇA/);
  let mudou = '';
  for (let i = 0; i < 6 && !document.querySelector('textarea'); i++) {
    const b = botoes(/^Disponível$/)[0] || [...document.querySelectorAll('button')].find(x => /Disponível/.test(x.textContent));
    if (b && !mudou) { await act(async () => b.click()); mudou = texto().match(/Em uso|Em Uso|Quebrada|Manutenção/)?.[0]; }
    await act(async () => [...document.querySelectorAll('button')].pop().click());
  }
  assert.ok(mudou, 'a situação mudou na tela');
  await mudar(document.querySelector('textarea'), 'Assentamos piso no bloco B durante o dia todo.');
  await clicar(/FINALIZAR DIA/);
  await clicar(/^CONFIRMAR$/);
  await espera(60);
  assert.equal(rdos.length, 1);
  assert.deepEqual(salvos, [{ 5: mudou }]);
});

test('27: meia diária conta como gente na obra', async () => {
  await montar(T.TelaHome, { obra: OBRAS[0], usuario: { nome: 'Enc', perfil: 'encarregado' }, mensagens: [], trabalhadores: [FIXO, DIARISTA], presencasHoje: { 10: 'Presente', 11: 'Meia' }, onNav() {}, onLogout() {} });
  const cartao = [...document.querySelectorAll('div')].filter(d => d.children.length === 2 && /^\d+Presentes?$/i.test(d.textContent))[0];
  assert.equal(cartao?.textContent.match(/\d+/)[0], '2');
  assert.deepEqual(T.resumoRDO({ rdo: { dataIso: '2026-12-10', presencas: { 10: 'Presente', 11: 'Meia' } }, trabalhadores: [FIXO, DIARISTA] }).presentes, ['Ana', 'Bia (meia)']);
});

// ── 23 a 26 ─────────────────────────────────────────────────
test('23: o encarregado não vê botões que a nuvem recusa (apagar diário, encerrar movimentação)', async () => {
  const diario = [{ id: 1, obraId: 1, texto: 'Choveu cedo', data: br(HOJE), autor: 'Enc', ts: Date.now() }];
  const mov = [{ id: 1, numero: 1, tipoItem: 'equipamento', itemId: 5, itemNome: 'Betoneira', obraOrigemId: 1, obraDestinoId: 2, tipo: 'emprestimo', status: 'Aprovado', ts: Date.now() }];
  const apagados = [];
  for (const perfil of ['encarregado', 'gestor']) {
    const usuario = { nome: 'Enc', perfil, obraId: 1 }, n = perfil === 'gestor' ? 1 : 0;
    await montar(T.TelaMovEquip, { obras: OBRAS, equips: [], ferramentas: [], movEquip: mov, usuario, onBack() {}, onSolicitar() {}, onAprovar() {}, onNegar() {}, onDevolver() {}, onVerDetalhe() {} });
    assert.match(texto(), /Betoneira/);
    assert.equal(botoes(/Marcar como devolvido/i).length, n, perfil);
    await montar(T.TelaDiario, { obra: OBRAS[0], usuario, diario, onBack() {}, onAdd() {}, onRemove: id => apagados.push(id), onSalvarFotoObra() {} });
    assert.match(texto(), /Choveu cedo/);
    assert.equal(lixeiras().length, n, perfil);
  }
  await act(async () => lixeiras()[0].click());
  assert.ok(confirmacao(), 'pede confirmação');
  assert.deepEqual(apagados, []);
  await sim();
  assert.deepEqual(apagados, [1]);
});

test('24: a ficha sugere a diária do cargo escolhido, não do anterior, e respeita o que foi digitado', async () => {
  await montar(T.TelaFicha, { obras: OBRAS, onBack() {}, onAdd() {} });
  const cargo = () => seletorCom(/Pedreiro/);
  const diaria = () => [...document.querySelectorAll('input')].map(i => i.value).filter(v => /^\d{2,3}$/.test(v));
  await mudar(cargo(), 'Pedreiro');
  assert.deepEqual(diaria(), ['150']);
  await mudar(cargo(), 'Servente');
  assert.deepEqual(diaria(), ['90']);
  await mudar([...document.querySelectorAll('input')].find(i => i.value === '90'), '115');
  await mudar(cargo(), 'Eletricista');
  assert.deepEqual(diaria(), ['115']);
});

test('25: a estimativa do aviso de pagamento inclui salário fixo, atestado e feriado', () => {
  const de = ciclo => ({ ...ciclo, tipoFolha: 'semanal', ultimoPagamento: '2026-11-13' });
  const fixo = de(FIXO), diarista = de({ ...DIARISTA, pagaFeriado: true });
  const ciclo = proximoPagamento(fixo);
  assert.equal(ciclo.data, '2026-11-20');
  assert.equal(estimativaDoCiclo(fixo, ciclo, () => undefined), 700);
  const ponto = { '2026-11-16': 'Presente', '2026-11-17': 'Meia', '2026-11-18': 'Falta' };
  assert.equal(estimativaDoCiclo(diarista, proximoPagamento(diarista), d => ponto[d]), 250, '1 + 0,5 + feriado do dia 20');
});

test('26: apagar equipamento, ferramenta e produtividade pede confirmação', async () => {
  const apagados = [];
  const base = { obras: OBRAS, usuario: { nome: 'G', perfil: 'gestor' }, onBack() {}, onAdd() {}, onEditar() {} };
  const telas = [
    [T.TelaEquipamentosGestao, { equips: [{ id: 1, nome: 'Betoneira', obraId: 1, status: 'Disponível' }], onRemover: id => apagados.push(id) }],
    [T.TelaFerramentas, { ferramentas: [{ id: 2, nome: 'Serra', obraId: 1, estado: 'Bom', quantidade: 1 }], onRemover: id => apagados.push(id) }],
    [T.TelaProdutividade, { produtividade: [{ id: 3, obraId: 1, tipo: 'Reboco', qtd: 10, quantidade: 10, unidade: 'm²', data: br(HOJE), ts: Date.now() }], onRemove: id => apagados.push(id) }],
  ];
  for (const [i, [Tela, props]] of telas.entries()) {
    await montar(Tela, { ...base, ...props });
    const b = lixeiras()[0];
    assert.ok(b, 'botão de remover da tela ' + i);
    await act(async () => b.click());
    assert.equal(apagados.length, i, 'não apaga antes de confirmar');
    assert.ok(confirmacao());
    await sim();
    assert.equal(apagados.length, i + 1);
  }
});
