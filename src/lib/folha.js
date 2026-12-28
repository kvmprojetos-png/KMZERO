/* FOLHA — a parte que é matemática pura, fora da tela, para poder ser testada.
   A tela (presenca.jsx) continua dona do período, do histórico e do estado React;
   aqui ficam só as contas. A auditoria de dez/2026 apontou que não havia UM teste
   de folha no projeto: estas funções existem para que passe a haver.

   Princípio herdado de precoAlim (utils.js): parâmetro que a empresa não configurou
   NÃO ganha valor inventado. Hora extra só entra na folha quando a empresa liga. */

import { mesmoId } from './ids.js';
import { dataIso, dataCompleta } from './datas.js';

/* Número gravado na ficha, aceitando vírgula: "150,50" → 150.5 e "1.250,50" → 1250.5.
   parseFloat sozinho para na vírgula e pagava R$ 150 a quem ganha R$ 150,50.
   Sem vírgula o ponto é decimal ("150.5"), que é como o campo numérico grava. Vazio → null. */
export function numeroBR(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v ?? '').replace(/R\$|\s/gi, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

/* Valor em R$ DIGITADO num campo de texto livre: "150,50", "150.5", "1.250", "R$ 1.250,00".
   Aqui "1.250" é mil duzentos e cinquenta. Vazio → ''; o que não for valor → null (a tela avisa). */
export function valorDigitado(texto) {
  const s = String(texto ?? '').replace(/R\$|\s/gi, '');
  if (!s) return '';
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) return numeroBR(s.replace(/\./g, ''));
  return /^\d+([.,]\d{1,2})?$/.test(s) ? numeroBR(s) : null;
}

const nUm = (v, mim) => {
  const n = numeroBR(v);
  return n !== null && n >= mim ? n : null;
};

/* Padrões que o canteiro já usa hoje em FluxoEncarregado: 9h de segunda a quinta,
   8h na sexta (termina às 16h) e adicional de 50%. divisorMensal 220 = 44h/semana,
   a convenção brasileira para valor-hora de quem tem salário mensal. */
export const HE_PADRAO = Object.freeze({ horasDia: 9, horasSexta: 8, adicional: 50, divisorMensal: 220 });

const diaDaSemana = iso => new Date(String(iso) + 'T12:00:00').getDay();

/* Jornada normal do dia, em horas. A sexta é mais curta — era exatamente isso que
   engolia a 9ª hora de TODA sexta-feira: o app propunha 8h na sexta mas comparava
   "horas > 9" em todo dia da semana, então a 9ª hora de sexta não virava extra.
   A jornada da empresa vale de heDesde (dia em que ela ligou a hora extra) em diante: antes disso o app gravava
   9h/8h para todo mundo sem ninguém digitar, e uma jornada de 8h transformava cada dia passado em 1h extra. */
export function jornadaDoDia(empresa, iso) {
  const sexta = diaDaSemana(iso) === 5;
  const padrao = sexta ? HE_PADRAO.horasSexta : HE_PADRAO.horasDia;
  if (empresa?.heDesde && String(iso) < empresa.heDesde) return padrao;
  return (sexta ? nUm(empresa?.heHorasSexta, 1) : nUm(empresa?.heHorasDia, 1)) ?? padrao;
}

/* Adicional de hora extra em % (50 = 50%). */
export function adicionalHE(empresa) {
  return nUm(empresa?.heAdicional, 0) ?? HE_PADRAO.adicional;
}

/* A empresa ligou a hora extra na folha? (Sistema -> Empresa)
   Enquanto não ligar, a folha paga exatamente como paga hoje: ninguém tem o salário
   alterado só porque subiu uma versão nova. */
export const heConfigurada = empresa => empresa?.heAutomatica === true;

/* Vale para ESTE colaborador? A ficha pode abrir exceção nos dois sentidos
   (t.pagaHoraExtra true/false), igual já acontece com pagaFeriado e pagaAtestado. */
export function heNaFolha(empresa, trab) {
  if (trab?.pagaHoraExtra !== undefined) return trab.pagaHoraExtra === true;
  return heConfigurada(empresa);
}

