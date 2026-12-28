import { numeroBR } from "./lib/folha.js";

// Data LOCAL no formato "AAAA-MM-DD" (nunca usar toISOString() para chave de dia: é UTC e vira o dia seguinte após as 21h no Brasil)
export const dataLocalIso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const hojeStr = () => dataLocalIso(); // YYYY-MM-DD
export const fmtData = (iso) => { const d = new Date(iso + "T00:00:00"); return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }); };
export const ultimosDias = (n) => {
  const arr = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    arr.push(dataLocalIso(d));
  }
  return arr;
};

/* ── PONTO ── */
// Quem veio trabalhar no dia: meia diária conta como 1 pessoa nos indicadores e no RDO (na folha vale 0,5 dia).
// Antes "Meia" não entrava em lugar nenhum: a pessoa sumia dos presentes e das faltas.
export const veioTrabalhar = (status) => status === "Presente" || status === "Meia";

/* ── ALIMENTAÇÃO ── */
// Chaves gravadas na empresa (tela Sistema → Empresa) para cada tipo de refeição
export const CHAVE_PRECO_ALIM = { cafeManha: "valorCafeManha", cafeTarde: "valorCafeTarde", marmita: "valorMarmita", lanche: "valorLanche" };
// Preço configurado para o tipo ("cafeManha" | "cafeTarde" | "marmita" | "lanche"), ou null se a empresa ainda não configurou.
// Nunca inventa valor: quem chama decide mostrar "—" e avisar.
export function precoAlim(empresa, tipo) {
  const chave = CHAVE_PRECO_ALIM[tipo];
  if (!chave || !empresa) return null;
  const v = empresa[chave];
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}
// Soma do que foi marcado ({ cafeManha: true, ... }) usando só os tipos com preço configurado
export function somaAlim(empresa, marcados) {
  const a = marcados || {};
  return Object.keys(CHAVE_PRECO_ALIM).reduce((s, k) => s + (a[k] ? (precoAlim(empresa, k) ?? 0) : 0), 0);
}
// true se algum tipo de refeição ainda está sem preço (para mostrar o aviso "Configure os preços em Sistema → Empresa")
export const faltaPrecoAlim = (empresa) => Object.keys(CHAVE_PRECO_ALIM).some(k => precoAlim(empresa, k) === null);

/* ── PALETTE ── */

export function dataPascoa(ano) {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia);
}

export function feriadosDoAno(ano) {
  const pascoa = dataPascoa(ano);
  // Carnaval = 47 dias antes da Páscoa
  const carnavalSeg = new Date(pascoa); carnavalSeg.setDate(carnavalSeg.getDate() - 48);
  const carnavalTer = new Date(pascoa); carnavalTer.setDate(carnavalTer.getDate() - 47);
  // Sexta-feira Santa = 2 dias antes da Páscoa
  const sextaSanta = new Date(pascoa); sextaSanta.setDate(sextaSanta.getDate() - 2);
  // Corpus Christi = 60 dias após Páscoa
  const corpusChristi = new Date(pascoa); corpusChristi.setDate(corpusChristi.getDate() + 60);

  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  return {
    [`${ano}-01-01`]: { nome: "Confraternização Universal", tipo: "nacional", emoji: "🎉" },
    [iso(carnavalSeg)]: { nome: "Carnaval (Segunda)", tipo: "facultativo", emoji: "🎭" },
    [iso(carnavalTer)]: { nome: "Carnaval (Terça)", tipo: "facultativo", emoji: "🎭" },
    [iso(sextaSanta)]: { nome: "Sexta-feira Santa", tipo: "nacional", emoji: "✝️" },
    [iso(pascoa)]: { nome: "Páscoa", tipo: "nacional", emoji: "🥚" },
    [`${ano}-04-21`]: { nome: "Tiradentes", tipo: "nacional", emoji: "⚒️" },
    [`${ano}-05-01`]: { nome: "Dia do Trabalho", tipo: "nacional", emoji: "👷" },
    [iso(corpusChristi)]: { nome: "Corpus Christi", tipo: "facultativo", emoji: "🍞" },
    [`${ano}-09-07`]: { nome: "Independência do Brasil", tipo: "nacional", emoji: "🇧🇷" },
    [`${ano}-10-12`]: { nome: "Nossa Senhora Aparecida", tipo: "nacional", emoji: "🙏" },
    [`${ano}-11-02`]: { nome: "Finados", tipo: "nacional", emoji: "🕯️" },
    [`${ano}-11-15`]: { nome: "Proclamação da República", tipo: "nacional", emoji: "🇧🇷" },
    [`${ano}-11-20`]: { nome: "Consciência Negra", tipo: "nacional", emoji: "✊🏿" },
    [`${ano}-12-25`]: { nome: "Natal", tipo: "nacional", emoji: "🎄" },
  };
}

