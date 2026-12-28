/* Saída com cópia verificável e limpeza do aparelho. Este módulo não envia
   backups para lugar algum e nunca interpreta o clique em baixar como prova de
   que o arquivo foi salvo: a confirmação pertence à pessoa, na interface. */
import { filtrarCachePermitido } from "./permissoesDados.js";
export const CHAVE_LIMPEZA_PENDENTE = "_kmzero_limpeza_pendente";
const NOME_TRAVA = "kmzero-cache-sessao-v2";
const META_BACKUP = "kmzero-saida-v1";
let liberarCompartilhada = null;
let compartilhadaFinalizada = null;

function storagePadrao() { return globalThis.localStorage; }
function validarEmpresa(empresaId) {
  if (typeof empresaId !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(empresaId) || empresaId === "demo") {
    throw new Error("Empresa inválida para a saída segura.");
  }
  return empresaId;
}
function serializarEstavel(valor) {
  if (Array.isArray(valor)) return `[${valor.map(serializarEstavel).join(",")}]`;
  if (valor && typeof valor === "object") return `{${Object.keys(valor).sort().map(k => `${JSON.stringify(k)}:${serializarEstavel(valor[k])}`).join(",")}}`;
  return JSON.stringify(valor);
}
async function assinatura(valor) {
  const bytes = new TextEncoder().encode(serializarEstavel(valor));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function lerChavesEmpresa(empresaId, storage) {
  const prefixo = `${validarEmpresa(empresaId)}_`;
  const dados = {};
  for (let i = 0; i < storage.length; i++) {
    const chave = storage.key(i);
    if (chave?.startsWith(prefixo)) dados[chave] = storage.getItem(chave);
  }
  return dados;
}
async function lerEstado(empresaId, opcoes) {
  const storage = opcoes.storage || storagePadrao();
  const lerAnexos = opcoes.lerAnexos || (async id => (await import("./fileStore.js")).listarAnexosLocais(id));
  const anexos = await lerAnexos(empresaId); // Falha de leitura não significa banco vazio.
  // Cópias guardadas na abertura (ajustarCacheComCopia) entram no backup, na assinatura e na limpeza.
  const copias = [...await (opcoes.lerCopias || lerCopiasPermissoes)(empresaId), ...lerCopiasReserva(storage, empresaId)];
  return { dados: lerChavesEmpresa(empresaId, storage), anexos, copias };
}

/* Reserva da cópia de abertura no localStorage, quando o IndexedDB falha: guarda a primeira
   (o cache da versão anterior) e a mais recente. Confere relendo. */
const CHAVE_COPIA_RESERVA = "__copiaPermissoes";
function lerCopiasReserva(storage, empresaId) {
  try {
    const v = JSON.parse(storage.getItem(`${empresaId}${CHAVE_COPIA_RESERVA}`) || "[]");
    return Array.isArray(v) ? v : [v];
  } catch { return [{ id: `${empresaId}:reserva-ilegivel`, bruto: storage.getItem(`${empresaId}${CHAVE_COPIA_RESERVA}`) }]; }
}
function guardarCopiaReserva(storage, empresaId, copia) {
  try {
    const atuais = lerCopiasReserva(storage, empresaId).filter(c => c?.id !== copia.id);
    const texto = JSON.stringify(atuais.length ? [atuais[0], copia] : [copia]);
    storage.setItem(`${empresaId}${CHAVE_COPIA_RESERVA}`, texto);
    return storage.getItem(`${empresaId}${CHAVE_COPIA_RESERVA}`) === texto;
  } catch { return false; }
}
function resumoSimples(texto) { // FNV-1a 32 bits, só para o id da cópia
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) { h ^= texto.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `fnv${h.toString(16).padStart(8, "0")}`;
}

export function donoCacheLocal(empresaId, storage = storagePadrao()) {
  return storage.getItem(`${validarEmpresa(empresaId)}__donoCacheUid`) || null;
}
export function marcarDonoCacheLocal(empresaId, uid, storage = storagePadrao()) {
  if (!uid || typeof uid !== "string") throw new Error("Sessão sem identificação.");
  storage.setItem(`${validarEmpresa(empresaId)}__donoCacheUid`, uid);
}

/* Não apaga automaticamente valores removidos pelas novas permissões: eles
   podem conter edições offline ainda únicas. O coordenador só aplica depois
   de resguardar a cópia anterior por um fluxo autorizado de recuperação. */
export function higienizarCachePermissoes(perfil, { empresaId = perfil?.empresaId, storage = storagePadrao(), aplicar = false, copiaAnteriorConfirmada = false, tolerarInvalidos = false } = {}) {
  const estado = lerChavesEmpresa(empresaId, storage);
  const prefixo = `${empresaId}_`;
  const valores = {};
  for (const [chave, bruto] of Object.entries(estado)) {
    const nome = chave.slice(prefixo.length);
    if (nome.startsWith("_") || nome === "usuarioLogado") continue;
    try { valores[nome] = JSON.parse(bruto); }
    catch {
      // Na abertura, um valor antigo fora do formato não pode travar o aparelho: fica intacto
      // (store.get já o ignora). A saída segura continua exigindo tudo legível.
      if (tolerarInvalidos) continue;
      throw new Error("Cache local inválido. Preserve os dados antes de alterar suas permissões.");
    }
  }
  const trabalhadores = valores.trabalhadores?.length ? filtrarCachePermitido(perfil, "trabalhadores", valores.trabalhadores) || [] : null;
  const permitidos = {};
  const chavesRestritas = [];
  for (const [nome, valor] of Object.entries(valores)) {
    permitidos[nome] = filtrarCachePermitido(perfil, nome, valor, trabalhadores);
    if (serializarEstavel(permitidos[nome]) !== serializarEstavel(valor)) chavesRestritas.push(nome);
  }
  if (aplicar && chavesRestritas.length && !copiaAnteriorConfirmada) throw new Error("É necessário resguardar os dados anteriores com uma pessoa autorizada antes de remover conteúdo do cache.");
  if (aplicar) for (const nome of chavesRestritas) storage.setItem(prefixo + nome, JSON.stringify(permitidos[nome]));
  return { ok: chavesRestritas.length === 0 || aplicar, chavesRestritas, permitidos, aplicado: aplicar };
}

/* Abertura sem travar. O cliente anterior (até 05/10/2026) guardava as coleções
   completas em todo aparelho, então quase todo cache antigo difere do que o perfil
   vê agora — e o aparelho de quem não é dono ficava parado sem saída. Em vez de
   parar a abertura: guarda uma cópia integral das chaves afetadas no IndexedDB
   DESTE aparelho (nada sai dele), confere relendo e só então grava o mesmo filtro
   que a leitura (store.get) já aplica. Gravações pendentes do Firestore ficam na
   fila do próprio SDK e não são tocadas. Sem cópia confirmada, nada é alterado. */
export const COPIAS_PERMISSOES = Object.freeze({ banco: "kmzero-copias-permissoes", loja: "copias", tipo: "kmzero-copia-permissoes-v1" });

function abrirBancoCopias(idb) {
  return new Promise((resolve, reject) => {
    if (!idb) { reject(new Error("Este navegador não tem onde guardar a cópia de segurança dos dados do aparelho.")); return; }
    const req = idb.open(COPIAS_PERMISSOES.banco, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(COPIAS_PERMISSOES.loja)) req.result.createObjectStore(COPIAS_PERMISSOES.loja, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Não foi possível abrir o armazenamento da cópia de segurança."));
    req.onblocked = () => reject(new Error("Feche as outras abas do KMZERO e tente novamente."));
  });
}

const pedido = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error || new Error("Falha no armazenamento da cópia de segurança."));
});
const transacao = tx => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error || new Error("A cópia de segurança não foi gravada."));
  tx.onabort = () => reject(tx.error || new Error("A cópia de segurança não foi gravada (armazenamento cheio?)."));
});
const MAX_COPIAS_POR_PESSOA = 10;
// Lê e apaga na MESMA transação, dentro do retorno da leitura (sem await no meio).
function apagarOnde(banco, escolher) {
  const tx = banco.transaction(COPIAS_PERMISSOES.loja, "readwrite");
  const loja = tx.objectStore(COPIAS_PERMISSOES.loja);
  const req = loja.getAll();
  req.onsuccess = () => { for (const c of escolher(req.result || [])) loja.delete(c.id); };
  return transacao(tx);
}

