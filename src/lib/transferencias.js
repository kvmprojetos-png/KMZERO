/* TRANSFERÊNCIA DE PESSOAL — "Apenas hoje" muda a obra da pessoa por um dia e traz de volta depois.
   Antes a aprovação só trocava o status do pedido: o encarregado da obra de destino nunca via a pessoa e
   não tinha como lançar o ponto dela. A marca `obraTemporaria` fica na própria ficha, então qualquer
   aparelho do escritório sabe desfazer no dia seguinte. */
import { mesmoId } from './ids.js';

/* A ficha depois de aprovada a transferência. Tudo que não for "hoje" é mudança definitiva. */
export function transferir(trab, mov, hoje) {
  const { obraTemporaria, ...ficha } = trab;
  const casa = obraDeCasa(trab); // emprestado de novo no mesmo dia: a obra de casa é a mesma
  if (mov?.tipo !== 'hoje' || mesmoId(casa, mov.obraDestino)) return { ...ficha, obraId: mov.obraDestino };
  return { ...ficha, obraId: mov.obraDestino, obraTemporaria: { origem: casa ?? null, destino: mov.obraDestino, dia: hoje } };
}

/* Passou o dia: volta para a obra de casa. Se alguém já mudou a pessoa de obra, vale a mudança e só some a
   marca. Sem ninguém para voltar, devolve a MESMA lista (não redesenha a tela nem grava na nuvem). */
export function voltarEmprestados(trabalhadores, hoje) {
  const vencida = t => t?.obraTemporaria && t.obraTemporaria.dia < hoje;
  if (!(trabalhadores || []).some(vencida)) return trabalhadores;
  return trabalhadores.map(t => {
    if (!vencida(t)) return t;
    const { obraTemporaria: e, ...ficha } = t;
    return mesmoId(t.obraId, e.destino) ? { ...ficha, obraId: e.origem } : ficha;
  });
}

/* Obra que responde pela pessoa (custos do mês): um dia emprestado não leva o mês inteiro junto. Se o escritório já trocou
   a obra na ficha durante o empréstimo, vale a troca (a mesma regra de voltarEmprestados). */
export const obraDeCasa = t => (t?.obraTemporaria && mesmoId(t.obraId, t.obraTemporaria.destino) ? t.obraTemporaria.origem : t?.obraId);
