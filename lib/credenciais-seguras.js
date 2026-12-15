const { createHash } = require('node:crypto');
function segredoSessao(valor) {
    if (typeof valor !== 'string' || valor.length < 32 || valor === 'segredo_padrao_troque_isso') {
        throw new Error('SESSION_SECRET deve estar configurado com uma chave privada forte.');
    }
    return valor;
}
async function prepararAdmin({ Admin, bcrypt, senhaInicial }) {
    let admin = await Admin.findOne({ usuario: 'admin' });
    if (senhaInicial) {
        if (senhaInicial.length < 16 || !/[a-z]/.test(senhaInicial) || !/[A-Z]/.test(senhaInicial) || !/\d/.test(senhaInicial)) {
            throw new Error('A senha de inicialização administrativa deve ser forte.');
        }
        const fingerprint = createHash('sha256').update(senhaInicial).digest('hex');
        if (!admin || admin.seguranca_bootstrap_hash !== fingerprint) {
            const senha = await bcrypt.hash(senhaInicial, 12);
            if (!admin) admin = await Admin.create({ usuario: 'admin', senha, seguranca_bootstrap_hash: fingerprint });
            else { admin.senha = senha; admin.seguranca_bootstrap_hash = fingerprint; await admin.save(); }
        }
    }
    if (!admin || typeof admin.senha !== 'string' || !admin.senha.startsWith('$2') ||
        await bcrypt.compare('admin123', admin.senha)) {
        throw new Error('Administrador sem credenciais seguras. Configure ADMIN_BOOTSTRAP_PASSWORD para concluir a migração.');
    }
}
module.exports = { segredoSessao, prepararAdmin };
