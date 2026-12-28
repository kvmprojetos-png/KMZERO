import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepararTelas } from './apoio/telas.mjs';
import {
  aplicarDescontosVales, brutoSalarioFixo, contasArquivadas, descontarVales, desfazerCiclosDepoisDe, desfazerDescontosDaFolha, horasExtrasDoPeriodo,
  idDoCiclo, jornadaDoDia, saldoDoVale, valeSemData, valesDaFolha,
} from '../src/lib/folha.js';
import { nomeBusca, proximaSituacaoEquip } from '../src/utils.js';

/* O que a revisão de 23/12/2026 corrigiu antes de publicar: conta paga que mudava de valor ao trocar o filtro, vale que se
   perdia, tela que gravava por cima do que outro aparelho mudou. Dados fictícios, sem Firebase nem rede. */

const { T, avisos, montar, clicar, mudar, texto, botoes, seletorCom, documento, espera, fechar } = await prepararTelas(`
  export { FluxoEncarregado, TelaFolhaQuinzenal, TelaHistFolha } from './screens/presenca.jsx';
  export { TelaTrabalhadorDetalhe, TelaAdiantamentos, TelaFicha } from './screens/equipe.jsx';
  export { TelaDespesasAvulsas, TelaPagamentos } from './screens/financeiro.jsx';
  export { TelaFornecedores, TelaRecebimento } from './screens/suprimentos.jsx';
  export { TelaAtivos } from './screens/equipamentos.jsx';
  export { TelaConfigEmpresa } from './screens/sistema.jsx';`);
test.after(fechar);
const { act } = T;

const OBRAS = [{ id: 1, nome: 'Obra A', local: 'X', status: 'Ativa' }, { id: 2, nome: 'Obra B', local: 'Y', status: 'Ativa' }];
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const HOJE = iso(new Date()), dia = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const DIARISTA = { id: 10, nome: 'Ana', cargo: 'Pedreiro', obraId: 1, diaria: '100' };
const FIXO = { id: 11, nome: 'Bia', cargo: 'Mestre', obraId: 1, formaCalculo: 'mensal_fixo', salarioFixo: '3000' };

/* A folha com o estado do app em volta: o que ela grava volta para ela */
async function abrirFolha(props) {
  const r = { folhas: props.folhasSalvas || [], pagos: [], vales: props.adiantamentos || [], trabalhadores: props.trabalhadores };
  const tudo = () => ({
    obras: OBRAS, historico: {}, empresa: {}, onBack() {}, ...props, trabalhadores: r.trabalhadores, adiantamentos: r.vales, folhasSalvas: r.folhas,
    onSalvarFolha: f => { r.folhas = [f, ...r.folhas]; }, onMarcarPago: (t, ate) => { r.pagos.push([t.id, ate]); },
    onMarcarValesDescontados: (d, info) => { r.vales = aplicarDescontosVales(r.vales, d, info); },
  });
  const desenhar = await montar(T.TelaFolhaQuinzenal, tudo());
  r.atualizar = extra => desenhar({ ...tudo(), ...extra });
  r.reabrir = () => montar(T.TelaFolhaQuinzenal, tudo());
  return r;
}

// ── a folha arquivada é a que foi paga ──────────────────────
test('trocar o filtro ou sair da tela não muda a folha arquivada: o vale descontado continua nela, na tela e no PDF', async () => {
  const r = await abrirFolha({ historico: { [HOJE]: { 10: 'Presente' } }, trabalhadores: [DIARISTA], adiantamentos: [{ id: 7, trabId: 10, valor: 30, data: HOJE }] });
  await clicar(/Arquivar esta folha/);
  assert.equal(r.folhas[0].itens[0].liquido, 70);
  await r.atualizar();
  await mudar(seletorCom(/Obra B/), '1');
  await mudar(seletorCom(/Obra B/), 'todas');
  assert.ok(texto().includes('70.00'), 'depois de trocar o filtro');
  await r.reabrir();
  assert.ok(texto().includes('70.00'), 'depois de sair e voltar');
  assert.ok(botoes(/Folha arquivada/)[0].disabled);
  await clicar(/PDF/);
  assert.match(documento().querySelector('table.quadro tbody tr').textContent, /−30,00.*70,00/s);
});

test('quem já foi pago numa folha por obra não entra de novo em "Todas as obras"', async () => {
  const r = await abrirFolha({ historico: { [HOJE]: { 10: 'Presente', 20: 'Presente' } }, trabalhadores: [DIARISTA, { ...DIARISTA, id: 20, nome: 'Caio', obraId: 2 }] });
  await mudar(seletorCom(/Obra B/), '1');
  await clicar(/Arquivar esta folha/);
  await r.atualizar();
  await mudar(seletorCom(/Obra B/), 'todas');
  await clicar(/Arquivar/);
  assert.deepEqual(r.folhas.map(f => f.itens.map(i => i.trabId)), [[20], [10]]);
});

