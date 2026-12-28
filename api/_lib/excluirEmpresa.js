/* Exclusão definitiva de uma empresa (LGPD-03 / BUG-11 da auditoria de dez/2026).

   Antes não havia caminho nenhum. As regras têm allow delete: if false em empresas/{id}
   de propósito — apagar só o pai deixa subcoleções órfãs e libera o ID para outro login
   reivindicar — e o comentário delas já pedia "rotina administrativa com limpeza completa
   e ID reservado". É esta. E o botão "Reset Total" do app, que promete apagar "obras,
   trabalhadores, acessos, empresa, TUDO", só limpava o localStorage do aparelho: com a
   nuvem ativa tudo voltava na recarga.

   Ordem, e por quê:
     1. lápide em empresasExcluidas/{id} ANTES de apagar qualquer coisa: reserva o ID
        (as regras recusam criar empresas/{id} com lápide) e permite retomar;
     2. arquivos no Storage: fotos (empresas/{id}/) e os backups do servidor
        (_backups/{id}/) — que ficam fora da árvore e guardam uma cópia integral;
     3. as subcoleções de empresas/{id} (tudo que a empresa lançou);
     4. convites e perfis dos colegas, que vivem fora da árvore (convites/, usuarios/),
        lidos de novo agora: quem aceitou convite durante o passo 2 também sai;
     5. o documento da empresa e o perfil do dono, juntos. Ficam por último porque é por
        eles que a tela reconhece o dono: se a função cair antes, ele ainda consegue repetir;
     6. os passos 2 e 3 outra vez: até perder o perfil, um aparelho aberto podia regravar;
     7. lápide concluída;
     8. sessões abertas de todo mundo encerradas — por último e em melhor esforço: é
        higiene, os dados já saíram.

   Retomada: se a função cair no meio (tempo esgotado, rede), o dono repete. Depois do
   passo 5 a empresa não existe mais, então a autorização passa a vir da lápide: mesmo
   uid e etapa ainda não concluída. Cada passo tolera o que já foi apagado.

   As contas Google das pessoas não são apagadas: não são dados da empresa, e a pessoa
   pode estar em outro lugar amanhã. O que liga a conta à empresa (o perfil) sai. */

const VERSAO = 1;
const ID_VALIDO = /^[A-Za-z0-9_-]{1,200}$/;
const idValido = v => typeof v === "string" && ID_VALIDO.test(v) && v !== "demo";

export class ErroExclusao extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

import { normalizarConfirmacao, nomeDaEmpresa, confirmacaoEsperada } from "../../src/lib/exclusaoEmpresa.js";
export { normalizarConfirmacao, nomeDaEmpresa, confirmacaoEsperada } from "../../src/lib/exclusaoEmpresa.js";

// O nome aparece em dois lugares: empresas/{id} (o do cadastro) e config/empresa (o que se edita
// em Sistema → Empresa, e que a tela mostra). Vale qualquer um dos dois; a mensagem cita o da tela.
async function autorizar(db, empresaId, uid) {
  const [empresa, cadastro, perfil, lapide] = await Promise.all([
    db.doc("empresas/" + empresaId).get(),
    db.doc("empresas/" + empresaId + "/config/empresa").get(),
    db.doc("usuarios/" + uid).get(),
    db.doc("empresasExcluidas/" + empresaId).get(),
  ]);
  if (empresa.exists) {
    const p = perfil.exists ? perfil.data() : null;
    if (empresa.data()?.gestorUid !== uid || !p || p.empresaId !== empresaId || p.ativo === false) {
      throw new ErroExclusao(403, "Só o dono da empresa pode excluí-la.");
    }
    const l = lapide.exists ? lapide.data() : null;
    const daTela = cadastro.exists ? nomeDaEmpresa(cadastro.data()) : "";
    const aceitos = [daTela, confirmacaoEsperada(empresa.data()), l?.porUid === uid ? l.confirmacao : ""].filter(Boolean);
    return { esperado: aceitos[0], aceitos, retomada: !!l && l.porUid === uid && l.etapa !== "concluida" };
  }
  const l = lapide.exists ? lapide.data() : null;
  if (l && l.porUid === uid && l.etapa !== "concluida") return { esperado: l.confirmacao, aceitos: [l.confirmacao], retomada: true };
  if (l && l.etapa === "concluida") throw new ErroExclusao(410, "Esta empresa já foi excluída.");
  throw new ErroExclusao(403, "Só o dono da empresa pode excluí-la.");
}

