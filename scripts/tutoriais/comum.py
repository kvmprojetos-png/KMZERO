"""Leitura do roteiro e ajustes de pronúncia, usados por narrar.py e gravar.py."""
import hashlib, os, re

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(os.path.dirname(AQUI))

# Escrita na legenda → como a voz deve falar
FALA = [
    (r"\bKMZERO\b", "cá eme zero"), (r"\bRDOs\b", "érre dê ós"), (r"\bRDO\b", "érre dê ó"),
    (r"\bPDF\b", "pê dê éfe"), (r"\bEPI\b", "épeí"), (r"\bASO\b", "á ésse ó"), (r"\bIDP\b", "idepê"),
    (r"\bCNPJ\b", "cê ene pê jóta"), (r"\bCPF\b", "cê pê éfe"), (r"\bRG\b", "érre gê"), (r"\bSINAPI\b", "sinápi"),
    (r"\bCurva S\b", "curva ésse"), (r"\bGmail\b", "gimêiu"), (r"\bWhatsApp\b", "uótzápi"), (r"\bGoogle\b", "gúgol"),
    (r"\be-mail\b", "iméiu"), (r"\bDrive\b", "dráivi"), (r"\bGantt\b", "gânti"), (r"\bCronograma Pro\b", "cronograma pró"),
    (r"\bA4\b", "á quatro"), (r"\bmais Cliente\b", "mais cliente"), (r"\btour\b", "tur"),
]

def falar(texto):
    for de, para in FALA:
        texto = re.sub(de, para, texto)
    return texto

def ler_roteiro(caminho=None):
    videos, v = [], None
    for n, linha in enumerate(open(caminho or os.path.join(AQUI, "roteiro.txt"), encoding="utf-8"), 1):
        l = linha.strip()
        if not l or l.startswith("# ") or l == "#":
            continue
        c, r = l[0], l[1:].strip()
        if c == "@":
            idv, tela, titulo = [x.strip() for x in r.split("|")]
            v = dict(id=idv, tela=tela, titulo=titulo, resumo="", pontos=[], cenas=[])
            videos.append(v)
        elif c == "=": v["resumo"] = r
        elif c == "-": v["pontos"].append(r)
        elif c == ">":
            fala, _, ac = r.partition("||")
            v["cenas"].append(dict(texto=fala.strip(), acoes=[a.strip() for a in ac.split(";;") if a.strip()]))
        else:
            raise SystemExit(f"roteiro.txt linha {n}: não entendi: {l[:60]}")
    return videos

def nome_audio(texto):
    return hashlib.sha1(("pf_dora|1.0|" + falar(texto)).encode()).hexdigest()[:16] + ".wav"
