import test from 'node:test';
import assert from 'node:assert/strict';
import { nuvem, outroAparelho } from './apoio/firestoreFalso.mjs';
import { prepararApp, E, DONO } from './apoio/appNaNuvem.mjs';

/* Consertos da revisão de 23/12/2026 no escritório: o que um aparelho grava não desfaz o que outro mudou, a folha não paga
   duas vezes e a simulação não entra por cima de dado de verdade. Dados fictícios; a nuvem é de mentira. */
const { T, avisos, perguntas, rota, act, ate, espera, local, texto, botao, montar, preparar, clicar, escrever, noServidor, encerrar } = await prepararApp(`
  export { TelaPagamentos, TelaDespesasAvulsas } from './screens/financeiro.jsx';
  export { TelaAcessosApp } from './screens/auth.jsx';
  export { TelaAdiantamentos, TabelaResumoEquipe } from './screens/equipe.jsx';
  export { TelaFolhaQuinzenal } from './screens/presenca.jsx';
  export { TelaAtivos } from './screens/equipamentos.jsx';
  export { TelaBackup } from './screens/sistema.jsx';
  export { planoDoRestauro } from './lib/restauro.js';`);
test.after(encerrar);

const OBRAS = [{ id: 1, nome: 'Obra A', local: 'X', status: 'Ativa' }, { id: 2, nome: 'Obra B', local: 'Y', status: 'Ativa' }];
const ANA = { id: 10, nome: 'Ana', cargo: 'Pedreiro', obraId: 1, diaria: '100' };
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const HOJE = iso(new Date());
const campo = valor => [...document.querySelectorAll('input')].find(i => i.value === valor);
const seletorCom = re => [...document.querySelectorAll('select')].filter(s => [...s.options].some(o => re.test(o.textContent))).pop();

