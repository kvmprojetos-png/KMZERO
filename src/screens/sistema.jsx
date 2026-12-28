import { useState, useEffect, useCallback, useMemo } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, PieChart, Pie, Cell, Legend } from "recharts";
import { NAVY, NAVY2, GOLD, GREEN, RED, ORANGE, BLUE, LIGHT, labelS, inputS, dateS, selS, bigBtn, css, T, ACAO, N, DISPLAY_FONT } from "../theme.js";
import { hojeStr, fmtData, ultimosDias, dataPascoa, feriadosDoAno, feriadoEm, dataLocalIso } from "../utils.js";
import { cloudRefs, enviarFotoNuvem, observarFotosNuvem, semUndefined, enviarDocNuvem, removerDocNuvem, observarColecaoNuvem, store, getEmpresaId } from "../lib/store.js";
import { FILE_DB_VERSION, FILE_STORE_NAME, openFileDB, fileStore, lerArquivoComoBase64, formatarTamanhoBytes, iconePorTipoArquivo, restaurarAnexosLocais } from "../lib/fileStore.js";
import { carregarScript, carregarPDFLibs, KM_PDF_PAGE_CSS, KM_PDF_CSS, gerarHeaderHTML, gerarFooterHTML, gerarAssinaturasHTML, fmtQtd, abrirOuBaixarHTML } from "../lib/pdf.js";
import { useFotoDoFormulario, ROTULO_PREPARANDO } from "../lib/useFotoDoFormulario.js";
import { normalizarConfirmacao } from "../lib/exclusaoEmpresa.js";
import { DEFAULT_FORNECEDORES, DEFAULT_OBRAS, DEFAULT_TRABALHADORES, gerarDadosMes30Dias, DEFAULT_EQUIPS, CARGOS, detectarUnidade, CATALOGO_KM_FULL, CAT_KM_BUSCA, CAT_KM_CATEGORIAS, CAT_KM_SUBCATEGORIAS, MATERIAIS_BANCO_DETALHADO, MATERIAIS_BANCO, MATERIAIS, CATALOGO_FROTA, CATALOGO_FROTA_NOMES, CATALOGO_EQUIPAMENTOS, CATALOGO_EQUIPAMENTOS_NOMES, MATERIAL_INFO, EQUIP_COLOR, STATUS_COLOR, EMPRESA_TEMPLATE, DEFAULT_FUNC_ESCRITORIO, DEFAULT_ATIVOS, VALOR_HORA_CARGO } from "../data/catalogos.js";
import { Icone } from "../components/Icones.jsx";
import { Badge, Btn, EmptyState, KMHeader, KMFooter, FotoViewer, Modal, confirmar, Assinatura, IconeLapis, IconeLixeira } from "../components/ui.jsx";

const VERSAO = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : ""; // vite.config.js
export function TelaGerarSimulacao({ onGerar, onBack }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Gerar 30 Dias" sub="Modo demonstração" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>

        <div style={{ background: `linear-gradient(135deg,#555b61,#454b51)`, color: "#fff", borderRadius: 14, padding: 18, marginBottom: 14 }}>
          <div style={{ fontSize: 36, marginBottom: 6 }}>🎬</div>
          <div style={{ fontSize: 16, fontWeight: 800 }}>Simular 1 mês de operação</div>
          <div style={{ fontSize: 11, opacity: 0.9, marginTop: 4 }}>
            Pré-popula o app com dados realistas pra você ver como tudo funciona depois de um mês de uso.
          </div>
        </div>

        <div style={{ background: T.superficie, borderRadius: 12, padding: 14, marginBottom: 10, boxShadow: T.sombra }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: T.titulo, marginBottom: 8 }}>📋 O que vai ser gerado:</div>
          <div style={{ fontSize: 12, color: T.texto, lineHeight: 1.7 }}>
            ✅ <b>30 dias</b> de presença (70% Presente, 20% Falta, 10% Atestado)<br/>
            ✅ <b>~70 RDOs</b> (1 por obra ativa por dia útil)<br/>
            ✅ <b>~350 fotos</b> carimbadas (5 por obra/dia)<br/>
            ✅ <b>~10 pedidos</b> de material (com aprovados/negados/pendentes)<br/>
            ✅ <b>~7 despesas avulsas</b> (PIPA, frete, etc)<br/>
            ✅ <b>~6 anotações</b> no diário<br/>
            ✅ <b>~4 movimentações</b> de pessoal<br/>
            ✅ <b>~3 movimentações</b> de equipamento<br/>
            ✅ <b>~6 abastecimentos</b><br/>
            ✅ <b>~4 recebimentos</b> (medições)<br/>
            ✅ <b>2 adiantamentos</b><br/>
            ✅ <b>12 entradas</b> de produtividade
          </div>
        </div>

        <div style={{ background: T.avisoFundo, borderRadius: 12, padding: 12, marginBottom: 10, fontSize: 11, color: T.avisoTexto, lineHeight: 1.5 }}>
          ⚠️ <b>Cuidado:</b> Isto vai <b>SUBSTITUIR</b> todos os dados atuais (RDOs, pedidos, fotos, despesas, etc).<br/><br/>
          Você pode <b>excluir cada um manualmente</b> depois pra ver o app vazio de novo.<br/><br/>
          💾 Antes de gerar, recomendo fazer um <b>Backup</b> em <i>Sistema → Exportar dados</i>.
        </div>

        <Btn label="Gerar 30 dias de dados" color={N[700]} onClick={onGerar} />
        {/* Botão neutro segue o tema; o Btn cola `${color}55` na sombra (inválido com var()), por isso a sombra vem do token */}
        <Btn label="Cancelar" color={T.superficie2} text={T.titulo} onClick={onBack} style={{ marginTop: 8, boxShadow: T.sombra }} />
      </div>
      <KMFooter />
    </div>
  );
}


