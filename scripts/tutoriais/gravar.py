"""Grava os tutoriais a partir da demonstração do próprio app, com cliques de verdade.
   python gravar.py <pasta do build> <pasta de áudio> <saída> [--ensaio] [--so=a,b] [--parte=i/n]
   --ensaio   passa por todas as cenas sem gravar e lista o alvo que não for achado (rode sempre antes)
   Precisa de playwright e imageio-ffmpeg. Nada vai para a nuvem: a demonstração roda sem conta."""
import asyncio, base64, functools, http.server, json, os, shutil, subprocess, sys, threading, time, wave
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comum import ler_roteiro, nome_audio, AQUI
from playwright.async_api import async_playwright, Error

pos = [a for a in sys.argv[1:] if not a.startswith("--")]; op = dict((a[2:].split("=") + [""])[:2] for a in sys.argv[1:] if a.startswith("--"))
BUILD, AUDIO, SAIDA = pos; ENSAIO = "ensaio" in op; os.makedirs(SAIDA, exist_ok=True)
GRUPOS = json.load(open(os.path.join(SAIDA, "grupos.json"), encoding="utf-8"))  # {tela: título do grupo}
TODOS = ler_roteiro()
for n, v in enumerate(TODOS, 1):
    v["n"] = n; v["grupo"] = "Primeiros passos" if v["id"] in ("apresentacao", "entrar") else "App de campo" if v["tela"] == "campo" else GRUPOS[v["tela"]]
lista = TODOS
if op.get("so"): lista = [v for v in lista if v["id"] in op["so"].split(",")]
if op.get("parte"): i, n = map(int, op["parte"].split("/")); lista = lista[i::n]

class Servidor(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def translate_path(self, p):
        return os.path.join(AQUI, "estudio.html") if p.startswith("/estudio.html") else super().translate_path(p)
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Servidor, directory=BUILD))
threading.Thread(target=srv.serve_forever, daemon=True).start(); BASE = f"http://127.0.0.1:{srv.server_port}"

# Mesmo sorteio em todos os vídeos: os números de exemplo não mudam de um para o outro
SEMENTE = "(()=>{let a=20261222;Math.random=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}})();"
ACHAR = r"""(alvo)=>{
 const m=/^([btcs]):([\s\S]*?)(?:#(-?\d+))?$/.exec(alvo); if(!m) return null; const [,k,q,ix]=m, n=ix===undefined?0:+ix;
 const nav=document.querySelector('nav.km-menu'), dlg=[...document.querySelectorAll('[role=dialog],[aria-modal=true]')].filter(e=>e.getBoundingClientRect().width>0).pop();
 const vis=e=>{const r=e.getBoundingClientRect();return r.width>1&&r.height>1&&getComputedStyle(e).visibility!=='hidden'}, lim=s=>(s||'').replace(/\s+/g,' ').trim();
 const fora=e=>!(nav&&nav.contains(e)); let l=[];
 const buscar=raiz=>{
  if(k==='s') return [...raiz.querySelectorAll(q)].filter(vis);
  if(k==='b') return [...raiz.querySelectorAll('button,[role=button],[role=tab],label,a')].filter(e=>vis(e)&&fora(e)&&lim([e.getAttribute('aria-label'),e.title,e.innerText].join(' ')).toLowerCase().includes(q.toLowerCase()));
  const tem=e=>lim(e.innerText).includes(q); return [...raiz.querySelectorAll('*')].filter(e=>!/^(OPTION|SELECT|SCRIPT|STYLE)$/.test(e.tagName)&&fora(e)&&vis(e)&&tem(e)&&![...e.children].some(c=>vis(c)&&tem(c)));
 };
 if(dlg) l=buscar(dlg); if(!l.length) l=buscar(document); let e=l[n<0?l.length+n:n]; if(!e) return null;
 if(k==='c'){let p=e;while(p&&p!==document.body){const s=getComputedStyle(p),r=p.getBoundingClientRect();if(parseFloat(s.borderTopLeftRadius)>=8&&r.width>=150&&r.height>=44&&(s.boxShadow!=='none'||parseFloat(s.borderTopWidth)>0||s.backgroundColor!=='rgba(0, 0, 0, 0)'))break;p=p.parentElement}if(p&&p!==document.body)e=p}
 return e}"""