export async function gravarCopiaPermissoes(copia, { idb = globalThis.indexedDB } = {}) {
  const banco = await abrirBancoCopias(idb);
  try {
    // Pede ao navegador para não descartar este armazenamento sob pressão de espaço.
    try { await globalThis.navigator?.storage?.persist?.(); } catch { /* opcional */ }
    const tx = banco.transaction(COPIAS_PERMISSOES.loja, "readwrite");
    tx.objectStore(COPIAS_PERMISSOES.loja).put(copia);
    await transacao(tx);
    const lida = await pedido(banco.transaction(COPIAS_PERMISSOES.loja, "readonly").objectStore(COPIAS_PERMISSOES.loja).get(copia.id));
    if (!lida || serializarEstavel(lida.chaves) !== serializarEstavel(copia.chaves)) throw new Error("A cópia de segurança não pôde ser conferida.");
    // Limite por pessoa: fica a mais antiga (o cache da versão anterior) e as mais recentes.
    await apagarOnde(banco, todas => {
      const minhas = todas.filter(c => c.empresaId === copia.empresaId && c.uid === copia.uid)
        .sort((a, b) => String(a.criadoEm).localeCompare(String(b.criadoEm)));
      return minhas.length > MAX_COPIAS_POR_PESSOA ? minhas.slice(1, minhas.length - (MAX_COPIAS_POR_PESSOA - 1)).filter(c => c.id !== copia.id) : [];
    });
    return true;
  } finally { try { banco.close(); } catch { /* já fechado */ } }
}

/* Leitura para backup/assinatura. Sem IndexedDB (testes em Node) não há cópia possível. */
export async function lerCopiasPermissoes(empresaId, { idb = globalThis.indexedDB } = {}) {
  if (!idb) return [];
  const banco = await abrirBancoCopias(idb);
  try {
    const todas = await pedido(banco.transaction(COPIAS_PERMISSOES.loja, "readonly").objectStore(COPIAS_PERMISSOES.loja).getAll());
    return todas.filter(c => c.empresaId === empresaId).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  } finally { try { banco.close(); } catch { /* já fechado */ } }
}

export async function apagarCopiasPermissoes(empresaId, { idb = globalThis.indexedDB } = {}) {
  if (!idb) return;
  const banco = await abrirBancoCopias(idb);
  try { await apagarOnde(banco, todas => todas.filter(c => c.empresaId === empresaId)); }
  finally { try { banco.close(); } catch { /* já fechado */ } }
}

