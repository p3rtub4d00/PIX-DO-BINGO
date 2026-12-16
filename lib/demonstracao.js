const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { randomInt } = require('node:crypto');

const nomes = readFileSync(join(__dirname, '..', 'nomes-ficticios-1000.txt'), 'utf8')
    .trim().split(/\r?\n/).map(nome => nome.trim());
if (nomes.length !== 1000 || new Set(nomes).size !== 1000 || nomes.includes('')) {
    throw new Error('A lista de demonstração deve conter 1.000 nomes distintos.');
}

function participantesVirtuais(jogadores, minimo, maximo) {
    if (!Number.isInteger(minimo) || !Number.isInteger(maximo)
        || minimo <= 0 || maximo < minimo || maximo > nomes.length) return [];
    const quantidade = randomInt(minimo, maximo + 1);
    const demonstracao = Object.keys(jogadores).length === 0;
    const opcoes = nomes.slice();
    for (let i = 0; i < quantidade; i++) {
        const j = randomInt(i, opcoes.length);
        [opcoes[i], opcoes[j]] = [opcoes[j], opcoes[i]];
    }
    return opcoes.slice(0, quantidade).map(nome => ({
        nome: demonstracao ? nome : nome + ' (virtual)', demonstracao
    }));
}

module.exports = { participantesVirtuais };
