/* CUSTOS — o ponto e os lançamentos virando dinheiro, uma conta só para todas as telas.
   Antes a Obra e os Custos somavam rubricas diferentes para a mesma obra no mesmo mês (uma não via
   alimentação, a outra não via despesas avulsas) e quem tem salário fixo saía como R$ 0,00.
   Matemática pura: serve ao app e ao servidor (api/cron-avisos.js). */
import { mesmoId } from './ids.js';
import { dataIso } from './datas.js';
import { feriadoEm, dataLocalIso } from '../utils.js';
import { obraDeCasa } from './transferencias.js';
import { admissaoIso, brutoSalarioFixo, diasPagosDaContagem, numeroBR, periodoDaPessoa } from './folha.js';

const dois = n => String(n).padStart(2, '0');
const semana = iso => new Date(iso + 'T12:00:00').getDay();
export const ehFimDeSemana = iso => semana(iso) === 0 || semana(iso) === 6;

/* Como a folha lê o ponto de um dia:
   - feriado nacional em dia de semana, sem ponto ou com "Falta" → "Feriado";
   - feriado nacional no sábado ou domingo não é dia a mais: só conta se alguém lançou "Feriado";
   - antes da admissão não existe falta nem feriado (presença lançada continua valendo). */
export function statusNaFolha(status, iso, admissao = '') {
  const s = status || '';
  if (s !== '' && s !== 'Falta' && s !== 'Feriado') return s;
  if (admissao && iso < admissao) return '';
  if (feriadoEm(iso)?.tipo !== 'nacional') return s;
  if (ehFimDeSemana(iso)) return s === 'Feriado' ? s : '';
  return 'Feriado';
}

/* Contagem do ponto de uma pessoa entre dois dias (inclusive). statusDe(iso) devolve o ponto do dia. */
export function contarPonto(trab, statusDe, iniIso, fimIso, { soDiasUteis = false } = {}) {
  const c = { presentes: 0, meias: 0, atestados: 0, faltas: 0, feriados: 0, lancados: 0 };
  const chave = { Presente: 'presentes', Meia: 'meias', Atestado: 'atestados', Falta: 'faltas', Feriado: 'feriados' };
  const adm = admissaoIso(trab), dia = new Date(iniIso + 'T12:00:00');
  for (let i = 0; i < 400 && dataLocalIso(dia) <= fimIso; i++, dia.setDate(dia.getDate() + 1)) {
    const iso = dataLocalIso(dia), lancado = statusDe(iso);
    if (soDiasUteis && ehFimDeSemana(iso)) continue;
    if (lancado) c.lancados++;
    const k = chave[statusNaFolha(lancado, iso, adm)];
    if (k) c[k]++;
  }
  return c;
}

/* Quanto a pessoa custa no período, antes de vales e hora extra: o bruto da folha. */
function brutoDoPeriodo(trab, contagem, { iniIso, fimIso, mesCheio }) {
  const salarioFixo = numeroBR(trab?.salarioFixo) || 0;
  if (trab?.formaCalculo === 'mensal_fixo' && salarioFixo > 0) {
    return brutoSalarioFixo({ salarioFixo, faltas: contagem.faltas, ...periodoDaPessoa(trab, { iniIso, fimIso, mesCheio }) }).bruto;
  }
  return +((numeroBR(trab?.diaria) || 0) * diasPagosDaContagem(contagem, trab)).toFixed(2);
}

/* Custo de mão de obra de uma pessoa no mês (mes 0–11). No mês corrente o salário fixo conta só até hoje.
   Sem nenhum ponto lançado no mês não há custo a mostrar: não inventa salário de quem não apareceu na obra. */
export function custoDoMes(trab, historico, ano, mes, hoje = dataLocalIso()) {
  const iniIso = `${ano}-${dois(mes + 1)}-01`, ultimo = `${ano}-${dois(mes + 1)}-${dois(new Date(ano, mes + 1, 0).getDate())}`;
  const mesCheio = ultimo <= hoje, fimIso = mesCheio ? ultimo : hoje;
  const contagem = contarPonto(trab, iso => (historico?.[iso] || {})[trab.id], iniIso, fimIso);
  return { ...contagem, total: contagem.lancados ? brutoDoPeriodo(trab, contagem, { iniIso, fimIso, mesCheio }) : 0 };
}

/* Estimativa do que a pessoa recebe no fim do ciclo (aviso de pagamento). ciclo = proximoPagamento(trab). */
export function estimativaDoCiclo(trab, ciclo, statusDe) {
  const seguinte = new Date(dataIso(trab?.ultimoPagamento) + 'T12:00:00');
  seguinte.setDate(seguinte.getDate() + 1);
  const contagem = contarPonto(trab, statusDe, ciclo.inicio, ciclo.data, { soDiasUteis: true });
  return brutoDoPeriodo(trab, contagem, { iniIso: dataLocalIso(seguinte), fimIso: ciclo.data, mesCheio: trab?.tipoFolha === 'mensal' });
}

/* Valor de um pedido de material. Sem valor informado → null (a tela diz "sem valor", não R$ 0,00). */
export function valorDoPedido(p) {
  const v = numeroBR(p?.valor ?? p?.valorTotal);
  return v !== null && v > 0 ? v : null;
}

export const RUBRICAS = ['maoObra', 'combustivel', 'materiais', 'alimentacao', 'despesas'];

/* Custo de uma obra num mês (mes 0–11), nas cinco rubricas, com as listas que formaram cada uma.
   `comprasSemValor` diz quantos pedidos aprovados ainda não têm valor informado: a tela avisa que
   materiais está incompleto em vez de mostrar R$ 0,00. */
export function custosDaObra({ obraId, ano, mes, trabalhadores, historico, abastecimentos, pedidos, rdos, despesas, hoje }) {
  const prefixo = `${ano}-${dois(mes + 1)}`;
  const doMes = (lista, dataDe) => (lista || []).filter(x => x && mesmoId(x.obraId, obraId) && dataIso(dataDe(x)).startsWith(prefixo));
  const soma = (lista, valorDe) => +lista.reduce((s, x) => s + (valorDe(x) || 0), 0).toFixed(2);
  const equipe = (trabalhadores || []).filter(t => mesmoId(obraDeCasa(t), obraId)).map(t => custoDoMes(t, historico, ano, mes, hoje));
  const listas = {
    compras: doMes(pedidos, p => dataIso(p.data) || p.ts).filter(p => p.status === 'Aprovado'),
    abastecimentos: doMes(abastecimentos, a => dataIso(a.data) || a.ts),
    rdos: doMes(rdos, r => dataIso(r.dataIso) || r.data),
    despesas: doMes(despesas, d => dataIso(d.data) || d.ts),
  };
  const r = {
    maoObra: soma(equipe, c => c.total),
    combustivel: soma(listas.abastecimentos, a => numeroBR(a.valor)),
    materiais: soma(listas.compras, valorDoPedido),
    alimentacao: soma(listas.rdos, x => numeroBR(x.totalAlimentacao)),
    despesas: soma(listas.despesas, d => numeroBR(d.valor)),
  };
  return {
    ...r, listas, colaboradores: equipe.length, total: +RUBRICAS.reduce((s, k) => s + r[k], 0).toFixed(2),
    diasTrabalhados: equipe.reduce((s, c) => s + c.presentes + c.atestados + c.meias * 0.5, 0),
    comprasSemValor: listas.compras.filter(p => valorDoPedido(p) === null).length,
  };
}