/* Horas que passaram da jornada no dia. Nunca negativo. */
export function horasExtrasDoDia(horasLancadas, empresa, iso) {
  const h = nUm(horasLancadas, 0);
  if (h === null) return 0;
  return Math.max(0, +(h - jornadaDoDia(empresa, iso)).toFixed(2));
}

/* Valor da hora normal. Diarista: diária / jornada do dia. Salário mensal: salário /
   divisor (220). Sem diária e sem salário na ficha devolve null — quem chama mostra
   "—" em vez de somar zero escondido. */
export function valorHoraNormal(trab, empresa, iso) {
  const fixo = nUm(trab?.salarioFixo, 0) || nUm(trab?.salarioMensal, 0) || 0;
  if (trab?.formaCalculo === 'mensal_fixo' && fixo) {
    const div = nUm(empresa?.heDivisorMensal, 1) ?? HE_PADRAO.divisorMensal;
    return fixo / div;
  }
  const diaria = nUm(trab?.diaria, 0);
  if (diaria) return diaria / jornadaDoDia(empresa, iso);
  if (fixo) return fixo / (nUm(empresa?.heDivisorMensal, 1) ?? HE_PADRAO.divisorMensal);
  return null;
}

/* Valor de UMA hora extra: hora normal + adicional. */
export function valorHoraExtra(trab, empresa, iso) {
  const normal = valorHoraNormal(trab, empresa, iso);
  return normal === null ? null : normal * (1 + adicionalHE(empresa) / 100);
}

/* Hora extra do período, lida dos RDOs emitidos — é lá que horasTrabalhadas fica
   gravado por dia e por trabalhador (presenca.jsx grava no rdoNovo).
   contaODia permite a folha excluir dia que ela não pagou (falta, dia fora do ciclo):
   HE só vale em dia efetivamente contado como trabalhado.
   Dois RDOs no mesmo dia (duas obras) não somam: fica o maior, para não pagar dobrado. */
export function horasExtrasDoPeriodo(rdos, trabId, iniIso, fimIso, empresa, contaODia = () => true) {
  if (!Array.isArray(rdos) || !trabId || !iniIso || !fimIso) return { horas: 0, porDia: [] };
  const porIso = new Map();
  for (const r of rdos) {
    const iso = String(r?.dataIso || '').slice(0, 10);
    if (!iso || iso < iniIso || iso > fimIso) continue;
    if (empresa?.heDesde && iso < empresa.heDesde) continue; // dia anterior a ligar a hora extra: pago só pelo dia, como sempre foi
    const h = nUm(r?.horasTrabalhadas?.[trabId], 0);
    if (h === null || !contaODia(iso)) continue;
    const extra = horasExtrasDoDia(h, empresa, iso);
    if (extra > 0) porIso.set(iso, Math.max(porIso.get(iso) || 0, extra));
  }
  const porDia = [...porIso.entries()].sort().map(([iso, horas]) => ({ iso, horas }));
  return { horas: +porDia.reduce((s, d) => s + d.horas, 0).toFixed(2), porDia };
}

/* Valor em R$ da hora extra do período. Cada dia pelo valor-hora daquele dia (a
   jornada da sexta é menor, então a hora do diarista vale mais na sexta). */
export function valorHEDoPeriodo(porDia, trab, empresa) {
  if (!Array.isArray(porDia) || !porDia.length) return 0;
  return +porDia.reduce((s, d) => {
    const v = valorHoraExtra(trab, empresa, d.iso);
    return v === null ? s : s + v * d.horas;
  }, 0).toFixed(2);
}

/* ── O QUE A FICHA PAGA ────────────────────────────────────────
   Mesma regra que a folha já usava, agora num lugar só: a ficha decide, e quem não diz
   nada segue o regime (CLT paga feriado e atestado; diarista, não). O consolidado semanal
   do RDO não conhecia esta regra e pagava atestado a todo mundo. */
