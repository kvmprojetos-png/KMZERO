import { useState, useMemo, useCallback } from "react";
import { T, inputS, DISPLAY_FONT, ACAO } from "../theme.js";
import { KMHeader, KMFooter, EmptyState } from "../components/ui.jsx";
import { Icone } from "../components/Icones.jsx";
import { PlayerTutorial, capaDe } from "../components/PlayerTutorial.jsx";
import { tutoriaisDaPessoa, passosDoTour, destinoDoTutorial, lerProgresso, minutos } from "../lib/tour.js";

/* TUTORIAIS EM VÍDEO — um vídeo curto por tela, na ordem do menu, e o início do tour.
   Escritório vê as telas que abre + o app de campo; encarregado vê só o app de campo. */

const semAcento = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const CSS = `
.km-tut-grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }
.km-tut-cartao { display: flex; flex-direction: column; text-align: left; padding: 0; border: 1px solid ${T.borda}; border-radius: 14px; overflow: hidden; background: ${T.superficie}; color: ${T.texto}; cursor: pointer; font-family: inherit; box-shadow: ${T.sombra}; transition: border-color .15s ease, transform .15s ease; }
.km-tut-cartao:hover { border-color: ${ACAO}; transform: translateY(-2px); }
.km-tut-cartao:focus-visible, .km-tut-botao:focus-visible { outline: 2px solid ${ACAO}; outline-offset: 2px; }
.km-tut-capa { position: relative; aspect-ratio: 16 / 9; background: #1b1b1b; }
.km-tut-capa img { width: 100%; height: 100%; object-fit: cover; display: block; }
.km-tut-botao { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 0 18px; border-radius: 10px; font-weight: 700; font-size: 14px; font-family: inherit; cursor: pointer; }
@media (max-width: 520px) { .km-tut-grade { grid-template-columns: 1fr 1fr; gap: 10px; } .km-tut-resumo { display: none !important; } .km-tut-botao { width: 100%; } }
@media (prefers-reduced-motion: reduce) { .km-tut-cartao { transition: none; } .km-tut-cartao:hover { transform: none; } }
`;

export function TelaTutoriais({ usuario, onBack, onNav, onTour }) {
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState(null); // id do vídeo no player
  const [seguir, setSeguir] = useState(false);
  const lista = useMemo(() => tutoriaisDaPessoa(usuario), [usuario]);
  const escritorio = usuario?.perfil === "gestor";
  const completo = useMemo(() => passosDoTour(usuario), [usuario]);
  const rapido = useMemo(() => passosDoTour(usuario, "rapido"), [usuario]);
  const [progresso] = useState(lerProgresso);
  const parou = progresso && passosDoTour(usuario, progresso.modo).find((p, i) => i > 0 && p.id === progresso.id);

  const q = semAcento(busca.trim());
  const filtrados = q ? lista.filter(t => semAcento(`${t.titulo} ${t.grupo} ${t.resumo} ${t.pontos.join(" ")}`).includes(q)) : lista;
  const grupos = filtrados.reduce((l, t) => {
    if (!l.length || l[l.length - 1].titulo !== t.grupo) l.push({ titulo: t.grupo, itens: [] });
    l[l.length - 1].itens.push(t);
    return l;
  }, []);
  const total = lista.reduce((s, t) => s + t.dur, 0);

  const i = aberto ? lista.findIndex(t => t.id === aberto) : -1;
  const atual = i >= 0 ? lista[i] : null;
  const destino = atual ? destinoDoTutorial(atual, usuario) : null;
  const fechar = useCallback(() => setAberto(null), []);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <style>{CSS}</style>
      <KMHeader title="Tutoriais em vídeo" sub={`${lista.length} vídeos · ${Math.round(total / 60)} minutos`} onBack={onBack} />
      <div style={{ flex: 1, background: T.fundo, padding: 14 }}>
        <section style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: 18, marginBottom: 16, boxShadow: T.sombra }}>
          <h2 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontSize: 18, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo }}>Tour de apresentação</h2>
          <p style={{ margin: "6px 0 14px", fontSize: 13.5, lineHeight: 1.55, color: T.texto2, maxWidth: 620 }}>
            O app abre cada tela e explica para que ela serve, com o vídeo à mão. Você pode parar e continuar depois.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {parou && <button type="button" className="km-tut-botao" onClick={() => onTour(progresso.modo, parou.id)} style={{ background: ACAO, color: "#fff", border: `1px solid ${ACAO}` }}>Continuar em {parou.titulo}</button>}
            <button type="button" className="km-tut-botao" onClick={() => onTour("completo")} style={parou ? { background: T.superficie2, color: T.titulo, border: `1px solid ${T.borda}` } : { background: ACAO, color: "#fff", border: `1px solid ${ACAO}` }}>
              <Icone nome="circle-play" tamanho={18} /> Tour completo ({completo.length} paradas)
            </button>
            {escritorio && rapido.length < completo.length && <button type="button" className="km-tut-botao" onClick={() => onTour("rapido")} style={{ background: T.superficie2, color: T.titulo, border: `1px solid ${T.borda}` }}>Tour rápido ({rapido.length} paradas)</button>}
          </div>
        </section>

        <input value={busca} onChange={e => setBusca(e.target.value)} aria-label="Buscar tutorial" placeholder="Buscar tutorial: folha, RDO, pedido..." style={inputS} />

        {grupos.map(g => (
          <section key={g.titulo} style={{ marginTop: 14 }}>
            <h2 style={{ margin: "0 0 10px", fontFamily: DISPLAY_FONT, fontSize: 15, fontWeight: 700, color: T.titulo }}>{g.titulo}</h2>
            <div className="km-tut-grade">
              {g.itens.map(t => (
                <button key={t.id} type="button" className="km-tut-cartao" onClick={() => setAberto(t.id)} aria-label={`Assistir: ${t.titulo}, ${minutos(t.dur)}`}>
                  <span className="km-tut-capa">
                    <img src={capaDe(t)} alt="" loading="lazy" width="640" height="360" />
                    <span style={{ position: "absolute", right: 8, bottom: 8, background: "rgba(20,21,22,0.86)", color: "#fff", borderRadius: 6, padding: "2px 7px", fontSize: 12, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{minutos(t.dur)}</span>
                  </span>
                  <span style={{ padding: "10px 12px 12px" }}>
                    <span style={{ display: "block", fontWeight: 700, fontSize: 14, color: T.titulo, lineHeight: 1.3 }}>{t.titulo}</span>
                    <span className="km-tut-resumo" style={{ display: "block", fontSize: 12.5, color: T.texto2, lineHeight: 1.45, marginTop: 3 }}>{t.resumo}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {!grupos.length && <EmptyState icon="🔍" titulo="Nenhum tutorial encontrado" subtitulo="Tente o nome da tela, como folha, pedidos ou RDO." />}
      </div>
      <KMFooter />
      {atual && (
        <PlayerTutorial tutorial={atual} posicao={i + 1} total={lista.length} seguir={seguir} onSeguir={setSeguir}
          onAnterior={i > 0 ? () => setAberto(lista[i - 1].id) : null} onProximo={i < lista.length - 1 ? () => setAberto(lista[i + 1].id) : null}
          onAbrirTela={destino && destino !== "tutoriais" ? () => { fechar(); onNav(destino); } : null} onClose={fechar} />
      )}
    </div>
  );
}
