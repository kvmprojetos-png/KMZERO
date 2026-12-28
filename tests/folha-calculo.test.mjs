import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HE_PADRAO, jornadaDoDia, adicionalHE, heConfigurada, heNaFolha,
  horasExtrasDoDia, valorHoraNormal, valorHoraExtra,
  horasExtrasDoPeriodo, valorHEDoPeriodo, brutoSalarioFixo,
} from '../src/lib/folha.js';

/* Primeiros testes de conta de FOLHA do projeto. A auditoria de dez/2026 achou 4 bugs
   financeiros aqui e registrou que nenhuma suíte exercitava TelaFolhaQuinzenal.
   Dezembro de 2026: dia 4 é sexta, dia 7 é segunda. Fevereiro de 2026 tem 28 dias. */

const DIARISTA = { id: 'd1', formaCalculo: 'diaria', diaria: '180' };
const CLT = { id: 'c1', formaCalculo: 'mensal_fixo', salarioFixo: '3000' };

test('HE fica DESLIGADA enquanto a empresa não configurar (ninguém tem salário mudado por deploy)', () => {
  for (const e of [undefined, null, {}, { heAutomatica: false }, { heAutomatica: 'sim' }]) {
    assert.equal(heConfigurada(e), false);
    assert.equal(heNaFolha(e, DIARISTA), false);
  }
  assert.equal(heConfigurada({ heAutomatica: true }), true);
  assert.equal(heNaFolha({ heAutomatica: true }, DIARISTA), true);
});

test('a ficha do colaborador abre exceção nos dois sentidos, como pagaFeriado já faz', () => {
  const ligada = { heAutomatica: true }, desligada = { heAutomatica: false };
  assert.equal(heNaFolha(ligada, { ...DIARISTA, pagaHoraExtra: false }), false);
  assert.equal(heNaFolha(desligada, { ...DIARISTA, pagaHoraExtra: true }), true);
});

test('a 9ª hora de SEXTA vira extra (antes a comparação era > 9 em todo dia da semana)', () => {
  assert.equal(jornadaDoDia({}, '2026-12-04'), 8);  // sexta
  assert.equal(jornadaDoDia({}, '2026-12-07'), 9);  // segunda
  assert.equal(horasExtrasDoDia(9, {}, '2026-12-04'), 1); // era 0: o bug
  assert.equal(horasExtrasDoDia(9, {}, '2026-12-07'), 0);
  assert.equal(horasExtrasDoDia(12, {}, '2026-12-07'), 3);
  // nunca negativo nem NaN
  for (const h of [undefined, null, '', 'abc', -5, 4]) assert.equal(horasExtrasDoDia(h, {}, '2026-12-07'), 0);
});

test('jornada e adicional são parametrizáveis por empresa, com os padrões de hoje', () => {
  assert.deepEqual({ ...HE_PADRAO }, { horasDia: 9, horasSexta: 8, adicional: 50, divisorMensal: 220 });
  const e = { heHorasDia: 8, heHorasSexta: 6, heAdicional: 100 };
  assert.equal(jornadaDoDia(e, '2026-12-07'), 8);
  assert.equal(jornadaDoDia(e, '2026-12-04'), 6);
  assert.equal(adicionalHE(e), 100);
  assert.equal(adicionalHE({}), 50);
  assert.equal(adicionalHE({ heAdicional: 0 }), 0); // zero configurado é válido, não cai no padrão
});

test('valor da hora: diarista pela jornada do dia, mensalista pelo divisor; sem valor devolve null', () => {
  assert.equal(valorHoraNormal(DIARISTA, {}, '2026-12-07'), 20);        // 180/9
  assert.equal(valorHoraNormal(DIARISTA, {}, '2026-12-04'), 22.5);      // 180/8, sexta
  assert.equal(valorHoraExtra(DIARISTA, {}, '2026-12-07'), 30);         // 20 x 1,5
  assert.equal(valorHoraNormal(CLT, {}, '2026-12-07'), 3000 / 220);
  assert.equal(valorHoraNormal({ salarioMensal: '2200' }, {}, '2026-12-07'), 10); // cadastro antigo
  assert.equal(valorHoraNormal({ formaCalculo: 'hora' }, {}, '2026-12-07'), null);
  assert.equal(valorHoraExtra({ formaCalculo: 'producao' }, {}, '2026-12-07'), null);
});

