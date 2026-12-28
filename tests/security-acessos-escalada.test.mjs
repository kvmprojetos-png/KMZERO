import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* VULN-02 da auditoria de dez/2026 — escalada vertical de privilégio.
   Um gestor restrito a ['visao', 'sistema'] (TI/administrativo, sem financeiro, sem
   equipe, sem obras) convidava uma conta sua com acessos: null, ou promovia um colega
   em usuarios/{outroUid}, e passava a ler e exportar salários, CPF, PIX e contratos da
   empresa inteira. As regras checavam só acessosValidos(): que a lista fosse de áreas
   conhecidas — nunca que estivesse contida nas áreas de quem concede.

   As regras de verdade rodam contra o emulador (npm run test:security:rules). Estes
   testes guardam a fiação e a lógica, e rodam sem emulador nem Java. */

const ler = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const regras = ler('firestore.rules');
const auth = ler('src/screens/auth.jsx');
const vezes = (txt, trecho) => txt.split(trecho).length - 1;
const semComentarios = regras
  .split(String.fromCharCode(10))
  .map(l => l.split('//')[0])
  .join(String.fromCharCode(10));

/* ── o modelo da regra, para a lógica ficar documentada e testada ───────── */
// espelha podeConcederAcessos() em firestore.rules
const podeConceder = (minhas, novas) =>
  minhas === null || (Array.isArray(novas) && novas.every(a => minhas.includes(a)));

test('quem tem acesso total concede qualquer coisa', () => {
  assert.equal(podeConceder(null, null), true);
  assert.equal(podeConceder(null, ['visao', 'financeiro', 'equipe']), true);
  assert.equal(podeConceder(null, []), true);
});

test('restrito NUNCA concede acesso total', () => {
  assert.equal(podeConceder(['visao', 'sistema'], null), false);
  assert.equal(podeConceder(['visao', 'obras', 'equipe', 'campo', 'suprimentos', 'equipamentos', 'financeiro', 'sistema'], null), false);
});

test('restrito concede apenas áreas que ele próprio tem', () => {
  const admin = ['visao', 'sistema'];
  assert.equal(podeConceder(admin, ['visao', 'sistema']), true);  // igual: horizontal, vale
  assert.equal(podeConceder(admin, ['visao']), true);             // menos: vale
  assert.equal(podeConceder(admin, []), true);
  assert.equal(podeConceder(admin, ['visao', 'financeiro']), false); // era a escalada
  assert.equal(podeConceder(admin, ['equipe']), false);
  assert.equal(podeConceder(admin, ['obras']), false);
});

/* ── fiação nas regras ─────────────────────────────────── */

test('podeConcederAcessos existe e exige o subconjunto', () => {
  assert.ok(regras.includes('function podeConcederAcessos(novo)'));
  assert.ok(regras.includes('function tenhoAcessoTotal()'));
  assert.ok(regras.includes('souGestor() && acessosDe(perfil()) == null'));
  // o acesso total só por tenhoAcessoTotal(); restrito passa pelo hasAll
  // o hasAll nunca é alcançado com null: o "is list" dos dois lados é explícito,
  // sem depender do curto-circuito do ||
  assert.ok(regras.includes('acessosDe(perfil()) is list && acessosDe(novo) is list'));
  assert.ok(regras.includes('acessosDe(perfil()).hasAll(acessosDe(novo))'));
});

test('os três caminhos que concedem acesso passam pela guarda', () => {
  // convites/{email} create e update, e usuarios/{uid} update.
  // Eram quatro: o create de usuarios/{uid} tinha um ramo administrativo, tirado na VULN-03
  // (ninguém cria o perfil de outra pessoa), então não há mais o que guardar ali.
  assert.equal(vezes(semComentarios, 'podeConcederAcessos(request.resource.data)'), 3);
  // e o administrador nunca chega ao update sem ela
  assert.ok(semComentarios.includes('possoAdministrar() && podeConcederAcessos(request.resource.data)'));
});

test('acessosValidos sozinho sobra só onde a pessoa cria o PRÓPRIO perfil', () => {
  // usuarios/{uid}: ramo (a) dono concluindo o cadastro e (b) convidado entrando pela 1ª vez.
  // Nesses dois a pessoa ainda não tem perfil, então exigir podeConcederAcessos trancaria
  // o cadastro e o 1º login para fora. Quem limita o ramo (b) é conviteValeParaMim().
  assert.equal(vezes(semComentarios, 'acessosValidos(request.resource.data)'), 2);
  assert.ok(regras.includes('get(caminhoConvite()).data.get(') && regras.includes('== acessosDe(novo)'));
  // nos convites não sobrou nenhuma checagem solta
  const convites = semComentarios.slice(semComentarios.indexOf('match /convites/'));
  const bloco = convites.slice(0, convites.indexOf('match /empresas/'));
  assert.equal(vezes(bloco, 'acessosValidos('), 0);
  assert.equal(vezes(bloco, 'podeConcederAcessos('), 2);
});

test('o dono da empresa não pode ser trocado (vira dono = vira acesso total)', () => {
  assert.ok(semComentarios.includes('request.resource.data.gestorUid == resource.data.gestorUid'));
});

test('as regras continuam com os delimitadores equilibrados', () => {
  for (const [abre, fecha] of [['(', ')'], ['{', '}'], ['[', ']']]) {
    assert.equal(vezes(semComentarios, abre), vezes(semComentarios, fecha), abre + fecha);
  }
});

