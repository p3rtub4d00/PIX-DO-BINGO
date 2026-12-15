const { test } = require('node:test');
const assert = require('node:assert/strict');
const { filtroBuscaVendas } = require('../lib/busca-vendas');
const matches = (query, doc) => !query.$or || query.$or.some(option => Object.entries(option).every(([key, value]) =>
    value instanceof RegExp ? value.test(String(doc[key] ?? '')) : doc[key] === value));

test('busca nome parcial sem diferenciar maiúsculas e permite limpar a busca', () => {
    assert.equal(matches(filtroBuscaVendas('ana'), { nome_jogador: 'Mariana Silva' }), true);
    assert.deepEqual(filtroBuscaVendas('  '), {}); assert.deepEqual(filtroBuscaVendas(), {});
});

test('telefone é encontrado com ou sem pontuação', () => {
    for (const busca of ['69999991234', '(69) 99999-1234', '99999-1234']) {
        for (const telefone of ['69999991234', '(69) 99999-1234']) assert.ok(matches(filtroBuscaVendas(busca), { telefone }));
    }
});

test('número de sorteio é exato e aceita #; especial pode ser buscado pelo identificador', () => {
    for (const busca of ['7072', '#7072']) {
        assert.ok(matches(filtroBuscaVendas(busca), { sorteio_id: 7072 }));
        assert.equal(matches(filtroBuscaVendas(busca), { sorteio_id: 70721 }), false);
    }
    assert.ok(matches(filtroBuscaVendas('2026-12-20'), { sorteio_id_especial: '2026-12-20T20:00' }));
});

test('caracteres de regex são tratados literalmente e objetos não viram filtros MongoDB', () => {
    for (const busca of ['.*', '(a+)+$', '[abc]', '$where']) {
        assert.ok(matches(filtroBuscaVendas(busca), { nome_jogador: 'Cliente ' + busca }));
        assert.equal(matches(filtroBuscaVendas(busca), { nome_jogador: 'Outro cliente' }), false);
    }
    for (const busca of [{ $ne: '' }, [], true, null, 'a'.repeat(81)]) {
        assert.throws(() => filtroBuscaVendas(busca), { status: 400 });
    }
});

test('painel aplica busca e limpar na primeira página e mantém a busca nas próximas páginas', async () => {
    const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
    const { paginacaoAdmin } = require('../lib/paginacao-admin');
    const elements = {}, requests = [];
    for (const id of ['total-arrecadado', 'total-cartelas', 'tabela-vendas-corpo', 'ocultar-vendas-antigas', 'vendas-periodo-info',
        'vendas-anterior', 'vendas-proxima', 'vendas-pagina', 'form-busca-vendas', 'busca-vendas', 'buscar-vendas', 'limpar-busca-vendas']) {
        elements[id] = { value: '', checked: false, disabled: false, innerHTML: '',
            addEventListener(event, handler) { this[event] = handler; } };
    }
    const scope = { window: {}, console: { log() {}, error() {} }, alert() {},
        document: { getElementById: id => elements[id], addEventListener(event, callback) { callback(); } },
        fetch: async url => {
            const query = new URL('http://teste' + url).searchParams; requests.push(query);
            return { ok: true, json: async () => ({ success: true, vendas: [], totais: { faturamento_total: 10, cartelas_total: 2 },
                paginacao: paginacaoAdmin(Number(query.get('pagina')), 60) }) };
        } };
    for (const file of ['paginacao.js', 'relatorios.js']) vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public/admin', file), 'utf8'), scope);
    await new Promise(resolve => setImmediate(resolve));
    await elements['vendas-proxima'].click(); assert.equal(requests.at(-1).get('pagina'), '2');
    elements['busca-vendas'].value = 'Ana & João';
    await elements['form-busca-vendas'].submit({ preventDefault() {} });
    assert.equal(requests.at(-1).get('busca'), 'Ana & João'); assert.equal(requests.at(-1).get('pagina'), '1');
    await elements['vendas-proxima'].click(); assert.equal(requests.at(-1).get('busca'), 'Ana & João');
    assert.equal(requests.at(-1).get('pagina'), '2');
    elements['ocultar-vendas-antigas'].checked = true; await elements['ocultar-vendas-antigas'].change();
    assert.equal(requests.at(-1).get('pagina'), '1'); assert.equal(requests.at(-1).get('busca'), 'Ana & João');
    await elements['limpar-busca-vendas'].click();
    assert.equal(requests.at(-1).get('busca'), ''); assert.equal(requests.at(-1).get('pagina'), '1');
    assert.equal(elements['busca-vendas'].value, '');
});