const ehMensalista = trab => (trab?.formaCalculo || 'diaria') === 'mensal_fixo';
export const pagaFeriadoDe = trab =>
  trab?.pagaFeriado !== undefined ? trab.pagaFeriado === true : ehMensalista(trab);
export const pagaAtestadoDe = trab =>
  trab?.pagaAtestado !== undefined ? trab.pagaAtestado === true : ehMensalista(trab);

/* Quanto vale UM dia de trabalho desta pessoa. Diarista: a diária. Salário mensal: o
   valor-dia em 30 avos — sem isso o CLT entrava como R$ 0,00 no custo da semana, porque
   a conta antiga lia só t.diaria. Ficha sem diária e sem salário devolve null: quem
   chama mostra "—" em vez de somar zero escondido. */
export function valorDiaBase(trab) {
  if (ehMensalista(trab)) {
    const fixo = nUm(trab?.salarioFixo, 0) || nUm(trab?.salarioMensal, 0) || 0;
    return fixo ? fixo / 30 : null;
  }
  const diaria = nUm(trab?.diaria, 0);
  if (diaria) return diaria;
  const fixo = nUm(trab?.salarioFixo, 0) || nUm(trab?.salarioMensal, 0) || 0;
  return fixo ? fixo / 30 : null;
}

/* Dias pagos de uma contagem de presenças. Meia diária vale 0,5 — o consolidado semanal
   do RDO deixava "Meia" fora do if/else e ela não contava em nada. */
export function diasPagosDaContagem(contagem, trab) {
  // default de parâmetro não cobre null: desestruturar null estoura
  const { presentes = 0, meias = 0, atestados = 0, feriados = 0 } = contagem || {};
  const n = v => (Number.isFinite(+v) && +v > 0 ? +v : 0);
  return n(presentes) + n(meias) * 0.5
    + (pagaAtestadoDe(trab) ? n(atestados) : 0)
    + (pagaFeriadoDe(trab) ? n(feriados) : 0);
}

/* Custo de mão de obra de um período curto (o consolidado semanal do RDO), pelas mesmas
   regras da folha. Devolve também semValor, para a tela avisar em vez de mentir R$ 0,00. */
export function custoMaoDeObra(contagem, trab) {
  const dias = diasPagosDaContagem(contagem, trab);
  const valorDia = valorDiaBase(trab);
  if (valorDia === null) return { dias, valorDia: null, total: 0, semValor: dias > 0 };
  return { dias, valorDia, total: +(dias * valorDia).toFixed(2), semValor: false };
}

/* ── SALÁRIO FIXO (CLT) ─────────────────────────────────────
   Bruto do período = fatia do mês pelos dias CORRIDOS, menos as faltas a 1/30 cada.
   A conta antiga era bruto = (salário / 30) × diasBase, com diasBase = 30 no regime mensal
   e os dias do período nos outros. O regime mensal já pagava certo (30/30 = salário cheio);
   o erro estava nos regimes mais curtos, porque o divisor 30 não acompanha o mês:
     quinzenal -> 15 + 16 dias num mês de 31 somavam R$ 3.100 num salário de R$ 3.000
                  (+R$ 100/mês), e 14 + 14 em fevereiro somavam R$ 2.800 (−R$ 200).
     semanal   -> o ciclo contava os 5 dias ÚTEIS da semana sobre 30 e pagava R$ 500
                  num salário de R$ 3.000: −33,3% em cada semana.
   Com a fatia do mês, mensal continua pagando o salário inteiro, as quinzenas voltam a
   fechar o mês, e a semana passa a valer 7/31 (R$ 677,42). Semana não "azuleja" o mês,
   então 4 semanas não fecham o salário exato: isso é do regime, não erro de conta.
   Período maior que um mês (personalizado) soma meses inteiros + a fatia do que sobrar: antes a
   fração parava em 1 e novembro + dezembro pagavam um salário só.
   iniIso/fimIso são o primeiro e o último dia do período (corridos, não úteis). */
