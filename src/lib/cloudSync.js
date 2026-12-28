import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  enviarDocNuvem, removerDocNuvem, observarColecaoNuvem,
  semDataUrl, mesclarAnexosLocais, nuvemTirouFotos, jsonParaNuvem, lerIdsSync, salvarIdsSync,
  getPerfilDados, getEmpresaId,
} from "./store.js";
import { politicaColecao } from './permissoesDados.js';

/* ─────────────────────────────────────────────────────────────────────────────
   useSyncColecao — espelha um array de objetos (cada um com `id`) na coleção
   empresas/{empresaId}/{colecao} do Firestore.

   • Recebe em tempo real o que outros aparelhos gravaram (a nuvem vence quando
     o mesmo id existe nos dois lados).
   • Envia criações, edições e remoções feitas neste aparelho. Com o cache
     persistente do Firestore (src/firebase.js), o que é gravado sem sinal fica
     na fila e sobe quando a conexão volta.
   • Strings base64 (data:...) NÃO sobem — ficam só no aparelho. Fotos das obras
     têm o próprio fluxo (Storage). Ao receber da nuvem, os anexos locais são
     preservados.
   • Só começa a ENVIAR depois do 1º retorno da nuvem, para nunca subir dado
     antigo por cima de dado novo de outro aparelho. Se esse retorno vier do cache e o
     cache se perdeu (iPhone sem IndexedDB, sinal que cai na abertura), o que o servidor
     já conhecia fica como está e só sobe se for mudado agora, ou se foi mudado aqui antes e
     o servidor não confirmou (códigos guardados em _syncIds_pendentes_*).
   • Remoções feitas em outro aparelho só são aplicadas com resposta DO SERVIDOR
     (meta.fromCache = false). Resposta do cache (sem internet) nunca apaga nada.
   • Guarda no localStorage os ids já vistos no servidor; assim uma remoção feita
     em outro aparelho enquanto este estava fechado é aplicada na próxima abertura.
   • O updater passado ao setItens é puro (React pode executá-lo 2x em dev):
     todo efeito colateral acontece antes, fora dele.

   opcoes.ordenar(arr) → função opcional para reordenar depois de receber da nuvem.
   ───────────────────────────────────────────────────────────────────────────── */
