const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { consultarCartelasManuais } = require('../lib/consultar-cartelas-manuais');
const id = '1234567890abcdef12345678';
const cartela = { c_id: 'ORIGINAL-1', s_id: 7072, data: Array.from({ length: 5 }, (_, i) =>
    Array.from({ length: 5 }, (_, j) => i === 2 && j === 2 ? 'FREE' : i * 5 + j + 1)) };
function fixture(changes = {}) {
    const doc = { _id: id, nome_jogador: 'Teste', tipo_venda: 'Manual', sorteio_id: 7072,
        quantidade_cartelas: 1, cartelas_json: JSON.stringify([cartela]), ...changes };
    let reads = 0;
    const Venda = { findById(value) { assert.equal(value, id); reads++; return { select() { return doc; } }; },
        create() { throw new Error('Não pode criar venda'); }, updateOne() { throw new Error('Não pode alterar venda'); } };
    return { doc, Venda, get reads() { return reads; } };
}

test('consultar repetidamente preserva todos os números, IDs e a venda original', async () => {
    const h = fixture(), before = JSON.stringify(h.doc);
    for (let i = 0; i < 3; i++) {
        const result = await consultarCartelasManuais({ Venda: h.Venda, id });
        assert.equal(result.success, true); assert.equal(result.vendaId, id);
        assert.deepEqual(result.cartelas, [cartela]);
    }
    assert.equal(JSON.stringify(h.doc), before); assert.equal(h.reads, 3);
});

test('ID inválido, venda inexistente e venda não manual são recusados', async () => {
    const h = fixture();
    for (const invalid of [undefined, '', {}, 'invalido']) {
        await assert.rejects(consultarCartelasManuais({ Venda: h.Venda, id: invalid }), { status: 400 });
    }
    assert.equal(h.reads, 0);
    await assert.rejects(consultarCartelasManuais({ Venda: { findById() { return { select() { return null; } }; } }, id }), { status: 404 });
    for (const tipo_venda of ['Online', 'Cambista']) {
        await assert.rejects(consultarCartelasManuais({ Venda: fixture({ tipo_venda }).Venda, id }), { status: 400 });
    }
});

test('cartelas inconsistentes não são recriadas nem liberadas para impressão', async () => {
    for (const changes of [
        { cartelas_json: 'json quebrado' }, { cartelas_json: '[]' }, { quantidade_cartelas: 2 },
        { cartelas_json: JSON.stringify([{ ...cartela, s_id: 7073 }]) },
        { cartelas_json: JSON.stringify([{ ...cartela, data: [[1, 2]] }]) },
        { quantidade_cartelas: 2, cartelas_json: JSON.stringify([cartela, cartela]) }
    ]) {
        const h = fixture(changes), before = JSON.stringify(h.doc);
        await assert.rejects(consultarCartelasManuais({ Venda: h.Venda, id }), { status: 409 });
        assert.equal(JSON.stringify(h.doc), before);
    }
});

test('rota de reimpressão mantém autenticação administrativa e trata falha do banco', async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const start = source.indexOf("app.get('/admin/api/vendas/:id/cartelas'");
    const end = source.indexOf("app.post('/admin/api/vendas/limpar'", start);
    let handler; const auth = () => {};
    const scope = { app: { get(url, check, fn) { assert.equal(check, auth); handler = fn; } }, checkAdmin: auth,
        consultarCartelasManuais, console: { error() {} }, Venda: { findById() { throw new Error('detalhe interno'); } } };
    vm.runInNewContext(source.slice(start, end), scope);
    const response = { status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
    await handler({ params: { id } }, response);
    assert.equal(response.code, 503); assert.equal(response.data.success, false);
    assert.ok(!response.data.message.includes('detalhe interno'));
});

