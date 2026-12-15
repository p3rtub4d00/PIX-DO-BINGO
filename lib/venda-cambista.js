function erroVenda(message, status = 400) {
    return Object.assign(new Error(message), { status });
}

async function realizarVendaCambista({
    mongoose, Cambista, Venda, TransacaoCredito,
    quantidade, nome, telefone, precoCartela, cambistaId, usuario,
    obterRodada, gerarDadosCartela
}) {
    // Mesmo limite já utilizado pelo formulário.
    if (!Number.isSafeInteger(quantidade) || quantidade < 1 || quantidade > 100) {
        throw erroVenda('Informe uma quantidade inteira de 1 a 100 cartelas.');
    }
    if (typeof nome !== 'string' || !nome.trim() || nome.trim().length > 200) {
        throw erroVenda('Informe o nome do jogador (até 200 caracteres).');
    }
    if (telefone != null && (typeof telefone !== 'string' || telefone.length > 30)) {
        throw erroVenda('Telefone inválido.');
    }
    const preco = Number(precoCartela);
    const precoCentavos = Math.round(preco * 100);
    if (!Number.isFinite(preco) || precoCentavos <= 0 || !Number.isSafeInteger(precoCentavos * quantidade)) {
        throw erroVenda('Preço da cartela inválido. Contate a administração.', 503);
    }
    const total = precoCentavos * quantidade / 100;

    // Uma única transação confirma débito, venda e histórico; falhas revertem tudo.
    return mongoose.connection.transaction(async session => {
        const sorteioAlvo = obterRodada();
        if (sorteioAlvo == null) throw erroVenda('Sorteio Especial em andamento');
        const cambista = await Cambista.findOneAndUpdate(
            { _id: cambistaId, ativo: true, saldo_creditos: { $gte: total } },
            { $inc: { saldo_creditos: -total } },
            { new: true, session }
        );
        if (!cambista) throw erroVenda('Saldo insuficiente ou cambista inativo.');

        const cartelas = [];
        for (let i = 0; i < quantidade; i++) cartelas.push(gerarDadosCartela(sorteioAlvo));
        const [venda] = await Venda.create([{
            sorteio_id: sorteioAlvo,
            nome_jogador: nome.trim(),
            telefone: telefone || '',
            quantidade_cartelas: quantidade,
            valor_total: total,
            tipo_venda: 'Cambista',
            cartelas_json: JSON.stringify(cartelas),
            cambista_id: cambistaId,
            tipo_sorteio: 'regular'
        }], { session });

        await TransacaoCredito.create([{
            cambista_id: cambistaId,
            admin_usuario: usuario,
            valor_alteracao: -total,
            tipo: 'venda',
            venda_id: venda._id
        }], { session });
        return { novoSaldo: cambista.saldo_creditos, cartelas };
    }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
}

module.exports = { realizarVendaCambista };
