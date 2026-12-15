const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
function fixture() {
    const values = new Map(); let nonce = 0;
    const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
    const scope = { window: {}, sessionStorage: storage, crypto: { randomUUID: () => 'pedido-local-recarga-' + ++nonce } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public/admin/recarga-pedido.js'), 'utf8'), scope);
    return { values, create: () => scope.window.criarPedidoRecarga(storage) };
}
test('browser conserva o pedido para repetição e após recarga da página', () => {
    const h = fixture(), first = h.create(), id = first.obter('cambista-teste', 10);
    assert.equal(first.obter('cambista-teste', 10), id);
    const reload = h.create(); assert.equal(reload.pendente.cambistaId, 'cambista-teste');
    assert.equal(reload.obter('cambista-teste', 10), id);
    assert.throws(() => reload.obter('outro-cambista', 10), /sem confirmação/);
    assert.throws(() => reload.obter('cambista-teste', 20), /sem confirmação/);
    reload.concluir(); assert.notEqual(reload.obter('cambista-teste', 10), id);
});
test('armazenamento corrompido não transforma uma tentativa antiga em nova recarga', () => {
    const h = fixture(); h.values.set('pix_bingo_recarga_pendente_v1', 'json inválido');
    assert.throws(() => h.create().obter('teste', 10), /Confira o saldo/);
});

test('formulário real reutiliza o pedido após falha e só gera chave nova depois de confirmar', async () => {
    const elements = {}, values = new Map(), requests = []; let count = 0, failed = false;
    const element = () => ({ value: '', disabled: false, style: {}, innerHTML: '', children: [],
        addEventListener(event, fn) { this[event] = fn; }, appendChild(child) { this.children.push(child); } });
    for (const id of ['form-criar-cambista','form-add-creditos','cambista-usuario','cambista-senha','select-cambista-recarga',
        'valor-recarga','tabela-cambistas-corpo','criar-status','recarga-status']) elements[id] = element();
    const button = element(); elements['form-add-creditos'].querySelector = () => button;
    elements['form-add-creditos'].reset = () => {};
    const id = '1234567890abcdef12345678';
    const scope = { window: {}, crypto: { randomUUID: () => 'pedido-browser-integracao-' + ++count },
        sessionStorage: { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) },
        document: { getElementById: key => elements[key], createElement: element, addEventListener(event, callback) { callback(); } },
        console: { error() {}, log() {} }, setTimeout() {}, confirm: () => true,
        fetch: async (url, options = {}) => {
            if (options.method !== 'POST') return { ok: true, json: async () => ({ success: true, cambistas: [{ id, usuario: 'Teste', ativo: true, saldo_creditos: 10 }] }) };
            requests.push(options.headers['Idempotency-Key']);
            if (!failed) { failed = true; throw new Error('resposta perdida'); }
            return { ok: true, json: async () => ({ success: true, jaProcessada: true, novoSaldo: 10 }) };
        } };
    for (const file of ['recarga-pedido.js','cambistas.js']) vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','public/admin',file),'utf8'),scope);
    await new Promise(resolve => setImmediate(resolve));
    elements['select-cambista-recarga'].value = id; elements['valor-recarga'].value = '10.00';
    const submit = () => elements['form-add-creditos'].submit({ preventDefault() {} });
    await submit(); assert.equal(values.size, 1); assert.equal(button.disabled, false);
    await submit(); await new Promise(resolve => setImmediate(resolve));
    assert.equal(requests[0], requests[1]); assert.ok(requests[0]); assert.equal(values.size, 0);
    assert.match(elements['recarga-status'].textContent, /Nenhum crédito foi adicionado novamente/);
    await submit(); assert.notEqual(requests[2], requests[1]);
});
