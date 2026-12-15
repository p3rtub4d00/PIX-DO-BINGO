const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const session = require('express-session');
const { iniciarSessaoAdmin } = require('../lib/login-admin');
const { sairAdmin } = require('../lib/logout-admin');

test('entrada, consulta imediata, saída e nova entrada preservam apenas a sessão nova', async t => {
    const app = express();
    app.use(session({ secret: 'local-test-secret', resave: false, saveUninitialized: false }));
    app.post('/login', (req, res) => iniciarSessaoAdmin(req, res, 'teste'));
    app.get('/private', (req, res) => res.sendStatus(req.session.isAdmin === true ? 200 : 403));
    app.post('/logout', sairAdmin);
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
    const base = 'http://127.0.0.1:' + server.address().port;
    const login = async cookie => {
        const response = await fetch(base + '/login', { method: 'POST', headers: cookie ? { Cookie: cookie } : {} });
        assert.equal(response.status, 200);
        assert.equal((await response.json()).success, true);
        return response.headers.get('set-cookie').split(';')[0];
    };
    const check = async (cookie, status) => {
        const response = await fetch(base + '/private', { headers: { Cookie: cookie } });
        assert.equal(response.status, status); await response.text();
    };
    const first = await login(); await check(first, 200);
    const rotated = await login(first);
    assert.notEqual(first, rotated); await check(first, 403); await check(rotated, 200);
    const logout = await fetch(base + '/logout', { method: 'POST', redirect: 'manual', headers: { Cookie: rotated } });
    assert.equal(logout.status, 303); await logout.text(); await check(rotated, 403);
    const last = await login(rotated); await check(last, 200);
});

test('não responde sucesso antes da persistência e trata falha do armazenamento', () => {
    let save, response;
    const req = { session: { regenerate(cb) { cb(); }, save(cb) { save = cb; } } };
    const res = { status(code) { response = code; return this; }, json(body) { response = body; } };
    iniciarSessaoAdmin(req, res, 'teste');
    assert.equal(response, undefined);
    save(null); assert.deepEqual(response, { success: true });
    response = undefined;
    iniciarSessaoAdmin(req, res, 'teste');
    const original = console.error; console.error = () => {};
    try { save(new Error('store indisponível')); } finally { console.error = original; }
    assert.equal(response.success, false); assert.equal(req.session.isAdmin, undefined);
});
