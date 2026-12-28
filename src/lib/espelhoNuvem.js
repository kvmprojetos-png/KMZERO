import { normalizarColecao } from "./ids.js";

/* ─────────────────────────────────────────────────────────────────────────────
   Presenças, pedidos e RDOs só sobem por ação do usuário (não usam useSyncColecao)
   e desciam só SOMANDO: o que era apagado num aparelho continuava nos outros, e
   aprovar um pedido apagado o criava de novo. Aqui fica a parte pura que descobre
   o que foi apagado na nuvem e aplica isso na lista local, sem tocar no que só
   existe neste aparelho.
   ───────────────────────────────────────────────────────────────────────────── */

/* Só some do aparelho o que o SERVIDOR já teve e deixou de ter:
   - confirmado = documento visto sem gravação pendente (no servidor ou no cache dele);
   - registro ainda não enviado, ou recusado pela nuvem, nunca foi confirmado: fica;
   - resposta do cache (sem internet) nunca apaga nada. */
export function criarRastreio(iniciais = []) {
  const confirmados = new Set((iniciais || []).map(String));
  return {
    confirmados: () => [...confirmados],
    receber(ids, pendentes = [], doCache = false) {
      const atuais = new Set(ids), espera = new Set(pendentes), sumiram = [];
      let mudou = false;
      if (!doCache) confirmados.forEach(id => { if (!atuais.has(id)) sumiram.push(id); });
      sumiram.forEach(id => { confirmados.delete(id); mudou = true; });
      atuais.forEach(id => { if (!espera.has(id) && !confirmados.has(id)) { confirmados.add(id); mudou = true; } });
      return { sumiram, mudou };
    },
  };
}

/* Lista sem os registros apagados na nuvem. Sem nada a tirar, devolve a MESMA lista. */
export function semRemovidos(lista, sumiram = []) {
  if (!sumiram.length || !Array.isArray(lista)) return lista;
  const fora = new Set(sumiram.map(String));
  return lista.some(x => fora.has(String(x?.id))) ? lista.filter(x => !fora.has(String(x?.id))) : lista;
}

/* Pedidos: a nuvem vence no mesmo id (ex.: aprovação do escritório). Mais novo primeiro.
   Sem nada novo, devolve a MESMA lista. */
export function mesclarPedidosDaNuvem(loc, nuvem, sumiram = []) {
  const lista = semRemovidos(Array.isArray(loc) ? loc : [], sumiram);
  const porId = new Map(lista.map(p => [String(p.id), p]));
  let mudou = lista !== loc;
  normalizarColecao("pedidos", Array.isArray(nuvem) ? nuvem : []).forEach(n => {
    const id = String(n.id);
    if (porId.has(id) && JSON.stringify(porId.get(id)) === JSON.stringify(n)) return;
    porId.set(id, n);
    mudou = true;
  });
  if (!mudou) return loc;
  return [...porId.values()].sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
}

/* Presenças: { "AAAA-MM-DD": { trabId: status } }. O documento da nuvem é "AAAA-MM-DD_trabId".
   Sem nada novo, devolve o MESMO objeto. */
export function mesclarPresencasDaNuvem(historico, docs, sumiram = []) {
  const novo = { ...(historico || {}) }, copiados = new Set();
  let mudou = false;
  const dia = d => {
    if (!copiados.has(d)) { novo[d] = { ...(novo[d] || {}) }; copiados.add(d); }
    mudou = true;
    return novo[d];
  };
  sumiram.forEach(id => {
    const corte = String(id).indexOf("_"), d = String(id).slice(0, corte), trabId = String(id).slice(corte + 1);
    if (corte < 1 || !novo[d] || !(trabId in novo[d])) return;
    delete dia(d)[trabId];
    if (!Object.keys(novo[d]).length) { delete novo[d]; copiados.delete(d); }
  });
  (Array.isArray(docs) ? docs : []).forEach(p => {
    if (!p?.data || p.trabId === undefined || p.trabId === null) return;
    if (novo[p.data]?.[p.trabId] !== p.status) dia(p.data)[p.trabId] = p.status;
  });
  return mudou ? novo : historico;
}
