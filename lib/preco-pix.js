function centavos(valor) {
    if ((typeof valor !== 'number' && typeof valor !== 'string') || String(valor).trim() === '') {
        throw new Error('Valor monetário inválido.');
    }
    const numero = Number(valor);
    const inteiro = Math.round(numero * 100);
    if (!Number.isFinite(numero) || inteiro <= 0 || !Number.isSafeInteger(inteiro) ||
        Math.abs(numero * 100 - inteiro) > 0.000001) {
        throw new Error('Valor monetário inválido.');
    }
    return inteiro;
}

function congelarPrecoPix(quantidade, precoUnitario) {
    if (!Number.isSafeInteger(quantidade) || quantidade < 1) {
        throw new Error('Informe uma quantidade inteira e positiva de cartelas.');
    }
    const preco = centavos(precoUnitario);
    const total = quantidade * preco;
    if (!Number.isSafeInteger(total)) throw new Error('Valor total inválido.');
    return {
        preco_unitario_centavos: preco,
        valor_total_centavos: total,
        quantidade_compra: quantidade
    };
}

function conferirValorPagoPix(pendente, pagamento) {
    if (pagamento.status !== 'approved') throw new Error('Pagamento ainda não aprovado.');
    if (String(pagamento.id) !== String(pendente.payment_id)) throw new Error('Pagamento não corresponde à compra.');
    if (pagamento.currency_id && pagamento.currency_id !== 'BRL') throw new Error('Moeda do pagamento inválida.');
    const recebido = centavos(pagamento.transaction_amount);
    const dados = JSON.parse(pendente.dados_compra_json);
    const temPrecoSalvo = [pendente.preco_unitario_centavos, pendente.valor_total_centavos,
        pendente.quantidade_compra].some(valor => valor != null);
    if (temPrecoSalvo) {
        const quantidade = pendente.quantidade_compra;
        const preco = pendente.preco_unitario_centavos;
        const esperado = pendente.valor_total_centavos;
        if (!Number.isSafeInteger(quantidade) || quantidade < 1 ||
            !Number.isSafeInteger(preco) || preco <= 0 ||
            !Number.isSafeInteger(esperado) || esperado <= 0 ||
            preco * quantidade !== esperado || Number(dados.quantidade) !== quantidade) {
            throw new Error('Dados do preço original inconsistentes.');
        }
        if (recebido !== esperado) {
            throw new Error('Valor pago diverge do total original do Pix. Cartelas não liberadas.');
        }
        return { quantidade, precoUnitario: preco / 100, valorTotal: recebido / 100 };
    }
    // Pix anteriores a esta atualização não têm preço salvo. Usa o total real consultado
    // no Mercado Pago, nunca o preço atualmente configurado pelo administrador.
    const quantidade = Number(dados.quantidade);
    if (!Number.isSafeInteger(quantidade) || quantidade < 1) throw new Error('Quantidade da compra inválida.');
    return { quantidade, precoUnitario: recebido / 100 / quantidade, valorTotal: recebido / 100 };
}

module.exports = { congelarPrecoPix, conferirValorPagoPix };