const diasDoMes = (ano, mes) => new Date(ano, mes + 1, 0).getDate();
/* { meses, dias, noMes } = meses inteiros + dias/noMes do mês que sobrou */
function mesesNoPeriodo(ini, fim, dias) {
  const noMes = diasDoMes(ini.getFullYear(), ini.getMonth());
  if (dias <= noMes) return { meses: 0, dias, noMes };
  const depois = k => new Date(ini.getFullYear(), ini.getMonth() + k, Math.min(ini.getDate(), diasDoMes(ini.getFullYear(), ini.getMonth() + k)), 12);
  const sobra = k => Math.round((fim - depois(k)) / 86400000) + 1; // dias que restam depois de k meses inteiros
  let k = 1;
  while (sobra(k + 1) >= 0) k++;
  const resto = depois(k);
  return { meses: k, dias: Math.max(0, sobra(k)), noMes: diasDoMes(resto.getFullYear(), resto.getMonth()) };
}
/* A fatia por escrito, para quem recebe refazer a conta do papel: "16/31 do mês", "1 mês", "1 mês + 11/31". */
const fatiaPorEscrito = ({ meses, dias, noMes }) => !meses ? (dias === noMes ? '1 mês' : `${dias}/${noMes} do mês`)
  : `${meses} ${meses === 1 ? 'mês' : 'meses'}${dias ? ` + ${dias}/${noMes}` : ''}`;
export function brutoSalarioFixo({ salarioFixo, faltas = 0, iniIso, fimIso, mesCheio = false }) {
  const salario = nUm(salarioFixo, 0);
  const nada = { bruto: 0, diasCorridos: 0, diasNoMes: 0, fracao: 0, fatia: '', descontoFaltas: 0 };
  if (!salario) return nada;
  const ini = new Date(String(iniIso) + 'T12:00:00'), fim = new Date(String(fimIso) + 'T12:00:00');
  if (Number.isNaN(+ini) || Number.isNaN(+fim) || fim < ini) return nada;
  const diasCorridos = Math.round((fim - ini) / 86400000) + 1;
  const diasNoMes = diasDoMes(ini.getFullYear(), ini.getMonth());
  const partes = mesCheio ? { meses: 1, dias: 0, noMes: diasNoMes } : mesesNoPeriodo(ini, fim, diasCorridos);
  const fracao = partes.meses + partes.dias / partes.noMes;
  const descontoFaltas = (salario / 30) * Math.max(0, nUm(faltas, 0) ?? 0);
  return {
    bruto: Math.max(0, +(salario * fracao - descontoFaltas).toFixed(2)),
    diasCorridos, diasNoMes, fracao, fatia: fatiaPorEscrito(partes), descontoFaltas: +descontoFaltas.toFixed(2),
  };
}

/* Admissão da ficha em ISO ("" quando não há data que se entenda: aí a folha paga o período todo). */
export const admissaoIso = trab => dataIso(trab?.admissao || trab?.inicio);

/* Início e fim do que o salário fixo paga num período: quem entrou no meio recebe da admissão em diante
   (antes a folha pagava o mês inteiro a quem começou no dia 20). Admissão depois do fim: nada a pagar.
   mesCheio só continua valendo quando a pessoa já estava na empresa no primeiro dia. */
export function periodoDaPessoa(trab, { iniIso, fimIso, mesCheio = false }) {
  const adm = admissaoIso(trab);
  return adm > iniIso ? { iniIso: adm, fimIso, mesCheio: false, admitidoEm: adm } : { iniIso, fimIso, mesCheio, admitidoEm: null };
}

/* ── VALES (ADIANTAMENTOS) NA FOLHA ─────────────────────────
   Cada vale é descontado uma vez só, na folha cujo período inclui a data dele. O desconto
   nunca passa do bruto: o que não coube fica como SALDO e entra na próxima folha. Antes o
   líquido parava em zero e o vale inteiro era dado como quitado — num bruto de R$ 100 com
   vale de R$ 500, a empresa perdia R$ 400.
   No registro do vale:
     descontos: [{ folhaId, periodo, em, valor }]  o que cada folha descontou (valor 0 = a folha
                                                   passou pelo vale, mas o bruto já tinha acabado);
     descontadoEm                                  só quando o saldo zera. Vale antigo, quitado
                                                   antes de existir "descontos", segue quitado. */
