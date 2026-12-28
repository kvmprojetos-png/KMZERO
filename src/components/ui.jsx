import { useState, useEffect, useCallback, useMemo, createContext, useContext } from "react";
import { useModoEscritorio } from "../lib/useLargura.js";
import { useTemaResolvido } from "../lib/useTema.js";
import { tom } from "../lib/cor.js";
import { NAVY, NAVY2, GOLD, GREEN, RED, ORANGE, BLUE, LIGHT, DISPLAY_FONT, labelS, inputS, dateS, selS, bigBtn, css, T } from "../theme.js";
import { BotaoTutorial } from "./PlayerTutorial.jsx";

/* ── Modo escritório ──
   O KMZeroApp fornece { tela } quando o gestor está em tela larga e fora das telas de
   entrada (o mesmo flag que liga o menu lateral) — e null no app de campo. A moldura
   (KMHeader, KMFooter, Btn, Tabela) lê daqui, NUNCA do hook de largura sozinho: o
   encarregado no PC e o login em monitor largo continuam com a moldura do celular. */
export const EscritorioContext = createContext(null);
export const useEscritorio = () => useContext(EscritorioContext);

// Dentro de um Modal o Btn continua 100% mesmo no escritório (o modal é estreito)
export const ModalContext = createContext(false);

/* Etiqueta de estado. A tela passa a cor de IDENTIDADE (verde "Ativa", vermelho
   "Negado") e aqui ela vira um trio tonal: campo lavado, fio discreto e letra na
   mesma cor com contraste conferido (>= 4,5:1) no tema atual. Bloco saturado só
   onde a cor É o conteúdo — por isso `solido` existe, mas é exceção. */
/* ─── Ícones de linha (herdam currentColor; sem emoji colorido) ─── */
const svgBase = (tam) => ({ width: tam, height: tam, viewBox: "0 0 24 24", fill: "none",
  stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round",
  style: { display: "inline-block", verticalAlign: "-0.18em", flex: "none" }, "aria-hidden": true });

export const IconeLapis = ({ tam = 16 }) => (
  <svg {...svgBase(tam)}>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);

export const IconeLixeira = ({ tam = 16 }) => (
  <svg {...svgBase(tam)}>
    <path d="M3 6h18" />
    <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    <path d="M10 11v6M14 11v6" />
  </svg>
);

export const Badge = ({ label, color, small, solido }) => {
  const escuro = useTemaResolvido() === "escuro";
  const t = tom(color || "#767b81", escuro);
  const base = { borderRadius: 999, padding: small ? "3px 10px" : "5px 13px", fontSize: small ? 11 : 12.5, fontWeight: 600, whiteSpace: "nowrap", letterSpacing: "0.01em", display: "inline-block", lineHeight: 1.45 };
  if (solido) return <span style={{ ...base, background: color, color: "#fff", fontWeight: 700 }}>{label}</span>;
  return <span style={{ ...base, background: t.fundo, border: `1px solid ${t.borda}`, color: t.texto }}>{label}</span>;
};

export const Btn = ({ label, color = NAVY, text = "#fff", onClick, disabled, style: sx, danger, ...rest }) => {
  const escritorio = !!useEscritorio();
  const emModal = useContext(ModalContext);
  // No escritório (fora de modal) o botão tem largura automática: um botão de 1250 px é o
  // que mais denuncia "tela de celular esticada". No celular continua 100% / 48 px de toque.
  const compacto = escritorio && !emModal;
  return (
    <button
      {...rest}
      type={rest.type || "button"}
      onClick={onClick}
      disabled={disabled}
      style={css({
        // Desabilitado segue o tema (cinza fixo sumia no escuro); habilitado continua na cor do botão
        background: disabled ? T.desabilitadoFundo : color,
        color: disabled ? T.desabilitado : text,
        border: danger ? "2px solid " + RED : "none",
        borderRadius: 10,
        padding: compacto ? "10px 18px" : "14px 0",
        fontSize: compacto ? 13 : 15,
        fontWeight: 800,
        cursor: disabled ? "default" : "pointer",
        width: compacto ? "auto" : "100%",
        minWidth: compacto ? 160 : undefined,
        minHeight: compacto ? 40 : 48,
        display: compacto ? "inline-flex" : undefined,
        alignItems: compacto ? "center" : undefined,
        justifyContent: compacto ? "center" : undefined,
        gap: compacto ? 8 : undefined,
        letterSpacing: 0.8,
        textTransform: "uppercase",
        boxShadow: disabled ? "none" : `0 3px 10px ${color}55`,
        touchAction: "manipulation",
      }, sx || {})}
    >{label}</button>
  );
};

