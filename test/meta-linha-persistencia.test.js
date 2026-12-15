const {test}=require('node:test');
const assert=require('node:assert/strict');
const {criarGestorMeta}=require('../lib/meta-linha');
test('meta configurada reserva apenas a próxima linha e preserva os valores',async()=>{
    const b=banco(), g=b.gestor();
    await g.inicializar([100],70,300);
    b.add({tipo_sorteio:'regular',sorteio_id:100,valor_total:199.99});
    const aberta=await g.preparar(101,200,70,300);
    b.add({tipo_sorteio:'regular',sorteio_id:101,valor_total:0.01});
    const exclusiva=await g.preparar(102,200,70,300);
    const seguinte=await g.preparar(103,200,70,300);
    assert.deepEqual([aberta,exclusiva,seguinte].map(o=>[o.linha,o.cheia,o.metaCentavos]),
        [[70,300,0],[70,300,20000],[70,300,0]]);
});
function banco() {
    let dados={controle:{},ofertas:{},vendas:[{tipo_sorteio:'regular',sorteio_id:99,valor_total:1000}]},fila=Promise.resolve(),falhar=false;
    const estado=session=>session?session.dados:dados;
    const query=fn=>({session:async s=>fn(s),lean:async()=>fn(),then:(resolve,reject)=>Promise.resolve().then(()=>fn()).then(resolve,reject)});
    const modelo=tipo=>({init:async()=>{},findById:id=>query(s=>estado(s)[tipo][id]),
        async create(docs,{session}){for(const d of docs){if(falhar&&tipo==='ofertas'){falhar=false;throw Error('falha ao salvar oferta');}if(estado(session)[tipo][d._id])throw Error('duplicado');estado(session)[tipo][d._id]={...d};}},
        async updateOne(f,u,{session}={}) {const map=estado(session)[tipo];if(!map[f._id])map[f._id]={_id:f._id,...u.$setOnInsert};for(const[k,v]of Object.entries(u.$inc||{}))map[f._id][k]=(map[f._id][k]||0)+v;Object.assign(map[f._id],u.$set||{});}
    });
    const Venda={aggregate:()=>query(s=>[{total:estado(s).vendas.filter(v=>v.tipo_sorteio==='regular').reduce((n,v)=>n+Math.round(v.valor_total*100),0)}]),
        exists:f=>query(s=>estado(s).vendas.some(v=>v.sorteio_id===f.sorteio_id&&v.tipo_sorteio===f.tipo_sorteio))};
    const Controle=modelo('controle'),Oferta=modelo('ofertas');
    const mongoose={startSession:async()=>({async withTransaction(fn){const executar=async()=>{this.dados=structuredClone(dados);await fn();dados=this.dados;};const t=fila.then(executar);fila=t.catch(()=>{});await t;},endSession:async()=>{}})};
    return {gestor:()=>criarGestorMeta({mongoose,Venda,Controle,Oferta}),get dados(){return dados;},add(v){dados.vendas.push(v);},falhar(){falhar=true;}};
}
test('persistência separa histórico e especiais e mantém saldo após reinício',async()=>{
    const b=banco();let g=b.gestor();await g.inicializar([100,101],100,250);
    assert.equal((await g.status(400)).saldo,0);
    b.add({tipo_sorteio:'especial_agendado',valor_total:900});
    b.add({tipo_sorteio:'regular',sorteio_id:101,valor_total:410});
    assert.equal((await g.preparar(102,400,100,250)).linha,100);
    assert.equal((await g.status(400)).saldo,10);
    g=b.gestor();await g.inicializar([102,103],999,999);
    assert.equal((await g.status(400)).saldo,10);
    assert.equal((await g.preparar(102,1,999,999)).linha,100);
    assert.equal((await g.status(400)).saldo,10);
});
test('concorrência reserva uma vez por rodada e preserva excedente em várias metas',async()=>{
    const b=banco(),g=b.gestor();await g.inicializar([100,101],100,250);
    b.add({tipo_sorteio:'regular',sorteio_id:101,valor_total:810});
    await Promise.all(Array.from({length:20},()=>g.preparar(102,400,100,250)));
    assert.equal((await g.status(400)).saldo,410);
    await Promise.all([g.preparar(103,400,100,250),g.preparar(104,400,100,250)]);
    assert.equal((await g.status(400)).saldo,10);
    assert.equal(Object.values(b.dados.ofertas).filter(o=>o.metaCentavos>0).length,2);
});
test('falha entre débito e oferta reverte a transação; repetição confirma uma vez',async()=>{
    const b=banco(),g=b.gestor();await g.inicializar([100],100,250);
    b.add({tipo_sorteio:'regular',sorteio_id:100,valor_total:400});b.falhar();
    await assert.rejects(g.preparar(101,400,100,250),/falha/);
    assert.equal((await g.status(400)).saldo,400);assert.equal(b.dados.ofertas['101'],undefined);
    await g.preparar(101,400,100,250);assert.equal((await g.status(400)).saldo,0);
});
test('rodada sem compradores devolve crédito uma única vez e rodada vendida preserva reserva',async()=>{
    const b=banco(),g=b.gestor();await g.inicializar([100],100,250);
    b.add({tipo_sorteio:'regular',sorteio_id:100,valor_total:800});await g.preparar(101,400,100,250);
    await Promise.all([g.devolverSemVendas(101),g.devolverSemVendas(101)]);
    assert.equal((await g.status(400)).saldo,800);
    await g.preparar(102,400,100,250);b.add({tipo_sorteio:'regular',sorteio_id:102,valor_total:1});
    await g.devolverSemVendas(102);assert.equal((await g.status(400)).saldo,401);
});
test('prêmio e preço da combinação ficam congelados na rodada após reinício e troca do modo',async()=>{
 const b=banco(),g=b.gestor();await g.inicializar([100],100,250);
 b.add({tipo_sorteio:'regular',sorteio_id:100,valor_total:400});
 const o=await g.preparar(101,400,50,100,{preco:0.25,nome:'Popular',perfil:'p'});
 assert.equal(o.preco,0.25);assert.equal(o.linha,50);assert.equal(o.cheia,100);
 const repetida=await b.gestor().preparar(101,400,100,250,{preco:0.5,nome:'Outro',perfil:'x'});
 assert.equal(repetida.preco,0.25);assert.equal(repetida.perfil,'p');assert.equal(repetida.cheia,100);
 const semMeta=await g.preparar(102,400,100,250,{preco:0.5});assert.equal(semMeta.linha,100);assert.equal(semMeta.metaCentavos,0);assert.equal(semMeta.preco,0.5);assert.equal(semMeta.linha_programada,100);
});
