const { createHash } = require('node:crypto');

// O _id tem unicidade nativa no MongoDB, inclusive entre processos e reinícios.
// Não exige alterar índices nem apagar pagamentos antigos.
function idDoPagamento(paymentId) {
    return createHash('sha256').update('mercadopago:venda:' + String(paymentId)).digest('hex').slice(0, 24);
}

async function confirmarVendaPix({ paymentId, pendente, criarDadosVenda, Venda, Comissao, PagamentoPendente }) {
    const pid = String(paymentId);
    let venda = await Venda.findOne({ payment_id: pid });
    if (!venda) {
        const dados = await criarDadosVenda();
        try {
            venda = await Venda.create({ ...dados, _id: idDoPagamento(pid), payment_id: pid });
        } catch (error) {
            if (error.code !== 11000) throw error;
            // Outra confirmação pode ter criado a venda durante esta consulta.
            venda = await Venda.findOne({ _id: idDoPagamento(pid), payment_id: pid });
            if (!venda) throw error;
        }
    }

    // Uma repetição após falha parcial também conclui a comissão, sem recriar a venda.
    if (venda.cambista_id) {
        const existente = await Comissao.findOne({ venda_id: venda._id });
        if (!existente) {
            const comissaoId = createHash('sha256').update('mercadopago:comissao:' + String(venda._id)).digest('hex').slice(0, 24);
            try {
                await Comissao.updateOne({ _id: comissaoId }, { $setOnInsert: {
                    cambista_id: venda.cambista_id,
                    venda_id: venda._id,
                    valor_venda: venda.valor_total,
                    valor_comissao: venda.valor_total * 0.30,
                    status_pagamento: 'pendente'
                } }, { upsert: true });
            } catch (error) {
                if (error.code !== 11000) throw error;
                if (!await Comissao.findOne({ _id: comissaoId, venda_id: venda._id })) throw error;
            }
        }
    }
    // Só remove a pendência quando todas as etapas tiverem sido concluídas.
    await PagamentoPendente.deleteOne({ _id: pendente._id });
    return venda;
}

module.exports = { confirmarVendaPix };
