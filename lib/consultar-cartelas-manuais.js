const { codigoManual } = require('./acesso-manual');
async function consultarCartelasManuais({ Venda, id }) {
    const falhar = (status, message) => { const error = new Error(message); error.status = status; throw error; };
    if (typeof id !== 'string' || !/^[a-fA-F0-9]{24}$/.test(id)) falhar(400, 'ID da venda inválido.');
    const venda = await Venda.findById(id).select('nome_jogador tipo_venda sorteio_id quantidade_cartelas cartelas_json manual_pedido_hash telefone acesso_hash');
    if (!venda) falhar(404, 'Venda não encontrada.');
    if (venda.tipo_venda !== 'Manual') falhar(400, 'A reimpressão está disponível apenas para vendas manuais.');
    let cartelas;
    try { cartelas = Array.isArray(venda.cartelas_json) ? venda.cartelas_json : JSON.parse(venda.cartelas_json); }
    catch { falhar(409, 'As cartelas salvas estão inconsistentes. Nenhuma nova cartela foi gerada.'); }
    const valida = cartela => cartela && (typeof cartela.c_id === 'string' || typeof cartela.c_id === 'number') &&
        String(cartela.c_id).length > 0 && String(cartela.s_id) === String(venda.sorteio_id) &&
        Array.isArray(cartela.data) && cartela.data.length === 5 && cartela.data.every((linha, i) =>
            Array.isArray(linha) && linha.length === 5 && linha.every((n, j) =>
                i === 2 && j === 2 ? n === 'FREE' : Number.isInteger(n) && n >= 1 && n <= 75));
    if (!Array.isArray(cartelas) || !cartelas.length || cartelas.length > 100 ||
        cartelas.length !== venda.quantidade_cartelas || !cartelas.every(valida) ||
        new Set(cartelas.map(c => String(c.c_id))).size !== cartelas.length) {
        falhar(409, 'As cartelas salvas estão inconsistentes. Nenhuma nova cartela foi gerada.');
    }
    return { success: true, vendaId: String(venda._id), nome: venda.nome_jogador, sorteioId: venda.sorteio_id,
        codigoManual: venda.acesso_hash ? null : codigoManual(venda), cartelas };
}
module.exports = { consultarCartelasManuais };
