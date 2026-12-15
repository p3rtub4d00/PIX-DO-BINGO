const { createHash } = require('node:crypto');
function criarLimiteAcesso({ Model, namespace, obterConta, maxIP = 60, maxConta = 10, janelaMs = 15 * 60 * 1000, agora = Date.now }) {
    return async function (req, res, next) {
        const now = agora(), janela = Math.floor(now / janelaMs);
        const retry = Math.max(1, Math.ceil(((janela + 1) * janelaMs - now) / 1000));
        const ip = String(req.ip || req.socket?.remoteAddress || 'desconhecido');
        const conta = String(obterConta(req) || '').slice(0, 100);
        try {
            for (const [tipo, value, max] of [['ip', ip, maxIP], ['conta', ip + ':' + conta, maxConta]]) {
                const id = createHash('sha256').update(JSON.stringify([namespace, req.path, janela, tipo, value])).digest('hex');
                const update = { $inc: { total: 1 }, $setOnInsert: { expira_em: new Date((janela + 2) * janelaMs) } };
                let result;
                try { result = await Model.findOneAndUpdate({ _id: id }, update, { upsert: true, new: true }); }
                catch (error) {
                    if (error.code !== 11000) throw error;
                    result = await Model.findOneAndUpdate({ _id: id }, { $inc: { total: 1 } }, { new: true });
                }
                if (!result || result.total > max) {
                    res.set('Retry-After', String(retry));
                    return res.status(429).json({ success: false, message: 'Muitas tentativas. Aguarde alguns minutos antes de tentar novamente.' });
                }
            }
            next();
        } catch {
            res.status(503).json({ success: false, message: 'Não foi possível verificar o acesso com segurança. Tente novamente.' });
        }
    };
}
module.exports = { criarLimiteAcesso };
