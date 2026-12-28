import { TabelaResumoEquipe } from "./equipe.jsx";
import { gerarSolicitacaoPedidoPDF, CampoValorPedido } from "./suprimentos.jsx";
import { useState, useEffect, useCallback, useMemo } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, LabelList } from "recharts";
import { NAVY, NAVY2, GOLD, GREEN, RED, ORANGE, BLUE, LIGHT, labelS, inputS, dateS, selS, bigBtn, css, T , DISPLAY_FONT, ACAO } from "../theme.js";
import { hojeStr, fmtData, ultimosDias, dataPascoa, feriadosDoAno, feriadoEm, dataLocalIso, diasUteisDoMes, folhaEstimadaMes, veioTrabalhar } from "../utils.js";
import { cloudRefs, enviarFotoNuvem, observarFotosNuvem, semUndefined, enviarDocNuvem, removerDocNuvem, observarColecaoNuvem, store } from "../lib/store.js";
import { FILE_DB_VERSION, FILE_STORE_NAME, openFileDB, fileStore, lerArquivoComoBase64, formatarTamanhoBytes, iconePorTipoArquivo } from "../lib/fileStore.js";
import { carregarScript, carregarPDFLibs, KM_PDF_PAGE_CSS, KM_PDF_CSS, gerarHeaderHTML, gerarFooterHTML, gerarAssinaturasHTML, fmtQtd, abrirOuBaixarHTML } from "../lib/pdf.js";
import { DEFAULT_FORNECEDORES, DEFAULT_OBRAS, DEFAULT_TRABALHADORES, gerarDadosMes30Dias, DEFAULT_EQUIPS, CARGOS, detectarUnidade, CATALOGO_KM_FULL, CAT_KM_BUSCA, CAT_KM_CATEGORIAS, CAT_KM_SUBCATEGORIAS, MATERIAIS_BANCO_DETALHADO, MATERIAIS_BANCO, MATERIAIS, CATALOGO_FROTA, CATALOGO_FROTA_NOMES, CATALOGO_EQUIPAMENTOS, CATALOGO_EQUIPAMENTOS_NOMES, MATERIAL_INFO, EQUIP_COLOR, STATUS_COLOR, EMPRESA_TEMPLATE, DEFAULT_FUNC_ESCRITORIO, DEFAULT_ATIVOS, VALOR_HORA_CARGO } from "../data/catalogos.js";
import { Badge, Btn, EmptyState, KMHeader, KMFooter, FotoViewer, Modal, confirmar, Assinatura, Grade, UsuarioLogado, CartaoGrafico, LegendaSeries, BarraSegmentada, dicaGrafico } from "../components/ui.jsx";
import { useEscritorio } from "../components/ui.jsx";
import { PreviaRDO, buscarRDOsDoDia, dataBRDeIso, isoDoRDO } from "../components/PreviaRDO.jsx";
import { useTema } from "../lib/useTema.js";
import { SinoAvisos } from "./avisos.jsx";
import {situacaoNotificacoes} from '../lib/avisos.js';
// Nomes das telas iguais aos do menu lateral ("Indicadores", "Alertas", "Avisos"…) e e-mail do desenvolvedor
import { EMAIL_DEV, labelDaTela, telaPermitida, itemDaTela } from "../components/menuGrupos.js";
import { Icone } from "../components/Icones.jsx";
import { BotaoTutorial } from "../components/PlayerTutorial.jsx";
/* Ícone de uma tela: o MESMO do menu lateral (menuGrupos.js), para o celular e o
   escritório falarem a mesma língua. Tela fora do menu leva um nome próprio. */
const ICONE_EXTRA = { minha_conta: "user" };
const iconeDaTela = (nav) => itemDaTela(nav)?.icone || ICONE_EXTRA[nav] || "info";
import { normId, mesmoId } from "../lib/ids.js";
import { diasAte } from "../lib/datas.js";
import { valorDigitado } from "../lib/folha.js";
import { valorDoPedido } from "../lib/custos.js";

/* ── Documentos de saída (PDF/impressão) desta tela: padrão do núcleo (src/lib/pdf.js) ──
   Regras: só dados da EMPRESA CLIENTE (Sistema → Empresa), cores só em hex fixo, classes
   compartilhadas (.sec, .quadro, .kpis, .selo…), cabeçalho/rodapé via gerarHeaderHTML/gerarFooterHTML. */
const escHTML = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// "YYYY-MM-DD" → "DD/MM/YYYY" sem passar por Date (evita o deslocamento de fuso em UTC)
const fmtDiaMesAno = iso => { const [a, m, d] = String(iso || "").slice(0, 10).split("-"); return a && m && d ? `${d}/${m}/${a}` : String(iso || ""); };
// Dia (AAAA-MM-DD, hora local) em que a solicitação de material foi aberta: aceita "DD/MM/AAAA" e "DD/MM/AAAA, HH:MM:SS"
// (pedido.data dos pedidos reais), "AAAA-MM-DD" ou "DD/MM/AAAA" em dataSolicitacao (demonstração) ou o carimbo em
// milissegundos (ts / id numérico). Sem data conhecida devolve "" e o pedido fica fora da contagem por período.
const diaDoPedido = p => {
  const bruta = String(p?.data || p?.dataSolicitacao || "").trim();
  const br = bruta.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const iso = bruta.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const ms = Number(p?.ts ?? p?.id);
  return Number.isFinite(ms) && ms > 1e12 ? dataLocalIso(new Date(ms)) : "";
};
// Empresa cliente do documento: a prop (quando a tela recebe) ou o cadastro salvo em Sistema → Empresa
async function empresaDoDocumento(empresa) {
  if (empresa && typeof empresa === "object" && Object.keys(empresa).length) return empresa;
  try { return (await store.get("empresa")) || {}; } catch { return {}; }
}
const seloHTML = (texto, tom) => `<span class="selo${tom ? " " + tom : ""}">${escHTML(texto || "—")}</span>`;
const TOM_PRESENCA = { Presente: "ok", Meia: "ok", Falta: "erro", Atestado: "alerta" };
const TOM_PEDIDO = { Aprovado: "ok", Negado: "erro", Aguardando: "alerta" };
const TOM_EQUIP = { "Disponível": "ok", "Quebrada": "erro" };

