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

test('consulta manual exige o aparelho autorizado, inclui +55 e mantém entrada durante o jogo',async()=>{
    const doc=compra();
    let buscar, aprovado=false;
    const ctx={ ...acesso, numeroDoSorteio:45, estadoJogo:'JOGANDO_LINHA',
        sorteioEspecialEmAndamento:false, formatarDataBR:()=>'', socket:{on:(_,fn)=>buscar=fn},
        SolicitacaoAcesso:{exists:q=>aprovado && q.estado==='aprovado' && q.telefone===telefone &&
            q.token_hash===acesso.hashAcesso(token) && !!q.expira_em.$gt},
        Venda:{
            updateMany(q,u){
                assert.ok(q.telefone.test(doc.telefone));assert.equal(q.tipo_venda,'Manual');
                doc.acessos_hashes=[u.$addToSet.acessos_hashes];
            },
            find:q=>({sort:()=>({limit:()=>q.telefone.test(doc.telefone) &&
                doc.acessos_hashes?.includes(q.$and[0].$or[1].acessos_hashes)?[doc]:[]})})
        }};
    const a=fonte.indexOf("socket.on('buscarCartelasPorTelefone'");
    vm.runInNewContext(fonte.slice(a,fonte.indexOf("socket.on('checarMeusPremios'",a)),ctx);
    async function consultar(acessoToken){
        let resposta;
        await buscar({telefone:'+55 '+telefone,acessoToken},r=>resposta=r);
        return resposta;
    }
    assert.equal((await consultar(token)).vendas.length,0);
    aprovado=true;
    const resultado=await consultar(token);
    assert.equal(resultado.vendas[0].emAndamento,true);
    assert.equal(resultado.proximoSorteioId,46);
    assert.equal((await consultar('b'.repeat(64))).vendas.length,0);
    assert.equal((await consultar('')).success,false);
});
