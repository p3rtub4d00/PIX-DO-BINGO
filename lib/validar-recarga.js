function validarRecarga(body) {
    const falhar = message => { const error = new Error(message); error.status = 400; throw error; };
    if (!body || typeof body !== 'object' || Array.isArray(body)) falhar('Dados da recarga inválidos.');
    const { cambistaId, valor } = body;
    if (typeof cambistaId !== 'string' || !/^[a-fA-F0-9]{24}$/.test(cambistaId)) {
        falhar('Selecione um cambista válido.');
    }
    const texto = typeof valor === 'number' || typeof valor === 'string' ? String(valor).trim() : '';
    if (!/^\d+(?:\.\d{1,2})?$/.test(texto)) {
        falhar('Informe um valor de recarga válido, maior que zero e com até duas casas decimais.');
    }
    const centavos = Math.round(Number(texto) * 100);
    if (!Number.isSafeInteger(centavos) || centavos < 1) falhar('O valor da recarga deve ser de pelo menos R$ 0,01 e estar dentro do limite numérico.');
    return { cambistaId, valor: centavos / 100 };
}
module.exports = { validarRecarga };