// Cache de feriados por ano para evitar recalcular
export const _cacheFeriados = {};
export function feriadoEm(dataISO) {
  // dataISO: "YYYY-MM-DD"
  if (!dataISO || !dataISO.includes("-")) return null;
  const ano = parseInt(dataISO.split("-")[0]);
  if (isNaN(ano)) return null;
  if (!_cacheFeriados[ano]) _cacheFeriados[ano] = feriadosDoAno(ano);
  return _cacheFeriados[ano][dataISO] || null;
}

/* ── FOLHA ESTIMADA (card "Folha Total (mês)" do Indicadores) ── */

// Dias úteis (seg–sex) do mês: sábado e domingo ficam fora, igual ao ciclo da folha
// em presenca.jsx, que pula getDay() 0 e 6. Feriado não desconta: a folha paga.
export function diasUteisDoMes(ano, mes) {
  const ultimo = new Date(ano, mes + 1, 0).getDate();
  let n = 0;
  for (let d = 1; d <= ultimo; d++) {
    const semana = new Date(ano, mes, d).getDay();
    if (semana !== 0 && semana !== 6) n++;
  }
  return n;
}

/* Estimativa da folha do mês, por forma de cálculo do cadastro (equipe.jsx):
     mensal_fixo -> salarioFixo (ou o salarioMensal dos cadastros antigos);
     diaria      -> diária × dias úteis do mês;
     hora/producao sem valor fechado na ficha -> NÃO entram na soma e voltam
     contados em semValor, para o card dizer de quantas pessoas o número fala.
   Antes a tela somava t.salario, campo que o cadastro nunca grava: o card
   mostrava R$ 0,00 desde sempre. Estimativa bruta, antes de vales e HE. */
export function folhaEstimadaMes(trabalhadores, diasUteis) {
  let total = 0, comValor = 0, semValor = 0;
  (trabalhadores || []).forEach(t => {
    const fixo = numeroBR(t?.salarioFixo) || numeroBR(t?.salarioMensal) || 0;
    const diaria = numeroBR(t?.diaria) || 0;
    if (t?.formaCalculo === "mensal_fixo" && fixo > 0) { total += fixo; comValor++; }
    else if (diaria > 0) { total += diaria * diasUteis; comValor++; }
    else if (fixo > 0) { total += fixo; comValor++; }
    else semValor++;
  });
  return { total, comValor, semValor };
}

/* ── STORAGE ── */

/* Situação do equipamento a cada toque. Quem está "Quebrada" no cadastro passa também por "Quebrada" na volta: o toque
   do fechamento do dia é gravado, e um toque por engano tirava o alerta da empresa inteira sem ter como desfazer. */
export const proximaSituacaoEquip = (atual, noCadastro) => {
  if (atual === "Quebrada") return "Disponível";
  if (atual === "Em Uso") return noCadastro === "Quebrada" ? "Quebrada" : "Disponível";
  return "Em Uso";
};

/* Nome para comparar e buscar. Cadastro antigo ou importado sem nome derrubava a tela inteira em nome.toLowerCase(). */
export const nomeBusca = x => String(x?.nome || "").toLowerCase().trim();
