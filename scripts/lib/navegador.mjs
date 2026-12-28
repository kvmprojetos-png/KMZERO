/* Motor de navegador headless compartilhado pelas capturas da vitrine e pelo teste de UI.
   Fala CDP direto com o Chrome/Edge instalado na máquina: sem Puppeteer, sem baixar Chromium.
   Node 22+ (WebSocket global). */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as dormir } from 'node:timers/promises';

const CANDIDATOS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

export function acharNavegador() {
  const daEnv = process.env.KMZERO_NAVEGADOR;
  if (daEnv && existsSync(daEnv)) return daEnv;
  const achado = CANDIDATOS.find(c => existsSync(c));
  if (!achado) throw new Error('Nenhum Chrome ou Edge encontrado. Aponte um com KMZERO_NAVEGADOR=<caminho do executável>.');
  return achado;
}

/* Abre o navegador headless e devolve { cdp, sessionId, avaliar, irPara, fechar, consoleErros }.
   consoleErros acumula os erros de console e as exceções da página desde a última limpeza. */
export async function abrirNavegador({ porta = 9335, perfil, janela = { width: 1400, height: 900 } } = {}) {
  const dir = perfil || join(tmpdir(), `kmzero-navegador-${porta}`);
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
  mkdirSync(dir, { recursive: true });

  const proc = spawn(acharNavegador(), [
    '--headless=new', '--disable-gpu', `--remote-debugging-port=${porta}`, `--user-data-dir=${dir}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--disable-extensions',
    '--force-color-profile=srgb', '--disable-features=Translate,MediaRouter', '--lang=pt-BR',
    `--window-size=${janela.width},${janela.height}`, 'about:blank',
  ], { stdio: 'ignore' });

  let wsUrl = null;
  for (let i = 0; i < 100; i++) {
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${porta}/json/version`)).json()).webSocketDebuggerUrl; break; }
    catch { await dormir(400); }
  }
  if (!wsUrl) { proc.kill(); throw new Error('O navegador não abriu a porta de depuração.'); }

  const sock = new WebSocket(wsUrl);
  await new Promise((ok, erro) => { sock.addEventListener('open', ok); sock.addEventListener('error', erro); });

  let seq = 0;
  const pendentes = new Map();
  const ouvintes = new Set();
  sock.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pendentes.has(m.id)) {
      const { ok, erro } = pendentes.get(m.id); pendentes.delete(m.id);
      m.error ? erro(new Error(JSON.stringify(m.error))) : ok(m.result);
    } else { for (const f of [...ouvintes]) f(m); }
  });

  const cdp = (metodo, params = {}, sid) => new Promise((ok, erro) => {
    const id = ++seq; pendentes.set(id, { ok, erro });
    sock.send(JSON.stringify({ id, method: metodo, params, ...(sid ? { sessionId: sid } : {}) }));
  });
  /* Assina todos os eventos CDP; devolve a função que cancela a assinatura.
     Quem precisa de um fluxo contínuo (screencast) usa isto, não esperarEvento. */
  const aoEvento = (f) => { ouvintes.add(f); return () => ouvintes.delete(f); };
  const esperarEvento = (teste, ms = 30000) => new Promise((ok, erro) => {
    const t = setTimeout(() => { ouvintes.delete(f); erro(new Error('tempo esgotado esperando o evento')); }, ms);
    const f = (m) => { if (teste(m)) { clearTimeout(t); ouvintes.delete(f); ok(m); } };
    ouvintes.add(f);
  });

  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  await cdp('Page.enable', {}, sessionId);
  await cdp('Runtime.enable', {}, sessionId);
  await cdp('Log.enable', {}, sessionId).catch(() => {});

  const consoleErros = [];
  ouvintes.add((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params?.exceptionDetails || {};
      consoleErros.push(String(d.exception?.description || d.text || 'exceção sem descrição').split('\n')[0]);
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') {
      consoleErros.push(m.params.args.map(a => a.value ?? a.description ?? a.type).join(' ').split('\n')[0]);
    }
  });

  const avaliar = async (expr) => {
    const r = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };

  /* Navega e espera: load, a condição de pronto (expressão que vira true) e um respiro
     para as animações do Recharts assentarem. */
  const irPara = async (url, { pronto = 'document.body.innerText.length > 200', espera = 900, limite = 25000 } = {}) => {
    const carregou = esperarEvento(m => m.sessionId === sessionId && m.method === 'Page.loadEventFired');
    await cdp('Page.navigate', { url }, sessionId);
    await carregou;
    const ate = Date.now() + limite;
    let ok = false;
    while (Date.now() < ate) {
      try { if (await avaliar(`(() => { try { return !!(${pronto}); } catch { return false; } })()`)) { ok = true; break; } } catch {}
      await dormir(250);
    }
    try { await avaliar('document.fonts.ready.then(() => 1)'); } catch {}
    await dormir(espera);
    return ok;
  };

  const metricas = (m) => cdp('Emulation.setDeviceMetricsOverride', m, sessionId);
  const captura = async (params = {}) => (await cdp('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false, ...params }, sessionId)).data;
  const fechar = async () => { try { sock.close(); } catch {} proc.kill(); await dormir(300); };

  return { cdp, sessionId, avaliar, irPara, metricas, captura, fechar, consoleErros, aoEvento, esperarEvento, dormir };
}
