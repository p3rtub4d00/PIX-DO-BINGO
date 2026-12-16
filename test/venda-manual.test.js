const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { validarVendaManual } = require('../lib/validar-venda-manual');
const { registrarVendaManual } = require('../lib/venda-manual-idempotente');

function fixture(options = {}) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const start = source.indexOf("app.post('/admin/gerar-cartelas'");
    const end = source.indexOf("\napp.get('/admin/api/vendas'", start);
    let handler, generated = 0, saved = [], emissions = 0;
    const jogadores = {};
    const scope = { app: { post(route, auth, callback) { handler = callback; } }, checkAdmin() {},
        precoRodada:()=>options.PRECO_CARTELA===undefined?'0.10':options.PRECO_CARTELA, mesmaCotacao:require('../lib/meta-linha').mesmaOferta, comProtecaoRegular: fn=>fn(), mesmaOferta: require('../lib/meta-linha').mesmaOferta, ofertaRodada:()=>({linha:100,cheia:500}), validarVendaManual, registrarVendaManual, PRECO_CARTELA: '0.10', sorteioEspecialEmAndamento: false,
        estadoJogo: 'ESPERANDO', numeroDoSorteio: 40,
        codigoManual: require('../lib/acesso-manual').codigoManual,
        gerarCartelaRegular(id) { generated++; return { s_id: id, c_id: generated }; },
        Venda: { async findById(id) { return saved.find(v => v._id === id); },
            async create(data) { saved.push(data); return data; } },
        gerarIdUnico() { return 'teste'; }, jogadores,
        io: { emit() { emissions++; } }, getContagemJogadores() { return 1; }, ...options };
    vm.runInNewContext(source.slice(start, end), scope);
    return { jogadores, saved, get generated() { return generated; }, get emissions() { return emissions; },
        async request(body) {
            const response = { code: 200, status(code) { this.code = code; return this; },
                json(data) { this.data = data; return this; } };
            await handler({ body: body && !Array.isArray(body) ? { ...body, oferta:{linha:100,cheia:500} } : body, session: { usuario: 'teste' }, headers: { 'idempotency-key': 'pedido-manual-teste-123456' } }, response); return response;
        } };
}

test('pedidos inválidos não geram cartelas, não gravam vendas e não alteram jogadores', async () => {
    for (const quantidade of [undefined, null, 0, -1, 101, 1.5, '2', true, [], {}, Infinity, NaN]) {
        const h = fixture();
        const r = await h.request({ quantidade, nome: 'Teste' });
        assert.equal(r.code, 400); assert.equal(h.generated, 0);
        assert.equal(h.saved.length, 0); assert.equal(Object.keys(h.jogadores).length, 0);
        assert.equal(h.emissions, 0);
    }
});

test('nome e telefone inválidos são recusados antes de qualquer geração', async () => {
    for (const body of [null, [], {}, { quantidade: 1, nome: '  ' }, { quantidade: 1, nome: {} },
        { quantidade: 1, nome: 'x'.repeat(121) }, { quantidade: 1, nome: 'Teste', telefone: {} },
        { quantidade: 1, nome: 'Teste', telefone: 'x'.repeat(31) }]) {
        const h = fixture(); assert.equal((await h.request(body)).code, 400);
        assert.equal(h.generated, 0); assert.equal(h.saved.length, 0);
    }
});

test('preço inválido bloqueia a venda e ignora valores enviados pelo cliente', async () => {
    for (const preco of ['abc', '', '0', '-1', '1abc', Infinity, null, {}]) {
        const h = fixture({ PRECO_CARTELA: preco });
        assert.equal((await h.request({ quantidade: 1, nome: 'Teste', valor_total: 0 })).code, 503);
        assert.equal(h.generated, 0); assert.equal(h.saved.length, 0);
    }
});

test('limites válidos, preço em centavos e registro no sorteio correto', async () => {
    for (const quantidade of [1, 3, 100]) {
        const h = fixture();
        const r = await h.request({ quantidade, nome: ' Teste ', telefone: ' 123 ', valor_total: -10 });
        assert.equal(r.code, 200); assert.equal(r.data.length, quantidade);
        assert.equal(h.generated, quantidade); assert.equal(h.saved.length, 1);
        assert.equal(h.saved[0].valor_total, quantidade / 10);
        assert.equal(h.saved[0].quantidade_cartelas, quantidade);
        assert.equal(h.saved[0].nome_jogador, 'Teste'); assert.equal(h.saved[0].telefone, '123');
        assert.equal(h.saved[0].sorteio_id, 40); assert.equal(h.emissions, 1);
        assert.equal(Object.keys(h.jogadores).length, 1);
    }
    const h = fixture({ estadoJogo: 'SORTEANDO' });
    await h.request({ quantidade: 1, nome: 'Teste' }); assert.equal(h.saved[0].sorteio_id, 41);
});

test('painel entrega código por venda sem gravá-lo nas cartelas do sorteio', async () => {
    const h = fixture();
    const body = { nome:'Teste', telefone:'(11) 91234-5678', quantidade:2 };
    const primeira = await h.request(body);
    const segunda = await h.request(body);
    const codigo = primeira.data[0].codigoManual;
    assert.match(codigo, /^[A-F0-9]{4}(-[A-F0-9]{4}){3}$/);
    assert.equal(primeira.data[1].codigoManual, codigo);
    assert.equal(segunda.data[0].codigoManual, codigo);
    assert.equal(h.saved.length, 1);
    assert.equal(h.saved[0].cartelas_json.includes(codigo), false);
    assert.equal(Object.values(h.jogadores)[0].cartelas[0].codigoManual, undefined);
});

test('sorteio especial continua bloqueando geração manual', async () => {
    const h = fixture({ sorteioEspecialEmAndamento: true });
    assert.equal((await h.request({ quantidade: 1, nome: 'Teste' })).code, 400);
    assert.equal(h.generated, 0); assert.equal(h.saved.length, 0);
});

test('repetição da requisição não duplica jogadores nem emite nova contagem', async () => {
    const h = fixture(); const body = { quantidade: 2, nome: 'Teste' };
    const first = await h.request(body); const again = await h.request(body);
    assert.equal(again.code, 200); assert.equal(JSON.stringify(again.data), JSON.stringify(first.data));
    assert.equal(h.saved.length, 1); assert.equal(h.generated, 2);
    assert.equal(Object.keys(h.jogadores).length, 1); assert.equal(h.emissions, 1);
});