// ════ EmptyState — componente reutilizável para listas vazias ════
export function EmptyState({ icon = "📦", titulo, subtitulo, botaoLabel, onBotao, cor = NAVY }) {
  return (
    <div className="km-card-anim" style={{
      background: T.superficie,
      borderRadius: 16,
      padding: "28px 20px",
      textAlign: "center",
      boxShadow: T.sombra,
      border: `1px dashed ${T.borda}`,
      margin: "8px 0",
    }}>
      <div style={{
        fontSize: 48,
        marginBottom: 8,
        opacity: 0.5,
      }}>{icon}</div>
      <div style={{
        fontSize: 15,
        fontWeight: 800,
        // `cor` também é o fundo do botão, então só o NAVY (texto invisível no escuro) vira T.titulo
        color: cor === NAVY ? T.titulo : cor,
        marginBottom: 4,
      }}>{titulo}</div>
      {subtitulo && (
        <div style={{
          fontSize: 12,
          color: T.texto3,
          marginBottom: botaoLabel ? 14 : 0,
          lineHeight: 1.5,
          maxWidth: 280,
          marginLeft: "auto",
          marginRight: "auto",
        }}>{subtitulo}</div>
      )}
      {botaoLabel && onBotao && (
        <button type="button" onClick={onBotao} style={{
          background: cor,
          color: "#fff",
          border: "none",
          borderRadius: 10,
          padding: "10px 18px",
          fontSize: 13,
          fontWeight: 700,
          cursor: "pointer",
          marginTop: 6,
          boxShadow: `0 3px 10px ${cor}40`,
        }}>
          {botaoLabel}
        </button>
      )}
    </div>
  );
}

/* ── Quem está logado ──
   O KMZeroApp fornece { usuario, onAbrirConta } por contexto; qualquer cabeçalho mostra
   a pessoa sem precisar receber props (foto do Google ou iniciais + nome + cargo). */
export const UsuarioContext = createContext(null);

export const cargoDoUsuario = u => (u?.cargo && String(u.cargo).trim()) || (u?.perfil === "gestor" ? "Gestor" : "Encarregado");

export function AvatarUsuario({ usuario, tamanho = 34, anel = GOLD }) {
  const [semFoto, setSemFoto] = useState(false);
  const iniciais = String(usuario?.nome || usuario?.email || "?").trim().split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join("").toUpperCase();
  const base = { width: tamanho, height: tamanho, minWidth: tamanho, borderRadius: "50%", boxShadow: `0 0 0 2px ${anel}`, flexShrink: 0 };
  if (usuario?.foto && !semFoto) {
    // no-referrer: as fotos do Google (lh3.googleusercontent.com) às vezes recusam com referrer de outro site
    return <img src={usuario.foto} alt="" referrerPolicy="no-referrer" onError={() => setSemFoto(true)} style={{ ...base, objectFit: "cover", background: T.superficie }} />;
  }
  return <div aria-hidden="true" style={{ ...base, background: GOLD, color: NAVY, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: Math.round(tamanho * 0.4) }}>{iniciais || "?"}</div>;
}