# Retângulo do destaque. Para um texto curto (cartao=true) sobe até o cartão dele, se couber na tela; não passa por cima do cabeçalho.
MOLDURA = r"""(e,cartao)=>{let m=e;
 if(cartao){let p=e;while(p.parentElement&&p.parentElement!==document.body){const s=getComputedStyle(p),r=p.getBoundingClientRect();
   if(parseFloat(s.borderTopLeftRadius)>=8&&r.width>=110&&r.height>=40&&(s.boxShadow!=='none'||parseFloat(s.borderTopWidth)>0||s.backgroundColor!=='rgba(0, 0, 0, 0)')){m=p;break}
   if(p.parentElement.getBoundingClientRect().height>300)break;p=p.parentElement;m=p}}
 let r=m.getBoundingClientRect();const v=m.nextElementSibling;
 if(cartao&&r.height<40&&v){const q=v.getBoundingClientRect();if(q.height>8&&q.top>=r.bottom-4&&q.top<r.bottom+30){const x=Math.min(r.x,q.x);r={x,y:r.y,width:Math.max(r.right,q.right)-x,bottom:Math.min(q.bottom,r.y+340)}}}
 let y=r.y,b=r.bottom;
 if(!m.closest('nav.km-menu,[role=dialog],[aria-modal=true]')){let topo=0;for(const c of document.elementsFromPoint(Math.min(innerWidth-2,r.x+r.width/2),70)){let q=c;while(q&&q!==document.body){const s=getComputedStyle(q);if(/sticky|fixed/.test(s.position)&&!q.contains(m)){topo=Math.max(topo,q.getBoundingClientRect().bottom);break}q=q.parentElement}}
   if(topo<innerHeight/2&&y<topo&&b>topo+20)y=topo+8}
 return {x:r.x,y,w:r.width,h:b-y}}"""

def dur_wav(p):
    with wave.open(p) as w: return w.getnframes() / w.getframerate()

