const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const recovery = source.slice(source.indexOf('async function recuperarPartidaSalva('), source.indexOf('// Inicialização'));
const persistence = source.slice(source.indexOf('async function salvarEstadoJogo('), source.indexOf('// --- ROTAS DE ARQUIVOS'));
function setup(sales = [], fail = false) {
    const intervals = [], timeouts = [], filters = [], finishes = [], snapshots = [];
    const ctx = {
        especialEmCurso:null, Especial:{findById:id=>({lean:async()=>({_id:id,valor:500})}),updateOne:async()=>{}},
        atualizarListaEspeciais:async()=>{}, pausaLinhaAte:0, anuncioLinhaAtual:null,
        Venda: { find: async filter => { filters.push(filter); if (fail) throw Error('Mongo indisponível'); return sales; } },
        GameState: { findOneAndUpdate: async (filter, snapshot) => { snapshots.push(snapshot); } },
        lerCartelasDaVenda: v => JSON.parse(v.cartelas_json),
        jogadores: {}, estadoJogo: 'ESPERANDO', numeroDoSorteio: 500, numerosSorteados: [],
        numerosDisponiveis: [], tempoRestante: 20, DURACAO_ESPERA_ATUAL: 20,
        sorteioEspecialEmAndamento: false, SORTEIO_ESPECIAL_DATAHORA: 'config-especial',
        premioLinhaForcado: null, sorteioComPremioLinhaAutomatico: null, resultadoFinalAtual: null, pausaLinhaAte:0, anuncioLinhaAtual:null,
        intervaloSorteio: null, TEMPO_ENTRE_NUMEROS: 3000, sortearNumero() {},
        setInterval: (fn, ms) => { intervals.push({ fn, ms, players: Object.keys(ctx.jogadores).length }); return 42; },
        clearInterval() {}, setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); },
        terminarRodada: (...args) => finishes.push(args), console: { log() {}, error() {} }
    };
    vm.runInNewContext(recovery + '\n' + persistence, ctx);
    return { ctx, intervals, timeouts, filters, finishes, snapshots };
}
const saved = (patch = {}) => ({ estado:'JOGANDO_LINHA', numero_sorteio:500,
    numeros_sorteados:[1,2,3], numeros_disponiveis:[4,5,6], tempo_restante:9, ...patch });
const sale = (id, round = 500) => ({ _id:id, nome_jogador:'Comprador', telefone:'69999999999',
    cartelas_json:JSON.stringify([{ c_id:id, s_id:round, data:[[4,5]] }]) });
