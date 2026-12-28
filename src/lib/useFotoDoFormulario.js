import { useRef, useState } from "react";
import { reduzirImagem } from "./imagem.js";

/* ── Foto escolhida num formulário ─────────────────────────────────────────
   Preparar a foto leva de um instante a alguns segundos no celular. Quem tocava em SALVAR nesse meio-tempo lançava sem a foto, sem
   aviso nenhum, e ela ainda caía no formulário aberto em seguida, que era de outra despesa. Aqui:
   - `preparando` segura o botão de salvar até a foto aparecer;
   - a foto só entra no formulário em que foi escolhida: chame outroFormulario() ao abrir cada um;
   - duas escolhas seguidas para o mesmo campo: vale a última, mesmo que a primeira fique pronta depois. */
export const ROTULO_PREPARANDO = "⏳ Preparando a foto…";

export function useFotoDoFormulario(guardar) {
  const formulario = useRef(new Map()); // o de agora: campo → a escolha que está sendo preparada
  const [preparando, setPreparando] = useState(false);

  const outroFormulario = () => { formulario.current = new Map(); setPreparando(false); };

  const prepararFoto = (campo, arquivo, opcoes) => {
    if (!arquivo) return;
    const deste = formulario.current, escolha = {};
    deste.set(campo, escolha);
    setPreparando(true);
    const vale = () => formulario.current === deste && deste.get(campo) === escolha;
    const pronta = () => { deste.delete(campo); setPreparando(deste.size > 0); };
    reduzirImagem(arquivo, opcoes).then(
      foto => { if (vale()) { guardar(campo, foto); pronta(); } },
      () => { if (vale()) { pronta(); alert("Não foi possível ler a foto. Tente outra."); } },
    );
  };

  return { preparando, prepararFoto, outroFormulario };
}
