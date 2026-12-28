/* ═══ Foto que só existe neste aparelho, com o KMZERO aberto em duas abas ═══
   Recibo, cupom, foto da ficha e logotipo não sobem para a nuvem (semDataUrl, em store.js). Ficam dentro da lista guardada
   no aparelho, e cada aba guarda a lista INTEIRA como está na memória dela. A aba de trás recebia da nuvem o registro sem a
   foto, guardava a lista e apagava a foto que a outra aba tinha acabado de pôr.

   Antes de guardar, a aba agora olha o que já está guardado:
   - foto que ela não conhece e que ninguém tirou vai junto. SÓ a foto: copiar o registro traria de volta o que foi apagado,
     e ele subiria de novo para todos;
   - foto tirada ou trocada pela pessoa fica anotada em _fotosTiradas (registro, campo e um resumo da foto), para a aba que
     ainda a tem na memória não a devolver. A que sai por ordem da nuvem só é anotada se era desta aba e a nuvem já a conhecia:
     foi outro aparelho. A que veio da outra aba não: o aviso pode ser de antes dela. Passa a ser quando a pessoa põe outra no lugar.
   Avisada de que outra aba guardou, põe na tela a foto que falta. Se a outra deixou uma para trás, guarda de novo a lista
   DELA MESMA com as fotos somadas. Nunca a lista da outra: a que esta aba enxerga pode já ser velha, e um registro novo
   sumiria do aparelho.

   Memória do aparelho cheia: a anotação pode não caber. Uma aba só regrava a lista por causa da outra pelo que está anotado NO
   APARELHO, que é o que as duas leem: com cada uma decidindo pelo que sabe, uma tirava a foto, a outra devolvia, sem parar.

   Nada aqui muda o que sobe para a nuvem. Com uma aba só, a lista é gravada como sempre foi; se algo der errado, também. */

const LISTAS = new Set(["trabalhadores", "diario", "abastecimentos", "recebimentos", "despesasAvulsas", "rdos", "empresa"]);
const LIMPA_O_MES = new Set(["rdos", "diario"]); // no celular do encarregado, foto antiga que já está na galeria sai do registro
const TIRADAS = "_fotosTiradas";
const LIMITE_TIRADAS = 300; // só códigos; as mais antigas saem primeiro
const PELA_NUVEM = 1; // a hora mais velha de todas: tirada por outro aparelho. O que a pessoa fizer aqui com a foto sempre vale mais

const ehFoto = v => typeof v === "string" && v.startsWith("data:");
const vazio = v => v === undefined || v === null || v === "";
const emLista = v => (Array.isArray(v) ? v : [v]).filter(ehFoto);
const temFotoNoTexto = json => !!json && json.includes('"data:');
const fotosDe = r => Object.fromEntries(Object.entries(r || {}).filter(([, v]) => emLista(v).length));

function resumo(foto) { // tamanho + FNV-1a 32 bits: só para reconhecer a mesma foto
  let h = 0x811c9dc5;
  for (let i = 0; i < foto.length; i++) h = Math.imul(h ^ foto.charCodeAt(i), 0x01000193);
  return `${foto.length}.${(h >>> 0).toString(36)}`;
}

/* código → registro. Sem código, ou com código repetido, fica de fora: não dá para saber de quem é a foto.
   Empresa é um registro só; vazia não conta: com o logotipo dentro deixaria de ser vazia e subiria no lugar da verdadeira */
function porCodigo(nome, valor) {
  const m = new Map(), repetidos = new Set();
  if (nome === "empresa") return valor && typeof valor === "object" && Object.keys(valor).length ? m.set("", valor) : m;
  (Array.isArray(valor) ? valor : []).forEach(x => {
    if (!x || typeof x !== "object" || x.id === undefined || x.id === null) return;
    const id = String(x.id);
    if (m.has(id)) repetidos.add(id); else m.set(id, x);
  });
  repetidos.forEach(id => m.delete(id));
  return m;
}
/* Por causa de uma foto, a aba só guarda de novo a lista dela se os registros são os que estão no aparelho. Atrasada, ela tiraria de lá o
   que a outra acabou de criar, com a foto. Maior, devolveria o que foi apagado, que subiria de novo, ou o que este acesso já não vê.
   Quando a nuvem a puser em dia, a gravação normal leva as fotos */
