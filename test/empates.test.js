const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { coletarVencedores, dividirPremio } = require('../lib/empates');
const source = fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
const section = (a,b) => source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
const draw = section('async function sortearNumero()', 'async function premiarCartelasEmpatadas(');
const award = section('async function premiarCartelasEmpatadas(', 'async function terminarRodada(');
const validators = section('function checarVencedorLinha(', 'function getContagemJogadores(');
const automatic = section('async function liberarPremioLinhaAutomaticoPorLucro(', 'async function getAdminStatusData(');
function card(id, round=500, lineOnly=false) {
    const values=Array.from({length:25},(_,i)=>i+1); values[12]='FREE';
    if (!lineOnly) values[24]=13;
    return { c_id:id, s_id:round, data:Array.from({length:5},(_,i)=>values.slice(i*5,i*5+5)) };
}
function fixture({ players, phase='JOGANDO_CHEIA', special=false, fail=false }={}) {
    const records=new Map(), events=[], timers=[];
    const round=special?'special':500;
    const ctx={
        coletarVencedores, dividirPremio, crypto, Date, ofertaRodada:()=>({linha:100,cheia:100}),
        jogadores:players || {}, estadoJogo:phase, sorteioEmProcessamento:false, pausaLinhaAte:0, anuncioLinhaAtual:null,
        numerosSorteados:phase==='JOGANDO_LINHA'?[1,2,3,4]:Array.from({length:23},(_,i)=>i+1),
        numerosDisponiveis:phase==='JOGANDO_LINHA'?[5]:[24], intervaloSorteio:1,
        sorteioEspecialEmAndamento:special, SORTEIO_ESPECIAL_DATAHORA:'special', numeroDoSorteio:500,
        premioLinhaForcado:null, sorteioComPremioLinhaAutomatico:null,
        PROXIMO_ALVO_LINHA_GLOBAL:250, INTERVALO_ALVO_PREMIO_LINHA_GLOBAL:250,
        PREMIO_LINHA:'100.00', PREMIO_CHEIA:'100.00', resultadoFinalAtual:null,
        randomInt:()=>0, prepararForcamentoPremioLinhaSeNecessario:async()=>{},
        obterNumeroForcadoParaLinha:()=>null, liberarPremioLinhaAutomaticoPorLucro:async()=>false,
        salvarEstadoJogo:async()=>{}, terminarRodada:()=>{}, getContagemJogadores:()=>({total:3}),
        getUltimosVencedores:async()=>[...records.values()],
        Config:{findOne:async()=>({valor:'150.00'}),findOneAndUpdate:async()=>{}},
        Vencedor:{
            bulkWrite:async ops=>{
                if(fail) throw Error('storage failed');
                for(const op of ops) {
                    const {filter,update}=op.updateOne;
                    if(!records.has(filter._id)) records.set(filter._id,update.$setOnInsert);
                }
            },
            find:filter=>({lean:async()=>[...records.values()].filter(r=>r.sorteio_id===String(filter.sorteio_id)&&r.premio===filter.premio)})
        },
        io:{
            sockets:{sockets:new Map(Object.keys(players||{}).map(id=>[id,{}]))},
            emit:(event,...data)=>events.push({event,data}),
            to:sid=>({emit:(event,data)=>events.push({sid,event,data})}),
            except:excluded=>({emit:(event,data)=>events.push({excluded,event,data})})
        },
        setTimeout:(fn,ms)=>timers.push({fn,ms}),clearInterval:()=>{},
        LIMITE_FALTANTES_QUASELA:3, MAX_JOGADORES_QUASELA:10,
        console:{log(){},error(){}}
    };
    vm.runInNewContext(validators+award+draw,ctx);
    return {ctx,records,events,timers,round};
}
const player=(sale,cards,extra={})=>({vendaId:sale,nome:sale,telefone:'69999999999',cartelas:cards,...extra});
test('divide em centavos sem perder nem criar dinheiro, inclusive prêmio indivisível',()=>{
    const parts=dividirPremio([{chave:'a'},{chave:'b'},{chave:'c'}],100);
    assert.deepEqual(parts.map(v=>v.valorCentavos),[3334,3333,3333]);
    assert.equal(parts.reduce((n,v)=>n+v.valorCentavos,0),10000);
    assert.equal(dividirPremio([{chave:'a'}],100)[0].valor,100);
    assert.deepEqual(dividirPremio([],100),[]);
    assert.throws(()=>dividirPremio([{}],NaN));
});
test('uma cartela com várias linhas recebe uma parte; compras com IDs curtos iguais recebem partes distintas',()=>{
    const players={a:player('sale-a',[card('same')]),b:player('sale-b',[card('same')])};
    const winners=coletarVencedores(players,500,()=>true);
    assert.equal(winners.length,2);
    assert.equal(coletarVencedores({a:players.a,copy:players.a},500,()=>true).length,1);
    assert.equal(coletarVencedores(players,501,()=>true).length,0);
});
test('empate de linha registra todos e divide o prêmio antes de mudar de fase',async()=>{
    const players={a:player('a',[card('a',500,true)]),b:player('b',[card('b',500,true)])};
    const h=fixture({players,phase:'JOGANDO_LINHA'});
    await h.ctx.sortearNumero();
    assert.equal(h.records.size,2);
    assert.deepEqual([...h.records.values()].map(r=>r.valor_premio),[50,50]);
    assert.equal(h.ctx.estadoJogo,'JOGANDO_CHEIA');
    assert.equal(h.events.filter(e=>e.event==='voceGanhouLinha').length,2);
});
test('cartela cheia com três empatados preserva total e anuncia todos no resultado',async()=>{
    const h=fixture({players:{a:player('a',[card('a')]),b:player('b',[card('b')]),c:player('c',[card('c')])}});
    await h.ctx.sortearNumero();
    assert.equal(h.records.size,3);
    assert.equal([...h.records.values()].reduce((n,r)=>n+Math.round(r.valor_premio*100),0),10000);
    assert.equal(h.ctx.resultadoFinalAtual.vencedores.length,3);
    assert.equal(h.ctx.resultadoFinalAtual.premioTotal,100);
    assert.equal(h.ctx.estadoJogo,'ANUNCIANDO_VENCEDOR');
    assert.equal(h.timers.length,1);
});
test('duas cartelas do mesmo jogador recebem duas partes num único aviso',async()=>{
    const h=fixture({players:{a:player('a',[card('a1'),card('a2')]),b:player('b',[card('b')])}});
    await h.ctx.sortearNumero();
    const mine=h.events.filter(e=>e.sid==='a'&&e.event==='voceGanhouCartelaCheia');
    assert.equal(mine.length,1);
    assert.equal(mine[0].data.cartelasPremiadas.length,2);
    assert.equal(mine[0].data.premioValor,'66.67');
    const others=h.events.find(e=>e.event==='alguemGanhouCartelaCheia');
    assert.ok(others.excluded.includes('a')&&others.excluded.includes('b'));
});
test('vencedor único continua recebendo o prêmio integral',async()=>{
    const h=fixture({players:{a:player('a',[card('a')])}});
    await h.ctx.sortearNumero();
    assert.equal([...h.records.values()][0].valor_premio,100);
    assert.equal(h.events.find(e=>e.event==='voceGanhouCartelaCheia').data.premioValor,'100.00');
});
test('especial inclui bots identificados e vendas manuais',async()=>{
    const bot=player('bot',[card('bot','special')],{isBot:true});
    const h=fixture({special:true,players:{a:player('a',[card('a','special')]),bot_a:bot,
        manual:player('manual',[card('manual','special')],{isManual:true})}});
    await h.ctx.sortearNumero();
    assert.equal(h.records.size,3);
    assert.equal([...h.records.values()].reduce((n,r)=>n+r.valor_premio,0),150);
    assert.equal(h.ctx.jogadores.bot_a,bot);
    assert.equal(h.events.filter(e=>e.sid&&e.event==='voceGanhouCartelaCheia').length,1);
});
test('repetir gravação reutiliza os mesmos registros e valores',async()=>{
    const h=fixture({players:{a:player('a',[card('a')]),b:player('b',[card('b')])}});
    const winners=coletarVencedores(h.ctx.jogadores,500,()=>true);
    await h.ctx.premiarCartelasEmpatadas(500,'Linha',winners,100);
    await h.ctx.premiarCartelasEmpatadas(500,'Linha',winners,100);
    assert.equal(h.records.size,2);
});
test('falha ao gravar não anuncia ganhadores nem encerra premiação',async()=>{
    const h=fixture({fail:true,players:{a:player('a',[card('a')]),b:player('b',[card('b')])}});
    await assert.rejects(h.ctx.sortearNumero(),/storage failed/);
    assert.equal(h.events.some(e=>e.event.includes('Ganhou')),false);
    assert.equal(h.ctx.sorteioEmProcessamento,false);
});
test('demonstração não paga e bots identificados respeitam a reserva de linha',async()=>{
    const h=fixture({phase:'JOGANDO_LINHA',players:{bot:{...player('bot',[card('bot',500,true)]),isBot:true,demonstracao:true}}});
    await h.ctx.sortearNumero(); assert.equal(h.records.size,0);
    assert.equal(h.ctx.jogadores.bot.linhasDemo.length,1);
    const sem=fixture({phase:'JOGANDO_LINHA',players:{real:player('a',[card('a',500,true)])}});
    sem.ctx.jogadores.bot=player('Ana Silva (virtual)',[card('bot',500,true)],{isBot:true});
    sem.ctx.ofertaRodada=()=>({linha:100,cheia:100,reservada:true});
    await sem.ctx.sortearNumero(); assert.equal(sem.records.size,1);
    assert.equal([...sem.records.values()][0].nome,'a');
    const aberta=fixture({phase:'JOGANDO_LINHA',players:sem.ctx.jogadores});

    await aberta.ctx.sortearNumero();
    assert.deepEqual([...aberta.records.values()].map(r=>r.valor_premio),[50,50]);
    const porNome = new Map([...aberta.records.values()].map(r=>[r.nome,r.status_pagamento]));
    assert.equal(porNome.get('a'), 'Pendente');
    assert.equal(porNome.get('Ana Silva (virtual)'), 'Virtual');
});
test('linha horizontal, vertical e ambas as diagonais com centro livre',()=>{
    const {checarVencedorLinha}=fixture().ctx;
    for(const nums of [[1,2,3,4,5],[2,7,12,17,22],[1,7,19,25],[5,9,17,21]]){
        assert.equal(checarVencedorLinha(card('a',500,true),nums.slice(1)),false);
        assert.equal(checarVencedorLinha(card('a',500,true),nums),true);
    }
});
test('prêmio mantém soma exata mesmo com 101 cartelas e poucos centavos',()=>{
    for(const total of [0.01,1,100,999.99]) {
        const parts=dividirPremio(Array.from({length:101},(_,i)=>({chave:String(i)})),total);
        assert.equal(parts.reduce((n,v)=>n+v.valorCentavos,0),Math.round(total*100));
    }
});


