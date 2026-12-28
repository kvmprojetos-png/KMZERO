/* Regera as imagens da vitrine a partir da própria demonstração: as capturas de
   public/capturas/ e o cartão social public/og.png. Rode depois de qualquer mudança
   visual no app, senão a vitrine fica mostrando uma interface que não existe mais.

     npm run build && npm run capturas

   Precisa do build em dist/ (as capturas saem do bundle de produção, não do dev) e de
   um Chrome ou Edge instalado. A porta do preview pode ser trocada com PORTA=4178.
   Um nome na linha de comando captura só aquele quadro: node scripts/capturar-vitrine.mjs og */
import { spawn } from 'node:child_process';
import { writeFileSync, existsSync } from 'node:fs';
import { setTimeout as dormir } from 'node:timers/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { abrirNavegador } from './lib/navegador.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORTA = Number(process.env.PORTA || 4178);
const BASE = `http://localhost:${PORTA}`;
const ESCALA = Number(process.env.ESCALA || 2); // 2× para a tela retina; o og fica em 1×

const QUADROS = [
  { nome: 'pc-painel',      url: `${BASE}/app/?demo=1&tema=escuro&tela=gestor`,         w: 1400, h: 860, pronto: `document.body.innerText.includes('Obras ativas')` },
  { nome: 'pc-folha',       url: `${BASE}/app/?demo=1&tema=claro&tela=folha_quinzenal`, w: 1400, h: 860, pronto: `/total da folha/i.test(document.body.innerText)`,
    // Com feriado na quinzena a tabela desce para fora do quadro: rola até ela.
    antes: `document.querySelector('table').scrollIntoView({ block: 'center' })` },
  { nome: 'pc-calendario',  url: `${BASE}/app/?demo=1&tema=claro&tela=calendario`,      w: 1400, h: 860 },
  { nome: 'pc-pedidos',     url: `${BASE}/app/?demo=1&tema=claro&tela=pedidos`,         w: 1400, h: 860, pronto: `document.body.innerText.toLowerCase().includes('pedido')` },
  { nome: 'pc-indicadores', url: `${BASE}/app/?demo=1&tema=escuro&tela=dashboard`,      w: 1400, h: 860, pronto: `document.querySelectorAll('svg.recharts-surface').length > 0`, espera: 4000 },
  // Celular: a faixa fixa da demonstração (32 px) fica de fora do recorte.
  { nome: 'cel-rdo', url: `${BASE}/app/?demo=1&tema=claro&tela=rdo`, w: 480, h: 1071, movel: true,
    recorte: { x: 0, y: 32, width: 480, height: 1039 }, pronto: `document.body.innerText.includes('RDO')` },
  // Cartão social: 1200×630 exatos, em 1×, que é o que os leitores de link esperam.
  { nome: 'og', destino: `${RAIZ}/public/og.png`, escala: 1, w: 1200, h: 630,
    url: pathToFileURL(`${RAIZ}/scripts/og/og.html`).href, pronto: `document.body.innerText.includes('kmzero')` },
];

const alvos = process.argv.slice(2);
const lista = alvos.length ? QUADROS.filter(q => alvos.includes(q.nome)) : QUADROS;
if (!lista.length) { console.error(`Nada a capturar. Nomes: ${QUADROS.map(q => q.nome).join(', ')}`); process.exit(1); }

if (!existsSync(`${RAIZ}/dist/app/index.html`)) {
  console.error('dist/ não encontrado. Rode "npm run build" antes das capturas.');
  process.exit(1);
}

/* preview do Vite sobre o dist (as capturas têm de sair do bundle de produção) */
// Chama o bin do Vite com o próprio Node: no Windows, spawn de .cmd sem shell dá EINVAL.
const VITE = resolve(RAIZ, 'node_modules/vite/bin/vite.js');
const preview = spawn(process.execPath, [VITE, 'preview', '--port', String(PORTA), '--strictPort'],
  { cwd: RAIZ, stdio: 'ignore' });

let noAr = false;
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(`${BASE}/app/`)).ok) { noAr = true; break; } } catch {}
  await dormir(500);
}
if (!noAr) { preview.kill(); console.error(`O preview não subiu na porta ${PORTA}.`); process.exit(1); }

const nav = await abrirNavegador({ porta: 9335 });
let falhas = 0;
try {
  for (const q of lista) {
    await nav.metricas({ width: q.w, height: q.h, deviceScaleFactor: q.escala || ESCALA, mobile: !!q.movel, screenWidth: q.w, screenHeight: q.h });
    const ok = await nav.irPara(q.url, { pronto: q.pronto, espera: q.espera || 2600 });
    if (!ok) { console.log(`  ! ${q.nome}: a condição de pronto não bateu; capturando assim mesmo`); falhas++; }
    if (q.antes) { await nav.avaliar(q.antes); await dormir(400); }
    const dados = await nav.captura(q.recorte ? { clip: { ...q.recorte, scale: 1 } } : {});
    const buf = Buffer.from(dados, 'base64');
    writeFileSync(q.destino || `${RAIZ}/public/capturas/${q.nome}.png`, buf);
    console.log(`  ok ${q.nome}.png  ${(buf.length / 1024).toFixed(0)} KB`);
  }
} finally {
  await nav.fechar();
  preview.kill();
}
console.log(falhas ? `\nTerminou com ${falhas} aviso(s).` : '\nCapturas em dia.');
process.exit(0);
