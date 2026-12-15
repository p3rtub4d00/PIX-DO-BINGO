const { test } = require('node:test');
const assert = require('node:assert/strict');
const { confirmarVendaPix } = require('../lib/confirmar-venda-pix');
function fixture() {
    const sales = new Map(), commissions = new Map();
    let pending = true, commissionFails = false, deleteFails = false, builds = 0;
    const match = (doc, q) => Object.entries(q).every(([k,v]) => String(doc[k]) === String(v));
    const duplicate = () => Object.assign(new Error('duplicate'), { code: 11000 });
    const params = {
        paymentId: '12345', pendente: { _id: 'pending' },
        criarDadosVenda: () => { builds++; return { tipo_sorteio: 'regular', cartelas_json: 'original',
            valor_total: 20, cambista_id: 'seller' }; },
        Venda: {
            findOne: async q => [...sales.values()].find(d => match(d,q)) || null,
            create: async doc => { if (sales.has(doc._id)) throw duplicate(); sales.set(doc._id,doc); return doc; }
        },
        Comissao: {
            findOne: async q => [...commissions.values()].find(d => match(d,q)) || null,
            updateOne: async (q,u) => {
                if (commissionFails) throw new Error('commission failed');
                if (!commissions.has(q._id)) commissions.set(q._id,{ _id: q._id, ...u.$setOnInsert });
            }
        },
        PagamentoPendente: { deleteOne: async () => { if (deleteFails) throw new Error('delete failed'); pending = false; } }
    };
    return { params, sales, commissions, get pending() { return pending; }, get builds() { return builds; },
        failCommission: value => { commissionFails = value; }, failDelete: value => { deleteFails = value; } };
}
test('30 confirmações simultâneas criam uma venda e uma comissão', async () => {
    const f = fixture();
    const results = await Promise.all(Array.from({ length: 30 }, () => confirmarVendaPix(f.params)));
    assert.equal(f.sales.size,1); assert.equal(f.commissions.size,1); assert.equal(f.pending,false);
    assert.equal(new Set(results.map(v => v._id)).size,1);
});
test('repetição e reinício reutilizam cartelas e venda existentes', async () => {
    const f = fixture();
    const first = await confirmarVendaPix(f.params);
    f.params.criarDadosVenda = () => { throw Error('não deve gerar cartelas novamente'); };
    const next = await confirmarVendaPix(f.params);
    assert.equal(next._id, first._id); assert.equal(next.cartelas_json,'original');
    assert.equal(f.commissions.size,1);
});
test('falha após criar venda mantém pendência e permite concluir comissão na repetição', async () => {
    const f = fixture(); f.failCommission(true);
    await assert.rejects(confirmarVendaPix(f.params), /commission failed/);
    assert.equal(f.sales.size,1); assert.equal(f.pending,true);
    f.failCommission(false);
    await confirmarVendaPix(f.params);
    assert.equal(f.sales.size,1); assert.equal(f.commissions.size,1); assert.equal(f.pending,false);
    assert.equal(f.builds,1);
});
test('falha ao remover pendência não duplica comissão na repetição', async () => {
    const f = fixture(); f.failDelete(true);
    await assert.rejects(confirmarVendaPix(f.params), /delete failed/);
    f.failDelete(false);
    await confirmarVendaPix(f.params);
    assert.equal(f.sales.size,1); assert.equal(f.commissions.size,1);
});
test('preserva vendas e comissões antigas com IDs existentes e comissão paga', async () => {
    const f = fixture();
    f.sales.set('legacy',{ _id: 'legacy', payment_id: '12345', cambista_id: 'seller', valor_total: 15, cartelas_json:'legacy-cards' });
    f.commissions.set('legacy-commission',{ _id:'legacy-commission', venda_id:'legacy', status_pagamento:'pago' });
    const sale = await confirmarVendaPix(f.params);
    assert.equal(sale._id,'legacy'); assert.equal(f.builds,0);
    assert.equal(f.commissions.size,1); assert.equal(f.commissions.get('legacy-commission').status_pagamento,'pago');
});
test('pagamentos distintos e venda sem cambista continuam independentes', async () => {
    const f = fixture();
    await confirmarVendaPix(f.params);
    await confirmarVendaPix({ ...f.params, paymentId: '67890', criarDadosVenda: () => ({
        tipo_sorteio:'especial_agendado', cartelas_json:'special', valor_total:10
    }) });
    assert.equal(f.sales.size,2); assert.equal(f.commissions.size,1);
});
test('falha ao persistir venda mantém pendência', async () => {
    const f = fixture();
    f.params.Venda.create = async () => { throw Error('database failed'); };
    await assert.rejects(confirmarVendaPix(f.params), /database failed/);
    assert.equal(f.pending,true); assert.equal(f.commissions.size,0);
});
