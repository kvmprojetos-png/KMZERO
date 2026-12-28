import { useState, useEffect, useCallback, useMemo } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, PieChart, Pie, Cell, Legend } from "recharts";
import { NAVY, NAVY2, GOLD, GREEN, RED, ORANGE, BLUE, LIGHT, labelS, inputS, dateS, selS, bigBtn, css, T, ACAO, N, DISPLAY_FONT } from "../theme.js";
import { hojeStr, fmtData, ultimosDias, dataPascoa, feriadosDoAno, feriadoEm, proximaSituacaoEquip } from "../utils.js";
import { cloudRefs, enviarFotoNuvem, observarFotosNuvem, semUndefined, enviarDocNuvem, removerDocNuvem, observarColecaoNuvem, store } from "../lib/store.js";
import { FILE_DB_VERSION, FILE_STORE_NAME, openFileDB, fileStore, lerArquivoComoBase64, formatarTamanhoBytes, iconePorTipoArquivo } from "../lib/fileStore.js";
import { carregarScript, carregarPDFLibs, KM_PDF_PAGE_CSS, KM_PDF_CSS, gerarHeaderHTML, gerarFooterHTML, gerarAssinaturasHTML, fmtQtd, abrirOuBaixarHTML } from "../lib/pdf.js";
import { useFotoDoFormulario, ROTULO_PREPARANDO } from "../lib/useFotoDoFormulario.js";
import { useTema } from "../lib/useTema.js";
import { DEFAULT_FORNECEDORES, DEFAULT_OBRAS, DEFAULT_TRABALHADORES, gerarDadosMes30Dias, DEFAULT_EQUIPS, CARGOS, detectarUnidade, CATALOGO_KM_FULL, CAT_KM_BUSCA, CAT_KM_CATEGORIAS, CAT_KM_SUBCATEGORIAS, MATERIAIS_BANCO_DETALHADO, MATERIAIS_BANCO, MATERIAIS, CATALOGO_FROTA, CATALOGO_FROTA_NOMES, CATALOGO_EQUIPAMENTOS, CATALOGO_EQUIPAMENTOS_NOMES, MATERIAL_INFO, EQUIP_COLOR, STATUS_COLOR, EMPRESA_TEMPLATE, DEFAULT_FUNC_ESCRITORIO, DEFAULT_ATIVOS, VALOR_HORA_CARGO } from "../data/catalogos.js";
import { Badge, Btn, EmptyState, KMHeader, KMFooter, FotoViewer, Modal, confirmar, Assinatura, Grade, IconeLapis, IconeLixeira, CartaoGrafico, dicaGrafico } from "../components/ui.jsx";
import { normId, mesmoId } from "../lib/ids.js";
import { numeroBR } from "../lib/folha.js";
import { dataBr, diasAte } from "../lib/datas.js";

export function TelaEquip({ obra, equips, onBack, onSaveEquips }) {
  const obraEquips = equips.filter(e => mesmoId(e.obraId, obra.id));
  const [local, setLocal] = useState(obraEquips);
  const toggle = (id) => setLocal(es => es.map(e => mesmoId(e.id, id) ? { ...e, status: proximaSituacaoEquip(e.status, equips.find(x => mesmoId(x.id, id))?.status) } : e));

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Controle de Equipamentos" sub={obra.nome} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 12 }}>
        {local.map(eq => (
          <div key={eq.id} style={{ background: T.superficie, borderRadius: 12, padding: "12px 14px", marginBottom: 8, display: "flex", alignItems: "center", boxShadow: T.sombra }}>
            <div style={{ fontSize: 30, marginRight: 12 }}>{eq.icon}</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, color: T.titulo, fontSize: 14 }}>{eq.nome}</div>
              <div style={{ fontSize: 11, color: T.texto3 }}>Cód: {eq.codigo}</div>
            </div>
            <button onClick={() => toggle(eq.id)} style={{ background: EQUIP_COLOR[eq.status], color: "#fff", border: "none", borderRadius: 8, padding: "5px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>{eq.status}</button>
          </div>
        ))}
        {local.length === 0 && <div style={{ textAlign: "center", color: T.texto3, padding: 30 }}>Nenhum equipamento nesta obra.</div>}
        <Btn label="Salvar Alterações" color={GREEN} onClick={() => { onSaveEquips(local); onBack(); }} style={{ marginTop: 8 }} />
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   PAINEL GESTOR
════════════════════════════════════ */
/* ════════════════════════════════════
   TABELA RESUMO DA EQUIPE (Padrão Elite) — na home do gestor
════════════════════════════════════ */

export function TelaEquipamentosGestao({ obras, equips, onBack, onAdd, onEditar, onRemover }) {
  const [modal, setModal] = useState(false);
  const [editandoId, setEditandoId] = useState(null);
  const [filtroObra, setFiltroObra] = useState("todas");
  const [form, setForm] = useState({ nome: "", codigo: "", obraId: "", status: "Disponível", icon: "🔧" });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const lista = filtroObra === "todas" ? equips : equips.filter(e => mesmoId(e.obraId, filtroObra));

  const abrirNovo = () => { setEditandoId(null); setForm({ nome: "", codigo: "", obraId: "", status: "Disponível", icon: "🔧" }); setModal(true); };
  const abrirEdit = (eq) => { setEditandoId(eq.id); setForm(eq); setModal(true); };
  const salvar = () => {
    if (!form.nome || !form.codigo || !form.obraId) return;
    if (editandoId) onEditar({ ...form, id: editandoId, obraId: normId(form.obraId) });
    else onAdd({ ...form, id: Date.now(), obraId: normId(form.obraId) });
    setModal(false);
  };

  const ICONS = ["🔧", "🔄", "🏗️", "⚙️", "🔨", "🪓", "🧰", "🪛", "⛏️", "🪜"];

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Equipamentos" sub="Gestão completa" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 12 }}>
        <select value={filtroObra} onChange={e => setFiltroObra(normId(e.target.value) ?? "todas")} style={{ ...selS, marginBottom: 12 }}>
          <option value="todas">Todas as obras</option>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>
        {lista.map(eq => {
          const obra = obras.find(o => mesmoId(o.id, eq.obraId));
          return (
            <div key={eq.id} style={{ background: T.superficie, borderRadius: 12, padding: "12px 14px", marginBottom: 8, display: "flex", alignItems: "center", boxShadow: T.sombra }}>
              <div style={{ fontSize: 30, marginRight: 12 }}>{eq.icon}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, color: T.titulo, fontSize: 14 }}>{eq.nome}</div>
                <div style={{ fontSize: 11, color: T.texto3 }}>{eq.codigo} • {obra?.nome}</div>
              </div>
              <Badge label={eq.status} color={EQUIP_COLOR[eq.status] || "#767b81"} small />
              <button onClick={() => abrirEdit(eq)} className="km-botao-icone" title="Editar" style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0 }}><IconeLapis /></button>
              <button onClick={() => { confirmar(`Remover ${eq.nome}?`, () => { onRemover(eq.id); }); }} className="km-botao-remover" title="Remover" style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}><IconeLixeira /></button>
            </div>
          );
        })}
        {lista.length === 0 && <div style={{ textAlign: "center", color: T.texto3, padding: 20 }}>Nenhum equipamento.</div>}
        <Btn label="+ Adicionar equipamento" color={ACAO} onClick={abrirNovo} style={{ marginTop: 8 }} />
      </div>
      <KMFooter />

      <Modal show={modal} title={editandoId ? "Editar Equipamento" : "Novo Equipamento"} onClose={() => setModal(false)}>
        <label style={labelS}>Nome</label>
        <input
          value={form.nome}
          onChange={e => {
            const novoNome = e.target.value;
            set("nome", novoNome);
            // Auto-preenche o ícone se o nome bater com um do catálogo
            const itemCat = CATALOGO_EQUIPAMENTOS.find(c => c.nome === novoNome);
            if (itemCat) set("icon", itemCat.icon);
          }}
          list="catalogo-equipamentos"
          placeholder="Ex: Betoneira"
          style={inputS}
        />
        <datalist id="catalogo-equipamentos">
          {CATALOGO_EQUIPAMENTOS_NOMES.map(n => <option key={n} value={n} />)}
        </datalist>
        <label style={labelS}>Código</label>
        <input value={form.codigo} onChange={e => set("codigo", e.target.value)} placeholder="Ex: EQ045" style={inputS} />
        <label style={labelS}>Obra</label>
        <select value={form.obraId} onChange={e => set("obraId", normId(e.target.value) ?? "")} style={selS}>
          <option value="">Selecione</option>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>
        <label style={labelS}>Status</label>
        <select value={form.status} onChange={e => set("status", e.target.value)} style={selS}>
          <option>Disponível</option><option>Em Uso</option><option>Quebrada</option>
        </select>
        <label style={labelS}>Ícone</label>
        {/* Chips de seleção (aqui e nos modais abaixo): borda NAVY sumiria no escuro, então o selecionado usa T.contorno (navy no claro / teal no escuro) + T.infoFundo */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
          {ICONS.map(i => (
            <button key={i} onClick={() => set("icon", i)} style={{ width: 40, height: 40, fontSize: 22, border: form.icon === i ? `2px solid ${T.contorno}` : `1px solid ${T.borda2}`, borderRadius: 8, background: form.icon === i ? T.infoFundo : T.superficie, cursor: "pointer" }}>{i}</button>
          ))}
        </div>
        <Btn label={editandoId ? "SALVAR ALTERAÇÕES" : "ADICIONAR"} color={GREEN} onClick={salvar} />
      </Modal>
    </div>
  );
}

/* ════════════════════════════════════
   BACKUP/RESTAURAR
════════════════════════════════════ */
/* ════════════════════════════════════
   GERAR SIMULAÇÃO DE 30 DIAS
════════════════════════════════════ */

