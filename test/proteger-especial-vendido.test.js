const { test } = require('node:test');
const assert = require('node:assert/strict');
const { protegerEspecialVendido, comProtecaoEspecial } = require('../lib/proteger-especial-vendido');
const original = '2099-12-20T20:00', nova = '2099-12-21T20:00';

function fixture({ pendente = false, vendido = false } = {}) {
    const consultas = [];
    return { consultas, dataAtual: original, dados: { sorteio_especial_datahora: nova },
        Config: { async findOne() { return { valor: '1000.00' }; } },
        PagamentoPendente: { async exists(query) { consultas.push(['pix', query]); return pendente; } },
        Venda: { async exists(query) { consultas.push(['venda', query]); return vendido; } } };
}

test('cartelas vendidas impedem trocar ou apagar o identificador original, inclusive desativando', async () => {
    for (const data of [nova, '']) {
        const h = fixture({ vendido: true });
        await assert.rejects(protegerEspecialVendido({ ...h, dados: { sorteio_especial_datahora: data, sorteio_especial_ativo: 'false' } }), { status: 400 });
        assert.deepEqual(h.consultas[1], ['venda', { tipo_sorteio: 'especial_agendado', sorteio_id_especial: original }]);
    }
});

test('Pix pendente também protege a data para pagamento posterior', async () => {
    const h = fixture({ pendente: true });
    await assert.rejects(protegerEspecialVendido(h), { status: 400 });
    assert.deepEqual(h.consultas, [['pix', { sorteio_id_especial: original }]]);
});

test('sem vendas nem cobranças a troca é permitida; nova configuração também', async () => {
    const h = fixture(); await protegerEspecialVendido(h); assert.equal(h.consultas.length, 2);
    const novo = fixture(); await protegerEspecialVendido({ ...novo, dataAtual: '' });
    assert.equal(novo.consultas.length, 0);
});

test('manter a data permite editar outros campos sem consultas extras', async () => {
    for (const dados of [{ premio_linha: 100 }, { sorteio_especial_datahora: original, sorteio_especial_ativo: 'false' }]) {
        const h = fixture({ pendente: true, vendido: true });
        await protegerEspecialVendido({ ...h, dados }); assert.equal(h.consultas.length, 0);
    }
});

test('confirmação de Pix entre consultas é detectada pela venda gravada', async () => {
    let confirmado = false;
    const h = fixture();
    h.PagamentoPendente.exists = async () => { confirmado = true; return false; };
    h.Venda.exists = async () => confirmado;
    await assert.rejects(protegerEspecialVendido(h), { status: 400 });
});

test('falha de consulta impede a alteração em vez de presumir ausência de compras', async () => {
    const h = fixture(); h.PagamentoPendente.exists = async () => { throw new Error('banco indisponível'); };
    await assert.rejects(protegerEspecialVendido(h), /banco indisponível/);
});

test('troca da data aguarda cobrança em emissão e então bloqueia a alteração', async () => {
    let liberar, iniciou;
    const espera = new Promise(resolve => { liberar = resolve; });
    const inicio = new Promise(resolve => { iniciou = resolve; });
    let pendente = false, verificou = false;
    const pix = comProtecaoEspecial(async () => { iniciou(); await espera; pendente = true; });
    await inicio;
    const h = fixture(); h.PagamentoPendente.exists = async () => { verificou = true; return pendente; };
    const alteracao = comProtecaoEspecial(() => protegerEspecialVendido(h));
    assert.equal(verificou, false);
    liberar(); await pix;
    await assert.rejects(alteracao, { status: 400 }); assert.equal(verificou, true);
    // Uma falha não paralisa as operações seguintes.
    assert.equal(await comProtecaoEspecial(async () => 'ok'), 'ok');
});

test('vendas ou Pix vinculados impedem tanto aumentar quanto reduzir o prêmio', async () => {
    for (const estado of [{ vendido: true }, { pendente: true }]) {
        for (const valor of ['500.00', '2000.00', '0.00']) {
            const h = fixture(estado);
            await assert.rejects(protegerEspecialVendido({ ...h, dados: { sorteio_especial_valor: valor } }),
                error => error.status === 400 && /Mantenha o valor anunciado/.test(error.message));
        }
    }
});

test('mesmo prêmio com outra formatação não bloqueia configurações', async () => {
    for (const valor of [1000, '1000', '1000.00']) {
        const h = fixture({ vendido: true });
        await protegerEspecialVendido({ ...h, dados: { sorteio_especial_valor: valor } });
        assert.equal(h.consultas.length, 0);
    }
});

test('sorteio sem compras permite alterar prêmio e não modifica dados de entrada', async () => {
    const h = fixture(), dados = { sorteio_especial_valor: '2500.50' };
    await protegerEspecialVendido({ ...h, dados });
    assert.equal(h.consultas.length, 2); assert.deepEqual(dados, { sorteio_especial_valor: '2500.50' });
});

test('falha ao ler prêmio atual impede a gravação', async () => {
    const h = fixture(); h.Config.findOne = async () => { throw new Error('falha ao consultar prêmio'); };
    await assert.rejects(protegerEspecialVendido({ ...h, dados: { sorteio_especial_valor: 2000 } }), /falha ao consultar prêmio/);
    assert.equal(h.consultas.length, 0);
});

test('alteração do prêmio aguarda Pix em emissão e preserva o valor anunciado', async () => {
    let liberar, iniciou, pendente = false;
    const espera = new Promise(resolve => { liberar = resolve; });
    const inicio = new Promise(resolve => { iniciou = resolve; });
    const pix = comProtecaoEspecial(async () => { iniciou(); await espera; pendente = true; });
    await inicio;
    const h = fixture(); h.PagamentoPendente.exists = async () => pendente;
    const alteracao = comProtecaoEspecial(() => protegerEspecialVendido({ ...h, dados: { sorteio_especial_valor: '2000.00' } }));
    liberar(); await pix;
    await assert.rejects(alteracao, { status: 400 });
});
