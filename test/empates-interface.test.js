const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
function read(file) { return fs.readFileSync(path.join(__dirname,'..',file),'utf8'); }
test('comprovante reúne todas as cartelas premiadas e informa soma e divisão',()=>{
    const source=read('public/jogo.js');
    const fn=source.slice(source.indexOf('    function preencherComprovante('),source.indexOf('    // --- 6.'));
    const children=[];
    const node=()=>({textContent:'',style:{}});
    const ctx={
        cartelasGeradas:[{cloneNode:()=>({style:{}})},{cloneNode:()=>({style:{}})}],
        cartelaVencedoraDisplay:{innerHTML:'',appendChild:el=>children.push(el)},
        comprovanteSorteioId:node(),comprovanteCartelaId:node(),comprovanteNome:node(),
        comprovantePremio:node(),comprovanteData:node(),resultadoProvaCartela:node(),
        nomeJogador:'Comprador',document:{querySelectorAll:()=>[]}
    };
    vm.runInNewContext(fn,ctx);
    const first={c_id:'A',s_id:500},second={c_id:'B',s_id:500};
    ctx.preencherComprovante({cartelaGanhadora:first,premioValor:'66.67',quantidadeVencedores:3,
        cartelasPremiadas:[{cartelaGanhadora:first,indiceCartela:0,valor:33.34},
            {cartelaGanhadora:second,indiceCartela:1,valor:33.33}]},0,'Linha');
    assert.equal(children.length,2);
    assert.ok(ctx.comprovanteCartelaId.textContent.includes('A:'));
    assert.ok(ctx.comprovanteCartelaId.textContent.includes('B:'));
    assert.ok(ctx.comprovantePremio.textContent.includes('66,67'));
    assert.ok(ctx.comprovantePremio.textContent.includes('3 cartelas'));
});
test('telão apresenta nomes e valores de todos os empatados e preserva resultado antigo',()=>{
    const source=read('public/dashboard.js');
    const fn=source.slice(source.indexOf('    function mostrarResultadoFinal('),source.indexOf('    function configurarQrAnuncieAqui('));
    const ctx={
        resultadoFinalOverlay:{classList:{add(){}},setAttribute(){}},
        anuncioEsperaOverlay:null,anuncioVencedorOverlay:null,timerResultadoFinal:null,
        resultadoFinalVisivel:false, ultimaChaveAnuncio:null, interromperAnimacaoNumeros(){},
        renderizarNumerosFinais(){},formatarBRL:v=>'R$ '+Number(v||0).toFixed(2),
        clearInterval(){},setInterval:()=>1,falar(){},ocultarResultadoFinal(){}
    };
    for(const name of ['finaleWinnerName','finalePrizeValue','finaleRoundId','finaleCardId','finaleParticipants',
        'finaleLineWinner','finaleLineValue','finaleFinishedAt','finaleCountdown']) ctx[name]={textContent:''};
    vm.runInNewContext(fn,ctx);
    ctx.mostrarResultadoFinal({sorteioId:500,vencedor:{nome:'Ana, Bia',valor:100,cartelaId:'A, B'},
        vencedores:[{nome:'Ana',cartelaId:'A',valor:50},{nome:'Bia',cartelaId:'B',valor:50}],
        vencedoresLinha:[],numerosSorteados:[],exibirAte:Date.now()+10000});
    assert.ok(ctx.finaleWinnerName.textContent.includes('Ana (A): R$ 50.00'));
    assert.ok(ctx.finaleWinnerName.textContent.includes('Bia (B): R$ 50.00'));
    assert.equal(ctx.finalePrizeValue.textContent,'R$ 100.00');
    ctx.mostrarResultadoFinal({vencedor:{nome:'Antigo',valor:100},numerosSorteados:[]});
    assert.equal(ctx.finaleWinnerName.textContent,'Antigo');
});
test('histórico público mantém todos os empatados mesmo acima do limite de dez',async()=>{
    const source=read('server.js');
    const fn=source.slice(source.indexOf('async function getUltimosVencedores()'),source.indexOf('async function getAdminStatusData()'));
    const docs=Array.from({length:12},(_,i)=>({sorteio_id:'500',premio:'Linha',nome:'Pessoa '+i,valor_premio:1,quantidade_vencedores:12,cartela_id:String(i)}));
    const ctx={MAX_VENCEDORES_HISTORICO:10,Vencedor:{find:filter=>({
        sort:()=>filter?docs:{limit:async()=>docs.slice(0,10)}
    })}};
    vm.runInNewContext(fn,ctx);
    const result=await ctx.getUltimosVencedores();
    assert.equal(result.length,12);
    assert.equal(result[11].cartelaId,'11');
});


