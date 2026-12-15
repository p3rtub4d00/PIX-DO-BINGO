const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { confirmarComissaoPaga } = require('../lib/confirmar-comissao-paga');
const id = '1234567890abcdef12345678';

function fixture(status = 'pendente') {
    let updates = 0, changes = 0;
    const doc = status === null ? null : { _id: id, status_pagamento: status };
    const Comissao = {
        async updateOne(filter, update) {
            updates++;
            assert.deepEqual(filter, { _id: id, status_pagamento: 'pendente' });
            assert.deepEqual(update, { $set: { status_pagamento: 'pago' } });
            if (doc?.status_pagamento !== 'pendente') return { modifiedCount: 0 };
            doc.status_pagamento = 'pago'; changes++; return { modifiedCount: 1 };
        },
        async findById() { return doc; }
    };
    return { Comissao, doc, get updates() { return updates; }, get changes() { return changes; } };
}

test('vinte confirmações simultâneas fazem apenas uma transição para pago', async () => {
    const h = fixture();
    const results = await Promise.all(Array.from({ length: 20 }, () => confirmarComissaoPaga({ Comissao: h.Comissao, id })));
    assert.equal(h.changes, 1); assert.equal(h.doc.status_pagamento, 'pago');
    assert.equal(results.filter(r => !r.jaPaga).length, 1);
    assert.equal(results.filter(r => r.jaPaga).length, 19);
    assert.ok(results.every(r => r.success));
});

test('repetição após confirmação ou resposta perdida informa que já estava paga', async () => {
    const h = fixture();
    await confirmarComissaoPaga({ Comissao: h.Comissao, id });
    const result = await confirmarComissaoPaga({ Comissao: h.Comissao, id });
    assert.equal(result.jaPaga, true); assert.match(result.message, /Nenhuma nova baixa/); assert.equal(h.changes, 1);
});

test('identificadores inválidos não acessam o banco', async () => {
    const h = fixture();
    for (const invalid of [undefined, null, '', '123', {}, [], 'x'.repeat(24)]) {
        await assert.rejects(confirmarComissaoPaga({ Comissao: h.Comissao, id: invalid }), { status: 400 });
    }
    assert.equal(h.updates, 0); assert.equal(h.changes, 0);
});

test('comissão inexistente ou com outro status não é marcada paga', async () => {
    for (const [status, expected] of [[null, 404], ['cancelada', 409]]) {
        const h = fixture(status);
        await assert.rejects(confirmarComissaoPaga({ Comissao: h.Comissao, id }), { status: expected });
        assert.equal(h.changes, 0);
    }
});

test('falha de banco não retorna confirmação de pagamento', async () => {
    const h = fixture(); h.Comissao.updateOne = async () => { throw new Error('banco indisponível'); };
    await assert.rejects(confirmarComissaoPaga({ Comissao: h.Comissao, id }), /banco indisponível/);
    assert.equal(h.doc.status_pagamento, 'pendente');
});

test('rota preserva autenticação e responde corretamente a ID ausente e falha do banco', async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const start = source.indexOf("app.post('/admin/api/comissao/pagar'");
    const end = source.indexOf('// --- ROTAS CAMBISTA', start);
    let handler; const auth = () => {}, h = fixture();
    const scope = { app: { post(route, check, fn) { assert.equal(check, auth); handler = fn; } },
        checkAdmin: auth, confirmarComissaoPaga, Comissao: h.Comissao, console: { error() {} } };
    vm.runInNewContext(source.slice(start, end), scope);
    const response = () => ({ code: 200, status(code) { this.code = code; return this; }, json(data) { this.data = data; } });
    const invalid = response(); await handler({}, invalid); assert.equal(invalid.code, 400);
    h.Comissao.updateOne = async () => { throw new Error('detalhe interno'); };
    const failed = response(); await handler({ body: { id } }, failed);
    assert.equal(failed.code, 503); assert.equal(failed.data.success, false);
    assert.ok(!failed.data.message.includes('detalhe interno'));
});

test('painel ignora clique repetido durante envio e informa comissão já paga', async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public/admin/comissoes.js'), 'utf8');
    const start = source.indexOf('    async function marcarComoPago(');
    const end = source.indexOf('    // Delegação de evento', start);
    let resolve, requests = 0, reloads = 0; const alerts = [];
    const waiting = new Promise(done => { resolve = done; });
    const classList = { add() {}, remove() {} };
    const status = { classList };
    const button = { disabled: false, classList, closest: () => ({ querySelector: () => status }) };
    const scope = { alert: message => alerts.push(message), console: { error() {} },
        async carregarComissoes() { reloads++; }, fetch: async () => { requests++; await waiting;
            return { ok: true, json: async () => ({ success: true, jaPaga: true, message: 'Já estava paga.' }) }; } };
    vm.runInNewContext(source.slice(start, end), scope);
    const first = scope.marcarComoPago(id, button);
    await scope.marcarComoPago(id, button); assert.equal(requests, 1);
    resolve(); await first;
    assert.equal(reloads, 1); assert.equal(button.disabled, true); assert.equal(button.textContent, 'Pago');
    assert.deepEqual(alerts, ['Já estava paga.']);
});