export function TelaHome({ obra, usuario, mensagens, trabalhadores, presencasHoje, avisosNaoLidos = 0, onNav, onLogout }) {
  const presentes = Object.values(presencasHoje).filter(veioTrabalhar).length;
  const faltas    = Object.values(presencasHoje).filter(v => v === "Falta").length;
  const atestados = Object.values(presencasHoje).filter(v => v === "Atestado").length;
  const novasMsgs = (mensagens || []).filter(m => mesmoId(m.para, usuario?.id) && !m.lida).length;
  // Saudação inteligente por horário
  const h = new Date().getHours();
  const saudacao = h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
  const emojiSaudacao = h < 6 ? "🌙" : h < 12 ? "☀️" : h < 18 ? "🌤️" : "🌆";
  const totalPresencas = presentes + faltas + atestados;
  const equipeTotal = (trabalhadores || []).length;
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <div style={{ background: `linear-gradient(180deg,${NAVY} 0%,${NAVY2} 100%)`, padding: "10px 14px 12px", paddingTop: "max(10px, env(safe-area-inset-top, 10px))", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
          <div>
            <div><span style={{ fontWeight: 800, fontSize: 20, color: "#fff", letterSpacing: -1 }}>KM</span><span style={{ fontWeight: 800, fontSize: 20, color: GOLD, letterSpacing: -1 }}>ZERO</span></div>
            <div style={{ fontSize: 8, color: "rgba(255,255,255,0.5)", letterSpacing: 2.5 }}>GESTÃO DE OBRAS</div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <UsuarioLogado compacto />
            <SinoAvisos n={avisosNaoLidos} onClick={() => onNav("avisos")} />
            <button onClick={() => onNav("mensagens")} style={{ position: "relative", background: "rgba(255,255,255,0.12)", border: "none", color: "#fff", borderRadius: 18, width: 36, height: 36, cursor: "pointer", fontSize: 16 }}>
              💬
              {novasMsgs > 0 && <span style={{ position: "absolute", top: -2, right: -2, background: RED, color: "#fff", borderRadius: 10, padding: "1px 5px", fontSize: 9, fontWeight: 800 }}>{novasMsgs}</span>}
            </button>
            <button onClick={onLogout} style={{ background: "rgba(255,255,255,0.12)", border: "none", color: "#fff", borderRadius: 8, padding: "6px 10px", cursor: "pointer", fontSize: 11, fontWeight: 600 }}>Sair</button>
          </div>
        </div>
        <div style={{ fontSize: 10, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Obra: {obra?.nome}</div>
      </div>
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        {usuario?.firebaseUid && situacaoNotificacoes() !== 'ligada' && <section style={{background:T.superficie,border:`1px solid ${T.borda}`,borderRadius:12,padding:14,marginBottom:14}}>
          <div style={{fontWeight:700,color:T.titulo}}>Receba os lembretes da sua obra</div>
          <p style={{fontSize:12,color:T.texto2,lineHeight:1.5}}>Ative as notificações neste aparelho e teste o som para acompanhar os avisos mesmo quando estiver fora desta tela.</p>
          <button type="button" onClick={()=>onNav('avisos')} style={{background:NAVY,color:'#fff',border:0,borderRadius:8,padding:'11px 14px',fontWeight:700,cursor:'pointer'}}>Abrir Avisos e ativar</button>
        </section>}
        <div style={{ marginBottom: 14 }} className="km-card-anim">
          <div style={{ fontSize: 22, fontWeight: 800, color: T.titulo, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
            <span>{emojiSaudacao} {saudacao}, {usuario?.nome?.split(" ")[0] || "Marcos"}!</span>
            <span style={{ display: "inline-flex", margin: "-5px 0" }}><BotaoTutorial claro grande /></span>
          </div>
          <div style={{ fontSize: 13, color: T.texto2 }}>Encarregado • {new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" })}</div>
          {/* Card resumo do dia */}
          {totalPresencas > 0 && (
            <div style={{
              marginTop: 10,
              background: "linear-gradient(135deg, #1b1b1b 0%, #2a2f33 100%)",
              borderRadius: 12,
              padding: "12px 14px",
              color: "#fff",
              boxShadow: "0 4px 14px rgba(15,33,81,0.2)",
            }}>
              <div style={{ fontSize: 11, opacity: 0.7, fontWeight: 600, letterSpacing: 2, marginBottom: 6 }}>📊 RESUMO DO DIA</div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", gap: 14 }}>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 800, color: GREEN }}>{presentes}</div>
                    <div style={{ fontSize: 10, opacity: 0.75 }}>Presentes</div>
                  </div>
                  {faltas > 0 && (
                    <div>
                      <div style={{ fontSize: 18, fontWeight: 800, color: RED }}>{faltas}</div>
                      <div style={{ fontSize: 10, opacity: 0.75 }}>Faltas</div>
                    </div>
                  )}
                  {atestados > 0 && (
                    <div>
                      <div style={{ fontSize: 18, fontWeight: 800, color: ORANGE }}>{atestados}</div>
                      <div style={{ fontSize: 10, opacity: 0.75 }}>Atestados</div>
                    </div>
                  )}
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 11, opacity: 0.7 }}>de {equipeTotal} {equipeTotal === 1 ? "pessoa" : "pessoas"}</div>
                </div>
              </div>
            </div>
          )}
          {totalPresencas === 0 && equipeTotal > 0 && (
            <div onClick={() => onNav("fluxo")} style={{
              marginTop: 10,
              background: "linear-gradient(135deg, #9a5b00 0%, #9a5b00 100%)",
              borderRadius: 12,
              padding: "12px 14px",
              color: "#fff",
              cursor: "pointer",
              boxShadow: "0 4px 14px rgba(245,158,11,0.3)",
            }}>
              <div style={{ fontSize: 14, fontWeight: 800 }}>⏰ Hora de registrar presença!</div>
              <div style={{ fontSize: 11, opacity: 0.95, marginTop: 2 }}>Toque para começar o registro da equipe</div>
            </div>
          )}
        </div>
        {novasMsgs > 0 && (
          <div onClick={() => onNav("mensagens")} style={{ background: `linear-gradient(135deg,#ce2b37,#b3202c)`, color: "#fff", borderRadius: 12, padding: "12px 14px", marginBottom: 14, cursor: "pointer", boxShadow: "0 3px 10px #ce2b3744" }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>💬 Você tem {novasMsgs} mensagem(ns) nova(s)</div>
            <div style={{ fontSize: 11, opacity: 0.85 }}>Toque para ler</div>
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
          {[
            { icon: "✅", label: "Registrar\nPresença", color: GREEN,  nav: "fluxo" },
            { icon: "📦", label: "Solicitar\nMaterial",  color: ORANGE, nav: "material" },
            { icon: "📷", label: "Enviar\nFotos",        color: BLUE,   nav: "fotos_solo" },
            // Botão colorido com texto branco: precisa do hex fixo (T.titulo fica claro no escuro e quebra o `${b.color}44` da sombra)
            { icon: "⚙️", label: "Controle de\nEquip.", color: NAVY,   nav: "equip_solo" },
          ].map(b => (
            <button key={b.nav} onClick={() => onNav(b.nav)} style={{ background: b.color, color: "#fff", border: "none", borderRadius: 14, padding: "18px 8px", cursor: "pointer", textAlign: "center", boxShadow: `0 4px 14px ${b.color}44` }}>
              <div style={{ fontSize: 32 }}>{b.icon}</div>
              <div style={{ fontSize: 13, fontWeight: 700, marginTop: 6, whiteSpace: "pre-line", lineHeight: 1.35 }}>{b.label}</div>
            </button>
          ))}
        </div>
        <button onClick={() => onNav("diario")} style={{ background: "#555b61", color: "#fff", border: "none", borderRadius: 14, padding: "14px", cursor: "pointer", textAlign: "center", boxShadow: "0 4px 14px #555b6144", marginBottom: 10, width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
          <span style={{ fontSize: 24 }}>📓</span>
          <span style={{ fontSize: 14, fontWeight: 700 }}>Diário de Obra (com Voz 🎤)</span>
        </button>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
          <button onClick={() => onNav("produtividade")} style={{ background: GREEN, color: "#fff", border: "none", borderRadius: 14, padding: "14px 8px", cursor: "pointer", textAlign: "center", boxShadow: "0 4px 14px #00924644" }}>
            <div style={{ fontSize: 28 }}>📐</div>
            <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4 }}>Produtividade</div>
          </button>
          <button onClick={() => onNav("recebimento")} style={{ background: "#007a3a", color: "#fff", border: "none", borderRadius: 14, padding: "14px 8px", cursor: "pointer", textAlign: "center", boxShadow: "0 4px 14px #007a3a44" }}>
            <div style={{ fontSize: 28 }}>📥</div>
            <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4 }}>Recebimento</div>
          </button>
          <button onClick={() => onNav("solicitar_mov")} style={{ background: "#555b61", color: "#fff", border: "none", borderRadius: 14, padding: "14px 8px", cursor: "pointer", textAlign: "center", boxShadow: "0 4px 14px #555b6144" }}>
            <div style={{ fontSize: 28 }}>🔄</div>
            <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4 }}>Mov. Pessoal</div>
          </button>
          <button onClick={() => onNav("mov_equip")} style={{ background: "#006b33", color: "#fff", border: "none", borderRadius: 14, padding: "14px 8px", cursor: "pointer", textAlign: "center", boxShadow: "0 4px 14px #006b3344" }}>
            <div style={{ fontSize: 28 }}>🔧</div>
            <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4 }}>Mov. Equipamentos</div>
          </button>
        </div>
        <button type="button" onClick={() => onNav("tutoriais")} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", minHeight: 46, marginBottom: 16, background: T.superficie, color: T.titulo, border: `1px solid ${T.borda}`, borderRadius: 14, fontSize: 13.5, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>
          <Icone nome="circle-play" tamanho={18} /> Aprender em vídeo
        </button>
        <div style={{ background: T.superficie, borderRadius: 14, padding: "12px 14px", marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontWeight: 700, color: T.titulo, marginBottom: 10, fontSize: 14, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Resumo de Hoje</span>
            <span style={{ fontSize: 9, color: T.texto2, fontStyle: "italic" }}>👆 toque pra ver detalhes</span>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {[{ v: presentes, l: "Presentes", c: GREEN, dest: "fluxo" }, { v: faltas, l: "Faltas", c: RED, dest: "fluxo" }, { v: atestados, l: "Atestados", c: ORANGE, dest: "fluxo" }].map(s => (
              <div key={s.l} onClick={() => onNav(s.dest)} style={{ flex: 1, textAlign: "center", background: T.superficie2, borderRadius: 10, padding: "8px 4px", cursor: "pointer", border: `1px solid ${s.c}33` }}>
                <div style={{ fontSize: 20, fontWeight: 800, color: s.c }}>{s.v}</div>
                <div style={{ fontSize: 10, color: T.texto2 }}>{s.l}</div>
              </div>
            ))}
          </div>
        </div>
        {/* A tela Equipe (cadastro, salários) é do escritório; no campo a equipe da obra se vê na Presença */}
        <div onClick={() => onNav("fluxo")} style={{ background: T.superficie, borderRadius: 14, padding: "12px 14px", boxShadow: T.sombra, cursor: "pointer" }}>
          <div style={{ fontWeight: 700, color: T.titulo, marginBottom: 10, fontSize: 14, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Equipe da Obra ({trabalhadores.length})</span>
            <span style={{ color: T.desabilitado, fontSize: 16 }}>›</span>
          </div>
          {trabalhadores.slice(0, 3).map(t => (
            <div key={t.id} style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
              <div style={{ width: 28, height: 28, borderRadius: 14, background: NAVY, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, marginRight: 8 }}>👷</div>
              <div style={{ flex: 1, fontSize: 13, color: T.titulo, fontWeight: 600 }}>{t.nome}</div>
              <div style={{ fontSize: 11, color: T.texto2 }}>{t.cargo}</div>
            </div>
          ))}
          {trabalhadores.length > 3 && <div style={{ fontSize: 12, color: T.acento, marginTop: 4 }}>+{trabalhadores.length - 3} trabalhadores — toque pra ver todos</div>}
        </div>
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   FLUXO DIÁRIO
════════════════════════════════════ */

/* Momento (ms) de um lançamento: usa ts/id (gravados com Date.now()) e, se não houver, a data dd/mm/aaaa */
function tsLancamento(r) {
  const n = Number(r?.ts) || Number(r?.id);
  if (n && n > 1e11) return n;
  try {
    const [d, m, a] = String(r?.data || "").split("/");
    const t = new Date(parseInt(a), parseInt(m) - 1, parseInt(d)).getTime();
    return isNaN(t) ? 0 : t;
  } catch { return 0; }
}
const maisRecentes = (lista, n) => [...(lista || [])].sort((a, b) => tsLancamento(b) - tsLancamento(a)).slice(0, n);

export function TelaPainelGestor({ obras, trabalhadores, pedidos, equips, historico, mensagens, movimentacoes, manutencoes, cronogramas, movEquip, ativos, abastecimentos, empresa, usuario, rdosEmitidos = [], fotosObras = [], diario, avisosNaoLidos = 0, onNav, onLogout, onAprovar, onNegar }) {
  const escritorio = !!useEscritorio(); // modo escritório (gestor em tela larga): versão de escritório; no app de campo continua igual
  const { paleta } = useTema(); // hex do tema atual para o Recharts (var() não funciona em atributo SVG)
  const pendentes = pedidos.filter(p => p.status === "Aguardando").length;
  const movPendentes = (movimentacoes || []).filter(m => m.status === "Aguardando").length;
  const movEquipPendentes = (movEquip || []).filter(m => m.status === "Aguardando").length;
  const [filtroStatus, setFiltroStatus] = useState("todos");
  const pedidosFiltrados = filtroStatus === "todos" ? pedidos : pedidos.filter(p => p.status === filtroStatus);
  const totalAlertas = gerarAlertas({ obras, trabalhadores, equips, pedidos, historico, manutencoes, cronogramas, movEquip, ativos, abastecimentos }).length;
  const novasMsgs = mensagens?.filter(m => !m.lida && mesmoId(m.para, usuario?.id)).length || 0;
  // Áreas liberadas (usuario.acessos, menuGrupos.js): atalho para tela fora delas não aparece;
  // cartão informativo fica, sem o clique. A guarda de KMZeroApp.jsx segura o que escapar.
  const pode = nav => telaPermitida(usuario, nav);

  // Modal de aprovação com forma pagamento + prazo
  const [pedidoAprovando, setPedidoAprovando] = useState(null);
  const [formaPag, setFormaPag] = useState("");
  const [prazo, setPrazo] = useState("");
  const [valorPedido, setValorPedido] = useState("");

  // Busca de RDO por dia (Painel do escritório): dia "AAAA-MM-DD", obra ("" = todas) e o RDO aberto na prévia
  const [buscaDiaRdo, setBuscaDiaRdo] = useState("");
  const [buscaObraRdo, setBuscaObraRdo] = useState("");
  const [rdoPrevia, setRdoPrevia] = useState(null);

  const abrirAprovacao = (p) => {
    setPedidoAprovando(p);
    setFormaPag(p.formaPagamento || "");
    setPrazo(p.prazoEntrega || "");
    setValorPedido(valorDoPedido(p)?.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) || "");
  };

  const confirmarAprovacao = () => {
    if (!pedidoAprovando) return;
    const v = valorDigitado(valorPedido);
    if (v === null) { alert("⚠️ Valor não reconhecido. Digite só o número, por exemplo 1.250,50."); return; }
    const obraDoPedido = obras.find(o => mesmoId(o.id, pedidoAprovando.obraId));
    const pedidoCompleto = { ...pedidoAprovando, formaPagamento: formaPag, prazoEntrega: prazo, status: "Aprovado" };
    onAprovar(pedidoAprovando.id, { formaPagamento: formaPag, prazoEntrega: prazo, ...(v ? { valor: v } : {}) });
    // Gera PDF DIRETO (sem confirm — o usuário pode fechar se não quiser)
    setTimeout(() => {
      try {
        gerarSolicitacaoPedidoPDF(pedidoCompleto, obraDoPedido, empresa);
      } catch (e) {
        console.error("Erro ao gerar PDF:", e);
        alert("✅ Pedido aprovado!\n\n⚠️ Não foi possível gerar o PDF agora. Tente abrir o pedido novamente para baixar.");
      }
    }, 200);
    setPedidoAprovando(null);
    setFormaPag("");
    setPrazo("");
  };

  // Categorias do menu (celular) — ordenadas por uso/importância.
  // Os nomes vêm de menuGrupos.js (os mesmos do menu lateral); os tiles estreitos do celular
  // mantêm um rótulo curto quando o nome do menu não cabe ("Custos/Obra", "Aniv. / EPI").
  const L = (nav, curto) => curto || labelDaTela(nav, nav);
  const categorias = [
    {
      titulo: "Operação diária",
      desc: "Relatórios, presenças e custos",
      itens: [
        { l: "RDO ABNT",       nav: "rdo",        destaque: true },
        { l: L("pedidos"),     nav: "pedidos",    badge: pendentes },
        { l: "Custos/Obra",    nav: "custos" },
        { l: L("pagamentos"),  nav: "pagamentos" },
        { l: "Desp. avulsas",  nav: "despesas" },
        { l: "Galeria fotos",  nav: "galeria" },
        { l: L("dashboard"),   nav: "dashboard" },
        { l: L("calendario"),  nav: "calendario" },
        { l: "Mapa das obras", nav: "mapa" },
        { l: L("alertas"),     nav: "alertas",    badge: totalAlertas },
      ],
    },
    {
      titulo: "Equipe e pagamento",
      desc: "Pessoas, folha e documentos",
      itens: [
        { l: L("folha_quinzenal"), nav: "folha_quinzenal" },
        { l: "Histórico de folhas", nav: "hist_folha" },
        { l: L("adiantamentos"),   nav: "adiantamentos" },
        { l: L("aprovar_mov"),     nav: "aprovar_mov", badge: movPendentes },
        { l: L("equipe"),          nav: "equipe" },
        { l: "Fichas",             nav: "ficha" },
        { l: L("contatos"),        nav: "contatos" },
        { l: L("exames"),          nav: "exames" },
        { l: "Aniv. / EPI",        nav: "rh" },
        { l: L("ferias"),          nav: "ferias" },
      ],
    },
    {
      titulo: "Obras e recursos",
      desc: "Obras, máquinas e materiais",
      itens: [
        { l: L("obras"),          nav: "obras" },
        { l: L("cronograma"),     nav: "cronograma" },
        { l: L("cronograma_pro"), nav: "cronograma_pro" },
        { l: L("mov_equip"),      nav: "mov_equip", badge: movEquipPendentes },
        { l: "Ativos / frota",    nav: "ativos" },
        { l: L("frota"),          nav: "frota" },
        { l: L("manutencao"),     nav: "manutencao" },
        { l: "Equipamentos",      nav: "equip_gestao" },
        { l: L("ferramentas"),    nav: "ferramentas" },
        { l: L("fornecedores"),   nav: "fornecedores" },
        { l: L("clientes"),       nav: "clientes" },
        { l: L("recebimento"),    nav: "recebimento" },
      ],
    },
    {
      titulo: "Análise e comunicação",
      desc: "Relatórios e mensagens",
      itens: [
        { l: L("assistente"),    nav: "assistente" },
        { l: L("produtividade"), nav: "produtividade" },
        { l: L("consolidado"),   nav: "consolidado" },
        { l: "Diário de obra",   nav: "diario" },
        { l: L("avisos"),        nav: "avisos",    badge: avisosNaoLidos },
        { l: L("mensagens"),     nav: "mensagens", badge: novasMsgs },
      ],
    },
    {
      titulo: "Sistema",
      desc: "Configurações e segurança",
      itens: [
        { l: "Minha conta",    nav: "minha_conta" },
        { l: L("tutoriais"),   nav: "tutoriais" },
        { l: "Ajuda e suporte", nav: "ajuda" },
        { l: L("links"),       nav: "links" },
        { l: L("acessos"),     nav: "acessos" },
        { l: L("empresa"),     nav: "empresa" },
        { l: L("backup"),      nav: "backup" },
        // Só o desenvolvedor (Kleber) vê os itens abaixo
        ...(usuario?.email === EMAIL_DEV ? [
          { l: L("diagnostico"),     nav: "diagnostico" },
          { l: L("gerar_simulacao"), nav: "gerar_simulacao" },
          { l: L("zerar_tudo"),      nav: "zerar_tudo", perigo: true },
        ] : []),
      ],
    },
  ].map(cat => ({ ...cat, itens: cat.itens.filter(i => pode(i.nav)) })).filter(cat => cat.itens.length > 0);

  // Pendências: soma de alertas do sistema + movimentações + pedidos + mensagens (o indicador que soma tudo).
  // "Alertas" = o que o sistema detecta; "Avisos" = notificações/recados — nomes distintos, conceitos distintos.
  const totalPendencias = totalAlertas + movPendentes + pendentes + novasMsgs;

  // MODAL APROVAÇÃO COM PAGAMENTO E PRAZO — o mesmo nas duas versões (celular e escritório)
  const modalAprovacao = (
    <Modal show={!!pedidoAprovando} title="Aprovar Pedido" onClose={() => setPedidoAprovando(null)}>
      {pedidoAprovando && (() => {
        const itens = pedidoAprovando.itens || [{ material: pedidoAprovando.material, qtd: pedidoAprovando.qtd }];
        const obraDoPedido = obras.find(o => mesmoId(o.id, pedidoAprovando.obraId));
        return (
          <>
            <div style={{ background: T.sucessoFundo, borderRadius: 10, padding: "10px 12px", marginBottom: 12, borderLeft: `3px solid ${GREEN}` }}>
              <div style={{ fontSize: 11, color: T.sucessoTexto, fontWeight: 700, marginBottom: 4 }}>📋 Pedido</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: T.titulo }}>{pedidoAprovando.obra}</div>
              <div style={{ fontSize: 10, color: T.texto2, marginBottom: 6 }}>👷 {pedidoAprovando.enc} • {pedidoAprovando.data}</div>
              {itens.map((it, i) => (
                <div key={i} style={{ fontSize: 11, color: T.texto, paddingLeft: 8 }}>{i + 1}) <b>{it.material}</b> — <span style={{ color: GREEN, fontWeight: 700 }}>{it.qtd}</span></div>
              ))}
            </div>

            <div style={{ background: T.avisoFundo, borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 11, color: T.avisoTexto }}>
              💡 Preencha forma de pagamento e prazo para o fornecedor. Após aprovar, o app pergunta se você quer gerar a <b>Solicitação de Pedido de Compra</b> em PDF para enviar.
            </div>

            <label style={labelS}>Forma de pagamento</label>
            <select value={formaPag} onChange={e => setFormaPag(e.target.value)} style={selS}>
              <option value="">— Selecione —</option>
              <option>À vista</option>
              <option>Boleto 7 dias</option>
              <option>Boleto 15 dias</option>
              <option>Boleto 30 dias</option>
              <option>30/60 dias</option>
              <option>30/60/90 dias</option>
              <option>Faturado mensal</option>
              <option>PIX antecipado</option>
              <option>A combinar</option>
            </select>

            <label style={labelS}>Prazo de entrega</label>
            <input value={prazo} onChange={e => setPrazo(e.target.value)} placeholder="Ex: até 02/05/2026 ou 3 dias úteis" style={inputS} />

            <CampoValorPedido valor={valorPedido} onChange={setValorPedido} />

            {!obraDoPedido?.endereco && (
              <div style={{ background: T.erroFundo, borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 11, color: RED }}>
                ⚠️ Atenção: a obra <b>{pedidoAprovando.obra}</b> ainda não tem endereço completo cadastrado. Edite a obra para incluir endereço de entrega.
              </div>
            )}

            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => setPedidoAprovando(null)} style={{ flex: 1, padding: 12, borderRadius: 10, border: "none", background: T.superficie2, color: T.titulo, fontWeight: 800, cursor: "pointer", fontSize: 13 }}>Cancelar</button>
              <button onClick={confirmarAprovacao} style={{ flex: 2, padding: 12, borderRadius: 10, border: "none", background: GREEN, color: "#fff", fontWeight: 800, cursor: "pointer", fontSize: 13 }}>✓ Aprovar Pedido</button>
            </div>
          </>
        );
      })()}
    </Modal>
  );

  /* ══════════ VERSÃO DE ESCRITÓRIO (largura >= 1024) ══════════
     Mesmos cálculos de cima; sem a lista de categorias (o menu lateral já faz isso). */
  /* ── Leituras do Painel ─────────────────────────────────────────────────
     Três perguntas diferentes, uma por cartão: quanta gente esteve na obra, com
     que disciplina o diário foi fechado e onde parou o material. São as MESMAS
     nas duas versões — escritório em três colunas, celular empilhado. Série única
     é tinta neutra (o título já diz o que é); cor só na situação do pedido, que
     é estado: âmbar aguardando, verde aprovado, vermelho negado. */
  const serPresenca = ultimosDias(14).map(iso => ({
    dia: `${iso.slice(8, 10)}/${iso.slice(5, 7)}`,
    presentes: Object.values((historico || {})[iso] || {}).filter(veioTrabalhar).length,
  }));
  const temPresenca = serPresenca.some(d => d.presentes > 0);
  // RDOs por semana: oito janelas de 7 dias terminando hoje, da mais antiga para a atual
  const serRdo = (() => {
    const base = new Date(); base.setHours(0, 0, 0, 0);
    const semanas = [];
    for (let i = 7; i >= 0; i--) {
      const fim = new Date(base); fim.setDate(fim.getDate() - i * 7);
      const ini = new Date(fim); ini.setDate(ini.getDate() - 6);
      semanas.push({ ini: dataLocalIso(ini), fim: dataLocalIso(fim), dia: `${String(ini.getDate()).padStart(2, "0")}/${String(ini.getMonth() + 1).padStart(2, "0")}`, rdos: 0 });
    }
    (rdosEmitidos || []).forEach(r => {
      const iso = isoDoRDO(r);
      if (!iso) return;
      const s = semanas.find(w => iso >= w.ini && iso <= w.fim);
      if (s) s.rdos += 1;
    });
    return semanas;
  })();
  const temRdo = serRdo.some(s => s.rdos > 0);
  const contagemPedidos = {};
  (pedidos || []).forEach(p => { const s = p.status || "Sem situação"; contagemPedidos[s] = (contagemPedidos[s] || 0) + 1; });
  const partesPedidos = [
    { name: "Aguardando", value: contagemPedidos["Aguardando"] || 0, color: paleta.serie.atencao },
    { name: "Aprovado",   value: contagemPedidos["Aprovado"]   || 0, color: paleta.serie.bom },
    { name: "Recebido",   value: contagemPedidos["Recebido"]   || 0, color: paleta.serie.neutra },
    { name: "Negado",     value: contagemPedidos["Negado"]     || 0, color: paleta.serie.critico },
  ].filter(x => x.value > 0);
  const cartoesGrafico = [pode("calendario"), pode("rdo"), pode("pedidos")].filter(Boolean).length;
  const vazioGrafico = (txt) => <div style={{ color: T.texto3, fontSize: 12, padding: "18px 0" }}>{txt}</div>;
  const leituras = (colunas) => cartoesGrafico === 0 ? null : (
    <div style={{ display: "grid", gridTemplateColumns: colunas, gap: 12, marginBottom: 16 }}>
      {pode("calendario") && (
        <CartaoGrafico titulo="Presenças por dia" sub="últimos 14 dias" style={{ marginBottom: 0 }}>
          {!temPresenca ? vazioGrafico("Nenhuma chamada registrada nos últimos 14 dias.") : (
            <ResponsiveContainer width="100%" height={168}>
              <LineChart data={serPresenca} margin={{ top: 4, right: 10, left: -4, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={paleta.grade} />
                <XAxis dataKey="dia" tick={{ fontSize: 10, fill: paleta.texto2 }} tickLine={false} axisLine={{ stroke: paleta.grade }} interval={2} />
                <YAxis tick={{ fontSize: 10, fill: paleta.texto2 }} tickLine={false} axisLine={false} width={30} allowDecimals={false} />
                <Tooltip {...dicaGrafico(paleta)} formatter={v => [v, "Presentes"]} />
                <Line type="monotone" dataKey="presentes" stroke={paleta.serie.tinta} strokeWidth={2}
                  dot={{ r: 3, fill: paleta.superficie, stroke: paleta.serie.tinta, strokeWidth: 2 }}
                  activeDot={{ r: 5, fill: paleta.serie.tinta, stroke: paleta.superficie, strokeWidth: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </CartaoGrafico>
      )}
      {pode("rdo") && (
        <CartaoGrafico titulo="RDOs emitidos" sub="por semana, 8 semanas" style={{ marginBottom: 0 }}>
          {!temRdo ? vazioGrafico("Nenhum RDO emitido nas últimas 8 semanas.") : (
            <ResponsiveContainer width="100%" height={168}>
              <BarChart data={serRdo} margin={{ top: 4, right: 10, left: -4, bottom: 0 }} barCategoryGap="28%">
                <CartesianGrid vertical={false} stroke={paleta.grade} />
                <XAxis dataKey="dia" tick={{ fontSize: 10, fill: paleta.texto2 }} tickLine={false} axisLine={{ stroke: paleta.grade }} />
                <YAxis tick={{ fontSize: 10, fill: paleta.texto2 }} tickLine={false} axisLine={false} width={30} allowDecimals={false} />
                <Tooltip {...dicaGrafico(paleta)} formatter={v => [v, "RDOs"]} labelFormatter={d => `Semana de ${d}`} />
                <Bar dataKey="rdos" fill={paleta.serie.tinta} radius={[4, 4, 0, 0]} maxBarSize={30} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CartaoGrafico>
      )}
      {pode("pedidos") && (
        <CartaoGrafico titulo="Pedidos de material" sub="por situação" style={{ marginBottom: 0 }}>
          {partesPedidos.length === 0 ? vazioGrafico("Nenhum pedido registrado ainda.") : <BarraSegmentada partes={partesPedidos} />}
        </CartaoGrafico>
      )}
    </div>
  );

  if (escritorio) {
    const hoje = hojeStr();
    const presHoje = (historico || {})[hoje] || {};
    const presentesHoje = Object.values(presHoje).filter(veioTrabalhar).length;
    const obrasAtivas = obras.filter(o => o.status === "Ativa");
    const pedidosAguardando = pedidos.filter(p => p.status === "Aguardando");
    // RDOs separados por obra (a numeração é de cada obra): obra com o RDO mais recente primeiro,
    // até 6 obras e os 3 últimos RDOs de cada uma, do número maior para o menor
    const rdosPorObra = (() => {
      const grupos = new Map();
      // obra escolhida na busca: só os RDOs dela (antes de cortar em 6 obras)
      maisRecentes(buscaObraRdo ? (rdosEmitidos || []).filter(r => mesmoId(r.obraId, buscaObraRdo)) : rdosEmitidos, Infinity).forEach(r => {
        const k = String(r.obraId ?? "");
        if (!grupos.has(k)) grupos.set(k, []);
        grupos.get(k).push(r);
      });
      return [...grupos.entries()].slice(0, 6).map(([obraId, lista]) => ({
        obraId,
        lista: [...lista].sort((a, b) => (Number(b.numero) || 0) - (Number(a.numero) || 0) || tsLancamento(b) - tsLancamento(a)).slice(0, 3),
      }));
    })();
    // Busca por dia: RDOs daquele dia (todas as obras ou a escolhida)
    const rdosBuscados = buscarRDOsDoDia(rdosEmitidos, buscaDiaRdo, buscaObraRdo);
    const fotosRecentes = maisRecentes(fotosObras, 8);
    const limite7d = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const nomeObra = (obraId, alternativa) => obras.find(o => mesmoId(o.id, obraId))?.nome || alternativa || "Obra";
    const nomeEmpresa = empresa?.nomeFantasia || empresa?.razaoSocial || "";
    const dataExtenso = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });
    const cartaoS = { background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: 16, boxShadow: T.sombra };
    const tituloSecaoS = { fontSize: 11, color: T.texto3, textTransform: "uppercase", letterSpacing: "0.12em", fontWeight: 700, marginBottom: 12 };
    const btnPeqS = (cor) => ({ background: cor, color: "#fff", border: "1px solid transparent", borderRadius: 8, padding: "8px 12px", fontWeight: 700, cursor: "pointer", fontSize: 11, whiteSpace: "nowrap", fontFamily: "inherit" });
    /* Secundário e destrutivo ficam em contorno: só a ação principal leva bloco
       de cor. Com dois blocos sólidos lado a lado, nenhum é o principal. */
    const btnPeqVazadoS = (cor) => ({ background: "transparent", color: cor, border: `1px solid ${cor}`, borderRadius: 8, padding: "8px 12px", fontWeight: 700, cursor: "pointer", fontSize: 11, whiteSpace: "nowrap", fontFamily: "inherit" });
    const btnPeqQuietoS = { background: "transparent", color: T.texto2, border: `1px solid ${T.borda2}`, borderRadius: 8, padding: "6px 12px", fontWeight: 600, cursor: "pointer", fontSize: 11, whiteSpace: "nowrap", fontFamily: "inherit" };
    const textoVazio = "Nada ainda: os lançamentos da equipe aparecem aqui.";
    /* Indicadores: o número é SEMPRE tinta. Cor só entra quando há algo a fazer
       (pedido parado, pendência aberta), e aí como fio na borda + ponto, nunca
       pintando o número — senão cinco números coloridos competem entre si e
       nenhum chama atenção. */
    const indicadores = [
      { v: obrasAtivas.length,   l: "Obras ativas",       nav: "obras" },
      { v: trabalhadores.length, l: "Trabalhadores",      nav: "equipe" },
      { v: presentesHoje,        l: "Presentes hoje",     nav: "calendario" },
      { v: pendentes,            l: "Pedidos aguardando", nav: "pedidos",  estado: pendentes > 0 ? "atencao" : null },
      { v: totalPendencias,      l: "Pendências",         nav: "alertas",  estado: totalPendencias > 0 ? "critico" : null },
    ].filter(i => pode(i.nav));
    const corEstado = { atencao: ORANGE, critico: RED };

    const outrasPendencias = [
      { l: "Movimentações de pessoal",      v: movPendentes,      nav: "aprovar_mov" },
      { l: "Movimentações de equipamentos", v: movEquipPendentes, nav: "mov_equip" },
      { l: "Avisos novos",                  v: avisosNaoLidos,    nav: "avisos" },
      { l: "Mensagens novas",               v: novasMsgs,         nav: "mensagens" },
      { l: "Alertas",                       v: totalAlertas,      nav: "alertas" },
    ].filter(i => pode(i.nav));
    // Cartões informativos (obras, RDOs, fotos): continuam no Painel; só levam à tela se ela for da pessoa
    const clique = nav => (pode(nav) ? { onClick: () => onNav(nav), cursor: "pointer" } : { onClick: undefined, cursor: "default" });

    return (
      <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
        {/* Sem cabeçalho no escritório: o menu lateral já tem Sair e o badge de Avisos (KMHeader sem título vira null) */}
        <KMHeader />
        <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 24 }}>
          <div style={{ maxWidth: 1400, margin: "0 auto" }}>

            {/* (1) Cabeçalho da página + indicadores */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 20 }}>
              <div>
                <div style={{ fontFamily: DISPLAY_FONT, fontSize: 28, fontWeight: 800, letterSpacing: "-0.02em", color: T.titulo, lineHeight: 1.1, display: "flex", alignItems: "center", gap: 8 }}>Painel<BotaoTutorial claro /></div>
                <div style={{ fontSize: 14, fontWeight: 700, color: T.texto, marginTop: 4 }}>{[nomeEmpresa, usuario?.nome || "Gestor"].filter(Boolean).join(" · ")}</div>
                <div style={{ fontSize: 12, color: T.texto2, marginTop: 2 }}>{dataExtenso}</div>
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {indicadores.map(i => (
                  <button key={i.l} type="button" onClick={() => onNav(i.nav)} className="km-indicador"
                    style={{ position: "relative", textAlign: "left", font: "inherit", background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 12, padding: "12px 16px 12px 15px", minWidth: 124, cursor: "pointer", boxShadow: T.sombra, overflow: "hidden" }}>
                    {i.estado && <span aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 3, background: corEstado[i.estado] }} />}
                    <span style={{ display: "block", fontFamily: DISPLAY_FONT, fontSize: 26, fontWeight: 800, letterSpacing: "-0.02em", color: T.titulo, lineHeight: 1.05, fontVariantNumeric: "tabular-nums" }}>{i.v}</span>
                    <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: T.texto2, fontWeight: 600, marginTop: 4 }}>
                      {i.estado && <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: corEstado[i.estado], flexShrink: 0 }} />}
                      {i.l}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {leituras(`repeat(${cartoesGrafico}, minmax(0, 1fr))`)}

            {/* (3) Obras (esquerda) + Pendências (direita) */}
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 16, marginBottom: 20, alignItems: "start" }}>
              <div>
                <div style={tituloSecaoS}>Obras</div>
                {obrasAtivas.length === 0 ? (
                  <div style={{ ...cartaoS, color: T.texto2, fontSize: 13 }}>Nenhuma obra ativa. Cadastre em Obras.</div>
                ) : (
                  <Grade min={300} gap={12}>
                    {obrasAtivas.map(o => {
                      const trabObra = trabalhadores.filter(t => mesmoId(t.obraId, o.id));
                      const presentesObra = trabObra.filter(t => veioTrabalhar(presHoje[t.id])).length;
                      const ultimoRdo = maisRecentes((rdosEmitidos || []).filter(r => mesmoId(r.obraId, o.id)), 1)[0];
                      const fotos7d = (fotosObras || []).filter(f => mesmoId(f.obraId, o.id) && tsLancamento(f) >= limite7d).length;
                      const local = [o.cliente, o.endereco || o.local].filter(Boolean).join(" · ");
                      return (
                        <div key={o.id} onClick={clique("obras").onClick} style={{ ...cartaoS, cursor: clique("obras").cursor, border: `1px solid ${T.borda}` }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                            <div style={{ fontWeight: 800, color: T.titulo, fontSize: 14, lineHeight: 1.3 }}>{o.nome}</div>
                            <Badge label={o.status} color={GREEN} small />
                          </div>
                          {local && <div style={{ fontSize: 11, color: T.texto2, marginTop: 4 }}>{local}</div>}
                          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 12 }}>
                            <div style={{ background: T.superficie2, borderRadius: 8, padding: "8px 10px" }}>
                              <div style={{ fontFamily: DISPLAY_FONT, fontSize: 19, fontWeight: 700, color: T.titulo, fontVariantNumeric: "tabular-nums" }}>{presentesObra}<span style={{ fontSize: 12, color: T.texto3, fontWeight: 600 }}> / {trabObra.length}</span></div>
                              <div style={{ fontSize: 10, color: T.texto2 }}>Presentes hoje</div>
                            </div>
                            <div style={{ background: T.superficie2, borderRadius: 8, padding: "8px 10px" }}>
                              <div style={{ fontFamily: DISPLAY_FONT, fontSize: 19, fontWeight: 700, color: T.titulo, fontVariantNumeric: "tabular-nums" }}>{fotos7d}</div>
                              <div style={{ fontSize: 10, color: T.texto2 }}>Fotos (7 dias)</div>
                            </div>
                          </div>
                          <div style={{ fontSize: 11, color: T.texto2, marginTop: 10 }}>
                            {ultimoRdo
                              ? <>Último RDO: <b style={{ color: T.titulo }}>nº {ultimoRdo.numero ?? "—"}</b> em {ultimoRdo.data || "—"}</>
                              : <span style={{ color: T.texto3 }}>Nenhum RDO emitido ainda</span>}
                          </div>
                        </div>
                      );
                    })}
                  </Grade>
                )}
              </div>

              <div>
                <div style={tituloSecaoS}>Pendências</div>
                <div style={cartaoS}>
                  {/* Aprovar/negar pedido é de quem tem a área Suprimentos */}
                  {pode("pedidos") && <>
                  <div style={{ fontFamily: DISPLAY_FONT, fontSize: 15, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
                    Pedidos aguardando
                    {pendentes > 0 && <span style={{ background: T.avisoFundo, border: `1px solid ${T.avisoBorda}`, color: T.avisoTexto, borderRadius: 10, padding: "1px 8px", fontSize: 11, fontWeight: 700 }}>{pendentes}</span>}
                  </div>
                  {pendentes === 0 && <div style={{ fontSize: 12, color: T.texto3 }}>Nenhum pedido aguardando.</div>}
                  {pedidosAguardando.slice(0, 5).map(p => {
                    const itens = p.itens || [{ material: p.material, qtd: p.qtd }];
                    const resumo = itens.slice(0, 2).map(it => `${it.material} (${it.qtd})`).join(", ") + (itens.length > 2 ? ` +${itens.length - 2}` : "");
                    return (
                      <div key={p.id} style={{ borderLeft: `3px solid ${ORANGE}`, border: `1px solid ${T.borda}`, borderLeftWidth: 3, borderLeftColor: ORANGE, background: T.superficie, borderRadius: 8, padding: "10px 12px", marginBottom: 8 }}>
                        <div style={{ fontWeight: 700, color: T.titulo, fontSize: 12 }}>{p.obra}</div>
                        <div style={{ fontSize: 11, color: T.texto3, marginTop: 2 }}>{[p.enc, p.data].filter(Boolean).join(" · ")}</div>
                        <div style={{ fontSize: 11, color: T.texto, marginTop: 3 }}>{resumo}</div>
                        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                          <button onClick={() => abrirAprovacao(p)} style={{ ...btnPeqS(ACAO), flex: 2 }}>Aprovar</button>
                          <button onClick={() => onNegar(p.id)} style={{ ...btnPeqVazadoS(T.erroTexto), flex: 1 }}>Negar</button>
                        </div>
                      </div>
                    );
                  })}
                  {pendentes > 5 && (
                    <button onClick={() => onNav("pedidos")} style={{ width: "100%", padding: 8, borderRadius: 8, border: `1.5px solid ${T.contorno}`, background: T.superficie, color: T.contorno, fontWeight: 700, cursor: "pointer", fontSize: 11 }}>
                      Ver todos os {pendentes} pedidos →
                    </button>
                  )}
                  </>}
                  <div style={pode("pedidos") ? { borderTop: `1px solid ${T.borda}`, marginTop: 12, paddingTop: 10 } : undefined}>
                    {outrasPendencias.map(i => (
                      <div key={i.nav} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0" }}>
                        <span style={{ flex: 1, fontSize: 12, color: T.texto }}>{i.l}</span>
                        {i.v > 0 && <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: ORANGE, flexShrink: 0 }} />}
                        <span style={{ fontSize: 14, fontWeight: 700, color: i.v > 0 ? T.titulo : T.texto3, minWidth: 22, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{i.v}</span>
                        <button onClick={() => onNav(i.nav)} style={btnPeqQuietoS}>Ver</button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* (4) Atividade recente */}
            <div style={tituloSecaoS}>Atividade recente</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              <div style={cartaoS}>
                <div style={{ fontFamily: DISPLAY_FONT, fontSize: 15, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, marginBottom: 12 }}>Últimos RDOs</div>
                {/* Busca do RDO de um dia (todas as obras ou uma): tocar no RDO abre a prévia, sem sair do Painel */}
                <div data-busca-rdo="1" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end", marginBottom: 8 }}>
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: T.texto2, fontWeight: 700, flex: "1 1 150px", minWidth: 0 }}>
                    Buscar RDO do dia
                    <input type="date" value={buscaDiaRdo} max={hoje} onChange={e => setBuscaDiaRdo(e.target.value)} style={{ ...dateS, marginBottom: 0, minHeight: 38, padding: "8px 10px", fontSize: 13 }} />
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: T.texto2, fontWeight: 700, flex: "1 1 150px", minWidth: 0 }}>
                    Obra
                    <select value={buscaObraRdo} onChange={e => setBuscaObraRdo(e.target.value)} style={{ ...selS, marginBottom: 0, minHeight: 38, padding: "8px 34px 8px 10px", fontSize: 13 }}>
                      <option value="">Todas as obras</option>
                      {obras.map(o => <option key={o.id} value={String(o.id)}>{o.nome}</option>)}
                    </select>
                  </label>
                  {(buscaDiaRdo || buscaObraRdo) && (
                    <button type="button" onClick={() => { setBuscaDiaRdo(""); setBuscaObraRdo(""); }} style={{ background: T.superficie2, color: T.titulo, border: `1px solid ${T.borda}`, borderRadius: 8, padding: "0 12px", minHeight: 38, fontWeight: 700, fontSize: 12, cursor: "pointer" }}>Limpar</button>
                  )}
                </div>
                {buscaDiaRdo ? (
                  <div data-resultado-busca-rdo="1">
                    <div style={{ fontSize: 11, color: T.texto2, fontWeight: 700, margin: "4px 0 6px" }}>
                      {rdosBuscados.length === 0
                        ? `Nenhum RDO em ${dataBRDeIso(buscaDiaRdo)}${buscaObraRdo ? " nesta obra" : ""}.`
                        : `${rdosBuscados.length} RDO${rdosBuscados.length > 1 ? "s" : ""} em ${dataBRDeIso(buscaDiaRdo)} · toque para ver a prévia`}
                    </div>
                    {rdosBuscados.map(r => (
                      <button key={r.id} type="button" onClick={() => setRdoPrevia(r)} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", background: T.superficie2, border: "none", borderRadius: 8, padding: "8px 10px", marginBottom: 6, cursor: "pointer" }}>
                        <span style={{ background: T.superficie, border: `1px solid ${T.borda2}`, color: T.titulo, borderRadius: 6, padding: "1px 7px", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>nº {r.numero ?? "—"}</span>
                        <span style={{ flex: 1, minWidth: 0, fontSize: 12, color: T.titulo, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nomeObra(r.obraId, r.obra)}</span>
                        <span style={{ fontSize: 11, color: T.texto2, whiteSpace: "nowrap" }}>{r.encarregado || ""}</span>
                      </button>
                    ))}
                  </div>
                ) : (rdosPorObra.length === 0
                  ? <div style={{ fontSize: 12, color: T.texto3 }}>{buscaObraRdo ? "Nenhum RDO desta obra ainda." : textoVazio}</div>
                  : rdosPorObra.map(g => (
                    <div key={g.obraId} style={{ padding: "8px 0 10px", borderBottom: `1px solid ${T.borda}` }}>
                      <div style={{ fontSize: 12, color: T.titulo, fontWeight: 800, marginBottom: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nomeObra(g.obraId, g.lista[0]?.obra)}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        {g.lista.map(r => (
                          <button key={r.id} type="button" title="Ver a prévia deste RDO" onClick={() => setRdoPrevia(r)} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: T.superficie2, border: "none", borderRadius: 8, padding: "4px 8px", cursor: "pointer" }}>
                            <span style={{ background: T.superficie, border: `1px solid ${T.borda2}`, color: T.titulo, borderRadius: 6, padding: "1px 7px", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>nº {r.numero ?? "—"}</span>
                            <span style={{ fontSize: 11, color: T.texto2, whiteSpace: "nowrap" }}>{r.data || "—"}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )))}
              </div>
              <div style={cartaoS}>
                <div style={{ fontFamily: DISPLAY_FONT, fontSize: 15, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, marginBottom: 12 }}>Últimas fotos</div>
                {fotosRecentes.length === 0
                  ? <div style={{ fontSize: 12, color: T.texto3 }}>{textoVazio}</div>
                  : (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                      {fotosRecentes.map(f => {
                        const src = f.fotoUrl || f.foto;
                        return (
                          <div key={f.id} onClick={clique("galeria").onClick} style={{ width: 96, cursor: clique("galeria").cursor }}>
                            {src
                              ? <img src={src} alt={f.legenda || ""} style={{ width: 96, height: 96, objectFit: "cover", borderRadius: 8, background: T.superficie2, display: "block" }} />
                              : <div style={{ width: 96, height: 96, borderRadius: 8, background: T.superficie2, border: `1px solid ${T.borda}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10.5, color: T.texto3, fontWeight: 600 }}>sem imagem</div>}
                            <div style={{ fontSize: 10, color: T.titulo, fontWeight: 600, marginTop: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.obraNome || nomeObra(f.obraId)}</div>
                            <div style={{ fontSize: 10, color: T.texto2 }}>{f.data || "—"}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
              </div>
            </div>

          </div>
        </div>
        <KMFooter />
        {modalAprovacao}
        {rdoPrevia && (
          <PreviaRDO
            rdo={rdoPrevia}
            obras={obras}
            trabalhadores={trabalhadores}
            diario={diario}
            fotosObras={fotosObras}
            onClose={() => setRdoPrevia(null)}
            onAbrirCompleto={pode("rdo") ? r => { setRdoPrevia(null); onNav("rdo", { obraId: r.obraId, dia: isoDoRDO(r) }); } : undefined}
          />
        )}
      </div>
    );
  }

  /* ══════════ VERSÃO DE CAMPO (celular) — igual à de sempre ══════════ */
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader right={
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}><SinoAvisos n={avisosNaoLidos} onClick={() => onNav("avisos")} /><button onClick={onLogout} style={{ background: "rgba(255,255,255,0.12)", border: "none", color: "#fff", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>Sair</button></div>
      } />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        {/* Saudação */}
        <div style={{ background: T.superficie, borderRadius: 14, padding: "12px 14px", marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontSize: 12, color: T.texto2 }}>Painel do Gestor</div>
          <div style={{ fontSize: 18, fontWeight: 800, color: T.titulo, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>{usuario?.nome || "Gestor"}<span style={{ display: "inline-flex", margin: "-9px -6px" }}><BotaoTutorial claro grande /></span></div>
          <div style={{ fontSize: 11, color: T.texto2, marginTop: 2 }}>{new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })}</div>
        </div>

        {/* Indicadores — o número é tinta; cor só quando há algo a fazer (filete + ponto) */}
        <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
          {[
            { v: obras.filter(o => o.status === "Ativa").length, l: "Obras ativas", nav: "obras" },
            { v: trabalhadores.length, l: "Trabalhadores", nav: "equipe" },
            { v: totalPendencias, l: "Pendências", nav: "alertas", estado: totalPendencias > 0 },
          ].filter(i => pode(i.nav)).map(i => (
            <button key={i.l} type="button" onClick={() => onNav(i.nav)} style={{
              flex: 1, position: "relative", overflow: "hidden", textAlign: "left", font: "inherit",
              background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 12,
              padding: "11px 12px 11px 13px", cursor: "pointer", boxShadow: T.sombra,
            }}>
              {i.estado && <span aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 3, background: RED }} />}
              <span style={{ display: "block", fontFamily: DISPLAY_FONT, fontSize: 23, fontWeight: 800, letterSpacing: "-0.02em", color: T.titulo, lineHeight: 1.05, fontVariantNumeric: "tabular-nums" }}>{i.v}</span>
              <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10.5, color: T.texto2, fontWeight: 600, marginTop: 3 }}>
                {i.estado && <span aria-hidden="true" style={{ width: 5, height: 5, borderRadius: "50%", background: RED, flexShrink: 0 }} />}
                {i.l}
              </span>
            </button>
          ))}
        </div>

        {/* Acesso rápido: quatro telas do dia a dia. Só o RDO leva o acento — ele é
            o que a equipe abre todo fim de tarde; os outros três ficam quietos. */}
        <div style={{ fontSize: 10.5, color: T.texto3, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8, fontWeight: 700 }}>Acesso rápido</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 18 }}>
          {[
            { l: "RDO ABNT",           nav: "rdo", principal: true },
            { l: "Folha de pagamento", nav: "folha_quinzenal" },
            { l: "Cadastrar ficha",    nav: "ficha" },
            { l: "Alertas",            nav: "alertas", badge: totalAlertas },
          ].filter(b => pode(b.nav)).map(b => (
            <button key={b.nav} onClick={() => onNav(b.nav)} style={{
              position: "relative", background: b.principal ? T.acentoFundo : T.superficie,
              color: T.titulo, border: `1px solid ${b.principal ? T.acentoBorda : T.borda}`,
              borderRadius: 14, padding: "15px 12px", cursor: "pointer", textAlign: "left",
              boxShadow: T.sombra, fontFamily: "inherit",
            }}>
              <Icone nome={iconeDaTela(b.nav)} tamanho={22} cor={b.principal ? T.acento : T.texto2} />
              <div style={{ fontSize: 13, fontWeight: 700, marginTop: 8, color: T.titulo, lineHeight: 1.25 }}>{b.l}</div>
              {b.badge > 0 && <div style={{ position: "absolute", top: 10, right: 10, background: T.erroFundo, border: `1px solid ${T.erroBorda}`, color: T.erroTexto, borderRadius: 10, padding: "1px 7px", fontSize: 11, fontWeight: 700 }}>{b.badge}</div>}
            </button>
          ))}
        </div>

        {/* Mesmas leituras do escritório, empilhadas: presença, diário e material */}
        {leituras("1fr")}

        {/* TABELA RESUMO DA EQUIPE — padrão elite */}
        {pode("equipe") && <TabelaResumoEquipe obras={obras} trabalhadores={trabalhadores} historico={historico} onNav={onNav} />}

        {/* Categorias agrupadas */}
        <div style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          margin: "18px 0 10px",
          padding: "0 4px",
        }}>
          <div style={{
            fontSize: 12,
            color: T.titulo,
            textTransform: "uppercase",
            letterSpacing: 1.5,
            fontWeight: 800,
          }}>Todas as funções</div>
          <div style={{
            flex: 1,
            height: 1,
            background: `linear-gradient(90deg, ${T.borda2} 0%, transparent 100%)`,
          }} />
          <div style={{ fontSize: 10, color: T.texto2, fontWeight: 600 }}>
            {categorias.length} categorias
          </div>
        </div>
        {categorias.map((cat, idx) => (
          <CategoriaCard key={idx} categoria={cat} onNav={onNav} />
        ))}

        {/* Pedidos pendentes resumo (aprovar/negar é de quem tem a área Suprimentos) */}
        {pendentes > 0 && pode("pedidos") && (
          <div style={{ marginTop: 18 }}>
            <div style={{ fontWeight: 700, color: T.titulo, marginBottom: 10, fontSize: 14, display: "flex", alignItems: "center", gap: 8 }}>
              Pedidos aguardando aprovação
              <span style={{ background: T.avisoFundo, border: `1px solid ${T.avisoBorda}`, color: T.avisoTexto, borderRadius: 10, padding: "1px 8px", fontSize: 11, fontWeight: 700 }}>{pendentes}</span>
            </div>
            {pedidos.filter(p => p.status === "Aguardando").slice(0, 3).map(p => {
              const itens = p.itens || [{ material: p.material, qtd: p.qtd }];
              return (
                <div key={p.id} onClick={() => onNav("pedidos")} style={{ background: T.superficie, borderRadius: 12, padding: "10px 14px", marginBottom: 8, boxShadow: T.sombra, cursor: "pointer", transition: "all 0.2s", borderLeft: `4px solid ${ORANGE}` }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, color: T.titulo, fontSize: 13 }}>{p.obra}</div>
                      <div style={{ fontSize: 10.5, color: T.texto3, marginTop: 2 }}>{[p.enc, p.data].filter(Boolean).join(" · ")} · <b style={{ color: T.texto2 }}>{itens.length} {itens.length === 1 ? "item" : "itens"}</b></div>
                      <div style={{ marginTop: 6, background: T.superficie2, borderRadius: 6, padding: "6px 8px" }}>
                        {itens.slice(0, 3).map((it, i) => (
                          <div key={i} style={{ fontSize: 11, color: T.texto }}>• <b>{it.material}</b> — <span style={{ color: GREEN, fontWeight: 700 }}>{it.qtd}</span></div>
                        ))}
                        {itens.length > 3 && <div style={{ fontSize: 10, color: T.texto2, marginTop: 2 }}>+ {itens.length - 3} item(ns)...</div>}
                      </div>
                      {p.obsGeral && <div style={{ fontSize: 10.5, color: T.texto2, fontStyle: "italic", marginTop: 5 }}>{p.obsGeral}</div>}
                    </div>
                    <span style={{ color: T.desabilitado, fontSize: 16 }}>›</span>
                  </div>
                  <div style={{ display: "flex", gap: 6 }} onClick={e => e.stopPropagation()}>
                    <button onClick={() => onNegar(p.id)} style={{ flex: 1, padding: 9, borderRadius: 8, border: `1px solid ${T.erroBorda}`, background: "transparent", color: T.erroTexto, fontWeight: 700, cursor: "pointer", fontSize: 12, fontFamily: "inherit" }}>Negar</button>
                    <button onClick={() => abrirAprovacao(p)} style={{ flex: 2, padding: 9, borderRadius: 8, border: "none", background: ACAO, color: "#fff", fontWeight: 700, cursor: "pointer", fontSize: 12, fontFamily: "inherit" }}>Aprovar</button>
                  </div>
                </div>
              );
            })}
            {pendentes > 3 && (
              <button onClick={() => onNav("pedidos")} style={{ width: "100%", padding: 10, borderRadius: 10, border: `1.5px solid ${T.contorno}`, background: T.superficie, color: T.contorno, fontWeight: 700, cursor: "pointer", fontSize: 12 }}>
                Ver todos os {pendentes} pedidos →
              </button>
            )}
          </div>
        )}
      </div>
      <KMFooter />

      {modalAprovacao}
    </div>
  );
}

// Card de categoria com expansão

export function CategoriaCard({ categoria, onNav }) {
  const [aberto, setAberto] = useState(false);
  const totalBadges = categoria.itens.reduce((s, i) => s + (i.badge || 0), 0);

  /* Grupo não é estado: não leva cor própria. O que muda ao abrir é a elevação e
     a borda, e o único acento do cartão é o item em destaque. Antes cada grupo
     tinha o seu gradiente, e cinco cores no mesmo menu não diziam nada. */
  return (
    <div style={{
      background: T.superficie,
      borderRadius: 14,
      marginBottom: 10,
      overflow: "hidden",
      border: `1px solid ${aberto ? T.borda2 : T.borda}`,
      boxShadow: T.sombra,
      transition: "border-color .2s",
    }}>
      <button onClick={() => setAberto(!aberto)} aria-expanded={aberto} style={{
        width: "100%",
        padding: "13px 14px",
        border: "none",
        background: aberto ? T.superficie2 : T.superficie,
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        textAlign: "left",
        borderBottom: aberto ? `1px solid ${T.borda}` : "none",
        fontFamily: "inherit",
        transition: "background .2s",
      }}>
        <div style={{
          width: 40, height: 40, borderRadius: 11,
          background: T.superficie2, border: `1px solid ${T.borda}`,
          display: "flex", alignItems: "center", justifyContent: "center",
          marginRight: 12, flexShrink: 0, color: T.texto2,
        }}>
          <Icone nome={iconeDaTela(categoria.itens[0]?.nav)} tamanho={20} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: DISPLAY_FONT, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, fontSize: 15, display: "flex", alignItems: "center", gap: 8 }}>
            {categoria.titulo}
            {totalBadges > 0 && (
              <span style={{ background: T.avisoFundo, border: `1px solid ${T.avisoBorda}`, color: T.avisoTexto, borderRadius: 10, padding: "1px 8px", fontSize: 10.5, fontWeight: 700 }}>{totalBadges}</span>
            )}
          </div>
          <div style={{ fontSize: 11.5, color: T.texto2, marginTop: 2 }}>
            {categoria.desc} <span style={{ color: T.texto3 }}>· {categoria.itens.length} telas</span>
          </div>
        </div>
        <span aria-hidden="true" style={{
          color: T.texto3, display: "inline-flex", marginLeft: 4,
          transition: "transform .2s", transform: aberto ? "rotate(90deg)" : "rotate(0)",
        }}><Icone nome="chevron-right" tamanho={18} /></span>
      </button>
      {aberto && (
        <div style={{ padding: 12, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, background: T.fundo }}>
          {categoria.itens.map(b => (
            <button
              key={b.nav + b.l}
              onClick={() => onNav(b.nav)}
              style={{
                background: b.destaque ? T.acentoFundo : T.superficie,
                color: T.titulo,
                border: `1px solid ${b.destaque ? T.acentoBorda : T.borda}`,
                borderRadius: 10,
                padding: "12px 12px",
                cursor: "pointer",
                textAlign: "left",
                position: "relative",
                gridColumn: b.destaque ? "span 2" : "span 1",
                minHeight: 72,
                fontFamily: "inherit",
              }}
            >
              <Icone nome={iconeDaTela(b.nav)} tamanho={b.destaque ? 22 : 19}
                cor={b.destaque ? T.acento : b.perigo ? T.erroTexto : T.texto2} />
              <div style={{ fontSize: b.destaque ? 13.5 : 12.5, fontWeight: 700, marginTop: 7, lineHeight: 1.25, color: b.perigo ? T.erroTexto : T.titulo }}>{b.l}</div>
              {b.badge > 0 && (
                <div style={{ position: "absolute", top: 8, right: 9, background: T.avisoFundo, border: `1px solid ${T.avisoBorda}`, color: T.avisoTexto, borderRadius: 10, padding: "1px 7px", fontSize: 10.5, fontWeight: 700 }}>{b.badge}</div>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════════════
   OBRAS (GESTOR)
════════════════════════════════════ */

export function TelaRelatorio({ obras, trabalhadores, pedidos, presencasHoje, empresa, onBack }) {
  const [obraId, setObraId] = useState(obras[0]?.id);
  const obra = obras.find(o => mesmoId(o.id, obraId)) || obras[0];
  const equips = DEFAULT_EQUIPS.filter(e => mesmoId(e.obraId, obraId));
  const trab = trabalhadores.filter(t => mesmoId(t.obraId, obraId));
  const pedidosObra = pedidos.filter(p => mesmoId(p.obraId, obraId));
  const hoje = new Date().toLocaleDateString("pt-BR");

  const presentes = trab.filter(t => veioTrabalhar(presencasHoje[t.id])).length;
  const faltas    = trab.filter(t => presencasHoje[t.id] === "Falta").length;

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Relatório Diário" sub={`${obra?.nome || ""} — ${hoje}`} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <select value={obraId} onChange={e => setObraId(normId(e.target.value))} style={{ ...selS, marginBottom: 14 }}>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>👷 Mão de Obra</div>
          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
            <div style={{ flex: 1, textAlign: "center", background: T.sucessoFundo, borderRadius: 10, padding: "8px 4px" }}><div style={{ fontSize: 18, fontWeight: 800, color: GREEN }}>{presentes}</div><div style={{ fontSize: 10, color: T.texto2 }}>Presentes</div></div>
            <div style={{ flex: 1, textAlign: "center", background: T.erroFundo, borderRadius: 10, padding: "8px 4px" }}><div style={{ fontSize: 18, fontWeight: 800, color: RED }}>{faltas}</div><div style={{ fontSize: 10, color: T.texto2 }}>Faltas</div></div>
            <div style={{ flex: 1, textAlign: "center", background: T.avisoFundo, borderRadius: 10, padding: "8px 4px" }}><div style={{ fontSize: 18, fontWeight: 800, color: ORANGE }}>{trab.length - presentes - faltas}</div><div style={{ fontSize: 10, color: T.texto2 }}>Atestados</div></div>
          </div>
          {trab.map((t, i, arr) => (
            <div key={t.id} style={{ display: "flex", alignItems: "center", paddingBottom: 6, marginBottom: 6, borderBottom: i < arr.length - 1 ? `1px solid ${T.borda}` : "none" }}>
              <span style={{ fontSize: 14, marginRight: 8 }}>{veioTrabalhar(presencasHoje[t.id]) ? "✅" : presencasHoje[t.id] === "Falta" ? "❌" : "📋"}</span>
              <span style={{ flex: 1, fontSize: 13, color: T.titulo }}>{t.nome} — {t.cargo}</span>
              <Badge label={presencasHoje[t.id] || "—"} color={STATUS_COLOR[presencasHoje[t.id]] || "#767b81"} small />
            </div>
          ))}
          {trab.length === 0 && <div style={{ color: T.texto3, fontSize: 13 }}>Sem trabalhadores.</div>}
        </div>

        <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>⚙️ Equipamentos</div>
          {equips.map(eq => (
            <div key={eq.id} style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontSize: 22, marginRight: 10 }}>{eq.icon}</span>
              <span style={{ flex: 1, fontSize: 14, color: T.titulo }}>{eq.nome}</span>
              <Badge label={eq.status} color={EQUIP_COLOR[eq.status]} small />
            </div>
          ))}
        </div>

        {pedidosObra.length > 0 && (
          <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
            <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>📦 Pedidos de Material</div>
            {pedidosObra.map(p => (
              <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, paddingBottom: 6, borderBottom: `1px solid ${T.borda}` }}>
                <div style={{ fontSize: 13, color: T.titulo }}>{p.material} — {fmtQtd(p.qtd)}</div>
                <Badge label={p.status} color={p.status === "Aprovado" ? GREEN : p.status === "Negado" ? RED : ORANGE} small />
              </div>
            ))}
          </div>
        )}

        <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>📷 Fotos da Obra</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8 }}>
            {["🏗️", "🧱", "🔨"].map((f, i) => (
              <div key={i} style={{ background: T.infoFundo, borderRadius: 10, height: 68, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 30 }}>{f}</div>
            ))}
          </div>
        </div>

        <Btn label="Exportar Relatório PDF" color={NAVY} onClick={async () => {
          // Modelo migrado para o padrão do núcleo (esta tela não está no menu; mantido sem captura).
          const emp = await empresaDoDocumento(empresa);
          const linhasTrab = trab.length
            ? trab.map(t => `<tr><td>${escHTML(t.nome)}</td><td>${escHTML(t.cargo)}</td><td>${seloHTML(presencasHoje[t.id], TOM_PRESENCA[presencasHoje[t.id]])}</td></tr>`).join("")
            : `<tr><td class="vazio" colspan="3">Sem registros</td></tr>`;
          const linhasEquip = equips.length
            ? equips.map(eq => `<tr><td>${escHTML(eq.nome)}</td><td>${escHTML(eq.codigo)}</td><td>${seloHTML(eq.status, TOM_EQUIP[eq.status])}</td></tr>`).join("")
            : `<tr><td class="vazio" colspan="3">Sem registros</td></tr>`;
          const html = `<html><head><meta charset="UTF-8"><title>Relatório ${escHTML(obra?.nome || "")} - ${hoje}</title>
            <style>
              ${KM_PDF_PAGE_CSS}
              ${KM_PDF_CSS}
            </style></head><body>
              ${gerarHeaderHTML({ tipo: "Relatório Diário", periodo: hoje, info_extra: [obra?.nome, obra?.local].filter(Boolean).join(" · "), empresa: emp })}
              <div class="kpis">
                <div class="kpi ok"><b>${presentes}</b><span>Presentes</span></div>
                <div class="kpi erro"><b>${faltas}</b><span>Faltas</span></div>
                <div class="kpi alerta"><b>${trab.length - presentes - faltas}</b><span>Atestados / sem registro</span></div>
              </div>
              <div class="sec">1. Mão de obra <small>chamada do dia</small></div>
              <table class="quadro"><thead><tr><th style="width:45%">Trabalhador</th><th style="width:35%">Cargo</th><th style="width:20%">Situação</th></tr></thead>
              <tbody>${linhasTrab}</tbody></table>
              <div class="sec">2. Equipamentos</div>
              <table class="quadro"><thead><tr><th style="width:45%">Equipamento</th><th style="width:30%">Código</th><th style="width:25%">Situação</th></tr></thead>
              <tbody>${linhasEquip}</tbody></table>
              ${pedidosObra.length > 0 ? `
                <div class="sec">3. Pedidos de material</div>
                <table class="quadro"><thead><tr><th style="width:14%" class="num">Pedido Nº</th><th style="width:46%">Material</th><th style="width:20%" class="num">Quantidade</th><th style="width:20%">Situação</th></tr></thead>
                <tbody>${pedidosObra.map(p => `<tr><td class="num"><b>${escHTML(String(p.id).slice(-6))}</b></td><td>${escHTML(p.material)}</td><td class="num">${escHTML(fmtQtd(p.qtd))}</td><td>${seloHTML(p.status, TOM_PEDIDO[p.status])}</td></tr>`).join("")}</tbody></table>
              ` : ""}
              ${gerarFooterHTML({ empresa: emp, documento: "Relatório Diário" })}
            </body></html>`;
          abrirOuBaixarHTML(html, `Relatorio-${(obra?.nome || "obra").replace(/[^a-z0-9]/gi, "_").substring(0, 25)}-${hoje.replace(/\//g, "-")}.html`, { empresa: emp });
        }} style={{ marginBottom: 4 }} />
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   DASHBOARD GESTOR — gráficos
════════════════════════════════════ */

export function TelaDashboard({ obras, trabalhadores, pedidos, historico, onBack }) {
  const { paleta } = useTema(); // hex do tema atual para o Recharts (var() não funciona em atributo SVG)
  const [obraId, setObraId] = useState("todas");
  const dias = ultimosDias(7);
  const trabFiltro = obraId === "todas" ? trabalhadores : trabalhadores.filter(t => mesmoId(t.obraId, obraId));
  // Folha estimada do mês corrente (cartão no fim da tela): cada forma de cálculo tem a sua conta
  const uteisDoMes = useMemo(() => { const h = new Date(); return diasUteisDoMes(h.getFullYear(), h.getMonth()); }, []);
  const folhaMes = useMemo(() => folhaEstimadaMes(trabFiltro, uteisDoMes), [trabFiltro, uteisDoMes]);

  const dadosPresenca = dias.map(d => {
    const pres = historico[d] || {};
    let p = 0, f = 0, a = 0;
    trabFiltro.forEach(t => {
      const s = pres[t.id];
      if (veioTrabalhar(s)) p++;
      else if (s === "Falta") f++;
      else if (s === "Atestado") a++;
    });
    return { dia: fmtData(d), Presentes: p, Faltas: f, Atestados: a };
  });

  const totalPedidos = obraId === "todas" ? pedidos : pedidos.filter(p => mesmoId(p.obraId, obraId));
  const dadosPedidos = [
    { name: "Aprovados",  value: totalPedidos.filter(p => p.status === "Aprovado").length,   color: paleta.serie.bom },
    { name: "Aguardando", value: totalPedidos.filter(p => p.status === "Aguardando").length, color: paleta.serie.atencao },
    { name: "Negados",    value: totalPedidos.filter(p => p.status === "Negado").length,     color: paleta.serie.critico },
  ].filter(x => x.value > 0);

  const cargosCount = {};
  trabFiltro.forEach(t => { cargosCount[t.cargo] = (cargosCount[t.cargo] || 0) + 1; });
  const dadosCargos = Object.entries(cargosCount).map(([k, v]) => ({ name: k, qtd: v }));

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title={labelDaTela("dashboard", "Indicadores")} sub="Números e gráficos" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <select value={obraId} onChange={e => setObraId(normId(e.target.value) ?? "todas")} style={{ ...selS, marginBottom: 14 }}>
          <option value="todas">Todas as obras</option>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        <CartaoGrafico titulo="Presenças" sub="Últimos 7 dias">
          <LegendaSeries itens={[
            { cor: paleta.serie.bom, rotulo: "Presentes" },
            { cor: paleta.serie.critico, rotulo: "Faltas" },
            { cor: paleta.serie.atencao, rotulo: "Atestados" },
          ]} />
          <ResponsiveContainer width="100%" height={190}>
            <BarChart data={dadosPresenca} margin={{ top: 4, right: 4, bottom: 0, left: -18 }} barGap={2} barCategoryGap="28%">
              {/* grade recessiva: só as horizontais, sem eixo desenhado */}
              <CartesianGrid vertical={false} stroke={paleta.grade} />
              <XAxis dataKey="dia" tick={{ fontSize: 11, fill: paleta.texto2 }} axisLine={false} tickLine={false} dy={4} />
              <YAxis tick={{ fontSize: 11, fill: paleta.texto2 }} axisLine={false} tickLine={false} allowDecimals={false} width={34} />
              <Tooltip {...dicaGrafico(paleta)} />
              <Bar dataKey="Presentes"  fill={paleta.serie.bom}     maxBarSize={18} radius={[4, 4, 0, 0]} />
              <Bar dataKey="Faltas"     fill={paleta.serie.critico} maxBarSize={18} radius={[4, 4, 0, 0]} />
              <Bar dataKey="Atestados"  fill={paleta.serie.atencao} maxBarSize={18} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </CartaoGrafico>

        {dadosPedidos.length > 0 && (
          <CartaoGrafico titulo="Pedidos de material" sub={`${totalPedidos.length} no total`}>
            {/* Parte-do-todo com ≤ 6 partes: barra segmentada, não rosca — cada parte
                tem nome, número e fatia escritos, então a cor nunca é o único sinal. */}
            <BarraSegmentada partes={dadosPedidos} />
          </CartaoGrafico>
        )}

        {dadosCargos.length > 0 && (
          <CartaoGrafico titulo="Distribuição por cargo" sub={`${trabFiltro.length} na equipe`}>
            <ResponsiveContainer width="100%" height={Math.max(140, dadosCargos.length * 30)}>
              <BarChart data={dadosCargos} layout="vertical" margin={{ top: 0, right: 28, bottom: 0, left: 0 }}>
                <CartesianGrid horizontal={false} stroke={paleta.grade} />
                <XAxis type="number" tick={{ fontSize: 11, fill: paleta.texto2 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <YAxis dataKey="name" type="category" tick={{ fontSize: 11, fill: paleta.texto2 }} axisLine={false} tickLine={false} width={104} />
                <Tooltip {...dicaGrafico(paleta)} />
                {/* série única: verde da marca, sem legenda — o título já a nomeia */}
                <Bar dataKey="qtd" fill={paleta.serie.bom} maxBarSize={16} radius={[0, 4, 4, 0]}>
                  <LabelList dataKey="qtd" position="right" style={{ fontSize: 11, fontWeight: 700, fill: paleta.texto2 }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CartaoGrafico>
        )}

        {/* Número-herói: tinta, não cor. Verde aqui não significaria nada —
            é só o total, não um resultado bom ou ruim. */}
        <CartaoGrafico titulo="Folha do mês" sub="Estimativa bruta">
          <div style={{ fontFamily: DISPLAY_FONT, fontSize: 34, fontWeight: 800, letterSpacing: "-0.02em", color: T.titulo, fontVariantNumeric: "tabular-nums", lineHeight: 1.05 }}>
            R$ {folhaMes.total.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: 12, color: T.texto3, marginTop: 6 }}>
            {folhaMes.comValor} trabalhador(es) · mensalista pelo salário fixo, diarista por diária × {uteisDoMes} dias úteis. Antes de vales, faltas e horas extras.
            {folhaMes.semValor > 0 && ` ${folhaMes.semValor} fora da conta por não ter valor na ficha.`}
          </div>
        </CartaoGrafico>
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   TRABALHADOR DETALHE
════════════════════════════════════ */
/* ════════════════════════════════════
   FICHA CADASTRAL IMPRIMÍVEL — A4 oficial pra arquivo físico
════════════════════════════════════ */
/* ════════════════════════════════════
   PEDIDOS — Lista completa com filtro, detalhes e download
════════════════════════════════════ */
/* ════════════════════════════════════
   DETALHE DE 1 PEDIDO — visualização completa antes de decidir
════════════════════════════════════ */

export function gerarAlertas({ obras, trabalhadores, equips, pedidos, historico, manutencoes = [], cronogramas = {}, movEquip = [], ativos = [], abastecimentos = [] }) {
  const alertas = [];
  const agora = Date.now();

  // 1) Equipamentos quebrados há muito tempo
  equips.filter(e => e.status === "Quebrada").forEach(e => {
    const obra = obras.find(o => mesmoId(o.id, e.obraId));
    alertas.push({ id: `eq-${e.id}`, tipo: "Equipamento", icone: "🔧", titulo: `${e.nome} quebrada`, detalhe: `${obra?.nome || ""} • Cód: ${e.codigo}`, prio: "alta", color: RED, navegarPara: "equip_gestao" });
  });

  // 2) Pedidos aguardando há mais de 24h
  pedidos.filter(p => p.status === "Aguardando").forEach(p => {
    const idade = (agora - p.id) / (1000 * 60 * 60); // horas
    const itens = p.itens || [{ material: p.material, qtd: p.qtd }];
    const resumoItens = itens.length === 1 ? `${itens[0].material} — ${itens[0].qtd}` : `${itens.length} itens`;
    if (idade > 24) {
      alertas.push({ id: `ped-${p.id}`, tipo: "Pedido", icone: "📦", titulo: `Pedido pendente há ${Math.floor(idade / 24)} dia(s)`, detalhe: `${resumoItens} • ${p.obra}`, prio: "media", color: ORANGE, navegarPara: "pedidos", contextoId: p.id });
    } else {
      alertas.push({ id: `ped-${p.id}`, tipo: "Pedido", icone: "📦", titulo: `Pedido aguardando aprovação`, detalhe: `${resumoItens} • ${p.obra}`, prio: "baixa", color: BLUE, navegarPara: "pedidos", contextoId: p.id });
    }
  });

  // 3) Trabalhadores com muitas faltas (últimos 7 dias)
  const dias7 = ultimosDias(7);
  trabalhadores.forEach(t => {
    let faltas = 0;
    dias7.forEach(d => { if ((historico[d] || {})[t.id] === "Falta") faltas++; });
    if (faltas >= 3) {
      const obra = obras.find(o => mesmoId(o.id, t.obraId));
      alertas.push({ id: `falta-${t.id}`, tipo: "Frequência", icone: "⚠️", titulo: `${t.nome}: ${faltas} faltas em 7 dias`, detalhe: `${t.cargo} • ${obra?.nome || ""}`, prio: "alta", color: RED, navegarPara: "equipe", contextoId: t.id });
    }
  });

  // 4) ASO vencido ou próximo do vencimento
  trabalhadores.forEach(t => {
    if (!t.asoValidade) return;
    try {
      const dias = diasAte(t.asoValidade);
      if (dias < 0) {
        alertas.push({ id: `aso-${t.id}`, tipo: "ASO", icone: "🏥", titulo: `ASO de ${t.nome} VENCIDO`, detalhe: `Vencido há ${Math.abs(dias)} dia(s) • ${t.cargo}`, prio: "alta", color: RED, navegarPara: "exames", contextoId: t.id });
      } else if (dias <= 30) {
        alertas.push({ id: `aso-${t.id}`, tipo: "ASO", icone: "🏥", titulo: `ASO de ${t.nome} vence em ${dias} dia(s)`, detalhe: `${t.cargo}`, prio: "media", color: ORANGE, navegarPara: "exames", contextoId: t.id });
      }
    } catch (e) {}
  });

  // 5) Trabalhadores Inaptos
  trabalhadores.filter(t => t.asoStatus === "Inapto").forEach(t => {
    const obra = obras.find(o => mesmoId(o.id, t.obraId));
    alertas.push({ id: `inapto-${t.id}`, tipo: "ASO", icone: "❌", titulo: `${t.nome} está INAPTO`, detalhe: `${t.cargo} • ${obra?.nome || ""}`, prio: "alta", color: RED, navegarPara: "exames", contextoId: t.id });
  });

  // 6) Obras sem trabalhadores
  obras.filter(o => o.status === "Ativa").forEach(o => {
    const n = trabalhadores.filter(t => mesmoId(t.obraId, o.id)).length;
    if (n === 0) alertas.push({ id: `obra-${o.id}`, tipo: "Obra", icone: "🏗️", titulo: `${o.nome} sem equipe`, detalhe: o.local, prio: "media", color: ORANGE, navegarPara: "obras", contextoId: o.id });
  });

  // 7) Sem registro de presença hoje
  const hoje = hojeStr();
  if (!historico[hoje] || Object.keys(historico[hoje]).length === 0) {
    if (trabalhadores.length > 0) alertas.push({ id: `pres-hoje`, tipo: "Presença", icone: "📅", titulo: "Sem registro de presença hoje", detalhe: "Encarregados ainda não confirmaram", prio: "alta", color: RED, navegarPara: "calendario" });
  }

  // 8) Manutenções atrasadas ou próximas
  manutencoes.filter(m => !m.realizada).forEach(m => {
    try {
      const dias = diasAte(m.proxData);
      if (dias < 0) {
        alertas.push({ id: `man-${m.id}`, tipo: "Manutenção", icone: "🔧", titulo: `Manutenção atrasada (${Math.abs(dias)}d)`, detalhe: m.tipo, prio: "alta", color: RED, navegarPara: "manutencao", contextoId: m.id });
      } else if (dias <= 7) {
        alertas.push({ id: `man-${m.id}`, tipo: "Manutenção", icone: "🔧", titulo: `Manutenção em ${dias}d`, detalhe: m.tipo, prio: "media", color: ORANGE, navegarPara: "manutencao", contextoId: m.id });
      }
    } catch (e) {}
  });

  // 9) Etapas do cronograma atrasadas
  Object.entries(cronogramas || {}).forEach(([obraId, etapas]) => {
    const obra = obras.find(o => mesmoId(o.id, obraId));
    if (!obra) return;
    (etapas || []).forEach(e => {
      if (e.progresso === 100) return;
      try {
        if (e.fim) {
          const dias = diasAte(e.fim);
          if (dias < 0 && e.progresso < 100) {
            alertas.push({ id: `cron-${e.id}`, tipo: "Cronograma", icone: "📅", titulo: `${e.nome} atrasada ${Math.abs(dias)}d`, detalhe: `${obra.nome} • ${e.progresso || 0}% concluído`, prio: "alta", color: RED, navegarPara: "cronograma", contextoId: obraId });
          } else if (dias <= 7 && e.progresso < 80) {
            alertas.push({ id: `cron-${e.id}`, tipo: "Cronograma", icone: "📅", titulo: `${e.nome} vence em ${dias}d`, detalhe: `${obra.nome} • ${e.progresso || 0}% concluído`, prio: "media", color: ORANGE, navegarPara: "cronograma", contextoId: obraId });
          }
        }
      } catch (er) {}
    });
  });

  // 10) Empréstimos de equipamento atrasados/vencendo
  (movEquip || []).filter(m => m.status === "Aprovado" && m.tipo === "emprestimo" && m.prazo).forEach(m => {
    try {
      const dias = diasAte(m.prazo);
      if (dias < 0) {
        alertas.push({ id: `me-${m.id}`, tipo: "Empréstimo", icone: "🔧", titulo: `${m.itemNome} não devolvido`, detalhe: `Atrasado ${Math.abs(dias)}d • ${m.obraDestinoNome}`, prio: "alta", color: RED, navegarPara: "mov_equip", contextoId: m.id });
      } else if (dias <= 2) {
        alertas.push({ id: `me-${m.id}`, tipo: "Empréstimo", icone: "🔧", titulo: `${m.itemNome} vence em ${dias}d`, detalhe: `Em ${m.obraDestinoNome}`, prio: "media", color: ORANGE, navegarPara: "mov_equip", contextoId: m.id });
      }
    } catch (e) {}
  });

  // 11) Movimentações aguardando aprovação (gestor precisa decidir)
  (movEquip || []).filter(m => m.status === "Aguardando").forEach(m => {
    alertas.push({ id: `mep-${m.id}`, tipo: "Aprovação", icone: "🔄", titulo: `Mov. de ${m.itemNome} aguardando`, detalhe: `${m.obraOrigemNome} → ${m.obraDestinoNome}`, prio: "media", color: ORANGE, navegarPara: "mov_equip", contextoId: m.id });
  });

  // 12) Veículos sem abastecer há muito tempo (>30 dias se está ativo)
  (ativos || []).filter(a => a.status === "Ativo" && a.tipo !== "Ferramenta").forEach(ativo => {
    const abasts = (abastecimentos || []).filter(x => mesmoId(x.ativoId, ativo.id));
    if (abasts.length === 0) return;
    const ultimaData = abasts
      .map(x => { try { const [d, m, y] = (x.data || "").split("/"); return new Date(parseInt(y), parseInt(m) - 1, parseInt(d)); } catch { return null; } })
      .filter(Boolean)
      .sort((a, b) => b - a)[0];
    if (!ultimaData) return;
    const diasSemAbast = Math.floor((Date.now() - ultimaData) / (1000 * 60 * 60 * 24));
    if (diasSemAbast > 30) {
      alertas.push({ id: `comb-${ativo.id}`, tipo: "Combustível", icone: "⛽", titulo: `${ativo.nome} sem abastecer ${diasSemAbast}d`, detalhe: ativo.tipo, prio: "media", color: ORANGE, navegarPara: "frota", contextoId: ativo.id });
    }
  });

  return alertas.sort((a, b) => ({ alta: 0, media: 1, baixa: 2 }[a.prio] - { alta: 0, media: 1, baixa: 2 }[b.prio]));
}


export function TelaAlertas({ obras, trabalhadores, equips, pedidos, historico, manutencoes, cronogramas, movEquip, ativos, abastecimentos, onBack, onNav }) {
  const alertas = gerarAlertas({ obras, trabalhadores, equips, pedidos, historico, manutencoes, cronogramas, movEquip, ativos, abastecimentos });
  const altas = alertas.filter(a => a.prio === "alta").length;
  const medias = alertas.filter(a => a.prio === "media").length;
  const baixas = alertas.length - altas - medias;
  const [filtro, setFiltro] = useState("todas");

  const visiveis = filtro === "todas" ? alertas : alertas.filter(a => a.prio === filtro);

  const irParaAlerta = (alerta) => {
    if (alerta.navegarPara && onNav) {
      onNav(alerta.navegarPara);
    } else {
      alert(`📋 ${alerta.titulo}\n\n${alerta.detalhe}`);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Alertas" sub={`${alertas.length} alerta(s) ativo(s)`} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        {alertas.length === 0 ? (
          <div style={{ background: T.superficie, borderRadius: 14, padding: 32, textAlign: "center", boxShadow: T.sombra }}>
            <div style={{ fontSize: 64 }}>✅</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: GREEN, marginTop: 12 }}>Tudo em ordem!</div>
            <div style={{ color: T.texto2, marginTop: 6, fontSize: 13 }}>Nenhum alerta no momento.</div>
          </div>
        ) : (
          <>
            {/* KPIs CLICÁVEIS — funcionam como filtro */}
            <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
              <div onClick={() => setFiltro(filtro === "alta" ? "todas" : "alta")} style={{ flex: 1, background: filtro === "alta" ? RED : T.superficie, color: filtro === "alta" ? "#fff" : RED, border: `2px solid ${RED}`, borderRadius: 10, padding: "10px 6px", textAlign: "center", cursor: "pointer", transition: "all 0.2s" }}>
                <div style={{ fontSize: 22, fontWeight: 800 }}>{altas}</div>
                <div style={{ fontSize: 10, fontWeight: 700 }}>🔴 ALTA</div>
              </div>
              <div onClick={() => setFiltro(filtro === "media" ? "todas" : "media")} style={{ flex: 1, background: filtro === "media" ? ORANGE : T.superficie, color: filtro === "media" ? "#fff" : ORANGE, border: `2px solid ${ORANGE}`, borderRadius: 10, padding: "10px 6px", textAlign: "center", cursor: "pointer", transition: "all 0.2s" }}>
                <div style={{ fontSize: 22, fontWeight: 800 }}>{medias}</div>
                <div style={{ fontSize: 10, fontWeight: 700 }}>🟠 MÉDIA</div>
              </div>
              <div onClick={() => setFiltro(filtro === "baixa" ? "todas" : "baixa")} style={{ flex: 1, background: filtro === "baixa" ? BLUE : T.superficie, color: filtro === "baixa" ? "#fff" : T.texto2, border: `2px solid ${BLUE}`, borderRadius: 10, padding: "10px 6px", textAlign: "center", cursor: "pointer", transition: "all 0.2s" }}>
                <div style={{ fontSize: 22, fontWeight: 800 }}>{baixas}</div>
                <div style={{ fontSize: 10, fontWeight: 700 }}>🔵 BAIXA</div>
              </div>
            </div>
            {filtro !== "todas" && (
              <button onClick={() => setFiltro("todas")} style={{ width: "100%", padding: 8, background: NAVY, color: "#fff", border: "none", borderRadius: 8, fontWeight: 700, cursor: "pointer", fontSize: 11, marginBottom: 10 }}>
                ✕ Limpar filtro (ver todas {alertas.length})
              </button>
            )}

            {/* Lista de alertas — cards clicáveis */}
            {visiveis.map(a => (
              <div key={a.id} onClick={() => irParaAlerta(a)} style={{ background: T.superficie, borderRadius: 12, padding: "12px 14px", marginBottom: 8, display: "flex", alignItems: "center", boxShadow: T.sombra, borderLeft: `4px solid ${a.color}`, cursor: a.navegarPara ? "pointer" : "default" }}>
                <div style={{ fontSize: 26, marginRight: 12 }}>{a.icone}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, color: T.titulo, fontSize: 13 }}>{a.titulo}</div>
                  <div style={{ fontSize: 11, color: T.texto2, marginTop: 2 }}>{a.detalhe}</div>
                  {a.navegarPara && <div style={{ fontSize: 9, color: T.acento, marginTop: 3, fontWeight: 700 }}>👆 Toque pra resolver →</div>}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Badge label={a.tipo} color={a.color} small />
                  {a.navegarPara && <span style={{ color: T.desabilitado, fontSize: 16 }}>›</span>}
                </div>
              </div>
            ))}

            {visiveis.length === 0 && (
              <div style={{ background: T.superficie, borderRadius: 12, padding: 20, textAlign: "center", color: T.texto3, fontSize: 12 }}>
                Nenhum alerta com prioridade {filtro}.
              </div>
            )}
          </>
        )}
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   RELATÓRIO CONSOLIDADO (semana/mês)
════════════════════════════════════ */

export function TelaRelatorioConsolidado({ obras, trabalhadores, pedidos, historico, empresa, onBack }) {
  const { paleta } = useTema();
  const [periodo, setPeriodo] = useState("semana");
  const [obraId, setObraId] = useState("todas");

  const dias = ultimosDias(periodo === "semana" ? 7 : 30);
  const trabFiltro = obraId === "todas" ? trabalhadores : trabalhadores.filter(t => mesmoId(t.obraId, obraId));
  // Pedidos do período: só as solicitações ABERTAS dentro dos mesmos dias da frequência (pela data do pedido),
  // para tela e PDF contarem a mesma coisa. A situação (aprovado / aguardando / negado) é a atual de cada uma.
  const diasSet = new Set(dias);
  const pedidosObra = obraId === "todas" ? pedidos : pedidos.filter(p => mesmoId(p.obraId, obraId));
  const pedidosFiltro = pedidosObra.filter(p => diasSet.has(diaDoPedido(p)));

  let totalP = 0, totalF = 0, totalA = 0;
  dias.forEach(d => {
    const pres = historico[d] || {};
    trabFiltro.forEach(t => {
      const s = pres[t.id];
      if (veioTrabalhar(s)) totalP++;
      else if (s === "Falta") totalF++;
      else if (s === "Atestado") totalA++;
    });
  });

  const ranking = trabFiltro.map(t => {
    let p = 0, f = 0, a = 0;
    dias.forEach(d => {
      const s = (historico[d] || {})[t.id];
      if (veioTrabalhar(s)) p++;
      else if (s === "Falta") f++;
      else if (s === "Atestado") a++;
    });
    // Taxa = presenças ÷ dias com chamada registrada para o colaborador (presenças + faltas + atestados).
    // Fins de semana, feriados e dias não lançados não entram no divisor; sem nenhuma chamada a taxa fica indefinida (null).
    const registros = p + f + a;
    return { ...t, presentes: p, faltas: f, atestados: a, registros, taxa: registros > 0 ? Math.round((p / registros) * 100) : null };
  }).sort((a, b) => (b.taxa ?? -1) - (a.taxa ?? -1) || b.presentes - a.presentes || String(a.nome || "").localeCompare(String(b.nome || "")));
  const semChamada = ranking.filter(t => t.taxa == null).length;

  const tituloPeriodo = periodo === "semana" ? "Últimos 7 dias" : "Últimos 30 dias";
  const nomeObra = obraId === "todas" ? "Todas as obras" : (obras.find(o => mesmoId(o.id, obraId))?.nome || "");
  // Frequência média do período: presenças ÷ chamadas registradas (presenças + faltas + atestados);
  // quem não teve nenhuma chamada no período não entra na conta.
  const totalRegistros = totalP + totalF + totalA;
  const taxaGeral = totalRegistros > 0 ? Math.round((totalP / totalRegistros) * 100) : 0;

  const exportar = async () => {
    const emp = await empresaDoDocumento(empresa);
    const periodoTxt = dias.length ? `${tituloPeriodo} · ${fmtDiaMesAno(dias[0])} a ${fmtDiaMesAno(dias[dias.length - 1])}` : tituloPeriodo;
    const nomeDaObra = id => obras.find(o => mesmoId(o.id, id))?.nome || "";
    // Cor da taxa: verde a partir de 80%, âmbar a partir de 50%, vermelho abaixo; cinza quando não houve chamada.
    const tomTaxa = taxa => (taxa == null ? "txt-cinza" : taxa >= 80 ? "txt-ok" : taxa >= 50 ? "txt-alerta" : "txt-erro");
    const txtTaxa = taxa => (taxa == null ? "—" : `${taxa}%`);
    const linhasRanking = ranking.length
      ? ranking.map((t, i) => `<tr>
          <td class="num">${i + 1}</td>
          <td><b>${escHTML(t.nome)}</b>${obraId === "todas" && nomeDaObra(t.obraId) ? `<span class="sub">${escHTML(nomeDaObra(t.obraId))}</span>` : ""}</td>
          <td>${escHTML(t.cargo || "—")}</td>
          <td class="num">${t.presentes}</td>
          <td class="num">${t.faltas}</td>
          <td class="num">${t.atestados}</td>
          <td class="num ${tomTaxa(t.taxa)}"><b>${txtTaxa(t.taxa)}</b></td>
        </tr>`).join("") + `<tr class="total"><td colspan="3">Total · ${trabFiltro.length} colaborador${trabFiltro.length === 1 ? "" : "es"}${semChamada ? ` (${semChamada} sem chamada no período)` : ""}</td><td class="num">${totalP}</td><td class="num">${totalF}</td><td class="num">${totalA}</td><td class="num">${totalRegistros > 0 ? `${taxaGeral}%` : "—"}</td></tr>`
      : `<tr><td class="vazio" colspan="7">Sem registros no período</td></tr>`;
    // Situação dos pedidos abertos no período (mesma lista da tela: pedidosFiltro)
    const contagem = {};
    pedidosFiltro.forEach(p => { const s = p.status || "Sem situação"; contagem[s] = (contagem[s] || 0) + 1; });
    const ordem = ["Aprovado", "Aguardando", "Negado"];
    const situacoes = [...ordem, ...Object.keys(contagem).filter(s => !ordem.includes(s)).sort((a, b) => a.localeCompare(b))];
    const pct = n => (pedidosFiltro.length ? Math.round((n / pedidosFiltro.length) * 100) : 0);
    const linhasPedidos = pedidosFiltro.length
      ? situacoes.map(s => `<tr><td>${seloHTML(s, TOM_PEDIDO[s])}</td><td class="num">${contagem[s] || 0}</td><td class="num">${pct(contagem[s] || 0)}%</td></tr>`).join("")
        + `<tr class="total"><td>Total</td><td class="num">${pedidosFiltro.length}</td><td class="num">100%</td></tr>`
      : `<tr><td class="vazio" colspan="3">Sem solicitações abertas no período</td></tr>`;
    const html = `<html><head><meta charset="UTF-8"><title>Relatório Consolidado - ${escHTML(tituloPeriodo)}</title>
      <style>
        ${KM_PDF_PAGE_CSS}
        ${KM_PDF_CSS}
        .sub { display: block; font-size: 7pt; font-weight: 400; color: #555b61; margin-top: 1px; }
      </style></head><body>
      ${gerarHeaderHTML({ tipo: "Relatório Consolidado", periodo: periodoTxt, subtitulo: "Frequência e pedidos de material", info_extra: nomeObra, empresa: emp })}
      <div class="sec">1. Resumo do período <small>${dias.length} dias corridos · ${trabFiltro.length} colaborador${trabFiltro.length === 1 ? "" : "es"}${semChamada ? ` (${semChamada} sem chamada)` : ""} · ${totalRegistros} chamada${totalRegistros === 1 ? "" : "s"} registrada${totalRegistros === 1 ? "" : "s"} · ${escHTML(nomeObra)}</small></div>
      <div class="kpis">
        <div class="kpi ok"><b>${totalP}</b><span>Presenças</span></div>
        <div class="kpi erro"><b>${totalF}</b><span>Faltas</span></div>
        <div class="kpi alerta"><b>${totalA}</b><span>Atestados</span></div>
        <div class="kpi"><b>${totalRegistros > 0 ? `${taxaGeral}%` : "—"}</b><span>Frequência média</span></div>
      </div>
      <div class="sec">2. Ranking de frequência <small>por colaborador, da maior taxa para a menor</small></div>
      <table class="quadro"><thead><tr>
        <th style="width:5%" class="num">Nº</th><th style="width:32%">Nome</th><th style="width:27%">Cargo</th>
        <th style="width:10%" class="num">Presenças</th><th style="width:9%" class="num">Faltas</th><th style="width:10%" class="num">Atestados</th><th style="width:7%" class="num">Taxa</th>
      </tr></thead>
      <tbody>${linhasRanking}</tbody></table>
      <div class="nota">Taxa = presenças ÷ dias com chamada registrada para o colaborador (presenças + faltas + atestados); fins de semana, feriados e dias sem chamada não entram na conta. Verde a partir de 80%, âmbar a partir de 50%, vermelho abaixo. Colaborador sem nenhuma chamada no período aparece com "—" e não entra na frequência média. Presença, falta e atestado conforme a chamada diária registrada no sistema.</div>
      <div class="junto"><!-- quadro curto: vai inteiro para a página seguinte em vez de ser dividido -->
      <div class="sec">3. Pedidos de material <small>solicitações abertas de ${dias.length ? `${fmtDiaMesAno(dias[0])} a ${fmtDiaMesAno(dias[dias.length - 1])}` : escHTML(tituloPeriodo.toLowerCase())} · ${escHTML(nomeObra)}</small></div>
      <table class="quadro"><thead><tr><th style="width:50%">Situação</th><th style="width:25%" class="num">Pedidos</th><th style="width:25%" class="num">% do total</th></tr></thead>
      <tbody>${linhasPedidos}</tbody></table>
      <div class="nota">Conta cada solicitação de material pela data em que foi aberta no sistema, dentro do mesmo período da frequência; a situação (aprovado, aguardando, negado) é a atual de cada pedido. Solicitações de outros períodos não entram.</div>
      </div>
      ${gerarFooterHTML({ empresa: emp, documento: "Relatório Consolidado" })}
      </body></html>`;
    abrirOuBaixarHTML(html, `Consolidado-${tituloPeriodo.replace(/\s/g, "_")}.html`, { empresa: emp });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Relatório Consolidado" sub={tituloPeriodo} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <select value={periodo} onChange={e => setPeriodo(e.target.value)} style={{ ...selS, flex: 1, marginBottom: 0 }}>
            <option value="semana">Última semana</option>
            <option value="mes">Último mês</option>
          </select>
          <select value={obraId} onChange={e => setObraId(normId(e.target.value) ?? "todas")} style={{ ...selS, flex: 1, marginBottom: 0 }}>
            <option value="todas">Todas as obras</option>
            {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
          </select>
        </div>

        <div style={{ display: "flex", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
          {[
            { r: "Presenças", v: totalP, c: T.acento },
            { r: "Faltas", v: totalF, c: totalF > 0 ? T.erroTexto : null },
            { r: "Atestados", v: totalA, c: totalA > 0 ? T.avisoTexto : null },
          ].map(k => (
            <div key={k.r} style={{ position: "relative", flex: "1 1 120px", background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 12, padding: "12px 16px", boxShadow: T.sombra, overflow: "hidden" }}>
              {k.c && <span aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 3, background: k.c }} />}
              <div style={{ fontFamily: DISPLAY_FONT, fontSize: 24, fontWeight: 800, letterSpacing: "-0.02em", color: T.titulo, lineHeight: 1.05, fontVariantNumeric: "tabular-nums" }}>{k.v}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: T.texto2, fontWeight: 600, marginTop: 4 }}>
                {k.c && <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: k.c, flexShrink: 0 }} />}
                {k.r}
              </div>
            </div>
          ))}
        </div>

        <CartaoGrafico titulo="Ranking de frequência" sub="presenças ÷ dias com chamada">
          <LegendaSeries itens={[
            { rotulo: "80% ou mais", cor: paleta.serie.bom },
            { rotulo: "50% a 79%", cor: paleta.serie.atencao },
            { rotulo: "abaixo de 50%", cor: paleta.serie.critico },
          ]} />
          {ranking.length === 0 && <div style={{ color: T.texto3, fontSize: 13 }}>Sem dados no período.</div>}
          {ranking.map((t, i) => {
            const faixa = t.taxa == null ? paleta.serie.neutra : t.taxa >= 80 ? paleta.serie.bom : t.taxa >= 50 ? paleta.serie.atencao : paleta.serie.critico;
            return (
              <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 0", borderTop: i > 0 ? `1px solid ${T.borda}` : "none" }}>
                <div style={{ width: 20, textAlign: "right", fontSize: 11.5, color: T.texto3, fontWeight: 700, fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>{i + 1}</div>
                <div style={{ flex: "1 1 160px", minWidth: 0 }}>
                  <div style={{ fontSize: 13, color: T.titulo, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.nome}</div>
                  <div style={{ fontSize: 11, color: T.texto3 }}>{t.cargo}</div>
                </div>
                <div style={{ flex: "2 1 140px", height: 10, background: T.superficie2, borderRadius: 5, overflow: "hidden" }}>
                  <div style={{ width: (t.taxa || 0) + "%", height: "100%", background: faixa, borderRadius: "0 5px 5px 0" }} />
                </div>
                <div style={{ width: 92, textAlign: "right", flexShrink: 0 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 700, color: T.titulo, fontVariantNumeric: "tabular-nums" }}>{t.taxa == null ? "—" : `${t.taxa}%`}</div>
                  <div style={{ fontSize: 10.5, color: T.texto3 }}>{t.taxa == null ? "sem chamada" : `${t.presentes}P · ${t.faltas}F`}</div>
                </div>
              </div>
            );
          })}
        </CartaoGrafico>

        <CartaoGrafico titulo="Pedidos no período" sub={`abertos nos ${tituloPeriodo.toLowerCase()}`}>
          <div style={{ display: "flex", gap: 28, flexWrap: "wrap" }}>
            {[
              { r: "Total", v: pedidosFiltro.length, c: null },
              { r: "Aprovados", v: pedidosFiltro.filter(p => p.status === "Aprovado").length, c: T.acento },
              { r: "Aguardando", v: pedidosFiltro.filter(p => p.status === "Aguardando").length, c: T.avisoTexto },
              { r: "Negados", v: pedidosFiltro.filter(p => p.status === "Negado").length, c: T.erroTexto },
            ].map(k => (
              <div key={k.r}>
                <div style={{ fontFamily: DISPLAY_FONT, fontSize: 22, fontWeight: 800, letterSpacing: "-0.02em", color: T.titulo, lineHeight: 1.05, fontVariantNumeric: "tabular-nums" }}>{k.v}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: T.texto2, fontWeight: 600, marginTop: 4 }}>
                  {k.c && k.v > 0 && <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: k.c, flexShrink: 0 }} />}
                  {k.r}
                </div>
              </div>
            ))}
          </div>
        </CartaoGrafico>

        <Btn label="Exportar PDF" color={ACAO} onClick={exportar} />
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   ATIVOS / FROTA (retroescavadeiras, caminhões)
════════════════════════════════════ */