export function TelaAtivos({ obras, ativos, abastecimentos, onBack, onAdd, onEditar, onRemover, onAbastecer }) {
  const [modal, setModal] = useState(false);
  const [modalAbast, setModalAbast] = useState(null); // ativo selecionado
  const [editandoId, setEditandoId] = useState(null);
  const [filtroObra, setFiltroObra] = useState("todas");
  const [form, setForm] = useState({ tipo: "Retroescavadeira", nome: "", placa: "", obraId: "", horimetro: 0, valorHora: 80, status: "Ativo" });
  const [formAbast, setFormAbast] = useState({ litros: "", valor: "", horimetro: "", combustivel: "Diesel", fotoCupom: null });

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setAB = (k, v) => setFormAbast(f => ({ ...f, [k]: v }));

  const { preparando, prepararFoto, outroFormulario } = useFotoDoFormulario(setAB);

  const lista = filtroObra === "todas" ? ativos : ativos.filter(a => mesmoId(a.obraId, filtroObra));
  const TIPOS = ["Retroescavadeira", "Caminhão", "Betoneira Móvel", "Empilhadeira", "Caminhão Pipa", "Caminhonete", "Outro"];

  const abrirNovo = () => { setEditandoId(null); setForm({ tipo: "Retroescavadeira", nome: "", placa: "", obraId: "", horimetro: 0, valorHora: 80, status: "Ativo" }); setModal(true); };
  const abrirEdit = (a) => { setEditandoId(a.id); setForm(a); setModal(true); };
  const salvar = () => {
    if (!form.nome || !form.obraId) { alert("⚠️ Informe o nome e a obra da máquina."); return; } // betoneira e retro não têm placa
    if (editandoId) onEditar({ ...form, id: editandoId, obraId: normId(form.obraId), horimetro: parseFloat(form.horimetro) || 0, valorHora: parseFloat(form.valorHora) || 0 });
    else onAdd({ ...form, id: Date.now(), obraId: normId(form.obraId), horimetro: parseFloat(form.horimetro) || 0, valorHora: parseFloat(form.valorHora) || 0 });
    setModal(false);
  };

  const abastecer = () => {
    if (!formAbast.litros || !formAbast.valor) return;
    onAbastecer({
      id: Date.now(), ativoId: normId(modalAbast.id), obraId: normId(modalAbast.obraId),
      litros: parseFloat(formAbast.litros), valor: parseFloat(formAbast.valor),
      horimetro: parseFloat(formAbast.horimetro) || 0, combustivel: formAbast.combustivel,
      fotoCupom: formAbast.fotoCupom,
      data: new Date().toLocaleDateString("pt-BR"), ts: Date.now(),
    });
    setModalAbast(null);
    setFormAbast({ litros: "", valor: "", horimetro: "", combustivel: "Diesel", fotoCupom: null });
  };

  const ICONS = { "Retroescavadeira": "🚜", "Caminhão": "🚛", "Betoneira Móvel": "🚧", "Empilhadeira": "🏗️", "Caminhão Pipa": "🚿", "Caminhonete": "🛻", "Outro": "⚙️" };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Ativos & Frota" sub="Veículos e maquinário" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 12 }}>
        <select value={filtroObra} onChange={e => setFiltroObra(normId(e.target.value) ?? "todas")} style={{ ...selS, marginBottom: 12 }}>
          <option value="todas">Todas as obras</option>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        {lista.length > 0 && (
        <Grade min={300} gap={8} style={{ marginBottom: 8 }}>
        {lista.map(a => {
          const obra = obras.find(o => mesmoId(o.id, a.obraId));
          const meusAbast = abastecimentos.filter(x => mesmoId(x.ativoId, a.id));
          const totalAbast = meusAbast.reduce((s, x) => s + x.valor, 0);
          return (
            <div key={a.id} style={{ background: T.superficie, borderRadius: 12, padding: 12, border: `1px solid ${T.borda}`, boxShadow: T.sombra }}>
              <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
                <div style={{ fontSize: 32, marginRight: 12 }}>{ICONS[a.tipo] || "⚙️"}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, color: T.titulo, fontSize: 14 }}>{a.nome}</div>
                  <div style={{ fontSize: 11, color: T.texto2 }}>{a.tipo} • {a.placa}</div>
                  <div style={{ fontSize: 11, color: T.texto3 }}>{obra?.nome || "—"}</div>
                </div>
                <button onClick={() => abrirEdit(a)} className="km-botao-icone" title="Editar" style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0 }}><IconeLapis /></button>
                <button onClick={() => { confirmar(`Remover ${a.nome}?`, () => { onRemover(a.id); }); }} className="km-botao-remover" title="Remover" style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}><IconeLixeira /></button>
              </div>
              <div style={{ display: "flex", gap: 18, marginBottom: 10, paddingTop: 8, borderTop: `1px solid ${T.borda}` }}>
                <div>
                  <div style={{ fontSize: 9.5, letterSpacing: "0.08em", textTransform: "uppercase", color: T.texto3, fontWeight: 700, marginBottom: 2 }}>Horímetro</div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: T.titulo, fontVariantNumeric: "tabular-nums" }}>{a.horimetro}<span style={{ fontSize: 11, fontWeight: 600, color: T.texto2 }}> h</span></div>
                </div>
                <div>
                  <div style={{ fontSize: 9.5, letterSpacing: "0.08em", textTransform: "uppercase", color: T.texto3, fontWeight: 700, marginBottom: 2 }}>Valor/hora</div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: T.titulo, fontVariantNumeric: "tabular-nums" }}><span style={{ fontSize: 11, fontWeight: 600, color: T.texto2 }}>R$ </span>{a.valorHora}</div>
                </div>
                {totalAbast > 0 && (
                  <div>
                    <div style={{ fontSize: 9.5, letterSpacing: "0.08em", textTransform: "uppercase", color: T.texto3, fontWeight: 700, marginBottom: 2 }}>Combustível</div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: T.titulo, fontVariantNumeric: "tabular-nums" }}><span style={{ fontSize: 11, fontWeight: 600, color: T.texto2 }}>R$ </span>{totalAbast.toFixed(2)}</div>
                  </div>
                )}
              </div>
              <button onClick={() => { outroFormulario(); setModalAbast(a); }} style={{ width: "100%", padding: "9px", borderRadius: 8, border: `1px solid ${T.acentoBorda}`, background: "transparent", color: T.acento, fontWeight: 700, cursor: "pointer", fontSize: 12 }}>Registrar abastecimento</button>
            </div>
          );
        })}
        </Grade>
        )}
        {lista.length === 0 && (
          <EmptyState
            icon="🚜"
            titulo="Nenhum ativo cadastrado"
            subtitulo="Cadastre máquinas, veículos e equipamentos motorizados. Você poderá controlar combustível, manutenções e movimentação entre obras."
            cor={ORANGE}
          />
        )}
        <Btn label="+ Cadastrar ativo" color={ACAO} onClick={abrirNovo} style={{ marginTop: 8 }} />
      </div>
      <KMFooter />

      <Modal show={modal} title={editandoId ? "Editar Ativo" : "Novo Ativo"} onClose={() => setModal(false)}>
        <label style={labelS}>Tipo</label>
        <select value={form.tipo} onChange={e => set("tipo", e.target.value)} style={selS}>
          {TIPOS.map(t => <option key={t}>{t}</option>)}
        </select>
        <label style={labelS}>Nome / Identificação</label>
        <input
          value={form.nome}
          onChange={e => {
            const novoNome = e.target.value;
            set("nome", novoNome);
            // Auto-preenche tipo, combustível, valor-hora, etc se bater com catálogo
            const itemCat = CATALOGO_FROTA.find(c => c.nome === novoNome);
            if (itemCat) {
              set("tipo", itemCat.tipo);
              if (itemCat.combustivel) set("combustivel", itemCat.combustivel);
              if (itemCat.consumoMedio !== undefined) set("consumoMedio", itemCat.consumoMedio);
              if (itemCat.valorHora !== undefined) set("valorHora", itemCat.valorHora);
            }
          }}
          list="catalogo-frota"
          placeholder="Ex: Retro 01, Caminhão Pipa, Escavadeira..."
          style={inputS}
        />
        <datalist id="catalogo-frota">
          {CATALOGO_FROTA_NOMES.map(n => <option key={n} value={n} />)}
        </datalist>
        <label style={labelS}>Placa</label>
        <input value={form.placa} onChange={e => set("placa", e.target.value)} placeholder="ABC-1234" style={inputS} />
        <label style={labelS}>Obra</label>
        <select value={form.obraId} onChange={e => set("obraId", e.target.value === "" ? "" : normId(e.target.value))} style={selS}>
          <option value="">Selecione</option>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>
        <label style={labelS}>Horímetro / Odômetro atual</label>
        <input value={form.horimetro} onChange={e => set("horimetro", e.target.value)} type="number" placeholder="0" style={inputS} />
        <label style={labelS}>Valor por hora (R$)</label>
        <input value={form.valorHora} onChange={e => set("valorHora", e.target.value)} type="number" placeholder="80" style={inputS} />
        <Btn label={editandoId ? "SALVAR" : "ADICIONAR"} color={GREEN} onClick={salvar} />
      </Modal>

      <Modal show={!!modalAbast} title={`⛽ Abastecer ${modalAbast?.nome || ""}`} onClose={() => setModalAbast(null)}>
        <label style={labelS}>Combustível</label>
        <select value={formAbast.combustivel} onChange={e => setAB("combustivel", e.target.value)} style={selS}>
          <option>Diesel</option><option>Gasolina</option><option>Etanol</option><option>Arla</option>
        </select>
        <label style={labelS}>Litros</label>
        <input value={formAbast.litros} onChange={e => setAB("litros", e.target.value)} type="number" placeholder="50" style={inputS} />
        <label style={labelS}>Valor total (R$)</label>
        <input value={formAbast.valor} onChange={e => setAB("valor", e.target.value)} type="number" placeholder="450,00" style={inputS} />
        <label style={labelS}>Horímetro / Odômetro atual</label>
        <input value={formAbast.horimetro} onChange={e => setAB("horimetro", e.target.value)} type="number" placeholder={modalAbast?.horimetro?.toString()} style={inputS} />

        <label style={labelS}>Foto do Cupom</label>
        {formAbast.fotoCupom ? (
          <div style={{ position: "relative", marginBottom: 12 }}>
            <img src={formAbast.fotoCupom} alt="Cupom" style={{ width: "100%", borderRadius: 10, border: `1.5px solid ${T.borda}` }} />
            <button onClick={() => setAB("fotoCupom", null)} style={{ position: "absolute", top: 6, right: 6, background: RED, color: "#fff", border: "none", borderRadius: 16, width: 28, height: 28, cursor: "pointer", fontSize: 14 }}>✕</button>
          </div>
        ) : (
          <label style={{ display: "block", padding: 14, borderRadius: 10, border: `1.5px dashed ${T.borda2}`, background: T.superficie2, textAlign: "center", cursor: "pointer", fontSize: 13, color: T.texto2, marginBottom: 12 }}>
            📷 Tirar foto do cupom fiscal
            <input type="file" accept="image/*" capture="environment" onChange={e => prepararFoto("fotoCupom", e.target.files?.[0])} style={{ display: "none" }} />
          </label>
        )}

        <Btn label={preparando ? ROTULO_PREPARANDO : "REGISTRAR"} color={GREEN} disabled={preparando} onClick={abastecer} />
      </Modal>
    </div>
  );
}

/* ════════════════════════════════════
   APROPRIAÇÃO DE CUSTOS POR OBRA
════════════════════════════════════ */
/* ════════════════════════════════════
   FROTA & COMBUSTÍVEL — dashboard executivo
════════════════════════════════════ */

