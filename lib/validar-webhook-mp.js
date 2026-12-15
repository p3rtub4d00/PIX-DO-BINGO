const { createHmac, timingSafeEqual } = require('node:crypto');
function validarWebhookMP(req, body, secret) {
    if (typeof secret !== 'string' || !secret.trim()) throw Object.assign(new Error('Assinatura do webhook não configurada.'), { status: 503 });
    const signature = req.headers?.['x-signature'], requestId = req.headers?.['x-request-id'];
    const queryId = req.query?.['data.id'];
    if (typeof signature !== 'string' || signature.length > 1024 || typeof requestId !== 'string' ||
        !/^[\w-]{1,200}$/.test(requestId) || typeof queryId !== 'string' || !/^[\w-]{1,200}$/.test(queryId)) return false;
    const fields = signature.split(',').map(part => part.trim().split('='));
    const timestamps = fields.filter(([key]) => key === 'ts').map(([, value]) => value);
    const signatures = fields.filter(([key]) => key === 'v1').map(([, value]) => value);
    if (timestamps.length !== 1 || !/^\d{10,16}$/.test(timestamps[0]) || !signatures.length) return false;
    if (body?.data?.id == null || String(body.data.id).toLowerCase() !== queryId.toLowerCase()) return false;
    const manifest = `id:${queryId.toLowerCase()};request-id:${requestId};ts:${timestamps[0]};`;
    const expected = createHmac('sha256', secret).update(manifest).digest();
    return signatures.some(value => /^[a-f0-9]{64}$/i.test(value || '') && timingSafeEqual(expected, Buffer.from(value, 'hex')));
}
module.exports = { validarWebhookMP };
