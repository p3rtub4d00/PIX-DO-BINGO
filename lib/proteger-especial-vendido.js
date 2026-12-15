// Serializa alterações administrativas e geração de Pix especial no processo do servidor.
let fila = Promise.resolve();
function comProtecaoEspecial(operacao) {
    const resultado = fila.then(operacao);
    fila = resultado.catch(() => {});
    return resultado;
}

async function protegerEspecialVendido({ dados, dataAtual, Venda, PagamentoPendente }) {
    if (!dataAtual || !Object.hasOwn(dados, 'sorteio_especial_datahora') ||
        dados.sorteio_especial_datahora === dataAtual) return;
    // Consulta cobranças primeiro: a confirmação grava a venda antes de remover o pendente.
    const pendente = await PagamentoPendente.exists({ sorteio_id_especial: dataAtual });
    const venda = pendente || await Venda.exists({ tipo_sorteio: 'especial_agendado', sorteio_id_especial: dataAtual });
    if (venda) {
        const error = new Error('A data deste sorteio especial não pode ser alterada ou apagada: já existem cartelas vendidas ou cobranças Pix vinculadas. Mantenha a data original.');
        error.status = 400; throw error;
    }
}
module.exports = { comProtecaoEspecial, protegerEspecialVendido };
