/* EMPRÉSTIMO "APENAS HOJE" — a volta para a obra de casa sem depender de alguém do escritório abrir o app no dia
   seguinte (o encarregado não pode gravar a ficha). Sem isto, às 7h a pessoa ainda estava na lista da obra que a pediu,
   podia levar falta lá, e o encarregado da obra dela não a encontrava para lançar o ponto.
   Roda de madrugada (etapa "virada" de api/cron-avisos.js), com o dia de ontem já fechado. */
import { FieldValue } from "firebase-admin/firestore";
import { voltarEmprestados } from "../../src/lib/transferencias.js";
import { trabalhadorCampo } from "../../src/lib/permissoesDados.js";

export async function devolverEmprestados(db, empresaRef, trabalhadores, hoje) {
  const devolvidos = [];
  for (const { id } of (trabalhadores || []).filter(t => t?.obraTemporaria)) {
    const ref = empresaRef.collection("trabalhadores").doc(String(id));
    // Uma ficha que falha não segura as seguintes: ela fica marcada e o próximo aparelho do escritório devolve
    try {
      const voltou = await db.runTransaction(async tx => {
        const ficha = (await tx.get(ref)).data();
        if (!ficha) return false;
        const [volta] = voltarEmprestados([ficha], hoje);
        if (volta === ficha) return false;
        // Só os dois campos: o resto da ficha pode ter acabado de mudar no escritório
        tx.update(ref, { obraId: volta.obraId ?? null, obraTemporaria: FieldValue.delete() });
        tx.set(empresaRef.collection("trabalhadoresCampo").doc(String(id)), trabalhadorCampo(volta));
        return true;
      });
      if (voltou) devolvidos.push(id);
    } catch (err) { console.error("virada", id, err.code || "falha-interna"); }
  }
  return devolvidos;
}