export function useSyncColecao(colecao, itens, setItens, ativo, opcoes = {}) {
  const { ordenar } = opcoes;
  const perfil = getPerfilDados();
  const acesso = politicaColecao(perfil, colecao);
  const contexto = JSON.stringify([getEmpresaId(),perfil?.firebaseUid,perfil?.perfil,perfil?.obraId,perfil?.acessos]);
  ativo = ativo && acesso.leitura;
  const nuvemRef = useRef(new Map());        // id → JSON estável do doc como está na nuvem
  const conhecidosRef = useRef(new Set());   // ids já vistos no servidor (persistido)
  const prontoRef = useRef(false);           // já recebeu o 1º snapshot?
  const idsAnterioresRef = useRef(null);     // ids locais na última passada (detecta remoção)
  const aSubirRef = useRef(new Map());       // id → JSON enviado nesta abertura e ainda não confirmado
  const deixadosRef = useRef(new Set());     // ids que a abertura anterior deixou sem confirmação (persistido)
  const recusadosRef = useRef(new Map());    // id → JSON que a nuvem recusou nesta abertura
  const esperaRef = useRef(new Map());       // id → última gravação daqui que ainda não apareceu em aviso: { json (null = apagado), novo (criado aqui e nunca avisado) }
  const guardarPendentes = () => salvarIdsSync('pendentes_' + acesso.colecao, [...new Set([...deixadosRef.current, ...aSubirRef.current.keys()])]);
  const naFilaRef = useRef(new Set());       // ids que já apareceram em aviso, mas o servidor ainda não confirmou
  const vistosRef = useRef(new Set());       // ids já recebidos ou enviados nesta escuta: para eles nuvemRef vale como comparação
  const sairamRef = useRef(new Set());       // apagados em outro aparelho no último aviso do servidor
  // Quem acabou de sair segue guardado como visto até o próximo aviso: se o app fechar antes de gravar a lista sem ele, na volta
  // ainda conta como apagado. Sem isso contava como criado aqui e subia de novo, para todos
  const guardarVistos = () => salvarIdsSync(acesso.colecao, [...new Set([...conhecidosRef.current, ...sairamRef.current])]);
  const avisosRef = useRef(0);               // avisos já recebidos; versaoNuvem diz até qual deles a tela já mostra
  const tentarRef = useRef(0);               // próxima tentativa do que este aparelho não conseguiu guardar
  const [versaoNuvem, setVersaoNuvem] = useState(0);

  // 1) Assina a nuvem e aplica no estado local
  useEffect(() => {
    if (!ativo) {
      nuvemRef.current = new Map();
      conhecidosRef.current = new Set();
      prontoRef.current = false;
      idsAnterioresRef.current = null;
      aSubirRef.current = new Map();
      deixadosRef.current = new Set();
      return;
    }
    // Ids vistos guardados pela coleção LIDA (obras x obrasCampo): quando o perfil passa a
    // ler a projeção, os ids da original não podem contar como "sumiram" e esvaziar o aparelho.
    conhecidosRef.current = new Set(lerIdsSync(acesso.colecao).map(String)); // Set compara com tipo: ids sempre como texto
    // Passou a ler a versão reduzida (obrasCampo, trabalhadoresCampo): a ficha inteira saiu deste aparelho, não há mais edição dela para subir
    if (acesso.colecao !== colecao) salvarIdsSync('pendentes_' + colecao, []);
    // Mudou a permissão com envio sem resposta: não conta como estar na nuvem, senão nesta escuta pareceria apagado em outro aparelho
    aSubirRef.current.forEach((_, id) => nuvemRef.current.delete(id));
    aSubirRef.current = new Map();
    recusadosRef.current = new Map();
    esperaRef.current = new Map();
    vistosRef.current = new Set();
    sairamRef.current = new Set();
    const naFila = naFilaRef.current = new Set();
    deixadosRef.current = new Set(lerIdsSync('pendentes_' + acesso.colecao).map(String));
    const aoAbrir = Array.isArray(itens) ? itens : []; // como estava neste aparelho antes de ouvir a nuvem
    // Ganhou acesso à ficha inteira: o que está no aparelho ainda é a versão reduzida, e ela não pode subir por cima da inteira
    const daReduzida = new Set(lerIdsSync(colecao + 'Campo').map(String));
    const metadados = deixadosRef.current.size > 0; // com pendência, avisa também quando a fila termina de subir

    const parar = observarColecaoNuvem(colecao, (docs, meta) => {
      const doServidor = !(meta && meta.fromCache), pendentes = new Set(meta?.pendentes);
      const nuvem = new Map(), jsonNuvem = new Map();
      docs.forEach(d => { if (d && d.id !== undefined && d.id !== null) { nuvem.set(String(d.id), d); jsonNuvem.set(String(d.id), jsonParaNuvem(d)); } });
      // O aviso é montado antes e entregue depois. Se ainda não traz a última gravação daqui, é velho para aquele registro:
      // seguir por ele desfazia a mudança, trazia de volta o apagado e tirava da lista o recém-criado, com a foto que só existe aqui
      const velhos = new Set();
      esperaRef.current.forEach((g, id) => {
        if (nuvem.has(id) ? jsonNuvem.get(id) !== g.json : g.novo) velhos.add(id);
        else esperaRef.current.delete(id);
      });
      velhos.forEach(id => nuvem.delete(id));

      // Efeitos colaterais FORA do updater
      const sumiram = new Set();
      if (doServidor) {
        [...nuvemRef.current.keys(), ...conhecidosRef.current, ...naFila].forEach(id => { if (!nuvem.has(id) && !velhos.has(id)) sumiram.add(id); });
        sumiram.forEach(id => { nuvemRef.current.delete(id); conhecidosRef.current.delete(id); naFila.delete(id); });
      }
      const semNovidade = new Set(); // o que está na tela pode ter mudança que ainda não subiu: só mexe onde a nuvem trouxe algo novo
      const eraAssim = new Map(nuvemRef.current); // o que esta aba sabia da nuvem antes deste aviso
      nuvem.forEach((d, id) => {
        const j = jsonNuvem.get(id);
        // Que nunca chegou à tela (a lista foi trocada inteira no mesmo instante) entra agora; que estava nela e saiu, a pessoa apagou
        if (acesso.escrita && vistosRef.current.has(id) && nuvemRef.current.get(id) === j && idsAnterioresRef.current?.has(id)) semNovidade.add(id);
        vistosRef.current.add(id);
        nuvemRef.current.set(id, j);
        // Ainda na fila o servidor não viu: se ela se perder (aparelho sem IndexedDB que fecha antes da resposta), "visto" faria o
        // registro novo contar como apagado. Só a confirmação marca. Recusado pela nuvem, sai da lista como os outros.
        // Se não foi esta aba que enviou, foi outra do mesmo navegador: a fila das duas está guardada, e aqui ninguém avisa da confirmação
        const daqui = aSubirRef.current.has(id) || deixadosRef.current.has(id);
        if (doServidor) (daqui && pendentes.has(id) ? naFila : conhecidosRef.current).add(id);
      });
      // Segue pendente enquanto o registro está na fila do Firestore (a fila pode se perder até a próxima abertura) ou
      // sumiu do cache sem resposta do servidor. Fora da fila, o servidor já recebeu: não sobe de novo por cima dos outros
      const restam = new Set([...deixadosRef.current].filter(id => pendentes.has(id) || (!doServidor && !nuvem.has(id))));
      if (restam.size !== deixadosRef.current.size) { deixadosRef.current = restam; guardarPendentes(); }
      if (doServidor) { sairamRef.current = sumiram; guardarVistos(); }
      else aoAbrir.forEach(x => {
        const id = String(x?.id);
        if ((conhecidosRef.current.has(id) || daReduzida.has(id)) && !deixadosRef.current.has(id) && !vistosRef.current.has(id) && !nuvemRef.current.has(id)) nuvemRef.current.set(id, jsonParaNuvem(x));
      });

      // Updater puro: só transforma o array
      setItens(loc => {
        const locArr = Array.isArray(loc) ? loc : [];
        const porId = new Map(locArr.map(x => [String(x.id), x]));
        let mudou = locArr.some(x => x.id !== undefined && x.id !== null && porId.get(String(x.id)) !== x); // código repetido: fica o último, que é o que sobe
        nuvem.forEach((docNuvem, id) => {
          if (semNovidade.has(id)) return;
          const local = porId.get(id);
          if (!local || jsonParaNuvem(local) !== jsonNuvem.get(id)) {
            const junto = mesclarAnexosLocais(docNuvem, local);
            nuvemTirouFotos(colecao, id, local, junto, eraAssim.get(id)); // só anota: foto que sair aqui saiu pela nuvem, não pela mão da pessoa (duas abas)
            porId.set(id, junto);
            mudou = true;
          }
        });
        sumiram.forEach(id => { if (porId.has(id)) { porId.delete(id); mudou = true; } });
        if (!mudou) return loc;
        const novo = [...porId.values()];
        return ordenar ? ordenar(novo) : novo;
      });

      prontoRef.current = true;
      setVersaoNuvem(++avisosRef.current);
    }, undefined, { metadados });
    return () => { try { parar(); } catch {} };
  }, [colecao, ativo, contexto]);

  // 2) Envia para a nuvem o que mudou localmente. Junto com a tela (useLayoutEffect): se um aviso chegasse
  // entre a tela e o envio, a mudança de agora era comparada com outra versão da nuvem, e subia o valor velho
  useLayoutEffect(() => {
    if (!ativo || !acesso.escrita || !prontoRef.current) return;
    // Aviso já recebido e ainda fora da tela (o toque da pessoa passa na frente dele): comparar agora subia o valor velho dos
    // outros registros e recriava o apagado em outro aparelho. A passada do próprio aviso vem em seguida e leva a mudança
    if (versaoNuvem !== avisosRef.current) return;
    const porId = new Map(); // dois com o mesmo código: a nuvem só guarda um, e mandar os dois se revezando não acabava nunca
    (Array.isArray(itens) ? itens : []).forEach(item => { if (item && item.id !== undefined && item.id !== null) porId.set(String(item.id), item); });
    const aSubir = aSubirRef.current, recusados = recusadosRef.current, espera = esperaRef.current;
    const esperar = (id, json, novo) => { const g = { json, novo: novo || !!espera.get(id)?.novo }; espera.set(id, g); return () => { if (espera.get(id) === g) espera.delete(id); }; };
    let enviou = false;

    porId.forEach((item, id) => {
      const json = jsonParaNuvem(item);
      if (recusados.get(id) === json && !nuvemRef.current.has(id)) return; // só tenta de novo se mudar, ou na próxima abertura
      if (nuvemRef.current.get(id) !== json) {
        const respondeu = esperar(id, json, !nuvemRef.current.has(id));
        nuvemRef.current.set(id, json);
        vistosRef.current.add(id);
        aSubir.set(id, json);
        deixadosRef.current.delete(id);
        if (sairamRef.current.delete(id)) guardarVistos(); // voltou por aqui (backup): não é mais um apagado
        enviou = true;
        enviarDocNuvem(colecao, id, semDataUrl(item)).then(ok => {
          if (aSubirRef.current !== aSubir) return; // só na mesma empresa e no mesmo perfil de quando enviou
          if (ok === null) { // o aparelho não conseguiu guardar: vale o que está na tela, e tenta de novo daqui a pouco
            if (nuvemRef.current.get(id) === json) nuvemRef.current.set(id, null);
            clearTimeout(tentarRef.current); // uma tentativa para todos: com uma por registro elas se multiplicavam a cada volta
            tentarRef.current = setTimeout(() => { if (aSubirRef.current === aSubir) setVersaoNuvem(++avisosRef.current); }, 10000);
            return;
          }
          respondeu();
          if (!ok) { nuvemRef.current.delete(id); recusados.set(id, json); }
          if (aSubir.get(id) !== json) return; // já foi mudado de novo: espera a confirmação do último
          aSubir.delete(id);
          guardarPendentes();
          if (ok && naFilaRef.current.delete(id)) conhecidosRef.current.add(id);
          if (aSubir.size < 20 || aSubir.size % 20 === 0) guardarVistos(); // em lote, de vinte em vinte: são muitos códigos para regravar a cada resposta
        });
      }
    });
    if (enviou) guardarPendentes();

    if (idsAnterioresRef.current) {
      idsAnterioresRef.current.forEach(id => {
        if (!porId.has(id) && nuvemRef.current.has(id)) {
          nuvemRef.current.delete(id);
          vistosRef.current.add(id); // o que havia ao abrir não vale mais: se voltar (backup, exclusão recusada), tem de subir ou aparecer
          if (aSubir.delete(id)) guardarPendentes();
          removerDocNuvem(colecao, id).then(esperar(id, null, false));
        }
      });
    }
    idsAnterioresRef.current = new Set(porId.keys());
  }, [itens, ativo, versaoNuvem, colecao, contexto, acesso.escrita]);
}

/* Ordenações prontas (ids são Date.now(), então id maior = mais novo) */
export const porIdAsc  = arr => [...arr].sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
export const porIdDesc = arr => [...arr].sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
