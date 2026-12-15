function validarIdentificadorEspecial(valor) {
    if (typeof valor !== 'string' || !valor.trim() || valor.length > 120) {
        throw new Error('Identificador original do sorteio especial ausente ou inválido.');
    }
    return valor;
}

function identificarEspecialPago(pendente, pagamento) {
    // Estas duas cópias foram gravadas pelo servidor ao gerar a cobrança.
    // Os campos enviados pelo navegador dentro de dados_compra_json não são usados.
    const salvo = pendente.sorteio_id_especial;
    const registradoNoPagamento = pagamento.metadata?.sorteio_id_especial;
    if (salvo != null && registradoNoPagamento != null && salvo !== registradoNoPagamento) {
        throw new Error('Identificadores do sorteio especial divergentes. Compra mantida para conferência.');
    }
    return validarIdentificadorEspecial(salvo ?? registradoNoPagamento);
}

module.exports = { validarIdentificadorEspecial, identificarEspecialPago };
