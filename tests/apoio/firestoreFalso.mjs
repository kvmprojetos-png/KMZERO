/* Firestore em memória para testes de tela: um "servidor" (Map caminho → documento) e UM aparelho com cache,
   fila offline e avisos onSnapshot com os mesmos metadados do SDK (fromCache e hasPendingWrites).
   Cobre só o que o app usa. O outro aparelho é simulado mexendo direto no servidor (gravar/apagar). */
const clone = v => (v === undefined ? undefined : structuredClone(v));
export const nuvem = { servidor: new Map(), cache: new Map(), pendente: new Map(), fila: [], ouvintes: new Set(), online: true, recusa: () => false };

const sincronizar = () => { if (nuvem.online) nuvem.cache = new Map(nuvem.servidor); };
const visao = () => {
  const v = new Map(nuvem.cache);
  nuvem.pendente.forEach((d, c) => (d === null ? v.delete(c) : v.set(c, d)));
  return v;
};
const passa = (f, d) => f.op === 'or' ? f.filtros.some(x => passa(x, d)) : f.op === 'in' ? f.valor.includes(d[f.campo]) : d[f.campo] === f.valor;
const docSnap = (caminho, dados) => ({ id: caminho.split('/').pop(), ref: { caminho }, exists: () => dados !== undefined, data: () => clone(dados), metadata: { hasPendingWrites: nuvem.pendente.has(caminho), fromCache: !nuvem.online } });
const listar = (alvo, base) => [...base].filter(([c, d]) => c.startsWith(alvo.caminho + '/') && !c.slice(alvo.caminho.length + 1).includes('/') && alvo.filtros.every(f => passa(f, d))).map(([c, d]) => docSnap(c, d));

function avisar(o) {
  if (!nuvem.ouvintes.has(o)) return;
  const fromCache = !nuvem.online;
  let snap, dados, meta;
  if (o.alvo.filtros) {
    const docs = listar(o.alvo, visao());
    snap = { docs, size: docs.length, empty: !docs.length, metadata: { fromCache, hasPendingWrites: docs.some(d => d.metadata.hasPendingWrites) } };
    dados = JSON.stringify(docs.map(d => [d.id, d.data()]));
    meta = JSON.stringify([fromCache, docs.map(d => d.metadata.hasPendingWrites)]);
  } else {
    snap = docSnap(o.alvo.caminho, visao().get(o.alvo.caminho));
    dados = JSON.stringify(snap.data()); meta = JSON.stringify(snap.metadata);
  }
  if (dados === o.dados && (meta === o.meta || !o.metadados)) return;
  Object.assign(o, { dados, meta });
  o.cb(snap);
}
const avisarTodos = () => [...nuvem.ouvintes].forEach(avisar);

function confirmar({ ops, resolve, reject }) {
  const recusado = ops.some(o => nuvem.recusa(o.caminho, o.dados));
  if (!recusado) ops.forEach(o => (o.dados === null ? nuvem.servidor.delete(o.caminho) : nuvem.servidor.set(o.caminho, clone(o.dados))));
  ops.forEach(o => { if (nuvem.pendente.get(o.caminho) === o.dados) nuvem.pendente.delete(o.caminho); });
  sincronizar();
  recusado ? reject(Object.assign(new Error('recusado'), { code: 'permission-denied' })) : resolve();
  setTimeout(avisarTodos, 0); // no SDK quem gravou fica sabendo antes, e o aviso da escuta sai logo depois
}
const gravarLote = ops => new Promise((resolve, reject) => {
  ops.forEach(o => nuvem.pendente.set(o.caminho, o.dados));
  avisarTodos();
  const envio = { ops, resolve, reject };
  nuvem.online ? setTimeout(confirmar, 1, envio) : nuvem.fila.push(envio); // sem internet a promessa fica esperando, como no SDK
});