class Tomada:
    def __init__(s, pg, fr, v): s.pg, s.fr, s.v, s.erros, s.aceitar = pg, fr, v, [], False
    async def pausa(s, t): await asyncio.sleep(0.12 if ENSAIO else t)
    async def alvo(s, a):
        for _ in range(12):
            try: h = (await s.fr.evaluate_handle(ACHAR, a)).as_element()
            except Error as e:  # o app ainda está carregando dentro da moldura
                if "context" not in str(e): raise
                h = None
            if h: return h
            await asyncio.sleep(0.25)
        raise LookupError(a)
    async def ret(s, h, cartao=False):
        r = await h.evaluate(MOLDURA, cartao); g = await s.pg.evaluate("geo()")
        return dict(x=g["x"] + r["x"] * g["e"], y=g["y"] + r["y"] * g["e"], w=r["w"] * g["e"], h=r["h"] * g["e"])
    async def mostrar(s, h, sempre=False, cartao=False):
        """Rola com suavidade até o elemento ficar à vista e espera parar. No menu, só o menu rola."""
        await h.evaluate("""(e,sempre)=>{const r=e.getBoundingClientRect(),H=innerHeight,nav=e.closest('nav.km-menu');
          if(nav){let p=e.parentElement;while(p&&p!==nav&&!(p.scrollHeight>p.clientHeight+2&&/auto|scroll/.test(getComputedStyle(p).overflowY)))p=p.parentElement;
            if(p){const c=p.getBoundingClientRect();if(r.top<c.top+8||r.bottom>c.bottom-8)p.scrollTo({top:p.scrollTop+r.top-c.top-c.height/2,behavior:'smooth'})}return}
          const alto=r.height>H*.6;e.style.scrollMarginTop='108px';
          if(sempre||r.top<96||r.bottom>H-24) e.scrollIntoView({behavior:'smooth',block:alto?'start':'center'})}""", sempre)
        await asyncio.sleep(.13); ant, iguais = None, 0
        for _ in range(30):
            r = await s.ret(h, cartao); iguais = iguais + 1 if ant and abs(r["y"] - ant["y"]) < .5 else 0
            if iguais >= 2: break
            ant = r; await asyncio.sleep(0.06)
        return r
    async def cursor(s, x, y): await s.pg.evaluate("p=>cursor(p[0],p[1])", [x, y]); await s.pausa(.58)
    async def clicar(s, h, anel=True):
        r = await s.mostrar(h); x, y = r["x"] + min(r["w"] / 2, 260), r["y"] + min(r["h"] / 2, 60); y = min(y, 636)
        await s.pg.evaluate("anel(null)"); await s.cursor(x, y)
        await s.pg.evaluate("p=>onda(p[0],p[1])", [x, y]); await s.pg.mouse.click(x, y); await s.pausa(.35)
    async def fazer(s, ac):
        cmd, _, resto = ac.partition(" "); resto = resto.strip()
        if cmd == "solta": await s.pg.evaluate("anel(null)")
        elif cmd == "aceitar": s.aceitar = True
        elif cmd == "topo":
            await s.pg.evaluate("anel(null)")
            await s.fr.evaluate("()=>{for(const e of [document.scrollingElement,...document.querySelectorAll('div,main,section')])if(e.scrollTop>0&&!e.closest('nav.km-menu'))e.scrollTo({top:0,behavior:'smooth'})}"); await s.pausa(.6); await asyncio.sleep(.35)
        elif cmd == "fechar": await s.clicar(await s.alvo("s:button[aria-label=Fechar]"))
        elif cmd == "menu":
            await s.pg.evaluate("anel(null)")
            g = await s.fr.evaluate("n=>{const i=document.querySelector(`[data-foco=\"item:${n}\"]`);const l=i&&i.closest('[data-aberto]');return l&&l.dataset.aberto==='0'}", resto)
            if g:
                gid = await s.fr.evaluate("n=>{const i=document.querySelector(`[data-foco=\"item:${n}\"]`);return i.closest('[id^=km-grupo-]').id.slice(9)}", resto)
                await s.clicar(await s.alvo(f's:[data-foco="grupo:{gid}"]')); await asyncio.sleep(.35)
            await s.clicar(await s.alvo(f's:[data-foco="item:{resto}"]')); await asyncio.sleep(.5)
        elif cmd == "foco":
            h = await s.alvo(resto); r = await s.mostrar(h, False, resto.startswith("t:")); await s.pg.evaluate("r=>anel(r)", r)
            await s.cursor(min(r["x"] + r["w"] * .82, 1250), min(r["y"] + r["h"] * .7, 630))
        elif cmd == "rolar":
            await s.pg.evaluate("anel(null)"); h = await s.alvo(resto); r = await s.mostrar(h, True, resto.startswith("t:")); await s.pg.evaluate("r=>anel(r)", r)
            await s.cursor(min(r["x"] + r["w"] * .82, 1250), min(r["y"] + r["h"] * .7, 630))
        elif cmd == "clicar": await s.clicar(await s.alvo(resto))
        elif cmd in ("digitar", "escolher", "apagar"):
            a, _, val = resto.partition("=>"); h = await s.alvo(a.strip()); val = val.strip()
            if cmd == "escolher":
                r = await s.mostrar(h); await s.pg.evaluate("r=>anel(r)", r); await s.cursor(r["x"] + r["w"] - 24, r["y"] + r["h"] / 2)
                op_ = await h.evaluate("(e,v)=>[...e.options].find(o=>o.text.includes(v))?.value", val)
                if op_ is None: raise LookupError(f"opção {val} em {a}")
                await h.select_option(value=op_); await s.pausa(.4)
            elif cmd == "apagar": await h.fill("")
            else:
                await s.clicar(h); await s.pg.keyboard.type(val, delay=0 if ENSAIO else min(48, 2600 / max(1, len(val))))
        else: raise ValueError("ação desconhecida: " + ac)

