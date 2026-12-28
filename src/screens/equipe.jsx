import { useState, useEffect, useCallback, useMemo } from "react";
import { fotoRasterDataURL } from "../lib/documentoSeguro.js";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, PieChart, Pie, Cell, Legend } from "recharts";
import { NAVY, NAVY2, GOLD, GREEN, RED, ORANGE, BLUE, LIGHT, labelS, inputS, dateS, selS, bigBtn, css, T, ACAO, N, DISPLAY_FONT } from "../theme.js";
import { hojeStr, fmtData, ultimosDias, dataPascoa, feriadosDoAno, feriadoEm, precoAlim, nomeBusca } from "../utils.js";
import { cloudRefs, enviarFotoNuvem, observarFotosNuvem, semUndefined, enviarDocNuvem, removerDocNuvem, observarColecaoNuvem, store } from "../lib/store.js";
import { FILE_DB_VERSION, FILE_STORE_NAME, openFileDB, fileStore, lerArquivoComoBase64, formatarTamanhoBytes, iconePorTipoArquivo } from "../lib/fileStore.js";
import { carregarScript, carregarPDFLibs, KM_PDF_PAGE_CSS, KM_PDF_CSS, gerarHeaderHTML, gerarFooterHTML, gerarAssinaturasHTML, fmtQtd, abrirOuBaixarHTML } from "../lib/pdf.js";
import { useFotoDoFormulario, ROTULO_PREPARANDO } from "../lib/useFotoDoFormulario.js";
import { DEFAULT_FORNECEDORES, DEFAULT_OBRAS, DEFAULT_TRABALHADORES, gerarDadosMes30Dias, DEFAULT_EQUIPS, CARGOS, detectarUnidade, CATALOGO_KM_FULL, CAT_KM_BUSCA, CAT_KM_CATEGORIAS, CAT_KM_SUBCATEGORIAS, MATERIAIS_BANCO_DETALHADO, MATERIAIS_BANCO, MATERIAIS, CATALOGO_FROTA, CATALOGO_FROTA_NOMES, CATALOGO_EQUIPAMENTOS, CATALOGO_EQUIPAMENTOS_NOMES, MATERIAL_INFO, EQUIP_COLOR, STATUS_COLOR, EMPRESA_TEMPLATE, DEFAULT_FUNC_ESCRITORIO, DEFAULT_ATIVOS, VALOR_HORA_CARGO } from "../data/catalogos.js";
import { Badge, Btn, EmptyState, KMHeader, KMFooter, FotoViewer, Modal, confirmar, Assinatura, Grade, Tabela, useEscritorio, IconeLapis, IconeLixeira } from "../components/ui.jsx";
import { normId, mesmoId } from "../lib/ids.js";
import { numeroBR, valorDigitado, saldoDoVale, descontadoDoVale, valeSemData } from "../lib/folha.js";
import { custoDoMes } from "../lib/custos.js";
import { obraDeCasa } from "../lib/transferencias.js";
import { dataIso, dataBr, dataCompleta, diasAte } from "../lib/datas.js";