export function TelaFrota({ obras, ativos, abastecimentos, onBack, onNav }) {
  const [periodo, setPeriodo] = useState("mes"); // semana | mes | trimestre | ano
  const [filtroAtivo, setFiltroAtivo] = useState("todos");
  const { paleta } = useTema(); // hex do tema atual para o Recharts (var() não funciona em atributo SVG)

  const hoje = new Date();
  const calcDataInicio = () => {
    const d = new Date(hoje);
    if (periodo === "semana") d.setDate(d.getDate() - 7);
    else if (periodo === "mes") d.setMonth(d.getMonth() - 1);
    else if (periodo === "trimestre") d.setMonth(d.getMonth() - 3);
    else if (periodo === "ano") d.setFullYear(d.getFullYear() - 1);
    return d;
  };
  const dataInicio = calcDataInicio();

  const dataDeStr = (s) => {
    if (!s) return null;
    try { const [d, m, y] = s.split("/"); return new Date(parseInt(y), parseInt(m) - 1, parseInt(d)); } catch { return null; }
  };

  // Filtrar abastecimentos por período
  const abastFiltrados = (abastecimentos || []).filter(a => {
    const d = dataDeStr(a.data);
    if (!d) return false;
    if (d < dataInicio || d > hoje) return false;
    if (filtroAtivo !== "todos" && !mesmoId(a.ativoId, filtroAtivo)) return false;
    return true;
  });

  // KPIs gerais
  const totalGasto = abastFiltrados.reduce((s, a) => s + (parseFloat(a.valor) || 0), 0);
  const totalLitros = abastFiltrados.reduce((s, a) => s + (parseFloat(a.litros) || 0), 0);
  const valorPorLitro = totalLitros > 0 ? totalGasto / totalLitros : 0;
  const totalAbastecimentos = abastFiltrados.length;

  // Por veículo
  const porVeiculo = (ativos || []).map(a => {
    const abasts = abastFiltrados.filter(x => mesmoId(x.ativoId, a.id));
    const gasto = abasts.reduce((s, x) => s + (parseFloat(x.valor) || 0), 0);
    const litros = abasts.reduce((s, x) => s + (parseFloat(x.litros) || 0), 0);
    return { ativo: a, gasto, litros, qtd: abasts.length };
  }).filter(v => v.gasto > 0).sort((a, b) => b.gasto - a.gasto);

  // Por obra
  const porObra = obras.map(o => {
    const abasts = abastFiltrados.filter(x => mesmoId(x.obraId, o.id));
    const gasto = abasts.reduce((s, x) => s + (parseFloat(x.valor) || 0), 0);
    return { obra: o, gasto, qtd: abasts.length };
  }).filter(o => o.gasto > 0).sort((a, b) => b.gasto - a.gasto);

  // Evolução por dia (últimos 14 dias)
  const evolucao = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(hoje);
    d.setDate(d.getDate() - i);
    const dStr = d.toLocaleDateString("pt-BR");
    const gastoDia = abastFiltrados
      .filter(a => a.data === dStr)
      .reduce((s, a) => s + (parseFloat(a.valor) || 0), 0);
    evolucao.push({
      dia: d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
      valor: gastoDia,
    });
  }

  

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Frota & Combustível" sub="Dashboard executivo" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>

        {/* Filtros */}
        <div style={{ background: T.superficie, borderRadius: 12, padding: 12, marginBottom: 12, boxShadow: T.sombra }}>
          <label style={labelS}>Período</label>
          <div role="group" style={{ display: "flex", gap: 3, marginBottom: 10, background: T.superficie2, border: `1px solid ${T.borda}`, borderRadius: 10, padding: 3 }}>
            {[
              { v: "semana", l: "7 dias" },
              { v: "mes", l: "30 dias" },
              { v: "trimestre", l: "90 dias" },
              { v: "ano", l: "1 ano" },
            ].map(p => (
              <button key={p.v} onClick={() => setPeriodo(p.v)} aria-pressed={periodo === p.v} style={{
                flex: 1, padding: "7px 4px", borderRadius: 7,
                border: periodo === p.v ? `1px solid ${T.borda2}` : "1px solid transparent",
                background: periodo === p.v ? T.superficie : "transparent",
                color: periodo === p.v ? T.titulo : T.texto2,
                boxShadow: periodo === p.v ? T.sombra : "none",
                fontSize: 12, fontWeight: periodo === p.v ? 700 : 600, cursor: "pointer", transition: "background .15s, color .15s"
              }}>{p.l}</button>
            ))}
          </div>
          <label style={labelS}>Veículo</label>
          <select value={filtroAtivo} onChange={e => setFiltroAtivo(normId(e.target.value) ?? "todos")} style={selS}>
            <option value="todos">Todos os veículos</option>
            {(ativos || []).map(a => <option key={a.id} value={a.id}>{a.nome}</option>)}
          </select>
        </div>

        {/* KPIs */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 12 }}>
          {[
            { r: "Total gasto", v: "R$ " + totalGasto.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), n: totalAbastecimentos + (totalAbastecimentos === 1 ? " abastecimento" : " abastecimentos") },
            { r: "Litros", v: totalLitros.toFixed(0) + " L", n: "R$ " + valorPorLitro.toFixed(2) + " por litro" },
          ].map(k => (
            <div key={k.r} style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 12, padding: "14px 16px", boxShadow: T.sombra }}>
              <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: T.texto3, fontWeight: 700 }}>{k.r}</div>
              <div style={{ fontFamily: DISPLAY_FONT, fontSize: 24, fontWeight: 800, letterSpacing: "-0.02em", color: T.titulo, marginTop: 6, fontVariantNumeric: "tabular-nums" }}>{k.v}</div>
              <div style={{ fontSize: 11, color: T.texto2, marginTop: 3, fontWeight: 600 }}>{k.n}</div>
            </div>
          ))}
        </div>

        {/* Gráfico evolução */}
        <CartaoGrafico titulo="Gasto por dia" sub="últimos 14 dias">
          {evolucao.every(e => e.valor === 0) ? (
            <div style={{ color: T.texto3, fontSize: 12, padding: "12px 0" }}>Sem abastecimentos nos últimos 14 dias.</div>
          ) : (
            <ResponsiveContainer width="100%" height={170}>
              <LineChart data={evolucao} margin={{ top: 4, right: 8, left: -8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={paleta.grade} />
                <XAxis dataKey="dia" tick={{ fontSize: 10, fill: paleta.texto2 }} tickLine={false} axisLine={{ stroke: paleta.grade }} interval={1} />
                <YAxis tick={{ fontSize: 10, fill: paleta.texto2 }} tickLine={false} axisLine={false} width={56} tickFormatter={(v) => "R$ " + v} />
                <Tooltip {...dicaGrafico(paleta)} formatter={(v) => ["R$ " + v.toFixed(2), "Gasto"]} />
                <Line type="monotone" dataKey="valor" stroke={paleta.serie.tinta} strokeWidth={2} dot={{ r: 3, fill: paleta.superficie, stroke: paleta.serie.tinta, strokeWidth: 2 }} activeDot={{ r: 5, fill: paleta.serie.tinta, stroke: paleta.superficie, strokeWidth: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </CartaoGrafico>

        {/* Por veículo (barras) */}
        <CartaoGrafico titulo="Gasto por veículo">
          {porVeiculo.length === 0 ? (
            <div style={{ color: T.texto3, fontSize: 12, padding: "12px 0" }}>Nenhum abastecimento no período.</div>
          ) : (
            <>
              {porVeiculo.map((v, i) => {
                const max = porVeiculo[0].gasto;
                const pct = (v.gasto / max) * 100;
                return (
                  <div key={v.ativo.id} style={{ marginBottom: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", marginBottom: 4 }}>
                      <div style={{ flex: 1, fontSize: 11, fontWeight: 600, color: T.titulo }}>
                        {v.ativo.tipo === "Carro" ? "🚗" : v.ativo.tipo === "Moto" ? "🏍️" : v.ativo.tipo === "Caminhão" ? "🚛" : "🚜"} {v.ativo.nome}
                      </div>
                      <div style={{ fontSize: 11, fontWeight: 800, color: T.titulo }}>R$ {v.gasto.toFixed(2)}</div>
                    </div>
                    <div style={{ height: 10, background: T.superficie2, borderRadius: 5, overflow: "hidden" }}>
                      <div style={{ width: pct + "%", height: "100%", background: paleta.serie.tinta, borderRadius: "0 5px 5px 0", transition: "width 0.3s" }}></div>
                    </div>
                    <div style={{ fontSize: 9, color: T.texto2, marginTop: 2 }}>
                      {v.litros.toFixed(0)}L • {v.qtd} abastecimentos
                      {v.ativo.consumoMedio && v.litros > 0 && (
                        <span> • Consumo médio: <b style={{ color: T.titulo }}>{v.ativo.consumoMedio} {v.ativo.tipo === "Retroescavadeira" ? "L/h" : "km/L"}</b></span>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </CartaoGrafico>

        {/* Por obra */}
        {porObra.length > 0 && (
          <CartaoGrafico titulo="Gasto por obra">
            {porObra.map((o, i) => {
              const pct = (o.gasto / totalGasto) * 100;
              return (
                <div key={o.obra.id} style={{ display: "flex", alignItems: "center", padding: "6px 0", borderBottom: i < porObra.length - 1 ? `1px solid ${T.borda}` : "none" }}>
                  <div style={{ width: 4, height: 34, borderRadius: 2, background: paleta.serie.tinta, marginRight: 12 }}></div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: T.titulo }}>{o.obra.nome}</div>
                    <div style={{ fontSize: 9, color: T.texto2 }}>{o.qtd} abastecimentos • {pct.toFixed(1)}% do total</div>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 800, color: T.titulo }}>R$ {o.gasto.toFixed(2)}</div>
                </div>
              );
            })}
          </CartaoGrafico>
        )}

        {/* Lista de veículos pra editar */}
        <div style={{ background: T.superficie, borderRadius: 12, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
            <div style={{ flex: 1, fontFamily: DISPLAY_FONT, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, fontSize: 15 }}>Frota cadastrada <span style={{ color: T.texto3, fontWeight: 600, fontSize: 12 }}>{(ativos || []).length}</span></div>
            <button onClick={() => onNav && onNav("ativos")} style={{ background: "transparent", color: T.acento, border: `1px solid ${T.acentoBorda}`, borderRadius: 8, padding: "5px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>Gerenciar</button>
          </div>
          {(ativos || []).map(a => (
            <div key={a.id} style={{ display: "flex", alignItems: "center", padding: "6px 0", borderBottom: `1px solid ${T.borda}` }}>
              <div style={{ fontSize: 22, marginRight: 8 }}>{a.tipo === "Carro" ? "🚗" : a.tipo === "Moto" ? "🏍️" : a.tipo === "Caminhão" ? "🚛" : "🚜"}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: T.titulo }}>{a.nome}</div>
                <div style={{ fontSize: 9, color: T.texto2 }}>
                  {a.placa || "Sem placa"}
                  {a.responsavel && ` • ${a.responsavel}`}
                  {a.combustivel && ` • ⛽ ${a.combustivel}`}
                </div>
              </div>
            </div>
          ))}
        </div>

      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   DESPESAS AVULSAS — Pipa, Frete, Almoço motorista, etc
════════════════════════════════════ */
export const CATEGORIAS_DESPESA = [
  { id: "pipa",     nome: "💧 Pipa d'água",         cor: "#007a3a", desc: "Caminhão pipa pra molhar a obra" },
  { id: "frete",    nome: "🚛 Frete avulso",        cor: "#1b1b1b", desc: "Transporte de material/equipamento" },
  { id: "almoco",   nome: "🍱 Almoço de terceiros", cor: "#9a5b00", desc: "Almoço motorista/visita do fornecedor" },
  { id: "solo",     nome: "🚜 Viagem de solo/bica", cor: "#7b4400", desc: "Caminhões trazendo material" },
  { id: "hospedagem", nome: "🏨 Hospedagem",        cor: "#555b61", desc: "Estadia equipe externa" },
  { id: "diaria_extra", nome: "💵 Diária extra",    cor: "#ce2b37", desc: "Pagamento avulso fora da folha" },
  { id: "manutencao_avulsa", nome: "🔧 Manutenção avulsa", cor: "#555b61", desc: "Conserto pontual" },
  { id: "taxas",    nome: "📋 Taxas / impostos",    cor: "#009246", desc: "Taxas, alvarás, ART" },
  { id: "outros",   nome: "💸 Outros",              cor: "#6c7278", desc: "Outras despesas avulsas" },
];


export function TelaSolicitarMov({ obras, trabalhadores, usuario, onBack, onSolicitar }) {
  const [trabId, setTrabId] = useState("");
  const [obraDestino, setObraDestino] = useState("");
  const [tipo, setTipo] = useState("hoje");
  const [motivo, setMotivo] = useState("");
  const [ok, setOk] = useState(false);

  // Encarregado vê todos os trabalhadores (banco geral)
  const obraAtual = obras.find(o => mesmoId(o.id, usuario?.obraId));

  const enviar = () => {
    if (!trabId || !obraDestino) return;
    const t = trabalhadores.find(x => mesmoId(x.id, trabId));
    onSolicitar({
      id: Date.now(),
      trabId: normId(trabId),
      trabNome: t?.nome,
      obraOrigem: normId(t?.obraId),
      obraDestino: normId(obraDestino),
      tipo, motivo,
      solicitante: usuario?.nome,
      status: "Aguardando",
      data: new Date().toLocaleDateString("pt-BR"),
      ts: Date.now(),
    });
    setOk(true);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Mover Pessoal" sub="Solicitar movimentação" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        {ok ? (
          <div style={{ textAlign: "center", padding: 32 }}>
            <div style={{ fontSize: 64 }}>✅</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: GREEN, marginTop: 12 }}>Solicitação Enviada!</div>
            <div style={{ color: T.texto2, marginTop: 6, fontSize: 13 }}>O gestor receberá o pedido para aprovação.</div>
            <Btn label="Nova Solicitação" color={NAVY} onClick={() => { setOk(false); setTrabId(""); setObraDestino(""); setMotivo(""); }} style={{ marginTop: 24 }} />
            {/* Botão secundário: Btn cola sufixo alfa no color para a sombra (inválido com var()), por isso a sombra é zerada aqui — no #eee ela já era imperceptível */}
            <Btn label="Voltar" color={T.superficie2} text={T.titulo} onClick={onBack} style={{ marginTop: 10, boxShadow: "none" }} />
          </div>
        ) : (
          <>
            <div style={{ background: T.avisoFundo, borderRadius: 10, padding: "10px 14px", fontSize: 12, color: T.avisoTexto, marginBottom: 12 }}>
              ℹ️ A movimentação só será efetivada após aprovação do gestor.
            </div>

            <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
              <label style={labelS}>Trabalhador (banco geral)</label>
              <select value={trabId} onChange={e => setTrabId(normId(e.target.value) ?? "")} style={selS}>
                <option value="">Selecione</option>
                {[...trabalhadores].sort((a, b) => (a.nome || "").localeCompare(b.nome || "")).map(t => {
                  const o = obras.find(x => mesmoId(x.id, t.obraId));
                  return <option key={t.id} value={t.id}>{t.nome} — {t.cargo} ({o?.nome || "sem obra"})</option>;
                })}
              </select>

              <label style={labelS}>Obra de destino</label>
              <select value={obraDestino} onChange={e => setObraDestino(normId(e.target.value) ?? "")} style={selS}>
                <option value="">Selecione</option>
                {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
              </select>

              <label style={labelS}>Tipo de movimentação</label>
              {/* Selecionado: T.contorno + T.infoFundo + T.titulo; não selecionado: T.borda + T.superficie + T.texto2 (era NAVY/#e2e2de e #e2e2de/#fff/#666) */}
              <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                {[
                  { v: "hoje", l: "Apenas hoje", icon: "📅" },
                  { v: "definitivo", l: "Definitivo", icon: "🔄" },
                ].map(t => (
                  <button key={t.v} onClick={() => setTipo(t.v)} style={{ flex: 1, padding: "12px 8px", borderRadius: 10, border: `2px solid ${tipo === t.v ? T.contorno : T.borda}`, background: tipo === t.v ? T.infoFundo : T.superficie, color: tipo === t.v ? T.titulo : T.texto2, fontWeight: 700, cursor: "pointer", fontSize: 13 }}>
                    <div style={{ fontSize: 22 }}>{t.icon}</div>
                    {t.l}
                  </button>
                ))}
              </div>

              <label style={labelS}>Motivo</label>
              <textarea value={motivo} onChange={e => setMotivo(e.target.value)} rows={3} placeholder="Ex: precisamos de pedreiro extra para concretagem..." style={{ ...inputS, resize: "none", marginBottom: 0 }} />
            </div>

            <Btn label="ENVIAR SOLICITAÇÃO" color={ORANGE} onClick={enviar} />
          </>
        )}
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   MOVIMENTAÇÃO DE EQUIPAMENTOS — entre obras
════════════════════════════════════ */
/* ════════════════════════════════════
   DETALHE MOV. EQUIPAMENTO/FERRAMENTA — visualização completa
════════════════════════════════════ */

export function TelaMovEquipDetalhe({ mov, obras, equips, ferramentas, usuario, onBack, onAprovar, onNegar, onDevolver }) {
  if (!mov) return null;
  const obraOrigem = obras.find(o => mesmoId(o.id, mov.obraOrigemId));
  const obraDestino = obras.find(o => mesmoId(o.id, mov.obraDestinoId));
  const item = mov.tipoItem === "equipamento"
    ? (equips || []).find(x => mesmoId(x.id, mov.itemId))
    : (ferramentas || []).find(x => mesmoId(x.id, mov.itemId));

  const cor = mov.status === "Aguardando" ? ORANGE : mov.status === "Aprovado" ? GREEN : mov.status === "Devolvido" ? BLUE : RED;
  const statusLabel = mov.status === "Aguardando" ? "⏳ Aguardando" : mov.status === "Aprovado" ? "✓ Aprovado" : mov.status === "Devolvido" ? "↩️ Devolvido" : "✕ Negado";

  const prazoInfo = (() => {
    if (!mov.prazo || mov.tipo !== "emprestimo" || mov.status !== "Aprovado") return null;
    const dias = diasAte(mov.prazo);
    if (dias < 0) return { atrasado: true, dias: Math.abs(dias) };
    if (dias <= 2) return { vencendo: true, dias };
    return { dias };
  })();

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Detalhe da Movimentação" sub={mov.status} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>

        {/* CABEÇALHO */}
        <div style={{ background: `linear-gradient(135deg,${cor},${cor}cc)`, color: "#fff", borderRadius: 14, padding: 16, marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
            <div style={{ fontSize: 36, marginRight: 10 }}>{mov.tipoItem === "equipamento" ? "⚙️" : "🔨"}</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 11, opacity: 0.85, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700 }}>
                {mov.tipoItem === "equipamento" ? "EQUIPAMENTO" : "FERRAMENTA"}
              </div>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>{mov.itemNome}</div>
              {mov.itemCodigo && <div style={{ fontSize: 11, opacity: 0.85 }}>{mov.itemCodigo}</div>}
            </div>
            <div style={{ background: "rgba(255,255,255,0.25)", padding: "4px 10px", borderRadius: 10, fontSize: 11, fontWeight: 800 }}>{statusLabel}</div>
          </div>
        </div>

        {/* TIPO DE MOVIMENTAÇÃO */}
        <div style={{ background: T.superficie, borderRadius: 12, padding: 14, marginBottom: 10, boxShadow: T.sombra, borderLeft: `4px solid ${BLUE}` }}>
          <div style={{ fontSize: 11, color: T.texto2, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700, marginBottom: 4 }}>📋 Tipo</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: T.titulo }}>
            {mov.tipo === "emprestimo" ? "🔁 Empréstimo (volta depois)" : "↪️ Transferência (mudança definitiva)"}
          </div>
          {mov.prazo && mov.tipo === "emprestimo" && (
            <div style={{ fontSize: 12, color: T.texto2, marginTop: 4 }}>
              📅 Prazo de devolução: <b style={{ color: T.titulo }}>{dataBr(mov.prazo)}</b>
              {prazoInfo?.atrasado && <span style={{ color: RED, fontWeight: 700 }}> • ⚠️ Atrasado {prazoInfo.dias} dias</span>}
              {prazoInfo?.vencendo && <span style={{ color: ORANGE, fontWeight: 700 }}> • ⏱️ Vence em {prazoInfo.dias} dia(s)</span>}
            </div>
          )}
        </div>

        {/* ROTA */}
        <div style={{ background: T.superficie, borderRadius: 12, padding: 14, marginBottom: 10, boxShadow: T.sombra }}>
          <div style={{ fontSize: 11, color: T.texto2, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700, marginBottom: 8 }}>🔄 Rota da Movimentação</div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ flex: 1, background: T.avisoFundo, borderRadius: 8, padding: 10 }}>
              <div style={{ fontSize: 9, color: T.avisoTexto, fontWeight: 700, textTransform: "uppercase" }}>📤 Origem</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: T.titulo, marginTop: 2 }}>{mov.obraOrigemNome}</div>
              {obraOrigem?.local && <div style={{ fontSize: 10, color: T.texto2, marginTop: 2 }}>{obraOrigem.local}</div>}
            </div>
            <div style={{ fontSize: 22, color: T.titulo }}>→</div>
            <div style={{ flex: 1, background: T.sucessoFundo, borderRadius: 8, padding: 10 }}>
              <div style={{ fontSize: 9, color: T.sucessoTexto, fontWeight: 700, textTransform: "uppercase" }}>📥 Destino</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: T.titulo, marginTop: 2 }}>{mov.obraDestinoNome}</div>
              {obraDestino?.local && <div style={{ fontSize: 10, color: T.texto2, marginTop: 2 }}>{obraDestino.local}</div>}
            </div>
          </div>
        </div>

        {/* SOLICITANTE / MOTIVO */}
        <div style={{ background: T.superficie, borderRadius: 12, padding: 14, marginBottom: 10, boxShadow: T.sombra }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
            <div>
              <div style={{ fontSize: 9, color: T.texto2, fontWeight: 700, textTransform: "uppercase" }}>👷 Solicitante</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: T.titulo }}>{mov.solicitante}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 9, color: T.texto2, fontWeight: 700, textTransform: "uppercase" }}>📅 Data</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: T.titulo }}>{mov.dataSolicitacao || mov.data || "—"}</div>
            </div>
          </div>
          {mov.motivo && (
            <div style={{ background: T.avisoFundo, borderRadius: 8, padding: 10, borderLeft: `3px solid ${ORANGE}` }}>
              <div style={{ fontSize: 10, color: T.avisoTexto, fontWeight: 700, marginBottom: 2 }}>📝 Motivo / Observação</div>
              <div style={{ fontSize: 12, color: T.texto, fontStyle: "italic" }}>"{mov.motivo}"</div>
            </div>
          )}
        </div>

        {/* INFO DO ITEM */}
        {item && (
          <div style={{ background: T.superficie, borderRadius: 12, padding: 14, marginBottom: 10, boxShadow: T.sombra, borderLeft: `4px solid ${T.contorno}` }}>
            <div style={{ fontSize: 11, color: T.texto2, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700, marginBottom: 6 }}>🔍 Sobre o item</div>
            {item.tipo && <div style={{ fontSize: 11, color: T.texto2 }}>Tipo: <b style={{ color: T.titulo }}>{item.tipo}</b></div>}
            {item.numeroSerie && <div style={{ fontSize: 11, color: T.texto2 }}>Nº Série: <b style={{ color: T.titulo }}>{item.numeroSerie}</b></div>}
            {item.estado && <div style={{ fontSize: 11, color: T.texto2 }}>Estado: <b style={{ color: T.titulo }}>{item.estado}</b></div>}
            {item.obs && <div style={{ fontSize: 11, color: T.texto2, fontStyle: "italic", marginTop: 4 }}>{item.obs}</div>}
          </div>
        )}

        {/* AÇÕES */}
        {usuario?.perfil === "gestor" && (
          <div style={{ marginTop: 12 }}>
            {mov.status === "Aguardando" && (
              <>
                <button onClick={() => { onAprovar(mov.id); onBack(); }} style={{ width: "100%", padding: 14, borderRadius: 12, border: "none", background: GREEN, color: "#fff", fontWeight: 800, cursor: "pointer", fontSize: 14, marginBottom: 8, boxShadow: "0 4px 12px rgba(42,168,79,0.3)" }}>
                  ✓ APROVAR MOVIMENTAÇÃO
                </button>
                <button onClick={() => { confirmar("Negar esta movimentação?", () => { onNegar(mov.id); onBack(); }) }} style={{ width: "100%", padding: 12, borderRadius: 12, border: `1.5px solid ${RED}`, background: T.superficie, color: RED, fontWeight: 700, cursor: "pointer", fontSize: 13 }}>
                  ✕ Negar Movimentação
                </button>
              </>
            )}
            {mov.status === "Aprovado" && mov.tipo === "emprestimo" && (
              <button onClick={() => { confirmar(`Marcar "${mov.itemNome}" como devolvido a ${mov.obraOrigemNome}?`, () => { onDevolver(mov.id); onBack(); }) }} style={{ width: "100%", padding: 14, borderRadius: 12, border: "none", background: BLUE, color: "#fff", fontWeight: 800, cursor: "pointer", fontSize: 14, boxShadow: "0 4px 12px rgba(30,107,191,0.3)" }}>
                ↩️ Marcar como Devolvido
              </button>
            )}
            {mov.status === "Aprovado" && mov.tipo === "transferencia" && (
              <button onClick={() => { confirmar("Confirmar transferência?", () => { onDevolver(mov.id, true); onBack(); }) }} style={{ width: "100%", padding: 14, borderRadius: 12, border: "none", background: GREEN, color: "#fff", fontWeight: 800, cursor: "pointer", fontSize: 14, boxShadow: "0 4px 12px rgba(42,168,79,0.3)" }}>
                ✓ Confirmar Recebimento
              </button>
            )}
          </div>
        )}
      </div>
      <KMFooter />
    </div>
  );
}


