const { test } = require('node:test');
const assert = require('node:assert/strict');
const { planejarReserva, mesmaOferta } = require('../lib/meta-linha');
const { validarConfigValores } = require('../lib/validar-config-valores');
const { comProtecaoRegular } = require('../lib/proteger-rodada');
const fs = require('node:fs');
const vm = require('node:vm');
test('R$400 libera exatamente uma reserva, com contador zerado e sem reutilizar vendas antigas',()=>{
    assert.deepEqual(planejarReserva(140000,100000,0,40000,10000),{liberar:true,saldo:0,debito:40000});
    assert.equal(planejarReserva(139999,100000,0,40000,10000).liberar,false);
    assert.equal(planejarReserva(140000,100000,40000,40000,10000).liberar,false);
});
test('excedente permanece e cada nova rodada consome apenas uma meta',()=>{
    assert.deepEqual(planejarReserva(91000,0,0,40000,10000),{liberar:true,saldo:51000,debito:40000});
    assert.deepEqual(planejarReserva(91000,0,40000,40000,10000),{liberar:true,saldo:11000,debito:40000});
    assert.equal(planejarReserva(91000,0,80000,40000,10000).liberar,false);
    assert.equal(planejarReserva(91000,0,80000,10000,10000).saldo,1000);
});
test('meta deve ser positiva em centavos; prêmio zero não consome arrecadação',()=>{
    for (const x of [0,-1,'',null,true,'1.001']) assert.throws(()=>validarConfigValores({proximo_alvo_linha_global:x}));
    assert.equal(validarConfigValores({proximo_alvo_linha_global:400}).proximo_alvo_linha_global,'400.00');
    assert.equal(planejarReserva(50000,0,0,40000,0).debito,0);
});
test('Pix só entra em rodada com os mesmos prêmios da compra',()=>{
    assert.equal(mesmaOferta({linha:100,cheia:250},{linha:'100',cheia:250}),true);
    assert.equal(mesmaOferta({linha:100,cheia:250},{linha:0,cheia:250}),false);
    assert.equal(mesmaOferta({linha:100,cheia:250},{linha:100,cheia:500}),false);
    assert.ok(!mesmaOferta(null,{}));
    assert.equal(mesmaOferta({linha:100,cheia:250,reservada:true},{linha:100,cheia:250,reservada:false}),false);
});
test('troca de rodada aguarda vendas e falha de uma tarefa não bloqueia a fila',async()=>{
    const ordem=[]; let concluir;
    const venda=comProtecaoRegular(async()=>{ordem.push('venda');await new Promise(r=>concluir=r);ordem.push('salva');});
    const troca=comProtecaoRegular(async()=>ordem.push('rodada'));
    await new Promise(r=>setImmediate(r));assert.deepEqual(ordem,['venda']);
    concluir();await Promise.all([venda,troca]);assert.deepEqual(ordem,['venda','salva','rodada']);
    await assert.rejects(comProtecaoRegular(async()=>{throw Error('banco');}));
    assert.equal(await comProtecaoRegular(async()=>true),true);
});
test('fila de Pix mantém compra paga até encontrar prêmio compatível e não altera outra compra',async()=>{
    const source=fs.readFileSync(require('node:path').join(__dirname,'..','server.js'),'utf8');
    const fn=source.slice(source.indexOf('async function encaminharComprasAguardando('), source.indexOf('async function carregarConfiguracoes()'));
    const writes=[];
    const vendas=[{_id:'a',quantidade_cartelas:2,oferta_aguardada:{linha:100,cheia:250}},
        {_id:'b',quantidade_cartelas:1,oferta_aguardada:{linha:0,cheia:250}}];
    const ctx={mesmaOferta,Venda:{find:async()=>vendas,updateOne:async(...x)=>writes.push(x)},gerarCartelaRegular:id=>({s_id:id})};
    vm.runInNewContext(fn,ctx);await ctx.encaminharComprasAguardando(501,{linha:100,cheia:250});
    assert.equal(writes.length,1);assert.equal(writes[0][0]._id,'a');assert.equal(writes[0][0].sorteio_id,-1);
    assert.equal(writes[0][1].$set.sorteio_id,501);assert.equal(JSON.parse(writes[0][1].$set.cartelas_json).length,2);
});
test('configuração pública exibe oferta à venda e da partida sem expor meta nem saldo',()=>{
    const source=fs.readFileSync(require('node:path').join(__dirname,'..','server.js'),'utf8');
    const fn=source.slice(source.indexOf('function configsPublicas('),source.indexOf('async function emitirOfertas('));
    const ctx={PRECO_CARTELA:'0.50',rodadaVenda:()=>501,numeroDoSorteio:500,ofertaRodada:id=>({linha:id===500?100:0,cheia:250})};
    vm.runInNewContext(fn,ctx);const data=ctx.configsPublicas({proximo_alvo_linha_global:400,preco_cartela:'0.50'});
    assert.equal(data.premio_linha,'0');assert.equal(data.premio_linha_atual,'100');
    assert.equal(data.proximo_alvo_linha_global,undefined);assert.equal(data.rodada_oferta,501);
});
