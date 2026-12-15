const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { hashAcesso, podeAcessarVenda, filtroAcesso, filtroTelefone } = require('../lib/acesso-cartelas');
const token = 'a'.repeat(64), outro = 'b'.repeat(64), id = '1234567890abcdef12345678';
const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('telefone, nome e ID não substituem chave privada; chave recuperada pode acessar', () => {
    const venda = { acesso_hash: hashAcesso(token), nome_jogador: 'Teste', telefone: '69999999999' };
    for (const value of [undefined, '', '69999999999', id, outro]) assert.equal(podeAcessarVenda(venda, value), false);
    assert.equal(podeAcessarVenda(venda, token), true);
    assert.equal(podeAcessarVenda({ acessos_hashes: [hashAcesso(token)] }, token), true);
    assert.equal(podeAcessarVenda({}, token), false);
    assert.throws(() => filtroAcesso({ $ne: '' }), { status: 403 });
    assert.ok(filtroTelefone('69999999999').test('(69) 99999-9999'));
    assert.ok(!filtroTelefone('69999999999').test('169999999999'));
});

test('HTTP privado nega ID conhecido com chave errada e só retorna dados com a chave correta', async () => {
    let handler, queries = 0;
    const scope = { app: { get(url, fn) { handler = fn; } }, hashAcesso, podeAcessarVenda,
        mongoose: { isValidObjectId: value => /^[a-f0-9]{24}$/.test(value) },
        Venda: { findById() { queries++; return { lean: async () => ({ _id: id, nome_jogador: 'Privado', telefone: '69999999999',
            acesso_hash: hashAcesso(token), tipo_sorteio: 'regular', sorteio_id: 1, cartelas_json: '[]' }) }; } },
        lerCartelasDaVenda: () => [{ c_id: 'privada' }], console: { error() {} } };
    const a = source.indexOf("app.get('/api/minhas-cartelas/");
    vm.runInNewContext(source.slice(a, source.indexOf('\n});', a) + 5), scope);
    for (const [value, expected] of [[undefined, 403], [outro, 403], [token, 200]]) {
        const res = { code: 200, status(n) { this.code = n; return this; }, set() {}, json(data) { this.data = data; } };
        await handler({ params: { vendaId: id }, headers: { 'x-bingo-acesso': value } }, res);
        assert.equal(res.code, expected); assert.equal(res.data.success, expected === 200);
        if (expected === 403) { assert.equal(res.data.telefone, undefined); assert.equal(res.data.cartelas, undefined); }
    }
    assert.equal(queries, 2);
});

test('browser mantém uma chave privada e envia em todos os eventos protegidos', () => {
    const storage = new Map(), sent = [];
    const scope = { window: {}, document: { addEventListener() {} }, crypto: require('node:crypto').webcrypto,
        localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public/acesso-cliente.js'), 'utf8'), scope);
    const client = scope.window.bingoAcesso, t = client.token(); assert.match(t, /^[a-f0-9]{64}$/);
    assert.equal(client.token(), t);
    const socket = client.socket({ emit(...args) { sent.push(args); } });
    for (const event of ['criarPagamento','criarPagamentoEspecial','checarMeuPagamento','buscarCartelasPorTelefone','checarMeusPremios','buscarMinhasCartelas','registerPlayer']) {
        socket.emit(event, { vendaId: id }); assert.equal(sent.at(-1)[1].acessoToken, t);
    }
    socket.emit('eventoPublico', { a: 1 }); assert.equal(sent.at(-1)[1].acessoToken, undefined);
});

test('recuperação só é autorizada por rota administrativa e concede o telefone do pedido salvo', async () => {
    const a = source.indexOf("app.post('/admin/api/acessos/:id/autorizar'");
    let handler, updates = [], estado;
    const auth = () => {};
    const item = { _id: id, telefone: '69999999999', token_hash: hashAcesso(token), estado: 'solicitado', expira_em: new Date(Date.now()+60000) };
    const scope = { app: { post(url, guard, fn) { assert.equal(guard, auth); handler = fn; } }, checkAdmin: auth, filtroTelefone,
        SolicitacaoAcesso: { findById: async () => item, updateOne: async (q, op) => { estado = op.$set.estado; } },
        Venda: { updateMany: async (q, op) => updates.push({ q, op }) } };
    vm.runInNewContext(source.slice(a, source.indexOf('\n});', a)+5), scope);
    const res = { code: 200, status(n) { this.code=n; return this; }, json(data) { this.data=data; } };
    await handler({ params: { id }, body: { telefone: '11999999999', token_hash: 'adulterado' } }, res);
    assert.equal(res.code, 200); assert.equal(estado, 'aprovado');
    assert.ok(updates[0].q.telefone.test('(69) 99999-9999'));
    assert.equal(updates[0].op.$addToSet.acessos_hashes, hashAcesso(token));
    item.expira_em = new Date(0); updates=[];
    await handler({ params: { id } }, res); assert.equal(res.code, 404); assert.equal(updates.length,0);
});