export function TelaBackup({ todoEstado, onRestaurar, onBack }) {
  const [textoImport, setTextoImport] = useState("");
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState("");
  const [modoImportar, setModoImportar] = useState(false);
  const [trocar, setTrocar] = useState(false); // desligado: só completa com o que falta

  const semImagem = (todoEstado.fotosObras || []).filter(f => !f.foto).length; // só o caminho na nuvem, sem os bytes
  const dataHoje = dataLocalIso();
  const filename = `kmzero-backup-${dataHoje}.json`;

  const exportar = () => {
    const json = JSON.stringify(todoEstado, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setSucesso("✅ Backup exportado!");
    setTimeout(() => setSucesso(""), 3000);
  };

  const compartilhar = async () => {
    const json = JSON.stringify(todoEstado, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const file = new File([blob], filename, { type: "application/json" });
    const data = {
      title: "Backup KMZERO",
      text: `Backup do KMZERO • ${new Date().toLocaleString("pt-BR")}\n\n📊 Resumo:\n• ${todoEstado.obras?.length || 0} obras\n• ${todoEstado.trabalhadores?.length || 0} trabalhadores\n• ${Object.keys(todoEstado.historico || {}).length} dias de histórico`,
    };
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ ...data, files: [file] });
        setSucesso("✅ Backup compartilhado!");
        setTimeout(() => setSucesso(""), 3000);
        return;
      } catch (e) { if (e.name !== "AbortError") setErro("Erro ao compartilhar"); return; }
    }
    if (navigator.share) {
      try {
        await navigator.share(data);
        return;
      } catch (e) {}
    }
    setErro("⚠️ Compartilhamento não suportado. Use 'Baixar Backup' e envie o arquivo manualmente.");
  };

  const enviarWhatsApp = () => {
    const resumo = `*Backup KMZERO* — ${new Date().toLocaleString("pt-BR")}\n\n📊 Resumo dos dados:\n• ${todoEstado.obras?.length || 0} obras\n• ${todoEstado.trabalhadores?.length || 0} trabalhadores\n• ${todoEstado.equips?.length || 0} equipamentos\n• ${todoEstado.pedidos?.length || 0} pedidos\n• ${Object.keys(todoEstado.historico || {}).length} dias com registro\n\n⚠️ Anexe o arquivo JSON baixado.`;
    window.open(`https://wa.me/?text=${encodeURIComponent(resumo)}`, "_blank");
  };

  const enviarEmail = () => {
    const corpo = `Backup KMZERO — ${new Date().toLocaleString("pt-BR")}%0A%0A📊 Resumo dos dados:%0A• ${todoEstado.obras?.length || 0} obras%0A• ${todoEstado.trabalhadores?.length || 0} trabalhadores%0A• ${todoEstado.equips?.length || 0} equipamentos%0A• ${todoEstado.pedidos?.length || 0} pedidos%0A• ${Object.keys(todoEstado.historico || {}).length} dias com registro%0A%0A⚠️ Anexe o arquivo JSON baixado.`;
    window.location.href = `mailto:?subject=${encodeURIComponent("Backup KMZERO - " + dataHoje)}&body=${corpo}`;
  };

  const restaurarDados = async dados => {
    if (!Array.isArray(dados?.obras) || !Array.isArray(dados?.trabalhadores)) throw new Error("Arquivo inválido. Verifique se é um backup do KMZERO.");
    const meta = dados._kmzeroBackup;
    if (meta && (meta.tipo !== "kmzero-saida-v1" || meta.empresaId !== getEmpresaId())) throw new Error("Este backup de saída pertence a outra empresa e não pode ser restaurado nesta conta.");
    const n = (x, um, varios) => `${x} ${x === 1 ? um : varios}`;
    // Pergunta já sabendo o que muda; os anexos só voltam depois do sim
    const confirmarRestauro = async ({ faltam, mudaram, fotos }) => {
      const mudou = trocar ? 0 : mudaram;
      if (!faltam && !fotos && !(trocar && mudaram) && !dados.anexosLocais?.length) {
        alert(`Este backup não tem nada que falte aqui.${mudou ? `\n\n${n(mudou, "registro mudou", "registros mudaram")} depois dele e ${mudou === 1 ? "fica como está" : "ficam como estão"} hoje.` : ""}`);
        return false;
      }
      const partes = [faltam ? `• ${n(faltam, "registro que falta aqui vai entrar", "registros que faltam aqui vão entrar")}.` : "",
        fotos ? `• ${n(fotos, "foto de ficha ou comprovante volta", "fotos de ficha ou comprovante voltam")} para este aparelho.` : "",
        trocar && mudaram ? `• ${n(mudaram, "registro atual VOLTA a ser como no arquivo", "registros atuais VOLTAM a ser como no arquivo")}. O que mudou neles depois do backup se perde (ponto, ficha, vale, pedido, RDO).` : "",
        mudou ? `• ${n(mudou, "registro mudou", "registros mudaram")} depois do backup e ${mudou === 1 ? "fica como está" : "ficam como estão"} hoje.` : ""].filter(Boolean);
      if (!confirm(`Restaurar este backup?\n\n${partes.join("\n")}\n\nNada é apagado. Com a nuvem ativa, o resultado vale para toda a empresa e todos os aparelhos. Mensagens e anexos locais permanecem neste aparelho.`)) return false;
      if (meta) await restaurarAnexosLocais(dados.anexosLocais || [], meta.empresaId);
      return true;
    };
    setSucesso("Conferindo o backup com a nuvem...");
    let envio;
    try { envio = await onRestaurar(dados, { trocar, confirmar: confirmarRestauro }); } finally { setSucesso(""); }
    if (!envio) return; // desistiu, ou não havia nada a trazer
    if (envio.recusados) {
      setErro(`⚠️ O backup entrou neste aparelho, mas a nuvem não aceitou ${envio.recusados} registro(s): os outros aparelhos não vão vê-los. Confira a internet e o seu acesso e restaure de novo.`);
      return;
    }
    setSucesso("✅ Backup mesclado com sucesso, incluindo os anexos locais quando presentes."
      + (envio.emAndamento ? " O envio para a nuvem continua: deixe o app aberto com internet." : ""));
  };

  const importarArquivo = (e) => {
    setErro(""); setSucesso("");
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const dados = JSON.parse(ev.target.result);
        await restaurarDados(dados);
      } catch (erro) {
        setErro("⚠️ " + (erro.message || "Arquivo inválido. Verifique se é um backup do KMZERO."));
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const importarTexto = async () => {
    setErro(""); setSucesso("");
    try {
      const dados = JSON.parse(textoImport);
      await restaurarDados(dados);
      setTextoImport("");
    } catch (erro) {
      setErro("⚠️ " + (erro.message || "JSON inválido."));
    }
  };

  const stats = {
    Obras: todoEstado.obras?.length || 0,
    Trabalhadores: todoEstado.trabalhadores?.length || 0,
    "Ativos/Frota": todoEstado.ativos?.length || 0,
    Equipamentos: todoEstado.equips?.length || 0,
    Ferramentas: todoEstado.ferramentas?.length || 0,
    Pedidos: todoEstado.pedidos?.length || 0,
    "Dias c/ presença": Object.keys(todoEstado.historico || {}).length,
    "RDOs emitidos": todoEstado.rdosEmitidos?.length || 0,
    "Anotações": todoEstado.diario?.length || 0,
    "Links salvos": todoEstado.links?.length || 0,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Backup & Restaurar" sub="Segurança dos seus dados" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontFamily: DISPLAY_FONT, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, marginBottom: 8, fontSize: 15 }}>Resumo dos dados</div>
          {Object.entries(stats).map(([k, v]) => (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "5px 0", borderBottom: `1px solid ${T.borda}` }}>
              <span style={{ fontSize: 13, color: T.texto2 }}>{k}</span>
              <span style={{ fontSize: 13, color: T.titulo, fontWeight: 700 }}>{v}</span>
            </div>
          ))}
        </div>

        <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontFamily: DISPLAY_FONT, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, marginBottom: 8, fontSize: 15 }}>Salvar backup</div>
          <div style={{ fontSize: 11, color: T.texto2, marginBottom: 12 }}>Recomendação: faça backup ao menos 1× por semana.</div>

          <Btn label="Compartilhar (WhatsApp, Drive, e-mail)" color={N[700]} onClick={compartilhar} style={{ marginBottom: 8 }} />
          <div style={{ fontSize: 10, color: T.texto2, textAlign: "center", marginBottom: 10 }}>Funciona melhor no celular</div>

          <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
            <button onClick={enviarWhatsApp} style={{ flex: 1, padding: 10, background: "transparent", color: T.texto, border: `1px solid ${T.borda2}`, borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>💬 WhatsApp</button>
            <button onClick={enviarEmail} style={{ flex: 1, padding: 10, background: "transparent", color: T.texto, border: `1px solid ${T.borda2}`, borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>📧 E-mail</button>
          </div>
          <Btn label="Baixar arquivo .json" color={ACAO} onClick={exportar} />
          <div style={{ fontSize: 11.5, color: T.texto2, lineHeight: 1.5, marginTop: 10 }}>
            Leva os cadastros e os lançamentos. Os anexos das obras não entram: baixe-os em cada obra.
            {semImagem > 0 && <b style={{ color: T.avisoTexto }}> {semImagem} foto(s) da galeria ainda não carregaram e vão sem a imagem.</b>}
          </div>
        </div>

        <div style={{ background: T.superficie, borderRadius: 14, padding: 14, marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontFamily: DISPLAY_FONT, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, marginBottom: 8, fontSize: 15 }}>Restaurar backup</div>
          <div style={{ fontSize: 11.5, color: T.avisoTexto, marginBottom: 10, fontWeight: 600 }}>Traz de volta o que falta. O que já existe fica como está hoje. Com a nuvem ativa, vale para toda a empresa.</div>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 11.5, color: T.texto2, lineHeight: 1.45, marginBottom: 10, cursor: "pointer" }}>
            <input type="checkbox" checked={trocar} onChange={e => setTrocar(e.target.checked)} style={{ marginTop: 2 }} />
            <span>Também trocar o que já existe pelo que está no arquivo. Só para desfazer um erro: o que mudou depois do backup se perde.</span>
          </label>

          <label style={{ display: "block", padding: 12, borderRadius: 10, border: `1.5px dashed ${T.borda2}`, background: T.superficie2, textAlign: "center", cursor: "pointer", fontSize: 13, color: T.titulo, fontWeight: 600, marginBottom: 8 }}>
            📁 Escolher arquivo .json
            <input type="file" accept=".json,application/json" onChange={importarArquivo} style={{ display: "none" }} />
          </label>

          <button onClick={() => setModoImportar(!modoImportar)} style={{ background: "none", border: "none", color: T.acento, fontSize: 12, cursor: "pointer", fontWeight: 600 }}>
            {modoImportar ? "▲ Esconder" : "▼ Ou colar texto JSON"}
          </button>

          {modoImportar && (
            <div style={{ marginTop: 10 }}>
              <textarea value={textoImport} onChange={e => setTextoImport(e.target.value)} rows={5} placeholder='{"obras":[...],"trabalhadores":[...]}' style={{ ...inputS, resize: "none", fontFamily: "monospace", fontSize: 11 }} />
              <Btn label="Restaurar do texto" color={N[700]} onClick={importarTexto} />
            </div>
          )}
        </div>

        {sucesso && <div style={{ background: T.sucessoFundo, color: GREEN, borderRadius: 8, padding: "10px 12px", fontSize: 13, fontWeight: 600 }}>{sucesso}</div>}
        {erro && <div style={{ background: T.erroFundo, color: T.erroTexto, border: `1px solid ${T.erroBorda}`, borderRadius: 8, padding: "10px 12px", fontSize: 13, fontWeight: 600 }}>{erro}</div>}

        <p style={{ fontSize: 11.5, lineHeight: 1.6, color: T.texto3, margin: "14px 2px 0", maxWidth: 680 }}>
          No celular, o botão <b style={{ color: T.texto2 }}>Compartilhar</b> envia o backup direto pro Google Drive, e-mail ou WhatsApp num só toque.
        </p>
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   MAPA DE OBRAS (visualização simplificada)
════════════════════════════════════ */

export function TelaEscritorio({ obras, funcEscritorio, onBack, onAdd, onEditar, onRemover }) {
  const [modal, setModal] = useState(false);
  const [editandoId, setEditandoId] = useState(null);
  const [form, setForm] = useState({ nome: "", cargo: "", salarioMensal: "", ativo: true, dataAdmissao: "" });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const obrasAtivas = obras.filter(o => o.status === "Ativa");
  const numObrasAtivas = obrasAtivas.length || 1;

  const totalIndireto = funcEscritorio.filter(f => f.ativo).reduce((s, f) => s + (parseFloat(f.salarioMensal) || 0), 0);
  const rateioPorObra = totalIndireto / numObrasAtivas;

  const abrirNovo = () => { setEditandoId(null); setForm({ nome: "", cargo: "", salarioMensal: "", ativo: true, dataAdmissao: "" }); setModal(true); };
  const abrirEdit = (f) => { setEditandoId(f.id); setForm(f); setModal(true); };
  const salvar = () => {
    if (!form.nome) return;
    if (editandoId) onEditar({ ...form, id: editandoId, salarioMensal: parseFloat(form.salarioMensal) || 0 });
    else onAdd({ ...form, id: Date.now(), salarioMensal: parseFloat(form.salarioMensal) || 0 });
    setModal(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Escritório" sub="Funcionários indiretos" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>

        {/* CARD EXPLICATIVO */}
        <p style={{ fontSize: 12.5, lineHeight: 1.6, color: T.texto2, margin: "0 2px 14px", maxWidth: 680 }}>
          Funcionários do escritório (engenheiro, secretária, contador…) têm o salário <b style={{ color: T.titulo }}>rateado igualmente</b> entre as obras ativas, e aparecem em cada obra como <b style={{ color: T.titulo }}>mão de obra indireta</b>.
        </p>

        {/* RESUMO RATEIO */}
        <section style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: "18px 20px", marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontSize: 10.5, letterSpacing: "0.1em", textTransform: "uppercase", color: T.texto3, fontWeight: 700 }}>Custo total mensal indireto</div>
          <div style={{ fontFamily: DISPLAY_FONT, fontSize: 32, fontWeight: 800, letterSpacing: "-0.025em", color: T.titulo, lineHeight: 1.05, marginTop: 6, fontVariantNumeric: "tabular-nums" }}>
            <span style={{ fontSize: 17, fontWeight: 700, color: T.texto2 }}>R$ </span>{totalIndireto.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
          </div>
          <div style={{ display: "flex", gap: 28, marginTop: 16, paddingTop: 14, borderTop: `1px solid ${T.borda}` }}>
            <div>
              <div style={{ fontSize: 9.5, letterSpacing: "0.08em", textTransform: "uppercase", color: T.texto3, fontWeight: 700, marginBottom: 3 }}>Obras ativas</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: T.titulo, fontVariantNumeric: "tabular-nums" }}>{numObrasAtivas}</div>
            </div>
            <div>
              <div style={{ fontSize: 9.5, letterSpacing: "0.08em", textTransform: "uppercase", color: T.texto3, fontWeight: 700, marginBottom: 3 }}>Rateio por obra</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: T.titulo, fontVariantNumeric: "tabular-nums" }}><span style={{ fontSize: 11.5, fontWeight: 600, color: T.texto2 }}>R$ </span>{rateioPorObra.toFixed(2)}</div>
            </div>
          </div>
        </section>

        <Btn label="+ Adicionar funcionário do escritório" color={ACAO} onClick={abrirNovo} style={{ marginBottom: 12 }} />

        {/* LISTA */}
        {funcEscritorio.length === 0 ? (
          <EmptyState
            icon="📐"
            titulo="Nenhum funcionário do escritório"
            subtitulo="Cadastre engenheiros, mestres de obra, encarregados administrativos. Custos são rateados entre as obras ativas."
            cor="#555b61"
          />
        ) : funcEscritorio.map(f => (
          <div key={f.id} style={{ background: T.superficie, borderRadius: 12, padding: "12px 16px", marginBottom: 8, border: `1px solid ${T.borda}`, boxShadow: T.sombra, opacity: f.ativo ? 1 : 0.6 }}>
            <div style={{ display: "flex", alignItems: "center" }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, color: T.titulo, fontSize: 14 }}>{f.nome}{!f.ativo && <span style={{ fontSize: 10, color: T.texto2, marginLeft: 6 }}>(inativo)</span>}</div>
                <div style={{ fontSize: 11, color: T.texto2 }}>{f.cargo || "—"}</div>
                <div style={{ fontSize: 13.5, color: T.titulo, fontWeight: 700, marginTop: 5, fontVariantNumeric: "tabular-nums" }}><span style={{ fontSize: 11, fontWeight: 600, color: T.texto2 }}>R$ </span>{(parseFloat(f.salarioMensal) || 0).toFixed(2)}<span style={{ fontSize: 11, fontWeight: 600, color: T.texto2 }}> / mês</span></div>
                {f.ativo && numObrasAtivas > 0 && (
                  <div style={{ fontSize: 10, color: T.texto2, marginTop: 2, fontStyle: "italic" }}>
                    → R$ {((parseFloat(f.salarioMensal) || 0) / numObrasAtivas).toFixed(2)} por obra ativa
                  </div>
                )}
              </div>
              <button title="Editar" className="km-botao-icone" onClick={() => abrirEdit(f)} style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0 }}><IconeLapis /></button>
            </div>
          </div>
        ))}
      </div>
      <KMFooter />

      <Modal show={modal} title={editandoId ? "Editar Funcionário" : "Novo Funcionário"} onClose={() => setModal(false)}>
        <label style={labelS}>Nome</label>
        <input value={form.nome} onChange={e => set("nome", e.target.value)} placeholder="Ex: Mozart" style={inputS} />
        <label style={labelS}>Cargo / Função</label>
        <input value={form.cargo} onChange={e => set("cargo", e.target.value)} placeholder="Ex: Engenheiro Orçamentista" style={inputS} />
        <label style={labelS}>Salário mensal (R$)</label>
        <input value={form.salarioMensal} onChange={e => set("salarioMensal", e.target.value)} type="number" placeholder="Ex: 5000" style={inputS} />
        <label style={labelS}>Data de Admissão</label>
        <input value={form.dataAdmissao} onChange={e => set("dataAdmissao", e.target.value)} type="date" style={dateS} />
        <div style={{ background: T.superficie2, borderRadius: 10, padding: "10px 12px", marginBottom: 12 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13, color: T.titulo, fontWeight: 600 }}>
            <input type="checkbox" checked={!!form.ativo} onChange={e => set("ativo", e.target.checked)} style={{ width: 18, height: 18 }} />
            Ativo (entrar no rateio)
          </label>
          <div style={{ fontSize: 10, color: T.texto2, marginTop: 4, marginLeft: 26 }}>Desmarque se ele estiver de férias ou afastado.</div>
        </div>
        {editandoId && (
          <button onClick={() => { confirmar(`Remover ${form.nome}?`, () => { onRemover(editandoId); setModal(false); }) }} style={{ width: "100%", padding: 10, background: T.erroFundo, color: T.erroTexto, border: `1px solid ${T.erroBorda}`, borderRadius: 10, fontWeight: 700, cursor: "pointer", fontSize: 12, marginBottom: 8 }}><IconeLixeira tam={14} /> Excluir</button>
        )}
        <Btn label="Salvar" color={ACAO} onClick={salvar} />
      </Modal>
    </div>
  );
}