export function TelaMovEquip({ obras, equips, ferramentas, movEquip, usuario, onBack, onSolicitar, onAprovar, onNegar, onDevolver, onVerDetalhe }) {
  const [aba, setAba] = useState("ativas");
  const [modal, setModal] = useState(false);
  const [filtroObra, setFiltroObra] = useState("todas");
  const [form, setForm] = useState({
    tipoItem: "equipamento",
    itemId: "",
    obraDestino: "",
    tipo: "emprestimo",
    prazo: "",
    motivo: "",
  });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const itens = form.tipoItem === "equipamento" ? (equips || []) : (ferramentas || []);
  const itemEscolhido = itens.find(x => mesmoId(x.id, form.itemId));
  const obraOrigem = itemEscolhido ? obras.find(o => mesmoId(o.id, itemEscolhido.obraId)) : null;

  const enviar = () => {
    if (!form.itemId || !form.obraDestino) { alert("Selecione o item e a obra destino"); return; }
    if (form.tipo === "emprestimo" && !form.prazo) { alert("Defina o prazo de devolução"); return; }
    onSolicitar({
      id: Date.now(),
      tipoItem: form.tipoItem,
      itemId: normId(form.itemId),
      itemNome: itemEscolhido.nome,
      itemCodigo: itemEscolhido.codigo || "",
      obraOrigemId: normId(itemEscolhido.obraId),
      obraOrigemNome: obraOrigem?.nome,
      obraDestinoId: normId(form.obraDestino),
      obraDestinoNome: obras.find(o => mesmoId(o.id, form.obraDestino))?.nome,
      tipo: form.tipo,
      prazo: form.prazo,
      motivo: form.motivo,
      solicitante: usuario?.nome || "—",
      solicitantePerfil: usuario?.perfil || "—",
      status: usuario?.perfil === "gestor" ? "Aprovado" : "Aguardando",
      data: new Date().toLocaleDateString("pt-BR"),
      ts: Date.now(),
    });
    setForm({ tipoItem: "equipamento", itemId: "", obraDestino: "", tipo: "emprestimo", prazo: "", motivo: "" });
    setModal(false);
  };

  const lista = (movEquip || []).filter(m => {
    if (aba === "ativas") return m.status === "Aguardando" || m.status === "Aprovado" || m.status === "Em trânsito";
    return m.status === "Devolvido" || m.status === "Concluído" || m.status === "Negado";
  }).filter(m => filtroObra === "todas" || mesmoId(m.obraOrigemId, filtroObra) || mesmoId(m.obraDestinoId, filtroObra));

  const aguardando = (movEquip || []).filter(m => m.status === "Aguardando").length;
  const aprovadas = (movEquip || []).filter(m => m.status === "Aprovado").length;

  const checaPrazo = (m) => {
    if (m.tipo !== "emprestimo" || !m.prazo || m.status !== "Aprovado") return null;
    try {
      const dias = diasAte(m.prazo);
      if (dias < 0) return { atrasado: true, dias: Math.abs(dias) };
      if (dias <= 2) return { vencendo: true, dias };
      return { ok: true, dias };
    } catch { return null; }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Mov. Equipamentos" sub="Empréstimos e transferências" onBack={onBack} />

      <div style={{ display: "flex", gap: 24, padding: "14px 16px 12px", background: T.superficie }}>
        {[
          { r: "Aguardando", v: aguardando, c: aguardando > 0 ? T.avisoTexto : null },
          { r: "Em uso", v: aprovadas, c: null },
        ].map(k => (
          <div key={k.r}>
            <div style={{ fontFamily: DISPLAY_FONT, fontSize: 22, fontWeight: 800, letterSpacing: "-0.02em", color: T.titulo, lineHeight: 1.05, fontVariantNumeric: "tabular-nums" }}>{k.v}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: T.texto2, fontWeight: 600, marginTop: 3 }}>
              {k.c && <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: k.c, flexShrink: 0 }} />}
              {k.r}
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", background: T.superficie, borderBottom: `1px solid ${T.borda}`, paddingTop: 6 }}>
        {[
          { v: "ativas", l: "Ativas" },
          { v: "historico", l: "Histórico" },
        ].map(a => (
          <button key={a.v} onClick={() => setAba(a.v)} style={{
            flex: 1, padding: "10px 0", background: "none", border: "none",
            borderBottom: aba === a.v ? `3px solid ${T.contorno}` : "3px solid transparent",
            color: aba === a.v ? T.titulo : T.texto3, fontWeight: aba === a.v ? 800 : 600, fontSize: 12, cursor: "pointer"
          }}>{a.l}</button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 12 }}>
        <select value={filtroObra} onChange={e => setFiltroObra(normId(e.target.value) ?? "todas")} style={{ ...selS, marginBottom: 10 }}>
          <option value="todas">Todas as obras</option>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        <Btn label="+ Solicitar movimentação" color={ACAO} onClick={() => setModal(true)} style={{ marginBottom: 12 }} />

        {lista.length === 0 ? (
          <div style={{ background: T.superficie, borderRadius: 12, padding: 24, textAlign: "center", color: T.texto3 }}>
            {aba === "ativas" ? "Nenhuma movimentação ativa." : "Nenhuma movimentação no histórico."}
          </div>
        ) : lista.map(m => {
          const prazoInfo = checaPrazo(m);
          const cor = m.status === "Aguardando" ? ORANGE
            : m.status === "Aprovado" && prazoInfo?.atrasado ? RED
            : m.status === "Aprovado" && prazoInfo?.vencendo ? ORANGE
            : m.status === "Aprovado" ? GREEN
            : m.status === "Devolvido" || m.status === "Concluído" ? "#767b81"
            : m.status === "Negado" ? RED
            : "#767b81";
          return (
            <div key={m.id} onClick={() => onVerDetalhe && onVerDetalhe(m)} style={{ background: T.superficie, borderRadius: 12, padding: "12px 14px", marginBottom: 8, boxShadow: T.sombra, border: `1px solid ${T.borda}`, borderLeft: `3px solid ${cor}`, cursor: "pointer" }}>
              <div style={{ display: "flex", alignItems: "flex-start", marginBottom: 6 }}>
                <div style={{ fontSize: 24, marginRight: 10 }}>{m.tipoItem === "equipamento" ? "⚙️" : "🔨"}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 800, color: T.titulo, fontSize: 13 }}>
                    {m.itemNome}
                    {m.itemCodigo && <span style={{ fontSize: 10, color: T.texto2, marginLeft: 6 }}>{m.itemCodigo}</span>}
                  </div>
                  <div style={{ fontSize: 11, color: T.texto2, marginTop: 2 }}>
                    {m.obraOrigemNome} <span style={{ color: T.texto3 }}>→</span> {m.obraDestinoNome}
                  </div>
                  <div style={{ fontSize: 10, color: T.texto2, marginTop: 2 }}>
                    {m.tipo === "emprestimo" ? "Empréstimo" : "Transferência"}
                    {m.prazo && m.tipo === "emprestimo" && <span> • Prazo: {dataBr(m.prazo)}</span>}
                    <span> • {m.solicitante}</span>
                  </div>
                  {m.motivo && <div style={{ fontSize: 11, color: T.texto2, fontStyle: "italic", marginTop: 4 }}>"{m.motivo}"</div>}
                  {prazoInfo?.atrasado && (
                    <div style={{ fontSize: 11, color: T.erroTexto, fontWeight: 700, marginTop: 4 }}>Atrasado há {prazoInfo.dias} {prazoInfo.dias === 1 ? "dia" : "dias"}</div>
                  )}
                  {prazoInfo?.vencendo && (
                    <div style={{ fontSize: 11, color: T.avisoTexto, fontWeight: 700, marginTop: 4 }}>Vence em {prazoInfo.dias} {prazoInfo.dias === 1 ? "dia" : "dias"}</div>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Badge label={m.status} color={cor} small />
                  <span style={{ color: T.texto3, fontSize: 16 }}>›</span>
                </div>
              </div>

              {m.status === "Aguardando" && usuario?.perfil === "gestor" && (
                <div style={{ display: "flex", gap: 6, marginTop: 8 }} onClick={e => e.stopPropagation()}>
                  <button onClick={() => onAprovar(m.id)} style={{ flex: 1, background: T.acento, color: "#fff", border: "none", borderRadius: 8, padding: 8, fontWeight: 700, cursor: "pointer", fontSize: 12 }}>Aprovar</button>
                  <button onClick={() => { confirmar("Negar esta movimentação?", () => { onNegar(m.id); }); }} style={{ flex: 1, background: "transparent", color: T.erroTexto, border: `1px solid ${T.erroTexto}`, borderRadius: 8, padding: 8, fontWeight: 600, cursor: "pointer", fontSize: 12, fontFamily: "inherit" }}>Negar</button>
                </div>
              )}
              {/* Encerrar é do gestor, como no detalhe: na nuvem o encarregado não pode, e o botão só fingia que deu certo */}
              {m.status === "Aprovado" && m.tipo === "emprestimo" && usuario?.perfil === "gestor" && (
                <button onClick={(e) => { e.stopPropagation(); confirmar(`Marcar "${m.itemNome}" como devolvido a ${m.obraOrigemNome}?`, () => { onDevolver(m.id); }); }} style={{ width: "100%", marginTop: 10, background: "transparent", color: T.acento, border: `1px solid ${T.acentoBorda}`, borderRadius: 8, padding: "8px 10px", fontWeight: 700, cursor: "pointer", fontSize: 12 }}>Marcar como devolvido</button>
              )}
              {m.status === "Aprovado" && m.tipo === "transferencia" && usuario?.perfil === "gestor" && (
                <button onClick={(e) => { e.stopPropagation(); confirmar("Concluir transferência?", () => { onDevolver(m.id, true); }); }} style={{ width: "100%", marginTop: 10, background: "transparent", color: T.acento, border: `1px solid ${T.acentoBorda}`, borderRadius: 8, padding: "8px 10px", fontWeight: 700, cursor: "pointer", fontSize: 12 }}>Confirmar recebimento</button>
              )}
            </div>
          );
        })}
      </div>
      <KMFooter />

      <Modal show={modal} title="Movimentar Equipamento" onClose={() => setModal(false)}>
        <label style={labelS}>Tipo de item</label>
        <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
          {[
            { v: "equipamento", l: "⚙️ Equipamento" },
            { v: "ferramenta", l: "🔨 Ferramenta" },
          ].map(t => (
            <button key={t.v} onClick={() => { set("tipoItem", t.v); set("itemId", ""); }} style={{ flex: 1, padding: "10px 4px", borderRadius: 10, border: `2px solid ${form.tipoItem === t.v ? T.contorno : T.borda}`, background: form.tipoItem === t.v ? T.infoFundo : T.superficie, cursor: "pointer", fontSize: 12, fontWeight: 700, color: form.tipoItem === t.v ? T.titulo : T.texto2 }}>{t.l}</button>
          ))}
        </div>

        <label style={labelS}>Selecione o item</label>
        <select value={form.itemId} onChange={e => set("itemId", normId(e.target.value) ?? "")} style={selS}>
          <option value="">— Selecione —</option>
          {itens.map(i => {
            const o = obras.find(x => mesmoId(x.id, i.obraId));
            return <option key={i.id} value={i.id}>{i.nome} {i.codigo ? "(" + i.codigo + ")" : ""} • {o?.nome?.substring(0, 25) || "?"}</option>;
          })}
        </select>

        {itemEscolhido && obraOrigem && (
          <div style={{ background: T.infoFundo, borderRadius: 8, padding: 10, fontSize: 11, color: T.titulo, marginBottom: 10 }}>
            Atualmente na obra: <b>{obraOrigem.nome}</b>
          </div>
        )}

        <label style={labelS}>Obra de destino</label>
        <select value={form.obraDestino} onChange={e => set("obraDestino", normId(e.target.value) ?? "")} style={selS}>
          <option value="">— Selecione —</option>
          {obras.filter(o => itemEscolhido ? !mesmoId(o.id, itemEscolhido.obraId) : true).map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        <label style={labelS}>Tipo de movimentação</label>
        <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
          {[
            { v: "emprestimo", l: "🔁 Empréstimo", desc: "Volta depois" },
            { v: "transferencia", l: "↪️ Transferência", desc: "Definitiva" },
          ].map(t => (
            <button key={t.v} onClick={() => set("tipo", t.v)} style={{ flex: 1, padding: "10px 6px", borderRadius: 10, border: `2px solid ${form.tipo === t.v ? T.contorno : T.borda}`, background: form.tipo === t.v ? T.infoFundo : T.superficie, cursor: "pointer", color: form.tipo === t.v ? T.titulo : T.texto2, textAlign: "center" }}>
              <div style={{ fontSize: 12, fontWeight: 700 }}>{t.l}</div>
              <div style={{ fontSize: 9, opacity: 0.7 }}>{t.desc}</div>
            </button>
          ))}
        </div>

        {form.tipo === "emprestimo" && (
          <>
            <label style={labelS}>Prazo de devolução</label>
            <input value={form.prazo} onChange={e => set("prazo", e.target.value)} type="date" style={dateS} />
          </>
        )}

        <label style={labelS}>Motivo (opcional)</label>
        <input value={form.motivo} onChange={e => set("motivo", e.target.value)} placeholder="Ex: precisa pra concretar a laje" style={inputS} />

        {usuario?.perfil === "gestor" && (
          <div style={{ background: T.sucessoFundo, borderRadius: 8, padding: 8, fontSize: 11, color: GREEN, marginBottom: 10 }}>
            ✅ Por ser gestor, esta movimentação será aprovada automaticamente.
          </div>
        )}
        {usuario?.perfil === "encarregado" && (
          <div style={{ background: T.avisoFundo, borderRadius: 8, padding: 8, fontSize: 11, color: ORANGE, marginBottom: 10 }}>
            ⏳ Aguardará aprovação do gestor antes de ser confirmada.
          </div>
        )}

        <Btn label="SOLICITAR" color={GREEN} onClick={enviar} />
      </Modal>
    </div>
  );
}

/* ════════════════════════════════════
   DETALHE MOV. PESSOAL — visualização completa
════════════════════════════════════ */

export function TelaMovPessoalDetalhe({ mov, obras, trabalhadores, onBack, onAprovar, onNegar }) {
  if (!mov) return null;
  const trab = trabalhadores.find(t => mesmoId(t.id, mov.trabId));
  const oOrigem = obras.find(o => mesmoId(o.id, mov.obraOrigem));
  const oDestino = obras.find(o => mesmoId(o.id, mov.obraDestino));
  const cor = mov.status === "Aprovado" ? GREEN : mov.status === "Negado" ? RED : ORANGE;
  const statusLabel = mov.status === "Aguardando" ? "⏳ Aguardando" : mov.status === "Aprovado" ? "✓ Aprovado" : "✕ Negado";

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Detalhe Movimentação" sub={mov.status} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>

        {/* CABEÇALHO */}
        <div style={{ background: `linear-gradient(135deg,${cor},${cor}cc)`, color: "#fff", borderRadius: 14, padding: 16, marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
            <div style={{ fontSize: 36, marginRight: 10 }}>👷</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 11, opacity: 0.85, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700 }}>TRABALHADOR</div>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>{mov.trabNome}</div>
              {trab?.funcao && <div style={{ fontSize: 11, opacity: 0.85 }}>{trab.funcao}</div>}
            </div>
            <div style={{ background: "rgba(255,255,255,0.25)", padding: "4px 10px", borderRadius: 10, fontSize: 11, fontWeight: 800 }}>{statusLabel}</div>
          </div>
        </div>

        {/* TIPO */}
        <div style={{ background: T.superficie, borderRadius: 12, padding: 14, marginBottom: 10, boxShadow: T.sombra, borderLeft: `4px solid ${BLUE}` }}>
          <div style={{ fontSize: 11, color: T.texto2, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700, marginBottom: 4 }}>📋 Tipo</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: T.titulo }}>
            {mov.tipo === "hoje" ? "📅 Apenas hoje" : "🔄 Mudança definitiva"}
          </div>
          <div style={{ fontSize: 11, color: T.texto2, marginTop: 4 }}>
            {mov.tipo === "hoje" ? "O trabalhador volta pra obra original amanhã" : "O trabalhador troca de obra permanentemente"}
          </div>
        </div>

        {/* ROTA */}
        <div style={{ background: T.superficie, borderRadius: 12, padding: 14, marginBottom: 10, boxShadow: T.sombra }}>
          <div style={{ fontSize: 11, color: T.texto2, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700, marginBottom: 8 }}>🔄 De / Para</div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ flex: 1, background: T.avisoFundo, borderRadius: 8, padding: 10 }}>
              <div style={{ fontSize: 9, color: T.avisoTexto, fontWeight: 700, textTransform: "uppercase" }}>📤 Saindo de</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: T.titulo, marginTop: 2 }}>{oOrigem?.nome || "—"}</div>
              {oOrigem?.local && <div style={{ fontSize: 10, color: T.texto2, marginTop: 2 }}>{oOrigem.local}</div>}
            </div>
            <div style={{ fontSize: 22, color: T.titulo }}>→</div>
            <div style={{ flex: 1, background: T.sucessoFundo, borderRadius: 8, padding: 10 }}>
              <div style={{ fontSize: 9, color: T.sucessoTexto, fontWeight: 700, textTransform: "uppercase" }}>📥 Indo para</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: T.titulo, marginTop: 2 }}>{oDestino?.nome || "—"}</div>
              {oDestino?.local && <div style={{ fontSize: 10, color: T.texto2, marginTop: 2 }}>{oDestino.local}</div>}
            </div>
          </div>
        </div>

        {/* SOLICITANTE / DATA / MOTIVO */}
        <div style={{ background: T.superficie, borderRadius: 12, padding: 14, marginBottom: 10, boxShadow: T.sombra }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
            <div>
              <div style={{ fontSize: 9, color: T.texto2, fontWeight: 700, textTransform: "uppercase" }}>👷 Solicitante</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: T.titulo }}>{mov.solicitante}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 9, color: T.texto2, fontWeight: 700, textTransform: "uppercase" }}>📅 Data</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: T.titulo }}>{mov.data}</div>
            </div>
          </div>
          {mov.motivo && (
            <div style={{ background: T.avisoFundo, borderRadius: 8, padding: 10, borderLeft: `3px solid ${ORANGE}` }}>
              <div style={{ fontSize: 10, color: T.avisoTexto, fontWeight: 700, marginBottom: 2 }}>📝 Motivo</div>
              <div style={{ fontSize: 12, color: T.texto, fontStyle: "italic" }}>"{mov.motivo}"</div>
            </div>
          )}
        </div>

        {/* INFO TRABALHADOR */}
        {trab && (
          <div style={{ background: T.superficie, borderRadius: 12, padding: 14, marginBottom: 10, boxShadow: T.sombra, borderLeft: `4px solid ${T.contorno}` }}>
            <div style={{ fontSize: 11, color: T.texto2, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700, marginBottom: 6 }}>👤 Sobre o trabalhador</div>
            {trab.funcao && <div style={{ fontSize: 11, color: T.texto2 }}>Função: <b style={{ color: T.titulo }}>{trab.funcao}</b></div>}
            {trab.diaria && <div style={{ fontSize: 11, color: T.texto2 }}>Diária: <b style={{ color: GREEN }}>R$ {(numeroBR(trab.diaria) || 0).toFixed(2)}</b></div>}
            {trab.tel && <div style={{ fontSize: 11, color: T.texto2 }}>📞 {trab.tel}</div>}
          </div>
        )}

        {/* AÇÕES */}
        {mov.status === "Aguardando" && (
          <div style={{ marginTop: 12 }}>
            <button onClick={() => { onAprovar(mov); onBack(); }} style={{ width: "100%", padding: 14, borderRadius: 12, border: "none", background: GREEN, color: "#fff", fontWeight: 800, cursor: "pointer", fontSize: 14, marginBottom: 8, boxShadow: "0 4px 12px rgba(42,168,79,0.3)" }}>
              ✓ APROVAR MOVIMENTAÇÃO
            </button>
            <button onClick={() => { confirmar("Negar esta movimentação?", () => { onNegar(mov.id); onBack(); }) }} style={{ width: "100%", padding: 12, borderRadius: 12, border: `1.5px solid ${RED}`, background: T.superficie, color: RED, fontWeight: 700, cursor: "pointer", fontSize: 13 }}>
              ✕ Negar Movimentação
            </button>
          </div>
        )}
      </div>
      <KMFooter />
    </div>
  );
}


