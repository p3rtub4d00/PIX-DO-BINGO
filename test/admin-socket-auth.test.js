const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const helper = source.slice(source.indexOf('async function socketTemSessaoAdmin('), source.indexOf('// IO Connection'));
const handlerSource = source.slice(source.indexOf("    socket.on('getAdminStatus',"), source.indexOf("    socket.on('disconnect',"));
function setup({ role = true, expires = new Date(Date.now() + 60000), failReload = false, noSession = false, noRequest = false, onQuery } = {}) {
    const events = [];
    let handler, queries = 0, reloads = 0;
    const request = { session: null };
    function reload(cb) {
        reloads++;
        if (failReload) return cb(Error('session removed or store unavailable'));
        request.session = { isAdmin: role, cookie: { expires }, reload };
        cb();
    }
    if (!noSession) request.session = { isAdmin: role, cookie: { expires }, reload };
    const ctx = {
        socket: { request: noRequest ? undefined : request, connected: true,
            on: (event, fn) => { handler = fn; }, emit: (...args) => events.push(args) },
        getAdminStatusData: async () => {
            queries++;
            if (onQuery) await onQuery(ctx);
            return { receitaDoDia: 123, vendasProximoSorteio: { valor_total: 50 } };
        },
        console: { error() {} }
    };
    vm.runInNewContext(helper + handlerSource, ctx);
    return { ctx, events, call: payload => handler(payload), get queries() { return queries; }, get reloads() { return reloads; } };
}
test('administrador válido recebe dados após recarregar sessão', async () => {
    const h = setup(); await h.call();
    assert.equal(h.events[0][1].receitaDoDia,123);
    assert.equal(h.queries,1); assert.equal(h.reloads,2);
});
test('anônimo e cliente sem sessão não consultam dados financeiros', async () => {
    for (const options of [{ noSession:true }, { noRequest:true }, { role:false }, { role:undefined }]) {
        const h = setup(options.role === undefined && !options.noSession && !options.noRequest ? { role:null } : options);
        await h.call({ isAdmin:true });
        assert.equal(h.queries,0); assert.equal(typeof h.events[0][1].error,'string');
        assert.equal(h.events[0][1].receitaDoDia,undefined);
    }
});
test('papéis forjados com string ou número não autorizam acesso', async () => {
    for (const role of ['true',1,'admin']) {
        const h = setup({ role }); await h.call();
        assert.equal(h.queries,0);
    }
});
test('sessão expirada, sem prazo ou com prazo inválido é rejeitada', async () => {
    for (const expires of [new Date(Date.now()-1000),null,'invalid']) {
        const h = setup({ expires }); await h.call(); assert.equal(h.queries,0);
    }
});
test('sessão removida ou falha do banco bloqueia consulta', async () => {
    const h = setup({ failReload:true }); await h.call();
    assert.equal(h.queries,0); assert.equal(h.events[0][1].receitaDoDia,undefined);
});
test('revogação durante consulta impede envio do resultado', async () => {
    const h = setup({ onQuery:ctx => {
        ctx.socket.request.session.reload = cb => cb(Error('revoked'));
    } });
    await h.call(); assert.equal(h.queries,1); assert.equal(h.events.length,0);
});
test('desconexão durante consulta impede envio do resultado', async () => {
    const h = setup({ onQuery:ctx => { ctx.socket.connected=false; } });
    await h.call(); assert.equal(h.events.length,0);
});
test('erro da consulta produz mensagem genérica sem valores financeiros', async () => {
    const h = setup({ onQuery:() => { throw Error('sensitive database details'); } });
    await h.call(); assert.equal(h.events.length,1);
    assert.equal(h.events[0][1].receitaDoDia,undefined);
    assert.equal(h.events[0][1].error.includes('sensitive'),false);
});
test('Express e Engine.IO compartilham o mesmo middleware sem bloquear conexões públicas', () => {
    const a = source.indexOf('const sessionMiddleware = session({');
    const b = source.indexOf('// Não permite cache HTTP', a);
    const shared = () => {};
    const used = [];
    const ctx = {
        session:options => { assert.equal(options.saveUninitialized,false); return shared; },
        segredoSessao: require('../lib/credenciais-seguras').segredoSessao,
        process:{ env:{SESSION_SECRET:'a'.repeat(64)} }, MONGO_URI:'mongodb://test',
        MongoStore:{ create:() => ({}) }, app:{ use:fn => used.push(fn) },
        io:{ engine:{ use:fn => used.push(fn) } }
    };
    vm.runInNewContext(source.slice(a,b),ctx);
    assert.equal(used.length,2); assert.equal(used[0],shared); assert.equal(used[1],shared);
});

