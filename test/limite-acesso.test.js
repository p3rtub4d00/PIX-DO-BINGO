const { test } = require('node:test');
const assert = require('node:assert/strict');
const { criarLimiteAcesso } = require('../lib/limite-acesso');
function fixture() {
    const docs = new Map(); let time = 1000;
    const Model = { async findOneAndUpdate(q, op) {
        const doc = docs.get(q._id) || { total: 0, expira_em: op.$setOnInsert?.expira_em };
        doc.total++; docs.set(q._id, doc); return { ...doc };
    } };
    const create = () => criarLimiteAcesso({ Model, namespace: 'test', obterConta: req => req.body.usuario,
        maxConta: 2, maxIP: 5, janelaMs: 60000, agora: () => time });
    return { docs, Model, create, tick() { time += 60000; }, async request(limiter, user = 'admin', ip = 'ip1') {
        const res = { headers: {}, code: 200, set(k,v) { this.headers[k]=v; }, status(n) { this.code=n;return this; }, json(d) { this.data=d; } };
        let next=false; await limiter({ path:'/admin/login',ip,body:{usuario:user} },res,()=>{next=true;});
        return {res,next};
    } };
}
test('limita tentativas por IP e conta e informa tempo para repetir', async () => {
    const h=fixture(), limit=h.create();
    assert.equal((await h.request(limit)).next,true); assert.equal((await h.request(limit)).next,true);
    const blocked=await h.request(limit); assert.equal(blocked.res.code,429); assert.equal(blocked.next,false);
    assert.ok(Number(blocked.res.headers['Retry-After'])>0);
});
test('novo middleware continua usando contadores persistidos e janela seguinte libera acesso', async () => {
    const h=fixture(); await h.request(h.create());await h.request(h.create());
    assert.equal((await h.request(h.create())).res.code,429);
    h.tick();assert.equal((await h.request(h.create())).next,true);
});
test('IP global impede contornar limite mudando usuário e não bloqueia outro IP', async () => {
    const h=fixture(),limit=h.create();for(let i=0;i<5;i++)await h.request(limit,'usuario'+i);
    assert.equal((await h.request(limit,'outro')).res.code,429);
    assert.equal((await h.request(limit,'outro','ip2')).next,true);
});
test('falha de banco não libera autenticação sem controle', async () => {
    const h=fixture();h.Model.findOneAndUpdate=async()=>{throw Error('falha');};
    assert.equal((await h.request(h.create())).res.code,503);
});
