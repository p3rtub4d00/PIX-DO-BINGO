const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
const {PADRAO,validarProgramacao,escolherConfiguracao,versaoProgramacao}=require('../lib/programacao-premios');
const perfis=[{id:'a',nome:'Rodada 50 centavos',linha:100,cheia:250,preco:0.50,ativo:true},{id:'b',nome:'Rodada 25 centavos',linha:50,cheia:100,preco:0.25,ativo:true},{id:'c',nome:'Desativada',linha:900,cheia:1000,preco:10,ativo:false}];
test('escolhe cada combinação ativa com um índice aleatório e permite repetição',()=>{
 const p=validarProgramacao({modo:'aleatorio',fixo:'',perfis});
 assert.equal(escolherConfiguracao(p,{},max=>{assert.equal(max,2);return 0;}).perfil,'a');
 assert.equal(escolherConfiguracao(p,{},()=>1).perfil,'b');
 assert.equal(escolherConfiguracao(p,{},()=>1).preco,0.25);
});
test('fixo repete o perfil escolhido e permite voltar aos valores padrão',()=>{
 const c=escolherConfiguracao(validarProgramacao({modo:'fixo',fixo:'b',perfis}),{});
 assert.equal(c.linha,50);assert.equal(c.cheia,100);assert.equal(c.preco,0.25);
 assert.equal(escolherConfiguracao(PADRAO,{linha:100,cheia:250,preco:0.5}).preco,0.5);
});
test('recusa aleatório vazio, duplicados, seleção inativa e dinheiro inválido',()=>{
 for(const p of [{modo:'aleatorio',perfis:[]},{modo:'fixo',fixo:'c',perfis},{modo:'x',perfis},
  {modo:'fixo',perfis:[perfis[0],perfis[0]]},...['',null,true,-1,0,0.001,'1e2',Infinity].map(preco=>({modo:'fixo',perfis:[{...perfis[0],preco}]}))]) assert.throws(()=>validarProgramacao(p),{status:400});
 assert.equal(validarProgramacao({modo:'fixo',perfis:[{...perfis[0],nome:'  Exemplo  ',preco:'0.25'}]}).perfis[0].nome,'Exemplo');
});
function fixture(){
 const source=fs.readFileSync(require('node:path').join(__dirname,'..','server.js'),'utf8');let doc=null,writes=0;const handlers={};const auth=()=>{};
 const ctx={PADRAO,validarProgramacao,versaoProgramacao,checkAdmin:auth,programacaoPremios:PADRAO,comProtecaoRegular:f=>f(),
  app:{get:(u,a,f)=>{assert.equal(a,auth);handlers.get=f;},put:(u,a,f)=>{assert.equal(a,auth);handlers.put=f;}},
  Config:{findOne:async()=>doc,create:async d=>{doc={_id:1,...d};writes++;},updateOne:async(q,u)=>{if(q.valor!==doc.valor)return{matchedCount:0,modifiedCount:0};doc.valor=u.$set.valor;writes++;return{matchedCount:1,modifiedCount:1};}}};
 vm.runInNewContext(source.slice(source.indexOf("app.get('/admin/api/programacao-premios'"),source.indexOf("app.get('/admin/premios-e-preco'")),ctx);
 const call=async(method,body)=>{const res={code:200,status(c){this.code=c;return this;},set(){},json(d){this.data=d;}};await handlers[method]({body},res);return res;};return{call,get writes(){return writes;},ctx};
}
test('API protege ambas as rotas e usa versão para evitar sobrescrever outra janela',async()=>{
 const h=fixture();const inicial=await h.call('get');assert.equal(inicial.data.programa.modo,'fixo');
 const r=await h.call('put',{versao:inicial.data.versao,programa:{modo:'aleatorio',fixo:'',perfis}});assert.equal(r.code,200);
 assert.equal((await h.call('get')).data.programa.perfis.length,3);
 const old=await h.call('put',{versao:inicial.data.versao,programa:{modo:'fixo',fixo:'a',perfis}});assert.equal(old.code,409);assert.equal(h.writes,1);
 const bad=await h.call('put',{versao:r.data.versao,programa:{modo:'aleatorio',perfis:[]}});assert.equal(bad.code,400);assert.equal(h.writes,1);
 const ok=await h.call('put',{versao:r.data.versao,programa:{modo:'fixo',fixo:'a',perfis}});assert.equal(ok.code,200);assert.equal(h.ctx.programacaoPremios.fixo,'a');
});
test('cotação rejeita preço alterado mesmo que os prêmios sejam iguais',()=>{
 const source=fs.readFileSync(require('node:path').join(__dirname,'..','server.js'),'utf8');const ctx={mesmaOferta:require('../lib/meta-linha').mesmaOferta};
 vm.runInNewContext(source.slice(source.indexOf('function mesmaCotacao('),source.indexOf('function rodadaVenda()')),ctx);
 assert.equal(ctx.mesmaCotacao({linha:100,cheia:250,preco:0.5},{linha:100,cheia:250,preco:0.25}),false);
 assert.equal(ctx.mesmaCotacao({linha:100,cheia:250},{linha:100,cheia:250,preco:0.25}),false);
 assert.equal(ctx.mesmaCotacao({linha:100,cheia:250,preco:0.25},{linha:100,cheia:250,preco:0.25}),true);
});