async def gravar(b, v):
    campo = v["tela"] == "campo"
    ctx = await b.new_context(viewport=dict(width=1280, height=720), device_scale_factor=1 if ENSAIO else 1.5, locale="pt-BR", timezone_id="America/Sao_Paulo", service_workers="block")
    await ctx.add_init_script(SEMENTE)
    async def rota(r):
        u = r.request.url
        await (r.continue_() if u.startswith(BASE) or u.startswith(("data:", "blob:", "https://fonts.")) else r.abort())
    await ctx.route("**/*", rota)
    pg = await ctx.new_page(); pg.set_default_timeout(6000); erros = []
    pg.on("pageerror", lambda e: erros.append("erro na página: " + str(e)[:140]))
    await pg.goto(BASE + "/estudio.html")
    inicio = v["tela"] if v["tela"] not in ("gestor",) else "ajuda"
    src = "/app/" if v["tela"] == "entrada" else "/app/?demo=1&tema=claro&perfil=campo" if campo else "/app/?demo=1&tema=claro&tela=" + ("gestor" if v["id"] == "apresentacao" or v["tela"] != "gestor" else "ajuda")
    await pg.evaluate("o=>montar(o)", dict(src=src, campo=campo, titulo=v["titulo"], grupo=v["grupo"], resumo=v["resumo"], pontos=v["pontos"], n=v["n"], total=len(TODOS)))
    fr = pg.frame(name="app"); pronto = "b:Entrar com o Google" if v["tela"] == "entrada" else "b:Registrar" if campo else "s:nav.km-menu"
    t = Tomada(pg, fr, v)
    async def dlg(d):
        erros.append("diálogo " + d.type + ": " + d.message[:80].replace("\n", " ")) if ENSAIO else None
        await (d.accept() if t.aceitar else d.dismiss())
    pg.on("dialog", dlg)
    for _ in range(3):
        try: await t.alvo(pronto); break
        except LookupError: pass
    await pg.evaluate("document.fonts.ready.then(()=>1)"); await asyncio.sleep(1.0 if ENSAIO else 1.8)
    quadros = []; pasta = os.path.join(SAIDA, "_q", v["id"])
    if not ENSAIO:
        shutil.rmtree(pasta, ignore_errors=True); os.makedirs(pasta)
        cdp = await ctx.new_cdp_session(pg)
        def quadro(e):
            p = os.path.join(pasta, f"{len(quadros):05}.jpg"); open(p, "wb").write(base64.b64decode(e["data"])); quadros.append((e["metadata"]["timestamp"], p))
            asyncio.ensure_future(cdp.send("Page.screencastFrameAck", dict(sessionId=e["sessionId"])))
        cdp.on("Page.screencastFrame", quadro)
        await cdp.send("Page.startScreencast", dict(format="jpeg", quality=92, maxWidth=1920, maxHeight=1080, everyNthFrame=2))
    await t.pausa(2.1); await pg.evaluate("capa(0)"); await t.pausa(.55); marcas = []
    for i, c in enumerate(v["cenas"]):
        wav = os.path.join(AUDIO, nome_audio(c["texto"])); d = 0 if ENSAIO else dur_wav(wav)
        t0 = time.time(); marcas.append((t0, wav)); await pg.evaluate("t=>legenda(t)", c["texto"])
        for j, ac in enumerate(c["acoes"]):
            falta = t0 + .15 + j * d * .86 / len(c["acoes"]) - time.time()
            if falta > 0: await asyncio.sleep(falta)
            try: await t.fazer(ac)
            except Exception as e: erros.append(f"cena {i+1} [{ac}]: {type(e).__name__} {str(e).splitlines()[0][:110]}")
        if ENSAIO: await pg.wait_for_timeout(450); await pg.screenshot(path=os.path.join(SAIDA, "_ensaio", f"{v['id']}_{i+1}.jpg"), type="jpeg", quality=70)
        falta = t0 + d + .38 - time.time()
        if falta > 0: await asyncio.sleep(falta)
        elif not ENSAIO and falta < -.6: erros.append(f"cena {i+1}: passou {-falta:.1f}s da fala")
    if ENSAIO: await ctx.close(); return dict(id=v["id"], erros=erros)
    await pg.evaluate("anel(null)"); await asyncio.sleep(.7); fim = time.time()
    await cdp.send("Page.stopScreencast"); await asyncio.sleep(.15); await ctx.close()
    r = await asyncio.to_thread(montar, v, quadros, marcas, fim); shutil.rmtree(pasta, ignore_errors=True)
    return dict(id=v["id"], erros=erros, **r)

