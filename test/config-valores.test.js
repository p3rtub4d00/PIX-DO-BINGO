const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { validarConfigValores } = require('../lib/validar-config-valores');
const { validarConfigEspecial } = require('../lib/validar-config-especial');
const { comProtecaoEspecial, protegerEspecialVendido } = require('../lib/proteger-especial-vendido');
const campos = ['premio_linha', 'premio_cheia', 'preco_cartela', 'sorteio_especial_valor', 'sorteio_especial_preco_cartela'];

test('cada valor monetário recusa negativos, vazio, null, tipos incorretos e mais de duas casas', () => {
    for (const campo of campos) {
        for (const valor of [-1, '-0.01', '', ' ', null, undefined, NaN, Infinity, 'abc', '1real', '1,00', true, [], {}, 0.001, '1.234', 1e20]) {
            assert.throws(() => validarConfigValores({ [campo]: valor }), { status: 400 });
        }
    }
    for (const body of [undefined, null, [], 'texto', {}]) assert.throws(() => validarConfigValores(body), { status: 400 });
});

test('preços exigem pelo menos um centavo e prêmios continuam aceitando zero', () => {
    for (const campo of ['preco_cartela', 'sorteio_especial_preco_cartela']) {
        assert.throws(() => validarConfigValores({ [campo]: 0 }), { status: 400 });
        assert.equal(validarConfigValores({ [campo]: 0.01 })[campo], '0.01');
    }
    for (const campo of ['premio_linha', 'premio_cheia', 'sorteio_especial_valor']) {
        assert.equal(validarConfigValores({ [campo]: 0 })[campo], '0.00');
    }
});

test('normaliza dinheiro e preserva os demais campos, sem modificar o pedido original', () => {
    const body = { premio_linha: 100, premio_cheia: '250.50', preco_cartela: 0.25,
        sorteio_especial_valor: 0, sorteio_especial_preco_cartela: '0.50',
        min_bots: 10, max_bots: 30, proximo_alvo_linha_global: 250, duracao_espera: 20,
        sorteio_especial_ativo: 'false', sorteio_especial_datahora: '',
        mostrar_promocao_dashboard: 'false', mensagem_promocional_dashboard: 'Teste' };
    const original = { ...body }, result = validarConfigValores(body);
    assert.deepEqual(body, original);
    assert.equal(result.premio_linha, '100.00'); assert.equal(result.preco_cartela, '0.25');
    assert.equal(result.duracao_espera, '20');
    for (const chave of Object.keys(body).filter(chave => !campos.includes(chave) && !['duracao_espera','proximo_alvo_linha_global'].includes(chave))) assert.equal(result[chave], body[chave]);
    assert.deepEqual(validarConfigValores({ premio_linha: 50 }), { premio_linha: '50.00' });
});

