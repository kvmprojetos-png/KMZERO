import { useState, useEffect, useMemo } from "react";
import { T, DEFAULT_FONT, DISPLAY_FONT, ACAO } from "../theme.js";
import { Icone } from "./Icones.jsx";
import { PlayerTutorial } from "./PlayerTutorial.jsx";
import { minutos } from "../lib/tour.js";

/* TOUR DE APRESENTAÇÃO — um cartão que acompanha a pessoa pelas telas.
   Em cada parada o app abre a tela de verdade, o item do menu fica marcado e o cartão explica
   para que ela serve; o vídeo daquela tela abre por cima. O app continua usável por baixo:
   dá para mexer na tela e depois seguir. Setas do teclado mudam de parada.
   Passos: lib/tour.js. Início: tela Tutoriais, faixa da demonstração ou ?tour=1 (KMZeroApp). */

const CSS_TOUR = `
.km-tour { position: fixed; right: 20px; bottom: 20px; z-index: 9500; width: 372px; max-width: calc(100vw - 16px); box-sizing: border-box; background: ${T.superficie3}; color: ${T.texto}; border: 1px solid ${T.borda}; border-radius: 16px; box-shadow: 0 18px 50px rgba(0,0,0,0.28), 0 2px 8px rgba(0,0,0,0.12); overflow: hidden; }
.km-tour * { box-sizing: border-box; }
.km-tour button { font-family: inherit; }
.km-tour-pontos { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 7px; }
.km-tour-pontos li { position: relative; padding-left: 18px; font-size: 13px; line-height: 1.45; color: ${T.texto}; }
.km-tour-pontos li::before { content: ""; position: absolute; left: 1px; top: 6px; width: 7px; height: 7px; border-radius: 2px; background: ${ACAO}; }
.km-tour-ir { width: 100%; margin: 0; height: 36px; border-radius: 8px; border: 1px solid ${T.borda}; background: ${T.superficie2}; color: ${T.titulo}; padding: 0 10px; font-family: inherit; }
.km-tour :focus-visible { outline: 2px solid ${ACAO}; outline-offset: 2px; }
.km-tour-pilula { position: fixed; right: 20px; bottom: 20px; z-index: 9500; display: inline-flex; align-items: center; gap: 8px; height: 44px; padding: 0 18px; border: none; border-radius: 22px; background: ${ACAO}; color: #fff; font-weight: 700; font-size: 14px; cursor: pointer; box-shadow: 0 10px 28px rgba(0,0,0,0.3); }
[data-foco][data-tour] { outline: 2px solid #2fbd6e; outline-offset: -2px; animation: kmTourPulso 1.1s ease-out 3; }
@keyframes kmTourPulso { 0% { box-shadow: 0 0 0 0 rgba(47,189,110,0.55); } 100% { box-shadow: 0 0 0 12px rgba(47,189,110,0); } }
@media (max-width: 767px) {
  .km-tour { left: 8px; right: 8px; bottom: calc(8px + env(safe-area-inset-bottom, 0px)); width: auto; }
  .km-tour-pontos, .km-tour-salto { display: none; }
  .km-tour-pilula { right: 12px; bottom: calc(12px + env(safe-area-inset-bottom, 0px)); }
}
@media (prefers-reduced-motion: reduce) { [data-foco][data-tour] { animation: none; } }
`;