test('folha arquivada pela versão anterior do app (sem "regime", com a janela da quinzena no cabeçalho) é reconhecida', () => {
  const conta = (trabId, mais = {}) => ({ trabId, bruto: 3000, adiantDesconto: 0, tipoFolha: 'mensal', anoInicio: 2026, mesInicio: 10, diaInicio: 1, anoFim: 2026, mesFim: 10, diaFim: 30, ...mais });
  const antiga = { id: 1, ts: 1, quinzena: 2, itens: [conta(10), conta(11, { bruto: 0 }), conta(12, { tipoFolha: undefined })] };
  const nov = { regime: 'mensal', iniIso: '2026-11-01', fimIso: '2026-11-30' };
  assert.deepEqual(Object.keys(contasArquivadas([antiga], nov)), ['10'], 'conta zerada não prende; sem regime em lugar nenhum não se supõe');
  assert.deepEqual(contasArquivadas([antiga], { ...nov, regime: 'quinzenal' }), {});
  assert.deepEqual(contasArquivadas([antiga], { ...nov, fimIso: '2026-11-15' }), {});
  const nova = { id: 2, ts: 2, itens: [conta(10, { bruto: 2900, periodoIni: '2026-11-01', periodoFim: '2026-11-30' })] };
  assert.equal(contasArquivadas([nova, antiga], nov)[10].bruto, 2900, 'em duas folhas, vale a mais nova');
  assert.deepEqual(contasArquivadas(null, nov), {});
});

test('histórico: folha mensal, semanal e diária arquivada pela versão anterior aparece com o nome e o período dela', async () => {
  const velha = (id, tipoFolha, periodoIni, periodoFim) => ({ id, ts: id, mes: 11, ano: 2026, quinzena: 1, periodo: '01/12/2026 a 15/12/2026', totalLiquido: 100, totalAdiant: 0,
    itens: [{ trabId: 10, nome: 'Ana', faltas: 0, liquido: 100, tipoFolha, periodoIni, periodoFim }] });
  await montar(T.TelaHistFolha, { obras: OBRAS, trabalhadores: [DIARISTA], onBack() {}, onRemover() {}, folhasSalvas: [
    velha(1, 'mensal', '2026-12-01', '2026-12-31'), velha(2, 'semanal', '2026-12-09', '2026-12-15'), velha(3, 'diaria', '2026-12-15', '2026-12-15'), velha(4, 'quinzenal', '2026-12-01', '2026-12-15')] });
  assert.match(texto(), /1ª quinzena de Dezembro\/2026Período: 01\/12\/2026 a 15\/12\/2026.*Diária \(1 dia\)Período: 15\/12\/2026.*Semanal \(7 dias\)Período: 09\/12\/2026 a 15\/12\/2026.*MensalPeríodo: 01\/12\/2026 a 31\/12\/2026/s);
});

test('ciclo curto de mensalista de salário fixo avisa para conferir, sem mudar o valor; ciclo normal e fevereiro não avisam', async () => {
  const pessoa = (id, ultimoPagamento, extra) => ({ ...DIARISTA, id, nome: `P${id}`, tipoFolha: 'mensal', formaCalculo: 'mensal_fixo', salarioFixo: '3000', diaPagamentoMes: '5', admissao: '2020-01-01', ultimoPagamento, ...extra });
  await abrirFolha({ trabalhadores: [pessoa(1, '2026-12-01'), pessoa(2, '2026-12-05'), pessoa(3, '2027-02-05')] });
  await clicar(/Por ciclo/);
  assert.match(texto(), /P1.*R\$ 3000\.00.*ciclo de só 4 dia\(s\).*P2.*R\$ 3000\.00.*P3.*R\$ 3000\.00/s);
  assert.equal(texto().match(/ciclo de só/g).length, 1);
});

test('quinzena e equipe escolhidas ficam marcadas (no tema escuro o grafite era igual ao fundo)', async () => {
  await abrirFolha({ trabalhadores: [{ ...DIARISTA, equipe: '1' }, { ...DIARISTA, id: 11, nome: 'Bia', equipe: '2' }] });
  const botao = re => [...document.querySelectorAll('button')].find(b => re.test(b.textContent));
  for (const [escolhido, outro] of [[/^1ª Quinzena/, /^2ª Quinzena/], [/^2ª Quinzena/, /^1ª Quinzena/], [/^Equipe 1/, /^Equipe 2/], [/^Equipe 2/, /^Equipe 1/]]) {
    await clicar(escolhido);
    assert.deepEqual([botao(escolhido), botao(outro)].map(b => b.getAttribute('aria-pressed')), ['true', 'false']);
    assert.notEqual(botao(escolhido).style.background, botao(outro).style.background);
    assert.doesNotMatch(botao(escolhido).style.background, /1b1b1b|27, 27, 27/i);
  }
});

test('quadro de feriados mostra também os meses do meio de um período longo', async () => {
  await abrirFolha({ trabalhadores: [DIARISTA] });
  await clicar(/Personalizado/);
  const datas = [...document.querySelectorAll('input[type=date]')];
  await mudar(datas[0], '2026-10-01');
  await mudar(datas[1], '2026-12-31');
  for (const d of ['12/10', '02/11', '15/11', '20/11', '25/12']) assert.ok(texto().includes(`${d} •`), d);
});

test('ano da data inicial digitado aos poucos: o quadro de feriados para em 400 dias, como o cálculo', async () => {
  await abrirFolha({ trabalhadores: [DIARISTA] });
  await clicar(/Personalizado/);
  const datas = [...document.querySelectorAll('input[type=date]')];
  await mudar(datas[1], '2026-12-31');
  for (const passo of ['0002-12-01', '0020-12-01', '0202-12-01']) { // o que o campo entrega até o ano ficar 2026
    await mudar(datas[0], passo);
    const linhas = (texto().match(/• (NACIONAL|FACULTATIVO|FIM DE SEMANA)/g) || []).length;
    assert.ok(linhas < 40, `${passo}: ${linhas} feriados na tela`);
  }
  await mudar(datas[0], '2026-12-01');
  assert.ok(texto().includes('25/12 •'));
});

