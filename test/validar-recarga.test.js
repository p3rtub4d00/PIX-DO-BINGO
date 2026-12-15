const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { realizarRecarga } = require('../lib/realizar-recarga');
const id = '1234567890abcdef12345678';

function fixture({ missing = false, fail = false } = {}) {
    let handler, updates = [], transactions = [];
    const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const start = source.indexOf("app.post('/admin/api/cambistas/adicionar-creditos'");
    const end = source.indexOf("app.get('/admin/api/comissoes'", start);
    const auth = () => {};
    const scope = { app: { post(route, check, fn) { assert.equal(check, auth); handler = fn; } },
        checkAdmin: auth, realizarRecarga, mongoose: { connection: { transaction: fn => fn({}) } }, console: { error() {} },
        Cambista: { async findByIdAndUpdate(cambistaId, operation) {
            if (fail) throw new Error('banco indisponível');
            updates.push({ cambistaId, operation });
            return missing ? null : { saldo_creditos: 10 + operation.$inc.saldo_creditos };
        } }, TransacaoCredito: { async findOne() { return null; }, async create(data) { transactions.push(...data); } } };
    vm.runInNewContext(source.slice(start, end), scope);
    return { updates, transactions, async request(body) {
        const res = { code: 200, status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
        await handler({ body, headers: { 'idempotency-key': 'pedido-recarga-teste-123456' }, session: { usuario: 'admin-teste' } }, res); return res;
    } };
}

test('valor inválido é recusado antes de alterar saldo ou histórico', async () => {
    for (const valor of [undefined, null, '', ' ', 0, -1, '-0.01', 'abc', '10abc', '1,50',
        0.001, '1.234', true, [], {}, NaN, Infinity, 1e20]) {
        const h = fixture(), res = await h.request({ cambistaId: id, valor });
        assert.equal(res.code, 400); assert.equal(res.data.success, false);
        assert.equal(h.updates.length, 0); assert.equal(h.transactions.length, 0);
    }
});

test('ID inválido e body ausente não acessam banco', async () => {
    for (const body of [null, undefined, [], {}, { cambistaId: {}, valor: 10 },
        { cambistaId: 'invalido', valor: 10 }]) {
        const h = fixture(); assert.equal((await h.request(body)).code, 400);
        assert.equal(h.updates.length, 0); assert.equal(h.transactions.length, 0);
    }
});

test('recarga válida mantém valor em centavos e registra o administrador autenticado', async () => {
    for (const valor of [0.01, 0.50, 10, '25.90', ' 100.00 ']) {
        const h = fixture(), res = await h.request({ cambistaId: id, valor, admin_usuario: 'adulterado' });
        assert.equal(res.code, 200); assert.equal(res.data.success, true);
        assert.equal(h.updates.length, 1); assert.equal(h.transactions.length, 1);
        assert.equal(h.updates[0].operation.$inc.saldo_creditos, Number(valor));
        assert.equal(h.transactions[0].valor_alteracao, Number(valor));
        assert.equal(h.transactions[0].admin_usuario, 'admin-teste');
        assert.equal(res.data.novoSaldo, 10 + Number(valor));
    }
});

test('cambista inexistente retorna 404 sem registrar histórico', async () => {
    const h = fixture({ missing: true }), res = await h.request({ cambistaId: id, valor: 10 });
    assert.equal(res.code, 404); assert.equal(h.transactions.length, 0);
});

test('falha no banco não é anunciada como recarga concluída', async () => {
    const h = fixture({ fail: true }), res = await h.request({ cambistaId: id, valor: 10 });
    assert.equal(res.code, 503); assert.equal(res.data.success, false);
    assert.match(res.data.message, /Confira o saldo/); assert.equal(h.transactions.length, 0);
});