test('carrega todas as vendas antes de retomar e mantém sequência e números restantes', async () => {
    const h = setup([sale('a'), sale('b')]);
    const state = saved({bots:{bot_extra:{isBot:true,demonstracao:true,nome:'Ana Silva'}}});
    await h.ctx.recuperarPartidaSalva(state);
    assert.equal(h.intervals.length,1); assert.equal(h.intervals[0].players,3);
    assert.ok(h.ctx.jogadores.bot_extra.nome.startsWith('Ana Silva')); // O nome deve ser preservado; o sufixo visual é independente da recuperação.
    assert.equal(h.ctx.jogadores.bot_extra.demonstracao, false);
    assert.equal(h.ctx.numerosSorteados,state.numeros_sorteados);
    assert.equal(h.ctx.numerosDisponiveis,state.numeros_disponiveis);
    assert.equal(h.filters[0].tipo_sorteio,'regular'); assert.equal(h.filters[0].sorteio_id,500);
});
test('recupera cartela cheia e os mesmos bots sem regenerá-los', async () => {
    const bot = { isBot:true, demonstracao:true, nome:'Ana Silva', cartelas:[{ c_id:'bot-original', s_id:500 }] };
    const h = setup();
    await h.ctx.recuperarPartidaSalva(saved({ estado:'JOGANDO_CHEIA', bots:{ bot_original:bot } }));
    assert.equal(h.ctx.estadoJogo,'JOGANDO_CHEIA');
    assert.equal(h.ctx.jogadores.bot_original,bot);
    assert.equal(bot.nome,'Ana Silva');
    assert.equal(h.ctx.jogadores.bot_original.cartelas[0].c_id,'bot-original');
});
test('sorteio especial usa identificador salvo e carrega apenas sua rodada', async () => {
    const h = setup([sale('special','especial-salvo')]);
    await h.ctx.recuperarPartidaSalva(saved({ sorteio_especial_em_andamento:true, sorteio_especial_id:'especial-salvo' }));
    assert.equal(h.filters[0].sorteio_id_especial,'especial-salvo');
    assert.equal(h.filters[0].tipo_sorteio,'especial_agendado');
    assert.equal(h.ctx.SORTEIO_ESPECIAL_DATAHORA,'especial-salvo');
});
test('banco indisponível ou cartela inconsistente impedem retomada', async () => {
    for (const h of [setup([],true), setup([sale('wrong',499)])]) {
        await assert.rejects(h.ctx.recuperarPartidaSalva(saved()));
        assert.equal(h.intervals.length,0);
    }
});
test('estado de espera preserva cronômetro sem iniciar sorteio', async () => {
    const h = setup();
    await h.ctx.recuperarPartidaSalva(saved({ estado:'ESPERANDO', tempo_restante:0 }));
    assert.equal(h.ctx.tempoRestante,0); assert.equal(h.intervals.length,0);
});
test('tela final encerra sem sortear nem registrar prêmio novamente', async () => {
    const h = setup();
    await h.ctx.recuperarPartidaSalva(saved({ estado:'ANUNCIANDO_VENCEDOR',
        resultado_final:{ exibirAte:Date.now()+10000, vencedor:{ nome:'Ganhador' } } }));
    assert.equal(h.intervals.length,0); assert.equal(h.timeouts.length,1);
    assert.ok(h.timeouts[0].ms > 0 && h.timeouts[0].ms <= 10000);
    h.timeouts[0].fn();
    assert.equal(h.finishes[0][0].nome,'Ganhador');
    assert.equal(h.finishes[0][2].notificarVencedor,false);
});
test('snapshot antigo sem campos novos e instalação sem snapshot continuam compatíveis', async () => {
    const h = setup([sale('legacy')]);
    await h.ctx.recuperarPartidaSalva(null);
    assert.equal(h.intervals.length,0);
    await h.ctx.recuperarPartidaSalva(saved({ numeros_disponiveis:undefined }));
    assert.equal(h.ctx.numerosDisponiveis.length,72);
    assert.equal(h.ctx.numerosDisponiveis.includes(1),false);
});
test('persistência grava bots, resultado, rodada especial e estado de linha', async () => {
    const h = setup([sale('real')]);
    const bot = { isBot:true, cartelas:[{ c_id:'same' }] };
    h.ctx.jogadores = { bot_same:bot, socket_real:{ vendaId:'real' } };
    h.ctx.premioLinhaForcado = { sorteioId:500 };
    h.ctx.sorteioComPremioLinhaAutomatico = 500;
    h.ctx.resultadoFinalAtual = { exibirAte:123 };
    await h.ctx.salvarEstadoJogo();
    const snapshot = h.snapshots[0];
    assert.equal(Object.keys(snapshot.bots).length,1);
    assert.equal(snapshot.bots.bot_same,bot);
    assert.equal(snapshot.resultado_final.exibirAte,123);
    assert.equal(snapshot.sorteio_premio_linha_automatico,500);
    assert.equal(snapshot.premio_linha_forcado.sorteioId,500);
});
test('loop principal aguarda inicialização antes de qualquer alteração na partida', () => {
    const loop = source.slice(source.indexOf('// Loop Principal'), source.indexOf('async function verificarSorteioEspecial'));
    let callback;
    const ctx = { jogoInicializado:false, setInterval:fn => { callback=fn; },
        verificarSorteioEspecial:() => { throw Error('não deve executar durante recuperação'); } };
    vm.runInNewContext(loop,ctx);
    assert.doesNotThrow(() => callback());
});


test('reinício preserva a pausa e o anúncio da linha sem repetir a premiação',async()=>{
 const h=setup();const pausa=Date.now()+15000;
 const anuncio={nome:'Ana',premio:'Linha',sorteioId:500,pausaAte:pausa};
 await h.ctx.recuperarPartidaSalva(saved({estado:'JOGANDO_CHEIA',pausa_linha_ate:pausa,anuncio_linha:anuncio}));
 assert.equal(h.ctx.pausaLinhaAte,pausa);assert.equal(h.ctx.anuncioLinhaAtual.nome,'Ana');
 await h.ctx.salvarEstadoJogo();assert.equal(h.snapshots[0].pausa_linha_ate,pausa);
 assert.equal(h.snapshots[0].anuncio_linha.nome,'Ana');
});
