import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { LARGURA_ESCRITORIO } from "./useLargura.js";

/* Tema claro/escuro do app. A preferência fica em _kmzero_tema ('claro' | 'escuro' | 'auto');
   'auto' = escuro no escritório (PC >= 1024) e claro no app de campo (sol no canteiro).
   O script anti-FOUC de app/index.html aplica a mesma regra antes do React carregar,
   então este hook só mantém o <html data-tema> e a theme-color sincronizados. */

export const CHAVE_TEMA = "_kmzero_tema";
const PREFERENCIAS = ["claro", "escuro", "auto"];
// Evento da mesma aba: quando um alternador grava, os outros useTema (menu, Minha conta, gráficos) acompanham
const EVENTO_TEMA = "kmzero-tema";

// As três opções do alternador (menu lateral e Minha conta): ícone = nome em Icones.jsx
export const OPCOES_TEMA = [
  { valor: "claro",  rotulo: "Claro",      icone: "sun",     dica: "Tema claro" },
  { valor: "escuro", rotulo: "Escuro",     icone: "moon",    dica: "Tema escuro" },
  { valor: "auto",   rotulo: "Automático", icone: "monitor", dica: "Automático: escuro no computador, claro no celular" },
];

// Cor da barra do navegador/PWA: grafite no claro (casa com a barra), fundo da marca no escuro
const THEME_COLOR = { claro: "#1b1b1b", escuro: "#121417" };

/* Hex do tema atual para Recharts e SVG (var() não funciona em atributo SVG).
   Espelha os tokens de src/tema.css — se mudar lá, mudar aqui.

   `serie` é a paleta de GRÁFICO, escolhida por legibilidade e não por hierarquia:
   verde/âmbar/vermelho em degraus de luminosidade que passam no teste de
   daltonismo sobre cada fundo (claro: CVD ΔE 12,3 · visão normal ΔE 19,3;
   escuro: CVD ΔE 10,3 · visão normal ΔE 16,9, contraste ≥ 3:1). Série sempre
   acompanhada de rótulo ou legenda — cor nunca é o único sinal. */
export const PALETAS = {
  claro: {
    fundo: "#f5f5f2", superficie: "#ffffff", borda: "#e2e2de",
    texto: "#2c3033", texto2: "#555b61", grade: "#e2e2de",
    serie: { bom: "#006530", atencao: "#eca400", critico: "#e8616d", neutra: "#989da2", tinta: "#41464b", rampa: ["#1b1b1b", "#41464b", "#767b81", "#bcbcb6", "#d6d6d1"] },
  },
  escuro: {
    fundo: "#121417", superficie: "#191c20", borda: "rgba(255,255,255,0.09)",
    texto: "#dcdcd7", texto2: "#a3a9ae", grade: "rgba(255,255,255,0.09)",
    serie: { bom: "#007a3e", atencao: "#dcaa33", critico: "#f07a85", neutra: "#767b81", tinta: "#b9bfc4", rampa: ["#dcdcd7", "#a3a9ae", "#767b81", "#555b61", "#41464b"] },
  },
};

export function lerPreferencia() {
  try {
    const v = localStorage.getItem(CHAVE_TEMA);
    return PREFERENCIAS.includes(v) ? v : "auto";
  } catch {
    return "auto";
  }
}

export function resolverTema(preferencia) {
  if (preferencia === "claro" || preferencia === "escuro") return preferencia;
  const largura = typeof window !== "undefined" ? window.innerWidth : 0;
  return largura >= LARGURA_ESCRITORIO ? "escuro" : "claro";
}

/* Aplica no documento e devolve o tema resolvido. Serve fora do React também
   (splash, confirmar()). Não grava no localStorage: quem grava é setPreferencia. */
export function aplicarTema(preferencia = lerPreferencia()) {
  const tema = resolverTema(preferencia);
  if (typeof document === "undefined") return tema;
  document.documentElement.dataset.tema = tema;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", THEME_COLOR[tema]);
  return tema;
}

export function useTema() {
  const [preferencia, setPreferenciaState] = useState(lerPreferencia);
  const [tema, setTema] = useState(() => aplicarTema(lerPreferencia()));

  // Reaplica quando a preferência muda; em 'auto' também quando a janela cruza 1024px
  useEffect(() => {
    setTema(aplicarTema(preferencia));
    if (preferencia !== "auto") return;
    const aoRedimensionar = () => setTema(aplicarTema("auto"));
    window.addEventListener("resize", aoRedimensionar);
    return () => window.removeEventListener("resize", aoRedimensionar);
  }, [preferencia]);

  // Outra aba (ou a vitrine na mesma origem) mudou a preferência: acompanha
  useEffect(() => {
    const aoStorage = e => { if (!e.key || e.key === CHAVE_TEMA) setPreferenciaState(lerPreferencia()); };
    const aoEvento = e => setPreferenciaState(PREFERENCIAS.includes(e.detail) ? e.detail : lerPreferencia());
    window.addEventListener("storage", aoStorage);
    window.addEventListener(EVENTO_TEMA, aoEvento);
    return () => { window.removeEventListener("storage", aoStorage); window.removeEventListener(EVENTO_TEMA, aoEvento); };
  }, []);

  const setPreferencia = useCallback(nova => {
    const p = PREFERENCIAS.includes(nova) ? nova : "auto";
    try { localStorage.setItem(CHAVE_TEMA, p); } catch {}
    setPreferenciaState(p);
    try { window.dispatchEvent(new CustomEvent(EVENTO_TEMA, { detail: p })); } catch {}
  }, []);

  return { preferencia, tema, setPreferencia, paleta: PALETAS[tema] };
}

/* Versão mínima para componentes folha (etiquetas, pastilhas): devolve só
   "claro" | "escuro" e assina a mesma fonte de verdade, sem o resto do estado
   do useTema. Com dezenas de etiquetas na tela, isso evita encher a página de
   listeners e de re-renderizações. */
export function useTemaResolvido() {
  return useSyncExternalStore(
    cb => {
      const aoEvento = () => cb();
      window.addEventListener("storage", aoEvento);
      window.addEventListener(EVENTO_TEMA, aoEvento);
      window.addEventListener("resize", aoEvento);
      return () => {
        window.removeEventListener("storage", aoEvento);
        window.removeEventListener(EVENTO_TEMA, aoEvento);
        window.removeEventListener("resize", aoEvento);
      };
    },
    () => (typeof document !== "undefined" && document.documentElement.dataset.tema) || resolverTema(lerPreferencia()),
    () => "claro",
  );
}
