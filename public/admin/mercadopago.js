(() => {
    const info = document.getElementById('mp-conexao-info');
    const message = document.getElementById('mp-conexao-mensagem');
    const connect = document.getElementById('mp-conectar');
    const disconnect = document.getElementById('mp-desconectar');
    const reload = document.getElementById('mp-atualizar');
    if (!info || !connect || !disconnect || !reload) return;
    let csrf = '';
    const result = new URLSearchParams(location.search).get('mercadopago');
    const messages = {
        conectado: 'Conta conectada. Os novos Pix serão gerados nessa conta.',
        cancelado: 'A autorização foi cancelada. A conexão anterior foi mantida.',
        erro: 'A conexão não foi concluída. Tente novamente pelo botão abaixo.'
    };
    message.textContent = messages[result] || '';
    async function request(path = '', method = 'GET') {
        const response = await fetch('/admin/api/mercadopago' + path, {
            method, credentials: 'same-origin', cache: 'no-store',
            headers: { Accept: 'application/json', 'X-CSRF-Token': csrf }
        });
        if (response.status === 403 && method === 'GET') { location.assign('/admin/login.html'); throw new Error('Entre novamente no painel.'); }
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || 'Não foi possível atualizar a conexão.');
        return data;
    }
    async function load() {
        connect.disabled = disconnect.disabled = true;
        try {
            const data = await request();
            csrf = data.csrf;
            info.textContent = data.legado ? 'Recebimentos pela configuração anterior do servidor.' :
                data.conectado ? `Conta Mercado Pago ${data.contaId} conectada · ${data.producao ? 'Produção' : 'Teste'}.` : 'Nenhuma conta conectada.';
            if (!data.configurado) info.textContent += ' A conexão por conta precisa ser configurada pelo responsável pela instalação.';
            connect.textContent = data.conectado ? 'Trocar ou reconectar conta' : 'Conectar Mercado Pago';
            connect.disabled = !data.configurado;
            disconnect.hidden = !data.conectado;
            disconnect.disabled = !data.conectado;
        } catch (error) { info.textContent = error.message; }
    }
    connect.addEventListener('click', async () => {
        connect.disabled = true;
        try {
            const data = await request('/conectar', 'POST');
            const url = new URL(data.url);
            if (url.origin !== 'https://auth.mercadopago.com.br') throw new Error('Endereço de autorização inválido.');
            location.assign(url.href);
        } catch (error) { message.textContent = error.message; await load(); }
    });
    disconnect.addEventListener('click', async () => {
        if (!confirm('Desconectar esta conta? Novos Pix ficarão indisponíveis até conectar outra conta. Pix já gerados continuam vinculados à conta anterior.')) return;
        disconnect.disabled = true;
        try {
            await request('/desconectar', 'POST');
            message.textContent = 'Conta desconectada para novas cobranças. Pix já gerados continuam na conta original.';
        } catch (error) { message.textContent = error.message; }
        await load();
    });
    reload.addEventListener('click', load);
    load();
})();
