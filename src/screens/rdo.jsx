import { MODELOS_CRONOGRAMA } from "./equipe.jsx";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, PieChart, Pie, Cell, Legend } from "recharts";
import { NAVY, NAVY2, GOLD, GREEN, RED, ORANGE, BLUE, LIGHT, labelS, inputS, dateS, selS, bigBtn, css, T, ACAO, N, DISPLAY_FONT } from "../theme.js";
import { useTema } from "../lib/useTema.js";
import { hojeStr, fmtData, ultimosDias, dataPascoa, feriadosDoAno, feriadoEm, dataLocalIso, precoAlim, somaAlim, veioTrabalhar } from "../utils.js";
import { cloudRefs, enviarFotoNuvem, observarFotosNuvem, semUndefined, enviarDocNuvem, removerDocNuvem, observarColecaoNuvem, store } from "../lib/store.js";
import { FILE_DB_VERSION, FILE_STORE_NAME, openFileDB, fileStore, lerArquivoComoBase64, formatarTamanhoBytes, iconePorTipoArquivo } from "../lib/fileStore.js";
import { carregarScript, carregarPDFLibs, KM_PDF_PAGE_CSS, KM_PDF_CSS, gerarHeaderHTML, gerarFooterHTML, gerarAssinaturasHTML, fmtQtd, abrirOuBaixarHTML } from "../lib/pdf.js";
import { DEFAULT_FORNECEDORES, DEFAULT_OBRAS, DEFAULT_TRABALHADORES, gerarDadosMes30Dias, DEFAULT_EQUIPS, CARGOS, detectarUnidade, CATALOGO_KM_FULL, CAT_KM_BUSCA, CAT_KM_CATEGORIAS, CAT_KM_SUBCATEGORIAS, MATERIAIS_BANCO_DETALHADO, MATERIAIS_BANCO, MATERIAIS, CATALOGO_FROTA, CATALOGO_FROTA_NOMES, CATALOGO_EQUIPAMENTOS, CATALOGO_EQUIPAMENTOS_NOMES, MATERIAL_INFO, EQUIP_COLOR, STATUS_COLOR, EMPRESA_TEMPLATE, DEFAULT_FUNC_ESCRITORIO, DEFAULT_ATIVOS, VALOR_HORA_CARGO } from "../data/catalogos.js";
import { Badge, Btn, EmptyState, KMHeader, KMFooter, FotoViewer, Modal, confirmar, Assinatura, Grade, IconeLapis, IconeLixeira } from "../components/ui.jsx";
import { normId, mesmoId } from "../lib/ids.js";
import { jornadaDoDia, horasExtrasDoDia, adicionalHE, custoMaoDeObra, numeroBR } from "../lib/folha.js";
import { PreviaRDO } from "../components/PreviaRDO.jsx";
import { mesclarObservacoesRelato } from "../components/BotaoDitado.jsx";
import { dataBr } from "../lib/datas.js";

