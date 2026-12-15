const { validarRecarga } = require('./validar-recarga');

async function realizarRecarga({ mongoose, Cambista, TransacaoCredito, body, usuario }) {
    const { cambistaId, valor } = validarRecarga(body);
    // O saldo e o histórico usam a mesma sessão e só são confirmados juntos.
    return mongoose.connection.transaction(async session => {
        const cambista = await Cambista.findByIdAndUpdate(cambistaId,
            { $inc: { saldo_creditos: valor } }, { new: true, session });
        if (!cambista) {
            const error = new Error('Cambista não encontrado.'); error.status = 404; throw error;
        }
        await TransacaoCredito.create([{
            cambista_id: cambistaId, admin_usuario: usuario,
            valor_alteracao: valor, tipo: 'recarga'
        }], { session });
        return { success: true, novoSaldo: cambista.saldo_creditos };
    }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
}
module.exports = { realizarRecarga };
