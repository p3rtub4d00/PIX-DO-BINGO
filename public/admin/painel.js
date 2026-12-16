document.addEventListener('DOMContentLoaded', () => {

    // --- INÍCIO: SOCKET.IO E STATUS REAL ---
    let socket;
    try {
        socket = io();
        console.log("Conectado ao servidor Socket.IO para status.");
    } catch (err) {
        console.error("Erro ao conectar ao Socket.IO:", err);
        const errorEl = document.getElementById('admin-status-error');
        if (errorEl) {
            errorEl.textContent = "Erro de conexão com o servidor para status em tempo real.";
            errorEl.style.display = 'block';
        }
    }

    // Seletores para os elementos de status
    const statusJogoEl = document.getElementById('admin-status-jogo');
    const sorteioAtualEl = document.getElementById('admin-sorteio-atual');
    const tempoRestanteEl = document.getElementById('admin-tempo-restante');
    const jogadoresReaisEl = document.getElementById('admin-jogadores-reais');
    const vendasProximoEl = document.getElementById('admin-vendas-proximo');
    const receitaDiaEl = document.getElementById('admin-receita-dia');
    const proximoSorteioIdEl = document.getElementById('admin-proximo-sorteio-id');
    const adminStatusErrorEl = document.getElementById('admin-status-error');

    // Função para formatar o tempo restante
    function formatarTempo(segundos) {
        if (segundos === null || segundos === undefined || segundos < 0) return "--:--";
        const min = Math.floor(segundos / 60);
        const seg = segundos % 60;
        return `${min}:${seg < 10 ? '0' : ''}${seg}`;
    }

    // Função para formatar valores BRL
    function formatarBRL(valor) {
        const numero = parseFloat(valor);
        if (isNaN(numero) || valor === null || valor === undefined) return 'R$ --,--';
        return numero.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }

    // Função para atualizar a interface com os dados de status
    function atualizarStatusAdmin(data) {
        if (!statusJogoEl) return; // Se os elementos não existem, não faz nada
        if (data.error) {
            if (adminStatusErrorEl) {
                adminStatusErrorEl.textContent = `Erro ao buscar status: ${data.error}`;
                adminStatusErrorEl.style.display = 'block';
            }
            return;
        }
        if (adminStatusErrorEl) adminStatusErrorEl.style.display = 'none';

        const metaStatus = document.getElementById('meta-linha-status');
        if (metaStatus && data.metaLinha) metaStatus.textContent = `Saldo acumulado: ${formatarBRL(data.metaLinha.saldo)} • Meta por reserva: ${formatarBRL(data.metaLinha.meta)} • Compras aguardando prêmios compatíveis: ${data.metaLinha.comprasAguardando || 0}`;
        statusJogoEl.textContent = data.estado ? data.estado.replace('_', ' ') : 'Desconhecido';
        sorteioAtualEl.textContent = `#${data.sorteioAtual || '---'}`;
        tempoRestanteEl.textContent = formatarTempo(data.tempoRestante);
        jogadoresReaisEl.textContent = data.jogadoresReais !== undefined ? data.jogadoresReais : '--';
        
        if (data.vendasProximoSorteio) {
            const qtd = data.vendasProximoSorteio.qtd_cartelas || 0;
            const valor = data.vendasProximoSorteio.valor_total || 0;
            vendasProximoEl.textContent = `${qtd} cartelas (${formatarBRL(valor)})`;
        } else {
             vendasProximoEl.textContent = `0 cartelas (R$ 0,00)`;
        }
         if(proximoSorteioIdEl) proximoSorteioIdEl.textContent = data.proximoSorteioId || '---';

        receitaDiaEl.textContent = formatarBRL(data.receitaDoDia);
    }

    // Pede atualização de status a cada 5 segundos
    if (socket) {
        setInterval(() => {
            socket.emit('getAdminStatus');
        }, 5000); // 5000 ms = 5 segundos

        // Ouve a resposta do servidor
        socket.on('adminStatusUpdate', (data) => {
            console.log("Status recebido:", data);
            atualizarStatusAdmin(data);
        });

        // Pede o status uma vez assim que a página carrega
        socket.emit('getAdminStatus'); 
    }
    // --- FIM: SOCKET.IO E STATUS REAL ---


    // --- SEÇÃO GERADOR DE CARTELAS ---
    const formGerarCartelas = document.getElementById('form-gerar-cartelas');
    const nomeInput = document.getElementById('manual-nome');
    const telefoneInput = document.getElementById('manual-telefone');
    const quantidadeInput = document.getElementById('quantidade-manual');
    const btnGerar = document.getElementById('btn-gerar-manual');
    const previewContainer = document.getElementById('cartelas-preview-container');
    const avisoImpressao = document.getElementById('aviso-impressao');
    const btnImprimir = document.getElementById('btn-imprimir');

    const pedidoStorageKey = 'pix-bingo-venda-manual-pendente-v1';
    let pedidoPendente = null;
    try {
        pedidoPendente = JSON.parse(sessionStorage.getItem(pedidoStorageKey) || 'null');
        if (pedidoPendente && nomeInput && telefoneInput && quantidadeInput) {
            nomeInput.value = pedidoPendente.dados.nome;
            telefoneInput.value = pedidoPendente.dados.telefone;
            quantidadeInput.value = pedidoPendente.dados.quantidade;
        }
    } catch (error) { pedidoPendente = null; }
    function obterPedidoManual(dados) {
        if (pedidoPendente && JSON.stringify(pedidoPendente.dados) !== JSON.stringify(dados)) {
            throw new Error('Há uma venda sem confirmação. Tente novamente com os dados anteriores antes de iniciar outra venda.');
        }
        if (!pedidoPendente) {
            pedidoPendente = { id: crypto.randomUUID(), dados };
        }
        // Se não for possível guardar o pedido, não envia uma venda que não possa ser recuperada.
        sessionStorage.setItem(pedidoStorageKey, JSON.stringify(pedidoPendente));
        return pedidoPendente.id;
    }

    if (formGerarCartelas && nomeInput && telefoneInput && quantidadeInput && btnGerar && previewContainer && avisoImpressao && btnImprimir) {
        formGerarCartelas.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (btnGerar.disabled) return;
            const nome = nomeInput.value.trim();
            const telefone = telefoneInput.value.trim();
            const quantidade = parseInt(quantidadeInput.value);
            if (!nome) { alert("Por favor, insira o Nome do Jogador."); nomeInput.focus(); return; }
            if (!quantidade || quantidade < 1 || quantidade > 100) { alert("Por favor, insira uma quantidade entre 1 e 100."); quantidadeInput.focus(); return; }
            console.log(`Solicitando ${quantidade} cartelas para ${nome} ao servidor...`);
            btnGerar.disabled = true; btnGerar.textContent = 'Gerando...';
            previewContainer.innerHTML = ''; avisoImpressao.textContent = 'Gerando cartelas...';
            avisoImpressao.style.display = 'block'; btnImprimir.style.display = 'none';
            try {
                const ofertaResposta = await fetch('/api/oferta-regular', { cache: 'no-store' });
                if (!ofertaResposta.ok) throw new Error('Não foi possível consultar os prêmios.');
                const oferta = await ofertaResposta.json();
                if (!pedidoPendente && !confirm(`Sorteio #${oferta.rodada}. Linha: ${oferta.linha > 0 ? formatarBRL(oferta.linha) : 'não disponível'}. Cartela cheia: ${formatarBRL(oferta.cheia)}. Preço por cartela: ${formatarBRL(oferta.preco)}. Participantes virtuais controlados pelo sistema podem disputar a cartela cheia e a linha, salvo reserva da linha aos jogadores reais. Vale horizontal, vertical ou uma das duas diagonais. Informe os prêmios ao comprador. Confirmar venda?`)) return;
                const pedidoId = obterPedidoManual({ nome, telefone, quantidade });
                const response = await fetch('/admin/gerar-cartelas', {
                    method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Idempotency-Key': pedidoId },
                    body: JSON.stringify({ nome, telefone, quantidade, oferta }),
                });
                if (!response.ok) {
                    let errorMsg = `Erro ${response.status}`;
                    try { const errorData = await response.json(); errorMsg = errorData.message || errorMsg; } catch(e){}
                    if (response.status === 400) {
                        sessionStorage.removeItem(pedidoStorageKey); pedidoPendente = null;
                    }
                    if(response.status === 403) { alert("Sua sessão expirou. Faça login novamente."); window.location.href = '/admin/login.html'; return; }
                    throw new Error(errorMsg);
                }
                const cartelas = await response.json();
                if (cartelas && cartelas.length > 0) {
                    sessionStorage.removeItem(pedidoStorageKey); pedidoPendente = null;
                    cartelas.forEach(cartelaObj => {
                        previewContainer.appendChild(criarVisualCartela(cartelaObj, nome));
                    });
                    avisoImpressao.style.display = 'none';
                    btnImprimir.style.display = 'block';
                    nomeInput.value = '';
                    telefoneInput.value = '';
                    quantidadeInput.value = '1';
                } else { avisoImpressao.textContent = 'Nenhuma cartela foi gerada.'; btnImprimir.style.display = 'none'; }
            } catch (error) {
                console.error("Erro ao gerar cartelas:", error); alert(`Erro: ${error.message}`);
                avisoImpressao.textContent = `Erro: ${error.message}`; avisoImpressao.style.display = 'block'; btnImprimir.style.display = 'none';
            } finally { btnGerar.disabled = false; btnGerar.textContent = 'Gerar e Registrar'; }
        });

        btnImprimir.addEventListener('click', () => { window.print(); });

    } else {
        console.warn("Alguns elementos do gerador de cartelas não foram encontrados. A Geração Manual pode não funcionar.");
    }


    // ==========================================================
    // ===== MODIFICAÇÃO: Função criarVisualCartela =====
    // ==========================================================
    function criarVisualCartela(cartelaObj, nomeJogador) {
        const divCartela = document.createElement('div'); divCartela.classList.add('mini-cartela');
        
        // 1. Cabeçalho
        const header = document.createElement('div'); header.classList.add('mini-cartela-header');
        const nomeEl = document.createElement('span');
        nomeEl.classList.add('nome-jogador');
        nomeEl.textContent = nomeJogador || '';
        const sorteioEl = document.createElement('span');
        sorteioEl.textContent = `Sorteio: #${cartelaObj?.s_id || '?'}`;
        const idEl = document.createElement('span');
        idEl.textContent = `ID: ${cartelaObj?.c_id || '?'}`;
        header.appendChild(nomeEl);
        header.appendChild(sorteioEl);
        header.appendChild(idEl);
        divCartela.appendChild(header);
        
        // 2. Grid de Números
        const grid = document.createElement('div'); grid.classList.add('mini-cartela-grid');
        const matriz = cartelaObj?.data || [];
        for (let i = 0; i < 5; i++) {
            for (let j = 0; j < 5; j++) {
                const numDiv = document.createElement('div'); numDiv.classList.add('mini-cartela-num');
                const valor = matriz[i]?.[j]; // Acesso seguro
                if (valor === 'FREE') { numDiv.textContent = 'FREE'; numDiv.classList.add('free'); }
                else { numDiv.textContent = valor || '?'; }
                grid.appendChild(numDiv);
            }
        }
        divCartela.appendChild(grid); 
        if (cartelaObj?.codigoManual) {
            const acesso = document.createElement('div');
            acesso.className = 'mini-cartela-footer';
            acesso.textContent = 'Meus jogos • Código privado da compra: ' + cartelaObj.codigoManual;
            divCartela.appendChild(acesso);
        }

        // 3. Rodapé com o Aviso (ATUALIZADO COM 48H)
        const footer = document.createElement('div');
        footer.classList.add('mini-cartela-footer');
        footer.innerHTML = `
            <p><strong>Atenção:</strong> Em caso de prêmio (Linha ou Cheia), entre em contato pelo <strong>WhatsApp 69 99908-3361</strong> para resgatar. O pagamento do prêmio pode demorar ate 48h.</p>
        `;
        divCartela.appendChild(footer);
        // --- Fim da Modificação ---
        
        if (cartelaObj?.premio_linha !== undefined) { const premios = document.createElement('p'); premios.textContent = `Linha: ${cartelaObj.premio_linha > 0 ? formatarBRL(cartelaObj.premio_linha) : 'não disponível'} • Cheia: ${formatarBRL(cartelaObj.premio_cheia)}`; divCartela.appendChild(premios); }
        return divCartela;
    }
    // ==========================================================


    // --- SEÇÃO DE CONFIGURAÇÕES (VERSÃO ORIGINAL SEM COMISSÃO) ---
    const formConfig = document.getElementById('form-config');
    const premioLinhaInput = document.getElementById('premio-linha');
    const premioCheiaInput = document.getElementById('premio-cheia');
    const precoCartelaInput = document.getElementById('preco-cartela');
    const duracaoEsperaInput = document.getElementById('duracao-espera'); 
    const proximoAlvoLinhaGlobalInput = document.getElementById('proximo-alvo-linha-global');
    const minBotsInput = document.getElementById('min_bots');
    const maxBotsInput = document.getElementById('max_bots');
    const especialAtivoInput = document.getElementById('sorteio-especial-ativo');
    const especialValorInput = document.getElementById('sorteio-especial-valor');
    
    // --- CAMPOS MODIFICADOS E NOVO CAMPO ---
    const especialDataHoraInput = document.getElementById('sorteio-especial-datahora'); // ID MODIFICADO
    const especialPrecoCartelaInput = document.getElementById('sorteio-especial-preco-cartela'); // ID NOVO
    const mostrarPromocaoDashboardInput = document.getElementById('mostrar-promocao-dashboard');
    const mensagemPromocionalDashboardInput = document.getElementById('mensagem-promocional-dashboard');

    const btnSalvarConfig = document.getElementById('btn-salvar-config');
    const configStatus = document.getElementById('config-status');

    async function carregarConfiguracoesAtuais() {
        // --- ATUALIZANDO VERIFICAÇÃO ---
        if (!premioLinhaInput || !premioCheiaInput || !precoCartelaInput || !duracaoEsperaInput || !proximoAlvoLinhaGlobalInput ||
            !minBotsInput || !maxBotsInput || 
            !especialAtivoInput || !especialValorInput || !especialDataHoraInput || !especialPrecoCartelaInput || !mostrarPromocaoDashboardInput || !mensagemPromocionalDashboardInput || !configStatus) {
            console.error("Um ou mais elementos de configuração não foram encontrados no DOM.");
            if(configStatus) { configStatus.textContent = `Erro: Elementos do formulário não encontrados.`; configStatus.className = 'status-message status-error'; configStatus.style.display = 'block'; }
            return;
        }

        try {
            console.log("Buscando configurações atuais...");
            const response = await fetch('/admin/premios-e-preco', { headers: {'Accept': 'application/json'} });
             if (!response.ok) { let errorMsg = `Erro ${response.status}`; try { const errorData = await response.json(); errorMsg = errorData.message || errorMsg; } catch(e){} if(response.status === 403) { window.location.href = '/admin/login.html'; return; } throw new Error(errorMsg); }
            const data = await response.json();
            console.log("Configurações recebidas:", data);

            premioLinhaInput.value = parseFloat(data.premio_linha || '0').toFixed(2);
            premioCheiaInput.value = parseFloat(data.premio_cheia || '0').toFixed(2);
            precoCartelaInput.value = parseFloat(data.preco_cartela || '0').toFixed(2);
            duracaoEsperaInput.value = parseInt(data.duracao_espera || '20', 10); 
            proximoAlvoLinhaGlobalInput.value = parseFloat(data.proximo_alvo_linha_global || '250').toFixed(2);
            minBotsInput.value = parseInt(data.min_bots ?? '80', 10);
            maxBotsInput.value = parseInt(data.max_bots ?? '150', 10);

            // --- ATUALIZANDO CARREGAMENTO DOS VALORES ---
            especialAtivoInput.value = data.sorteio_especial_ativo || 'false';
            especialValorInput.value = parseFloat(data.sorteio_especial_valor || '0').toFixed(2);
            // Carrega a data/hora no formato 'YYYY-MM-DDThh:mm' que o input 'datetime-local' espera
            especialDataHoraInput.value = data.sorteio_especial_datahora || ''; 
            especialPrecoCartelaInput.value = parseFloat(data.sorteio_especial_preco_cartela || '10.00').toFixed(2); // Carrega novo valor
            mostrarPromocaoDashboardInput.value = (data.mostrar_promocao_dashboard || 'false').toString();
            mensagemPromocionalDashboardInput.value = data.mensagem_promocional_dashboard || '';

        } catch (error) {
            console.error("Erro ao carregar configurações:", error);
            if (configStatus) {
                configStatus.textContent = `Erro ao carregar: ${error.message}`;
                configStatus.className = 'status-message status-error';
                configStatus.style.display = 'block';
            }
        }
    }

    if (formConfig) { 
        formConfig.addEventListener('submit', async (event) => {
            event.preventDefault();
            
            // --- ATUALIZANDO VERIFICAÇÃO ---
             if (!premioLinhaInput || !premioCheiaInput || !precoCartelaInput || !duracaoEsperaInput || !proximoAlvoLinhaGlobalInput ||
                 !minBotsInput || !maxBotsInput || 
                 !especialAtivoInput || !especialValorInput || !especialDataHoraInput || !especialPrecoCartelaInput || !mostrarPromocaoDashboardInput || !mensagemPromocionalDashboardInput || !configStatus || !btnSalvarConfig) {
                  console.error("Erro no submit: Elementos de configuração não encontrados.");
                  alert("Erro: Elementos do formulário não encontrados.");
                  return;
             }

            configStatus.style.display = 'none';
            btnSalvarConfig.disabled = true; btnSalvarConfig.textContent = 'Salvando...';

            // --- ATUALIZANDO COLETA DOS DADOS (VERSÃO ORIGINAL SEM COMISSÃO) ---
            const dadosParaSalvar = {
                premio_linha: parseFloat(premioLinhaInput.value),
                premio_cheia: parseFloat(premioCheiaInput.value),
                preco_cartela: parseFloat(precoCartelaInput.value),
                duracao_espera: Number(duracaoEsperaInput.value),
                proximo_alvo_linha_global: parseFloat(proximoAlvoLinhaGlobalInput.value),
                min_bots: parseInt(minBotsInput.value, 10), 
                max_bots: parseInt(maxBotsInput.value, 10), 
                sorteio_especial_ativo: especialAtivoInput.value,
                sorteio_especial_valor: parseFloat(especialValorInput.value),
                sorteio_especial_datahora: especialDataHoraInput.value, // Enviando o valor 'datetime-local'
                sorteio_especial_preco_cartela: parseFloat(especialPrecoCartelaInput.value), // Enviando novo valor
                mostrar_promocao_dashboard: mostrarPromocaoDashboardInput.value,
                mensagem_promocional_dashboard: mensagemPromocionalDashboardInput.value.trim()
            };
            console.log("Salvando configurações:", dadosParaSalvar);

            try {
                const response = await fetch('/admin/premios-e-preco', {
                    method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify(dadosParaSalvar),
                });
                if (!response.ok) { let errorMsg = `Erro ${response.status}`; try { const errorData = await response.json(); errorMsg = errorData.message || errorMsg; } catch(e){} if(response.status === 403) { window.location.href = '/admin/login.html'; return; } throw new Error(errorMsg); }
                const result = await response.json();
                console.log("Resposta do servidor:", result);
                configStatus.textContent = result.message || 'Configurações salvas com sucesso!';
                configStatus.className = 'status-message status-success';
                configStatus.style.display = 'block';
            } catch (error) {
                console.error("Erro ao salvar configurações:", error);
                configStatus.textContent = `Erro ao salvar: ${error.message}`;
                configStatus.className = 'status-message status-error';
                configStatus.style.display = 'block';
            } finally {
                btnSalvarConfig.disabled = false;
                btnSalvarConfig.textContent = 'Salvar Configurações';
            }
        });
    } else {
         console.error("Formulário 'form-config' não encontrado.");
    }

    carregarConfiguracoesAtuais(); // Carrega tudo ao iniciar
});

