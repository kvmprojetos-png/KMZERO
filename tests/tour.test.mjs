import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync, readFileSync } from 'node:fs';
import { TUTORIAIS } from '../src/data/tutoriais.js';
import { GRUPOS_MENU, telaPermitida } from '../src/components/menuGrupos.js';
import { passosDoTour, tutoriaisDaPessoa, destinoDoTutorial, TOUR_RAPIDO, minutos, tutorialDaTela } from '../src/lib/tour.js';

const dono = { perfil: 'gestor' };
const financeiro = { perfil: 'gestor', acessos: ['visao', 'financeiro', 'suprimentos', 'equipe'] };
const encarregado = { perfil: 'encarregado', obraId: 1 };
const telasDoMenu = GRUPOS_MENU.filter(g => !g.somenteEmail).flatMap(g => g.itens.map(i => i.nav));

test('toda tela do menu tem tutorial, e nenhum tutorial aponta para tela que não existe', () => {
  const comVideo = new Set(TUTORIAIS.map(t => t.tela));
  assert.deepEqual(telasDoMenu.filter(t => !comVideo.has(t)), [], 'telas sem tutorial: escreva no roteiro.txt e grave');
  assert.deepEqual(TUTORIAIS.filter(t => !['campo', 'entrada'].includes(t.tela) && !telasDoMenu.includes(t.tela)).map(t => t.id), []);
  assert.equal(new Set(TUTORIAIS.map(t => t.id)).size, TUTORIAIS.length, 'id repetido');
});

test('cada tutorial tem vídeo, miniatura, resumo e duração', () => {
  for (const t of TUTORIAIS) {
    for (const ext of ['mp4', 'jpg']) {
      const p = new URL(`../public/tutoriais/${t.id}.${ext}`, import.meta.url);
      assert.ok(existsSync(p) && statSync(p).size > 5000, `falta public/tutoriais/${t.id}.${ext}`);
    }
    assert.ok(t.titulo && t.resumo && t.pontos.length && t.grupo && t.dur > 5, t.id);
  }
});

test('o tour só abre telas que a pessoa pode abrir', () => {
  for (const u of [dono, financeiro]) for (const p of passosDoTour(u)) if (p.destino) assert.ok(telaPermitida(u, p.destino), p.id);
  const ids = passosDoTour(financeiro).map(p => p.id);
  assert.ok(ids.includes('custos') && ids.includes('ajuda') && !ids.includes('acessos') && !ids.includes('rdo'));
  assert.deepEqual(tutoriaisDaPessoa(encarregado).filter(t => t.tela !== 'campo').map(t => t.id), ['entrar']);
});

test('o encarregado passa pelas telas do canteiro; no escritório elas aparecem só em vídeo', () => {
  const app = readFileSync(new URL('../src/KMZeroApp.jsx', import.meta.url), 'utf8');
  for (const p of passosDoTour(encarregado)) {
    assert.ok(p.destino, `${p.id} sem tela no app de campo`);
    assert.ok(app.includes(`case "${p.destino}":`), `tela ${p.destino} não existe`);
  }
  assert.ok(passosDoTour(dono).filter(p => p.tela === 'campo').every(p => p.destino === null));
  assert.equal(destinoDoTutorial(TUTORIAIS.find(t => t.id === 'entrar'), dono), null);
});

test('o tour rápido é uma parte do completo, na mesma ordem', () => {
  const completo = passosDoTour(dono).map(p => p.id), rapido = passosDoTour(dono, 'rapido').map(p => p.id);
  assert.equal(rapido.length, TOUR_RAPIDO.length);
  assert.deepEqual(rapido, completo.filter(id => rapido.includes(id)));
});

test('o botãozinho de cada tela abre o vídeo daquela tela', () => {
  for (const tela of telasDoMenu) assert.equal(tutorialDaTela(tela, dono)?.id, tela);
  const campo = { home: 'campo_inicio', fluxo: 'campo_presenca', material: 'campo_material', fotos_solo: 'campo_fotos', equip_solo: 'campo_equip', solicitar_mov: 'campo_mov', mov_equip: 'campo_mov', diario: 'diario', avisos: 'avisos' };
  for (const [tela, id] of Object.entries(campo)) assert.equal(tutorialDaTela(tela, encarregado)?.id, id);
  assert.equal(tutorialDaTela('trab_detalhe', dono).id, 'equipe');
  assert.equal(tutorialDaTela('pedido_detalhe', dono).id, 'pedidos');
  assert.equal(tutorialDaTela('login', null).id, 'entrar');
  assert.equal(tutorialDaTela('minha_conta', dono), null, 'tela sem vídeo não mostra botão');
  // Tela nova no app precisa de vídeo ou entrar nesta lista de propósito
  const app = readFileSync(new URL('../src/KMZeroApp.jsx', import.meta.url), 'utf8');
  const semVideo = ['primeiro_acesso', 'registro', 'convite_empresa', 'relatorio', 'minha_conta', 'diagnostico', 'zerar_tudo', 'gerar_simulacao'];
  const telas = [...app.slice(app.indexOf('case "login":')).matchAll(/^ {6}case "([a-z_]+)":/gm)].map(m => m[1]);
  assert.ok(telas.length > 50);
  assert.deepEqual(telas.filter(t => !tutorialDaTela(t, dono) && !semVideo.includes(t)), []);
});

test('duração em minutos e segundos', () => {
  assert.equal(minutos(65), '1:05'); assert.equal(minutos(59.6), '1:00'); assert.equal(minutos(8), '0:08');
});
