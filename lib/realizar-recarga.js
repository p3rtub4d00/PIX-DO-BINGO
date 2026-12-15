const { validarRecarga } = require('./validar-recarga');
const { createHash } = require('node:crypto');

async function realizarRecarga({ mongoose, Cambista, TransacaoCredito, body, usuario, pedidoId }) {
    const { cambistaId, valor } = validarRecarga(body);
    if (typeof usuario !== 'string' || !usuario || typeof pedidoId !== 'string' || !/^[A-Za-z0-9_-]{20,100}$/.test(pedidoId)) {
        throw Object.assign(new Error('Atualize o painel e tente novamente. Identificador da recarga inválido.'), { status: 400 });
    }
    const hash = createHash('sha256').update(JSON.stringify(['recarga:v1', usuario, pedidoId])).digest('hex');
    const id = hash.slice(0, 24), centavos = Math.round(valor * 100);
    const conferir = registro => {
        if (registro.recarga_pedido_hash !== hash || registro.tipo !== 'recarga' ||
            String(registro.cambista_id) !== cambistaId || registro.recarga_centavos !== centavos ||
            !Number.isFinite(registro.saldo_apos)) {
            throw Object.assign(new Error('Este pedido já foi usado com outros dados. Confira o histórico de recargas.'), { status: 409 });
        }
        return { success: true, jaProcessada: true, novoSaldo: registro.saldo_apos };
    };
    // O saldo e o histórico usam a mesma sessão e só são confirmados juntos.
    try {
    return await mongoose.connection.transaction(async session => {
        const existente = await TransacaoCredito.findOne({ _id: id }, null, { session });
        if (existente) return conferir(existente);
        const cambista = await Cambista.findByIdAndUpdate(cambistaId,
            { $inc: { saldo_creditos: valor } }, { new: true, session });
        if (!cambista) {
            const error = new Error('Cambista não encontrado.'); error.status = 404; throw error;
        }
        await TransacaoCredito.create([{
            _id: id, recarga_pedido_hash: hash, recarga_centavos: centavos, saldo_apos: cambista.saldo_creditos,
            cambista_id: cambistaId, admin_usuario: usuario,
            valor_alteracao: valor, tipo: 'recarga'
        }], { session });
        return { success: true, jaProcessada: false, novoSaldo: cambista.saldo_creditos };
    }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
    } catch (error) {
        // Outra requisição ou um commit sem resposta pode já ter concluído a operação.
        // A unicidade do _id impede uma segunda confirmação do mesmo pedido.
        let existente;
        try { existente = await TransacaoCredito.findOne({ _id: id }, null,
            { readPreference: 'primary', readConcern: { level: 'majority' } }); } catch { throw error; }
        if (existente) return conferir(existente);
        throw error;
    }
}
module.exports = { realizarRecarga };
