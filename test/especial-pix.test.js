const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { validarIdentificadorEspecial, identificarEspecialPago } = require('../lib/especial-pix');
const { congelarPrecoPix, conferirValorPagoPix } = require('../lib/preco-pix');
const { confirmarVendaPix } = require('../lib/confirmar-venda-pix');
const source = fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
const original='2026-12-20T20:00';
const alterado='2026-12-27T20:00';
test('identificador salvo prevalece independentemente da configuração atual',()=>{
    assert.equal(identificarEspecialPago({sorteio_id_especial:original},{}),original);
    assert.equal(identificarEspecialPago({sorteio_id_especial:original},{metadata:{sorteio_id_especial:original}}),original);
});
test('dados registrados no pagamento permitem recuperação sem cópia local',()=>{
    assert.equal(identificarEspecialPago({}, {metadata:{sorteio_id_especial:original}}),original);
});
test('ausência, valor inválido ou divergência de identificadores impede associação',()=>{
    for(const id of [undefined,null,'', ' ',{},123,'a'.repeat(121)]) assert.throws(()=>validarIdentificadorEspecial(id));
    assert.throws(()=>identificarEspecialPago({sorteio_id_especial:original},
        {metadata:{sorteio_id_especial:alterado}}),/divergentes/);
    assert.throws(()=>identificarEspecialPago({dados_compra_json:JSON.stringify({sorteio_id_especial:original})},{}),/ausente/);
});
function fixture({savedId=original,metadataId,existing=false,tipo='especial',specialStatus='agendado'}={}) {
    const p={_id:'pending',payment_id:'123',...congelarPrecoPix(2,10),
        sorteio_id_especial:savedId,dados_compra_json:JSON.stringify({
            nome:'Comprador',telefone:'69999999999',quantidade:2,tipo_compra:tipo,
            sorteio_id_especial:'valor-falso-do-navegador'
        })};
    const payment={id:123,status:'approved',transaction_amount:20,currency_id:'BRL',
        metadata:metadataId===undefined?{}:{sorteio_id_especial:metadataId}};
    let handler,status,removed=0;
    const sales=new Map();
    if(existing) sales.set('existing',{_id:'existing',payment_id:'123',sorteio_id_especial:original,valor_total:20});
    const match=(d,q)=>Object.entries(q).every(([k,v])=>String(d[k])===String(v));
    const ctx={
        Especial:{findById:id=>({lean:async()=>({_id:id,nome:"Especial",datahora:original,valor:1000,preco:10,vendas_ativas:true,status:specialStatus})})},
        podeVenderEspecial:()=>true,
        comProtecaoRegular: fn=>fn(), mesmaOferta: require('../lib/meta-linha').mesmaOferta,
        rodadaVenda:()=>500, ofertaRodada:()=>({linha:100,cheia:500}), PREMIO_LINHA:100, PREMIO_CHEIA:500,
        gerarCartelaRegular:id=>({s_id:id,c_id:'regular'}),
        app:{post:(url,middleware,fn)=>{handler=fn;}},express:{raw:()=>()=>{}},
        validarWebhookMP: () => true, // Assinatura é exercitada nos testes específicos do webhook.
        MERCADOPAGO_WEBHOOK_SECRET:undefined,mpClient:{}, clienteMP:async()=>({payment:new ctx.Payment(),contaId:'42',contexto:{}}), conferirRecebedor:()=>{},Payment:class{async get(){return payment;}},
        PagamentoPendente:{findOne:async()=>p,deleteOne:async()=>{removed++;}},
        Venda:{findOne:async q=>[...sales.values()].find(v=>match(v,q))||null,
            create:async doc=>{sales.set(doc._id,doc);return doc;}},
        Comissao:{findOne:async()=>null},Advertisement:{findOne:async()=>null},
        confirmarVendaPix,conferirValorPagoPix,identificarEspecialPago,
        SORTEIO_ESPECIAL_DATAHORA:alterado,estadoJogo:'ESPERANDO',numeroDoSorteio:500,
        gerarDadosCartela:id=>({s_id:id,c_id:'card'}),console:{log(){},error(){}}
    };
    const a=source.indexOf("app.post('/webhook-mercadopago'");
    vm.runInNewContext(source.slice(a,source.indexOf("app.use(express.json",a)),ctx);
    return {ctx,sales,get status(){return status;},get removed(){return removed;},
        run:()=>handler({headers:{},body:Buffer.from(JSON.stringify({type:'payment',data:{id:123}}))},
            {sendStatus:code=>{status=code;}})};
}
test('webhook emite cartelas do especial original após trocar ou remover data atual',async()=>{
    for(const current of [alterado,'']) {
        const h=fixture();h.ctx.SORTEIO_ESPECIAL_DATAHORA=current;
        await h.run();
        const sale=[...h.sales.values()][0];
        assert.equal(h.status,200);assert.equal(sale.sorteio_id_especial,original);
        assert.equal(JSON.parse(sale.cartelas_json).every(c=>c.s_id===original),true);
        assert.equal(h.removed,1);
    }
});
test('Pix antigo sem identificador fica pendente; registro no pagamento permite concluir',async()=>{
    const blocked=fixture({savedId:null});
    await blocked.run();
    assert.equal(blocked.status,500);assert.equal(blocked.sales.size,0);assert.equal(blocked.removed,0);
    const recovered=fixture({savedId:null,metadataId:original});
    await recovered.run();
    assert.equal(recovered.status,200);
    assert.equal([...recovered.sales.values()][0].sorteio_id_especial,original);
});
test('repetição de venda especial já concluída não precisa adivinhar identificador nem recria cartelas',async()=>{
    const h=fixture({savedId:null,existing:true});
    await h.run();
    assert.equal(h.status,200);assert.equal(h.sales.size,1);assert.equal(h.removed,1);
});
test('checkout captura identificador antes da API e ignora campo enviado pelo navegador',async()=>{
    const handlers={},saved=[],bodies=[];
    const ctx={
        Especial:{findById:id=>({lean:async()=>({_id:id,nome:"Especial",datahora:original,valor:1000,preco:10,vendas_ativas:true,status:"agendado"})})},
        podeVenderEspecial:()=>true,
        comProtecaoRegular: fn=>fn(), mesmaOferta: require('../lib/meta-linha').mesmaOferta,
        rodadaVenda:()=>500, ofertaRodada:()=>({linha:100,cheia:500}), PREMIO_LINHA:100, PREMIO_CHEIA:500,
        gerarCartelaRegular:id=>({s_id:id,c_id:'regular'}),
        comProtecaoEspecial: require('../lib/proteger-especial-vendido').comProtecaoEspecial,
        hashAcesso: require('../lib/acesso-cartelas').hashAcesso,
        socket:{id:'socket',on:(event,fn)=>{handlers[event]=fn;}},
        process:{env:{BASE_URL:'https://example.test'}},mpClient:{}, clienteMP:async()=>({payment:new ctx.Payment(),contaId:'42',contexto:{}}), conferirRecebedor:()=>{},PRECO_CARTELA_ESPECIAL_ATUAL:'10.00',
        SORTEIO_ESPECIAL_DATAHORA:original,validarIdentificadorEspecial,congelarPrecoPix,
        Payment:class{async create({body}){
            bodies.push(body);ctx.SORTEIO_ESPECIAL_DATAHORA=alterado;
            return {id:123,point_of_interaction:{transaction_data:{qr_code:'copy',qr_code_base64:'image'}}};
        }},
        PagamentoPendente:{updateOne:async(q,doc)=>saved.push(doc)},
        Cambista:{findOne:async()=>null},console:{error(){}}
    };
    const a=source.indexOf("    socket.on('criarPagamentoEspecial',");
    vm.runInNewContext(source.slice(a,source.indexOf("    socket.on('checarMeuPagamento',",a)),ctx);
    let result;
    await handlers.criarPagamentoEspecial({especialId:original,ofertaEspecial:{valor:1000,preco:10,datahora:original},oferta:{linha:100,cheia:500},acessoToken:'a'.repeat(64),nome:'Comprador',telefone:'69999999999',quantidade:2,
        sorteio_id_especial:'falso'},r=>{result=r;});
    assert.equal(result.success,true);
    assert.equal(saved[0].sorteio_id_especial,original);
    assert.equal(saved[0].mp_conta_id,'42');
    assert.equal(bodies[0].metadata.sorteio_id_especial,original);
    assert.equal(saved[0].valor_total_centavos,2000);
});
test('compras regulares mantêm o fluxo da rodada regular',async()=>{
    const h=fixture({savedId:null,tipo:'regular'});
    await h.run();
    const sale=[...h.sales.values()][0];
    assert.equal(h.status,200);assert.equal(sale.tipo_sorteio,'regular');
    assert.equal(sale.sorteio_id,500);assert.equal(sale.sorteio_id_especial,undefined);
});


test('Pix confirmado após início do especial é registrado para conferência, sem entrar em outra rodada', async()=>{
 const h=fixture({specialStatus:'em_andamento'});await h.run();
 const sale=[...h.sales.values()][0];assert.equal(h.status,200);assert.equal(sale.especial_atrasado,true);
 assert.equal(sale.sorteio_id_especial,original);assert.equal(h.removed,1);
});
