document.addEventListener('DOMContentLoaded', () => {
    console.log("Página de Relatórios carregada.");

    const totalArrecadadoEl = document.getElementById('total-arrecadado');
    const totalCartelasEl = document.getElementById('total-cartelas');
    const tabelaCorpo = document.getElementById('tabela-vendas-corpo');
    const filtroAntigas = document.getElementById('ocultar-vendas-antigas');
    const periodoInfo = document.getElementById('vendas-periodo-info');
    const paginador = window.criarPaginacaoAdmin('vendas', carregarRelatorio);
    const formBusca = document.getElementById('form-busca-vendas');
    const inputBusca = document.getElementById('busca-vendas');
    const btnBuscar = document.getElementById('buscar-vendas');
    const btnLimparBusca = document.getElementById('limpar-busca-vendas');
    let buscaAtiva = '', carregando = false;

    // Função para formatar BRL
    function formatarBRL(valor) {
        const numero = parseFloat(valor);
        if (isNaN(numero)) return 'R$ 0,00';
        return numero.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }

    // Função para buscar dados do relatório
    async function carregarRelatorio() {
        if (!tabelaCorpo || !totalArrecadadoEl || !totalCartelasEl) {
            console.error("Elementos do relatório não encontrados!");
            return;
        }
        
        if (filtroAntigas) filtroAntigas.disabled = true;
        carregando = true;
        if (btnBuscar) btnBuscar.disabled = true;
        if (btnLimparBusca) btnLimparBusca.disabled = true;
        paginador.setCarregando(true);
        // Limpa a tabela antes de carregar
        tabelaCorpo.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 20px;">Carregando dados...</td></tr>`;

        try {
            const response = await fetch('/admin/api/vendas?periodo=' + (filtroAntigas?.checked ? '30dias' : 'todas') + '&pagina=' + paginador.pagina + '&busca=' + encodeURIComponent(buscaAtiva), {
                headers: { 'Accept': 'application/json' }
            });

            if (!response.ok) {
                 let errorMsg = `Erro ${response.status}`;
                 try { const errorData = await response.json(); errorMsg = errorData.message || errorMsg; } catch(e){}
                 if(response.status === 403) { // Sessão expirou
                      alert("Sua sessão expirou. Faça login novamente.");
                      window.location.href = '/admin/login.html';
                      return;
                 }
                 throw new Error(errorMsg);
            }
            
            const data = await response.json();
            
            if (data.success) {
                // Preenche os resumos
                totalArrecadadoEl.textContent = formatarBRL(data.totais.faturamento_total);
                totalCartelasEl.textContent = data.totais.cartelas_total || 0;
                
                // Preenche a tabela
                preencherTabela(data.vendas);
                paginador.atualizar(data.paginacao);
                if (periodoInfo) periodoInfo.textContent = (filtroAntigas?.checked
                    ? 'Exibindo os últimos 30 dias.' : 'Exibindo todo o histórico.') +
                    (buscaAtiva ? ' Busca aplicada: ' + buscaAtiva + '.' : '') +
                    ' O filtro apenas oculta vendas da listagem; nenhum registro é apagado.';
            } else {
                throw new Error(data.message || "Erro ao buscar dados.");
            }

        } catch (error) {
            console.error("Falha ao carregar relatório:", error);
            paginador.falhou();
            tabelaCorpo.innerHTML = '';
            const linha = document.createElement('tr');
            const celula = document.createElement('td');
            celula.colSpan = 8;
            celula.textContent = 'Erro ao carregar relatório: ' + error.message;
            linha.appendChild(celula); tabelaCorpo.appendChild(linha);
            totalArrecadadoEl.textContent = '--'; totalCartelasEl.textContent = '--';
        } finally {
            carregando = false;
            if (btnBuscar) btnBuscar.disabled = false;
            if (btnLimparBusca) btnLimparBusca.disabled = false;
            paginador.setCarregando(false);
            if (filtroAntigas) filtroAntigas.disabled = false;
        }
    }

    // Função para preencher a tabela com os dados
    function preencherTabela(vendas) {
        tabelaCorpo.innerHTML = ''; // Limpa "Carregando..."
        if (!vendas || vendas.length === 0) {
            tabelaCorpo.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 20px;">Nenhuma venda encontrada no período selecionado.</td></tr>`;
            return;
        }
        
        vendas.forEach(venda => {
            const linha = document.createElement('tr');
            
            // Adiciona classe de estilo para o tipo
            const tipoClasse = venda.tipo_venda === 'Manual' ? 'tipo-manual' : 'tipo-online';
            
            linha.innerHTML = `
                <td class="col-data">${venda.data_formatada || '--'}</td>
                <td class="col-sorteio">${venda.sorteio_id}</td>
                <td class="col-nome">${venda.nome_jogador.replace(/</g, "&lt;")}</td>
                <td class="col-telefone">${venda.telefone || '--'}</td>
                <td class="col-qtd">${venda.quantidade_cartelas}</td>
                <td class="col-valor">${formatarBRL(venda.valor_total)}</td>
                <td class="col-tipo"><span class="${tipoClasse}">${venda.tipo_venda}</span></td>
            `;
            const acao = document.createElement('td');
            if (venda.tipo_venda === 'Manual' && (venda._id || venda.id)) {
                const link = document.createElement('a');
                link.textContent = 'Reimprimir';
                link.href = '/admin/reimprimir.html?venda=' + encodeURIComponent(String(venda._id || venda.id));
                link.target = '_blank'; link.rel = 'noopener';
                acao.appendChild(link);
            } else { acao.textContent = '—'; }
            linha.appendChild(acao);
            tabelaCorpo.appendChild(linha);
        });
    }

    if (filtroAntigas) filtroAntigas.addEventListener('change', () => {
        paginador.resetar(); return carregarRelatorio();
    });

    formBusca?.addEventListener('submit', event => {
        event.preventDefault();
        if (carregando) return;
        buscaAtiva = inputBusca.value.trim();
        paginador.resetar(); return carregarRelatorio();
    });
    btnLimparBusca?.addEventListener('click', () => {
        if (carregando) return;
        inputBusca.value = ''; buscaAtiva = '';
        paginador.resetar(); return carregarRelatorio();
    });

    // Carrega o relatório ao iniciar a página
    carregarRelatorio();
});
