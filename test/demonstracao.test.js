const { test } = require('node:test');
const assert = require('node:assert/strict');
const { nomesDemonstracao } = require('../lib/demonstracao');
const { validarConfigValores } = require('../lib/validar-config-valores');
const vm = require('node:vm');
const fonte = require('node:fs').readFileSync(require.resolve('../server'), 'utf8');

for (const especial of [false, true]) {
    test('início de rodada ' + (especial ? 'especial' : 'regular') + ' separa vendas e demonstrações', async () => {
        for (const comVenda of [false, true]) {
            const vendas = comVenda ? [{ _id: 7, nome_jogador: 'Cliente', cartelas_json: '[{"s_id":20}]' }] : [];
            let id = 0;
            const ctx = {
                nomesDemonstracao, Venda: { find: async () => vendas }, jogadores: {},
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
            assert.equal(lista.length, comVenda ? 1 : 10);
            assert.ok(lista.every(j => comVenda ? j.vendaId === '7' : j.isBot && j.demonstracao && j.nome));
        }
    });
}

test('zero em qualquer limite desativa demonstrações', () => {
    for (const [min, max] of [[0, 0], [0, 150], [80, 0]]) {
        const c = validarConfigValores({ min_bots: String(min), max_bots: String(max) });
        assert.deepEqual(nomesDemonstracao({}, Number(c.min_bots), Number(c.max_bots)), []);
    }
    for (const n of [-1, 1001, 2.5, null, '']) {
        assert.throws(() => validarConfigValores({ max_bots:n }));
    }
});

test('venda manual, especial ou conectada nunca recebe participantes simulados', () => {
    for (const chave of ['db_1', 'especial_1', 'socket']) {
        assert.deepEqual(nomesDemonstracao({ [chave]: { vendaId: '1' } }, 80, 150), []);
    }
});

test('lista de demonstração tem 1000 nomes únicos e respeita limites por rodada', () => {
    const nomes = nomesDemonstracao({}, 1000, 1000);
    assert.equal(new Set(nomes).size, 1000);
    assert.equal(nomes.filter(n => n.startsWith('Bar ')).length, 100);
    assert.equal(nomes.filter(n => n.startsWith('Lanchonete ')).length, 100);
    assert.equal(nomes.some(n => /bot|automático/i.test(n)), false);
    const amostra = nomesDemonstracao({}, 80, 150);
    assert.ok(amostra.length >= 80 && amostra.length <= 150);
    assert.equal(new Set(amostra).size, amostra.length);
});
