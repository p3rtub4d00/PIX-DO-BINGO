document.addEventListener('DOMContentLoaded', () => {
    const lista = document.getElementById('lista-acessos-clientes');
    const atualizar = document.getElementById('atualizar-acessos-clientes');
    async function carregar() {
        lista.textContent = 'Carregando solicitações...';
        try {
            const response = await fetch('/admin/api/acessos', { headers: { Accept: 'application/json' }, cache: 'no-store' });
            const data = await response.json(); if (!response.ok) throw new Error(data.message || 'Falha ao consultar.');
            lista.textContent = data.solicitacoes.length ? '' : 'Nenhuma solicitação pendente.';
            data.solicitacoes.forEach(item => {
                const row = document.createElement('div'); row.style.marginBottom = '12px';
                const texto = document.createElement('p'); texto.textContent = 'Telefone: ' + item.telefone + ' · Código: ' + item.id;
                const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Autorizar neste aparelho';
                button.addEventListener('click', async () => {
                    if (!confirm('Confirme a titularidade pelo contato cadastrado ' + item.telefone + ' e confira o código da solicitação. Você já fez essa verificação?')) return;
                    button.disabled = true;
                    try {
                        const result = await fetch('/admin/api/acessos/' + encodeURIComponent(item.id) + '/autorizar', {
                            method: 'POST', headers: { Accept: 'application/json' } });
                        const body = await result.json(); if (!result.ok) throw new Error(body.message || 'Falha ao autorizar.');
                        await carregar();
                    } catch (error) { alert(error.message); button.disabled = false; }
                });
                row.append(texto, button); lista.appendChild(row);
            });
        } catch (error) { lista.textContent = error.message; }
    }
    atualizar.addEventListener('click', carregar); carregar();
});
