import { TUTORIAIS } from "../data/tutoriais.js";
import { telaPermitida } from "../components/menuGrupos.js";

/* Regras do tour de apresentação e da biblioteca de tutoriais (sem React, testável no Node).
   TUTORIAIS é gerado de scripts/tutoriais/roteiro.txt (publicar.py): uma entrada por vídeo.
   Cada pessoa só recebe o que consegue abrir: escritório com áreas limitadas não vê o resto,
   e o encarregado recebe só o app de campo. */

export const CHAVE_TOUR = "_kmzero_tour"; // onde a pessoa parou: { modo, id }

// Tour rápido: as paradas que mostram o caminho do canteiro ao escritório
export const TOUR_RAPIDO = ["apresentacao", "gestor", "obras", "cronograma_pro", "equipe", "folha_quinzenal", "rdo", "pedidos", "custos", "campo_presenca", "tutoriais"];

// No app de campo cada tutorial tem a sua tela; no escritório essas telas não existem (só o vídeo)
const TELA_DO_CAMPO = { campo_inicio: "home", campo_presenca: "fluxo", campo_material: "material", campo_fotos: "fotos_solo", campo_equip: "equip_solo", campo_mov: "solicitar_mov" };

const ehDoCampo = t => t.tela === "campo";

// Tela que o tour abre nesta parada, ou null quando ela só existe em vídeo para esta pessoa
export function destinoDoTutorial(t, usuario) {
  if (t.id === "entrar") return null;
  if (usuario?.perfil !== "gestor") return TELA_DO_CAMPO[t.id] || (t.id === "tutoriais" ? "tutoriais" : null);
  if (ehDoCampo(t)) return null;
  return t.tela;
}

// Telas de detalhe (abertas de dentro de outra) usam o vídeo da tela de origem
const TELA_DE_ORIGEM = { trab_detalhe: "equipe", pedido_detalhe: "pedidos", mov_equip_detalhe: "mov_equip", mov_pess_detalhe: "aprovar_mov", anexos_obra: "obras", folha: "folha_quinzenal", login: "entrar" };

// Vídeo da tela aberta agora (botãozinho ao lado do título), ou null quando ela não tem tutorial
export function tutorialDaTela(tela, usuario) {
  const alvo = TELA_DE_ORIGEM[tela] || tela;
  // No celular do encarregado, mover equipamento é explicado no vídeo do app de campo
  const id = alvo === "mov_equip" && usuario?.perfil !== "gestor" ? "campo_mov"
    : Object.keys(TELA_DO_CAMPO).find(k => TELA_DO_CAMPO[k] === alvo) || alvo;
  return TUTORIAIS.find(t => t.id === id) || null;
}

// Vídeos que fazem sentido para a pessoa, na ordem do menu
export function tutoriaisDaPessoa(usuario) {
  if (usuario?.perfil !== "gestor") return TUTORIAIS.filter(t => t.id === "entrar" || ehDoCampo(t));
  return TUTORIAIS.filter(t => t.id === "entrar" || ehDoCampo(t) || telaPermitida(usuario, t.tela));
}

// Paradas do tour (sem "Como entrar": quem está no tour já entrou)
export function passosDoTour(usuario, modo = "completo") {
  const lista = tutoriaisDaPessoa(usuario).filter(t => t.id !== "entrar");
  const rapido = usuario?.perfil === "gestor" && modo === "rapido";
  return (rapido ? lista.filter(t => TOUR_RAPIDO.includes(t.id)) : lista)
    .map(t => ({ ...t, destino: destinoDoTutorial(t, usuario) }));
}

export function lerProgresso() {
  try { const v = JSON.parse(localStorage.getItem(CHAVE_TOUR) || "null"); return v && typeof v.id === "string" ? v : null; } catch { return null; }
}
export function gravarProgresso(v) {
  try { if (v) localStorage.setItem(CHAVE_TOUR, JSON.stringify(v)); else localStorage.removeItem(CHAVE_TOUR); } catch {}
}

export const minutos = s => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