test('ponto corrigido depois de arquivar: a folha segue com o que foi pago e avisa quanto daria hoje', async () => {
  const r = await abrirFolha({ historico: { [HOJE]: { 10: 'Presente' } }, trabalhadores: [DIARISTA] });
  await clicar(/Arquivar esta folha/);
  await r.atualizar({ historico: { [HOJE]: { 10: 'Meia' } } });
  assert.match(texto(), /Ana R\$ 50\.00 \(arquivado R\$ 100\.00\)/);
});

test('emprestado "apenas hoje" recebe na folha da obra dele', async () => {
  const r = await abrirFolha({ historico: { [HOJE]: { 10: 'Presente' } }, trabalhadores: [{ ...DIARISTA, obraId: 2, obraTemporaria: { origem: 1, destino: 2, dia: HOJE } }] });
  await mudar(seletorCom(/Obra B/), '2');
  assert.ok(!/Ana/.test(texto()));
  await mudar(seletorCom(/Obra B/), '1');
  assert.match(texto(), /Ana/);
  await clicar(/Arquivar esta folha/);
  assert.equal(r.folhas[0].itens[0].bruto, 100);
});

test('o PDF escreve a conta do salário fixo como ela foi feita, e a multiplicação fecha', async () => {
  await abrirFolha({ trabalhadores: [{ ...FIXO, tipoFolha: 'semanal', ultimoPagamento: '2026-11-06' }] });
  await clicar(/Por [Cc]iclo/);
  await clicar(/PDF/);
  const doc = documento().body.textContent;
  assert.match(doc, /7\/30 do mês/);
  assert.match(doc, /Salário R\$ 3\.000,00 × 7\/30 do mês = R\$ 700,00/);
  assert.deepEqual([['2026-12-16', '2026-12-31'], ['2026-12-01', '2026-12-31'], ['2026-11-01', '2026-12-11'], ['2026-11-01', '2026-12-31']]
    .map(([iniIso, fimIso]) => brutoSalarioFixo({ salarioFixo: 3000, iniIso, fimIso }).fatia), ['16/31 do mês', '1 mês', '1 mês + 11/31', '2 meses']);
});

// ── ciclo ───────────────────────────────────────────────────
test('ciclo pago na pessoa errada: voltar o "Último pagamento" reabre o vale daquele ciclo, e só dele', () => {
  const vales = [{ id: 1, trabId: 10, valor: 100, data: '2026-11-10' }, { id: 2, trabId: 10, valor: 60, data: '2026-11-03' }];
  const pago = (lista, id, ate) => aplicarDescontosVales(lista, [{ id, valor: id === 1 ? 100 : 60 }], { folhaId: idDoCiclo(10, ate), descontadoEm: 'x' });
  const depois = pago(pago(vales, 2, '2026-11-06'), 1, '2026-11-13');
  assert.deepEqual(depois.map(saldoDoVale), [0, 0]);
  assert.deepEqual(desfazerCiclosDepoisDe(depois, 10, '2026-11-06').map(saldoDoVale), [100, 0]);
  assert.deepEqual(desfazerCiclosDepoisDe(depois, 10, '').map(saldoDoVale), [100, 60]);
  assert.deepEqual(desfazerCiclosDepoisDe(depois, 1, '').map(saldoDoVale), [0, 0], 'ciclo do 10 não é ciclo do 1');
});

test('apagar o "Último pagamento", salvar e só depois pôr a data certa também reabre o vale', async () => {
  const app = readFileSync(new URL('../src/KMZeroApp.jsx', import.meta.url), 'utf8');
  const codigo = app.match(/const editarTrabalhador = (\(t\) => \{[\s\S]*?\n  \});/)[1]; // o próprio código do app, com o estado daqui
  const abrir = async () => {
    const r = { ts: [{ ...DIARISTA, ultimoPagamento: '2026-12-18' }] };
    r.vales = aplicarDescontosVales([{ id: 1, trabId: 10, valor: 1000, data: '2026-12-10' }], [{ id: 1, valor: 1000 }], { folhaId: idDoCiclo(10, '2026-12-18'), descontadoEm: 'x' });
    const onEditar = t => new Function('trabalhadores', 'mesmoId', 'setTrab', 'setAdiant', 'setTrabSelecionado', 'desfazerCiclosDepoisDe', `return ${codigo}`)(
      r.ts, (a, b) => String(a) === String(b), f => { r.ts = f(r.ts); }, f => { r.vales = f(r.vales); }, () => {}, desfazerCiclosDepoisDe)(t);
    const props = () => ({ trabalhador: r.ts[0], obras: OBRAS, historico: {}, empresa: {}, adiantamentos: [], onBack() {}, onRemover() {}, onEditar });
    const desenhar = await montar(T.TelaTrabalhadorDetalhe, props());
    r.salvarData = async data => {
      await clicar(/EDITAR|Editar/);
      const rotulo = [...document.querySelectorAll('label')].find(l => /Último pagamento/.test(l.textContent));
      await mudar(rotulo.nextElementSibling, data);
      await clicar(/SALVAR|Salvar/);
      assert.equal(r.ts[0].ultimoPagamento, data);
      await desenhar(props());
      return saldoDoVale(r.vales[0]);
    };
    return r;
  };
  const errado = await abrir();
  await errado.salvarData('');
  assert.equal(await errado.salvarData('2026-12-04'), 1000);
  const mesmaData = await abrir();
  await mesmaData.salvarData('');
  assert.equal(await mesmaData.salvarData('2026-12-18'), 0, 'a mesma data de volta: nada foi desfeito');
  assert.equal(await mesmaData.salvarData('2026-12-25'), 0, 'avançar o ciclo não reabre o anterior');
});

