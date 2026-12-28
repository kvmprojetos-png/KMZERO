/* ═══════════════════════════════════════════════════════════════════════════
   COR EM JS — KMZERO · Marineli Systems
   Espelha as rampas de src/tema.css. Existe porque var() não funciona em
   atributo SVG, no Recharts, nem quando a tela cola sufixo alfa (`${RED}33`)
   ou faz parseInt do hex. Para estilo CSS comum, prefira os tokens T.*.

   REGRA: verde = ação e positivo · vermelho = destrutivo e negativo ·
   âmbar = pendência · neutro = todo o resto. Número que não pede atenção
   é tinta neutra, não cor.
   ═══════════════════════════════════════════════════════════════════════════ */

/* Rampas da marca */
export const N = { 0:"#ffffff", 25:"#faf9f7", 50:"#f5f5f2", 100:"#ecebe7", 150:"#e2e2de",
                   200:"#d6d6d1", 300:"#bcbcb6", 400:"#989da2", 500:"#767b81", 600:"#555b61",
                   700:"#41464b", 800:"#2c3033", 900:"#1b1b1b", 950:"#121417" };
export const V = { 50:"#e6f4ec", 100:"#c6e8d5", 200:"#92d4b0", 300:"#52bc89", 400:"#12a564",
                   500:"#009246", 600:"#007a3a", 700:"#00602f", 800:"#0a4926", 900:"#0c3520" };
export const R = { 50:"#fdebec", 100:"#f9ccd0", 200:"#f0a0a7", 300:"#e8616d", 400:"#da3f4c",
                   500:"#ce2b37", 600:"#b3202c", 700:"#8d1922", 800:"#6b141b", 900:"#4a1014" };
export const A = { 50:"#fdf4e3", 100:"#f9e4b8", 200:"#f2cd79", 300:"#eca400", 400:"#c98300",
                   500:"#a96c00", 600:"#9a5b00", 700:"#7a4700" };

/* Nomes herdados: as ~50 telas que já importam daqui continuam funcionando.
   O valor é que mudou — cada um agora é um degrau nomeado das rampas acima. */
export const NAVY  = N[900];  // grafite da marca — barras, menu, moldura
export const NAVY2 = N[700];  // grafite claro — apoio
export const GOLD  = V[500];  // verde Marineli — marca e preenchimento de ação
export const GREEN = V[500];  // positivo
export const RED   = R[500];  // negativo e destrutivo
export const ORANGE= A[400];  // pendência e atenção
export const BLUE  = N[600];  // informação neutra (a marca não tem azul)
export const LIGHT = N[50];   // papel

/* Versões de TEXTO sobre branco (contraste AA) — use estas em letra, não as de fill */
export const ACAO = V[600];
export const ERRO_TEXTO = R[600];
export const ALERTA_TEXTO = A[600];

/* Tinta: o padrão de qualquer número ou rótulo que não pede atenção */
export const TINTA = N[900];
export const TINTA2 = N[600];

export const DEFAULT_FONT = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial";
// Montserrat é a fonte principal da marca (títulos e logotipo); o corpo continua em Inter
export const DISPLAY_FONT = "Montserrat, Inter, system-ui, -apple-system, 'Segoe UI', Roboto, Arial";

/* Tokens que mudam entre tema claro e escuro (valores em src/tema.css).
   As constantes hex acima ficam fixas: várias telas colam sufixo alfa (`${RED}33`)
   e home.jsx faz parseInt do hex — var() quebraria isso. Use T.* só em estilos CSS;
   para Recharts/SVG use a paleta hex de src/lib/useTema.js. */
