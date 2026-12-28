/* ═══════════════════════════════════════════════════════════════════════════
   TESTE DE INTERFACE — KMZERO em modo demonstração
   ───────────────────────────────────────────────────────────────────────────
   Sobe o bundle de produção, abre a demonstração (empresa fictícia "Construtora
   Exemplo", semeada no próprio navegador: nada vai para a nuvem) e percorre
   TODAS as telas do menu, nos dois temas, clicando em cada botão que não seja
   destrutivo. É o critério de release: rode depois de qualquer mudança que
   mexa em tela, componente ou tema.

     npm run build && npm run test:ui

   Opções por variável de ambiente:
     PORTA=4179        porta do preview
     TEMAS=claro       só um tema (padrão: claro,escuro)
     TELAS=rdo,custos  só essas telas
     SEM_CLIQUE=1      não clica nos botões, só confere que cada tela abre
     LENTO=1           dá mais tempo a cada tela (máquina lenta / CI)

   O que cada tela precisa passar:
     1. abre sem erro no console e sem exceção não tratada;
     2. renderiza conteúdo de verdade (não fica em branco nem no aviso de erro);
     3. todo botão tem nome acessível (texto, title ou aria-label);
     4. clicar em cada botão não destrutivo não quebra a tela.

   O que o teste NÃO faz, de propósito: confirmar diálogo de exclusão (confirm
   devolve false), sair da conta, limpar o banco, abrir janela nova ou imprimir —
   tudo isso fica dublado para o teste não destruir o que está testando.
   ═══════════════════════════════════════════════════════════════════════════ */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as dormir } from 'node:timers/promises';
import { abrirNavegador } from './lib/navegador.mjs';
import { GRUPOS_MENU, labelDaTela } from '../src/components/menuGrupos.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORTA = Number(process.env.PORTA || 4179);
const BASE = `http://localhost:${PORTA}`;
const LENTO = !!process.env.LENTO;
const SEM_CLIQUE = !!process.env.SEM_CLIQUE;
const TEMAS = (process.env.TEMAS || 'claro,escuro').split(',').map(s => s.trim()).filter(Boolean);

/* O grupo do desenvolvedor fica de fora: "Limpar banco" apagaria a demonstração
   e "Popular demo" a reescreveria no meio do teste. */
const TELAS = (() => {
  const todas = GRUPOS_MENU.filter(g => !g.somenteEmail).flatMap(g => g.itens.map(i => i.nav));
  const pedidas = (process.env.TELAS || '').split(',').map(s => s.trim()).filter(Boolean);
  return pedidas.length ? todas.filter(t => pedidas.includes(t)) : todas;
})();

/* Telas que montam gráfico ou PDF precisam de mais tempo antes da conferência. */
const DEMORADAS = new Set(['dashboard', 'consolidado', 'custos', 'frota', 'produtividade', 'cronograma_pro', 'gestor', 'mapa']);

/* Botões que o teste NÃO clica: saem da conta, apagam dados, levam para outra
   tela (e a varredura perderia a tela que estava medindo) ou abrem o seletor de
   arquivo do sistema, que trava o headless. Casa pelo nome acessível. */
const NAO_CLICAR = /\b(sair|logout|voltar|excluir|apagar|remover|deletar|zerar|limpar banco|restaurar|negar|desativar|demitir|encerrar|cancelar conta|revogar|sincronizar agora|importar|carregar arquivo|escolher arquivo|selecionar arquivo)\b/i;

const cor = { ok: '\x1b[32m', erro: '\x1b[31m', aviso: '\x1b[33m', fraco: '\x1b[90m', fim: '\x1b[0m' };
const linha = (t) => process.stdout.write(t + '\n');

/* ── Dublês instalados em toda página, antes de qualquer script do app ──────
   Guardam o que foi chamado em window.__km para o teste conferir depois. */