// Pessoa logada no cabeçalho: no celular só a foto; no escritório foto + nome + cargo
export function UsuarioLogado({ compacto }) {
  const ctx = useContext(UsuarioContext);
  const escritorio = useModoEscritorio();
  const u = ctx?.usuario;
  if (!u) return null;
  const mostrarNome = compacto === undefined ? escritorio : !compacto;
  const conteudo = (
    <>
      {mostrarNome && (
        <span style={{ textAlign: "right", lineHeight: 1.15, minWidth: 0 }}>
          <span style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 220 }}>{u.nome}</span>
          <span style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.65)", whiteSpace: "nowrap" }}>{cargoDoUsuario(u)}</span>
        </span>
      )}
      <AvatarUsuario usuario={u} tamanho={34} />
    </>
  );
  const estilo = { display: "flex", alignItems: "center", gap: 10, background: "transparent", border: "none", padding: 0, fontFamily: "inherit", flexShrink: 0 };
  const titulo = `${u.nome}${u.email ? " · " + u.email : ""}`;
  return ctx.onAbrirConta
    ? <button type="button" onClick={ctx.onAbrirConta} title={titulo + " — Minha conta"} aria-label={`Conectado como ${u.nome}. Abrir Minha conta`} style={{ ...estilo, cursor: "pointer" }}>{conteudo}</button>
    : <div title={titulo} aria-label={`Conectado como ${u.nome}`} style={estilo}>{conteudo}</div>;
}

/* ═══════════════════════════════════════════════════════════════════════════
   PEÇAS DE GRÁFICO — mesma anatomia em toda tela
   Regras que valem para todas: marca fina (barra ≤ 18–24 px, ponta arredondada
   de 4 px, base reta), grade só no sentido que ajuda a ler, eixo sem linha,
   número e rótulo em tinta de texto (nunca na cor da série) e legenda sempre
   que houver 2 séries ou mais. Cor nunca é o único sinal.
   ═══════════════════════════════════════════════════════════════════════════ */

/* Moldura de um gráfico: título, subtítulo e corpo. */
export function CartaoGrafico({ titulo, sub, acao, children, style: sx }) {
  return (
    <section style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: 16, marginBottom: 12, boxShadow: T.sombra, ...(sx || {}) }}>
      <header style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 14 }}>
        <h3 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontSize: 15, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo }}>{titulo}</h3>
        {sub && <span style={{ fontSize: 12, color: T.texto3, fontWeight: 500 }}>{sub}</span>}
        {acao && <span style={{ marginLeft: "auto" }}>{acao}</span>}
      </header>
      {children}
    </section>
  );
}

/* Legenda: quadradinho da cor + nome. Obrigatória a partir de 2 séries. */
export function LegendaSeries({ itens }) {
  return (
    <ul style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px", listStyle: "none", margin: "0 0 12px", padding: 0 }}>
      {itens.map(i => (
        <li key={i.rotulo} style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12, fontWeight: 600, color: T.texto2 }}>
          <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: i.cor, flexShrink: 0 }} />
          {i.rotulo}
        </li>
      ))}
    </ul>
  );
}

/* Balão do Recharts com a superfície e a borda do tema. */
export function dicaGrafico(paleta) {
  return {
    cursor: { fill: paleta.grade, fillOpacity: 0.45 },
    contentStyle: { background: paleta.superficie, border: `1px solid ${paleta.borda}`, borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,0.12)", fontSize: 12 },
    labelStyle: { color: paleta.texto, fontWeight: 700, marginBottom: 4 },
    itemStyle: { color: paleta.texto2, padding: 0 },
  };
}

/* Parte-do-todo com até 6 partes: uma barra de 28 px dividida em blocos, com
   2 px de superfície entre eles, e embaixo a lista com nome, número e fatia.
   Substitui a rosca: comparar fatias de pizza a olho não funciona. */