export const T = {
  fundo: "var(--km-fundo)",
  fundoExterno: "var(--km-fundo-externo)",
  superficie: "var(--km-superficie)",
  superficie2: "var(--km-superficie2)",
  superficie3: "var(--km-superficie3)",
  borda: "var(--km-borda)",
  borda2: "var(--km-borda2)",
  contorno: "var(--km-contorno)",
  titulo: "var(--km-titulo)",
  texto: "var(--km-texto)",
  texto2: "var(--km-texto2)",
  texto3: "var(--km-texto3)",
  desabilitado: "var(--km-desabilitado)",
  desabilitadoFundo: "var(--km-desabilitado-fundo)",
  inputFundo: "var(--km-input-fundo)",
  inputBorda: "var(--km-input-borda)",
  inputTexto: "var(--km-input-texto)",
  placeholder: "var(--km-placeholder)",
  setaSelect: "var(--km-seta-select)",
  sombra: "var(--km-sombra)",
  sombra2: "var(--km-sombra2)",
  acento: "var(--km-acento)",
  acentoFundo: "var(--km-acento-fundo)",
  acentoBorda: "var(--km-acento-borda)",
  barra: "var(--km-barra)",
  menuFundo: "var(--km-menu-fundo)",
  menuFundo2: "var(--km-menu-fundo2)",
  menuBorda: "var(--km-menu-borda)",
  menuTexto: "var(--km-menu-texto)",
  menuTexto2: "var(--km-menu-texto2)",
  menuHover: "var(--km-menu-hover)",
  menuAtivo: "var(--km-menu-ativo)",
  infoFundo: "var(--km-info-fundo)",
  infoBorda: "var(--km-info-borda)",
  infoTexto: "var(--km-info-texto)",
  sucessoFundo: "var(--km-sucesso-fundo)",
  sucessoBorda: "var(--km-sucesso-borda)",
  sucessoTexto: "var(--km-sucesso-texto)",
  avisoFundo: "var(--km-aviso-fundo)",
  avisoBorda: "var(--km-aviso-borda)",
  avisoTexto: "var(--km-aviso-texto)",
  erroFundo: "var(--km-erro-fundo)",
  erroBorda: "var(--km-erro-borda)",
  erroTexto: "var(--km-erro-texto)",
  roxoFundo: "var(--km-roxo-fundo)",
  roxoBorda: "var(--km-roxo-borda)",
  roxoTexto: "var(--km-roxo-texto)",
};

/* Paleta fixa do login e do splash: sempre escura, nos dois temas
   (a entrada é "engenharia à noite" mesmo no celular). */
export const ESCURO = {
  fundo: "#121417",
  fundo2: NAVY,
  cartao: "rgba(255,255,255,0.05)",
  borda: "rgba(255,255,255,0.12)",
  texto: LIGHT,
  texto2: "rgba(245,245,242,0.65)",
};

export const labelS = { fontSize: 13, color: T.texto2, marginBottom: 6, display: "block", fontFamily: DEFAULT_FONT };
export const inputS = { width: "100%", boxSizing: "border-box", border: `1.5px solid ${T.inputBorda}`, borderRadius: 12, padding: "12px 14px", fontSize: 15, outline: "none", marginBottom: 12, background: T.inputFundo, color: T.inputTexto, fontFamily: DEFAULT_FONT, minHeight: 46 };
// Estilo específico para inputs type=date — corrige bug do iOS Safari que ignora width:100% e estoura a margem
export const dateS = { ...inputS, appearance: "none", WebkitAppearance: "none", minWidth: 0, maxWidth: "100%", display: "block" };
export const selS   = { ...inputS, appearance: "none", backgroundImage: T.setaSelect, backgroundRepeat: "no-repeat", backgroundPosition: "right 14px center" };
export const bigBtn = (color) => ({ background: color, color: "#fff", border: "none", borderRadius: 12, padding: "14px 0", fontSize: 15, fontWeight: 800, cursor: "pointer", width: "100%", letterSpacing: 0.6, boxShadow: `0 6px 20px ${color}33`, fontFamily: DEFAULT_FONT });
export const css = (...objs) => Object.assign({}, ...objs);