export async function ajustarCacheComCopia(perfil, { empresaId = perfil?.empresaId, storage = storagePadrao(), gravarCopia = gravarCopiaPermissoes, agora = () => Date.now() } = {}) {
  try {
    validarEmpresa(empresaId);
    const higiene = higienizarCachePermissoes(perfil, { empresaId, storage, tolerarInvalidos: true });
    if (higiene.ok) return { ok: true, chaves: [] };
    const prefixo = `${empresaId}_`;
    const chaves = Object.fromEntries(higiene.chavesRestritas.map(nome => [nome, storage.getItem(prefixo + nome)]));
    const uid = perfil?.firebaseUid || perfil?.id || null;
    const quando = agora();
    // Id pelo conteúdo: abrir de novo com o mesmo cache regrava a mesma cópia em vez de acumular.
    let conteudo;
    try { conteudo = (await assinatura(chaves)).slice(0, 24); }
    catch { conteudo = resumoSimples(serializarEstavel(chaves)); } // aparelho sem crypto.subtle
    const copia = {
      id: `${empresaId}:${uid}:${conteudo}`, tipo: COPIAS_PERMISSOES.tipo, empresaId, uid,
      perfil: { perfil: perfil?.perfil ?? null, obraId: perfil?.obraId ?? null, acessos: perfil?.acessos ?? null },
      criadoEm: new Date(quando).toISOString(), chaves,
    };
    try { await gravarCopia(copia); }
    catch (erroIdb) {
      // IndexedDB indisponível ou cheio (visto em iPhones): reserva no localStorage da empresa,
      // sob "_" (fora do filtro), que entra no backup e some no "Sair e limpar" como as outras.
      if (!guardarCopiaReserva(storage, empresaId, copia)) throw erroIdb;
    }
    // Outra aba mexeu no cache durante a cópia: não grava nada (a próxima abertura copia de novo).
    for (const [nome, bruto] of Object.entries(chaves)) {
      if (storage.getItem(prefixo + nome) !== bruto) throw new Error("Os dados do aparelho mudaram durante a cópia. Toque em Conferir novamente.");
    }
    // Só as chaves copiadas, com o filtro calculado sobre os mesmos valores copiados.
    for (const nome of higiene.chavesRestritas) storage.setItem(prefixo + nome, JSON.stringify(higiene.permitidos[nome]));
    return { ok: true, chaves: higiene.chavesRestritas };
  } catch (e) {
    return { ok: false, erro: e?.message || "Não foi possível preservar os dados deste aparelho." };
  }
}

/* Chamar no boot de toda aba, antes de liberar edição. Navegadores sem Web
   Locks não recebem uma limpeza otimista: a saída informa a limitação. */
export async function registrarAbaProtegida(locks = globalThis.navigator?.locks) {
  if (!locks) return false;
  if (compartilhadaFinalizada) return true;
  let iniciou;
  const pronta = new Promise(resolve => { iniciou = resolve; });
  compartilhadaFinalizada = locks.request(NOME_TRAVA, { mode: "shared" }, async () => {
    await new Promise(resolve => { liberarCompartilhada = resolve; iniciou(); });
  });
  compartilhadaFinalizada.catch(() => iniciou());
  await pronta;
  return !!liberarCompartilhada;
}
async function comTravaExclusiva(operacao) {
  const locks = globalThis.navigator?.locks;
  if (!locks) throw new Error("Este navegador não permite limpar os dados com segurança entre abas. Use uma versão atual do Chrome, Edge, Firefox ou Safari.");
  if (liberarCompartilhada) liberarCompartilhada();
  await compartilhadaFinalizada;
  liberarCompartilhada = null;
  compartilhadaFinalizada = null;
  let concluiu = false;
  try {
    return await locks.request(NOME_TRAVA, { mode: "exclusive", ifAvailable: true }, async lock => {
      if (!lock) throw new Error("Feche as outras abas ou janelas do KMZERO antes de sair e limpar os dados deste aparelho.");
      const resultado = await operacao();
      concluiu = resultado?.ok === true;
      return resultado;
    });
  } finally { if (!concluiu) await registrarAbaProtegida(locks); }
}

export async function prepararSaida({ empresaId, uid, perfil, ...opcoes }) {
  validarEmpresa(empresaId);
  if (!uid || typeof uid !== "string") throw new Error("Sessão sem identificação.");
  const storage = opcoes.storage || storagePadrao();
  const dono = donoCacheLocal(empresaId, storage);
  if (dono && dono !== uid) throw new Error("Os dados locais pertencem a outra sessão. Não é permitido exportá-los nesta conta.");
  if (!perfil || perfil.ativo === false || (perfil.firebaseUid || perfil.id) !== uid || perfil.empresaId !== empresaId) throw new Error("Confirme seu acesso à empresa antes de preparar o backup de saída.");
  const higiene = higienizarCachePermissoes(perfil, { empresaId, storage });
  if (!higiene.ok) throw new Error("O aparelho guarda dados de permissões anteriores. Uma pessoa autorizada precisa resguardá-los antes da limpeza; este acesso não pode exportá-los.");
  const estado = await lerEstado(empresaId, opcoes);
  if (estado.anexos.length && !(perfil.perfil === "gestor" && perfil.acessos == null)) {
    throw new Error("Há anexos locais cuja permissão individual não pode ser confirmada. O gestor com acesso completo precisa resguardá-los antes da limpeza. Nenhum arquivo foi apagado.");
  }
  if (estado.copias.length && !(perfil.perfil === "gestor" && perfil.acessos == null)) {
    throw new Error("Este aparelho guarda uma cópia de segurança de dados de permissões anteriores. O gestor com acesso completo precisa resguardá-la antes da limpeza. Nenhum dado foi apagado.");
  }
  return montarPlano(empresaId, uid, estado);
}

