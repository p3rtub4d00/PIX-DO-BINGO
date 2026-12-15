async function confirmarComissaoPaga({ Comissao, id }) {
    const falhar = (status, message) => { const error = new Error(message); error.status = status; throw error; };
    if (typeof id !== 'string' || !/^[a-fA-F0-9]{24}$/.test(id)) {
        falhar(400, 'Identificador da comissão inválido.');
    }
    // A condição é verificada na mesma operação que muda o status no MongoDB.
    const resultado = await Comissao.updateOne({ _id: id, status_pagamento: 'pendente' },
        { $set: { status_pagamento: 'pago' } });
    if (resultado.modifiedCount === 1) {
        return { success: true, jaPaga: false, message: 'Comissão marcada como paga.' };
    }
    const comissao = await Comissao.findById(id);
    if (!comissao) falhar(404, 'Comissão não encontrada.');
    if (comissao.status_pagamento === 'pago') {
        return { success: true, jaPaga: true, message: 'Esta comissão já estava marcada como paga. Nenhuma nova baixa foi realizada.' };
    }
    falhar(409, 'A comissão não está pendente. Atualize a listagem antes de tentar novamente.');
}
module.exports = { confirmarComissaoPaga };