test('marcar pago com dia sem ponto avisa antes: a diária desse dia não entra em nenhum outro ciclo', async () => {
  const ponto = Object.fromEntries(['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12'].map(d => [d, { 10: 'Presente' }]));
  await abrirFolha({ historico: ponto, trabalhadores: [{ ...DIARISTA, tipoFolha: 'semanal', ultimoPagamento: '2026-11-06' }] });
  await clicar(/Por [Cc]iclo/);
  await clicar(/Marcar pago/);
  assert.match(avisos[0], /1 dia/);
  assert.match(avisos[0], /sem ponto/i);
});

// ── vales e hora extra ──────────────────────────────────────
test('vale reaberto por um computador ainda na versão antiga volta a ser descontado', () => {
  // A versão antiga remove a folha e limpa descontadoEm, mas não conhece a lista "descontos"
  const reaberto = { id: 1, trabId: 10, valor: 100, data: '2026-11-05', descontadoEm: null, folhaId: null, descontos: [{ folhaId: 5, valor: 40 }, { folhaId: 6, valor: 60 }] };
  assert.equal(saldoDoVale(reaberto), 60);
  const conta = descontarVales(valesDaFolha([reaberto], 10, '2026-11-01', '2026-11-30'), 1000);
  const [quitado] = aplicarDescontosVales([reaberto], conta.descontos, { folhaId: 7, descontadoEm: '30/11/2026' });
  assert.deepEqual([conta.descontado, saldoDoVale(quitado), quitado.descontos.map(d => d.folhaId)], [60, 0, [5, 7]]);
});

// A versão antiga quita o vale inteiro e grava só descontadoEm e folhaId; a lista "descontos" fica como estava
const quitarNaAntiga = (vale, folhaId) => ({ ...vale, descontadoEm: 'x', folhaId, folhaPeriodo: 'x', descontado: true });
const reabrirNaAntiga = vale => ({ ...vale, descontadoEm: null, folhaId: null, folhaPeriodo: null, descontado: false });
const descontar = (valor, folhaId) => aplicarDescontosVales([{ id: 1, trabId: 10, valor: 1000, data: '2026-12-10' }], [{ id: 1, valor }], { folhaId, descontadoEm: 'x' })[0];

test('remover a folha refeita num computador ainda na versão antiga reabre o vale', () => {
  const refeita = quitarNaAntiga(reabrirNaAntiga(descontar(1000, 77)), 99);
  assert.equal(saldoDoVale(refeita), 0);
  assert.equal(saldoDoVale(desfazerDescontosDaFolha([refeita], 99)[0]), 1000);
  assert.equal(saldoDoVale(desfazerDescontosDaFolha([quitarNaAntiga(descontar(600, 77), 88)], 88)[0]), 400, 'o que a outra folha descontou continua valendo');
});

test('remover a folha que descontou parte não reabre o vale que outra folha, da versão antiga, quitou', () => {
  const [vale] = desfazerDescontosDaFolha([quitarNaAntiga(descontar(600, 77), 88)], 77);
  assert.equal(saldoDoVale(vale), 0);
  assert.equal(saldoDoVale(desfazerDescontosDaFolha([vale], 88)[0]), 1000, 'removidas as duas, o vale volta inteiro');
});

test('vale em dia que não existe avisa em vez de ficar esperando para sempre', async () => {
  assert.deepEqual(['31/11/2026', '30/11/2026', '5/3/26', '2026-02-30'].map(data => valeSemData({ data })), [true, false, true, true]);
  const [ano, mes] = HOJE.split('-');
  await montar(T.TelaAdiantamentos, { obras: OBRAS, trabalhadores: [DIARISTA], onBack() {}, onAdd() {}, onRemove() {}, adiantamentos: [
    { id: 1, trabId: 10, valor: 50, data: `05/${mes}/${ano}`, ts: 1 }, { id: 2, trabId: 10, valor: 30, data: `${ano}-${mes}-06`, ts: 2 }, { id: 3, trabId: 10, valor: 9, data: '01/01/2020', ts: 3 }] });
  assert.match(texto(), /R\$\s*80[.,]00.*2 adiantamentos registrados/s, 'o total do mês soma as duas formas de data');
});

test('data do vale e da despesa digitada algarismo por algarismo não se apaga no meio, e ano pela metade não é gravado', async () => {
  const gravados = [];
  const preencher = async () => {
    for (const parcial of ['0002-01-05', '0020-01-05', '0202-01-05']) { // o que o campo de data entrega enquanto se digita 05/01/2027
      await mudar(document.querySelector('input[type=date]'), parcial);
      assert.equal(document.querySelector('input[type=date]').value, parcial, 'o campo continua com o que foi digitado');
    }
  };
  await montar(T.TelaAdiantamentos, { obras: OBRAS, trabalhadores: [DIARISTA], adiantamentos: [], onBack() {}, onAdd: v => gravados.push(v), onRemove() {} });
  await clicar(/Registrar Adiantamento/i);
  await mudar(seletorCom(/Ana/), '10');
  await mudar(document.querySelector('input[type=number]'), '50');
  await preencher();
  await clicar(/^REGISTRAR$/);
  assert.equal(gravados.length, 0, 'ano 202 não é data de vale');
  assert.match(avisos.join(), /Escolha a data do vale/);
  await mudar(document.querySelector('input[type=date]'), '2027-01-05');
  await clicar(/^REGISTRAR$/);
  assert.equal(gravados[0].data, '05/01/2027');

  await montar(T.TelaDespesasAvulsas, { obras: OBRAS, despesas: [], onBack() {}, onAdd: d => gravados.push(d), onEditar() {}, onRemover() {} });
  await clicar(/^\+? ?Nov[ao]|Lançar/i);
  await preencher();
});

