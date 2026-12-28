import { carimbarFoto } from "./suprimentos.jsx";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, PieChart, Pie, Cell, Legend } from "recharts";
import { NAVY, NAVY2, GOLD, GREEN, RED, ORANGE, BLUE, LIGHT, labelS, inputS, dateS, selS, bigBtn, css, T, ACAO, N, DISPLAY_FONT } from "../theme.js";
import { hojeStr, fmtData, ultimosDias, dataPascoa, feriadosDoAno, feriadoEm, dataLocalIso, precoAlim, somaAlim, faltaPrecoAlim, veioTrabalhar, proximaSituacaoEquip } from "../utils.js";
import { cloudRefs, enviarFotoNuvem, observarFotosNuvem, semUndefined, enviarDocNuvem, removerDocNuvem, observarColecaoNuvem, store, versaoRdo, getEmpresaId, emModoDemo } from "../lib/store.js";
import { FILE_DB_VERSION, FILE_STORE_NAME, openFileDB, fileStore, lerArquivoComoBase64, formatarTamanhoBytes, iconePorTipoArquivo } from "../lib/fileStore.js";
import { carregarScript, carregarPDFLibs, KM_PDF_PAGE_CSS, KM_PDF_CSS, gerarHeaderHTML, gerarFooterHTML, gerarAssinaturasHTML, fmtQtd, abrirOuBaixarHTML } from "../lib/pdf.js";
import { DEFAULT_FORNECEDORES, DEFAULT_OBRAS, DEFAULT_TRABALHADORES, gerarDadosMes30Dias, DEFAULT_EQUIPS, CARGOS, detectarUnidade, CATALOGO_KM_FULL, CAT_KM_BUSCA, CAT_KM_CATEGORIAS, CAT_KM_SUBCATEGORIAS, MATERIAIS_BANCO_DETALHADO, MATERIAIS_BANCO, MATERIAIS, CATALOGO_FROTA, CATALOGO_FROTA_NOMES, CATALOGO_EQUIPAMENTOS, CATALOGO_EQUIPAMENTOS_NOMES, MATERIAL_INFO, EQUIP_COLOR, STATUS_COLOR, EMPRESA_TEMPLATE, DEFAULT_FUNC_ESCRITORIO, DEFAULT_ATIVOS, VALOR_HORA_CARGO } from "../data/catalogos.js";
import { Badge, Btn, EmptyState, KMHeader, KMFooter, FotoViewer, Modal, confirmar, Assinatura, Tabela, useEscritorio, IconeLixeira } from "../components/ui.jsx";
import { normId, mesmoId } from "../lib/ids.js";
import { jornadaDoDia, adicionalHE, heNaFolha, horasExtrasDoDia, horasExtrasDoPeriodo, valorHEDoPeriodo, brutoSalarioFixo, numeroBR, valesDaFolha, descontarVales, admissaoIso, periodoDaPessoa, contasArquivadas, idDoCiclo } from "../lib/folha.js";
import { statusNaFolha, ehFimDeSemana } from "../lib/custos.js";
import { obraDeCasa } from "../lib/transferencias.js";
import { dataBr } from "../lib/datas.js";
import { proximoNumeroRDO, rdosDoDiaObra } from "./rdo.jsx";
import { ultimoNumeroFotoObra } from "../lib/fotosNuvemLeitura.js";
import { DiarioAssistido } from "../components/DiarioAssistido.jsx";
import { BotaoDitado, RELATO_MINIMO, relatoObrigatorio, relatoSuficiente, montarObservacoesRelato, mesclarObservacoesRelato } from "../components/BotaoDitado.jsx";

