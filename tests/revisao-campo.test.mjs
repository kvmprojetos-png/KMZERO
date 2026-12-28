import test from 'node:test';
import assert from 'node:assert/strict';
import { prepararTelas } from './apoio/telas.mjs';
import cron from '../api/cron-avisos.js';

/* Consertos da revisão de 23/12/2026 no campo: fechamento do dia, fotos, RDO e produção. Dados fictícios, sem Firebase nem rede. */
const { T, avisos, montar, clicar, mudar, texto, botoes, seletorCom, documento, espera, fechar } = await prepararTelas(`
  export { FluxoEncarregado } from './screens/presenca.jsx';
  export { TelaProdutividade, TelaRDO, gerarPDFRDORabnt } from './screens/rdo.jsx';
  export { TelaFotos } from './screens/midia.jsx';
  export { carimbarFoto } from './screens/suprimentos.jsx';
  export { resumoRDO } from './components/PreviaRDO.jsx';`);
test.after(fechar);

const OBRAS = [{ id: 1, nome: 'Obra A', local: 'X', status: 'Ativa' }, { id: 2, nome: 'Obra B', local: 'Y', status: 'Ativa' }];
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const HOJE = iso(new Date()), HOJE_BR = HOJE.split('-').reverse().join('/');
const ENC = { nome: 'Enc', perfil: 'encarregado', obraId: 1 };
const ANA = { id: 10, nome: 'Ana', cargo: 'Pedreiro', obraId: 1, diaria: '100' }, BIA = { ...ANA, id: 11, nome: 'Bia' };
const FOTO = 'data:image/jpeg;base64,/9j/';

async function abrirDia(extra = {}) {
  const rdos = [];
  await montar(T.FluxoEncarregado, { obra: OBRAS[0], trabalhadores: [ANA], equips: [], ativos: [], abastecimentos: [], pedidos: [], diario: [], usuario: ENC, empresa: {},
    historico: {}, rdosEmitidos: [], fotosObras: [], onBack() {}, onSavePresencas() {}, onAutoEmitirRDO: x => rdos.push(x), onSalvarFotoObra() {}, ...extra });
  return rdos;
}

// ── fechamento do dia ───────────────────────────────────────
test('jornada quebrada (8,8 h) e hora já lançada (3,5 h) aparecem no seletor: ele não mostra uma hora e grava outra', async () => {
  const seletores = () => [...document.querySelectorAll('select')].map(s => s.value);
  const empresa = { heHorasDia: 8.8, heHorasSexta: 8.8 };
  const ajustar = async () => { while (botoes(/^\s*\S*\s*[\d.,]+h/).length && !document.querySelector('select')) await clicar(/^\s*\S*\s*[\d.,]+h/); };
  await abrirDia({ empresa });
  await ajustar();
  assert.ok(seletores().includes('8.8'), `jornada da empresa: ${seletores()}`);
  await abrirDia({ empresa, historico: { [HOJE]: { 10: 'Presente' } }, rdosEmitidos: [{ id: 5, numero: 1, obraId: 1, data: HOJE_BR, dataIso: HOJE, presencas: { 10: 'Presente' }, horasTrabalhadas: { 10: 3.5 } }] });
  await ajustar();
  assert.ok(seletores().includes('3.5'), `hora já lançada: ${seletores()}`);
});

test('fechar o dia de novo conta as fotos que o RDO já tinha', async () => {
  const rdos = await abrirDia({ historico: { [HOJE]: { 10: 'Presente' } }, rdosEmitidos: [{ id: 5, numero: 1, obraId: 1, data: HOJE_BR, dataIso: HOJE, presencas: { 10: 'Presente' }, fotos: [FOTO, FOTO] }] });
  await clicar(/CONFIRMAR PRESENÇA/);
  for (let i = 0; i < 6 && !document.querySelector('textarea'); i++) await T.act(async () => [...document.querySelectorAll('button')].pop().click());
  await mudar(document.querySelector('textarea'), 'Assentamos piso no bloco B durante o dia todo.');
  await clicar(/FINALIZAR DIA/);
  await clicar(/^CONFIRMAR$/);
  await espera(30);
  assert.match(rdos[0]?.observacoes || '', /2 foto\(s\) registrada/);
});

