const {test}=require('node:test'), assert=require('node:assert/strict');
const {validarEspecial,publicos,podeVender,criarGestorEspeciais}=require('../lib/especiais-agendados');
const body=(p={})=>({nome:'Especial Natal',datahora:'2099-12-25T20:00',valor:50000,preco:2,vendas_ativas:true,...p});
function fixture(initial=[],sold=false,pending=false){
 const docs=new Map(initial.map(x=>[x._id,{...x}]));
 const matches=(x,q)=>Object.entries(q).every(([k,v])=>v&&typeof v==='object'&&'$ne'in v?x[k]!==v.$ne:x[k]===v);
 const Especial={findById:id=>({lean:async()=>docs.get(id)||null}),find:q=>({lean:async()=>[...docs.values()].filter(x=>matches(x,q))}),countDocuments:async q=>[...docs.values()].filter(x=>matches(x,q)).length,create:async d=>{docs.set(d._id,d);return d},findOneAndUpdate:async(q,u)=>{const d=[...docs.values()].find(x=>matches(x,q));if(!d)return null;Object.assign(d,u.$set);d.revisao+=u.$inc.revisao;return d},deleteOne:async q=>{const d=[...docs.values()].find(x=>matches(x,q));if(d)docs.delete(d._id)}};
 return {docs,gestor:criarGestorEspeciais({Especial,Venda:{exists:async()=>sold},PagamentoPendente:{exists:async()=>pending}})};
}
test('valida datas reais UTC−4 e rejeita valores inválidos',()=>{
 assert.equal(validarEspecial(body()).preco,2);
 for(const b of [body({datahora:'2099-02-30T20:00'}),body({datahora:'2020-12-25T20:00'}),body({preco:0}),body({valor:Infinity}),body({preco:0.001}),body({nome:' '}),body({vendas_ativas:'true'})])assert.throws(()=>validarEspecial(b));
});
test('lista apenas especiais futuros com vendas abertas e mantém preços individuais',()=>{
 const a={_id:'a',...body(),status:'agendado'},b={...a,_id:'b',datahora:'2099-01-01T19:00',preco:0.5,valor:100};
 const lista=publicos([a,b,{...a,_id:'c',vendas_ativas:false},{...a,_id:'d',status:'concluido'},{...a,_id:'e',suspenso:true}]);
 assert.deepEqual(lista.map(x=>x.id),['b','a']);assert.equal(lista[0].preco,0.5);assert.equal(lista[1].valor,50000);
 assert.equal(podeVender({...a,datahora:'2020-01-01T00:00'}),false);
});
test('cadastra vários especiais independentes e bloqueia horários iguais',async()=>{
 const h=fixture(),a=await h.gestor.salvar(body()),b=await h.gestor.salvar(body({nome:'Ano novo',datahora:'2099-12-31T20:00'}));
 assert.notEqual(a._id,b._id);assert.equal(h.docs.size,2);await assert.rejects(h.gestor.salvar(body({datahora:'2099-12-25T20:00:00'})),/horário/);
});
test('preserva data e valores com compras ou Pix, mas permite fechar vendas',async()=>{
 for(const pending of [false,true]){
 const h=fixture([{_id:'a',...body(),status:'agendado',revisao:1}],!pending,pending);
 for(const patch of [{valor:1},{preco:0.25},{datahora:'2099-12-26T20:00'}])await assert.rejects(h.gestor.salvar(body({...patch,revisao:1}),'a'),/preservados/);
 await h.gestor.salvar(body({vendas_ativas:false,revisao:1}),'a');assert.equal(h.docs.get('a').vendas_ativas,false);await assert.rejects(h.gestor.excluir('a'),/compras nem Pix/);
 }
});
test('não sobrescreve edição concorrente nem sorteio iniciado',async()=>{
 const h=fixture([{_id:'a',...body(),status:'agendado',revisao:2}]);await assert.rejects(h.gestor.salvar(body({revisao:1}),'a'),/outra janela/);
 h.docs.get('a').status='em_andamento';await assert.rejects(h.gestor.salvar(body({revisao:2}),'a'),/começou/);
});
test('exclui somente especial sem vínculo e preserva histórico',async()=>{
 const h=fixture([{_id:'a',...body(),status:'agendado',revisao:1},{_id:'b',...body(),status:'concluido',revisao:1}]);await h.gestor.excluir('a');assert.equal(h.docs.has('a'),false);assert.equal(h.docs.has('b'),true);await assert.rejects(h.gestor.excluir('b'),/agendados/);
});
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
test('agendador aguarda rodada regular e inicia somente o especial vencido mais antigo',async()=>{
 const started=[],now=Date.now();const especiais=[{_id:'antigo',datahora:'2020-01-01T20:00'},{_id:'futuro',datahora:'2099-01-01T20:00'}];
 const ctx={estadoJogo:'JOGANDO_LINHA',sorteioEspecialEmAndamento:false,comProtecaoRegular:f=>f(),comProtecaoEspecial:f=>f(),Especial:{find:()=>({sort:()=>({lean:async()=>especiais})})},instanteEspecial:e=>Date.parse(e.datahora+'-04:00'),iniciarSorteioEspecial:async e=>{started.push(e._id);ctx.sorteioEspecialEmAndamento=true}};
 vm.runInNewContext(source.slice(source.indexOf('async function verificarSorteioEspecial()'),source.indexOf('async function iniciarSorteioEspecial(')),ctx);
 await ctx.verificarSorteioEspecial();assert.equal(started.length,0);
 ctx.estadoJogo='ESPERANDO';await ctx.verificarSorteioEspecial();assert.deepEqual(started,['antigo']);
 await ctx.verificarSorteioEspecial();assert.equal(started.length,1);
});
test('legado conserva identificador das cartelas e migração não recria especial concluído',async()=>{
 let marker=false;const docs=new Map(),writes=[];
 const configs=[{chave:'sorteio_especial_datahora',valor:'2026-12-25T20:00'},{chave:'sorteio_especial_ativo',valor:'true'},{chave:'sorteio_especial_valor',valor:'50000'},{chave:'sorteio_especial_preco_cartela',valor:'2'}];
 const ctx={Config:{findOne:async()=>marker?{}:null,find:async()=>configs,updateOne:async()=>{marker=true}},Especial:{updateOne:async(q,u)=>{writes.push(q);if(!docs.has(q._id))docs.set(q._id,u.$setOnInsert)}}};
 vm.runInNewContext(source.slice(source.indexOf('async function migrarEspecialLegado('),source.indexOf('function configsPublicas(')),ctx);
 await ctx.migrarEspecialLegado(null);assert.equal(writes[0]._id,'2026-12-25T20:00');assert.equal(docs.get(writes[0]._id).valor,50000);
 docs.get(writes[0]._id).status='concluido';await ctx.migrarEspecialLegado(null);assert.equal(writes.length,1);assert.equal(docs.get(writes[0]._id).status,'concluido');
});
test('especial inicia com participantes da própria compra e exige checkpoint antes de sortear',async()=>{
 for(const fail of [false,true]){
 const writes=[],events=[],intervals=[];const especial={_id:'esp2',nome:'Ano Novo',valor:1000};
 const originalPlayers={regular:{nome:'Regular'}};
 const ctx={Venda:{find:async q=>{assert.equal(q.sorteio_id_especial,'esp2');assert.equal(q.especial_atrasado.$ne,true);return [{_id:'v2',nome_jogador:'Comprador',cartelas_json:JSON.stringify([{s_id:'esp2',c_id:'c2'}])}]}},MIN_BOTS_ATUAL:0,MAX_BOTS_ATUAL:0,prepararOferta:async()=>{},numeroDoSorteio:500,participantesVirtuais:()=>[],jogadores:originalPlayers,estadoJogo:'ESPERANDO',numerosDisponiveis:[],numerosSorteados:[],pausaLinhaAte:0,anuncioLinhaAtual:null,SORTEIO_ESPECIAL_DATAHORA:'',Especial:{findOneAndUpdate:async(q,u)=>{writes.push(u);return {}},updateOne:async(q,u)=>writes.push(u)},sorteioEspecialEmAndamento:false,especialEmCurso:null,sorteioComPremioLinhaAutomatico:null,premioLinhaForcado:null,salvarEstadoJogo:async opts=>{assert.equal(opts.obrigatorio,true);if(fail)throw Error('Falha no banco')},atualizarListaEspeciais:async()=>{},emitirOfertas:async()=>{},io:{emit:(n,d)=>events.push(n)},getContagemJogadores:()=>({total:1}),intervaloSorteio:null,sortearNumero(){},TEMPO_ENTRE_NUMEROS:5000,setInterval:(f,ms)=>{intervals.push(ms);return 1},clearInterval(){},console};
 vm.runInNewContext(source.slice(source.indexOf('async function iniciarSorteioEspecial('),source.indexOf('// --- FUNÇÃO CORRIGIDA: LÊ DO BANCO')),ctx);
 if(fail){await assert.rejects(ctx.iniciarSorteioEspecial(especial));assert.equal(ctx.jogadores,originalPlayers);assert.equal(ctx.estadoJogo,'ESPERANDO');assert.equal(intervals.length,0);assert.equal(events.length,0);assert.equal(writes.at(-1).$set.status,'agendado');}
 else{await ctx.iniciarSorteioEspecial(especial);assert.equal(ctx.especialEmCurso.valor,1000);assert.equal(Object.keys(ctx.jogadores).length,1);assert.equal(ctx.jogadores.especial_v2.cartelas[0].s_id,'esp2');assert.equal(intervals.length,1);assert.equal(ctx.sorteioEspecialEmAndamento,true);}
 }
});