test('contrato: salvar leva só o campo mexido e não devolve o valor antigo por cima do que outro aparelho mudou', async () => {
  const salvos = [], obras = [{ ...OBRAS[0], cliente: 'Prefeitura', valorContrato: '100000' }];
  const props = { obras, onBack() {}, onEditarObra: o => salvos.push(o) };
  const desenhar = await montar(T.TelaPagamentos, props);
  const cliente = [...document.querySelectorAll('input')].find(i => i.value === 'Prefeitura');
  await mudar(cliente, 'Prefeitura de Teste');
  await desenhar({ ...props, obras: [{ ...obras[0], valorContrato: '150000', status: 'Pausada' }] }); // outro aparelho
  await clicar(/Salvar alterações/);
  assert.deepEqual(salvos, [{ ...obras[0], valorContrato: '150000', status: 'Pausada', cliente: 'Prefeitura de Teste' }]);
});

test('despesa: salvar leva só o que a pessoa mudou, e a foto nova do recibo não dá lugar à que estava na janela aberta', async () => {
  const [ano, mes] = HOJE.split('-'), foto = nome => `data:image/jpeg;base64,${nome}`, salvos = [];
  const antiga = { id: 1, obraId: 1, categoria: 'outros', valor: 250, descricao: 'Pipa', data: `10/${mes}/${ano}`, foto: foto('VELHA') };
  const props = { obras: OBRAS, onBack() {}, onAdd() {}, onRemover() {}, onEditar: d => salvos.push(d) };
  const editar = async (como, depois, mexer) => {
    const desenhar = await montar(T.TelaDespesasAvulsas, { ...props, despesas: [como] });
    await act(async () => document.querySelector('button[title="Editar"]').click());
    await desenhar({ ...props, despesas: [depois] }); // outra aba ou outro aparelho, com a janela daqui aberta
    await mexer();
    await clicar(/^SALVAR$/);
    return salvos.pop();
  };
  const valor = () => mudar([...document.querySelectorAll('input')].find(i => i.value === '250'), '275');

  const nova = { ...antiga, foto: foto('NOVA'), descricao: 'Pipa de água' };
  assert.deepEqual(await editar(antiga, nova, valor), { ...nova, valor: 275 }, 'foto trocada na outra aba');
  assert.deepEqual(await editar({ ...antiga, foto: '' }, nova, valor), { ...nova, valor: 275 }, 'foto posta depois de a janela abrir');
  const semVer = { ...antiga }; delete semVer.foto; // computador que não tem a foto: não manda "sem foto" para a nuvem
  assert.ok(!('foto' in await editar(semVer, semVer, valor)));
  assert.deepEqual(await editar(antiga, antiga, () => act(async () => botoes(/^✕$/).pop().click())), { ...antiga, foto: '' }, 'tirada pela pessoa sai');
  assert.deepEqual(await editar(antiga, antiga, async () => {}), antiga, 'salvar sem mexer não muda nada');
});

/* A câmera do teste: a foto escolhida fica sendo preparada até o teste dizer que ficou pronta */
async function comCamera(usar) {
  const { Image } = globalThis, { createObjectURL, revokeObjectURL } = URL, tela = window.HTMLCanvasElement.prototype, { getContext, toDataURL } = tela, preparo = [];
  let desenhada;
  globalThis.Image = class { naturalWidth = 10; naturalHeight = 10; set src(nome) { this.nome = nome; preparo.push(this); } };
  Object.assign(URL, { createObjectURL: arquivo => arquivo.name, revokeObjectURL() {} });
  Object.assign(tela, { getContext: () => ({ fillRect() {}, drawImage(i) { desenhada = i.nome; } }), toDataURL: () => 'data:image/jpeg;base64,' + desenhada });
  try {
    await usar({
      async escolher(nome, qual = 0) {
        const campo = [...document.querySelectorAll('input[type=file]')].at(qual);
        Object.defineProperty(campo, 'files', { configurable: true, value: [new window.File(['x'], nome, { type: 'image/jpeg' })] });
        await act(async () => campo.dispatchEvent(new window.Event('change', { bubbles: true })));
      },
      pronta: (nome, evento = 'onload') => act(async () => preparo.find(i => i.nome === nome)[evento]()),
    });
  } finally { globalThis.Image = Image; Object.assign(URL, { createObjectURL, revokeObjectURL }); Object.assign(tela, { getContext, toDataURL }); }
}
const PREPARANDO = /Preparando a foto/, jpg = nome => 'data:image/jpeg;base64,' + nome;

