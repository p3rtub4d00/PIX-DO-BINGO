const { createHash } = require('node:crypto');

async function registrarVendaManual({ Venda, usuario, pedidoId, dados, criarDados }) {
    if (typeof usuario !== 'string' || !usuario || typeof pedidoId !== 'string' ||
        !/^[A-Za-z0-9_-]{20,100}$/.test(pedidoId)) {
        const error = new Error('Atualize o painel e tente novamente. Identificador do pedido inválido.');
        error.status = 400; throw error;
    }
    const hash = createHash('sha256').update(JSON.stringify(['venda-manual-v1', usuario, pedidoId])).digest('hex');
    // Usa a unicidade nativa do _id: funciona também após reinícios, sem alterar índices existentes.
    const id = hash.slice(0, 24);
    const conferir = venda => {
        if (venda.manual_pedido_hash !== hash || venda.tipo_venda !== 'Manual' ||
            venda.nome_jogador !== dados.nome || venda.telefone !== dados.telefone ||
            venda.quantidade_cartelas !== dados.quantidade) {
            const error = new Error('Este pedido já foi usado com outros dados. Atualize o painel antes de iniciar outra venda.');
            error.status = 409; throw error;
        }
        return venda;
    };
    const existente = await Venda.findById(id);
    if (existente) return conferir(existente);
    try {
        return await Venda.create({ ...criarDados(), _id: id, manual_pedido_hash: hash });
    } catch (error) {
        // Inclui a resposta perdida após uma gravação bem-sucedida e pedidos simultâneos.
        const gravada = await Venda.findById(id);
        if (gravada) return conferir(gravada);
        throw error;
    }
}
module.exports = { registrarVendaManual };
