const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

async function iniciar(fail = false) {
    let calls = 0, listening = 0, errors = 0;
    const timers = [];
    const scope = { async inicializarMetaLinha() {}, async inicializarDados() {}, async carregarConfiguracoes() {},
        GameState: { async findOne() { return null; } }, async recuperarPartidaSalva() {},
        async expirarAnuncios() { calls++; if (fail) throw new Error('banco temporariamente indisponível'); },
        setInterval(callback, ms) { timers.push({ callback, ms }); },
        server: { listen() { listening++; } }, PORTA: 10000,
        console: { log() {}, error() { errors++; } }, process: { exit() { throw new Error('não deve encerrar'); } } };
    await vm.runInNewContext(source.slice(source.indexOf('// Inicialização\n')), scope);
    return { timers, get calls() { return calls; }, get listening() { return listening; }, get errors() { return errors; },
        recover() { fail = false; } };
}

test('inicialização limpa anúncios e cria apenas um agendamento de 60 segundos', async () => {
    const h = await iniciar();
    assert.equal(h.calls, 1); assert.equal(h.listening, 1); assert.equal(h.timers.length, 1);
    assert.equal(h.timers[0].ms, 60000);
    await h.timers[0].callback(); await h.timers[0].callback();
    assert.equal(h.calls, 3); assert.equal(h.timers.length, 1);
});

test('falha temporária na limpeza é registrada e não interrompe servidor nem verificações seguintes', async () => {
    const h = await iniciar(true);
    assert.equal(h.listening, 1); assert.equal(h.errors, 1); assert.equal(h.timers.length, 1);
    await h.timers[0].callback(); assert.equal(h.errors, 2);
    h.recover(); await h.timers[0].callback();
    assert.equal(h.calls, 3); assert.equal(h.errors, 2);
});
