/* Um navegador com várias abas do KMZERO, para testes. O localStorage segue o Chrome: cada aba lê e grava na hora na cópia
   DELA; a gravação segue para o navegador, que guarda no disco e avisa as outras abas na ordem em que recebeu (evento
   "storage"). Enquanto a gravação de uma aba não volta confirmada, a cópia dela não aceita a das outras para a mesma chave.
   A cópia muda quando a gravação da outra chega, e o evento entra numa fila: quando a aba o trata, a cópia já pode ser outra.
   Nada anda sozinho: o teste escolhe quando cada coisa chega. */
export function criarNavegador({ limite = Infinity } = {}) {
  const disco = new Map(), abas = [];
  let gravacoes = 0;
  function abrirAba() {
    const vista = new Map(disco), semVolta = new Map(), alvo = new EventTarget();
    const aba = { alvo, vista, saindo: [], chegando: [], avisos: [], aberta: true, aoGravar: null };
    const gravar = (chave, valor) => {
      const antigo = vista.get(chave) ?? null;
      if (antigo === valor) return; // o mesmo texto não vira gravação nem aviso
      if (valor !== null) {
        const total = [...vista].reduce((s, [c, v]) => s + (c === chave ? 0 : c.length + v.length), chave.length + valor.length);
        if (total > navegador.limite) throw Object.assign(new Error('cheio'), { name: 'QuotaExceededError' });
      }
      valor === null ? vista.delete(chave) : vista.set(chave, valor);
      semVolta.set(chave, (semVolta.get(chave) || 0) + 1);
      aba.saindo.push({ chave, valor, antigo });
      gravacoes++;
      aba.aoGravar?.(chave, valor);
    };
    aba.localStorage = {
      getItem: c => vista.get(String(c)) ?? null, setItem: (c, v) => gravar(String(c), String(v)), removeItem: c => gravar(String(c), null),
      key: i => [...vista.keys()][i] ?? null, get length() { return vista.size; }, clear: () => [...vista.keys()].forEach(c => gravar(c, null)),
    };
    aba.receber = m => {
      if (m.de === aba) { semVolta.set(m.chave, semVolta.get(m.chave) - 1); return; }
      if (!semVolta.get(m.chave)) m.valor === null ? vista.delete(m.chave) : vista.set(m.chave, m.valor);
      if (aba.aberta) aba.avisos.push(Object.assign(new Event('storage'), { key: m.chave, oldValue: m.antigo, newValue: m.valor }));
    };
    aba.fechar = () => { aba.aberta = false; }; // o que ela já gravou ainda chega ao disco
    abas.push(aba);
    return aba;
  }
  const navegador = {
    disco, abas, limite, abrirAba, get gravacoes() { return gravacoes; },
    /* Uma gravação desta aba chega ao navegador, que a repassa a todas */
    sai(aba) {
      const g = aba.saindo.shift();
      if (!g) return false;
      g.valor === null ? disco.delete(g.chave) : disco.set(g.chave, g.valor);
      abas.forEach(a => { if (a.aberta) a.chegando.push({ de: aba, ...g }); });
      return true;
    },
    /* Uma gravação repassada chega a esta aba: muda a cópia dela, e o evento vai para a fila */
    chega(aba) { const m = aba.chegando.shift(); if (m) aba.receber(m); return !!m; },
    /* A aba trata um evento da fila */
    avisa(aba) { const e = aba.avisos.shift(); if (e && aba.aberta) aba.alvo.dispatchEvent(e); return !!e; },
    entregar() { abas.forEach(a => { while (navegador.sai(a)); }); abas.forEach(a => { do while (navegador.avisa(a)); while (navegador.chega(a)); }); },
    get parado() { return abas.every(a => !a.saindo.length && !(a.aberta && (a.chegando.length || a.avisos.length))); },
  };
  return navegador;
}
