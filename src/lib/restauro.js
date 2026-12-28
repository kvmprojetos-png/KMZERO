/* RESTAURAR BACKUP: o que entra e o que fica.
   O normal é COMPLETAR: entra o que falta, e o que já existe fica como está hoje. Depois do backup alguém aprovou
   pedido, corrigiu ponto, mudou diária, quitou vale e refez RDO; um arquivo velho não pode desfazer isso, ainda mais
   na empresa inteira. Fazer o que existe voltar a ser como no arquivo é escolha explícita na tela (trocar). */
import { normalizarColecao } from "./ids.js";
import { jsonEstavel, semDataUrl, temDataUrl, mesclarAnexosLocais, versaoRdo } from "./store.js";

const LISTAS = ["obras", "trabalhadores", "equips", "pedidos", "usuarios", "mensagens", "diario", "ativos", "abastecimentos", "ferias", "rdosEmitidos",
  "produtividade", "recebimentos", "movimentacoes", "ferramentas", "links", "adiantamentos", "manutencoes", "folhasSalvas", "movEquip",
  "despesasAvulsas", "fotosObras", "fornecedores", "clientes"];
const FOTO_SO_NO_APARELHO = new Set(["trabalhadores", "abastecimentos", "recebimentos", "despesasAvulsas"]); // a de RDO e diário está na galeria
const temId = x => !!x && x.id !== undefined && x.id !== null;
const vazio = v => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
// Conteúdo comparável: foto não vai para a nuvem com o registro, e campo undefined não existe no arquivo
const conteudo = ({ fotos, foto, qtdFotosNaGaleria, ...x }) => jsonEstavel(JSON.parse(JSON.stringify(semDataUrl(x))));

/* atual = o que existe hoje, com o que está no servidor. Devolve:
   entram[campo] = o que será gravado; fotos[campo] = registros do arquivo cuja foto o daqui perdeu (não vem da nuvem);
   faltam = quantos só o arquivo tem; mudaram = quantos existem e estão diferentes no arquivo. */
export function planoDoRestauro(dados, atual, trocar = false) {
  const entram = {}, fotos = {};
  let faltam = 0, mudaram = 0;
  const decidir = (existe, igual) => {
    if (!existe) { faltam++; return true; }
    if (igual) return false;
    mudaram++;
    return trocar;
  };

  LISTAS.filter(campo => Array.isArray(dados[campo])).forEach(campo => {
    const hoje = new Map((atual[campo] || []).filter(temId).map(x => [String(x.id), x]));
    entram[campo] = normalizarColecao(campo, dados[campo]).filter(temId).filter(x => {
      const a = hoje.get(String(x.id));
      // RDO tem versão: o do arquivo só passa na frente se foi refeito depois (editado aqui e nunca enviado)
      if (a && campo === "rdosEmitidos" && versaoRdo(x) > versaoRdo(a)) return decidir(false);
      return decidir(!!a, !!a && (campo === "fotosObras" || conteudo(a) === conteudo(x))); // foto que já existe nunca é trocada
    });
    if (FOTO_SO_NO_APARELHO.has(campo)) fotos[campo] = dados[campo].filter(x => temId(x) && temDataUrl(x) && hoje.has(String(x.id)) && !temDataUrl(hoje.get(String(x.id))));
  });

  if (dados.historico) {
    entram.historico = {};
    Object.entries(dados.historico).forEach(([dia, pessoas]) => Object.entries(pessoas || {}).forEach(([id, status]) => {
      const a = atual.historico?.[dia]?.[id];
      if (status && decidir(!!a, a === status)) entram.historico[dia] = { ...entram.historico[dia], [id]: status };
    }));
  }
  if (dados.cronogramas) {
    entram.cronogramas = Object.fromEntries(Object.entries(dados.cronogramas).filter(([id, etapas]) => {
      const a = atual.cronogramas?.[id];
      return !vazio(etapas) && decidir(!vazio(a), jsonEstavel(a) === jsonEstavel(etapas));
    }));
  }
  if (dados.empresa) {
    const campos = Object.entries(dados.empresa).filter(([k, v]) => !vazio(v) && jsonEstavel(v) !== jsonEstavel(atual.empresa?.[k]));
    const novos = campos.filter(([k]) => vazio(atual.empresa?.[k]));
    if (novos.length) faltam++;
    if (campos.length > novos.length) mudaram++;
    entram.empresa = trocar ? dados.empresa : Object.fromEntries(novos);
  }
  return { entram, fotos, faltam, mudaram };
}

/* Lista de hoje com o que o plano mandou entrar. O que já existe não é tocado (salvo trocar); só recebe a foto de volta. */
export function juntarDoArquivo(hoje, entram, fotos = [], trocar = false) {
  const m = new Map((Array.isArray(hoje) ? hoje : []).map(x => [String(x?.id), x]));
  fotos.forEach(x => {
    const a = m.get(String(x.id));
    if (a && !temDataUrl(a)) m.set(String(x.id), mesclarAnexosLocais(a, x));
  });
  (entram || []).forEach(x => { if (trocar || !m.has(String(x.id))) m.set(String(x.id), x); });
  return [...m.values()];
}
