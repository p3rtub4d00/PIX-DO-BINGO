const { randomBytes } = require('node:crypto');
const { validarConfigEspecial } = require('./validar-config-especial');
const erro = (mensagem, status = 400) => Object.assign(new Error(mensagem), { status });
function validarEspecial(body, atual, agora = Date.now()) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw erro('Informe os dados do sorteio.');
    const nome = typeof body.nome === 'string' ? body.nome.trim() : '';
    if (!nome || nome.length > 100) throw erro('Informe um nome de até 100 caracteres.');
    const dinheiro = (value, label) => {
        if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 10000000 || Math.abs(value * 100 - Math.round(value * 100)) > 0.000001) throw erro(`${label}: informe um valor positivo com até dois decimais.`);
        return Math.round(value * 100) / 100;
    };
    if (typeof body.vendas_ativas !== 'boolean') throw erro('Selecione se as vendas estão abertas.');
    // Mantém o mesmo fuso do restante do sistema: UTC−4.
    validarConfigEspecial({ sorteio_especial_ativo: 'true', sorteio_especial_datahora: body.datahora },
        { ativo: atual ? 'true' : 'false', datahora: atual?.datahora || '' }, agora);
    return { nome, datahora: body.datahora.endsWith(':00') && body.datahora.length === 19 ? body.datahora.slice(0,16) : body.datahora, suspenso: false, valor: dinheiro(body.valor, 'Prêmio'),
        preco: dinheiro(body.preco, 'Cartela'), vendas_ativas: body.vendas_ativas };
}
function mudouOferta(a, b) { return a.datahora !== b.datahora || a.valor !== b.valor || a.preco !== b.preco; }
function instante(especial) { return Date.parse(especial.datahora + '-04:00'); }
function podeVender(especial, agora = Date.now()) {
    return !!especial && especial.status === 'agendado' && !especial.suspenso && especial.vendas_ativas === true && instante(especial) > agora;
}
function publicos(lista, agora = Date.now()) {
    return lista.filter(e => podeVender(e, agora)).sort((a,b) => instante(a)-instante(b)).map(e => ({
        id: String(e._id), nome: e.nome, datahora: e.datahora, valor: e.valor, preco: e.preco
    }));
}
function criarGestorEspeciais({ Especial, Venda, PagamentoPendente }) {
    async function vinculado(id) {
        return !!(await PagamentoPendente.exists({ sorteio_id_especial: id }) ||
            await Venda.exists({ tipo_sorteio: 'especial_agendado', sorteio_id_especial: id }));
    }
    async function salvar(body, id) {
        const atual = id ? await Especial.findById(id).lean() : null;
        if (id && !atual) throw erro('Sorteio não encontrado.', 404);
        if (atual && atual.status !== 'agendado') throw erro('Este sorteio já começou ou foi concluído.', 409);
        const dados = validarEspecial(body, atual);
        const outros = await Especial.find({ _id: { $ne: id || '' }, status: { $ne: 'concluido' } }).lean();
        const conflito = outros.some(e => instante(e) === instante(dados));
        if (conflito) throw erro('Já existe um especial neste horário. Escolha outro horário.', 409);
        if (atual && mudouOferta(atual, dados) && await vinculado(id)) throw erro('Há cartelas ou Pix vinculados. Data, prêmio e preço devem ser preservados.', 409);
        if (!atual) {
            if (await Especial.countDocuments({ status: 'agendado' }) >= 200) throw erro('Limite de 200 especiais agendados.', 409);
            return Especial.create({ _id: randomBytes(12).toString('hex'), ...dados, status: 'agendado', revisao: 1 });
        }
        if (body.revisao !== atual.revisao) throw erro('Sorteio alterado em outra janela. Recarregue antes de salvar.', 409);
        const result = await Especial.findOneAndUpdate({ _id: id, status: 'agendado', revisao: atual.revisao },
            { $set: dados, $inc: { revisao: 1 } }, { new: true });
        if (!result) throw erro('Sorteio alterado. Recarregue antes de salvar.', 409);
        return result;
    }
    async function excluir(id) {
        const atual = await Especial.findById(id).lean();
        if (!atual) throw erro('Sorteio não encontrado.', 404);
        if (atual.status !== 'agendado' || await vinculado(id)) throw erro('Só é possível excluir especiais agendados sem compras nem Pix vinculados.', 409);
        await Especial.deleteOne({ _id: id, status: 'agendado', revisao: atual.revisao });
    }
    return { salvar, excluir };
}
module.exports = { validarEspecial, mudouOferta, instante, podeVender, publicos, criarGestorEspeciais };