export function TelaAprovarMov({ obras, trabalhadores, movimentacoes, onBack, onAprovar, onNegar, onVerDetalhe }) {
  const [filtro, setFiltro] = useState("Aguardando");
  const lista = filtro === "todas" ? movimentacoes : movimentacoes.filter(m => m.status === filtro);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Movimentações" sub="Aprovar mudanças de equipe" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <select value={filtro} onChange={e => setFiltro(e.target.value)} style={{ ...selS, marginBottom: 12 }}>
          <option value="Aguardando">Aguardando</option>
          <option value="Aprovado">Aprovadas</option>
          <option value="Negado">Negadas</option>
          <option value="todas">Todas</option>
        </select>

        {lista.length === 0 && <div style={{ background: T.superficie, borderRadius: 12, padding: 20, textAlign: "center", color: T.texto3 }}>Nenhuma solicitação.</div>}

        {lista.map(m => {
          const oOrigem = obras.find(o => mesmoId(o.id, m.obraOrigem));
          const oDestino = obras.find(o => mesmoId(o.id, m.obraDestino));
          const cor = m.status === "Aprovado" ? GREEN : m.status === "Negado" ? RED : ORANGE;
          return (
            <div key={m.id} onClick={() => onVerDetalhe && onVerDetalhe(m)} style={{ background: T.superficie, borderRadius: 12, padding: 14, marginBottom: 8, boxShadow: T.sombra, border: `1px solid ${T.borda}`, borderLeft: `3px solid ${cor}`, cursor: "pointer" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, color: T.titulo, fontSize: 14 }}>👷 {m.trabNome}</div>
                  <div style={{ fontSize: 11, color: T.texto2, marginTop: 2 }}>Solicitado por {m.solicitante} • {m.data}</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Badge label={m.status} color={cor} small />
                  <span style={{ color: T.texto3, fontSize: 16 }}>›</span>
                </div>
              </div>

              <div style={{ background: T.superficie2, borderRadius: 8, padding: "8px 10px", fontSize: 12, marginBottom: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ color: T.texto2 }}>{oOrigem?.nome || "—"}</span>
                  <span style={{ color: T.titulo, fontSize: 16 }}>→</span>
                  <span style={{ color: T.titulo, fontWeight: 700 }}>{oDestino?.nome}</span>
                </div>
                <div style={{ fontSize: 10, color: T.texto2, marginTop: 4 }}>
                  {m.tipo === "hoje" ? "📅 Apenas hoje" : "🔄 Mudança definitiva"}
                </div>
              </div>

              {m.motivo && <div style={{ fontSize: 12, color: T.texto2, fontStyle: "italic", marginBottom: 8 }}>"{m.motivo}"</div>}

              {m.status === "Aguardando" && (
                <div style={{ display: "flex", gap: 8 }} onClick={e => e.stopPropagation()}>
                  <button onClick={() => onNegar(m.id)} style={{ flex: 1, padding: 9, borderRadius: 8, border: "none", background: RED, color: "#fff", fontWeight: 800, cursor: "pointer", fontSize: 12 }}>✕ NEGAR</button>
                  <button onClick={() => onAprovar(m)} style={{ flex: 1, padding: 9, borderRadius: 8, border: "none", background: GREEN, color: "#fff", fontWeight: 800, cursor: "pointer", fontSize: 12 }}>✓ APROVAR</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   FERRAMENTAS (inchada, enxadão, carrinho, etc.)
════════════════════════════════════ */

export function TelaFerramentas({ obras, ferramentas, onBack, onAdd, onEditar, onRemover }) {
  const [modal, setModal] = useState(false);
  const [editandoId, setEditandoId] = useState(null);
  const [filtroObra, setFiltroObra] = useState("todas");
  const [form, setForm] = useState({ nome: "", quantidade: 1, obraId: "", estado: "Bom", icon: "🔨" });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const ICONS = ["🔨", "🪓", "⛏️", "🧰", "🪛", "🚿", "🛒", "🪣", "🧱", "📐", "🪜", "🔗"];
  const SUGEST = ["Enxada", "Enxadão", "Carrinho de mão", "Pá", "Picareta", "Marreta", "Martelo", "Talhadeira", "Trena", "Nível", "Prumo", "Linha", "Colher de pedreiro", "Desempenadeira", "Régua"];

  const lista = filtroObra === "todas" ? ferramentas : ferramentas.filter(f => mesmoId(f.obraId, filtroObra));

  const abrirNovo = () => { setEditandoId(null); setForm({ nome: "", quantidade: 1, obraId: "", estado: "Bom", icon: "🔨" }); setModal(true); };
  const abrirEdit = (f) => { setEditandoId(f.id); setForm(f); setModal(true); };
  const salvar = () => {
    if (!form.nome || !form.obraId) return;
    if (editandoId) onEditar({ ...form, id: editandoId, obraId: normId(form.obraId), quantidade: parseInt(form.quantidade) || 1 });
    else onAdd({ ...form, id: Date.now(), obraId: normId(form.obraId), quantidade: parseInt(form.quantidade) || 1 });
    setModal(false);
  };

  const COR_ESTADO = { "Bom": GREEN, "Desgastado": ORANGE, "Quebrado": RED };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Ferramentas" sub="Manuais e elétricas" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 12 }}>
        <select value={filtroObra} onChange={e => setFiltroObra(normId(e.target.value) ?? "todas")} style={{ ...selS, marginBottom: 12 }}>
          <option value="todas">Todas as obras</option>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        {lista.map(f => {
          const obra = obras.find(o => mesmoId(o.id, f.obraId));
          return (
            <div key={f.id} style={{ background: T.superficie, borderRadius: 12, padding: "10px 14px", marginBottom: 8, display: "flex", alignItems: "center", boxShadow: T.sombra }}>
              <div style={{ fontSize: 28, marginRight: 12 }}>{f.icon}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, color: T.titulo, fontSize: 14 }}>{f.nome} <span style={{ background: T.infoFundo, color: T.titulo, padding: "1px 8px", borderRadius: 8, fontSize: 11, marginLeft: 4 }}>×{f.quantidade}</span></div>
                <div style={{ fontSize: 11, color: T.texto2 }}>{obra?.nome}</div>
              </div>
              <Badge label={f.estado} color={COR_ESTADO[f.estado] || "#767b81"} small />
              <button onClick={() => abrirEdit(f)} className="km-botao-icone" title="Editar" style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0 }}><IconeLapis /></button>
              <button onClick={() => { confirmar(`Remover ${f.nome}?`, () => { onRemover(f.id); }); }} className="km-botao-remover" title="Remover" style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}><IconeLixeira /></button>
            </div>
          );
        })}
        {lista.length === 0 && <div style={{ textAlign: "center", color: T.texto3, padding: 20 }}>Nenhuma ferramenta cadastrada.</div>}
        <Btn label="+ Adicionar ferramenta" color={ACAO} onClick={abrirNovo} style={{ marginTop: 8 }} />
      </div>
      <KMFooter />

      <Modal show={modal} title={editandoId ? "Editar Ferramenta" : "Nova Ferramenta"} onClose={() => setModal(false)}>
        <label style={labelS}>Nome</label>
        <input value={form.nome} onChange={e => set("nome", e.target.value)} list="sugest-ferr" placeholder="Ex: Enxada, Carrinho de mão..." style={inputS} />
        <datalist id="sugest-ferr">{SUGEST.map(s => <option key={s} value={s} />)}</datalist>

        <label style={labelS}>Quantidade</label>
        <input value={form.quantidade} onChange={e => set("quantidade", e.target.value)} type="number" min="1" style={inputS} />

        <label style={labelS}>Obra</label>
        <select value={form.obraId} onChange={e => set("obraId", e.target.value === "" ? "" : normId(e.target.value))} style={selS}>
          <option value="">Selecione</option>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        <label style={labelS}>Estado</label>
        <select value={form.estado} onChange={e => set("estado", e.target.value)} style={selS}>
          <option>Bom</option><option>Desgastado</option><option>Quebrado</option>
        </select>

        <label style={labelS}>Ícone</label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
          {ICONS.map(i => (
            <button key={i} onClick={() => set("icon", i)} style={{ width: 40, height: 40, fontSize: 22, border: form.icon === i ? `2px solid ${T.contorno}` : `1px solid ${T.borda2}`, borderRadius: 8, background: form.icon === i ? T.infoFundo : T.superficie, cursor: "pointer" }}>{i}</button>
          ))}
        </div>

        <Btn label={editandoId ? "SALVAR" : "ADICIONAR"} color={GREEN} onClick={salvar} />
      </Modal>
    </div>
  );
}

/* ════════════════════════════════════
   RH: ANIVERSARIANTES & EPI PENDENTE
════════════════════════════════════ */

export function TelaManutencao({ obras, ativos, ferramentas, equips, manutencoes, onBack, onAdd, onRemover }) {
  const [aba, setAba] = useState("agenda"); // agenda | historico
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ tipoItem: "ativo", itemId: "", tipo: "Troca de óleo", proxData: "", observacao: "", obraId: "" });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const TIPOS_MAN = ["Troca de óleo", "Troca de filtro", "Lubrificação", "Revisão geral", "Troca de pneus", "Calibração", "Reparo", "Limpeza", "Outro"];

  const salvar = () => {
    if (!form.itemId || !form.proxData) return;
    onAdd({ id: Date.now(), ...form, itemId: normId(form.itemId), obraId: normId(form.obraId), ts: Date.now(), realizada: false });
    setForm({ tipoItem: "ativo", itemId: "", tipo: "Troca de óleo", proxData: "", observacao: "", obraId: "" });
    setModal(false);
  };

  const marcarRealizada = (id) => {
    const m = manutencoes.find(x => mesmoId(x.id, id));
    if (!m) return;
    if (!confirm(`Marcar "${m.tipo}" como realizada?`)) return;
    onAdd({ ...m, itemId: normId(m.itemId), obraId: normId(m.obraId), realizada: true, dataRealizada: new Date().toLocaleDateString("pt-BR"), id: m.id });
  };

  // Análise de status
  const hoje = new Date();
  const hojeMs = hoje.getTime();
  const checaStatus = (m) => {
    if (m.realizada) return { txt: "Realizada", cor: T.acento, dias: 0, prio: 3 };
    try {
      const dias = diasAte(m.proxData);
      if (dias < 0) return { txt: `Atrasada há ${Math.abs(dias)} dias`, cor: T.erroTexto, dias, prio: 0 };
      if (dias <= 7) return { txt: dias === 0 ? "Hoje" : `Em ${dias} dias`, cor: T.avisoTexto, dias, prio: 1 };
      return { txt: `Em ${dias} dias`, cor: T.texto3, dias, prio: 2 };
    } catch { return { txt: "—", cor: T.texto3, dias: 999, prio: 4 }; }
  };

  const lista = aba === "agenda" ? manutencoes.filter(m => !m.realizada) : manutencoes.filter(m => m.realizada);
  const ordenada = [...lista].map(m => ({ ...m, _s: checaStatus(m) })).sort((a, b) => a._s.prio - b._s.prio);

  const getNomeItem = (m) => {
    if (m.tipoItem === "ativo") return ativos.find(x => mesmoId(x.id, m.itemId))?.nome || "—";
    if (m.tipoItem === "ferramenta") return ferramentas.find(x => mesmoId(x.id, m.itemId))?.nome || "—";
    if (m.tipoItem === "equipamento") return equips.find(x => mesmoId(x.id, m.itemId))?.nome || "—";
    return "—";
  };

  const getIconeItem = (tipoItem) => ({ ativo: "🚜", ferramenta: "🔨", equipamento: "⚙️" }[tipoItem] || "🔧");

  const atrasadas = manutencoes.filter(m => !m.realizada && checaStatus(m).dias < 0).length;
  const urgentes = manutencoes.filter(m => !m.realizada && checaStatus(m).dias >= 0 && checaStatus(m).dias <= 7).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Manutenções" sub="Preventiva e corretiva" onBack={onBack} />
      <div style={{ display: "flex", gap: 0, background: T.superficie, borderBottom: `1px solid ${T.borda}` }}>
        {[
          { v: "agenda", l: "Agenda", n: manutencoes.filter(m => !m.realizada).length },
          { v: "historico", l: "Histórico", n: manutencoes.filter(m => m.realizada).length },
        ].map(a => (
          <button key={a.v} onClick={() => setAba(a.v)} style={{
            flex: 1, padding: "12px 0", background: "none", border: "none",
            borderBottom: aba === a.v ? `3px solid ${T.contorno}` : "3px solid transparent",
            color: aba === a.v ? T.titulo : T.texto3, fontWeight: aba === a.v ? 800 : 600, fontSize: 13, cursor: "pointer"
          }}>
            {a.l} <span style={{ background: T.superficie2, border: `1px solid ${T.borda}`, color: aba === a.v ? T.titulo : T.texto3, borderRadius: 999, padding: "1px 8px", fontSize: 10.5, fontWeight: 700, marginLeft: 6 }}>{a.n}</span>
          </button>
        ))}
      </div>
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        {aba === "agenda" && (
          <>
            {(atrasadas > 0 || urgentes > 0) && (
              <div style={{ display: "flex", gap: 10, marginBottom: 12 }}>
                {[
                  atrasadas > 0 && { r: "Atrasadas", v: atrasadas, c: T.erroTexto },
                  urgentes > 0 && { r: "Esta semana", v: urgentes, c: T.avisoTexto },
                ].filter(Boolean).map(k => (
                  <div key={k.r} style={{ position: "relative", flex: "0 1 190px", background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 12, padding: "12px 16px", boxShadow: T.sombra, overflow: "hidden" }}>
                    <span aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 3, background: k.c }} />
                    <div style={{ fontFamily: DISPLAY_FONT, fontSize: 24, fontWeight: 800, letterSpacing: "-0.02em", color: T.titulo, lineHeight: 1.05, fontVariantNumeric: "tabular-nums" }}>{k.v}</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: T.texto2, fontWeight: 600, marginTop: 4 }}>
                      <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: k.c, flexShrink: 0 }} />
                      {k.r}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <Btn label="+ Agendar manutenção" color={ACAO} onClick={() => setModal(true)} style={{ marginBottom: 14 }} />
          </>
        )}

        {ordenada.length === 0 && (
          <div style={{ background: T.superficie, borderRadius: 12, padding: 24, textAlign: "center", color: T.texto3 }}>
            {aba === "agenda" ? "Nenhuma manutenção agendada." : "Nenhuma manutenção concluída ainda."}
          </div>
        )}

        {ordenada.map(m => {
          const obra = obras.find(o => mesmoId(o.id, m.obraId));
          return (
            <div key={m.id} style={{ background: T.superficie, borderRadius: 12, padding: "12px 16px", marginBottom: 10, border: `1px solid ${T.borda}`, boxShadow: T.sombra, borderLeft: `3px solid ${m._s.cor}` }}>
              <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
                <div style={{ fontSize: 24, marginRight: 10 }}>{getIconeItem(m.tipoItem)}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, color: T.titulo, fontSize: 13 }}>{getNomeItem(m)}</div>
                  <div style={{ fontSize: 11, color: T.texto2 }}>{m.tipo}</div>
                  {obra && <div style={{ fontSize: 10.5, color: T.texto3 }}>{obra.nome}</div>}
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 11.5, color: m._s.cor, fontWeight: 700 }}>{m._s.txt}</div>
                  <div style={{ fontSize: 10, color: T.texto2 }}>{m.realizada ? `✓ ${m.dataRealizada}` : dataBr(m.proxData)}</div>
                </div>
              </div>
              {m.observacao && <div style={{ fontSize: 11, color: T.texto2, fontStyle: "italic", marginBottom: 6, paddingLeft: 34 }}>"{m.observacao}"</div>}

              {!m.realizada && (
                <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                  <button onClick={() => marcarRealizada(m.id)} style={{ flex: 1, padding: "8px 10px", borderRadius: 8, border: `1px solid ${T.acentoBorda}`, background: "transparent", color: T.acento, fontWeight: 700, cursor: "pointer", fontSize: 12 }}>Marcar como realizada</button>
                  <button title="Remover" className="km-botao-remover" onClick={() => { confirmar("Remover esta manutenção?", () => { onRemover(m.id); }); }} style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}><IconeLixeira /></button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <KMFooter />

      <Modal show={modal} title="Agendar Manutenção" onClose={() => setModal(false)}>
        <label style={labelS}>Tipo de item</label>
        <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
          {[
            { v: "ativo", l: "🚜 Ativo/Frota" },
            { v: "ferramenta", l: "🔨 Ferramenta" },
            { v: "equipamento", l: "⚙️ Equipamento" },
          ].map(t => (
            <button key={t.v} onClick={() => set("tipoItem", t.v)} style={{ flex: 1, padding: "10px 4px", borderRadius: 10, border: `2px solid ${form.tipoItem === t.v ? T.contorno : T.borda}`, background: form.tipoItem === t.v ? T.infoFundo : T.superficie, cursor: "pointer", fontSize: 11, fontWeight: 700, color: form.tipoItem === t.v ? T.titulo : T.texto2 }}>{t.l}</button>
          ))}
        </div>

        <label style={labelS}>Selecione o item</label>
        <select value={form.itemId} onChange={e => set("itemId", normId(e.target.value) ?? "")} style={selS}>
          <option value="">—</option>
          {form.tipoItem === "ativo" && ativos.map(a => <option key={a.id} value={a.id}>{a.nome} ({a.placa})</option>)}
          {form.tipoItem === "ferramenta" && ferramentas.map(f => <option key={f.id} value={f.id}>{f.nome}</option>)}
          {form.tipoItem === "equipamento" && equips.map(e => <option key={e.id} value={e.id}>{e.nome} ({e.codigo})</option>)}
        </select>

        <label style={labelS}>Tipo de manutenção</label>
        <select value={form.tipo} onChange={e => set("tipo", e.target.value)} style={selS}>
          {TIPOS_MAN.map(t => <option key={t}>{t}</option>)}
        </select>

        <label style={labelS}>Próxima data</label>
        <input value={form.proxData} onChange={e => set("proxData", e.target.value)} type="date" style={dateS} />

        <label style={labelS}>Observação (opcional)</label>
        <input value={form.observacao} onChange={e => set("observacao", e.target.value)} placeholder="Ex: óleo 15W40, troca a cada 250h" style={inputS} />

        <Btn label="AGENDAR" color={GREEN} onClick={salvar} />
      </Modal>
    </div>
  );
}

/* ════════════════════════════════════
   HISTÓRICO DE PAGAMENTOS — Folhas quinzenais salvas
════════════════════════════════════ */