test('linha pausa quinze segundos, anuncia o nome e retoma sem duplicar o prêmio',async()=>{
    const h=fixture({players:{a:player('Ana',[card('a',500,true)])},phase:'JOGANDO_LINHA'});
    let agora=1000;h.ctx.Date=class extends Date {static now(){return agora;}};
    h.ctx.numerosDisponiveis=[5,6];
    await h.ctx.sortearNumero();
    const anuncio=h.events.find(e=>e.event==='anuncioPremio').data[0];
    assert.equal(anuncio.nome,'Ana');assert.equal(anuncio.premio,'Linha');assert.equal(anuncio.pausaAte,16000);
    assert.equal(h.events.find(e=>e.event==='voceGanhouLinha').data.nome,'Ana');
    await h.ctx.sortearNumero();assert.equal(h.ctx.numerosSorteados.length,5);
    agora=16001;await h.ctx.sortearNumero();assert.equal(h.ctx.numerosSorteados.at(-1),6);
    assert.equal(h.events.filter(e=>e.event==='anuncioPremio').length,1);
});
test('cartela cheia anuncia nome e chamadas posteriores não sorteiam outra bola',async()=>{
    const h=fixture({players:{a:player('Maria',[card('a')])}});
    h.ctx.numerosDisponiveis=[24,25];await h.ctx.sortearNumero();
    const antes=h.ctx.numerosSorteados.length;await h.ctx.sortearNumero();
    assert.equal(h.ctx.numerosSorteados.length,antes);
    assert.equal(h.events.find(e=>e.event==='anuncioPremio').data[0].nome,'Maria');
    assert.equal(h.events.find(e=>e.event==='voceGanhouCartelaCheia').data.nome,'Maria');
});
