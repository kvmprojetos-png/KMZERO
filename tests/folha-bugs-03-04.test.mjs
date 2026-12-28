import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  pagaFeriadoDe, pagaAtestadoDe, valorDiaBase, diasPagosDaContagem, custoMaoDeObra,
} from '../src/lib/folha.js';

/* BUG-03 e BUG-04 da auditoria de dez/2026: o vale descontado duas vezes, o rótulo
   "Nª quinzena" em folha que não é quinzenal, e três erros no consolidado semanal do RDO. */

const DIARISTA = { id: 'd1', formaCalculo: 'diaria', diaria: '180' };
const CLT = { id: 'c1', formaCalculo: 'mensal_fixo', salarioFixo: '3000' };

test('a ficha decide feriado e atestado; sem dizer nada, segue o regime', () => {
  assert.equal(pagaAtestadoDe(DIARISTA), false);   // diarista: não paga
  assert.equal(pagaAtestadoDe(CLT), true);         // CLT: paga
  assert.equal(pagaFeriadoDe(DIARISTA), false);
  assert.equal(pagaFeriadoDe(CLT), true);
  assert.equal(pagaAtestadoDe({ ...DIARISTA, pagaAtestado: true }), true);
  assert.equal(pagaFeriadoDe({ ...CLT, pagaFeriado: false }), false);
  assert.equal(pagaAtestadoDe(undefined), false);
});

test('valor de um dia: diária para o diarista, 30 avos para quem tem salário mensal', () => {
  assert.equal(valorDiaBase(DIARISTA), 180);
  assert.equal(valorDiaBase(CLT), 100);                            // 3000/30 — antes dava R$ 0,00
  assert.equal(valorDiaBase({ salarioMensal: '3000' }), 100);      // cadastro antigo
  assert.equal(valorDiaBase({ formaCalculo: 'producao' }), null);  // nunca inventa
  assert.equal(valorDiaBase(null), null);
});

test('meia diária vale 0,5 dia (no consolidado semanal ela não contava em NADA)', () => {
  assert.equal(diasPagosDaContagem({ presentes: 3, meias: 2 }, DIARISTA), 4);
  assert.equal(diasPagosDaContagem({ presentes: 0, meias: 1 }, DIARISTA), 0.5);
  assert.equal(diasPagosDaContagem({}, DIARISTA), 0);
  for (const sujo of [null, undefined, { presentes: 'x', meias: -2 }]) {
    assert.equal(diasPagosDaContagem(sujo, DIARISTA), 0);
  }
});

test('atestado só entra se a ficha pagar (a conta antiga pagava a todos)', () => {
  const contagem = { presentes: 4, atestados: 1 };
  assert.equal(diasPagosDaContagem(contagem, DIARISTA), 4);  // antes: 5
  assert.equal(diasPagosDaContagem(contagem, CLT), 5);
  assert.equal(diasPagosDaContagem(contagem, { ...DIARISTA, pagaAtestado: true }), 5);
});

test('custo da semana: os três erros de uma vez', () => {
  // diarista com 3 presenças, 2 meias e 1 atestado que a ficha não paga
  const d = custoMaoDeObra({ presentes: 3, meias: 2, atestados: 1 }, DIARISTA);
  assert.equal(d.dias, 4);
  assert.equal(d.total, 720);
  assert.equal(d.semValor, false);
  // a conta antiga chegava a 720 por caminho errado: (3 presenças + 1 atestado) x 180,
  // pagando o atestado e jogando as duas meias no lixo
  assert.equal((3 + 1) * 180, 720);
  // sem as meias, a diferença aparece: antes 540, agora 720
  const so = custoMaoDeObra({ presentes: 3, meias: 2 }, DIARISTA);
  assert.equal(so.total, 720);
  assert.equal(3 * 180, 540);
  // CLT: a conta antiga lia só t.diaria e devolvia R$ 0,00
  const c = custoMaoDeObra({ presentes: 5, atestados: 1 }, CLT);
  assert.equal(c.dias, 6);
  assert.equal(c.total, 600);
  assert.equal(parseFloat(CLT.diaria) || 0, 0);
  // ficha sem valor: avisa em vez de somar zero escondido
  const x = custoMaoDeObra({ presentes: 5 }, { formaCalculo: 'producao' });
  assert.equal(x.total, 0);
  assert.equal(x.semValor, true);
  assert.equal(x.valorDia, null);
});

/* ── fiação ──────────────────────────────────────────── */

const NL = String.fromCharCode(10);
const ler = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const presenca = ler('src/screens/presenca.jsx');
const rdo = ler('src/screens/rdo.jsx');
const vezes = (txt, trecho) => txt.split(trecho).length - 1;

test('pagar por ciclo marca os vales como descontados (senão a folha do mês desconta de novo)', () => {
  assert.ok(presenca.includes('const marcarValesDoCiclo = (c, t) => {'));
  // os DOIS caminhos: o botão de um colaborador e o da equipe inteira
  assert.equal(vezes(presenca, 'marcarValesDoCiclo(c, t);'), 2);
  // e nenhum "marcar pago" do ciclo fica sem a marcação nas linhas seguintes
  const linhas = presenca.split(NL);
  const orfaos = linhas
    .map((l, i) => [i, l])
    .filter(([, l]) => l.includes('onMarcarPago(t, c.proxPagamento)'))
    .filter(([i]) => !linhas.slice(i, i + 6).join(NL).includes('marcarValesDoCiclo'))
    .map(([i]) => i + 1);
  assert.deepEqual(orfaos, []);
});

test('o rótulo da folha sai de um lugar só, e o histórico lê o que foi gravado', () => {
  assert.ok(presenca.includes('const rotuloDaFolha = (contas = []) => {'));
  assert.equal(vezes(presenca, 'rotuloDaFolha('), 2);  // PDF e arquivamento, a mesma fonte
  assert.ok(presenca.includes('regime: rot.regime, descricao: rot.descricao,'));
  // o histórico lê a descrição gravada, com volta para registro antigo
  assert.ok(presenca.includes('const rotuloHist = f => f?.descricao'));
  assert.equal(vezes(presenca, 'quinzena de ${MESES_PT'), 1);  // só na volta
  // e ninguém mais escreve o rótulo na mão
  assert.equal(presenca.includes('{f.quinzena}ª quinzena'), false);
});

test('o consolidado semanal do RDO usa as regras da folha', () => {
  assert.ok(rdo.includes('from "../lib/folha.js"'));
  assert.ok(rdo.includes('custoMaoDeObra({ presentes: st.p, meias: st.meia, atestados: st.a }, t)'));
  assert.ok(rdo.includes('if (st === "Presente" || st === "Meia")'));
  // os dois trechos errados saíram
  assert.equal(rdo.includes('(st.p + st.a) * diaria'), false);
  assert.equal(rdo.includes('horasTrabalhadas?.[tid] || 9'), false);
});
