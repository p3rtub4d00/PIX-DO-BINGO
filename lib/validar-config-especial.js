function validarConfigEspecial(dados, atual = {}, agora = Date.now()) {
    const falhar = message => { const error = new Error(message); error.status = 400; throw error; };
    const temAtivo = Object.hasOwn(dados, 'sorteio_especial_ativo');
    const temData = Object.hasOwn(dados, 'sorteio_especial_datahora');
    if (!temAtivo && !temData) return dados;
    const result = { ...dados };
    if (temAtivo) {
        if (![true, false, 'true', 'false'].includes(dados.sorteio_especial_ativo)) {
            falhar('Sorteio especial: selecione ativado ou desativado.');
        }
        result.sorteio_especial_ativo = String(dados.sorteio_especial_ativo);
    }
    const ativo = (result.sorteio_especial_ativo ?? atual.ativo) === 'true';
    const data = temData ? dados.sorteio_especial_datahora : (atual.datahora || '');
    if (typeof data !== 'string') falhar('Sorteio especial: informe uma data e hora válidas.');
    if (atual.emAndamento && data !== atual.datahora) {
        falhar('A data do sorteio especial em andamento não pode ser alterada.');
    }
    if (!data) {
        if (ativo) falhar('Informe a data e a hora antes de ativar o sorteio especial.');
        return result;
    }
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(data)) {
        falhar('Sorteio especial: informe uma data e hora válidas no horário UTC−4.');
    }
    // Mesmo fuso já usado pelo agendador, independente do fuso do servidor.
    const instante = Date.parse(data + '-04:00');
    const local = Number.isFinite(instante) ? new Date(instante - 4 * 60 * 60 * 1000).toISOString().slice(0, 19) : '';
    if (!local || local !== (data.length === 16 ? data + ':00' : data)) {
        falhar('Sorteio especial: a data ou o horário informados não existem.');
    }
    const novaAtivacao = atual.ativo !== 'true' || data !== atual.datahora;
    if (ativo && novaAtivacao && instante <= agora) {
        falhar('Escolha uma data e hora futuras para ativar o sorteio especial (UTC−4).');
    }
    return result;
}
module.exports = { validarConfigEspecial };