const cent = v => Math.round((numeroBR(v) || 0) * 100) / 100; // numeroBR: vale gravado como "1.250,75" valia zero aqui e saía quitado sem desconto
/* O último desconto é o que quita, e quem quita grava descontadoEm. Tudo descontado e sem descontadoEm = um aparelho ainda
   na versão antiga removeu a folha que quitou (ele não conhece esta lista): esse último desconto deixou de valer. */
const descontosDe = vale => {
  const lista = Array.isArray(vale?.descontos) ? vale.descontos : [];
  const quitado = lista.length > 0 && cent(lista.reduce((s, d) => s + cent(d?.valor), 0)) >= cent(vale.valor);
  return quitado && !vale.descontadoEm ? lista.slice(0, -1) : lista;
};
export const descontadoDoVale = vale => vale?.descontadoEm && !descontosDe(vale).length
  ? cent(vale.valor) : cent(descontosDe(vale).reduce((s, d) => s + cent(d?.valor), 0));
export const saldoDoVale = vale => vale?.descontadoEm ? 0 : Math.max(0, cent(cent(vale?.valor) - descontadoDoVale(vale)));

/* Data do vale em ISO: aceita "AAAA-MM-DD" e "DD/MM/AAAA"; fora disso devolve "". */
export function dataIsoDoVale(vale) {
  const s = String(vale?.data || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const [d, m, an] = s.split('/');
  if (!d || !m || !an) return '';
  return `${an}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/* Vale com data que a folha não consegue ler ("5/3/26", "ontem"), dia que não existe (31/11) ou ano pela metade (0202):
   não entra em folha nenhuma, e a tela avisa. */
export const valeSemData = vale => !dataCompleta(dataIsoDoVale(vale));

/* Vales em aberto que entram na folha de [ini, fim] (ISO, inclusive), do mais antigo ao mais novo.
   Vale que já passou por uma folha e ficou com saldo entra em qualquer folha seguinte. */
export function valesDaFolha(adiantamentos, trabId, ini, fim) {
  return (adiantamentos || [])
    .filter(a => a && mesmoId(a.trabId, trabId) && !a.descontadoEm)
    .map(a => ({ id: a.id, iso: dataIsoDoVale(a), saldo: saldoDoVale(a), adiado: descontosDe(a).length > 0 }))
    .filter(v => v.iso && v.iso <= fim && (v.adiado || v.iso >= ini))
    .sort((a, b) => (a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : String(a.id).localeCompare(String(b.id))));
}

/* Reparte o bruto entre os vales (os mais antigos primeiro). descontos leva todos os vales que
   entraram na folha, inclusive os de valor 0: é isso que faz o saldo passar para a próxima. */
export function descontarVales(vales, bruto) {
  let disponivel = Math.max(0, cent(bruto)), descontado = 0, resta = 0;
  const descontos = (vales || []).map(v => {
    const valor = Math.min(v.saldo, disponivel);
    disponivel = cent(disponivel - valor);
    descontado = cent(descontado + valor);
    resta = cent(resta + v.saldo - valor);
    return { id: v.id, valor: cent(valor) };
  });
  return { descontado, resta, descontos };
}

/* Folha arquivada ou ciclo pago: anota em cada vale quanto saiu ali. Só quita quem zerou. */
export function aplicarDescontosVales(adiantamentos, descontos, { folhaId = null, folhaPeriodo = '', descontadoEm } = {}) {
  const porId = new Map((descontos || []).map(d => [String(d.id), cent(d.valor)]));
  return (adiantamentos || []).map(a => {
    if (!a || !porId.has(String(a.id)) || a.descontadoEm) return a;
    const valor = porId.get(String(a.id)), resta = cent(saldoDoVale(a) - valor);
    const novo = { ...a, descontos: [...descontosDe(a), { folhaId, periodo: folhaPeriodo, em: descontadoEm, valor }] };
    return resta > 0 ? { ...novo, descontado: false } : { ...novo, descontadoEm, folhaId, folhaPeriodo, descontado: true };
  });
}

/* Folha removida do histórico: devolve aos vales só o que ELA descontou. */
export function desfazerDescontosDaFolha(adiantamentos, folhaId) {
  const reaberto = { descontadoEm: null, folhaId: null, folhaPeriodo: null, descontado: false };
  return (adiantamentos || []).map(a => {
    const lista = descontosDe(a);
    const daLista = id => lista.some(d => mesmoId(d?.folhaId, id));
    // Aparelho na versão antiga quita sem escrever na lista: vale o folhaId do próprio vale, mesmo que a lista tenha descontos
    if (!daLista(folhaId)) return a && mesmoId(a.folhaId, folhaId) ? { ...a, ...reaberto } : a;
    const resto = lista.filter(d => !mesmoId(d?.folhaId, folhaId));
    // Quem quitou foi outra folha, que continua: fora da lista (versão antiga) ou na lista, quando esta passou pelo vale com desconto 0
    const quitadoPorOutra = a.descontadoEm && a.folhaId && !mesmoId(a.folhaId, folhaId)
      && (!daLista(a.folhaId) || cent(resto.reduce((s, d) => s + cent(d?.valor), 0)) >= cent(a.valor));
    return { ...a, ...(quitadoPorOutra ? {} : reaberto), descontos: resto };
  });
}

/* ── CICLO MARCADO COMO PAGO ────────────────────────────────
   O ciclo não gera folha no histórico, então o desconto do vale leva um código próprio: quem e até que dia foi pago.
   Se o "Último pagamento" da ficha volta atrás (marcou pago na pessoa errada), os vales dos ciclos desfeitos reabrem;
   antes o ciclo reabria pagando sem o desconto. */
export const idDoCiclo = (trabId, pagoAte) => `ciclo-${trabId}-${pagoAte}`;
export function desfazerCiclosDepoisDe(adiantamentos, trabId, ultimoPagamento) {
  const prefixo = `ciclo-${trabId}-`;
  const desfeitos = new Set((adiantamentos || []).flatMap(a => descontosDe(a).map(d => String(d?.folhaId ?? '')))
    .filter(id => id.startsWith(prefixo) && id.slice(prefixo.length) > String(ultimoPagamento || '')));
  return [...desfeitos].reduce(desfazerDescontosDaFolha, adiantamentos);
}

/* ── FOLHA JÁ ARQUIVADA ─────────────────────────────────────
   A folha arquivada é a que foi paga: quem está nela aparece, na tela e no PDF, com a conta que foi arquivada,
   em qualquer filtro de obra ou equipe e também depois de sair da tela e voltar. Sem isso a conta era refeita com
   o vale já marcado como descontado, e a mesma folha saía sem o desconto. Vale a folha mais nova em que a pessoa está.
   A folha arquivada antes de dez/2026 não tem "regime" (e o cabeçalho traz sempre a quinzena): o regime e o período
   certos estão na conta de cada pessoa. Conta zerada não prende ninguém. Devolve { trabId: conta }. */
const isoDia = (ano, mes, dia) => `${ano}-${String(mes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
const periodoDaConta = c => c?.periodoIni ? [c.periodoIni, c.periodoFim]
  : Number.isInteger(c?.anoInicio) ? [isoDia(c.anoInicio, c.mesInicio, c.diaInicio), isoDia(c.anoFim, c.mesFim, c.diaFim)] : [];
export function contasArquivadas(folhas, { regime, iniIso, fimIso }) {
  const contas = {};
  [...(folhas || [])].filter(Boolean).sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0)).forEach(f =>
    (Array.isArray(f.itens) ? f.itens : []).forEach(c => {
      const [ini, fim] = periodoDaConta(c);
      if (!ini || ini !== iniIso || fim !== fimIso || (c.tipoFolha || f.regime) !== regime) return;
      if (c.bruto > 0 || c.adiantDesconto > 0) contas[c.trabId] = c;
    }));
  return contas;
}
