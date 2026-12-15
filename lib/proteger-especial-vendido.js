// Serializa alterações administrativas e geração de Pix especial no processo do servidor.
let fila = Promise.resolve();
function comProtecaoEspecial(operacao) {
    const resultado = fila.then(operacao);
    fila = resultado.catch(() => {});
    return resultado;
}

async function protegerEspecialVendido({ dados, dataAtual, Venda, PagamentoPendente, Config }) {
    if (!dataAtual) return;
    const mudouData = Object.hasOwn(dados, 'sorteio_especial_datahora') && dados.sorteio_especial_datahora !== dataAtual;
    let mudouPremio = false;
    if (Object.hasOwn(dados, 'sorteio_especial_valor')) {
        const premio = await Config.findOne({ chave: 'sorteio_especial_valor' });
        // Compara o valor, não a formatação: 1000 e 1000.00 são o mesmo prêmio.
        mudouPremio = Number(dados.sorteio_especial_valor) !== Number(premio?.valor ?? '1000.00');
    }
    if (!mudouData && !mudouPremio) return;
    // Consulta cobranças primeiro: a confirmação grava a venda antes de remover o pendente.
    const pendente = await PagamentoPendente.exists({ sorteio_id_especial: dataAtual });
    const venda = pendente || await Venda.exists({ tipo_sorteio: 'especial_agendado', sorteio_id_especial: dataAtual });
    if (venda) {
        const error = new Error(mudouData
            ? 'A data deste sorteio especial não pode ser alterada ou apagada: já existem cartelas vendidas ou cobranças Pix vinculadas. Mantenha a data original.'
            : 'O prêmio deste sorteio especial não pode ser alterado: já existem cartelas vendidas ou cobranças Pix vinculadas. Mantenha o valor anunciado.');
        error.status = 400; throw error;
    }
}
module.exports = { comProtecaoEspecial, protegerEspecialVendido };
