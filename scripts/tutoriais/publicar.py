"""Leva os vídeos gravados para dentro do app: versão 720p leve em public/tutoriais, miniatura de cada
   um e a lista src/data/tutoriais.js (lida pela tela Tutoriais e pelo tour).
   python publicar.py <pasta de áudio> <pasta com os .mp4 em 1080p> [parte] [total]   (partes rodam ao mesmo tempo)
   python publicar.py <pasta de áudio> <pasta com os .mp4 em 1080p> --lista          (só a lista; rode no fim)"""
import json, os, re, subprocess, sys, wave
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comum import ler_roteiro, nome_audio, RAIZ
import imageio_ffmpeg
FF = imageio_ffmpeg.get_ffmpeg_exe(); AUDIO, ORIGEM = sys.argv[1:3]; resto = sys.argv[3:]
DESTINO = os.path.join(RAIZ, "public", "tutoriais"); os.makedirs(DESTINO, exist_ok=True); videos = ler_roteiro()

def duracao(p):
    h, m, s = re.search(r"Duration: (\d+):(\d+):([\d.]+)", subprocess.run([FF, "-hide_banner", "-i", p], capture_output=True, text=True, encoding="utf-8", errors="replace").stderr).groups()
    return int(h) * 3600 + int(m) * 60 + float(s)

if resto[:1] == ["--lista"]:
    grupos = json.load(open(os.path.join(ORIGEM, "grupos.json"), encoding="utf-8")); saida = []
    for v in videos:
        g = "Primeiros passos" if v["id"] in ("apresentacao", "entrar") else "App de campo" if v["tela"] == "campo" else grupos[v["tela"]]
        tela = "gestor" if v["id"] == "apresentacao" else v["tela"]
        saida.append(dict(id=v["id"], tela=tela, grupo=g, titulo=v["titulo"], resumo=v["resumo"], pontos=v["pontos"], dur=round(duracao(os.path.join(DESTINO, v["id"] + ".mp4")))))
    linhas = ",\n".join("  " + json.dumps(x, ensure_ascii=False) for x in saida)
    with open(os.path.join(RAIZ, "src", "data", "tutoriais.js"), "w", encoding="utf-8", newline="\n") as f:
        f.write("// GERADO por scripts/tutoriais/publicar.py a partir de scripts/tutoriais/roteiro.txt: não edite à mão.\n// tela = nav do menu (\"campo\" = app do encarregado, \"entrada\" = tela de login); dur em segundos.\nexport const TUTORIAIS = [\n" + linhas + "\n];\n")
    print(len(saida), "tutoriais na lista,", round(sum(x["dur"] for x in saida) / 60, 1), "min")
else:
    i, n = (int(resto[0]), int(resto[1])) if resto else (0, 1)
    for v in videos[i::n]:
        de, para = os.path.join(ORIGEM, v["id"] + ".mp4"), os.path.join(DESTINO, v["id"])
        with wave.open(os.path.join(AUDIO, nome_audio(v["cenas"][0]["texto"]))) as w: t = 2.65 + w.getnframes() / w.getframerate()  # fim da 1ª cena: a tela inteira à vista
        subprocess.run([FF, "-y", "-loglevel", "error", "-i", de, "-vf", "scale=1280:720:flags=lanczos,fps=24", "-c:v", "libx264", "-preset", "slow", "-crf", "28", "-threads", "3", "-g", "120", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "56k", "-movflags", "+faststart", para + ".mp4"], check=True)
        subprocess.run([FF, "-y", "-loglevel", "error", "-ss", f"{t:.2f}", "-i", de, "-frames:v", "1", "-vf", "crop=iw:ih*0.894:0:0,scale=640:-2,crop=640:min(ih\\,360)", "-q:v", "5", para + ".jpg"], check=True)