/* ── a tela não oferece o que o servidor recusa ──────────────────── */

test('Usuários e acessos só oferece áreas que o administrador tem', () => {
  assert.ok(auth.includes('const minhasAreas = acessosParaGravar(usuario?.acessos)'));
  assert.ok(auth.includes('const areasQuePossoDar = podeConcederTudo ? AREAS_ACESSO : AREAS_ACESSO.filter(id => minhasAreas.includes(id))'));
  // "Tudo" fica fora da lista de quem é restrito
  assert.ok(auth.includes('OPCOES_AREAS.filter(p => p.id === "personalizado" || podeConcederAreas('));
  // caixa de área que o administrador não tem fica desligada, e alternarArea recusa
  assert.ok(auth.includes('const foraDoMeu = !areasQuePossoDar.includes(g.id)'));
  assert.ok(auth.includes('disabled={fixa || foraDoMeu}'));
  assert.ok(auth.includes('if (!areasQuePossoDar.includes(id)) return f;'));
  // e uma guarda antes de gravar
  assert.ok(auth.includes('!podeConcederAreas(acessosParaGravar(form.acessos))'));
});

/* ── VULN-03: ninguém cria o perfil de outra pessoa ──────────────── */

test('criar usuarios/{uid} só para si mesmo, com o e-mail da própria conta', () => {
  const criar = semComentarios.slice(semComentarios.indexOf('allow create: if logado() && acessosValidos'));
  const bloco = criar.slice(0, criar.indexOf(');') + 2);
  // as duas condições valem para os DOIS ramos, fora do ||
  assert.ok(bloco.includes('request.auth.uid == uid'));
  assert.ok(bloco.includes("request.resource.data.get('email', '') == meuEmail()"));
  assert.equal(vezes(bloco, 'request.auth.uid == uid'), 1);
  assert.equal(vezes(bloco, "request.resource.data.get('email', '') == meuEmail()"), 1);
  // o ramo administrativo saiu por inteiro
  assert.equal(bloco.includes('possoAdministrar()'), false);
  assert.equal(bloco.includes("request.resource.data.perfil != 'gestor'"), false);
  // sobraram só os dois ramos legítimos
  assert.ok(bloco.includes('empresaCriadaPorMim(request.resource.data.empresaId)'));
  assert.ok(bloco.includes('conviteValeParaMim(request.resource.data)'));
  assert.equal(vezes(bloco, '||'), 1);
});

test('o update administrativo valida o tipo e mantém o e-mail', () => {
  assert.ok(semComentarios.includes(
    'possoAdministrar() && podeConcederAcessos(request.resource.data)'
  ));
  assert.ok(semComentarios.includes('perfilValido(request.resource.data) && mantemEmail()'));
  assert.ok(regras.includes("function perfilValido(d)"));
  assert.ok(regras.includes("d.get('perfil', '') in ['gestor', 'encarregado']"));
});

test('acessos null no perfil de campo não conta como acesso total', () => {
  // criarConvite e atualizarPerfilNuvem gravam acessos: null em TODO encarregado; sem esta
  // linha um administrador restrito não conseguiria convidar nem editar equipe de campo
  assert.ok(regras.includes("|| novo.get('perfil', '') == 'encarregado'"));
  const store = ler('src/lib/store.js');
  assert.ok(store.includes('acessos: perfil === "gestor" ? acessosParaNuvem(acessos) : null'));
  assert.ok(store.includes('if (d.perfil === "encarregado") d.acessos = null;'));
});

test('o modelo da regra solta o perfil de campo, mas só ele', () => {
  // espelha podeConcederAcessos() com o perfil em jogo
  const podeConcederP = (minhas, novas, perfilNovo) =>
    minhas === null
    || perfilNovo === 'encarregado'
    || (Array.isArray(novas) && novas.every(a => minhas.includes(a)));
  const admin = ['visao', 'sistema'];
  assert.equal(podeConcederP(admin, null, 'encarregado'), true);   // convite de campo
  assert.equal(podeConcederP(admin, null, 'gestor'), false);       // continua barrado
  assert.equal(podeConcederP(admin, ['financeiro'], 'gestor'), false);
});

test('o cenário da escalada está no teste de emulador', () => {
  const emul = ler('scripts/testar-regras-seguranca.mjs');
  assert.ok(emul.includes('VULN-02'));
  for (const cenario of [
    'NÃO convida com acesso total',
    'NÃO concede área que não tem',
    'NÃO promove colega a acesso total',
    'dono com acesso total continua concedendo tudo',
    'NÃO cria perfil de outra pessoa',
    'NÃO troca o e-mail de colega',
    'NÃO grava tipo de acesso desconhecido',
    'convida equipe de campo (acessos null)',
    'rebaixa colega a equipe de campo',
  ]) assert.ok(emul.includes(cenario), cenario);
  // o alvo do rebaixamento tem fixture próprio: muda de perfil e não serve de ator depois
  assert.ok(emul.includes('usuarios/rebaixavel'));
  assert.equal(emul.includes('ctx("rebaixavel")'), false);
  // o teste antigo que afirmava a escalada ("pode convidar" com área que não tem) saiu
  assert.equal(emul.includes('"gestor com Sistema pode convidar"'), false);
});
