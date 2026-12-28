import { useState, useEffect, useRef, createContext, useContext } from "react";
import { DEFAULT_FONT, DISPLAY_FONT, ACAO, T } from "../theme.js";
import { Icone } from "./Icones.jsx";
import { minutos } from "../lib/tour.js";

/* Vídeo de um tutorial em tela cheia, por cima do app. Usado pela tela Tutoriais e pelo tour.
   Os arquivos ficam em public/tutoriais (fora do cache offline): sem internet aparece o aviso. */

/* Botãozinho ao lado do título de cada tela: abre o vídeo daquela tela.
   O KMZeroApp fornece { tutorial, abrir }; sem tutorial para a tela, o botão não aparece. */
export const TutorialContext = createContext(null);
export function BotaoTutorial({ claro = false, grande = false }) {
  const ctx = useContext(TutorialContext);
  if (!ctx?.tutorial) return null;
  const rotulo = `Ver o tutorial desta tela em vídeo (${minutos(ctx.tutorial.dur)})`;
  const lado = grande ? 36 : 26; // no celular a área de toque é maior; o desenho continua pequeno
  return (
    <button type="button" className="km-botao-tutorial" data-foco="tutorial-da-tela" onClick={ctx.abrir} aria-label={rotulo} title={rotulo}
      style={{ width: lado, height: lado, minWidth: lado, minHeight: 0, padding: 0, border: "none", borderRadius: lado / 2, background: "transparent", color: claro ? T.texto2 : "rgba(255,255,255,0.72)", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0, verticalAlign: "middle" }}>
      <Icone nome="circle-play" tamanho={18} />
    </button>
  );
}

export const videoDe = t => `/tutoriais/${t.id}.mp4`;
export const capaDe = t => `/tutoriais/${t.id}.jpg`;

const botao = { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 40, padding: "0 16px", borderRadius: 10, fontSize: 13.5, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", border: "1px solid rgba(255,255,255,0.22)", background: "transparent", color: "#fff", whiteSpace: "nowrap" };

export function PlayerTutorial({ tutorial, posicao, total, seguir, onSeguir, onAnterior, onProximo, onAbrirTela, onVerTodos, onClose }) {
  const [erro, setErro] = useState(false);
  const fecharRef = useRef(null);
  useEffect(() => { setErro(false); }, [tutorial.id]);
  useEffect(() => { if (fecharRef.current) fecharRef.current.focus(); }, []);
  // Esc fecha só o vídeo (em captura: o tour e os modais de baixo não recebem a tecla)
  useEffect(() => {
    const aoTeclar = e => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", aoTeclar, true);
    return () => window.removeEventListener("keydown", aoTeclar, true);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label={`Tutorial: ${tutorial.titulo}`} onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 10002, background: "rgba(10,11,12,0.88)", display: "flex", alignItems: "center", justifyContent: "center", padding: "max(12px, env(safe-area-inset-top, 0px)) 12px 12px", fontFamily: DEFAULT_FONT, overflowY: "auto" }}>
      <div onClick={e => e.stopPropagation()} style={{ width: "min(1120px, calc((100vh - 170px) * 16 / 9), 100%)", minWidth: "min(100%, 340px)", background: "#1b1d1f", borderRadius: 16, overflow: "hidden", boxShadow: "0 24px 70px rgba(0,0,0,0.55)", color: "#fff" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 10px 10px 18px" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 11.5, color: "rgba(255,255,255,0.62)" }}>{tutorial.grupo}{total ? ` · ${posicao} de ${total}` : ""}</div>
            <div style={{ fontFamily: DISPLAY_FONT, fontWeight: 700, fontSize: 17, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tutorial.titulo}</div>
          </div>
          <button ref={fecharRef} type="button" onClick={onClose} aria-label="Fechar vídeo" title="Fechar vídeo" style={{ ...botao, width: 40, padding: 0, flexShrink: 0 }}><Icone nome="x" tamanho={18} /></button>
        </div>
        <div style={{ position: "relative", aspectRatio: "16 / 9", background: "#000" }}>
          {erro ? (
            <div role="alert" style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", gap: 8, padding: 24 }}>
              <div style={{ fontWeight: 700, fontSize: 16 }}>Não deu para carregar o vídeo</div>
              <div style={{ fontSize: 13.5, color: "rgba(255,255,255,0.72)", lineHeight: 1.5, maxWidth: 380 }}>Os tutoriais precisam de internet. Confira a conexão e tente de novo.</div>
              <button type="button" onClick={() => setErro(false)} style={{ ...botao, marginTop: 6 }}>Tentar de novo</button>
            </div>
          ) : (
            <video key={tutorial.id} src={videoDe(tutorial)} poster={capaDe(tutorial)} controls autoPlay playsInline preload="auto"
              onError={() => setErro(true)} onEnded={() => { if (seguir && onProximo) onProximo(); }}
              style={{ width: "100%", height: "100%", display: "block" }} />
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, padding: "12px 14px" }}>
          {onSeguir && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "rgba(255,255,255,0.82)", cursor: "pointer", marginRight: "auto", minHeight: 40 }}>
              <input type="checkbox" checked={!!seguir} onChange={e => onSeguir(e.target.checked)} style={{ width: 18, height: 18, minHeight: 0, margin: 0, accentColor: ACAO }} />
              Passar para o próximo sozinho
            </label>
          )}
          {onVerTodos && <button type="button" onClick={onVerTodos} style={botao}>Ver todos os tutoriais</button>}
          {onAbrirTela && <button type="button" onClick={onAbrirTela} style={botao}>Abrir esta tela</button>}
          {onAnterior && <button type="button" onClick={onAnterior} style={botao}>Anterior</button>}
          {onProximo && <button type="button" onClick={onProximo} style={{ ...botao, background: ACAO, borderColor: ACAO }}>Próximo</button>}
        </div>
      </div>
    </div>
  );
}
