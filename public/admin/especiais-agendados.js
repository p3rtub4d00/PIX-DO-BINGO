(() => {
    const form = document.getElementById('form-especial-agendado');
    if (!form) return;
    const $ = id => document.getElementById(id);
    const lista = $('esp-lista'), msg = $('esp-mensagem');
    let itens = [], editando = null, ocupado = false;
    const brl = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    async function api(url, options = {}) {
        const r = await fetch(url, { ...options, cache: 'no-store', headers: { 'Content-Type': 'application/json', Accept: 'application/json' } });
        if (r.status === 403) { location.href = '/admin/login.html'; throw new Error('Entre novamente no painel.'); }
        const d = await r.json(); if (!r.ok || !d.success) throw new Error(d.message || 'Não foi possível concluir a operação.'); return d;
    }
    function cancelar() { editando = null; form.reset(); $('esp-vendas').checked = true; $('esp-salvar').textContent = 'Cadastrar especial'; $('esp-cancelar').hidden = true; }
    async function carregar() {
        try {
            const d = await api('/admin/api/especiais'); itens = d.especiais; lista.replaceChildren();
            if (!itens.length) lista.textContent = 'Nenhum especial cadastrado.';
            [...itens].sort((a,b) => (a.status === 'concluido') - (b.status === 'concluido') || a.datahora.localeCompare(b.datahora)).forEach(item => {
                const card = document.createElement('article'); card.className = 'especial-admin-card';
                const h = document.createElement('h3'); h.textContent = item.nome;
                const info = document.createElement('p');
                const data = new Date(item.datahora + '-04:00').toLocaleString('pt-BR', { timeZone: 'America/Porto_Velho' });
                const estados = { agendado: 'Agendado', em_andamento: 'Em andamento', concluido: 'Concluído' };
                info.textContent = `${data} (UTC−4) · ${item.suspenso ? 'Legado desativado; salve para reativar' : estados[item.status] || item.status} · ${item.vendas_ativas ? 'Vendas abertas' : 'Vendas fechadas'}`;
                const valores = document.createElement('p'); valores.textContent = `Cartela cheia: ${brl(item.valor)} · Cartela: ${brl(item.preco)}`;
                const vendas = document.createElement('p'); vendas.textContent = `${item.vendas.cartelas} cartelas compradas · ${brl(item.vendas.valor)} confirmados`;
                card.append(h, info, valores, vendas);
                if (item.vendas.atrasados) { const aviso = document.createElement('p'); aviso.className = 'especial-alerta'; aviso.textContent = `${item.vendas.atrasados} pagamento(s) confirmado(s) após o início. Confira as vendas e contate os compradores para resolver o pagamento.`; card.append(aviso); }
                for (const pendencia of item.pendencias || []) {
                    const p = document.createElement('p'); p.className = 'especial-alerta'; p.textContent = `${pendencia.nome_jogador} · ${pendencia.telefone} · ${brl(pendencia.valor_total)} — pagamento tardio para conferência`; card.append(p);
                }
                if (item.status === 'agendado') {
                    const acoes = document.createElement('div'); acoes.className = 'especial-form-acoes';
                    const editar = document.createElement('button'); editar.type = 'button'; editar.textContent = 'Editar / fechar vendas';
                    editar.onclick = () => { editando = item; $('esp-nome').value = item.nome; $('esp-data').value = item.datahora; $('esp-valor').value = item.valor; $('esp-preco').value = item.preco; $('esp-vendas').checked = item.vendas_ativas; $('esp-salvar').textContent = 'Salvar especial'; $('esp-cancelar').hidden = false; form.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
                    const excluir = document.createElement('button'); excluir.type = 'button'; excluir.textContent = 'Excluir'; excluir.className = 'especial-excluir';
                    excluir.onclick = async () => {
                        if (ocupado || !confirm(`Excluir “${item.nome}”? Só será permitido se não houver compras nem Pix vinculados.`)) return;
                        ocupado = true; excluir.disabled = true;
                        try { await api('/admin/api/especiais/' + encodeURIComponent(item._id), { method: 'DELETE' }); if (editando?._id === item._id) cancelar(); msg.textContent = 'Especial excluído.'; await carregar(); }
                        catch (e) { msg.textContent = e.message; }
                        finally { ocupado = false; excluir.disabled = false; }
                    };
                    acoes.append(editar, excluir); card.append(acoes);
                }
                lista.append(card);
            });
        } catch (e) { msg.textContent = e.message; }
    }
    form.addEventListener('submit', async e => {
        e.preventDefault(); if (ocupado) return; ocupado = true; $('esp-salvar').disabled = true; msg.textContent = 'Salvando…';
        try {
            const body = { nome: $('esp-nome').value, datahora: $('esp-data').value, valor: Number($('esp-valor').value), preco: Number($('esp-preco').value), vendas_ativas: $('esp-vendas').checked, revisao: editando?.revisao };
            await api('/admin/api/especiais' + (editando ? '/' + encodeURIComponent(editando._id) : ''), { method: editando ? 'PUT' : 'POST', body: JSON.stringify(body) });
            cancelar(); msg.textContent = 'Especial salvo. A lista pública já foi atualizada.'; await carregar();
        } catch (e) { msg.textContent = e.message; }
        finally { ocupado = false; $('esp-salvar').disabled = false; }
    });
    $('esp-cancelar').onclick = cancelar; $('esp-atualizar').onclick = carregar; carregar();
})();
