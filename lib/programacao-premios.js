const { randomInt, createHash } = require('node:crypto');
const PADRAO = { modo: 'fixo', fixo: '', perfis: [] };
function validarProgramacao(body) {
    const erro = mensagem => { throw Object.assign(new Error(mensagem), { status: 400 }); };
    if (!body || !['fixo','aleatorio'].includes(body.modo) || !Array.isArray(body.perfis) || body.perfis.length > 200) erro('Informe o modo e até 200 combinações.');
    const ids = new Set();
    const perfis = body.perfis.map(p => {
        if (!p || typeof p.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(p.id) || ids.has(p.id)) erro('Identificador de combinação inválido ou repetido.');
        ids.add(p.id);
        if (typeof p.nome !== 'string' || !p.nome.trim() || p.nome.trim().length > 80 || typeof p.ativo !== 'boolean') erro('Informe nome e situação da combinação.');
        const valores = {};
        for (const chave of ['linha','cheia','preco']) {
            const v = p[chave];
            if (!['string','number'].includes(typeof v) || !/^\d+(?:\.\d{1,2})?$/.test(String(v)) || !Number.isSafeInteger(Math.round(Number(v)*100)) || Number(v) < (chave==='cheia'?0:0.01)) erro('Informe valores válidos com até duas casas decimais e linha e preço positivos.');
            valores[chave] = Number(Number(v).toFixed(2));
        }
        return { id:p.id, nome:p.nome.trim(), ativo:p.ativo, ...valores };
    });
    const fixo = typeof body.fixo === 'string' ? body.fixo : '';
    if (fixo && !perfis.some(p=>p.id===fixo&&p.ativo)) erro('Escolha uma combinação fixa ativa ou os valores padrão.');
    if (body.modo==='aleatorio' && !perfis.some(p=>p.ativo)) erro('Ative pelo menos uma combinação para usar o modo aleatório.');
    return { modo:body.modo, fixo, perfis };
}
function escolherConfiguracao(programa, padrao, sortear = randomInt) {
    const ativos = programa.perfis.filter(p=>p.ativo);
    const escolhido = programa.modo==='aleatorio' ? ativos[sortear(ativos.length)] : ativos.find(p=>p.id===programa.fixo);
    return escolhido ? { linha:escolhido.linha, cheia:escolhido.cheia, preco:escolhido.preco, nome:escolhido.nome, perfil:escolhido.id } : { ...padrao, nome:'Padrão', perfil:'' };
}
const versaoProgramacao = valor => createHash('sha256').update(valor || '').digest('hex');
module.exports = { PADRAO, validarProgramacao, escolherConfiguracao, versaoProgramacao };