export function TelaCronograma({ obras, cronogramas, obraInicialId, onBack, onSalvar, empresa: empresaProp }) {
  const [obraId, setObraId] = useState(() => obras.find(o => mesmoId(o.id,obraInicialId))?.id ?? obras[0]?.id ?? 1);
  // Empresa cliente para o documento: vem por prop; sem prop, lê a mesma chave que o app grava (Sistema → Empresa)
  const [empresaStore, setEmpresaStore] = useState(null);
  useEffect(() => {
    if (empresaProp) return;
    let vivo = true;
    Promise.resolve(store.get("empresa")).then(e => { if (vivo && e && typeof e === "object") setEmpresaStore(e); }).catch(() => {});
    return () => { vivo = false; };
  }, [empresaProp]);
  const empresa = empresaProp || empresaStore || {};
  const [modal, setModal] = useState(false);
  const [editando, setEditando] = useState(null);

  const obra = obras.find(o => mesmoId(o.id, obraId));
  const etapas = cronogramas[obraId] || [];
  const obraTipo = obra?.tipo || "Edificação";

  const aplicarModelo = (tipo) => {
    if (etapas.length > 0 && !confirm(`Já existem ${etapas.length} etapas. Substituir tudo pelo modelo ${tipo}?`)) return;
    const dataInicio = new Date();
    let dataAtual = new Date(dataInicio);
    const novas = MODELOS_CRONOGRAMA[tipo].map((e, i) => {
      const ini = new Date(dataAtual);
      const fim = new Date(dataAtual);
      fim.setDate(fim.getDate() + e.duracao);
      dataAtual = new Date(fim);
      dataAtual.setDate(dataAtual.getDate() + 1);
      return {
        id: Date.now() + i,
        nome: e.nome,
        ordem: i,
        inicio: dataLocalIso(ini),
        fim: dataLocalIso(fim),
        progresso: 0,
        responsavel: "",
        obs: "",
      };
    });
    onSalvar(obraId, novas);
  };

  const salvarEtapa = (etapa) => {
    const ja = etapas.find(e => mesmoId(e.id, etapa.id));
    let novas;
    if (ja) {
      novas = etapas.map(e => mesmoId(e.id, etapa.id) ? etapa : e);
    } else {
      novas = [...etapas, { ...etapa, ordem: etapas.length, id: Date.now() }];
    }
    onSalvar(obraId, novas);
    setModal(false);
    setEditando(null);
  };

  const removerEtapa = (id) => {
    if (!confirm("Remover esta etapa?")) return;
    onSalvar(obraId, etapas.filter(e => !mesmoId(e.id, id)));
  };

  const moverEtapa = (id, direcao) => {
    const idx = etapas.findIndex(e => mesmoId(e.id, id));
    if (idx < 0) return;
    const novoIdx = idx + direcao;
    if (novoIdx < 0 || novoIdx >= etapas.length) return;
    const arr = [...etapas];
    [arr[idx], arr[novoIdx]] = [arr[novoIdx], arr[idx]];
    onSalvar(obraId, arr.map((e, i) => ({ ...e, ordem: i })));
  };

  const setProgresso = (id, valor) => {
    onSalvar(obraId, etapas.map(e => mesmoId(e.id, id) ? { ...e, progresso: valor } : e));
  };

  const progressoGeral = etapas.length > 0
    ? Math.round(etapas.reduce((s, e) => s + (e.progresso || 0), 0) / etapas.length)
    : 0;

  const exportarPDF = () => {
    if (etapas.length === 0) { alert("Nenhuma etapa cadastrada."); return; }
    const fmt = d => d ? d.toLocaleDateString("pt-BR") : "—";
    const concluidas = etapas.filter(e => (e.progresso || 0) === 100).length;
    const andamento = etapas.filter(e => (e.progresso || 0) > 0 && (e.progresso || 0) < 100).length;
    const naoIniciadas = etapas.length - concluidas - andamento;
    const inicios = etapas.map(e => _dataLocalDoc(e.inicio)).filter(Boolean).map(d => d.getTime());
    const fins = etapas.map(e => _dataLocalDoc(e.fim)).filter(Boolean).map(d => d.getTime());
    const periodo = inicios.length && fins.length ? `${fmt(new Date(Math.min(...inicios)))} a ${fmt(new Date(Math.max(...fins)))}` : "";
    const html = `<html><head><meta charset="UTF-8"><title>Cronograma - ${_escDoc(obra.nome)}</title>
      <style>
        ${KM_PDF_PAGE_CSS}
        ${KM_PDF_CSS}
        .quadro tbody tr.total td { background: #eaf7ef; }
        .quadro td .obs { display: block; font-size: 7.5pt; color: #555b61; margin-top: 1px; }
      </style></head><body>
      ${gerarHeaderHTML({ tipo: "Cronograma da Obra", periodo, info_extra: `${obra.nome}${obra.local ? " · " + obra.local : ""}${obra.status ? " · " + obra.status : ""}`, empresa })}

      <div class="kpis">
        <div class="kpi"><b>${progressoGeral}%</b><span>Progresso geral</span></div>
        <div class="kpi"><b>${etapas.length}</b><span>Etapas</span></div>
        <div class="kpi ok"><b>${concluidas}</b><span>Concluídas</span></div>
        <div class="kpi alerta"><b>${andamento}</b><span>Em andamento</span></div>
      </div>

      <div class="sec">Etapas do projeto <small>${naoIniciadas} não iniciada${naoIniciadas === 1 ? "" : "s"}</small></div>
      <table class="quadro">
        <thead><tr><th style="width:5%" class="num">Nº</th><th style="width:34%">Etapa</th><th style="width:13%" class="centro">Início</th><th style="width:13%" class="centro">Fim</th><th style="width:7%" class="num">Dias</th><th style="width:12%" class="num">Progresso</th><th style="width:16%">Responsável</th></tr></thead>
        <tbody>
        ${etapas.map((e, i) => {
          const ini = _dataLocalDoc(e.inicio), fim = _dataLocalDoc(e.fim); // local (new Date("YYYY-MM-DD") voltava um dia)
          const dias = ini && fim ? Math.round((fim - ini) / 86400000) : null;
          const p = e.progresso || 0;
          const cls = p === 100 ? "txt-ok" : p > 0 ? "txt-alerta" : "txt-cinza";
          return `<tr><td class="num">${i + 1}</td><td><b>${_escDoc(e.nome)}</b>${e.obs ? `<span class="obs">${_escDoc(e.obs)}</span>` : ""}</td><td class="centro">${fmt(ini)}</td><td class="centro">${fmt(fim)}</td><td class="num">${dias === null ? "—" : dias + "d"}</td><td class="num ${cls}"><b>${p}%</b></td><td>${_escDoc(e.responsavel) || "—"}</td></tr>`;
        }).join("")}
        <tr class="total"><td colspan="5">Progresso geral (média das etapas)</td><td class="num">${progressoGeral}%</td><td></td></tr>
        </tbody>
      </table>
      ${gerarFooterHTML({ empresa })}
    </body></html>`;
    abrirOuBaixarHTML(html, `Cronograma-${String(obra.nome || "obra").replace(/[^a-z0-9]/gi, "_").substring(0, 25)}`);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Cronograma" sub="Etapas da obra" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <label style={labelS}>Obra</label>
        <select value={obraId} onChange={e => setObraId(normId(e.target.value))} style={selS}>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        {/* Card de progresso geral */}
        <div style={{ background: `linear-gradient(135deg,${NAVY},${NAVY2})`, color: "#fff", borderRadius: 14, padding: 16, marginBottom: 12 }}>
          <div style={{ fontSize: 11, opacity: 0.85 }}>Progresso geral da obra</div>
          <div style={{ fontSize: 36, fontWeight: 800, color: GOLD }}>{progressoGeral}%</div>
          <div style={{ height: 8, background: "rgba(255,255,255,0.2)", borderRadius: 4, marginTop: 8, overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${progressoGeral}%`, background: GOLD, transition: "width 0.3s" }}></div>
          </div>
          <div style={{ fontSize: 11, opacity: 0.85, marginTop: 6 }}>{etapas.filter(e => e.progresso === 100).length} de {etapas.length} etapas concluídas</div>
        </div>

        {/* Modelos prontos */}
        {etapas.length === 0 && (
          <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
            <div style={{ fontWeight: 800, color: T.titulo, fontSize: 13, marginBottom: 8 }}>🚀 Começar com modelo pronto</div>
            <div style={{ fontSize: 11, color: T.texto2, marginBottom: 10 }}>Aplica um modelo padrão de etapas baseado no tipo da obra (você pode editar depois).</div>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => aplicarModelo("Pavimentação")} style={{ flex: 1, padding: 10, borderRadius: 10, border: "none", background: ORANGE, color: "#fff", fontWeight: 700, cursor: "pointer", fontSize: 12 }}>🛣️ Pavimentação</button>
              <button onClick={() => aplicarModelo("Edificação")} style={{ flex: 1, padding: 10, borderRadius: 10, border: "none", background: BLUE, color: "#fff", fontWeight: 700, cursor: "pointer", fontSize: 12 }}>🏢 Edificação</button>
            </div>
          </div>
        )}

        <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
          <button onClick={() => { setEditando({ nome: "", inicio: "", fim: "", progresso: 0, responsavel: "", obs: "" }); setModal(true); }} style={{ flex: 1, padding: 10, borderRadius: 10, border: "none", background: NAVY, color: "#fff", fontWeight: 700, cursor: "pointer", fontSize: 12 }}>➕ Nova Etapa</button>
          {etapas.length > 0 && (
            <button onClick={exportarPDF} style={{ flex: 1, padding: 10, borderRadius: 10, border: "none", background: GOLD, color: "#fff", fontWeight: 700, cursor: "pointer", fontSize: 12 }}>📄 PDF</button>
          )}
        </div>

        {/* Lista de etapas */}
        {etapas.length === 0 ? (
          <EmptyState
            icon="📋"
            titulo="Nenhuma etapa cadastrada"
            subtitulo="Use um modelo pronto (Casa, Sobrado, Prédio) ou adicione manualmente. Cada etapa terá controle de progresso e prazo."
            cor={ORANGE}
          />
        ) : etapas.map((e, i) => {
          // Etapa não iniciada: cinza do tema (o #aaa fixo sumia no fundo escuro e era fraco no claro)
          const cor = e.progresso === 100 ? GREEN : e.progresso > 0 ? ORANGE : T.texto3;
          const concluida = e.progresso === 100;
          return (
            <div key={e.id} style={{ background: T.superficie, borderRadius: 12, padding: "12px 14px", marginBottom: 8, boxShadow: T.sombra, borderLeft: `4px solid ${cor}`, opacity: concluida ? 0.75 : 1 }}>
              <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
                <div style={{ width: 28, height: 28, borderRadius: 14, background: cor, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 12, marginRight: 10 }}>{i + 1}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, color: T.titulo, fontSize: 13, textDecoration: concluida ? "line-through" : "none" }}>{e.nome}</div>
                  <div style={{ fontSize: 10, color: T.texto2 }}>
                    {dataBr(e.inicio)}
                    {e.inicio && e.fim && " → "}
                    {dataBr(e.fim)}
                    {e.responsavel && ` • ${e.responsavel}`}
                  </div>
                </div>
                <button onClick={() => moverEtapa(e.id, -1)} disabled={i === 0} style={{ background: "none", border: "none", color: i === 0 ? T.desabilitado : T.texto2, cursor: i === 0 ? "default" : "pointer", fontSize: 16 }}>↑</button>
                <button onClick={() => moverEtapa(e.id, 1)} disabled={i === etapas.length - 1} style={{ background: "none", border: "none", color: i === etapas.length - 1 ? T.desabilitado : T.texto2, cursor: i === etapas.length - 1 ? "default" : "pointer", fontSize: 16 }}>↓</button>
              </div>

              {/* Barra de progresso */}
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <input
                  type="range" min="0" max="100" step="10"
                  value={e.progresso || 0}
                  onChange={ev => setProgresso(e.id, parseInt(ev.target.value))}
                  style={{ flex: 1, accentColor: cor }}
                />
                <span style={{ fontSize: 12, fontWeight: 800, color: cor, minWidth: 40, textAlign: "right" }}>{e.progresso || 0}%</span>
              </div>

              {e.obs && <div style={{ fontSize: 11, color: T.texto2, fontStyle: "italic", marginTop: 4, paddingLeft: 38 }}>"{e.obs}"</div>}

              <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                <button onClick={() => { setEditando(e); setModal(true); }} style={{ flex: 1, padding: 6, borderRadius: 6, border: `1px solid ${T.borda2}`, background: T.superficie, color: T.acento, fontWeight: 700, cursor: "pointer", fontSize: 10 }}><IconeLapis tam={14} /> Editar</button>
                <button title="Remover" className="km-botao-remover" onClick={() => removerEtapa(e.id)} style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}><IconeLixeira /></button>
              </div>
            </div>
          );
        })}
      </div>
      <KMFooter />

      <Modal show={modal} title={editando?.id ? "Editar Etapa" : "Nova Etapa"} onClose={() => { setModal(false); setEditando(null); }}>
        {editando && (
          <>
            <label style={labelS}>Nome da etapa</label>
            <input value={editando.nome || ""} onChange={ev => setEditando(e => ({ ...e, nome: ev.target.value }))} placeholder="Ex: Sondagem e topografia" style={inputS} />
            <label style={labelS}>Data início</label>
            <input value={editando.inicio || ""} onChange={ev => setEditando(e => ({ ...e, inicio: ev.target.value }))} type="date" style={dateS} />
            <label style={labelS}>Data fim prevista</label>
            <input value={editando.fim || ""} onChange={ev => setEditando(e => ({ ...e, fim: ev.target.value }))} type="date" style={dateS} />
            <label style={labelS}>Progresso (%)</label>
            <select value={editando.progresso || 0} onChange={ev => setEditando(e => ({ ...e, progresso: parseInt(ev.target.value) }))} style={selS}>
              {[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(p => <option key={p} value={p}>{p}%</option>)}
            </select>
            <label style={labelS}>Responsável (opcional)</label>
            <input value={editando.responsavel || ""} onChange={ev => setEditando(e => ({ ...e, responsavel: ev.target.value }))} placeholder="Ex: Geovane" style={inputS} />
            <label style={labelS}>Observações (opcional)</label>
            <textarea value={editando.obs || ""} onChange={ev => setEditando(e => ({ ...e, obs: ev.target.value }))} rows={3} placeholder="Detalhes, obs técnicas..." style={{ ...inputS, fontFamily: "inherit" }} />
            <Btn label="SALVAR" color={GREEN} onClick={() => { if (editando.nome) salvarEtapa(editando); }} />
          </>
        )}
      </Modal>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════
   CRONOGRAMA PRO — Curva S, IDP, alertas, caminho crítico
   Visão executiva pra fiscalização e relatórios profissionais
══════════════════════════════════════════════════════════════════════ */

const _parseISO = (s) => { const d = new Date(s + "T00:00:00"); return isNaN(d) ? new Date() : d; };
const _diasEntre = (a, b) => Math.round((_parseISO(b) - _parseISO(a)) / 86400000);
const _fmtDia = (d) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });


export function calcularKPIsCronograma(etapas, hojeIso) {
  if (!etapas || etapas.length === 0) {
    return { idp: 1, pctPrev: 0, pctExec: 0, atrasoCritico: 0, custoTotal: 0, vp: 0, va: 0 };
  }
  const custoTotal = etapas.reduce((s, e) => s + (parseFloat(e.custoBase) || 0), 0);
  const vp = etapas.reduce((s, e) => s + (parseFloat(e.custoBase) || 0) * ((e.pctPrevisto || 0) / 100), 0);
  const va = etapas.reduce((s, e) => s + (parseFloat(e.custoBase) || 0) * ((e.progresso || 0) / 100), 0);
  const idp = vp > 0 ? va / vp : 1;
  const pctPrev = custoTotal > 0 ? (vp / custoTotal) * 100 : 0;
  const pctExec = custoTotal > 0 ? (va / custoTotal) * 100 : 0;
  let atrasoCritico = 0;
  etapas.filter(e => e.critica).forEach(e => {
    if (e.fim && e.fimReal) {
      const dias = _diasEntre(e.fim, e.fimReal);
      if (dias > atrasoCritico) atrasoCritico = dias;
    }
  });
  return { idp, pctPrev, pctExec, atrasoCritico, custoTotal, vp, va };
}


export function detectarInconsistenciasCronograma(etapas, hojeIso) {
  const alertas = [];
  const hojeD = new Date(hojeIso + "T00:00:00");
  etapas.forEach(e => {
    if (e.critica && e.fim && e.fimReal) {
      const dias = _diasEntre(e.fim, e.fimReal);
      if (dias > 7) alertas.push({ tipo: "prazo", severidade: "alta", etapa: e.nome, msg: `Etapa crítica com ${dias} dias de atraso projetado — impacto direto no caminho crítico` });
    }
    if (e.pctPrevisto !== undefined && e.progresso !== undefined) {
      const def = e.pctPrevisto - e.progresso;
      if (def > 12 && e.progresso < 100) alertas.push({ tipo: "ritmo", severidade: "media", etapa: e.nome, msg: `Defasagem de ${def.toFixed(0)} pontos — produtividade abaixo do plano` });
      if (e.progresso > e.pctPrevisto + 15) alertas.push({ tipo: "antecipacao", severidade: "media", etapa: e.nome, msg: `Execução ${e.progresso}% acima do previsto (${e.pctPrevisto}%) — validar pedidos de material` });
    }
    if (e.inicio && e.fim && hojeD >= _parseISO(e.inicio) && hojeD <= _parseISO(e.fim)) {
      if ((e.progresso || 0) === 0) alertas.push({ tipo: "parada", severidade: "alta", etapa: e.nome, msg: `Etapa deveria ter começado mas progresso ainda em 0%` });
    }
  });
  return alertas;
}


export function calcularPctPrevistoEtapa(etapa, hojeIso) {
  if (!etapa.inicio || !etapa.fim) return etapa.pctPrevisto || 0;
  const ini = _parseISO(etapa.inicio);
  const fim = _parseISO(etapa.fim);
  const hoje = new Date(hojeIso + "T00:00:00");
  if (hoje < ini) return 0;
  if (hoje >= fim) return 100;
  const total = (fim - ini) / 86400000;
  const decorrido = (hoje - ini) / 86400000;
  return Math.round((decorrido / total) * 100);
}


export function gerarPontosCurvaS(etapas, hojeIso) {
  if (!etapas || etapas.length === 0) return [];
  const datasI = etapas.filter(e => e.inicio).map(e => _parseISO(e.inicio).getTime());
  const datasF = etapas.filter(e => e.fim).map(e => _parseISO(e.fim).getTime());
  if (datasI.length === 0 || datasF.length === 0) return [];
  const inicio = new Date(Math.min(...datasI));
  const fim = new Date(Math.max(...datasF));
  const totalDias = Math.max(1, Math.round((fim - inicio) / 86400000));
  const hoje = new Date(hojeIso + "T00:00:00");
  const pontos = [];
  const passos = 12;
  for (let i = 0; i <= passos; i++) {
    const data = new Date(inicio.getTime() + (totalDias / passos) * i * 86400000);
    const fracao = i / passos;
    const x = (fracao - 0.5) * 6;
    const sig = 1 / (1 + Math.exp(-x));
    const planejado = sig * 100;
    let executado = null;
    if (data <= hoje) {
      const pctReal = etapas.reduce((s, e) => {
        if (!e.inicio || !e.fim) return s;
        const eIni = _parseISO(e.inicio);
        const eFim = _parseISO(e.fim);
        const peso = 1 / etapas.length;
        if (data >= eFim) return s + (e.progresso || 0) * peso;
        if (data >= eIni) {
          const fr = (data - eIni) / (eFim - eIni);
          return s + Math.min(e.progresso || 0, fr * 100) * peso;
        }
        return s;
      }, 0);
      executado = pctReal;
    }
    pontos.push({
      data: _fmtDia(data),
      ts: data.getTime(),
      planejado: +planejado.toFixed(1),
      executado: executado !== null ? +executado.toFixed(1) : null,
      ehHoje: Math.abs((data - hoje) / 86400000) < (totalDias / passos) / 2,
    });
  }
  return pontos;
}


export function CurvaSChart({ pontos }) {
  const { paleta } = useTema(); // hex do tema atual para o SVG (var() não funciona em atributo SVG)
  if (!pontos || pontos.length === 0) {
    return <div style={{ padding: 30, textAlign: "center", color: T.texto2, fontSize: 12 }}>Adicione etapas com datas pra ver a curva.</div>;
  }
  const W = 360, H = 180, padX = 30, padY = 20;
  const innerW = W - padX * 2;
  const innerH = H - padY * 2;
  const px = (i) => padX + (i / (pontos.length - 1)) * innerW;
  const py = (v) => padY + innerH - (v / 100) * innerH;
  const pathPlan = pontos.map((p, i) => `${i === 0 ? "M" : "L"} ${px(i)} ${py(p.planejado)}`).join(" ");
  const pontosExec = pontos.filter(p => p.executado !== null);
  const pathExec = pontosExec.map((p, idx) => `${idx === 0 ? "M" : "L"} ${px(pontos.indexOf(p))} ${py(p.executado)}`).join(" ");
  const idxHoje = pontos.findIndex(p => p.ehHoje);
  return (
    <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} style={{ background: T.superficie, borderRadius: 8 }}>
      {[0, 25, 50, 75, 100].map(v => (
        <g key={v}>
          <line x1={padX} y1={py(v)} x2={W - padX} y2={py(v)} stroke={paleta.grade} strokeDasharray="2 2" />
          <text x={padX - 4} y={py(v) + 3} fontSize="9" fill={paleta.texto2} textAnchor="end">{v}%</text>
        </g>
      ))}
      {idxHoje >= 0 && (
        <g>
          <line x1={px(idxHoje)} y1={padY} x2={px(idxHoje)} y2={H - padY} stroke={GOLD} strokeWidth="1.5" strokeDasharray="3 3" />
          <text x={px(idxHoje) + 3} y={padY + 8} fontSize="9" fill={GOLD} fontWeight="700">HOJE</text>
        </g>
      )}
      <path d={pathPlan} fill="none" stroke="#a8adb2" strokeWidth="2" />
      {pathExec && <path d={pathExec} fill="none" stroke={GOLD} strokeWidth="2.5" />}
      {pontosExec.map((p, i) => (
        <circle key={i} cx={px(pontos.indexOf(p))} cy={py(p.executado)} r="3" fill={GOLD} />
      ))}
      {pontos.filter((_, i) => i % 3 === 0).map((p, i) => (
        <text key={i} x={px(pontos.indexOf(p))} y={H - 4} fontSize="8" fill={paleta.texto2} textAnchor="middle">{p.data}</text>
      ))}
    </svg>
  );
}


export function TelaCronogramaPro({ obras, cronogramas, obraInicialId, onBack, onSalvar }) {
  const [obraId, setObraId] = useState(() => obras.find(o => mesmoId(o.id,obraInicialId))?.id ?? obras[0]?.id ?? 1);
  const [aba, setAba] = useState("gantt");
  const [etapaSel, setEtapaSel] = useState(null);
  const [custoInput, setCustoInput] = useState("");
  const [criticaInput, setCriticaInput] = useState(false);
  const [progressoInput, setProgressoInput] = useState(0);

  const obra = obras.find(o => mesmoId(o.id, obraId));
  const hojeIso = dataLocalIso();
  const etapasRaw = cronogramas[obraId] || [];

  const etapas = etapasRaw.map(e => ({
    ...e,
    pctPrevisto: calcularPctPrevistoEtapa(e, hojeIso),
    fimReal: e.fimReal || e.fim,
    custoBase: e.custoBase || 0,
  }));

  const kpis = calcularKPIsCronograma(etapas, hojeIso);
  const alertas = detectarInconsistenciasCronograma(etapas, hojeIso);
  const pontosCurvaS = gerarPontosCurvaS(etapas, hojeIso);

  const abrirEtapa = (e) => {
    setEtapaSel(e);
    setCustoInput(String(e.custoBase || ""));
    setCriticaInput(!!e.critica);
    setProgressoInput(e.progresso || 0);
  };

  const salvarEtapa = () => {
    const novas = etapasRaw.map(et => mesmoId(et.id, etapaSel.id) ? {
      ...et,
      custoBase: parseFloat(custoInput) || 0,
      critica: criticaInput,
      progresso: parseInt(progressoInput) || 0,
    } : et);
    onSalvar(obraId, novas);
    setEtapaSel(null);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Cronograma Pro" sub={obra?.nome || "—"} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>

        <select value={obraId} onChange={e => setObraId(normId(e.target.value))} style={{ ...selS, marginBottom: 10 }}>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 8, marginBottom: 12 }}>
          <div style={{ background: T.superficie, borderRadius: 10, padding: "10px 12px", borderLeft: `4px solid ${kpis.idp >= 0.95 ? GREEN : kpis.idp >= 0.85 ? ORANGE : RED}` }}>
            <div style={{ fontSize: 9, color: T.texto2, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700 }}>IDP · Prazo</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: T.titulo, marginTop: 2 }}>{kpis.idp.toFixed(2)}</div>
            <div style={{ fontSize: 10, color: kpis.idp >= 1 ? GREEN : RED, fontWeight: 700 }}>
              {kpis.idp >= 1 ? "✓ No ritmo" : `${((1 - kpis.idp) * 100).toFixed(1)}% abaixo`}
            </div>
          </div>
          <div style={{ background: T.superficie, borderRadius: 10, padding: "10px 12px", borderLeft: `4px solid ${BLUE}` }}>
            <div style={{ fontSize: 9, color: T.texto2, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700 }}>Avanço Físico</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: T.titulo, marginTop: 2 }}>{kpis.pctExec.toFixed(1)}%</div>
            <div style={{ fontSize: 10, color: T.texto2 }}>Plan. {kpis.pctPrev.toFixed(1)}%</div>
          </div>
          <div style={{ background: T.superficie, borderRadius: 10, padding: "10px 12px", borderLeft: `4px solid ${kpis.atrasoCritico > 7 ? RED : kpis.atrasoCritico > 0 ? ORANGE : GREEN}` }}>
            <div style={{ fontSize: 9, color: T.texto2, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700 }}>Δ Crítico</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: T.titulo, marginTop: 2 }}>
              {kpis.atrasoCritico > 0 ? `+${kpis.atrasoCritico}d` : "0d"}
            </div>
            <div style={{ fontSize: 10, color: kpis.atrasoCritico > 0 ? RED : GREEN, fontWeight: 700 }}>
              {kpis.atrasoCritico > 0 ? "Atrasado" : "Em dia"}
            </div>
          </div>
          <div style={{ background: T.superficie, borderRadius: 10, padding: "10px 12px", borderLeft: `4px solid #555b61` }}>
            <div style={{ fontSize: 9, color: T.texto2, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700 }}>Custo Base</div>
            <div style={{ fontSize: 16, fontWeight: 800, color: T.titulo, marginTop: 2 }}>
              R$ {(kpis.custoTotal / 1000).toFixed(2)}k
            </div>
            <div style={{ fontSize: 10, color: T.texto2 }}>EV: R$ {(kpis.va / 1000).toFixed(2)}k</div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
          {[
            { id: "gantt", label: "📊 Gantt" },
            { id: "curva", label: "📈 Curva S" },
            { id: "alertas", label: `🚨 Alertas${alertas.length > 0 ? ` (${alertas.length})` : ""}` },
          ].map(t => (
            <button key={t.id} onClick={() => setAba(t.id)} style={{
              flex: 1, padding: "8px 4px", borderRadius: 8,
              background: aba === t.id ? T.acentoFundo : T.superficie,
              color: aba === t.id ? T.acento : T.titulo,
              border: `1px solid ${aba === t.id ? T.acentoBorda : T.borda}`,
              cursor: "pointer", fontSize: 11, fontWeight: 700,
            }}>{t.label}</button>
          ))}
        </div>

        {aba === "gantt" && (
          etapas.length === 0 ? (
            <div style={{ background: T.superficie, borderRadius: 12, padding: 24, textAlign: "center" }}>
              <div style={{ fontSize: 36 }}>📅</div>
              <div style={{ color: T.texto2, fontSize: 13, marginTop: 8 }}>
                Nenhuma etapa nessa obra. Crie etapas no <b>Cronograma simples</b> primeiro.
              </div>
            </div>
          ) : (
            <div style={{ background: T.superficie, borderRadius: 12, padding: 12, boxShadow: T.sombra }}>
              {etapas.map(e => {
                const def = (e.pctPrevisto || 0) - (e.progresso || 0);
                const corBarra = e.critica ? GOLD : BLUE;
                return (
                  <div key={e.id} onClick={() => abrirEtapa(e)} style={{ marginBottom: 10, paddingBottom: 10, borderBottom: `1px solid ${T.borda}`, cursor: "pointer" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
                        {e.critica && <span style={{ color: GOLD, fontSize: 11 }}>●</span>}
                        <span style={{ fontSize: 12, fontWeight: 700, color: T.titulo, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{e.nome}</span>
                      </div>
                      <span style={{ fontSize: 10, color: T.texto2, marginLeft: 6, flexShrink: 0 }}>{e.progresso || 0}%</span>
                    </div>
                    <div style={{ position: "relative", height: 14, background: T.superficie2, borderRadius: 4, overflow: "hidden" }}>
                      <div style={{ position: "absolute", inset: 0, background: corBarra + "22" }} />
                      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${e.progresso || 0}%`, background: corBarra }} />
                      {/* Marcador do previsto: T.contorno é navy no claro e ciano no escuro (NAVY fixo sumia na barra escura) */}
                      <div style={{ position: "absolute", left: `${e.pctPrevisto || 0}%`, top: 0, bottom: 0, width: 2, background: T.contorno }} title="Previsto" />
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", marginTop: 3, fontSize: 9, color: T.texto2 }}>
                      <span>{e.inicio || "—"} → {e.fim || "—"}</span>
                      <span style={{ color: def > 12 ? RED : def > 5 ? ORANGE : GREEN, fontWeight: 700 }}>
                        {def === 0 ? "No ritmo" : def > 0 ? `${def.toFixed(0)} pts atrás` : `${Math.abs(def).toFixed(0)} pts à frente`}
                      </span>
                    </div>
                  </div>
                );
              })}
              <div style={{ fontSize: 10, color: T.texto2, marginTop: 8, padding: "6px 8px", background: T.superficie2, borderRadius: 6 }}>
                ● Etapa crítica • | Linha vertical = % previsto pra hoje
              </div>
            </div>
          )
        )}

        {aba === "curva" && (
          <div style={{ background: T.superficie, borderRadius: 12, padding: 12, boxShadow: T.sombra }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: T.titulo, marginBottom: 8 }}>Curva S — Avanço Físico Acumulado</div>
            <CurvaSChart pontos={pontosCurvaS} />
            <div style={{ display: "flex", gap: 12, marginTop: 8, fontSize: 10, color: T.texto2 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span style={{ width: 12, height: 2, background: "#a8adb2" }} /> Planejado
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span style={{ width: 12, height: 2, background: GOLD }} /> Executado
              </span>
            </div>
          </div>
        )}

        {aba === "alertas" && (
          alertas.length === 0 ? (
            <div style={{ background: T.sucessoFundo, borderRadius: 12, padding: 20, textAlign: "center" }}>
              <div style={{ fontSize: 36 }}>✅</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: GREEN, marginTop: 8 }}>Tudo em ordem!</div>
              <div style={{ fontSize: 11, color: T.texto2, marginTop: 4 }}>Nenhuma inconsistência detectada.</div>
            </div>
          ) : (
            <div>
              {alertas.map((a, i) => {
                const cor = a.severidade === "alta" ? RED : a.severidade === "media" ? ORANGE : BLUE;
                return (
                  <div key={i} style={{ background: T.superficie, borderRadius: 10, padding: 12, marginBottom: 8, borderLeft: `4px solid ${cor}`, boxShadow: T.sombra }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: T.titulo }}>{a.etapa}</div>
                      <span style={{ background: cor, color: "#fff", padding: "1px 6px", borderRadius: 4, fontSize: 8, fontWeight: 800, textTransform: "uppercase" }}>{a.severidade}</span>
                    </div>
                    <div style={{ fontSize: 12, color: T.texto, lineHeight: 1.4 }}>{a.msg}</div>
                  </div>
                );
              })}
            </div>
          )
        )}
      </div>
      <KMFooter />

      <Modal show={!!etapaSel} title={etapaSel?.nome || ""} onClose={() => setEtapaSel(null)}>
        {etapaSel && (
          <>
            <div style={{ background: T.superficie2, borderRadius: 8, padding: 10, marginBottom: 10, fontSize: 11, color: T.texto2 }}>
              📅 {etapaSel.inicio || "—"} → {etapaSel.fim || "—"}<br/>
              📊 Previsto pra hoje: <b>{etapaSel.pctPrevisto || 0}%</b>
            </div>
            <label style={labelS}>Progresso Real (%)</label>
            <input type="number" min="0" max="100" value={progressoInput} onChange={e => setProgressoInput(e.target.value)} style={inputS} />
            <label style={labelS}>Custo Base (R$)</label>
            <input type="number" value={custoInput} onChange={e => setCustoInput(e.target.value)} placeholder="0" style={inputS} />
            <label style={{ display: "flex", alignItems: "center", gap: 8, padding: 10, background: criticaInput ? T.avisoFundo : T.superficie2, borderRadius: 8, cursor: "pointer", marginBottom: 10 }}>
              <input type="checkbox" checked={criticaInput} onChange={e => setCriticaInput(e.target.checked)} />
              <span style={{ fontSize: 12, fontWeight: 700, color: T.titulo }}>⚠️ Etapa do Caminho Crítico</span>
            </label>
            <Btn label="SALVAR" color={GREEN} onClick={salvarEtapa} />
          </>
        )}
      </Modal>
    </div>
  );
}

/* ════════════════════════════════════
   PAINEL GESTOR
════════════════════════════════════ */
/* ════════════════════════════════════
   PAINEL GESTOR
════════════════════════════════════ */

/* ── Utilidades dos documentos de saída (papel branco; cores só em hex do padrão do núcleo) ── */
const _escDoc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const _quebrasDoc = s => _escDoc(s).replace(/\r?\n/g, "<br/>");
const _brl = v => "R$ " + (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const _numDoc = (v, casas = 1) => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
const _horasDoc = v => { const n = Number(v) || 0; return (Number.isInteger(n) ? String(n) : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })) + "h"; };
const _dataHoraDoc = ts => { const d = new Date(ts); return isNaN(d) ? "" : d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); };
/* "YYYY-MM-DD" → Date local. new Date("YYYY-MM-DD") lê em UTC e, no Brasil, volta um dia. */
const _dataLocalDoc = s => { if (!s) return null; const d = new Date(String(s).slice(0, 10) + "T00:00:00"); return isNaN(d) ? null : d; };
const _isoDeBR = br => { const [d, m, a] = String(br || "").split("/"); return d && m && a ? `${a}-${m.padStart(2, "0")}-${d.padStart(2, "0")}` : ""; };
const _clsStatusPedido = st => st === "Aprovado" ? "txt-ok" : st === "Negado" ? "txt-erro" : "txt-alerta";
const _clsSituacao = st => veioTrabalhar(st) ? "txt-ok" : st === "Falta" ? "txt-erro" : st === "Atestado" ? "txt-alerta" : "txt-cinza";
/* Anotações do diário do MESMO dia do RDO. O diário grava só ts (Date.now()); se algum registro trouxer "data" DD/MM/AAAA, vale ela. */
const _diarioDoDia = (diario, obraId, dataBR) => {
  const iso = _isoDeBR(dataBR);
  if (!iso) return [];
  return (diario || []).filter(d => mesmoId(d.obraId, obraId) && (d.data ? _isoDeBR(d.data) === iso : d.ts ? dataLocalIso(new Date(d.ts)) === iso : false));
};
/* Foto guardada como SVG em data-URI SEM width/height (ex.: placeholders da demonstração): o html2canvas do PDF usa como
   recorte da origem o tamanho natural que o navegador dá a um SVG só com viewBox (200×150) e a foto sai como um retângulo
   liso. Injeta width/height a partir do viewBox; JPEG/PNG e SVG já dimensionados passam intactos. */
const _srcImgDoc = src => {
  src = String(src || "");
  const m = /^data:image\/svg\+xml(;[^,]*)?,/i.exec(src);
  if (!m) return src;
  const cab = m[0], corpo = src.slice(cab.length), b64 = /;base64/i.test(cab);
  let svg;
  try { svg = b64 ? new TextDecoder().decode(Uint8Array.from(atob(corpo), c => c.charCodeAt(0))) : decodeURIComponent(corpo); } catch { return src; }
  const raiz = /<svg\b[^>]*>/i.exec(svg);
  if (!raiz) return src;
  const semW = !/\swidth\s*=/i.test(raiz[0]), semH = !/\sheight\s*=/i.test(raiz[0]);
  if (!semW && !semH) return src;
  const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(raiz[0]);
  const w = vb ? vb[1] : "800", h = vb ? vb[2] : "600";
  const novaRaiz = raiz[0].replace(/<svg\b/i, `<svg${semW ? ` width="${w}"` : ""}${semH ? ` height="${h}"` : ""}`);
  const novo = svg.replace(raiz[0], () => novaRaiz);
  try {
    if (!b64) return cab + encodeURIComponent(novo);
    let bin = ""; new TextEncoder().encode(novo).forEach(b => { bin += String.fromCharCode(b); });
    return cab + btoa(bin);
  } catch { return src; }
};
/* Texto sem emoji (as legendas da galeria vêm como "📅 Foto do dia (RDO)", "📒 Diário de obra") */
const _semEmojiDoc = s => String(s ?? "").replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, "").replace(/\s+/g, " ").trim();
/* <img> das fotos: URL da nuvem (Firebase Storage responde Access-Control-Allow-Origin: *) vai com crossorigin,
   para o html2canvas do PDF conseguir desenhar a foto; data-URI passa direto. */
const _imgDoc = (src, alt = "") => {
  const s = _srcImgDoc(src);
  return `<img src="${_escDoc(s)}" alt="${_escDoc(alt)}"${/^https?:/i.test(s) ? ' crossorigin="anonymous"' : ""}/>`;
};
/* Fotos da GALERIA da obra no dia do RDO. A cópia do RDO na nuvem vai sem as fotos (limite de 1 MB por documento do
   Firestore): quem baixa o RDO em outro aparelho, ou emite o RDO pelo painel, usa as fotos que o "Finalizar dia", o
   diário e a câmera gravaram na galeria (mesma obra, mesma data). Ordem: hora, depois número da foto. */
const _LIMITE_FOTOS_RDO = 12;
const _isoFotoGaleria = f => f.data ? _isoDeBR(f.data) : (f.criadoEm || f.ts) ? dataLocalIso(new Date(f.criadoEm || f.ts)) : "";
const _minutosDoc = h => { const m = /^(\d{1,2}):(\d{2})/.exec(String(h || "")); return m ? Number(m[1]) * 60 + Number(m[2]) : 24 * 60; };
const _fotosGaleriaDoDia = (fotosObras, obraId, dataBR) => {
  const iso = _isoDeBR(dataBR);
  if (!iso) return [];
  return (fotosObras || [])
    .filter(f => f && (f.foto || f.fotoUrl) && mesmoId(f.obraId, obraId) && _isoFotoGaleria(f) === iso)
    .sort((a, b) => _minutosDoc(a.hora) - _minutosDoc(b.hora) || (Number(a.numero) || 0) - (Number(b.numero) || 0));
};
/* Legenda da foto da galeria: número · data hora · legenda (sem emoji) */
const _legendaFotoGaleria = f => {
  const leg = _semEmojiDoc(f.legenda);
  return [f.numero ? "#" + String(f.numero).padStart(3, "0") : "", [f.data, f.hora].filter(Boolean).join(" "), leg.length > 80 ? leg.slice(0, 79) + "…" : leg].filter(Boolean).join(" · ");
};
/* Refeições no documento: preço vazio OU zerado = sem preço (o cadastro novo da empresa vem com 0). Nunca vira "R$ 0,00". */
const _TIPOS_REFEICAO = [["cafeManha", "Café manhã"], ["cafeTarde", "Café tarde"], ["marmita", "Marmita"], ["lanche", "Lanche"]];
const _precoRefeicaoDoc = (empresa, k) => { const p = precoAlim(empresa, k); return p !== null && p > 0 ? p : null; };
const _algumPrecoRefeicao = empresa => _TIPOS_REFEICAO.some(([k]) => _precoRefeicaoDoc(empresa, k) !== null);
const _qtdRefeicoes = marcados => _TIPOS_REFEICAO.filter(([k]) => !!(marcados || {})[k]).length;
/* Quadro curto não se divide entre páginas: título e tabela mudam de página juntos (classe .km-quadro-inteiro,
   bloco com break-inside: avoid; o paginador não abre). Classe própria: a .km-inteiro do pdf.js é inline-block
   (partes do cabeçalho de continuação que não se quebram). Só para quadros que cabem com folga numa página. */
const _inteiroSe = (curto, html) => curto ? `<div class="km-quadro-inteiro">${html}</div>` : html;
/* Registro profissional sem o rótulo repetido: o campo às vezes vem digitado como "Resp. técnico: Eng. Civil … — CREA-…",
   e o bloco de assinatura já diz "Responsável técnico". */
const _registroSemRotulo = reg => String(reg || "").replace(/^\s*(resp(\.|ons[áa]vel)?\s*t[ée]c(\.|nico)?|r\.?\s?t\.?)\s*[:\-–—]\s*/i, "").trim();

/* ── RDOs por obra: a lista e a numeração são de cada obra (antes contavam os RDOs de todas as obras).
   Próximo Nº = maior número já emitido NA OBRA + 1 (com a numeração antiga, que era única para todas as obras,
   "quantidade + 1" repetiria um número que a obra já tem). Os RDOs já emitidos mantêm o número que têm. ── */
export const rdosDaObra = (rdos, obraId) => (rdos || []).filter(r => r && mesmoId(r.obraId, obraId));
export const proximoNumeroRDO = (rdos, obraId) => rdosDaObra(rdos, obraId).reduce((m, r) => Math.max(m, Number(r.numero) || 0), 0) + 1;
/* Mais recente primeiro: data do RDO, depois número, depois hora da emissão */
const _isoRDO = r => r.dataIso || _isoDeBR(r.data) || "";
const _maisRecentePrimeiro = (a, b) => _isoRDO(b).localeCompare(_isoRDO(a)) || (Number(b.numero) || 0) - (Number(a.numero) || 0) || (Number(b.ts) || 0) - (Number(a.ts) || 0);
/* ── No máximo UM RDO por obra por dia. Chave: obra (mesmoId) + dia ISO (dataIso ou a data DD/MM/AAAA convertida).
   RDOs da obra naquele dia, mais recente primeiro: vazio = dia sem RDO; mais de um = duplicado antigo (não se apaga
   nem renumera sozinho: a tela avisa e o gestor decide). ── */
export const rdosDoDiaObra = (rdos, obraId, iso) => (iso ? rdosDaObra(rdos, obraId).filter(r => _isoRDO(r) === iso).sort(_maisRecentePrimeiro) : []);
/* "DD/MM/AAAA" digitado → "AAAA-MM-DD" só quando é uma data de calendário válida ("31/02/2026", "25/09/26" → "") */
const _isoValidoDeBR = br => {
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(String(br || ""));
  if (!m) return "";
  const d = Number(m[1]), mes = Number(m[2]), a = Number(m[3]);
  const dt = new Date(a, mes - 1, d);
  return dt.getFullYear() === a && dt.getMonth() === mes - 1 && dt.getDate() === d ? dataLocalIso(dt) : "";
};
const _brDeIso = iso => { const [a, m, d] = String(iso || "").split("-"); return a && m && d ? `${d}/${m}/${a}` : ""; };
const _nRDO = n => String(n ?? "").padStart(3, "0");

export function gerarPDFRDORabnt({ numero, obra, data, clima, observacoes, presencas, trabalhadores, ativos, abastecimentos, pedidos, ocorrencias, encarregado, empresa, horasTrabalhadas, horimetros, fotos, alimentacao, totalAlimentacao, recebimentos, fotosObras, presencasDoRdo = false }) {
  if ((fotosObras || []).some(f => f?.fotoPath && !f.foto && mesmoId(f.obraId, obra.id) && _isoFotoGaleria(f) === _isoDeBR(data))) {
    alert("As fotos deste relatório ainda não terminaram de carregar. Aguarde o carregamento com a internet conectada e tente gerar o PDF novamente.");
    return;
  }
  presencas = presencas || {};
  empresa = empresa || {};
  // RDO com presenças próprias: a equipe é quem está nele, mesmo que a pessoa já tenha mudado de obra ou saído do
  // cadastro (antes o PDF de um dia antigo listava a equipe de HOJE da obra). Sem elas, a equipe atual da obra.
  const idsRdo = presencasDoRdo ? Object.keys(presencas) : [];
  const doCadastro = (trabalhadores || []).filter(t => idsRdo.length ? idsRdo.some(id => mesmoId(id, t.id)) : mesmoId(t.obraId, obra.id));
  const trabObra = [...doCadastro, ...idsRdo.filter(id => !doCadastro.some(t => mesmoId(t.id, id))).map(id => ({ id, nome: "Sem cadastro", cargo: "—" }))];
  const ativosObra = (ativos || []).filter(a => mesmoId(a.obraId, obra.id));
  const abastDia = (abastecimentos || []).filter(a => mesmoId(a.obraId, obra.id) && a.data === data);
  const pedidosDia = (pedidos || []).filter(p => mesmoId(p.obraId, obra.id) && p.data === data);

  const presentes = trabObra.filter(t => veioTrabalhar(presencas[t.id])).length;
  const meias     = trabObra.filter(t => presencas[t.id] === "Meia").length;
  const faltas    = trabObra.filter(t => presencas[t.id] === "Falta").length;
  const atestados = trabObra.filter(t => presencas[t.id] === "Atestado").length;
  // Horas do dia: as lançadas (padrão: a jornada) para quem esteve presente, metade da jornada na meia diária, zero para falta
  // e atestado (o fechamento grava a jornada cheia para todos, e a linha de quem faltou mostrava 9 h).
  // Hora extra pela mesma regra da tela e da folha (8h na sexta): o "acima de 9h" fixo contradizia a folha no papel assinado.
  const jornada = jornadaDoDia(empresa, _isoDeBR(data));
  const horasDe = t => presencas[t.id] === "Presente" ? (Number(horasTrabalhadas?.[t.id]) || jornada)
    : presencas[t.id] === "Meia" ? jornada / 2 : 0;
  const extraDe = t => presencas[t.id] === "Presente" ? horasExtrasDoDia(horasDe(t), empresa, _isoDeBR(data)) : 0;
  let totalHoras = 0;
  let totalHE = 0;
  trabObra.forEach(t => {
    totalHoras += horasDe(t);
    totalHE += extraDe(t);
  });

  const numeroTxt = String(numero ?? "").padStart(3, "0");
  const temAlim = !!(alimentacao && Object.keys(alimentacao).length > 0);
  // Presentes da obra (presencas pode vir do histórico do dia inteiro, com trabalhadores de outras obras)
  const trabAlim = (trabalhadores || []).filter(t => presencas[t.id] === "Presente" && (mesmoId(t.obraId, obra.id) || !!alimentacao?.[t.id]));
  const totalAlimDia = trabAlim.reduce((s, t) => s + somaAlim(empresa, alimentacao?.[t.id]), 0);
  // Com algum preço configurado: valores em R$ (refeição sem preço sai "✓", fora do total).
  // Sem nenhum preço: tabela de QUANTIDADES (✓ / —, refeições por trabalhador e por tipo), sem "R$ 0,00".
  const comPrecoAlim = _algumPrecoRefeicao(empresa);
  const marcouAlim = (t, k) => !!(alimentacao?.[t.id] || {})[k];
  const semPrecoMarcada = comPrecoAlim && trabAlim.some(t => _TIPOS_REFEICAO.some(([k]) => marcouAlim(t, k) && _precoRefeicaoDoc(empresa, k) === null));

  // Registro fotográfico: fotos do dia + cupons de combustível + recebimentos + ocorrências do dia.
  // Fotos do dia: as do próprio RDO (aparelho de quem finalizou o dia) ou, sem elas (cópia da nuvem, RDO emitido
  // pelo painel), as da galeria da obra na mesma data.
  const galeriaDia = _fotosGaleriaDoDia(fotosObras, obra.id, data);
  const todasFotos = [];
  let fotosGaleriaForaDoLimite = 0;
  if (fotos && fotos.length) {
    // a mesma foto carimbada está na galeria (igual, ou já trocada pela URL da nuvem: aí vale a ordem das fotos deste RDO)
    const doRdo = galeriaDia.filter(x => String(x.origemRDO ?? "") === String(numero ?? "-"));
    fotos.forEach((f, i) => {
      const g = galeriaDia.find(x => x.foto === f) || (doRdo.length === fotos.length ? doRdo[i] : null);
      todasFotos.push({ src: f, tipo: "Obra", legenda: g ? _legendaFotoGaleria(g) : `Foto da obra ${i + 1}` });
    });
  } else {
    // foto de ocorrência do diário também vai para a galeria: não repete (ela já sai como "Ocorrência")
    const jaNaOcorrencia = g => (ocorrencias || []).some(o => o.foto && (o.foto === g.foto || (g.origemDiario && String(o.texto || "").trim().substring(0, 80) === String(g.legenda || "").trim())));
    const doDia = galeriaDia.filter(g => !jaNaOcorrencia(g));
    fotosGaleriaForaDoLimite = Math.max(0, doDia.length - _LIMITE_FOTOS_RDO);
    doDia.slice(0, _LIMITE_FOTOS_RDO).forEach(g => todasFotos.push({ src: g.foto || g.fotoUrl, tipo: "Obra", legenda: _legendaFotoGaleria(g) }));
  }
  abastDia.forEach(a => {
    if (!a.fotoCupom) return;
    const ativo = (ativos || []).find(x => mesmoId(x.id, a.ativoId));
    todasFotos.push({ src: a.fotoCupom, tipo: "Combustível", legenda: `${ativo?.nome || "Veículo"} — ${_brl(a.valor)} (${a.posto || "posto"})` });
  });
  if (Array.isArray(recebimentos)) {
    recebimentos.filter(r => mesmoId(r.obraId, obra.id) && r.data === data && r.foto).forEach(r => {
      todasFotos.push({ src: r.foto, tipo: "Recebimento", legenda: `${r.material} — ${r.qtd} (${r.conformidade || "Conforme"})` });
    });
  }
  (ocorrencias || []).forEach(o => {
    if (o.foto) todasFotos.push({ src: o.foto, tipo: "Ocorrência", legenda: `${(o.texto || "").substring(0, 50)}${o.texto && o.texto.length > 50 ? "…" : ""}` });
  });

  // Numeração das seções (as condicionais só contam quando aparecem)
  let nSec = 4;
  const secAlim = temAlim ? ++nSec : 0;
  const secOcor = ++nSec;
  const secFotos = todasFotos.length ? ++nSec : 0;

  const assinantes = [
    encarregado ? { nome: encarregado, cargo: "Encarregado responsável" } : null,
    empresa.responsavel && empresa.responsavel !== encarregado ? { nome: empresa.responsavel, cargo: "Responsável técnico" + (_registroSemRotulo(empresa.registro) ? " · " + _registroSemRotulo(empresa.registro) : "") } : null,
  ].filter(Boolean);
  if (!assinantes.length) assinantes.push({ nome: "", cargo: "Encarregado responsável" });
  assinantes.push({ nome: "Fiscalização", cargo: "Visto / Carimbo" });

  // As assinaturas nunca ficam órfãs numa folha em branco: o ÚLTIMO bloco de conteúdo do
  // documento leva a classe .junto ("nunca fica por último na página"); quando as assinaturas
  // não cabem, o paginador leva esse bloco (e o título da seção) junto para a página seguinte.
  // Sem fotos, o último bloco é o da seção Ocorrências; com fotos, é a última linha da grade.
  const ocorrenciasHTML = ocorrencias && ocorrencias.length > 0
    ? ocorrencias.map((o, i) => `<div class="bloco alerta${!todasFotos.length && i === ocorrencias.length - 1 ? " junto" : ""}"><span class="rotulo">${_escDoc(o.autor) || "—"}${o.ts ? " · " + _dataHoraDoc(o.ts) : ""}</span>${_quebrasDoc(o.texto || "")}</div>`).join("")
    : `<div class="vazio${todasFotos.length ? "" : " junto"}">Nenhuma ocorrência registrada.</div>`;
  // Fotos em linhas de 3 (uma grade por linha): a linha inteira muda de página junta e a última
  // linha fica com as assinaturas, sem tornar a grade toda indivisível.
  const linhasFotos = [];
  for (let i = 0; i < todasFotos.length; i += 3) linhasFotos.push(todasFotos.slice(i, i + 3));
  const fotosHTML = linhasFotos.map((linha, li) => `<div class="fotos linha${li === linhasFotos.length - 1 ? " junto" : ""}">${linha.map((f, k) => {
    const n = li * 3 + k + 1;
    return `<figure>${_imgDoc(f.src, "Foto " + n)}<figcaption><b>${f.tipo}</b> · ${_escDoc(f.legenda)}</figcaption></figure>`;
  }).join("")}</div>`).join("");

  // 5. Alimentação: quadro inteiro até 12 trabalhadores (título, cabeçalho, linhas e total nunca se separam; não
  // sobra 1 linha no pé da página). Mais que isso, divide por linhas com o cabeçalho repetido. A explicação do "✓"
  // fica na própria linha de total, nunca solta na página.
  const alimHTML = !temAlim ? "" : _inteiroSe(trabAlim.length <= 12, `
    <div class="sec">${secAlim}. Alimentação do dia${comPrecoAlim ? "" : " <small>quantidades registradas no dia</small>"}</div>
    <table class="quadro">
      <thead><tr><th style="width:32%">Trabalhador</th>${_TIPOS_REFEICAO.map(([, rot]) => `<th style="width:13%" class="${comPrecoAlim ? "num" : "centro"}">${rot}</th>`).join("")}<th style="width:16%" class="num">${comPrecoAlim ? "Total" : "Refeições"}</th></tr></thead>
      <tbody>
      ${trabAlim.length === 0 ? '<tr><td colspan="6" class="vazio">Sem refeições registradas</td></tr>' : trabAlim.map(t => {
        const a = alimentacao[t.id] || {};
        const cel = k => {
          if (!a[k]) return '<span class="txt-cinza">—</span>';
          if (!comPrecoAlim) return "<b>✓</b>";
          const p = _precoRefeicaoDoc(empresa, k);
          return p === null ? '<span class="txt-cinza">✓</span>' : _brl(p);
        };
        return `<tr><td>${_escDoc(t.nome)}</td>${_TIPOS_REFEICAO.map(([k]) => `<td class="${comPrecoAlim ? "num" : "centro"}">${cel(k)}</td>`).join("")}<td class="num"><b>${comPrecoAlim ? _brl(somaAlim(empresa, a)) : _qtdRefeicoes(a)}</b></td></tr>`;
      }).join("") + (comPrecoAlim
        ? `<tr class="total"><td colspan="5">Total do dia${semPrecoMarcada ? ' <span class="nota-total">· ✓ = refeição sem valor unitário, fora do total</span>' : ""}</td><td class="num">${_brl(totalAlimDia)}</td></tr>`
        : `<tr class="total"><td>Total do dia</td>${_TIPOS_REFEICAO.map(([k]) => `<td class="centro">${trabAlim.filter(t => marcouAlim(t, k)).length}</td>`).join("")}<td class="num">${trabAlim.reduce((s, t) => s + _qtdRefeicoes(alimentacao[t.id]), 0)}</td></tr>`)}
      </tbody>
    </table>`);

  const html = `<html><head><meta charset="UTF-8"><title>RDO ${numeroTxt} — ${_escDoc(obra.nome)}</title>
    <style>
      ${KM_PDF_PAGE_CSS}
      ${KM_PDF_CSS}
      .quadro tbody tr.total td { background: #eaf7ef; }
      .fotos.linha { margin-bottom: 6px; }
      .fotos.linha.junto { margin-bottom: 8px; }
      .km-quadro-inteiro { display: block; break-inside: avoid; page-break-inside: avoid; }
      .quadro tr.total .nota-total { font-weight: 400; font-size: 7pt; color: #555b61; margin-left: 2px; }
    </style></head><body>

    ${gerarHeaderHTML({ tipo: "Relatório Diário de Obra", numero, periodo: data, info_extra: `${obra.nome}${obra.local ? " · " + obra.local : ""} · Clima: ${clima || "—"}${encarregado ? " · Encarregado: " + encarregado : ""}`, empresa })}

    <div class="kpis">
      <div class="kpi"><b>${trabObra.length}</b><span>Efetivo</span></div>
      <div class="kpi ok"><b>${presentes}</b><span>Presentes${meias ? " · " + meias + " meia" + (meias > 1 ? "s" : "") : ""}</span></div>
      <div class="kpi erro"><b>${faltas}</b><span>Faltas${atestados ? " · " + atestados + " atestado" + (atestados > 1 ? "s" : "") : ""}</span></div>
      <div class="kpi"><b>${_horasDoc(totalHoras)}</b><span>Total de horas</span></div>
    </div>

    <div class="sec">1. Mão de obra <small>apropriação de custo direto</small></div>
    <table class="quadro compacto">
      <thead><tr><th style="width:5%" class="num">Nº</th><th style="width:27%">Nome</th><th style="width:20%">Cargo</th><th style="width:9%" class="centro">Entrada</th><th style="width:9%" class="centro">Saída</th><th style="width:8%" class="num">Horas</th><th style="width:10%" class="num">Extra ${adicionalHE(empresa)}%</th><th style="width:12%" class="centro">Situação</th></tr></thead>
      <tbody>
      ${trabObra.length === 0 ? '<tr><td colspan="8" class="vazio">Sem mão de obra registrada</td></tr>' : trabObra.map((t, i) => {
        const status = presencas[t.id] || "Sem registro";
        const presente = status === "Presente";
        const horas = horasDe(t);
        const he = extraDe(t);
        // Entrada e saída a partir das horas trabalhadas (7h de início + horas + 1h de almoço)
        const entrada = presente ? "07:00" : "—";
        let saida = "—";
        if (presente) {
          const saidaH = 7 + horas + 1;
          saida = String(Math.floor(saidaH)).padStart(2, "0") + ":" + String(Math.round((saidaH - Math.floor(saidaH)) * 60)).padStart(2, "0");
        }
        return `<tr><td class="num">${i + 1}</td><td>${_escDoc(t.nome)}</td><td>${_escDoc(t.cargo)}</td><td class="centro">${entrada}</td><td class="centro">${saida}</td><td class="num"><b>${_horasDoc(horas)}</b></td><td class="num ${he > 0 ? "txt-erro" : "txt-cinza"}">${he > 0 ? "<b>+" + _horasDoc(he) + "</b>" : "—"}</td><td class="centro ${_clsSituacao(status)}"><b>${status === "Meia" ? "Meia diária" : _escDoc(status)}</b></td></tr>`;
      }).join("") + `<tr class="total"><td colspan="5">Total do dia</td><td class="num">${_horasDoc(totalHoras)}</td><td class="num">${totalHE > 0 ? "+" + _horasDoc(totalHE) : "—"}</td><td class="centro">${presentes} de ${trabObra.length}</td></tr>`}
      </tbody>
    </table>

    ${ativosObra.length <= 6 ? '<div class="km-quadro-inteiro">' : ""}
    <div class="sec">2. Ativos e logística <small>maquinário e frota</small></div>
    <table class="quadro compacto">
      <thead><tr><th style="width:5%" class="num">Nº</th><th style="width:24%">Identificação</th><th style="width:12%">Placa</th><th style="width:17%">Tipo</th><th style="width:11%;text-align:right">Horímetro início</th><th style="width:11%;text-align:right">Horímetro fim</th><th style="width:8%" class="num">Horas</th><th style="width:12%" class="num">Combustível</th></tr></thead>
      <tbody>
      ${ativosObra.length === 0 ? '<tr><td colspan="8" class="vazio">Sem ativos nesta obra</td></tr>' : ativosObra.map((a, i) => {
        const abastA = abastDia.filter(x => mesmoId(x.ativoId, a.id));
        const totalAbast = abastA.reduce((s, x) => s + (parseFloat(x.valor) || 0), 0);
        const horim = horimetros?.[a.id] || null;
        const inicioH = horim ? _numDoc(horim.inicio, 1) : "—";
        const fimH = horim ? _numDoc(horim.fim, 1) : "—";
        const trabH = horim ? `<b>${_horasDoc(horim.horas)}</b>` : "—";
        return `<tr><td class="num">${i + 1}</td><td><b>${_escDoc(a.nome)}</b></td><td>${_escDoc(a.placa) || "—"}</td><td>${_escDoc(a.tipo)}</td><td class="num">${inicioH}</td><td class="num">${fimH}</td><td class="num">${trabH}</td><td class="num">${abastA.length ? _brl(totalAbast) : "—"}</td></tr>`;
      }).join("")}
      </tbody>
    </table>
    ${ativosObra.length <= 6 ? "</div>" : ""}

    ${abastDia.length > 0 ? `
    ${abastDia.length <= 6 ? '<div class="km-quadro-inteiro">' : ""}
    <div class="sec">2.1. Abastecimentos do dia</div>
    <table class="quadro">
      <thead><tr><th style="width:5%" class="num">Nº</th><th style="width:25%">Veículo</th><th style="width:20%">Posto</th><th style="width:10%" class="num">Litros</th><th style="width:12%" class="num">R$/litro</th><th style="width:14%" class="num">Valor</th><th style="width:14%;text-align:right">Km ou horímetro</th></tr></thead>
      <tbody>
      ${abastDia.map((a, i) => {
        const ativo = (ativos || []).find(x => mesmoId(x.id, a.ativoId));
        const litros = parseFloat(a.litros) || 0, valor = parseFloat(a.valor) || 0;
        return `<tr><td class="num">${i + 1}</td><td><b>${_escDoc(ativo?.nome) || "—"}</b>${ativo?.placa ? `<br/><span class="txt-cinza">${_escDoc(ativo.placa)}</span>` : ""}</td><td>${_escDoc(a.posto) || "—"}</td><td class="num">${_numDoc(litros, 1)}</td><td class="num">${litros > 0 ? _brl(valor / litros) : "—"}</td><td class="num"><b>${_brl(valor)}</b></td><td class="num">${_escDoc(a.km || a.horimetro) || "—"}</td></tr>`;
      }).join("")}
      <tr class="total"><td colspan="3">Total do dia</td><td class="num">${_numDoc(abastDia.reduce((s, a) => s + (parseFloat(a.litros) || 0), 0), 1)} L</td><td></td><td class="num">${_brl(abastDia.reduce((s, a) => s + (parseFloat(a.valor) || 0), 0))}</td><td></td></tr>
      </tbody>
    </table>
    ${abastDia.length <= 6 ? "</div>" : ""}
    ` : ""}

    ${pedidosDia.length <= 6 ? '<div class="km-quadro-inteiro">' : ""}
    <div class="sec">3. Materiais e insumos</div>
    <table class="quadro">
      <thead><tr><th style="width:12%" class="num">Pedido Nº</th><th style="width:36%">Material</th><th style="width:16%" class="num">Quantidade</th><th style="width:22%">Solicitante</th><th style="width:14%" class="centro">Situação</th></tr></thead>
      <tbody>
      ${pedidosDia.length === 0 ? '<tr><td colspan="5" class="vazio">Sem materiais ou insumos registrados neste dia</td></tr>' : pedidosDia.map(p => `<tr><td class="num"><b>${String(p.id).slice(-6)}</b></td><td>${_escDoc(p.material)}</td><td class="num">${_escDoc(fmtQtd(p.qtd))}</td><td>${_escDoc(p.enc) || "—"}</td><td class="centro ${_clsStatusPedido(p.status)}"><b>${_escDoc(p.status) || "—"}</b></td></tr>`).join("")}
      </tbody>
    </table>
    ${pedidosDia.length <= 6 ? "</div>" : ""}

    <div class="sec">4. Observações gerais</div>
    ${observacoes ? `<div class="bloco">${_quebrasDoc(observacoes)}</div>` : '<div class="vazio">Sem observações</div>'}

    ${alimHTML}

    <div class="sec">${secOcor}. Ocorrências técnicas do dia</div>
    ${ocorrenciasHTML}

    ${todasFotos.length ? `
    <div class="sec">${secFotos}. Registro fotográfico <small>${todasFotos.length} foto${todasFotos.length > 1 ? "s" : ""}${fotosGaleriaForaDoLimite ? ` · mais ${fotosGaleriaForaDoLimite} do dia na galeria da obra` : ""}</small></div>
    ${fotosHTML}
    ` : ""}

    ${gerarAssinaturasHTML({ empresa, assinantes })}
    ${gerarFooterHTML({ empresa, autor: encarregado })}
    </body></html>`;
  abrirOuBaixarHTML(html, `RDO-${numeroTxt}-${String(obra.nome || "obra").replace(/[^a-z0-9]/gi, "_").substring(0, 30)}.html`);
}


/* O RDO editado: só o que a pessoa mudou, por cima do RDO de agora. Com a janela aberta o encarregado fechava o dia, e gravar a cópia
   inteira de quando ela abriu apagava as presenças, as horas e o relato dele em todos os aparelhos. Observações mudadas dos dois
   lados: vale a mesma regra do fechamento do dia, o texto da pessoa fica e o relato do encarregado entra no fim. */
function rdoEditado(atual, aberto, form) {
  const novo = { ...atual, obraId: normId(atual.obraId) };
  ["clima", "observacoes", "encarregado"].forEach(k => { if (form[k] !== aberto[k]) novo[k] = form[k]; });
  if (form.observacoes !== aberto.observacoes && atual.observacoes !== aberto.observacoes)
    novo.observacoes = mesclarObservacoesRelato(form.observacoes, atual.observacoes, atual.relatoDia, aberto.relatoDia, aberto.observacoesGeradas);
  return novo;
}

export function TelaRDO({ obras, trabalhadores, ativos, abastecimentos, pedidos, historico, diario, usuario, empresa, rdosEmitidos, recebimentos = [], fotosObras = [], despesasAvulsas = [], movimentacoes = [], movEquip = [], produtividade = [], cronogramas = [], onBack, onEmitirRDO, onUpdateRDO, onRemoveRDO, podeCriarRdoDia = false, obraInicialId, diaInicial = "" }) {
  // podeCriarRdoDia: só o ADMINISTRADOR (dono da empresa) cria o RDO de um dia que o encarregado não fechou.
  // O gestor de escritório edita RDOs e gera o consolidado semanal, mas não cria RDO diário.
  // Vindo da prévia do Painel ("Abrir RDO completo"): já abre na obra e no dia do RDO escolhido
  const diaValido = /^\d{4}-\d{2}-\d{2}$/.test(String(diaInicial || "")) ? String(diaInicial) : "";
  const [obraId, setObraId] = useState(() => (obraInicialId != null && obras.find(o => mesmoId(o.id, obraInicialId))?.id) || obras[0]?.id || 1);
  const [data, setData] = useState(() => (diaValido && _brDeIso(diaValido)) || new Date().toLocaleDateString("pt-BR"));
  const [clima, setClima] = useState("Bom");
  const [observacoes, setObservacoes] = useState("");
  const [editandoRdo, setEditandoRdo] = useState(null);
  const [rdoAberto, setRdoAberto] = useState(null); // o RDO como estava quando a edição abriu
  const editarRdo = r => { setRdoAberto(r); setEditandoRdo(r); };
  const [fotoVer, setFotoVer] = useState(null); // foto fullscreen
  const [buscaDia, setBuscaDia] = useState(diaValido); // busca na lista: dia "AAAA-MM-DD" ("" = os mais recentes)
  const [rdoPrevia, setRdoPrevia] = useState(null); // RDO aberto na prévia (só leitura)

  // Lista mais nova para a confirmação do "Criar RDO deste dia" (o callback roda depois do clique)
  const rdosRef = useRef(rdosEmitidos);
  rdosRef.current = rdosEmitidos;
  const ultimaCriacaoRef = useRef(null); // { chave: "obra|dia", ts }: bloqueia 2º pedido enquanto a lista nova não chega

  const obra = obras.find(o => mesmoId(o.id, obraId));
  const isoData = _isoValidoDeBR(data); // "" enquanto a data digitada não é uma data válida
  const presencasDia = (isoData && historico[isoData]) || {};
  const ocorrenciasDia = _diarioDoDia(diario, obraId, data); // só o dia do RDO (antes entrava o diário inteiro da obra)

  // Só os RDOs da obra selecionada (mais recente primeiro); a numeração é por obra
  const rdosObra = rdosDaObra(rdosEmitidos, obraId).sort(_maisRecentePrimeiro);
  const proxNumero = proximoNumeroRDO(rdosEmitidos, obraId);
  const qtdRdosNoDia = {}; // dia ISO → quantos RDOs desta obra (> 1 = duplicado antigo)
  rdosObra.forEach(r => { const k = _isoRDO(r); if (k) qtdRdosNoDia[k] = (qtdRdosNoDia[k] || 0) + 1; });
  // Lista de baixo: com dia buscado, os RDOs desta obra naquele dia; sem busca, os 10 mais recentes
  const rdosLista = buscaDia ? rdosObra.filter(r => _isoRDO(r) === buscaDia) : rdosObra.slice(0, 10);

  // Um RDO por obra por dia: o do dia escolhido (duplicado antigo: mostra o mais recente e avisa)
  const rdosDoDia = rdosDoDiaObra(rdosEmitidos, obraId, isoData);
  const rdoDoDia = rdosDoDia[0] || null;
  const dataFutura = !!isoData && isoData > dataLocalIso();
  const podeCriar = !!podeCriarRdoDia && !!obra && !!isoData && !dataFutura && !rdoDoDia;

  // O RDO diário nasce do encarregado ao finalizar o dia. Aqui só o administrador cria o RDO de um dia SEM RDO
  // (hoje ou passado), uma única vez, com o próximo número da obra.
  const criarRDODoDia = () => {
    if (!podeCriar) return;
    const oId = obraId, iso = isoData, dataBR = _brDeIso(iso), obraNome = obra.nome;
    confirmar(`O encarregado não fechou este dia?\n\nO RDO Nº ${_nRDO(proxNumero)} será criado para ${obraNome} em ${dataBR}.`, () => {
      const chave = `${String(oId)}|${iso}`;
      const ult = ultimaCriacaoRef.current;
      if (ult && ult.chave === chave && Date.now() - ult.ts < 5000) return;
      if (rdosDoDiaObra(rdosRef.current, oId, iso).length > 0) return; // o dia ganhou RDO enquanto confirmava
      ultimaCriacaoRef.current = { chave, ts: Date.now() };
      const numero = proximoNumeroRDO(rdosRef.current, oId);
      onEmitirRDO({ id: Date.now(), numero, obraId: normId(oId), data: dataBR, dataIso: iso, encarregado: usuario?.nome, clima, observacoes, ts: Date.now() });
      setObservacoes("");
    });
  };

  // Excluir RDO: o administrador exclui qualquer um (só ele recria o RDO de um dia vazio). O gestor de
  // escritório só exclui a cópia repetida de um dia com MAIS de um RDO (o dia continua com o outro):
  // ele edita RDOs e gera o consolidado, mas não abre um dia sem RDO que só o administrador preenche.
  const excluirRDO = r => {
    const iso = _isoRDO(r);
    const outrosNoDia = () => (iso ? rdosDoDiaObra(rdosRef.current, r.obraId, iso).filter(x => !mesmoId(x.id, r.id)).length : 0);
    if (!podeCriarRdoDia && outrosNoDia() === 0) { alert("⚠️ Só o administrador exclui o RDO de um dia: o dia ficaria sem RDO e só ele cria outro."); return; }
    const aviso = outrosNoDia() > 0 ? "\n\nO dia continua com o outro RDO desta obra." : `\n\n${_brDeIso(iso) || r.data || "O dia"} fica sem RDO desta obra.`;
    confirmar(`Excluir RDO Nº ${_nRDO(r.numero)}?${aviso}`, () => {
      if (!podeCriarRdoDia && outrosNoDia() === 0) return; // o outro RDO do dia sumiu enquanto confirmava
      onRemoveRDO(r.id);
    });
  };

  // PDF de um RDO salvo (bloco do dia e cartões da lista)
  const baixarRDO = r => {
    const o = obras.find(x => mesmoId(x.id, r.obraId));
    if (!o) { alert("⚠️ Obra deste RDO não encontrada."); return; }
    const isoDt = _isoRDO(r);
    gerarPDFRDORabnt({
      numero: r.numero,
      obra: o,
      data: r.data,
      clima: r.clima || "Bom",
      observacoes: r.observacoes || "",
      presencas: r.presencas || historico[isoDt] || {},
      presencasDoRdo: Object.keys(r.presencas || {}).length > 0,
      trabalhadores, ativos, abastecimentos, pedidos,
      ocorrencias: _diarioDoDia(diario, r.obraId, r.data),
      encarregado: r.encarregado,
      empresa,
      horasTrabalhadas: r.horasTrabalhadas,
      horimetros: r.horimetros,
      fotos: r.fotos, // só existe no aparelho que finalizou o dia; sem elas, as fotos saem da galeria da obra
      alimentacao: r.alimentacao,
      totalAlimentacao: r.totalAlimentacao,
      recebimentos,
      fotosObras,
    });
  };

  // RDO Semanal Consolidado: junta todos os RDOs da semana atual da obra selecionada
  const emitirSemanal = (oId) => {
    try {
      const obraSel = obras.find(o => mesmoId(o.id, oId));
      if (!obraSel) {
        alert("⚠️ Obra não encontrada");
        return;
      }
      const hoje = new Date();
      const dia = hoje.getDay();
      const seg = new Date(hoje); seg.setDate(hoje.getDate() - (dia === 0 ? 6 : dia - 1)); seg.setHours(0, 0, 0, 0);
      const sex = new Date(seg); sex.setDate(seg.getDate() + 6); sex.setHours(23, 59, 59, 999);

      const isoDe = r => r.dataIso || _isoDeBR(r.data); // "YYYY-MM-DD" do RDO (dataIso ou a data DD/MM/AAAA)
      let rdosSem = (rdosEmitidos || []).filter(r => {
        const dt = _dataLocalDoc(isoDe(r)); // local: new Date("YYYY-MM-DD") lia em UTC e jogava a segunda-feira no domingo
        return mesmoId(r.obraId, oId) && dt && dt >= seg && dt <= sex;
      });

      let modoFallback = false;
      if (rdosSem.length === 0) {
        const todosObra = (rdosEmitidos || []).filter(r => mesmoId(r.obraId, oId));
        if (todosObra.length === 0) {
          alert("⚠️ Sem RDOs para esta obra ainda.\n\nObra: " + obraSel.nome + "\n\nFinalize pelo menos 1 dia de obra (RDO) para gerar o relatório semanal.");
          return;
        }
      // Pega os últimos 7 RDOs por data (descendente) e devolve em ordem crescente pra exibição
      rdosSem = todosObra
        .sort((a, b) => isoDe(b).localeCompare(isoDe(a)))
        .slice(0, 7)
        .reverse();
      modoFallback = true;
    }

    // Calcula totais
    let totalPres = 0, totalFalt = 0, totalAtest = 0, totalHE = 0;
    const trabPres = {}; // { trabId: { presentes, faltas, atestados, horas, alimentacao } }
    rdosSem.forEach(r => {
      const pres = r.presencas || {};
      Object.entries(pres).forEach(([tid, st]) => {
        if (!trabPres[tid]) trabPres[tid] = { p: 0, meia: 0, f: 0, a: 0, horas: 0, alimentacao: 0, refeicoes: 0 };
        // "Meia" ficava FORA deste if/else: meia diária não contava em nada — nem presença,
        // nem horas, nem alimentação — e o custo da semana saía menor do que foi.
        if (st === "Presente" || st === "Meia") {
          const jornada = jornadaDoDia(empresa, isoDe(r));
          if (st === "Meia") { trabPres[tid].meia++; totalPres += 0.5; } else { trabPres[tid].p++; totalPres++; }
          trabPres[tid].horas += st === "Meia" ? jornada / 2 : (Number(r.horasTrabalhadas?.[tid]) || jornada);
          // Alimentação só de quem ficou o dia inteiro, como no RDO do dia e em Custos: com a meia aqui, a semana dava mais que a soma dos dias
          const ali = st === "Presente" ? (r.alimentacao || {})[tid] || {} : {};
          trabPres[tid].alimentacao += somaAlim(empresa, ali); // só o que tem preço configurado (sem valor inventado)
          trabPres[tid].refeicoes += _qtdRefeicoes(ali); // quantidade marcada (vale mesmo sem preço configurado)
        }
        else if (st === "Falta") { trabPres[tid].f++; totalFalt++; }
        else if (st === "Atestado") { trabPres[tid].a++; totalAtest++; }
      });
      totalHE += (r.totalHE || 0);
      // Alimentação da semana: NÃO soma r.totalAlimentacao (campo gravado na emissão); sai de somaFreq, calculada das marcações (abaixo)
    });

    // Em modo fallback, ajusta seg/sex pras datas dos RDOs encontrados
    let segReal = seg, sexReal = sex;
    if (modoFallback && rdosSem.length > 0) {
      const datasRdos = rdosSem.map(r => _dataLocalDoc(isoDe(r))).filter(Boolean).map(d => d.getTime());
      if (datasRdos.length > 0) {
        segReal = new Date(Math.min(...datasRdos)); segReal.setHours(0, 0, 0, 0);
        sexReal = new Date(Math.max(...datasRdos)); sexReal.setHours(23, 59, 59, 999);
      }
    }

    // ⛽ Combustível do período
    const abastSemana = (abastecimentos || []).filter(a => {
      if (!mesmoId(a.obraId, oId)) return false;
      try {
        const [d, m, y] = (a.data || "").split("/");
        const dt = new Date(parseInt(y), parseInt(m) - 1, parseInt(d));
        return dt >= segReal && dt <= sexReal;
      } catch { return false; }
    });
    const totalCombustivel = abastSemana.reduce((s, a) => s + (parseFloat(a.valor) || 0), 0);
    const totalLitros = abastSemana.reduce((s, a) => s + (parseFloat(a.litros) || 0), 0);

    // Por veículo
    const ativosObraSel = (ativos || []).filter(a => mesmoId(a.obraId, oId));
    const combPorVeic = ativosObraSel.map(a => {
      const aa = abastSemana.filter(x => mesmoId(x.ativoId, a.id));
      return {
        ativo: a,
        gasto: aa.reduce((s, x) => s + (parseFloat(x.valor) || 0), 0),
        litros: aa.reduce((s, x) => s + (parseFloat(x.litros) || 0), 0),
        qtd: aa.length,
      };
    }).filter(v => v.gasto > 0);

    // Período pelo calendário (ordenar "DD/MM/AAAA" como texto errava a virada de mês)
    const rdosOrdenados = [...rdosSem].sort((a, b) => isoDe(a).localeCompare(isoDe(b)));
    const periodo = rdosOrdenados.length ? `${rdosOrdenados[0].data} a ${rdosOrdenados[rdosOrdenados.length - 1].data}` : "";

    // 📷 FOTOS do período
    const fotosSem = (fotosObras || []).filter(f => {
      if (!mesmoId(f.obraId, oId)) return false;
      try {
        const [d, m, y] = (f.data || "").split("/");
        const dt = new Date(parseInt(y), parseInt(m) - 1, parseInt(d));
        return dt >= segReal && dt <= sexReal;
      } catch { return false; }
    }).sort((a, b) => _isoFotoGaleria(a).localeCompare(_isoFotoGaleria(b)) || _minutosDoc(a.hora) - _minutosDoc(b.hora) || (Number(a.numero) || 0) - (Number(b.numero) || 0)); // ordem do dia e da hora (a galeria guarda a mais nova primeiro)

    if (fotosSem.some(f => f.fotoPath && !f.foto)) {
      alert("As fotos deste relatório ainda não terminaram de carregar. Aguarde o carregamento com a internet conectada e tente gerar o PDF novamente.");
      return;
    }

    // 📦 PEDIDOS do período
    const pedidosSem = (pedidos || []).filter(p => {
      if (!mesmoId(p.obraId, oId)) return false;
      try {
        const [d, m, y] = (p.dataSolicitacao || p.data || "").split("/");
        const dt = new Date(parseInt(y), parseInt(m) - 1, parseInt(d));
        return dt >= segReal && dt <= sexReal;
      } catch { return false; }
    });
    const pedAprov = pedidosSem.filter(p => p.status === "Aprovado");
    const pedAguard = pedidosSem.filter(p => p.status === "Aguardando");
    const pedNeg = pedidosSem.filter(p => p.status === "Negado");

    // 💸 DESPESAS avulsas do período
    const despesasSem = (despesasAvulsas || []).filter(d => {
      if (!mesmoId(d.obraId, oId)) return false;
      try {
        const [dia, m, y] = (d.data || "").split("/");
        const dt = new Date(parseInt(y), parseInt(m) - 1, parseInt(dia));
        return dt >= segReal && dt <= sexReal;
      } catch { return false; }
    });
    const totalDespesas = despesasSem.reduce((s, d) => s + (parseFloat(d.valor) || 0), 0);

    // 📋 DIÁRIO do período
    const diarioSem = (diario || []).filter(d => {
      if (!mesmoId(d.obraId, oId)) return false;
      const dt = new Date(d.ts || 0);
      return dt >= segReal && dt <= sexReal;
    });

    // 🔄 MOVIMENTAÇÕES do período (pessoal e equipamento)
    const movPessSem = (movimentacoes || []).filter(m => {
      const dt = new Date(m.ts || 0);
      const envolvida = mesmoId(m.obraOrigem, oId) || mesmoId(m.obraDestino, oId);
      return envolvida && dt >= segReal && dt <= sexReal;
    });
    const movEquipSem = (movEquip || []).filter(m => {
      const dt = new Date(m.ts || 0);
      const envolvida = mesmoId(m.obraOrigemId, oId) || mesmoId(m.obraDestinoId, oId);
      return envolvida && dt >= segReal && dt <= sexReal;
    });

    // 📈 PRODUTIVIDADE do período
    const prodSem = (produtividade || []).filter(p => {
      if (!mesmoId(p.obraId, oId)) return false;
      const dt = new Date(p.ts || 0);
      return dt >= segReal && dt <= sexReal;
    });
    const prodTotal = {};
    prodSem.forEach(p => {
      const k = `${p.tipo}|${p.unidade}`;
      prodTotal[k] = (prodTotal[k] || 0) + (numeroBR(p.qtd) || 0);
    });

    // TESTE 1: contadores acumulados simples
    var totalRdosObra = 0;
    var totalPedidosObra = 0;
    for (var i = 0; i < (rdosEmitidos || []).length; i++) {
      if (mesmoId(rdosEmitidos[i].obraId, oId)) totalRdosObra++;
    }
    for (var i = 0; i < (pedidos || []).length; i++) {
      if (mesmoId(pedidos[i].obraId, oId)) totalPedidosObra++;
    }

    // Linhas da tabela de frequência (só trabalhadores ainda cadastrados) e os totais que fecham com elas
    const linhasFreq = Object.entries(trabPres).map(([tid, st]) => {
      const t = trabalhadores.find(x => mesmoId(x.id, tid));
      if (!t) return null;
      // Pelas mesmas regras da folha (lib/folha.js, com teste). A conta antiga era
      // (presentes + atestados) × t.diaria: pagava atestado a quem a ficha NÃO paga
      // (diarista, por padrão), dava R$ 0,00 para quem tem salário mensal (sem t.diaria)
      // e ignorava a meia diária.
      const custo = custoMaoDeObra({ presentes: st.p, meias: st.meia, atestados: st.a }, t);
      return { t, st, aPagar: custo.total, semValor: custo.semValor, diasPagos: custo.dias };
    }).filter(Boolean);
    const somaFreq = linhasFreq.reduce((s, l) => ({ p: s.p + l.st.p, meia: s.meia + (l.st.meia || 0), f: s.f + l.st.f, a: s.a + l.st.a, horas: s.horas + l.st.horas, alimentacao: s.alimentacao + l.st.alimentacao, refeicoes: s.refeicoes + (l.st.refeicoes || 0), aPagar: s.aPagar + l.aPagar, semValor: s.semValor + (l.semValor ? 1 : 0) }), { p: 0, meia: 0, f: 0, a: 0, horas: 0, alimentacao: 0, refeicoes: 0, aPagar: 0, semValor: 0 });
    // Sem nenhum preço de refeição configurado: a coluna mostra a QUANTIDADE de refeições (nunca "R$ 0,00")
    const comPrecoAlim = _algumPrecoRefeicao(empresa);

    // 💰 CUSTO consolidado da semana — mesma fonte da tabela de frequência, para o "Resumo financeiro" bater com o quadro:
    // mão de obra = (presenças + atestados) × diária; alimentação = refeições marcadas nos RDOs × preço configurado
    // (não o campo gravado r.totalAlimentacao, que na demonstração era um valor fixo por presente e divergia da tabela).
    // Meia diária aparece como 0,5 dia, do mesmo jeito que na folha
    const _dias = n => (n % 1 ? n.toFixed(1).replace(".", ",") : String(n));
    const custoMaoObra = somaFreq.aPagar;
    const totalAlimentacao = somaFreq.alimentacao;
    const custoTotalSem = custoMaoObra + totalAlimentacao + totalCombustivel + totalDespesas;

    const html = `<html><head><meta charset="UTF-8"><title>RDO Semanal - ${_escDoc(obraSel.nome)}</title>
      <style>
        ${KM_PDF_PAGE_CSS}
        ${KM_PDF_CSS}
        .quadro tbody tr.total td { background: #eaf7ef; }
        .selos { margin: 0 0 6px; }
        .selos .selo { margin-right: 6px; }
        .sec + .nota.junto { margin: 0 0 4px; }
        .km-quadro-inteiro { display: block; break-inside: avoid; page-break-inside: avoid; }
      </style></head><body>

      ${gerarHeaderHTML({ tipo: "RDO Semanal Consolidado", periodo, info_extra: `${obraSel.nome}${obraSel.local ? " · " + obraSel.local : ""} · ${rdosSem.length} dia(s)${modoFallback ? " · últimos RDOs emitidos (nenhum na semana atual)" : ""}`, empresa })}

      <div class="sec">Indicadores da semana</div>
      <div class="kpis">
        <div class="kpi ok"><b>${String(totalPres).replace(".", ",")}</b><span>Presenças (homens-dia)</span></div>
        <div class="kpi erro"><b>${totalFalt}</b><span>Faltas · ${totalAtest} atestado${totalAtest === 1 ? "" : "s"}</span></div>
        <div class="kpi alerta"><b>${_horasDoc(totalHE)}</b><span>Horas extras (${adicionalHE(empresa)}%)</span></div>
        <div class="kpi"><b>${fotosSem.length}</b><span>Fotos registradas</span></div>
      </div>

      <div class="sec">Frequência e custos por trabalhador</div>
      <div class="nota junto">Presente, Falta e Atestado = dias no período. A pagar = dias pagos (presença 1, meia 0,5, atestado se a ficha paga) × diária; salário fixo = salário ÷ 30 por dia. É o custo da semana na obra; o valor do pagamento é o da Folha de Pagamento. ${comPrecoAlim ? "Alimentação = refeições marcadas nos RDOs com valor unitário cadastrado." : "Refeições = quantidade marcada nos RDOs do período."}</div>
      <table class="quadro compacto">
        <thead><tr><th style="width:25%">Nome</th><th style="width:18%">Cargo</th><th style="width:9%" class="num">Presente</th><th style="width:7%" class="num">Falta</th><th style="width:9%" class="num">Atestado</th><th style="width:7%" class="num">Horas</th><th style="width:12%" class="num">${comPrecoAlim ? "Alimentação" : "Refeições"}</th><th style="width:13%" class="num">A pagar</th></tr></thead>
        <tbody>
        ${linhasFreq.length === 0 ? '<tr><td colspan="8" class="vazio">Sem presenças registradas nos RDOs do período</td></tr>' : linhasFreq.map(({ t, st, aPagar }) => `<tr><td><b>${_escDoc(t.nome)}</b></td><td>${_escDoc(t.cargo)}</td><td class="num txt-ok"><b>${_dias(st.p + (st.meia || 0) * 0.5)}</b></td><td class="num ${st.f ? "txt-erro" : "txt-cinza"}">${st.f}</td><td class="num ${st.a ? "txt-alerta" : "txt-cinza"}">${st.a}</td><td class="num">${_horasDoc(st.horas)}</td><td class="num">${comPrecoAlim ? _brl(st.alimentacao) : (st.refeicoes || 0)}</td><td class="num"><b>${_brl(aPagar)}</b></td></tr>`).join("") + `<tr class="total"><td colspan="2">Total da semana</td><td class="num">${_dias(somaFreq.p + somaFreq.meia * 0.5)}</td><td class="num">${somaFreq.f}</td><td class="num">${somaFreq.a}</td><td class="num">${_horasDoc(somaFreq.horas)}</td><td class="num">${comPrecoAlim ? _brl(somaFreq.alimentacao) : somaFreq.refeicoes}</td><td class="num">${_brl(somaFreq.aPagar)}</td></tr>`}
        </tbody>
      </table>

      ${prodSem.length > 0 ? _inteiroSe(Object.keys(prodTotal).length <= 6, `
      <div class="sec">Produtividade executada</div>
      <table class="quadro">
        <thead><tr><th style="width:60%">Serviço</th><th style="width:20%" class="num">Quantidade</th><th style="width:20%">Unidade</th></tr></thead>
        <tbody>${Object.entries(prodTotal).map(([k, total]) => { const [tipo, un] = k.split("|"); return `<tr><td><b>${_escDoc(tipo)}</b></td><td class="num txt-ok"><b>${_numDoc(total, 1)}</b></td><td>${_escDoc(un)}</td></tr>`; }).join("")}</tbody>
      </table>
      `) : ""}

      <div class="sec">Atividades por dia</div>
      <table class="quadro">
        <thead><tr><th style="width:13%">Data</th><th style="width:9%" class="num">RDO Nº</th><th style="width:20%">Encarregado</th><th style="width:12%">Clima</th><th style="width:46%">Observações</th></tr></thead>
        <tbody>${rdosOrdenados.length === 0 ? '<tr><td colspan="5" class="vazio">Sem registros</td></tr>' : rdosOrdenados.map(r => `<tr><td><b>${_escDoc(r.data)}</b></td><td class="num">${String(r.numero ?? "").padStart(3, "0")}</td><td>${_escDoc(r.encarregado) || "—"}</td><td>${_escDoc(r.clima) || "—"}</td><td>${r.observacoes ? _quebrasDoc(r.observacoes) : "—"}</td></tr>`).join("")}</tbody>
      </table>

      ${diarioSem.length > 0 ? _inteiroSe(diarioSem.length <= 6, `
      <div class="sec">Anotações do diário</div>
      <table class="quadro">
        <thead><tr><th style="width:13%">Data</th><th style="width:22%">Autor</th><th style="width:65%">Anotação</th></tr></thead>
        <tbody>${diarioSem.sort((a, b) => a.ts - b.ts).map(d => `<tr><td>${new Date(d.ts).toLocaleDateString("pt-BR")}</td><td>${_escDoc(d.autor) || "—"}</td><td>${d.texto ? _quebrasDoc(d.texto) : "—"}</td></tr>`).join("")}</tbody>
      </table>
      `) : ""}

      ${pedidosSem.length > 0 ? _inteiroSe(pedidosSem.length <= 6, `
      <div class="sec">Pedidos de material <small>${pedidosSem.length} no período</small></div>
      <div class="selos"><span class="selo ok">${pedAprov.length} aprovado${pedAprov.length !== 1 ? "s" : ""}</span><span class="selo alerta">${pedAguard.length} aguardando</span><span class="selo erro">${pedNeg.length} negado${pedNeg.length !== 1 ? "s" : ""}</span></div>
      <table class="quadro">
        <thead><tr><th style="width:10%" class="num">Nº</th><th style="width:13%">Data</th><th style="width:33%">Material</th><th style="width:14%" class="num">Quantidade</th><th style="width:16%">Marca</th><th style="width:14%" class="centro">Situação</th></tr></thead>
        <tbody>${pedidosSem.sort((a, b) => (a.ts || 0) - (b.ts || 0)).map(p => `<tr><td class="num"><b>${String(p.id).slice(-6)}</b></td><td>${_escDoc(p.dataSolicitacao || p.data) || "—"}</td><td><b>${_escDoc(p.material) || "—"}</b></td><td class="num">${p.qtd ? _escDoc(fmtQtd(p.qtd)) : "—"}</td><td>${_escDoc(p.marca) || "—"}</td><td class="centro ${_clsStatusPedido(p.status)}"><b>${_escDoc(p.status) || "—"}</b></td></tr>`).join("")}</tbody>
      </table>
      `) : ""}

      ${movPessSem.length > 0 ? _inteiroSe(movPessSem.length <= 6, `
      <div class="sec">Movimentações de pessoal <small>${movPessSem.length} no período</small></div>
      <table class="quadro">
        <thead><tr><th style="width:12%">Data</th><th style="width:22%">Trabalhador</th><th style="width:28%">Origem → Destino</th><th style="width:24%">Motivo</th><th style="width:14%" class="centro">Situação</th></tr></thead>
        <tbody>${movPessSem.map(m => { const oOrig = obras.find(o => mesmoId(o.id, m.obraOrigem))?.nome || "—"; const oDest = obras.find(o => mesmoId(o.id, m.obraDestino))?.nome || "—"; return `<tr><td>${_escDoc(m.data) || "—"}</td><td><b>${_escDoc(m.trabNome) || "—"}</b></td><td>${_escDoc(oOrig)} → ${_escDoc(oDest)}</td><td>${_escDoc(m.motivo) || "—"}</td><td class="centro">${_escDoc(m.status) || "—"}</td></tr>`; }).join("")}</tbody>
      </table>
      `) : ""}
      ${movEquipSem.length > 0 ? _inteiroSe(movEquipSem.length <= 6, `
      <div class="sec">Movimentações de equipamentos <small>${movEquipSem.length} no período</small></div>
      <table class="quadro">
        <thead><tr><th style="width:12%">Data</th><th style="width:22%">Item</th><th style="width:28%">Origem → Destino</th><th style="width:24%">Motivo</th><th style="width:14%" class="centro">Situação</th></tr></thead>
        <tbody>${movEquipSem.map(m => `<tr><td>${_escDoc(m.dataSolicitacao || m.data) || "—"}</td><td><b>${_escDoc(m.itemNome) || "—"}</b></td><td>${_escDoc(m.obraOrigemNome) || "—"} → ${_escDoc(m.obraDestinoNome) || "—"}</td><td>${_escDoc(m.motivo) || "—"}</td><td class="centro">${_escDoc(m.status) || "—"}</td></tr>`).join("")}</tbody>
      </table>
      `) : ""}

      ${despesasSem.length > 0 ? _inteiroSe(despesasSem.length <= 6, `
      <div class="sec">Despesas avulsas</div>
      <table class="quadro">
        <thead><tr><th style="width:13%">Data</th><th style="width:22%">Categoria</th><th style="width:47%">Descrição</th><th style="width:18%" class="num">Valor</th></tr></thead>
        <tbody>${despesasSem.map(d => `<tr><td>${_escDoc(d.data) || "—"}</td><td>${_escDoc(d.categoria) || "—"}</td><td>${_escDoc(d.descricao) || "—"}</td><td class="num"><b>${_brl(d.valor)}</b></td></tr>`).join("")}<tr class="total"><td colspan="3">Total das despesas avulsas</td><td class="num">${_brl(totalDespesas)}</td></tr></tbody>
      </table>
      `) : ""}

      ${combPorVeic.length > 0 ? _inteiroSe(combPorVeic.length <= 6, `
      <div class="sec">Combustível por veículo</div>
      <table class="quadro">
        <thead><tr><th style="width:30%">Veículo</th><th style="width:14%">Placa</th><th style="width:18%" class="num">Abastecimentos</th><th style="width:16%" class="num">Litros</th><th style="width:22%" class="num">Valor</th></tr></thead>
        <tbody>${combPorVeic.map(v => `<tr><td><b>${_escDoc(v.ativo.nome)}</b></td><td>${_escDoc(v.ativo.placa) || "—"}</td><td class="num">${v.qtd}</td><td class="num">${_numDoc(v.litros, 1)} L</td><td class="num"><b>${_brl(v.gasto)}</b></td></tr>`).join("")}<tr class="total"><td colspan="2">Total do período</td><td class="num">${combPorVeic.reduce((s, v) => s + v.qtd, 0)}</td><td class="num">${_numDoc(combPorVeic.reduce((s, v) => s + v.litros, 0), 1)} L</td><td class="num">${_brl(combPorVeic.reduce((s, v) => s + v.gasto, 0))}</td></tr></tbody>
      </table>
      `) : ""}

      ${fotosSem.length > 0 ? `
      <div class="sec">Registro fotográfico <small>${fotosSem.length > 24 ? `24 de ${fotosSem.length} fotos · as demais na galeria da obra` : `${fotosSem.length} foto${fotosSem.length > 1 ? "s" : ""}`}</small></div>
      <div class="fotos f4">
        ${fotosSem.slice(0, 24).map(f => { const leg = _semEmojiDoc(f.legenda); return `<figure>${_imgDoc(f.foto || f.fotoUrl)}<figcaption><b>#${String(f.numero || 0).padStart(3, "0")}</b> · ${_escDoc(f.data) || "—"} ${_escDoc(f.hora || "")}${leg ? `<br/>${_escDoc(leg.length > 80 ? leg.slice(0, 79) + "…" : leg)}` : ""}</figcaption></figure>`; }).join("")}
      </div>
      ` : ""}

      <div class="km-quadro-inteiro">
      <div class="sec">Acumulado da obra</div>
      <table class="quadro">
        <thead><tr><th style="width:70%">Indicador</th><th style="width:30%" class="num">Total</th></tr></thead>
        <tbody><tr><td>Total de RDOs emitidos</td><td class="num"><b>${totalRdosObra}</b></td></tr><tr><td>Total de pedidos da obra</td><td class="num"><b>${totalPedidosObra}</b></td></tr></tbody>
      </table>
      </div>

      <div class="km-quadro-inteiro">
      <div class="sec">Resumo financeiro da semana</div>
      <table class="quadro">
        <thead><tr><th style="width:70%">Item</th><th style="width:30%" class="num">Valor</th></tr></thead>
        <tbody>
          <tr><td><b>Mão de obra</b>${somaFreq.semValor ? ` <span class="txt-alerta">(${somaFreq.semValor} sem diária/salário na ficha)</span>` : ""}</td><td class="num">${_brl(custoMaoObra)}</td></tr>
          <tr><td><b>Alimentação</b>${comPrecoAlim ? "" : ` <span class="txt-cinza">· ${somaFreq.refeicoes} refeiç${somaFreq.refeicoes === 1 ? "ão" : "ões"}, sem valor unitário</span>`}</td><td class="num">${comPrecoAlim ? _brl(totalAlimentacao) : "—"}</td></tr>
          <tr><td><b>Combustível</b></td><td class="num">${_brl(totalCombustivel)}</td></tr>
          <tr><td><b>Despesas avulsas</b></td><td class="num">${_brl(totalDespesas)}</td></tr>
          <tr class="total"><td>Total da semana</td><td class="num">${_brl(custoTotalSem)}</td></tr>
        </tbody>
      </table>
      </div>

      ${gerarAssinaturasHTML({ empresa, autor: empresa.responsavel })}
      ${gerarFooterHTML({ empresa, autor: empresa.responsavel })}
    </body></html>`;

      abrirOuBaixarHTML(html, "RDO-Semanal-" + obraSel.nome.replace(/[^a-z0-9]/gi, "_").substring(0, 25) + "-" + periodo.replace(/\//g, "-").replace(/\s/g, ""));
    } catch (err) {
      console.error("Erro RDO Semanal:", err);
      alert("❌ ERRO no RDO Semanal:\n\n" + (err && err.message ? err.message : err) + "\n\nLinha: " + (err && err.stack ? err.stack.split("\n")[1] : "?"));
    }
  };

  const trabObra = trabalhadores.filter(t => mesmoId(t.obraId, obraId));
  const presentes = trabObra.filter(t => veioTrabalhar(presencasDia[t.id])).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="RDO ABNT" sub="Relatório Diário Auditável" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <label style={labelS}>Obra</label>
        <select value={obraId} onChange={e => setObraId(normId(e.target.value))} style={selS}>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        <label style={labelS}>Data do RDO</label>
        <input value={data} onChange={e => setData(e.target.value)} placeholder="DD/MM/AAAA" style={inputS} />

        {/* RDO do dia: no máximo UM por obra por dia. Existe → mostra o RDO (PDF / Editar), sem criar outro;
            não existe → só o administrador tem "Criar RDO deste dia" (ação secundária, só para hoje ou dia passado). */}
        <div data-rdo-dia={rdoDoDia ? "existe" : "nenhum"} style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 6, boxShadow: T.sombra, borderLeft: `4px solid ${rdoDoDia ? (rdoDoDia.autoGerado ? GREEN : BLUE) : T.borda}` }}>
          <div style={{ fontSize: 10, color: T.texto2, fontWeight: 800, letterSpacing: 0.6, marginBottom: 4 }}>RDO DESTE DIA{isoData ? ` · ${_brDeIso(isoData)}` : ""}</div>
          {rdoDoDia ? (
            <>
              <div style={{ fontWeight: 800, color: T.titulo, fontSize: 16 }}>
                RDO Nº {_nRDO(rdoDoDia.numero)} de {_brDeIso(isoData).slice(0, 5)}
                {rdoDoDia.autoGerado && <span style={{ fontSize: 10, color: GREEN, fontWeight: 800, marginLeft: 8 }}>⚡ AUTO</span>}
              </div>
              <div style={{ fontSize: 12, color: T.texto2, marginTop: 2 }}>emitido por {rdoDoDia.encarregado || "—"}{rdoDoDia.clima ? ` · clima ${rdoDoDia.clima}` : ""}</div>
              {rdosDoDia.length > 1 && (
                <div style={{ background: T.avisoFundo, color: T.avisoTexto, borderRadius: 8, padding: "6px 10px", fontSize: 11, fontWeight: 700, marginTop: 8 }}>
                  ⚠️ Dia com mais de um RDO: Nº {rdosDoDia.map(r => _nRDO(r.numero)).join(", ")}. Confira na lista abaixo e decida qual manter.
                </div>
              )}
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button type="button" onClick={() => baixarRDO(rdoDoDia)} style={{ flex: 1, background: GOLD, color: "#fff", border: "none", borderRadius: 10, padding: "10px 12px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}>📄 Baixar PDF</button>
                <button type="button" onClick={() => editarRdo(rdoDoDia)} style={{ flex: 1, background: BLUE, color: "#fff", border: "none", borderRadius: 10, padding: "10px 12px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}><IconeLapis tam={14} /> Editar</button>
              </div>
            </>
          ) : (
            <>
              <div style={{ fontWeight: 800, color: T.titulo, fontSize: 15 }}>Nenhum RDO desta obra neste dia</div>
              {!isoData ? (
                <div style={{ fontSize: 12, color: T.texto2, marginTop: 4 }}>Informe a data no formato DD/MM/AAAA.</div>
              ) : !podeCriarRdoDia ? (
                <div data-rdo-sem-criar="1" style={{ fontSize: 12, color: T.texto2, marginTop: 4 }}>O RDO sai do fechamento do encarregado; só o administrador cria o RDO de um dia sem fechamento.</div>
              ) : dataFutura ? (
                <div style={{ fontSize: 12, color: T.texto2, marginTop: 4 }}>Data futura: o RDO só pode ser criado no próprio dia ou depois.</div>
              ) : (
                <>
                  <div style={{ fontSize: 12, color: T.texto2, marginTop: 4, marginBottom: 10 }}>O RDO diário nasce quando o encarregado finaliza o dia. Se ele não fechou este dia, crie o RDO aqui (uma vez só).</div>
                  <label style={labelS}>Condição climática</label>
                  <select value={clima} onChange={e => setClima(e.target.value)} style={selS}>
                    <option>Bom</option><option>Nublado</option><option>Chuva leve</option><option>Chuva forte</option><option>Vento forte</option><option>Calor extremo</option>
                  </select>
                  <label style={labelS}>Observações gerais (opcional)</label>
                  <textarea value={observacoes} onChange={e => setObservacoes(e.target.value)} rows={3} placeholder="Ex: serviço de alvenaria conforme cronograma..." style={{ ...inputS, resize: "none", fontFamily: "inherit" }} />
                  <button type="button" onClick={criarRDODoDia} disabled={!podeCriar} style={{ background: "transparent", color: T.contorno, border: `1.5px solid ${T.contorno}`, borderRadius: 10, padding: "8px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>＋ Criar RDO deste dia</button>
                </>
              )}
            </>
          )}
        </div>
        <div style={{ fontSize: 11, color: T.texto2, margin: "0 2px 12px" }}>Nesta obra: {rdosObra.length} RDO(s) já emitidos · próximo Nº {_nRDO(proxNumero)}</div>

        <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>📋 Conteúdo do RDO</div>
          <div style={{ fontSize: 12, color: T.texto2 }}>
            <div style={{ padding: "4px 0", borderBottom: `1px solid ${T.borda}` }}>👷 Mão de obra: <b>{trabObra.length}</b> ({presentes} presentes)</div>
            <div style={{ padding: "4px 0", borderBottom: `1px solid ${T.borda}` }}>🚜 Ativos: <b>{ativos.filter(a => mesmoId(a.obraId, obraId)).length}</b></div>
            <div style={{ padding: "4px 0", borderBottom: `1px solid ${T.borda}` }}>📦 Pedidos do dia: <b>{pedidos.filter(p => mesmoId(p.obraId, obraId) && p.data === data).length}</b></div>
            <div style={{ padding: "4px 0" }}>📌 Ocorrências: <b>{ocorrenciasDia.length}</b></div>
          </div>
        </div>

        <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 8, fontSize: 14 }}>🏢 Empresa Emissora</div>
          <div style={{ fontSize: 11, color: T.texto2 }}>
            <div><b>{empresa.razaoSocial}</b></div>
            <div>CNPJ: {empresa.cnpj}</div>
            <div>Resp. Técnico: {empresa.responsavel}</div>
            <div>{empresa.telefone} • {empresa.email}</div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button onClick={() => emitirSemanal(obraId)} style={{ flex: 1, background: NAVY, color: "#fff", border: "none", borderRadius: 10, padding: "10px 12px", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>📅 RDO Semanal Consolidado</button>
        </div>

        {rdosObra.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontFamily: DISPLAY_FONT, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, marginBottom: 12, fontSize: 16 }}>RDOs recentes <span style={{ color: T.texto3, fontWeight: 600, fontSize: 13 }}>{rdosObra.length}</span></div>
            {/* Busca por dia, somada ao filtro de obra lá de cima */}
            <div data-busca-rdo-dia="1" style={{ display: "flex", gap: 8, alignItems: "flex-end", marginBottom: 8, flexWrap: "wrap" }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: T.texto2, fontWeight: 700, flex: "1 1 180px", minWidth: 0 }}>
                Buscar RDO do dia
                <input type="date" value={buscaDia} max={dataLocalIso()} onChange={e => setBuscaDia(e.target.value)} style={{ ...dateS, marginBottom: 0 }} />
              </label>
              {buscaDia && <button type="button" onClick={() => setBuscaDia("")} style={{ background: T.superficie2, color: T.titulo, border: `1px solid ${T.borda}`, borderRadius: 10, padding: "0 14px", minHeight: 46, fontWeight: 700, fontSize: 13, cursor: "pointer" }}>Limpar</button>}
            </div>
            {buscaDia && (
              <div style={{ fontSize: 11, color: T.texto2, fontWeight: 700, marginBottom: 8 }}>
                {rdosLista.length === 0 ? `Nenhum RDO desta obra em ${_brDeIso(buscaDia)}.` : `${rdosLista.length} RDO${rdosLista.length > 1 ? "s" : ""} desta obra em ${_brDeIso(buscaDia)}`}
              </div>
            )}
            <Grade min={320} gap={6} style={{ marginBottom: 6 }}>
            {rdosLista.map(r => {
              const o = obras.find(x => mesmoId(x.id, r.obraId));
              const baixar = () => baixarRDO(r);
              const diaDuplicado = (qtdRdosNoDia[_isoRDO(r)] || 0) > 1;
              return (
                <div key={r.id} style={{ background: T.superficie, borderRadius: 12, padding: "12px 16px", border: `1px solid ${T.borda}`, boxShadow: T.sombra }}>
                  <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontFamily: DISPLAY_FONT, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, fontSize: 14.5 }}>RDO nº {String(r.numero).padStart(3, "0")}</span>
                        {r.autoGerado && <span style={{ fontSize: 9.5, letterSpacing: "0.08em", textTransform: "uppercase", color: T.texto3, fontWeight: 700, border: `1px solid ${T.borda}`, borderRadius: 999, padding: "1px 7px" }}>auto</span>}
                      </div>
                      <div style={{ fontSize: 11, color: T.texto3, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{o?.nome} · {r.data} · {r.encarregado}</div>
                    </div>
                  </div>
                  {diaDuplicado && <div data-rdo-duplicado="1" style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11, fontWeight: 600, color: T.avisoTexto, marginBottom: 8 }}><span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: T.avisoTexto, flexShrink: 0 }} />dia com mais de um RDO</div>}

                  {/* Mini-galeria de fotos do RDO — clicáveis */}
                  {r.fotos && r.fotos.length > 0 && (
                    <div style={{ display: "flex", gap: 4, marginBottom: 6, overflowX: "auto", paddingBottom: 4 }}>
                      {r.fotos.map((f, i) => (
                        <img
                          key={i}
                          src={f}
                          alt={`Foto ${i + 1}`}
                          onClick={() => setFotoVer({ src: f, legenda: `RDO Nº ${String(r.numero).padStart(3, "0")} • ${o?.nome} • ${r.data}` })}
                          style={{ width: 60, height: 60, borderRadius: 6, objectFit: "cover", flexShrink: 0, cursor: "pointer", border: `1px solid ${T.borda}` }}
                        />
                      ))}
                      <div style={{ fontSize: 9, color: T.texto2, alignSelf: "center", marginLeft: 4, flexShrink: 0 }}>
                        {r.fotos.length} foto{r.fotos.length > 1 ? "s" : ""}
                      </div>
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 7, marginTop: 2 }}>
                    <button type="button" data-rdo-previa="1" onClick={() => setRdoPrevia(r)} style={{ flex: 1, background: "transparent", color: T.texto2, border: `1px solid ${T.borda2}`, borderRadius: 8, padding: "7px 10px", fontWeight: 600, fontSize: 11.5, cursor: "pointer" }}>Prévia</button>
                    <button onClick={baixar} style={{ flex: 1, background: "transparent", color: T.acento, border: `1px solid ${T.acentoBorda}`, borderRadius: 8, padding: "7px 10px", fontWeight: 700, fontSize: 11.5, cursor: "pointer" }}>Baixar PDF</button>
                    <button onClick={() => editarRdo(r)} className="km-botao-icone" title="Editar" style={{ background: "transparent", color: T.texto3, border: `1px solid ${T.borda2}`, borderRadius: 8, padding: "7px 9px", cursor: "pointer", lineHeight: 0 }}><IconeLapis /></button>
                    {(podeCriarRdoDia || diaDuplicado) && <button className="km-botao-remover" data-rdo-excluir="1" title="Excluir este RDO" onClick={() => excluirRDO(r)} style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}><IconeLixeira /></button>}
                  </div>
                </div>
              );
            })}
            </Grade>
          </div>
        )}

        {/* MODAL EDITAR RDO */}
        {editandoRdo && (() => {
          // A obra do RDO não muda aqui; a data só muda para um dia válido, não futuro e SEM outro RDO desta obra
          const atual = rdosEmitidos.find(x => mesmoId(x.id, editandoRdo.id));
          const original = atual || rdoAberto;
          const isoOrig = _isoRDO(original);
          const mudouTexto = String(editandoRdo.data ?? "") !== String(rdoAberto.data ?? "");
          const isoNovo = mudouTexto ? _isoValidoDeBR(editandoRdo.data) : isoOrig;
          const mudouDia = mudouTexto && !!isoNovo && isoNovo !== isoOrig;
          const outroNoDia = mudouDia ? rdosDoDiaObra(rdosEmitidos, original.obraId, isoNovo).find(x => !mesmoId(x.id, original.id)) : null;
          const erroData = !mudouTexto ? ""
            : !isoNovo ? "Data inválida: use DD/MM/AAAA."
            : mudouDia && isoNovo > dataLocalIso() ? "Data futura: o RDO não pode ser de um dia que ainda não aconteceu."
            : outroNoDia ? `Esta obra já tem o RDO Nº ${_nRDO(outroNoDia.numero)} em ${_brDeIso(isoNovo)}. Cada obra tem um RDO por dia: escolha outra data ou edite aquele RDO.`
            : "";
          const obraDoRdo = obras.find(o => mesmoId(o.id, original.obraId));
          return (
          <Modal show={!!editandoRdo} title={`Editar RDO Nº ${String(editandoRdo.numero).padStart(3, "0")}`} onClose={() => setEditandoRdo(null)}>
            <label style={labelS}>Obra</label>
            <div style={{ ...inputS, background: T.superficie2, color: T.texto2 }}>{obraDoRdo?.nome || "—"} <span style={{ fontSize: 10 }}>(a obra do RDO não muda)</span></div>
            <label style={labelS}>Data</label>
            <input value={editandoRdo.data || ""} onChange={e => setEditandoRdo(r => ({ ...r, data: e.target.value }))} placeholder="DD/MM/AAAA" style={inputS} />
            {erroData && <div data-rdo-erro-data="1" style={{ background: T.erroFundo, color: T.erroTexto, borderRadius: 8, padding: "6px 10px", fontSize: 11, fontWeight: 700, margin: "-4px 0 10px" }}>⚠️ {erroData}</div>}
            <label style={labelS}>Clima</label>
            <select value={editandoRdo.clima || "Bom"} onChange={e => setEditandoRdo(r => ({ ...r, clima: e.target.value }))} style={selS}>
              {["Bom", "Nublado", "Chuvoso", "Sol forte", "Vento forte", "Garoa", "Tempestade"].map(c => <option key={c}>{c}</option>)}
            </select>
            <label style={labelS}>Observações / Atividades</label>
            <textarea value={editandoRdo.observacoes || ""} onChange={e => setEditandoRdo(r => ({ ...r, observacoes: e.target.value }))} rows={5} placeholder="Atividades realizadas, ocorrências, etc." style={{ ...inputS, fontFamily: "inherit" }} />
            <label style={labelS}>Encarregado</label>
            <input value={editandoRdo.encarregado || ""} onChange={e => setEditandoRdo(r => ({ ...r, encarregado: e.target.value }))} style={inputS} />
            <Btn label="SALVAR ALTERAÇÕES" color={GREEN} onClick={() => {
              // Excluído por outra pessoa com a janela aberta: salvar aqui trazia o RDO de volta para todo mundo
              if (!atual) { alert("⚠️ Este RDO foi excluído em outro aparelho ou em outra janela.\n\nNada foi salvo. Se precisar do texto, copie antes de fechar."); return; }
              if (erroData) { alert("⚠️ " + erroData + "\n\nNada foi salvo."); return; }
              onUpdateRDO({
                ...rdoEditado(atual, rdoAberto, editandoRdo),
                ...(mudouTexto ? { data: _brDeIso(isoNovo), dataIso: isoNovo } : {}),
              });
              setEditandoRdo(null);
            }} />
          </Modal>
          );
        })()}
      </div>
      <KMFooter />
      {fotoVer && <FotoViewer src={fotoVer.src} legenda={fotoVer.legenda} onClose={() => setFotoVer(null)} />}
      {/* Prévia (só leitura). "Abrir RDO completo": põe o dia do RDO no bloco "RDO deste dia" e abre o PDF dele */}
      {rdoPrevia && (
        <PreviaRDO
          rdo={rdoPrevia}
          obras={obras}
          trabalhadores={trabalhadores}
          diario={diario}
          fotosObras={fotosObras}
          mostrarRefeicoes={usuario?.perfil !== "encarregado"}
          onClose={() => setRdoPrevia(null)}
          onAbrirCompleto={r => {
            setRdoPrevia(null);
            const br = _brDeIso(_isoRDO(r)) || r.data;
            if (br) setData(br);
            baixarRDO(r);
          }}
        />
      )}
    </div>
  );
}

/* ════════════════════════════════════
   CONFIGURAÇÕES DA EMPRESA
════════════════════════════════════ */
/* ════════════════════════════════════
   ESCRITÓRIO — Funcionários indiretos (rateio entre obras)
════════════════════════════════════ */

export function TelaProdutividade({ obras: todasObras, usuario, produtividade, onBack, onAdd, onRemove }) {
  // A nuvem só aceita do encarregado lançamento da obra dele, e só o escritório apaga: aqui o que ela recusaria nem aparece
  const doCampo = usuario?.perfil === "encarregado";
  const obras = doCampo ? todasObras.filter(o => mesmoId(o.id, usuario.obraId)) : todasObras;
  const [obraId, setObraId] = useState(usuario?.obraId || obras[0]?.id || 1);
  const [tipo, setTipo] = useState("Alvenaria");
  const [qtd, setQtd] = useState("");
  const [unidade, setUnidade] = useState("m²");
  const [obs, setObs] = useState("");

  const TIPOS = [
    { nome: "Alvenaria", unidade: "m²", icon: "🧱" },
    { nome: "Concretagem", unidade: "m³", icon: "🏗️" },
    { nome: "Reboco", unidade: "m²", icon: "🎨" },
    { nome: "Piso", unidade: "m²", icon: "▪️" },
    { nome: "Forro", unidade: "m²", icon: "📐" },
    { nome: "Telhado", unidade: "m²", icon: "🏠" },
    { nome: "Pintura", unidade: "m²", icon: "🖌️" },
    { nome: "Escavação", unidade: "m³", icon: "⛏️" },
    { nome: "Estrutura Metálica", unidade: "kg", icon: "⚙️" },
    { nome: "Outro", unidade: "un", icon: "📦" },
  ];

  const adicionar = () => {
    if (!qtd) return;
    onAdd({ id: Date.now(), obraId: normId(obraId), tipo, qtd: parseFloat(qtd), unidade, obs, autor: usuario?.nome, ts: Date.now(), data: new Date().toLocaleDateString("pt-BR") });
    setQtd(""); setObs("");
  };

  const minhasObra = produtividade.filter(p => mesmoId(p.obraId, obraId)).sort((a, b) => b.ts - a.ts);
  const obra = obras.find(o => mesmoId(o.id, obraId));

  // Totais por tipo
  const totais = {};
  minhasObra.forEach(p => {
    const k = `${p.tipo}|${p.unidade}`;
    totais[k] = (totais[k] || 0) + (numeroBR(p.qtd) || 0); // quantidade antiga gravada como texto derrubava a tela
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Produtividade" sub={obra?.nome} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <select value={obraId} onChange={e => setObraId(normId(e.target.value))} style={{ ...selS, marginBottom: 12 }}>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        <div style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: 16, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontFamily: DISPLAY_FONT, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, marginBottom: 12, fontSize: 16 }}>Registrar produção</div>
          <label style={labelS}>Tipo de serviço</label>
          <select value={tipo} onChange={e => { const t = TIPOS.find(x => x.nome === e.target.value); setTipo(e.target.value); if (t) setUnidade(t.unidade); }} style={selS}>
            {TIPOS.map(t => <option key={t.nome}>{t.nome}</option>)}
          </select>
          <label style={labelS}>Quantidade executada</label>
          <div style={{ display: "flex", gap: 8 }}>
            <input value={qtd} onChange={e => setQtd(e.target.value)} type="number" placeholder="Ex: 25,5" style={{ ...inputS, flex: 2, marginBottom: 0 }} />
            <select value={unidade} onChange={e => setUnidade(e.target.value)} style={{ ...selS, flex: 1, marginBottom: 0 }}>
              {["m²", "m³", "m", "kg", "un", "t", "L"].map(u => <option key={u}>{u}</option>)}
            </select>
          </div>
          <label style={{ ...labelS, marginTop: 10 }}>Observação (opcional)</label>
          <input value={obs} onChange={e => setObs(e.target.value)} placeholder="Ex: parede sul do bloco A" style={inputS} />
          <Btn label="Registrar" color={ACAO} onClick={adicionar} />
        </div>

        {Object.keys(totais).length > 0 && (
          <div style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: 16, marginBottom: 12, boxShadow: T.sombra }}>
            <div style={{ fontFamily: DISPLAY_FONT, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, marginBottom: 12, fontSize: 16 }}>Totais acumulados</div>
            {Object.entries(totais).map(([k, v]) => {
              const [t, u] = k.split("|");
              const cfg = TIPOS.find(x => x.nome === t);
              return (
                <div key={k} style={{ display: "flex", alignItems: "center", padding: "6px 0", borderBottom: `1px solid ${T.borda}` }}>
                  <span style={{ fontSize: 22, marginRight: 10 }}>{cfg?.icon || "📦"}</span>
                  <span style={{ flex: 1, fontSize: 13, color: T.titulo }}>{t}</span>
                  <span style={{ fontSize: 16, fontWeight: 700, color: T.titulo, fontVariantNumeric: "tabular-nums" }}>{v.toFixed(2)}<span style={{ fontSize: 11.5, fontWeight: 600, color: T.texto2 }}> {u}</span></span>
                </div>
              );
            })}
          </div>
        )}

        <div style={{ fontFamily: DISPLAY_FONT, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, marginBottom: 12, fontSize: 16 }}>Histórico</div>
        {minhasObra.length === 0 && <div style={{ color: T.texto3, fontSize: 13, textAlign: "center", padding: 16 }}>Nenhum registro.</div>}
        {minhasObra.map(p => {
          const cfg = TIPOS.find(x => x.nome === p.tipo);
          return (
            <div key={p.id} style={{ background: T.superficie, borderRadius: 12, padding: "11px 16px", marginBottom: 8, display: "flex", alignItems: "center", border: `1px solid ${T.borda}`, boxShadow: T.sombra }}>
              <span style={{ fontSize: 24, marginRight: 10 }}>{cfg?.icon || "📦"}</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, color: T.titulo, fontSize: 13 }}>{p.tipo} — {fmtQtd(p.qtd)} {p.unidade}</div>
                <div style={{ fontSize: 11, color: T.texto2 }}>{p.autor} • {p.data}</div>
                {p.obs && <div style={{ fontSize: 10, color: T.texto2, fontStyle: "italic" }}>{p.obs}</div>}
              </div>
              {!doCampo && <button title="Remover" className="km-botao-remover" onClick={() => { confirmar("Remover este registro de produtividade?", () => { onRemove(p.id); }); }} style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}><IconeLixeira /></button>}
            </div>
          );
        })}
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   RECEBIMENTO DE MATERIAL (com foto + validação visual)
════════════════════════════════════ */
