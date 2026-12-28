import { CATEGORIAS_DESPESA } from "./equipamentos.jsx";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, PieChart, Pie, Cell, Legend } from "recharts";
import { NAVY, NAVY2, GOLD, GREEN, RED, ORANGE, BLUE, LIGHT, labelS, inputS, dateS, selS, bigBtn, css, T, ACAO, N, DISPLAY_FONT } from "../theme.js";
import { hojeStr, fmtData, ultimosDias, dataPascoa, feriadosDoAno, feriadoEm } from "../utils.js";
import { cloudRefs, enviarFotoNuvem, observarFotosNuvem, semUndefined, enviarDocNuvem, removerDocNuvem, observarColecaoNuvem, store } from "../lib/store.js";
import { FILE_DB_VERSION, FILE_STORE_NAME, openFileDB, fileStore, lerArquivoComoBase64, formatarTamanhoBytes, iconePorTipoArquivo } from "../lib/fileStore.js";
import { carregarScript, carregarPDFLibs, KM_PDF_PAGE_CSS, KM_PDF_CSS, gerarHeaderHTML, gerarFooterHTML, gerarAssinaturasHTML, fmtQtd, abrirOuBaixarHTML } from "../lib/pdf.js";
import { useFotoDoFormulario, ROTULO_PREPARANDO } from "../lib/useFotoDoFormulario.js";
import { DEFAULT_FORNECEDORES, DEFAULT_OBRAS, DEFAULT_TRABALHADORES, gerarDadosMes30Dias, DEFAULT_EQUIPS, CARGOS, detectarUnidade, CATALOGO_KM_FULL, CAT_KM_BUSCA, CAT_KM_CATEGORIAS, CAT_KM_SUBCATEGORIAS, MATERIAIS_BANCO_DETALHADO, MATERIAIS_BANCO, MATERIAIS, CATALOGO_FROTA, CATALOGO_FROTA_NOMES, CATALOGO_EQUIPAMENTOS, CATALOGO_EQUIPAMENTOS_NOMES, MATERIAL_INFO, EQUIP_COLOR, STATUS_COLOR, EMPRESA_TEMPLATE, DEFAULT_FUNC_ESCRITORIO, DEFAULT_ATIVOS, VALOR_HORA_CARGO } from "../data/catalogos.js";
import { Badge, Btn, EmptyState, KMHeader, KMFooter, FotoViewer, Modal, confirmar, Assinatura, IconeLapis, IconeLixeira, CartaoGrafico, BarraSegmentada, dicaGrafico } from "../components/ui.jsx";
import { normId, mesmoId } from "../lib/ids.js";
import { custosDaObra } from "../lib/custos.js";
import { dataIso, dataBr, dataCompleta } from "../lib/datas.js";
import { numeroBR } from "../lib/folha.js";
import { useTema } from "../lib/useTema.js";

