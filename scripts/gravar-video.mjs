/* Grava um vídeo de apresentação do app a partir da própria demonstração.

     npm run build && npm run video

   Não precisa de ffmpeg: os quadros saem do screencast do CDP e quem monta o MP4 é o
   MediaRecorder do próprio navegador (scripts/video/montar.html). Precisa do build em
   dist/ e de um Chrome ou Edge instalado.

   DESTINO=<caminho do .mp4>  onde salvar (padrão: a pasta do projeto)
   PORTA=<n>                  porta do preview do Vite (padrão 4198)
   LARGURA / ALTURA           tamanho do vídeo (padrão 1280×800)                        */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, rmSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { setTimeout as dormir } from 'node:timers/promises';
import { dirname, resolve, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { abrirNavegador } from './lib/navegador.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORTA = Number(process.env.PORTA || 4198);
const PORTA_MONTAGEM = PORTA + 1;
const BASE = `http://localhost:${PORTA}`;
const L = Number(process.env.LARGURA || 1280);
const A = Number(process.env.ALTURA || 800);
const FPS = 30;
const DESTINO = process.env.DESTINO || join(RAIZ, 'kmzero-novo-visual.mp4');
const OFICINA = join(tmpdir(), 'kmzero-video');
const FUNDO = '#101113';

if (!existsSync(`${RAIZ}/dist/app/index.html`)) {
  console.error('dist/ não encontrado. Rode "npm run build" antes de gravar.');
  process.exit(1);
}
try { rmSync(OFICINA, { recursive: true, force: true }); } catch {}
mkdirSync(OFICINA, { recursive: true });

/* ── preview do build ─────────────────────────────────────────────────────── */
const VITE = resolve(RAIZ, 'node_modules/vite/bin/vite.js');
const preview = spawn(process.execPath, [VITE, 'preview', '--port', String(PORTA), '--strictPort'],
  { cwd: RAIZ, stdio: 'ignore' });
let noAr = false;
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(`${BASE}/app/`)).ok) { noAr = true; break; } } catch {}
  await dormir(500);
}
if (!noAr) { preview.kill(); console.error(`O preview não subiu na porta ${PORTA}.`); process.exit(1); }

/* ── servidor da montagem ─────────────────────────────────────────────────────
   Serve montar.html e os quadros pela mesma origem: imagem de file:// contamina o
   canvas e o captureStream morre com SecurityError. */
