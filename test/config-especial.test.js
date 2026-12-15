const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validarConfigEspecial } = require('../lib/validar-config-especial');
const agora = Date.parse('2026-12-15T16:00:00Z'); // Meio-dia no horário do sistema.
const inativo = { ativo: 'false', datahora: '', emAndamento: false };
const validar = (dados, atual = inativo) => validarConfigEspecial(dados, atual, agora);

test('ativação exige data e hora futuras no UTC−4, independentemente do fuso do processo', () => {
    for (const data of ['', '2026-12-15T11:59', '2026-12-15T12:00', '2020-01-01T00:00']) {
        assert.throws(() => validar({ sorteio_especial_ativo: 'true', sorteio_especial_datahora: data }), { status: 400 });
    }
    const body = { sorteio_especial_ativo: 'true', sorteio_especial_datahora: '2026-12-15T12:01' };
    assert.deepEqual(validar(body), body);
    assert.equal(validar({ ...body, sorteio_especial_ativo: true }).sorteio_especial_ativo, 'true');
});

test('datas inexistentes e formatos inválidos são recusados, inclusive quando desativado', () => {
    for (const data of [null, 123, {}, 'invalida', '2027-02-29T12:00', '2028-02-30T12:00',
        '2027-13-01T12:00', '2027-12-32T12:00', '2027-01-01T24:00', '2027-01-01T12:60',
        '2027-01-01T12:00Z', '2027-01-01T12:00-04:00']) {
        assert.throws(() => validar({ sorteio_especial_ativo: 'false', sorteio_especial_datahora: data }), { status: 400 });
    }
    assert.equal(validar({ sorteio_especial_ativo: 'true', sorteio_especial_datahora: '2028-02-29T12:00' }).sorteio_especial_datahora, '2028-02-29T12:00');
});

test('ativação parcial usa data existente e alteração parcial usa o estado existente', () => {
    const futuro = { ativo: 'false', datahora: '2026-12-16T20:00' };
    assert.equal(validar({ sorteio_especial_ativo: 'true' }, futuro).sorteio_especial_ativo, 'true');
    assert.throws(() => validar({ sorteio_especial_ativo: 'true' }, { ...futuro, datahora: '2026-12-14T20:00' }), { status: 400 });
    assert.throws(() => validar({ sorteio_especial_datahora: '' }, { ...futuro, ativo: 'true' }), { status: 400 });
    assert.throws(() => validar({ sorteio_especial_datahora: '2026-12-14T20:00' }, { ...futuro, ativo: 'true' }), { status: 400 });
});

test('desativação permite data vazia ou passada válida e não bloqueia outras configurações', () => {
    assert.equal(validar({ sorteio_especial_ativo: false, sorteio_especial_datahora: '' }).sorteio_especial_ativo, 'false');
    assert.doesNotThrow(() => validar({ sorteio_especial_ativo: 'false', sorteio_especial_datahora: '2020-01-01T12:00' }));
    assert.deepEqual(validar({ premio_linha: '100.00' }), { premio_linha: '100.00' });
    for (const valor of [null, '', 1, {}, 'yes']) assert.throws(() => validar({ sorteio_especial_ativo: valor }), { status: 400 });
});

test('sorteio já ativado mantém identificador ao salvar e data em andamento não pode ser alterada', () => {
    const atual = { ativo: 'true', datahora: '2026-12-15T11:00', emAndamento: true };
    const body = { sorteio_especial_ativo: 'true', sorteio_especial_datahora: atual.datahora };
    assert.deepEqual(validar(body, atual), body);
    assert.throws(() => validar({ ...body, sorteio_especial_datahora: '2026-12-16T11:00' }, atual), { status: 400 });
    assert.throws(() => validar({ sorteio_especial_ativo: 'false', sorteio_especial_datahora: '' }, atual), { status: 400 });
    assert.deepEqual(validar({ premio_cheia: '250.00' }, atual), { premio_cheia: '250.00' });
});