export function TelaDespesasAvulsas({ obras, despesas = [], onBack, onAdd, onEditar, onRemover }) {
  const [modal, setModal] = useState(false);
  const [editandoId, setEditandoId] = useState(null);
  const [filtroObra, setFiltroObra] = useState("todas");
  const [filtroMes, setFiltroMes] = useState(new Date().getMonth());
  const [filtroAno, setFiltroAno] = useState(new Date().getFullYear());
  const [fotoVer, setFotoVer] = useState(null);

  const [form, setForm] = useState({
    categoria: "", obraId: "", data: new Date().toLocaleDateString("pt-BR"),
    valor: "", descricao: "", quemPagou: "", foto: ""
  });
  const [aberta, setAberta] = useState({}); // a despesa como estava quando a edição abriu
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const { preparando, prepararFoto, outroFormulario } = useFotoDoFormulario(set);

  const abrirNovo = () => {
    outroFormulario();
    setEditandoId(null);
    setForm({ categoria: "", obraId: filtroObra !== "todas" ? filtroObra : "", data: new Date().toLocaleDateString("pt-BR"), valor: "", descricao: "", quemPagou: "Caixa da obra", foto: "" });
    setModal(true);
  };

  const abrirEdit = (d) => {
    outroFormulario();
    setEditandoId(d.id);
    setForm({ ...d });
    setAberta(d);
    setModal(true);
  };

  const salvar = () => {
    if (!form.categoria || !form.obraId || !form.valor) {
      alert("⚠️ Preencha categoria, obra e valor");
      return;
    }
    if (!dataCompleta(form.data)) { alert("⚠️ Escolha a data da despesa."); return; }
    // Edição: só o que a pessoa mudou, por cima da despesa de agora. Gravar a cópia inteira desfazia o que outra aba ou outro
    // aparelho mudou com a janela aberta: a foto nova do recibo dava lugar à antiga
    const mudou = Object.fromEntries(Object.entries(form).filter(([k, v]) => v !== aberta[k]));
    const base = editandoId ? { ...(despesas.find(d => mesmoId(d.id, editandoId)) || aberta), ...mudou } : form;
    const dados = {
      ...base,
      id: editandoId || Date.now(),
      data: dataBr(base.data), // sempre DD/MM/AAAA: é o que o RDO semanal e os filtros leem
      valor: numeroBR(base.valor) || 0,
      obraId: normId(base.obraId),
    };
    if (editandoId) onEditar(dados);
    else onAdd(dados);
    setModal(false);
  };

  // Digitada antes do campo de data ("5/3", "ontem") ou com o ano pela metade (0202): não caía em mês nenhum e sumia da tela
  const semData = (despesas || []).filter(d => !dataCompleta(d.data));

  // Filtrar despesas
  const despesasFiltradas = (despesas || []).filter(d => {
    if (filtroObra !== "todas" && !mesmoId(d.obraId, filtroObra)) return false;
    // Mesma leitura de data dos Custos: "05/12/2026" ou "2026-12-05"
    return dataIso(d.data).startsWith(`${filtroAno}-${String(filtroMes + 1).padStart(2, "0")}`);
  });

  // KPIs
  const totalMes = despesasFiltradas.reduce((s, d) => s + (numeroBR(d.valor) || 0), 0);
  const porCategoria = {};
  despesasFiltradas.forEach(d => {
    porCategoria[d.categoria] = (porCategoria[d.categoria] || 0) + (numeroBR(d.valor) || 0);
  });
  const topCategorias = Object.entries(porCategoria).sort((a, b) => b[1] - a[1]).slice(0, 3);

  const meses = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Despesas Avulsas" sub={`${despesasFiltradas.length} no período`} onBack={onBack} right={
        <button onClick={abrirNovo} style={{ background: ACAO, color: "#fff", border: "none", borderRadius: 8, padding: "7px 14px", cursor: "pointer", fontSize: 12.5, fontWeight: 700 }}>+ Nova despesa</button>
      } />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>

        {/* KPI Total */}
        <section style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: "18px 20px", marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontSize: 10.5, letterSpacing: "0.1em", textTransform: "uppercase", color: T.texto3, fontWeight: 700 }}>Total no período</div>
          <div style={{ fontFamily: DISPLAY_FONT, fontSize: 32, fontWeight: 800, letterSpacing: "-0.025em", color: T.titulo, lineHeight: 1.05, marginTop: 6, fontVariantNumeric: "tabular-nums" }}>
            <span style={{ fontSize: 17, fontWeight: 700, color: T.texto2 }}>R$ </span>{totalMes.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
          </div>
          {topCategorias.length > 0 && (
            <div style={{ marginTop: 10, fontSize: 12, color: T.texto2, fontWeight: 600 }}>
              Maiores rubricas: {topCategorias.map(([cat, v]) => {
                const c = CATEGORIAS_DESPESA.find(x => x.id === cat);
                return `${c?.nome || cat} R$ ${v.toFixed(0)}`;
              }).join(" · ")}
            </div>
          )}
        </section>

        {semData.length > 0 && (
          <div style={{ background: T.avisoFundo, color: T.avisoTexto, borderRadius: 12, padding: 12, marginBottom: 12, fontSize: 12 }}>
            <b>⚠️ {semData.length} despesa(s) com data inválida</b> não entram em mês nenhum. Toque para corrigir:
            {semData.map(d => (
              <button key={d.id} onClick={() => abrirEdit(d)} style={{ display: "block", width: "100%", textAlign: "left", marginTop: 6, padding: "7px 10px", background: T.superficie, color: T.titulo, border: `1px solid ${T.borda2}`, borderRadius: 8, cursor: "pointer", fontSize: 12, fontFamily: "inherit" }}>
                {d.descricao || CATEGORIAS_DESPESA.find(c => c.id === d.categoria)?.nome || "Despesa"} · R$ {(numeroBR(d.valor) || 0).toFixed(2)} · data "{d.data || "vazia"}"
              </button>
            ))}
          </div>
        )}

        {/* Filtros */}
        <div style={{ background: T.superficie, borderRadius: 12, padding: 12, marginBottom: 12, boxShadow: T.sombra }}>
          <label style={labelS}>Obra</label>
          <select value={filtroObra} onChange={e => setFiltroObra(normId(e.target.value) ?? "todas")} style={selS}>
            <option value="todas">Todas as obras</option>
            {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
          </select>
          <div style={{ display: "flex", gap: 8 }}>
            <div style={{ flex: 2 }}>
              <label style={labelS}>Mês</label>
              <select value={filtroMes} onChange={e => setFiltroMes(parseInt(e.target.value))} style={{ ...selS, marginBottom: 0 }}>
                {meses.map((m, i) => <option key={i} value={i}>{m}</option>)}
              </select>
            </div>
            <div style={{ flex: 1 }}>
              <label style={labelS}>Ano</label>
              <input type="number" value={filtroAno} onChange={e => setFiltroAno(parseInt(e.target.value))} style={{ ...inputS, marginBottom: 0 }} />
            </div>
          </div>
        </div>

        {/* Lista */}
        {despesasFiltradas.length === 0 ? (
          <div style={{ background: T.superficie, borderRadius: 12, padding: 20, textAlign: "center", color: T.texto3 }}>
            Nenhuma despesa avulsa neste período.
            <button onClick={abrirNovo} style={{ display: "block", margin: "12px auto 0", background: ACAO, color: "#fff", border: "none", borderRadius: 8, padding: "9px 18px", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>+ Adicionar a primeira</button>
          </div>
        ) : (
          despesasFiltradas.sort((a, b) => b.id - a.id).map(d => {
            const cat = CATEGORIAS_DESPESA.find(c => c.id === d.categoria) || { nome: d.categoria, cor: "#767b81" };
            const obra = obras.find(o => mesmoId(o.id, d.obraId));
            return (
              <div key={d.id} style={{ background: T.superficie, borderRadius: 12, padding: "12px 16px", marginBottom: 8, border: `1px solid ${T.borda}`, boxShadow: T.sombra }}>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2px 8px", marginBottom: 4 }}>
                      <Badge label={cat.nome} color={N[600]} small />
                      <span style={{ fontSize: 11, color: T.texto3, fontVariantNumeric: "tabular-nums" }}>{d.data}</span>
                    </div>
                    <div style={{ fontSize: 13, color: T.titulo, fontWeight: 700 }}>{obra?.nome || "—"}</div>
                    {d.descricao && <div style={{ fontSize: 12, color: T.texto2, marginTop: 2 }}>{d.descricao}</div>}
                    {d.quemPagou && <div style={{ fontSize: 11, color: T.texto3, marginTop: 2 }}>Pago por {d.quemPagou}</div>}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ fontSize: 16, fontWeight: 700, color: T.titulo, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}><span style={{ fontSize: 11.5, fontWeight: 600, color: T.texto2 }}>R$ </span>{(numeroBR(d.valor) || 0).toFixed(2)}</div>
                    <button title="Editar" className="km-botao-icone" onClick={() => abrirEdit(d)} style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0 }}><IconeLapis /></button>
                  </div>
                </div>
                {d.foto && (
                  <img src={d.foto} alt="Comprovante" onClick={() => setFotoVer({ src: d.foto, legenda: `Comprovante: ${d.descricao || d.categoria}` })} style={{ width: "100%", borderRadius: 8, marginTop: 8, border: `1px solid ${T.borda}`, cursor: "pointer" }} />
                )}
              </div>
            );
          })
        )}
      </div>
      <KMFooter />

      {/* MODAL ADD/EDITAR */}
      <Modal show={modal} title={editandoId ? "Editar Despesa" : "Nova Despesa Avulsa"} onClose={() => setModal(false)}>
        <label style={labelS}>Categoria</label>
        <select value={form.categoria} onChange={e => set("categoria", e.target.value)} style={selS}>
          <option value="">— Selecione —</option>
          {CATEGORIAS_DESPESA.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>
        {form.categoria && (
          <div style={{ fontSize: 10, color: T.texto2, marginTop: -8, marginBottom: 10, fontStyle: "italic" }}>
            {CATEGORIAS_DESPESA.find(c => c.id === form.categoria)?.desc}
          </div>
        )}

        <label style={labelS}>Obra</label>
        <select value={form.obraId} onChange={e => set("obraId", normId(e.target.value) ?? "")} style={selS}>
          <option value="">— Selecione —</option>
          {obras.filter(o => o.status === "Ativa").map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        <label style={labelS}>Data</label>
        <input type="date" value={dataIso(form.data) || form.data || ""} onChange={e => set("data", e.target.value)} style={dateS} />

        <label style={labelS}>Valor (R$)</label>
        <input value={String(form.valor ?? "").includes(",") ? numeroBR(form.valor) ?? "" : form.valor ?? ""} onChange={e => set("valor", e.target.value)} type="number" placeholder="Ex: 250" style={inputS} />

        <label style={labelS}>Descrição</label>
        <textarea value={form.descricao} onChange={e => set("descricao", e.target.value)} rows={2} placeholder="Ex: Pipa pra molhar pavimento Trecho 2 - Posto Shell BR-262" style={{ ...inputS, fontFamily: "inherit", resize: "none" }} />

        <label style={labelS}>Pago por</label>
        <select value={form.quemPagou} onChange={e => set("quemPagou", e.target.value)} style={selS}>
          <option value="Caixa da obra">Caixa da obra</option>
          <option value="Adiantamento empresa">Adiantamento empresa</option>
          <option value="Gestor (reembolso)">Gestor (reembolso)</option>
          <option value="Encarregado (reembolso)">Encarregado (reembolso)</option>
          <option value="Cartão da empresa">Cartão da empresa</option>
          <option value="PIX direto">PIX direto</option>
        </select>

        <label style={labelS}>Foto do comprovante (opcional)</label>
        {form.foto ? (
          <div style={{ position: "relative", marginBottom: 10 }}>
            <img src={form.foto} alt="" style={{ width: "100%", borderRadius: 10 }} />
            <button onClick={() => set("foto", "")} style={{ position: "absolute", top: 6, right: 6, background: RED, color: "#fff", border: "none", borderRadius: 16, width: 28, height: 28, cursor: "pointer", fontSize: 14 }}>✕</button>
          </div>
        ) : (
          <label style={{ display: "block", textAlign: "center", padding: 12, border: `1.5px dashed ${T.borda}`, borderRadius: 10, color: T.texto2, cursor: "pointer", fontSize: 12, fontWeight: 600, marginBottom: 12 }}>
            📷 Anexar foto do recibo/cupom
            <input type="file" accept="image/*" capture="environment" onChange={e => prepararFoto("foto", e.target.files?.[0])} style={{ display: "none" }} />
          </label>
        )}

        {editandoId && (
          <button onClick={() => { confirmar("Excluir esta despesa?", () => { onRemover(editandoId); setModal(false); }) }} style={{ width: "100%", padding: 10, background: T.erroFundo, color: T.erroTexto, border: `1px solid ${T.erroBorda}`, borderRadius: 10, fontWeight: 700, cursor: "pointer", fontSize: 12, marginBottom: 8 }}><IconeLixeira tam={14} /> Excluir</button>
        )}
        <Btn label={preparando ? ROTULO_PREPARANDO : "SALVAR"} color={GREEN} disabled={preparando} onClick={salvar} />
      </Modal>
      {fotoVer && <FotoViewer src={fotoVer.src} legenda={fotoVer.legenda} onClose={() => setFotoVer(null)} />}
    </div>
  );
}


export function TelaCustos({ obras, trabalhadores, historico, abastecimentos, pedidos, despesasAvulsas = [], rdosEmitidos = [], onBack }) {
  const { paleta } = useTema();
  const [obraId, setObraId] = useState(obras[0]?.id || 1);
  const hoje = new Date();
  const [mes, setMes] = useState(hoje.getMonth());
  const [ano, setAno] = useState(hoje.getFullYear());

  const obra = obras.find(o => mesmoId(o.id, obraId));
  // Mesma conta do detalhe da obra (lib/custos.js): cinco rubricas, mês e obra escolhidos
  const custos = custosDaObra({ obraId, ano, mes, trabalhadores, historico, abastecimentos, pedidos, rdos: rdosEmitidos, despesas: despesasAvulsas });
  const { compras, abastecimentos: abastMes, rdos: rdosMes, despesas: despesasObra } = custos.listas;
  const comprasComValor = compras.length - custos.comprasSemValor;
  // Sem nenhum valor informado nos pedidos, mostra "—" (nada inventado)
  const custoMateriais = comprasComValor ? custos.materiais : null;
  const total = custos.total;
  const meses = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Custos por Obra" sub={`${meses[mes]}/${ano}`} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <select value={obraId} onChange={e => setObraId(normId(e.target.value))} style={{ ...selS, marginBottom: 8 }}>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <select value={mes} onChange={e => setMes(parseInt(e.target.value))} style={{ ...selS, flex: 2, marginBottom: 0 }}>
            {meses.map((m, i) => <option key={i} value={i}>{m}</option>)}
          </select>
          <select value={ano} onChange={e => setAno(parseInt(e.target.value))} style={{ ...selS, flex: 1, marginBottom: 0 }}>
            {[ano - 1, ano, ano + 1].map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>

        {/* Hero: o número que importa, em tinta */}
        <section style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: "18px 20px", marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontSize: 10.5, letterSpacing: "0.1em", textTransform: "uppercase", color: T.texto3, fontWeight: 700 }}>Custo total apropriado</div>
          <div style={{ fontFamily: DISPLAY_FONT, fontSize: 36, fontWeight: 800, letterSpacing: "-0.025em", color: T.titulo, lineHeight: 1.05, marginTop: 6, fontVariantNumeric: "tabular-nums" }}>
            <span style={{ fontSize: 19, fontWeight: 700, color: T.texto2 }}>R$ </span>{total.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: 12, color: T.texto2, marginTop: 6, fontWeight: 600 }}>{obra?.nome} · {meses[mes]}/{ano}</div>
          {custos.comprasSemValor > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11.5, color: T.avisoTexto, marginTop: 10, fontWeight: 600 }}>
              <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: T.avisoTexto, flexShrink: 0 }} />
              {custos.comprasSemValor} pedido(s) aprovado(s) sem valor: abra o pedido e toque em "Informar valor"
            </div>
          )}
        </section>

        {/* Composição do custo: barra segmentada numa rampa única (nada de rosca) */}
        {total > 0 && (
          <CartaoGrafico titulo="Composição do custo">
            <BarraSegmentada
              formatar={(v) => "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
              partes={[
                { name: "Mão de obra", value: custos.maoObra, color: paleta.serie.rampa[0] },
                { name: "Materiais", value: custoMateriais || 0, color: paleta.serie.rampa[1] },
                { name: "Despesas avulsas", value: custos.despesas, color: paleta.serie.rampa[2] },
                { name: "Combustível", value: custos.combustivel, color: paleta.serie.rampa[3] },
                { name: "Alimentação", value: custos.alimentacao, color: paleta.serie.rampa[4] },
              ].filter(p => p.value > 0)}
            />
          </CartaoGrafico>
        )}

        {/* Detalhe por rubrica */}
        <section style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, boxShadow: T.sombra, overflow: "hidden", marginBottom: 12 }}>
          {[
            { t: "Mão de obra", s: `${String(custos.diasTrabalhados).replace(".", ",")} dias-homem · ${custos.colaboradores} ${custos.colaboradores === 1 ? "colaborador" : "colaboradores"}`, v: custos.maoObra },
            { t: "Materiais", s: custoMateriais === null ? `${compras.length} aprovado(s) — sem valor informado` : `${comprasComValor} de ${compras.length} pedido(s) com valor`, v: custoMateriais },
            { t: "Despesas avulsas", s: `${despesasObra.length} ${despesasObra.length === 1 ? "despesa" : "despesas"} (PIPA, frete, almoço...)`, v: custos.despesas },
            { t: "Combustível", s: `${abastMes.length} abastecimento(s) no mês`, v: custos.combustivel },
            { t: "Alimentação", s: `${rdosMes.length} RDO(s) no mês`, v: custos.alimentacao },
          ].map((l, i, arr) => (
            <div key={l.t} style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 18px", borderBottom: i < arr.length - 1 ? `1px solid ${T.borda}` : "none" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: T.titulo }}>{l.t}</div>
                <div style={{ fontSize: 11.5, color: T.texto3, marginTop: 2 }}>{l.s}</div>
              </div>
              <div style={{ fontSize: 16, fontWeight: 700, color: l.v === null ? T.texto3 : T.titulo, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                {l.v === null ? "—" : <><span style={{ fontSize: 11.5, fontWeight: 600, color: T.texto2 }}>R$ </span>{l.v.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</>}
              </div>
            </div>
          ))}
        </section>

        {/* Despesas avulsas: as linhas */}
        {despesasObra.length > 0 && (
          <section style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: "14px 18px", boxShadow: T.sombra, marginBottom: 12 }}>
            <div style={{ fontSize: 10.5, letterSpacing: "0.1em", textTransform: "uppercase", color: T.texto3, fontWeight: 700, marginBottom: 10 }}>Despesas avulsas do mês</div>
            {despesasObra.slice(0, 5).map((d, i) => {
              const cat = CATEGORIAS_DESPESA.find(c => c.id === d.categoria) || { nome: d.categoria, cor: "#767b81" };
              return (
                <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderTop: i > 0 ? `1px solid ${T.borda}` : "none", fontSize: 12.5 }}>
                  <Badge label={cat.nome} color={N[600]} small />
                  <span style={{ flex: 1, color: T.texto2, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.descricao || cat.nome}</span>
                  <span style={{ fontWeight: 700, color: T.titulo, fontVariantNumeric: "tabular-nums" }}>R$ {(numeroBR(d.valor) || 0).toFixed(2)}</span>
                </div>
              );
            })}
            {despesasObra.length > 5 && <div style={{ fontSize: 11.5, color: T.texto3, marginTop: 8 }}>+ {despesasObra.length - 5} outras despesas</div>}
          </section>
        )}

        <p style={{ fontSize: 11.5, lineHeight: 1.6, color: T.texto3, margin: "4px 2px 0", maxWidth: 680 }}>
          Mão de obra segue a folha, sem hora extra: diária × dias pagos ou, no salário fixo, a parte do mês até hoje menos as faltas. Materiais só entram com o valor informado no pedido aprovado. Alimentação vem dos RDOs do mês e despesas avulsas, do registro manual.
        </p>
      </div>
      <KMFooter />
    </div>
  );
}