test('quem sai da obra depois da presença confirmada continua no RDO com as horas enquanto o ponto for daqui; transferido leva o ponto e sai', async () => {
  const fechar = async historicoDepois => {
    const r = { rdos: [], pontos: [] };
    const props = { obra: OBRAS[0], trabalhadores: [ANA, BIA], equips: [], ativos: [], abastecimentos: [], pedidos: [], diario: [], usuario: ENC, empresa: { valorCafeManha: 5, valorCafeTarde: 5 }, historico: {}, rdosEmitidos: [],
      fotosObras: [], onBack() {}, onSavePresencas: p => r.pontos.push(p), onAutoEmitirRDO: x => r.rdos.push(x), onSalvarFotoObra() {} };
    const desenhar = await montar(T.FluxoEncarregado, props);
    await mudar(document.querySelector('select'), '11'); // Ana fez 11 h
    await clicar(/CONFIRMAR PRESENÇA/);
    await desenhar({ ...props, trabalhadores: [BIA], historico: { [HOJE]: historicoDepois } }); // o escritório tira a Ana da obra com o app nas fotos
    await clicar(/←|‹|Voltar/); // confere a presença de novo: o ponto da Ana não é reenviado e ela não se perde
    await clicar(/CONFIRMAR PRESENÇA/);
    await clicar(/AVANÇAR/);
    await clicar(/FINALIZAR DIA/);
    await mudar(document.querySelector('textarea'), 'Assentamos piso no bloco B durante o dia todo.');
    await clicar(/FINALIZAR DIA/);
    await clicar(/^CONFIRMAR$/);
    await espera(30);
    assert.deepEqual(r.pontos.map(p => Object.keys(p)), [['10', '11'], ['11']]);
    return r.rdos[0];
  };
  const pelaFicha = await fechar({ 10: 'Presente', 11: 'Presente' }); // ficha trocada ou apagada: o ponto do dia segue nesta obra
  assert.deepEqual([pelaFicha.presencas, pelaFicha.horasTrabalhadas[10], pelaFicha.totalHE > 0, pelaFicha.totalAlimentacao], [{ 10: 'Presente', 11: 'Presente' }, 11, true, 20]);
  const transferida = await fechar({ 11: 'Presente' }); // Movimentações: o ponto foi para a outra obra
  assert.deepEqual([transferida.presencas, transferida.horasTrabalhadas[10]], [{ 11: 'Presente' }, undefined]);
});

test('de quem saiu da obra, o RDO segue o ponto da nuvem: recusado não conta, corrigido pelo escritório vale a correção', async () => {
  const fechar = async ({ recusa = [], depois }) => {
    const rdos = []; let responder;
    const props = { obra: OBRAS[0], trabalhadores: [ANA, BIA], equips: [], ativos: [], abastecimentos: [], pedidos: [], diario: [], usuario: ENC, empresa: { valorCafeManha: 5, valorCafeTarde: 5 }, historico: {}, rdosEmitidos: [],
      fotosObras: [], onBack() {}, onSavePresencas: () => new Promise(r => { responder = () => r(recusa); }), onAutoEmitirRDO: x => rdos.push(x), onSalvarFotoObra() {} };
    const desenhar = await montar(T.FluxoEncarregado, props);
    await clicar(/CONFIRMAR PRESENÇA/);
    await desenhar({ ...props, trabalhadores: [BIA], historico: { [HOJE]: depois } });
    await T.act(async () => responder()); // o sinal voltou e a nuvem respondeu
    await clicar(/AVANÇAR/);
    await clicar(/FINALIZAR DIA/);
    await mudar(document.querySelector('textarea'), 'Assentamos piso no bloco B durante o dia todo.');
    await clicar(/FINALIZAR DIA/);
    await clicar(/^CONFIRMAR$/);
    await espera(30);
    return [rdos[0].presencas, rdos[0].totalAlimentacao];
  };
  // transferida enquanto o celular estava sem sinal: o ponto recusado continua guardado no aparelho
  assert.deepEqual(await fechar({ recusa: ['10'], depois: { 10: 'Presente', 11: 'Presente' } }), [{ 11: 'Presente' }, 10]);
  assert.deepEqual(await fechar({ depois: { 10: 'Falta', 11: 'Presente' } }), [{ 10: 'Falta', 11: 'Presente' }, 10]);
});

