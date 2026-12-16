const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const src=fs.readFileSync(require('node:path').join(__dirname,'..','public/dashboard.js'),'utf8');
function fn(nome){const a=src.indexOf('    function '+nome+'(');return src.slice(a,src.indexOf('\n    }',a)+6);}
function node(){return {style:{display:'none'},textContent:'',classList:{add(){},remove(){}}};}
test('anúncio reabre overlay oculto, exibe nomes e narra uma única vez',()=>{
 const falas=[],timers=[];const ctx={nomesPremiados:{},ultimaChaveAnuncio:null,vencedorLinhaEl:node(),vencedorCheiaEl:node(),
  tvDrawStatusEl:node(),anuncioVencedorOverlay:node(),anuncioPremioEl:node(),anuncioNomeEl:node(),tickerTextoEl:node(),anuncioEsperaOverlay:node(),
  ultimoEstadoConhecido:'JOGANDO_CHEIA',timerAnuncioVencedor:null,interromperAnimacaoNumeros(){},
  setTimeout:(f,ms)=>{timers.push({f,ms});return timers.length;},clearTimeout(){},falar:t=>falas.push(t)};
 vm.runInNewContext(fn('mostrarAnuncioVencedor')+fn('anunciarPremio'),ctx);
 const linha={sorteioId:500,premio:'Linha',vencedores:[{nome:'Ana'},{nome:'Bia'}]};
 ctx.anunciarPremio(linha);ctx.anunciarPremio(linha);
 assert.equal(ctx.anuncioVencedorOverlay.style.display,'flex');assert.equal(ctx.anuncioNomeEl.textContent,'Ana, Bia');
 assert.equal(ctx.vencedorLinhaEl.textContent,'Ana, Bia');assert.equal(falas.length,1);assert.match(falas[0],/Ana, Bia/);
 ctx.anuncioVencedorOverlay.style.display='none';
 ctx.anunciarPremio({...linha,sorteioId:501});assert.equal(ctx.anuncioVencedorOverlay.style.display,'flex');assert.equal(falas.length,2);
});
test('vitória cancela animação pendente e impede narração de bola atrasada',()=>{
 const timers=[],falas=[],revelados=[];
 const ctx={versaoAnimacao:0,timerAnimacaoNumero:null,animacaoNumeroEmAndamento:false,filaAnimacaoNumeros:[72],
  tvMachineEl:node(),tvDrawStatusEl:node(),setTimeout:f=>{timers.push(f);return timers.length;},clearTimeout(){},
  finalizarAnimacaoNumero:n=>falas.push(n),atualizarGloboSorteados:ns=>revelados.push(ns)};
 vm.runInNewContext(fn('processarFilaAnimacaoNumeros')+fn('interromperAnimacaoNumeros'),ctx);
 ctx.processarFilaAnimacaoNumeros();ctx.interromperAnimacaoNumeros([1,72]);
 timers[0]();assert.equal(falas.length,0);assert.equal(ctx.animacaoNumeroEmAndamento,false);assert.equal(ctx.filaAnimacaoNumeros.length,0);
 assert.deepEqual(revelados[0],[1,72]);
});
