const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');
const session = require('express-session');
const { sairAdmin } = require('../lib/logout-admin');
const source = fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8');
const scope = {};
const a = source.indexOf('function checkAdmin(');
vm.runInNewContext(source.slice(a,source.indexOf('\napp.get(',a)),scope);
const b = source.indexOf('async function socketTemSessaoAdmin(');
vm.runInNewContext(source.slice(b,source.indexOf('// IO Connection',b)),scope);
async function fixture(t) {
    const app=express(),store=new session.MemoryStore();
    let lastRequest;
    app.use(session({secret:'isolated-test-session-secret',resave:false,saveUninitialized:false,
        store,cookie:{maxAge:60000}}));
    // Login fictício existe somente neste servidor de teste local.
    app.post('/test/login',(req,res)=>{req.session.isAdmin=true;lastRequest=req;res.json({success:true});});
    app.get('/test/private',scope.checkAdmin,(req,res)=>res.json({success:true}));
    app.get('/admin/logout',sairAdmin);app.post('/admin/logout',sairAdmin);
    const server=app.listen(0,'127.0.0.1');
    await new Promise(resolve=>server.once('listening',resolve));
    t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
    const base='http://127.0.0.1:'+server.address().port;
    return {store,get lastRequest(){return lastRequest;},
        async login() {
            const res=await fetch(base+'/test/login',{method:'POST'});
            assert.equal(res.status,200);
            await res.text();
            return res.headers.get('set-cookie').split(';')[0];
        },
        request:(url,cookie,method='GET')=>fetch(base+url,{
            method,redirect:'manual',headers:{Accept:'application/json',...(cookie?{Cookie:cookie}:{})}
        })
    };
}
test('GET Sair destrói sessão e invalida acesso HTTP e consulta Socket.IO',async t=>{
    const h=await fixture(t),cookie=await h.login();
    const socket={request:h.lastRequest};
    assert.equal(await scope.socketTemSessaoAdmin(socket),true);
    const before=await h.request('/test/private',cookie);assert.equal(before.status,200);await before.text();
    const logout=await h.request('/admin/logout',cookie);
    assert.equal(logout.status,303);
    assert.equal(logout.headers.get('location'),'/admin/login.html');
    assert.match(logout.headers.get('set-cookie'),/^connect\.sid=;.*Path=\//);
    await logout.text();
    const after=await h.request('/test/private',cookie);assert.equal(after.status,403);await after.text();
    assert.equal(await scope.socketTemSessaoAdmin(socket),false);
});
test('POST Sair funciona e chamadas repetidas sem sessão continuam válidas',async t=>{
    const h=await fixture(t),cookie=await h.login();
    const logout=await h.request('/admin/logout',cookie,'POST');
    assert.equal(logout.status,303);await logout.text();
    const repeated=await h.request('/admin/logout',cookie);
    assert.equal(repeated.status,303);await repeated.text();
    const anonymous=await h.request('/admin/logout');
    assert.equal(anonymous.status,303);await anonymous.text();
});
test('logout encerra somente a sessão solicitada',async t=>{
    const h=await fixture(t),first=await h.login(),second=await h.login();
    const logout=await h.request('/admin/logout',first);await logout.text();
    const result=await h.request('/test/private',second);
    assert.equal(result.status,200);await result.text();
});
test('falha ao apagar sessão não informa saída concluída nem apaga o cookie',async t=>{
    const h=await fixture(t),cookie=await h.login();
    h.store.destroy=(sid,callback)=>callback(Error('Falha simulada no armazenamento'));
    const log=mock.method(console,'error',()=>{});
    try {
        const result=await h.request('/admin/logout',cookie);
        assert.equal(result.status,503);
        assert.equal(result.headers.get('location'),null);
        assert.equal(result.headers.get('set-cookie'),null);
        assert.equal((await result.json()).success,false);
    } finally { log.mock.restore(); }
});
test('redirecionamento espera confirmação de exclusão da sessão',()=>{
    let callback;
    const effects=[];
    sairAdmin({session:{destroy:fn=>{callback=fn;}}},{
        clearCookie:(name,options)=>effects.push(['cookie',name,options.path]),
        redirect:(code,url)=>effects.push(['redirect',code,url])
    });
    assert.equal(effects.length,0);
    callback();
    assert.deepEqual(effects,[['cookie','connect.sid','/'],['redirect',303,'/admin/login.html']]);
});
test('sessão ausente também limpa cookie e encaminha para o login',()=>{
    const effects=[];
    sairAdmin({},{
        clearCookie:()=>effects.push('clear'),
        redirect:(code,url)=>effects.push([code,url])
    });
    assert.deepEqual(effects,['clear',[303,'/admin/login.html']]);
});
