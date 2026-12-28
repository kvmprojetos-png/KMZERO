import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* A conta de hora extra existia desde sempre no canteiro (o encarregado lançava as horas,
   o RDO gravava), mas não chegava na folha: TelaFolhaQuinzenal nem recebia os RDOs.
   Estes testes guardam a FIAÇÃO — se alguém desligar um fio, a suíte avisa. */

const ler = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const presenca = ler('src/screens/presenca.jsx');
const app = ler('src/KMZeroApp.jsx');
const sistema = ler('src/screens/sistema.jsx');
const equipe = ler('src/screens/equipe.jsx');
const catalogos = ler('src/data/catalogos.js');

test('a tela da folha recebe os RDOs (é onde as horas estão gravadas)', () => {
  const assinatura = presenca.match(/export function TelaFolhaQuinzenal\(\{[^}]*\}/)[0];
  assert.match(assinatura, /rdosEmitidos/);
  assert.match(app, /TelaFolhaQuinzenal[^\/]*rdosEmitidos=\{rdosEmitidos\}/);
});

test('as duas contas da folha (período e ciclo) consultam a hora extra', () => {
  assert.equal((presenca.match(/heNaFolha\(empresa, t\)/g) || []).length, 2, 'calcular e calcularCiclo');
  assert.equal((presenca.match(/horasExtrasDoPeriodo\(rdosEmitidos/g) || []).length, 2);
  assert.equal((presenca.match(/brutoSalarioFixo\(\{ salarioFixo/g) || []).length, 2);
  // e devolvem a HE para a tela e o PDF mostrarem
  assert.equal((presenca.match(/heHoras, heValor, heDias/g) || []).length, 2);
});

test('nenhuma jornada de 9h fica cravada no código da presença', () => {
  // o bug original: "> 9" em todo dia da semana, enquanto sexta propunha 8h
  const linhas = presenca.split('\n');
  const cravadas = linhas
    .map((l, i) => [i + 1, l])
    .filter(([, l]) => /horasTrabalhadas\[[^\]]+\]\s*(\|\|\s*9|\)\s*>\s*9)|horasM\[[^\]]+\]\)\s*\|\|\s*9/.test(l));
  assert.deepEqual(cravadas, [], 'use jornadaDoDia/horasExtrasDoDia de lib/folha.js');
});

test('a empresa tem onde ligar a hora extra, senão o parâmetro é letra morta', () => {
  assert.match(sistema, /set\("heAutomatica", e\.target\.checked\)/);
  for (const k of ['heHorasDia', 'heHorasSexta', 'heAdicional']) assert.match(sistema, new RegExp(`"${k}"`));
  // em branco volta a null (= padrão), não a zero
  assert.match(sistema, /\[\.\.\.CAMPOS_PRECO_ALIM, \.\.\.CAMPOS_HE\]/);
  for (const k of ['heAutomatica', 'heHorasDia', 'heHorasSexta', 'heAdicional']) assert.match(catalogos, new RegExp(k));
});

test('a ficha do colaborador pode abrir exceção, e segue a empresa quando não diz nada', () => {
  assert.match(equipe, /pagaHoraExtra/);
  assert.match(equipe, /o\.k === "pagaHoraExtra" \? empresa\?\.heAutomatica === true : ehCLT/);
});
