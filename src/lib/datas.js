/* Datas gravadas pelo app, em dias de CALENDÁRIO. As fichas têm "AAAA-MM-DD" (campo de data) e
   "DD/MM/AAAA" (digitado). `new Date("2026-12-21")` é meia-noite em UTC: no Brasil vira dia 20 às 21h,
   e a tela mostrava um dia a menos, avisava vencimento um dia antes e tirava o último dia das férias. */
const dois = n => String(n).padStart(2, '0');
// Ano com 4 casas: enquanto a pessoa digita, o campo de data passa por 0002, 0020 e 0202, e "202-01-05" apagava o que ela já tinha posto.
const isoDoDia = d => `${String(d.getFullYear()).padStart(4, '0')}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;

/* O que está gravado → "AAAA-MM-DD" ("21/12/2026, 10:30:00" também serve). Vazio, incompleto ou dia que não existe (31/02) → "". */
export function dataIso(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number' || v instanceof Date || /^\d{4}-\d{2}-\d{2}T/.test(v)) {
    const d = new Date(v); // instante (com hora): vale o dia local
    return Number.isNaN(+d) ? '' : isoDoDia(d);
  }
  const s = String(v).trim();
  const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,].*)?$/), iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!br && !iso) return '';
  const [a, m, d] = (br ? [br[3], br[2], br[1]] : iso.slice(1)).map(Number);
  const dia = new Date(a, m - 1, d, 12);
  return dia.getFullYear() === a && dia.getMonth() === m - 1 && dia.getDate() === d ? isoDoDia(dia) : '';
}

/* Data que se pode gravar: do ano 2000 em diante ("05/01/0202" é digitação pela metade). */
export const dataCompleta = v => /^20\d\d-/.test(dataIso(v));

/* Para mostrar: "21/12/2026"; sem data que se entenda, devolve o texto como foi escrito. */
export const dataBr = v => dataIso(v).split('-').reverse().join('/') || String(v ?? '');

/* Quantos dias faltam até a data: 0 = hoje, 1 = amanhã, negativo = já passou.
   Sem data → NaN, que é falso em qualquer comparação (null passaria em "<= 30" como se vencesse hoje). */
export function diasAte(v, hoje = new Date()) {
  const iso = dataIso(v);
  if (!iso) return NaN;
  return Math.round((new Date(iso + 'T12:00:00') - new Date(dataIso(hoje) + 'T12:00:00')) / 86400000);
}