const mesmosRegistros = (guardados, meus) => guardados.size === meus.size && [...guardados.keys()].every(id => meus.has(id));
/* Troca os registros reconhecidos; os outros ficam como estão. Nada mudou: devolve o mesmo valor */
function trocar(nome, valor, registros, f) {
  let mudou = false;
  const um = (x, id) => {
    if (!x || registros.get(id) !== x) return x;
    const novo = f(x, id);
    if (novo !== x) mudou = true;
    return novo;
  };
  const novo = nome === "empresa" ? um(valor, "") : Array.isArray(valor) ? valor.map(x => um(x, String(x?.id))) : valor;
  return mudou ? novo : valor;
}

/* O registro com as fotos de fora. Nada mudou: devolve o mesmo registro.
   saiu(local, foto): foi tirada por alguém. nova(campo, foto): a pessoa acabou de pôr no registro, e fica.
   tirada(campo, foto): acabou de tirar, e não volta.
   Duas fotos boas no mesmo campo: vale a de fora; com soFalta, a do registro. cabe(valor) pode recusar a troca.
   perdoada(local, foto): saiu, mas só sai daqui se houver outra para o lugar */
function juntar(r, deFora, { onde, saiu, nova = () => false, tirada = () => false, soFalta = false, cabe = () => true, perdoada = () => false }) {
  let novo = r;
  const por = (campo, v) => {
    if (novo === r) novo = { ...r };
    if (v === undefined) delete novo[campo]; else novo[campo] = v;
  };
  for (const campo of new Set([...Object.keys(fotosDe(r)), ...Object.keys(deFora)])) {
    const a = r[campo], b = deFora[campo], local = `${onde}|${campo}`;
    if (Array.isArray(a) || Array.isArray(b)) { // fotos do RDO: soma as que faltam
      if (!Array.isArray(b) || !(vazio(a) || Array.isArray(a))) continue;
      const tem = a || [], faltam = b.filter(f => ehFoto(f) && !tem.includes(f) && !saiu(local, f) && !tirada(campo, f));
      if (faltam.length && cabe(a)) por(campo, [...tem, ...faltam]);
      continue;
    }
    const acabou = ehFoto(a) && nova(campo, a), aVale = acabou || (ehFoto(a) && !saiu(local, a)), bVale = ehFoto(b) && !saiu(local, b) && !tirada(campo, b);
    if (bVale && a !== b && (vazio(a) || ehFoto(a)) && !(aVale && (acabou || soFalta))) { if (cabe(a)) por(campo, b); }
    else if (ehFoto(a) && !aVale && !perdoada(local, a)) por(campo, undefined);
  }
  return novo;
}
/* As fotos guardadas no aparelho e, só onde ainda faltar, as que estavam à espera */
const completar = (r, guardadas, esperando = {}, opcoes) => juntar(juntar(r, guardadas, opcoes), esperando, { ...opcoes, soFalta: true });

/* prefixo(): começo das chaves da empresa aberta. permitido(nome, valor): o que este perfil pode ver.
   ativo(): dá para gravar agora (há sessão, não é a demonstração, gravação não suspensa) */
