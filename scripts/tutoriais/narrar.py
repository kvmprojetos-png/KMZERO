"""Narra o roteiro com o Kokoro (voz pf_dora), offline: nenhum texto sai do computador.
   Uso: python narrar.py <pasta de áudio> [parte] [total]   (rode N partes ao mesmo tempo para ir mais rápido)
   Precisa de um Python com o pacote kokoro. O áudio é guardado por frase: mudou uma, só ela é refeita."""
import os, sys
os.environ.setdefault("HF_HUB_OFFLINE", "1"); os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comum import ler_roteiro, falar, nome_audio
pasta = sys.argv[1]; parte = int(sys.argv[2]) if len(sys.argv) > 2 else 0; total = int(sys.argv[3]) if len(sys.argv) > 3 else 1
os.makedirs(pasta, exist_ok=True)
frases = sorted({c["texto"] for v in ler_roteiro() for c in v["cenas"]})[parte::total]
falta = [f for f in frases if not os.path.exists(os.path.join(pasta, nome_audio(f)))]
if falta:
    import warnings; warnings.filterwarnings("ignore")
    import numpy as np, soundfile as sf, torch
    torch.set_num_threads(max(1, 12 // total))
    from kokoro import KPipeline
    voz = KPipeline(lang_code="p", repo_id="hexgrad/Kokoro-82M")
    for f in falta:
        partes = [r.audio.numpy() for r in voz(falar(f), voice="pf_dora", speed=1.0)]
        a = np.concatenate(partes); a = a / max(1e-6, float(np.abs(a).max())) * 0.89
        tmp = os.path.join(pasta, nome_audio(f) + f".{parte}.tmp"); sf.write(tmp, a, 24000, format="WAV"); os.replace(tmp, os.path.join(pasta, nome_audio(f)))
print(f"parte {parte}: {len(frases)} frases, {len(falta)} narradas agora")
