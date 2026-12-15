const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { lerPagina, paginacaoAdmin } = require('../lib/paginacao-admin');
const { filtroBuscaVendas } = require('../lib/busca-vendas');
const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('valida páginas e trata lista vazia ou página além do último registro', () => {
    assert.equal(lerPagina(), 1); assert.equal(lerPagina({ pagina: '2' }), 2);
    for (const pagina of ['0', '-1', '1.5', 'abc', [], {}, '1e3', '9999999999']) {
        assert.throws(() => lerPagina({ pagina }), { status: 400 });
    }
    assert.equal(paginacaoAdmin(99, 121).pagina, 3);
    assert.equal(paginacaoAdmin(1, 0).totalPaginas, 1);
    assert.equal(paginacaoAdmin(1, 0).temProxima, false);
});

function fixture({ count = 121, fail = false } = {}) {
    const docs = Array.from({ length: count }, (_, i) => ({ _id: String(i).padStart(24, '0'),
        timestamp: new Date('2026-12-15T12:00:00Z'), valor_total: 2, quantidade_cartelas: 1,
        nome_jogador: 'Teste', tipo_venda: 'Manual', cartelas_json: 'dado pesado',
        sorteio_id: 1, status_pagamento: i % 2 ? 'pago' : 'pendente', valor_comissao: 0.5,
        valor_venda: 2, cambista_id: { usuario: 'Cambista' }, venda_id: { nome_jogador: 'Teste' } }));
    const calls = [], auth = () => {}, routes = {};
    function model(type) {
        return { async aggregate(pipeline) {
            if (fail) throw new Error('banco indisponível');
            calls.push({ type, aggregate: pipeline });
            return count ? [{ totalRegistros: count, total: count * 2, qtd: count,
                totalPendente: docs.filter(d => d.status_pagamento === 'pendente').length * 0.5 }] : [];
        }, find() {
            const call = { type }; calls.push(call);
            const query = {
                populate() { return this; }, sort(order) { call.order = order; return this; },
                skip(n) { call.skip = n; return this; }, limit(n) { call.limit = n; return this; },
                select(fields) { call.select = fields; return this; },
                then(resolve, reject) {
                    try {
                        assert.equal(call.limit, 50); assert.ok(call.skip >= 0);
                        const result = [...docs].sort((a, b) => b._id.localeCompare(a._id))
                            .slice(call.skip, call.skip + call.limit).map(doc => ({ ...doc,
                                toObject() { const { cartelas_json, ...light } = doc; return light; } }));
                        return Promise.resolve(result).then(resolve, reject);
                    } catch (error) { return Promise.reject(error).then(resolve, reject); }
                }
            }; return query;
        } };
    }
    const scope = { app: { get(url, check, handler) { assert.equal(check, auth); routes[url] = handler; }, post() {} },
        checkAdmin: auth, lerPagina, paginacaoAdmin, filtroBuscaVendas, Venda: model('vendas'), Comissao: model('comissoes'),
        formatarDataBR: date => date.toISOString() };
    for (const [start, end] of [["app.get('/admin/api/vendas'", "app.post('/admin/api/vendas/limpar'"],
        ["app.get('/admin/api/comissoes'", "app.post('/admin/api/comissao/pagar'"]]) {
        const a = source.indexOf(start); vm.runInNewContext(source.slice(a, source.indexOf(end, a)), scope);
    }
    return { calls, async request(type, pagina = '1') {
        const res = { code: 200, status(n) { this.code = n; return this; }, json(data) { this.data = data; } };
        await routes['/admin/api/' + type]({ query: { pagina } }, res); return res;
    } };
}

test('vendas retornam 50 registros por página, totais globais e desempate estável por ID', async () => {
    const h = fixture(); const ids = [];
    for (const [pagina, length] of [['1', 50], ['2', 50], ['3', 21]]) {
        const r = await h.request('vendas', pagina);
        assert.equal(r.code, 200); assert.equal(r.data.vendas.length, length);
        assert.equal(r.data.totais.faturamento_total, 242); assert.equal(r.data.totais.cartelas_total, 121);
        ids.push(...r.data.vendas.map(v => v._id));
        assert.ok(r.data.vendas.every(v => v.cartelas_json === undefined));
    }
    assert.equal(new Set(ids).size, 121);
    const queries = h.calls.filter(c => c.select);
    assert.deepEqual(queries.map(c => c.skip), [0, 50, 100]);
    assert.equal(queries[0].order.timestamp, -1); assert.equal(queries[0].order._id, -1);
    assert.ok(!queries[0].select.includes('cartelas_json'));
});