// ── o outro aparelho e a rede ──
export const outroAparelho = {
  gravar(caminho, dados) { nuvem.servidor.set(caminho, clone(dados)); sincronizar(); avisarTodos(); },
  apagar(caminho) { nuvem.servidor.delete(caminho); sincronizar(); avisarTodos(); },
};
export function rede(ligada) {
  nuvem.online = ligada;
  if (ligada) { sincronizar(); nuvem.fila.splice(0).forEach(confirmar); }
  avisarTodos();
}
export const idsNoServidor = colecao => [...nuvem.servidor.keys()].filter(c => c.startsWith(colecao + '/')).map(c => c.slice(colecao.length + 1)).sort();

const SEM_CAMPO = '__deleteField__';
const mesclado = (atual, mudou) => Object.fromEntries(Object.entries({ ...atual, ...mudou }).filter(([, v]) => v !== SEM_CAMPO));

// ── a parte do SDK que o app importa ──
export const sdk = {
  getFirestore: () => ({}),
  collection: (_, ...p) => ({ caminho: p.join('/'), filtros: [] }),
  doc: (_, ...p) => ({ caminho: p.join('/') }),
  where: (campo, op, valor) => ({ campo, op, valor }),
  or: (...filtros) => ({ op: 'or', filtros }),
  query: (base, ...f) => ({ ...base, filtros: [...base.filtros, ...f] }),
  onSnapshot(alvo, ...resto) {
    const opcoes = typeof resto[0] === 'function' ? {} : resto.shift();
    const o = { alvo, cb: resto[0], metadados: !!opcoes.includeMetadataChanges };
    nuvem.ouvintes.add(o);
    setTimeout(avisar, 1, o);
    return () => nuvem.ouvintes.delete(o);
  },
  getDoc: async r => docSnap(r.caminho, visao().get(r.caminho)),
  getDocsFromServer: async alvo => {
    if (!nuvem.online) throw Object.assign(new Error('offline'), { code: 'unavailable' });
    return { docs: listar(alvo, nuvem.servidor) };
  },
  getCountFromServer: async alvo => ({ data: () => ({ count: listar(alvo, nuvem.servidor).length }) }),
  setDoc: (r, dados) => gravarLote([{ caminho: r.caminho, dados: clone(dados) }]),
  deleteField: () => SEM_CAMPO,
  // Só altera o que já existe: documento que não está no servidor é recusado, como no SDK
  updateDoc: (r, mudou) => nuvem.servidor.has(r.caminho) ? gravarLote([{ caminho: r.caminho, dados: mesclado(visao().get(r.caminho), clone(mudou)) }])
    : Promise.reject(Object.assign(new Error('não existe'), { code: 'not-found' })),
  // Lê direto do servidor e grava tudo junto; sem internet falha na hora (não entra na fila), como no SDK
  async runTransaction(_, fazer) {
    if (!nuvem.online) throw Object.assign(new Error('offline'), { code: 'unavailable' });
    const ops = [];
    const r = await fazer({
      get: async ref => docSnap(ref.caminho, nuvem.servidor.get(ref.caminho)),
      set: (ref, dados) => ops.push([ref.caminho, () => clone(dados)]),
      update: (ref, dados) => ops.push([ref.caminho, () => mesclado(nuvem.servidor.get(ref.caminho), clone(dados))]),
    });
    const prontos = ops.map(([caminho, dados]) => [caminho, dados()]);
    if (prontos.some(([caminho, dados]) => nuvem.recusa(caminho, dados))) throw Object.assign(new Error('recusado'), { code: 'permission-denied' });
    prontos.forEach(([caminho, dados]) => nuvem.servidor.set(caminho, dados));
    sincronizar(); avisarTodos();
    return r;
  },
  deleteDoc: r => gravarLote([{ caminho: r.caminho, dados: null }]),
  writeBatch() {
    const ops = [];
    return { set: (r, dados) => ops.push({ caminho: r.caminho, dados: clone(dados) }), delete: r => ops.push({ caminho: r.caminho, dados: null }), commit: () => gravarLote(ops) };
  },
};