test('HE do período sai dos RDOs emitidos, respeita o recorte e não paga dia não computado', () => {
  const rdos = [
    { dataIso: '2026-12-07', horasTrabalhadas: { d1: 12 } },               // seg: +3
    { dataIso: '2026-12-04', horasTrabalhadas: { d1: 9 } },                // sex: +1
    { dataIso: '2026-12-08', horasTrabalhadas: { d1: 9 } },                // ter: 0
    { dataIso: '2026-12-09', horasTrabalhadas: { d1: 10, outro: 12 } },    // qua: +1
    { dataIso: '2026-11-30', horasTrabalhadas: { d1: 12 } },               // fora do período
  ];
  const r = horasExtrasDoPeriodo(rdos, 'd1', '2026-12-01', '2026-12-15', {});
  assert.equal(r.horas, 5);
  assert.deepEqual(r.porDia.map(d => d.iso), ['2026-12-04', '2026-12-07', '2026-12-09']);

  // dia que a folha não contou (falta) não gera HE
  const semQuarta = horasExtrasDoPeriodo(rdos, 'd1', '2026-12-01', '2026-12-15', {}, iso => iso !== '2026-12-09');
  assert.equal(semQuarta.horas, 4);

  // dois RDOs no mesmo dia não somam: fica o maior
  const dobrado = horasExtrasDoPeriodo(
    [{ dataIso: '2026-12-07', horasTrabalhadas: { d1: 12 } }, { dataIso: '2026-12-07', horasTrabalhadas: { d1: 11 } }],
    'd1', '2026-12-01', '2026-12-15', {});
  assert.equal(dobrado.horas, 3);

  // entrada suja não quebra
  for (const v of [null, undefined, [], [null, {}, { dataIso: 'xx' }]]) {
    assert.equal(horasExtrasDoPeriodo(v, 'd1', '2026-12-01', '2026-12-15', {}).horas, 0);
  }
});

test('valor da HE do período usa o valor-hora de CADA dia (a hora de sexta vale mais)', () => {
  const { porDia } = horasExtrasDoPeriodo(
    [{ dataIso: '2026-12-04', horasTrabalhadas: { d1: 9 } },   // sexta: 1h a 22,50 x1,5 = 33,75
     { dataIso: '2026-12-07', horasTrabalhadas: { d1: 12 } }], // segunda: 3h a 20 x1,5 = 90
    'd1', '2026-12-01', '2026-12-15', {});
  assert.equal(valorHEDoPeriodo(porDia, DIARISTA, {}), 123.75);
  assert.equal(valorHEDoPeriodo(porDia, { formaCalculo: 'hora' }, {}), 0); // sem valor na ficha: não inventa
  assert.equal(valorHEDoPeriodo([], DIARISTA, {}), 0);
});

/* ── BUG-02: salário fixo CLT ──────────────────────────────────────────── */

test('salário fixo: mês cheio paga o salário, em mês de 31 dias e em fevereiro', () => {
  // o regime mensal já pagava certo (30/30); este teste guarda que continua
  const dez = brutoSalarioFixo({ salarioFixo: 3000, iniIso: '2026-12-01', fimIso: '2026-12-31' });
  assert.equal(dez.bruto, 3000);
  assert.equal(dez.diasCorridos, 31);
  const fev = brutoSalarioFixo({ salarioFixo: 3000, iniIso: '2026-02-01', fimIso: '2026-02-28' });
  assert.equal(fev.bruto, 3000);
});

test('salário fixo: as duas quinzenas somam exatamente o salário do mês', () => {
  // era aqui o furo: 15 + 16 dias sobre divisor 30 somavam 3.100 em dezembro,
  // e 14 + 14 somavam 2.800 em fevereiro
  const q1 = brutoSalarioFixo({ salarioFixo: 3000, iniIso: '2026-12-01', fimIso: '2026-12-15' });
  const q2 = brutoSalarioFixo({ salarioFixo: 3000, iniIso: '2026-12-16', fimIso: '2026-12-31' });
  assert.equal(+(q1.bruto + q2.bruto).toFixed(2), 3000);
  assert.equal(+((3000 / 30) * 15 + (3000 / 30) * 16).toFixed(2), 3100); // a conta antiga
  const f1 = brutoSalarioFixo({ salarioFixo: 3000, iniIso: '2026-02-01', fimIso: '2026-02-14' });
  const f2 = brutoSalarioFixo({ salarioFixo: 3000, iniIso: '2026-02-15', fimIso: '2026-02-28' });
  assert.equal(+(f1.bruto + f2.bruto).toFixed(2), 3000);
});

test('salário fixo: ciclo semanal não paga mais 5/30 do salário', () => {
  const semana = brutoSalarioFixo({ salarioFixo: 3000, iniIso: '2026-12-07', fimIso: '2026-12-13' });
  assert.equal(semana.diasCorridos, 7);
  assert.equal(semana.bruto, +(3000 * 7 / 31).toFixed(2)); // 677,42
  assert.ok(semana.bruto > 500, 'antes pagava R$ 500,00 (5 dias úteis sobre 30): -33,3%');
});

test('salário fixo: falta desconta 1/30, e nunca fica negativo', () => {
  const uma = brutoSalarioFixo({ salarioFixo: 3000, faltas: 1, iniIso: '2026-12-01', fimIso: '2026-12-31' });
  assert.equal(uma.descontoFaltas, 100);
  assert.equal(uma.bruto, 2900);
  const todas = brutoSalarioFixo({ salarioFixo: 3000, faltas: 99, iniIso: '2026-12-01', fimIso: '2026-12-31' });
  assert.equal(todas.bruto, 0);
});

test('salário fixo: ficha sem salário ou período inválido devolve zero, não NaN', () => {
  for (const c of [
    { salarioFixo: 0, iniIso: '2026-12-01', fimIso: '2026-12-31' },
    { salarioFixo: 3000, iniIso: 'xx', fimIso: '2026-12-31' },
    { salarioFixo: 3000, iniIso: '2026-12-31', fimIso: '2026-12-01' },
  ]) {
    const r = brutoSalarioFixo(c);
    assert.equal(r.bruto, 0);
    assert.ok(Number.isFinite(r.bruto));
  }
});
