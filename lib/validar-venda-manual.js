function validarVendaManual(body, precoConfigurado) {
    const falhar = (message, status = 400) => {
        const error = new Error(message); error.status = status; throw error;
    };
    if (!body || typeof body !== 'object' || Array.isArray(body)) falhar('Dados da venda inválidos.');
    const { quantidade, nome, telefone } = body;
    if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 100) {
        falhar('Informe uma quantidade inteira entre 1 e 100 cartelas.');
    }
    if (typeof nome !== 'string' || !nome.trim() || nome.trim().length > 120) {
        falhar('Informe o nome do jogador com até 120 caracteres.');
    }
    if (telefone != null && (typeof telefone !== 'string' || telefone.trim().length > 30)) {
        falhar('Informe um telefone com até 30 caracteres.');
    }
    const preco = typeof precoConfigurado === 'number' || typeof precoConfigurado === 'string'
        ? Number(precoConfigurado) : NaN;
    const precoCentavos = Math.round(preco * 100);
    if (!Number.isFinite(preco) || precoCentavos <= 0 || !Number.isSafeInteger(precoCentavos * quantidade)) {
        falhar('Preço da cartela inválido. Verifique as configurações.', 503);
    }
    return { quantidade, nome: nome.trim(), telefone: telefone == null ? '' : telefone.trim(),
        valorTotal: precoCentavos * quantidade / 100 };
}
module.exports = { validarVendaManual };