export function TelaPagamentos({ obras = [], onBack, onEditarObra }) {
  const [obraId, setObraId] = useState(obras[0]?.id || "");
  const obra = obras.find(o => mesmoId(o.id, obraId)) || {};
  const [form, setForm] = useState({
    cliente: obra.cliente || "",
    clienteDoc: obra.clienteDoc || "",
    valorContrato: obra.valorContrato || "",
    dataInicioContrato: obra.dataInicioContrato || "",
    dataFimContrato: obra.dataFimContrato || "",
    formaPagContrato: obra.formaPagContrato || "",
    obsContrato: obra.obsContrato || "",
  });
  const [alterado, setAlterado] = useState(false);
  const set = (k, v) => {
    setForm(f => ({ ...f, [k]: v }));
    setAlterado(true);
  };

  const obraDoForm = useRef(obraId);
  const aoAbrir = useRef({}); // como o contrato estava quando o formulário abriu
  useEffect(() => {
    if (alterado && mesmoId(obraDoForm.current, obraId)) return; // outro aparelho mexeu numa obra: não apaga o que está sendo digitado
    obraDoForm.current = obraId;
    const atual = obras.find(o => mesmoId(o.id, obraId)) || {};
    setForm(aoAbrir.current = {
      cliente: atual.cliente || "",
      clienteDoc: atual.clienteDoc || "",
      valorContrato: atual.valorContrato || "",
      dataInicioContrato: atual.dataInicioContrato || "",
      dataFimContrato: atual.dataFimContrato || "",
      formaPagContrato: atual.formaPagContrato || "",
      obsContrato: atual.obsContrato || "",
    });
    setAlterado(false);
  }, [obraId, obras]);

  const salvar = () => {
    if (!obraId) return;
    // Só o que foi mexido aqui: gravar o formulário inteiro devolvia o valor antigo do campo que outro aparelho acabou de mudar
    onEditarObra({ ...obra, ...Object.fromEntries(Object.entries(form).filter(([campo, v]) => v !== aoAbrir.current[campo])) });
    setAlterado(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Pagamentos" sub="Gestão de contratos e condições" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <label style={labelS}>Obra</label>
        <select value={obraId} onChange={e => setObraId(normId(e.target.value) ?? "")} style={selS}>
          <option value="">Selecione uma obra</option>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        {obraId ? (
          <div style={{ marginTop: 14, background: T.superficie, borderRadius: 14, padding: 14, boxShadow: T.sombra }}>
            <label style={labelS}>Cliente / Contratante</label>
            <input value={form.cliente} onChange={e => set("cliente", e.target.value)} placeholder="Nome do cliente" style={inputS} />

            <label style={labelS}>CNPJ / CPF</label>
            <input value={form.clienteDoc} onChange={e => set("clienteDoc", e.target.value)} placeholder="00.000.000/0000-00" style={inputS} />

            <label style={labelS}>Valor do Contrato (R$)</label>
            <input value={form.valorContrato} onChange={e => set("valorContrato", e.target.value)} type="number" step="0.01" placeholder="0.00" style={inputS} />

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
              <div>
                <label style={labelS}>Data início</label>
                <input value={form.dataInicioContrato} onChange={e => set("dataInicioContrato", e.target.value)} type="date" style={dateS} />
              </div>
              <div>
                <label style={labelS}>Data fim</label>
                <input value={form.dataFimContrato} onChange={e => set("dataFimContrato", e.target.value)} type="date" style={dateS} />
              </div>
            </div>

            <label style={labelS}>Forma de Pagamento</label>
            <select value={form.formaPagContrato} onChange={e => set("formaPagContrato", e.target.value)} style={selS}>
              <option value="">Não informado</option>
              <option>À vista</option>
              <option>Parcelado em medições</option>
              <option>Empreitada total</option>
              <option>Por etapas</option>
              <option>Mensal</option>
              <option>Outra</option>
            </select>

            <label style={labelS}>Observações do contrato</label>
            <textarea value={form.obsContrato} onChange={e => set("obsContrato", e.target.value)} rows={3} placeholder="Cláusulas, retenções, encargos..." style={{ ...inputS, resize: "vertical", fontFamily: "inherit" }} />

            <Btn label={alterado ? "Salvar alterações" : "Sem alterações"} color={GREEN} disabled={!alterado} onClick={salvar} style={{ marginTop: 14 }} />
          </div>
        ) : (
          <div style={{ background: T.superficie, borderRadius: 14, padding: 20, textAlign: "center", color: T.texto2, marginTop: 14 }}>
            Selecione uma obra para editar as condições de pagamento.
          </div>
        )}
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   FÉRIAS
════════════════════════════════════ */