export function criarFotosEntreAbas({ prefixo, permitido, ativo }) {
  const memorias = new Map(), cadernos = new Map(); // por chave do aparelho
  let telas = null; // nome da lista → setState dela
  let relogio = 0;  // hora da última anotação que esta aba viu; a próxima é sempre mais nova

  const memoria = chave => {
    if (!memorias.has(chave)) memorias.set(chave, {
      valor: undefined,     // a lista desta aba na última gravação, sem o que veio da outra
      texto: null,          // o texto gravado, quando era só a lista desta aba
      comFoto: false,
      soltas: new Map(),    // id → fotos vistas em gravação da outra aba e que ainda não entraram na lista desta
      largadas: new Set(),  // fotos que saíram desta aba na limpeza do mês: só para ela
      perdoadas: new Map(), // anotação → hora: a foto estava no aparelho quando esta aba abriu, apesar da anotação
      trazidas: new Map(),  // campo → foto que veio da outra aba e ainda não passou por uma gravação
      vieram: new Map(),    // campo → a que já passou: está nesta aba, mas foi posta na outra
      daNuvem: new Map(),   // id → fotos que a nuvem acabou de tirar da lista desta aba
      pelaNuvem: new Map(), // campo → { marca, certa }: anotação da última que a nuvem tirou dele, e se a ordem é mesmo depois da foto
      postas: new Map(),    // campo → fotos do diário e do RDO que a pessoa pôs nesta aba e a outra ainda não mostrou que tem
      acertada: null,       // { lista, de }: a lista que só mudou por causa das fotos da outra aba, e a de antes
    });
    return memorias.get(chave);
  };
  const esperar = (m, id, fotos) => { if (Object.keys(fotos).length) m.soltas.set(id, { ...m.soltas.get(id), ...fotos }); };
  const largar = (m, local, fotos) => { const ficam = (m.postas.get(local) || []).filter(f => !fotos.includes(f)); if (ficam.length) m.postas.set(local, ficam); else m.postas.delete(local); };
  const passou = (m, local) => { m.vieram.set(local, m.trazidas.get(local)); m.trazidas.delete(local); };
  const veioDaOutra = (m, local, foto) => m.trazidas.get(local) === foto || m.vieram.get(local) === foto;
  /* Foto que a pessoa pôs nesta aba depois da última gravação dela (não veio da outra) */
  const postaAqui = (m, nome, id, antes) => (campo, foto) => antes.get(id)?.[campo] !== foto && !veioDaOutra(m, `${nome}|${id}|${campo}`, foto);
  /* E a que tirou: a anotação só vem com a próxima gravação. Os casos em que ela fica são os de montar(). Dar lugar à da outra aba não conta */
  const tiradaAqui = (m, nome, id, r, velho) => (campo, foto) => (r[campo] !== undefined || LIMPA_O_MES.has(nome)) && !emLista(r[campo]).includes(foto)
    && emLista(velho?.[campo]).includes(foto) && !(r[campo] && veioDaOutra(m, `${nome}|${id}|${campo}`, r[campo]));

  /* ── Caderno das fotos tiradas: "lista|id|campo|resumo" → hora em que saiu (negativa: em que voltou). Vale a última ──
     Cada aba grava o caderno inteiro, e uma pode passar por cima da outra: por isso cada uma soma tudo o que já viu e grava
     de novo o que faltar no aparelho. Na mesma hora, a foto fica. */
  function caderno(texto = localStorage.getItem(prefixo() + TIRADAS)) {
    const chave = prefixo() + TIRADAS;
    if (!cadernos.has(chave)) cadernos.set(chave, { marcas: new Map(), lido: null });
    const c = cadernos.get(chave);
    if (texto && texto !== c.lido) {
      c.lido = texto;
      try {
        Object.entries(JSON.parse(texto)).forEach(([marca, hora]) => {
          const minha = c.marcas.get(marca) || 0;
          if (!Number.isSafeInteger(hora) || Math.abs(hora) < Math.abs(minha) || (Math.abs(hora) === Math.abs(minha) && hora >= minha)) return;
          c.marcas.set(marca, hora);
          relogio = Math.max(relogio, Math.abs(hora));
        });
      } catch { /* caderno estragado: vale o que esta aba sabe */ }
    }
    return c.marcas;
  }
  const anotar = (marcas, marca, saiu) => { relogio = Math.max(Date.now(), relogio + 1); marcas.set(marca, saiu ? relogio : -relogio); };
  function guardarCaderno(marcas) {
    if (!marcas.size) return;
    const chave = prefixo() + TIRADAS, ordem = (a, b) => Math.abs(a[1]) - Math.abs(b[1]) || (a[0] < b[0] ? -1 : 1), todas = [...marcas].sort(ordem);
    for (let n = LIMITE_TIRADAS; n > 0; n >>= 2) { // memória cheia: ficam as mais novas que couberem
      const texto = JSON.stringify(Object.fromEntries(todas.slice(-n)));
      if (texto === localStorage.getItem(chave)) return;
      try { localStorage.setItem(chave, texto); return; } catch { /* não coube */ }
    }
  }
  const noAparelho = () => { try { return new Map(Object.entries(JSON.parse(localStorage.getItem(prefixo() + TIRADAS)) || {})); } catch { return new Map(); } };
  /* Esta foto saiu deste campo? O resumo só é calculado se há anotação para o campo */
  function conferir(marcas, largadas = []) {
    const todas = new Set(largadas);
    marcas.forEach((hora, marca) => { if (hora > 0) todas.add(marca); });
    const campos = new Set([...todas].map(k => k.slice(0, k.lastIndexOf("|"))));
    return (local, foto) => campos.has(local) && todas.has(`${local}|${resumo(foto)}`);
  }

  /* Aba aberta com uma foto anotada como tirada ainda no aparelho: outra gravou a lista antes de ser avisada. A foto não some por
     isso, mas a anotação continua valendo: perde para a que entrou no lugar, e sai se outra aba guardar o registro sem ela */
  const perdoar = (m, marcas) => (local, foto) => {
    const marca = m.perdoadas.size && `${local}|${resumo(foto)}`;
    return !!marca && m.perdoadas.has(marca) && m.perdoadas.get(marca) === marcas.get(marca);
  };

  function montar(nome, valor, json) {
    const chave = prefixo() + nome, m = memoria(chave), guardado = localStorage.getItem(chave), comFoto = temFotoNoTexto(json);
    const lembrar = texto => { m.valor = valor; m.texto = texto; m.comFoto = comFoto; };
    if (!comFoto && !m.comFoto && !m.soltas.size && !temFotoNoTexto(guardado)) return { json, gravou: () => lembrar(json), falhou() {} };

    const primeira = m.valor === undefined, marcas = caderno();
    const meus = porCodigo(nome, valor), antes = porCodigo(nome, m.valor);
    // O que está guardado saiu desta mesma aba: não há foto dos outros para procurar
    const outros = temFotoNoTexto(guardado) && guardado !== m.texto && guardado !== json ? porCodigo(nome, permitido(nome, JSON.parse(guardado))) : new Map();

    // Só entraram ou saíram fotos por causa da outra aba, e a pessoa não mexeu em nada aqui: a lista só vai para o aparelho se está em
    // dia com ele e tem foto que falta lá
    const soAcertou = !primeira && m.acertada?.lista === valor && m.acertada.de === m.valor;
    m.acertada = null;
    if (soAcertou && (!mesmosRegistros(porCodigo(nome, JSON.parse(guardado)), meus)
      || [...meus].every(([id, r]) => Object.entries(fotosDe(r)).every(([campo, v]) => emLista(v).every(f => emLista(outros.get(id)?.[campo]).includes(f)))))) {
      lembrar(null);
      m.trazidas.forEach((_, local) => passou(m, local));
      return { jaGuardado: true };
    }

    // 1) O que mudou nesta aba desde a última gravação dela
    const jaSaiu = conferir(marcas, m.largadas), tiradas = [], passaram = [], sairam = [], voltam = [];
    const ficam = new Map(); // a foto sumiu do registro sem ninguém tirar: formulário aberto antes dela, backup sem a foto
    let anotou = false;
    const saiuAqui = marca => { anotar(marcas, marca, true); tiradas.push(marca); anotou = true; };
    meus.forEach((r, id) => {
      const velho = antes.get(id);
      if (velho === r) return;
      const eram = fotosDe(velho), sao = fotosDe(r);
      new Set([...Object.keys(eram), ...Object.keys(sao)]).forEach(campo => {
        const local = `${nome}|${id}|${campo}`, antigas = emLista(eram[campo]), atuais = emLista(sao[campo]), sumiu = r[campo] === undefined;
        if (atuais.length && m.trazidas.get(local) === sao[campo]) { passaram.push(local); return; } // foi a outra aba, não a pessoa aqui
        antigas.filter(f => !atuais.includes(f)).forEach(f => {
          const marca = `${local}|${resumo(f)}`, daOutra = m.vieram.get(local) === f;
          if (daOutra) sairam.push(local);
          if (LIMPA_O_MES.has(nome) && (sumiu || Array.isArray(eram[campo]))) m.largadas.add(marca);
          else if (sumiu) ficam.set(id, { ...ficam.get(id), [campo]: f });
          else if (m.daNuvem.get(id)?.[campo] === f) {
            if (daOutra) voltam.push([id, { [campo]: f }]); // a outra é que sabe se ela ainda vale
            else if (m.pelaNuvem.get(local)?.certa && !marcas.has(marca)) { marcas.set(marca, PELA_NUVEM); tiradas.push(marca); anotou = true; }
          }
          else { saiuAqui(marca); largar(m, local, [f]); }
        });
        const novas = primeira || !LIMPA_O_MES.has(nome) ? [] : atuais.filter(f => !antigas.includes(f));
        if (novas.length) m.postas.set(local, [...(m.postas.get(local) || []), ...novas]);
        // Na primeira gravação ninguém mexeu em nada ainda: a que está igual no aparelho é perdoada, e as outras saem
        if (!primeira || guardado === json || outros.get(id)?.[campo] === sao[campo]) atuais.filter(f => !antigas.includes(f) && jaSaiu(local, f)).forEach(f => {
          const marca = `${local}|${resumo(f)}`;
          m.largadas.delete(marca);
          if (!(marcas.get(marca) > 0)) return;
          if (primeira) m.perdoadas.set(marca, marcas.get(marca)); else { anotar(marcas, marca, false); anotou = true; }
        });
        // A pessoa pôs outra foto: a que havia para o campo (no aparelho, à espera ou tirada pela nuvem) saiu agora pela mão dela.
        // Sem anotar, a aba que ainda tem a antiga na memória a poria no lugar da nova
        if (!primeira && ehFoto(sao[campo]) && !antigas.includes(sao[campo])) {
          const marcaDe = f => `${local}|${resumo(f)}`, daqui = marcaDe(sao[campo]);
          [...[outros.get(id)?.[campo], m.soltas.get(id)?.[campo]].filter(ehFoto).map(marcaDe), m.pelaNuvem.get(local)?.marca]
            .forEach(marca => { if (marca && marca !== daqui && !(marcas.get(marca) > PELA_NUVEM)) saiuAqui(marca); });
          m.pelaNuvem.delete(local);
        }
        if (!sumiu && m.soltas.has(id)) delete m.soltas.get(id)[campo]; // a pessoa decidiu aqui: a que esperava não entra mais
      });
    });

    // 2) As fotos da outra aba entram no texto que vai ser gravado
    outros.forEach((r, id) => { if (!meus.has(id)) esperar(m, id, fotosDe(r)); });
    voltam.forEach(([id, fotos]) => esperar(m, id, fotos));
    const saiu = conferir(marcas, m.largadas);
    const junto = trocar(nome, valor, meus, (r, id) => completar(r, fotosDe(outros.get(id)), { ...ficam.get(id), ...m.soltas.get(id) }, {
      onde: `${nome}|${id}`, saiu, nova: primeira ? undefined : postaAqui(m, nome, id, antes), perdoada: perdoar(m, marcas),
    }));

    // 3) A anotação vai antes da lista: a outra aba já a encontra quando for avisada
    if (anotou) guardarCaderno(marcas);
    return {
      json: junto === valor ? json : JSON.stringify(junto),
      gravou() {
        lembrar(junto === valor ? json : null);
        if (anotou) guardarCaderno(marcas); // não cabia: a foto que saiu da lista abriu espaço
        meus.forEach((_, id) => m.soltas.delete(id));
        passaram.forEach(local => passou(m, local));
        sairam.forEach(local => m.vieram.delete(local));
        // A ordem da nuvem vale uma vez. Se a foto ainda está no que foi gravado, a lista sem ela vem na próxima gravação
        m.daNuvem.forEach((fotos, id) => { if (!Object.entries(fotos).some(([campo, f]) => meus.get(id)?.[campo] === f)) m.daNuvem.delete(id); });
        if (junto !== valor) mostrar(nome);
      },
      falhou() { // a lista não coube: no aparelho continua a foto antiga, e a anotação não pode condená-la
        tiradas.forEach(marca => anotar(marcas, marca, false));
        if (tiradas.length) guardarCaderno(marcas);
      },
    };
  }

  /* Põe na tela desta aba a foto que falta. Devolve se no aparelho ficou faltando alguma que esta aba tem.
     avisado: o texto que a outra aba gravou. Se já não é o que está no aparelho, uma gravação daqui passou por cima dele */
  function mostrar(nome, avisado) {
    const mudarTela = telas?.[nome], chave = prefixo() + nome, m = memoria(chave), guardado = localStorage.getItem(chave), marcas = caderno();
    if (!mudarTela || guardado === null || m.valor === undefined) return false;
    const atropelado = avisado !== guardado && temFotoNoTexto(avisado);
    if (!atropelado && (guardado === m.texto ? !marcas.size : !m.comFoto && !temFotoNoTexto(guardado))) return false;
    const inteiro = JSON.parse(guardado), meus = porCodigo(nome, m.valor), outros = porCodigo(nome, permitido(nome, inteiro));
    if (atropelado) porCodigo(nome, permitido(nome, JSON.parse(avisado))).forEach((r, id) => esperar(m, id, fotosDe(r)));
    outros.forEach((r, id) => { if (!meus.has(id)) esperar(m, id, fotosDe(r)); });
    m.perdoadas.forEach((_, marca) => {
      const [, id, campo] = marca.split("|"), r = outros.get(id);
      if (r && vazio(r[campo])) m.perdoadas.delete(marca);
    });

    // Na tela só entra o que não muda o envio (jsonParaNuvem): campo sem nada, null ou já com foto. "" conta como dado da nuvem:
    // mexer nele antes de o registro novo chegar subiria a versão velha dos outros campos. RDO só sobe quando alguém o salva
    const soltas = new Map(m.soltas), perdoada = perdoar(m, marcas), cabe = a => nome === "rdos" || a !== "";
    // Sempre pergunta à tela, mesmo sem nada a trocar na última gravação: um pedido anterior, de outro aviso, pode estar na fila.
    // Este também pode esperar nela, e uma gravação daqui passar na frente: por isso as anotações são as da hora em que ele roda, e o que
    // a pessoa pôs ou tirou é contra a gravação que ele conhece (meus). Com o que se sabia antes, a foto trocada voltava e levava a nova
    mudarTela(atual => {
      const saiu = conferir(marcas, m.largadas);
      const lista = trocar(nome, atual, porCodigo(nome, atual), (r, id) => {
        const novo = completar(r, fotosDe(outros.get(id)), soltas.get(id), { onde: `${nome}|${id}`, saiu, cabe, perdoada,
          nova: postaAqui(m, nome, id, meus), tirada: tiradaAqui(m, nome, id, r, meus.get(id)) });
        if (novo !== r) new Set([...Object.keys(fotosDe(r)), ...Object.keys(fotosDe(novo))]).forEach(campo => {
          const local = `${nome}|${id}|${campo}`, foto = fotosDe(novo)[campo];
          if (r[campo] !== foto) { if (foto) m.trazidas.set(local, foto); else m.trazidas.delete(local); }
        });
        return novo;
      });
      if (lista !== atual) m.acertada = { lista, de: m.acertada?.lista === atual ? m.acertada.de : atual };
      return lista;
    });

    const guardados = porCodigo(nome, inteiro), postas = new Map();
    m.postas.forEach((fotos, local) => {
      const [, id, campo] = local.split("|"), minha = fotosDe(meus.get(id))[campo], faltam = emLista(minha).filter(f => fotos.includes(f));
      if (faltam.length) postas.set(id, { ...postas.get(id), [campo]: Array.isArray(minha) ? faltam : minha });
      if (guardado === avisado) largar(m, local, emLista(outros.get(id)?.[campo])); // a outra já tem: daqui em diante ela também responde pela foto
    });
    if (!mesmosRegistros(guardados, meus)) return false;

    // Aqui só valem as anotações de todos. A limpeza do mês não anota: no diário e no RDO a aba responde só pela foto que a pessoa pôs
    // nela, porque a que ela apenas lembra pode ter saído assim
    // Registro com menos campos que o meu é a ficha reduzida de quem perdeu o acesso: a foto não volta para ela
    const difere = saiuParaTodos => [...guardados].some(([id, r]) => {
      const meu = meus.get(id);
      if (Object.keys(meu).some(k => !(k in r) && meu[k] !== undefined && !emLista(meu[k]).length)) return false;
      return completar(r, (LIMPA_O_MES.has(nome) ? postas.get(id) : fotosDe(meu)) || {}, soltas.get(id), { onde: `${nome}|${id}`, saiu: saiuParaTodos, soFalta: true, perdoada }) !== r;
    });
    if (!difere(conferir(marcas))) return false;
    guardarCaderno(marcas);
    return difere(conferir(noAparelho()));
  }

  /* A anotação chegou depois da lista (memória cheia: ela só cabe quando a foto já saiu): a tela ainda mostra o que o aparelho não tem mais */
  function tirarDaTela(marcas) {
    new Set(marcas.map(marca => marca.split("|")[0])).forEach(nome => {
      if (!telas?.[nome]) return;
      const guardados = porCodigo(nome, JSON.parse(localStorage.getItem(prefixo() + nome))), meus = porCodigo(nome, memoria(prefixo() + nome).valor);
      const sobrou = marca => {
        const [lista, id, campo] = marca.split("|"), r = lista === nome && guardados.get(id);
        return !!r && emLista(meus.get(id)?.[campo]).some(f => !emLista(r[campo]).includes(f) && marca === `${nome}|${id}|${campo}|${resumo(f)}`);
      };
      if (marcas.some(sobrou)) mostrar(nome);
    });
  }

  /* A outra aba gravou */
  function conciliar(nome, avisado) {
    if (!telas?.[nome] || !ativo()) return;
    try {
      if (!mostrar(nome, avisado)) return;
      const chave = prefixo() + nome, { valor } = memoria(chave), g = montar(nome, valor, JSON.stringify(valor));
      try { localStorage.setItem(chave, g.json); } catch { g.falhou(); return; } // não coube: ninguém mexeu em nada aqui, não há o que avisar
      g.gravou();
    } catch (e) { console.warn("Fotos entre abas:", e); }
  }

  return {
    /* Chamado por store.set. null = grave como sempre; jaGuardado = não precisa gravar */
    preparar(nome, valor, json) {
      if (!LISTAS.has(nome) || !ativo()) return null;
      try { return montar(nome, valor, json); }
      catch (e) { console.warn("Fotos entre abas:", e); return null; }
    },
    /* Chamado por cloudSync quando a versão da nuvem entra no lugar do registro daqui. Repetir não muda nada.
       sabia: a última versão da nuvem que esta aba viu ou mandou. Se nela o campo já não ia (é o caso de quem tem foto), a ordem de
       tirar é mais nova que a foto desta aba */
    nuvemTirou(colecao, id, antes, depois, sabia) {
      const nome = colecao === "config" ? String(id) : colecao;
      if (!LISTAS.has(nome)) return;
      const saem = Object.entries(fotosDe(antes)).filter(([campo, v]) => ehFoto(v) && depois[campo] !== v);
      if (!saem.length) return;
      const m = memoria(prefixo() + nome), codigo = nome === "empresa" ? "" : String(id);
      let era = null;
      try { era = sabia ? JSON.parse(sabia) : null; } catch { /* sem saber, não é certa */ }
      m.daNuvem.set(codigo, Object.fromEntries(saem));
      saem.forEach(([campo, f]) => {
        const local = `${nome}|${codigo}|${campo}`;
        m.pelaNuvem.set(local, { marca: `${local}|${resumo(f)}`, certa: !!era && (era[campo] ?? null) === null && depois[campo] === "" });
      });
    },
    /* O evento "storage" só chega às OUTRAS abas. Devolve a função que para de ouvir */
    ouvir(setters, alvo = window) {
      telas = setters;
      const aoGravar = e => {
        if (!e.key || e.newValue === null || !e.key.startsWith(prefixo())) return;
        const nome = e.key.slice(prefixo().length);
        if (LISTAS.has(nome)) conciliar(nome, e.newValue);
        else if (nome === TIRADAS && ativo()) {
          const sabia = new Map(caderno("")), agora = caderno(e.newValue);
          guardarCaderno(caderno());
          try { tirarDaTela([...agora.keys()].filter(marca => agora.get(marca) > 0 && !(sabia.get(marca) > 0))); }
          catch (erro) { console.warn("Fotos entre abas:", erro); }
        }
      };
      alvo.addEventListener("storage", aoGravar);
      LISTAS.forEach(nome => conciliar(nome)); // o que foi gravado entre a leitura do aparelho e agora
      return () => { alvo.removeEventListener("storage", aoGravar); if (telas === setters) telas = null; };
    },
  };
}