// O primeiro "Equipe" do menu é o título do grupo; a tela é o último
const abrirEquipe = () => act(async () => [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Equipe').pop().click());

// ── o app gravando na nuvem ─────────────────────────────────
async function abrirFicha() {
  const linha = () => [...document.querySelectorAll('#root *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim() === 'Ana')).pop();
  await abrirEquipe();
  await ate(linha, 'Ana na lista');
  await act(async () => linha().click());
  await clicar(/^Editar$/);
}

test('voltar o "Último pagamento" na ficha reabre, na nuvem, o vale do ciclo pago por engano', async () => {
  const vale = { id: 4, trabId: 10, valor: 50, data: '10/11/2026', descontadoEm: '13/11/2026', descontado: true, folhaId: 'ciclo-10-2026-11-13', descontos: [{ folhaId: 'ciclo-10-2026-11-13', valor: 50 }] };
  await preparar({ [`${E}/trabalhadores/10`]: { ...ANA, tipoFolha: 'semanal', ultimoPagamento: '2026-11-13' }, [`${E}/adiantamentos/4`]: vale });
  await ate(() => local('adiantamentos')?.length === 1 && local('trabalhadores')?.length === 1, 'tudo chegou');
  await abrirFicha();
  await escrever(campo('2026-11-13'), '2026-11-06');
  await clicar(/^SALVAR/i);
  await ate(() => noServidor('trabalhadores/10').ultimoPagamento === '2026-11-06', 'ficha na nuvem');
  await ate(() => !noServidor('adiantamentos/4').descontadoEm, 'vale reaberto na nuvem');
  assert.deepEqual(noServidor('adiantamentos/4').descontos, []);
});

test('ficha aberta no app: o ciclo que o financeiro pagou em outro aparelho não volta ao salvar', async () => {
  await preparar({ [`${E}/trabalhadores/10`]: { ...ANA, tipoFolha: 'semanal', ultimoPagamento: '2026-11-06' } });
  await ate(() => local('trabalhadores')?.length === 1, 'ficha chegou');
  await abrirFicha();
  await act(async () => outroAparelho.gravar(`${E}/trabalhadores/10`, { ...ANA, tipoFolha: 'semanal', ultimoPagamento: '2026-11-13' }));
  await ate(() => local('trabalhadores')[0].ultimoPagamento === '2026-11-13', 'pagamento chegou aqui');
  await escrever(campo('100'), '120');
  await clicar(/^SALVAR/i);
  await ate(() => noServidor('trabalhadores/10').diaria === '120', 'diária na nuvem');
  assert.equal(noServidor('trabalhadores/10').ultimoPagamento, '2026-11-13');
});

test('salvar os dados da empresa muda só o campo mexido: preços e jornada continuam na nuvem', async () => {
  await preparar({ [`${E}/config/empresa`]: { id: 'empresa', razaoSocial: 'Teste', cnpj: '1', valorMarmita: 20, heHorasDia: 8.8 } });
  await ate(() => local('empresa')?.valorMarmita === 20, 'empresa chegou');
  await clicar(/^Empresa$/);
  await ate(() => campo('Teste'), 'campo da razão social');
  await escrever(campo('Teste'), 'Teste Ltda');
  await clicar(/^SALVAR/i);
  await ate(() => noServidor('config/empresa').razaoSocial === 'Teste Ltda', 'nome na nuvem');
  const { cnpj, valorMarmita, heHorasDia } = noServidor('config/empresa');
  assert.deepEqual([cnpj, valorMarmita, heHorasDia], ['1', 20, 8.8]);
});

test('popular a demonstração não roda em empresa que já tem lançamento', async () => {
  await preparar({ [`${E}/adiantamentos/4`]: { id: 4, trabId: 10, valor: 50, data: '10/11/2026' }, [`${E}/trabalhadores/10`]: ANA });
  await ate(() => local('adiantamentos')?.length === 1, 'vale chegou');
  const antes = JSON.stringify([...nuvem.servidor].filter(([c]) => c.startsWith(E)).sort());
  avisos.length = 0;
  await clicar(/^Popular demo$/);
  await clicar(/GERAR/i);
  assert.match(avisos[0] || '', /já tem lançamentos/);
  assert.equal(document.getElementById('km-confirm-overlay'), null, 'nem chega a perguntar');
  await espera(60);
  assert.equal(JSON.stringify([...nuvem.servidor].filter(([c]) => c.startsWith(E)).sort()), antes);
});

test('foto demorando para subir não é mandada outra vez quando o sinal oscila', async () => {
  const foto = { id: 777, obraId: 1, foto: 'data:image/jpeg;base64,/9j/', data: '10/12/2026', numero: 1 };
  await preparar({}, { fotosObras: [foto] });
  const envios = [], antes = rota.atender;
  rota.atender = async url => { if (url === '/api/foto') { envios.push(url); await new Promise(() => {}); } return antes(url); };
  for (let i = 0; i < 3; i++) { await act(async () => window.dispatchEvent(new window.Event('online'))); await espera(30); }
  rota.atender = antes;
  assert.equal(envios.length, 1);
});

// ── telas ───────────────────────────────────────────────────
test('contrato sendo digitado não se apaga quando outro aparelho mexe na obra, e a forma de pagamento não é inventada', async () => {
  const obras = [{ ...OBRAS[0], cliente: 'Prefeitura' }, OBRAS[1]];
  const desenhar = await montar(T.TelaPagamentos, { obras, onBack() {}, onEditarObra() {} });
  assert.equal(seletorCom(/Empreitada total/).value, '');
  await escrever(campo('Prefeitura'), 'Prefeitura de Teste');
  await desenhar({ obras: [{ ...obras[0], status: 'Pausada' }, OBRAS[1]], onBack() {}, onEditarObra() {} });
  assert.ok(campo('Prefeitura de Teste'), 'o que foi digitado continua');
});

const FOLHA = { obras: OBRAS, historico: {}, adiantamentos: [], empresa: {}, onBack() {}, onSalvarFolha() {}, onMarcarPago() {}, onMarcarValesDescontados() {} };
test('total gravado na folha é só de quem entrou nela, sem somar quem já estava em outra', async () => {
  const folhas = [], props = { ...FOLHA, historico: { [HOJE]: { 10: 'Presente', 20: 'Presente' } }, trabalhadores: [ANA, { ...ANA, id: 20, nome: 'Caio', obraId: 2, diaria: '70' }], onSalvarFolha: f => folhas.push(f) };
  const desenhar = await montar(T.TelaFolhaQuinzenal, props);
  await escrever(seletorCom(/Obra B/), '1');
  await clicar(/Arquivar esta folha/);
  await desenhar({ ...props, folhasSalvas: [...folhas] });
  await escrever(seletorCom(/Obra B/), 'todas');
  await clicar(/Arquivar/);
  assert.deepEqual(folhas.map(f => f.totalLiquido), [100, 70]);
});

test('apagar a data da folha diária ou semanal não derruba a tela: fica a data que estava', async () => {
  await montar(T.TelaFolhaQuinzenal, { ...FOLHA, trabalhadores: [ANA] });
  for (const regime of [/^\W*Di[áa]ri[ao]/, /^\W*Semanal/]) {
    await clicar(regime);
    const data = () => document.querySelector('input[type=date]');
    const antes = data().value;
    assert.match(antes, /^\d{4}-/);
    await escrever(data(), '');
    assert.equal(data()?.value, antes);
    assert.ok(!/NaN|Invalid/.test(texto()));
  }
});

test('ciclo marcado como pago deixa no vale o código do ciclo: é por ele que o desconto pode ser desfeito', async () => {
  const baixas = [];
  await montar(T.TelaFolhaQuinzenal, { ...FOLHA, historico: { '2026-11-09': { 10: 'Presente' } }, adiantamentos: [{ id: 1, trabId: 10, valor: 30, data: '2026-11-10' }],
    trabalhadores: [{ ...ANA, tipoFolha: 'semanal', ultimoPagamento: '2026-11-06' }], onMarcarValesDescontados: (d, info) => baixas.push([d.map(x => x.valor), info.folhaId]) });
  await clicar(/Por [Cc]iclo/);
  await clicar(/Marcar pago/i);
  assert.deepEqual(baixas, [[[30], 'ciclo-10-2026-11-13']]);
});

test('marcar a equipe toda como paga avisa quem tem dia sem ponto', async () => {
  await montar(T.TelaFolhaQuinzenal, { ...FOLHA, historico: { '2026-11-09': { 10: 'Presente' } }, trabalhadores: [{ ...ANA, equipe: 1, tipoFolha: 'semanal', ultimoPagamento: '2026-11-06' }] });
  await clicar(/Por [Cc]iclo/);
  await clicar(/^Equipe 1/);
  await clicar(/^✓ Marcar .* como paga/);
  assert.match(perguntas.at(-1), /Com dia sem ponto neste ciclo: Ana/);
});

test('folha arquivada antes de dezembro, sem o dia a dia guardado, gera o PDF com o valor pago e o calendário do ponto', async () => {
  const [ano, mes] = HOJE.split('-').map(Number), fim = new Date(ano, mes, 0).getDate();
  const conta = { trabId: 10, nome: 'Ana', bruto: 900, liquido: 900, adiantDesconto: 0, valeRestante: 0, presentes: 9, faltas: 0, atestados: 0, feriados: 0, diasPagos: 9, diaria: 100, heHoras: 0, tipoFolha: 'mensal', anoInicio: ano, mesInicio: mes - 1, diaInicio: 1, anoFim: ano, mesFim: mes - 1, diaFim: fim };
  await montar(T.TelaFolhaQuinzenal, { ...FOLHA, historico: { [HOJE]: { 10: 'Presente' } }, trabalhadores: [ANA], folhasSalvas: [{ id: 1, ts: 1, itens: [conta] }] });
  await clicar(/^\W*Mensal/);
  assert.match(texto(), /já foi arquivada/);
  window.__kmzeroUltimoDocumento = null;
  await clicar(/PDF/);
  assert.match(window.__kmzeroUltimoDocumento?.html || '', /900,00/);
  assert.ok(!/Sem dias no período/.test(window.__kmzeroUltimoDocumento.html), "calendário do ponto preenchido");
  document.getElementById('km-doc-viewer')?.remove();
});

test('resumo da equipe: emprestado "apenas hoje" pesa na obra dele, não na que pediu', async () => {
  await montar(T.TabelaResumoEquipe, { obras: OBRAS, historico: {}, trabalhadores: [{ ...ANA, obraId: 2, obraTemporaria: { origem: 1, destino: 2, dia: HOJE } }], onNav() {} });
  await act(async () => document.querySelector('#root > div > div').click());
  await escrever(seletorCom(/Obra B/), '2');
  assert.match(texto(), /0 trabalhador\(es\)/);
  await escrever(seletorCom(/Obra B/), '1');
  assert.match(texto(), /1 trabalhador\(es\)/);
});

test('digitar o ano aos poucos não apaga a data do vale nem a da despesa', async () => {
  const vales = [];
  const data = () => document.querySelector('input[type=date]');
  await montar(T.TelaAdiantamentos, { obras: OBRAS, trabalhadores: [ANA], adiantamentos: [], onBack() {}, onAdd: v => vales.push(v), onRemove() {} });
  await clicar(/novo|registrar|adicionar|\+/i);
  await escrever(data(), '0002-12-05');
  assert.equal(data().value, '0002-12-05', 'vale');
  await escrever(data(), '2026-12-05');
  await escrever(seletorCom(/Ana/), '10');
  await escrever(document.querySelector('input[type=number]'), '50');
  await clicar(/^REGISTRAR$/);
  assert.deepEqual([vales[0]?.data, vales[0]?.valor], ['05/12/2026', 50]);
  await montar(T.TelaDespesasAvulsas, { obras: OBRAS, despesas: [], onBack() {}, onAdd() {}, onEditar() {}, onRemover() {} });
  await clicar(/^\+ Nova/i);
  await escrever(data(), '0002-12-05');
  assert.equal(data().value, '0002-12-05', 'despesa');
});

test('máquina sem placa (betoneira, retro) é cadastrada; sem nome ou obra a tela diz o que falta', async () => {
  const novos = [];
  await montar(T.TelaAtivos, { obras: OBRAS, ativos: [], abastecimentos: [], onBack() {}, onAdd: a => novos.push(a), onEditar() {}, onRemover() {}, onAbastecer() {} });
  await clicar(/Cadastrar ativo/);
  await clicar(/^ADICIONAR$/);
  assert.match(avisos[0] || '', /nome e a obra/);
  await escrever(document.querySelector('input[list=catalogo-frota]'), 'Betoneira 1');
  await escrever([...document.querySelectorAll('select')].pop(), '1');
  await clicar(/^ADICIONAR$/);
  assert.deepEqual(novos.map(a => [a.nome, a.placa, a.obraId]), [['Betoneira 1', '', 1]]);
});

// ── acessos ─────────────────────────────────────────────────
test('quem tem menos áreas corrige o telefone do colega com mais, sem mexer no acesso dele, e não o desativa', async () => {
  const colega = { nome: 'Rui', email: 'rui@exemplo.invalid', perfil: 'gestor', acessos: null, cargo: 'Engenheiro', ativo: true, empresaId: 'emp1', tel: '111' };
  await preparar({ 'usuarios/uRui': colega });
  await montar(T.TelaAcessosApp, { usuario: { ...DONO, firebaseUid: 'uDona', acessos: ['visao', 'equipe'] }, usuarios: [{ ...colega, id: 'uRui', firebaseUid: 'uRui' }], obras: OBRAS, empresa: {}, donoUid: 'uOutro', onBack() {} });
  await clicar(/Desativar/);
  assert.match(avisos[0] || '', /tem mais áreas do que você/);
  assert.equal(perguntas.length, 0);
  await clicar(/Editar/);
  await escrever(campo('111'), '222');
  await clicar(/SALVAR/);
  await ate(() => nuvem.servidor.get('usuarios/uRui').tel === '222', 'telefone na nuvem');
  assert.match(avisos.at(-1), /Acesso atualizado/);
  assert.equal(nuvem.servidor.get('usuarios/uRui').acessos ?? null, null, 'o acesso total dele continua');
});

// ── backup ──────────────────────────────────────────────────
test('desistir de restaurar não mexe nos anexos deste aparelho', async () => {
  await preparar();
  let abriu = 0;
  const antes = globalThis.indexedDB, sim = globalThis.confirm;
  globalThis.indexedDB = window.indexedDB = { open() { abriu++; throw new Error('sem IndexedDB no teste'); } };
  globalThis.confirm = window.confirm = m => { perguntas.push(m); return false; };
  try {
    await montar(T.TelaBackup, { todoEstado: { fotosObras: [{ id: 1 }, { id: 2, foto: 'data:image/jpeg;base64,/9j/' }] }, onBack() {}, onRestaurar: async (d, { confirmar }) => (await confirmar({ faltam: 1, mudaram: 0, fotos: 0 })) ? {} : null });
    assert.match(texto(), /1 foto\(s\) da galeria ainda não carregaram/);
    await clicar(/Ou colar texto JSON/);
    await escrever(document.querySelector('textarea'), JSON.stringify({ obras: [], trabalhadores: [], anexosLocais: [{ id: 'x' }], _kmzeroBackup: { tipo: 'kmzero-saida-v1', empresaId: 'emp1' } }));
    await act(async () => [...document.querySelectorAll('button')].filter(b => /importar|restaurar|mesclar/i.test(b.textContent)).pop().click());
    await espera(30);
    assert.match(perguntas[0] || '', /Restaurar este backup/);
    assert.equal(abriu, 0);
  } finally { globalThis.indexedDB = window.indexedDB = antes; globalThis.confirm = window.confirm = sim; }
});

test('restaurar: RDO do arquivo refeito depois do que está na nuvem entra; foto que já existe nunca é trocada', () => {
  const hoje = { rdosEmitidos: [{ id: 5, clima: 'Sol', atualizadoEm: 1000 }, { id: 6, clima: 'Sol', atualizadoEm: 9000 }], fotosObras: [{ id: 'f1', fotoPath: 'x', legenda: 'nova' }] };
  const arquivo = { rdosEmitidos: [{ id: 5, clima: 'Chuva', atualizadoEm: 5000 }, { id: 6, clima: 'Chuva', atualizadoEm: 5000 }], fotosObras: [{ id: 'f1', legenda: 'velha', foto: 'data:image/jpeg;base64,/9j/' }] };
  assert.deepEqual(T.planoDoRestauro(arquivo, hoje).entram.rdosEmitidos.map(r => r.id), [5]);
  const { entram, mudaram } = T.planoDoRestauro(arquivo, hoje, true);
  assert.deepEqual([entram.rdosEmitidos.map(r => r.id), entram.fotosObras, mudaram], [[5, 6], [], 1]);
});
