(() => {
    function token() {
        let value = localStorage.getItem('pix_bingo_acesso_privado_v1');
        if (!/^[a-f0-9]{64}$/.test(value || '')) {
            value = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('');
            localStorage.setItem('pix_bingo_acesso_privado_v1', value);
        }
        return value;
    }
    const protegidos = new Set(['criarPagamento', 'criarPagamentoEspecial', 'checarMeuPagamento',
        'buscarCartelasPorTelefone', 'checarMeusPremios', 'buscarMinhasCartelas', 'registerPlayer']);
    window.bingoAcesso = { token, socket(socket) {
        const emit = socket.emit.bind(socket);
        socket.emit = (evento, dados, ...args) => emit(evento,
            protegidos.has(evento) ? { ...dados, acessoToken: token() } : dados, ...args);
        return socket;
    } };
    document.addEventListener('DOMContentLoaded', () => {
        const botao = document.getElementById('btn-solicitar-acesso');
        botao?.addEventListener('click', async () => {
            botao.disabled = true;
            try {
                const telefone = document.getElementById('modal-telefone-recuperar').value;
                const response = await fetch('/api/acesso/solicitar', { method: 'POST',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify({ telefone, acessoToken: token() }) });
                const data = await response.json();
                if (!response.ok) throw new Error(data.message || 'Não foi possível solicitar acesso.');
                alert('Solicitação registrada: ' + data.codigo + '. Entre em contato com a administração pelo telefone cadastrado. Após a confirmação, consulte suas cartelas novamente neste aparelho.');
            } catch (error) { alert(error.message); }
            finally { botao.disabled = false; }
        });
    });
})();
