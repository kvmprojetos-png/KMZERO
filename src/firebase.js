import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, onAuthStateChanged } from "firebase/auth";
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, waitForPendingWrites, disableNetwork, enableNetwork, terminate, clearIndexedDbPersistence, doc, getDocFromServer } from "firebase/firestore";

const firebaseConfig = {
     apiKey: "AIzaSyDzyxMJHHktgj8NLg4Rg_FaYv6KevBhtkE",
     /* authDomain: no site publicado (kmzero.vercel.app) o retorno do login do Google passa pelo PRÓPRIO
        domínio (vercel.json redireciona /__/auth/* para o Firebase). Sem isso, o Safari do iPhone isola o
        armazenamento entre kmzero.vercel.app e firebaseapp.com e o login por redirecionamento falha com
        "missing initial state". Em localhost e nas prévias da Vercel continua o domínio do Firebase.
        Exige, no Google Cloud (Credenciais → cliente OAuth Web), o URI https://kmzero.vercel.app/__/auth/handler. */
     authDomain: (typeof location !== "undefined" && location.hostname === "kmzero.vercel.app") ? "kmzero.vercel.app" : "kmzero-aca24.firebaseapp.com",
     projectId: "kmzero-aca24",
     storageBucket: "kmzero-aca24.firebasestorage.app",
     messagingSenderId: "448320016035",
     appId: "1:448320016035:web:bb1dc84259741d178eb916",
};

const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
auth.languageCode = "pt-BR";

/* Firestore com cache persistente (IndexedDB): o app é offline-first, então
   (1) sem internet a nuvem responde com os dados já baixados, não com vazio, e
   (2) gravações feitas sem sinal ficam na fila e sobem quando a conexão volta,
   mesmo que o app seja fechado no meio. */
let db;
try {
     db = initializeFirestore(firebaseApp, {
            localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
     });
} catch (e) {
     console.warn("Firestore sem cache persistente (usando memoria):", e);
     db = getFirestore(firebaseApp);
}

/* ── Login: só "Entrar com Google" ────────────────────────────────────────
   Uma conta por pessoa, sem senha no app. O Firebase guarda a sessão no
   aparelho, então depois do primeiro login o app abre direto, mesmo sem sinal. */
const provedorGoogle = new GoogleAuthProvider();
provedorGoogle.setCustomParameters({ prompt: "select_account" });

function resumoUsuario(u) {
     return {
            uid: u.uid,
            email: String(u.email || "").trim().toLowerCase(),
            nome: u.displayName || "",
            foto: u.photoURL || "",
            emailVerificado: !!u.emailVerified,
     };
}

/* Marca "a página saiu para o Google" antes do redirecionamento. Na volta,
   resultadoRedirecionamento() lê e apaga a marca: se o Google não devolveu
   ninguém, a tela de entrada consegue dizer isso em vez de ficar muda. */
const CHAVE_REDIRECT = "_kmzero_redirect";
function marcarRedirect() { try { sessionStorage.setItem(CHAVE_REDIRECT, "1"); } catch {} }
function lerEApagarRedirect() {
     try {
            const v = sessionStorage.getItem(CHAVE_REDIRECT) === "1";
            sessionStorage.removeItem(CHAVE_REDIRECT);
            return v;
     } catch { return false; }
}

/* Abre a janela do Google. Onde a janela é bloqueada (alguns celulares e o app
   instalado), cai para o redirecionamento: a página sai, o Google devolve e o
   app termina o login em resultadoRedirecionamento(). */
export async function entrarComGoogle() {
     try {
            const cred = await signInWithPopup(auth, provedorGoogle);
            return { ok: true, user: resumoUsuario(cred.user) };
     } catch (e) {
            const codigo = e && e.code;
            if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment", "auth/web-storage-unsupported"].includes(codigo)) {
                     try {
                            marcarRedirect();
                            await signInWithRedirect(auth, provedorGoogle);
                            return { ok: true, redirecionando: true, codigo };
                     } catch (e2) {
                            return { ok: false, erro: traduzErroFirebase(e2.code), codigo: e2.code };
                     }
            }
            if (codigo === "auth/popup-closed-by-user" || codigo === "auth/cancelled-popup-request") {
                     return { ok: false, cancelado: true, erro: "Login cancelado.", codigo };
            }
            return { ok: false, erro: traduzErroFirebase(codigo), codigo };
     }
}

/* Chamar uma vez ao abrir o app: devolve o usuário se a página acabou de voltar
   de um login por redirecionamento; senão null. Quando a página SAIU para o
   Google (marca gravada) e voltou sem usuário, devolve { semUsuario: true }
   para a tela avisar — desde que aguardarSessao() também não encontre ninguém. */
export async function resultadoRedirecionamento() {
     const saiuParaGoogle = lerEApagarRedirect();
     try {
            const r = await getRedirectResult(auth);
            if (r && r.user) return resumoUsuario(r.user);
            return saiuParaGoogle ? { semUsuario: true, codigo: "redirect-sem-usuario" } : null;
     } catch (e) {
            console.warn("getRedirectResult:", e);
            return { erro: traduzErroFirebase(e.code), codigo: e.code };
     }
}

