const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
const start = source.indexOf("    socket.on('registerPlayer',");
const end = source.indexOf("    socket.on('getAdminStatus'", start);
assert.ok(start >= 0 && end > start);
const saleId = '123456789012345678901234';
const card = { c_id: 'original', s_id: 500, data: [[1, 2]] };
function setup({ sale, special = false, lookupError = false, connected = true } = {}) {
    let handler;
    const events = [];
    const context = {
        podeAcessarVenda: require('../lib/acesso-cartelas').podeAcessarVenda,
        socket: { id: 'socket-test', connected, data: { acessoToken: 'a'.repeat(64) }, on: (name, fn) => { handler = fn; },
            emit: (...args) => events.push(args) },
        io: { emit: (...args) => events.push(args) },
        mongoose: { isValidObjectId: id => /^[a-f0-9]{24}$/.test(id) },
        Venda: { findById: async () => { if (lookupError) throw Error('database unavailable'); return sale; } },
        sorteioEspecialEmAndamento: special, SORTEIO_ESPECIAL_DATAHORA: '2026-12-20T20:00',
        numeroDoSorteio: 500, jogadores: {},
        lerCartelasDaVenda: v => JSON.parse(v.cartelas_json || '[]'),
        getContagemJogadores: () => ({}), console: { error() {} }
    };
    vm.runInNewContext(source.slice(start, end), context);
    return { context, events, register: p => handler(p) };
}
const validSale = () => ({ acesso_hash: require('../lib/acesso-cartelas').hashAcesso('a'.repeat(64)), nome_jogador: 'Comprador', telefone: '69999999999',
    tipo_sorteio: 'regular', sorteio_id: 500, cartelas_json: JSON.stringify([card]) });
test('ignora nome, telefone e cartelas adulterados e usa a venda do banco', async () => {
    const h = setup({ sale: validSale() });
    await h.register({ vendaId: saleId, nome: 'Invasor', telefone: 'falso', cartelas: [{ s_id: 500, c_id: 'falsa' }] });
    const player = h.context.jogadores['socket-test'];
    assert.equal(player.nome, 'Comprador');
    assert.equal(player.telefone, '69999999999');
    assert.equal(player.cartelas[0].c_id, 'original');
});
test('cliente antigo usa venda carregada pelo servidor na conexão', async () => {
    const h = setup({ sale: validSale() });
    h.context.socket.data.vendaId = saleId;
    await h.register({ cartelas: [{ c_id: 'falsa' }] });
    assert.equal(h.context.jogadores['socket-test'].cartelas[0].c_id, 'original');
});
test('rejeita cartelas avulsas, payload nulo e IDs inválidos', async () => {
    for (const payload of [null, {}, { cartelas: [card] }, { vendaId: {} }, { vendaId: 'invalid' }]) {
        const h = setup({ sale: validSale() });
        await h.register(payload);
        assert.equal(Object.keys(h.context.jogadores).length, 0);
        assert.equal(h.events[0][0], 'cartelasNaoEncontradas');
    }
});
test('não registra pagamento pendente sem venda nem falha de banco', async () => {
    for (const options of [{}, { lookupError: true }]) {
        const h = setup(options);
        await h.register({ vendaId: saleId });
        assert.equal(Object.keys(h.context.jogadores).length, 0);
        assert.equal(h.events[0][0], 'cartelasNaoEncontradas');
    }
});
test('rejeita rodada antiga, tipo incorreto, cartelas vazias ou de outra rodada', async () => {
    for (const patch of [{ sorteio_id: 499 }, { tipo_sorteio: 'especial_agendado' },
        { cartelas_json: '[]' }, { cartelas_json: JSON.stringify([{ ...card, s_id: 499 }]) }]) {
        const h = setup({ sale: { ...validSale(), ...patch } });
        await h.register({ vendaId: saleId });
        assert.equal(Object.keys(h.context.jogadores).length, 0);
        assert.equal(h.events[0][0], 'cartelaAntiga');
    }
});
test('aceita a venda do especial apenas no especial correspondente', async () => {
    const specialId = '2026-12-20T20:00';
    const h = setup({ special: true, sale: { ...validSale(), tipo_sorteio: 'especial_agendado',
        sorteio_id_especial: specialId, cartelas_json: JSON.stringify([{ ...card, s_id: specialId }]) } });
    await h.register({ vendaId: saleId });
    assert.equal(h.context.jogadores['socket-test'].cartelas[0].s_id, specialId);
});
test('não registra socket desconectado nem altera bots existentes', async () => {
    const h = setup({ sale: validSale(), connected: false });
    const bot = { isBot: true, cartelas: [card] };
    h.context.jogadores.bot_test = bot;
    await h.register({ vendaId: saleId });
    assert.equal(h.context.jogadores.bot_test, bot);
    assert.equal(Object.keys(h.context.jogadores).length, 1);
});