// Lista e apaga sempre a PRIMEIRA página até esvaziar: paginar com token sobre uma
// listagem que está sendo apagada pula objetos. Oito por vez, como o backup.
async function apagarPrefixo(bucket, prefixo) {
  let total = 0;
  for (let rodada = 0; rodada < 2000; rodada++) {
    const [arquivos] = await bucket.getFiles({ prefix: prefixo, autoPaginate: false, maxResults: 1000 });
    if (!arquivos.length) return total;
    let apagadosNaRodada = 0;
    for (let i = 0; i < arquivos.length; i += 8) {
      await Promise.all(arquivos.slice(i, i + 8).map(async a => {
        if (!a.name.startsWith(prefixo)) throw new Error("Objeto fora da empresa na exclusão.");
        try { await a.delete(); total++; apagadosNaRodada++; }
        catch (e) { if (Number(e.code) !== 404) throw e; }
      }));
    }
    // listagem ainda devolvendo só o que já sumiu (consistência eventual): não girar
    if (!apagadosNaRodada) return total;
  }
  throw new Error("Arquivos demais para uma única exclusão. Repita para continuar.");
}

export async function excluirEmpresa({ db, auth, bucket, empresaId, uid, confirmacao, backupBaixado, simular = false, agora = () => Date.now() }) {
  if (!idValido(empresaId) || !idValido(uid)) throw new ErroExclusao(400, "Empresa inválida.");
  const { esperado, aceitos, retomada } = await autorizar(db, empresaId, uid);
  // A guarda trabalhista e fiscal é obrigação da empresa, não do aplicativo: sem cópia
  // dela, a exclusão apagaria o único registro. A confirmação é da pessoa, na tela.
  if (backupBaixado !== true) throw new ErroExclusao(400, "Baixe o backup e confirme que guardou antes de excluir.");
  if (!aceitos.some(nome => normalizarConfirmacao(nome) === normalizarConfirmacao(confirmacao))) {
    throw new ErroExclusao(400, "Para confirmar, digite exatamente: " + esperado);
  }
  const lerPessoas = () => Promise.all([
    db.collection("usuarios").where("empresaId", "==", empresaId).get(),
    db.collection("convites").where("empresaId", "==", empresaId).get(),
  ]);
  if (simular) {
    const [membros, convites] = await lerPessoas();
    return { ok: true, simulado: true, pessoas: membros.docs.length, convites: convites.docs.length };
  }

  const raiz = db.doc("empresas/" + empresaId);
  const lapide = db.doc("empresasExcluidas/" + empresaId);
  if (!retomada) await lapide.set({ porUid: uid, confirmacao: esperado, etapa: "iniciada", iniciadaEm: agora(), versao: VERSAO });

  let arquivos = 0;
  const limpar = async () => {
    for (const prefixo of ["empresas/" + empresaId + "/", "_backups/" + empresaId + "/"]) arquivos += await apagarPrefixo(bucket, prefixo);
    for (const colecao of await raiz.listCollections()) await db.recursiveDelete(colecao);
  };
  await limpar();

  const [membros, convites] = await lerPessoas();
  const daEmpresa = lista => lista.docs.filter(d => d.data()?.empresaId === empresaId);
  for (const d of daEmpresa(convites)) await d.ref.delete();
  const pessoas = daEmpresa(membros);
  for (const d of pessoas) if (d.id !== uid) await d.ref.delete();
  const ultimo = db.batch();
  ultimo.delete(raiz);
  pessoas.filter(d => d.id === uid).forEach(d => ultimo.delete(d.ref));
  await ultimo.commit();

  await limpar();
  await lapide.set({ etapa: "concluida", concluidaEm: agora(), pessoas: pessoas.length, convites: convites.docs.length, arquivos }, { merge: true });

  let sessoes = 0;
  for (const { id } of pessoas) {
    try { await auth.revokeRefreshTokens(id); sessoes++; } catch { /* melhor esforço */ }
  }
  return { ok: true, pessoas: pessoas.length, convites: convites.docs.length, arquivos, sessoes };
}