/* Espera o Firebase restaurar a sessão gravada no aparelho (resolve uma vez). */
export function aguardarSessao() {
     return new Promise(resolve => {
            const parar = onAuthStateChanged(auth, u => { parar(); resolve(u ? resumoUsuario(u) : null); }, () => { parar(); resolve(null); });
     });
}

/* cortado: o acesso foi desativado. O servidor recusaria o que ainda está na fila de envio, e o SDK joga fora o que é
   recusado: para de enviar antes de sair. A fila é da conta, fica neste aparelho e sobe se a pessoa voltar a ter acesso.
   filaVazia: true só com a confirmação de que não há nada esperando. */
export async function logoutFirebase({ cortado = false } = {}) {
     let filaVazia = false;
     try {
            if (cortado) filaVazia = await pararFilaDeEnvio().catch(() => false);
            await signOut(auth);
            return { ok: true, filaVazia };
     } catch (e) {
            return { ok: false, erro: e.message };
     } finally {
            // Depois de o Firestore trocar a fila da conta que saiu (ele fica sabendo logo em seguida): a tela de entrada precisa da rede
            if (cortado) setTimeout(() => { enableNetwork(db).catch(() => {}); }, 0);
     }
}
async function pararFilaDeEnvio(esperaMs = 1000) {
     const conta = auth.currentUser?.uid;
     const prazo = () => new Promise(r => setTimeout(r, esperaMs, false));
     await Promise.race([disableNetwork(db), prazo()]);
     const vazia = await Promise.race([waitForPendingWrites(db).then(() => true), prazo()]);
     // Outra aba já encerrou a sessão: a fila que se vê daqui não é mais a dela
     return vazia && !!conta && auth.currentUser?.uid === conta;
}

/* Logout protegido usa a confirmação do servidor, não navigator.onLine (que só
   informa se existe alguma rede). Um timeout mantém a conta e os dados locais. */
export async function aguardarGravacoesFirebase(timeoutMs = 15000) {
     let timer;
     try {
            await Promise.race([
                   waitForPendingWrites(db),
                   new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Ainda há gravações aguardando a nuvem. Aguarde a sincronização e tente sair novamente.")), timeoutMs); }),
            ]);
     } finally { clearTimeout(timer); }
}

/* Só chamar depois do backup confirmado e da guarda entre abas. Se outra aba
   antiga ainda usa IndexedDB, o SDK recusa a limpeza. Não fingir sucesso nem
   apagar os anexos nesse caso. Após terminate, é necessário recarregar o app. */
export async function limparCacheFirestoreParaSaida() {
     await terminate(db);
     try { await clearIndexedDbPersistence(db); }
     catch (e) {
            const erro = new Error("Não foi possível limpar o cache da nuvem. Feche as outras abas do KMZERO e recarregue para tentar novamente. Seus dados locais foram preservados.");
            erro.code = e?.code || "cache-nao-limpo";
            erro.recarregar = true;
            throw erro;
     }
}

export async function confirmarDonoNoServidor(empresaId, uid) {
     if (!auth.currentUser || auth.currentUser.uid !== uid || typeof empresaId !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(empresaId)) return false;
     const [empresa, perfil] = await Promise.all([
            getDocFromServer(doc(db, "empresas", empresaId)),
            getDocFromServer(doc(db, "usuarios", uid)),
     ]);
     return auth.currentUser?.uid === uid && empresa.exists() && empresa.data().gestorUid === uid
            && perfil.exists() && perfil.data().empresaId === empresaId && perfil.data().ativo !== false;
}

export function observarAutenticacao(callback) {
     return onAuthStateChanged(auth, u => callback(u ? resumoUsuario(u) : null));
}

export function usuarioAtual() {
     return auth.currentUser;
}

/* Mensagens para a pessoa (a tela de entrada mostra por código em AvisoEntrada;
   estas são o texto de reserva). O que é instrução de console do Firebase vai
   para console.warn — quem resolve é o suporte, não quem está tentando entrar. */
const INSTRUCOES_CONSOLE = {
     "auth/unauthorized-domain": "Libere este endereço no Firebase: Authentication → Settings → Authorized domains.",
     "auth/operation-not-allowed": "Ative o login com Google no Firebase: Authentication → Sign-in method → Google.",
};
export function traduzErroFirebase(codigo) {
     const traducoes = {
            "auth/unauthorized-domain": "O KMZERO ainda não está liberado para este endereço. Avise o suporte.",
            "auth/operation-not-allowed": "O KMZERO ainda não está liberado para este endereço. Avise o suporte.",
            "auth/user-disabled": "Esta conta Google foi desativada. Fale com o suporte.",
            "auth/account-exists-with-different-credential": "Este e-mail já entrou de outra forma. Use a mesma conta Google de antes.",
            "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
            "auth/network-request-failed": "Você está sem internet. O primeiro acesso precisa de sinal; depois o app abre offline.",
            "auth/internal-error": "O Google não respondeu. Tente de novo.",
     };
     if (INSTRUCOES_CONSOLE[codigo]) console.warn(`[KMZERO] ${codigo}: ${INSTRUCOES_CONSOLE[codigo]}`);
     return traducoes[codigo] || "Não foi possível entrar. Tente de novo; se continuar, fale com o suporte.";
}

export { auth, firebaseApp, db, firebaseConfig };
