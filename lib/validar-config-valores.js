const CAMPOS = {
    proximo_alvo_linha_global: ['Meta de arrecadação da linha', true],
    premio_linha: ['Prêmio da linha', true],
    premio_cheia: ['Prêmio da cartela cheia', false],
    preco_cartela: ['Preço da cartela', true],
    sorteio_especial_valor: ['Prêmio do sorteio especial', false],
    sorteio_especial_preco_cartela: ['Preço da cartela especial', true]
};

function validarConfigValores(body) {
    const falhar = message => { const error = new Error(message); error.status = 400; throw error; };
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length === 0) {
        falhar('Informe as configurações que deseja salvar.');
    }
    const dados = { ...body };
    for (const chave of ['min_bots', 'max_bots']) {
        if (!Object.hasOwn(body, chave)) continue;
        if (!/^\d+$/.test(String(body[chave])) || Number(body[chave]) > 1000 || Array.isArray(body[chave])) {
            falhar('Informe uma quantidade inteira de 0 a 1.000 para demonstrações.');
        }
    }
    if (Number(body.max_bots) > 0 && Number(body.min_bots) > Number(body.max_bots)) {
        falhar('O mínimo de participantes não pode exceder o máximo.');
    }
    if (Object.hasOwn(body, 'duracao_espera')) {
        const valor = body.duracao_espera;
        const texto = typeof valor === 'number' || typeof valor === 'string' ? String(valor).trim() : '';
        const segundos = Number(texto);
        if (!/^\d+$/.test(texto) || !Number.isSafeInteger(segundos) || segundos < 1) {
            falhar('Tempo de espera: informe um número inteiro de segundos maior que zero.');
        }
        dados.duracao_espera = String(segundos);
    }
    // Valida todos os valores antes da primeira escrita no banco.
    for (const [chave, [nome, positivo]] of Object.entries(CAMPOS)) {
        if (!Object.hasOwn(body, chave)) continue;
        const valor = body[chave];
        const texto = typeof valor === 'number' || typeof valor === 'string' ? String(valor).trim() : '';
        if (!/^\d+(?:\.\d{1,2})?$/.test(texto)) {
            falhar(`${nome}: informe um valor válido com até duas casas decimais.`);
        }
        const numero = Number(texto), centavos = Math.round(numero * 100);
        if (!Number.isFinite(numero) || !Number.isSafeInteger(centavos) || (positivo && centavos < 1)) {
            falhar(`${nome}: informe um valor ${positivo ? 'maior que zero' : 'válido'}.`);
        }
        dados[chave] = numero.toFixed(2);
    }
    return dados;
}
module.exports = { validarConfigValores };
