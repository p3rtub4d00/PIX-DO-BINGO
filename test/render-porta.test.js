const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');

test('inicialização abre HTTP em IPv4 0.0.0.0 após recuperar a partida', async t => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const real = http.createServer((req, res) => res.end('ok'));
    t.after(() => new Promise(resolve => { real.closeAllConnections(); real.close(resolve); }));
    let recuperada = false, binding;
    const scope = { async inicializarMetaLinha() {}, async inicializarDados() {}, async carregarConfiguracoes() {},
        GameState: { async findOne() { return null; } },
        async recuperarPartidaSalva() { recuperada = true; }, async expirarAnuncios() {}, setInterval() {},
        PORTA: 0, console: { log() {}, error() {} },
        process: { exit() { throw new Error('Inicialização falhou'); } },
        server: { listen(port, host, callback) {
            assert.equal(recuperada, true); assert.equal(host, '0.0.0.0');
            binding = new Promise((resolve, reject) => {
                real.once('error', reject);
                real.listen(port, host, () => { callback(); resolve(); });
            });
        } } };
    await vm.runInNewContext(source.slice(source.indexOf('// Inicialização\n')), scope);
    await binding;
    assert.equal(real.address().address, '0.0.0.0'); assert.equal(real.address().family, 'IPv4');
    const response = await fetch('http://127.0.0.1:' + real.address().port);
    assert.equal(response.status, 200); assert.equal(await response.text(), 'ok');
});