const DUBLES = `
  window.__km = { alertas: [], confirmacoes: [], aberturas: [], impressoes: 0, erros: [] };
  window.alert = (m) => { window.__km.alertas.push(String(m)); };
  window.confirm = (m) => { window.__km.confirmacoes.push(String(m)); return false; };
  window.prompt = () => null;
  window.print = () => { window.__km.impressoes++; };
  window.open = (u) => { window.__km.aberturas.push(String(u || '')); return null; };
  window.addEventListener('error', (e) => {
    window.__km.erros.push('onerror: ' + (e.message || e.error?.message || 'sem mensagem'));
  });
  window.addEventListener('unhandledrejection', (e) => {
    window.__km.erros.push('promessa rejeitada: ' + String(e.reason?.message || e.reason || ''));
  });
  // Baixar arquivo não faz sentido no headless: vira registro.
  (function () {
    const clicarOriginal = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.hasAttribute('download')) { window.__km.aberturas.push('download: ' + (this.getAttribute('download') || '')); return; }
      return clicarOriginal.apply(this, arguments);
    };
  })();
`;

/* Nome acessível de um elemento, do jeito que uma pessoa o enxerga. */
const NOME_ACESSIVEL = `
  (el) => (el.getAttribute('aria-label') || el.getAttribute('title') ||
           el.innerText || el.textContent || el.value || '').replace(/\\s+/g, ' ').trim();
`;
/* Visível de verdade: tem caixa na tela. Item de grupo recolhido do menu fica com
   altura zero e sai da conta — não é botão que alguém consiga ver ou clicar. */
const VISIVEL = `
  (el) => { const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; }
`;

// ── Preview sobre o dist ───────────────────────────────────────────────────
if (!existsSync(`${RAIZ}/dist/app/index.html`)) {
  linha(`${cor.erro}dist/ não encontrado. Rode "npm run build" antes do teste.${cor.fim}`);
  process.exit(1);
}
// Chama o bin do Vite com o próprio Node: no Windows, spawn de .cmd sem shell dá EINVAL.
const VITE = resolve(RAIZ, 'node_modules/vite/bin/vite.js');
const preview = spawn(process.execPath, [VITE, 'preview', '--port', String(PORTA), '--strictPort'],
  { cwd: RAIZ, stdio: 'ignore' });
let noAr = false;
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(`${BASE}/app/`)).ok) { noAr = true; break; } } catch {}
  await dormir(500);
}
if (!noAr) { preview.kill(); linha(`${cor.erro}O preview não subiu na porta ${PORTA}.${cor.fim}`); process.exit(1); }

// Porta do navegador acompanha PORTA: assim dá para rodar partes ao mesmo tempo (TELAS=... PORTA=...),
// cada uma no seu Chrome. Com porta fixa elas dividiam um só, e a primeira a terminar fechava o das outras.
const nav = await abrirNavegador({ porta: 9337 + (PORTA - 4179), janela: { width: 1440, height: 900 } });
// O PDF baixa por outro caminho (evento, não .click()): sem isto o teste enche a pasta Downloads de quem roda.
await nav.cdp('Browser.setDownloadBehavior', { behavior: 'deny' });
await nav.cdp('Page.addScriptToEvaluateOnNewDocument', { source: DUBLES }, nav.sessionId);
await nav.metricas({ width: 1440, height: 900, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 900 });

const falhas = [];
const avisos = []; // observações que não reprovam: o que os cliques dispararam em cada tela
let telasOk = 0, botoesVistos = 0, botoesClicados = 0, opcoesTrocadas = 0;
const t0 = Date.now();

const registrar = (lista, tela, tema, msg) => lista.push({ tela, tema, msg });