function fixture(options = {}) {
    let handler, writes = [], reloads = 0, emits = 0, intervals = 0;
    const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const start = source.indexOf("app.post('/admin/premios-e-preco'");
    const end = source.indexOf("\napp.post('/admin/gerar-cartelas'", start);
    const scope = { app: { post(route, auth, fn) { handler = fn; } }, checkAdmin() {}, validarConfigValores, validarConfigEspecial,
        configsPublicas: x => x, comProtecaoEspecial, protegerEspecialVendido, Venda: { async exists() { return false; } },
        PagamentoPendente: { async exists() { return false; } },
        SORTEIO_ESPECIAL_ATIVO: 'false', SORTEIO_ESPECIAL_DATAHORA: '', sorteioEspecialEmAndamento: false,
        Config: { async findOne() { return { valor: '1000.00' }; },
            async findOneAndUpdate(query, update) { writes.push({ query, update }); }, async find() { return []; } },
        async carregarConfiguracoes() { reloads++; }, async expirarAnuncios() {}, setInterval() { intervals++; },
        io: { emit() { emits++; } }, ...options };
    vm.runInNewContext(source.slice(start, end), scope);
    return { writes, get reloads() { return reloads; }, get emits() { return emits; }, get intervals() { return intervals; }, async request(body) {
        const res = { code: 200, status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
        await handler({ body }, res); return res;
    } };
}

test('campo inválido no fim do formulário impede qualquer gravação ou atualização em tempo real', async () => {
    const h = fixture();
    const res = await h.request({ premio_linha: 100, preco_cartela: 0.50, min_bots: 10, sorteio_especial_preco_cartela: null });
    assert.equal(res.code, 400); assert.equal(res.data.success, false);
    assert.equal(h.writes.length, 0); assert.equal(h.reloads, 0); assert.equal(h.emits, 0);
});

test('formulário válido é salvo e comunicado normalmente', async () => {
    const h = fixture();
    const res = await h.request({ premio_linha: 100, premio_cheia: 250, preco_cartela: 0.50, min_bots: 10, max_bots: 20 });
    assert.equal(res.code, 200); assert.equal(res.data.success, true);
    assert.equal(h.writes.length, 5); assert.equal(h.writes[2].update.valor, '0.50');
    assert.equal(h.writes[3].update.valor, '10'); assert.equal(h.writes[4].update.valor, '20');
    assert.equal(h.reloads, 1); assert.equal(h.emits, 1);
});

test('tempo de espera recusa vazio, zero, negativos, frações e tipos inválidos', () => {
    for (const valor of ['', ' ', 0, '0', -1, '-20', 1.5, '20.5', '20seg', '1e3',
        null, undefined, NaN, Infinity, true, [], {}, Number.MAX_SAFE_INTEGER + 1]) {
        assert.throws(() => validarConfigValores({ duracao_espera: valor }), { status: 400 });
    }
});

test('tempo de espera aceita inteiros positivos e preserva atualizações de outros campos', () => {
    for (const valor of [1, 10, 20, 120, '60', ' 30 ']) {
        assert.equal(validarConfigValores({ duracao_espera: valor }).duracao_espera, String(Number(valor)));
    }
    assert.equal(Object.hasOwn(validarConfigValores({ premio_linha: 100 }), 'duracao_espera'), false);
});

test('tempo inválido impede qualquer gravação, recarga ou emissão', async () => {
    const h = fixture();
    const res = await h.request({ premio_linha: 100, min_bots: 10, duracao_espera: -20 });
    assert.equal(res.code, 400); assert.match(res.data.message, /Tempo de espera/);
    assert.equal(h.writes.length, 0); assert.equal(h.reloads, 0); assert.equal(h.emits, 0);
});

test('tempo válido é gravado como segundos inteiros sem alterar a configuração dos bots', async () => {
    const h = fixture(); const res = await h.request({ duracao_espera: 60, min_bots: 80, max_bots: 150 });
    assert.equal(res.code, 200); assert.equal(h.writes[0].update.valor, '60');
    assert.equal(h.writes[1].update.valor, '80'); assert.equal(h.writes[2].update.valor, '150');
    assert.equal(h.reloads, 1); assert.equal(h.emits, 1);
});

test('salvar configurações repetidamente não cria agendamentos de limpeza', async () => {
    const h = fixture();
    for (let i = 0; i < 20; i++) assert.equal((await h.request({ premio_linha: 100 })).code, 200);
    assert.equal(h.intervals, 0); assert.equal(h.reloads, 20); assert.equal(h.emits, 20);
});

test('ativar especial com data inválida recusa formulário antes de gravar qualquer configuração', async () => {
    for (const data of ['', 'invalida', '2020-02-30T20:00', '2020-01-01T12:00']) {
        const h = fixture(); const res = await h.request({ premio_linha: 100,
            sorteio_especial_ativo: 'true', sorteio_especial_datahora: data });
        assert.equal(res.code, 400); assert.equal(h.writes.length, 0);
        assert.equal(h.reloads, 0); assert.equal(h.emits, 0);
    }
});

test('troca da data com venda ou Pix pendente impede toda a gravação do formulário', async () => {
    for (const vendido of [true, false]) {
        const h = fixture({ SORTEIO_ESPECIAL_DATAHORA: '2099-12-20T20:00',
            Venda: { async exists() { return vendido; } },
            PagamentoPendente: { async exists() { return !vendido; } } });
        const res = await h.request({ premio_linha: 500, sorteio_especial_ativo: 'true',
            sorteio_especial_datahora: '2099-12-21T20:00' });
        assert.equal(res.code, 400); assert.match(res.data.message, /vendidas ou cobranças Pix/);
        assert.equal(h.writes.length, 0); assert.equal(h.reloads, 0); assert.equal(h.emits, 0);
    }
});

test('alterar prêmio especial vendido ou com Pix pendente recusa todo o formulário', async () => {
    for (const vendido of [true, false]) {
        const h = fixture({ SORTEIO_ESPECIAL_DATAHORA: '2099-12-20T20:00',
            Venda: { async exists() { return vendido; } },
            PagamentoPendente: { async exists() { return !vendido; } } });
        const res = await h.request({ premio_linha: 500, sorteio_especial_valor: 2000 });
        assert.equal(res.code, 400); assert.match(res.data.message, /Mantenha o valor anunciado/);
        assert.equal(h.writes.length, 0); assert.equal(h.reloads, 0); assert.equal(h.emits, 0);
    }
});

test('manter prêmio especial permite salvar outros campos mesmo com vendas', async () => {
    const h = fixture({ SORTEIO_ESPECIAL_DATAHORA: '2099-12-20T20:00', Venda: { async exists() { return true; } } });
    const res = await h.request({ premio_linha: 100, sorteio_especial_valor: 1000 });
    assert.equal(res.code, 200); assert.equal(h.writes.length, 2);
    assert.equal(h.writes[1].update.valor, '1000.00');
});
