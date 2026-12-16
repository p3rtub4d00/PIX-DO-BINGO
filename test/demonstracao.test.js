const { test } = require('node:test');
const assert = require('node:assert/strict');
const { participantesVirtuais } = require('../lib/demonstracao');
const { validarConfigValores } = require('../lib/validar-config-valores');
const vm = require('node:vm');
const fonte = require('node:fs').readFileSync(require.resolve('../server'), 'utf8');

for (const especial of [false, true]) {
    test('início de rodada ' + (especial ? 'especial' : 'regular') + ' separa vendas e demonstrações', async () => {
        for (const comVenda of [false, true]) {
            const vendas = comVenda ? [{ _id: 7, nome_jogador: 'Cliente', cartelas_json: '[{"s_id":20}]' }] : [];
            let id = 0;
            const ctx = {
                participantesVirtuais, Venda: { find: async () => vendas }, jogadores: {},
                MIN_BOTS_ATUAL: 10, MAX_BOTS_ATUAL: 10, MIN_CARTELAS_POR_BOT: 1, MAX_CARTELAS_POR_BOT: 1,
                gerarIdUnico: () => ++id, gerarNumerosAleatorios: () => [1],
                gerarDadosCartela: s_id => ({ s_id }), numeroDoSorteio: 20, SORTEIO_ESPECIAL_DATAHORA: 'especial',
                estadoJogo: 'JOGANDO_LINHA', sorteioEspecialEmAndamento: false, intervaloSorteio: null, setTimeout() {},
                io: { emit() {} }, prepararOferta() {}, salvarEstadoJogo() {}, getContagemJogadores() {}
            };
            vm.runInNewContext(fonte.slice(fonte.indexOf('async function iniciarSorteioEspecial()'),
                fonte.indexOf('async function sortearNumero()')), ctx);
            if (especial) await ctx.iniciarSorteioEspecial();
            else await ctx.iniciarNovaRodada(vendas);
            const lista = Object.values(ctx.jogadores);
            assert.equal(lista.length, comVenda ? 11 : 10);
            assert.equal(lista.filter(j => j.isBot && j.demonstracao === !comVenda).length, 10);
        }
    });
}

test('cinco vendas não desligam os bots, só o zero no painel', () => {
    const reais = Object.fromEntries(Array.from({length:5}, (_,i) => [i, { vendaId:String(i) }]));
    assert.equal(participantesVirtuais(reais, 10, 10).length, 10);
    assert.equal(participantesVirtuais(reais, 0, 10).length, 0);
    assert.equal(participantesVirtuais(reais, 10, 0).length, 0);
});

test('zero em qualquer limite desativa demonstrações', () => {
    for (const [min, max] of [[0, 0], [0, 150], [80, 0]]) {
        const c = validarConfigValores({ min_bots: String(min), max_bots: String(max) });
        assert.deepEqual(participantesVirtuais({}, Number(c.min_bots), Number(c.max_bots)), []);
    }
    for (const n of [-1, 1001, 2.5, null, '']) {
        assert.throws(() => validarConfigValores({ max_bots:n }));
    }
});

test('venda manual, especial ou conectada mantém bots identificados', () => {
    for (const chave of ['db_1', 'especial_1', 'socket']) {
        const lista = participantesVirtuais({ [chave]: { vendaId: '1' } }, 1000, 1000);
        assert.ok(lista.every(j => j.nome.endsWith(' (virtual)') && !j.demonstracao));
        const originais = participantesVirtuais({}, 1000, 1000).map(j => j.nome).sort();
        assert.deepEqual(lista.map(j => j.nome.replace(' (virtual)', '')).sort(), originais);
    }
});

test('lista de demonstração tem 1000 nomes únicos e respeita limites por rodada', () => {
    const nomes = participantesVirtuais({}, 1000, 1000).map(j => j.nome);
    assert.equal(new Set(nomes).size, 1000);
    assert.equal(nomes.filter(n => n.startsWith('Bar ')).length, 100);
    assert.equal(nomes.filter(n => n.startsWith('Lanchonete ')).length, 100);
    assert.equal(nomes.some(n => /bot|automático/i.test(n)), false);
    const amostra = participantesVirtuais({}, 80, 150).map(j => j.nome);
    assert.ok(amostra.length >= 80 && amostra.length <= 150);
    assert.equal(new Set(amostra).size, amostra.length);
});
