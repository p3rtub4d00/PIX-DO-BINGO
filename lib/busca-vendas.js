function filtroBuscaVendas(valor = '') {
    if (typeof valor !== 'string' || valor.trim().length > 80) {
        const error = new Error('Informe uma busca com até 80 caracteres.'); error.status = 400; throw error;
    }
    const busca = valor.trim();
    if (!busca) return {};
    const escapar = texto => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const literal = new RegExp(escapar(busca), 'i');
    let telefone = literal;
    if (/^[\d\s()+.\-]+$/.test(busca)) {
        const digitos = busca.replace(/\D/g, '');
        if (digitos) telefone = new RegExp(digitos.split('').join('[\\s().+\\-]*'));
    }
    const alternativas = [{ nome_jogador: literal }, { telefone }, { sorteio_id_especial: literal }];
    const numero = busca.replace(/^#/, '');
    if (/^\d+$/.test(numero) && Number.isSafeInteger(Number(numero)) && Number(numero) > 0) {
        alternativas.push({ sorteio_id: Number(numero) });
    }
    return { $or: alternativas };
}
module.exports = { filtroBuscaVendas };
