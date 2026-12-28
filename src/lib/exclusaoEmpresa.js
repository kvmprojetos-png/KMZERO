/* Confirmação da exclusão da empresa: o nome digitado tem de bater com o cadastrado,
   sem diferença de maiúsculas e espaços. Compartilhado entre a tela (aviso rápido) e o
   servidor (api/_lib/excluirEmpresa.js, que é quem decide) para as duas nunca divergirem. */
export const normalizarConfirmacao = v => String(v == null ? "" : v)
  .normalize("NFC").trim().split(" ").filter(Boolean).join(" ").toLowerCase();
export const nomeDaEmpresa = dados => String((dados && (dados.nomeFantasia || dados.razaoSocial)) || "").trim();
// Empresa sem nome cadastrado: a palavra EXCLUIR
export const confirmacaoEsperada = dados => nomeDaEmpresa(dados) || "EXCLUIR";
