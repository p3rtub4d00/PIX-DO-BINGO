const fuso = 'America/Porto_Velho';
const formatador = new Intl.DateTimeFormat('en-CA', {
    timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

function partesLocais(data) {
    return Object.fromEntries(formatador.formatToParts(data)
        .filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]));
}

// Converte a meia-noite do calendário local em UTC usando o fuso, não o horário do servidor.
function meiaNoiteEmUtc(alvoUtc) {
    let instante = alvoUtc;
    for (let tentativa = 0; tentativa < 3; tentativa++) {
        const p = partesLocais(new Date(instante));
        const representacaoLocal = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
        const ajuste = alvoUtc - representacaoLocal;
        if (ajuste === 0) return new Date(instante);
        instante += ajuste;
    }
    throw new Error('Não foi possível calcular a meia-noite de Porto Velho.');
}

function intervaloDiaPortoVelho(agora = new Date()) {
    if (!(agora instanceof Date) || !Number.isFinite(agora.getTime())) {
        throw new Error('Data inválida para calcular o período financeiro.');
    }
    const p = partesLocais(agora);
    return {
        inicio: meiaNoiteEmUtc(Date.UTC(p.year, p.month - 1, p.day)),
        fimExclusivo: meiaNoiteEmUtc(Date.UTC(p.year, p.month - 1, p.day + 1))
    };
}

module.exports = { intervaloDiaPortoVelho };
