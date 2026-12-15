function coletarVencedores(jogadores, sorteioId, conferir) {
    const encontrados = new Map();
    for (const [sid, jogador] of Object.entries(jogadores)) {
        (jogador.cartelas || []).forEach((cartela, indiceCartela) => {
            if (String(cartela.s_id) !== String(sorteioId) || !conferir(cartela)) return;
            // O ID curto da cartela pode se repetir em vendas diferentes.
            const chave = JSON.stringify([jogador.vendaId || sid, indiceCartela, cartela.c_id]);
            if (!encontrados.has(chave)) encontrados.set(chave, {
                chave, sid, nome: jogador.nome, telefone: jogador.telefone,
                isBot: jogador.isBot, isManual: jogador.isManual, cartela, indiceCartela
            });
        });
    }
    return [...encontrados.values()].sort((a, b) => a.chave < b.chave ? -1 : a.chave > b.chave ? 1 : 0);
}

function dividirPremio(vencedores, premioTotal) {
    const centavos = Math.round(Number(premioTotal) * 100);
    if (!Number.isSafeInteger(centavos) || centavos < 0) throw new Error('Valor do prêmio inválido.');
    if (!vencedores.length) return [];
    const base = Math.floor(centavos / vencedores.length);
    const resto = centavos % vencedores.length;
    return vencedores.map((vencedor, i) => ({
        ...vencedor, valorCentavos: base + (i < resto ? 1 : 0),
        valor: (base + (i < resto ? 1 : 0)) / 100,
        premioTotal: centavos / 100, quantidadeVencedores: vencedores.length
    }));
}

module.exports = { coletarVencedores, dividirPremio };