def montar(v, quadros, marcas, fim):
    import numpy as np, imageio_ffmpeg
    ff = imageio_ffmpeg.get_ffmpeg_exe(); base = os.path.join(SAIDA, v["id"]); t0 = quadros[0][0]; dur = fim - t0
    sr = 24000; som = np.zeros(int(dur * sr) + sr, dtype=np.float32)
    for ts, wav in marcas:
        with wave.open(wav) as w: a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
        i = max(0, int((ts - t0 + .12) * sr)); som[i:i + len(a)] += a[:len(som) - i]
    with wave.open(base + ".wav", "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((np.clip(som[:int(dur * sr)], -1, 1) * 32767).astype(np.int16).tobytes())
    with open(base + ".txt", "w", encoding="utf-8") as f:
        for i, (ts, p) in enumerate(quadros):
            prox = quadros[i + 1][0] if i + 1 < len(quadros) else fim
            f.write(f"file '{p.replace(os.sep, '/')}'\nduration {max(.001, prox - ts):.4f}\n")
        f.write(f"file '{quadros[-1][1].replace(os.sep, '/')}'\n")
    r = subprocess.run([ff, "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", base + ".txt", "-i", base + ".wav", "-t", f"{dur:.2f}",
        "-vf", f"fps=30,scale=1920:1080:flags=lanczos:in_range=pc:out_range=tv:out_color_matrix=bt709,fade=t=in:d=0.3,fade=t=out:st={dur-.45:.2f}:d=0.45,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "25", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-threads", "3", "-g", "150",
        "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", base + ".mp4"], capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr[-400:])
    subprocess.run([ff, "-y", "-loglevel", "error", "-ss", "1.2", "-i", base + ".mp4", "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "5", base + ".jpg"], check=True)
    os.remove(base + ".txt"); os.remove(base + ".wav")
    return dict(dur=round(dur, 1), mb=round(os.path.getsize(base + ".mp4") / 1048576, 2), quadros=len(quadros))

async def main():
    if ENSAIO: os.makedirs(os.path.join(SAIDA, "_ensaio"), exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--lang=pt-BR", "--force-color-profile=srgb", "--hide-scrollbars"]); fila = list(lista); saidas = []
        async def trab():
            while fila:
                v = fila.pop(0); ini = time.time()
                try: r = await gravar(b, v)
                except Exception as e: r = dict(id=v["id"], erros=["FALHOU: " + type(e).__name__ + " " + str(e)[:300]])
                r["seg"] = round(time.time() - ini, 1); saidas.append(r); print(json.dumps(r, ensure_ascii=False), flush=True)
        await asyncio.gather(*[trab() for _ in range(int(op.get("juntos") or (6 if ENSAIO else 1)))]); await b.close()
asyncio.run(main())
