const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { registrarVendaManual } = require('../lib/venda-manual-idempotente');

function fixture() {
    const docs = new Map(); let generated = 0;
    const Venda = {
        async findById(id) { return docs.get(id); },
        async create(data) {
            if (docs.has(data._id)) { const error = new Error('duplicate'); error.code = 11000; throw error; }
            docs.set(data._id, data); return data;
        }
    };
    const options = { Venda, usuario: 'admin-teste', pedidoId: 'pedido-local-1234567890',
        dados: { nome: 'Teste', telefone: '', quantidade: 2 },
        criarDados() { generated++; return { nome_jogador: 'Teste', telefone: '', quantidade_cartelas: 2,
            tipo_venda: 'Manual', valor_total: 1, sorteio_id: 10, cartelas_json: JSON.stringify([{ c_id: generated }]) }; } };
    return { docs, Venda, options, get generated() { return generated; } };
}

test('vinte pedidos simultâneos persistem uma venda e retornam as mesmas cartelas', async () => {
    const h = fixture();
    const vendas = await Promise.all(Array.from({ length: 20 }, () => registrarVendaManual(h.options)));
    assert.equal(h.docs.size, 1);
    for (const venda of vendas) { assert.equal(venda._id, vendas[0]._id); assert.equal(venda.cartelas_json, vendas[0].cartelas_json); }
});

test('repetição após reinício usa a venda persistida, mesmo com novo preço e sorteio', async () => {
    const h = fixture(); const first = await registrarVendaManual(h.options);
    const again = await registrarVendaManual({ ...h.options, criarDados() { throw new Error('não deve gerar novamente'); } });
    assert.deepEqual(again, first); assert.equal(h.generated, 1); assert.equal(h.docs.size, 1);
});

test('resposta perdida após gravação recupera a venda em vez de duplicá-la', async () => {
    const h = fixture(), create = h.Venda.create;
    h.Venda.create = async data => { await create(data); throw new Error('conexão perdida após salvar'); };
    const result = await registrarVendaManual(h.options);
    assert.equal(h.docs.size, 1); assert.equal(result.quantidade_cartelas, 2);
});

test('falha antes da gravação permite repetir o mesmo pedido com segurança', async () => {
    const h = fixture(), create = h.Venda.create;
    h.Venda.create = async () => { throw new Error('banco indisponível'); };
    await assert.rejects(registrarVendaManual(h.options), /banco indisponível/); assert.equal(h.docs.size, 0);
    h.Venda.create = create;
    await registrarVendaManual(h.options); assert.equal(h.docs.size, 1);
});

test('mesma chave com outros dados é recusada e novas chaves permitem novas vendas', async () => {
    const h = fixture(); await registrarVendaManual(h.options);
    await assert.rejects(registrarVendaManual({ ...h.options, dados: { ...h.options.dados, quantidade: 3 } }), { status: 409 });
    await registrarVendaManual({ ...h.options, pedidoId: 'outro-pedido-1234567890' });
    await registrarVendaManual({ ...h.options, usuario: 'outro-admin' });
    assert.equal(h.docs.size, 3);
});

test('pedidos sem chave ou com chave inválida não gravam vendas', async () => {
    const h = fixture();
    for (const pedidoId of [undefined, '', 'curto', {}, ' '.repeat(30)]) {
        await assert.rejects(registrarVendaManual({ ...h.options, pedidoId }), { status: 400 });
    }
    assert.equal(h.docs.size, 0); assert.equal(h.generated, 0);
});

test('painel reutiliza o identificador após falha e recarga da página', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public/admin/painel.js'), 'utf8');
    const start = source.indexOf('    const pedidoStorageKey');
    const end = source.indexOf('    if (formGerarCartelas &&', start);
    const values = new Map(); let ids = 0;
    const sessionStorage = { getItem(key) { return values.get(key); },
        setItem(key, value) { values.set(key, value); } };
    const page = () => {
        const scope = { sessionStorage, crypto: { randomUUID() { return 'id-local-' + ++ids; } },
            nomeInput: {}, telefoneInput: {}, quantidadeInput: {} };
        vm.runInNewContext(source.slice(start, end), scope); return scope;
    };
    const dados = { nome: 'Teste', telefone: '', quantidade: 2 };
    const first = page(), key = first.obterPedidoManual(dados);
    assert.equal(first.obterPedidoManual(dados), key);
    const reload = page(); assert.equal(reload.nomeInput.value, 'Teste');
    assert.equal(reload.obterPedidoManual(dados), key); assert.equal(ids, 1);
    assert.throws(() => reload.obterPedidoManual({ ...dados, quantidade: 3 }), /sem confirmação/);
});
