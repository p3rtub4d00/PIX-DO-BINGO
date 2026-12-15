const { test } = require('node:test');
const assert = require('node:assert/strict');
const { realizarRecarga } = require('../lib/realizar-recarga');
const id = '1234567890abcdef12345678';

function fixture({ fail, retry = false, missing = false } = {}) {
    let state = { saldo: 10, history: [] }, calls = 0, transactions = 0, nonce = 0, queue = Promise.resolve();
    const sessions = [];
    const mongoose = { connection: { transaction(callback, options) {
        assert.equal(options.readPreference, 'primary');
        assert.equal(options.readConcern.level, 'snapshot');
        assert.equal(options.writeConcern.w, 'majority');
        transactions++;
        const task = queue.then(async () => {
            if (fail === 'unsupported') throw new Error('transações indisponíveis');
            const attempt = async () => {
                const session = { state: structuredClone(state) }; sessions.push(session);
                const result = await callback(session); return { session, result };
            };
            if (retry) await attempt(); // Primeira tentativa é abortada antes de repetir.
            const { session, result } = await attempt();
            if (fail === 'commit') throw new Error('falha no commit');
            state = session.state;
            if (fail === 'resposta') throw new Error('resposta perdida após commit');
            return result;
        });
        queue = task.catch(() => {}); return task;
    } } };
    const Cambista = { async findByIdAndUpdate(cambistaId, update, options) {
        calls++;
        assert.equal(cambistaId, id); assert.equal(options.new, true);
        assert.ok(sessions.includes(options.session));
        if (fail === 'saldo') throw new Error('falha no saldo');
        if (missing) return null;
        options.session.state.saldo += update.$inc.saldo_creditos;
        return { saldo_creditos: options.session.state.saldo };
    } };
    const TransacaoCredito = { async findOne(query, projection, options = {}) {
        return (options.session?.state || state).history.find(doc => doc._id === query._id) || null;
    }, async create(docs, { session }) {
        assert.ok(sessions.includes(session)); assert.ok(Array.isArray(docs));
        if (fail === 'historico') throw new Error('falha no histórico');
        if (session.state.history.some(item => item._id === docs[0]._id)) throw Object.assign(new Error('duplicado'), { code: 11000 });
        session.state.history.push(...docs);
    } };
    return { get state() { return state; }, get calls() { return calls; }, get transactions() { return transactions; },
        run: (body, pedidoId = 'pedido-recarga-' + String(++nonce).padStart(20, '0'), usuario = 'admin-teste') => realizarRecarga({ mongoose, Cambista, TransacaoCredito,
            body: body || { cambistaId: id, valor: 0.25 }, pedidoId, usuario }) };
}

test('recarga confirma saldo e histórico na mesma sessão', async () => {
    const h = fixture(), result = await h.run();
    assert.equal(result.success, true); assert.equal(result.novoSaldo, 10.25);
    assert.equal(h.state.saldo, 10.25); assert.equal(h.state.history.length, 1);
    assert.equal(h.state.history[0].valor_alteracao, 0.25);
    assert.equal(h.state.history[0].admin_usuario, 'admin-teste');
});

test('falhas no saldo, histórico ou commit revertem toda a recarga', async () => {
    for (const fail of ['saldo', 'historico', 'commit']) {
        const h = fixture({ fail });
        await assert.rejects(h.run(), /falha/);
        assert.equal(h.state.saldo, 10); assert.equal(h.state.history.length, 0);
    }
});

test('reexecução do callback transacional não duplica saldo nem histórico', async () => {
    const h = fixture({ retry: true }); await h.run();
    assert.equal(h.calls, 2); assert.equal(h.state.saldo, 10.25); assert.equal(h.state.history.length, 1);
});

test('recargas simultâneas preservam todos os incrementos e seus históricos', async () => {
    const h = fixture();
    await Promise.all(Array.from({ length: 20 }, () => h.run()));
    assert.equal(h.state.saldo, 15); assert.equal(h.state.history.length, 20);
});

test('cambista inexistente cancela a transação e não cria histórico', async () => {
    const h = fixture({ missing: true });
    await assert.rejects(h.run(), { status: 404 });
    assert.equal(h.state.saldo, 10); assert.equal(h.state.history.length, 0);
});

test('validação inválida não abre transação e banco sem suporte não executa recarga parcial', async () => {
    const invalid = fixture();
    await assert.rejects(invalid.run({ cambistaId: id, valor: -1 }), { status: 400 });
    assert.equal(invalid.transactions, 0); assert.equal(invalid.calls, 0);
    const unsupported = fixture({ fail: 'unsupported' });
    await assert.rejects(unsupported.run(), /transações indisponíveis/);
    assert.equal(unsupported.calls, 0); assert.equal(unsupported.state.history.length, 0);
    assert.equal(unsupported.state.saldo, 10);
});

test('vinte repetições simultâneas do mesmo pedido creditam uma única vez', async () => {
    const h = fixture(), pedido = 'mesmo-pedido-recarga-123456';
    const results = await Promise.all(Array.from({ length: 20 }, () => h.run(undefined, pedido)));
    assert.equal(h.state.saldo, 10.25); assert.equal(h.state.history.length, 1);
    assert.equal(results.filter(r => !r.jaProcessada).length, 1);
    assert.equal(results.filter(r => r.jaProcessada).length, 19);
});

test('pedido repetido após nova recarga retorna confirmação original sem novo incremento', async () => {
    const h = fixture();
    await h.run(undefined, 'pedido-recarga-original-123');
    await h.run(undefined, 'pedido-recarga-seguinte-456');
    const result = await h.run(undefined, 'pedido-recarga-original-123');
    assert.equal(result.jaProcessada, true); assert.equal(result.novoSaldo, 10.25);
    assert.equal(h.state.saldo, 10.5); assert.equal(h.state.history.length, 2);
});

test('mesmo pedido com valor ou cambista diferente é recusado, sem alterar saldo', async () => {
    const h = fixture(), pedido = 'pedido-recarga-conflito-123';
    await h.run(undefined, pedido);
    await assert.rejects(h.run({ cambistaId: id, valor: 5 }, pedido), { status: 409 });
    await assert.rejects(h.run({ cambistaId: 'aaaaaaaaaaaaaaaaaaaaaaaa', valor: 0.25 }, pedido), { status: 409 });
    assert.equal(h.state.saldo, 10.25); assert.equal(h.state.history.length, 1);
});

test('chaves novas ou administrador distinto representam novas recargas', async () => {
    const h = fixture(), pedido = 'pedido-recarga-multiplos-123';
    await h.run(undefined, pedido, 'admin-um'); await h.run(undefined, pedido, 'admin-dois');
    assert.equal(h.state.history.length, 2); assert.equal(h.state.saldo, 10.5);
});

test('resposta perdida após commit recupera a confirmação persistida sem creditar de novo', async () => {
    const h = fixture({ fail: 'resposta' });
    const result = await h.run(undefined, 'pedido-recarga-resposta-123');
    assert.equal(result.jaProcessada, true); assert.equal(h.state.saldo, 10.25);
    assert.equal(h.state.history.length, 1);
});
