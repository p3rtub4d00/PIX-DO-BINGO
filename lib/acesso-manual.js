const { createHash } = require('node:crypto');
const { hashAcesso, filtroTelefone, telefoneAcesso } = require('./acesso-cartelas');

// A reimpressão reproduz o código sem expor o identificador privado do pedido.
function codigoManual(venda) {
    if (!/^[a-f0-9]{64}$/.test(venda.manual_pedido_hash || '')) return null;
    try { telefoneAcesso(venda.telefone); } catch { return null; }
    return createHash('sha256').update('cartela-manual-v1:' + venda.manual_pedido_hash)
        .digest('hex').slice(0, 16).toUpperCase().match(/.{4}/g).join('-');
}

async function vincularManual(Venda, dados, rodada) {
    const hash = hashAcesso(dados?.acessoToken);
    const codigo = String(dados?.codigo || '').trim().toUpperCase().replace(/[\s-]/g, '');
    if (!hash || !/^[A-F0-9]{16}$/.test(codigo)) return false;
    const filtro = { tipo_venda: 'Manual', tipo_sorteio: 'regular',
        telefone: filtroTelefone(dados.telefone), sorteio_id: { $gte: rodada - 5 },
        manual_pedido_hash: { $exists: true } };
    const vendas = await Venda.find(filtro).select('manual_pedido_hash telefone').lean();
    const venda = vendas.find(v => codigoManual(v)?.replace(/-/g, '') === codigo);
    if (!venda) return false;
    // Apenas o primeiro aparelho pode usar o código. Repetir no mesmo aparelho é seguro.
    const salvo = await Venda.updateOne({ ...filtro, _id: venda._id,
        $or: [{ acesso_hash: null }, { acesso_hash: hash }] }, { $set: { acesso_hash: hash } });
    return salvo.matchedCount === 1;
}
module.exports = { codigoManual, vincularManual };
