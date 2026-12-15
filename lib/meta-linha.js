// Valores inteiros em centavos; uma reserva por rodada, persistida em transação.
function planejarReserva(total, base, consumido, meta, premio) {
    const saldo = Math.max(0, total - base - consumido);
    const liberar = meta > 0 && premio > 0 && saldo >= meta;
    return { liberar, saldo: saldo - (liberar ? meta : 0), debito: liberar ? meta : 0 };
}
function mesmaOferta(a, b) {
    return a && b && Boolean(a.reservada) === Boolean(b.reservada) && Number(a.linha) === Number(b.linha) && Number(a.cheia) === Number(b.cheia);
}
function criarGestorMeta({ mongoose, Venda, Controle, Oferta }) {
    const totalVendas = async session => {
        let q = Venda.aggregate([{ $match: { tipo_sorteio: 'regular' } },
            { $group: { _id: null, total: { $sum: { $round: [{ $multiply: ['$valor_total', 100] }, 0] } } } }]);
        if (session) q = q.session(session);
        return Number((await q)[0]?.total || 0);
    };
    async function inicializar(rodadas, premio, cheia) {
        await Controle.init(); await Oferta.init();
        const session = await mongoose.startSession();
        try { await session.withTransaction(async () => {
            if (await Controle.findById('regular').session(session)) return;
            const base = await totalVendas(session);
            await Controle.create([{ _id: 'regular', base, consumido: 0, criadoEm: new Date() }], { session });
            for (const id of rodadas) await Oferta.updateOne({ _id: String(id) }, { $setOnInsert: {
                linha: Number(premio), cheia: Number(cheia), origem: 'transicao', metaCentavos: 0
            } }, { upsert: true, session });
        }); } finally { await session.endSession(); }
    }
    async function preparar(id, meta, premio, cheia, configuracao = {}) {
        const session = await mongoose.startSession();
        try { await session.withTransaction(async () => {
            if (await Oferta.findById(String(id)).session(session)) return;
            const controle = await Controle.findById('regular').session(session);
            if (!controle) throw Error('Controle da meta não inicializado.');
            const p = planejarReserva(await totalVendas(session), controle.base, controle.consumido,
                Math.round(Number(meta) * 100), Math.round(Number(premio) * 100));
            // Escrita no mesmo documento serializa reservas concorrentes de rodadas diferentes.
            await Controle.updateOne({ _id: 'regular' }, { $inc: { consumido: p.debito, revisao: 1 } }, { session });
            await Oferta.create([{ _id: String(id), linha: Number(premio),
                cheia: Number(cheia), origem: 'meta', metaCentavos: p.debito,
                preco:configuracao.preco, nome:configuracao.nome, perfil:configuracao.perfil, linha_programada:Number(premio) }], { session });
        }); return await Oferta.findById(String(id)).lean(); }
        finally { await session.endSession(); }
    }
    async function status(meta) {
        const c = await Controle.findById('regular').lean();
        return { meta: Number(meta), saldo: c ? Math.max(0, await totalVendas() - c.base - c.consumido) / 100 : 0,
            inicio: c?.criadoEm };
    }
    async function devolverSemVendas(id) {
        const session = await mongoose.startSession();
        try { await session.withTransaction(async () => {
            const o = await Oferta.findById(String(id)).session(session);
            if (!o || !o.metaCentavos || o.devolvida) return;
            if (await Venda.exists({ tipo_sorteio: 'regular', sorteio_id: Number(id) }).session(session)) return;
            await Oferta.updateOne({ _id: String(id) }, { $set: { devolvida: true } }, { session });
            await Controle.updateOne({ _id: 'regular' }, { $inc: { consumido: -o.metaCentavos, revisao: 1 } }, { session });
        }); } finally { await session.endSession(); }
    }
    return { inicializar, preparar, status, devolverSemVendas };
}
module.exports = { planejarReserva, mesmaOferta, criarGestorMeta };
