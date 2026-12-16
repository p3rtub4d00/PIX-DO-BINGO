const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { codigoManual, vincularManual } = require('../lib/acesso-manual');
const { consultarCartelasManuais } = require('../lib/consultar-cartelas-manuais');
const acesso = require('../lib/acesso-cartelas');
const fonte = fs.readFileSync(require.resolve('../server'), 'utf8');
const telefone = '11912345678', token = 'a'.repeat(64);
function compra() {
    return { _id:'1'.repeat(24), id:'1'.repeat(24), telefone:'+55 (11) 91234-5678',
        manual_pedido_hash:'c'.repeat(64), tipo_venda:'Manual', tipo_sorteio:'regular',
        sorteio_id:45, quantidade_cartelas:1, cartelas_json:JSON.stringify([
            {c_id:'abc',s_id:45,data:Array.from({length:5},(_,i)=>
                Array.from({length:5},(_,j)=>i===2&&j===2?'FREE':i*5+j+1))}]) };
}
test('código da reimpressão vincula só a venda correta ao aparelho e não altera cartelas',async()=>{
    const doc=compra(), antes=doc.cartelas_json;
    const Venda={
        findById:()=>({select:()=>doc}),
        find:q=>({select:()=>({lean:()=>q.telefone.test(doc.telefone) &&
            q.tipo_venda===doc.tipo_venda && q.sorteio_id.$gte<=doc.sorteio_id ? [doc]:[]})}),
        updateOne(q,op){
            assert.equal(q._id,doc._id);
            if(!q.$or.some(c=>c.acesso_hash == doc.acesso_hash)) return {matchedCount:0};
            Object.assign(doc,op.$set);return {matchedCount:1};
        }
    };
    const reimpresso=await consultarCartelasManuais({Venda,id:doc._id});
    assert.equal(reimpresso.codigoManual,codigoManual(doc));
    assert.match(reimpresso.codigoManual,/^[A-F0-9]{4}(-[A-F0-9]{4}){3}$/);
    const dados={telefone,acessoToken:token,codigo:reimpresso.codigoManual.toLowerCase()};
    for(const invalido of [{codigo:'0'.repeat(16)},{telefone:'11912345679'},{acessoToken:''}])
        assert.equal(await vincularManual(Venda,{...dados,...invalido},45),false);
    assert.equal(await vincularManual(Venda,dados,51),false);
    assert.equal(await vincularManual(Venda,dados,45),true);
    assert.equal(await vincularManual(Venda,dados,45),true);
    assert.equal(await vincularManual(Venda,{...dados,acessoToken:'b'.repeat(64)},45),false);
    assert.equal(acesso.podeAcessarVenda(doc,token),true);
    assert.equal((await consultarCartelasManuais({Venda,id:doc._id})).codigoManual,null);
    assert.equal(doc.cartelas_json,antes);
});

test('telefone libera cartela manual sem código e permite abrir a sala com o mesmo token',async()=>{
    const doc=compra(), digital={...compra(),_id:'2'.repeat(24),id:'2'.repeat(24),tipo_venda:'Online'};
    const antes=doc.cartelas_json;
    let buscar;
    const ctx={ ...acesso, numeroDoSorteio:45, estadoJogo:'JOGANDO_LINHA',
        sorteioEspecialEmAndamento:false, formatarDataBR:()=>'', socket:{on:(_,fn)=>buscar=fn},
        Venda:{
            updateMany(q,u){
                assert.equal(q.tipo_venda,'Manual');assert.equal(q.tipo_sorteio,'regular');
                for(const v of [doc,digital]) if(q.telefone.test(v.telefone)&&q.tipo_venda===v.tipo_venda) {
                    v.acessos_hashes=[...new Set([...(v.acessos_hashes||[]),u.$addToSet.acessos_hashes])];
                }
            },
            find:q=>({sort:()=>({limit:()=>[doc,digital].filter(v=>q.telefone.test(v.telefone)&&
                acesso.podeAcessarVenda(v,ctx.tokenConsulta)&&q.$or.some(f=>
                    (!f.tipo_venda||f.tipo_venda===v.tipo_venda)&&f.tipo_sorteio===v.tipo_sorteio&&
                    (!f.sorteio_id||(typeof f.sorteio_id==='object'?v.sorteio_id>=f.sorteio_id.$gte:v.sorteio_id===f.sorteio_id))))})})
        }};
    const a=fonte.indexOf("socket.on('buscarCartelasPorTelefone'");
    vm.runInNewContext(fonte.slice(a,fonte.indexOf("socket.on('checarMeusPremios'",a)),ctx);
    async function consultar(numero=telefone,acessoToken=token){
        ctx.tokenConsulta=acessoToken;let resposta;
        await buscar({telefone:numero,acessoToken},r=>resposta=r);return resposta;
    }
    assert.equal((await consultar('11999999999')).vendas.length,0);
    assert.equal(acesso.podeAcessarVenda(doc,token),false);
    const resultado=await consultar('+55 (11) 91234-5678');
    assert.equal(resultado.vendas.length,1);assert.equal(resultado.vendas[0].id,doc.id);
    assert.equal(resultado.vendas[0].emAndamento,true);assert.equal(resultado.proximoSorteioId,46);
    assert.equal(acesso.podeAcessarVenda(doc,token),true);assert.equal(acesso.podeAcessarVenda(digital,token),false);
    assert.equal((await consultar(telefone,'')).success,false);
    assert.equal((await consultar(telefone,'b'.repeat(64))).vendas.length,1);
    ctx.numeroDoSorteio=100;
    assert.equal((await consultar()).vendas.length,1);
    assert.equal(doc.cartelas_json,antes);
    let abrir;const eventos=[];
    const sala={...acesso,Venda:{findById:async()=>doc},lerCartelasDaVenda:v=>JSON.parse(v.cartelas_json),
        socket:{data:{},on:(_,fn)=>abrir=fn,emit:(nome,dados)=>eventos.push({nome,dados})}};
    const inicio=fonte.indexOf("socket.on('buscarMinhasCartelas'");
    vm.runInNewContext(fonte.slice(inicio,fonte.indexOf('// A participação usa exclusivamente',inicio)),sala);
    await abrir({vendaId:doc.id,acessoToken:token});
    assert.equal(eventos.at(-1).nome,'cartelasEncontradas');
    assert.equal(eventos.at(-1).dados.cartelas[0].c_id,'abc');
    await abrir({vendaId:doc.id,acessoToken:'c'.repeat(64)});
    assert.equal(eventos.at(-1).nome,'cartelasNaoEncontradas');
});
