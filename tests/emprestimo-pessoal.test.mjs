// "Apenas hoje": a pessoa volta para a obra de casa pela rotina da madrugada, mesmo que o escritório não abra o app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FieldValue } from 'firebase-admin/firestore';
import { devolverEmprestados } from '../api/_lib/emprestimoPessoal.js';
import { verificarEmpresa } from '../api/cron-avisos.js';

const HOJE = '2026-12-18'; // sexta
function nuvem(docs) {
  const ref = caminho => ({ caminho, get: async () => ({ exists: caminho in docs, data: () => docs[caminho] }) });
  const empresa = { collection: c => ({ doc: id => ref(`${c}/${id}`) }) };
  const db = { runTransaction: async f => {
    const fila = [];
    const r = await f({ get: x => x.get(), update: (x, d) => fila.push([x.caminho, { ...docs[x.caminho], ...d }]), set: (x, d) => fila.push([x.caminho, d]) });
    for (const [c, d] of fila) docs[c] = Object.fromEntries(Object.entries(d).filter(([, v]) => !(v instanceof FieldValue && v.isEqual(FieldValue.delete()))));
    return r;
  } };
  return { db, empresa, docs };
}
const emprestada = (id, dia) => ({ id, nome: 'P' + id, cargo: 'Pedreiro', diaria: '150', obraId: 2, obraTemporaria: { origem: 1, destino: 2, dia } });

test('de madrugada volta quem foi emprestado ontem ou antes; quem foi emprestado hoje fica', async () => {
  const { db, empresa, docs } = nuvem({
    'trabalhadores/10': emprestada(10, '2026-12-17'), 'trabalhadores/11': emprestada(11, HOJE), 'trabalhadores/12': emprestada(12, '2026-12-11'),
  });
  const lidos = [docs['trabalhadores/10'], docs['trabalhadores/11'], docs['trabalhadores/12'], { id: 13, obraId: 1 }];
  assert.deepEqual(await devolverEmprestados(db, empresa, lidos, HOJE), [10, 12]);
  assert.deepEqual([docs['trabalhadores/10'].obraId, docs['trabalhadores/10'].obraTemporaria], [1, undefined]);
  assert.equal(docs['trabalhadores/11'].obraId, 2);
  assert.equal(docs['trabalhadoresCampo/10'].obraId, 1, 'o encarregado da obra dela volta a vê-la');
  assert.equal(docs['trabalhadoresCampo/10'].diaria, undefined, 'a cópia do canteiro continua sem salário');
});

test('a rotina da madrugada só devolve: não grava aviso nem manda notificação às 4h', async () => {
  const { db, empresa, docs } = nuvem({ 'trabalhadores/10': emprestada(10, '2026-12-17') });
  const lista = nome => Object.entries(docs).filter(([c]) => c.startsWith(nome + '/')).map(([, d]) => ({ data: () => d }));
  db.collection = () => ({ doc: () => ({ collection: nome => ({ ...empresa.collection(nome), get: async () => ({ docs: lista(nome) }) }) }) });
  const mensageiro = new Proxy({}, { get: () => { throw new Error('não pode notificar'); } });
  assert.deepEqual(await verificarEmpresa(db, mensageiro, 'emp1', 'virada', HOJE), { devolvidos: 1 });
  assert.deepEqual(Object.keys(docs).sort(), ['trabalhadores/10', 'trabalhadoresCampo/10']);
  const { crons } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.ok(crons.some(c => c.path === '/api/cron-avisos?etapa=virada' && c.schedule === '0 7 * * *'), '7h UTC = 4h de Brasília, uma vez por dia (limite do plano)');
});

test('a ficha mudada no escritório depois da leitura não é desfeita', async () => {
  const { db, empresa, docs } = nuvem({ 'trabalhadores/10': emprestada(10, '2026-12-17') });
  const lidos = [docs['trabalhadores/10']];
  docs['trabalhadores/10'] = { ...docs['trabalhadores/10'], diaria: '180', obraId: 3 }; // transferida de vez e com aumento
  await devolverEmprestados(db, empresa, lidos, HOJE);
  assert.deepEqual(docs['trabalhadores/10'], { id: 10, nome: 'P10', cargo: 'Pedreiro', diaria: '180', obraId: 3 });
});

test('a falha ao devolver uma pessoa não segura as que vêm depois', async t => {
  const erros = t.mock.method(console, 'error', () => {});
  const { db, empresa, docs } = nuvem({ 'trabalhadores/10': emprestada(10, '2026-12-17'), 'trabalhadores/12': emprestada(12, '2026-12-17') });
  const { runTransaction } = db;
  let vez = 0;
  db.runTransaction = f => (++vez === 1 ? Promise.reject(Object.assign(new Error('sem conexão'), { code: 14 })) : runTransaction(f));
  assert.deepEqual(await devolverEmprestados(db, empresa, [docs['trabalhadores/10'], docs['trabalhadores/12']], HOJE), [12]);
  assert.equal(docs['trabalhadores/12'].obraId, 1);
  assert.deepEqual([docs['trabalhadores/10'].obraId, docs['trabalhadores/10'].obraTemporaria.origem], [2, 1], 'a que falhou continua marcada para voltar depois');
  assert.deepEqual(erros.mock.calls[0].arguments, ['virada', 10, 14], 'a falha fica no registro do servidor');
});