async function montarPlano(empresaId, uid, estado) {
  const dados = {};
  const prefixo = `${empresaId}_`;
  for (const [chave, bruto] of Object.entries(estado.dados)) {
    const nome = chave.slice(prefixo.length);
    if (nome.startsWith("_") || nome === "usuarioLogado") continue;
    try { dados[nome === "rdos" ? "rdosEmitidos" : nome] = JSON.parse(bruto); }
    catch { throw new Error("Um registro local não pôde ser lido. A saída foi interrompida para preservar os dados."); }
  }
  // Mantém compatibilidade com o importador de Backup & Restaurar.
  dados.obras ||= [];
  dados.trabalhadores ||= [];
  const copias = estado.copias || [];
  const requerBackup = Object.keys(estado.dados).some(k => !k.slice(prefixo.length).startsWith("_") && !k.endsWith("_usuarioLogado")) || estado.anexos.length > 0 || copias.length > 0;
  const backup = { ...dados, anexosLocais: structuredClone(estado.anexos), _kmzeroBackup: { tipo: META_BACKUP, empresaId, uid, criadoEm: new Date().toISOString() } };
  if (copias.length) backup.copiasPermissoes = structuredClone(copias);
  return { empresaId, uid, backup, requerBackup, assinatura: await assinatura(estado), totalAnexos: estado.anexos.length };
}

/* Recuperação administrativa distinta da exportação do perfil comum: só o
   proprietário ativo, confirmado no SERVIDOR, pode preservar o cache legado
   integral da empresa. Perfil restrito não recebe esta exceção por ser gestor. */
export async function prepararRecuperacaoDono({ empresaId, uid, perfil, ...opcoes }) {
  validarEmpresa(empresaId);
  const confirmar = opcoes.confirmarDono || (async (eid, id) => (await import("../firebase.js")).confirmarDonoNoServidor(eid, id));
  if (!perfil || perfil.empresaId !== empresaId || (perfil.firebaseUid || perfil.id) !== uid || perfil.ativo === false || !(await confirmar(empresaId, uid))) {
    throw new Error("A recuperação integral exige confirmação do proprietário ativo no servidor.");
  }
  const donoAnterior = donoCacheLocal(empresaId, opcoes.storage || storagePadrao());
  if (donoAnterior && donoAnterior !== uid) throw new Error("Este cache foi aberto por outra conta. A recuperação precisa de revisão do responsável antes de continuar.");
  const plano = await montarPlano(empresaId, uid, await lerEstado(empresaId, opcoes));
  plano.recuperacaoDono = true;
  plano.perfil = structuredClone(perfil);
  plano.backup._kmzeroBackup.finalidade = "recuperacao-proprietario";
  return plano;
}

export async function concluirRecuperacaoDono({ plano, backupConfirmado = false, ...opcoes }) {
  try {
    if (!plano?.recuperacaoDono || !backupConfirmado) throw new Error("Baixe a cópia integral e confirme que o arquivo foi salvo antes de recuperar o acesso.");
    const confirmar = opcoes.confirmarDono || (async (eid, id) => (await import("../firebase.js")).confirmarDonoNoServidor(eid, id));
    return await (opcoes.comTrava || comTravaExclusiva)(async () => {
      if (!(await confirmar(plano.empresaId, plano.uid))) throw new Error("O servidor não confirmou o proprietário ativo. Nenhum dado local foi removido.");
      const estado = await lerEstado(plano.empresaId, opcoes);
      if (await assinatura(estado) !== plano.assinatura) throw new Error("O cache mudou depois da cópia. Prepare e salve um novo backup antes de recuperar o acesso.");
      higienizarCachePermissoes(plano.perfil, { empresaId: plano.empresaId, storage: opcoes.storage || storagePadrao(), aplicar: true, copiaAnteriorConfirmada: true });
      // Anexos ficam intocados. A saída protegida pode removê-los posteriormente
      // com sua própria confirmação. Somente as chaves filtradas são atualizadas.
      return { ok: true, recarregar: true };
    });
  } catch (e) { return { ok: false, erro: e?.message || "Não foi possível recuperar o cache." }; }
}