// ── fotos ───────────────────────────────────────────────────
test('celular sem memória para o carimbo: a foto segue sem ele, em vez de prender o envio', async () => {
  const { Image, HTMLCanvasElement } = globalThis, criar = document.createElement;
  globalThis.Image = class { width = 10; height = 10; set src(_) { setImmediate(() => { try { this.onload(); } catch { /* o navegador só registra o erro */ } }); } };
  document.createElement = function (tag) { if (tag === 'canvas') return { getContext: () => null }; return criar.apply(document, arguments); };
  try {
    const r = await Promise.race([T.carimbarFoto(FOTO, { numero: 1, obra: 'Obra A', autor: 'Enc', data: '', hora: '' }), new Promise(ok => setTimeout(ok, 500, 'preso'))]);
    assert.equal(r, FOTO);
  } finally { document.createElement = criar; Object.assign(globalThis, { Image, HTMLCanvasElement }); }
});

test('sinal ruim: a tela de fotos avisa que ficou guardado, não espera a nuvem para sempre', async () => {
  const relogio = globalThis.setTimeout, imagem = globalThis.Image, salvas = [];
  globalThis.setTimeout = (f, ms, ...a) => relogio(f, ms === 8000 ? 30 : ms, ...a); // o prazo da tela, encurtado
  globalThis.Image = class { set src(_) { setImmediate(() => this.onerror()); } };
  try {
    await montar(T.TelaFotos, { obra: OBRAS[0], usuario: ENC, onBack() {}, onSalvar: f => { salvas.push(f); return new Promise(() => {}); } });
    const arquivo = document.querySelector('input[type=file]');
    Object.defineProperty(arquivo, 'files', { value: ['a', 'b'].map(n => new window.File(['x'], `${n}.jpg`, { type: 'image/jpeg' })) });
    await T.act(async () => arquivo.dispatchEvent(new window.Event('change', { bubbles: true })));
    await espera(100);
    await clicar(/enviar|salvar/i);
    await espera(200);
    assert.equal(salvas.length, 2, 'as duas já estão no aparelho');
    assert.match(texto(), /2 foto\(s\) registrada/);
    assert.ok(!/Envio à nuvem confirmado/.test(texto()));
  } finally { globalThis.setTimeout = relogio; globalThis.Image = imagem; }
});

// ── RDO: mesma hora extra da folha ──────────────────────────
test('9 horas na sexta é 1 hora extra no PDF do RDO e na prévia, como na folha', () => {
  const rdo = { trabalhadores: [ANA, BIA], presencas: { 10: 'Presente', 11: 'Presente' }, presencasDoRdo: true, horasTrabalhadas: { 10: 9 } };
  T.gerarPDFRDORabnt({ numero: 1, obra: OBRAS[0], data: '11/12/2026', clima: 'Bom', observacoes: '', ativos: [], abastecimentos: [], pedidos: [], ocorrencias: [], encarregado: 'Enc', empresa: { heAdicional: 60 }, ...rdo });
  const tabela = documento().querySelector('table.compacto');
  assert.match(tabela.querySelector('thead').textContent, /Extra 60%/);
  const numero = td => Number(td.textContent.replace(/[^\d,]/g, '').replace(',', '.')) || 0;
  const linhas = [...tabela.querySelectorAll('tbody tr')].slice(0, 2).map(tr => [numero(tr.children[5]), numero(tr.children[6])]);
  assert.deepEqual(linhas, [[9, 1], [8, 0]], 'sem hora lançada vale a jornada da sexta, 8 h');
  assert.equal(T.resumoRDO({ rdo: { obraId: 1, data: '11/12/2026', dataIso: '2026-12-11', presencas: rdo.presencas, horasTrabalhadas: { 10: 9 } }, trabalhadores: [ANA, BIA] }).totalHE, 1);
});

