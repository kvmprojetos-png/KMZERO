/* ─────────────────────────────────────────────────────────────────────────────
   Utilidades de cor — pequenas e sem dependência.

   Servem para um problema só: a tela passa a cor de IDENTIDADE de algo (verde
   para "Ativa", vermelho para "Negado") e o componente precisa transformá-la em
   um par fundo+texto que se leia nos dois temas. Pintar o bloco inteiro com a
   cor saturada é o que deixa a tela gritando; o certo é um fundo lavado e a
   letra na mesma cor, escurecida ou clareada até passar no contraste.
   ───────────────────────────────────────────────────────────────────────────── */

function paraRgb(hex) {
  let h = String(hex || "").trim().replace("#", "");
  if (h.length === 3) h = h.split("").map(c => c + c).join("");
  if (h.length !== 6 || /[^0-9a-f]/i.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
const paraHex = ([r, g, b]) => "#" + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");

/* Mistura `peso` de a em b (0 = só b, 1 = só a). */
export function misturar(a, b, peso) {
  const ra = paraRgb(a), rb = paraRgb(b);
  if (!ra || !rb) return a;
  return paraHex(ra.map((v, i) => v * peso + rb[i] * (1 - peso)));
}

/* Luminância relativa (WCAG) e razão de contraste entre duas cores. */
function luminancia(hex) {
  const rgb = paraRgb(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contraste(a, b) {
  const la = luminancia(a), lb = luminancia(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/* Escurece (no claro) ou clareia (no escuro) a cor até passar no contraste
   pedido sobre o fundo dado. Devolve a própria cor se ela já passa. */
export function legivelSobre(cor, fundo, minimo = 4.5, escuro = false) {
  const alvo = escuro ? "#ffffff" : "#000000";
  if (!paraRgb(cor) || !paraRgb(fundo)) return cor;
  let atual = cor;
  for (let i = 0; i <= 10; i++) {
    if (contraste(atual, fundo) >= minimo) return atual;
    atual = misturar(cor, alvo, 1 - i * 0.1);
  }
  return escuro ? "#ffffff" : "#000000";
}

/* Par fundo+borda+texto a partir de uma cor de identidade.
   É o que dá a etiqueta tonal: campo lavado, fio discreto, letra legível. */
export function tom(cor, escuro = false) {
  const base = escuro ? "#191c20" : "#ffffff";
  const fundo = misturar(cor, base, escuro ? 0.18 : 0.12);
  const borda = misturar(cor, base, escuro ? 0.42 : 0.30);
  return { fundo, borda, texto: legivelSobre(cor, fundo, 4.5, escuro) };
}
