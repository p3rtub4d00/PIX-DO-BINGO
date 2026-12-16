const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
function section(start, end) {
    const a = source.indexOf(start), b = source.indexOf(end, a);
    assert.ok(a >= 0 && b > a);
    return source.slice(a, b);
}
const loadSales = section('        vendasDoSorteio.forEach(venda => {', '        console.log(`${vendasDoSorteio.length}');
const registration = section("    socket.on('registerPlayer',", "    socket.on('getAdminStatus'");
const disconnection = section("    socket.on('disconnect',", '// Recupera primeiro').replace(/\}\);\s*$/, '');
const sale = (id, phone = '69999999999') => ({ acesso_hash: require('../lib/acesso-cartelas').hashAcesso('a'.repeat(64)), _id: id, telefone: phone, nome_jogador: 'Comprador',
    sorteio_id: 500, tipo_sorteio: 'regular',
    cartelas_json: JSON.stringify([{ c_id: 'card-' + id, s_id: 500, data: [[1]] }]) });
const idA = 'aaaaaaaaaaaaaaaaaaaaaaaa', idB = 'bbbbbbbbbbbbbbbbbbbbbbbb';
function context(sales = [], players = {}) {
    const handlers = {};
    const ctx = {
        podeAcessarVenda: require('../lib/acesso-cartelas').podeAcessarVenda,
        jogadores: players, vendasDoSorteio: sales, numeroDoSorteio: 500,
        sorteioEspecialEmAndamento: false, SORTEIO_ESPECIAL_DATAHORA: '',
        Venda: { findById: async id => sales.find(v => v._id === id) },
        mongoose: { isValidObjectId: id => /^[a-f0-9]{24}$/.test(id) },
        lerCartelasDaVenda: v => JSON.parse(v.cartelas_json),
        socket: { id: 'socket-a', connected: true, data: { acessoToken: 'a'.repeat(64) }, on: (event, handler) => { handlers[event] = handler; }, emit() {} },
        io: { emit() {} }, console: { error() {} }, getContagemJogadores: () => ({})
    };
    vm.runInNewContext(registration, ctx);
    vm.runInNewContext(disconnection, ctx);
    return { ctx, handlers };
}
test('inclui todas as compras com o mesmo telefone sem jogador conectado', () => {
    const { ctx } = context([sale(idA), sale(idB)]);
    vm.runInNewContext(loadSales, ctx);
    assert.equal(Object.keys(ctx.jogadores).length, 2);
    assert.deepEqual(Object.values(ctx.jogadores).map(p => p.vendaId).sort(), [idA, idB]);
});
test('compra conectada não exclui outra compra do mesmo telefone', async () => {
    const h = context([sale(idA), sale(idB)]);
    await h.handlers.registerPlayer({ vendaId: idA });
    vm.runInNewContext(loadSales, h.ctx);
    assert.equal(Object.keys(h.ctx.jogadores).length, 2);
    assert.equal(h.ctx.jogadores['socket-a'].vendaId, idA);
    assert.equal(h.ctx.jogadores['db_' + idB].vendaId, idB);
});
test('reconexão substitui somente a mesma venda sem duplicar cartelas', async () => {
    const h = context([sale(idA), sale(idB)]);
    vm.runInNewContext(loadSales, h.ctx);
    await h.handlers.registerPlayer({ vendaId: idA });
    h.ctx.socket.id = 'socket-b';
    await h.handlers.registerPlayer({ vendaId: idA });
    assert.equal(Object.keys(h.ctx.jogadores).length, 2);
    assert.equal(h.ctx.jogadores['socket-a'], undefined);
    assert.equal(h.ctx.jogadores['socket-b'].vendaId, idA);
    assert.equal(h.ctx.jogadores['db_' + idB].vendaId, idB);
});
test('abrir outra compra na mesma conexão preserva a compra anterior', async () => {
    const h = context([sale(idA), sale(idB)]);
    await h.handlers.registerPlayer({ vendaId: idA });
    await h.handlers.registerPlayer({ vendaId: idB });
    assert.equal(h.ctx.jogadores['db_' + idA].vendaId, idA);
    assert.equal(h.ctx.jogadores['socket-a'].vendaId, idB);
    assert.equal(Object.keys(h.ctx.jogadores).length, 2);
});
test('desconectar mantém a compra e reconectar não duplica a participação', async () => {
    const h = context([sale(idA)]);
    await h.handlers.registerPlayer({ vendaId: idA });
    h.handlers.disconnect();
    assert.equal(h.ctx.jogadores['db_' + idA].isManual, true);
    await h.handlers.registerPlayer({ vendaId: idA });
    assert.equal(Object.keys(h.ctx.jogadores).length, 1);
});
test('telefones vazios não agrupam compras e venda real exclui participantes simulados', async () => {
    const bot = { isBot: true, nome: 'Bot existente', cartelas: [] };
    const h = context([sale(idA, ''), sale(idB, '')], { bot_test: bot });
    vm.runInNewContext(loadSales, h.ctx);
    await h.handlers.registerPlayer({ vendaId: idA });
    assert.equal(Object.keys(h.ctx.jogadores).length, 2);
    assert.equal(h.ctx.jogadores.bot_test, undefined);
});