test('foto que demora a ficar pronta: o SALVAR espera por ela, e ela não cai na despesa seguinte', () => comCamera(async ({ escolher, pronta }) => {
  const salvas = [];
  await montar(T.TelaDespesasAvulsas, { obras: OBRAS, despesas: [], onBack() {}, onAdd: d => salvas.push(d), onEditar() {}, onRemover() {} });
  const nova = async valor => {
    await clicar(/Nova despesa/);
    await mudar(seletorCom(/Frete avulso/), 'frete');
    await mudar(seletorCom(/^Obra A$/), '1');
    await mudar(document.querySelector('input[placeholder="Ex: 250"]'), valor);
  };
  const fechar = () => act(async () => document.querySelector('button[title="Fechar"]').click());

  await nova('250');
  await escolher('recibo');
  assert.equal(botoes(/^SALVAR$/).length, 0, 'enquanto prepara, não dá para salvar sem ela');
  await clicar(PREPARANDO);
  assert.equal(salvas.length, 0);
  await pronta('recibo');
  await clicar(/^SALVAR$/);
  assert.deepEqual([salvas[0].valor, salvas[0].foto], [250, jpg('recibo')]);

  await nova('10');
  await escolher('desistiu');
  await fechar(); // fechou antes de a foto ficar pronta e abriu outra despesa
  await nova('75');
  assert.equal(botoes(PREPARANDO).length, 0, 'a outra despesa não espera a foto desta');
  await pronta('desistiu');
  await clicar(/^SALVAR$/);
  assert.deepEqual([salvas[1].valor, salvas[1].foto], [75, ''], 'a foto de uma despesa não entra na outra');

  await nova('30');
  await escolher('grande');
  await escolher('pequena');
  await pronta('pequena');
  await pronta('grande'); // escolhida antes, pronta depois
  await clicar(/^SALVAR$/);
  assert.equal(salvas[2].foto, jpg('pequena'), 'vale a última escolhida');

  await nova('40');
  await escolher('estragada');
  await pronta('estragada', 'onerror');
  assert.match(avisos.join(), /Não foi possível ler a foto/);
  await clicar(/^SALVAR$/);
  assert.equal(salvas[3].foto, '', 'arquivo que não abre não prende o botão');
}));

test('cupom, ficha nova, edição da ficha e logotipo também esperam a foto; a do recebimento não vai para outro pedido', () => comCamera(async ({ escolher, pronta }) => {
  const salvos = [], guardar = x => salvos.push(x), numero = i => [...document.querySelectorAll('input[type=number]')].at(i);
  const esperar = async (nome, botao, campo) => {
    assert.equal(botoes(botao).length, 0, `${campo}: o botão espera`);
    await clicar(PREPARANDO);
    assert.equal(salvos.length, 0, campo);
    await pronta(nome);
    await clicar(botao);
    assert.equal(salvos.pop()[campo], jpg(nome), campo);
  };

  await montar(T.TelaAtivos, { obras: OBRAS, ativos: [{ id: 5, nome: 'Retro', tipo: 'Retroescavadeira', obraId: 1, status: 'Ativo', horimetro: 0, valorHora: 80 }], abastecimentos: [], onBack() {}, onAdd() {}, onEditar() {}, onRemover() {}, onAbastecer: guardar });
  await clicar(/Registrar abastecimento/i);
  await mudar(numero(0), '50'); await mudar(numero(1), '300');
  await escolher('cupom', -1);
  await esperar('cupom', /^REGISTRAR$/, 'fotoCupom');

  await montar(T.TelaFicha, { obras: OBRAS, onBack() {}, onAdd: guardar });
  await mudar(document.querySelector('input[placeholder="Nome completo"]'), 'Ana'); await mudar(document.querySelector('input[placeholder="000.000.000-00"]'), '1');
  await escolher('rosto');
  await escolher('ctps', 1);
  await pronta('rosto');
  await esperar('ctps', /^SALVAR FICHA COMPLETA$/, 'docCtps');

  await montar(T.TelaTrabalhadorDetalhe, { trabalhador: DIARISTA, obras: OBRAS, historico: {}, empresa: {}, adiantamentos: [], onBack() {}, onRemover() {}, onEditar: guardar });
  await clicar(/EDITAR|Editar/);
  await escolher('retrato');
  await esperar('retrato', /^SALVAR$/, 'foto');

  await montar(T.TelaConfigEmpresa, { empresa: { razaoSocial: 'Teste' }, onBack() {}, onSave: guardar });
  await escolher('logo');
  await esperar('logo', /^Salvar$/, 'logoBase64');

  const pedidos = [['Areia', 21], ['Brita', 22]].map(([material, id]) => ({ id, obraId: 1, material, qtd: '5 m³', status: 'Aprovado' }));
  await montar(T.TelaRecebimento, { obras: OBRAS, pedidos, usuario: { nome: 'G', perfil: 'gestor' }, recebimentos: [], onBack() {}, onAdd: guardar });
  const pedido = nome => act(async () => [...document.querySelectorAll('div')].filter(d => d.textContent.startsWith(nome)).pop().click());
  await clicar(/Novo Recebimento/);
  await pedido('Areia');
  await escolher('areia');
  await act(async () => document.querySelector('button[aria-label="Voltar"]').click());
  await pedido('Brita');
  await pronta('areia');
  assert.equal(botoes(/CONFIRMAR RECEBIMENTO/).length, 0, 'a foto da areia não confirma a brita');
  await escolher('brita');
  await pronta('brita');
  await clicar(/CONFIRMAR RECEBIMENTO/);
  assert.deepEqual([salvos[0].pedidoId, salvos[0].foto], [22, jpg('brita')]);
}));