test('consolidado da semana: refeição de quem fez meia diária não entra, como no RDO do dia e nos Custos', async () => {
  const refeicao = { cafeManha: true };
  await montar(T.TelaRDO, { obras: OBRAS, trabalhadores: [ANA, BIA], ativos: [], abastecimentos: [], pedidos: [], historico: {}, diario: [], usuario: { nome: 'G', perfil: 'gestor' }, empresa: { valorCafeManha: 5 },
    rdosEmitidos: [{ id: 1, numero: 1, obraId: 1, data: HOJE_BR, dataIso: HOJE, presencas: { 10: 'Presente', 11: 'Meia' }, alimentacao: { 10: refeicao, 11: refeicao } }],
    recebimentos: [], fotosObras: [], despesasAvulsas: [], movimentacoes: [], movEquip: [], produtividade: [], cronogramas: {}, onBack() {}, onEmitirRDO() {}, onUpdateRDO() {}, onRemoveRDO() {}, podeCriarRdoDia: true, obraInicialId: 1 });
  await clicar(/RDO Semanal Consolidado/);
  const linhas = [...documento().querySelectorAll('table.compacto tbody tr')].map(tr => [...tr.children].map(td => td.textContent.trim()));
  const alimentacaoDe = nome => Number(linhas.find(l => l[0].includes(nome))[6].replace(/[^\d,]/g, '').replace(',', '.')) || 0;
  assert.ok(alimentacaoDe('Ana') > 0);
  assert.equal(alimentacaoDe('Bia'), 0);
});

// ── RDO: a janela de edição aberta enquanto o dia anda ──────
test('RDO fechado pelo encarregado com a janela de edição aberta: salvar leva só o que o escritório mudou', async () => {
  const relato = 'Concretagem da laje do bloco B, sem parada.';
  const gerado = `${relato}\n\nRelatório gerado automaticamente ao finalizar o dia. 2 presente(s), 0 falta(s). 1 foto(s) registrada(s).`;
  const aberto = { id: 7, numero: 3, obraId: 1, data: HOJE_BR, dataIso: HOJE, clima: 'Bom', observacoes: '', encarregado: 'Escritório', fotos: [], qtdFotosNaGaleria: 0 };
  const fechado = { ...aberto, encarregado: 'Zé', atualizadoEm: 99, presencas: { 10: 'Presente', 11: 'Presente' }, horasTrabalhadas: { 10: 10, 11: 9 }, totalHE: 1, alimentacao: { 10: { marmita: true } },
    totalAlimentacao: 20, relatoDia: relato, observacoes: gerado, observacoesGeradas: gerado, fotos: [FOTO], qtdFotosNaGaleria: 1 };
  const salvos = [], props = { obras: OBRAS, trabalhadores: [ANA, BIA], ativos: [], abastecimentos: [], pedidos: [], historico: {}, diario: [], usuario: { nome: 'G', perfil: 'gestor' }, empresa: {}, recebimentos: [],
    fotosObras: [], despesasAvulsas: [], movimentacoes: [], movEquip: [], produtividade: [], cronogramas: {}, onBack() {}, onEmitirRDO() {}, onUpdateRDO: r => salvos.push(r), onRemoveRDO() {}, podeCriarRdoDia: true, obraInicialId: 1 };
  const editar = async (antes, depois, mexer) => {
    const desenhar = await montar(T.TelaRDO, { ...props, rdosEmitidos: [antes] });
    await T.act(async () => document.querySelector('button[title="Editar"]').click());
    await desenhar({ ...props, rdosEmitidos: depois ? [depois] : [] }); // chegou da obra, ou de outro computador, com a janela daqui aberta
    await mexer();
    await clicar(/SALVAR ALTERAÇÕES/);
    return salvos.pop();
  };
  const clima = () => mudar(seletorCom(/Garoa/), 'Chuvoso');
  const observacoes = t => () => mudar([...document.querySelectorAll('textarea')].pop(), t);

  assert.deepEqual(await editar(aberto, fechado, clima), { ...fechado, clima: 'Chuvoso' }, 'presenças, horas, refeições, relato e fotos do fechamento ficam');
  assert.deepEqual(await editar(aberto, fechado, observacoes('Faltou material.')), { ...fechado, observacoes: `Faltou material.\n\nRelato do encarregado: ${relato}` }, 'o texto do escritório e o relato');
  assert.deepEqual(await editar({ ...aberto, observacoes: 'Nota' }, { ...fechado, observacoes: 'Nota' }, observacoes('')), { ...fechado, observacoes: '' }, 'texto apagado de propósito sai');
  const outroDia = { ...fechado, data: '01/12/2026', dataIso: '2026-12-01' };
  assert.deepEqual(await editar(aberto, outroDia, clima), { ...outroDia, clima: 'Chuvoso' }, 'a data que outro corrigiu não volta');
  assert.deepEqual(await editar(aberto, aberto, async () => {}), aberto, 'salvar sem mexer não muda nada');

  assert.equal(await editar(aberto, null, clima), undefined, 'excluído em outro aparelho: salvar aqui não traz o RDO de volta');
  assert.match(avisos.join(), /excluído/);
  assert.equal(botoes(/SALVAR ALTERAÇÕES/).length, 1, 'a janela fica aberta, para a pessoa copiar o que escreveu');
});