/* ════════════════════════════════════
   CONFIG EMPRESA
════════════════════════════════════ */
/* ════════════════════════════════════
   ACESSOS DO APP — Gerenciar usuários (gestor cria/edita/deleta lançadores)
════════════════════════════════════ */

export function TelaAjuda({ empresa, onBack, onTutoriais }) {
  const [abertos, setAbertos] = useState({});
  const [aba, setAba] = useState("sobre"); // "sobre" | "faq" | "termos" | "lgpd"

  const toggleFaq = (id) => setAbertos(o => ({ ...o, [id]: !o[id] }));

  const faqs = [
    {
      id: "como_inicio",
      pergunta: "Como começo a usar o KMZERO?",
      resposta: "Como gestor, você acessa o Painel pela tela inicial (quer ver o sistema cheio antes de cadastrar? Abra a demonstração em kmzero.vercel.app/app/?demo=1). Pelo menu Sistema → Empresa, configura os dados da sua empresa. Pelo menu Recursos Humanos → Equipe, cadastra trabalhadores e encarregados. Pelo menu Obras & Recursos → Obras, cadastra as obras em andamento. Os encarregados acessam pelo seu próprio cadastro (criado em Sistema → Usuários e acessos).",
    },
    {
      id: "como_rdo",
      pergunta: "Como faço um RDO (Relatório Diário de Obra)?",
      resposta: "No Painel do Gestor, toque em RDO ABNT (botão dourado em Acesso Rápido). Escolha a obra, depois confirme a presença dos trabalhadores marcando quem trabalhou. Em seguida o aplicativo registra serviços executados, equipamentos usados e fotos da obra. Ao finalizar, gera um relatório no padrão ABNT pronto para imprimir ou enviar.",
    },
    {
      id: "como_pedidos",
      pergunta: "Como aprovo um pedido de compra?",
      resposta: "Quando um encarregado faz um pedido pelo aplicativo, ele aparece no Painel do Gestor com etiqueta laranja \"Aguardando Aprovação\". Toque no pedido para ver os itens. Para aprovar, escolha a forma de pagamento, o prazo e o fornecedor. O aplicativo gera uma Solicitação de Pedido de Compra em PDF que você pode enviar diretamente ao fornecedor.",
    },
    {
      id: "como_folha",
      pergunta: "Como gero a folha quinzenal de pagamento?",
      resposta: "Em Recursos Humanos → Folha de Pagamento, selecione o período. O aplicativo calcula automaticamente os dias trabalhados, horas extras, descontos de adiantamentos e o valor líquido a pagar. Você pode exportar a folha em PDF para arquivo ou envio aos trabalhadores.",
    },
    {
      id: "esqueci_senha",
      pergunta: "Esqueci minha senha. O que fazer?",
      resposta: "O KMZERO não tem senha própria: você entra com a sua conta Google (Gmail). Se esqueceu a senha do Google, recupere em accounts.google.com e depois toque em \"Entrar com Google\" no app.",
    },
    {
      id: "trocar_senha",
      pergunta: "Como troco minha senha?",
      resposta: "A senha é a da sua conta Google e fica só no Google. Troque em myaccount.google.com → Segurança. O app não guarda senha de ninguém.",
    },
    {
      id: "encarregado_acessar",
      pergunta: "Como os encarregados acessam o aplicativo?",
      resposta: "O gestor cadastra o Gmail de cada encarregado em Sistema → Usuários e acessos, escolhendo a obra. No celular, o encarregado abre o app e toca em \"Entrar com Google\" com esse Gmail: entra direto na empresa, sem senha para decorar. Os encarregados só veem a obra à qual estão vinculados.",
    },
    {
      id: "offline",
      pergunta: "O aplicativo funciona sem internet?",
      resposta: "Sim. O KMZERO foi projetado para funcionar offline. Os dados ficam salvos localmente no aparelho e podem ser usados sem internet. Quando a conexão voltar, os dados serão sincronizados com a nuvem automaticamente.",
    },
    {
      id: "fotos",
      pergunta: "Onde ficam guardadas as fotos das obras?",
      resposta: "Todas as fotos tiradas pelo aplicativo (fotos do RDO, fotos de equipamentos, fotos de fichas de trabalhadores) ficam guardadas no próprio aplicativo e podem ser vistas em Operação Diária → Galeria Fotos, agrupadas por obra e data.",
    },
    {
      id: "backup",
      pergunta: "Como faço backup dos dados?",
      resposta: "Em Sistema → Exportar dados, você pode exportar todos os dados em arquivo único para guardar no seu computador. Com a sincronização na nuvem ativa, os dados já ficam guardados no Firebase; o arquivo exportado é uma cópia extra para o seu computador, que recomendamos gerar pelo menos uma vez por mês.",
    },
    {
      id: "suporte",
      pergunta: "Como entro em contato com o suporte?",
      resposta: "Para falar com o suporte técnico do KMZERO, use o WhatsApp (28) 99925-8172, envie email para kvmprojetos@gmail.com, ou siga @km_engenharias no Instagram. O atendimento é de segunda a sexta, das 8h às 18h.",
    },
  ];

  const wppUrl = "https://wa.me/5528999258172?text=" + encodeURIComponent("Olá! Preciso de ajuda com o KMZERO.");

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Ajuda & Suporte" sub="FAQ, Termos e Contato" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>

        {onTutoriais && (
          <button type="button" onClick={onTutoriais} style={{ display: "flex", alignItems: "center", gap: 14, width: "100%", textAlign: "left", background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: "14px 18px", marginBottom: 14, boxShadow: T.sombra, cursor: "pointer", fontFamily: "inherit", color: T.titulo }}>
            <Icone nome="circle-play" tamanho={26} cor={ACAO} />
            <span style={{ flex: 1 }}>
              <span style={{ display: "block", fontSize: 14.5, fontWeight: 700 }}>Tutoriais em vídeo e tour do app</span>
              <span style={{ display: "block", fontSize: 12.5, color: T.texto2, marginTop: 2, lineHeight: 1.45 }}>Um vídeo curto para cada tela, com narração e legenda.</span>
            </span>
            <Icone nome="chevron-right" tamanho={18} cor={T.texto3} />
          </button>
        )}

        {/* CARD CONTATO RÁPIDO */}
        <div style={{
          background: T.superficie,
          border: `1px solid ${T.borda}`,
          borderRadius: 14,
          padding: 18,
          marginBottom: 14,
          boxShadow: T.sombra,
        }}>
          <div style={{ fontFamily: DISPLAY_FONT, fontSize: 16, fontWeight: 700, letterSpacing: "-0.01em", color: T.titulo, marginBottom: 6 }}>Precisa de ajuda agora?</div>
          <div style={{ fontSize: 12.5, color: T.texto2, marginBottom: 14, lineHeight: 1.6 }}>
            Entre em contato pelos canais oficiais da KM Consultoria. Atendimento de segunda a sexta, das 8h às 18h.
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <a href={wppUrl} target="_blank" rel="noopener noreferrer" style={{
              flex: "1 1 130px",
              background: T.superficie2,
              color: T.titulo,
              border: `1px solid ${T.borda}`,
              borderRadius: 10,
              padding: "10px 12px",
              fontSize: 12,
              fontWeight: 700,
              textDecoration: "none",
              textAlign: "center",
            }}>💬 WhatsApp</a>
            <a href="mailto:kvmprojetos@gmail.com?subject=Suporte%20KMZERO" style={{
              flex: "1 1 130px",
              background: T.superficie2,
              color: T.titulo,
              border: `1px solid ${T.borda}`,
              borderRadius: 10,
              padding: "10px 12px",
              fontSize: 12,
              fontWeight: 700,
              textDecoration: "none",
              textAlign: "center",
            }}>✉️ E-mail</a>
            <a href="https://instagram.com/km_engenharias" target="_blank" rel="noopener noreferrer" style={{
              flex: "1 1 130px",
              background: T.superficie2,
              color: T.titulo,
              border: `1px solid ${T.borda}`,
              borderRadius: 10,
              padding: "10px 12px",
              fontSize: 12,
              fontWeight: 700,
              textDecoration: "none",
              textAlign: "center",
            }}>📷 Instagram</a>
          </div>
          <div style={{ fontSize: 10, opacity: 0.85, marginTop: 10, textAlign: "center" }}>
            📞 (28) 99925-8172 · ✉️ kvmprojetos@gmail.com
          </div>
        </div>

        {/* ABAS */}
        <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
          {[
            { k: "sobre", l: "ℹ️ Sobre", c: "#1b1b1b" },
            { k: "faq", l: "🆘 Perguntas", c: "#009246" },
            { k: "termos", l: "📄 Termos", c: "#007a3a" },
            { k: "lgpd", l: "🔒 LGPD", c: "#555b61" },
          ].map(t => (
            <button
              key={t.k}
              onClick={() => setAba(t.k)}
              style={{
                flex: "1 1 90px",
                padding: "10px 6px",
                background: aba === t.k ? t.c : T.superficie,
                color: aba === t.k ? "#fff" : T.texto2,
                border: aba === t.k ? "none" : `1px solid ${T.borda}`,
                borderRadius: 10,
                fontSize: 11,
                fontWeight: 800,
                cursor: "pointer",
                boxShadow: aba === t.k ? `0 3px 10px ${t.c}40` : "none",
              }}
            >{t.l}</button>
          ))}
        </div>

        {/* CONTEÚDO SOBRE */}
        {aba === "sobre" && (
          <div style={{ background: T.superficie, borderRadius: 14, padding: 0, overflow: "hidden", boxShadow: T.sombra }}>
            {/* Header navy com logo */}
            <div style={{
              background: "linear-gradient(135deg, #1b1b1b 0%, #2a2f33 100%)",
              padding: "24px 20px",
              textAlign: "center",
              color: "#fff",
            }}>
              <div style={{ fontSize: 11, opacity: 0.7, letterSpacing: 3, fontWeight: 700, marginBottom: 6 }}>
                🏗️ GESTÃO DE OBRAS
              </div>
              <div style={{ fontSize: 42, fontWeight: 800, letterSpacing: -1.5 }}>
                <span style={{ color: "#fff" }}>KM</span>
                <span style={{ color: GOLD }}>ZERO</span>
              </div>
              <div style={{ height: 2, width: 50, background: GOLD, margin: "10px auto", borderRadius: 2 }} />
              <div style={{ fontSize: 13, fontStyle: "italic", opacity: 0.9 }}>
                KM Consultoria · Engenharia Civil
              </div>
            </div>

            {/* Quem desenvolveu */}
            <div style={{ padding: "20px 18px" }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: T.titulo, marginBottom: 10, display: "flex", alignItems: "center", gap: 8 }}>
                👨‍💼 Quem desenvolve
              </div>
              <div style={{ display: "flex", gap: 14, alignItems: "flex-start", marginBottom: 14 }}>
                <div style={{
                  width: 60, height: 60, borderRadius: 30,
                  background: T.superficie2,
                  border: `1px solid ${T.borda}`,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 26, flexShrink: 0,
                }}>👷</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 15, fontWeight: 800, color: T.titulo }}>
                    Kleber Vieira Martins
                  </div>
                  <div style={{ fontSize: 12, color: T.texto2, marginTop: 2 }}>
                    Engenheiro Civil · CREA-ES
                  </div>
                  <div style={{ fontSize: 11, color: T.texto3, marginTop: 2, lineHeight: 1.5 }}>
                    Fundador da KM Consultoria, em Alegre-ES. Atua há mais de 10 anos em obras civis no sul capixaba.
                  </div>
                </div>
              </div>

              <div style={{
                background: T.avisoFundo,
                borderLeft: `4px solid ${GOLD}`,
                padding: "10px 14px",
                fontSize: 12,
                color: T.texto,
                lineHeight: 1.6,
                borderRadius: "0 8px 8px 0",
                marginBottom: 16,
              }}>
                "O KMZERO nasceu de uma frustração real: gerir obras no papel, em planilhas e por WhatsApp não dava conta. Construí o que eu mesmo gostaria de ter em campo, com a linguagem e os processos de quem está no canteiro todo dia."
              </div>
            </div>

            {/* O que é */}
            <div style={{ padding: "0 18px 16px", borderTop: `1px solid ${T.borda}`, paddingTop: 18 }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: T.titulo, marginBottom: 8, display: "flex", alignItems: "center", gap: 8 }}>
                🎯 O que é o KMZERO
              </div>
              <div style={{ fontSize: 12, color: T.texto, lineHeight: 1.7 }}>
                O KMZERO é um aplicativo profissional de gestão de obras, desenvolvido em Engenharia Civil pela KM Consultoria. Centraliza em uma plataforma única o controle de equipes, materiais, custos, relatórios técnicos e comunicação entre canteiro e escritório.
              </div>
            </div>

            {/* Tecnologia */}
            <div style={{ padding: "0 18px 16px", borderTop: `1px solid ${T.borda}`, paddingTop: 18 }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: T.titulo, marginBottom: 10, display: "flex", alignItems: "center", gap: 8 }}>
                ⚡ Tecnologia
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 11 }}>
                {[
                  ["🔒 Firebase Auth", "Google Cloud"],
                  ["☁️ Firestore", "Banco na nuvem do Google"],
                  ["📱 React + Vite", "Frontend moderno"],
                  ["🌐 Vercel", "CDN global"],
                  ["📄 jsPDF", "Relatórios ABNT"],
                  ["🔐 LGPD", "Conformidade legal"],
                ].map(([k, v], i) => (
                  <div key={i} style={{
                    background: T.superficie2,
                    padding: "8px 10px",
                    borderRadius: 8,
                    borderLeft: `3px solid ${T.contorno}`, // navy no claro, ciano no escuro (navy fixo sumia sobre a superfície escura)
                  }}>
                    <div style={{ fontWeight: 700, color: T.titulo }}>{k}</div>
                    <div style={{ color: T.texto2, fontSize: 10 }}>{v}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Contato direto */}
            <div style={{ padding: "16px 18px", borderTop: `1px solid ${T.borda}` }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: T.titulo, marginBottom: 10, display: "flex", alignItems: "center", gap: 8 }}>
                💬 Fale com a KM
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12 }}>
                <a href="https://wa.me/5528999258172?text=Olá! Vim do app KMZERO." target="_blank" rel="noopener noreferrer" style={{ color: GREEN, textDecoration: "none", fontWeight: 700 }}>
                  💬 WhatsApp (28) 99925-8172
                </a>
                <a href="mailto:kvmprojetos@gmail.com?subject=Contato KMZERO" style={{ color: "#007a3a", textDecoration: "none", fontWeight: 700 }}>
                  ✉️ kvmprojetos@gmail.com
                </a>
                <a href="https://instagram.com/km_engenharias" target="_blank" rel="noopener noreferrer" style={{ color: "#E4405F", textDecoration: "none", fontWeight: 700 }}>
                  📷 @km_engenharias
                </a>
              </div>
            </div>

            {/* Footer da seção Sobre */}
            <div style={{
              background: T.superficie2,
              padding: "12px 18px",
              textAlign: "center",
              fontSize: 10,
              color: T.texto3,
              borderTop: `1px solid ${T.borda}`,
            }}>
              <div style={{ fontWeight: 700, color: T.texto2, letterSpacing: 1 }}>KMZERO · Versão {VERSAO}</div>
              <div style={{ marginTop: 4 }}>© 2026 KM Consultoria · CNPJ 60.368.233/0001-73</div>
              <div style={{ marginTop: 4 }}>Alegre · ES · Brasil</div>
            </div>
          </div>
        )}

        {/* CONTEÚDO FAQ */}
        {aba === "faq" && (
          <div>
            <div style={{ fontSize: 11, color: T.texto2, marginBottom: 10, lineHeight: 1.5, padding: "0 4px" }}>
              Toque em uma pergunta para ver a resposta. Se não encontrar o que precisa, fale com o suporte pelos canais acima.
            </div>
            {faqs.map(f => (
              <div key={f.id} style={{ background: T.superficie, borderRadius: 12, marginBottom: 8, overflow: "hidden", boxShadow: T.sombra }}>
                <button
                  onClick={() => toggleFaq(f.id)}
                  style={{
                    width: "100%",
                    padding: "12px 14px",
                    background: abertos[f.id] ? T.sucessoFundo : T.superficie,
                    border: "none",
                    cursor: "pointer",
                    textAlign: "left",
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    transition: "background 0.2s ease",
                  }}
                >
                  <div style={{ fontSize: 16, color: GREEN }}>{abertos[f.id] ? "❓" : "❔"}</div>
                  <div style={{ flex: 1, fontSize: 13, fontWeight: 700, color: T.titulo }}>{f.pergunta}</div>
                  <div style={{
                    fontSize: 18,
                    color: GREEN,
                    transition: "transform 0.2s ease",
                    transform: abertos[f.id] ? "rotate(45deg)" : "rotate(0)",
                  }}>+</div>
                </button>
                {abertos[f.id] && (
                  <div style={{
                    padding: "0 14px 14px 38px",
                    fontSize: 12,
                    color: T.texto,
                    lineHeight: 1.7,
                    background: T.superficie2,
                    borderTop: `1px solid ${T.borda}`,
                    paddingTop: 12,
                  }}>
                    {f.resposta}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* CONTEÚDO TERMOS */}
        {aba === "termos" && (
          <div style={{ background: T.superficie, borderRadius: 14, padding: 16, boxShadow: T.sombra }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: T.titulo, marginBottom: 8 }}>📄 Termos de Uso</div>
            <div style={{ fontSize: 10, color: T.texto2, marginBottom: 14 }}>Última atualização: maio de 2026</div>

            <div style={{ fontSize: 12, color: T.texto, lineHeight: 1.7 }}>
              <p style={{ marginTop: 0 }}>
                <b>1. Aceitação dos termos</b><br/>
                Ao usar o KMZERO, você concorda com estes termos. Se não concordar, por favor não utilize o aplicativo.
              </p>

              <p>
                <b>2. Sobre o aplicativo</b><br/>
                O KMZERO é um aplicativo de gestão de obras desenvolvido pela KM Consultoria (CNPJ 60.368.233/0001-73), destinado ao controle interno de canteiros, equipes, materiais, custos e relatórios. O aplicativo é fornecido "no estado em que se encontra", sem garantia de operação ininterrupta.
              </p>

              <p>
                <b>3. Conta e segurança</b><br/>
                O acesso é feito pela sua conta Google. Você é responsável por manter a segurança dessa conta e por todas as atividades realizadas com ela no aplicativo. Em caso de uso indevido suspeito, troque a senha da conta Google e informe o suporte imediatamente.
              </p>

              <p>
                <b>4. Uso permitido</b><br/>
                O KMZERO é destinado exclusivamente para gestão de obras civis. É proibido usar o aplicativo para qualquer finalidade ilícita, para fraudar registros oficiais, ou para qualquer atividade que viole a legislação brasileira.
              </p>

              <p>
                <b>5. Conteúdo do usuário</b><br/>
                Você é proprietário dos dados que insere no aplicativo (cadastros, fotos, relatórios, etc.). A KM Consultoria não reivindica nenhuma propriedade sobre esses dados. Você pode exportar ou apagar seus dados a qualquer momento.
              </p>

              <p>
                <b>6. Responsabilidades</b><br/>
                A KM Consultoria não se responsabiliza por perdas de dados decorrentes de falha do aparelho do usuário, exclusão acidental, ou problemas de conexão. Recomendamos backup periódico em Sistema → Exportar dados.
              </p>

              <p>
                <b>7. Atualizações</b><br/>
                Estes termos podem ser atualizados a qualquer momento. A versão vigente sempre estará disponível dentro do aplicativo, em Sistema → Ajuda → Termos de Uso.
              </p>

              <p>
                <b>8. Foro</b><br/>
                Fica eleito o foro da comarca de Alegre-ES para dirimir quaisquer questões relacionadas a estes termos, com renúncia expressa a qualquer outro.
              </p>

              <p style={{ marginBottom: 0 }}>
                <b>9. Contato</b><br/>
                Em caso de dúvidas, escreva para kvmprojetos@gmail.com ou WhatsApp (28) 99925-8172.
              </p>
            </div>
          </div>
        )}

        {/* CONTEÚDO LGPD */}
        {aba === "lgpd" && (
          <div style={{ background: T.superficie, borderRadius: 14, padding: 16, boxShadow: T.sombra }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: T.titulo, marginBottom: 8 }}>🔒 Política de Privacidade (LGPD)</div>
            <div style={{ fontSize: 10, color: T.texto2, marginBottom: 14 }}>
              Conforme Lei nº 13.709/2018 — Lei Geral de Proteção de Dados Pessoais
            </div>

            <div style={{ fontSize: 12, color: T.texto, lineHeight: 1.7 }}>
              <p style={{ marginTop: 0 }}>
                <b>Controlador dos dados</b><br/>
                KM CONSULTORIA, ASSESSORIA E SERVIÇOS DE ENGENHARIA LTDA · CNPJ 60.368.233/0001-73 · R. Pastor da Silva Colares, 148 — Guararema, Alegre-ES. É a controladora dos dados das contas de acesso ao aplicativo. Os dados que cada empresa cliente cadastra sobre a própria equipe e as próprias obras são dela: a empresa é a controladora desses dados, e a KM CONSULTORIA atua como operadora, tratando-os apenas para prestar o serviço.
              </p>

              <p>
                <b>Quais dados coletamos</b><br/>
                Da conta de acesso: nome, e-mail e foto de perfil da conta Google (nunca a senha, que fica só no Google). Dos trabalhadores, cadastrados pela empresa: nome, CPF, RG, CTPS e PIS, data de nascimento, telefone, e-mail, endereço, estado civil, naturalidade, filiação, contato de emergência (nome, parentesco e telefone), função, salário ou diária, dados bancários e chave PIX, convênio de saúde, tipo sanguíneo e alergias ou condições médicas (esses três, opcionais), e fotos. Do dia a dia: presenças, faltas e atestados, adiantamentos, RDOs com fotos, pedidos, fornecedores e dados das obras. No registro de presença, o aplicativo pode mostrar na tela a localização do aparelho, se você permitir; ela não é gravada.
              </p>

              <p>
                <b>Dados de saúde</b><br/>
                Atestados, exames ocupacionais (ASO), tipo sanguíneo e alergias ou condições médicas são dados de saúde, que a lei chama de sensíveis. Atestados e ASO são tratados para cumprir obrigações trabalhistas e de saúde e segurança do trabalho (LGPD, art. 11, II, a). Tipo sanguíneo e condições médicas são opcionais no cadastro e servem para o atendimento em caso de acidente (LGPD, art. 11, II, e): o tipo sanguíneo sai impresso no crachá, e as condições médicas, na ficha cadastral. O acesso a esses dados segue as áreas de cada pessoa no aplicativo. Não coletamos biometria nem dados sobre origem racial, religião ou opinião política.
              </p>

              <p>
                <b>Para que usamos seus dados</b><br/>
                Os dados são usados exclusivamente para o funcionamento do aplicativo: autenticação, exibição de informações, geração de relatórios, controle de obras. Não vendemos dados a terceiros. Não usamos para marketing.
              </p>

              <p>
                <b>Onde os dados ficam</b><br/>
                Na nuvem, em servidores do Google Cloud (Firebase); as funções do servidor do aplicativo rodam na Vercel. No aparelho, uma cópia fica no armazenamento do navegador para o aplicativo funcionar sem internet — sem criptografia própria, por isso proteja o aparelho com bloqueio de tela. Quando o acesso de alguém é desativado, o aplicativo apaga a cópia daquele aparelho assim que percebe a mudança; fica ali só o que ainda não chegou à nuvem e as fotos e os anexos que existem apenas naquele aparelho, para a empresa não perdê-los. O aplicativo não armazena senhas: o login é feito pelo Google.
              </p>

              <p>
                <b>Compartilhamento com terceiros</b><br/>
                Usamos três fornecedores, só para prestar o serviço: o Google (Firebase), para login, banco de dados, arquivos e notificações; a Vercel, para hospedar o aplicativo e as funções do servidor; e a Groq, apenas quando alguém usa o assistente de obras ou o diário com inteligência artificial e autoriza o envio naquela tela — vão o relato digitado ou os dados da obra necessários à resposta (nome, situação, cronograma, pedidos), não os cadastros de trabalhadores. No ditado por voz, quem converte o áudio em texto é o serviço de fala do próprio navegador. Esses fornecedores podem processar dados fora do Brasil. Não vendemos dados e não os usamos para publicidade.
              </p>

              <p>
                <b>Seus direitos como titular</b><br/>
                Você pode pedir confirmação de que tratamos seus dados, acesso, correção, anonimização ou eliminação, portabilidade, informação sobre compartilhamentos e revogação de consentimento. Se você é trabalhador de uma empresa cliente, faça o pedido à empresa empregadora — ela é a controladora desses dados — e nós a apoiamos no atendimento. Nos demais casos, escreva para kvmprojetos@gmail.com.
              </p>

              <p>
                <b>Tempo de armazenamento</b><br/>
                Os dados ficam enquanto a empresa usar o aplicativo. Para excluir uma foto, o escritório a apaga na Galeria, também a pedido de quem a enviou: ela sai da nuvem e de todos os aparelhos. Para excluir a empresa inteira, o dono pede pelo e-mail kvmprojetos@gmail.com: confirmado o pedido, apagamos obras, equipe, lançamentos, fotos, backups do servidor e os acessos de todas as pessoas, e o identificador da empresa nunca é reaproveitado. Cópias de segurança internas dos fornecedores seguem os prazos de exclusão deles. Registros trabalhistas e fiscais têm prazos legais de guarda, que são obrigação da empresa empregadora: por isso pedimos que ela baixe o backup antes da exclusão.
              </p>

              <p>
                <b>Segurança</b><br/>
                Usamos conexão criptografada (HTTPS), criptografia dos dados guardados nos servidores do Google, login pela conta Google e controle de acesso por áreas, conferido também no servidor. A cópia no aparelho não tem criptografia própria (veja “Onde os dados ficam”). Nenhum sistema é 100% seguro; em caso de incidente que possa trazer risco aos titulares, comunicamos a ANPD e os afetados, como exige a LGPD.
              </p>

              <p>
                <b>Cookies e rastreamento</b><br/>
                O KMZERO não usa cookies de rastreamento publicitário. Usamos apenas armazenamento local técnico necessário ao funcionamento do aplicativo.
              </p>

              <p style={{ marginBottom: 0 }}>
                <b>Encarregado de dados (DPO)</b><br/>
                Kleber Vieira Martins · CREA-ES · E-mail kvmprojetos@gmail.com · Tel (28) 99925-8172.
              </p>
            </div>
          </div>
        )}

        {/* Versão do app */}
        <div style={{ marginTop: 18, textAlign: "center" }}>
          <div style={{ fontSize: 10, color: T.texto3, lineHeight: 1.6 }}>
            <div><b>KMZERO</b> · Versão {VERSAO}</div>
            <div style={{ marginTop: 2 }}>© 2026 KM Consultoria · Engenharia Civil</div>
            <div style={{ marginTop: 2 }}>Alegre-ES · CNPJ 60.368.233/0001-73</div>
          </div>
        </div>
      </div>
      <KMFooter />
    </div>
  );
}


export function TelaConfigEmpresa({ empresa, onSave, onBack }) {
  // Só o que foi mexido aqui. O resto acompanha a nuvem: o Salvar não devolve por cima o que outro aparelho mudou com a tela aberta
  const [mudou, setMudou] = useState({});
  const form = { ...empresa, ...mudou };
  const set = (k, v) => setMudou(m => ({ ...m, [k]: v }));
  const { preparando, prepararFoto } = useFotoDoFormulario(set);
  const [salvo, setSalvo] = useState(false);

  // Preços de alimentação: mesmas chaves que presenca.jsx / rdo.jsx leem via precoAlim(). Vazio grava null (= sem preço, nunca inventa valor).
  const CAMPOS_PRECO_ALIM = [
    { k: "valorCafeManha", l: "Café da manhã (R$)" },
    { k: "valorCafeTarde", l: "Café da tarde (R$)" },
    { k: "valorMarmita",   l: "Marmita / almoço (R$)" },
    { k: "valorLanche",    l: "Lanche (R$)" },
  ];
  // Hora extra na folha: desligada por padrão. Enquanto a empresa não ligar, a folha paga
  // como sempre pagou — ninguém tem o salário alterado por uma versão nova do app.
  // Os números em branco voltam a null e lib/folha.js usa HE_PADRAO (9h, 8h na sexta, 50%).
  const CAMPOS_HE = [
    { k: "heHorasDia",   l: "Jornada normal, seg–qui (horas)", ph: "9" },
    { k: "heHorasSexta", l: "Jornada normal, sexta (horas)",      ph: "8" },
    { k: "heAdicional",  l: "Adicional de hora extra (%)",        ph: "50" },
  ];
  const normalizarPrecos = (f) => {
    const n = { ...f };
    [...CAMPOS_PRECO_ALIM, ...CAMPOS_HE].forEach(({ k }) => {
      if (!(k in n)) return;
      const v = n[k];
      if (v === undefined || v === null || v === "") { n[k] = null; return; }
      const num = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
      n[k] = Number.isFinite(num) && num >= 0 ? num : null;
    });
    return n;
  };
  const salvar = () => {
    if (form.heAutomatica === true && form.heDesde && form.heDesde < "2020-01-01") { alert("⚠️ Confira a data de início da hora extra."); return; }
    onSave(normalizarPrecos(mudou));
    setMudou({});
    setSalvo(true);
    setTimeout(() => setSalvo(false), 2500);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Empresa" sub="Dados para RDO/PDF" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <div style={{ background: T.superficie, borderRadius: 14, padding: 14, boxShadow: T.sombra }}>
          <label style={labelS}>Razão Social</label>
          <input value={form.razaoSocial} onChange={e => set("razaoSocial", e.target.value)} style={inputS} />
          <label style={labelS}>CNPJ</label>
          <input value={form.cnpj} onChange={e => set("cnpj", e.target.value)} placeholder="00.000.000/0001-00" style={inputS} />
          <label style={labelS}>Responsável Técnico</label>
          <input value={form.responsavel} onChange={e => set("responsavel", e.target.value)} style={inputS} />
          <label style={labelS}>Registro Profissional</label>
          <input value={form.registro} onChange={e => set("registro", e.target.value)} placeholder="CREA-ES 12345" style={inputS} />
          <label style={labelS}>E-mail</label>
          <input value={form.email} onChange={e => set("email", e.target.value)} style={inputS} />
          <label style={labelS}>Telefone</label>
          <input value={form.telefone} onChange={e => set("telefone", e.target.value)} style={inputS} />
          <label style={labelS}>Endereço</label>
          <input value={form.endereco || ""} onChange={e => set("endereco", e.target.value)} placeholder="Rua, número, bairro, cidade-UF" style={inputS} />
          <label style={labelS}>Instagram</label>
          <input
            value={form.instagram || ""}
            onChange={e => set("instagram", e.target.value.replace(/^@/, ""))}
            placeholder="km_engenharias (sem o @)"
            style={inputS}
          />
          {form.instagram && (
            <a
              href={`https://instagram.com/${form.instagram}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: 11,
                color: T.acento,
                textDecoration: "none",
                marginTop: -8,
                marginBottom: 8,
                fontWeight: 600,
              }}
            >
              📷 Ver @{form.instagram} no Instagram ›
            </a>
          )}

          <div style={{ marginTop: 18, paddingTop: 14, borderTop: `2px solid ${T.borda}` }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: T.titulo, marginBottom: 4 }}>🍽️ Preços de alimentação</div>
            <div style={{ fontSize: 11, color: T.texto2, marginBottom: 12 }}>
              Valor por pessoa, por dia. Usado na presença do encarregado, no RDO e na ficha do trabalhador. Sem preço, o app mostra "—" e não inventa valor.
            </div>
            {CAMPOS_PRECO_ALIM.map(({ k, l }) => (
              <div key={k}>
                <label style={labelS}>{l}</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={form[k] === undefined || form[k] === null ? "" : form[k]}
                  onChange={e => set(k, e.target.value)}
                  placeholder="Ex.: 4.00"
                  style={inputS}
                />
              </div>
            ))}
          </div>

          <div style={{ marginTop: 18, paddingTop: 14, borderTop: `2px solid ${T.borda}` }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: T.titulo, marginBottom: 4 }}>⏱️ Hora extra na folha</div>
            <div style={{ fontSize: 11, color: T.texto2, marginBottom: 12 }}>
              As horas que o encarregado lança no fechamento do dia passam a somar no valor da folha.
              Desligado, a folha paga só pelos dias (como sempre). A ficha de cada colaborador pode abrir exceção.
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", marginBottom: 12, fontSize: 13, fontWeight: 700, color: T.titulo }}>
              <input type="checkbox" checked={form.heAutomatica === true} onChange={e => { set("heAutomatica", e.target.checked); if (e.target.checked) set("heDesde", (empresa?.heAutomatica === true && empresa.heDesde) || dataLocalIso()); }} style={{ width: 18, height: 18, cursor: "pointer" }} />
              Somar hora extra no valor da folha
            </label>
            {form.heAutomatica === true && (
              <div>
                <label style={labelS}>Contar a partir de</label>
                <input type="date" value={form.heDesde || ""} onChange={e => e.target.value && set("heDesde", e.target.value)} style={dateS} />
                <div style={{ fontSize: 11, color: T.texto2, marginTop: -4, marginBottom: 10, lineHeight: 1.4 }}>
                  Os dias anteriores continuam pagos só pelo dia. Neles o app gravava 9h (8h na sexta) para todos, sem ninguém digitar: só volte a data se as horas lançadas estiverem conferidas.
                </div>
              </div>
            )}
            {form.heAutomatica === true && CAMPOS_HE.map(({ k, l, ph }) => (
              <div key={k}>
                <label style={labelS}>{l}</label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  inputMode="decimal"
                  value={form[k] === undefined || form[k] === null ? "" : form[k]}
                  onChange={e => set(k, e.target.value)}
                  placeholder={`Em branco = ${ph}`}
                  style={inputS}
                />
              </div>
            ))}
          </div>

          <div style={{ marginTop: 18, paddingTop: 14, borderTop: `2px solid ${T.borda}` }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: T.titulo, marginBottom: 4 }}>🏢 Logomarca da Empresa</div>
            <div style={{ fontSize: 11, color: T.texto2, marginBottom: 12 }}>
              A logo aparece nos cabeçalhos dos relatórios (RDO, pedidos, folha) ao lado da identidade KMZERO. Use uma imagem PNG ou JPG, de preferência com fundo transparente.
            </div>

            {form.logoBase64 ? (
              <div style={{ marginBottom: 12 }}>
                <div style={{ background: T.superficie2, border: `1px solid ${T.borda}`, borderRadius: 10, padding: 14, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 8 }}>
                  <img src={form.logoBase64} alt="Logo da empresa" style={{ maxWidth: "100%", maxHeight: 90, objectFit: "contain" }} />
                </div>
                <button
                  onClick={() => set("logoBase64", "")}
                  style={{ width: "100%", padding: 10, background: T.erroFundo, color: T.erroTexto, border: `1px solid ${T.erroBorda}`, borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer" }}
                >
                  <IconeLixeira tam={14} /> Remover logomarca
                </button>
              </div>
            ) : (
              <div style={{ background: T.superficie2, border: `1px dashed ${T.borda2}`, borderRadius: 10, padding: 20, textAlign: "center", marginBottom: 12 }}>
                <div style={{ fontSize: 28, marginBottom: 4 }}>🖼️</div>
                <div style={{ fontSize: 12, color: T.texto2 }}>Nenhuma logomarca carregada</div>
              </div>
            )}

            <label style={{ ...labelS, display: "block" }}>Carregar imagem da logo</label>
            <input
              type="file"
              accept=".png,.jpg,.jpeg,.webp"
              onChange={e => {
                const file = e.target.files && e.target.files[0];
                if (!file) return;
                if (file.size > 2 * 1024 * 1024) {
                  alert("Imagem muito grande. O tamanho máximo é 2 MB. Reduza a imagem e tente novamente.");
                  e.target.value = "";
                  return;
                }
                // logo fica pequena (512 px); PNG com transparência continua PNG
                prepararFoto("logoBase64", file, { ladoMax: 512, manterPng: true });
              }}
              style={{ ...inputS, padding: 8 }}
            />
          </div>

          <Btn label={preparando ? ROTULO_PREPARANDO : "Salvar"} color={ACAO} disabled={preparando} onClick={salvar} style={{ marginTop: 16 }} />
          {salvo && <div style={{ background: T.sucessoFundo, color: GREEN, borderRadius: 8, padding: "8px 12px", fontSize: 13, marginTop: 8, textAlign: "center", fontWeight: 600 }}>✅ Salvo!</div>}
        </div>
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   PRODUTIVIDADE (m² alvenaria, m³ concreto, etc.)
════════════════════════════════════ */

export function TelaDiagnostico({ onNav, onBack }) {
  const [resultados, setResultados] = useState({});

  const marcar = (nav, status) => setResultados(r => ({ ...r, [nav]: status }));

  const TESTES = [
    { grupo: "📋 Operação Diária", itens: [
      { nav: "rdo", l: "RDO ABNT" },
      { nav: "custos", l: "Custos por Obra" },
      { nav: "dashboard", l: "Dashboard" },
      { nav: "calendario", l: "Calendário" },
      { nav: "mapa", l: "Mapa de Obras" },
      { nav: "alertas", l: "Alertas" },
    ]},
    { grupo: "👥 Recursos Humanos", itens: [
      { nav: "folha_quinzenal", l: "Folha de Pagamento" },
      { nav: "hist_folha", l: "Histórico de Folhas" },
      { nav: "adiantamentos", l: "Adiantamentos" },
      { nav: "aprovar_mov", l: "Movimentações" },
      { nav: "equipe", l: "Equipe" },
      { nav: "ficha", l: "Ficha Cadastral" },
      { nav: "contatos", l: "Contatos" },
      { nav: "exames", l: "Exames (ASO)" },
      { nav: "rh", l: "Aniv./EPI" },
      { nav: "ferias", l: "Férias" },
      { nav: "folha", l: "Folha Mensal" },
    ]},
    { grupo: "🏗️ Obras & Recursos", itens: [
      { nav: "obras", l: "Obras" },
      { nav: "cronograma", l: "Cronograma" },
      { nav: "ativos", l: "Ativos/Frota" },
      { nav: "frota", l: "Combustível & Frota Dashboard" },
      { nav: "despesas", l: "Despesas Avulsas (PIPA, frete, almoço motorista)" },
      { nav: "manutencao", l: "Manutenções" },
      { nav: "equip_gestao", l: "Equipamentos" },
      { nav: "ferramentas", l: "Ferramentas" },
      { nav: "recebimento", l: "Recebimentos" },
    ]},
    { grupo: "📈 Análise & Comunicação", itens: [
      { nav: "produtividade", l: "Produtividade" },
      { nav: "consolidado", l: "Consolidado" },
      { nav: "diario", l: "Diário Obra" },
      { nav: "mensagens", l: "Mensagens" },
    ]},
    { grupo: "⚙️ Sistema", itens: [
      { nav: "links", l: "Links Úteis" },
      { nav: "empresa", l: "Empresa" },
      { nav: "backup", l: "Backup" },
    ]},
  ];

  const todosTestes = TESTES.flatMap(g => g.itens);
  const okCount = todosTestes.filter(t => resultados[t.nav] === "ok").length;
  const erroCount = todosTestes.filter(t => resultados[t.nav] === "erro").length;
  const restantes = todosTestes.length - okCount - erroCount;

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Diagnóstico" sub="Teste cada botão" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <div style={{ background: NAVY, color: "#fff", borderRadius: 12, padding: 14, marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>🔍 Como usar:</div>
          <div style={{ fontSize: 12, opacity: 0.9, lineHeight: 1.5 }}>
            1. Toque em <b style={{ color: GOLD }}>"Abrir"</b> em cada botão<br/>
            2. Volte aqui e marque <b style={{ color: GREEN }}>✓ Funcionou</b> ou <b style={{ color: RED }}>✕ Quebrado</b><br/>
            3. No fim, me envie o relatório com os botões que falharam
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
          <div style={{ flex: 1, background: GREEN, borderRadius: 10, padding: "10px 6px", textAlign: "center", color: "#fff" }}>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{okCount}</div>
            <div style={{ fontSize: 10 }}>Funcionando</div>
          </div>
          <div style={{ flex: 1, background: RED, borderRadius: 10, padding: "10px 6px", textAlign: "center", color: "#fff" }}>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{erroCount}</div>
            <div style={{ fontSize: 10 }}>Com problema</div>
          </div>
          <div style={{ flex: 1, background: T.texto3, borderRadius: 10, padding: "10px 6px", textAlign: "center", color: "#fff" }}>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{restantes}</div>
            <div style={{ fontSize: 10 }}>Não testado</div>
          </div>
        </div>

        {TESTES.map(grupo => (
          <div key={grupo.grupo} style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: T.titulo, marginBottom: 8, textTransform: "uppercase", letterSpacing: 1 }}>{grupo.grupo}</div>
            {grupo.itens.map(t => {
              const status = resultados[t.nav];
              return (
                <div key={t.nav} style={{ background: status === "ok" ? T.sucessoFundo : status === "erro" ? T.erroFundo : T.superficie, borderRadius: 10, padding: "10px 12px", marginBottom: 6, display: "flex", alignItems: "center", boxShadow: T.sombra }}>
                  <div style={{ flex: 1, fontSize: 13, fontWeight: 600, color: T.titulo }}>{t.l}</div>
                  <button onClick={() => onNav(t.nav)} style={{ background: BLUE, color: "#fff", border: "none", borderRadius: 7, padding: "6px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer", marginRight: 6 }}>Abrir</button>
                  <button onClick={() => marcar(t.nav, "ok")} style={{ background: status === "ok" ? GREEN : T.sucessoFundo, color: status === "ok" ? "#fff" : GREEN, border: `1.5px solid ${GREEN}`, borderRadius: 7, padding: "6px 8px", fontSize: 12, fontWeight: 700, cursor: "pointer", marginRight: 4 }}>✓</button>
                  <button onClick={() => marcar(t.nav, "erro")} style={{ background: status === "erro" ? RED : T.erroFundo, color: status === "erro" ? "#fff" : RED, border: `1.5px solid ${RED}`, borderRadius: 7, padding: "6px 8px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>✕</button>
                </div>
              );
            })}
          </div>
        ))}

        {erroCount > 0 && (
          <div style={{ background: T.erroFundo, border: `1.5px solid ${RED}33`, borderRadius: 12, padding: 14, marginBottom: 12 }}>
            <div style={{ fontWeight: 800, color: RED, fontSize: 13, marginBottom: 8 }}>⚠️ Botões com problema:</div>
            {todosTestes.filter(t => resultados[t.nav] === "erro").map(t => {
              const grupo = TESTES.find(g => g.itens.some(i => i.nav === t.nav));
              return <div key={t.nav} style={{ fontSize: 12, color: T.titulo, padding: "3px 0" }}>• <b>{t.l}</b> ({grupo?.grupo})</div>;
            })}
            <button onClick={() => {
              const txt = "🔧 *KMZERO - Botões com problema*\n\n" + todosTestes.filter(t => resultados[t.nav] === "erro").map(t => "• " + t.l).join("\n");
              const url = `https://wa.me/?text=${encodeURIComponent(txt)}`;
              window.open(url, "_blank");
            }} style={{ background: "#25D366", color: "#fff", border: "none", borderRadius: 8, padding: "10px 14px", fontWeight: 700, fontSize: 12, cursor: "pointer", marginTop: 10, width: "100%" }}>
              💬 Enviar lista por WhatsApp (pra mim)
            </button>
          </div>
        )}
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   APP ROOT COM STORAGE
════════════════════════════════════ */
/* ════════════════════════════════════
   ZERAR TUDO — tela com confirmação por digitação
════════════════════════════════════ */
/* ════════════════════════════════════════════════════
   TELA DE ANEXOS DA OBRA
   Gestor anexa qualquer tipo, encarregado anexa fotos e atestados
══════════════════════════════════════════════════════ */
export const CATEGORIAS_ANEXO_GESTOR = [
  { id: "projetos", label: "Projetos", icon: "📐", cor: "#007a3a" },
  { id: "contratos", label: "Contratos", icon: "📋", cor: "#555b61" },
  { id: "art_rrt", label: "ART/RRT", icon: "📜", cor: "#ce2b37" },
  { id: "planilhas", label: "Planilhas/Orçamentos", icon: "📊", cor: "#009246" },
  { id: "licencas", label: "Licenças/Alvarás", icon: "🏛️", cor: "#9a5b00" },
  { id: "memoriais", label: "Memoriais Descritivos", icon: "📝", cor: "#555b61" },
  { id: "diario_oficial", label: "Diário Oficial", icon: "📰", cor: "#454b51" },
  { id: "outros_gestor", label: "Outros (Gestor)", icon: "📁", cor: "#6c7278" },
];

export const CATEGORIAS_ANEXO_ENCARREGADO = [
  { id: "fotos_extras", label: "Fotos Extras", icon: "📷", cor: "#007a3a" },
  { id: "atestados", label: "Atestados Médicos", icon: "🏥", cor: "#ce2b37" },
  { id: "notas_fiscais", label: "Notas Fiscais", icon: "🧾", cor: "#009246" },
  { id: "comprovantes", label: "Comprovantes", icon: "📑", cor: "#555b61" },
];


/* "Reset Total" prometia apagar "obras, trabalhadores, acessos, empresa, TUDO" e só limpava
   o localStorage DESTE aparelho: com a nuvem ativa, tudo voltava na recarga. Quem usava
   para apagar os dados achava que tinha apagado. Agora, com a nuvem:
     - o dono exclui a empresa de verdade (api/excluir-empresa), depois de baixar o backup;
     - quem não é o dono vê a opção desligada, com o motivo.
   Sem nuvem (demonstração), continua sendo a limpeza do aparelho, e o texto diz isso. */
export function TelaZerarTudo({ onBack, onZerar, onResetTotal, nuvem = false, ehDono = false, nomeEmpresa = "", onExcluirEmpresa }) {
  const [etapa, setEtapa] = useState(0); // 0=escolher modo, 1=aviso lancamentos, 2=digitar senha lancamentos, 3=aviso total, 4=digitar senha total
  const [senhaDigit, setSenhaDigit] = useState("");
  const [erro, setErro] = useState("");
  const [backupOk, setBackupOk] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const nomeConfirmacao = (nomeEmpresa || "").trim() || "EXCLUIR";

  const excluirEmpresa = async () => {
    if (normalizarConfirmacao(senhaDigit) !== normalizarConfirmacao(nomeConfirmacao)) {
      setErro(`❌ Digite exatamente: ${nomeConfirmacao}`);
      return;
    }
    if (!onExcluirEmpresa) return;
    setExcluindo(true);
    const r = await onExcluirEmpresa(senhaDigit);
    if (!r?.ok) { setErro("❌ " + (r?.erro || "Não foi possível excluir a empresa.")); setExcluindo(false); }
  };

  // Com a nuvem, apaga para a equipe inteira: confirma com o NOME da empresa (quem administra mais
  // de uma vê em qual está) e só o dono pode, porque a cópia de segurança de antes é dele.
  const palavraLancamentos = nuvem ? ((nomeEmpresa || "").trim() || "ZERAR") : "ZERAR";
  const podeLancamentos = !nuvem || ehDono;
  const [apagando, setApagando] = useState(false);
  const confirmarLancamentos = async () => {
    if (apagando || !podeLancamentos) return;
    if (normalizarConfirmacao(senhaDigit) !== normalizarConfirmacao(palavraLancamentos)) {
      setErro(`❌ Digite exatamente: ${palavraLancamentos}`);
      return;
    }
    setErro("");
    setApagando(true); // com a nuvem, espera ela confirmar: só então a tela diz que apagou
    const r = await onZerar();
    setApagando(false);
    if (r && !r.ok) setErro("❌ " + (r.erro || "Não foi possível apagar os lançamentos."));
  };

  const confirmarTotal = () => {
    if (senhaDigit.trim().toUpperCase() === "RESETAR TUDO") {
      onResetTotal();
    } else {
      setErro("❌ Digite RESETAR TUDO para confirmar");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Limpar Dados" sub="Escolher o que apagar" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 18 }}>

        {/* ETAPA 0: ESCOLHA */}
        {etapa === 0 && (
          <>
            <div style={{ fontSize: 13, color: T.texto2, marginBottom: 14, lineHeight: 1.5 }}>
              Escolha o que deseja fazer:
            </div>

            {/* Opção 1: Lançamentos */}
            <button onClick={() => podeLancamentos && setEtapa(1)} disabled={!podeLancamentos} style={{ width: "100%", textAlign: "left", padding: 16, background: T.superficie, border: `2px solid ${ORANGE}`, borderRadius: 14, cursor: podeLancamentos ? "pointer" : "not-allowed", opacity: podeLancamentos ? 1 : 0.6, marginBottom: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
                <div style={{ fontSize: 28 }}>🧹</div>
                <div style={{ fontWeight: 800, color: T.avisoTexto, fontSize: 14 }}>Apagar Lançamentos</div>
              </div>
              <div style={{ fontSize: 11, color: T.avisoTexto, lineHeight: 1.5, marginBottom: 6 }}>
                Apaga só os dados de movimento (RDOs, pedidos, presenças, despesas, etc). Fotos já enviadas se apagam na Galeria; mensagens continuam.<br/>
                <b>Com a nuvem ativa, apaga também na nuvem e nos celulares de toda a equipe.</b>
              </div>
              <div style={{ fontSize: 11, color: podeLancamentos ? T.sucessoTexto : T.avisoTexto, lineHeight: 1.5 }}>
                {podeLancamentos ? "✅ Mantém obras, trabalhadores, acessos, empresa, fornecedores" : "🔒 Só o dono da empresa pode apagar os lançamentos."}
              </div>
            </button>

            {/* Opção 2: com nuvem, excluir a empresa (só o dono); sem nuvem, limpar este aparelho */}
            {nuvem ? (
              <button onClick={() => ehDono && setEtapa(3)} disabled={!ehDono} style={{ width: "100%", textAlign: "left", padding: 16, background: T.superficie, border: `2px solid ${RED}`, borderRadius: 14, cursor: ehDono ? "pointer" : "not-allowed", opacity: ehDono ? 1 : 0.6, marginBottom: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
                  <div style={{ fontSize: 28 }}>🗑️</div>
                  <div style={{ fontWeight: 800, color: T.erroTexto, fontSize: 14 }}>Excluir empresa</div>
                </div>
                <div style={{ fontSize: 11, color: T.erroTexto, lineHeight: 1.5, marginBottom: 6 }}>
                  <b>Apaga a empresa na nuvem e em todos os aparelhos</b>, para sempre: obras, equipe, lançamentos, fotos, backups do servidor e os acessos de todas as pessoas.
                </div>
                <div style={{ fontSize: 11, color: T.erroTexto, lineHeight: 1.5 }}>
                  {ehDono ? "⚠️ Não tem volta. Antes, baixe o backup." : "🔒 Só o dono da empresa pode excluí-la."}
                </div>
              </button>
            ) : (
              <button onClick={() => setEtapa(3)} style={{ width: "100%", textAlign: "left", padding: 16, background: T.superficie, border: `2px solid ${RED}`, borderRadius: 14, cursor: "pointer", marginBottom: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
                  <div style={{ fontSize: 28 }}>💣</div>
                  <div style={{ fontWeight: 800, color: T.erroTexto, fontSize: 14 }}>Reset Total deste aparelho</div>
                </div>
                <div style={{ fontSize: 11, color: T.erroTexto, lineHeight: 1.5, marginBottom: 6 }}>
                  <b>Apaga tudo o que está neste aparelho</b> e deixa o app como se fosse a primeira instalação.
                </div>
                <div style={{ fontSize: 11, color: T.erroTexto, lineHeight: 1.5 }}>
                  ⚠️ Apaga: obras, trabalhadores, acessos, empresa, lançamentos, TUDO.
                </div>
              </button>
            )}

            <Btn label="Cancelar" color={T.superficie2} text={T.titulo} onClick={onBack} style={{ marginTop: 6, boxShadow: "none" }} />
          </>
        )}

        {/* ETAPA 1: AVISO LANCAMENTOS */}
        {etapa === 1 && (
          <>
            <div style={{ background: T.avisoFundo, border: `2px solid ${ORANGE}`, borderRadius: 14, padding: 16, marginBottom: 16 }}>
              <div style={{ fontSize: 22, marginBottom: 6 }}>🧹</div>
              <div style={{ fontSize: 15, fontWeight: 800, color: T.avisoTexto, marginBottom: 6 }}>Apagar Lançamentos</div>
              <div style={{ fontSize: 13, color: T.avisoTexto, lineHeight: 1.5 }}>
                Será apagado:
                <ul style={{ margin: "8px 0 0 20px", padding: 0, lineHeight: 1.7 }}>
                  <li>RDOs emitidos</li>
                  <li>Pedidos de material</li>
                  <li>Despesas avulsas</li>
                  <li>Histórico de presenças</li>
                  <li>Movimentações</li>
                  <li>Adiantamentos</li>
                  <li>Anotações do diário</li>
                  <li>Abastecimentos</li>
                  <li>Produtividade</li>
                  <li>Folhas de pagamento salvas</li>
                  <li>Recebimentos de material</li>
                  <li>Manutenções</li>
                  <li>Transferências de equipamento</li>
                </ul>
                {nuvem && <p style={{ margin: "10px 0 0" }}><b>Some do celular de toda a equipe.</b> Antes de apagar, o app guarda uma cópia de tudo na nuvem e confere. Se a cópia falhar, nada é apagado.</p>}
              </div>
            </div>

            <div style={{ background: T.sucessoFundo, border: `1px solid ${GREEN}`, borderRadius: 12, padding: 14, marginBottom: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: T.sucessoTexto, marginBottom: 6 }}>✅ NÃO será apagado:</div>
              <ul style={{ margin: "0 0 0 20px", padding: 0, fontSize: 12, color: T.sucessoTexto, lineHeight: 1.6 }}>
                <li>Obras cadastradas</li>
                <li>Cadastro dos trabalhadores</li>
                <li>Usuários e acessos (logins)</li>
                <li>Dados da empresa</li>
                <li>Fornecedores</li>
                <li>Equipamentos e ativos</li>
              </ul>
            </div>

            <Btn label="Prosseguir com a limpeza" color="#9a5b00" onClick={() => setEtapa(2)} />

            <Btn label="Voltar" color={T.superficie2} text={T.titulo} onClick={() => setEtapa(0)} style={{ marginTop: 10, boxShadow: "none" }} />
          </>
        )}

        {/* ETAPA 2: SENHA LANCAMENTOS */}
        {etapa === 2 && (
          <>
            <div style={{ background: T.avisoFundo, border: `2px solid ${ORANGE}`, borderRadius: 14, padding: 18, marginBottom: 16 }}>
              <div style={{ fontSize: 32, marginBottom: 8, textAlign: "center" }}>🔐</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: T.avisoTexto, marginBottom: 8, textAlign: "center" }}>Confirmação</div>
              <div style={{ fontSize: 13, color: T.avisoTexto, lineHeight: 1.5, marginBottom: 12, textAlign: "center" }}>
                {palavraLancamentos === "ZERAR" ? "Digite a palavra" : "Para apagar, digite o nome da empresa"}<br/>
                <b style={{ fontSize: 18, color: ORANGE, fontFamily: palavraLancamentos === "ZERAR" ? "monospace" : undefined, letterSpacing: palavraLancamentos === "ZERAR" ? 2 : undefined }}>{palavraLancamentos}</b>
              </div>

              <input
                type="text"
                value={senhaDigit}
                onChange={e => { setSenhaDigit(e.target.value); setErro(""); }}
                placeholder={`Digite ${palavraLancamentos}`}
                autoFocus
                autoComplete="off"
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "14px 16px",
                  borderRadius: 10,
                  border: erro ? `2px solid ${RED}` : `2px solid ${T.avisoBorda}`,
                  fontSize: 18,
                  fontWeight: 700,
                  textAlign: "center",
                  letterSpacing: 2,
                  marginBottom: 8,
                  background: T.superficie,
                  color: ORANGE,
                  textTransform: "uppercase",
                }}
              />

              {erro && (
                <div style={{ background: T.erroFundo, color: T.erroTexto, borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 600 }}>
                  {erro}
                </div>
              )}
            </div>

            <button onClick={confirmarLancamentos} disabled={!senhaDigit.trim() || apagando} style={{
              width: "100%", padding: 14, background: senhaDigit.trim() ? "#9a5b00" : "#efd9a8",
              color: "#fff", border: "none", borderRadius: 12, fontWeight: 800, fontSize: 14,
              cursor: senhaDigit.trim() ? "pointer" : "not-allowed",
            }}>
              {apagando ? (nuvem ? "Guardando a cópia e apagando… não feche o app" : "Apagando…") : "✓ CONFIRMAR E ZERAR LANÇAMENTOS"}
            </button>

            <Btn label="Voltar" color={T.superficie2} text={T.titulo} onClick={() => { setEtapa(1); setSenhaDigit(""); setErro(""); }} style={{ marginTop: 10, boxShadow: "none" }} />
          </>
        )}

        {/* ETAPA 3 (nuvem): AVISO DA EXCLUSÃO DA EMPRESA */}
        {etapa === 3 && nuvem && (
          <>
            <div style={{ background: T.erroFundo, border: `3px solid ${RED}`, borderRadius: 14, padding: 18, marginBottom: 16 }}>
              <div style={{ fontSize: 36, marginBottom: 8, textAlign: "center" }}>🗑️</div>
              <div style={{ fontSize: 17, fontWeight: 800, color: T.erroTexto, marginBottom: 10, textAlign: "center" }}>EXCLUIR EMPRESA</div>
              <div style={{ fontSize: 13, color: T.erroTexto, lineHeight: 1.6 }}>
                <p style={{ margin: "0 0 10px 0" }}>Sai da nuvem e de todos os aparelhos, <b>sem volta</b>:</p>
                <ul style={{ margin: "0 0 10px 20px", padding: 0, lineHeight: 1.7 }}>
                  <li>Obras, equipe, folha, presenças, RDOs, pedidos, financeiro</li>
                  <li>Todas as fotos e os backups guardados no servidor</li>
                  <li>Os acessos e convites de todas as pessoas — ninguém entra mais nesta empresa</li>
                </ul>
                <p style={{ margin: 0 }}>Registros trabalhistas e fiscais têm prazo legal de guarda, e essa guarda é da empresa. <b>Baixe o backup antes</b> (Sistema → Exportar dados) e guarde o arquivo. Ele não leva os anexos das obras nem as fotos da galeria que não carregaram neste aparelho: baixe essas à parte.</p>
              </div>
            </div>

            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: 12, borderRadius: 12, background: T.superficie, border: `1px solid ${T.borda2}`, marginBottom: 14, cursor: "pointer", fontSize: 13, color: T.titulo, lineHeight: 1.45 }}>
              <input type="checkbox" checked={backupOk} onChange={e => setBackupOk(e.target.checked)} style={{ width: 18, height: 18, margin: "1px 0 0", flex: "none", accentColor: RED }} />
              <span>Baixei o backup e guardei o arquivo em lugar seguro.</span>
            </label>

            <Btn label="Prosseguir com a exclusão" color={backupOk ? RED : T.superficie2} text={backupOk ? undefined : T.texto3} onClick={() => backupOk && setEtapa(4)} />

            <Btn label="Voltar" color={T.superficie2} text={T.titulo} onClick={() => { setEtapa(0); setBackupOk(false); }} style={{ marginTop: 10, boxShadow: "none" }} />
          </>
        )}

        {/* ETAPA 4 (nuvem): DIGITAR O NOME DA EMPRESA */}
        {etapa === 4 && nuvem && (
          <>
            <div style={{ background: T.erroFundo, border: `3px solid ${RED}`, borderRadius: 14, padding: 18, marginBottom: 16 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: T.erroTexto, marginBottom: 8, textAlign: "center" }}>Confirmação final</div>
              <div style={{ fontSize: 13, color: T.erroTexto, lineHeight: 1.5, marginBottom: 12, textAlign: "center" }}>
                Para excluir, digite o nome da empresa<br/>
                <b style={{ fontSize: 16, color: RED }}>{nomeConfirmacao}</b>
              </div>
              <input type="text" value={senhaDigit} onChange={e => { setSenhaDigit(e.target.value); setErro(""); }}
                placeholder={nomeConfirmacao} autoFocus autoComplete="off" disabled={excluindo}
                style={{ width: "100%", boxSizing: "border-box", padding: "14px 16px", borderRadius: 10, border: erro ? `2px solid ${RED}` : `2px solid ${T.erroBorda}`, fontSize: 15, fontWeight: 700, textAlign: "center", marginBottom: 8, background: T.superficie, color: RED }} />
              {erro && (
                <div style={{ background: T.erroFundo, color: T.erroTexto, borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 600 }}>{erro}</div>
              )}
            </div>

            <button onClick={excluirEmpresa} disabled={!senhaDigit.trim() || excluindo} style={{
              width: "100%", padding: 14, background: senhaDigit.trim() && !excluindo ? "#ce2b37" : "#f3c4c8",
              color: "#fff", border: "none", borderRadius: 12, fontWeight: 800, fontSize: 14,
              cursor: senhaDigit.trim() && !excluindo ? "pointer" : "not-allowed",
            }}>
              {excluindo ? "Excluindo… não feche o app" : "🗑️ EXCLUIR EMPRESA DEFINITIVAMENTE"}
            </button>

            {!excluindo && <Btn label="Voltar" color={T.superficie2} text={T.titulo} onClick={() => { setEtapa(3); setSenhaDigit(""); setErro(""); }} style={{ marginTop: 10, boxShadow: "none" }} />}
          </>
        )}

        {/* ETAPA 3: AVISO RESET TOTAL (sem nuvem: só este aparelho) */}
        {etapa === 3 && !nuvem && (
          <>
            <div style={{ background: T.erroFundo, border: `3px solid ${RED}`, borderRadius: 14, padding: 18, marginBottom: 16 }}>
              <div style={{ fontSize: 36, marginBottom: 8, textAlign: "center" }}>💣</div>
              <div style={{ fontSize: 17, fontWeight: 800, color: T.erroTexto, marginBottom: 10, textAlign: "center" }}>RESET TOTAL</div>
              <div style={{ fontSize: 13, color: T.erroTexto, lineHeight: 1.6 }}>
                <p style={{ margin: "0 0 10px 0" }}><b>⚠️ Atenção MÁXIMA!</b></p>
                <p style={{ margin: "0 0 10px 0" }}>
                  Esta ação vai apagar <b>TUDO</b>:
                </p>
                <ul style={{ margin: "0 0 0 20px", padding: 0, lineHeight: 1.7 }}>
                  <li>🏗️ Todas as obras</li>
                  <li>👥 Todos os trabalhadores</li>
                  <li>🔑 Todos os acessos (exceto o seu)</li>
                  <li>🏢 Dados da empresa</li>
                  <li>🏪 Fornecedores</li>
                  <li>⚙️ Equipamentos e ativos</li>
                  <li>📄 Todos os RDOs</li>
                  <li>📦 Todos os pedidos</li>
                  <li>📷 Todas as fotos</li>
                  <li>💸 Tudo de financeiro</li>
                  <li>📊 Histórico, presença, diário, mensagens</li>
                  <li>🎯 Cronogramas</li>
                  <li>📈 Produtividade</li>
                  <li>... e <b>todo o resto</b></li>
                </ul>
                <p style={{ margin: "12px 0 0 0", fontWeight: 700 }}>
                  O app vai voltar ao estado inicial, como se fosse a primeira instalação.
                </p>
              </div>
            </div>

            <Btn label="Prosseguir com reset total" color={RED} onClick={() => setEtapa(4)} />

            <Btn label="Voltar" color={T.superficie2} text={T.titulo} onClick={() => setEtapa(0)} style={{ marginTop: 10, boxShadow: "none" }} />
          </>
        )}

        {/* ETAPA 4: SENHA RESET TOTAL (sem nuvem) */}
        {etapa === 4 && !nuvem && (
          <>
            <div style={{ background: T.erroFundo, border: `3px solid ${RED}`, borderRadius: 14, padding: 18, marginBottom: 16 }}>
              <div style={{ fontSize: 36, marginBottom: 8, textAlign: "center" }}>🔐💣</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: T.erroTexto, marginBottom: 8, textAlign: "center" }}>Confirmação Final</div>
              <div style={{ fontSize: 13, color: T.erroTexto, lineHeight: 1.5, marginBottom: 12, textAlign: "center" }}>
                Para confirmar o reset total, digite a frase<br/>
                <b style={{ fontSize: 18, color: RED, fontFamily: "monospace", letterSpacing: 1 }}>RESETAR TUDO</b>
              </div>

              <input
                type="text"
                value={senhaDigit}
                onChange={e => { setSenhaDigit(e.target.value); setErro(""); }}
                placeholder="Digite RESETAR TUDO"
                autoFocus
                autoComplete="off"
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "14px 16px",
                  borderRadius: 10,
                  border: erro ? `2px solid ${RED}` : `2px solid ${T.erroBorda}`,
                  fontSize: 16,
                  fontWeight: 700,
                  textAlign: "center",
                  letterSpacing: 1,
                  marginBottom: 8,
                  background: T.superficie,
                  color: RED,
                  textTransform: "uppercase",
                }}
              />

              {erro && (
                <div style={{ background: T.erroFundo, color: T.erroTexto, borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 600 }}>
                  {erro}
                </div>
              )}
            </div>

            <button onClick={confirmarTotal} disabled={!senhaDigit.trim()} style={{
              width: "100%", padding: 14, background: senhaDigit.trim() ? "#ce2b37" : "#f3c4c8",
              color: "#fff", border: "none", borderRadius: 12, fontWeight: 800, fontSize: 14,
              cursor: senhaDigit.trim() ? "pointer" : "not-allowed",
              boxShadow: senhaDigit.trim() ? "0 4px 12px rgba(220,38,38,0.5)" : "none",
            }}>
              💣 CONFIRMAR RESET TOTAL
            </button>

            <Btn label="Voltar" color={T.superficie2} text={T.titulo} onClick={() => { setEtapa(3); setSenhaDigit(""); setErro(""); }} style={{ marginTop: 10, boxShadow: "none" }} />
          </>
        )}

      </div>
      <KMFooter />
    </div>
  );
}