export function TabelaResumoEquipe({ obras, trabalhadores, historico, onNav }) {
  const [filtroObra, setFiltroObra] = useState("todas");
  const [colapsada, setColapsada] = useState(true);

  const hoje = new Date();
  const mes = hoje.getMonth();
  const ano = hoje.getFullYear();
  const meses = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];

  const calcularDiasMes = (t) => {
    // Mesma conta dos Custos (lib/custos.js): quem tem salário fixo saía como R$ 0,00
    const c = custoDoMes(t, historico, ano, mes);
    return { pres: c.presentes + c.meias * 0.5, falt: c.faltas, atest: c.atestados, diaria: numeroBR(t.diaria) || 0, total: c.total };
  };

  // Obra que paga o mês: emprestado "apenas hoje" continua contado na obra dele (igual à folha e aos Custos)
  const trabFiltro = filtroObra === "todas" ? trabalhadores : trabalhadores.filter(t => mesmoId(obraDeCasa(t), filtroObra));
  const dados = trabFiltro.map(t => ({ ...t, _calc: calcularDiasMes(t), _obra: obras.find(o => mesmoId(o.id, obraDeCasa(t))) })).sort((a, b) => (b._calc.total - a._calc.total) || (a.nome || "").localeCompare(b.nome || ""));
  const totalGeral = dados.reduce((s, d) => s + d._calc.total, 0);

  return (
    <div style={{ background: T.superficie, borderRadius: 14, marginBottom: 14, boxShadow: T.sombra, overflow: "hidden" }}>
      <div onClick={() => setColapsada(c => !c)} style={{ background: `linear-gradient(135deg,${NAVY},${NAVY2 || "#555b61"})`, color: "#fff", padding: "10px 14px", display: "flex", alignItems: "center", cursor: "pointer" }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: DISPLAY_FONT, fontSize: 14, fontWeight: 700, letterSpacing: "-0.01em" }}>Resumo da equipe — {meses[mes]}/{ano}</div>
          <div style={{ fontSize: 10, opacity: 0.85 }}>{dados.length} trabalhador(es) • Total: R$ {totalGeral.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</div>
        </div>
        <div style={{ fontSize: 18 }}>{colapsada ? "▸" : "▾"}</div>
      </div>

      {!colapsada && (
        <>
          <select value={filtroObra} onChange={e => setFiltroObra(normId(e.target.value))} style={{ width: "100%", padding: "8px 12px", border: "none", borderBottom: `1px solid ${T.borda}`, fontSize: 12, fontWeight: 600, color: T.titulo, background: T.superficie2 }}>
            <option value="todas">Todas as obras</option>
            {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
          </select>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
              <thead>
                <tr style={{ background: T.superficie2 }}>
                  <th style={{ padding: "8px 10px", textAlign: "left", color: T.titulo, fontWeight: 700, fontSize: 10, borderBottom: `2px solid ${T.borda}` }}>Trabalhador</th>
                  <th style={{ padding: "8px 6px", textAlign: "center", color: GREEN, fontWeight: 700, fontSize: 10, borderBottom: `2px solid ${T.borda}` }}>P</th>
                  <th style={{ padding: "8px 6px", textAlign: "center", color: RED, fontWeight: 700, fontSize: 10, borderBottom: `2px solid ${T.borda}` }}>F</th>
                  <th style={{ padding: "8px 6px", textAlign: "center", color: ORANGE, fontWeight: 700, fontSize: 10, borderBottom: `2px solid ${T.borda}` }}>A</th>
                  <th style={{ padding: "8px 8px", textAlign: "right", color: T.titulo, fontWeight: 700, fontSize: 10, borderBottom: `2px solid ${T.borda}` }}>Diária</th>
                  <th style={{ padding: "8px 8px", textAlign: "right", color: T.titulo, fontWeight: 700, fontSize: 10, borderBottom: `2px solid ${T.borda}` }}>Total</th>
                </tr>
              </thead>
              <tbody>
                {dados.length === 0 && (
                  <tr><td colSpan={6} style={{ padding: 20, textAlign: "center", color: T.texto3, fontSize: 12 }}>Nenhum trabalhador.</td></tr>
                )}
                {dados.map(d => (
                  <tr key={d.id} style={{ borderBottom: `1px solid ${T.borda}` }}>
                    <td style={{ padding: "8px 10px" }}>
                      <div style={{ fontWeight: 700, color: T.titulo, fontSize: 11 }}>{d.nome}</div>
                      <div style={{ fontSize: 9, color: T.texto2 }}>{d.cargo} • {d._obra?.nome?.substring(0, 22) || "—"}</div>
                    </td>
                    <td style={{ padding: "8px 6px", textAlign: "center", color: GREEN, fontWeight: 700, fontSize: 11 }}>{d._calc.pres}</td>
                    <td style={{ padding: "8px 6px", textAlign: "center", color: d._calc.falt > 0 ? RED : T.desabilitado, fontWeight: 700, fontSize: 11 }}>{d._calc.falt}</td>
                    <td style={{ padding: "8px 6px", textAlign: "center", color: d._calc.atest > 0 ? ORANGE : T.desabilitado, fontWeight: 700, fontSize: 11 }}>{d._calc.atest}</td>
                    <td style={{ padding: "8px 8px", textAlign: "right", color: d._calc.diaria === 0 ? T.desabilitado : T.texto2, fontSize: 10, fontStyle: d._calc.diaria === 0 ? "italic" : "normal" }}>{d._calc.diaria === 0 ? "—" : "R$ " + d._calc.diaria.toFixed(2)}</td>
                    <td style={{ padding: "8px 8px", textAlign: "right", color: GREEN, fontWeight: 800, fontSize: 11 }}>R$ {d._calc.total.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ background: T.superficie2 }}>
                  <td colSpan={5} style={{ padding: "10px", textAlign: "right", color: T.titulo, fontWeight: 800, fontSize: 11 }}>TOTAL DO MÊS</td>
                  <td style={{ padding: "10px", textAlign: "right", color: GREEN, fontWeight: 800, fontSize: 13 }}>R$ {totalGeral.toFixed(2)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div style={{ padding: "8px 12px", background: T.superficie2, display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: `1px solid ${T.borda}`, fontSize: 10, color: T.texto2 }}>
            <span>P=Presença • F=Falta • A=Atestado</span>
            <button onClick={() => onNav("folha_quinzenal")} style={{ background: GOLD, color: "#fff", border: "none", borderRadius: 6, padding: "4px 10px", fontSize: 10, fontWeight: 700, cursor: "pointer" }}>Ver Folha →</button>
          </div>
        </>
      )}
    </div>
  );
}

/* ════════════════════════════════════
   CRONOGRAMA DA OBRA — etapas e progresso
════════════════════════════════════ */
export const MODELOS_CRONOGRAMA = {
  Pavimentação: [
    { nome: "Mobilização e canteiro", duracao: 7 },
    { nome: "Sondagem e topografia", duracao: 7 },
    { nome: "Limpeza e terraplanagem", duracao: 14 },
    { nome: "Sub-base", duracao: 14 },
    { nome: "Base", duracao: 14 },
    { nome: "Drenagem (manilhas + bocas de lobo)", duracao: 21 },
    { nome: "Meio-fio e sarjetas", duracao: 14 },
    { nome: "Pavimentação asfáltica / blocos", duracao: 14 },
    { nome: "Sinalização", duracao: 7 },
    { nome: "Limpeza final e entrega", duracao: 5 },
  ],
  Edificação: [
    { nome: "Mobilização e canteiro", duracao: 5 },
    { nome: "Demolições / preparação", duracao: 7 },
    { nome: "Fundações", duracao: 21 },
    { nome: "Estrutura", duracao: 30 },
    { nome: "Alvenaria", duracao: 30 },
    { nome: "Instalações elétricas", duracao: 21 },
    { nome: "Instalações hidráulicas", duracao: 21 },
    { nome: "Revestimentos", duracao: 21 },
    { nome: "Pintura e acabamentos", duracao: 14 },
    { nome: "Limpeza final e entrega", duracao: 5 },
  ],
};


export function TelaEquipe({ obras, trabalhadores, usuarios = [], onBack, onAdd, onRemove, onVerDetalhe, onEditar }) {
  const [modal, setModal] = useState(false);
  const [filtroObra, setFiltroObra] = useState("todas");
  const [busca, setBusca] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("todos"); // todos | aso_vencido | sem_epi | inapto
  const [form, setForm] = useState({ nome: "", cargo: "", obraId: "", cpf: "", tel: "", diaria: "" });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const checaASO = (t) => {
    if (!t.asoValidade) return { vencido: false, vencendo: false, dias: null };
    const dias = diasAte(t.asoValidade);
    return { vencido: dias < 0, vencendo: dias >= 0 && dias <= 30, dias };
  };

  const lista = trabalhadores
    .filter(t => filtroObra === "todas" || mesmoId(t.obraId, filtroObra))
    .filter(t => !busca || nomeBusca(t).includes(busca.toLowerCase()) || (t.cargo || "").toLowerCase().includes(busca.toLowerCase()))
    .filter(t => {
      if (filtroStatus === "todos") return true;
      const aso = checaASO(t);
      if (filtroStatus === "aso_vencido") return aso.vencido || aso.vencendo;
      if (filtroStatus === "sem_epi") return !t.epiEntregue;
      if (filtroStatus === "inapto") return t.asoStatus === "Inapto" || t.asoStatus === "Apto com restrições";
      return true;
    });

  const totalAsoVencido = trabalhadores.filter(t => { const a = checaASO(t); return a.vencido || a.vencendo; }).length;
  const totalSemEPI = trabalhadores.filter(t => !t.epiEntregue).length;
  const totalInapto = trabalhadores.filter(t => t.asoStatus === "Inapto" || t.asoStatus === "Apto com restrições").length;

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Equipe" sub={`${trabalhadores.length} trabalhador(es)`} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 12 }}>

        {/* Indicadores rápidos clicáveis (filtros) — borda do "Todos" ativo em T.contorno: navy no claro, ciano no escuro (navy sumiria sobre superfície escura) */}
        <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
          <button onClick={() => setFiltroStatus("todos")} style={{ flex: 1, padding: "8px 4px", borderRadius: 8, border: filtroStatus === "todos" ? `2px solid ${T.contorno}` : `1px solid ${T.borda}`, background: filtroStatus === "todos" ? T.infoFundo : T.superficie, cursor: "pointer" }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: T.titulo }}>{trabalhadores.length}</div>
            <div style={{ fontSize: 9, color: T.texto2 }}>Todos</div>
          </button>
          <button onClick={() => setFiltroStatus(filtroStatus === "aso_vencido" ? "todos" : "aso_vencido")} style={{ flex: 1, padding: "8px 4px", borderRadius: 8, border: filtroStatus === "aso_vencido" ? `2px solid ${RED}` : `1px solid ${T.borda}`, background: filtroStatus === "aso_vencido" ? T.erroFundo : T.superficie, cursor: "pointer" }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: totalAsoVencido > 0 ? RED : T.texto3 }}>{totalAsoVencido}</div>
            <div style={{ fontSize: 9, color: T.texto2 }}>ASO 30d</div>
          </button>
          <button onClick={() => setFiltroStatus(filtroStatus === "sem_epi" ? "todos" : "sem_epi")} style={{ flex: 1, padding: "8px 4px", borderRadius: 8, border: filtroStatus === "sem_epi" ? `2px solid ${ORANGE}` : `1px solid ${T.borda}`, background: filtroStatus === "sem_epi" ? T.avisoFundo : T.superficie, cursor: "pointer" }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: totalSemEPI > 0 ? ORANGE : T.texto3 }}>{totalSemEPI}</div>
            <div style={{ fontSize: 9, color: T.texto2 }}>S/ EPI</div>
          </button>
          <button onClick={() => setFiltroStatus(filtroStatus === "inapto" ? "todos" : "inapto")} style={{ flex: 1, padding: "8px 4px", borderRadius: 8, border: filtroStatus === "inapto" ? `2px solid ${RED}` : `1px solid ${T.borda}`, background: filtroStatus === "inapto" ? T.erroFundo : T.superficie, cursor: "pointer" }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: totalInapto > 0 ? RED : T.texto3 }}>{totalInapto}</div>
            <div style={{ fontSize: 9, color: T.texto2 }}>Inapto</div>
          </button>
        </div>

        <div style={{ position: "relative", marginBottom: 8 }}>
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="🔍 Buscar por nome ou cargo..." style={{ ...inputS, marginBottom: 0 }} />
        </div>
        <select value={filtroObra} onChange={e => setFiltroObra(normId(e.target.value))} style={{ ...selS, marginBottom: 12, marginTop: 8 }}>
          <option value="todas">Todas as obras</option>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        {lista.length > 0 && (
        <Grade min={300} gap={8} style={{ marginBottom: 8 }}>
        {lista.map(t => {
          const obra = obras.find(o => mesmoId(o.id, t.obraId));
          const aso = checaASO(t);
          const indicadores = [];
          // Indicador: tem conta de login no sistema
          const temLogin = usuarios.some(u => nomeBusca(u) && nomeBusca(u) === nomeBusca(t) && u.perfil !== "gestor");
          if (temLogin) indicadores.push({ icon: "🔑", label: "Tem login", cor: T.texto2 });
          if (aso.vencido) indicadores.push({ icon: "🏥", label: `ASO vencido`, cor: RED });
          else if (aso.vencendo) indicadores.push({ icon: "🏥", label: `ASO em ${aso.dias}d`, cor: ORANGE });
          if (!t.epiEntregue) indicadores.push({ icon: "👕", label: "Sem EPI", cor: ORANGE });
          if (t.asoStatus === "Inapto") indicadores.push({ icon: "❌", label: "Inapto", cor: RED });
          else if (t.asoStatus === "Apto com restrições") indicadores.push({ icon: "⚠️", label: "Restrições", cor: ORANGE });

          return (
            <div key={t.id} onClick={() => onVerDetalhe && onVerDetalhe(t)} style={{ background: T.superficie, borderRadius: 12, padding: "10px 12px", display: "flex", alignItems: "center", boxShadow: T.sombra, cursor: "pointer" }}>
              {t.foto ? (
                <img src={t.foto} alt="" style={{ width: 44, height: 44, borderRadius: 22, objectFit: "cover", border: `2px solid ${NAVY}`, marginRight: 10, flexShrink: 0 }} />
              ) : (
                <div style={{ width: 44, height: 44, borderRadius: 22, background: NAVY, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, marginRight: 10, flexShrink: 0, color: "#fff" }}>👷</div>
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 14, color: T.titulo, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.nome}</div>
                <div style={{ fontSize: 11, color: T.texto2 }}>{t.cargo} • {obra ? obra.nome : "-"}</div>
                {indicadores.length > 0 && (
                  <div style={{ display: "flex", gap: 4, marginTop: 4, flexWrap: "wrap" }}>
                    {indicadores.map((i, idx) => (
                      <span key={idx} style={{ background: i.cor + "22", color: i.cor, padding: "2px 6px", borderRadius: 6, fontSize: 9, fontWeight: 700 }}>{i.icon} {i.label}</span>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                onPointerDown={(e) => { e.stopPropagation(); }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  // Confirmação simples e direta — sem confirm() nativo
                  confirmar(`Remover ${t.nome}?\n\nEsta ação não pode ser desfeita.`, () => {
                    onRemove(t.id);
                  });
                }}
                className="km-botao-remover"
                title="Remover"
                style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}
              ><IconeLixeira /></button>
              <span style={{ color: T.desabilitado, fontSize: 18 }}>›</span>
            </div>
          );
        })}
        </Grade>
        )}
        {lista.length === 0 && <div style={{ textAlign: "center", color: T.texto3, padding: 20 }}>Nenhum resultado.</div>}
        <Btn label="Adicionar Trabalhador" color={NAVY} onClick={() => setModal(true)} style={{ marginTop: 8 }} />
      </div>
      <KMFooter />
      <Modal show={modal} title="Novo Trabalhador" onClose={() => setModal(false)}>
        {[{ l: "Nome Completo", k: "nome", p: "Nome" }, { l: "CPF", k: "cpf", p: "000.000.000-00" }, { l: "Telefone", k: "tel", p: "(27) 9 0000-0000" }, { l: "💰 Diária (R$/dia)", k: "diaria", p: "Ex.: 150,50", teclado: "decimal" }].map(f => (
          <div key={f.k}><label style={labelS}>{f.l}</label><input value={form[f.k]} onChange={e => set(f.k, e.target.value)} placeholder={f.p} inputMode={f.teclado} style={inputS} /></div>
        ))}
        <label style={labelS}>Cargo</label>
        <select value={form.cargo} onChange={e => set("cargo", e.target.value)} style={selS}>
          <option value="">Selecione</option>
          {CARGOS.map(c => <option key={c}>{c}</option>)}
        </select>
        <label style={labelS}>Obra</label>
        <select value={form.obraId ?? ""} onChange={e => set("obraId", normId(e.target.value))} style={selS}>
          <option value="">Selecione a obra</option>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        <div style={{ background: T.avisoFundo, borderRadius: 8, padding: "10px 12px", fontSize: 11, color: T.avisoTexto, marginBottom: 10, lineHeight: 1.5 }}>
          💡 Esta tela cadastra <b>trabalhador</b> (folha, presença, frequência).<br/>
          Pra dar <b>acesso ao app</b> (login do encarregado), vá em <b>⚙️ Sistema → 🔑 Usuários e acessos</b>.
        </div>
        <Btn label="SALVAR" color={GREEN} onClick={() => {
          if (!form.nome || !form.cargo || !form.obraId) return;
          // Campo de texto livre: grava "150,50" como 150.5 (com a vírgula a folha pagava R$ 150)
          const diaria = valorDigitado(form.diaria);
          if (diaria === null) { alert("⚠️ Diária inválida. Digite só o valor, por exemplo: 150,50"); return; }
          const novo = { id: Date.now(), nome: form.nome, cargo: form.cargo, obraId: normId(form.obraId), cpf: form.cpf, tel: form.tel, diaria: String(diaria) };
          onAdd(novo, null); // sempre sem login — é só pra folha
          setModal(false);
          setForm({ nome: "", cargo: "", obraId: "", cpf: "", tel: "", diaria: "" });
        }} />
      </Modal>
    </div>
  );
}

/* ════════════════════════════════════
   FICHA CADASTRAL
════════════════════════════════════ */

export function TelaFicha({ obras, onBack, onAdd }) {
  const [form, setForm] = useState({
    nome: "", cpf: "", rg: "", nasc: "", tel: "", cargo: "", obraId: "", inicio: "",
    diaria: "",
    tamCamisa: "", tamCalca: "", tamBota: "", tamLuva: "", tamCapacete: "",
    epiEntregue: false, epiData: "",
    foto: null,
    asoData: "", asoValidade: "", asoStatus: "Apto",
    docCtps: null, docCpf: null, docComprov: null,
  });
  const [salvo, setSalvo] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  // Sugerir diária por cargo
  const SUGESTAO_DIARIA = {
    "Auxiliar": "90", "Servente": "90",
    "Pedreiro": "150", "Carpinteiro": "150", "Pintor": "140", "Armador": "140", "Azulejista": "150",
    "Eletricista": "180", "Encanador": "180",
    "Encarregado": "200", "Mestre de Obras": "220",
    "Encarregado / Operador Retroescavadeira": "250",
    "Operador de Máquina": "200", "Motorista": "150", "Vigia": "100",
  };

  // Preenche a diária do cargo escolhido; só troca o que estava vazio ou era a sugestão do cargo anterior
  // (o que a pessoa digitou fica). Antes a sugestão saía um cargo atrasada.
  const escolherCargo = cargo => setForm(f => ({
    ...f, cargo,
    diaria: !f.diaria || f.diaria === SUGESTAO_DIARIA[f.cargo] ? SUGESTAO_DIARIA[cargo] || "" : f.diaria,
  }));

  const { preparando, prepararFoto } = useFotoDoFormulario(set);
  // foto do rosto fica pequena (800 px); documentos (CTPS, CPF, comprovante) até 1600 px
  const handleFoto = (e, campo) => prepararFoto(campo, e.target.files?.[0], campo === "foto" ? { ladoMax: 800 } : undefined);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Ficha Cadastral" sub="Novo Colaborador" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        {salvo ? (
          <div style={{ textAlign: "center", padding: 32 }}>
            <div style={{ fontSize: 64 }}>✅</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: GREEN, marginTop: 12 }}>Ficha Salva!</div>
            <div style={{ color: T.texto2, marginTop: 6, fontSize: 13 }}>{form.nome} cadastrado com sucesso.</div>
            <Btn label="Nova Ficha" color={NAVY} onClick={() => { setSalvo(false); setForm({ nome: "", cpf: "", rg: "", nasc: "", tel: "", cargo: "", obraId: "", inicio: "", diaria: "", tamCamisa: "", tamCalca: "", tamBota: "", tamLuva: "", tamCapacete: "", epiEntregue: false, epiData: "", foto: null, asoData: "", asoValidade: "", asoStatus: "Apto", docCtps: null, docCpf: null, docComprov: null }); }} style={{ marginTop: 24 }} />
            {/* Botão secundário: Btn cola alfa em `${color}55` na sombra, então a sombra é sobrescrita por T.sombra para o var() não gerar CSS inválido */}
            <Btn label="Voltar" color={T.superficie2} text={T.titulo} onClick={onBack} style={{ marginTop: 10, boxShadow: T.sombra }} />
          </div>
        ) : (
          <>
            {/* FOTO DO ROSTO */}
            <div style={{ textAlign: "center", marginBottom: 12 }}>
              {form.foto ? (
                <div style={{ position: "relative", display: "inline-block" }}>
                  <img src={form.foto} alt="" style={{ width: 96, height: 96, borderRadius: 48, objectFit: "cover", border: `3px solid ${NAVY}` }} />
                  <button onClick={() => set("foto", null)} style={{ position: "absolute", top: 0, right: 0, background: RED, color: "#fff", border: "none", borderRadius: 14, width: 28, height: 28, fontSize: 14, cursor: "pointer", boxShadow: "0 1px 4px rgba(0,0,0,0.3)" }}>✕</button>
                </div>
              ) : (
                <div style={{ width: 96, height: 96, borderRadius: 48, background: T.infoFundo, border: `3px solid ${NAVY}`, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 42 }}>👤</div>
              )}
              <div style={{ marginTop: 8 }}>
                <label style={{ background: T.infoFundo, border: "none", borderRadius: 20, padding: "6px 16px", fontSize: 12, fontWeight: 700, color: T.titulo, cursor: "pointer", display: "inline-block" }}>{form.foto ? "Trocar Foto" : "Tirar Foto"}
                  <input type="file" accept="image/*" capture="user" onChange={(e) => handleFoto(e, "foto")} style={{ display: "none" }} />
                </label>
              </div>
            </div>

            {/* DADOS PESSOAIS */}
            <div style={{ background: T.superficie, borderRadius: 14, padding: 14, boxShadow: T.sombra, marginBottom: 12 }}>
              <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>👤 Dados Pessoais</div>
              {[{ l: "Nome Completo", k: "nome", p: "Nome completo" }, { l: "CPF", k: "cpf", p: "000.000.000-00" }, { l: "RG", k: "rg", p: "00.000.000-0" }, { l: "Data de Nascimento", k: "nasc", p: "DD/MM/AAAA" }, { l: "Telefone / WhatsApp", k: "tel", p: "(27) 9 0000-0000" }].map(f => (
                <div key={f.k}><label style={labelS}>{f.l}</label><input value={form[f.k]} onChange={e => set(f.k, e.target.value)} placeholder={f.p} style={inputS} /></div>
              ))}
            </div>

            {/* CONTRATUAIS */}
            <div style={{ background: T.superficie, borderRadius: 14, padding: 14, boxShadow: T.sombra, marginBottom: 12 }}>
              <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>💼 Informações Contratuais</div>
              <label style={labelS}>Cargo / Função</label>
              <select value={form.cargo} onChange={e => escolherCargo(e.target.value)} style={selS}>
                <option value="">Selecione</option>
                {CARGOS.map(c => <option key={c}>{c}</option>)}
              </select>
              <label style={labelS}>Obra Atual</label>
              <select value={form.obraId ?? ""} onChange={e => set("obraId", normId(e.target.value))} style={selS}>
                <option value="">Selecione a obra</option>
                {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
              </select>
              <label style={labelS}>Data de Início</label>
              <input value={form.inicio} onChange={e => set("inicio", e.target.value)} type="date" style={dateS} />
              <label style={labelS}>Valor da Diária (R$/dia)</label>
              <input value={form.diaria} onChange={e => set("diaria", e.target.value)} type="number" placeholder="Ex: 100" style={inputS} />
              {form.cargo && SUGESTAO_DIARIA[form.cargo] && !form.diaria && (
                <button onClick={() => set("diaria", SUGESTAO_DIARIA[form.cargo])} style={{ background: T.infoFundo, color: T.titulo, border: "none", borderRadius: 8, padding: "6px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer", marginBottom: 8 }}>
                  💡 Usar sugestão para {form.cargo}: R$ {SUGESTAO_DIARIA[form.cargo]}
                </button>
              )}
              {form.diaria && (
                <div style={{ background: T.sucessoFundo, borderRadius: 8, padding: "8px 12px", fontSize: 12, color: GREEN, fontWeight: 600 }}>
                  💰 Diária: R$ {(numeroBR(form.diaria) || 0).toFixed(2)} • Quinzena cheia (10 dias úteis): R$ {((numeroBR(form.diaria) || 0) * 10).toFixed(2)}
                </div>
              )}
            </div>

            {/* EXAME MÉDICO ASO */}
            <div style={{ background: T.superficie, borderRadius: 14, padding: 14, boxShadow: T.sombra, marginBottom: 12 }}>
              <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>🏥 Exame Médico (ASO)</div>
              <label style={labelS}>Data do exame</label>
              <input value={form.asoData} onChange={e => set("asoData", e.target.value)} type="date" style={dateS} />
              <label style={labelS}>Validade</label>
              <input value={form.asoValidade} onChange={e => set("asoValidade", e.target.value)} type="date" style={dateS} />
              <label style={labelS}>Status / Aptidão</label>
              <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                {[
                  { v: "Apto", c: GREEN, icon: "✅" },
                  { v: "Apto com restrições", c: ORANGE, icon: "⚠️" },
                  { v: "Inapto", c: RED, icon: "❌" },
                ].map(s => (
                  <button key={s.v} onClick={() => set("asoStatus", s.v)} style={{ flex: 1, padding: "8px 4px", borderRadius: 10, border: `2px solid ${form.asoStatus === s.v ? s.c : T.borda}`, background: form.asoStatus === s.v ? s.c : T.superficie, color: form.asoStatus === s.v ? "#fff" : T.texto2, fontWeight: 700, cursor: "pointer", fontSize: 11 }}>
                    <div style={{ fontSize: 18 }}>{s.icon}</div>
                    {s.v}
                  </button>
                ))}
              </div>
            </div>

            {/* EPI / UNIFORME */}
            <div style={{ background: T.superficie, borderRadius: 14, padding: 14, boxShadow: T.sombra, marginBottom: 12 }}>
              <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>👕 EPI / Uniforme</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label style={labelS}>Camisa</label>
                  <select value={form.tamCamisa} onChange={e => set("tamCamisa", e.target.value)} style={selS}>
                    <option value="">—</option>
                    {["PP", "P", "M", "G", "GG", "XGG", "XXGG"].map(t => <option key={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label style={labelS}>Calça</label>
                  <select value={form.tamCalca} onChange={e => set("tamCalca", e.target.value)} style={selS}>
                    <option value="">—</option>
                    {["36", "38", "40", "42", "44", "46", "48", "50", "52"].map(t => <option key={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label style={labelS}>Bota</label>
                  <select value={form.tamBota} onChange={e => set("tamBota", e.target.value)} style={selS}>
                    <option value="">—</option>
                    {["35", "36", "37", "38", "39", "40", "41", "42", "43", "44", "45", "46"].map(t => <option key={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label style={labelS}>Luva</label>
                  <select value={form.tamLuva} onChange={e => set("tamLuva", e.target.value)} style={selS}>
                    <option value="">—</option>
                    {["P", "M", "G", "GG"].map(t => <option key={t}>{t}</option>)}
                  </select>
                </div>
                <div style={{ gridColumn: "span 2" }}>
                  <label style={labelS}>Capacete</label>
                  <select value={form.tamCapacete} onChange={e => set("tamCapacete", e.target.value)} style={selS}>
                    <option value="">—</option>
                    <option>Único (ajustável)</option>
                    <option>Pequeno</option>
                    <option>Médio</option>
                    <option>Grande</option>
                  </select>
                </div>
              </div>
              <div style={{ background: T.infoFundo, borderRadius: 10, padding: "10px 12px", marginTop: 6 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13, color: T.titulo, fontWeight: 600 }}>
                  <input type="checkbox" checked={form.epiEntregue} onChange={e => set("epiEntregue", e.target.checked)} style={{ width: 18, height: 18 }} />
                  EPI/Uniforme já entregue
                </label>
                {form.epiEntregue && (
                  <div style={{ marginTop: 8 }}>
                    <label style={labelS}>Data de entrega</label>
                    <input value={form.epiData} onChange={e => set("epiData", e.target.value)} type="date" style={{ ...inputS, marginBottom: 0 }} />
                  </div>
                )}
              </div>
            </div>

            {/* DOCUMENTOS DIGITAIS */}
            <div style={{ background: T.superficie, borderRadius: 14, padding: 14, boxShadow: T.sombra, marginBottom: 12 }}>
              <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>📋 Documentos (foto)</div>
              {[
                { k: "docCtps", l: "CTPS / Carteira de Trabalho", icon: "📘" },
                { k: "docCpf", l: "CPF / RG", icon: "🆔" },
                { k: "docComprov", l: "Comprovante de Residência", icon: "🏠" },
              ].map(d => (
                <div key={d.k} style={{ marginBottom: 8 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                    <span style={{ fontSize: 16 }}>{d.icon}</span>
                    <span style={{ fontSize: 12, fontWeight: 600, color: T.titulo }}>{d.l}</span>
                  </div>
                  {form[d.k] ? (
                    <div style={{ position: "relative" }}>
                      <img src={form[d.k]} alt="" style={{ width: "100%", maxHeight: 140, objectFit: "cover", borderRadius: 8, border: `1px solid ${T.borda}` }} />
                      <button onClick={() => set(d.k, null)} style={{ position: "absolute", top: 4, right: 4, background: RED, color: "#fff", border: "none", borderRadius: 14, width: 26, height: 26, fontSize: 13, cursor: "pointer", boxShadow: "0 1px 4px rgba(0,0,0,0.3)" }}>✕</button>
                    </div>
                  ) : (
                    <label style={{ display: "block", padding: 10, borderRadius: 8, border: `1.5px dashed ${T.borda2}`, background: T.superficie2, textAlign: "center", cursor: "pointer", fontSize: 11, color: T.texto2 }}>
                      📷 Tirar foto / escolher
                      <input type="file" accept="image/*" onChange={(e) => handleFoto(e, d.k)} style={{ display: "none" }} />
                    </label>
                  )}
                </div>
              ))}
            </div>

            <Btn label={preparando ? ROTULO_PREPARANDO : "SALVAR FICHA COMPLETA"} color={GOLD} disabled={preparando} onClick={() => { if (form.nome && form.cpf) { onAdd({ id: Date.now(), ...form, obraId: normId(form.obraId) }); setSalvo(true); } }} style={{ marginBottom: 24 }} />
          </>
        )}
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   RELATÓRIO DIÁRIO
════════════════════════════════════ */

export function gerarFichaCadastralPDF(t, obra, empresa = {}) {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmtCPF = (cpf) => cpf ? String(cpf).replace(/\D/g, "").replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : "—";
  const fmtTel = (tel) => tel ? esc(tel) : "—";
  // "YYYY-MM-DD" é lido como texto: new Date("YYYY-MM-DD") é UTC e mostraria um dia a menos no Brasil
  const fmtData = (d) => {
    if (!d) return "—";
    const s = String(d).trim();
    if (s.includes("/")) return esc(s);
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    try { const dt = new Date(s); return isNaN(dt) ? esc(s) : dt.toLocaleDateString("pt-BR"); } catch { return esc(s); }
  };
  const vz = (val) => val && String(val).trim() ? String(val).trim() : ""; // vazio de verdade (campo em branco some)
  const v = (val) => vz(val) ? esc(vz(val)) : "—";
  const cel = (rotulo, valor, cls = "", destaque = false) => `<div${cls ? ` class="${cls}"` : ""}><span class="rotulo">${rotulo}</span><b${destaque ? ' class="destaque"' : ""}>${valor}</b></div>`;

  // Tipo de folha
  const tiposFolha = { semanal: "Semanal (7 dias)", quinzenal: "Quinzenal (15 dias)", mensal: "Mensal (30 dias)", personalizado: "Personalizado" };
  const tipoFolhaLabel = tiposFolha[t.tipoFolha] || "Quinzenal";

  // Formas de cálculo
  const formasCalculo = { diaria: "Por diária", mensal_fixo: "Salário mensal fixo", hora: "Por hora", producao: "Por produção" };
  const formaCalcLabel = formasCalculo[t.formaCalculo] || "Por diária";

  // Remuneração
  let remuneracao = "—";
  if (t.formaCalculo === "mensal_fixo" && t.salarioFixo) {
    remuneracao = `R$ ${(numeroBR(t.salarioFixo) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}/mês (fixo)`;
  } else if (t.diaria) {
    remuneracao = `R$ ${(numeroBR(t.diaria) || 0).toFixed(2).replace(".", ",")}/dia`;
  } else if (t.salarioMensal) {
    remuneracao = `R$ ${parseFloat(t.salarioMensal).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}/mês`;
  }

  // Direto (obra) ou indireto (escritório)
  const ehIndireto = !t.obraId && !obra;
  const tipoVinculo = ehIndireto ? "Vínculo: funcionário indireto (escritório)" : "Vínculo: funcionário direto (obra)";
  const obraAtual = ehIndireto ? "Escritório (indireto)" : (vz(obra?.nome) ? esc(obra.nome) : "—");
  const idTrab = String(t.id ?? "").padStart(5, "0");
  const matricula = `Matrícula #${idTrab}`;

  // Situação do ASO pela validade: vencido / vence em N dias / válido (datas locais, sem UTC)
  const seloASO = (() => {
    const s = vz(t.asoValidade);
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (!iso && !br) return "";
    const val = iso ? new Date(+iso[1], +iso[2] - 1, +iso[3]) : new Date(+br[3], +br[2] - 1, +br[1]);
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const dias = Math.round((val - hoje) / 86400000);
    if (dias < 0) return ` <span class="selo erro">Vencido há ${Math.abs(dias)} dia(s)</span>`;
    if (dias <= 30) return ` <span class="selo alerta">Vence em ${dias} dia(s)</span>`;
    return ` <span class="selo ok">Válido</span>`;
  })();

  // Foto 3x4: a cadastrada (data URL) ou o espaço para colar
  const fotoSrc = fotoRasterDataURL(t.foto);
  const fotoHTML = (cls) => fotoSrc ? `<div class="${cls}"><img src="${esc(fotoSrc)}" alt="Foto 3x4"></div>` : `<div class="${cls} vazia"><span>FOTO</span>3x4</div>`;

  // Dados da empresa cliente no crachá (nunca da KM)
  const nomeEmpresaCracha = vz(empresa.nomeFantasia) || vz(empresa.razaoSocial) || "";
  const logoEmpresa = vz(empresa.logo) || vz(empresa.logoBase64) || "";
  const baseCracha = [vz(empresa.cnpj) ? "CNPJ " + vz(empresa.cnpj) : "", vz(empresa.telefone)].filter(Boolean).map(esc).join(" · ");

  const cracha = `
      <div class="cracha">
        <div class="cracha-topo">
          <span class="cracha-empresa">${esc(nomeEmpresaCracha) || "&nbsp;"}</span>
          ${logoEmpresa ? `<img class="cracha-logo" src="${esc(logoEmpresa)}" alt="">` : `<span class="cracha-tag">Identificação</span>`}
        </div>
        <div class="cracha-corpo">
          ${fotoHTML("cracha-foto")}
          <div class="cracha-info">
            <div class="cracha-nome">${v(t.nome)}</div>
            <div class="cracha-cargo">${esc(vz(t.cargo).toUpperCase()) || "&nbsp;"}</div>
            <div class="cracha-detalhe">
              <b>CPF</b> ${fmtCPF(t.cpf)}<br>
              <b>Matrícula</b> #${esc(idTrab)}<br>
              <b>Admissão</b> ${fmtData(t.admissao || t.inicio)}<br>
              <b>Tipo sanguíneo</b> ${v(t.tipoSanguineo)}<br>
              <b>Emergência</b> ${fmtTel(t.emergenciaTel)}
            </div>
          </div>
        </div>
        <div class="cracha-base">${baseCracha || "&nbsp;"}</div>
      </div>`;

  const html = `<html>
    <head>
      <meta charset="UTF-8">
      <title>Ficha Cadastral - ${esc(t.nome)}</title>
      <style>
        ${KM_PDF_PAGE_CSS}
        ${KM_PDF_CSS}
        /* específico da ficha: grade mais densa (cabe em 1 folha) e espaço da foto 3x4 */
        .sec { margin: 6px 0 4px; }
        .grade-dados > div { padding: 2px 6px; }
        .grade-dados b { margin-top: 0; }
        .grade-dados b.destaque { color: #1b1b1b; font-weight: 800; }
        .km-assinaturas { margin-top: 6px; }
        .km-assinaturas .ass { margin-top: 26px; }
        .grade-dados .c3 { grid-column: span 3; }
        .ident { display: flex; gap: 6px; align-items: flex-start; margin: 0 0 8px; }
        .ident .grade-dados { flex: 1 1 auto; min-width: 0; margin: 0; }
        .foto { flex: 0 0 24mm; width: 24mm; height: 32mm; border: 1px solid #e2e2de; background: #f5f5f2; overflow: hidden; }
        .foto.vazia, .cracha-foto.vazia { display: flex; flex-direction: column; align-items: center; justify-content: center; color: #555b61; font-size: 6.5pt; text-align: center; }
        .foto span, .cracha-foto span { font-weight: 700; letter-spacing: 0.6px; }
        .foto img, .cracha-foto img { display: block; width: 100%; height: 100%; object-fit: cover; }
        .local-data { text-align: right; font-size: 8pt; color: #555b61; margin: 6px 0 0; }
        /* fecho da ficha: "7. Dados bancários", nota LGPD e assinaturas viajam juntos — a página das assinaturas sempre leva dados do colaborador */
        .ficha-fecho { break-inside: avoid; page-break-inside: avoid; }
        /* carteira: sempre em folha própria (.quebra): os crachás são recortados e a folha assinada fica inteira para arquivo */
        .ficha-carteira { break-inside: avoid; page-break-inside: avoid; margin-top: 14px; }
        .km-continua + .ficha-carteira, .ficha-carteira > .sec:first-child, .km-continua + .ficha-fecho > .sec:first-child { margin-top: 0; }
        /* crachá (85 x 54 mm, dois por folha) */
        .crachas { display: flex; flex-wrap: nowrap; justify-content: center; gap: 8mm; margin: 4mm 0 6mm; }
        .cracha { flex: 0 0 85mm; width: 85mm; height: 54mm; border: 1.5px solid #1b1b1b; border-radius: 3mm; overflow: hidden; display: flex; flex-direction: column; background: #fff; }
        .cracha-topo { background: #1b1b1b; color: #fff; padding: 1.5mm 3mm; display: flex; justify-content: space-between; align-items: center; gap: 2mm; min-height: 7mm; }
        .cracha-empresa { font-size: 7.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; line-height: 1.15; min-width: 0; overflow: hidden; }
        .cracha-tag { font-size: 5.5pt; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #009246; white-space: nowrap; }
        .cracha-logo { max-height: 6mm; max-width: 22mm; background: #fff; border-radius: 1mm; padding: 0.5mm; }
        .cracha-corpo { flex: 1 1 auto; min-height: 0; display: flex; gap: 3mm; padding: 3mm; }
        .cracha-foto { flex: 0 0 24mm; width: 24mm; height: 32mm; border: 1px solid #e2e2de; background: #f5f5f2; overflow: hidden; font-size: 6pt; }
        .cracha-info { flex: 1 1 auto; min-width: 0; overflow: hidden; }
        .cracha-nome { font-size: 9.5pt; font-weight: 800; color: #1b1b1b; line-height: 1.1; margin-bottom: 1mm; overflow-wrap: anywhere; }
        .cracha-cargo { font-size: 6.5pt; font-weight: 700; color: #007a3a; letter-spacing: 0.3px; line-height: 1.2; margin-bottom: 1.5mm; overflow-wrap: anywhere; }
        .cracha-detalhe { font-size: 6pt; color: #2a2f33; line-height: 1.45; }
        .cracha-detalhe b { color: #555b61; font-weight: 700; text-transform: uppercase; font-size: 5.2pt; letter-spacing: 0.3px; }
        .cracha-base { background: #009246; color: #1b1b1b; font-size: 6pt; font-weight: 700; letter-spacing: 0.4px; text-align: center; padding: 1.3mm 3mm; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .bloco ol { margin: 0; padding-left: 14px; }
        .bloco li { margin: 1px 0; }
      </style>
    </head>
    <body>
      ${gerarHeaderHTML({ tipo: "Ficha Cadastral de Colaborador", periodo: matricula, empresa, subtitulo: tipoVinculo, info_extra: "Documento para arquivo interno" })}

      <div class="sec">1. Identificação pessoal</div>
      <div class="ident">
        <div class="grade-dados g4">
          ${cel("Nome completo", v(t.nome), "cheio", true)}
          ${cel("CPF", fmtCPF(t.cpf))}
          ${cel("RG", v(t.rg))}
          ${cel("Data de nascimento", fmtData(t.nasc))}
          ${cel("Estado civil", v(t.estadoCivil))}
          ${cel("Nacionalidade", v(t.nacionalidade))}
          ${cel("Naturalidade", v(t.naturalidade))}
          ${cel("Tipo sanguíneo", v(t.tipoSanguineo))}
          ${cel("Escolaridade", v(t.escolaridade))}
          ${cel("Nome do pai", v(t.nomePai), "c2")}
          ${cel("Nome da mãe", v(t.nomeMae), "c2")}
        </div>
        ${fotoHTML("foto")}
      </div>

      <div class="sec">2. Endereço e contato</div>
      <div class="grade-dados g4">
        ${cel("Endereço", v(t.endereco), "c2")}
        ${cel("Bairro", v(t.bairro))}
        ${cel("Cidade / UF", v(t.cidade))}
        ${cel("CEP", v(t.cep))}
        ${cel("Telefone celular", fmtTel(t.tel))}
        ${cel("Telefone de recado", fmtTel(t.telRecado))}
        ${cel("E-mail", v(t.email))}
      </div>

      <div class="sec">3. Dados profissionais e remuneração</div>
      <div class="grade-dados g4">
        ${cel("Cargo / função", v(t.cargo), "c2", true)}
        ${cel("Obra atual", obraAtual, "c2")}
        ${cel("Data de admissão", fmtData(t.admissao || t.inicio))}
        ${cel("CTPS / PIS", v(t.ctps || t.pis))}
        ${cel("Tipo de folha", esc(tipoFolhaLabel))}
        ${cel("Forma de cálculo", esc(formaCalcLabel))}
        ${cel("Remuneração", esc(remuneracao), "cheio", true)}
      </div>

      <div class="sec">4. Saúde e segurança <small>ASO — Atestado de Saúde Ocupacional</small></div>
      <div class="grade-dados g4">
        ${cel("Data do ASO", fmtData(t.asoData))}
        ${cel("Validade do ASO", fmtData(t.asoValidade), "", true)}
        ${cel("Situação", v(t.asoStatus) + seloASO)}
        ${cel("Convênio de saúde", v(t.convenio))}
        ${cel("Alergias / condições médicas", v(t.condicoesMedicas), "cheio")}
      </div>

      <div class="sec">5. Uniformes e EPI</div>
      <div class="grade-dados g4">
        ${cel("Camisa", v(t.tamCamisa))}
        ${cel("Calça", v(t.tamCalca))}
        ${cel("Bota", v(t.tamBota))}
        ${cel("Luva", v(t.tamLuva))}
        ${cel("Capacete", v(t.tamCapacete))}
        ${cel("EPI entregue", t.epiEntregue ? "Sim" + (vz(t.epiData) ? " — entregue em " + fmtData(t.epiData) : "") : "Não entregue", "c3")}
      </div>

      <div class="sec">6. Contato de emergência</div>
      <div class="grade-dados g4">
        ${cel("Nome", v(t.emergenciaNome), "c2")}
        ${cel("Parentesco", v(t.emergenciaParentesco))}
        ${cel("Telefone", fmtTel(t.emergenciaTel))}
      </div>

      <div class="ficha-fecho">
      <div class="sec">7. Dados bancários</div>
      <div class="grade-dados g4">
        ${cel("Banco", v(t.banco), "c2")}
        ${cel("Agência", v(t.agencia))}
        ${cel("Conta", v(t.conta) + (vz(t.tipoConta) ? " (" + esc(vz(t.tipoConta)) + ")" : ""))}
        ${cel("Chave PIX", v(t.pix), "cheio")}
      </div>

      <div class="bloco alerta"><span class="rotulo">Confidencialidade · LGPD</span>Este documento contém dados pessoais protegidos pela Lei Geral de Proteção de Dados (Lei 13.709/2018). Uso restrito à empresa emissora. Não pode ser compartilhado sem autorização do titular.</div>

      ${gerarAssinaturasHTML({ empresa, assinantes: [
        { nome: vz(t.nome), cargo: "Assinatura do colaborador · CPF " + fmtCPF(t.cpf) },
        { nome: vz(empresa.responsavel), cargo: "Responsável pela empresa" }, // o registro profissional já está no cabeçalho (e pode nomear outra pessoa)
      ] })}
      <p class="local-data">Local e data: _______________________________________ , _____ / _____ / _________</p>
      </div>

      <div class="ficha-carteira quebra">
      <div class="sec">Carteira de identificação <small>recorte na linha externa e plastifique para uso em obra</small></div>
      <div class="crachas">${cracha}${cracha}</div>
      <div class="bloco">
        <span class="rotulo">Instruções de uso</span>
        <ol>
          <li>Recorte os crachás na linha externa (um para uso, outro para arquivo).</li>
          <li>Cole uma foto 3x4 atual no espaço indicado, se ainda não houver foto.</li>
          <li>Plastifique (recomenda-se laminação de 125 microns).</li>
          <li>Use cordão ou clipe da empresa.</li>
          <li>Mantenha sempre visível durante as atividades em obra.</li>
          <li>Em caso de perda, comunique ao responsável imediatamente.</li>
        </ol>
      </div>
      <div class="nota">${esc(matricula)} · Carteira emitida com os dados cadastrados na ficha do colaborador.</div>
      </div>

      ${gerarFooterHTML({ empresa, documento: matricula })}
    </body>
  </html>`;

  abrirOuBaixarHTML(html, `Ficha-${String(t.nome || "colaborador").replace(/[^a-z0-9]/gi, "_").substring(0, 30)}`);
}

/* ════════════════════════════════════
   DETALHE DO TRABALHADOR
════════════════════════════════════ */

export function CalendarioPresenca({ trabalhador, historico, podeEditar = false, onEditarDia }) {
  const [mesOffset, setMesOffset] = useState(0);

  const hoje = new Date();
  const ref = new Date(hoje.getFullYear(), hoje.getMonth() + mesOffset, 1);
  const ano = ref.getFullYear();
  const mes = ref.getMonth();

  const chaveISODia = (dia) => `${ano}-${String(mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
  const PROXIMO_STATUS = { null: "Presente", "Presente": "Meia", "Meia": "Falta", "Falta": "Atestado", "Atestado": null };

  const tocarDia = (dia, st) => {
    if (!podeEditar || !onEditarDia) return;
    const ehFuturo = mesOffset === 0 && dia > hoje.getDate();
    if (ehFuturo) return;
    onEditarDia(chaveISODia(dia), PROXIMO_STATUS[st] !== undefined ? PROXIMO_STATUS[st] : "Presente");
  };

  const nomesMes = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  const diasSemana = ["D", "S", "T", "Q", "Q", "S", "S"];

  const primeiroDia = new Date(ano, mes, 1).getDay();
  const totalDias = new Date(ano, mes + 1, 0).getDate();

  const statusDoDia = (dia) => {
    const mm = String(mes + 1).padStart(2, "0");
    const dd = String(dia).padStart(2, "0");
    const chaveISO = `${ano}-${mm}-${dd}`;
    const registro = historico[chaveISO] || {};
    return registro[trabalhador.id] || null;
  };

  const corFundo = (st) => {
    if (st === "Presente") return "#eaf7ef";
    if (st === "Falta") return "#fdeeef";
    if (st === "Atestado") return "#fdf6e8";
    if (st === "Meia") return "#f0f1f2";
    return T.superficie2; // dia sem registro segue o tema; os status mantêm as cores fixas
  };
  const corTexto = (st) => {
    if (st === "Presente") return "#007a3a";
    if (st === "Falta") return "#b3202c";
    if (st === "Atestado") return "#9a5b00";
    if (st === "Meia") return "#454b51";
    return T.texto3;
  };

  const celulas = [];
  for (let i = 0; i < primeiroDia; i++) celulas.push(null);
  for (let d = 1; d <= totalDias; d++) celulas.push(d);

  let contPresente = 0, contFalta = 0, contAtestado = 0;
  for (let d = 1; d <= totalDias; d++) {
    const st = statusDoDia(d);
    if (st === "Presente") contPresente++;
    else if (st === "Meia") contPresente += 0.5;
    else if (st === "Falta") contFalta++;
    else if (st === "Atestado") contAtestado++;
  }

  const ehMesAtual = mesOffset === 0;

  return (
    <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <button
          onClick={() => setMesOffset(mesOffset - 1)}
          aria-label="Mês anterior"
          style={{ background: T.superficie2, border: "none", borderRadius: 8, width: 32, height: 32, fontSize: 16, cursor: "pointer", color: T.titulo, fontWeight: 700 }}
        >
          ‹
        </button>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontWeight: 800, color: T.titulo, fontSize: 14 }}>📅 {nomesMes[mes]} {ano}</div>
          <div style={{ fontSize: 10, color: T.texto2 }}>Calendário de presença</div>
        </div>
        <button
          onClick={() => setMesOffset(Math.min(0, mesOffset + 1))}
          aria-label="Próximo mês"
          disabled={ehMesAtual}
          style={{ background: ehMesAtual ? T.superficie : T.superficie2, border: "none", borderRadius: 8, width: 32, height: 32, fontSize: 16, cursor: ehMesAtual ? "default" : "pointer", color: ehMesAtual ? T.desabilitado : T.titulo, fontWeight: 700 }}
        >
          ›
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, marginBottom: 4 }}>
        {diasSemana.map((ds, i) => (
          <div key={i} style={{ textAlign: "center", fontSize: 10, fontWeight: 700, color: T.texto3, padding: "2px 0" }}>{ds}</div>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
        {celulas.map((dia, i) => {
          if (dia === null) return <div key={i} />;
          const st = statusDoDia(dia);
          const ehHoje = ehMesAtual && dia === hoje.getDate();
          return (
            <div
              key={i}
              onClick={() => tocarDia(dia, st)}
              style={{
                aspectRatio: "1",
                background: corFundo(st),
                borderRadius: 8,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                border: ehHoje ? `2px solid ${T.contorno}` : `1px solid ${T.borda}`,
                minHeight: 34,
                cursor: podeEditar && !(ehMesAtual && dia > hoje.getDate()) ? "pointer" : "default",
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 700, color: st ? corTexto(st) : T.texto3 }}>{dia}</div>
              {st && (
                <div style={{ fontSize: 9, lineHeight: 1 }}>
                  {st === "Presente" ? "✓" : st === "Meia" ? "½" : st === "Falta" ? "✕" : "⚕"}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ display: "flex", justifyContent: "space-around", marginTop: 12, paddingTop: 12, borderTop: `1px solid ${T.borda}` }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: T.sucessoTexto }}>{Number.isInteger(contPresente) ? contPresente : contPresente.toLocaleString("pt-BR")}</div>
          <div style={{ fontSize: 9, color: T.texto2 }}>Presenças</div>
        </div>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: T.erroTexto }}>{contFalta}</div>
          <div style={{ fontSize: 9, color: T.texto2 }}>Faltas</div>
        </div>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: T.avisoTexto }}>{contAtestado}</div>
          <div style={{ fontSize: 9, color: T.texto2 }}>Atestados</div>
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 14, marginTop: 10, fontSize: 9, color: T.texto3 }}>
        <span><span style={{ display: "inline-block", width: 8, height: 8, background: corFundo("Presente"), borderRadius: 2, marginRight: 3 }}></span>Presente</span>
        <span><span style={{ display: "inline-block", width: 8, height: 8, background: corFundo("Meia"), borderRadius: 2, marginRight: 3 }}></span>½ Meia</span>
        <span><span style={{ display: "inline-block", width: 8, height: 8, background: corFundo("Falta"), borderRadius: 2, marginRight: 3 }}></span>Falta</span>
        <span><span style={{ display: "inline-block", width: 8, height: 8, background: corFundo("Atestado"), borderRadius: 2, marginRight: 3 }}></span>Atestado</span>
      </div>
      {podeEditar && (
        <div style={{ textAlign: "center", marginTop: 8, fontSize: 10, color: T.titulo, fontWeight: 600, background: T.infoFundo, borderRadius: 8, padding: "6px 8px" }}>
          Modo gestor: toque no dia para corrigir (Presente → Meia → Falta → Atestado → limpar)
        </div>
      )}
    </div>
  );
}


export function TelaTrabalhadorDetalhe({ trabalhador, obras, historico, rdosEmitidos = [], empresa = {}, usuario, onBack, onEditar, onEditarPresenca }) {
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState(trabalhador || {});
  const [aberta, setAberta] = useState(trabalhador || {}); // a ficha como estava quando a edição abriu
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const { preparando, prepararFoto, outroFormulario } = useFotoDoFormulario(set);

  if (!trabalhador) return null;
  const editar = () => { outroFormulario(); setForm(trabalhador); setAberta(trabalhador); setEditando(true); };
  const obra = obras.find(o => mesmoId(o.id, trabalhador.obraId));
  const dias = ultimosDias(30);
  const stats = { Presente: 0, Meia: 0, Falta: 0, Atestado: 0, "Sem registro": 0 };
  dias.forEach(d => {
    const s = (historico[d] || {})[trabalhador.id] || "Sem registro";
    stats[s] = (stats[s] || 0) + 1;
  });
  // Mesma regra da folha: meia diária = 0,5 presença. A taxa é sobre os dias COM registro
  // (antes dividia por 30 dias corridos — fim de semana e dia sem lançamento derrubavam a taxa — e ignorava a meia).
  const presencas = stats.Presente + 0.5 * stats.Meia;
  const diasRegistrados = stats.Presente + stats.Meia + stats.Falta + stats.Atestado;
  const presPct = diasRegistrados ? Math.round((presencas / diasRegistrados) * 100) : 0;
  const fmtN = n => Number.isInteger(n) ? String(n) : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

  // Grava só o que a pessoa mudou, por cima da ficha de agora: gravar a cópia inteira desfazia o que outro aparelho mudou
  // com a ficha aberta (o "Último pagamento" voltava e o ciclo era pago de novo). Obra com código canônico.
  const salvar = () => {
    const mudou = Object.fromEntries(Object.entries(form).filter(([k, v]) => v !== aberta[k]));
    if ("obraId" in mudou) mudou.obraId = normId(mudou.obraId);
    onEditar({ ...trabalhador, ...mudou });
    setEditando(false);
  };

  // ASO próximo do vencimento?
  let asoStatusInfo = null;
  {
    const dias = diasAte(trabalhador.asoValidade); // NaN sem data: nenhum dos três
    if (dias < 0) asoStatusInfo = { texto: `Vencido há ${Math.abs(dias)} dias`, cor: RED, icon: "❌" };
    else if (dias <= 30) asoStatusInfo = { texto: `Vence em ${dias} dia(s)`, cor: ORANGE, icon: "⚠️" };
    else if (dias > 30) asoStatusInfo = { texto: `Válido por ${dias} dias`, cor: GREEN, icon: "✅" };
  }

  // Aniversário próximo?
  let aniversarioProximo = null;
  if (trabalhador.nasc) {
    try {
      const [d, m] = trabalhador.nasc.includes("/") ? trabalhador.nasc.split("/") : trabalhador.nasc.split("-").reverse();
      const hoje = new Date();
      const aniv = new Date(hoje.getFullYear(), parseInt(m) - 1, parseInt(d));
      if (aniv < hoje) aniv.setFullYear(hoje.getFullYear() + 1);
      const dias = Math.ceil((aniv - hoje) / (1000 * 60 * 60 * 24));
      if (dias <= 30) aniversarioProximo = dias;
    } catch (e) {}
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Detalhes" sub={trabalhador.nome} onBack={onBack} right={
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={() => gerarFichaCadastralPDF(trabalhador, obra, empresa)} title="Imprimir Ficha" style={{ background: "rgba(255,255,255,0.15)", border: "none", color: "#fff", borderRadius: 8, padding: "6px 10px", cursor: "pointer", fontSize: 14, fontWeight: 600 }}>🖨️</button>
          <button onClick={editar} style={{ background: "rgba(255,255,255,0.15)", border: "none", color: "#fff", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}><IconeLapis tam={14} /> Editar</button>
        </div>
      } />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <div style={{ background: T.superficie, borderRadius: 14, padding: 18, textAlign: "center", marginBottom: 12, boxShadow: T.sombra }}>
          {trabalhador.foto ? (
            <img src={trabalhador.foto} alt="" style={{ width: 90, height: 90, borderRadius: 45, objectFit: "cover", border: `3px solid ${NAVY}`, marginBottom: 8 }} />
          ) : (
            <div style={{ width: 80, height: 80, borderRadius: 40, background: NAVY, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 40, marginBottom: 8 }}>👷</div>
          )}
          <div style={{ fontWeight: 800, color: T.titulo, fontSize: 20 }}>{trabalhador.nome}</div>
          <div style={{ fontSize: 13, color: T.texto2 }}>{trabalhador.cargo}</div>
          <div style={{ fontSize: 12, color: T.texto2, marginTop: 4 }}>{obra?.nome || "—"}{trabalhador.obraTemporaria && " · apenas hoje"}</div>

          {/* Status ASO */}
          {trabalhador.asoStatus && (
            <div style={{ marginTop: 8 }}>
              <span style={{
                display: "inline-block", padding: "4px 12px", borderRadius: 14, fontSize: 11, fontWeight: 700,
                background: trabalhador.asoStatus === "Apto" ? T.sucessoFundo : trabalhador.asoStatus === "Inapto" ? T.erroFundo : T.avisoFundo,
                color: trabalhador.asoStatus === "Apto" ? GREEN : trabalhador.asoStatus === "Inapto" ? RED : ORANGE,
                border: `1px solid ${trabalhador.asoStatus === "Apto" ? GREEN : trabalhador.asoStatus === "Inapto" ? RED : ORANGE}33`,
              }}>
                {trabalhador.asoStatus === "Apto" ? "✅" : trabalhador.asoStatus === "Inapto" ? "❌" : "⚠️"} {trabalhador.asoStatus}
              </span>
            </div>
          )}

          {aniversarioProximo !== null && (
            <div style={{ marginTop: 8, background: T.avisoFundo, color: T.avisoTexto, borderRadius: 20, padding: "4px 12px", display: "inline-block", fontSize: 11, fontWeight: 700 }}>
              🎂 {aniversarioProximo === 0 ? "Aniversário hoje!" : aniversarioProximo === 1 ? "Aniversário amanhã!" : `Aniversário em ${aniversarioProximo} dias`}
            </div>
          )}
        </div>

        <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>📋 Dados Pessoais</div>
          {[
            { l: "CPF", v: trabalhador.cpf || "—" },
            { l: "RG", v: trabalhador.rg || "—" },
            { l: "Nascimento", v: dataBr(trabalhador.nasc) || "—" },
            { l: "Telefone", v: trabalhador.tel || "—" },
            { l: "Data de início", v: dataBr(trabalhador.inicio) || "—" },
            { l: "💰 Diária", v: trabalhador.diaria ? `R$ ${(numeroBR(trabalhador.diaria) || 0).toFixed(2)}/dia` : "—" },
            { l: "Quinzena cheia (10 dias)", v: trabalhador.diaria ? `R$ ${((numeroBR(trabalhador.diaria) || 0) * 10).toFixed(2)}` : "—" },
          ].map(d => (
            <div key={d.l} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: `1px solid ${T.borda}` }}>
              <span style={{ fontSize: 13, color: T.texto2 }}>{d.l}</span>
              <span style={{ fontSize: 13, color: T.titulo, fontWeight: 600 }}>{d.v}</span>
            </div>
          ))}
        </div>

        <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>👕 EPI / Uniforme</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {[
              { l: "👕 Camisa", v: trabalhador.tamCamisa },
              { l: "👖 Calça", v: trabalhador.tamCalca },
              { l: "👢 Bota", v: trabalhador.tamBota },
              { l: "🧤 Luva", v: trabalhador.tamLuva },
              { l: "⛑️ Capacete", v: trabalhador.tamCapacete },
            ].map(d => (
              <div key={d.l} style={{ background: T.superficie2, borderRadius: 8, padding: "8px 10px" }}>
                <div style={{ fontSize: 10, color: T.texto2 }}>{d.l}</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: T.titulo }}>{d.v || "—"}</div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 10, padding: "8px 12px", borderRadius: 8, background: trabalhador.epiEntregue ? T.sucessoFundo : T.erroFundo, display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 16 }}>{trabalhador.epiEntregue ? "✅" : "⚠️"}</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: trabalhador.epiEntregue ? GREEN : RED }}>
                {trabalhador.epiEntregue ? "EPI Entregue" : "EPI Pendente"}
              </div>
              {trabalhador.epiEntregue && trabalhador.epiData && (
                <div style={{ fontSize: 10, color: T.texto2 }}>Entregue em {dataBr(trabalhador.epiData)}</div>
              )}
            </div>
          </div>
        </div>

        <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>📊 Frequência (30 dias)</div>
          <div style={{ textAlign: "center", marginBottom: 12 }}>
            <div style={{ fontSize: 36, fontWeight: 800, color: presPct >= 80 ? GREEN : presPct >= 50 ? ORANGE : RED }}>{presPct}%</div>
            <div style={{ fontSize: 11, color: T.texto2 }}>Taxa de presença{diasRegistrados ? ` · ${fmtN(presencas)} de ${diasRegistrados} dia${diasRegistrados > 1 ? "s" : ""} com registro` : " · sem registros"}</div>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <div style={{ flex: 1, background: T.sucessoFundo, borderRadius: 8, padding: "6px 4px", textAlign: "center" }}><div style={{ fontWeight: 800, color: GREEN }}>{fmtN(presencas)}</div><div style={{ fontSize: 9, color: T.texto2 }}>Presenças{stats.Meia ? ` (${stats.Meia} meia${stats.Meia > 1 ? "s" : ""})` : ""}</div></div>
            <div style={{ flex: 1, background: T.erroFundo, borderRadius: 8, padding: "6px 4px", textAlign: "center" }}><div style={{ fontWeight: 800, color: RED }}>{stats.Falta}</div><div style={{ fontSize: 9, color: T.texto2 }}>Falta</div></div>
            <div style={{ flex: 1, background: T.avisoFundo, borderRadius: 8, padding: "6px 4px", textAlign: "center" }}><div style={{ fontWeight: 800, color: ORANGE }}>{stats.Atestado}</div><div style={{ fontSize: 9, color: T.texto2 }}>Atestado</div></div>
          </div>
        </div>

        {/* CALENDÁRIO DE PRESENÇA DO MÊS (gestor pode corrigir) */}
        <CalendarioPresenca
          trabalhador={trabalhador}
          historico={historico}
          podeEditar={usuario?.perfil === "gestor"}
          onEditarDia={(dataISO, novoStatus) => onEditarPresenca && onEditarPresenca(dataISO, trabalhador.id, novoStatus)}
        />

        {/* ALIMENTAÇÃO DO MÊS */}
        {(() => {
          const hoje = new Date();
          const mes = hoje.getMonth();
          const ano = hoje.getFullYear();
          const rdosMes = rdosEmitidos.filter(r => {
            if (!r.data) return false;
            try { const [d, m, y] = r.data.split("/"); return parseInt(m) - 1 === mes && parseInt(y) === ano; } catch { return false; }
          });
          let qtdManha = 0, qtdTarde = 0, qtdMarmita = 0, qtdLanche = 0, totalAli = 0;
          rdosMes.forEach(r => {
            const ali = (r.alimentacao || {})[trabalhador.id];
            if (!ali) return;
            // Só soma o que tem preço configurado em Sistema → Empresa (sem valor inventado)
            if (ali.cafeManha) { qtdManha++; totalAli += (precoAlim(empresa, "cafeManha") ?? 0); }
            if (ali.cafeTarde) { qtdTarde++; totalAli += (precoAlim(empresa, "cafeTarde") ?? 0); }
            if (ali.marmita) { qtdMarmita++; totalAli += (precoAlim(empresa, "marmita") ?? 0); }
            if (ali.lanche) { qtdLanche++; totalAli += (precoAlim(empresa, "lanche") ?? 0); }
          });
          if (rdosMes.length === 0) return null;
          return (
            <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
              <div style={{ display: "flex", alignItems: "center", marginBottom: 10 }}>
                <div style={{ fontWeight: 800, color: T.titulo, fontSize: 14, flex: 1 }}>☕ Alimentação no mês</div>
                {/* Badge de destaque: laranja fixo da paleta (texto branco), igual nos dois temas */}
                <div style={{ background: ORANGE, color: "#fff", padding: "4px 10px", borderRadius: 6, fontWeight: 800, fontSize: 13 }}>R$ {totalAli.toFixed(2)}</div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 6 }}>
                <div style={{ background: T.avisoFundo, padding: 8, borderRadius: 8, textAlign: "center" }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: T.avisoTexto }}>{qtdManha}</div>
                  <div style={{ fontSize: 9, color: T.texto2 }}>☕ Manhã</div>
                </div>
                <div style={{ background: T.avisoFundo, padding: 8, borderRadius: 8, textAlign: "center" }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: T.avisoTexto }}>{qtdTarde}</div>
                  <div style={{ fontSize: 9, color: T.texto2 }}>☕ Tarde</div>
                </div>
                <div style={{ background: T.erroFundo, padding: 8, borderRadius: 8, textAlign: "center" }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: RED }}>{qtdMarmita}</div>
                  <div style={{ fontSize: 9, color: T.texto2 }}>🍱 Marmita</div>
                </div>
                <div style={{ background: T.infoFundo, padding: 8, borderRadius: 8, textAlign: "center" }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: T.infoTexto }}>{qtdLanche}</div>
                  <div style={{ fontSize: 9, color: T.texto2 }}>🥪 Lanche</div>
                </div>
              </div>
              <div style={{ fontSize: 10, color: T.texto2, marginTop: 8, textAlign: "center", fontStyle: "italic" }}>Baseado em {rdosMes.length} RDO(s) no mês</div>
            </div>
          );
        })()}

        <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>🏥 Exame Médico (ASO)</div>
          {!trabalhador.asoData && !trabalhador.asoValidade ? (
            <div style={{ color: T.texto3, fontSize: 12, fontStyle: "italic", textAlign: "center", padding: 8 }}>Nenhum exame cadastrado.</div>
          ) : (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: `1px solid ${T.borda}` }}>
                <span style={{ fontSize: 13, color: T.texto2 }}>Data do exame</span>
                <span style={{ fontSize: 13, color: T.titulo, fontWeight: 600 }}>{dataBr(trabalhador.asoData) || "—"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: `1px solid ${T.borda}` }}>
                <span style={{ fontSize: 13, color: T.texto2 }}>Validade</span>
                <span style={{ fontSize: 13, color: T.titulo, fontWeight: 600 }}>{dataBr(trabalhador.asoValidade) || "—"}</span>
              </div>
              {asoStatusInfo && (
                <div style={{ marginTop: 8, padding: "8px 12px", borderRadius: 8, background: asoStatusInfo.cor === RED ? T.erroFundo : asoStatusInfo.cor === ORANGE ? T.avisoFundo : T.sucessoFundo, color: asoStatusInfo.cor, fontWeight: 700, fontSize: 13, textAlign: "center" }}>
                  {asoStatusInfo.icon} {asoStatusInfo.texto}
                </div>
              )}
            </>
          )}
        </div>

        {(trabalhador.docCtps || trabalhador.docCpf || trabalhador.docComprov) && (
          <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
            <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>📋 Documentos Anexados</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
              {[
                { k: "docCtps", l: "CTPS", icon: "📘" },
                { k: "docCpf", l: "CPF/RG", icon: "🆔" },
                { k: "docComprov", l: "Residência", icon: "🏠" },
              ].map(d => (
                <div key={d.k} style={{ textAlign: "center" }}>
                  {trabalhador[d.k] ? (
                    <a href={trabalhador[d.k]} target="_blank" rel="noreferrer">
                      <img src={trabalhador[d.k]} alt={d.l} style={{ width: "100%", height: 80, objectFit: "cover", borderRadius: 8, border: `1px solid ${T.borda}`, cursor: "pointer" }} />
                    </a>
                  ) : (
                    <div style={{ height: 80, background: T.superficie2, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, color: T.desabilitado }}>—</div>
                  )}
                  <div style={{ fontSize: 10, color: T.texto2, marginTop: 4 }}>{d.icon} {d.l}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {trabalhador.tel && (
          <a href={`https://wa.me/55${trabalhador.tel.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" style={{ display: "block", textDecoration: "none", marginBottom: 12 }}>
            <div style={{ background: "#25D366", color: "#fff", borderRadius: 12, padding: "12px 16px", textAlign: "center", fontWeight: 700, fontSize: 14, boxShadow: "0 3px 10px #25D36644" }}>
              💬 Chamar no WhatsApp
            </div>
          </a>
        )}

        {/* IMPRIMIR FICHA CADASTRAL */}
        <Btn label="Imprimir ficha cadastral (A4)" color={NAVY} onClick={() => gerarFichaCadastralPDF(trabalhador, obra, empresa)} style={{ marginTop: 10 }} />
        <div style={{ fontSize: 10, color: T.texto2, textAlign: "center", marginTop: 4, fontStyle: "italic" }}>Documento oficial pra arquivo físico (gaveteiro)</div>
      </div>
      <KMFooter />

      <Modal show={editando} title="Editar Trabalhador" onClose={() => setEditando(false)}>
        {/* FOTO */}
        <div style={{ textAlign: "center", marginBottom: 12 }}>
          {form.foto ? (
            <div style={{ position: "relative", display: "inline-block" }}>
              <img src={form.foto} alt="" style={{ width: 80, height: 80, borderRadius: 40, objectFit: "cover", border: `2px solid ${NAVY}` }} />
              <button onClick={() => set("foto", null)} style={{ position: "absolute", top: -4, right: -4, background: RED, color: "#fff", border: "none", borderRadius: 12, width: 24, height: 24, fontSize: 12, cursor: "pointer" }}>✕</button>
            </div>
          ) : (
            <div style={{ width: 80, height: 80, borderRadius: 40, background: T.infoFundo, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 36 }}>👤</div>
          )}
          <div style={{ marginTop: 6 }}>
            <label style={{ background: T.infoFundo, border: "none", borderRadius: 16, padding: "5px 12px", fontSize: 11, fontWeight: 700, color: T.titulo, cursor: "pointer", display: "inline-block" }}>{form.foto ? "Trocar" : "Adicionar foto"}
              <input type="file" accept="image/*" capture="user" onChange={e => prepararFoto("foto", e.target.files?.[0], { ladoMax: 800 })} style={{ display: "none" }} />
            </label>
          </div>
        </div>

        <div style={{ fontSize: 13, color: T.texto2, marginBottom: 10, fontWeight: 700 }}>👤 Dados Pessoais</div>
        <label style={labelS}>Nome Completo</label>
        <input value={form.nome || ""} onChange={e => set("nome", e.target.value)} style={inputS} />
        <label style={labelS}>CPF</label>
        <input value={form.cpf || ""} onChange={e => set("cpf", e.target.value)} placeholder="000.000.000-00" style={inputS} />
        <label style={labelS}>RG</label>
        <input value={form.rg || ""} onChange={e => set("rg", e.target.value)} placeholder="00.000.000-0" style={inputS} />
        <label style={labelS}>Data de Nascimento</label>
        <input value={form.nasc || ""} onChange={e => set("nasc", e.target.value)} placeholder="DD/MM/AAAA" style={inputS} />
        <label style={labelS}>Estado Civil</label>
        <select value={form.estadoCivil || ""} onChange={e => set("estadoCivil", e.target.value)} style={selS}>
          <option value="">—</option><option>Solteiro(a)</option><option>Casado(a)</option><option>União Estável</option><option>Divorciado(a)</option><option>Viúvo(a)</option>
        </select>
        <label style={labelS}>Naturalidade (cidade-UF onde nasceu)</label>
        <input value={form.naturalidade || ""} onChange={e => set("naturalidade", e.target.value)} placeholder="Ex: Alegre - ES" style={inputS} />
        <label style={labelS}>Nome do Pai</label>
        <input value={form.nomePai || ""} onChange={e => set("nomePai", e.target.value)} style={inputS} />
        <label style={labelS}>Nome da Mãe</label>
        <input value={form.nomeMae || ""} onChange={e => set("nomeMae", e.target.value)} style={inputS} />

        <div style={{ fontSize: 13, color: T.texto2, marginBottom: 10, fontWeight: 700, marginTop: 10 }}>📞 Contato</div>
        <label style={labelS}>Telefone / WhatsApp</label>
        <input value={form.tel || ""} onChange={e => set("tel", e.target.value)} placeholder="(27) 9 0000-0000" style={inputS} />
        <label style={labelS}>Telefone para recado</label>
        <input value={form.telRecado || ""} onChange={e => set("telRecado", e.target.value)} placeholder="(27) 0000-0000" style={inputS} />
        <label style={labelS}>E-mail</label>
        <input value={form.email || ""} onChange={e => set("email", e.target.value)} placeholder="email@exemplo.com" style={inputS} />
        <label style={labelS}>Endereço completo</label>
        <input value={form.endereco || ""} onChange={e => set("endereco", e.target.value)} placeholder="Rua, número, complemento" style={inputS} />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <label style={labelS}>Bairro</label>
            <input value={form.bairro || ""} onChange={e => set("bairro", e.target.value)} style={inputS} />
          </div>
          <div>
            <label style={labelS}>Cidade / UF</label>
            <input value={form.cidade || ""} onChange={e => set("cidade", e.target.value)} placeholder="Alegre - ES" style={inputS} />
          </div>
        </div>
        <label style={labelS}>CEP</label>
        <input value={form.cep || ""} onChange={e => set("cep", e.target.value)} placeholder="29500-000" style={inputS} />

        <div style={{ fontSize: 13, color: T.texto2, marginBottom: 10, fontWeight: 700, marginTop: 10 }}>💼 Contratuais</div>
        <label style={labelS}>Cargo</label>
        <select value={form.cargo || ""} onChange={e => set("cargo", e.target.value)} style={selS}>
          <option value="">Selecione</option>
          {CARGOS.map(c => <option key={c}>{c}</option>)}
        </select>
        <label style={labelS}>Obra</label>
        <select value={form.obraId || ""} onChange={e => set("obraId", normId(e.target.value))} style={selS}>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>
        <label style={labelS}>Data de Admissão</label>
        <input value={(() => {
          // Aceita formatos: "YYYY-MM-DD" (já correto), "DD/MM/YYYY" (BR antigo) ou vazio
          const v = form.admissao || form.inicio || "";
          if (!v) return "";
          if (v.includes("-") && v.length === 10) return v; // já está em YYYY-MM-DD
          if (v.includes("/")) {
            // Converter DD/MM/YYYY para YYYY-MM-DD
            const partes = v.split("/");
            if (partes.length === 3) {
              const [d, m, a] = partes;
              return `${a.padStart(4, "0")}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
            }
          }
          return "";
        })()} onChange={e => set("admissao", e.target.value)} type="date" style={{ ...dateS }} />
        <label style={labelS}>Valor da Diária (R$/dia)</label>
        <input value={String(form.diaria ?? "").includes(",") ? numeroBR(form.diaria) ?? "" : form.diaria || ""} onChange={e => set("diaria", e.target.value)} type="number" placeholder="100" style={inputS} />
        <label style={labelS}>CTPS / PIS</label>
        <input value={form.ctps || ""} onChange={e => set("ctps", e.target.value)} placeholder="Carteira de Trabalho ou PIS" style={inputS} />

        <div style={{ fontSize: 13, color: T.texto2, marginBottom: 10, fontWeight: 700, marginTop: 10 }}>💼 Folha de Pagamento</div>
        <div style={{ background: T.avisoFundo, border: `1px solid ${GOLD}`, borderRadius: 8, padding: "8px 10px", marginBottom: 10, fontSize: 11, color: T.avisoTexto, lineHeight: 1.5 }}>
          💡 Defina como esse trabalhador será pago. Cada um pode ter seu próprio regime (semanal, quinzenal ou mensal).
        </div>
        <label style={labelS}>Tipo de folha</label>
        <select value={form.tipoFolha || "quinzenal"} onChange={e => set("tipoFolha", e.target.value)} style={selS}>
          <option value="semanal">📅 Semanal (7 dias)</option>
          <option value="quinzenal">📆 Quinzenal (15 dias) — padrão</option>
          <option value="mensal">🗓️ Mensal (30 dias)</option>
          <option value="personalizado">⚙️ Personalizado (cliente define)</option>
        </select>
        <label style={labelS}>Equipe de pagamento</label>
        <select value={form.equipe ? String(form.equipe) : ""} onChange={e => set("equipe", e.target.value ? Number(e.target.value) : null)} style={selS}>
          <option value="">Sem equipe (paga à parte)</option>
          <option value="1">Equipe 1</option>
          <option value="2">Equipe 2</option>
          <option value="3">Equipe 3</option>
        </select>
        <div style={{ fontSize: 10, color: T.texto2, marginTop: -4, marginBottom: 10, lineHeight: 1.4 }}>
          Quem é da mesma equipe recebe no mesmo dia. Na Folha "Por Ciclo" dá para filtrar e fechar a equipe inteira de uma vez.
        </div>
        {form.tipoFolha === "semanal" && (
          <>
            <label style={labelS}>Dia de pagamento da semana</label>
            <select value={form.diaPagamento || "Sexta-feira"} onChange={e => set("diaPagamento", e.target.value)} style={selS}>
              <option>Segunda-feira</option>
              <option>Terça-feira</option>
              <option>Quarta-feira</option>
              <option>Quinta-feira</option>
              <option>Sexta-feira</option>
              <option>Sábado</option>
              <option>Domingo</option>
            </select>
          </>
        )}
        {form.tipoFolha === "quinzenal" && (
          <>
            <label style={labelS}>Dias de fechamento da quinzena</label>
            <select value={form.diaFechamento || "1_15"} onChange={e => set("diaFechamento", e.target.value)} style={selS}>
              <option value="1_15">Dia 1 ao 15 | Dia 16 ao último</option>
              <option value="3_17">Dia 3 ao 17 | Dia 18 ao 2 (mês seguinte)</option>
              <option value="5_20">Dia 5 ao 20 | Dia 21 ao 4 (mês seguinte)</option>
              <option value="custom">Personalizado (defino na folha)</option>
            </select>
          </>
        )}
        {form.tipoFolha === "mensal" && (
          <>
            <label style={labelS}>Dia de pagamento do mês</label>
            <input value={form.diaPagamentoMes || "5"} onChange={e => set("diaPagamentoMes", e.target.value)} type="number" min="1" max="31" placeholder="Ex: 5 (todo dia 5)" style={inputS} />
            <label style={labelS}>Início do período de cálculo</label>
            <select value={form.inicioMes || "1"} onChange={e => set("inicioMes", e.target.value)} style={selS}>
              <option value="1">Dia 1 ao último dia do mês</option>
              <option value="21_anterior">Dia 21 do mês anterior ao 20 do mês</option>
              <option value="custom">Personalizado</option>
            </select>
          </>
        )}
        {form.tipoFolha === "personalizado" && (
          <div style={{ background: T.infoFundo, border: `1px solid ${BLUE}`, borderRadius: 8, padding: "8px 10px", marginBottom: 10, fontSize: 11, color: T.infoTexto, lineHeight: 1.5 }}>
            ℹ️ O período da folha será definido manualmente cada vez que você gerar a folha desse trabalhador.
          </div>
        )}
        <label style={labelS}>Último pagamento (âncora do ciclo)</label>
        <input value={form.ultimoPagamento || ""} onChange={e => set("ultimoPagamento", e.target.value)} type="date" style={{ ...dateS }} />
        <div style={{ fontSize: 10, color: T.texto2, marginTop: -4, marginBottom: 10, lineHeight: 1.4 }}>
          Data da última sexta em que recebeu. A folha "Por Ciclo" usa isso para abrir o próximo período automaticamente (seg–sex).
        </div>
        <label style={labelS}>Forma de cálculo do dia</label>
        <select value={form.formaCalculo || "diaria"} onChange={e => set("formaCalculo", e.target.value)} style={selS}>
          <option value="diaria">Por diária (R$ × dias trabalhados)</option>
          <option value="mensal_fixo">Salário mensal fixo (sem variação)</option>
          <option value="hora">Por hora trabalhada (em breve)</option>
          <option value="producao">Por produção / empreitada (em breve)</option>
        </select>
        {form.formaCalculo === "mensal_fixo" && (
          <>
            <label style={labelS}>Salário mensal fixo (R$)</label>
            <input value={String(form.salarioFixo ?? "").includes(",") ? numeroBR(form.salarioFixo) ?? "" : form.salarioFixo || ""} onChange={e => set("salarioFixo", e.target.value)} type="number" placeholder="Ex: 3000" style={inputS} />
          </>
        )}

        <label style={labelS}>Dias não trabalhados que pagam · hora extra</label>
        <div style={{ display: "flex", gap: 8, marginBottom: 4 }}>
          {[{ k: "pagaFeriado", l: "🎉 Feriado nacional" }, { k: "pagaAtestado", l: "🏥 Atestado" }, { k: "pagaHoraExtra", l: "⏱️ Hora extra" }].map(o => {
            const ehCLT = (form.formaCalculo || "diaria") === "mensal_fixo";
            // Hora extra segue a empresa (Sistema → Empresa) quando a ficha não diz nada;
            // os outros dois seguem o regime CLT, como antes.
            const padrao = o.k === "pagaHoraExtra" ? empresa?.heAutomatica === true : ehCLT;
            const ativo = form[o.k] !== undefined ? form[o.k] === true : padrao;
            return (
              <button key={o.k} type="button" onClick={() => set(o.k, !ativo)} style={{
                flex: 1, padding: "10px 8px", borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: "pointer", textAlign: "center",
                border: ativo ? `2px solid ${GREEN}` : `1.5px solid ${T.borda}`,
                background: ativo ? T.sucessoFundo : T.superficie2, color: ativo ? T.sucessoTexto : T.texto3, // verde escuro fixo sumiria no tema escuro
              }}>
                {o.l}<br />{ativo ? "✓ Paga" : "Não paga"}
              </button>
            );
          })}
        </div>
        <div style={{ fontSize: 11, color: T.texto2, marginBottom: 12 }}>
          💡 Padrão: feriado e atestado, salário fixo recebe e diarista não; hora extra segue o que está em Sistema › Empresa. Ajuste por trabalhador.
        </div>

        <div style={{ fontSize: 13, color: T.texto2, marginBottom: 10, fontWeight: 700, marginTop: 10 }}>🏥 Saúde / ASO</div>
        <label style={labelS}>Data do exame</label>
        <input value={(() => {
          const v = form.asoData || ""; if (!v) return "";
          if (v.includes("-") && v.length === 10) return v;
          if (v.includes("/")) { const p = v.split("/"); if (p.length === 3) return `${p[2].padStart(4,"0")}-${p[1].padStart(2,"0")}-${p[0].padStart(2,"0")}`; }
          return "";
        })()} onChange={e => set("asoData", e.target.value)} type="date" style={{ ...dateS }} />
        <label style={labelS}>Validade</label>
        <input value={(() => {
          const v = form.asoValidade || ""; if (!v) return "";
          if (v.includes("-") && v.length === 10) return v;
          if (v.includes("/")) { const p = v.split("/"); if (p.length === 3) return `${p[2].padStart(4,"0")}-${p[1].padStart(2,"0")}-${p[0].padStart(2,"0")}`; }
          return "";
        })()} onChange={e => set("asoValidade", e.target.value)} type="date" style={{ ...dateS }} />
        <label style={labelS}>Status</label>
        <select value={form.asoStatus || "Apto"} onChange={e => set("asoStatus", e.target.value)} style={selS}>
          <option>Apto</option><option>Apto com restrições</option><option>Inapto</option>
        </select>
        <label style={labelS}>Tipo Sanguíneo</label>
        <select value={form.tipoSanguineo || ""} onChange={e => set("tipoSanguineo", e.target.value)} style={selS}>
          <option value="">—</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map(t => <option key={t}>{t}</option>)}
        </select>
        <label style={labelS}>Alergias / Condições Médicas</label>
        <input value={form.condicoesMedicas || ""} onChange={e => set("condicoesMedicas", e.target.value)} placeholder="Ex: hipertensão, alergia a antibiótico" style={inputS} />
        <label style={labelS}>Convênio / Plano de Saúde</label>
        <input value={form.convenio || ""} onChange={e => set("convenio", e.target.value)} style={inputS} />

        <div style={{ fontSize: 13, color: T.texto2, marginBottom: 10, fontWeight: 700, marginTop: 10 }}>🚨 Contato de Emergência</div>
        <label style={labelS}>Nome</label>
        <input value={form.emergenciaNome || ""} onChange={e => set("emergenciaNome", e.target.value)} style={inputS} />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <label style={labelS}>Parentesco</label>
            <input value={form.emergenciaParentesco || ""} onChange={e => set("emergenciaParentesco", e.target.value)} placeholder="Esposa, Pai, Irmão..." style={inputS} />
          </div>
          <div>
            <label style={labelS}>Telefone</label>
            <input value={form.emergenciaTel || ""} onChange={e => set("emergenciaTel", e.target.value)} placeholder="(27) 9 0000-0000" style={inputS} />
          </div>
        </div>

        <div style={{ fontSize: 13, color: T.texto2, marginBottom: 10, fontWeight: 700, marginTop: 10 }}>🏦 Dados Bancários</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <label style={labelS}>Banco</label>
            <input value={form.banco || ""} onChange={e => set("banco", e.target.value)} placeholder="Ex: Caixa, BB" style={inputS} />
          </div>
          <div>
            <label style={labelS}>Tipo</label>
            <select value={form.tipoConta || ""} onChange={e => set("tipoConta", e.target.value)} style={selS}>
              <option value="">—</option><option>Corrente</option><option>Poupança</option>
            </select>
          </div>
          <div>
            <label style={labelS}>Agência</label>
            <input value={form.agencia || ""} onChange={e => set("agencia", e.target.value)} style={inputS} />
          </div>
          <div>
            <label style={labelS}>Conta</label>
            <input value={form.conta || ""} onChange={e => set("conta", e.target.value)} style={inputS} />
          </div>
        </div>
        <label style={labelS}>Chave PIX</label>
        <input value={form.pix || ""} onChange={e => set("pix", e.target.value)} placeholder="CPF, telefone, email ou chave aleatória" style={inputS} />

        <div style={{ fontSize: 13, color: T.texto2, marginBottom: 10, fontWeight: 700, marginTop: 10 }}>👕 EPI / Uniforme</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <label style={labelS}>Camisa</label>
            <select value={form.tamCamisa || ""} onChange={e => set("tamCamisa", e.target.value)} style={selS}>
              <option value="">—</option>{["PP", "P", "M", "G", "GG", "XGG", "XXGG"].map(t => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label style={labelS}>Calça</label>
            <select value={form.tamCalca || ""} onChange={e => set("tamCalca", e.target.value)} style={selS}>
              <option value="">—</option>{["36", "38", "40", "42", "44", "46", "48", "50", "52"].map(t => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label style={labelS}>Bota</label>
            <select value={form.tamBota || ""} onChange={e => set("tamBota", e.target.value)} style={selS}>
              <option value="">—</option>{["35", "36", "37", "38", "39", "40", "41", "42", "43", "44", "45", "46"].map(t => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label style={labelS}>Luva</label>
            <select value={form.tamLuva || ""} onChange={e => set("tamLuva", e.target.value)} style={selS}>
              <option value="">—</option>{["P", "M", "G", "GG"].map(t => <option key={t}>{t}</option>)}
            </select>
          </div>
        </div>
        <label style={labelS}>Capacete</label>
        <select value={form.tamCapacete || ""} onChange={e => set("tamCapacete", e.target.value)} style={selS}>
          <option value="">—</option>
          <option>Único (ajustável)</option><option>Pequeno</option><option>Médio</option><option>Grande</option>
        </select>

        <div style={{ background: T.infoFundo, borderRadius: 10, padding: "10px 12px", marginBottom: 12 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13, color: T.titulo, fontWeight: 600 }}>
            <input type="checkbox" checked={!!form.epiEntregue} onChange={e => set("epiEntregue", e.target.checked)} style={{ width: 18, height: 18 }} />
            EPI/Uniforme entregue
          </label>
          {form.epiEntregue && (
            <div style={{ marginTop: 8 }}>
              <label style={labelS}>Data de entrega</label>
              <input value={form.epiData || ""} onChange={e => set("epiData", e.target.value)} type="date" style={{ ...inputS, marginBottom: 0 }} />
            </div>
          )}
        </div>

        <label style={labelS}>Observações Gerais</label>
        <textarea value={form.observacoes || ""} onChange={e => set("observacoes", e.target.value)} rows={3} placeholder="Anotações importantes sobre o colaborador" style={{ ...inputS, fontFamily: "inherit" }} />

        <Btn label={preparando ? ROTULO_PREPARANDO : "SALVAR"} color={GREEN} disabled={preparando} onClick={salvar} />
      </Modal>
    </div>
  );
}

/* ════════════════════════════════════
   MENSAGENS
════════════════════════════════════ */

export function TelaFerias({ obras, trabalhadores, ferias, onBack, onAdd, onRemove }) {
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ trabId: "", inicio: "", fim: "", obs: "" });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  // Dias de calendário, com o último dia incluído (em UTC a pessoa saía das férias um dia antes)
  const emFerias = ferias.filter(f => diasAte(f.inicio) <= 0 && diasAte(f.fim) >= 0);
  const futuras = ferias.filter(f => diasAte(f.inicio) > 0);
  const passadas = ferias.filter(f => diasAte(f.fim) < 0);

  const salvar = () => {
    if (!form.trabId || !form.inicio || !form.fim) return;
    onAdd({ id: Date.now(), trabId: normId(form.trabId), inicio: form.inicio, fim: form.fim, obs: form.obs });
    setModal(false);
    setForm({ trabId: "", inicio: "", fim: "", obs: "" });
  };

  const renderItem = (f, color) => {
    const t = trabalhadores.find(x => mesmoId(x.id, f.trabId));
    const obra = obras.find(o => mesmoId(o.id, t?.obraId));
    return (
      <div key={f.id} style={{ background: T.superficie, borderRadius: 12, padding: "10px 14px", marginBottom: 8, display: "flex", alignItems: "center", boxShadow: T.sombra, borderLeft: `4px solid ${color}` }}>
        <div style={{ width: 30, height: 30, borderRadius: 15, background: NAVY, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, marginRight: 10 }}>🌴</div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, color: T.titulo, fontSize: 13 }}>{t?.nome || "—"}</div>
          <div style={{ fontSize: 11, color: T.texto2 }}>{t?.cargo} • {obra?.nome}</div>
          <div style={{ fontSize: 11, color, fontWeight: 700, marginTop: 2 }}>{dataBr(f.inicio)} → {dataBr(f.fim)}</div>
          {f.obs && <div style={{ fontSize: 10, color: T.texto3, fontStyle: "italic" }}>{f.obs}</div>}
        </div>
        <button title="Remover" className="km-botao-remover" onClick={() => { confirmar(`Remover as férias de ${t?.nome || "—"}?`, () => { onRemove(f.id); }); }} style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}><IconeLixeira /></button>
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Férias" sub="Escala de descanso" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
          <div style={{ flex: 1, background: GREEN, borderRadius: 10, padding: "10px 6px", textAlign: "center", color: "#fff" }}>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{emFerias.length}</div>
            <div style={{ fontSize: 10 }}>Em férias</div>
          </div>
          <div style={{ flex: 1, background: BLUE, borderRadius: 10, padding: "10px 6px", textAlign: "center", color: "#fff" }}>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{futuras.length}</div>
            <div style={{ fontSize: 10 }}>Programadas</div>
          </div>
          <div style={{ flex: 1, background: T.texto3, borderRadius: 10, padding: "10px 6px", textAlign: "center", color: "#fff" }}>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{passadas.length}</div>
            <div style={{ fontSize: 10 }}>Concluídas</div>
          </div>
        </div>

        {emFerias.length > 0 && <>
          <div style={{ fontWeight: 700, color: T.titulo, marginBottom: 8, fontSize: 13 }}>🌴 Em férias agora</div>
          {emFerias.map(f => renderItem(f, GREEN))}
        </>}
        {futuras.length > 0 && <>
          <div style={{ fontWeight: 700, color: T.titulo, marginBottom: 8, fontSize: 13, marginTop: 12 }}>📅 Programadas</div>
          {futuras.map(f => renderItem(f, BLUE))}
        </>}
        {passadas.length > 0 && <>
          <div style={{ fontWeight: 700, color: T.titulo, marginBottom: 8, fontSize: 13, marginTop: 12 }}>✓ Concluídas</div>
          {passadas.slice(0, 5).map(f => renderItem(f, T.texto3))}
        </>}

        <Btn label="Programar Férias" color={NAVY} onClick={() => setModal(true)} style={{ marginTop: 12 }} />
      </div>
      <KMFooter />

      <Modal show={modal} title="Programar Férias" onClose={() => setModal(false)}>
        <label style={labelS}>Trabalhador</label>
        <select value={form.trabId ?? ""} onChange={e => set("trabId", normId(e.target.value))} style={selS}>
          <option value="">Selecione</option>
          {trabalhadores.map(t => <option key={t.id} value={t.id}>{t.nome} — {t.cargo}</option>)}
        </select>
        <label style={labelS}>Data início</label>
        <input value={form.inicio} onChange={e => set("inicio", e.target.value)} type="date" style={dateS} />
        <label style={labelS}>Data fim</label>
        <input value={form.fim} onChange={e => set("fim", e.target.value)} type="date" style={dateS} />
        <label style={labelS}>Observação (opcional)</label>
        <input value={form.obs} onChange={e => set("obs", e.target.value)} placeholder="Férias regulares 30 dias..." style={inputS} />
        <Btn label="SALVAR" color={GREEN} onClick={salvar} />
      </Modal>
    </div>
  );
}

/* ════════════════════════════════════
   RDO ABNT — Relatório Diário com numeração e PDF padrão ABNT
════════════════════════════════════ */

export function TelaRH({ obras, trabalhadores, onBack, onVerTrabalhador }) {
  const [aba, setAba] = useState("aniversarios");

  // Aniversariantes do mês atual
  const hoje = new Date();
  const mesAtual = hoje.getMonth();
  const aniversariantes = trabalhadores.filter(t => {
    if (!t.nasc) return false;
    try {
      const partes = t.nasc.includes("/") ? t.nasc.split("/") : t.nasc.split("-").reverse();
      const m = parseInt(partes[1]) - 1;
      return m === mesAtual;
    } catch { return false; }
  }).map(t => {
    const partes = t.nasc.includes("/") ? t.nasc.split("/") : t.nasc.split("-").reverse();
    const dia = parseInt(partes[0]);
    return { ...t, dia };
  }).sort((a, b) => a.dia - b.dia);

  // EPI pendente
  const epiPendente = trabalhadores.filter(t => !t.epiEntregue);
  const epiEntregue = trabalhadores.filter(t => t.epiEntregue);

  const meses = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="RH" sub="Aniversários e EPI" onBack={onBack} />
      <div style={{ display: "flex", gap: 0, background: T.superficie, borderBottom: `1px solid ${T.borda}` }}>
        {[
          { v: "aniversarios", l: "🎂 Aniversários", n: aniversariantes.length },
          { v: "epi", l: "👕 EPI", n: epiPendente.length },
        ].map(a => (
          <button key={a.v} onClick={() => setAba(a.v)} style={{
            flex: 1, padding: "12px 0", background: "none", border: "none",
            borderBottom: aba === a.v ? `3px solid ${T.contorno}` : "3px solid transparent", // navy sumiria sobre a superfície escura
            color: aba === a.v ? T.titulo : T.texto3, fontWeight: aba === a.v ? 800 : 600, fontSize: 13, cursor: "pointer"
          }}>
            {a.l} {a.n > 0 && <span style={{ background: aba === a.v ? NAVY : T.desabilitadoFundo, color: "#fff", borderRadius: 10, padding: "1px 7px", fontSize: 11, marginLeft: 4 }}>{a.n}</span>}
          </button>
        ))}
      </div>
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        {aba === "aniversarios" && (
          <>
            <section style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: "16px 20px", marginBottom: 12, boxShadow: T.sombra }}>
              <div style={{ fontSize: 10.5, letterSpacing: "0.1em", textTransform: "uppercase", color: T.texto3, fontWeight: 700 }}>Aniversariantes</div>
              <div style={{ fontFamily: DISPLAY_FONT, fontSize: 26, fontWeight: 800, letterSpacing: "-0.02em", color: T.titulo, lineHeight: 1.05, marginTop: 6 }}>{meses[mesAtual]}</div>
              <div style={{ fontSize: 12, color: T.texto2, marginTop: 5, fontWeight: 600 }}>{aniversariantes.length} {aniversariantes.length === 1 ? "colaborador" : "colaboradores"} este mês</div>
            </section>

            {aniversariantes.length === 0 ? (
              <div style={{ background: T.superficie, borderRadius: 12, padding: 24, textAlign: "center", color: T.texto3 }}>
                Nenhum aniversariante em {meses[mesAtual]}.
              </div>
            ) : aniversariantes.map(t => {
              const obra = obras.find(o => mesmoId(o.id, t.obraId));
              const eHoje = t.dia === hoje.getDate();
              return (
                <div key={t.id} onClick={() => onVerTrabalhador(t)} style={{ background: eHoje ? T.avisoFundo : T.superficie, borderRadius: 12, padding: "12px 14px", marginBottom: 8, display: "flex", alignItems: "center", boxShadow: T.sombra, cursor: "pointer", borderLeft: `4px solid ${eHoje ? "#9a5b00" : "#e8b461"}` }}>
                  <div style={{ width: 50, textAlign: "center" }}>
                    <div style={{ fontSize: 22, fontWeight: 800, color: eHoje ? T.avisoTexto : T.titulo }}>{String(t.dia).padStart(2, "0")}</div>
                    <div style={{ fontSize: 9, color: T.texto2, textTransform: "uppercase" }}>{meses[mesAtual].slice(0, 3)}</div>
                  </div>
                  <div style={{ flex: 1, marginLeft: 10 }}>
                    <div style={{ fontWeight: 700, color: T.titulo, fontSize: 14 }}>
                      {eHoje && "🎉 "}{t.nome}
                    </div>
                    <div style={{ fontSize: 11, color: T.texto2 }}>{t.cargo} • {obra?.nome}</div>
                    {t.tel && (
                      <a href={`https://wa.me/55${t.tel.replace(/\D/g, "")}?text=Parab%C3%A9ns%20pelo%20seu%20anivers%C3%A1rio!`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ fontSize: 11, color: "#25D366", fontWeight: 700, textDecoration: "none" }}>💬 Mandar parabéns no WhatsApp</a>
                    )}
                  </div>
                  <span style={{ color: T.desabilitado, fontSize: 18 }}>›</span>
                </div>
              );
            })}
          </>
        )}

        {aba === "epi" && (
          <>
            <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
              <div style={{ flex: 1, background: GREEN, borderRadius: 10, padding: "10px 6px", textAlign: "center", color: "#fff" }}>
                <div style={{ fontSize: 22, fontWeight: 800 }}>{epiEntregue.length}</div>
                <div style={{ fontSize: 10 }}>EPI Entregue</div>
              </div>
              <div style={{ flex: 1, background: RED, borderRadius: 10, padding: "10px 6px", textAlign: "center", color: "#fff" }}>
                <div style={{ fontSize: 22, fontWeight: 800 }}>{epiPendente.length}</div>
                <div style={{ fontSize: 10 }}>Pendentes</div>
              </div>
            </div>

            {epiPendente.length > 0 && <>
              <div style={{ fontWeight: 700, color: RED, marginBottom: 8, fontSize: 13 }}>⚠️ EPI Pendente de Entrega</div>
              {epiPendente.map(t => {
                const obra = obras.find(o => mesmoId(o.id, t.obraId));
                const tamanhos = [t.tamCamisa && `Camisa ${t.tamCamisa}`, t.tamCalca && `Calça ${t.tamCalca}`, t.tamBota && `Bota ${t.tamBota}`].filter(Boolean).join(" • ");
                return (
                  <div key={t.id} onClick={() => onVerTrabalhador(t)} style={{ background: T.superficie, borderRadius: 12, padding: "10px 14px", marginBottom: 8, boxShadow: T.sombra, cursor: "pointer", borderLeft: `4px solid ${RED}` }}>
                    <div style={{ display: "flex", alignItems: "center" }}>
                      <div style={{ width: 34, height: 34, borderRadius: 17, background: NAVY, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, marginRight: 10 }}>👷</div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 700, color: T.titulo, fontSize: 13 }}>{t.nome}</div>
                        <div style={{ fontSize: 11, color: T.texto2 }}>{t.cargo} • {obra?.nome}</div>
                        {tamanhos && <div style={{ fontSize: 10, color: T.texto2, marginTop: 2 }}>{tamanhos}</div>}
                        {!tamanhos && <div style={{ fontSize: 10, color: ORANGE, marginTop: 2 }}>⚠️ Tamanhos não cadastrados</div>}
                      </div>
                      <span style={{ color: T.desabilitado, fontSize: 18 }}>›</span>
                    </div>
                  </div>
                );
              })}
            </>}

            {epiEntregue.length > 0 && <>
              <div style={{ fontWeight: 700, color: GREEN, marginBottom: 8, fontSize: 13, marginTop: 14 }}>✅ EPI Entregue</div>
              {epiEntregue.map(t => {
                const obra = obras.find(o => mesmoId(o.id, t.obraId));
                return (
                  <div key={t.id} onClick={() => onVerTrabalhador(t)} style={{ background: T.superficie, borderRadius: 12, padding: "10px 14px", marginBottom: 8, boxShadow: T.sombra, cursor: "pointer", borderLeft: `4px solid ${GREEN}` }}>
                    <div style={{ display: "flex", alignItems: "center" }}>
                      <div style={{ width: 34, height: 34, borderRadius: 17, background: NAVY, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, marginRight: 10 }}>👷</div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 700, color: T.titulo, fontSize: 13 }}>{t.nome}</div>
                        <div style={{ fontSize: 11, color: T.texto2 }}>{t.cargo} • {obra?.nome}</div>
                        {t.epiData && <div style={{ fontSize: 10, color: GREEN, marginTop: 2 }}>📅 Entregue em {dataBr(t.epiData)}</div>}
                      </div>
                      <span style={{ color: T.desabilitado, fontSize: 18 }}>›</span>
                    </div>
                  </div>
                );
              })}
            </>}
          </>
        )}
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   LINKS ÚTEIS — atalhos para sites externos
════════════════════════════════════ */
export const LINKS_PADRAO = [
  { id: 1, nome: "Calculadora de Concreto", url: "https://www.google.com/search?q=calculadora+de+concreto", icon: "🧮", cat: "Cálculos" },
  { id: 2, nome: "Conversor m² / m³",       url: "https://www.google.com/search?q=conversor+metro+quadrado+cubico", icon: "📐", cat: "Cálculos" },
  { id: 3, nome: "Cotação de Materiais",    url: "https://www.google.com/search?q=cotacao+material+construcao", icon: "💰", cat: "Materiais" },
  { id: 4, nome: "NBR 6118 (Concreto)",     url: "https://www.google.com/search?q=NBR+6118+concreto", icon: "📜", cat: "Normas" },
  { id: 5, nome: "Tabela TCPO",             url: "https://www.google.com/search?q=tabela+TCPO", icon: "📊", cat: "Cálculos" },
  { id: 6, nome: "WhatsApp Web",            url: "https://web.whatsapp.com", icon: "💬", cat: "Comunicação" },
  { id: 7, nome: "Google Maps",             url: "https://maps.google.com", icon: "🗺️", cat: "Comunicação" },
  { id: 8, nome: "Receita Federal CNPJ",    url: "https://servicos.receita.fazenda.gov.br/Servicos/cnpjreva/Cnpjreva_Solicitacao.asp", icon: "🏛️", cat: "Documentos" },
  { id: 9, nome: "Buscador SINAPI (preços de referência)", url: "https://buscadorsinapi.com.br", icon: "📊", cat: "Materiais" },
];


export function TelaContatos({ obras, trabalhadores, usuarios, onBack, onVerTrabalhador }) {
  const [busca, setBusca] = useState("");
  const [filtroObra, setFiltroObra] = useState("todas");
  const [aba, setAba] = useState("trabalhadores"); // trabalhadores | encarregados

  const lista = aba === "trabalhadores"
    ? trabalhadores.filter(t => t.tel)
    : usuarios.filter(u => u.perfil === "encarregado" && u.tel);

  const filtrados = lista.filter(p => {
    const passaObra = filtroObra === "todas" || mesmoId(p.obraId, filtroObra);
    const passaBusca = !busca || nomeBusca(p).includes(busca.toLowerCase()) || (p.cargo || "").toLowerCase().includes(busca.toLowerCase());
    return passaObra && passaBusca;
  });

  // Agrupar por obra
  const grupos = {};
  filtrados.forEach(p => {
    const obra = obras.find(o => mesmoId(o.id, p.obraId));
    const nomeObra = obra?.nome || "Sem obra";
    (grupos[nomeObra] = grupos[nomeObra] || []).push(p);
  });

  const limparTel = (tel) => tel?.replace(/\D/g, "") || "";

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Contatos" sub="Lista telefônica" onBack={onBack} />
      <div style={{ display: "flex", gap: 0, background: T.superficie, borderBottom: `1px solid ${T.borda}` }}>
        {[
          { v: "trabalhadores", l: "👷 Trabalhadores", n: trabalhadores.filter(t => t.tel).length },
          { v: "encarregados", l: "🏢 Encarregados", n: usuarios.filter(u => u.perfil === "encarregado" && u.tel).length },
        ].map(a => (
          <button key={a.v} onClick={() => setAba(a.v)} style={{
            flex: 1, padding: "12px 0", background: "none", border: "none",
            borderBottom: aba === a.v ? `3px solid ${T.contorno}` : "3px solid transparent", // navy sumiria sobre a superfície escura
            color: aba === a.v ? T.titulo : T.texto3, fontWeight: aba === a.v ? 800 : 600, fontSize: 13, cursor: "pointer"
          }}>
            {a.l} <span style={{ background: aba === a.v ? NAVY : T.desabilitadoFundo, color: "#fff", borderRadius: 10, padding: "1px 7px", fontSize: 10, marginLeft: 4 }}>{a.n}</span>
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="🔍 Buscar por nome ou cargo..." style={inputS} />

        {aba === "trabalhadores" && (
          <select value={filtroObra} onChange={e => setFiltroObra(normId(e.target.value))} style={{ ...selS, marginBottom: 12 }}>
            <option value="todas">Todas as obras</option>
            {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
          </select>
        )}

        {filtrados.length === 0 && (
          <div style={{ background: T.superficie, borderRadius: 12, padding: 30, textAlign: "center", color: T.texto3 }}>
            📞 {lista.length === 0 ? "Nenhum contato com telefone cadastrado." : "Nenhum resultado para a busca."}
          </div>
        )}

        {Object.entries(grupos).map(([nomeObra, pessoas]) => (
          <div key={nomeObra} style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 11, color: T.texto2, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8, fontWeight: 700 }}>{nomeObra}</div>
            {pessoas.map(p => {
              const tel = limparTel(p.tel);
              return (
                <div key={p.id} style={{ background: T.superficie, borderRadius: 12, padding: "10px 12px", marginBottom: 6, display: "flex", alignItems: "center", boxShadow: T.sombra }}>
                  <div onClick={() => onVerTrabalhador && aba === "trabalhadores" && onVerTrabalhador(p)} style={{ width: 38, height: 38, borderRadius: 19, background: NAVY, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, marginRight: 10, cursor: aba === "trabalhadores" ? "pointer" : "default" }}>
                    {aba === "trabalhadores" ? "👷" : "🏢"}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }} onClick={() => onVerTrabalhador && aba === "trabalhadores" && onVerTrabalhador(p)}>
                    <div style={{ fontWeight: 700, color: T.titulo, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.nome}</div>
                    <div style={{ fontSize: 11, color: T.texto2 }}>{p.cargo || "Encarregado"} • {p.tel}</div>
                  </div>
                  <a href={`tel:+55${tel}`} style={{ background: BLUE, color: "#fff", borderRadius: 8, width: 36, height: 36, display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none", marginRight: 6, fontSize: 16 }}>📞</a>
                  <a href={`https://wa.me/55${tel}`} target="_blank" rel="noreferrer" style={{ background: "#25D366", color: "#fff", borderRadius: 8, width: 36, height: 36, display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none", fontSize: 16 }}>💬</a>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   ADIANTAMENTOS / VALES
════════════════════════════════════ */

export function TelaAdiantamentos({ obras, trabalhadores, adiantamentos, onBack, onAdd, onRemove }) {
  const escritorio = !!useEscritorio(); // escritório: histórico em Tabela; celular: cartões de sempre
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ trabId: "", valor: "", motivo: "", data: new Date().toLocaleDateString("pt-BR") });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const salvar = () => {
    if (!form.trabId || !form.valor) return;
    if (!dataCompleta(form.data)) { alert("⚠️ Escolha a data do vale: é por ela que a folha sabe quando descontar."); return; }
    onAdd({ id: Date.now(), trabId: normId(form.trabId), valor: parseFloat(form.valor), motivo: form.motivo, data: dataBr(form.data), ts: Date.now(), descontado: false });
    setForm({ trabId: "", valor: "", motivo: "", data: new Date().toLocaleDateString("pt-BR") });
    setModal(false);
  };

  // Adiantamentos do mês atual (vale gravado como "05/12/2026" ou "2026-12-05")
  const ehMesAtual = data => dataIso(data).startsWith(dataIso(new Date()).slice(0, 7));

  const valeEsquecido = a => valeSemData(a) && saldoDoVale(a) > 0;
  const adiantMes = adiantamentos.filter(a => ehMesAtual(a.data));
  const totalMes = adiantMes.reduce((s, a) => s + (numeroBR(a.valor) || 0), 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Adiantamentos" sub="Vales e antecipações" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <section style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: "18px 20px", marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontSize: 10.5, letterSpacing: "0.1em", textTransform: "uppercase", color: T.texto3, fontWeight: 700 }}>Total adiantado este mês</div>
          <div style={{ fontFamily: DISPLAY_FONT, fontSize: 32, fontWeight: 800, letterSpacing: "-0.025em", color: T.titulo, lineHeight: 1.05, marginTop: 6, fontVariantNumeric: "tabular-nums" }}><span style={{ fontSize: 17, fontWeight: 700, color: T.texto2 }}>R$ </span>{totalMes.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</div>
          <div style={{ fontSize: 12, color: T.texto2, marginTop: 6, fontWeight: 600 }}>{adiantMes.length} {adiantMes.length === 1 ? "adiantamento registrado" : "adiantamentos registrados"}</div>
        </section>

        <div style={{ background: T.avisoFundo, borderRadius: 10, padding: "10px 14px", fontSize: 11, color: T.avisoTexto, marginBottom: 12 }}>
          💡 Cada vale é descontado uma vez só, na folha cujo período inclui a data dele (qualquer regime). Ao arquivar a folha, o vale fica marcado como descontado. Se o vale for maior que o pagamento, o que faltar passa para a próxima folha.
        </div>

        <Btn label="Registrar Adiantamento" color={ORANGE} onClick={() => setModal(true)} style={{ marginBottom: 14 }} />

        <div style={{ fontWeight: 700, color: T.titulo, marginBottom: 8, fontSize: 13 }}>📜 Histórico</div>
        {adiantamentos.length === 0 && <div style={{ background: T.superficie, borderRadius: 12, padding: 20, textAlign: "center", color: T.texto3 }}>Nenhum adiantamento registrado.</div>}
        {escritorio && adiantamentos.length > 0 && (
          <Tabela
            linhas={[...adiantamentos].sort((a, b) => b.ts - a.ts).map(a => {
              const t = trabalhadores.find(x => mesmoId(x.id, a.trabId));
              const obra = obras.find(o => mesmoId(o.id, t?.obraId));
              return { ...a, t, obra };
            })}
            colunas={[
              { chave: "data", titulo: "Data", render: a => valeEsquecido(a) ? <span style={{ display: "block", whiteSpace: "normal", maxWidth: 200, lineHeight: 1.3, color: RED, fontWeight: 700 }}>⚠️ {a.data || "sem data"}: não entra em nenhuma folha. Remova e registre de novo.</span> : a.data },
              { chave: "trab", titulo: "Trabalhador", render: a => <span style={{ fontWeight: 700, color: T.titulo }}>{a.t?.nome || "—"}</span> },
              { chave: "cargo", titulo: "Cargo · Obra", render: a => <span style={{ color: T.texto2 }}>{[a.t?.cargo, a.obra?.nome].filter(Boolean).join(" · ") || "—"}</span> },
              { chave: "motivo", titulo: "Motivo", render: a => a.motivo ? <span style={{ display: "block", whiteSpace: "normal", overflowWrap: "break-word", maxWidth: 200, lineHeight: 1.3, color: T.texto2, fontStyle: "italic" }}>{a.motivo}</span> : <span style={{ color: T.texto3 }}>—</span> },
              { chave: "valor", titulo: "Valor", alinhar: "right", render: a => <span style={{ fontWeight: 800, color: ORANGE }}>R$ {(numeroBR(a.valor) || 0).toFixed(2)}</span> },
              { chave: "descontado", titulo: "Descontado em", render: a => a.descontadoEm ? <span style={{ color: GREEN, fontWeight: 700 }}>✅ {a.descontadoEm}</span> : <span style={{ color: T.texto3 }}>{descontadoDoVale(a) > 0 ? `Falta R$ ${saldoDoVale(a).toFixed(2)}` : "Pendente"}</span> },
              { chave: "acao", titulo: "", alinhar: "right", largura: 48, render: a => (
                <button className="km-botao-remover" type="button" title="Remover adiantamento" onClick={e => { e.stopPropagation(); confirmar("Remover este adiantamento?", () => { onRemove(a.id); }); }} style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}><IconeLixeira /></button>
              ) },
            ]}
          />
        )}
        {!escritorio && [...adiantamentos].sort((a, b) => b.ts - a.ts).map(a => {
          const t = trabalhadores.find(x => mesmoId(x.id, a.trabId));
          const obra = obras.find(o => mesmoId(o.id, t?.obraId));
          return (
            <div key={a.id} style={{ background: T.superficie, borderRadius: 12, padding: "10px 14px", marginBottom: 8, boxShadow: T.sombra, borderLeft: `4px solid ${ORANGE}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, color: T.titulo, fontSize: 13 }}>{t?.nome || "—"}</div>
                  <div style={{ fontSize: 11, color: T.texto2 }}>{t?.cargo} • {obra?.nome}</div>
                  <div style={{ fontSize: 10, color: T.texto2, marginTop: 2 }}>📅 {a.data}</div>
                  {valeEsquecido(a) && <div style={{ fontSize: 10, color: RED, fontWeight: 700, marginTop: 2 }}>⚠️ Data inválida: este vale não entra em nenhuma folha. Remova e registre de novo.</div>}
                  {a.descontadoEm && <div style={{ fontSize: 10, color: GREEN, fontWeight: 700, marginTop: 2 }}>✅ Descontado em {a.descontadoEm}</div>}
                  {!a.descontadoEm && descontadoDoVale(a) > 0 && <div style={{ fontSize: 10, color: ORANGE, fontWeight: 700, marginTop: 2 }}>Descontado R$ {descontadoDoVale(a).toFixed(2)} · falta R$ {saldoDoVale(a).toFixed(2)}</div>}
                  {a.motivo && <div style={{ fontSize: 11, color: T.texto2, fontStyle: "italic", marginTop: 2 }}>"{a.motivo}"</div>}
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 16, fontWeight: 800, color: ORANGE }}>R$ {(numeroBR(a.valor) || 0).toFixed(2)}</div>
                  <button title="Remover" className="km-botao-remover" onClick={() => { confirmar("Remover este adiantamento?", () => { onRemove(a.id); }); }} style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}><IconeLixeira /></button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <KMFooter />

      <Modal show={modal} title="Novo Adiantamento" onClose={() => setModal(false)}>
        <label style={labelS}>Trabalhador</label>
        <select value={form.trabId ?? ""} onChange={e => set("trabId", normId(e.target.value))} style={selS}>
          <option value="">Selecione</option>
          {trabalhadores.map(t => <option key={t.id} value={t.id}>{t.nome} — {t.cargo}</option>)}
        </select>
        <label style={labelS}>Valor (R$)</label>
        <input value={form.valor} onChange={e => set("valor", e.target.value)} type="number" placeholder="500,00" style={inputS} />
        <label style={labelS}>Motivo (opcional)</label>
        <input value={form.motivo} onChange={e => set("motivo", e.target.value)} placeholder="Ex: emergência, mercado, etc." style={inputS} />
        <label style={labelS}>Data</label>
        {/* ano pela metade ("0002") fica como o navegador mandou: convertido, o campo se apagava no meio da digitação */}
        <input type="date" value={dataIso(form.data) || form.data || ""} onChange={e => set("data", e.target.value)} style={dateS} />
        <Btn label="REGISTRAR" color={GREEN} onClick={salvar} />
      </Modal>
    </div>
  );
}

/* ════════════════════════════════════
   EXAMES MÉDICOS (ASO) — controle e renovação
════════════════════════════════════ */

export function TelaExames({ obras, trabalhadores, empresa: empresaProp, onBack, onVerTrabalhador }) {
  // Empresa cliente para o documento: vem por prop; sem prop, lê o cadastro salvo (Sistema → Empresa)
  const [empresaSalva, setEmpresaSalva] = useState({});
  useEffect(() => {
    if (empresaProp && Object.keys(empresaProp).length) return;
    let vivo = true;
    store.get("empresa").then(e => { if (vivo && e && typeof e === "object") setEmpresaSalva(e); }).catch(() => {});
    return () => { vivo = false; };
  }, [empresaProp]);
  const empresa = (empresaProp && Object.keys(empresaProp).length) ? empresaProp : empresaSalva;
  const [filtro, setFiltro] = useState("vence_30"); // vence_30 | vencido | apto | inapto | sem_aso

  const checaASO = (t) => {
    if (!t.asoValidade) return { tem: false };
    const dias = diasAte(t.asoValidade);
    return { tem: !Number.isNaN(dias), dias, vencido: dias < 0, vencendo: dias >= 0 && dias <= 30, ok: dias > 30 };
  };

  const trabComStatus = trabalhadores.map(t => ({ ...t, _aso: checaASO(t) }));

  const grupos = {
    vencido: trabComStatus.filter(t => t._aso.vencido),
    vence_30: trabComStatus.filter(t => t._aso.vencendo),
    apto: trabComStatus.filter(t => t._aso.ok && t.asoStatus === "Apto"),
    inapto: trabComStatus.filter(t => t.asoStatus === "Inapto" || t.asoStatus === "Apto com restrições"),
    sem_aso: trabComStatus.filter(t => !t._aso.tem),
  };

  const lista = grupos[filtro] || [];

  const exportar = () => {
    const titulo = { vencido: "ASO Vencidos", vence_30: "ASO Vencendo (30 dias)", apto: "Aptos", inapto: "Inaptos / Restrições", sem_aso: "Sem ASO Cadastrado" }[filtro];
    const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    // "YYYY-MM-DD" lido como texto (new Date("YYYY-MM-DD") é UTC → um dia a menos no Brasil)
    const fmtDataDoc = (d) => {
      if (!d) return "—";
      const s = String(d).trim();
      const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return `${m[3]}/${m[2]}/${m[1]}`;
      if (s.includes("/")) return esc(s);
      const dt = new Date(s);
      return isNaN(dt) ? esc(s) : dt.toLocaleDateString("pt-BR");
    };
    const prazo = (a) => {
      if (!a.tem) return "";
      const dias = n => Math.abs(n) + (Math.abs(n) === 1 ? " dia" : " dias");
      if (a.vencido) return `<br><small class="txt-erro">vencido há ${dias(a.dias)}</small>`;
      if (a.vencendo) return `<br><small class="txt-alerta">vence em ${dias(a.dias)}</small>`;
      return `<br><small class="txt-cinza">faltam ${dias(a.dias)}</small>`;
    };
    const selo = (t) => {
      if (!t._aso.tem) return `<span class="selo">Sem ASO</span>`;
      const st = String(t.asoStatus || "").trim();
      if (!st) return "—";
      return `<span class="selo ${st === "Apto" ? "ok" : "erro"}">${esc(st)}</span>`;
    };
    const linhas = lista.map((t, i) => {
      const obra = obras.find(o => mesmoId(o.id, t.obraId));
      return `<tr>
            <td class="num">${i + 1}</td>
            <td><b>${esc(t.nome)}</b></td>
            <td>${esc(t.cargo || "—")}</td>
            <td>${esc(obra?.nome || "—")}</td>
            <td class="centro">${fmtDataDoc(t.asoValidade)}${prazo(t._aso)}</td>
            <td>${selo(t)}</td>
            <td>${esc(t.tel || "—")}</td>
          </tr>`;
    }).join("");
    const html = `<html><head><meta charset="UTF-8"><title>Controle de Exames Médicos - ${esc(titulo)}</title>
      <style>
        ${KM_PDF_PAGE_CSS}
        ${KM_PDF_CSS}
        /* específico deste documento: etiqueta de situação pode quebrar em duas linhas dentro da tabela */
        .quadro .selo { white-space: normal; }
        .quadro td small { font-size: 7pt; }
      </style></head><body>
      ${gerarHeaderHTML({ tipo: "Controle de Exames Médicos (ASO)", periodo: titulo, empresa, info_extra: `${lista.length} trabalhador(es) na lista` })}
      <div class="kpis">
        <div class="kpi erro"><b>${grupos.vencido.length}</b><span>ASO vencidos</span></div>
        <div class="kpi alerta"><b>${grupos.vence_30.length}</b><span>Vencendo em 30 dias</span></div>
        <div class="kpi ok"><b>${grupos.apto.length}</b><span>Aptos</span></div>
        <div class="kpi erro"><b>${grupos.inapto.length}</b><span>Inaptos / restrições</span></div>
        <div class="kpi"><b>${grupos.sem_aso.length}</b><span>Sem ASO cadastrado</span></div>
      </div>
      <div class="sec">${esc(titulo)} <small>${lista.length} trabalhador(es) · todas as obras</small></div>
      <table class="quadro">
        <thead><tr>
          <th style="width:4%" class="num">Nº</th>
          <th style="width:20%">Nome</th>
          <th style="width:18%">Cargo</th>
          <th style="width:15%">Obra</th>
          <th style="width:14%" class="centro">Validade do ASO</th>
          <th style="width:11%">Situação</th>
          <th style="width:18%">Telefone</th>
        </tr></thead>
        <tbody>${linhas || `<tr><td class="vazio" colspan="7">Sem registros</td></tr>`}</tbody>
      </table>
      <div class="nota">ASO = Atestado de Saúde Ocupacional (NR-7). Prazos contados a partir da data de emissão deste documento; a situação (Apto / Inapto / restrições) é a registrada na ficha do trabalhador.</div>
      ${gerarFooterHTML({ empresa })}
      </body></html>`;
    abrirOuBaixarHTML(html, `Exames-ASO-${titulo.replace(/[^a-z0-9]/gi, "_")}`);
  };

  const cores = {
    vencido: { bg: RED, light: T.erroFundo, icon: "❌", titulo: "ASO Vencido" },
    vence_30: { bg: ORANGE, light: T.avisoFundo, icon: "⚠️", titulo: "Vencendo em 30 dias" },
    apto: { bg: GREEN, light: T.sucessoFundo, icon: "✅", titulo: "Aptos" },
    inapto: { bg: RED, light: T.erroFundo, icon: "🚫", titulo: "Inaptos / Restrições" },
    sem_aso: { bg: "#767b81", light: T.superficie2, icon: "❓", titulo: "Sem ASO" }, // bg fica hex: recebe sufixo alfa (`${c.bg}33`)
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Exames Médicos" sub="Controle de ASO" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>

        {/* Resumo */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 14 }}>
          {Object.entries(grupos).map(([k, l]) => {
            const c = cores[k];
            return (
              <button key={k} onClick={() => setFiltro(k)} style={{ background: filtro === k ? c.bg : T.superficie, color: filtro === k ? "#fff" : T.titulo, border: filtro === k ? "none" : `1.5px solid ${c.bg}33`, borderRadius: 12, padding: "10px 8px", cursor: "pointer", textAlign: "left", boxShadow: filtro === k ? `0 4px 14px ${c.bg}55` : "none" }}>
                <div style={{ fontSize: 22 }}>{c.icon}</div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>{l.length}</div>
                <div style={{ fontSize: 10, opacity: filtro === k ? 0.9 : 0.7 }}>{c.titulo}</div>
              </button>
            );
          })}
        </div>

        <div style={{ fontWeight: 700, color: T.titulo, marginBottom: 8, fontSize: 13, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span>{cores[filtro].icon} {cores[filtro].titulo} • {lista.length}</span>
          {lista.length > 0 && <button onClick={exportar} style={{ background: "none", border: `1px solid ${T.borda2}`, color: T.acento, borderRadius: 6, padding: "4px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>📄 PDF</button>}
        </div>

        {lista.length === 0 ? (
          <div style={{ background: T.superficie, borderRadius: 12, padding: 24, textAlign: "center", color: T.texto3 }}>
            {filtro === "vencido" && "🎉 Nenhum exame vencido!"}
            {filtro === "vence_30" && "✅ Nenhum exame vencendo nos próximos 30 dias."}
            {filtro === "apto" && "Nenhum trabalhador apto cadastrado."}
            {filtro === "inapto" && "✅ Nenhum trabalhador inapto."}
            {filtro === "sem_aso" && "🎉 Todos os trabalhadores têm ASO cadastrado."}
          </div>
        ) : lista.map(t => {
          const obra = obras.find(o => mesmoId(o.id, t.obraId));
          return (
            <div key={t.id} onClick={() => onVerTrabalhador(t)} style={{ background: T.superficie, borderRadius: 12, padding: "10px 12px", marginBottom: 8, display: "flex", alignItems: "center", boxShadow: T.sombra, cursor: "pointer", borderLeft: `4px solid ${cores[filtro].bg}` }}>
              {t.foto ? (
                <img src={t.foto} alt="" style={{ width: 40, height: 40, borderRadius: 20, objectFit: "cover", marginRight: 10, flexShrink: 0 }} />
              ) : (
                <div style={{ width: 40, height: 40, borderRadius: 20, background: NAVY, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, marginRight: 10, flexShrink: 0 }}>👷</div>
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: T.titulo, fontSize: 13 }}>{t.nome}</div>
                <div style={{ fontSize: 11, color: T.texto2 }}>{t.cargo} • {obra?.nome || "—"}</div>
                {t.asoValidade && (
                  <div style={{ fontSize: 11, color: cores[filtro].bg, fontWeight: 700, marginTop: 2 }}>
                    {filtro === "vencido" && `❌ Vencido há ${Math.abs(t._aso.dias)} dia(s)`}
                    {filtro === "vence_30" && `⚠️ Vence em ${t._aso.dias} dia(s) — ${dataBr(t.asoValidade)}`}
                    {filtro === "apto" && `✅ Válido até ${dataBr(t.asoValidade)}`}
                    {filtro === "inapto" && `🚫 ${t.asoStatus}`}
                  </div>
                )}
                {filtro === "sem_aso" && <div style={{ fontSize: 11, color: T.texto2, fontStyle: "italic", marginTop: 2 }}>Sem cadastro de exame</div>}
              </div>
              {t.tel && (
                <a href={`https://wa.me/55${t.tel.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ background: "#25D366", color: "#fff", borderRadius: 7, width: 32, height: 32, display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none", fontSize: 14, marginRight: 4 }}>💬</a>
              )}
              <span style={{ color: T.desabilitado, fontSize: 18 }}>›</span>
            </div>
          );
        })}

        <div style={{ background: T.avisoFundo, borderRadius: 10, padding: "10px 14px", fontSize: 11, color: T.avisoTexto, marginTop: 14 }}>
          💡 <b>Dica:</b> Toque em um trabalhador para editar a data do próximo exame.
        </div>
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   MANUTENÇÃO PREVENTIVA — Ativos e Ferramentas
════════════════════════════════════ */
