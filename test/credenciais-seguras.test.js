const { test } = require('node:test');
const assert = require('node:assert/strict');
const { segredoSessao, prepararAdmin } = require('../lib/credenciais-seguras');
test('não aceita segredo de sessão ausente, curto ou padrão', () => {
    for (const value of [undefined, '', 'curto', 'segredo_padrao_troque_isso']) assert.throws(() => segredoSessao(value));
    assert.equal(segredoSessao('a'.repeat(64)), 'a'.repeat(64));
});
test('migração usa senha forte configurada uma única vez, sem criar credencial padrão', async () => {
    let saved = 0; const admin = { senha: '$2antiga', async save() { saved++; } };
    const Admin = { findOne: async () => admin }, bcrypt = {
        hash: async (value, rounds) => { assert.equal(rounds, 12); return '$2nova'; }, compare: async () => false };
    const args = { Admin, bcrypt, senhaInicial: 'SenhaSeguraSomenteTeste123!' };
    await prepararAdmin(args); assert.equal(saved, 1); assert.equal(admin.senha, '$2nova');
    await prepararAdmin(args); assert.equal(saved, 1);
    assert.notEqual(admin.seguranca_bootstrap_hash, args.senhaInicial);
});
test('administrador ausente ou com senha legada não é substituído por senha fixa', async () => {
    const bcrypt = { compare: async () => true };
    for (const admin of [null, { senha: 'texto-puro' }, { senha: '$2legada' }]) {
        await assert.rejects(prepararAdmin({ Admin: { findOne: async () => admin }, bcrypt }));
    }
});