// ── o que a nuvem recusaria do encarregado ──────────────────
test('produção: o encarregado só vê a obra dele e não tem botão de apagar; o escritório tem os dois', async () => {
  for (const [usuario, obras, lixeiras] of [[ENC, 1, 0], [{ nome: 'G', perfil: 'gestor' }, 2, 1]]) {
    await montar(T.TelaProdutividade, { obras: OBRAS, usuario, produtividade: [{ id: 3, obraId: 1, tipo: 'Reboco', qtd: 10, unidade: 'm²', data: HOJE_BR, ts: 1 }], onBack() {}, onAdd() {}, onRemove() {} });
    assert.equal(document.querySelector('select').options.length, obras, usuario.perfil);
    assert.equal(document.querySelectorAll('.km-botao-remover').length, lixeiras, usuario.perfil);
  }
});

test('produção com quantidade antiga gravada como texto: a tela abre e soma certo', async () => {
  const p = (id, qtd) => ({ id, obraId: 1, tipo: 'Reboco', qtd, unidade: 'm²', data: HOJE_BR, ts: id });
  await montar(T.TelaProdutividade, { obras: OBRAS, usuario: ENC, produtividade: [p(1, '12,50'), p(2, 10), p(3, null)], onBack() {}, onAdd() {}, onRemove() {} });
  assert.match(texto(), /22\.50 m²/);
});

test('consolidado da semana soma certo a produção com quantidade antiga gravada como texto', async () => {
  const p = (id, qtd) => ({ id, obraId: 1, tipo: 'Reboco', qtd, unidade: 'm²', data: HOJE_BR, ts: Date.now() });
  await montar(T.TelaRDO, { obras: OBRAS, trabalhadores: [ANA], ativos: [], abastecimentos: [], pedidos: [], historico: {}, diario: [], usuario: { nome: 'G', perfil: 'gestor' }, empresa: {},
    rdosEmitidos: [{ id: 1, numero: 1, obraId: 1, data: HOJE_BR, dataIso: HOJE, presencas: { 10: 'Presente' } }],
    recebimentos: [], fotosObras: [], despesasAvulsas: [], movimentacoes: [], movEquip: [], produtividade: [p(1, '12,50'), p(2, 10)], cronogramas: {}, onBack() {}, onEmitirRDO() {}, onUpdateRDO() {}, onRemoveRDO() {}, podeCriarRdoDia: true, obraInicialId: 1 });
  await clicar(/RDO Semanal Consolidado/);
  const linha = [...documento().querySelectorAll('tbody tr')].find(tr => tr.children[0]?.textContent.trim() === 'Reboco');
  assert.equal(linha?.children[1].textContent.trim(), '22,5');
});

// ── volta do emprestado "apenas hoje" ───────────────────────
test('o servidor aceita a etapa "virada", que devolve o emprestado de madrugada', async () => {
  const antes = { ...process.env }, res = { setHeader() {}, status(c) { this.codigo = c; return this; }, json() { return this; } }, erro = console.error;
  for (const k of Object.keys(process.env)) if (/^FIREBASE|^GOOGLE/.test(k)) delete process.env[k]; // sem credencial: para antes de qualquer rede
  Object.assign(process.env, { CRON_SECRET: 'segredo-teste', CRON_EMPRESA_IDS: 'empresa-1' });
  console.error = () => {};
  try { await cron({ method: 'GET', headers: { authorization: 'Bearer segredo-teste' }, query: { etapa: 'virada' } }, res); }
  finally { console.error = erro; for (const k of ['CRON_SECRET', 'CRON_EMPRESA_IDS']) { if (antes[k] === undefined) delete process.env[k]; } Object.assign(process.env, antes); }
  assert.equal(res.codigo, 503, 'passou pela etapa e parou por falta de credencial (400 = etapa recusada)');
});
