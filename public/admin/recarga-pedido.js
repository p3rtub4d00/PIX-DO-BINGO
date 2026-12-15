window.criarPedidoRecarga = function (storage = sessionStorage) {
    const chave = 'pix_bingo_recarga_pendente_v1';
    let pedido = null, invalido = false;
    try {
        pedido = JSON.parse(storage.getItem(chave) || 'null');
        if (pedido && (typeof pedido.id !== 'string' || typeof pedido.cambistaId !== 'string' ||
            !Number.isSafeInteger(pedido.centavos) || pedido.centavos < 1)) invalido = true;
    } catch { invalido = true; }
    return {
        get pendente() { return invalido ? null : pedido; },
        obter(cambistaId, valor) {
            if (invalido) throw new Error('Não foi possível recuperar a tentativa anterior. Confira o saldo e o histórico antes de iniciar outra recarga.');
            const centavos = Math.round(valor * 100);
            if (pedido && (pedido.cambistaId !== cambistaId || pedido.centavos !== centavos)) {
                throw new Error('Há uma recarga sem confirmação. Repita primeiro a tentativa com o mesmo cambista e valor.');
            }
            if (!pedido) pedido = { id: crypto.randomUUID(), cambistaId, centavos };
            storage.setItem(chave, JSON.stringify(pedido));
            return pedido.id;
        },
        concluir() { storage.removeItem(chave); pedido = null; invalido = false; }
    };
};
