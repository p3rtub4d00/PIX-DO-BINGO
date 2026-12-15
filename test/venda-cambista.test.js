const { test } = require('node:test');
const assert = require('node:assert/strict');
const { realizarVendaCambista } = require('../lib/venda-cambista');
function setup({ saldo=20, ativo=true, fail, retry=false } = {}) {
    const db = { saldo, ativo, vendas:[], historico:[] };
    let queue = Promise.resolve(), transactions=0, nextId=0, retried=false;
    const assertSession = session => assert.ok(session && session.state);
    const params = {
        quantidade:2, nome:' Comprador ', telefone:'69999999999', precoCartela:'5.00',
        cambistaId:'seller', usuario:'cambista', obterRodada:() => 500,
        gerarDadosCartela:round => ({ s_id:round, c_id:'card-'+(++nextId) }),
        mongoose:{ connection:{ transaction:async (callback, options) => {
            transactions++;
            assert.equal(options.readPreference,'primary');
            const previous = queue;
            let release;
            queue = new Promise(resolve => { release=resolve; });
            await previous;
            try {
                while (true) {
                    const session = { state:structuredClone(db) };
                    const result = await callback(session);
                    if (fail === 'commit') throw Error('commit failed');
                    if (retry && !retried) { retried=true; continue; }
                    Object.assign(db, session.state);
                    return result;
                }
            } finally { release(); }
        } } },
        Cambista:{ findOneAndUpdate:async (filter, update, options) => {
            assertSession(options.session);
            assert.equal(filter._id,'seller'); assert.equal(filter.ativo,true);
            assert.equal(options.new,true);
            const state = options.session.state;
            if (!state.ativo || state.saldo < filter.saldo_creditos.$gte) return null;
            state.saldo += update.$inc.saldo_creditos;
            return { saldo_creditos:state.saldo };
        } },
        Venda:{ create:async (docs, options) => {
            assertSession(options.session);
            if (fail === 'venda') throw Error('venda failed');
            const doc = { _id:'sale-'+(++nextId), ...docs[0] };
            options.session.state.vendas.push(doc); return [doc];
        } },
        TransacaoCredito:{ create:async (docs, options) => {
            assertSession(options.session);
            if (fail === 'historico') throw Error('historico failed');
            options.session.state.historico.push(docs[0]); return docs;
        } }
    };
    return { db, params, get transactions() { return transactions; } };
}
test('confirma saldo, venda, histórico e cartelas na mesma transação', async () => {
    const f = setup(); const result = await realizarVendaCambista(f.params);
    assert.equal(f.db.saldo,10); assert.equal(result.novoSaldo,10);
    assert.equal(f.db.vendas.length,1); assert.equal(f.db.historico.length,1);
    assert.equal(result.cartelas.length,2);
    assert.equal(f.db.vendas[0].nome_jogador,'Comprador');
    assert.equal(f.db.historico[0].venda_id,f.db.vendas[0]._id);
    assert.equal(f.db.historico[0].valor_alteracao,-10);
});
test('quantidades inválidas são rejeitadas antes de acessar o banco', async () => {
    for (const quantidade of [0,-1,1.5,101,NaN,Infinity,'2',null,{},Number.MAX_SAFE_INTEGER]) {
        const f=setup();
        await assert.rejects(realizarVendaCambista({ ...f.params, quantidade }), e => e.status === 400);
        assert.equal(f.transactions,0); assert.equal(f.db.saldo,20);
    }
});
test('nome, telefone e preço inválidos não debitam créditos', async () => {
    for (const patch of [{ nome:'' },{ nome:' '.repeat(2) },{ nome:'x'.repeat(201) },
        { telefone:{} },{ telefone:'1'.repeat(31) },{ precoCartela:'abc' },{ precoCartela:0 },{ precoCartela:-5 }]) {
        const f=setup();
        await assert.rejects(realizarVendaCambista({ ...f.params,...patch }));
        assert.equal(f.transactions,0); assert.equal(f.db.saldo,20);
    }
});
test('saldo insuficiente ou cambista bloqueado não geram venda', async () => {
    for (const options of [{ saldo:5 },{ ativo:false }]) {
        const f=setup(options); const initial=f.db.saldo;
        await assert.rejects(realizarVendaCambista(f.params),e => e.status === 400);
        assert.equal(f.db.saldo,initial); assert.equal(f.db.vendas.length,0);
        assert.equal(f.db.historico.length,0);
    }
});
test('falhas na venda, no histórico e no commit revertem todas as etapas', async () => {
    for (const fail of ['venda','historico','commit']) {
        const f=setup({ fail });
        await assert.rejects(realizarVendaCambista(f.params));
        assert.equal(f.db.saldo,20); assert.equal(f.db.vendas.length,0);
        assert.equal(f.db.historico.length,0);
    }
});
test('20 vendas simultâneas não excedem o saldo nem perdem débitos', async () => {
    const f=setup({ saldo:50 });
    const results = await Promise.allSettled(Array.from({ length:20 },() => realizarVendaCambista(f.params)));
    assert.equal(results.filter(r => r.status==='fulfilled').length,5);
    assert.equal(results.filter(r => r.status==='rejected').length,15);
    assert.equal(f.db.saldo,0); assert.equal(f.db.vendas.length,5);
    assert.equal(f.db.historico.length,5);
});
test('retry da transação não duplica débito nem venda', async () => {
    const f=setup({ retry:true });
    await realizarVendaCambista(f.params);
    assert.equal(f.db.saldo,10); assert.equal(f.db.vendas.length,1);
    assert.equal(f.db.historico.length,1);
});
test('sorteio especial bloqueia venda sem descontar saldo', async () => {
    const f=setup();
    await assert.rejects(realizarVendaCambista({ ...f.params, obterRodada:() => null }),e => e.status === 400);
    assert.equal(f.db.saldo,20); assert.equal(f.db.vendas.length,0);
});
test('limite de 100 cartelas e preço em centavos são preservados', async () => {
    const f=setup({ saldo:100 });
    const result = await realizarVendaCambista({ ...f.params, quantidade:100, precoCartela:'0.10', telefone:undefined });
    assert.equal(result.cartelas.length,100); assert.equal(f.db.saldo,90);
    assert.equal(f.db.vendas[0].valor_total,10);
});
test('banco sem suporte a transação falha sem executar débito', async () => {
    const f=setup();
    f.params.mongoose.connection.transaction=async () => { throw Error('transactions unavailable'); };
    await assert.rejects(realizarVendaCambista(f.params));
    assert.equal(f.db.saldo,20); assert.equal(f.db.vendas.length,0);
});