test('despesa e vale antigos com vírgula ou data em outro formato entram no total da tela, como nos Custos', async () => {
  const [ano, mes] = HOJE.split('-');
  const despesas = [{ id: 1, obraId: 1, categoria: 'outros', valor: '1.250,50', data: `10/${mes}/${ano}` }, { id: 2, obraId: 1, categoria: 'outros', valor: 100, data: `${ano}-${mes}-11` }];
  await montar(T.TelaDespesasAvulsas, { obras: OBRAS, despesas, onBack() {}, onAdd() {}, onEditar() {}, onRemover() {} });
  assert.match(texto(), /1\.350,50/);
  await montar(T.TelaAdiantamentos, { obras: OBRAS, trabalhadores: [DIARISTA], adiantamentos: [{ id: 1, trabId: 10, valor: '80,50', data: `10/${mes}/${ano}` }], onBack() {}, onAdd() {}, onRemove() {} });
  assert.match(texto(), /R\$ 80\.50/);
});

test('ligar a hora extra não muda o que já passou: só conta do dia escolhido em diante', () => {
  const rdos = ['2026-11-30', '2026-12-01'].map(dataIso => ({ dataIso, horasTrabalhadas: { 10: 9 } }));
  const he = heDesde => horasExtrasDoPeriodo(rdos, 10, '2026-11-01', '2026-12-31', { heAutomatica: true, heHorasDia: 8, heDesde }).horas;
  assert.deepEqual([he('2026-12-01'), he(undefined)], [1, 2]);
  assert.deepEqual([jornadaDoDia({ heHorasDia: 8, heDesde: '2026-12-01' }, '2026-11-30'), jornadaDoDia({ heHorasDia: 8, heDesde: '2026-12-01' }, '2026-12-01')], [9, 8]);
});

// ── gravar só o que mudou ───────────────────────────────────
test('ficha aberta num aparelho não desfaz o que outro mudou: grava só o que foi mexido', async () => {
  const salvas = [];
  const props = { trabalhador: { ...DIARISTA, ultimoPagamento: '2026-12-04', pix: 'velho' }, obras: OBRAS, historico: {}, empresa: {}, adiantamentos: [], onBack() {}, onRemover() {}, onEditar: t => salvas.push(t) };
  const desenhar = await montar(T.TelaTrabalhadorDetalhe, props);
  await clicar(/EDITAR|Editar/);
  await mudar([...document.querySelectorAll('input')].find(i => i.value === '100'), '120');
  await desenhar({ ...props, trabalhador: { ...props.trabalhador, ultimoPagamento: '2026-12-18', pix: 'novo' } }); // o escritório pagou o ciclo e trocou o PIX
  await clicar(/SALVAR|Salvar/);
  assert.deepEqual([salvas[0].diaria, salvas[0].ultimoPagamento, salvas[0].pix], ['120', '2026-12-18', 'novo']);
});

test('dados da empresa: o Salvar leva só o que foi mexido nesta tela', async () => {
  const salvos = [];
  const props = { empresa: { razaoSocial: 'Teste', cnpj: '1', valorMarmita: 20 }, onBack() {}, onSave: m => salvos.push(m) };
  const desenhar = await montar(T.TelaConfigEmpresa, props);
  await mudar([...document.querySelectorAll('input')].find(i => i.value === 'Teste'), 'Teste Ltda');
  await desenhar({ ...props, empresa: { ...props.empresa, valorMarmita: 25 } }); // outro aparelho mudou o preço
  assert.ok([...document.querySelectorAll('input')].some(i => i.value === '25'), 'o que não foi mexido acompanha a nuvem');
  await clicar(/SALVAR|Salvar/);
  assert.deepEqual(salvos, [{ razaoSocial: 'Teste Ltda' }]);
});

// ── campo ───────────────────────────────────────────────────
test('quem entra na obra depois da presença confirmada não sai "Presente" no RDO sem ponto: a tela volta e pede o ponto', async () => {
  const r = { ponto: null, rdos: [] };
  const props = {
    obra: OBRAS[0], trabalhadores: [DIARISTA], equips: [], ativos: [], abastecimentos: [], pedidos: [], diario: [], usuario: { nome: 'Enc', perfil: 'encarregado', obraId: 1 },
    empresa: {}, historico: {}, rdosEmitidos: [], fotosObras: [], onBack() {}, onSavePresencas(p) { r.ponto = { ...p }; }, onAutoEmitirRDO: x => r.rdos.push(x), onSalvarFotoObra() {},
  };
  const desenhar = await montar(T.FluxoEncarregado, props);
  const finalizar = async () => { await clicar(/AVANÇAR/); await clicar(/FINALIZAR DIA/); };
  await clicar(/CONFIRMAR PRESENÇA/);
  await desenhar({ ...props, trabalhadores: [DIARISTA, { ...DIARISTA, id: 20, nome: 'Eva' }] }); // o escritório põe a Eva na obra com o app parado nas fotos
  await finalizar();
  await mudar(document.querySelector('textarea'), 'Assentamos piso no bloco B durante o dia todo.');
  await clicar(/FINALIZAR DIA/);
  await clicar(/^CONFIRMAR$/);
  await espera(60);
  assert.deepEqual([r.rdos.length, avisos.length], [0, 1], 'não emite o RDO e avisa');
  assert.match(avisos[0], /Eva/);
  await clicar(/CONFIRMAR PRESENÇA/);
  assert.deepEqual(r.ponto, { 10: 'Presente', 20: 'Presente' });
  await finalizar();
  assert.match(document.querySelector('textarea').value, /Assentamos piso/, 'o relato não se perde');
  await clicar(/FINALIZAR DIA/);
  await clicar(/^CONFIRMAR$/);
  await espera(60);
  assert.deepEqual([r.rdos.length, r.rdos[0]?.presencas], [1, r.ponto], 'RDO e ponto dizem a mesma coisa');
});

