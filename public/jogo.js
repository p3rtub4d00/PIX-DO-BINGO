document.addEventListener('DOMContentLoaded', () => {

    if (typeof window.html2canvas === 'undefined' || typeof window.jspdf === 'undefined') {
        alert("Erro ao carregar recursos do jogo (Cod: PDF_LIB).\n\Por favor, verifique sua conexão com a internet ou desative seu bloqueador de anúncios e recarregue a página.");
        return; 
    }
    const { jsPDF } = window.jspdf;

    const socket = window.bingoAcesso.socket(io());
    if (typeof acompanharDemonstracao === 'function') acompanharDemonstracao(socket);

    // --- Seletores do DOM ---
    const globoContainer = document.getElementById('globo-numeros');
    const ultimoNumeroEl = document.getElementById('ultimo-numero-sorteado');
    const btnBingo = document.getElementById('btn-bingo');
    const cartelasContainer = document.getElementById('cartelas-container');
    const btnCartelaAnterior = document.getElementById('btn-cartela-anterior');
    const btnCartelaProxima = document.getElementById('btn-cartela-proxima');
    const tituloCartelaAtualEl = document.getElementById('cartela-titulo-atual');
    const sorteioIdDisplay = document.getElementById('sorteio-id-display'); 
    const cartelaIdDisplay = document.getElementById('cartela-id-display'); 
    const btnToggleSom = document.getElementById('btn-toggle-som'); 
    
    // --- Seletores do Modal de Resultado ---
    const modalResultado = document.getElementById('modal-resultado');
    const resultadoTitulo = document.getElementById('resultado-titulo');
    const resultadoMensagem = document.getElementById('resultado-mensagem');
    const resultadoProvaCartela = document.getElementById('resultado-prova-cartela');
    const cartelaVencedoraDisplay = document.getElementById('cartela-vencedora-display');
    const btnResultadoFechar = document.getElementById('btn-resultado-fechar');
    const btnBaixarComprovante = document.getElementById('btn-baixar-comprovante');
    const areaComprovante = document.getElementById('area-comprovante');
    const comprovanteSorteioId = document.getElementById('comprovante-sorteio-id'); 
    const comprovanteCartelaId = document.getElementById('comprovante-cartela-id'); 
    const comprovanteNome = document.getElementById('comprovante-nome');
    const comprovantePremio = document.getElementById('comprovante-premio');
    const comprovanteData = document.getElementById('comprovante-data'); 

    let cartelasGeradas = []; 
    let cartelaAtualIndex = 0;
    let totalDeCartelas = 0;
    let jogoEstaAtivo = true; 
    let cartelasSalvas = []; // Agora é preenchido pelo Socket

    // *** ATUALIZAÇÃO (CORREÇÃO RECONEXÃO) ***
    // Guarda os números sorteados da rodada atual
    let numerosSorteadosDaRodada = [];
    // *** FIM DA ATUALIZAÇÃO ***


    // --- Pega Venda ID e dados do Jogador ---
    const urlParams = new URLSearchParams(window.location.search);
    const vendaId = urlParams.get('venda');
    let nomeJogador = sessionStorage.getItem('bingo_usuario_nome') || '';
    let telefoneJogador = sessionStorage.getItem('bingo_usuario_telefone') || '';
    let cartelasCarregadas = false;

    if (!vendaId) {
        alert("ID da compra não encontrado! Redirecionando para a página inicial.");
        window.location.href = 'index.html';
        return;
    }
    console.log(`Página de Jogo para Venda ID: ${vendaId}`);

    // --- Lógica de Voz (Sem alterações) ---
    let somAtivo = false; 
    let synth = null; 
    let voces = []; 
    const suporteVoz = 'speechSynthesis' in window;
    if (suporteVoz) {
        synth = window.speechSynthesis; 
        function carregarVozes() { 
            try { 
                voces = synth.getVoices().filter(voice => voice.lang.startsWith('pt')); 
                console.log("Vozes PT:", voces.map(v => v.name)); 
            } catch (error) { 
                console.error("Erro vozes:", error); 
            } 
        }
        carregarVozes(); 
        if (speechSynthesis.onvoiceschanged !== undefined) { 
            speechSynthesis.onvoiceschanged = carregarVozes; 
        }
        function falar(texto) { 
            if (!somAtivo || !synth || !texto) { 
                console.log(`Falar ignorado: som=${somAtivo}`); 
                return; 
            } 
            try { 
                synth.cancel(); 
                const utterThis = new SpeechSynthesisUtterance(texto); 
                const vozPtBr = voces.find(voice => voice.lang === 'pt-BR'); 
                if (vozPtBr) { 
                    utterThis.voice = vozPtBr; 
                } else if (voces.length > 0) { 
                    utterThis.voice = voces[0]; 
                } 
                utterThis.pitch = 1; 
                utterThis.rate = 1; 
                utterThis.onstart = () => console.log(`Falando: "${texto}"`); 
                utterThis.onerror = (event) => console.error('Erro voz:', event.error); 
                utterThis.onend = () => console.log(`Fim fala: "${texto}"`); 
                synth.speak(utterThis); 
            } catch (error) { 
                console.error("Erro falar:", error); 
            } 
        }
        if (btnToggleSom) {
            btnToggleSom.addEventListener('click', () => { 
                somAtivo = !somAtivo; 
                btnToggleSom.classList.toggle('som-ativo', somAtivo); 
                const icon = btnToggleSom.querySelector('i'); 
                if (icon) { 
                    if (somAtivo) { 
                        icon.className = 'fas fa-volume-high'; 
                        falar("Som ativado"); 
                    } else { 
                        icon.className = 'fas fa-volume-xmark'; 
                        if (synth) synth.cancel(); 
                    } 
                } 
            });
            const initialIcon = btnToggleSom.querySelector('i'); 
            if(initialIcon) { 
                initialIcon.className = 'fas fa-volume-xmark'; 
            }
        }
    } else { 
        if (btnToggleSom) { 
            btnToggleSom.disabled = true; 
            btnToggleSom.title = "Síntese de voz não suportada"; 
            const icon = btnToggleSom.querySelector('i'); 
            if(icon) { icon.className = 'fas fa-volume-xmark'; } 
        } 
    }
    function getLetraDoNumero(numero) { 
        if (numero >= 1 && numero <= 15) return "B"; 
        if (numero >= 16 && numero <= 30) return "I"; 
        if (numero >= 31 && numero <= 45) return "N"; 
        if (numero >= 46 && numero <= 60) return "G"; 
        if (numero >= 61 && numero <= 75) return "O"; 
        return ""; 
    }
    // --- Fim da Lógica de Voz ---

    // --- 1. Gerar o Painel do Globo (Visual) ---
    function gerarGlobo() {
        globoContainer.innerHTML = ''; 
        for (let i = 1; i <= 75; i++) {
            const numeroEl = document.createElement('div');
            numeroEl.classList.add('globo-numero');
            numeroEl.textContent = i;
            numeroEl.id = `globo-${i}`; 
            globoContainer.appendChild(numeroEl);
        }
    }

    // --- 2. Gerar a Cartela VISUAL ---
    function criarElementoCartela(cartelaData) { 
        const cartelaEl = document.createElement('div');
        cartelaEl.classList.add('cartela-jogador'); 
        
        cartelaEl.dataset.cartelaId = cartelaData.c_id;
        cartelaEl.dataset.sorteioId = cartelaData.s_id;

        const letrasBingo = ['B', 'I', 'N', 'G', 'O'];
        letrasBingo.forEach(letra => {
            const headerEl = document.createElement('div');
            headerEl.classList.add('cartela-numero', 'cartela-header'); 
            headerEl.textContent = letra;
            cartelaEl.appendChild(headerEl);
        });

        const matrizCartela = cartelaData.data; 
        for (let linha = 0; linha < 5; linha++) {
            for (let coluna = 0; coluna < 5; coluna++) {
                const numeroBingo = matrizCartela[linha][coluna];
                const numeroEl = document.createElement('div');
                numeroEl.classList.add('cartela-numero');
                if (numeroBingo === "FREE") {
                    numeroEl.textContent = "FREE";
                    numeroEl.classList.add('free');
                    numeroEl.classList.add('marcado'); 
                } else {
                    numeroEl.textContent = numeroBingo;
                    numeroEl.dataset.valor = numeroBingo; 
                }
                cartelaEl.appendChild(numeroEl);
            }
        }
        
        cartelasContainer.appendChild(cartelaEl); 
        return cartelaEl; 
    }
    
    // --- 3. Lógica do Carrossel (Atualizado) ---
    function atualizarVisibilidadeCartela() {
        cartelasGeradas.forEach(cartela => {
            cartela.classList.remove('ativa');
        });
        
        const cartelaAtiva = cartelasGeradas[cartelaAtualIndex];
        if (cartelaAtiva) {
            cartelaAtiva.classList.add('ativa');
            
            tituloCartelaAtualEl.textContent = `Cartela ${cartelaAtualIndex + 1} de ${totalDeCartelas}`;
            cartelaIdDisplay.textContent = `ID: ${cartelaAtiva.dataset.cartelaId}`;
            sorteioIdDisplay.textContent = `Sorteio #${cartelaAtiva.dataset.sorteioId}`;
        }

        btnCartelaAnterior.disabled = (cartelaAtualIndex === 0);
        btnCartelaProxima.disabled = (cartelaAtualIndex === totalDeCartelas - 1);
    }
    btnCartelaProxima.addEventListener('click', () => {
        if (cartelaAtualIndex < totalDeCartelas - 1) {
            cartelaAtualIndex++;
            atualizarVisibilidadeCartela();
        }
    });
    btnCartelaAnterior.addEventListener('click', () => {
        if (cartelaAtualIndex > 0) {
            cartelaAtualIndex--;
            atualizarVisibilidadeCartela();
        }
    });

    // --- 4. Evento do Botão BINGO! (Desabilitado) ---
    btnBingo.style.display = 'none'; 

    // --- 5. Funções do Modal de Resultado (Sem alterações) ---
    btnResultadoFechar.addEventListener('click', () => {
        modalResultado.style.display = 'none';
        if (!jogoEstaAtivo) {
            window.location.href = 'index.html';
        }
    });

    function preencherComprovante(data, indiceCartela, tipoPremio) {
        const premiadas = data.cartelasPremiadas || [{
            cartelaGanhadora: data.cartelaGanhadora, indiceCartela, valor: Number(data.premioValor)
        }];
        cartelaVencedoraDisplay.innerHTML = '';
        for (const item of premiadas) {
            const original = cartelasGeradas[item.indiceCartela];
            if (!original) continue;
            const cartelaClonada = original.cloneNode(true);
            cartelaClonada.style.display = 'grid';
            cartelaVencedoraDisplay.appendChild(cartelaClonada);
        }
        comprovanteSorteioId.textContent = `Sorteio: #${data.cartelaGanhadora.s_id}`;
        comprovanteCartelaId.textContent = premiadas.map(item =>
            `${item.cartelaGanhadora.c_id}: ${Number(item.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`).join(' | ');
        comprovanteNome.textContent = `Nome: ${nomeJogador}`;
        comprovantePremio.textContent = `Total recebido: ${Number(data.premioValor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} (${tipoPremio})` +
            (data.quantidadeVencedores > 1 ? ` — prêmio dividido entre ${data.quantidadeVencedores} cartelas.` : '');
        comprovanteData.textContent = `Data: ${new Date().toLocaleString('pt-BR')}`;
        
        const detalhesContainers = document.querySelectorAll('.comprovante-detalhes');
        if (detalhesContainers) {
            detalhesContainers.forEach(container => container.style.display = 'flex');
        }

        resultadoProvaCartela.style.display = 'block';
    }

    // --- 6. FUNÇÃO DE GERAR COMPROVANTE (CORRIGIDA) ---
    btnBaixarComprovante.addEventListener('click', () => {
        console.log("Gerando comprovante em PDF...");
        
        btnBaixarComprovante.disabled = true;
        btnBaixarComprovante.textContent = "Gerando...";

        html2canvas(areaComprovante, { scale: 2, backgroundColor: '#ffffff' })
        .then(canvas => {
            
            // --- INÍCIO DA CORREÇÃO (Lógica do PDF) ---
            const imgData = canvas.toDataURL('image/png');
            const pdf = new jsPDF('p', 'mm', 'a4'); // 'p' (retrato), 'mm', 'a4'
            
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const pdfHeight = pdf.internal.pageSize.getHeight();
            const imgProps = pdf.getImageProperties(imgData);

            // Define as margens (em mm)
            const marginX = 10;
            const marginYTop = 30; // 20 para o título + 10 de margem
            const marginYBottom = 10;
            
            // Calcula a área útil da página
            const usableWidth = pdfWidth - (marginX * 2);
            const usableHeight = pdfHeight - marginYTop - marginYBottom;

            // Calcula a proporção da imagem e da página
            const imgRatio = imgProps.width / imgProps.height;
            const pageRatio = usableWidth / usableHeight;

            let finalImgWidth, finalImgHeight;

            if (imgRatio > pageRatio) {
                // Se a imagem for mais "larga" que a página -> limita pela largura
                finalImgWidth = usableWidth;
                finalImgHeight = finalImgWidth / imgRatio;
            } else {
                // Se a imagem for mais "alta" que a página -> limita pela altura
                finalImgHeight = usableHeight;
                finalImgWidth = finalImgHeight * imgRatio;
            }

            // Centraliza a imagem horizontalmente
            const xOffset = (pdfWidth - finalImgWidth) / 2;

            // Adiciona o Título (que estava no código original)
            pdf.setFontSize(20);
            pdf.text("Comprovante - Bingo do Pix", pdfWidth / 2, 20, { align: 'center' });
            
            // Adiciona a imagem corrigida
            pdf.addImage(imgData, 'PNG', xOffset, marginYTop, finalImgWidth, finalImgHeight);
            // --- FIM DA CORREÇÃO ---
            
            const cartelaId = cartelasSalvas[cartelaAtualIndex].c_id; 
            const nomeArquivo = `comprovante_bingo_${nomeJogador.replace(/\s/g, '_')}_${cartelaId}.pdf`;
            pdf.save(nomeArquivo);

            btnBaixarComprovante.disabled = false;
            btnBaixarComprovante.textContent = "Baixar Comprovante (PDF)";
        
        }).catch(err => {
            console.error("Erro ao gerar PDF:", err);
            alert("Houve um erro ao gerar seu comprovante.");
            btnBaixarComprovante.disabled = false;
            btnBaixarComprovante.textContent = "Baixar Comprovante (PDF)";
        });
    });

    // --- 7. OUVINTES DO SERVIDOR (Atualizado) ---
    
    function resetarModal() {
        resultadoProvaCartela.style.display = 'none';
        btnBaixarComprovante.style.display = 'none';
        btnResultadoFechar.textContent = "OK";
        
        const detalhesContainers = document.querySelectorAll('.comprovante-detalhes');
        if (detalhesContainers) {
            detalhesContainers.forEach(container => container.style.display = 'none');
        }
    }
    
    // *** ATUALIZAÇÃO (CORREÇÃO RECONEXÃO) ***
    // Nova função para marcar números no globo e cartelas
    function marcarNumerosSorteados(numeros) {
        if (!numeros || numeros.length === 0) return;
        
        console.log(`Marcando ${numeros.length} números pré-sorteados...`);
        
        numeros.forEach(num => {
            // Marca no Globo
            const globoNumEl = document.getElementById(`globo-${num}`);
            if (globoNumEl) globoNumEl.classList.add('sorteado');

            // Marca nas Cartelas
            const celulasCartela = document.querySelectorAll(`.cartela-jogador .cartela-numero[data-valor="${num}"]`);
            celulasCartela.forEach(celula => {
                celula.classList.add('marcado');
            });
        });

        // Atualiza o último número
        ultimoNumeroEl.textContent = numeros[numeros.length - 1];
    }
    // *** FIM DA ATUALIZAÇÃO ***


    socket.on('novoNumeroSorteado', (numeroSorteado) => {
        if (!jogoEstaAtivo) return; 
        
        // *** ATUALIZAÇÃO (CORREÇÃO RECONEXÃO) ***
        // Adiciona o número novo à nossa lista local
        numerosSorteadosDaRodada.push(numeroSorteado);
        // Marcamos apenas o número novo (a função antiga já fazia isso)
        marcarNumerosSorteados([numeroSorteado]);
        // *** FIM DA ATUALIZAÇÃO ***

        const letra = getLetraDoNumero(numeroSorteado); 
        falar(`${letra} ${numeroSorteado}`); 
    });

    socket.on('voceGanhouLinha', (data) => {
        console.log("EU GANHEI A LINHA!", data);
        resetarModal();
        
        resultadoTitulo.textContent = "PARABÉNS!";
        resultadoMensagem.textContent = `Você ganhou na linha! ${data.quantidadeVencedores > 1 ? "O prêmio foi dividido entre " + data.quantidadeVencedores + " cartelas. " : ""}O jogo continua valendo Cartela Cheia.`;
        
        preencherComprovante(data, data.indiceCartela, 'Linha');
        falar(`Parabéns ${data.nome || nomeJogador || ""}, você ganhou a linha!`); 
        
        btnBaixarComprovante.style.display = 'block'; 
        modalResultado.style.display = 'flex';
    });

    socket.on('alguemGanhouLinha', (data) => {
        console.log("Alguém ganhou a linha:", data.nome);
        resetarModal();
        
        resultadoTitulo.textContent = "Bingo de Linha!";
        resultadoMensagem.textContent = `${data.nome} venceu na linha.${data.quantidadeVencedores > 1 ? " Prêmio dividido entre " + data.quantidadeVencedores + " cartelas." : ""} O jogo continua valendo Cartela Cheia!`;
        falar(`Bingo de linha! O jogador ${data.nome} ganhou.`);
        
        modalResultado.style.display = 'flex';
    });

    socket.on('voceGanhouCartelaCheia', (data) => {
        console.log("EU GANHEI A CARTELA CHEIA!", data);
        jogoEstaAtivo = false; 
        resetarModal();
        
        resultadoTitulo.textContent = "PARABÉNS! VOCÊ GANHOU!";
        resultadoMensagem.textContent = `Você ganhou na cartela cheia! ${data.quantidadeVencedores > 1 ? "O prêmio foi dividido entre " + data.quantidadeVencedores + " cartelas. " : ""}Salve seu comprovante com o valor recebido.`;
        
        preencherComprovante(data, data.indiceCartela, 'Cartela Cheia');
        falar(`BINGO! Parabéns ${data.nome || nomeJogador || ""}, você ganhou a cartela cheia!`); 
        
        btnBaixarComprovante.style.display = 'block'; 
        btnResultadoFechar.textContent = "Voltar ao Início";
        
        modalResultado.style.display = 'flex';
    });

    socket.on('alguemGanhouCartelaCheia', (data) => {
        console.log("Alguém ganhou a cartela cheia:", data.nome);
        jogoEstaAtivo = false; 
        resetarModal();

        resultadoTitulo.textContent = "O Jogo Acabou!";
        resultadoMensagem.textContent = `${data.nome} venceu na cartela cheia.${data.quantidadeVencedores > 1 ? " Prêmio dividido entre " + data.quantidadeVencedores + " cartelas." : ""}`;
        falar(`Bingo! O jogador ${data.nome} ganhou a cartela cheia.`);
        btnResultadoFechar.textContent = "Voltar ao Início";

        modalResultado.style.display = 'flex';
    });
    
    socket.on('jogoTerminouSemVencedor', () => {
        console.log("O JOGO TERMINOU! Ninguém ganhou.");
        jogoEstaAtivo = false; 
        resetarModal();

        resultadoTitulo.textContent = "O Jogo Acabou!";
        resultadoMensagem.textContent = "Ninguém ganhou. Acabaram os números. O jogo será reiniciado.";
        falar("O jogo terminou sem vencedores.");
        btnResultadoFechar.textContent = "Voltar ao Início";

        modalResultado.style.display = 'flex';
    });
    
    socket.on('cartelaAntiga', () => {
        alert("Erro: Suas cartelas são de um sorteio anterior e não são mais válidas.\n\nVocê será redirecionado para a página inicial.");
        window.location.href = 'index.html';
    });


    // ==========================================================
    // --- INICIALIZAÇÃO (ATUALIZADA) ---
    // ==========================================================
    
    socket.on('connect', () => {
        console.log(`Conectado ao servidor com o ID: ${socket.id}`);
        // Assim que conectar, pede as cartelas ao servidor
        console.log(`Pedindo cartelas para Venda ID: ${vendaId}`);
        socket.emit('buscarMinhasCartelas', { vendaId: vendaId, nome: nomeJogador, telefone: telefoneJogador || '' });
    });

    // *** ATUALIZAÇÃO (CORREÇÃO RECONEXÃO) ***
    // Novo ouvinte para o 'estadoInicial'
    socket.on('estadoInicial', (data) => {
        console.log("Recebido 'estadoInicial' do servidor.");
        if (!data) return;

        if (data.sorteioId && sorteioIdDisplay && totalDeCartelas === 0) {
            sorteioIdDisplay.textContent = `Sorteio #${data.sorteioId}`;
        }

        if (data.numerosSorteados) {
            // 1. Salva a lista de números
            numerosSorteadosDaRodada = data.numerosSorteados;
            console.log(`Histórico de ${numerosSorteadosDaRodada.length} números recebido.`);
            
            // 2. Gera o globo (limpa o antigo)
            gerarGlobo();
            
            // 3. Marca os números no globo E nas cartelas (se já existirem)
            marcarNumerosSorteados(numerosSorteadosDaRodada);
        }
    });
    // *** FIM DA ATUALIZAÇÃO ***

    function processarCartelasDoJogador(cartelas, meta = {}) {
        if (cartelasCarregadas) return;
        if (!Array.isArray(cartelas) || cartelas.length === 0) return;

        if (meta.nome) {
            nomeJogador = String(meta.nome);
            sessionStorage.setItem('bingo_usuario_nome', nomeJogador);
        }
        if (meta.telefone) {
            telefoneJogador = String(meta.telefone);
            sessionStorage.setItem('bingo_usuario_telefone', telefoneJogador);
        }

        cartelasCarregadas = true;
        const primeira = cartelas[0];
        if (primeira.premio_linha !== undefined && !document.getElementById('premios-desta-compra')) {
            const aviso = document.createElement('p'); aviso.id = 'premios-desta-compra'; aviso.setAttribute('role', 'status');
            const brl = valor => Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
            aviso.textContent = `Prêmios desta compra — Linha: ${primeira.premio_linha > 0 ? brl(primeira.premio_linha) : 'não disponível'}. Cartela cheia: ${brl(primeira.premio_cheia)}.`;
            cartelasContainer.before(aviso);
        }
        cartelasSalvas = cartelas;
        totalDeCartelas = cartelasSalvas.length;

        gerarGlobo();
        cartelasContainer.innerHTML = '';
        cartelasGeradas = [];

        for (let i = 0; i < totalDeCartelas; i++) {
            const elementoCartela = criarElementoCartela(cartelasSalvas[i]);
            elementoCartela.id = `cartela-indice-${i}`;
            cartelasGeradas.push(elementoCartela);
        }

        cartelaAtualIndex = 0;
        atualizarVisibilidadeCartela();
        marcarNumerosSorteados(numerosSorteadosDaRodada);

        socket.emit('registerPlayer', {
            vendaId,
            nome: nomeJogador || 'Jogador',
            telefone: telefoneJogador || '',
            cartelas: cartelasSalvas
        });
    }

    socket.on('cartelasEncontradas', (data) => {
        processarCartelasDoJogador(data?.cartelas, {
            nome: data?.nome,
            telefone: data?.telefone
        });
    });

    async function carregarCartelasJogoViaHttp() {
        try {
            const response = await fetch(`/api/minhas-cartelas/${encodeURIComponent(vendaId)}?t=${Date.now()}`, {
                cache: 'no-store',
                headers: { 'Accept': 'application/json', 'X-Bingo-Acesso': window.bingoAcesso.token() }
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data.success) throw new Error(data.message || `Erro ${response.status}`);

            processarCartelasDoJogador(data.cartelas, {
                nome: data.nome,
                telefone: data.telefone
            });
        } catch (error) {
            console.error('Fallback HTTP das cartelas falhou:', error);
        }
    }

    socket.on('cartelasNaoEncontradas', () => {
        if (!cartelasCarregadas) {
            console.warn('Socket não encontrou as cartelas; aguardando fallback HTTP.');
        }
    });
    
    carregarCartelasJogoViaHttp();

});


