const { test } = require('node:test');
const assert = require('node:assert/strict');
const { realizarRecarga } = require('../lib/realizar-recarga');
const id = '1234567890abcdef12345678';

function fixture({ fail, retry = false, missing = false } = {}) {
    let state = { saldo: 10, history: [] }, calls = 0, transactions = 0, queue = Promise.resolve();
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
            state = session.state; return result;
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
    const TransacaoCredito = { async create(docs, { session }) {
        assert.ok(sessions.includes(session)); assert.ok(Array.isArray(docs));
        if (fail === 'historico') throw new Error('falha no histórico');
        session.state.history.push(...docs);
    } };
    return { get state() { return state; }, get calls() { return calls; }, get transactions() { return transactions; },
        run: body => realizarRecarga({ mongoose, Cambista, TransacaoCredito,
            body: body || { cambistaId: id, valor: 0.25 }, usuario: 'admin-teste' }) };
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
