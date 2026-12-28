import test from 'node:test';
import assert from 'node:assert/strict';
import { nuvem, outroAparelho } from './apoio/firestoreFalso.mjs';
import { prepararApp, E } from './apoio/appNaNuvem.mjs';

/* O app inteiro como uma das abas; a outra é o próprio teste, que grava no localStorage e avisa com o evento "storage", como
   o navegador faz. As regras de cada caso estão em fotos-duas-abas.test.mjs; aqui se confere que as sete listas estão ligadas. */
const { act, ate, espera, local, preparar, encerrar } = await prepararApp();
test.after(encerrar);

const foto = nome => `data:image/jpeg;base64,${nome}${'x'.repeat(80)}`;
const LISTAS = {
  trabalhadores: ['trabalhadores/10', { id: 10, nome: 'Ana', cargo: 'Pedreiro', obraId: 1, diaria: '100' }, { foto: foto('ana'), docCpf: foto('cpf') }, { diaria: '120' }],
  diario: ['diario/1', { id: 1, obraId: 1, autor: 'Dona', texto: 'choveu', ts: 1 }, { foto: foto('diario') }, { texto: 'choveu forte' }],
  abastecimentos: ['abastecimentos/1', { id: 1, ativoId: 1, obraId: 1, litros: 50, valor: 300 }, { fotoCupom: foto('cupom') }, { litros: 55 }],
  recebimentos: ['recebimentos/1', { id: 1, obraId: 1, nota: '123' }, { foto: foto('nota') }, { nota: '124' }],
  despesasAvulsas: ['despesasAvulsas/1', { id: 1, obraId: 1, valor: 10, descricao: 'prego', data: '10/12/2026' }, { foto: foto('recibo') }, { valor: 12 }],
  rdos: ['rdos/1', { id: 1, obraId: 1, numero: 1, data: '10/12/2026', ts: 1, qtdFotosNaGaleria: 2 }, { fotos: [foto('r1'), foto('r2')] }, { observacoes: 'novo', atualizadoEm: 2 }],
  empresa: ['config/empresa', { id: 'empresa', razaoSocial: 'Teste', cafe: 5 }, { logoBase64: foto('logo') }, { cafe: 6 }],
};
const doRegistro = nome => (nome === 'empresa' ? local(nome) : local(nome)?.[0]);
const semId = ({ id, ...r }) => r;
/* A outra aba grava a lista e o navegador avisa esta */
const outraAbaGrava = (nome, registro) => act(async () => {
  const chave = `emp1_${nome}`, antigo = localStorage.getItem(chave), novo = JSON.stringify(nome === 'empresa' ? semId(registro) : [registro]);
  localStorage.setItem(chave, novo);
  window.dispatchEvent(new window.StorageEvent('storage', { key: chave, oldValue: antigo, newValue: novo }));
});
const noServidor = () => JSON.stringify([...nuvem.servidor].sort());
async function abrir() {
  await preparar(Object.fromEntries(Object.values(LISTAS).map(([doc, r]) => [`${E}/${doc}`, r])));
  await ate(() => Object.keys(LISTAS).every(nome => doRegistro(nome)), 'as sete listas chegaram');
  await espera(30);
}

test('foto posta em outra aba entra no app aberto nesta, fica quando o registro muda e não sobe', async () => {
  await abrir();
  const antes = noServidor();
  for (const [nome, [, r, fotos]] of Object.entries(LISTAS)) await outraAbaGrava(nome, { ...r, ...fotos });
  await espera(60);
  assert.equal(noServidor(), antes, 'nada foi para a nuvem por causa das fotos');

  // Outro aparelho muda o registro: o app guarda a lista inteira de novo, agora com a foto
  for (const [nome, [doc, r, fotos, mudou]] of Object.entries(LISTAS)) {
    await act(async () => outroAparelho.gravar(`${E}/${doc}`, { ...r, ...mudou }));
    const [campo, valor] = Object.entries(mudou)[0];
    await ate(() => doRegistro(nome)[campo] === valor, `${nome}: a mudança chegou aqui`);
    Object.entries(fotos).forEach(([c, f]) => assert.deepEqual(doRegistro(nome)[c], f, `${nome}.${c}`));
  }
  await espera(60);
  assert.ok(!noServidor().includes('data:'), 'foto nenhuma na nuvem');
});

/* Diário e RDO ficam de fora: lá a outra aba pode ter feito a limpeza do mês, e esta só repõe a foto posta nela */
test('a outra aba guarda a lista sem a foto que está nesta: a foto é reposta no aparelho', async () => {
  await abrir();
  for (const [nome, [, r, fotos]] of Object.entries(LISTAS)) await outraAbaGrava(nome, { ...r, ...fotos });
  await espera(30);
  for (const [nome, [, r, fotos]] of Object.entries(LISTAS).filter(([n]) => n !== 'diario' && n !== 'rdos')) {
    await outraAbaGrava(nome, r);
    Object.entries(fotos).forEach(([c, f]) => assert.deepEqual(doRegistro(nome)[c], f, `${nome}.${c}`));
  }
});
