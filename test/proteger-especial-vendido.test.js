const { test } = require('node:test');
const assert = require('node:assert/strict');
const { protegerEspecialVendido, comProtecaoEspecial } = require('../lib/proteger-especial-vendido');
const original = '2099-12-20T20:00', nova = '2099-12-21T20:00';

function fixture({ pendente = false, vendido = false } = {}) {
    const consultas = [];
    return { consultas, dataAtual: original, dados: { sorteio_especial_datahora: nova },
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
