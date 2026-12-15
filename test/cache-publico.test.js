const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','public/sw.js'),'utf8');
const origin='https://pix-do-bingo.example';
const current=source.match(/const CACHE_NAME = '([^']+)'/)[1];
function response(body='public',{status=200,headers={},type='basic',redirected=false}={}) {
    const r=new Response(body,{status,headers});
    Object.defineProperty(r,'type',{value:type});
    Object.defineProperty(r,'redirected',{value:redirected});
    return r;
}
function setup(network=async()=>response()) {
    const handlers={},storage=new Map(),calls=[],puts=[],reads=[],lifecycle=[];
    const key=input=>typeof input==='string'?input:input.url;
    const getCache=name=>{
        if(!storage.has(name)) storage.set(name,new Map());
        const data=storage.get(name);
        return {
            put:async(request,res)=>{puts.push(key(request));data.set(key(request),res);},
            match:async request=>{reads.push(key(request));return data.get(key(request));},
            keys:async()=>[...data.keys()].map(url=>new Request(url)),
            delete:async request=>data.delete(key(request))
        };
    };
    const ctx={
        URL,Request,Response,
        self:{location:{origin},addEventListener:(name,fn)=>{handlers[name]=fn;},
            skipWaiting:async()=>lifecycle.push('skipWaiting'),
            clients:{claim:async()=>lifecycle.push('claim')}},
        caches:{open:async name=>getCache(name),keys:async()=>[...storage.keys()],
            delete:async name=>{lifecycle.push('delete:'+name);return storage.delete(name);}},
        fetch:async(request,options)=>{calls.push({url:key(request),options});return network(request,options);},
        console
    };
    vm.runInNewContext(source,ctx);
    return {ctx,storage,calls,puts,reads,lifecycle,
        async request(url,options={}) {
            const req=new Request(new URL(url,origin),options),pending=[];
            let result;
            handlers.fetch({request:req,respondWith:value=>{result=value;},waitUntil:p=>pending.push(p)});
            if(!result) return {handled:false};
            const res=await result;
            await Promise.all(pending);
            return {handled:true,response:res};
        },
        async event(name) {
            const pending=[];
            handlers[name]({waitUntil:p=>pending.push(p)});
            await Promise.all(pending);
        }
    };
}
test('arquivo público usa rede primeiro e pode ser armazenado',async()=>{
    const h=setup();const r=await h.request('/style.css');
    assert.equal(await r.response.text(),'public');
    assert.deepEqual(h.puts,[origin+'/style.css']);
});
test('offline serve somente arquivo público do cache atual',async()=>{
    const h=setup(async()=>{throw Error('offline');});
    h.storage.set(current,new Map([[origin+'/style.css',response('cached-public')]]));
    const r=await h.request('/style.css');assert.equal(await r.response.text(),'cached-public');
    h.storage.get(current).clear();
    h.storage.set('old',new Map([[origin+'/style.css',response('old')]]));
    const absent=await h.request('/style.css');assert.equal(absent.response.type,'error');
});
test('APIs e áreas privadas usam rede sem cache HTTP e não gravam cache do PWA',async()=>{
    const h=setup();
    for(const url of ['/api/minhas-cartelas/123','/admin/api/vendas','/cambista/meu-status',
        '/master/api/tenants','/admin/login.html','/api/fake.js']) {
        await h.request(url);
        assert.equal(h.calls.at(-1).options.cache,'no-store');
    }
    assert.equal(h.puts.length,0);assert.equal(h.reads.length,0);assert.equal(h.storage.size,0);
});
test('offline não recupera dados privados nem mesmo se existirem em caches antigos',async()=>{
    const h=setup(async()=>{throw Error('offline');});
    h.storage.set('old',new Map([[origin+'/admin/api/vendas',response('private-old')]]));
    await assert.rejects(h.request('/admin/api/vendas'),/offline/);
    assert.equal(h.reads.length,0);assert.equal(h.puts.length,0);
});
test('URLs com parâmetros da compra ou tokens ficam fora do cache',async()=>{
    const h=setup();
    for(const url of ['/jogo.html?vendaId=123','/espera.html?token=secret','/style.css?v=1']) {
        await h.request(url);
        assert.equal(h.calls.at(-1).options.cache,'no-store');
    }
    assert.equal(h.puts.length,0);assert.equal(h.reads.length,0);
});
test('POST, Socket.IO e origens externas continuam sem interceptação',async()=>{
    const h=setup();
    assert.equal((await h.request('/webhook-mercadopago',{method:'POST'})).handled,false);
    assert.equal((await h.request('/socket.io/?EIO=4&transport=polling')).handled,false);
    assert.equal((await h.request('https://outside.example/style.css')).handled,false);
    assert.equal(h.calls.length,0);
});
test('respostas privadas, no-store, redirecionadas, opacas e erros não são armazenados',async()=>{
    for(const options of [{headers:{'cache-control':'private, max-age=0'}},
        {headers:{'cache-control':'no-store'}},{redirected:true},{type:'opaque'},{status:403}]) {
        const h=setup(async()=>response('not-cacheable',options));
        await h.request('/style.css');assert.equal(h.puts.length,0);
    }
});
test('ativação remove caches antigos e entradas privadas antes de controlar as páginas',async()=>{
    const h=setup();
    h.storage.set('pix-do-bingo-empates-v26',new Map([[origin+'/api/minhas-cartelas/123',response('private')]]));
    h.storage.set(current,new Map([[origin+'/style.css',response('public')],
        [origin+'/admin/api/vendas',response('private')]]));
    await h.event('activate');
    assert.equal(h.storage.has('pix-do-bingo-empates-v26'),false);
    assert.equal(h.storage.get(current).has(origin+'/admin/api/vendas'),false);
    assert.equal(h.storage.get(current).has(origin+'/style.css'),true);
    assert.equal(h.lifecycle.at(-1),'claim');
});
test('instalação pré-carrega apenas arquivos públicos sem cookies',async()=>{
    const h=setup();await h.event('install');
    assert.ok(h.puts.includes(origin+'/'));
    assert.ok(h.puts.includes(origin+'/jogo.js'));
    assert.equal(h.puts.some(url=>url.includes('/api/')||url.includes('/admin/')),false);
    for(const call of h.calls) {
        assert.equal(call.options.credentials,'omit');
        assert.equal(call.options.cache,'no-store');
    }
});
test('requisição parcial de vídeo não recebe arquivo inteiro do cache',async()=>{
    const h=setup();await h.request('/imagens/anuncio-video.mp4',{headers:{Range:'bytes=0-100'}});
    assert.equal(h.puts.length,0);assert.equal(h.reads.length,0);
});
test('servidor também impede cache HTTP das áreas privadas e preserva arquivos públicos',()=>{
    const server=fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
    const a=server.indexOf('// Não permite cache HTTP');
    const b=server.indexOf('// Webhook',a);
    let handler;vm.runInNewContext(server.slice(a,b),{app:{use:fn=>{handler=fn;}}});
    for(const url of ['/api/minhas-cartelas/123','/admin/api/vendas','/ADMIN/login.html','/cambista/meu-status','/master/login.html']) {
        const headers={};let next=false;
        handler({path:url},{set:(k,v)=>{headers[k]=v;}},()=>{next=true;});
        assert.equal(headers['Cache-Control'],'no-store');assert.equal(next,true);
    }
    const headers={};
    handler({path:'/style.css'},{set:(k,v)=>{headers[k]=v;}},()=>{});
    assert.equal(headers['Cache-Control'],undefined);
});