export function BarraSegmentada({ partes, formatar }) {
  const total = partes.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div>
      <div role="img" aria-label={partes.map(p => `${p.name}: ${formatar ? formatar(p.value) : p.value}`).join(", ")}
           style={{ display: "flex", gap: 2, height: 28, borderRadius: 6, overflow: "hidden", marginBottom: 14 }}>
        {partes.map(p => (
          <div key={p.name} style={{ width: `${(p.value / total) * 100}%`, background: p.color, borderRadius: 4 }} />
        ))}
      </div>
      <ul style={{ display: "grid", gap: 8, listStyle: "none", margin: 0, padding: 0 }}>
        {partes.map(p => (
          <li key={p.name} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 13 }}>
            <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: p.color, flexShrink: 0 }} />
            <span style={{ color: T.texto2, fontWeight: 600 }}>{p.name}</span>
            <span style={{ marginLeft: "auto", color: T.titulo, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{formatar ? formatar(p.value) : p.value}</span>
            <span style={{ color: T.texto3, fontVariantNumeric: "tabular-nums", minWidth: 42, textAlign: "right" }}>
              {Math.round((p.value / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ── AnelMarineli — símbolo da casa: arco verde + arco vermelho e o M ao centro ──
   Vem do kit de marca (01. Logotipos / marineli-systems-simbolo). Inline em SVG para
   herdar a cor do M conforme o fundo (branco no escuro, grafite no claro). */
export function AnelMarineli({ tamanho = 28, corM = "#fff", titulo = "" }) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 120 120" role={titulo ? "img" : undefined} aria-hidden={titulo ? undefined : true} aria-label={titulo || undefined} style={{ display: "block", flexShrink: 0 }}>
      {titulo && <title>{titulo}</title>}
      <circle cx="60" cy="60" r="50" fill="none" stroke={GOLD} strokeWidth="10" strokeDasharray="130 184.16" transform="rotate(115 60 60)" />
      <circle cx="60" cy="60" r="50" fill="none" stroke={RED} strokeWidth="10" strokeDasharray="130 184.16" transform="rotate(295 60 60)" />
      <path d="M38 82 V40 L60 62 L82 40 V82" fill="none" stroke={corM} strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* ── LogoKM — lockup único da marca (vitrine, splash, login, menu, rodapé) ──
   Anel Marineli + KM na cor passada + ZERO em verde, Montserrat 800 (cai em Inter 900
   se a fonte não estiver em cache), sem emoji e sem itálico. `tamanho` é o corpo do
   lockup em px; o anel e a tagline "GESTÃO DE OBRAS" escalam junto. Com `casa`, assina
   "by Marineli Systems" embaixo. */
export function LogoKM({ tamanho = 24, tagline = true, casa = false, anel = true, cor = "#fff", style: sx }) {
  const tamTag = Math.max(7, Math.round(tamanho * 0.36));
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: Math.round(tamanho * 0.42), lineHeight: 1, ...(sx || {}) }}>
      {anel && <AnelMarineli tamanho={Math.round(tamanho * 1.45)} corM={cor} />}
      <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", lineHeight: 1 }}>
        <span aria-label="KMZERO" style={{ fontFamily: "Montserrat, Inter, system-ui, -apple-system, 'Segoe UI', Roboto, Arial", fontSize: tamanho, fontWeight: 800, letterSpacing: "-0.03em", whiteSpace: "nowrap" }}>
          <span style={{ color: cor }}>KM</span><span style={{ color: GOLD }}>ZERO</span>
        </span>
        {tagline && (
          <span style={{ fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, Arial", fontSize: tamTag, fontWeight: 700, textTransform: "uppercase", letterSpacing: 3, color: "rgba(255,255,255,0.55)", marginTop: Math.round(tamanho * 0.18), whiteSpace: "nowrap" }}>GESTÃO DE OBRAS</span>
        )}
        {casa && (
          <span style={{ fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, Arial", fontSize: Math.max(7, Math.round(tamanho * 0.3)), fontWeight: 600, textTransform: "uppercase", letterSpacing: 1.5, color: "rgba(255,255,255,0.40)", marginTop: Math.round(tamanho * 0.22), whiteSpace: "nowrap" }}>by Marineli Systems</span>
        )}
      </span>
    </span>
  );
}

/* Cabeçalho de tela. No celular: logo + voltar + pessoa logada + título (como sempre).
   No escritório vira BARRA DE PÁGINA: 56 px, navy plano nos dois temas (os slots `right`
   das telas usam fundo rgba branca e precisam de fundo escuro), sem logo e sem pessoa
   logada (o menu lateral já tem os dois). "‹ Voltar" aparece sempre que a tela oferece
   onBack, incluindo as seções do menu. Sem título e sem sub não renderiza nada. */
export function KMHeader({ title, sub, onBack, right, voltar }) {
  const escritorio = useEscritorio();
  if (escritorio) {
    if (!title && !sub) return null;
    const mostrarVoltar = !!onBack;
    return (
      <div className="km-barra-pagina" style={{ background: T.barra, minHeight: 56, padding: "0 24px", display: "flex", alignItems: "center", gap: 16, position: "sticky", top: 0, zIndex: 20, borderBottom: "1px solid rgba(255,255,255,0.08)", flexShrink: 0, boxSizing: "border-box" }}>
        {mostrarVoltar && (
          <button type="button" onClick={onBack} aria-label="Voltar" style={{ background: "transparent", border: "none", color: "rgba(255,255,255,0.75)", fontSize: 13, fontWeight: 600, cursor: "pointer", padding: "6px 0", fontFamily: "inherit", whiteSpace: "nowrap", flexShrink: 0 }}>
            ‹ Voltar
          </button>
        )}
        <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", padding: "10px 0" }}>
          {title && <div style={{ fontFamily: DISPLAY_FONT, fontSize: 20, fontWeight: 700, letterSpacing: "-0.01em", color: "#fff", lineHeight: 1.2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</div>}
          {sub   && <div style={{ fontSize: 13, color: "rgba(255,255,255,0.65)", lineHeight: 1.2, minWidth: 0 }}>{sub}</div>}
          <span style={{ alignSelf: "center", display: "inline-flex", marginLeft: -4 }}><BotaoTutorial /></span>
        </div>
        {right && <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>{right}</div>}
      </div>
    );
  }
  return (
    <div style={{ background: `linear-gradient(180deg,${NAVY} 0%,${NAVY2} 100%)`, padding: "0 14px", flexShrink: 0, paddingTop: "env(safe-area-inset-top, 0px)" }}>
      <div style={{ display: "flex", alignItems: "center", paddingTop: 12, paddingBottom: 6, borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Voltar"
            style={{
              background: "rgba(255,255,255,0.12)",
              border: "none",
              color: "#fff",
              fontSize: 26,
              cursor: "pointer",
              width: 40,
              height: 40,
              minWidth: 40,
              borderRadius: 20,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              marginRight: 10,
              lineHeight: 1,
              padding: 0,
              flexShrink: 0,
              touchAction: "manipulation",
              WebkitTapHighlightColor: "rgba(255,255,255,0.3)",
            }}
          >
            ‹
          </button>
        )}
          <div style={{ flex: 1, minWidth: 0 }}>
          <div><span style={{ fontWeight: 800, fontSize: 22, color: "#fff", letterSpacing: -1 }}>KM</span><span style={{ fontWeight: 800, fontSize: 22, color: GOLD, letterSpacing: -1 }}>ZERO</span></div>
          <div style={{ fontSize: 9, color: "rgba(255,255,255,0.5)", letterSpacing: 2.5, marginTop: -2 }}>GESTÃO DE OBRAS</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
          {right}
          <UsuarioLogado />
        </div>
      </div>
      {(title || sub) && (
        <div style={{ paddingTop: 8, paddingBottom: 10, display: "flex", alignItems: "center", gap: 6 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            {title && <div style={{ fontSize: 18, fontWeight: 700, color: "#fff" }}>{title}</div>}
            {sub   && <div style={{ fontSize: 12, color: "rgba(255,255,255,0.65)", marginTop: 1 }}>{sub}</div>}
          </div>
          <BotaoTutorial grande />
        </div>
      )}
    </div>
  );
}

/* Grade responsiva: 1 coluna no celular, várias no escritório (sem media query:
   o próprio grid decide quantas colunas cabem com largura mínima `min`). */
export function Grade({ min = 320, gap = 12, children, style }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(min(${min}px, 100%), 1fr))`, gap, alignItems: "start", ...style }}>
      {children}
    </div>
  );
}

export function KMFooter() {
  // No escritório não há rodapé institucional: a marca já está no menu lateral
  if (useEscritorio()) return null;
  return (
    <div style={{ background: `linear-gradient(180deg,${NAVY2} 0%,${NAVY} 100%)`, padding: "10px 0", paddingBottom: "max(10px, env(safe-area-inset-bottom, 10px))", textAlign: "center", flexShrink: 0 }}>
      <span style={{ fontWeight: 800, fontSize: 16, color: "#fff", letterSpacing: -0.5 }}>KM</span>
      <span style={{ fontWeight: 800, fontSize: 16, color: GOLD, letterSpacing: -0.5 }}>ZERO</span>
      <div style={{ fontSize: 8, color: "rgba(255,255,255,0.45)", letterSpacing: 2, marginTop: -1 }}>GESTÃO DE OBRAS</div>
      <a
        href="https://instagram.com/km_engenharias"
        target="_blank"
        rel="noopener noreferrer"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          fontSize: 10,
          color: "rgba(255,255,255,0.55)",
          textDecoration: "none",
          marginTop: 4,
          padding: "2px 8px",
          borderRadius: 10,
          minHeight: 20,
        }}
        title="Siga a KM no Instagram"
      >
        <span style={{ fontSize: 11 }}>📷</span>
        <span style={{ fontWeight: 600 }}>@km_engenharias</span>
      </a>
    </div>
  );
}

/* ════════════════════════════════════
   VIEWER DE FOTOS — Fullscreen reutilizável
   Toca em qualquer foto do app → abre em tela cheia
════════════════════════════════════ */
export function FotoViewer({ src, legenda, onClose }) {
  if (!src) return null;
  return (
    <div onClick={onClose} style={{
      position: "fixed",
      inset: 0,
      background: "rgba(0,0,0,0.95)",
      zIndex: 9999,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      cursor: "pointer",
      padding: 20,
      flexDirection: "column",
    }}>
      <button onClick={(e) => { e.stopPropagation(); onClose(); }} style={{
        position: "absolute",
        top: 14,
        right: 14,
        background: "rgba(255,255,255,0.15)",
        backdropFilter: "blur(10px)",
        border: "1px solid rgba(255,255,255,0.3)",
        color: "#fff",
        width: 44,
        height: 44,
        borderRadius: 22,
        fontSize: 22,
        cursor: "pointer",
        fontWeight: 800,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 2,
      }}>✕</button>
      <img src={src} alt={legenda || ""} style={{ maxWidth: "100%", maxHeight: "85%", objectFit: "contain", borderRadius: 10, boxShadow: "0 10px 40px rgba(0,0,0,0.5)" }} />
      {legenda && (
        <div style={{ color: "#fff", marginTop: 14, fontSize: 13, textAlign: "center", maxWidth: "90%", lineHeight: 1.5, padding: "8px 16px", background: "rgba(255,255,255,0.1)", borderRadius: 8, backdropFilter: "blur(10px)" }}>
          {legenda}
        </div>
      )}
      <div style={{ color: "rgba(255,255,255,0.5)", fontSize: 10, marginTop: 8 }}>
        Toque em qualquer lugar pra fechar
      </div>
    </div>
  );
}

export function Modal({ show, title, children, onClose }) {
  // Esc fecha: é o que todo mundo tenta primeiro, e sem isso só resta o ✕ ou o fundo.
  useEffect(() => {
    if (!show || !onClose) return;
    const aoTeclar = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [show, onClose]);
  if (!show) return null;
  return (
    // ModalContext: o Btn lá dentro fica 100% mesmo no escritório (ver Btn)
    <ModalContext.Provider value={true}>
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: 16, overscrollBehavior: "contain" }}>
      {/* superficie3: o modal flutua acima das cartelas, então fica um tom acima delas no escuro */}
      <div onClick={e => e.stopPropagation()} style={{ background: T.superficie3, borderRadius: 20, padding: 20, width: "100%", maxWidth: 400, maxHeight: "85vh", overflowY: "auto", boxShadow: T.sombra2, WebkitOverflowScrolling: "touch" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, position: "sticky", top: -20, background: T.superficie3, padding: "16px 0 12px 0", marginTop: -20, borderBottom: `1px solid ${T.borda}`, zIndex: 1 }}>
          <div style={{ fontWeight: 800, color: T.titulo, fontSize: 16 }}>{title}</div>
          <button type="button" onClick={onClose} aria-label="Fechar" title="Fechar" style={{ background: T.superficie2, border: "none", fontSize: 18, cursor: "pointer", color: T.texto2, width: 32, height: 32, borderRadius: 16, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800 }}>✕</button>
        </div>
        <div style={{ paddingTop: 4 }}>
          {children}
        </div>
      </div>
    </div>
    </ModalContext.Provider>
  );
}

/* ── TABELA — lista densa do escritório ──
   colunas: [{ chave, titulo, alinhar ("left" | "right" | "center"), largura, render(linha, i) }]
   linhas: array de objetos (chave `id` ou índice como key); onLinha(linha): clique na linha.
   13 px, linha de 36 px, cabeçalho fixo em T.superficie2, zebra, hover, números em
   tabular-nums. Não guarda estado (o wrapper remonta a tela a cada navegação). */
export function Tabela({ colunas = [], linhas = [], onLinha, vazio = "Nada por aqui.", style: sx, ...rest }) {
  return (
    <div {...rest} style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 12, overflow: "auto", ...(sx || {}) }}>
      <style>{`
        .km-tabela { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; font-variant-numeric: tabular-nums; }
        .km-tabela th { position: sticky; top: 0; z-index: 1; background: var(--km-superficie2); color: var(--km-texto2); font-size: 11px; font-weight: 700; letter-spacing: 0.4px; text-transform: uppercase; padding: 0 12px; height: 36px; white-space: nowrap; border-bottom: 1px solid var(--km-borda); }
        .km-tabela td { padding: 0 12px; height: 36px; color: var(--km-texto); border-bottom: 1px solid var(--km-borda); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 420px; }
        .km-tabela tbody tr:nth-child(even) td { background: color-mix(in srgb, var(--km-superficie2) 50%, transparent); }
        .km-tabela tbody tr:last-child td { border-bottom: none; }
        .km-tabela tbody tr.km-tabela-clicavel { cursor: pointer; }
        .km-tabela tbody tr:hover td { background: var(--km-superficie2); }
      `}</style>
      <table className="km-tabela">
        <thead>
          <tr>
            {colunas.map(c => (
              <th key={c.chave} style={{ textAlign: c.alinhar || "left", width: c.largura }}>{c.titulo}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.length === 0 && (
            <tr><td colSpan={colunas.length} style={{ textAlign: "center", color: T.texto3, height: 48 }}>{vazio}</td></tr>
          )}
          {linhas.map((l, i) => (
            <tr key={l?.id ?? i} className={onLinha ? "km-tabela-clicavel" : undefined} onClick={onLinha ? () => onLinha(l, i) : undefined}>
              {colunas.map(c => (
                <td key={c.chave} style={{ textAlign: c.alinhar || "left" }}>{c.render ? c.render(l, i) : l?.[c.chave]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ── CONFIRMAR — substituto do confirm() que funciona no iPhone iframe ──
   Cria modal visual via DOM (fora da árvore React, por isso não passa pelo ModalContext:
   os botões já são 50% cada, em HTML puro). Sempre usa overlay próprio (mais confiável). */
export function confirmar(mensagem, onConfirm) {
  // Remove overlay anterior se houver
  const existente = document.getElementById("km-confirm-overlay");
  if (existente) existente.remove();

  const overlay = document.createElement("div");
  overlay.id = "km-confirm-overlay";
  overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:16px;font-family:-apple-system,Arial,sans-serif;-webkit-tap-highlight-color:transparent;";

  // DOM criado à mão: var(--km-*) direto na string (T.* é a mesma coisa, mas aqui não há JSX)
  const card = document.createElement("div");
  card.style.cssText = "background:var(--km-superficie3);border-radius:16px;padding:24px 20px;max-width:340px;width:100%;color:var(--km-texto);text-align:center;box-shadow:var(--km-sombra2);";
  card.innerHTML = `
    <div style="font-size:42px;margin-bottom:10px;">⚠️</div>
    <div style="font-size:14px;color:var(--km-texto);margin-bottom:18px;line-height:1.5;white-space:pre-line;font-weight:500;">${String(mensagem).replace(/</g, "&lt;")}</div>
    <div style="display:flex;gap:8px;">
      <button id="km-cnf-no" type="button" style="flex:1;padding:14px;background:var(--km-superficie2);color:var(--km-texto);border:none;border-radius:12px;font-weight:700;font-size:14px;cursor:pointer;touch-action:manipulation;">Cancelar</button>
      <button id="km-cnf-yes" type="button" style="flex:1;padding:14px;background:#ce2b37;color:#fff;border:none;border-radius:12px;font-weight:800;font-size:14px;cursor:pointer;touch-action:manipulation;">Confirmar</button>
    </div>
  `;
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  const fechar = () => { try { overlay.remove(); } catch (e) {} };

  // Múltiplos handlers pra garantir que funciona em qualquer browser/iOS
  const btnNo = document.getElementById("km-cnf-no");
  const btnYes = document.getElementById("km-cnf-yes");

  btnNo.onclick = fechar;
  btnNo.ontouchend = (e) => { e.preventDefault(); fechar(); };

  btnYes.onclick = () => { fechar(); try { onConfirm(); } catch (err) { console.error("Erro ao confirmar:", err); alert("Erro: " + err.message); } };
  btnYes.ontouchend = (e) => { e.preventDefault(); fechar(); try { onConfirm(); } catch (err) { console.error("Erro:", err); } };

  overlay.onclick = (e) => { if (e.target === overlay) fechar(); };
}

/* ── ASSINATURA DIGITAL EM CANVAS ── */
export function Assinatura({ valor, onChange, label = "Assine abaixo" }) {
  const canvasRef = useMemo(() => ({ current: null }), []);
  const [desenhando, setDesenhando] = useState(false);

  const setupCanvas = (canvas) => {
    if (!canvas || canvasRef.current === canvas) return;
    canvasRef.current = canvas;
    const ctx = canvas.getContext("2d");
    canvas.width = canvas.offsetWidth * 2;
    canvas.height = canvas.offsetHeight * 2;
    ctx.scale(2, 2);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#1b1b1b";
    if (valor) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0, canvas.offsetWidth, canvas.offsetHeight);
      img.src = valor;
    }
  };

  const pos = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const t = e.touches?.[0];
    return { x: (t?.clientX ?? e.clientX) - rect.left, y: (t?.clientY ?? e.clientY) - rect.top };
  };

  const start = (e) => {
    e.preventDefault();
    setDesenhando(true);
    const { x, y } = pos(e);
    const ctx = canvasRef.current.getContext("2d");
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const move = (e) => {
    if (!desenhando) return;
    e.preventDefault();
    const { x, y } = pos(e);
    const ctx = canvasRef.current.getContext("2d");
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const end = () => {
    if (!desenhando) return;
    setDesenhando(false);
    if (canvasRef.current) onChange(canvasRef.current.toDataURL());
  };

  const limpar = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    onChange(null);
  };

  return (
    <div>
      <label style={labelS}>{label}</label>
      {/* Papel da assinatura: fixo claro nos dois temas — o canvas é transparente e a tinta navy
          (#1b1b1b) sumiria sobre superfície escura; o PNG exportado também é lido sobre branco */}
      <div style={{ background: "#f5f5f2", border: "1.5px dashed #c9c9c3", borderRadius: 10, position: "relative" }}>
        <canvas
          ref={setupCanvas}
          onMouseDown={start} onMouseMove={move} onMouseUp={end} onMouseLeave={end}
          onTouchStart={start} onTouchMove={move} onTouchEnd={end}
          style={{ width: "100%", height: 140, display: "block", cursor: "crosshair", touchAction: "none" }}
        />
        {!valor && !desenhando && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#bbb", fontSize: 13, pointerEvents: "none" }}>✍️ Assine aqui com o dedo ou mouse</div>}
      </div>
      <button onClick={limpar} style={{ background: "none", border: "none", color: T.acento, fontSize: 12, cursor: "pointer", marginTop: 4, fontWeight: 600 }}><IconeLixeira tam={14} /> Limpar</button>
    </div>
  );
}

/* ════════════════════════════════════
   LOGIN
════════════════════════════════════ */
/* ════════════════════════════════════
   PERFIL — PIN e Biometria
════════════════════════════════════ */