test('comissões mantêm total pendente de todas as páginas e preservam dados dos cambistas', async () => {
    const h = fixture();
    const first = await h.request('comissoes', '1'), last = await h.request('comissoes', '99');
    assert.equal(first.data.comissoes.length, 50); assert.equal(last.data.comissoes.length, 21);
    assert.equal(first.data.totalPendente, 30.5); assert.equal(last.data.totalPendente, 30.5);
    assert.equal(last.data.paginacao.pagina, 3); assert.equal(last.data.paginacao.temProxima, false);
    assert.equal(last.data.comissoes[0].cambista_usuario, 'Cambista');
});

test('listas vazias, páginas inválidas e falhas do banco têm respostas controladas', async () => {
    for (const type of ['vendas', 'comissoes']) {
        const empty = await fixture({ count: 0 }).request(type, '99');
        assert.equal(empty.code, 200); assert.equal(empty.data[type].length, 0); assert.equal(empty.data.paginacao.pagina, 1);
        const invalid = fixture(); assert.equal((await invalid.request(type, '0')).code, 400); assert.equal(invalid.calls.length, 0);
        assert.equal((await fixture({ fail: true }).request(type)).code, 503);
    }
});

test('controles de paginação navegam, respeitam limites e bloqueiam cliques enquanto carrega', async () => {
    const elements = {};
    for (const name of ['anterior', 'proxima', 'pagina']) elements['teste-' + name] = {
        disabled: true, addEventListener(event, fn) { this[event] = fn; } };
    const scope = { window: {}, document: { getElementById: id => elements[id] } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public/admin/paginacao.js'), 'utf8'), scope);
    let calls = 0, release;
    const pager = scope.window.criarPaginacaoAdmin('teste', async () => {
        calls++; pager.setCarregando(true);
        await new Promise(resolve => { release = resolve; });
        pager.atualizar(paginacaoAdmin(pager.pagina, 121)); pager.setCarregando(false);
    });
    pager.atualizar(paginacaoAdmin(1, 121));
    assert.equal(elements['teste-anterior'].disabled, true); assert.equal(elements['teste-proxima'].disabled, false);
    const moving = elements['teste-proxima'].click();
    await elements['teste-proxima'].click(); assert.equal(calls, 1); assert.equal(pager.pagina, 2);
    release(); await moving; assert.match(elements['teste-pagina'].textContent, /Página 2 de 3/);
    pager.resetar(); assert.equal(pager.pagina, 1);
    pager.atualizar(paginacaoAdmin(3, 121)); assert.equal(elements['teste-proxima'].disabled, true);
});

test('painel de comissões conserva a página após confirmar pagamento e atualiza total global', async () => {
    const elements = {}, requests = [];
    const make = () => ({ textContent: '', innerHTML: '', disabled: false, children: [],
        classList: { add() {}, remove() {} }, appendChild(el) { this.children.push(el); },
        addEventListener(event, handler) { this[event] = handler; } });
    for (const id of ['tabela-comissoes-corpo', 'total-comissoes-pendentes', 'comissoes-anterior', 'comissoes-proxima', 'comissoes-pagina']) elements[id] = make();
    let pago = false;
    const scope = { window: {}, document: { getElementById: id => elements[id], createElement: make,
        addEventListener(event, handler) { handler(); } }, console: { log() {}, error() {} }, confirm: () => true, alert() {},
        fetch: async (url, options) => {
            requests.push(url);
            if (options.method === 'POST') { pago = true; return { ok: true, json: async () => ({ success: true }) }; }
            const page = Number(new URL('http://teste' + url).searchParams.get('pagina'));
            return { ok: true, json: async () => ({ success: true, totalPendente: pago ? 30 : 30.5,
                comissoes: [{ id: '1234567890abcdef12345678', nome_jogador: 'Teste', cambista_usuario: 'Cambista',
                    status_pagamento: pago ? 'pago' : 'pendente', valor_venda: 2, valor_comissao: 0.5 }], paginacao: paginacaoAdmin(page, 121) }) };
        } };
    for (const file of ['paginacao.js', 'comissoes.js']) {
        vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public/admin', file), 'utf8'), scope);
    }
    await new Promise(resolve => setImmediate(resolve));
    await elements['comissoes-proxima'].click(); assert.ok(requests.at(-1).endsWith('pagina=2'));
    const status = make(), button = { ...make(), dataset: { id: '1234567890abcdef12345678' },
        classList: { contains: value => value === 'btn-pagar', add() {}, remove() {} },
        closest: () => ({ querySelector: () => status }) };
    elements['tabela-comissoes-corpo'].click({ target: button });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(pago, true); assert.ok(requests.at(-1).endsWith('pagina=2'));
    assert.match(elements['comissoes-pagina'].textContent, /Página 2 de 3/);
    assert.equal(elements['total-comissoes-pendentes'].textContent, (30).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
});
