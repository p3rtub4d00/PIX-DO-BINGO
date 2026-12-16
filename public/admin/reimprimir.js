document.addEventListener('DOMContentLoaded', async () => {
    const container = document.getElementById('cartelas-preview-container');
    const status = document.getElementById('reimpressao-status');
    const info = document.getElementById('reimpressao-info');
    const imprimir = document.getElementById('reimprimir-agora');
    imprimir.addEventListener('click', () => { if (!imprimir.disabled) window.print(); });
    function texto(tag, valor, classe) {
        const el = document.createElement(tag);
        if (classe) el.classList.add(classe);
        el.textContent = String(valor ?? ''); return el;
    }
    try {
        const id = new URLSearchParams(window.location.search).get('venda');
        if (!id || !/^[a-fA-F0-9]{24}$/.test(id)) throw new Error('ID da venda inválido. Volte ao histórico e selecione uma venda manual.');
        const response = await fetch('/admin/api/vendas/' + encodeURIComponent(id) + '/cartelas', {
            headers: { Accept: 'application/json' }, cache: 'no-store', credentials: 'same-origin'
        });
        const data = await response.json();
        if (response.status === 403) {
            document.getElementById('reimpressao-login').hidden = false;
            throw new Error('Sua sessão expirou. Entre no painel e abra novamente a venda para reimprimir.');
        }
        if (!response.ok || !data.success) throw new Error(data.message || 'Não foi possível consultar esta venda.');
        for (const cartela of data.cartelas) {
            const card = document.createElement('div'); card.classList.add('mini-cartela');
            const header = document.createElement('div'); header.classList.add('mini-cartela-header');
            header.appendChild(texto('span', data.nome, 'nome-jogador'));
            header.appendChild(texto('span', 'Sorteio: #' + cartela.s_id));
            header.appendChild(texto('span', 'ID: ' + cartela.c_id));
            card.appendChild(header);
            const grid = document.createElement('div'); grid.classList.add('mini-cartela-grid');
            for (const linha of cartela.data) for (const numero of linha) {
                const cell = texto('div', numero, 'mini-cartela-num');
                if (numero === 'FREE') cell.classList.add('free');
                grid.appendChild(cell);
            }
            card.appendChild(grid);
            if (data.codigoManual) card.appendChild(texto('div', 'Meus jogos • Código privado da compra: ' + data.codigoManual, 'mini-cartela-footer'));
            card.appendChild(texto('div', 'Reimpressão da cartela original. Atenção: em caso de prêmio (Linha ou Cheia), entre em contato pelo WhatsApp 69 99908-3361 para resgatar. O pagamento do prêmio pode demorar até 48h.', 'mini-cartela-footer'));
            container.appendChild(card);
        }
        info.textContent = `Venda #${data.vendaId} · ${data.cartelas.length} cartela(s) original(is). Nenhuma nova venda foi gerada.`;
        status.textContent = 'Confira as cartelas e clique em Imprimir cartelas.';
        imprimir.disabled = false;
    } catch (error) {
        container.textContent = ''; status.textContent = error.message;
        imprimir.disabled = true;
    }
});