const emCampo = el => !!el && (/^(INPUT|TEXTAREA|SELECT|VIDEO)$/.test(el.tagName) || el.isContentEditable);
const iconeBotao = { width: 32, height: 32, padding: 0, border: "none", borderRadius: 8, background: "transparent", color: T.texto2, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center" };

export function TourApresentacao({ passos, indice, tela, onIndice, onNav, onFechar }) {
  const passo = passos[indice];
  const [video, setVideo] = useState(false);
  const [seguir, setSeguir] = useState(true);
  const [minimizado, setMinimizado] = useState(false);
  const ultimo = indice === passos.length - 1;
  const grupos = useMemo(() => passos.reduce((l, p, i) => {
    if (!l.length || l[l.length - 1].titulo !== p.grupo) l.push({ titulo: p.grupo, itens: [] });
    l[l.length - 1].itens.push({ i, titulo: p.titulo });
    return l;
  }, []), [passos]);

  // Cada parada abre a sua tela
  useEffect(() => { if (passo?.destino) onNav(passo.destino); }, [passo?.id]);

  // Marca o item do menu lateral (no celular não há menu: não acha nada e segue)
  useEffect(() => {
    if (!passo?.destino) return;
    let alvo = null;
    const t = setTimeout(() => {
      alvo = document.querySelector(`.km-menu [data-foco="item:${passo.destino}"]`);
      if (!alvo) return;
      alvo.setAttribute("data-tour", "");
      const rolagem = alvo.closest(".km-menu-rolagem");
      if (rolagem) {
        const a = alvo.getBoundingClientRect(), r = rolagem.getBoundingClientRect();
        if (a.top < r.top + 30 || a.bottom > r.bottom - 10) rolagem.scrollTo({ top: rolagem.scrollTop + a.top - r.top - r.height / 2, behavior: "smooth" });
      }
    }, 260); // espera o grupo do menu abrir (150 ms)
    return () => { clearTimeout(t); if (alvo) alvo.removeAttribute("data-tour"); };
  }, [passo?.id]);

  const irPara = i => { if (i >= 0 && i < passos.length) onIndice(i); };
  useEffect(() => {
    const aoTeclar = e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || emCampo(e.target) || document.querySelector('[role="dialog"], [aria-modal="true"]')) return;
      // Dentro do menu lateral as setas já abrem e fecham grupos
      if (e.target.closest && e.target.closest(".km-menu")) return;
      if (e.key === "ArrowRight") { e.preventDefault(); irPara(indice + 1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); irPara(indice - 1); }
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [indice, passos.length]);

  if (!passo) return null;
  const foraDaTela = passo.destino && tela !== passo.destino;

  return (
    <div style={{ fontFamily: DEFAULT_FONT }}>
      <style>{CSS_TOUR}</style>
      {minimizado ? (
        <button type="button" className="km-tour-pilula" onClick={() => setMinimizado(false)} aria-label={`Abrir o tour, parada ${indice + 1} de ${passos.length}`}>
          <Icone nome="circle-play" tamanho={18} /> Tour · {indice + 1} de {passos.length}
        </button>
      ) : (
        <section className="km-tour" aria-label="Tour de apresentação">
          <div style={{ height: 4, background: T.superficie2 }} role="progressbar" aria-label="Progresso do tour" aria-valuemin={1} aria-valuemax={passos.length} aria-valuenow={indice + 1}>
            <div style={{ height: "100%", width: `${((indice + 1) / passos.length) * 100}%`, background: ACAO, transition: "width .3s ease" }} />
          </div>
          <div style={{ display: "flex", alignItems: "center", padding: "8px 8px 0 18px" }}>
            <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: T.texto2 }}>{passo.grupo} · {indice + 1} de {passos.length}</div>
            <button type="button" onClick={() => setMinimizado(true)} aria-label="Minimizar o tour" title="Minimizar" style={iconeBotao}><Icone nome="chevron-down" tamanho={18} /></button>
            <button type="button" onClick={() => onFechar(false)} aria-label="Encerrar o tour" title="Encerrar o tour" style={iconeBotao}><Icone nome="x" tamanho={18} /></button>
          </div>
          <div style={{ padding: "2px 18px 16px" }}>
            <div aria-live="polite">
              <div style={{ fontFamily: DISPLAY_FONT, fontSize: 19, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, lineHeight: 1.25 }}>{passo.titulo}</div>
              <div style={{ fontSize: 13.5, lineHeight: 1.5, color: T.texto2, marginTop: 5 }}>{passo.resumo}</div>
              <ul className="km-tour-pontos">{passo.pontos.map(p => <li key={p}>{p}</li>)}</ul>
            </div>
            {!passo.destino && <div style={{ marginTop: 12, fontSize: 12.5, lineHeight: 1.45, color: T.infoTexto, background: T.infoFundo, border: `1px solid ${T.infoBorda}`, borderRadius: 8, padding: "8px 10px" }}>Esta tela fica no celular do encarregado. Veja no vídeo como ela funciona.</div>}
            {foraDaTela && <button type="button" onClick={() => onNav(passo.destino)} style={{ marginTop: 10, background: "none", border: "none", padding: 0, fontSize: 13, fontWeight: 600, color: T.acento, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 3 }}>Voltar para a tela desta parada</button>}
            <button type="button" onClick={() => setVideo(true)} style={{ width: "100%", marginTop: 14, minHeight: 42, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 10, border: `1px solid ${T.borda}`, background: T.superficie2, color: T.titulo, fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}>
              <Icone nome="circle-play" tamanho={18} /> Ver o vídeo ({minutos(passo.dur)})
            </button>
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button type="button" onClick={() => irPara(indice - 1)} disabled={indice === 0} style={{ flex: 1, minHeight: 42, borderRadius: 10, border: `1px solid ${T.borda}`, background: "transparent", color: indice === 0 ? T.desabilitado : T.titulo, fontWeight: 600, fontSize: 13.5, cursor: indice === 0 ? "default" : "pointer" }}>Anterior</button>
              <button type="button" onClick={() => (ultimo ? onFechar(true) : irPara(indice + 1))} style={{ flex: 1.4, minHeight: 42, borderRadius: 10, border: "none", background: ACAO, color: "#fff", fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}>{ultimo ? "Concluir" : "Próximo"}</button>
            </div>
            <div className="km-tour-salto" style={{ marginTop: 10 }}>
              <select className="km-tour-ir" aria-label="Ir para outra parada do tour" value={indice} onChange={e => irPara(Number(e.target.value))}>
                {grupos.map(g => <optgroup key={g.titulo + g.itens[0].i} label={g.titulo}>{g.itens.map(x => <option key={x.i} value={x.i}>{x.i + 1}. {x.titulo}</option>)}</optgroup>)}
              </select>
            </div>
          </div>
        </section>
      )}
      {video && (
        <PlayerTutorial tutorial={passo} posicao={indice + 1} total={passos.length} seguir={seguir} onSeguir={setSeguir}
          onAnterior={indice > 0 ? () => irPara(indice - 1) : null} onProximo={!ultimo ? () => irPara(indice + 1) : null} onClose={() => setVideo(false)} />
      )}
    </div>
  );
}