export function FluxoEncarregado({ obra, trabalhadores, equips, ativos, abastecimentos, pedidos, diario, usuario, empresa, historico, rdosEmitidos, fotosObras = [], onBack, onSavePresencas, onAutoEmitirRDO, onSalvarFotoObra, onSalvarStatusEquips }) {
  const [etapa, setEtapa] = useState(0);
  // O que já está lançado HOJE (ponto e RDO do dia) é o ponto de partida; o que a pessoa toca aqui fica por cima.
  // Antes todos voltavam para "Presente" ao reabrir o dia, e confirmar apagava faltas, meias e atestados.
  // As escolhas ficam separadas porque o ponto da nuvem pode chegar depois de a tela abrir.
  const pontoDoDia = historico?.[hojeStr()] || {};
  const rdoDoDia = rdosDoDiaObra(rdosEmitidos, obra.id, hojeStr())[0] || null;
  const [escolhasPonto, setEscolhasPonto] = useState({});
  // Quem saiu da obra (ou do cadastro) depois do CONFIRMAR PRESENÇA e segue com o ponto de hoje aqui continua no RDO, com as horas.
  // Transferido por Movimentações leva o ponto junto: some do ponto desta obra e fica só no RDO de lá.
  const sairam = Object.keys(escolhasPonto).filter(id => pontoDoDia[id] && !trabalhadores.some(t => mesmoId(t.id, id))).map(id => ({ id }));
  const equipeDoDia = [...trabalhadores, ...sairam];
  const porTrabalhador = valorDe => Object.fromEntries(equipeDoDia.map(t => [t.id, valorDe(t.id)]));
  // De quem saiu vale o ponto que está na nuvem (o escritório pode ter corrigido); de quem está na lista, a escolha feita aqui
  const presencas = porTrabalhador(id => (!sairam.some(t => t.id === id) && escolhasPonto[id]) || pontoDoDia[id] || "Presente");
  // horas trabalhadas: { trabId: 9 }  (padrão 9h: 7-11h + 12-17h, sex 8h, ou o que a empresa configurou)
  const [escolhasHoras, setEscolhasHoras] = useState({});
  const horasTrabalhadas = porTrabalhador(id => escolhasHoras[id] ?? rdoDoDia?.horasTrabalhadas?.[id] ?? jornadaDoDia(empresa, hojeStr()));
  const [editandoHoras, setEditandoHoras] = useState(null); // trabId em edição

  // Preço configurado em Sistema → Empresa; sem preço mostra "—" (nunca inventa valor)
  const precoTxt = (k) => { const p = precoAlim(empresa, k); return p === null ? "—" : "R$ " + p.toFixed(2); };
  // ALIMENTAÇÃO: por padrão, todo presente recebe café manhã + café tarde
  const [escolhasAlim, setEscolhasAlim] = useState({});
  const alimentacao = porTrabalhador(id => escolhasAlim[id] || rdoDoDia?.alimentacao?.[id] || { cafeManha: true, cafeTarde: true, marmita: false, lanche: false });

  const [fotos, setFotos] = useState([]);
  // Situação tocada aqui fica por cima do cadastro e é gravada ao finalizar o dia (antes se perdia ao sair da tela)
  const [escolhasEquip, setEscolhasEquip] = useState({});
  const equipsLocal = equips.filter(e => mesmoId(e.obraId, obra.id)).map(e => escolhasEquip[e.id] ? { ...e, status: escolhasEquip[e.id] } : e);
  const [confirmando, setConfirmando] = useState(false);
  const [finalizando, setFinalizando] = useState(false); // carimbando fotos e emitindo o RDO
  const finalizandoRef = useRef(false); // trava imediata: o segundo toque chega antes de a tela redesenhar
  const [numeroRdoGerado, setNumeroRdoGerado] = useState(null); // Nº realmente gerado ao finalizar o dia (numeração por obra)
  const [rdoAtualizado, setRdoAtualizado] = useState(false); // true: a obra já tinha RDO hoje e o fechamento atualizou esse RDO
  const [localizacao, setLocalizacao] = useState(null);
  const [pegandoLoc, setPegandoLoc] = useState(false);

  // 🗣️ RELATO DO DIA (falado ou escrito). Obrigatório em dia com alguém presente.
  // Rascunho fica no aparelho (chave "_" = fora do filtro de cache; apagada no "Sair e limpar") até finalizar o dia.
  const [relato, setRelato] = useState("");
  const [gravandoRelato, setGravandoRelato] = useState(false);
  const [ocupadoIARelato, setOcupadoIARelato] = useState(false);
  const [relatoRevisadoIA, setRelatoRevisadoIA] = useState(false);
  const rascunhoRelatoPronto = useRef(false);
  const empresaIdRelato = usuario?.empresaId || getEmpresaId();
  const demoRelato = emModoDemo();
  useEffect(() => {
    let vivo = true;
    rascunhoRelatoPronto.current = false;
    store.get("_rascunhoRelato").then(r => {
      if (!vivo) return;
      if (r && typeof r.texto === "string" && r.texto.trim() && mesmoId(r.obraId, obra.id) && r.dataIso === hojeStr()) {
        setRelato(atual => atual || r.texto);
      } else {
        // Sem rascunho e o dia desta obra já foi fechado: traz o relato salvo no RDO para corrigir/completar
        const relatoSalvo = String(rdosDoDiaObra(rdosEmitidos, obra.id, hojeStr())[0]?.relatoDia || "");
        if (relatoSalvo.trim()) setRelato(atual => atual || relatoSalvo);
      }
      rascunhoRelatoPronto.current = true;
    }).catch(() => { if (vivo) rascunhoRelatoPronto.current = true; });
    return () => { vivo = false; };
  }, [obra.id]);
  useEffect(() => {
    if (!rascunhoRelatoPronto.current) return;
    store.set("_rascunhoRelato", relato.trim() ? { obraId: normId(obra.id), dataIso: hojeStr(), texto: relato } : null);
  }, [relato, obra.id]);

  // Horímetro das máquinas (início/fim)
  const ativosObra = (ativos || []).filter(a => mesmoId(a.obraId, obra.id));
  const [horimetros, setHorimetros] = useState(() => {
    const m = {};
    ativosObra.forEach(a => { m[a.id] = { inicio: a.horimetro || "", fim: "" }; });
    return m;
  });

  const ICONS = ["🏗️", "🧱", "🔨", "⚙️", "💡"];
  // A jornada da empresa (8,8h, por exemplo) e a hora já lançada entram na lista: fora dela o seletor mostrava 2h e gravava outra coisa
  const horasDoSeletor = lancada => [...new Set([2, 3, 4, 4.5, 5, 6, 7, 8, 8.5, 9, 9.5, 10, 10.5, 11, 12, jornadaDoDia(empresa, hojeStr()), Number(lancada) || 0])].filter(Boolean).sort((a, b) => a - b);
  // Quem entrou na obra depois do CONFIRMAR PRESENÇA e ainda não tem ponto não conta: em dia de falta geral pedia um relato e travava o FINALIZAR DIA
  const presentes = Object.entries(presencas).filter(([id, v]) => (escolhasPonto[id] || pontoDoDia[id]) && veioTrabalhar(v)).length;
  const faltas = Object.values(presencas).filter(v => v === "Falta").length;

  const pegarLocalizacao = () => {
    setPegandoLoc(true);
    if (!navigator.geolocation) {
      setLocalizacao({ erro: "Seu navegador não suporta GPS." });
      setPegandoLoc(false);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => {
        setLocalizacao({
          lat: pos.coords.latitude.toFixed(6),
          lng: pos.coords.longitude.toFixed(6),
          ts: new Date().toLocaleTimeString("pt-BR"),
          precisao: Math.round(pos.coords.accuracy),
        });
        setPegandoLoc(false);
      },
      err => {
        let msg = "Erro ao obter localização";
        if (err.code === 1) msg = "🚫 Permissão negada. Toque no cadeado/info do navegador e libere localização.";
        else if (err.code === 2) msg = "📡 GPS indisponível. Verifique se está ligado.";
        else if (err.code === 3) msg = "⏱️ Tempo esgotado. Tente novamente em local aberto.";
        setLocalizacao({ erro: msg });
        setPegandoLoc(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  if (etapa === 0) return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Presença" sub={`${obra.nome} — ${obra.local}`} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 12 }}>
        <div style={{ background: T.superficie, borderRadius: 12, padding: "10px 14px", marginBottom: 10, boxShadow: T.sombra }}>
          <div style={{ fontSize: 13, color: T.titulo, fontWeight: 700 }}>📅 {new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })}</div>
        </div>
        <div style={{ background: T.superficie, borderRadius: 12, padding: "10px 14px", marginBottom: 10, boxShadow: T.sombra }}>
          {!localizacao && (
            <button onClick={pegarLocalizacao} disabled={pegandoLoc} style={{ width: "100%", padding: "8px", borderRadius: 8, border: `1.5px dashed ${T.infoBorda}`, background: T.infoFundo, color: T.infoTexto, fontWeight: 700, cursor: "pointer", fontSize: 13 }}>
              {pegandoLoc ? "Obtendo localização..." : "Conferir minha localização"}
            </button>
          )}
          {localizacao && !localizacao.erro && (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 18 }}></span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12, color: GREEN, fontWeight: 700 }}>Você está aqui, às {localizacao.ts}</div>
                <div style={{ fontSize: 10, color: T.texto2 }}>Só para conferência: a localização não é gravada.</div>
                <div style={{ fontSize: 10, color: T.texto2 }}>Lat: {localizacao.lat}, Lng: {localizacao.lng} • Precisão: ±{localizacao.precisao}m</div>
                <a href={`https://maps.google.com/?q=${localizacao.lat},${localizacao.lng}`} target="_blank" rel="noreferrer" style={{ fontSize: 11, color: T.acento, fontWeight: 600 }}>🗺️ Ver no Google Maps</a>
              </div>
            </div>
          )}
          {localizacao?.erro && (
            <div>
              <div style={{ fontSize: 12, color: RED, fontWeight: 600, marginBottom: 6 }}>{localizacao.erro}</div>
              <button onClick={() => { setLocalizacao(null); pegarLocalizacao(); }} style={{ background: BLUE, color: "#fff", border: "none", borderRadius: 6, padding: "6px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>🔄 Tentar novamente</button>
            </div>
          )}
        </div>
        {[...trabalhadores].sort((a, b) => (a.nome || "").localeCompare(b.nome || "")).map(t => {
          const extraDoDia = horasExtrasDoDia(horasTrabalhadas[t.id], empresa, hojeStr());
          const eHE = extraDoDia > 0;
          return (
            <div key={t.id} style={{ background: T.superficie, borderRadius: 12, padding: "10px 12px", marginBottom: 8, boxShadow: T.sombra }}>
              <div style={{ display: "flex", alignItems: "center" }}>
                <div style={{ width: 34, height: 34, borderRadius: 17, background: NAVY, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, marginRight: 10, flexShrink: 0 }}>👷</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: T.titulo }}>{t.nome}</div>
                  <div style={{ fontSize: 11, color: T.texto2 }}>{t.cargo}</div>
                </div>
                <div style={{ display: "flex", gap: 5 }}>
                  {["Presente", "Meia", "Falta", "Atestado"].map(s => (
                    <button key={s} onClick={() => setEscolhasPonto(p => ({ ...p, [t.id]: s }))} style={{ padding: "5px 7px", borderRadius: 8, border: "none", cursor: "pointer", fontSize: 10, fontWeight: 700, background: presencas[t.id] === s ? STATUS_COLOR[s] : T.superficie2, color: presencas[t.id] === s ? "#fff" : T.texto3 }}>{s}</button>
                  ))}
                </div>
              </div>
              {presencas[t.id] === "Presente" && (
                <div style={{ marginTop: 6, paddingTop: 6, borderTop: `1px dashed ${T.borda}`, display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 11, color: T.texto2, flex: 1 }}>⏱️ Horas trabalhadas:</span>
                  <select
                    value={horasTrabalhadas[t.id] ?? jornadaDoDia(empresa, hojeStr())}
                    onChange={e => setEscolhasHoras(h => ({ ...h, [t.id]: parseFloat(e.target.value) }))}
                    style={{ padding: "4px 6px", borderRadius: 6, border: `1px solid ${T.borda}`, fontSize: 12, fontWeight: 700, /* select nativo: fundo/texto de input seguem o tema; HE fica vermelho sobre erroFundo */ color: eHE ? RED : T.inputTexto, background: eHE ? T.erroFundo : T.inputFundo }}
                  >
                    {horasDoSeletor(horasTrabalhadas[t.id]).map(h => <option key={h} value={h}>{h}h{horasExtrasDoDia(h, empresa, hojeStr()) > 0 ? " (HE!)" : ""}</option>)}
                  </select>
                  {eHE && (
                    <span style={{ background: RED, color: "#fff", padding: "2px 6px", borderRadius: 5, fontSize: 9, fontWeight: 700 }}>+{extraDoDia.toFixed(1)}h ext ({adicionalHE(empresa)}%)</span>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {trabalhadores.length === 0 && (
          <EmptyState
            icon="👷"
            titulo="Nenhum trabalhador nesta obra"
            subtitulo="Cadastre trabalhadores em Recursos Humanos → Equipe e vincule-os a esta obra."
            cor={NAVY}
          />
        )}

        {/* ALIMENTAÇÃO — só o escritório vê e ajusta; no campo vale o padrão (café da manhã e da tarde
            para cada presente), que segue para o RDO e os custos do mesmo jeito */}
        {usuario?.perfil === "gestor" && trabalhadores.filter(t => presencas[t.id] === "Presente").length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: T.titulo, letterSpacing: 0.5, marginBottom: 6 }}>☕ ALIMENTAÇÃO DO DIA</div>
            <div style={{ background: T.avisoFundo, borderRadius: 8, padding: "8px 12px", fontSize: 11, color: T.avisoTexto, marginBottom: 10 }}>
              💡 Por padrão, todos os presentes recebem café da manhã ({precoTxt("cafeManha")}) e da tarde ({precoTxt("cafeTarde")}). Marque exceções e adicione marmita/lanche se for o caso.
            </div>
            {faltaPrecoAlim(empresa) && (
              <div style={{ background: T.erroFundo, border: `1px solid ${T.erroBorda}`, borderRadius: 8, padding: "8px 12px", fontSize: 11, color: T.erroTexto, fontWeight: 700, marginBottom: 10 }}>
                ⚠️ Configure os preços em Sistema → Empresa
              </div>
            )}
            {trabalhadores.filter(t => presencas[t.id] === "Presente").map(t => {
              const a = alimentacao[t.id] || {};
              const totalDia = somaAlim(empresa, a);
              const toggle = (campo) => setEscolhasAlim(al => { const atual = al[t.id] || a; return { ...al, [t.id]: { ...atual, [campo]: !atual[campo] } }; });
              return (
                <div key={t.id} style={{ background: T.superficie, borderRadius: 10, padding: "8px 12px", marginBottom: 6, boxShadow: T.sombra }}>
                  <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
                    <div style={{ flex: 1, fontWeight: 700, color: T.titulo, fontSize: 12 }}>{t.nome}</div>
                    <div style={{ fontSize: 11, color: GREEN, fontWeight: 800 }}>R$ {totalDia.toFixed(2)}</div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 4 }}>
                    {[
                      { k: "cafeManha", l: "☕ Manhã", c: "#7b4400" },
                      { k: "cafeTarde", l: "☕ Tarde", c: "#9a5b00" },
                      { k: "marmita",   l: "🍱 Marmita", c: "#ce2b37" },
                      { k: "lanche",    l: "🥪 Lanche", c: "#007a3a" },
                    ].map(b => (
                      <button key={b.k} onClick={() => toggle(b.k)} style={{
                        padding: "5px 4px", borderRadius: 6,
                        border: a[b.k] ? `2px solid ${b.c}` : `1px solid ${T.borda}`,
                        background: a[b.k] ? b.c : T.superficie,
                        color: a[b.k] ? "#fff" : T.texto3,
                        fontSize: 9, fontWeight: 700, cursor: "pointer"
                      }}>{b.l}</button>
                    ))}
                  </div>
                </div>
              );
            })}
            <div style={{ background: NAVY, color: "#fff", borderRadius: 10, padding: "10px 14px", marginTop: 8, display: "flex", alignItems: "center" }}>
              <div style={{ flex: 1, fontSize: 12, fontWeight: 700 }}>💰 Total do dia em alimentação</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: GOLD }}>
                R$ {trabalhadores.filter(t => presencas[t.id] === "Presente").reduce((s, t) => {
                  const a = alimentacao[t.id] || {};
                  return s + somaAlim(empresa, a);
                }, 0).toFixed(2)}
              </div>
            </div>
          </div>
        )}
      </div>
      <div style={{ padding: "10px 14px", background: T.superficie, boxShadow: "0 -2px 10px rgba(0,0,0,0.07)" }}>
        <Btn label="CONFIRMAR PRESENÇA" color={GOLD} onClick={() => {
          setEscolhasPonto(presencas);
          // Ponto recusado (a pessoa já era de outra obra quando o sinal voltou): vale o que está na nuvem, não a escolha deste celular
          Promise.resolve(onSavePresencas(Object.fromEntries(trabalhadores.map(t => [t.id, presencas[t.id]])))).then(recusados => {
            if (recusados?.length) setEscolhasPonto(es => Object.fromEntries(Object.entries(es).filter(([id]) => !recusados.includes(id))));
          });
          setEtapa(1);
        }} />
      </div>
      <KMFooter />
    </div>
  );

  if (etapa === 1) return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Fotos" sub={`${obra.local}  ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`} onBack={() => setEtapa(0)} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <label style={{ ...bigBtn(BLUE), display: "block", textAlign: "center", marginBottom: 8 }}>Tirar Foto
          <input type="file" accept="image/*" capture="environment" multiple onChange={(e) => {
            const files = Array.from(e.target.files || []);
            files.forEach(f => {
              if (fotos.length >= 5) return;
              const reader = new FileReader();
              reader.onload = ev => setFotos(fs => fs.length < 5 ? [...fs, ev.target.result] : fs);
              reader.readAsDataURL(f);
            });
            e.target.value = "";
          }} style={{ display: "none" }} />
        </label>
        <div style={{ fontSize: 12, color: T.texto3, textAlign: "center", margin: "8px 0" }}>{fotos.length}/5 fotos adicionadas</div>
        {fotos.length > 0 && (
          <div style={{ background: T.infoFundo, borderRadius: 8, padding: "8px 10px", marginBottom: 10, fontSize: 11, color: T.infoTexto, textAlign: "center" }}>
            💡 Fotos serão <b>carimbadas com data, hora, obra e número</b> ao finalizar o dia
          </div>
        )}
        {fotos.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8, marginBottom: 10 }}>
            {fotos.map((f, i) => (
              <div key={i} style={{ background: T.infoFundo, borderRadius: 10, height: 90, position: "relative", overflow: "hidden" }}>
                <img src={f} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                <button onClick={() => setFotos(fs => fs.filter((_, j) => j !== i))} style={{ position: "absolute", top: 4, right: 4, background: RED, color: "#fff", border: "none", borderRadius: 10, width: 22, height: 22, fontSize: 12, cursor: "pointer", boxShadow: "0 1px 4px rgba(0,0,0,0.3)" }}>✕</button>
              </div>
            ))}
          </div>
        )}
        {fotos.length === 0 && <div style={{ textAlign: "center", color: T.texto3, padding: 30, fontSize: 13 }}>Nenhuma foto ainda.</div>}
      </div>
      <div style={{ padding: "10px 14px", background: T.superficie, boxShadow: "0 -2px 10px rgba(0,0,0,0.07)" }}>
        <Btn label="AVANÇAR" color={BLUE} onClick={() => setEtapa(2)} />
      </div>
      <KMFooter />
    </div>
  );

  if (etapa === 2) return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Equipamentos" sub={`${obra.local}  ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`} onBack={() => setEtapa(1)} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 12 }}>
        {equipsLocal.map(eq => (
          <div key={eq.id} style={{ background: T.superficie, borderRadius: 12, padding: "12px 14px", marginBottom: 8, display: "flex", alignItems: "center", boxShadow: T.sombra }}>
            <div style={{ fontSize: 30, marginRight: 12 }}>{eq.icon}</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, color: T.titulo, fontSize: 14 }}>{eq.nome}</div>
              <div style={{ fontSize: 11, color: T.texto3 }}>{eq.codigo}</div>
            </div>
            <button onClick={() => setEscolhasEquip(es => ({ ...es, [eq.id]: proximaSituacaoEquip(eq.status, equips.find(x => mesmoId(x.id, eq.id))?.status) }))} style={{ background: EQUIP_COLOR[eq.status], color: "#fff", border: "none", borderRadius: 8, padding: "5px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>{eq.status}</button>
          </div>
        ))}
        {equipsLocal.length === 0 && <div style={{ textAlign: "center", color: T.texto3, padding: 30 }}>Nenhum equipamento nesta obra.</div>}

        {/* HORÍMETRO DAS MÁQUINAS — início e fim */}
        {ativosObra.length > 0 && (
          <>
            <div style={{ marginTop: 14, marginBottom: 6, fontSize: 12, fontWeight: 800, color: T.titulo, letterSpacing: 0.5 }}>🚜 HORÍMETRO DAS MÁQUINAS</div>
            <div style={{ background: T.avisoFundo, borderRadius: 8, padding: "8px 12px", fontSize: 11, color: T.avisoTexto, marginBottom: 10 }}>
              💡 Anote a leitura do horímetro no início e no fim do dia. O sistema calcula automaticamente quantas horas a máquina rodou.
            </div>
            {ativosObra.map(a => {
              const h = horimetros[a.id] || { inicio: "", fim: "" };
              const ini = parseFloat(h.inicio);
              const fim = parseFloat(h.fim);
              const horasRodadas = !isNaN(ini) && !isNaN(fim) && fim >= ini ? (fim - ini).toFixed(1) : null;
              return (
                <div key={a.id} style={{ background: T.superficie, borderRadius: 12, padding: "10px 14px", marginBottom: 8, boxShadow: T.sombra }}>
                  <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
                    <div style={{ fontSize: 22, marginRight: 8 }}>🚜</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, color: T.titulo, fontSize: 13 }}>{a.nome}</div>
                      <div style={{ fontSize: 10, color: T.texto3 }}>{a.placa || a.tipo}</div>
                    </div>
                    {horasRodadas !== null && (
                      <div style={{ background: parseFloat(horasRodadas) > 9 ? RED : GREEN, color: "#fff", padding: "4px 10px", borderRadius: 8, fontSize: 12, fontWeight: 800 }}>
                        {horasRodadas}h
                      </div>
                    )}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <div>
                      <label style={{ fontSize: 10, color: T.texto2, fontWeight: 700, display: "block", marginBottom: 2 }}>Início</label>
                      <input value={h.inicio} onChange={e => setHorimetros(hs => ({ ...hs, [a.id]: { ...h, inicio: e.target.value } }))} type="number" placeholder="Ex: 1250.0" style={{ width: "100%", boxSizing: "border-box", padding: "6px 8px", borderRadius: 6, border: `1px solid ${T.borda}`, fontSize: 12 }} />
                    </div>
                    <div>
                      <label style={{ fontSize: 10, color: T.texto2, fontWeight: 700, display: "block", marginBottom: 2 }}>Fim</label>
                      <input value={h.fim} onChange={e => setHorimetros(hs => ({ ...hs, [a.id]: { ...h, fim: e.target.value } }))} type="number" placeholder="Ex: 1258.5" style={{ width: "100%", boxSizing: "border-box", padding: "6px 8px", borderRadius: 6, border: `1px solid ${T.borda}`, fontSize: 12 }} />
                    </div>
                  </div>
                  {!isNaN(ini) && !isNaN(fim) && fim < ini && (
                    <div style={{ fontSize: 10, color: RED, marginTop: 4, fontWeight: 600 }}>⚠️ Fim deve ser maior que o início</div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>
      <div style={{ padding: "10px 14px", background: T.superficie, boxShadow: "0 -2px 10px rgba(0,0,0,0.07)" }}>
        <Btn label="FINALIZAR DIA" color={GREEN} onClick={() => setEtapa(3)} />
      </div>
      <KMFooter />
    </div>
  );

  if (etapa === 3) return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Finalizar Dia" sub={`${obra.nome} — ${obra.local}`} onBack={() => { if (!finalizandoRef.current) setEtapa(2); }} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 12 }}>
        {[
          { icon: "✅", label: "Presença",              detail: `${presentes} Presentes / ${faltas} Faltas`, color: GREEN },
          { icon: "📷", label: "Fotos Enviadas",         detail: `${fotos.length} foto(s)`,                  color: BLUE },
          { icon: "⚙️", label: "Equipamentos Utilizados",detail: equipsLocal.map(e => `${e.nome}: ${e.status}`).join(" | "), color: ORANGE },
        ].map((item, i) => (
          <div key={i} style={{ background: T.superficie, borderRadius: 12, padding: "12px 14px", marginBottom: 8, display: "flex", alignItems: "center", borderLeft: `4px solid ${item.color}`, boxShadow: T.sombra }}>
            <span style={{ fontSize: 26, marginRight: 12 }}>{item.icon}</span>
            <div><div style={{ fontWeight: 700, color: T.titulo, fontSize: 14 }}>{item.label}</div><div style={{ fontSize: 11, color: T.texto2, marginTop: 2 }}>{item.detail}</div></div>
          </div>
        ))}
        <div style={{ background: T.superficie, borderRadius: 12, padding: 12, marginTop: 4, marginBottom: 8, boxShadow: T.sombra, borderLeft: `4px solid ${GOLD}` }}>
          <label htmlFor="relato-dia" style={{ display: "block", fontWeight: 800, fontSize: 13, color: T.titulo, marginBottom: 4 }}>🗣️ RELATO DO DIA {relatoObrigatorio(presentes) ? <span style={{ color: RED }}>(obrigatório)</span> : <span style={{ color: T.texto2, fontWeight: 600 }}>(opcional)</span>}</label>
          <p style={{ fontSize: 11, color: T.texto2, margin: "0 0 8px" }}>Fale ou escreva o que foi feito hoje, os materiais usados e as ocorrências. Esse texto vai para o RDO do dia.</p>
          <textarea id="relato-dia" aria-label="Relato do dia" value={relato} disabled={gravandoRelato || ocupadoIARelato} maxLength={5000} onChange={e => { setRelato(e.target.value); setRelatoRevisadoIA(false); }} rows={5} placeholder="Ex.: Assentamos 40 m² de piso no bloco B. Chegaram 30 sacos de cimento. Chuva parou o serviço das 14h às 15h." style={{ ...inputS, resize: "vertical", fontFamily: "inherit", marginBottom: 8 }} />
          <BotaoDitado texto={relato} onTexto={setRelato} disabled={ocupadoIARelato} onGravando={setGravandoRelato} onIniciar={() => setRelatoRevisadoIA(false)} />
          <DiarioAssistido empresaId={empresaIdRelato} obraId={obra.id} texto={relato} demo={demoRelato} disabled={gravandoRelato} onOcupado={setOcupadoIARelato} onAplicar={t => { setRelato(t); setRelatoRevisadoIA(true); }} />
          {relatoRevisadoIA && <p role="status" style={{ fontSize: 12, color: T.infoTexto, margin: "0 0 4px" }}>Texto revisado aplicado ao relato. Confira antes de finalizar.</p>}
          {relatoObrigatorio(presentes) && !relatoSuficiente(relato) && (
            <div role="alert" style={{ background: T.erroFundo, color: RED, padding: "8px 10px", borderRadius: 8, fontSize: 12, fontWeight: 700 }}>
              ⚠️ Teve gente trabalhando hoje: conte o que foi feito (pelo menos {RELATO_MINIMO} letras) para liberar o botão FINALIZAR DIA. Faltam {RELATO_MINIMO - relato.trim().length}.
            </div>
          )}
          {gravandoRelato && <div style={{ fontSize: 11, color: T.texto2, marginTop: 6 }}>Toque em Parar antes de finalizar o dia.</div>}
        </div>
        <div style={{ background: T.avisoFundo, borderRadius: 12, padding: "10px 14px", fontSize: 12, color: T.avisoTexto, marginTop: 4 }}>⚠️ Finalizando o dia você confirma o envio do relatório.</div>
      </div>
      <div style={{ padding: "10px 14px", background: T.superficie, boxShadow: "0 -2px 10px rgba(0,0,0,0.07)" }}>
        {(() => {
          if (finalizando) return <Btn label="ENVIANDO O RELATÓRIO..." color="#ccc" disabled />;
          const bloqueado = gravandoRelato || ocupadoIARelato || (relatoObrigatorio(presentes) && !relatoSuficiente(relato));
          return <Btn label="FINALIZAR DIA" color={bloqueado ? "#ccc" : GREEN} disabled={bloqueado} onClick={() => { if (!bloqueado) setConfirmando(true); }} />;
        })()}
      </div>
      <KMFooter />
      {confirmando && (
        <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.65)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 99 }}>
          <div style={{ background: T.superficie, borderRadius: 20, padding: 28, margin: 24, textAlign: "center", maxWidth: 320 }}>
            <div style={{ fontSize: 48 }}>❓</div>
            <div style={{ fontSize: 16, fontWeight: 700, color: T.titulo, marginTop: 10 }}>Deseja finalizar o dia e enviar o relatório?</div>
            <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
              <button onClick={() => setConfirmando(false)} style={{ flex: 1, padding: "12px", borderRadius: 10, border: "none", background: T.superficie2, color: T.titulo, fontWeight: 800, cursor: "pointer", fontSize: 14 }}>CANCELAR</button>
              <button onClick={async () => {
                if (finalizandoRef.current) return; // um fechamento por vez: dois toques geravam dois RDOs do mesmo dia
                setConfirmando(false);
                // Relato obrigatório em dia trabalhado (o botão já fica bloqueado; aqui é a última trava)
                if (gravandoRelato || ocupadoIARelato || (relatoObrigatorio(presentes) && !relatoSuficiente(relato))) return;
                // Quem entrou na obra depois do CONFIRMAR PRESENÇA ainda não tem ponto: sairia "Presente" no RDO e fora da folha
                const semPonto = trabalhadores.filter(t => !escolhasPonto[t.id] && !pontoDoDia[t.id]);
                if (semPonto.length) {
                  setEtapa(0);
                  alert(`⚠️ Falta o ponto de quem entrou na obra depois da presença: ${semPonto.map(t => t.nome || "sem nome").join(", ")}. Confira e toque em CONFIRMAR PRESENÇA. As fotos e o relato continuam guardados.`);
                  return;
                }
                const relatoLimpo = relato.trim();
                finalizandoRef.current = true;
                setFinalizando(true);
                try {
                  // ⚡ AUTO-GERAR RDO ao finalizar. Um RDO por obra por dia: se a obra JÁ tem RDO hoje (o administrador criou,
                  // ou o dia já foi fechado), o fechamento atualiza esse RDO (mesmo id e número). Senão, número da obra =
                  // maior Nº já emitido nesta obra + 1.
                  const hojeIso = hojeStr();
                  const rdoExistente = rdosDoDiaObra(rdosEmitidos, obra.id, hojeIso)[0] || null;
                  const numero = rdoExistente ? rdoExistente.numero : proximoNumeroRDO(rdosEmitidos, obra.id);
                  const dataStr = new Date().toLocaleDateString("pt-BR");
                  const horaStr = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
                  const autorNome = usuario?.nome || "Encarregado";

                  // 📸 CARIMBA E ENVIA FOTOS PRA GALERIA
                  const totalFotosObra = ultimoNumeroFotoObra(fotosObras, obra.id); // último nº da obra (não recomeça quando o celular limpa as fotos do mês anterior)
                  const fotosCarimbadas = [];
                  for (let i = 0; i < fotos.length; i++) {
                    const numeroFoto = totalFotosObra + i + 1;
                    const fotoOriginal = fotos[i].url || fotos[i];
                    const carimbada = await carimbarFoto(fotoOriginal, {
                      numero: numeroFoto,
                      obra: obra.nome,
                      autor: autorNome,
                      data: dataStr,
                      hora: horaStr,
                    });
                    fotosCarimbadas.push(carimbada);

                    // Manda pra galeria
                    if (onSalvarFotoObra) {
                      onSalvarFotoObra({
                        id: Date.now() + i,
                        numero: numeroFoto,
                        obraId: normId(obra.id),
                        obraNome: obra.nome,
                        foto: carimbada,
                        legenda: "📅 Foto do dia (RDO)",
                        autor: autorNome,
                        data: dataStr,
                        hora: horaStr,
                        origemRDO: numero,
                      });
                    }
                  }

                  // Calcula horas extras totais
                  let totalHE = 0;
                  equipeDoDia.forEach(t => {
                    if (presencas[t.id] === "Presente") totalHE += horasExtrasDoDia(horasTrabalhadas[t.id], empresa, hojeIso);
                  });

                  // Salva horímetros
                  const horimetrosFinais = {};
                  Object.entries(horimetros).forEach(([id, h]) => {
                    const ini = parseFloat(h.inicio);
                    const fim = parseFloat(h.fim);
                    if (!isNaN(ini) && !isNaN(fim) && fim >= ini) {
                      horimetrosFinais[id] = { inicio: ini, fim, horas: +(fim - ini).toFixed(1) };
                    }
                  });

                  const rdoNovo = {
                    id: Date.now(),
                    numero,
                    obraId: normId(obra.id),
                    data: dataStr,
                    dataIso: hojeIso,
                    encarregado: autorNome,
                    clima: "Bom",
                    // Relato do encarregado + resumo automático (o PDF do RDO mostra em "Observações gerais")
                    observacoes: montarObservacoesRelato(relatoLimpo, `Relatório gerado automaticamente ao finalizar o dia. ${presentes} presente(s), ${faltas} falta(s). ${fotos.length + (Array.isArray(rdoExistente?.fotos) ? rdoExistente.fotos.length : 0)} foto(s) registrada(s).`),
                    relatoDia: relatoLimpo,
                    ts: Date.now(),
                    autoGerado: true,
                    horasTrabalhadas: { ...horasTrabalhadas },
                    totalHE: +totalHE.toFixed(1),
                    horimetros: horimetrosFinais,
                    fotos: fotosCarimbadas,
                    presencas: { ...presencas },
                    alimentacao: { ...alimentacao },
                    totalAlimentacao: equipeDoDia.filter(t => presencas[t.id] === "Presente").reduce((s, t) => {
                      const a = alimentacao[t.id] || {};
                      return s + somaAlim(empresa, a);
                    }, 0),
                  };
                  rdoNovo.observacoesGeradas = rdoNovo.observacoes; // marca do texto que o sistema montou (ver mesclarObservacoesRelato)
                  let rdo = rdoNovo;
                  if (rdoExistente) {
                    // Mescla o fechamento no RDO do dia: mantém id, número, data, clima e observações escritas pelo gestor;
                    // presenças, horas, alimentação e horímetros do fechamento prevalecem; fotos somam.
                    const presM = { ...(rdoExistente.presencas || {}), ...rdoNovo.presencas };
                    const horasM = { ...(rdoExistente.horasTrabalhadas || {}), ...rdoNovo.horasTrabalhadas };
                    const alimM = { ...(rdoExistente.alimentacao || {}), ...rdoNovo.alimentacao };
                    let heM = 0;
                    Object.entries(presM).forEach(([tid, st]) => { if (st === "Presente") heM += horasExtrasDoDia(horasM[tid], empresa, hojeIso); });
                    const obsMescladas = mesclarObservacoesRelato(rdoExistente.observacoes, rdoNovo.observacoes, relatoLimpo, rdoExistente.relatoDia, rdoExistente.observacoesGeradas);
                    rdo = {
                      ...rdoExistente,
                      ...rdoNovo,
                      id: rdoExistente.id,
                      numero: rdoExistente.numero,
                      obraId: normId(rdoExistente.obraId ?? obra.id),
                      data: rdoExistente.data || rdoNovo.data,
                      dataIso: rdoExistente.dataIso || hojeIso,
                      ts: rdoExistente.ts || rdoNovo.ts,
                      // Sempre acima da versão que este aparelho viu (relógio do celular atrasado não esconde o fechamento dos outros aparelhos)
                      atualizadoEm: Math.max(Date.now(), versaoRdo(rdoExistente) + 1),
                      clima: rdoExistente.clima || rdoNovo.clima,
                      // Observações vazias ou só o resumo automático: usa as novas; escritas pelo gestor: mantém e acrescenta o relato
                      observacoes: obsMescladas,
                      // Só é "texto do sistema" se saiu inteiro deste fechamento; com edição de alguém, nunca é refeito
                      observacoesGeradas: obsMescladas === rdoNovo.observacoes ? obsMescladas : null,
                      relatoDia: relatoLimpo || rdoExistente.relatoDia || "",
                      presencas: presM,
                      horasTrabalhadas: horasM,
                      alimentacao: alimM,
                      horimetros: { ...(rdoExistente.horimetros || {}), ...rdoNovo.horimetros },
                      totalHE: +heM.toFixed(1),
                      fotos: [...(Array.isArray(rdoExistente.fotos) ? rdoExistente.fotos : []), ...fotosCarimbadas],
                      totalAlimentacao: Object.entries(alimM).reduce((s, [tid, a]) => s + (presM[tid] === "Presente" ? somaAlim(empresa, a) : 0), 0),
                    };
                  }
                  if (onSalvarStatusEquips && Object.keys(escolhasEquip).length) onSalvarStatusEquips(escolhasEquip);
                  if (onAutoEmitirRDO) onAutoEmitirRDO(rdo);
                  // Dia fechado: apaga o rascunho do relato deste aparelho
                  rascunhoRelatoPronto.current = false;
                  store.set("_rascunhoRelato", null);

                  setNumeroRdoGerado(rdo.numero);
                  setRdoAtualizado(!!rdoExistente);
                  setEtapa(4);
                } catch (e) {
                  console.error("finalizarDia:", e);
                  alert("❌ Não foi possível finalizar o dia. Nada foi perdido: confira e toque em FINALIZAR DIA de novo.");
                } finally {
                  finalizandoRef.current = false;
                  setFinalizando(false);
                }
              }} style={{ flex: 1, padding: "12px", borderRadius: 10, border: "none", background: GREEN, color: "#fff", fontWeight: 800, cursor: "pointer", fontSize: 14 }}>CONFIRMAR</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div style={{ flex: 1, background: `linear-gradient(160deg,${NAVY},#1b1b1b)`, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", padding: 32 }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 72 }}>✅</div>
        <div style={{ fontSize: 22, fontWeight: 800, color: "#fff", marginTop: 16 }}>Relatório Enviado!</div>
        <div style={{ color: "rgba(255,255,255,0.7)", marginTop: 8, fontSize: 14 }}>Ótimo trabalho hoje!</div>
        <div style={{ background: "rgba(245,166,35,0.15)", border: `1px solid ${GOLD}55`, color: GOLD, borderRadius: 10, padding: "10px 14px", fontSize: 12, fontWeight: 600, marginTop: 16 }}>
          📄 RDO Nº {String(numeroRdoGerado ?? "").padStart(3, "0")} {rdoAtualizado ? "atualizado com o fechamento do dia" : "gerado e salvo automaticamente"}.<br/>
          <span style={{ fontSize: 10, opacity: 0.85 }}>O gestor poderá baixar o PDF no painel.</span>
        </div>
      </div>
      <div style={{ position: "absolute", bottom: 40, width: "calc(100% - 48px)" }}>
        <div style={{ textAlign: "center", marginBottom: 12 }}>
          <span style={{ fontWeight: 800, fontSize: 28, color: "#fff", letterSpacing: -1 }}>KM</span>
          <span style={{ fontWeight: 800, fontSize: 28, color: GOLD, letterSpacing: -1 }}>ZERO</span>
          <div style={{ fontSize: 10, color: "rgba(255,255,255,0.4)", letterSpacing: 2.5 }}>GESTÃO DE OBRAS</div>
        </div>
        <Btn label="VOLTAR AO INÍCIO" color={GOLD} onClick={onBack} />
      </div>
    </div>
  );
}

/* ════════════════════════════════════
   SOLICITAR MATERIAL
════════════════════════════════════ */

export function TelaCalendario({ obras, trabalhadores, historico, onBack }) {
  const escritorio = !!useEscritorio(); // escritório: calendário à esquerda (células de 56 px) e detalhe do dia à direita
  const [obraId, setObraId] = useState(obras[0]?.id || 1);
  const hoje = new Date();
  const [mes, setMes] = useState(hoje.getMonth());
  const [ano, setAno] = useState(hoje.getFullYear());
  const [diaSel, setDiaSel] = useState(null);

  const trabObra = trabalhadores.filter(t => mesmoId(t.obraId, obraId));
  const primDia = new Date(ano, mes, 1).getDay();
  const totalDias = new Date(ano, mes + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < primDia; i++) cells.push(null);
  for (let d = 1; d <= totalDias; d++) cells.push(d);

  // Só entra na conta quem tem ponto lançado no dia: quem ainda não tinha sido
  // contratado, estava de férias ou em outra obra não pode "puxar" a % para baixo.
  const resumoDia = (d) => {
    if (!d) return null;
    const iso = `${ano}-${String(mes + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const pres = historico[iso] || {};
    const marcados = trabObra.map(t => pres[t.id]).filter(Boolean);
    if (!marcados.length) return null;
    const validos = marcados.filter(s => s !== "Feriado");
    if (!validos.length) return { feriado: true };
    const pontos = validos.reduce((s, x) => s + (x === "Presente" ? 1 : x === "Meia" ? 0.5 : 0), 0);
    return { pontos, total: validos.length, pct: pontos / validos.length };
  };
  const corDoDia = (d) => {
    if (!d) return "transparent";
    const r = resumoDia(d);
    // Dia sem ponto: superfície secundária (segue o tema); a legenda "Sem dados" usa o mesmo token
    if (!r) return T.superficie2;
    if (r.feriado) return STATUS_COLOR.Feriado;
    if (r.pct >= 0.8) return GREEN;
    if (r.pct >= 0.5) return ORANGE;
    return RED;
  };

  const navMes = (delta) => {
    const novo = new Date(ano, mes + delta, 1);
    setMes(novo.getMonth()); setAno(novo.getFullYear());
  };

  const isoDia = diaSel ? `${ano}-${String(mes + 1).padStart(2, "0")}-${String(diaSel).padStart(2, "0")}` : null;
  const presenDia = isoDia ? historico[isoDia] || {} : {};
  const meses = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Calendário" sub="Histórico de presenças" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <select value={obraId} onChange={e => setObraId(normId(e.target.value))} style={{ ...selS, marginBottom: 12, maxWidth: 440 }}>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>
        {/* No escritório: grid com o calendário (420-560 px) à esquerda e o detalhe do dia à direita; no celular empilha. */}
        <div style={escritorio
          ? { display: "grid", gridTemplateColumns: "minmax(420px, 560px) 1fr", gap: 24, alignItems: "flex-start" }
          : { display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 300px", maxWidth: escritorio ? "none" : 440, background: T.superficie, borderRadius: 14, padding: 14, boxShadow: T.sombra }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <button onClick={() => navMes(-1)} aria-label="Mês anterior" title="Mês anterior" style={{ background: T.superficie2, border: "none", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 16 }}>‹</button>
            <div style={{ fontWeight: 800, color: T.titulo, fontSize: 14 }}>{meses[mes]} {ano}</div>
            <button onClick={() => navMes(1)} aria-label="Próximo mês" title="Próximo mês" style={{ background: T.superficie2, border: "none", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 16 }}>›</button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4, marginBottom: 6 }}>
            {["D", "S", "T", "Q", "Q", "S", "S"].map((d, i) => <div key={i} style={{ textAlign: "center", fontSize: 11, color: T.texto2, fontWeight: 700 }}>{d}</div>)}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4 }}>
            {cells.map((d, i) => !d ? (
              <div key={i} aria-hidden="true" style={escritorio ? { height: 56 } : { aspectRatio: "1" }} />
            ) : (
              <button key={i} onClick={() => setDiaSel(d)} aria-pressed={diaSel === d}
                aria-label={`Dia ${d} de ${meses[mes]} de ${ano}`} style={{
                ...(escritorio ? { height: 56 } : { aspectRatio: "1" }),
                border: diaSel === d ? `2px solid ${NAVY}` : "none", borderRadius: 8,
                background: corDoDia(d), color: corDoDia(d) === T.superficie2 ? T.texto3 : "#fff",
                fontWeight: 700, fontSize: 13, cursor: "pointer",
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2,
              }}>
                <span>{d}</span>
                {(() => {
                  const r = resumoDia(d);
                  if (!r) return null;
                  return <span style={{ fontSize: 10, fontWeight: 600, opacity: 0.9 }}>{r.feriado ? "Feriado" : `${String(r.pontos).replace(".", ",")}/${r.total}`}</span>;
                })()}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", marginTop: 12, fontSize: 10, color: T.texto2, justifyContent: "center" }}>
            <span><span style={{ display: "inline-block", width: 10, height: 10, background: GREEN, borderRadius: 2, marginRight: 4 }}></span>≥80%</span>
            <span><span style={{ display: "inline-block", width: 10, height: 10, background: ORANGE, borderRadius: 2, marginRight: 4 }}></span>50-79%</span>
            <span><span style={{ display: "inline-block", width: 10, height: 10, background: RED, borderRadius: 2, marginRight: 4 }}></span>&lt;50%</span>
            <span><span style={{ display: "inline-block", width: 10, height: 10, background: STATUS_COLOR.Feriado, borderRadius: 2, marginRight: 4 }}></span>Feriado</span>
            <span><span style={{ display: "inline-block", width: 10, height: 10, background: T.superficie2, borderRadius: 2, marginRight: 4 }}></span>Sem dados</span>
          </div>
        </div>

        {escritorio && !diaSel && (
          <div style={{ background: T.superficie, borderRadius: 14, padding: 24, boxShadow: T.sombra, color: T.texto3, fontSize: 13, textAlign: "center" }}>
            Clique num dia para ver as presenças da equipe.
          </div>
        )}
        {diaSel && (
          <div style={{ flex: "1 1 280px", maxWidth: escritorio ? "none" : 440, background: T.superficie, borderRadius: 14, padding: 14, boxShadow: T.sombra }}>
            <div style={{ fontWeight: 800, color: T.titulo, marginBottom: 10, fontSize: 14 }}>📅 Dia {diaSel}/{mes + 1}/{ano}</div>
            {trabObra.length === 0 && <div style={{ color: T.texto3, fontSize: 13 }}>Sem trabalhadores nesta obra.</div>}
            {escritorio && trabObra.length > 0 && (
              <Tabela
                linhas={trabObra}
                colunas={[
                  { chave: "nome", titulo: "Trabalhador", render: t => <span style={{ fontWeight: 700, color: T.titulo }}>{t.nome}</span> },
                  { chave: "cargo", titulo: "Cargo", render: t => <span style={{ color: T.texto2 }}>{t.cargo || "—"}</span> },
                  { chave: "status", titulo: "Presença", alinhar: "right", render: t => <Badge label={presenDia[t.id] || "Sem ponto"} color={STATUS_COLOR[presenDia[t.id]] || "#767b81"} small /> },
                ]}
              />
            )}
            {!escritorio && trabObra.map(t => (
              <div key={t.id} style={{ display: "flex", alignItems: "center", paddingBottom: 6, marginBottom: 6, borderBottom: `1px solid ${T.borda}` }}>
                <span style={{ flex: 1, fontSize: 13, color: T.titulo }}>{t.nome}</span>
                <Badge label={presenDia[t.id] || "Sem ponto"} color={STATUS_COLOR[presenDia[t.id]] || "#767b81"} small />
              </div>
            ))}
          </div>
        )}
        </div>
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   FOLHA DE PAGAMENTO
════════════════════════════════════ */

export function TelaFolha({ obras, trabalhadores, historico, onBack }) {
  const hoje = new Date();
  const [mes, setMes] = useState(hoje.getMonth());
  const [ano, setAno] = useState(hoje.getFullYear());
  const [obraId, setObraId] = useState("todas");

  const totalDiasUteis = (() => {
    const total = new Date(ano, mes + 1, 0).getDate();
    let count = 0;
    for (let d = 1; d <= total; d++) {
      const dt = new Date(ano, mes, d).getDay();
      if (dt !== 0) count++; // dom = 0
    }
    return count;
  })();

  const trabFiltro = obraId === "todas" ? trabalhadores : trabalhadores.filter(t => mesmoId(t.obraId, obraId));

  const calcular = (t) => {
    const total = new Date(ano, mes + 1, 0).getDate();
    let presentes = 0, faltas = 0, atestados = 0;
    for (let d = 1; d <= total; d++) {
      const iso = `${ano}-${String(mes + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const s = (historico[iso] || {})[t.id];
      if (s === "Presente") presentes++;
      else if (s === "Meia") presentes += 0.5; // meia diária vale 0,5 dia
      else if (s === "Falta") faltas++;
      else if (s === "Atestado") atestados++;
    }
    const diaria = numeroBR(t.diaria) || 0;
    const diasPagos = presentes + atestados;
    const bruto = diaria * diasPagos;
    return { presentes, faltas, atestados, diaria, diasPagos, bruto, liquido: bruto };
  };

  const meses = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  const totalFolha = trabFiltro.reduce((s, t) => s + calcular(t).liquido, 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Folha de Pagamento" sub={`${meses[mes]}/${ano}`} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <select value={mes} onChange={e => setMes(parseInt(e.target.value))} style={{ ...selS, flex: 2, marginBottom: 0 }}>
            {meses.map((m, i) => <option key={i} value={i}>{m}</option>)}
          </select>
          <select value={ano} onChange={e => setAno(parseInt(e.target.value))} style={{ ...selS, flex: 1, marginBottom: 0 }}>
            {[ano - 1, ano, ano + 1].map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <select value={obraId} onChange={e => setObraId(normId(e.target.value))} style={{ ...selS, marginBottom: 12 }}>
          <option value="todas">Todas as obras</option>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        <section style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: "18px 20px", marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontSize: 10.5, letterSpacing: "0.1em", textTransform: "uppercase", color: T.texto3, fontWeight: 700 }}>Total da folha (líquido)</div>
          <div style={{ fontFamily: DISPLAY_FONT, fontSize: 32, fontWeight: 800, letterSpacing: "-0.025em", color: T.titulo, lineHeight: 1.05, marginTop: 6, fontVariantNumeric: "tabular-nums" }}><span style={{ fontSize: 17, fontWeight: 700, color: T.texto2 }}>R$ </span>{totalFolha.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</div>
          <div style={{ fontSize: 12, color: T.texto2, marginTop: 6, fontWeight: 600 }}>{trabFiltro.length} {trabFiltro.length === 1 ? "trabalhador" : "trabalhadores"} · {totalDiasUteis} dias úteis</div>
        </section>

        {trabFiltro.filter(t => { const c = calcular(t); return c.diasPagos > 0; }).map(t => {
          const c = calcular(t);
          return (
            <div key={t.id} style={{ background: T.superficie, borderRadius: 12, padding: "12px 14px", marginBottom: 8, boxShadow: T.sombra }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <div>
                  <div style={{ fontWeight: 700, color: T.titulo, fontSize: 14 }}>{t.nome}</div>
                  <div style={{ fontSize: 11, color: T.texto2 }}>{t.cargo}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 16, fontWeight: 800, color: GREEN }}>R$ {c.liquido.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</div>
                  <div style={{ fontSize: 10, color: T.texto2 }}>{c.diasPagos} dias × R$ {c.diaria.toFixed(2)}</div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 4, fontSize: 10 }}>
                <span style={{ background: T.sucessoFundo, color: GREEN, padding: "2px 6px", borderRadius: 4, fontWeight: 700 }}>✓ {c.presentes}</span>
                <span style={{ background: T.erroFundo, color: RED, padding: "2px 6px", borderRadius: 4, fontWeight: 700 }}>✗ {c.faltas}</span>
                <span style={{ background: T.avisoFundo, color: ORANGE, padding: "2px 6px", borderRadius: 4, fontWeight: 700 }}>📋 {c.atestados}</span>
              </div>
            </div>
          );
        })}
        {trabFiltro.filter(t => { const c = calcular(t); return c.diasPagos > 0; }).length === 0 && <div style={{ background: T.superficie, borderRadius: 12, padding: 20, textAlign: "center", color: T.texto3 }}>Nenhum trabalhador com dias trabalhados no mês.</div>}
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   DIÁRIO DE OBRA — anotações livres
════════════════════════════════════ */

export function TelaDiario({ obra, usuario, diario, empresaId, demo = false, fotosObras = [], onBack, onAdd, onRemove, onSalvarFotoObra }) {
  const [texto, setTexto] = useState("");
  const [foto, setFoto] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [gravando, setGravando] = useState(false); // ditado em andamento (controlado pelo BotaoDitado)
  const [ocupadoIA, setOcupadoIA] = useState(false);
  const [textoAplicadoIA, setTextoAplicadoIA] = useState(false);
  const [fotoVer, setFotoVer] = useState(null); // visualização fullscreen
  const minhasObras = diario.filter(d => mesmoId(d.obraId, obra.id)).sort((a, b) => b.ts - a.ts);

  const adicionar = async () => {
    if (gravando || ocupadoIA || salvando) return;
    if (!texto.trim() && !foto) return;
    setSalvando(true);

    let fotoFinal = foto;

    // Se tem foto, carimba antes de salvar
    if (foto) {
      const dataAtual = new Date().toLocaleDateString("pt-BR");
      const horaAtual = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      const autorNome = usuario?.nome || "—";
      const totalFotosObra = ultimoNumeroFotoObra(fotosObras, obra.id); // último nº da obra (não recomeça com a limpeza do mês)
      const numeroFoto = totalFotosObra + 1;

      try {
        fotoFinal = await carimbarFoto(foto, {
          numero: numeroFoto,
          obra: obra.nome,
          autor: autorNome,
          data: dataAtual,
          hora: horaAtual,
        });

        // Manda pra galeria também
        if (onSalvarFotoObra) {
          onSalvarFotoObra({
            id: Date.now(),
            numero: numeroFoto,
            obraId: normId(obra.id),
            obraNome: obra.nome,
            foto: fotoFinal,
            legenda: texto.trim().substring(0, 80) || "📒 Diário de obra",
            autor: autorNome,
            data: dataAtual,
            hora: horaAtual,
            origemDiario: true,
          });
        }
      } catch (e) {
        console.warn("Carimbo falhou:", e);
      }
    }

    onAdd({ id: Date.now(), obraId: normId(obra.id), autor: usuario?.nome || "—", texto: texto.trim(), foto: fotoFinal, ts: Date.now() });
    setTexto("");
    setTextoAplicadoIA(false);
    setFoto(null);
    setSalvando(false);
  };

  const tirarFoto = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = ev => setFoto(ev.target.result);
    r.readAsDataURL(f);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Diário de Obra" sub={obra.nome} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <div style={{ background: T.superficie, borderRadius: 12, padding: 12, marginBottom: 12, boxShadow: T.sombra }}>
          <label style={{display:"block",fontWeight:700,fontSize:13,color:T.titulo,marginBottom:6}}>Seu relato da obra</label>
          <textarea aria-label="Seu relato da obra" value={texto} disabled={gravando || ocupadoIA || salvando} maxLength={5000} onChange={e => {setTexto(e.target.value);setTextoAplicadoIA(false);}} rows={5} placeholder="Relate os serviços executados, materiais, equipamentos, ocorrências e o que ficou pendente. Informe quantidades apenas quando tiver certeza." style={{ ...inputS, resize: "vertical", fontFamily: "inherit", marginBottom: 8 }} />
          <p style={{fontSize:11,color:T.texto2,margin:"0 0 8px"}}>Pare o ditado e confira o texto antes de usar a IA. O reconhecimento de voz depende do navegador e da permissão do microfone.</p>

          <BotaoDitado texto={texto} onTexto={setTexto} disabled={ocupadoIA || salvando} onGravando={setGravando} onIniciar={() => setTextoAplicadoIA(false)} rotuloFalar="Ditar por voz" rotuloParar="Parar gravação" msgSemSuporte="Ditado indisponível neste navegador. Use o microfone do teclado do celular ou escreva o relato e depois organize com IA." mostrarEstado={false} />
          <DiarioAssistido empresaId={empresaId} obraId={obra.id} texto={texto} demo={demo} disabled={gravando || salvando} onOcupado={setOcupadoIA} onAplicar={t => {setTexto(t);setTextoAplicadoIA(true);}} />
          {textoAplicadoIA && <p role="status" style={{fontSize:12,color:T.infoTexto}}>Texto revisado aplicado. Confira a anotação e toque em Adicionar anotação para salvar.</p>}

          {/* Anexar foto na ocorrência */}
          {foto ? (
            <div style={{ position: "relative", marginBottom: 8 }}>
              <img src={foto} alt="Foto" style={{ width: "100%", borderRadius: 10, border: `1.5px solid ${T.borda}` }} />
              <button onClick={() => setFoto(null)} style={{ position: "absolute", top: 6, right: 6, background: RED, color: "#fff", border: "none", borderRadius: 16, width: 28, height: 28, cursor: "pointer", fontSize: 14 }}>✕</button>
            </div>
          ) : (
            <label style={{ display: "block", textAlign: "center", padding: 10, marginBottom: 8, border: `1.5px dashed ${T.borda}`, borderRadius: 10, color: T.texto2, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>
              📷 Anexar foto (opcional)
              <input type="file" accept="image/*" capture="environment" onChange={tirarFoto} style={{ display: "none" }} />
            </label>
          )}

          {foto && (
            <div style={{ background: T.infoFundo, borderRadius: 8, padding: "6px 10px", marginBottom: 8, fontSize: 10, color: T.infoTexto, textAlign: "center" }}>
              💡 Foto será <b>carimbada</b> e enviada pra galeria
            </div>
          )}
          <Btn label={salvando ? "⏳ Carimbando foto..." : "📝 Adicionar Anotação"} color={salvando ? "#ccc" : NAVY} disabled={salvando || gravando || ocupadoIA} onClick={adicionar} />
        </div>

        <style>{`@keyframes blink { 50% { opacity: 0.3; } } @keyframes pulse { 0%,100% { transform: scale(1); } 50% { transform: scale(1.02); } }`}</style>

        {minhasObras.length === 0 && <div style={{ background: T.superficie, borderRadius: 12, padding: 20, textAlign: "center", color: T.texto3 }}>📓 Nenhuma anotação ainda.</div>}

        {minhasObras.map(d => (
          <div key={d.id} style={{ background: T.superficie, borderRadius: 12, padding: "12px 14px", marginBottom: 8, boxShadow: T.sombra, borderLeft: `4px solid ${BLUE}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 }}>
              <div style={{ fontSize: 11, color: T.texto2, fontWeight: 600 }}>📌 {d.autor} • {new Date(d.ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}</div>
              {(() => {
                // Só o gestor: a nuvem recusa a remoção feita pelo encarregado, e a anotação sumia aqui e voltava sozinha
                if (usuario && usuario.perfil === "gestor") {
                  return <button title="Remover" className="km-botao-remover" onClick={() => { confirmar("Remover esta anotação do diário?", () => { onRemove(d.id); }); }} style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}><IconeLixeira /></button>;
                }
                return null;
              })()}
            </div>
            {d.texto && <div style={{ fontSize: 14, color: T.titulo, whiteSpace: "pre-wrap", lineHeight: 1.4, marginBottom: d.foto ? 8 : 0 }}>{d.texto}</div>}
            {d.foto && <img src={d.foto} alt="Foto da ocorrência" onClick={() => setFotoVer({ src: d.foto, legenda: d.texto })} style={{ width: "100%", borderRadius: 8, border: `1px solid ${T.borda}`, cursor: "pointer" }} />}
          </div>
        ))}
      </div>
      <KMFooter />
      {fotoVer && <FotoViewer src={fotoVer.src} legenda={fotoVer.legenda} onClose={() => setFotoVer(null)} />}
    </div>
  );
}

/* ════════════════════════════════════
   GESTÃO DE EQUIPAMENTOS (adicionar/editar)
════════════════════════════════════ */

export function TelaFolhaQuinzenal({ obras, trabalhadores, historico, adiantamentos, abastecimentos = [], ativos = [], rdosEmitidos = [], empresa, folhasSalvas = [], onBack, onSalvarFolha, onMarcarPago, onMarcarValesDescontados }) {
  const escritorio = !!useEscritorio(); // escritório: a lista da folha vira Tabela; no celular fica a grade compacta de sempre
  const hoje = new Date();
  // ════ ESCOLHA DO REGIME DA FOLHA (definida pelo gestor) ════
  const [tipoRegime, setTipoRegime] = useState("quinzenal"); // diaria | semanal | quinzenal | mensal
  const [mes, setMes] = useState(hoje.getMonth());
  const [ano, setAno] = useState(hoje.getFullYear());
  const [quinzena, setQuinzena] = useState(hoje.getDate() <= 15 ? 1 : 2);
  // ════ NOVOS: datas de pagamento definidas pelo gestor ════
  const [dataPagamento, setDataPagamento] = useState(""); // data específica que o gestor escolhe pagar
  const [diaPagDiario, setDiaPagDiario] = useState(dataLocalIso(hoje)); // diária: dia específico
  const [diaPagSemanal, setDiaPagSemanal] = useState(dataLocalIso(hoje)); // semanal: dia que paga
  const [semanaSelecionada, setSemanaSelecionada] = useState(1); // 1-5 (qual semana do mês)
  const [diaPagQuinzenal1, setDiaPagQuinzenal1] = useState(""); // 1ª quinzena: data de pagamento
  const [diaPagQuinzenal2, setDiaPagQuinzenal2] = useState(""); // 2ª quinzena: data de pagamento
  const [diaPagMensal, setDiaPagMensal] = useState(""); // mensal: data de pagamento
  // ════ PERSONALIZADO: período totalmente livre ════
  const [persInicio, setPersInicio] = useState(""); // data inicial (YYYY-MM-DD)
  const [persFim, setPersFim] = useState("");        // data final (YYYY-MM-DD)
  const [persPagamento, setPersPagamento] = useState(""); // data de pagamento
  // ════ obra ════
  const [obraId, setObraId] = useState("todas");
  const [equipeFiltro, setEquipeFiltro] = useState("todas"); // "todas" | "1" | "2" | … | "sem"
  const [salvoAviso, setSalvoAviso] = useState(false);

  const meses = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  const ultimoDia = new Date(ano, mes + 1, 0).getDate();
  const dia1 = quinzena === 1 ? 1 : 16;
  const dia2 = quinzena === 1 ? 15 : ultimoDia;

  // ════ Calcula início/fim do período conforme regime ════
  const calcularPeriodo = () => {
    if (tipoRegime === "diaria") {
      // 1 dia específico
      const data = new Date(diaPagDiario + "T12:00:00");
      return {
        diaInicio: data.getDate(),
        diaFim: data.getDate(),
        mesInicio: data.getMonth(),
        mesFim: data.getMonth(),
        anoInicio: data.getFullYear(),
        anoFim: data.getFullYear(),
        descricao: "Diária",
      };
    } else if (tipoRegime === "semanal") {
      // 7 dias terminando no diaPagSemanal
      const fim = new Date(diaPagSemanal + "T12:00:00");
      const inicio = new Date(fim);
      inicio.setDate(inicio.getDate() - 6);
      return {
        diaInicio: inicio.getDate(),
        diaFim: fim.getDate(),
        mesInicio: inicio.getMonth(),
        mesFim: fim.getMonth(),
        anoInicio: inicio.getFullYear(),
        anoFim: fim.getFullYear(),
        descricao: "Semanal",
      };
    } else if (tipoRegime === "mensal") {
      // Mês completo
      return {
        diaInicio: 1,
        diaFim: ultimoDia,
        mesInicio: mes,
        mesFim: mes,
        anoInicio: ano,
        anoFim: ano,
        descricao: "Mensal",
      };
    } else if (tipoRegime === "personalizado") {
      // PERSONALIZADO: período totalmente livre (data inicial e final escolhidas)
      if (!persInicio || !persFim) {
        // Se faltar data, usa o mês corrente como fallback seguro
        return {
          diaInicio: 1,
          diaFim: ultimoDia,
          mesInicio: mes,
          mesFim: mes,
          anoInicio: ano,
          anoFim: ano,
          descricao: "Personalizado (defina as datas)",
        };
      }
      const ini = new Date(persInicio + "T12:00:00");
      const fim = new Date(persFim + "T12:00:00");
      return {
        diaInicio: ini.getDate(),
        diaFim: fim.getDate(),
        mesInicio: ini.getMonth(),
        mesFim: fim.getMonth(),
        anoInicio: ini.getFullYear(),
        anoFim: fim.getFullYear(),
        descricao: "Personalizado",
      };
    } else {
      // QUINZENAL (padrão)
      return {
        diaInicio: dia1,
        diaFim: dia2,
        mesInicio: mes,
        mesFim: mes,
        anoInicio: ano,
        anoFim: ano,
        descricao: "Quinzenal",
      };
    }
  };

  // Filtros: obra + equipe de pagamento (Equipe 1, 2… recebem juntas; "sem" = paga à parte)
  const equipeDe = t => (t.equipe ? String(t.equipe) : "sem");
  const nomeEquipe = g => (g === "todas" ? "Todas as equipes" : g === "sem" ? "Sem equipe" : `Equipe ${g}`);
  // obraDeCasa: quem está emprestado "apenas hoje" continua na folha da obra dele, não leva a quinzena para a outra
  const daObra = obraId === "todas" ? trabalhadores : trabalhadores.filter(t => mesmoId(obraDeCasa(t), obraId));
  const trabFiltro = equipeFiltro === "todas" ? daObra : daObra.filter(t => equipeDe(t) === equipeFiltro);

  // Quem já está numa folha arquivada deste regime e período, com a conta que foi arquivada (lib/folha.js, com teste).
  // O ciclo não arquiva: marca pago por colaborador.
  const contas = (() => {
    if (tipoRegime === "ciclo") return {};
    const p = calcularPeriodo(), iso = (a, m, d) => dataLocalIso(new Date(a, m, d, 12));
    return contasArquivadas(folhasSalvas, { regime: tipoRegime, iniIso: iso(p.anoInicio, p.mesInicio, p.diaInicio), fimIso: iso(p.anoFim, p.mesFim, p.diaFim) });
  })();

  // Como esta folha se chama e que período ela cobre — um lugar só. O PDF calculava isto
  // por regime, mas o arquivamento no histórico gravava sempre a janela da quinzena e o
  // rótulo "Nª quinzena", mesmo numa folha diária, semanal, mensal ou por ciclo.
  const rotuloDaFolha = (contas = []) => {
    const dd2 = n => String(n).padStart(2, "0");
    const fbr2 = iso => /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(iso || "")
      ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : (iso || "");
    if (tipoRegime === "ciclo") {
      const inis = contas.map(c => c.periodoIni).filter(Boolean).sort();
      const fins = contas.map(c => c.periodoFim).filter(Boolean).sort();
      return {
        regime: "ciclo",
        descricao: "Por ciclo de cada colaborador (seg–sex)",
        periodo: inis.length ? `${fbr2(inis[0])} a ${fbr2(fins[fins.length - 1])}` : "Ciclo de cada colaborador",
      };
    }
    const pp = calcularPeriodo();
    const ini = `${dd2(pp.diaInicio)}/${dd2(pp.mesInicio + 1)}/${pp.anoInicio}`;
    const fim = `${dd2(pp.diaFim)}/${dd2(pp.mesFim + 1)}/${pp.anoFim}`;
    return {
      regime: tipoRegime,
      descricao: tipoRegime === "diaria" ? "Diária (1 dia)"
        : tipoRegime === "semanal" ? "Semanal (7 dias)"
        : tipoRegime === "quinzenal" ? `${quinzena}ª quinzena de ${meses[mes]}/${ano}`
        : tipoRegime === "mensal" ? `Mensal · ${meses[mes]}/${ano}`
        : pp.descricao,
      periodo: ini === fim ? ini : `${ini} a ${fim}`,
    };
  };

  // Pagamento por ciclo não gera registro de folha: marca os vales daquele ciclo como
  // descontados, do mesmo jeito que o arquivamento faz, com o código do ciclo (voltar o "Último
  // pagamento" na ficha reabre os vales dele). Antes só o "último pagamento" avançava e o vale
  // continuava em aberto, então a folha do mês descontava o mesmo adiantamento outra vez.
  const marcarValesDoCiclo = (c, t) => {
    const descontos = c?.descontosVales || [];
    if (!descontos.length || !onMarcarValesDescontados) return;
    onMarcarValesDescontados(descontos, {
      descontadoEm: new Date().toLocaleDateString("pt-BR"),
      folhaId: idDoCiclo(t.id, c.proxPagamento),
      folhaPeriodo: `Ciclo ${c.periodoIni || "?"} a ${c.periodoFim || "?"} · ${t?.nome || ""}`.trim(),
    });
  };

  // Diarista pago antes de o dia fechar: o ciclo avança e a diária do dia sem ponto não entra em nenhum outro
  const diasSemPonto = c => c.formaCalculo === "mensal_fixo" ? 0 : (c.dias || []).filter(d => !d.fora && !d.st && d.iso >= (c.admitidoEm || "")).length;

  const calcularCiclo = (t) => {
    const tipo = t.tipoFolha || "quinzenal";
    const nUteis = tipo === "semanal" ? 5 : tipo === "mensal" ? 22 : 10;
    const diaria = numeroBR(t.diaria) || 0;
    const salarioFixo = numeroBR(t.salarioFixo) || 0;
    const formaCalculo = t.formaCalculo || "diaria";
    const ehCLT = formaCalculo === "mensal_fixo";
    const pagaFeriado = t.pagaFeriado !== undefined ? t.pagaFeriado === true : ehCLT;
    const pagaAtestado = t.pagaAtestado !== undefined ? t.pagaAtestado === true : ehCLT;
    const base = { presentes: 0, faltas: 0, atestados: 0, feriados: 0, diaria, salarioFixo, diasPagos: 0, diasTotaisPeriodo: 0, diasBase: 0, bruto: 0, adiantDesconto: 0, valeRestante: 0, descontosVales: [], liquido: 0, tipoFolha: tipo, descricaoPeriodo: "Ciclo", formaCalculo, pagaFeriado, pagaAtestado, semAncora: false, periodoIni: null, periodoFim: null, proxPagamento: null };
    if (!t.ultimoPagamento) return { ...base, semAncora: true };
    const ancora = new Date(t.ultimoPagamento + "T12:00:00");
    const admissao = admissaoIso(t);
    let presentes = 0, faltas = 0, atestados = 0, feriados = 0, contados = 0;
    let cursor = new Date(ancora), primeiroDiaUtil = null, ultimoDiaUtil = null, guard = 0;
    const dias = []; // memória de cálculo: cada dia do ciclo como foi contado (anexo da folha)
    // Mensal: o ciclo vai do dia seguinte ao último pagamento até o próximo "dia X" do mês
    // (ficha: diaPagamentoMes). Semanal/quinzenal: 5 ou 10 dias úteis, como antes.
    let fimMensal = null;
    if (tipo === "mensal") {
      const diaPg = Math.min(31, Math.max(1, parseInt(t.diaPagamentoMes, 10) || 5));
      const noMes = (ano, mes) => new Date(ano, mes, Math.min(diaPg, new Date(ano, mes + 1, 0).getDate()), 12);
      fimMensal = noMes(ancora.getFullYear(), ancora.getMonth());
      if (fimMensal <= ancora) fimMensal = noMes(ancora.getFullYear(), ancora.getMonth() + 1);
    }
    while ((fimMensal ? cursor < fimMensal : contados < nUteis) && guard < 400) {
      guard++;
      cursor.setDate(cursor.getDate() + 1);
      const iso = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
      if (cursor.getDay() === 0 || cursor.getDay() === 6) {
        // fim de semana não entra no ciclo; se houver registro, aparece no anexo como "não computado"
        if (primeiroDiaUtil) dias.push({ iso, st: (historico[iso] || {})[t.id] || "", fora: true });
        continue;
      }
      if (!primeiroDiaUtil) primeiroDiaUtil = iso;
      ultimoDiaUtil = iso;
      contados++;
      const sdia = statusNaFolha((historico[iso] || {})[t.id], iso, admissao); // feriado nacional e dias antes da admissão
      dias.push({ iso, st: sdia });
      if (sdia === "Presente") presentes++;
      else if (sdia === "Meia") presentes += 0.5; // meia diária vale 0,5 dia
      else if (sdia === "Falta") faltas++;
      else if (sdia === "Atestado") atestados++;
      else if (sdia === "Feriado") feriados++;
    }
    // fim de semana depois do último dia útil não pertence ao ciclo
    while (dias.length && dias[dias.length - 1].fora) dias.pop();
    // O que o ciclo COBRE no calendário: do dia seguinte ao último pagamento até este pagamento. A diária e o
    // ponto seguem só em seg–sex; o salário fixo e os vales olham todos os dias, para um ciclo encostar no outro
    // sem deixar o fim de semana de fora (vale de sábado nunca era descontado; semana de CLT pagava 5 dias, não 7).
    const isoDe = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const diaSeguinte = new Date(ancora); diaSeguinte.setDate(diaSeguinte.getDate() + 1);
    const cobreIni = isoDe(diaSeguinte), cobreFim = fimMensal ? isoDe(fimMensal) : ultimoDiaUtil;
    let diasPagos = presentes + (pagaAtestado ? atestados : 0) + (pagaFeriado ? feriados : 0);
    let diasBase = 0, bruto = 0, fatia = "";
    const alcance = periodoDaPessoa(t, { iniIso: cobreIni, fimIso: cobreFim, mesCheio: tipo === "mensal" }); // admitido no meio: só da admissão em diante
    if (ehCLT && salarioFixo > 0) {
      // Salário fixo (CLT) no ciclo: fatia do mês pelos dias corridos, menos as faltas a 1/30
      // — ver brutoSalarioFixo em lib/folha.js (com teste). A conta antiga contava os dias ÚTEIS
      // entre o primeiro e o último do ciclo sobre divisor 30: a semana pagava R$ 500 num salário
      // de R$ 3.000 (−33,3%). (Antes disso o ciclo usava diária × dias pagos e quem tinha salário
      // fixo saía com R$ 0,00.) Só as faltas descontam; a presença não altera o valor.
      const r = brutoSalarioFixo({ salarioFixo, faltas, ...alcance });
      diasBase = r.diasCorridos;
      diasPagos = Math.max(0, diasBase - faltas);
      bruto = r.bruto;
      fatia = r.fatia;
    } else {
      bruto = diaria * diasPagos;
    }
    // Hora extra lançada no fechamento do dia (fica no RDO emitido). Só entra quando a
    // empresa liga em Sistema → Empresa, e só em dia contado como trabalhado.
    let heHoras = 0, heValor = 0, heDias = [];
    if (heNaFolha(empresa, t) && primeiroDiaUtil && ultimoDiaUtil) {
      const diasPagosSet = new Set(dias.filter(d => !d.fora && d.st === "Presente").map(d => d.iso));
      const he = horasExtrasDoPeriodo(rdosEmitidos, t.id, primeiroDiaUtil, ultimoDiaUtil, empresa, iso => diasPagosSet.has(iso));
      heHoras = he.horas; heDias = he.porDia; heValor = valorHEDoPeriodo(he.porDia, t, empresa);
      bruto += heValor;
    }
    const vales = descontarVales(cobreFim ? valesDaFolha(adiantamentos, t.id, cobreIni, cobreFim) : [], bruto);
    const adiantDesconto = vales.descontado;
    const liquido = Math.max(0, bruto - adiantDesconto);
    return { ...base, dias, presentes, faltas, atestados, feriados, diasPagos, diasTotaisPeriodo: contados, admitidoEm: alcance.admitidoEm, diasBase, fatia, bruto, heHoras, heValor, heDias, adiantDesconto, valeRestante: vales.resta, descontosVales: vales.descontos, liquido, periodoIni: primeiroDiaUtil, periodoFim: ultimoDiaUtil, proxPagamento: cobreFim };
  };

  const calcularAgora = (t) => {
    if (tipoRegime === "ciclo") return calcularCiclo(t);
    // ════ NOVO: usa o tipo GLOBAL escolhido pelo gestor no topo da tela ════
    const periodo = calcularPeriodo();
    const formaCalculo = t.formaCalculo || "diaria";
    const admissao = admissaoIso(t);

    // ────── CONTAR PRESENÇAS NO PERÍODO ──────
    let presentes = 0, faltas = 0, atestados = 0, feriados = 0;
    let diasTotaisPeriodo = 0;
    const dias = []; // memória de cálculo: cada dia do período como foi contado (anexo da folha)
    const contarDia = (d, mAtual, aAtual) => {
      const iso = `${aAtual}-${String(mAtual + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      diasTotaisPeriodo++;
      // Feriado nacional em dia de semana conta como feriado mesmo sem ponto ou com falta (Lei brasileira);
      // no sábado e no domingo não é dia a mais, e antes da admissão não há falta nem feriado (lib/custos.js)
      const s = statusNaFolha((historico[iso] || {})[t.id], iso, admissao);
      dias.push({ iso, st: s });
      if (s === "Presente") presentes++;
      else if (s === "Meia") presentes += 0.5; // meia diária vale 0,5 dia
      else if (s === "Falta") faltas++;
      else if (s === "Atestado") atestados++;
      else if (s === "Feriado") feriados++;
    };

    // Dia a dia, do início ao fim (inclusive). Antes, período que passava por mais de dois meses (personalizado)
    // pulava os meses do meio: o anexo do calendário deixaria a diferença à vista.
    {
      const cur = new Date(periodo.anoInicio, periodo.mesInicio, periodo.diaInicio, 12);
      const fimP = new Date(periodo.anoFim, periodo.mesFim, periodo.diaFim, 12);
      let guarda = 0;
      while (cur <= fimP && guarda++ < 400) {
        contarDia(cur.getDate(), cur.getMonth(), cur.getFullYear());
        cur.setDate(cur.getDate() + 1);
      }
    }

    // ────── CÁLCULO DO VALOR BRUTO ──────
    const diaria = numeroBR(t.diaria) || 0;
    const salarioFixo = numeroBR(t.salarioFixo) || 0;
    // #3: feriado/atestado pagam conforme config do trabalhador (default: CLT paga, diarista não)
    const ehCLT = formaCalculo === "mensal_fixo";
    const pagaFeriado = t.pagaFeriado !== undefined ? t.pagaFeriado === true : ehCLT;
    const pagaAtestado = t.pagaAtestado !== undefined ? t.pagaAtestado === true : ehCLT;
    let diasPagos = presentes + (pagaAtestado ? atestados : 0) + (pagaFeriado ? feriados : 0);
    let diasBase = 0, bruto = 0, fatia = "";

    const periodoIniIso = `${periodo.anoInicio}-${String(periodo.mesInicio + 1).padStart(2, "0")}-${String(periodo.diaInicio).padStart(2, "0")}`;
    const periodoFimIso = `${periodo.anoFim}-${String(periodo.mesFim + 1).padStart(2, "0")}-${String(periodo.diaFim).padStart(2, "0")}`;
    const alcance = periodoDaPessoa(t, { iniIso: periodoIniIso, fimIso: periodoFimIso, mesCheio: tipoRegime === "mensal" }); // admitido no meio: só da admissão em diante
    if (formaCalculo === "mensal_fixo" && salarioFixo > 0) {
      // CLT: fatia do mês pelos dias corridos do período, menos as faltas a 1/30 — ver
      // brutoSalarioFixo em lib/folha.js (com teste). A conta antiga era salário/30 × dias do
      // período: as duas quinzenas somavam R$ 3.100 em dezembro e R$ 2.800 em fevereiro, num
      // salário de R$ 3.000. O regime mensal não muda: 30/30 é o salário inteiro, antes e agora.
      // Só as faltas descontam; a presença não altera o valor.
      const r = brutoSalarioFixo({ salarioFixo, faltas, ...alcance });
      diasBase = r.diasCorridos;
      diasPagos = Math.max(0, diasBase - faltas);
      bruto = r.bruto;
      fatia = r.fatia;
    } else {
      // CÁLCULO POR DIÁRIA (padrão)
      bruto = diaria * diasPagos;
    }
    // Hora extra lançada no fechamento do dia (fica gravada no RDO emitido). Só entra quando
    // a empresa liga em Sistema → Empresa, e só em dia contado como presença.
    let heHoras = 0, heValor = 0, heDias = [];
    if (heNaFolha(empresa, t)) {
      const presentesSet = new Set(dias.filter(d => d.st === "Presente").map(d => d.iso));
      const he = horasExtrasDoPeriodo(rdosEmitidos, t.id, periodoIniIso, periodoFimIso, empresa, iso => presentesSet.has(iso));
      heHoras = he.horas; heDias = he.porDia; heValor = valorHEDoPeriodo(he.porDia, t, empresa);
      bruto += heValor;
    }

    // ────── ADIANTAMENTOS (VALES) DO PERÍODO ──────
    // Desconta os vales com data dentro do período da folha, em qualquer regime (diária, semanal, quinzenal, mensal, personalizado).
    // Vale já marcado com descontadoEm não entra de novo. O desconto vai até o bruto; o que faltar fica para a próxima.
    const vales = descontarVales(valesDaFolha(adiantamentos, t.id, periodoIniIso, periodoFimIso), bruto);
    const adiantDesconto = vales.descontado;

    const liquido = Math.max(0, bruto - adiantDesconto); // nunca paga negativo
    return {
      dias, presentes, faltas, atestados, feriados, diaria, salarioFixo,
      diasPagos, diasTotaisPeriodo, diasBase, fatia, bruto, heHoras, heValor, heDias, adiantDesconto, valeRestante: vales.resta, descontosVales: vales.descontos, liquido,
      periodoIni: periodoIniIso, periodoFim: periodoFimIso, admitidoEm: alcance.admitidoEm,
      tipoFolha: tipoRegime, descricaoPeriodo: periodo.descricao, formaCalculo, pagaFeriado, pagaAtestado,
      diaInicio: periodo.diaInicio, diaFim: periodo.diaFim,
      mesInicio: periodo.mesInicio, mesFim: periodo.mesFim,
      anoInicio: periodo.anoInicio, anoFim: periodo.anoFim,
    };
  };

  // Já arquivada: vale a conta que foi paga, e os vales dela não contam de novo. Folha antiga não guardava o dia a dia:
  // o calendário do PDF vem do ponto de hoje.
  const calcular = (t) => {
    const paga = contas[t.id];
    return !paga ? calcularAgora(t) : paga.dias ? paga : { ...calcularAgora(t), ...paga };
  };
  const arquivados = trabFiltro.filter(t => contas[t.id]);
  const aArquivar = trabFiltro.filter(t => !contas[t.id]);
  const tudoArquivado = arquivados.length > 0 && !aArquivar.some(t => calcular(t).bruto > 0);
  // Ponto ou ficha corrigidos depois de arquivar: a tela segue com o valor arquivado e avisa quanto daria hoje
  const mudaram = arquivados.map(t => ({ t, pago: contas[t.id].bruto, hoje: calcularAgora(t).bruto })).filter(x => Math.abs(x.pago - x.hoje) >= 0.01);

  // Salário fixo contado só a partir da admissão: a folha diz por que o valor é menor
  // Mensalista com ciclo bem menor que um mês (entrou agora ou a data da ficha está errada): o salário sai inteiro, como sempre saiu; a tela avisa para conferir
  const notaCicloCurto = c => c.fatia === "1 mês" && c.diasBase < 28 ? <span style={{ color: T.avisoTexto, fontWeight: 700 }}> · ⚠️ ciclo de só {c.diasBase} dia(s) com o salário do mês inteiro: confira o "Último pagamento" na ficha</span> : null;
  const notaAdmissao = c => c.admitidoEm && c.formaCalculo === "mensal_fixo" ? <span style={{ color: T.avisoTexto, fontWeight: 700 }}> · desde a admissão em {dataBr(c.admitidoEm)}</span> : null;

  const totalFolha = trabFiltro.reduce((s, t) => s + calcular(t).liquido, 0);
  const totalAdiantQuinzena = trabFiltro.reduce((s, t) => s + calcular(t).adiantDesconto, 0);
  // Filtra: só mostra quem tem dias pagos, valor a receber (salário fixo) ou adiantamento (evita lista cheia de zeros).
  // "bruto > 0" garante que o colaborador de salário fixo entra na lista e no PDF: o total da tela (soma de todos) e o do PDF batem.
  const trabComMov = trabFiltro.filter(t => { const c = calcular(t); return c.diasPagos > 0 || c.presentes > 0 || c.bruto > 0 || c.adiantDesconto > 0 || c.valeRestante > 0; }); // presentes: admissão errada na ficha zera o salário, mas a pessoa continua à vista

  const exportarPDF = () => {
    // Folha de pagamento (modelo KMZ-PL-001) no padrão dos documentos de saída (src/lib/pdf.js):
    // A4 paisagem, cabeçalho/rodapé do núcleo com os dados da EMPRESA CLIENTE, tabela .quadro paginada por linha.
    // O mesmo modelo atende os 6 regimes (diária, semanal, quinzenal, mensal, personalizado, por ciclo) e o filtro de equipe.
    const ehCiclo = tipoRegime === "ciclo";
    const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const fmt = v => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const fmtDias = v => { const n = Number(v) || 0; return Number.isInteger(n) ? String(n) : n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); };
    const fmtSalario = v => { const n = Number(v) || 0; return Number.isInteger(n) ? n.toLocaleString("pt-BR") : fmt(n); }; // "9.500" (sem centavos quando inteiro: cabe na célula estreita)
    const dd = n => String(n).padStart(2, "0");
    const fbr = iso => { if (!iso) return "—"; const [a, m, d] = String(iso).split("-"); return `${d}/${m}/${a}`; };
    const fbrCurta = iso => { const [, m, d] = String(iso).split("-"); return `${d}/${m}`; };
    // "14/09 a 25/09/2026" (mesmo ano) — cabe numa linha da coluna Período
    const fPeriodo = (ini, fim) => (!ini || !fim) ? "—" : (String(ini).slice(0, 4) === String(fim).slice(0, 4) ? `${fbrCurta(ini)} a ${fbr(fim)}` : `${fbr(ini)} a ${fbr(fim)}`);
    const obraNome = obraId === "todas" ? "Todas as obras" : (obras.find(o => mesmoId(o.id, obraId))?.nome || "—");
    // Obra do colaborador; sem obra (obraId vazio/0) = funcionário indireto do escritório, como na ficha cadastral
    const itens = trabComMov.map(t => ({ t, c: calcular(t), obra: obras.find(o => mesmoId(o.id, obraDeCasa(t)))?.nome || (!obraDeCasa(t) ? "Escritório (indireto)" : "—") }));
    const ehFixo = c => c.formaCalculo === "mensal_fixo" && c.salarioFixo > 0;
    const temFixo = itens.some(({ c }) => ehFixo(c));
    // Feriado nacional pago entra em "dias pagos" sem coluna própria: mostra "+N feriado" sob as presenças para a linha fechar
    const feriadosPagosDe = c => (!ehFixo(c) && c.pagaFeriado && c.feriados > 0 ? c.feriados : 0);
    const temFeriadoPago = itens.some(({ c }) => feriadosPagosDe(c) > 0);

    // Período, regime e data de pagamento conforme o regime escolhido (antes o PDF imprimia sempre
    // dia1–dia2 da quinzena, mesmo em diária/semanal/mensal/personalizado, e nunca a data de pagamento).
    const rot = rotuloDaFolha(itens.map(x => x.c));
    let periodoTxt = rot.periodo, regimeTxt = rot.descricao, pagamentoTxt;
    if (ehCiclo) {
      const datas = [...new Set(itens.map(x => x.c.proxPagamento).filter(Boolean))].sort();
      pagamentoTxt = datas.length === 0 ? "—" : datas.length <= 3 ? datas.map(fbr).join(" · ") : "Conforme o ciclo de cada colaborador";
    } else {
      const pagIso = tipoRegime === "diaria" ? diaPagDiario
        : tipoRegime === "semanal" ? diaPagSemanal
        : tipoRegime === "quinzenal" ? (quinzena === 1 ? diaPagQuinzenal1 : diaPagQuinzenal2)
        : tipoRegime === "mensal" ? diaPagMensal
        : persPagamento;
      pagamentoTxt = /^\d{4}-\d{2}-\d{2}$/.test(pagIso || "") ? fbr(pagIso) : "—";
    }

    // Totais da folha (somatório real das linhas listadas)
    const tot = itens.reduce((s, { c }) => ({
      presentes: s.presentes + (Number(c.presentes) || 0), atestados: s.atestados + (Number(c.atestados) || 0), faltas: s.faltas + (Number(c.faltas) || 0),
      diasPagos: s.diasPagos + (Number(c.diasPagos) || 0), bruto: s.bruto + (Number(c.bruto) || 0), adiant: s.adiant + (Number(c.adiantDesconto) || 0), liquido: s.liquido + (Number(c.liquido) || 0),
    }), { presentes: 0, atestados: 0, faltas: 0, diasPagos: 0, bruto: 0, adiant: 0, liquido: 0 });

    const nCols = ehCiclo ? 13 : 12;
    // Larguras em % (somam 100). Cabeçalhos podem quebrar em duas linhas; nenhum nowrap em coluna de texto.
    const cabecalhoTabela = ehCiclo
      ? `<tr><th style="width:3.5%" class="num">Nº</th><th style="width:12%">Nome</th><th style="width:10.5%">Cargo</th><th style="width:13.5%">Obra</th><th style="width:11%">Período</th><th style="width:6%" class="num">Diária (R$)</th><th style="width:7%" class="num">Presenças</th><th style="width:7%" class="num">Atestados</th><th style="width:5%" class="num">Faltas</th><th style="width:6%" class="num">Dias pagos</th><th style="width:6.5%" class="num">Bruto (R$)</th><th style="width:5.5%" class="num">Vales (R$)</th><th style="width:6.5%" class="num">Líquido (R$)</th></tr>`
      : `<tr><th style="width:3.5%" class="num">Nº</th><th style="width:15%">Nome</th><th style="width:12.5%">Cargo</th><th style="width:16%">Obra</th><th style="width:6.5%" class="num">Diária (R$)</th><th style="width:7%" class="num">Presenças</th><th style="width:7%" class="num">Atestados</th><th style="width:5.5%" class="num">Faltas</th><th style="width:6%" class="num">Dias pagos</th><th style="width:7%" class="num">Bruto (R$)</th><th style="width:6.5%" class="num">Vales (R$)</th><th style="width:7.5%" class="num">Líquido (R$)</th></tr>`;

    const linhas = itens.map(({ t, c, obra }, i) => {
      const fixo = ehFixo(c);
      // Salário fixo: a linha mostra o salário do mês e a fatia dele (16/31 do mês − 1 falta), que é a conta feita; a
      // multiplicação impressa tem que fechar. Folha arquivada antes desta regra (sem fatia): salário ÷ 30 × dias, como foi paga.
      const porFatia = fixo && !!c.fatia;
      const diariaTxt = porFatia ? fmtSalario(c.salarioFixo) : fmt(fixo ? c.salarioFixo / 30 : c.diaria);
      const faltasTxt = c.faltas ? ` − ${fmtDias(c.faltas)} falta${c.faltas > 1 ? "s" : ""}` : "";
      const feriadosPagos = feriadosPagosDe(c);
      const periodoCel = !ehCiclo ? "" : `<td>${c.semAncora
        ? `<span class="txt-alerta">Sem último pagamento</span>`
        : `${fPeriodo(c.periodoIni, c.periodoFim)}${c.proxPagamento && c.proxPagamento !== c.periodoFim ? ` <span class="sub">· paga ${fbrCurta(c.proxPagamento)}</span>` : ""}`}</td>`;
      return `<tr>
        <td class="num">${i + 1}</td>
        <td><b>${esc(t.nome)}</b></td>
        <td>${esc(t.cargo || "—")}${fixo ? ` <span class="sub">· salário fixo</span>` : ""}${fixo && c.admitidoEm ? `<span class="sub linha">admissão em ${fbr(c.admitidoEm)}</span>` : ""}</td>
        <td>${esc(obra)}</td>
        ${periodoCel}
        <td class="num">${diariaTxt}${porFatia ? `<span class="sub linha">por mês</span>` : fixo ? `<span class="sub linha">${fmtSalario(c.salarioFixo)} ÷ 30</span>` : ""}</td>
        <td class="num ${c.presentes > 0 ? "txt-ok" : "txt-cinza"}">${fmtDias(c.presentes)}${feriadosPagos ? `<span class="sub linha">+${fmtDias(feriadosPagos)} feriado${feriadosPagos > 1 ? "s" : ""}</span>` : ""}</td>
        <td class="num ${c.atestados ? "txt-alerta" : "txt-cinza"}">${c.atestados ? fmtDias(c.atestados) : "—"}</td>
        <td class="num ${c.faltas ? "txt-erro" : "txt-cinza"}">${c.faltas ? fmtDias(c.faltas) : "—"}</td>
        <td class="num"><b>${fmtDias(c.diasPagos)}</b>${porFatia ? `<span class="sub linha">${c.fatia}${faltasTxt}</span>` : fixo ? `<span class="sub linha">${c.faltas ? `${fmtDias(c.diasBase)} − ${fmtDias(c.faltas)} falta${c.faltas > 1 ? "s" : ""}` : (c.diasBase === 30 ? "30 avos" : "do período")}</span>` : ""}</td>
        <td class="num">${fmt(c.bruto)}${c.heHoras > 0 ? `<span class="sub linha">com ${String(c.heHoras).replace(".", ",")}h extra</span>` : ""}</td>
        <td class="num${c.adiantDesconto > 0 ? "" : " txt-cinza"}">${c.adiantDesconto > 0 ? "−" + fmt(c.adiantDesconto) : "—"}${c.valeRestante > 0 ? `<span class="sub linha">resta ${fmt(c.valeRestante)}</span>` : ""}</td>
        <td class="num ${c.liquido > 0 ? "txt-ok" : "txt-cinza"}"><b>${fmt(c.liquido)}</b></td>
      </tr>`;
    }).join("");
    const corpoTabela = itens.length === 0
      ? `<tr><td class="vazio" colspan="${nCols}">Sem registros no período: nenhum colaborador com dias pagos ou vale${obraId !== "todas" || equipeFiltro !== "todas" ? " nesta obra/equipe" : ""}.</td></tr>`
      : `${linhas}
        <tr class="total"><td colspan="${ehCiclo ? 6 : 5}">Total da folha · ${itens.length} colaborador${itens.length === 1 ? "" : "es"}</td><td class="num">${fmtDias(tot.presentes)}</td><td class="num">${tot.atestados ? fmtDias(tot.atestados) : "—"}</td><td class="num">${tot.faltas ? fmtDias(tot.faltas) : "—"}</td><td class="num">${fmtDias(tot.diasPagos)}</td><td class="num">${fmt(tot.bruto)}</td><td class="num">${tot.adiant > 0 ? "−" + fmt(tot.adiant) : "—"}</td><td class="num">${fmt(tot.liquido)}</td></tr>`;

    // ════ ANEXO · MEMÓRIA DE CÁLCULO: um mini-calendário por colaborador, 12 por página (4 × 3) ════
    // Usa os MESMOS dias que o cálculo contou (c.dias, gravado em calcular/calcularCiclo): o calendário nunca
    // diverge da linha da folha. Cada cartão leva o Nº da linha da tabela e a conta escrita até o líquido.
    const POR_PAGINA_ANEXO = 12;
    const isoDe = d => `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}`;
    const hojeIso = dataLocalIso();
    const COD = { Presente: ["P", "p"], Meia: ["½", "m"], Falta: ["F", "f"], Atestado: ["A", "a"], Feriado: ["FE", "fe"] };
    const cartaoCalendario = ({ t, c }, i) => {
      const fixo = ehFixo(c);
      const dias = Array.isArray(c.dias) ? c.dias : [];
      let grade = "";
      if (!dias.length) {
        grade = `<div class="cal-vazio">${c.semAncora ? "Sem último pagamento cadastrado: ciclo não definido." : "Sem dias no período."}</div>`;
      } else {
        const mapa = new Map(dias.map(d => [d.iso, d]));
        const ini = new Date(dias[0].iso + "T12:00:00");
        const fim = new Date(dias[dias.length - 1].iso + "T12:00:00");
        const cur = new Date(ini); cur.setDate(cur.getDate() - cur.getDay()); // domingo da 1ª semana
        const ate = new Date(fim); ate.setDate(ate.getDate() + (6 - ate.getDay())); // sábado da última semana
        const semanas = [];
        let semana = [], guarda = 0;
        while (cur <= ate && guarda++ < 500) {
          const iso = isoDe(cur);
          const d = mapa.get(iso);
          const num = cur.getDate();
          // mês marcado no 1º dia do período e em todo dia 1 (período que atravessa meses)
          const mesMarca = d && (iso === dias[0].iso || num === 1) ? `<i>${dd(cur.getMonth() + 1)}</i>` : "";
          if (!d) semana.push(`<td class="cal-fora"><b>${num}</b><span>&nbsp;</span></td>`);
          else if (!d.st && iso > hojeIso) semana.push(`<td class="cal-fut"><b>${num}</b>${mesMarca}<span>&nbsp;</span></td>`);
          else {
            const [cod, cls] = COD[d.st] || ["", "s"];
            semana.push(`<td class="cal-${d.fora ? "nc" : cls}"><b>${num}</b>${mesMarca}${cod ? `<span>${cod}</span>` : `<span class="v">&nbsp;</span>`}</td>`);
          }
          if (cur.getDay() === 6) { semanas.push(semana.join("")); semana = []; }
          cur.setDate(cur.getDate() + 1);
        }
        // até 3 semanas: linhas de 7 mm; mais que isso (mês, personalizado): as semanas dividem a altura livre do cartão
        const curto = semanas.length <= 3;
        semanas.forEach((h, k) => { semanas[k] = curto ? `<tr style="height:7mm">${h}</tr>` : `<tr>${h}</tr>`; });
        grade = `<table class="cal${curto ? "" : " cheia"}"><thead><tr><th>D</th><th>S</th><th>T</th><th>Q</th><th>Q</th><th>S</th><th>S</th></tr></thead><tbody>${semanas.join("")}</tbody></table>`;
      }
      // Conta escrita: a mesma da linha da tabela (diária × dias pagos = bruto; bruto − vales = líquido)
      const partes = [];
      if (fixo) partes.push(`${c.diasBase === 30 && c.tipoFolha === "mensal" ? "30 avos" : `${fmtDias(c.diasBase)} dias do período`} − ${fmtDias(c.faltas || 0)} falta${c.faltas === 1 ? "" : "s"}`);
      else {
        partes.push(`${fmtDias(c.presentes)} pres.`);
        if (c.atestados && c.pagaAtestado) partes.push(`${fmtDias(c.atestados)} atest.`);
        if (c.feriados && c.pagaFeriado) partes.push(`${fmtDias(c.feriados)} fer.`);
      }
      const dPagosTxt = `${fixo ? partes[0] : partes.join(" + ")} = <b>${fmtDias(c.diasPagos)} d</b>`;
      const naoPagos = [];
      if (!fixo && c.atestados && !c.pagaAtestado) naoPagos.push(`${fmtDias(c.atestados)} atest.`);
      if (!fixo && c.feriados && !c.pagaFeriado) naoPagos.push(`${fmtDias(c.feriados)} fer.`);
      const diariaV = fixo ? c.salarioFixo / 30 : c.diaria;
      const contaBase = fixo && c.fatia
        ? `Salário R$ ${fmt(c.salarioFixo)}${c.fatia === "1 mês" ? "" : c.fatia.includes("+") ? ` × (${c.fatia})` : ` × ${c.fatia}`}${c.faltas ? ` − ${fmtDias(c.faltas)} falta${c.faltas > 1 ? "s" : ""} × R$ ${fmt(diariaV)}` : ""}`
        : `${fmtDias(c.diasPagos)} × R$ ${fmt(diariaV)}${fixo ? " (sal. ÷ 30)" : ""}`;
      const periodoCartao = fPeriodo(c.periodoIni, c.periodoFim);
      return `<div class="cal-cartao">
        <div class="cal-topo"><span class="cal-n">Nº ${i + 1}</span><b>${esc(t.nome)}</b></div>
        <div class="cal-sub">${esc(t.cargo || "—")} · ${esc(periodoCartao)}</div>
        <div class="cal-grade">${grade}</div>
        <div class="cal-conta">
          ${fixo ? `<div class="cal-np" style="color:#555b61">Salário fixo: só a falta desconta; dia sem registro é pago.</div>` : ""}
          <div>Dias pagos: ${dPagosTxt}${naoPagos.length ? ` <span class="cal-np">(não pagos: ${naoPagos.join(", ")}${c.faltas && !fixo ? `, ${fmtDias(c.faltas)} falta${c.faltas > 1 ? "s" : ""}` : ""})</span>` : (c.faltas && !fixo ? ` <span class="cal-np">(${fmtDias(c.faltas)} falta${c.faltas > 1 ? "s" : ""} não paga${c.faltas > 1 ? "s" : ""})</span>` : "")}</div>
          <div>${contaBase}${c.heHoras > 0 ? ` + ${c.heHoras.toFixed(1).replace(".", ",")}h extra R$ ${fmt(c.heValor)}` : ""} = <b>R$ ${fmt(c.bruto)}</b>${c.adiantDesconto > 0 ? ` − vales R$ ${fmt(c.adiantDesconto)}` : ""} → líquido <b>R$ ${fmt(c.liquido)}</b></div>
          ${c.valeRestante > 0 ? `<div class="cal-np">Vale maior que o pagamento: restam R$ ${fmt(c.valeRestante)} para a próxima folha.</div>` : ""}
          ${c.heHoras > 0 ? `<div class="cal-np">Hora extra (${adicionalHE(empresa)}%): ${c.heDias.map(d => `${d.iso.slice(8, 10)}/${d.iso.slice(5, 7)} ${String(d.horas).replace(".", ",")}h`).join(" · ")}</div>` : ""}
        </div>
      </div>`;
    };
    const paginasAnexo = [];
    for (let k = 0; k < itens.length; k += POR_PAGINA_ANEXO) paginasAnexo.push(itens.slice(k, k + POR_PAGINA_ANEXO).map((x, j) => cartaoCalendario(x, k + j)).join(""));
    const anexoHTML = !itens.length ? "" : paginasAnexo.map((cartoes, pi) => `<div class="anexo-pag quebra">
        <div class="sec">Anexo · Memória de cálculo dos dias <small>${paginasAnexo.length > 1 ? `folha ${pi + 1} de ${paginasAnexo.length} do anexo · ` : ""}Nº = linha da tabela de apuração</small></div>
        <div class="cal-legenda"><span class="cal-p">P</span> presente <span class="cal-m">½</span> meia diária (0,5) <span class="cal-f">F</span> falta <span class="cal-a">A</span> atestado <span class="cal-fe">FE</span> feriado nacional <span class="cal-s">&nbsp;</span> sem registro (diarista: não pago) <span class="cal-fut">&nbsp;</span> dia ainda por vir <span class="cal-fora">&nbsp;</span> fora do período${ehCiclo ? ` <span class="cal-nc">&nbsp;</span> fim de semana (não entra no ciclo)` : ""}</div>
        <div class="cal-grid">${cartoes}</div>
      </div>`).join("");

    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>Folha de Pagamento</title>
    <style>
      ${KM_PDF_PAGE_CSS}
      ${KM_PDF_CSS}
      @page { size: A4 landscape; margin: 10mm 12mm; }
      /* Específico da folha. Sem prefixo de body: o visualizador só aproveita o conteúdo interno do body, não a classe dele. (Nunca escrever tags entre sinais de menor/maior aqui: o visualizador localiza o body por expressão regular.) */
      .sub { font-size: 6.5pt; color: #555b61; font-weight: 400; } /* complemento pequeno na célula: salário fixo, data de pagamento do ciclo */
      .sub.linha { display: block; white-space: normal; line-height: 1.2; margin-top: 1px; } /* sob o número (célula .num é nowrap): "salário ÷ 30", "+1 feriado", "30 dias" */
      .quadro th.num { white-space: normal; } /* cabeçalho de coluna numérica à direita, mas pode quebrar em duas linhas (o .num do núcleo é nowrap, só para números) */
      .quadro.compacto td { padding: 2px 4px; } /* 12-13 colunas: linhas mais densas */
      .km-assinaturas { margin-top: 4px; }
      .km-assinaturas .ass { margin-top: 24px; }
      /* Anexo: 12 cartões por página (4 colunas × 3 linhas), cada página um bloco inteiro */
      .anexo-pag { break-inside: avoid; page-break-inside: avoid; }
      .anexo-pag .sec { margin-top: 0; }
      .cal-legenda { font-size: 6.5pt; color: #555b61; margin: 0 0 4px; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 4px; }
      .cal-legenda span { display: inline-block; min-width: 11px; text-align: center; border: 1px solid #e2e2de; border-radius: 2px; font-weight: 700; font-size: 6pt; padding: 0 2px; margin-left: 6px; }
      .cal-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-rows: 51mm; gap: 2.5mm; }
      .cal-cartao { border: 1px solid #e2e2de; border-radius: 3px; padding: 1.5mm 2mm; display: flex; flex-direction: column; min-width: 0; overflow: hidden; background: #fff; break-inside: avoid; page-break-inside: avoid; }
      .cal-topo { font-size: 7.5pt; line-height: 1.15; color: #1b1b1b; max-height: 2.3em; overflow: hidden; overflow-wrap: anywhere; }
      .cal-n { display: inline-block; background: #1b1b1b; color: #fff; font-size: 6pt; font-weight: 700; border-radius: 2px; padding: 0 3px; margin-right: 4px; vertical-align: 1px; }
      .cal-sub { font-size: 6pt; color: #555b61; line-height: 1.2; margin: 0.5mm 0 1mm; overflow-wrap: anywhere; }
      .cal-grade { flex: 1 1 0; min-height: 0; display: flex; }
      .cal.cheia { height: 100%; }
      .cal { width: 100%; align-self: flex-start; border-collapse: separate; border-spacing: 1px; table-layout: fixed; }
      .cal th { font-size: 5.5pt; color: #555b61; font-weight: 700; text-align: center; padding: 0; height: 2.6mm; line-height: 1; }
      .cal td { border: 1px solid #e2e2de; border-radius: 1.5px; font-size: 5.5pt; line-height: 1; text-align: center; vertical-align: middle; padding: 0; position: relative; color: #2a2f33; }
      .cal td b { font-weight: 600; display: block; }
      .cal td i { position: absolute; top: 0; right: 1px; font-style: normal; font-size: 4pt; color: #555b61; }
      .cal td span { display: block; font-weight: 800; font-size: 6pt; }
      .cal-vazio { font-size: 7pt; color: #9a5b00; margin: auto; text-align: center; }
      .cal-p { background: #eaf7ef; color: #007a3a; } .cal td.cal-p span { color: #007a3a; }
      .cal-m { background: #f0f1f2; color: #454b51; } .cal td.cal-m span { color: #454b51; }
      .cal-f { background: #fdeeef; color: #b3202c; } .cal td.cal-f span { color: #b3202c; }
      .cal-a { background: #fdf6e8; color: #9a5b00; } .cal td.cal-a span { color: #9a5b00; }
      .cal-fe { background: #f0f1f2; color: #555b61; } .cal td.cal-fe span { color: #555b61; }
      .cal-s { background: #fff; }
      .cal-fora { background: #f0f1f2; color: #b4b4ae !important; border-color: #f0f1f2 !important; }
      .cal-fut { background: #fff; color: #b4b4ae; border-style: dashed !important; }
      .cal-nc { background: repeating-linear-gradient(135deg, #f0f1f2 0 2px, #e2e2de 2px 4px); color: #8b9096; }
      .cal td.cal-nc span { text-decoration: line-through; }
      .cal td span.v { text-decoration: none; }
      .cal-conta { font-size: 6pt; line-height: 1.3; color: #2a2f33; border-top: 1px solid #eeeeea; margin-top: 1mm; padding-top: 0.8mm; }
      .cal-conta b { color: #1b1b1b; }
      .cal-np { color: #b3202c; }
    </style></head><body class="folha">
      ${gerarHeaderHTML({ tipo: "Folha de Pagamento", periodo: periodoTxt, empresa, subtitulo: regimeTxt, info_extra: "Modelo KMZ-PL-001" })}
      <div class="grade-dados g4">
        <div><span class="rotulo">Data de pagamento</span><b>${esc(pagamentoTxt)}</b></div>
        <div><span class="rotulo">Obra</span><b>${esc(obraNome)}</b></div>
        <div><span class="rotulo">Equipe de pagamento</span><b>${esc(nomeEquipe(equipeFiltro))}</b></div>
        <div><span class="rotulo">Colaboradores na folha</span><b>${itens.length}</b></div>
      </div>
      <div class="sec">Apuração por colaborador <small>${ehCiclo ? "ciclo de cada colaborador a partir do último pagamento" : "presenças do período · líquido = bruto − vales"}</small></div>
      <table class="quadro compacto"><thead>${cabecalhoTabela}</thead><tbody>${corpoTabela}</tbody></table>
      <div class="nota">Presenças = dias presentes (meia diária = 0,5) · Atestados e feriados nacionais pagos conforme o cadastro de cada colaborador${temFeriadoPago ? " (\"+N feriado\" = feriados pagos, somados aos dias pagos)" : ""} · Faltas não pagas · Vales = adiantamentos do período, descontados do líquido.${itens.some(({ c }) => c.heHoras > 0) ? " · Hora extra = horas lançadas no fechamento do dia, acima da jornada, com o adicional configurado em Sistema → Empresa." : ""}${temFixo ? " · Salário fixo (CLT): bruto = fatia do mês pelos dias corridos do período (mês inteiro = salário cheio), menos as faltas a 1/30 cada; a presença não altera o valor." : ""}${ehCiclo ? " · Por ciclo: período de cada colaborador a partir do último pagamento, só seg–sex (semanal = 5 dias úteis, quinzenal = 10, mensal = até o dia de pagamento)." : ""}</div>
      ${gerarAssinaturasHTML({ empresa, assinantes: [{ nome: empresa?.responsavel || "", cargo: "Responsável pela folha" }, { nome: "", cargo: "Conferência / aprovação" }] })}
      ${anexoHTML}
      ${gerarFooterHTML({ empresa, documento: "Folha de Pagamento · KMZ-PL-001" })}
    </body></html>`;
    abrirOuBaixarHTML(html, `Folha-Pagamento-${ehCiclo ? "ciclo" : tipoRegime}${equipeFiltro !== "todas" ? "-" + nomeEquipe(equipeFiltro).replace(/\s+/g, "") : ""}-${dataLocalIso()}.html`);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Folha de Pagamento" sub={`${meses[mes]}/${ano} · ${tipoRegime.charAt(0).toUpperCase() + tipoRegime.slice(1)}`} onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>

        {/* ════ 4 BOTÕES DE TIPO DE FOLHA (escolha simples) ════ */}
        <div style={{ background: T.superficie, borderRadius: 14, padding: 12, marginBottom: 10, boxShadow: T.sombra }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, color: T.texto3, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 8 }}>Tipo da folha</div>
          {/* Escritório: os 6 tipos numa linha só (chips); celular: 2 colunas como sempre */}
          <div style={{ display: "grid", gridTemplateColumns: escritorio ? "repeat(6, minmax(140px, 1fr))" : "1fr 1fr", gap: 6 }}>
            {[
              { k: "diaria", l: "Diária", d: "1 dia específico" },
              { k: "semanal", l: "Semanal", d: "7 dias corridos" },
              { k: "quinzenal", l: "Quinzenal", d: "15 dias" },
              { k: "mensal", l: "Mensal", d: "Mês completo" },
              { k: "personalizado", l: "Personalizado", d: "Você escolhe o período" },
              { k: "ciclo", l: "Por ciclo", d: "Sexta a sexta, por colaborador" },
            ].map(opt => (
              <button
                key={opt.k}
                onClick={() => setTipoRegime(opt.k)}
                aria-pressed={tipoRegime === opt.k}
                style={{
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: tipoRegime === opt.k ? `1px solid ${T.acentoBorda}` : `1px solid ${T.borda}`,
                  background: tipoRegime === opt.k ? T.acentoFundo : T.superficie,
                  color: T.titulo,
                  fontWeight: 700,
                  cursor: "pointer",
                  textAlign: "left",
                  fontFamily: "inherit",
                  transition: "background .15s, border-color .15s",
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: tipoRegime === opt.k ? T.acento : T.titulo }}>{opt.l}</div>
                <div style={{ fontSize: 10.5, fontWeight: 500, marginTop: 3, color: T.texto2 }}>{opt.d}</div>
              </button>
            ))}
          </div>
        </div>

        {/* ════ MÊS / ANO ════ */}
        <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          <select value={mes} onChange={e => setMes(parseInt(e.target.value))} style={{ ...selS, flex: 2, marginBottom: 0 }}>
            {meses.map((m, i) => <option key={i} value={i}>{m}</option>)}
          </select>
          <select value={ano} onChange={e => setAno(parseInt(e.target.value))} style={{ ...selS, flex: 1, marginBottom: 0 }}>
            {[ano - 1, ano, ano + 1].map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>

        {/* ════ CAMPOS DE DATA DE PAGAMENTO (variam conforme tipo escolhido) ════ */}
        {tipoRegime === "diaria" && (
          <div style={{ background: T.superficie, borderRadius: 12, padding: 12, marginBottom: 10, border: "1px solid #007a3a15" }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "#007a3a", letterSpacing: 1, marginBottom: 6 }}>📅 DIA DA FOLHA DIÁRIA</div>
            <input
              type="date"
              value={diaPagDiario}
              onChange={e => e.target.value && setDiaPagDiario(e.target.value)}
              style={{ ...dateS, marginBottom: 6 }}
            />
            <div style={{ fontSize: 11, color: T.texto2, lineHeight: 1.5 }}>
              💡 Folha calculada apenas para esse dia específico. Use para pagar diária avulsa.
            </div>
          </div>
        )}

        {tipoRegime === "semanal" && (
          <div style={{ background: T.superficie, borderRadius: 12, padding: 12, marginBottom: 10, border: "1px solid #00924615" }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: T.texto3, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 8 }}>Último dia da semana (data de pagamento)</div>
            <input
              type="date"
              value={diaPagSemanal}
              onChange={e => e.target.value && setDiaPagSemanal(e.target.value)}
              style={{ ...dateS, marginBottom: 6 }}
            />
            <div style={{ fontSize: 11, color: T.texto2, lineHeight: 1.5 }}>
              💡 Calcula os 7 dias anteriores (inclusive) ao dia escolhido. Ex: pagamento toda sexta-feira.
            </div>
          </div>
        )}

        {tipoRegime === "quinzenal" && (
          <>
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              {[1, 2].map(q => (
                <button key={q} aria-pressed={quinzena === q} onClick={() => setQuinzena(q)} style={{ flex: 1, padding: "10px 8px", borderRadius: 10, border: `1px solid ${quinzena === q ? T.acentoBorda : T.borda}`, cursor: "pointer", background: quinzena === q ? T.acentoFundo : T.superficie, color: quinzena === q ? T.acento : T.titulo, fontWeight: 700, fontSize: 13, boxShadow: T.sombra }}>
                  {q}ª Quinzena<br/><span style={{ fontSize: 10, opacity: 0.8 }}>{q === 1 ? "01-15" : `16-${ultimoDia}`}</span>
                </button>
              ))}
            </div>
            <div style={{ background: T.superficie, borderRadius: 12, padding: 12, marginBottom: 10, border: `1px solid ${GOLD}15` }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: T.texto3, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 8 }}>DATA DE PAGAMENTO DA {quinzena}ª QUINZENA</div>
              <input
                type="date"
                value={quinzena === 1 ? diaPagQuinzenal1 : diaPagQuinzenal2}
                onChange={e => quinzena === 1 ? setDiaPagQuinzenal1(e.target.value) : setDiaPagQuinzenal2(e.target.value)}
                style={{ ...dateS, marginBottom: 6 }}
              />
              <div style={{ fontSize: 11, color: T.texto2, lineHeight: 1.5 }}>
                Período calculado: {quinzena === 1 ? "dia 01 ao 15" : `dia 16 ao ${ultimoDia}`}. Data informada será exibida na folha.
              </div>
            </div>
          </>
        )}

        {tipoRegime === "mensal" && (
          <div style={{ background: T.superficie, borderRadius: 12, padding: 12, marginBottom: 10, border: "1px solid #555b6115" }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: T.texto3, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 8 }}>Data de pagamento do mês</div>
            <input
              type="date"
              value={diaPagMensal}
              onChange={e => setDiaPagMensal(e.target.value)}
              style={{ ...dateS, marginBottom: 6 }}
            />
            <div style={{ fontSize: 11, color: T.texto2, lineHeight: 1.5 }}>
              Período calculado: mês inteiro ({meses[mes]}/{ano}, dia 1 ao {ultimoDia}). Data informada será exibida na folha.
            </div>
          </div>
        )}

        {tipoRegime === "personalizado" && (
          <div style={{ background: T.superficie, borderRadius: 12, padding: 12, marginBottom: 10, border: "1px solid #9a5b0030" }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "#9a5b00", letterSpacing: 1, marginBottom: 6 }}>⚙️ PERÍODO PERSONALIZADO</div>

            <label style={{ fontSize: 10, color: T.texto2, fontWeight: 700, display: "block", marginBottom: 2 }}>DATA INICIAL</label>
            <input
              type="date"
              value={persInicio}
              onChange={e => setPersInicio(e.target.value)}
              style={{ ...dateS }}
            />

            <label style={{ fontSize: 10, color: T.texto2, fontWeight: 700, display: "block", marginBottom: 2 }}>DATA FINAL</label>
            <input
              type="date"
              value={persFim}
              onChange={e => setPersFim(e.target.value)}
              style={{ ...dateS }}
            />

            <label style={{ fontSize: 10, color: T.texto2, fontWeight: 700, display: "block", marginBottom: 2 }}>DATA DE PAGAMENTO</label>
            <input
              type="date"
              value={persPagamento}
              onChange={e => setPersPagamento(e.target.value)}
              style={{ ...dateS, marginBottom: 6 }}
            />
            {persInicio && persFim ? (
              <div style={{ background: T.avisoFundo, borderRadius: 6, padding: "6px 8px", fontSize: 11, color: T.avisoTexto, lineHeight: 1.4 }}>
                ✓ Período: <b>{new Date(persInicio + "T12:00:00").toLocaleDateString("pt-BR")}</b> até <b>{new Date(persFim + "T12:00:00").toLocaleDateString("pt-BR")}</b>
                {(() => {
                  const ini = new Date(persInicio + "T12:00:00");
                  const fim = new Date(persFim + "T12:00:00");
                  const dias = Math.round((fim - ini) / (1000 * 60 * 60 * 24)) + 1;
                  return dias > 0 ? <span> · <b>{dias} dia{dias > 1 ? "s" : ""}</b></span> : <span style={{ color: RED }}> · ⚠️ Data final deve ser depois da inicial</span>;
                })()}
              </div>
            ) : (
              <div style={{ fontSize: 11, color: T.texto2, lineHeight: 1.5 }}>
                💡 Use para quinzenas atípicas (ex: dia 18 ao 29), períodos de empreitada ou qualquer intervalo livre.
              </div>
            )}
          </div>
        )}

        {/* ════ BANNER DE FERIADOS NO PERÍODO ════ */}
        {tipoRegime !== "ciclo" && (() => {
          const p = calcularPeriodo();
          const feriadosNoPeriodo = [];
          const adicionarSe = (dia, m, a) => {
            const iso = `${a}-${String(m + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
            const f = feriadoEm(iso);
            if (f) feriadosNoPeriodo.push({ data: iso, ...f });
          };
          // Dia a dia, como o cálculo: num período de três meses os feriados do meio também aparecem
          const fim = new Date(p.anoFim, p.mesFim, p.diaFim, 12);
          let guarda = 0; // a mesma do cálculo: enquanto se digita, o ano passa por 0202 e seriam 1.800 anos de feriados
          for (const d = new Date(p.anoInicio, p.mesInicio, p.diaInicio, 12); d <= fim && guarda++ < 400; d.setDate(d.getDate() + 1)) adicionarSe(d.getDate(), d.getMonth(), d.getFullYear());
          if (feriadosNoPeriodo.length === 0) return null;
          return (
            <div style={{ background: T.avisoFundo, borderRadius: 12, padding: 12, marginBottom: 10, border: `1px solid ${GOLD}30` }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: T.avisoTexto, letterSpacing: 1, marginBottom: 6 }}>🎉 FERIADO(S) NESTE PERÍODO</div>
              {feriadosNoPeriodo.map(f => {
                const [a, m, d] = f.data.split("-");
                return (
                  <div key={f.data} style={{ fontSize: 12, /* texto corrido dentro da caixa de aviso: T.texto lê nos dois temas */ color: T.texto, marginBottom: 3, display: "flex", justifyContent: "space-between" }}>
                    <span>{f.emoji} <b>{f.nome}</b></span>
                    <span style={{ color: f.tipo === "nacional" && !ehFimDeSemana(f.data) ? T.sucessoTexto : T.texto3, fontSize: 10, fontWeight: 700, alignSelf: "center" }}>
                      {d}/{m} • {ehFimDeSemana(f.data) ? "FIM DE SEMANA" : f.tipo === "nacional" ? "NACIONAL" : "FACULTATIVO"}
                    </span>
                  </div>
                );
              })}
              <div style={{ fontSize: 10, color: T.avisoTexto, marginTop: 6, lineHeight: 1.4 }}>
                ℹ️ Feriado nacional em dia de semana entra como dia pago para quem tem "Feriado nacional: Paga" na ficha (padrão: salário fixo recebe, diarista não). No fim de semana não soma dia. Facultativo segue o ponto lançado.
              </div>
            </div>
          );
        })()}

        {/* Equipe de pagamento: cada equipe recebe num dia — filtra para gerar a folha dela */}
        {(() => {
          const grupos = [...new Set(daObra.map(equipeDe))].sort((a, b) => (a === "sem") - (b === "sem") || a.localeCompare(b));
          if (!grupos.some(g => g !== "sem")) return null;
          const fmtD = iso => iso ? new Date(iso + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "";
          // Dia de pagamento da equipe = data mais comum entre os ciclos dos membros
          const diaDaEquipe = g => {
            const cont = {};
            daObra.filter(t => equipeDe(t) === g).forEach(t => { const p = calcularCiclo(t).proxPagamento; if (p) cont[p] = (cont[p] || 0) + 1; });
            return Object.entries(cont).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
          };
          const chip = (g, n, sub) => {
            const ativo = equipeFiltro === g;
            return (
              <button key={g} type="button" aria-pressed={ativo} onClick={() => setEquipeFiltro(g)} style={{
                flex: "1 1 0", minWidth: 96, padding: "8px 10px", borderRadius: 10, cursor: "pointer", textAlign: "left", fontFamily: "inherit",
                background: ativo ? T.acentoFundo : T.superficie, color: ativo ? T.acento : T.titulo, border: `1.5px solid ${ativo ? T.acentoBorda : T.borda}`,
              }}>
                <div style={{ fontSize: 13, fontWeight: 800 }}>{nomeEquipe(g)} <span style={{ fontWeight: 600, opacity: 0.7 }}>· {n}</span></div>
                {sub && <div style={{ fontSize: 10, opacity: 0.8, marginTop: 1 }}>{sub}</div>}
              </button>
            );
          };
          return (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: T.texto3, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 8 }}>Equipe de pagamento</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {chip("todas", daObra.length, "")}
                {grupos.map(g => {
                  const dia = tipoRegime === "ciclo" ? diaDaEquipe(g) : "";
                  return chip(g, daObra.filter(t => equipeDe(t) === g).length, dia ? `paga ${fmtD(dia)}` : "");
                })}
              </div>
            </div>
          );
        })()}

        <select value={obraId} onChange={e => setObraId(normId(e.target.value))} style={{ ...selS, marginBottom: 12 }}>
          <option value="todas">Todas as obras</option>
          {obras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
        </select>

        <section style={{ background: T.superficie, border: `1px solid ${T.borda}`, borderRadius: 14, padding: "18px 20px", marginBottom: 12, boxShadow: T.sombra }}>
          <div style={{ fontSize: 10.5, letterSpacing: "0.1em", textTransform: "uppercase", color: T.texto3, fontWeight: 700 }}>Total da folha {tipoRegime}{equipeFiltro !== "todas" ? ` · ${nomeEquipe(equipeFiltro)}` : ""} (líquido)</div>
          <div style={{ fontFamily: DISPLAY_FONT, fontSize: 32, fontWeight: 800, letterSpacing: "-0.025em", color: T.titulo, lineHeight: 1.05, marginTop: 6, fontVariantNumeric: "tabular-nums" }}><span style={{ fontSize: 17, fontWeight: 700, color: T.texto2 }}>R$ </span>{totalFolha.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</div>
          <div style={{ fontSize: 12, color: T.texto2, marginTop: 6, fontWeight: 600 }}>{trabFiltro.length} {trabFiltro.length === 1 ? "trabalhador" : "trabalhadores"} · {tipoRegime === "ciclo" ? "ciclo por colaborador" : (() => {
            const p = calcularPeriodo();
            if (p.mesInicio === p.mesFim) return `${p.diaFim - p.diaInicio + 1} dias`;
            return `${p.diaInicio}/${p.mesInicio + 1} a ${p.diaFim}/${p.mesFim + 1}`;
          })()}</div>
          {totalAdiantQuinzena > 0 && (
            <div style={{ fontSize: 12, color: T.texto2, marginTop: 10, paddingTop: 10, borderTop: `1px solid ${T.borda}`, fontWeight: 600 }}>
              Adiantamentos descontados: <b style={{ color: T.titulo, fontVariantNumeric: "tabular-nums" }}>R$ {totalAdiantQuinzena.toFixed(2)}</b>
            </div>
          )}
        </section>

        {tipoRegime !== "ciclo" && (<>
        {arquivados.length > 0 && (
          <div style={{ background: T.sucessoFundo, color: T.sucessoTexto, borderRadius: 10, padding: "10px 14px", fontSize: 12, lineHeight: 1.5, marginBottom: 12 }}>
            ✅ <b>{tudoArquivado ? "Esta folha já foi arquivada." : `${arquivados.length} pessoa(s) já estão em folha arquivada deste período.`}</b> O valor mostrado é o que foi arquivado. Para refazer, remova a folha em Histórico de Folhas.
            {mudaram.length > 0 && (
              <div style={{ color: T.avisoTexto, marginTop: 6 }}>
                ⚠️ Pelo ponto e pela ficha de hoje, o bruto seria outro: {mudaram.slice(0, 5).map(x => `${x.t.nome} R$ ${x.hoje.toFixed(2)} (arquivado R$ ${x.pago.toFixed(2)})`).join(" · ")}{mudaram.length > 5 ? ` e mais ${mudaram.length - 5}` : ""}. Se já foi pago, não precisa mexer.
              </div>
            )}
          </div>
        )}
        {/* ESCRITÓRIO: tabela densa com todas as colunas (dados já calculados em calcular(t)) */}
        {escritorio ? (
          <Tabela
            style={{ marginBottom: 12 }}
            vazio="Sem dias trabalhados nesta quinzena."
            linhas={trabComMov.map(t => ({ id: t.id, t, c: calcular(t) }))}
            colunas={[
              { chave: "nome", titulo: "Nome", render: l => <span style={{ display: "block", whiteSpace: "normal", maxWidth: 190, lineHeight: 1.3, fontWeight: 700, color: T.titulo }}>{l.t.nome}</span> },
              { chave: "cargo", titulo: "Cargo", render: l => <span style={{ display: "block", whiteSpace: "normal", maxWidth: 190, padding: "5px 0", lineHeight: 1.3, color: T.texto2 }}>{l.t.cargo}{l.c.formaCalculo === "mensal_fixo" && <span style={{ color: T.roxoTexto, fontWeight: 700 }}> · Salário fixo</span>}{notaAdmissao(l.c)}</span> },
              { chave: "presentes", titulo: "Presenças", alinhar: "right", render: l => String(l.c.presentes).replace(".", ",") },
              { chave: "faltas", titulo: "Faltas", alinhar: "right", render: l => <span style={{ color: l.c.faltas > 0 ? RED : T.texto3, fontWeight: l.c.faltas > 0 ? 700 : 400 }}>{l.c.faltas}</span> },
              { chave: "atestados", titulo: "Atestados", alinhar: "right", render: l => l.c.atestados },
              { chave: "feriados", titulo: "Feriados", alinhar: "right", render: l => <span style={{ color: l.c.feriados > 0 ? T.avisoTexto : T.texto3, fontWeight: l.c.feriados > 0 ? 700 : 400 }}>{l.c.feriados}</span> },
              { chave: "vale", titulo: "Vale", alinhar: "right", render: l => l.c.adiantDesconto > 0 || l.c.valeRestante > 0 ? <span style={{ color: ORANGE, fontWeight: 700 }}>R$ {l.c.adiantDesconto.toFixed(2)}{l.c.valeRestante > 0 && <span style={{ display: "block", fontSize: 10 }}>resta R$ {l.c.valeRestante.toFixed(2)}</span>}</span> : <span style={{ color: T.texto3 }}>—</span> },
              { chave: "diaria", titulo: "Diária", alinhar: "right", render: l => l.c.formaCalculo === "mensal_fixo" ? <span>R$ {l.c.salarioFixo.toFixed(2)}<span style={{ display: "block", fontSize: 10, color: T.texto3 }}>por mês</span></span> : `R$ ${l.c.diaria.toFixed(2)}` },
              { chave: "liquido", titulo: "Líquido", alinhar: "right", render: l => <span style={{ fontWeight: 800, color: GREEN }}>R$ {l.c.liquido.toFixed(2)}</span> },
            ]}
          />
        ) : (
        <div style={{ background: T.superficie, borderRadius: 12, overflow: "hidden", boxShadow: T.sombra, marginBottom: 12 }}>
          <div style={{ background: NAVY, color: "#fff", padding: "8px 12px", fontSize: 11, fontWeight: 700, display: "grid", gridTemplateColumns: "1fr 40px 70px 80px", gap: 6 }}>
            <span>Nome / Cargo</span><span style={{ textAlign: "center" }}>Dias</span><span style={{ textAlign: "right" }}>Diária</span><span style={{ textAlign: "right" }}>Líquido</span>
          </div>
          {trabComMov.length === 0 && <div style={{ padding: 20, textAlign: "center", color: T.texto3, fontSize: 13 }}>Sem dias trabalhados nesta quinzena.</div>}
          {trabComMov.map(t => {
            const c = calcular(t);
            return (
              <div key={t.id} style={{ padding: "8px 12px", borderBottom: `1px solid ${T.borda}`, display: "grid", gridTemplateColumns: "1fr 40px 70px 80px", gap: 6, alignItems: "center", fontSize: 12 }}>
                <div>
                  <div style={{ fontWeight: 700, color: T.titulo, fontSize: 12 }}>{t.nome}</div>
                  <div style={{ fontSize: 10, color: T.texto2 }}>{t.cargo}{notaAdmissao(c)}{c.feriados > 0 && <span style={{ color: GOLD, fontWeight: 700 }}> • 🎉 {c.feriados} feriado{c.feriados > 1 ? "s" : ""}</span>}{(c.adiantDesconto > 0 || c.valeRestante > 0) && <span style={{ color: ORANGE, fontWeight: 700 }}> • Vale R$ {c.adiantDesconto.toFixed(2)}{c.valeRestante > 0 ? ` (resta R$ ${c.valeRestante.toFixed(2)})` : ""}</span>}{c.formaCalculo === "mensal_fixo" && <span style={{ color: T.roxoTexto, fontWeight: 700 }}> • Salário fixo</span>}</div>
                </div>
                <div style={{ textAlign: "center", fontWeight: 800, color: T.titulo }}>{c.diasPagos}</div>
                <div style={{ textAlign: "right", color: T.texto2, fontSize: 11 }}>R$ {c.formaCalculo === "mensal_fixo" ? `${c.salarioFixo.toLocaleString("pt-BR")}/mês` : c.diaria.toFixed(2)}</div>
                <div style={{ textAlign: "right", fontWeight: 800, color: GREEN, fontSize: 13 }}>R$ {c.liquido.toFixed(2)}</div>
              </div>
            );
          })}
        </div>
        )}

        <div style={{ background: T.infoFundo, borderRadius: 10, padding: "10px 14px", fontSize: 11, color: T.infoTexto, marginBottom: 8 }}>
          <b>Regime atual:</b> {tipoRegime === "diaria" ? "Diária (1 dia específico)" : tipoRegime === "semanal" ? "Semanal (7 dias)" : tipoRegime === "quinzenal" ? `${quinzena}ª Quinzena (${dia1}-${dia2}/${mes + 1})` : tipoRegime === "mensal" ? "Mensal (mês completo)" : (persInicio && persFim ? `Personalizado (${new Date(persInicio + "T12:00:00").toLocaleDateString("pt-BR")} - ${new Date(persFim + "T12:00:00").toLocaleDateString("pt-BR")})` : "Personalizado (defina as datas acima)")}. Faltas não pagam. Atestado e feriado: conforme a ficha de cada pessoa (salário fixo recebe por padrão). Adiantamentos descontados no fechamento.
        </div>

        {/* km-chips: no escritório os dois botões ficam lado a lado, com largura automática */}
        <div className="km-chips">
        <Btn label="EXPORTAR FOLHA EM PDF" color={GOLD} onClick={exportarPDF} />

        <Btn label={tudoArquivado ? "✅ Folha arquivada no histórico" : "📥 Arquivar esta folha no histórico"} color={T.superficie} text={T.contorno} disabled={tudoArquivado} style={{ marginTop: escritorio ? 0 : 8, border: `1.5px solid ${tudoArquivado ? T.borda : T.contorno}`, boxShadow: "none", textTransform: "none", letterSpacing: 0 }} onClick={() => {
          // Só quem ainda não está em folha arquivada deste período: repetir a pessoa dobrava o pagamento dela no histórico
          const itens = aArquivar.map(t => {
            const c = calcular(t);
            return { trabId: normId(t.id), nome: t.nome, cargo: t.cargo, ...c };
          });
          // Rótulo e período do regime escolhido. Antes o histórico recebia sempre a janela da
          // quinzena e era exibido como "Nª quinzena", mesmo numa folha semanal ou por ciclo.
          const rot = rotuloDaFolha(itens);
          const periodo = rot.periodo;
          const deFora = arquivados.length ? `\n\n${arquivados.length} pessoa(s) já estão em folha arquivada deste período e ficam de fora desta.` : "";
          if (!confirm(`Salvar folha — ${rot.descricao} (${periodo})${equipeFiltro !== "todas" ? " — " + nomeEquipe(equipeFiltro) : ""} no histórico?${deFora}`)) return;
          const idFolha = Date.now();
          onSalvarFolha({
            id: idFolha, mes, ano, quinzena, periodo,
            regime: rot.regime, descricao: rot.descricao,
            obraId: obraId === "todas" ? null : normId(obraId),
            equipe: equipeFiltro === "todas" ? null : equipeFiltro,
            itens, totalLiquido: itens.reduce((s, i) => s + i.liquido, 0), totalAdiant: itens.reduce((s, i) => s + i.adiantDesconto, 0),
            ts: Date.now(),
          });
          // Anota nos vales quanto saiu nesta folha: quem zerou fica descontado, o que faltou passa para a próxima
          const descontos = itens.flatMap(i => i.descontosVales || []);
          if (descontos.length > 0 && onMarcarValesDescontados) {
            onMarcarValesDescontados(descontos, { descontadoEm: new Date().toLocaleDateString("pt-BR"), folhaId: idFolha, folhaPeriodo: periodo });
          }
          setSalvoAviso(true);
          setTimeout(() => setSalvoAviso(false), 3000);
        }} />
        </div>

        {salvoAviso && (
          <div style={{ background: T.sucessoFundo, color: GREEN, borderRadius: 8, padding: "8px 12px", fontSize: 12, fontWeight: 600, marginTop: 8, textAlign: "center" }}>
            ✅ Folha salva no histórico!
          </div>
        )}
        </>)}

        {tipoRegime === "ciclo" && (
          <>
            <div style={{ background: T.infoFundo, border: "1px solid #006b3330", borderRadius: 12, padding: "10px 14px", fontSize: 11, color: T.infoTexto, marginBottom: 10, lineHeight: 1.5 }}>
              🔁 <b>Folha por ciclo:</b> cada colaborador fecha conforme o regime dele (semanal = 5 dias úteis · quinzenal = 10), contando só seg–sex a partir do <b>último pagamento</b>. Salário fixo recebe por dias corridos, e os vales contam também no fim de semana. Ao pagar, toque em <b>"Marcar pago"</b> que o ciclo avança sozinho. Configure regime e último pagamento na ficha de cada um (Equipe › trabalhador).
            </div>
            <div style={{ background: T.superficie, borderRadius: 12, overflow: "hidden", boxShadow: T.sombra, marginBottom: 12 }}>
              {trabFiltro.map(t => {
                const c = calcular(t);
                const fmt = iso => iso ? new Date(iso + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "—";
                return (
                  <div key={t.id} style={{ padding: "10px 12px", borderBottom: `1px solid ${T.borda}`, fontSize: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, color: T.titulo }}>{t.nome}</div>
                        <div style={{ fontSize: 10, color: T.texto2 }}>{t.cargo} • {t.equipe ? `Equipe ${t.equipe} • ` : ""}{(t.tipoFolha || "quinzenal") === "semanal" ? "Semanal" : t.tipoFolha === "mensal" ? `Mensal (dia ${t.diaPagamentoMes || 5})` : "Quinzenal"} • R$ {t.formaCalculo === "mensal_fixo" ? `${(numeroBR(t.salarioFixo) || 0).toFixed(2)}/mês` : `${(numeroBR(t.diaria) || 0).toFixed(2)}/dia`}</div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <div style={{ fontWeight: 800, color: GREEN, fontSize: 14 }}>R$ {c.liquido.toFixed(2)}</div>
                        <div style={{ fontSize: 10, color: T.texto2 }}>{c.diasPagos} dia(s) pago(s)</div>
                      </div>
                    </div>
                    {c.semAncora ? (
                      <div style={{ background: T.avisoFundo, color: T.avisoTexto, borderRadius: 6, padding: "5px 8px", marginTop: 6, fontSize: 11 }}>
                        ⚠️ Sem âncora. Defina o "Último pagamento" na ficha desse colaborador para abrir o ciclo.
                      </div>
                    ) : (
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6, gap: 8 }}>
                        <div style={{ fontSize: 11, color: T.texto2 }}>
                          Período: <b>{fmt(c.periodoIni)}</b> a <b>{fmt(c.periodoFim)}</b>{notaAdmissao(c)}{notaCicloCurto(c)} • {c.presentes}P {c.faltas}F{c.atestados > 0 ? ` ${c.atestados}A` : ""}{c.adiantDesconto > 0 || c.valeRestante > 0 ? ` • vale R$ ${c.adiantDesconto.toFixed(2)}` : ""}{c.valeRestante > 0 ? ` (resta R$ ${c.valeRestante.toFixed(2)} para o próximo)` : ""}
                        </div>
                        <button onClick={() => {
                          const nVales = c.descontosVales.length, semPonto = diasSemPonto(c);
                          if (!confirm(`Marcar ${t.nome} como PAGO até ${fmt(c.proxPagamento)} (líquido R$ ${c.liquido.toFixed(2)})?\n\nO próximo ciclo começa no dia seguinte.${nVales ? `\n${nVales} vale(s) deste ciclo (R$ ${c.adiantDesconto.toFixed(2)}) ficam marcados como descontados.${c.valeRestante > 0 ? ` Restam R$ ${c.valeRestante.toFixed(2)} para o próximo pagamento.` : ""}` : ""}${semPonto ? `\n\n⚠️ ${semPonto} dia(s) deste ciclo estão sem ponto. Depois de marcar pago, eles não entram em nenhum outro ciclo.` : ""}`)) return;
                          onMarcarPago && onMarcarPago(t, c.proxPagamento);
                          // Sem isto o vale ficava "não descontado" e era descontado DE NOVO ao
                          // arquivar a folha do mês: o mesmo adiantamento saía duas vezes do líquido.
                          marcarValesDoCiclo(c, t);
                        }} style={{ background: GREEN, color: "#fff", border: "none", borderRadius: 8, padding: "6px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>✓ Marcar pago</button>
                      </div>
                    )}
                  </div>
                );
              })}
              {trabFiltro.length === 0 && <div style={{ padding: 20, textAlign: "center", color: T.texto3 }}>Nenhum trabalhador.</div>}
            </div>
          <Btn label={equipeFiltro !== "todas" ? `📄 GERAR FOLHA — ${nomeEquipe(equipeFiltro).toUpperCase()}` : "📄 EXPORTAR FOLHA EM PDF"} color={GOLD} onClick={exportarPDF} />
          {/* Fechar a equipe inteira: marca todos como pagos na data do ciclo de cada um */}
          {equipeFiltro !== "todas" && (() => {
            const pagaveis = trabFiltro.map(t => ({ t, c: calcular(t) })).filter(x => !x.c.semAncora && x.c.proxPagamento);
            if (!pagaveis.length) return null;
            const fmtD = iso => new Date(iso + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
            const total = pagaveis.reduce((s, x) => s + x.c.liquido, 0);
            const datas = [...new Set(pagaveis.map(x => x.c.proxPagamento))].sort();
            const semCiclo = trabFiltro.length - pagaveis.length;
            const totalVales = pagaveis.reduce((n, x) => n + (x.c.descontosVales || []).length, 0);
            const semPonto = pagaveis.filter(x => diasSemPonto(x.c) > 0).map(x => x.t.nome);
            return (
              <Btn label={`✓ Marcar ${nomeEquipe(equipeFiltro)} como paga (${pagaveis.length}) · ${datas.map(fmtD).join(", ")}`} color={GREEN} style={{ marginTop: 8, textTransform: "none", letterSpacing: 0 }} onClick={() => {
                const aviso = `Marcar ${nomeEquipe(equipeFiltro)} como PAGA?\n\n${pagaveis.length} pessoa(s) · líquido R$ ${total.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}\nPagamento: ${datas.map(fmtD).join(", ")}${semCiclo ? `\n\n${semCiclo} sem "último pagamento" ficam de fora.` : ""}\n\nGere o PDF antes: depois de marcar, o ciclo de cada um avança para o próximo período${totalVales ? ` e ${totalVales} vale(s) ficam marcados como descontados` : ""}.${semPonto.length ? `\n\n⚠️ Com dia sem ponto neste ciclo: ${semPonto.slice(0, 6).join(", ")}${semPonto.length > 6 ? ` e mais ${semPonto.length - 6}` : ""}. Depois de marcar, esses dias não entram em nenhum outro ciclo.` : ""}`;
                if (!confirm(aviso)) return;
                pagaveis.forEach(({ t, c }) => {
                  onMarcarPago && onMarcarPago(t, c.proxPagamento);
                  marcarValesDoCiclo(c, t);
                });
              }} />
            );
          })()}
          </>
        )}
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   MOVIMENTAÇÃO DE PESSOAL (com aprovação do gestor)
════════════════════════════════════ */

// Nome e período da folha no histórico: o que o arquivamento gravou. Folha salva pela versão anterior não tem
// a descrição e gravava sempre a janela da quinzena: diária, semanal e mensal saem do período que está nos itens.
const MESES_PT = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const REGIME_HIST = { diaria: "Diária (1 dia)", semanal: "Semanal (7 dias)", mensal: "Mensal", personalizado: "Personalizado" };
const itemHist = f => f?.descricao ? null : (f?.itens || []).find(i => i?.periodoIni && i.periodoFim && REGIME_HIST[i.tipoFolha]);
const periodoHist = f => {
  const i = itemHist(f);
  return !i ? f?.periodo : i.periodoIni === i.periodoFim ? dataBr(i.periodoIni) : `${dataBr(i.periodoIni)} a ${dataBr(i.periodoFim)}`;
};
const rotuloHist = f => f?.descricao || REGIME_HIST[itemHist(f)?.tipoFolha]
  || `${f?.quinzena}ª quinzena de ${MESES_PT[f?.mes] || "?"}/${f?.ano}`;

export function TelaHistFolha({ obras, trabalhadores, folhasSalvas, onBack, onRemover }) {
  const escritorio = !!useEscritorio(); // escritório: lista em Tabela; celular: cartões de sempre
  const [busca, setBusca] = useState("");

  const meses = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

  const lista = [...folhasSalvas].sort((a, b) => b.ts - a.ts).filter(f => {
    if (!busca) return true;
    const txt = `${rotuloHist(f)} ${meses[f.mes]} ${f.ano} ${periodoHist(f) || ""}`.toLowerCase();
    return txt.includes(busca.toLowerCase());
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <KMHeader title="Histórico de Folhas" sub="Pagamentos salvos" onBack={onBack} />
      <div style={{ flex: 1, overflowY: "auto", background: T.fundo, padding: 14 }}>
        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="🔍 Buscar por mês ou ano..." style={inputS} />

        {lista.length === 0 && (
          <div style={{ background: T.superficie, borderRadius: 12, padding: 30, textAlign: "center", color: T.texto3 }}>
            📋 Nenhuma folha salva ainda.<br/>
            <span style={{ fontSize: 11 }}>Use o botão "Salvar Folha" na tela de Folha de Pagamento.</span>
          </div>
        )}

        {escritorio && lista.length > 0 && (
          <Tabela
            linhas={lista}
            colunas={[
              { chave: "folha", titulo: "Folha", render: f => <span style={{ fontWeight: 700, color: T.titulo }}>{rotuloHist(f)}</span> },
              { chave: "periodo", titulo: "Período", render: periodoHist },
              { chave: "equipe", titulo: "Equipe", render: f => f.equipe ? (f.equipe === "sem" ? "Sem equipe" : `Equipe ${f.equipe}`) : "—" },
              { chave: "trab", titulo: "Trab.", alinhar: "right", render: f => f.itens?.length || 0 },
              { chave: "faltas", titulo: "Faltas", alinhar: "right", render: f => f.itens?.reduce((s, i) => s + i.faltas, 0) || 0 },
              { chave: "vales", titulo: "Vales", alinhar: "right", render: f => f.totalAdiant > 0 ? <span style={{ color: RED, fontWeight: 700 }}>R$ {f.totalAdiant.toFixed(2)}</span> : "—" },
              { chave: "liquido", titulo: "Líquido pago", alinhar: "right", render: f => <span style={{ fontWeight: 800, color: GREEN }}>R$ {f.totalLiquido.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</span> },
              { chave: "salvo", titulo: "Salvo em", render: f => <span style={{ color: T.texto2 }}>{new Date(f.ts).toLocaleString("pt-BR")}</span> },
              { chave: "acao", titulo: "", alinhar: "right", largura: 48, render: f => (
                <button className="km-botao-remover" type="button" title="Remover folha" onClick={e => { e.stopPropagation(); confirmar(`Remover a folha ${rotuloHist(f)} (${periodoHist(f)})? Os vales descontados nela voltam a ficar em aberto.`, () => { onRemover(f.id); }); }} style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}><IconeLixeira /></button>
              ) },
            ]}
          />
        )}

        {!escritorio && lista.map(f => (
          <div key={f.id} style={{ background: T.superficie, borderRadius: 12, padding: "12px 14px", marginBottom: 8, boxShadow: T.sombra, borderLeft: `4px solid ${GREEN}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 }}>
              <div>
                <div style={{ fontWeight: 800, color: T.titulo, fontSize: 14 }}>📅 {rotuloHist(f)}</div>
                <div style={{ fontSize: 11, color: T.texto2 }}>Período: {periodoHist(f)}{f.equipe ? ` • ${f.equipe === "sem" ? "Sem equipe" : "Equipe " + f.equipe}` : ""}</div>
                <div style={{ fontSize: 10, color: T.texto2, marginTop: 2 }}>Salvo em {new Date(f.ts).toLocaleString("pt-BR")}</div>
              </div>
              <button title="Remover" className="km-botao-remover" onClick={() => { confirmar(`Remover a folha ${rotuloHist(f)} (${periodoHist(f)})? Os vales descontados nela voltam a ficar em aberto.`, () => { onRemover(f.id); }); }} style={{ background: "transparent", border: `1px solid ${T.borda2}`, color: T.texto3, cursor: "pointer", padding: "6px 9px", borderRadius: 8, lineHeight: 0, touchAction: "manipulation" }}><IconeLixeira /></button>
            </div>
            <div style={{ display: "flex", gap: 6, fontSize: 11, marginBottom: 6 }}>
              <span style={{ background: T.sucessoFundo, color: GREEN, padding: "3px 8px", borderRadius: 6, fontWeight: 700 }}>👷 {f.itens?.length || 0} trab.</span>
              <span style={{ background: T.avisoFundo, color: ORANGE, padding: "3px 8px", borderRadius: 6, fontWeight: 700 }}>📌 {f.itens?.reduce((s, i) => s + i.faltas, 0) || 0} faltas</span>
              {f.totalAdiant > 0 && <span style={{ background: T.erroFundo, color: RED, padding: "3px 8px", borderRadius: 6, fontWeight: 700 }}>💸 R$ {f.totalAdiant.toFixed(2)}</span>}
            </div>
            <div style={{ background: T.superficie2, border: `1px solid ${T.borda}`, borderRadius: 10, padding: "11px 14px" }}>
              <div style={{ fontSize: 10, letterSpacing: "0.09em", textTransform: "uppercase", color: T.texto3, fontWeight: 700 }}>Total líquido pago</div>
              <div style={{ fontFamily: DISPLAY_FONT, fontSize: 21, fontWeight: 800, letterSpacing: "-0.02em", color: T.titulo, marginTop: 4, fontVariantNumeric: "tabular-nums" }}><span style={{ fontSize: 13, fontWeight: 700, color: T.texto2 }}>R$ </span>{f.totalLiquido.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</div>
            </div>
          </div>
        ))}
      </div>
      <KMFooter />
    </div>
  );
}

/* ════════════════════════════════════
   DIAGNÓSTICO — testar cada botão do app
════════════════════════════════════ */
