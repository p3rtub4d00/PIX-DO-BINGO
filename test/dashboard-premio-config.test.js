const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'..','public','dashboard.js'),'utf8');
function fixture(){const parent={style:{}};let listener;const ctx={dashPremioLinhaEl:{closest:()=>parent},dashPremioCheiaEl:{},ultimasConfigsPremios:null,
 sorteioAtualId:7096,sorteioIdHeaderEl:{textContent:'BINGO DO PIX - SORTEIO #7096'},formatarBRL:v=>String(v),
 socket:{on:(event,fn)=>{listener=fn;}},atualizarCardSorteioEspecial(){},atualizarFaixaPromocional(){}};
 vm.runInNewContext(source.slice(source.indexOf('    function atualizarPremios('),source.indexOf('    function mostrarAnuncioVencedor(')),ctx);
 vm.runInNewContext(source.slice(source.indexOf("    socket.on('configAtualizada'"),source.indexOf('    iniciarSlider();')),ctx);
 return{ctx,parent,atualizar:data=>listener(data)};
}
const config={premio_linha:'100',premio_cheia:'250',premio_linha_atual:'0',premio_cheia_atual:'250',sorteio_especial_valor:'50000'};
test('alterar preço mantém prêmio regular mesmo com a letra T no título SORTEIO',()=>{
 const h=fixture();h.ctx.atualizarPremios(config,7096);h.atualizar({...config,preco_cartela:'0.25'});
 assert.equal(h.ctx.dashPremioCheiaEl.textContent,'250');assert.equal(h.ctx.dashPremioLinhaEl.textContent,'Não disponível');assert.equal(h.parent.style.display,'flex');
});
test('somente um identificador de sorteio especial válido exibe o prêmio especial',()=>{
 const h=fixture();for(const id of ['BINGO DO PIX - SORTEIO #7096','7096',7096,null,'T']){h.ctx.atualizarPremios(config,id);assert.equal(h.ctx.dashPremioCheiaEl.textContent,'250');}
 for(const id of ['2026-12-20T20:00','2026-12-20T20:00:00']){h.ctx.sorteioAtualId=id;h.atualizar(config);assert.equal(h.ctx.dashPremioCheiaEl.textContent,'50000');assert.equal(h.parent.style.display,'none');}
});
test('encerrar especial volta a exibir os prêmios regulares preservados',()=>{
 const h=fixture();h.ctx.atualizarPremios(config,'2026-12-20T20:00');h.ctx.sorteioAtualId=7097;h.atualizar(config);
 assert.equal(h.ctx.dashPremioCheiaEl.textContent,'250');assert.equal(h.parent.style.display,'flex');
});