async function tela({ invalid = false, statusCode = 200 } = {}) {
    const nodes = {}, requests = []; let printed = 0, ready;
    const element = tag => ({ tag, children: [], disabled: true, hidden: true, classes: [],
        classList: { add(...values) { this.owner.classes.push(...values); } },
        appendChild(child) { this.children.push(child); }, addEventListener(event, fn) { this[event] = fn; },
        set innerHTML(value) { throw new Error('Dados não devem ser interpretados como HTML'); } });
    const create = tag => { const el = element(tag); el.classList.owner = el; return el; };
    for (const key of ['cartelas-preview-container', 'reimpressao-status', 'reimpressao-info', 'reimprimir-agora', 'reimpressao-login']) nodes[key] = create('div');
    const scope = { URLSearchParams, window: { location: { search: '?venda=' + (invalid ? 'errado' : id) }, print() { printed++; } },
        document: { getElementById: key => nodes[key], createElement: create,
            addEventListener(event, callback) { ready = callback(); } },
        fetch: async (url, options) => {
            requests.push({ url, options });
            return { ok: statusCode === 200, status: statusCode,
                json: async () => statusCode === 200 ? { success: true, vendaId: id,
                    nome: '<img src=x onerror=alert(1)>', cartelas: [cartela] } : { success: false, message: 'Falha ao consultar' } };
        } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public/admin/reimprimir.js'), 'utf8'), scope);
    await ready;
    return { nodes, requests, get printed() { return printed; } };
}

test('tela mostra dados como texto e só imprime por ação do usuário, sem pedidos de escrita', async () => {
    const h = await tela(); assert.equal(h.printed, 0); assert.equal(h.requests.length, 1);
    assert.equal(h.requests[0].options.method, undefined); assert.equal(h.requests[0].options.cache, 'no-store');
    const card = h.nodes['cartelas-preview-container'].children[0];
    assert.equal(card.children[0].children[0].textContent, '<img src=x onerror=alert(1)>');
    assert.equal(card.children[0].children[2].textContent, 'ID: ORIGINAL-1');
    assert.equal(card.children[1].children.length, 25);
    assert.equal(card.children[1].children[12].textContent, 'FREE');
    h.nodes['reimprimir-agora'].click(); assert.equal(h.printed, 1); assert.equal(h.requests.length, 1);
});

test('ID incorreto e falhas de sessão ou servidor mantêm impressão bloqueada', async () => {
    for (const options of [{ invalid: true }, { statusCode: 403 }, { statusCode: 503 }]) {
        const h = await tela(options);
        assert.equal(h.nodes['reimprimir-agora'].disabled, true);
        h.nodes['reimprimir-agora'].click(); assert.equal(h.printed, 0);
        if (options.invalid) assert.equal(h.requests.length, 0);
        if (options.statusCode === 403) assert.equal(h.nodes['reimpressao-login'].hidden, false);
    }
});

test('histórico oferece reimpressão apenas nas vendas manuais', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public/admin/relatorios.js'), 'utf8');
    const start = source.indexOf('    function preencherTabela(');
    const end = source.indexOf('    if (filtroAntigas)', start);
    const tabelaCorpo = { children: [], appendChild(row) { this.children.push(row); } };
    const scope = { tabelaCorpo, formatarBRL: String, document: { createElement(tag) {
        return { tag, children: [], appendChild(child) { this.children.push(child); } };
    } } };
    vm.runInNewContext(source.slice(start, end), scope);
    scope.preencherTabela(['Manual', 'Online', 'Cambista'].map(tipo_venda => ({ _id: id,
        nome_jogador: 'Teste', tipo_venda, sorteio_id: 7072, quantidade_cartelas: 1, valor_total: 0.5 })));
    const link = tabelaCorpo.children[0].children[0].children[0];
    assert.equal(link.textContent, 'Reimprimir'); assert.equal(link.href, '/admin/reimprimir.html?venda=' + id);
    assert.equal(link.target, '_blank'); assert.equal(link.rel, 'noopener');
    assert.equal(tabelaCorpo.children[1].children[0].children.length, 0);
    assert.equal(tabelaCorpo.children[2].children[0].children.length, 0);
});