export function baixarBackupSaida(plano) {
  if (!plano?.backup || plano.backup._kmzeroBackup?.tipo !== META_BACKUP) throw new Error("Backup inválido.");
  const blob = new Blob([JSON.stringify(plano.backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `kmzero-saida-${plano.empresaId}-${new Date().toISOString().slice(0, 10)}.json`;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // O navegador pode começar o download depois do handler do clique.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function lerLimpezaPendente(storage = storagePadrao()) {
  const bruto = storage.getItem(CHAVE_LIMPEZA_PENDENTE);
  if (!bruto) return null;
  const p = JSON.parse(bruto);
  validarEmpresa(p.empresaId);
  if (!p.uid || p.backupConfirmado !== true) throw new Error("A limpeza anterior precisa ser conferida antes de abrir os dados.");
  return p;
}
function limparLocal(empresaId, storage) {
  for (const chave of Object.keys(lerChavesEmpresa(empresaId, storage))) storage.removeItem(chave);
  for (const chave of ["_kmzero_sessao", "_kmzero_empresaId", "_kmzero_push_token", CHAVE_LIMPEZA_PENDENTE]) storage.removeItem(chave);
}

/* O integrador congela edição/sync do React antes de preparar. A confirmação de
   gravações e o hash são refeitos no instante da limpeza. Um arquivo baixado
   antes de nova alteração não pode autorizar a exclusão dessa alteração. */
export async function executarSaida({ plano, backupConfirmado = false, ...opcoes }) {
  const storage = opcoes.storage || storagePadrao();
  const trava = opcoes.comTrava || comTravaExclusiva;
  let cacheEncerrado = false;
  let saiu = false;
  try {
    if (!plano?.empresaId || !plano?.uid) throw new Error("Prepare a saída novamente.");
    if (plano.requerBackup && !backupConfirmado) throw new Error("Baixe o backup e confirme que o arquivo foi salvo antes de sair.");
    if (opcoes.online === false || (opcoes.online === undefined && globalThis.navigator?.onLine === false)) throw new Error("Aguarde a conexão para sincronizar os dados antes de sair.");
    const fb = opcoes.firebase || await import("../firebase.js");
    return await trava(async () => {
      if (fb.usuarioAtual()?.uid !== plano.uid) throw new Error("A conta mudou. Prepare a saída novamente com a conta correta.");
      await (opcoes.aguardarSincronizacao || fb.aguardarGravacoesFirebase)();
      const atual = await lerEstado(plano.empresaId, opcoes);
      if (await assinatura(atual) !== plano.assinatura) throw new Error("Os dados mudaram depois do backup. Prepare a saída e baixe uma nova cópia para não perder alterações.");
      if (fb.usuarioAtual()?.uid !== plano.uid) throw new Error("A conta mudou durante a sincronização. Nenhum dado local foi apagado.");
      // Só persiste autorização de limpeza depois de todas as pré-condições.
      storage.setItem(CHAVE_LIMPEZA_PENDENTE, JSON.stringify({ empresaId: plano.empresaId, uid: plano.uid, backupConfirmado: true, criadoEm: new Date().toISOString() }));
      cacheEncerrado = true;
      await fb.limparCacheFirestoreParaSaida();
      const resultado = await fb.logoutFirebase();
      if (!resultado?.ok) throw new Error("Não foi possível encerrar a sessão. Recarregue o app e tente novamente.");
      saiu = true;
      const apagarAnexos = opcoes.apagarAnexos || (async id => (await import("./fileStore.js")).apagarBancoAnexos(id));
      await apagarAnexos(plano.empresaId);
      await (opcoes.apagarCopias || apagarCopiasPermissoes)(plano.empresaId);
      limparLocal(plano.empresaId, storage);
      return { ok: true };
    });
  } catch (e) {
    // Falhou antes de sair: não deixar uma autorização antiga apagar mudanças
    // futuras. Falhou depois: o boot termina a limpeza já autorizada antes de
    // permitir outro login. O backup confirmado preserva os anexos.
    if (!saiu) storage.removeItem(CHAVE_LIMPEZA_PENDENTE);
    return { ok: false, erro: e?.message || "Não foi possível concluir a saída segura.", recarregar: cacheEncerrado || !!e?.recarregar, limpezaPendente: saiu };
  }
}

/* ── Acesso revogado (VULN-06) ───────────────────────────────────────────────
   Desativar alguem em Sistema -> Usuarios e acessos fechava a sessao e parava a
   sincronizacao, mas deixava no aparelho tudo o que a pessoa ja tinha visto:
   salarios, CPF, PIX, diarias, presencas e os anexos. O servidor estava certo
   (perfilAtivo nas regras, politicaColecao nas APIs); o aparelho e que guardava.

   Aqui a regra da saida segura se INVERTE de proposito. A copia confirmada
   protege quem esta saindo com os proprios dados; quem foi desativado e
   justamente quem nao pode continuar com eles, e seria ele a confirmar a copia.
   O que sai e o espelho do que esta na nuvem. O que existe SO neste aparelho nao e
   espelho, e apagar seria perder de vez (soNesteAparelho, abaixo): lancamento que a
   nuvem nunca confirmou, foto que nao subiu e anexo de obra ficam guardados.

   Limite honesto: dado em texto no aparelho de outra pessoa nao se recolhe. Quem
   copiar o localStorage antes, ou simplesmente nao abrir o app, fica com o que
   levou. Isto reduz a exposicao no caso comum e no aparelho revendido ou perdido;
   nao e um controle de acesso.

   Em duas partes porque a segunda exige terminate() e recarga: o localStorage sai
   agora, o resto fica marcado para a proxima abertura. Se ficou gravacao na fila de envio
   do Firestore (feita sem sinal), a segunda parte espera DIAS_DA_FILA dias: a fila mora no
   mesmo cache, so existe neste aparelho e sobe sozinha se a pessoa voltar a ter acesso. */
export const CHAVE_REVOGACAO_PENDENTE = "_kmzero_revogacao_pendente";

/* Quem corta o acesso é a resposta do SERVIDOR, e só ela. Sem sinal, o Firestore entrega
   "perfil não existe" vindo de um cache vazio (aparelho sem IndexedDB, visto em iPhones): é
   falta de resposta. Tratar isso como acesso cortado apagaria ponto, pedido e RDO que ainda
   não subiram, justo no aparelho em que o localStorage é a única cópia. */
export const perfilValeNaEmpresa = (perfil, empresaId) =>
  !!perfil && perfil.ativo !== false && !!empresaId && perfil.empresaId === empresaId;
export const acessoCortado = (perfil, empresaId, doServidor) =>
  doServidor === true && !!empresaId && !perfilValeNaEmpresa(perfil, empresaId);

/* O que existe só neste aparelho. Caso real: o gestor remove e cadastra a pessoa de novo para
   acertar o acesso, e o celular dela tinha lançamento feito sem sinal. Fica o registro que a
   nuvem nunca confirmou (listas _syncIds_, de cloudSync.js e store.js), a foto que não subiu e
   o ponto dos últimos dias (só códigos, sem nome nem valor). O RDO emitido ou editado nesses dias também fica: a lista
   diz que a nuvem tem o RDO, não que recebeu a última edição, e na volta vale a versão mais nova. Cadastro, salário, CPF, PIX e vale
   que já estão na nuvem saem na hora.
   Foto não sobe com o registro (cloudSync.js): cupom, nota, comprovante e logotipo só existem no aparelho em que
   foram postos, e o registro que os carrega fica. Da ficha, que tem salário e PIX, fica só a foto (FOTOS_DA_FICHA). */
const LANCADO_NA_OBRA = new Set(["rdos", "pedidos", "diario", "abastecimentos"]);
const COM_FOTO = new Set(["rdos", "diario", "abastecimentos", "recebimentos", "despesasAvulsas"]);
const temFoto = v => typeof v === "string" ? v.startsWith("data:") : !!v && typeof v === "object" && Object.values(v).some(temFoto);
const DIAS_RECENTES = 7; // ponto e RDO
const DIAS_DA_FILA = 30; // quanto o que ficou por enviar espera a pessoa voltar a ter acesso
/* Foto do trabalhador e dos documentos dele, à parte e só com o código da ficha. Volta para a ficha quando quem cuida da
   equipe entra de novo neste aparelho (devolverFotosDaFicha). O "_" deixa a chave fora dos filtros por permissão. */
const FOTOS_DA_FICHA = "_fotosFicha";
const lerListaDe = bruto => { try { const v = JSON.parse(bruto); return Array.isArray(v) ? v : []; } catch { return []; } };
const lerLista = (storage, chave) => lerListaDe(storage.getItem(chave));
function guardarFotosDaFicha(prefixo, fichas, sobra, storage) {
  const inteiras = new Set((sobra || []).map(x => String(x.id))); // cadastro que a nuvem não tem já ficou, com foto e tudo
  const novas = fichas.filter(x => x && x.id !== undefined && x.id !== null && temFoto(x) && !inteiras.has(String(x.id)))
    .map(x => Object.fromEntries(Object.entries(x).filter(([k, v]) => k === "id" || temFoto(v))));
  if (!novas.length) return;
  const ids = new Set(novas.map(x => String(x.id)));
  storage.setItem(prefixo + FOTOS_DA_FICHA, JSON.stringify([...lerLista(storage, prefixo + FOTOS_DA_FICHA).filter(x => !ids.has(String(x?.id))), ...novas]));
}
/* Só acrescenta a foto que falta na ficha; devolve a mesma lista se não há o que fazer. A foto sai da guarda quando a
   lista GRAVADA no aparelho já a tem: se a gravação falhar (memória cheia), ela continua guardada. */
export function devolverFotosDaFicha(empresaId, fichas, storage = storagePadrao()) {
  const prefixo = `${validarEmpresa(empresaId)}_`;
  const guardadas = lerLista(storage, prefixo + FOTOS_DA_FICHA);
  if (!guardadas.length) return fichas;
  const falta = (g, ficha) => Object.entries(g).filter(([k]) => k !== "id" && !temFoto(ficha?.[k]));
  const gravadas = new Map(lerLista(storage, `${prefixo}trabalhadores`).map(x => [String(x?.id), x]));
  const pendentes = guardadas.filter(g => falta(g, gravadas.get(String(g.id))).length);
  if (!pendentes.length) storage.removeItem(prefixo + FOTOS_DA_FICHA);
  else if (pendentes.length < guardadas.length) storage.setItem(prefixo + FOTOS_DA_FICHA, JSON.stringify(pendentes));
  const porId = new Map(pendentes.map(g => [String(g.id), g]));
  let mudou = false;
  const novas = fichas.map(ficha => {
    const g = porId.get(String(ficha?.id)), fotos = g ? falta(g, ficha) : [];
    if (!fotos.length) return ficha;
    mudou = true;
    return { ...ficha, ...Object.fromEntries(fotos) };
  });
  return mudou ? novas : fichas;
}
function soNesteAparelho(nome, bruto, estado, prefixo, agora) {
  let valor;
  try { valor = JSON.parse(bruto); } catch { return null; }
  if (!valor || typeof valor !== "object") return null;
  const d = new Date(agora);
  d.setDate(d.getDate() - DIAS_RECENTES);
  if (nome === "historico") {
    const corte = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const dias = Object.entries(valor).filter(([dia]) => dia >= corte);
    return dias.length ? Object.fromEntries(dias) : null;
  }
  if (nome === "empresa") {
    const logo = Object.entries(valor).filter(([, v]) => temFoto(v));
    return logo.length ? Object.fromEntries(logo) : null;
  }
  // Rascunho do relato do dia: só existe aqui até finalizar o dia, e é texto de quem escreveu
  if (nome === "_rascunhoRelato") return valor;
  // Objeto por obra, um documento por obra na nuvem: fica o da obra que ela ainda não conhece
  if (nome === "cronogramas") {
    let vistas;
    try { vistas = new Set(JSON.parse(estado[`${prefixo}_syncIds_cronogramas`]).map(String)); } catch { return null; }
    const novas = Object.entries(valor).filter(([obraId, etapas]) => !vistas.has(obraId) && etapas?.length);
    return novas.length ? Object.fromEntries(novas) : null;
  }
  if (!Array.isArray(valor)) return null;
  let sobra;
  if (nome === "fotosObras") {
    sobra = valor.filter(f => String(f?.foto || "").startsWith("data:") && !f.fotoPath && !f.fotoUrl);
  } else {
    // A lista leva o nome da coleção LIDA: a equipe de campo lê trabalhadoresCampo e obrasCampo,
    // e pedidos e RDOs dela levam a obra depois do "@".
    const listas = Object.keys(estado).filter(k => [nome, `${nome}Campo`].some(n => k === `${prefixo}_syncIds_${n}` || k.startsWith(`${prefixo}_syncIds_${n}@`)));
    // Sem lista, este aparelho nunca ouviu a nuvem sobre a coleção. Lançamento de obra fica na
    // dúvida; cadastro e dinheiro saem, que é o que a revogação protege.
    if (!listas.length && !LANCADO_NA_OBRA.has(nome)) return null;
    const naNuvem = new Set();
    for (const k of listas) { try { for (const id of JSON.parse(estado[k])) naNuvem.add(String(id)); } catch { /* lista ilegível não prova nada */ } }
    sobra = valor.filter(x => x && x.id !== undefined && x.id !== null && (!naNuvem.has(String(x.id)) || (COM_FOTO.has(nome) && temFoto(x))
      || (nome === "rdos" && (Number(x.atualizadoEm) || Number(x.ts) || 0) >= d.getTime())));
  }
  return sobra.length ? sobra : null;
}

/* Nunca lanca: e chamado no caminho que encerra a sessao, e falhar aqui nao pode
   impedir o logout. Devolve o que deu para fazer. */
export function revogarCacheDoAparelho({ empresaId, uid = null, tudo = false, storage = storagePadrao(), agora = () => Date.now() } = {}) {
  let chaves = 0;
  const guardadas = [];
  try {
    const prefixo = `${validarEmpresa(empresaId)}_`;
    // tudo: a empresa foi excluída pelo dono; não sobra nada, nem o que não subiu.
    storage.setItem(CHAVE_REVOGACAO_PENDENTE, JSON.stringify({ empresaId, uid: uid || null, em: agora(), ...(tudo ? { tudo: true } : {}) }));
    const estado = lerChavesEmpresa(empresaId, storage);
    for (const [chave, bruto] of Object.entries(estado)) {
      const nome = chave.slice(prefixo.length);
      if (!tudo && (nome.startsWith("_syncIds_") || nome === FOTOS_DA_FICHA)) continue; // só códigos: a 2ª parte ainda precisa deles
      const sobra = tudo ? null : soNesteAparelho(nome, bruto, estado, prefixo, agora());
      if (sobra) { storage.setItem(chave, JSON.stringify(sobra)); guardadas.push(nome); }
      else { storage.removeItem(chave); chaves++; }
      // Da Empresa sobra só o logotipo: com a marca de edição pendente ele subiria sozinho, no lugar da Empresa inteira
      if (nome === "empresa") storage.removeItem(`${prefixo}_syncIds_pendentes_config`);
      // Depois de tirar a lista: a guarda é menor do que ela, então cabe mesmo com a memória cheia
      if (!tudo && nome === "trabalhadores") guardarFotosDaFicha(prefixo, lerListaDe(bruto), sobra, storage);
    }
  } catch { return { ok: false, chaves, guardadas, pendente: false }; }
  // A sessao e o aparelho: o push token ficaria recebendo avisos da empresa
  try { for (const c of ["_kmzero_sessao", "_kmzero_empresaId", "_kmzero_push_token"]) storage.removeItem(c); } catch {}
  return { ok: true, chaves, guardadas, pendente: true };
}

/* A mesma pessoa voltou a ter acesso: a limpeza marcada antes não vale mais. Sem isto, a marca
   ficava esperando e apagava, meses depois, o trabalho feito DEPOIS da readmissão. */
export function descartarRevogacaoPendente(empresaId, uid, storage = storagePadrao()) {
  const p = lerRevogacaoPendente(storage);
  if (!p || !uid || p.empresaId !== empresaId || p.uid !== uid) return false;
  try { storage.removeItem(CHAVE_REVOGACAO_PENDENTE); return true; } catch { return false; }
}

/* O Firestore confirmou que nada ficou na fila de envio: a segunda parte roda já na próxima abertura. */
export function liberarCacheRevogado(empresaId, storage = storagePadrao()) {
  const p = lerRevogacaoPendente(storage);
  if (!p || p.empresaId !== empresaId) return false;
  try { storage.setItem(CHAVE_REVOGACAO_PENDENTE, JSON.stringify({ ...p, filaVazia: true })); return true; } catch { return false; }
}

export function lerRevogacaoPendente(storage = storagePadrao()) {
  try {
    const bruto = storage.getItem(CHAVE_REVOGACAO_PENDENTE);
    if (!bruto) return null;
    const p = JSON.parse(bruto);
    validarEmpresa(p.empresaId);
    return p;
  } catch { try { storage.removeItem(CHAVE_REVOGACAO_PENDENTE); } catch {} return null; }
}

/* Segunda parte: cache do Firestore e copias de permissao. Diferente de
   concluirLimpezaPendente, nao exige copia confirmada (a razao esta acima) e NAO
   trava a abertura: se houver sessao ativa ou outra aba, a marca fica para depois. */
const CHAVE_TENTATIVA = "_kmzero_revogacao_tentada";
export async function concluirRevogacaoPendente(opcoes = {}) {
  const storage = opcoes.storage || storagePadrao();
  const pendente = lerRevogacaoPendente(storage);
  if (!pendente) return { ok: true, limpou: false };
  // Depois do corte outra conta entrou aqui, nesta empresa ou em outra: o que está guardado agora é dela, e o cache do
  // Firestore é um só. O que era da conta cortada saiu na primeira parte; o resto sai quando quem está aqui sair.
  const dono = donoCacheLocal(pendente.empresaId, storage), aberta = storage.getItem("_kmzero_empresaId");
  if ((dono && dono !== pendente.uid) || (aberta && aberta !== pendente.empresaId)) {
    storage.removeItem(CHAVE_REVOGACAO_PENDENTE);
    return { ok: true, limpou: false, motivo: "outra-conta" };
  }
  // Aparelho que não consegue limpar o cache (IndexedDB com defeito) pede recarga toda vez: uma tentativa por
  // abertura, senão ele recarrega sem parar e ninguém chega à tela de entrada.
  const sessao = opcoes.sessao || globalThis.sessionStorage;
  try { if (sessao?.getItem(CHAVE_TENTATIVA)) return { ok: true, limpou: false, motivo: "ja-tentou" }; } catch { /* sem sessionStorage: segue */ }
  const fb = opcoes.firebase || await import("../firebase.js");
  // Entrar com outra conta antes de concluir: terminate(db) derrubaria a sessao nova
  if (fb.usuarioAtual()) return { ok: true, limpou: false, motivo: "sessao-ativa" };
  // Varre de novo: a sessao anterior (ou outra aba) pode ter regravado chaves depois da primeira parte. A conta dos
  // dias de ponto e a do corte: quem reabre semanas depois nao pode perder o que ficou guardado.
  const varrer = () => revogarCacheDoAparelho({ empresaId: pendente.empresaId, uid: pendente.uid, tudo: pendente.tudo === true, storage,
    agora: () => (Number.isFinite(pendente.em) ? pendente.em : Date.now()) });
  // Ha (ou pode haver) gravacao na fila de envio: apagar o cache agora apagaria ponto, pedido e RDO que so existem aqui
  if (pendente.tudo !== true && pendente.filaVazia !== true && Date.now() - pendente.em < DIAS_DA_FILA * 864e5) {
    varrer();
    return { ok: true, limpou: false, motivo: "fila" };
  }
  const apagarAnexos = opcoes.apagarAnexos || (async id => (await import("./fileStore.js")).apagarBancoAnexos(id));
  try {
    await (opcoes.comTrava || comTravaExclusiva)(async () => {
      await fb.limparCacheFirestoreParaSaida();
      // Anexo de obra só existe no aparelho em que foi colocado (fileStore.js): não veio da
      // empresa para esta pessoa, e num computador do escritório pode ser de outra. Fica.
      if (pendente.tudo === true) await apagarAnexos(pendente.empresaId);
      await (opcoes.apagarCopias || apagarCopiasPermissoes)(pendente.empresaId);
      return { ok: true };
    });
  } catch (e) {
    // Outra aba aberta, ou navegador sem Web Locks: a marca fica e tenta na proxima.
    // recarregar: o terminate(db) ja passou e o SDK nao serve mais nesta pagina.
    if (e?.recarregar === true) try { sessao.setItem(CHAVE_TENTATIVA, "1"); } catch { /* sem sessionStorage */ }
    return { ok: false, limpou: false, recarregar: e?.recarregar === true, erro: e?.message || "Nao foi possivel limpar o cache deste aparelho.", motivo: "tentar-depois" };
  }
  varrer();
  try { storage.removeItem(CHAVE_REVOGACAO_PENDENTE); } catch {}
  return { ok: true, limpou: true, recarregar: true };
}

export async function concluirLimpezaPendente(opcoes = {}) {
  const storage = opcoes.storage || storagePadrao();
  const pendente = lerLimpezaPendente(storage);
  if (!pendente) return { ok: true, limpou: false };
  const fb = opcoes.firebase || await import("../firebase.js");
  if (fb.usuarioAtual()) throw new Error("Há uma limpeza de saída incompleta. Encerre a sessão antes de abrir outra conta.");
  const apagarAnexos = opcoes.apagarAnexos || (async id => (await import("./fileStore.js")).apagarBancoAnexos(id));
  await (opcoes.comTrava || comTravaExclusiva)(async () => {
    await fb.limparCacheFirestoreParaSaida();
    await apagarAnexos(pendente.empresaId);
    await (opcoes.apagarCopias || apagarCopiasPermissoes)(pendente.empresaId);
    limparLocal(pendente.empresaId, storage);
    return { ok: true };
  });
  return { ok: true, limpou: true, recarregar: true };
}