try {
  // ── 1. Semeadura da empresa fictícia ─────────────────────────────────────
  linha(`\n${cor.fraco}── 1. Empresa de demonstração ──${cor.fim}`);
  await nav.irPara(`${BASE}/app/?demo=1&tema=claro&tela=gestor`, {
    pronto: `document.body.innerText.includes('Obras ativas')`, espera: 2500,
  });
  const semente = await nav.avaliar(`(() => {
    const ler = (k) => { try { return JSON.parse(localStorage.getItem('demo_' + k) || 'null'); } catch { return null; } };
    const n = (v) => Array.isArray(v) ? v.length : (v && typeof v === 'object' ? Object.keys(v).length : 0);
    return {
      obras: n(ler('obras')), trabalhadores: n(ler('trabalhadores')), pedidos: n(ler('pedidos')),
      rdos: n(ler('rdos')), historico: n(ler('historico')), ativos: n(ler('ativos')),
      equipamentos: n(ler('equips')), fotos: n(ler('fotosObras')), diario: n(ler('diario')),
      empresa: n(ler('empresa')), chaves: Object.keys(localStorage).filter(k => k.startsWith('demo_')).length,
    };
  })()`);
  const minimos = { obras: 2, trabalhadores: 5, pedidos: 3, rdos: 1, historico: 5, ativos: 1, equipamentos: 1, fotos: 1, empresa: 1 };
  for (const [k, min] of Object.entries(minimos)) {
    if (!(semente[k] >= min)) registrar(falhas, 'semeadura', '—', `${k}: esperava ao menos ${min}, veio ${semente[k]}`);
  }
  linha(`  ${semente.obras} obras · ${semente.trabalhadores} trabalhadores · ${semente.pedidos} pedidos · ${semente.rdos} RDOs`);
  linha(`  ${semente.historico} dias de chamada · ${semente.ativos} ativos · ${semente.equipamentos} equipamentos · ` +
        `${semente.fotos} fotos · ${semente.chaves} coleções demo_*`);
  if (!falhas.length) linha(`  ${cor.ok}✓${cor.fim} banco da demonstração povoado`);

  // ── 2. Varredura de telas ────────────────────────────────────────────────
  for (const tema of TEMAS) {
    // Clica só no primeiro tema: o comportamento do botão não muda com a cor,
    // e o segundo tema serve para conferir render e console, que é o que muda.
    const clicarNesteTema = !SEM_CLIQUE && tema === TEMAS[0];
    linha(`\n${cor.fraco}── 2. Telas · tema ${tema}${clicarNesteTema ? ' (clicando nos botões)' : ' (só render e console)'} ──${cor.fim}`);
    for (const tela of TELAS) {
      nav.consoleErros.length = 0;
      const nome = labelDaTela(tela, tela);
      const espera = (DEMORADAS.has(tela) ? 2600 : 1100) * (LENTO ? 2 : 1);
      await nav.irPara(`${BASE}/app/?demo=1&tema=${tema}&tela=${tela}`, {
        pronto: `document.querySelectorAll('button, a[href], input, select').length > 2`, espera,
      });

      const estado = await nav.avaliar(`(() => {
        const nomeDe = ${NOME_ACESSIVEL};
        const visivel = ${VISIVEL};
        const texto = document.body.innerText || '';
        const botoes = [...document.querySelectorAll('button')].filter(visivel);
        return {
          caracteres: texto.length,
          quebrou: /algo deu errado|erro inesperado|something went wrong/i.test(texto),
          naoAutorizado: /sem acesso a esta (área|tela)/i.test(texto),
          botoes: botoes.length,
          semNome: botoes.filter(b => !nomeDe(b)).length,
          interativos: document.querySelectorAll('button, a[href], input, select, textarea').length,
          erros: window.__km.erros.slice(),
        };
      })()`);

      const problemas = [];
      if (estado.quebrou) problemas.push('a tela caiu no aviso de erro');
      if (estado.naoAutorizado) problemas.push('a guarda de acesso barrou a tela');
      if (estado.caracteres < 80) problemas.push(`praticamente em branco (${estado.caracteres} caracteres)`);
      if (estado.semNome > 0) problemas.push(`${estado.semNome} botão(ões) sem nome acessível`);
      for (const e of estado.erros) problemas.push(`JS: ${e}`);
      for (const e of nav.consoleErros) problemas.push(`console: ${e}`);
      botoesVistos += estado.botoes;

      // ── 3. Clica em cada botão não destrutivo ─────────────────────────────
      let clicados = 0, trocados = 0;
      if (clicarNesteTema && !problemas.length) {
        let resultado = { clicados: 0, desvios: 0, saiu: null, trocas: 0, novosErros: [] };
        try {
          resultado = await nav.avaliar(`(async () => {
            const nomeDe = ${NOME_ACESSIVEL};
            const visivel = ${VISIVEL};
            const proibido = ${NAO_CLICAR.toString()};
            const esperar = (ms) => new Promise(r => setTimeout(r, ms));
            const antes = window.__km.erros.length;
            // Tela em foco, pelo item marcado no menu: se um clique levar para outra,
            // a varredura para — dali em diante não estaria mais medindo esta tela.
            const telaAtual = () => (document.querySelector('.km-menu-item[aria-current="page"]')?.dataset.foco || '').replace('item:', '');
            const daCasa = telaAtual();
            // Botão que navega (um indicador do Painel, um atalho) é legítimo: o teste
            // volta pela própria entrada do menu e segue de onde parou.
            const voltarPraCasa = async () => {
              const item = document.querySelector('.km-menu-item[data-foco="item:' + daCasa + '"]');
              if (!item) return false;
              item.click();
              await esperar(500);
              return telaAtual() === daCasa;
            };
            const vistos = new Set();
            let clicados = 0, desvios = 0, saiu = null;
            for (let volta = 0; volta < 40; volta++) {
              // Só o que é da TELA: o menu lateral e a faixa da demonstração levariam
              // o teste para outra tela no meio da varredura.
              const alvo = [...document.querySelectorAll('button')]
                .filter(b => visivel(b) && !b.disabled && !b.closest('.km-menu, .km-faixa-demo'))
                .find(b => { const n = nomeDe(b); return n && !vistos.has(n) && !proibido.test(n); });
              if (!alvo) break;
              const n = nomeDe(alvo);
              vistos.add(n);
              try { alvo.click(); clicados++; } catch (e) { window.__km.erros.push('clique em "' + n + '": ' + e.message); }
              await esperar(90);
              // Fecha o que o clique tenha aberto, para o próximo botão continuar alcançável.
              document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
              await esperar(70);
              if (daCasa && telaAtual() !== daCasa) {
                desvios++;
                if (desvios > 12 || !(await voltarPraCasa())) { saiu = n; break; }
              }
            }
            // Telas de relatório quase não têm botão: quem as comanda são os seletores
            // (obra, período, mês). Passa por cada opção para a tela recalcular.
            let trocas = 0;
            const seletores = [...document.querySelectorAll('select')]
              .filter(s => visivel(s) && !s.disabled && !s.closest('.km-menu')).slice(0, 8);
            for (const s of seletores) {
              const original = s.value;
              for (const o of [...s.options].filter(o => !o.disabled).slice(0, 4)) {
                s.value = o.value;
                s.dispatchEvent(new Event('change', { bubbles: true }));
                trocas++;
                await esperar(130);
              }
              s.value = original;
              s.dispatchEvent(new Event('change', { bubbles: true }));
              await esperar(100);
            }
            return { clicados, desvios, saiu, trocas, novosErros: window.__km.erros.slice(antes) };
          })()`);
        } catch (e) {
          // Contexto destruído = algum clique recarregou a página; não é defeito do app.
          if (!/context was destroyed|Execution context|Target closed/i.test(String(e.message))) {
            problemas.push(`ao clicar · ${e.message}`);
          }
        }
        clicados = resultado.clicados;
        trocados = resultado.trocas || 0;
        botoesClicados += clicados;
        opcoesTrocadas += trocados;
        for (const e of resultado.novosErros) problemas.push(`ao clicar · ${e}`);
        for (const e of nav.consoleErros) if (!problemas.includes(`console: ${e}`)) problemas.push(`ao clicar · console: ${e}`);
        // Depois dos cliques a tela ainda tem de estar de pé.
        const depois = await nav.avaliar(`(() => {
          const t = document.body.innerText || '';
          return { caracteres: t.length, quebrou: /algo deu errado|erro inesperado/i.test(t),
                   alertas: window.__km.alertas.length, confirmacoes: window.__km.confirmacoes.length,
                   documentos: window.__km.aberturas.length, impressoes: window.__km.impressoes };
        })()`);
        // Não reprova: só mostra o que a tela tentou fazer quando tocada.
        const disparos = [
          depois.documentos && `${depois.documentos} documento(s) gerado(s)`,
          depois.impressoes && `${depois.impressoes} impressão(ões)`,
          depois.confirmacoes && `${depois.confirmacoes} confirmação(ões) recusada(s)`,
          depois.alertas && `${depois.alertas} alerta(s)`,
        ].filter(Boolean);
        if (resultado.desvios) disparos.push(`${resultado.desvios} botão(ões) navegam para outra tela`);
        if (resultado.saiu) disparos.push(`“${resultado.saiu}” levou para outra tela e o teste não conseguiu voltar`);
        if (disparos.length) registrar(avisos, tela, tema, disparos.join(' · '));
        if (depois.quebrou) problemas.push('a tela caiu no aviso de erro DEPOIS dos cliques');
        if (depois.caracteres < 80) problemas.push('a tela ficou em branco DEPOIS dos cliques');
      }

      const rotulo = `${nome}${cor.fraco} (${tela})${cor.fim}`;
      if (problemas.length) {
        linha(`  ${cor.erro}✗${cor.fim} ${rotulo}`);
        for (const p of problemas) { linha(`      ${cor.erro}·${cor.fim} ${p}`); registrar(falhas, tela, tema, p); }
      } else {
        telasOk++;
        linha(`  ${cor.ok}✓${cor.fim} ${rotulo} ${cor.fraco}${estado.interativos} controles` +
              `${clicados ? ` · ${clicados} botões` : ''}${trocados ? ` · ${trocados} opções` : ''}${cor.fim}`);
      }
    }
  }

  // ── 4. Alternar tema não derruba a tela ──────────────────────────────────
  linha(`\n${cor.fraco}── 3. Alternância de tema ao vivo ──${cor.fim}`);
  nav.consoleErros.length = 0;
  await nav.irPara(`${BASE}/app/?demo=1&tema=claro&tela=gestor`, { pronto: `document.body.innerText.includes('Obras ativas')`, espera: 2000 });
  const alternou = await nav.avaliar(`(async () => {
    const esperar = (ms) => new Promise(r => setTimeout(r, ms));
    const lido = [];
    for (const t of ['escuro', 'claro', 'escuro', 'claro']) {
      localStorage.setItem('_kmzero_tema', t);
      window.dispatchEvent(new Event('storage'));
      await esperar(350);
      lido.push(document.documentElement.dataset.tema);
    }
    return { lido, caracteres: (document.body.innerText || '').length };
  })()`);
  if (alternou.caracteres < 200) registrar(falhas, 'tema', 'alternância', 'a tela esvaziou ao trocar de tema');
  for (const e of nav.consoleErros) registrar(falhas, 'tema', 'alternância', `console: ${e}`);
  linha(`  ${falhas.some(f => f.tela === 'tema') ? cor.erro + '✗' : cor.ok + '✓'}${cor.fim} ` +
        `tema aplicado: ${alternou.lido.join(' → ')}`);
} finally {
  await nav.fechar();
  preview.kill();
}

// ── Resumo ──────────────────────────────────────────────────────────────────
const seg = ((Date.now() - t0) / 1000).toFixed(0);
const total = TELAS.length * TEMAS.length;
linha(`\n${'─'.repeat(64)}`);
linha(`Telas: ${telasOk}/${total} passaram · ${botoesVistos} botões vistos · ${botoesClicados} clicados · ` +
      `${opcoesTrocadas} opções de seletor exercitadas · ${seg}s`);
if (avisos.length) {
  linha(`\n${cor.aviso}Avisos:${cor.fim}`);
  for (const a of avisos) linha(`  · [${a.tela}/${a.tema}] ${a.msg}`);
}
if (falhas.length) {
  linha(`\n${cor.erro}${falhas.length} falha(s):${cor.fim}`);
  for (const f of falhas) linha(`  ${cor.erro}·${cor.fim} [${f.tela}/${f.tema}] ${f.msg}`);
  linha('');
  process.exit(1);
}
linha(`${cor.ok}Tudo passou.${cor.fim}\n`);
process.exit(0);
