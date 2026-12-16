const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { congelarPrecoPix, conferirValorPagoPix } = require('../lib/preco-pix');
const { confirmarVendaPix } = require('../lib/confirmar-venda-pix');
const { validarIdentificadorEspecial, identificarEspecialPago } = require('../lib/especial-pix');
const source = fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
function pending(quantidade=3,preco=5) {
    return { _id:'pending',payment_id:'123',dados_compra_json:JSON.stringify({
        nome:'Comprador',telefone:'69999999999',quantidade,tipo_compra:'regular'
    }),...congelarPrecoPix(quantidade,preco) };
}
const payment=(amount=15,patch={})=>({id:123,status:'approved',transaction_amount:amount,currency_id:'BRL',...patch});
test('preço original é congelado em centavos, sem arredondar o total incorretamente',()=>{
    assert.deepEqual(congelarPrecoPix(3,'0.10'),{
        preco_unitario_centavos:10,valor_total_centavos:30,quantidade_compra:3
    });
    const p=pending();
    assert.deepEqual(conferirValorPagoPix(p,payment()),{quantidade:3,precoUnitario:5,valorTotal:15});
});
test('quantidade e preço inválidos não geram snapshot',()=>{
    for(const qtd of [0,-1,1.5,'3',NaN,Infinity]) assert.throws(()=>congelarPrecoPix(qtd,5));
    for(const preco of [0,-1,'abc','',null,Infinity,1.001]) assert.throws(()=>congelarPrecoPix(3,preco));
});
test('valor pago menor ou maior que o preço original é bloqueado',()=>{
    for(const amount of [14.99,15.01,1,150]) {
        assert.throws(()=>conferirValorPagoPix(pending(),payment(amount)),/diverge/);
    }
});
test('snapshot incompleto ou inconsistente não usa compatibilidade de Pix antigo',()=>{
    for(const patch of [{valor_total_centavos:undefined},{preco_unitario_centavos:0},
        {quantidade_compra:4},{valor_total_centavos:100}]) {
        assert.throws(()=>conferirValorPagoPix({...pending(),...patch},payment()),/inconsistentes/);
    }
});
test('recusa ID, moeda e status que não correspondem à compra',()=>{
    for(const patch of [{id:999},{currency_id:'USD'},{status:'pending'}]) {
        assert.throws(()=>conferirValorPagoPix(pending(),payment(15,patch)));
    }
});
test('Pix anterior à atualização usa o total real recebido e preserva quantidade',()=>{
    const p=pending();delete p.preco_unitario_centavos;delete p.valor_total_centavos;delete p.quantidade_compra;
    assert.deepEqual(conferirValorPagoPix(p,payment(18)),{quantidade:3,precoUnitario:6,valorTotal:18});
});
function webhook(p,paid=payment()) {
    let handler,status,removed=0,cards=0;
    const sales=new Map(),commissions=new Map();
    const match=(d,q)=>Object.entries(q).every(([k,v])=>String(d[k])===String(v));
    const ctx={
        Especial:{findById:id=>({lean:async()=>({_id:id,nome:"Especial",datahora:"2099-12-25T20:00",valor:1000,preco:10,vendas_ativas:true,status:"agendado"})})},
        podeVenderEspecial:()=>true,
        mesmaCotacao: require('../lib/meta-linha').mesmaOferta, comProtecaoRegular: fn=>fn(), mesmaOferta: require('../lib/meta-linha').mesmaOferta,
        rodadaVenda:()=>500, ofertaRodada:()=>({linha:100,cheia:500}), PREMIO_LINHA:100, PREMIO_CHEIA:500,
        gerarCartelaRegular:id=>({s_id:id,c_id:'regular'}),
        app:{post:(url,middleware,fn)=>{handler=fn;}},express:{raw:()=>()=>{}},
        validarWebhookMP: () => true, // Fixture financeira representa uma notificação já autenticada.
        MERCADOPAGO_WEBHOOK_SECRET:undefined,mpClient:{}, clienteMP:async()=>({payment:new ctx.Payment(),contaId:'42',contexto:{}}), conferirRecebedor:()=>{},
        Payment:class {async get(){return paid;}},
        PagamentoPendente:{findOne:async()=>removed?null:p,deleteOne:async()=>{removed++;}},
        Venda:{
            findOne:async q=>[...sales.values()].find(d=>match(d,q))||null,
            create:async d=>{sales.set(d._id,d);return d;}
        },
        Comissao:{findOne:async q=>[...commissions.values()].find(d=>match(d,q))||null,
            updateOne:async(q,u)=>commissions.set(q._id,u.$setOnInsert)},
        Advertisement:{findOne:async()=>null},
        confirmarVendaPix,conferirValorPagoPix,identificarEspecialPago,
        PRECO_CARTELA:'999.00',PRECO_CARTELA_ESPECIAL_ATUAL:'999.00',
        SORTEIO_ESPECIAL_DATAHORA:'special',estadoJogo:'ESPERANDO',numeroDoSorteio:500,
        gerarDadosCartela:sid=>({s_id:sid,c_id:String(++cards)}),
        console:{log(){},error(){}}
    };
    const a=source.indexOf("app.post('/webhook-mercadopago'");
    const b=source.indexOf("app.use(express.json",a);
    vm.runInNewContext(source.slice(a,b),ctx);
    return {
        sales,commissions,ctx,get removed(){return removed;},get status(){return status;},
        run:()=>handler({headers:{},body:Buffer.from(JSON.stringify({type:'payment',data:{id:123}}))},
            {sendStatus:code=>{status=code;}})
    };
}
test('webhook regular registra preço congelado mesmo após configuração mudar',async()=>{
    const p=pending();p.cambista_id='seller';
    const h=webhook(p);await h.run();
    const sale=[...h.sales.values()][0];
    assert.equal(h.status,200);assert.equal(sale.valor_total,15);assert.equal(sale.preco_unitario,5);
    assert.equal(JSON.parse(sale.cartelas_json).length,3);
    assert.equal([...h.commissions.values()][0].valor_comissao,4.5);
    assert.equal(h.removed,1);
    await h.run();assert.equal(h.sales.size,1);
});
test('webhook especial também preserva preço e total do Pix original',async()=>{
    const p=pending(2,10); p.sorteio_id_especial='special';
    const dados=JSON.parse(p.dados_compra_json);dados.tipo_compra='especial';p.dados_compra_json=JSON.stringify(dados);
    const h=webhook(p,payment(20));await h.run();
    const sale=[...h.sales.values()][0];
    assert.equal(sale.tipo_sorteio,'especial_agendado');assert.equal(sale.valor_total,20);
    assert.equal(sale.preco_unitario,10);assert.equal(JSON.parse(sale.cartelas_json).length,2);
});
test('webhook divergente mantém a pendência sem liberar cartelas ou comissão',async()=>{
    const h=webhook(pending(),payment(14));await h.run();
    assert.equal(h.status,500);assert.equal(h.sales.size,0);
    assert.equal(h.commissions.size,0);assert.equal(h.removed,0);
});
test('webhook de Pix legado registra valor real consultado no Mercado Pago',async()=>{
    const p=pending();delete p.preco_unitario_centavos;delete p.valor_total_centavos;delete p.quantidade_compra;
    const h=webhook(p,payment(18));await h.run();
    assert.equal([...h.sales.values()][0].valor_total,18);
    assert.equal([...h.sales.values()][0].quantidade_cartelas,3);
});
test('checkouts regular e especial guardam preço antes da chamada ao Mercado Pago',async()=>{
    const a=source.indexOf("    socket.on('criarPagamento',");
    const b=source.indexOf("    socket.on('checarMeuPagamento',",a);
    for(const evento of ['criarPagamento','criarPagamentoEspecial']) {
        const handlers={},saved=[],charged=[];
        const ctx={
        Especial:{findById:id=>({lean:async()=>({_id:id,nome:"Especial",datahora:"2099-12-25T20:00",valor:1000,preco:10,vendas_ativas:true,status:"agendado"})})},
        podeVenderEspecial:()=>true,
        mesmaCotacao: require('../lib/meta-linha').mesmaOferta, comProtecaoRegular: fn=>fn(), mesmaOferta: require('../lib/meta-linha').mesmaOferta,
        rodadaVenda:()=>500, ofertaRodada:()=>({linha:100,cheia:500}), PREMIO_LINHA:100, PREMIO_CHEIA:500,
        gerarCartelaRegular:id=>({s_id:id,c_id:'regular'}),
            comProtecaoEspecial: require('../lib/proteger-especial-vendido').comProtecaoEspecial,
            hashAcesso: require('../lib/acesso-cartelas').hashAcesso,
            socket:{id:'socket',on:(event,fn)=>{handlers[event]=fn;}},
            process:{env:{BASE_URL:'https://example.test'}},mpClient:{}, clienteMP:async()=>({payment:new ctx.Payment(),contaId:'42',contexto:{}}), conferirRecebedor:()=>{},
            PRECO_CARTELA:'5.00',PRECO_CARTELA_ESPECIAL_ATUAL:'10.00',congelarPrecoPix,
            SORTEIO_ESPECIAL_DATAHORA:'special',validarIdentificadorEspecial,
            Payment:class { async create({body}) {
                charged.push(body.transaction_amount);
                ctx.PRECO_CARTELA='999.00';ctx.PRECO_CARTELA_ESPECIAL_ATUAL='999.00';
                return {id:123,point_of_interaction:{transaction_data:{qr_code:'copy',qr_code_base64:'base64'}}};
            }},
            PagamentoPendente:{updateOne:async(filter,doc)=>saved.push(doc)},
            Cambista:{findOne:async()=>null},console:{error(){}}
        };
        vm.runInNewContext(source.slice(a,b),ctx);
        let result;
        await handlers[evento]({especialId:'special',ofertaEspecial:{valor:1000,preco:10,datahora:'2099-12-25T20:00'},oferta:{linha:100,cheia:500},acessoToken:'a'.repeat(64),nome:'Comprador',telefone:'69999999999',quantidade:2,
            preco_unitario_centavos:1,valor_total_centavos:1},r=>{result=r;});
        assert.equal(result.success,true);
        assert.equal(saved[0].mp_conta_id,'42');
        const unit=evento==='criarPagamento'?500:1000;
        assert.equal(saved[0].preco_unitario_centavos,unit);
        assert.equal(saved[0].valor_total_centavos,unit*2);
        assert.equal(saved[0].quantidade_compra,2);
        assert.equal(charged[0],unit*2/100);
    }
});


test('Pix atrasado com prêmios diferentes fica pago e aguardando sem gerar cartelas em outra oferta',async()=>{
    const p=pending();const dados=JSON.parse(p.dados_compra_json);dados.oferta={linha:0,cheia:500};p.dados_compra_json=JSON.stringify(dados);
    const h=webhook(p);await h.run();const venda=[...h.sales.values()][0];
    assert.equal(h.status,200);assert.equal(venda.sorteio_id,-1);
    assert.equal(venda.oferta_aguardada.linha,0);assert.equal(JSON.parse(venda.cartelas_json).length,0);
    assert.equal(venda.valor_total,15);assert.equal(h.removed,1);
});