test('dia de falta geral: quem entra na obra depois da presença não trava o FINALIZAR DIA pedindo relato; a tela volta e diz quem falta', async () => {
  const r = { ponto: null, rdos: [] };
  const props = {
    obra: OBRAS[0], trabalhadores: [DIARISTA], equips: [], ativos: [], abastecimentos: [], pedidos: [], diario: [], usuario: { nome: 'Enc', perfil: 'encarregado', obraId: 1 },
    empresa: {}, historico: {}, rdosEmitidos: [], fotosObras: [], onBack() {}, onSavePresencas(p) { r.ponto = { ...p }; }, onAutoEmitirRDO: x => r.rdos.push(x), onSalvarFotoObra() {},
  };
  const desenhar = await montar(T.FluxoEncarregado, props);
  const finalizar = async () => { await clicar(/AVANÇAR/); await clicar(/FINALIZAR DIA/); };
  await clicar(/^Falta$/);
  await clicar(/CONFIRMAR PRESENÇA/);
  await desenhar({ ...props, trabalhadores: [DIARISTA, { ...DIARISTA, id: 20, nome: 'Eva' }] });
  await finalizar();
  assert.equal(botoes(/FINALIZAR DIA/)[0].disabled, false, 'ninguém trabalhou: não cobra relato');
  await clicar(/FINALIZAR DIA/);
  await clicar(/^CONFIRMAR$/);
  await espera(60);
  assert.deepEqual([r.rdos.length, avisos.length], [0, 1], 'não emite o RDO e avisa');
  assert.match(avisos.at(-1), /Eva/);
  await clicar(/CONFIRMAR PRESENÇA/);
  assert.deepEqual(r.ponto, { 10: 'Falta', 20: 'Presente' });
  await finalizar();
  assert.equal(botoes(/FINALIZAR DIA/)[0].disabled, true, 'com a Eva presente o relato volta a ser obrigatório');
});

test('equipamento quebrado no cadastro continua podendo ser marcado como quebrado', () => {
  assert.deepEqual(['Disponível', 'Em Uso', 'Quebrada'].map(s => proximaSituacaoEquip(s, 'Quebrada')), ['Em Uso', 'Quebrada', 'Disponível']);
  assert.equal(proximaSituacaoEquip('Em Uso', 'Disponível'), 'Disponível');
});

test('cadastro antigo sem nome não derruba busca nem lista', async () => {
  assert.deepEqual([{ nome: ' Ana ' }, {}, null, { nome: 5 }].map(nomeBusca), ['ana', '', '', '5']);
  await montar(T.TelaFornecedores, { fornecedores: [{ id: 1, nome: 'Zeca Materiais' }, { id: 2, razaoSocial: 'Sem nome' }, { id: 3, nome: 'Areal' }], onBack() {}, onAdd() {}, onEditar() {}, onRemover() {} });
  assert.match(texto(), /Areal.*Zeca Materiais/s);
});

test('vale quitado numa folha continua quitado quando se desfaz um pagamento anterior que só passou por ele (desconto 0)', async () => {
  const F = await import('../src/lib/folha.js');
  const quitar = primeira => {
    let v = [{ id: 1, trabId: 1, valor: 1000, data: '03/11/2026' }, { id: 2, trabId: 1, valor: 300, data: '10/11/2026' }];
    v = F.aplicarDescontosVales(v, [{ id: 1, valor: 1000 }, { id: 2, valor: 0 }], { folhaId: primeira, descontadoEm: 'x' });
    return F.aplicarDescontosVales(v, [{ id: 2, valor: 300 }], { folhaId: 77, descontadoEm: 'x' });
  };
  const saldos = v => v.map(F.saldoDoVale);
  const removida = F.desfazerDescontosDaFolha(quitar(66), 66);
  assert.deepEqual(saldos(removida), [1000, 0], 'folha anterior removida do histórico');
  assert.deepEqual(saldos(F.desfazerDescontosDaFolha(removida, 77)), [1000, 300], 'a folha que quitou, removida depois, reabre o vale');
  assert.deepEqual(saldos(F.desfazerCiclosDepoisDe(quitar(F.idDoCiclo(1, '2026-11-13')), 1, '2026-10-30')), [1000, 0], '"Último pagamento" voltou atrás');
});

test('folha removida do histórico devolve a parte que ELA descontou, mesmo com o vale já quitado por outra folha', async () => {
  const F = await import('../src/lib/folha.js');
  let v = [{ id: 1, trabId: 1, valor: 300, data: '10/11/2026' }];
  v = F.aplicarDescontosVales(v, [{ id: 1, valor: 100 }], { folhaId: 66, descontadoEm: 'x' });
  v = F.aplicarDescontosVales(v, [{ id: 1, valor: 200 }], { folhaId: 77, descontadoEm: 'x' });
  assert.deepEqual([v, F.desfazerDescontosDaFolha(v, 66), F.desfazerDescontosDaFolha(v, 77)].map(l => F.saldoDoVale(l[0])), [0, 100, 200]);
});
