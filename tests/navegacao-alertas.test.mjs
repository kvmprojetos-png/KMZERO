import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { diasUteisDoMes, folhaEstimadaMes } from '../src/utils.js';

/* Alerta e aviso que levam a lugar nenhum: "Toque pra resolver" só funciona se
   navegarPara for um nome que o switch de telas de KMZeroApp.jsx atende. Dois
   ficaram anos errados -- "aso" (a tela é "exames") e "manutencoes" ("manutencao")
   --, e nenhum teste pegou porque navigation.test.mjs cobre voltar/avançar, não o
   destino.
   A lista válida sai dos "case" do proprio switch, não do menu lateral: isso
   aceita de propósito os apelidos antigos (case "folha" cai em folha_quinzenal) e
   as telas do encarregado, que não estão no menu do escritório ("fluxo",
   "fotos_solo"). Lê os arquivos como texto: não monta React nem Firebase. */
const fonte = arq => readFileSync(new URL(`../${arq}`, import.meta.url), 'utf8');
const ORIGENS = ['src/screens/home.jsx', 'api/cron-avisos.js'];

test('every alert/notice destination is a screen the app can actually open', () => {
  const telas = new Set([...fonte('src/KMZeroApp.jsx').matchAll(/case\s*['"]([A-Za-z0-9_]+)['"]/g)].map(m => m[1]));
  assert.ok(telas.size > 50, `esperava o switch de telas, achei ${telas.size} case`);

  const destinos = ORIGENS.flatMap(arq =>
    [...fonte(arq).matchAll(/navegarPara\s*:\s*(?:[^,}]*\?\s*)?['"]([A-Za-z0-9_]+)['"](?:\s*:\s*['"]([A-Za-z0-9_]+)['"])?/g)]
      .flatMap(m => [m[1], m[2]].filter(Boolean).map(tela => ({ arq, tela }))));

  assert.ok(destinos.length >= 12, `esperava vários navegarPara, achei ${destinos.length}`);
  const fantasmas = destinos.filter(d => !telas.has(d.tela));
  assert.deepEqual(fantasmas, [], `navegarPara sem tela no app: ${fantasmas.map(f => `${f.tela} (${f.arq})`).join(', ')}`);
});

/* Folha estimada do card "Folha Total (mês)" (Indicadores). Antes a tela somava
   t.salario, campo que o cadastro de colaborador nunca grava -- o número ficava
   R$ 0,00 para sempre. Primeiro teste de conta de folha do projeto. */
test('monthly payroll estimate uses each pay type and leaves out who has no rate', () => {
  const uteis = diasUteisDoMes(2026, 11); // dezembro/2026: 1 a 31, 23 dias úteis
  assert.equal(uteis, 23);
  assert.equal(diasUteisDoMes(2026, 1), 20); // fevereiro/2026

  const equipe = [
    { nome: 'CLT fixo', formaCalculo: 'mensal_fixo', salarioFixo: '3000' },
    { nome: 'Diarista', formaCalculo: 'diaria', diaria: '150' },
    { nome: 'Cadastro antigo', salarioMensal: '2000' },
    { nome: 'Por hora sem valor', formaCalculo: 'hora' },
  ];
  const r = folhaEstimadaMes(equipe, uteis);
  assert.equal(r.total, 3000 + 150 * 23 + 2000);
  assert.equal(r.comValor, 3);
  assert.equal(r.semValor, 1); // quem não tem valor na ficha fica FORA da soma, é contado

  // Lista vazia ou suja não quebra a tela nem inventa valor
  for (const v of [[], null, undefined, [null, {}, { diaria: 'abc' }]]) {
    const z = folhaEstimadaMes(v, uteis);
    assert.equal(z.total, 0);
    assert.equal(z.comValor, 0);
  }
});
