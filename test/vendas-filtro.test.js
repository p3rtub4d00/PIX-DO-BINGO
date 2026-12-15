const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { lerPagina, paginacaoAdmin } = require('../lib/paginacao-admin');
const { filtroBuscaVendas } = require('../lib/busca-vendas');
const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const now = Date.parse('2026-12-15T15:00:00Z');
const day = 86400000;

function fixture() {
    const routes = {}, queries = [], auth = () => {};
    const docs = [
        { timestamp: new Date(now), nome_jogador: 'Ana Silva', telefone: '(69) 99999-1234', valor_total: 10, quantidade_cartelas: 2, sorteio_id: 5, cartelas_json: '[1,2]' },
        { timestamp: new Date(now - 30 * day), valor_total: 5, quantidade_cartelas: 1, sorteio_id: 4, cartelas_json: '[3]' },
        { timestamp: new Date(now - 31 * day), valor_total: 20, quantidade_cartelas: 4,
            tipo_sorteio: 'especial_agendado', sorteio_id_especial: 'especial-antigo', cartelas_json: '[4,5,6,7]' }
    ];
    const original = JSON.stringify(docs);
    const matches = (doc, query) => (!query.timestamp || doc.timestamp >= query.timestamp.$gte) &&
        (!query.$or || query.$or.some(option => Object.entries(option).every(([key, value]) =>
            value instanceof RegExp ? value.test(String(doc[key] ?? '')) : value === doc[key])));
    const record = (url, middleware, handler) => { assert.equal(middleware, auth); routes[url] = handler; };
    const scope = { app: { get: record, post: record }, checkAdmin: auth, lerPagina, paginacaoAdmin, filtroBuscaVendas,
        Date: class extends Date { static now() { return now; } }, formatarDataBR: date => date.toISOString(),
        Venda: { async aggregate(pipeline) {
            const query = pipeline[0].$match;
            const selected = docs.filter(doc => matches(doc, query));
            return [{ totalRegistros: selected.length, total: selected.reduce((sum, d) => sum + d.valor_total, 0),
                qtd: selected.reduce((sum, d) => sum + d.quantidade_cartelas, 0) }];
        }, find(query) { queries.push(query); return { sort() { return this; }, skip() { return this; }, limit() { return this; }, select() {
            return docs.filter(doc => matches(doc, query))
                .map(doc => ({ ...doc, toObject() { return { ...doc }; } }));
        } }; }, deleteMany() { throw new Error('Exclusão não permitida'); } } };
    const start = source.indexOf("app.get('/admin/api/vendas'");
    const end = source.indexOf("\napp.get('/admin/api/vencedores'", start);
    vm.runInNewContext(source.slice(start, end), scope);
    return { docs, original, queries, async request(url, query = {}) {
        const res = { code: 200, status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
        await routes[url]({ query }, res); return res;
    } };
}

test('últimos 30 dias filtra por data, inclui limite e calcula os totais do período', async () => {
    const h = fixture(), res = await h.request('/admin/api/vendas', { periodo: '30dias' });
    assert.equal(res.code, 200); assert.equal(res.data.vendas.length, 2);
    assert.equal(res.data.totais.faturamento_total, 15); assert.equal(res.data.totais.cartelas_total, 3);
    assert.equal(h.queries[0].timestamp.$gte.getTime(), now - 30 * day);
    assert.equal(JSON.stringify(h.docs), h.original);
});

test('todo histórico restaura vendas antigas, inclusive especiais, sem modificar registros ou cartelas', async () => {
    const h = fixture(); await h.request('/admin/api/vendas', { periodo: '30dias' });
    const res = await h.request('/admin/api/vendas', { periodo: 'todas' });
    assert.equal(res.data.vendas.length, 3); assert.equal(res.data.vendas[2].sorteio_id, 'especial-antigo');
    assert.equal(res.data.totais.faturamento_total, 35); assert.equal(res.data.totais.cartelas_total, 7);
    assert.equal((await h.request('/admin/api/vendas')).data.vendas.length, 3);
    assert.equal(JSON.stringify(h.docs), h.original);
});

test('períodos inválidos são recusados antes da consulta', async () => {
    const h = fixture();
    for (const periodo of ['invalido', {}, ['30dias'], null]) {
        assert.equal((await h.request('/admin/api/vendas', { periodo })).code, periodo === null ? 200 : 400);
    }
    assert.equal(h.queries.length, 1);
});

test('rota antiga de limpar vendas responde 410 e preserva o banco', async () => {
    const h = fixture(), res = await h.request('/admin/api/vendas/limpar');
    assert.equal(res.code, 410); assert.equal(res.data.success, false);
    assert.match(res.data.message, /exclusão.*desativada/);
    assert.equal(h.queries.length, 0); assert.equal(JSON.stringify(h.docs), h.original);
});

test('busca usa o mesmo filtro da lista e dos totais e preserva cartelas', async () => {
    const h = fixture();
    for (const busca of ['ana', '69999991234', '#5']) {
        const res = await h.request('/admin/api/vendas', { periodo: '30dias', busca });
        assert.equal(res.code, 200); assert.equal(res.data.vendas.length, 1);
        assert.equal(res.data.totais.faturamento_total, 10); assert.equal(res.data.totais.cartelas_total, 2);
        assert.equal(res.data.paginacao.totalRegistros, 1);
    }
    const empty = await h.request('/admin/api/vendas', { busca: 'inexistente' });
    assert.equal(empty.data.vendas.length, 0); assert.equal(empty.data.totais.faturamento_total, 0);
    assert.equal(JSON.stringify(h.docs), h.original);
});

test('painel alterna o filtro por consultas GET e permite voltar ao histórico completo', async () => {
    const elements = {};
    for (const id of ['total-arrecadado', 'total-cartelas', 'tabela-vendas-corpo', 'ocultar-vendas-antigas', 'vendas-periodo-info']) {
        elements[id] = { textContent: '', checked: false, disabled: false, innerHTML: '',
            addEventListener(type, handler) { this[type] = handler; }, appendChild() {} };
    }
    const requests = [];
    const scope = { console: { log() {}, error() {} }, window: {}, alert() {},
        document: { getElementById: id => elements[id], addEventListener(type, handler) { handler(); } },
        fetch: async (url, options) => {
            assert.equal(options.method, undefined); requests.push(url);
            return { ok: true, async json() { return { success: true, vendas: [],
                totais: { faturamento_total: url.includes('periodo=30dias') ? 15 : 35, cartelas_total: url.includes('periodo=30dias') ? 3 : 7 },
                paginacao: { pagina: 1, totalPaginas: 1, totalRegistros: 0, temAnterior: false, temProxima: false } }; } };
        } };
    const js = fs.readFileSync(path.join(__dirname, '..', 'public/admin/relatorios.js'), 'utf8');
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public/admin/paginacao.js'), 'utf8'), scope);
    vm.runInNewContext(js, scope);
    await new Promise(resolve => setImmediate(resolve));
    const checkbox = elements['ocultar-vendas-antigas'];
    assert.ok(requests[0].includes('periodo=todas'));
    checkbox.checked = true; await checkbox.change();
    assert.ok(requests[1].includes('periodo=30dias')); assert.equal(elements['total-cartelas'].textContent, 3);
    assert.match(elements['vendas-periodo-info'].textContent, /últimos 30 dias/);
    checkbox.checked = false; await checkbox.change();
    assert.ok(requests[2].includes('periodo=todas')); assert.equal(elements['total-cartelas'].textContent, 7);
    assert.match(elements['vendas-periodo-info'].textContent, /todo o histórico/);
    assert.equal(checkbox.disabled, false);
});