const TIPOS = { '.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png' };
const servidor = createServer((req, res) => {
  const caminho = decodeURIComponent(req.url.split('?')[0]);
  const arquivo = /^\/(montar|cartela)\.html$/.test(caminho)
    ? join(RAIZ, 'scripts/video', caminho.slice(1))
    : join(OFICINA, caminho.replace(/^\/+/, ''));
  if (!arquivo.startsWith(OFICINA) && !arquivo.startsWith(join(RAIZ, 'scripts'))) { res.writeHead(403).end(); return; }
  try {
    const corpo = readFileSync(arquivo);
    res.writeHead(200, { 'content-type': TIPOS[extname(arquivo)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(corpo);
  } catch { res.writeHead(404).end(); }
});
await new Promise(ok => servidor.listen(PORTA_MONTAGEM, '127.0.0.1', ok));
const BASE_MONTAGEM = `http://127.0.0.1:${PORTA_MONTAGEM}`;

/* ── navegador ────────────────────────────────────────────────────────────── */
const nav = await abrirNavegador({ porta: 9357, janela: { width: L, height: A } });

let nQuadro = 0;
/* Grava um trecho: liga o screencast, roda o roteiro e devolve os quadros com o
   instante de cada um em ms desde o começo do trecho. */
async function gravarTrecho(nome, tipo, roteiro) {
  const quadros = [];
  let t0 = null;
  const parar = nav.aoEvento((m) => {
    if (m.sessionId !== nav.sessionId || m.method !== 'Page.screencastFrame') return;
    const ts = m.params.metadata.timestamp;
    if (t0 === null) t0 = ts;
    const arq = `q${String(++nQuadro).padStart(5, '0')}.jpg`;
    writeFileSync(join(OFICINA, arq), Buffer.from(m.params.data, 'base64'));
    quadros.push({ src: `${BASE_MONTAGEM}/${arq}`, t: Math.round((ts - t0) * 1000) });
    nav.cdp('Page.screencastFrameAck', { sessionId: m.params.sessionId }, nav.sessionId).catch(() => {});
  });
  await nav.cdp('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 2 }, nav.sessionId);
  try { await roteiro(); } finally {
    await nav.cdp('Page.stopScreencast', {}, nav.sessionId).catch(() => {});
    parar();
  }
  const dur = quadros.length ? quadros[quadros.length - 1].t : 0;
  console.log(`  ${nome}: ${quadros.length} quadros · ${(dur / 1000).toFixed(1)}s`);
  return { tipo, quadros };
}

/* Ferramentas que vivem dentro da página: a cortina preta das transições e a rolagem
   suave. A rolagem procura quem realmente rola — no escritório o conteúdo tem o seu
   próprio contêiner, no celular é o documento. */
const FERRAMENTAS = `
  (() => {
    if (window.__v) return 'ja';
    const capa = document.createElement('div');
    capa.id = '__capa';
    Object.assign(capa.style, { position: 'fixed', inset: '0', background: '#000', opacity: '1',
      zIndex: '2147483647', pointerEvents: 'none', transition: 'opacity 340ms ease' });
    document.body.appendChild(capa);

    const rolavel = () => {
      let melhor = document.scrollingElement, sobra = melhor.scrollHeight - melhor.clientHeight;
      for (const el of document.querySelectorAll('div, main, section')) {
        const s = el.scrollHeight - el.clientHeight;
        if (s <= sobra || s < 80) continue;
        const o = getComputedStyle(el).overflowY;
        if (o === 'auto' || o === 'scroll') { melhor = el; sobra = s; }
      }
      return melhor;
    };

    window.__v = {
      capa,
      cortina: (v) => { capa.style.opacity = String(v); },
      rolar: (fracao, ms) => new Promise(pronto => {
        const el = rolavel();
        const alvo = (el.scrollHeight - el.clientHeight) * fracao;
        const y0 = el.scrollTop, t0 = performance.now();
        const passo = (t) => {
          const k = Math.min(1, (t - t0) / ms);
          const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          el.scrollTop = y0 + (alvo - y0) * e;
          if (k < 1) requestAnimationFrame(passo); else pronto();
        };
        requestAnimationFrame(passo);
      }),
      clicar: (sel) => { const el = document.querySelector(sel); if (!el) return false; el.click(); return true; },
    };
    return 'ok';
  })()
`;

const ferramentas = () => nav.avaliar(FERRAMENTAS);
const cortina = (v) => nav.avaliar(`window.__v.cortina(${v})`);
const rolar = (f, ms) => nav.avaliar(`window.__v.rolar(${f}, ${ms})`);
const clicar = async (sel) => {
  const ok = await nav.avaliar(`window.__v.clicar(${JSON.stringify(sel)})`);
  if (!ok) throw new Error(`não achei o controle ${sel}`);
};
/* Abre o grupo do menu e entra na tela, com uma pausa para o olho acompanhar. */
const irNaTela = async (grupo, tela) => {
  await nav.avaliar(`(() => { const g = document.querySelector('[data-foco="grupo:${grupo}"]');
    if (g && g.getAttribute('aria-expanded') !== 'true') g.click(); return 1; })()`);
  await dormir(420);
  await clicar(`[data-foco="item:${tela}"]`);
  await dormir(260);
};

const PRONTO_PAINEL = `document.body.innerText.includes('Obras')`;
const trechos = [];

try {
  /* 1. abertura */
  await nav.metricas({ width: L, height: A, deviceScaleFactor: 1, mobile: false, screenWidth: L, screenHeight: A });
  await nav.irPara(`${BASE_MONTAGEM}/cartela.html`, { pronto: `document.body.innerText.includes('KMZERO')`, espera: 1400 });
  await ferramentas();
  trechos.push(await gravarTrecho('abertura', 'cheio', async () => {
    await cortina(0); await dormir(2600);
    await cortina(1); await dormir(500);
  }));

  /* 2. escritório */
  await nav.irPara(`${BASE}/app/?demo=1&tema=escuro&tela=gestor`, { pronto: PRONTO_PAINEL, espera: 2600 });
  await ferramentas();
  trechos.push(await gravarTrecho('escritório', 'cheio', async () => {
    await cortina(0); await dormir(1900);
    await rolar(1, 7000); await dormir(700);
    await rolar(0, 2400); await dormir(600);

    await clicar('.km-menu-tema button:nth-child(1)');   // tema claro
    await dormir(2500);

    await irNaTela('visao', 'dashboard'); await dormir(1200);
    await rolar(1, 5000); await dormir(600);

    await irNaTela('equipe', 'calendario'); await dormir(2800);
    await irNaTela('equipe', 'folha_quinzenal'); await dormir(1400);
    await rolar(0.65, 3200); await dormir(600);
    await irNaTela('suprimentos', 'pedidos'); await dormir(2600);

    await cortina(1); await dormir(500);
  }));

  /* 3. celular */
  const LC = 420, AC = 900;
  await nav.metricas({ width: LC, height: AC, deviceScaleFactor: 2, mobile: true, screenWidth: LC, screenHeight: AC });
  await nav.irPara(`${BASE}/app/?demo=1&tema=claro&tela=gestor`, { pronto: PRONTO_PAINEL, espera: 2600 });
  await ferramentas();
  trechos.push(await gravarTrecho('celular · painel', 'celular', async () => {
    await cortina(0); await dormir(1600);
    await rolar(1, 8000); await dormir(700);
    await cortina(1); await dormir(500);
  }));

  await nav.irPara(`${BASE}/app/?demo=1&tema=claro&tela=rdo`, { pronto: `document.body.innerText.includes('RDO')`, espera: 2400 });
  await ferramentas();
  trechos.push(await gravarTrecho('celular · RDO', 'celular', async () => {
    await cortina(0); await dormir(1500);
    await rolar(0.55, 4000); await dormir(700);
    await cortina(1); await dormir(500);
  }));

  /* 4. fecho */
  await nav.metricas({ width: L, height: A, deviceScaleFactor: 1, mobile: false, screenWidth: L, screenHeight: A });
  await nav.irPara(`${BASE_MONTAGEM}/cartela.html?fim=1`, { pronto: `document.body.innerText.includes('KMZERO')`, espera: 1400 });
  await ferramentas();
  trechos.push(await gravarTrecho('fecho', 'cheio', async () => {
    await cortina(0); await dormir(2800);
    await cortina(1); await dormir(500);
  }));

  /* ── montagem ───────────────────────────────────────────────────────────── */
  const total = trechos.reduce((s, t) => s + (t.quadros.at(-1)?.t || 0), 0);
  console.log(`\n  montando ${(total / 1000).toFixed(0)}s de vídeo (leva o mesmo tempo)…`);
  await nav.irPara(`${BASE_MONTAGEM}/montar.html`, { pronto: `typeof window.__montar === 'function'`, espera: 400 });
  const roteiro = { largura: L, altura: A, fps: FPS, bitrate: 4_500_000, fundo: FUNDO, trechos };
  const resumo = await nav.avaliar(
    `window.__montar(${JSON.stringify(roteiro)}).then(r => JSON.stringify(r))`,
  );
  const r = JSON.parse(resumo);
  console.log(`  gravado: ${r.mime} · ${(r.bytes / 1048576).toFixed(1)} MB · ${r.fatias} pedaço(s)`);

  const partes = [];
  for (let i = 0; i < r.fatias; i++) {
    partes.push(Buffer.from(await nav.avaliar(`window.__pedaco(${i})`), 'base64'));
  }
  const saida = r.mime.startsWith('video/mp4') ? DESTINO : DESTINO.replace(/\.mp4$/i, '.webm');
  mkdirSync(dirname(saida), { recursive: true });
  writeFileSync(saida, Buffer.concat(partes));
  console.log(`\n  ok ${saida}  ${(statSync(saida).size / 1048576).toFixed(1)} MB`);
} finally {
  await nav.fechar();
  servidor.close();
  preview.kill();
}
process.exit(0);
