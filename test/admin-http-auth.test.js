const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
const start=source.indexOf('function checkAdmin(');
const end=source.indexOf("\napp.get(",start);
assert.ok(start>=0&&end>start);
const ctx={};vm.runInNewContext(source.slice(start,end),ctx);
function request(patch={}) {
    const req={method:'GET',path:'/admin/premios-e-preco',headers:{},session:{},...patch};
    const result={next:0,status:null,body:null,redirect:null};
    const res={
        status:code=>{result.status=code;return res;},
        json:body=>{result.body=body;},
        redirect:url=>{result.redirect=url;}
    };
    assert.doesNotThrow(()=>ctx.checkAdmin(req,res,()=>{result.next++;}));
    return result;
}
test('sessão administrativa válida passa uma única vez sem responder',()=>{
    const r=request({session:{isAdmin:true},headers:undefined});
    assert.equal(r.next,1);assert.equal(r.body,null);assert.equal(r.redirect,null);
});
test('navegação sem Accept nem sessão encaminha ao login sem erro',()=>{
    for(const patch of [{},{headers:undefined},{session:undefined},{headers:{accept:''}}]) {
        const r=request(patch);
        assert.equal(r.next,0);assert.equal(r.redirect,'/admin/login.html');
    }
});
test('requisição JSON ou XHR recebe 403 sem redirecionamento',()=>{
    for(const patch of [{headers:{accept:'application/json'}},{headers:{accept:'APPLICATION/JSON'}},
        {headers:{accept:'application/problem+json'}},{xhr:true}]) {
        const r=request(patch);
        assert.equal(r.status,403);assert.equal(r.body.success,false);
        assert.equal(r.redirect,null);assert.equal(r.next,0);
    }
});
test('rotas de dados sem Accept recebem 403, inclusive Publicidade',()=>{
    for(const route of ['/admin/api/vendas','/admin/api/vencedores','/admin/ads/list','/ADMIN/api/vendas']) {
        const r=request({path:route});
        assert.equal(r.status,403);assert.equal(r.redirect,null);
    }
});
test('operações sem autenticação são bloqueadas mesmo sem Accept',()=>{
    for(const method of ['POST','PUT','PATCH','DELETE']) {
        const r=request({method});
        assert.equal(r.status,403);assert.equal(r.next,0);
    }
});
test('navegação HTML e HEAD mantêm encaminhamento ao login',()=>{
    for(const method of ['GET','HEAD']) {
        const r=request({method,headers:{accept:'text/html,application/xhtml+xml'}});
        assert.equal(r.redirect,'/admin/login.html');assert.equal(r.status,null);
    }
});
test('sessão de cambista e valores inválidos não autorizam acesso administrativo',()=>{
    for(const session of [{isCambista:true},{isAdmin:false},{isAdmin:'true'},{isAdmin:1},null]) {
        const r=request({session,path:'/admin/api/vendas'});
        assert.equal(r.status,403);assert.equal(r.next,0);
    }
});
test('Accept vazio ou malformado nunca causa erro interno',()=>{
    for(const accept of [null,undefined,[],{},123]) {
        const r=request({headers:{accept}});
        assert.equal(r.redirect,'/admin/login.html');
    }
});
