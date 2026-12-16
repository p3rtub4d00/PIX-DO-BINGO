document.addEventListener('DOMContentLoaded', () => {
    console.log("Dashboard DOM carregado (Versão Final Corrigida).");

    if (typeof io === 'undefined') { 
        console.error("ERRO CRÍTICO: Socket.IO (io) não encontrada."); 
        // Tenta recarregar se falhar (comum em Smart TVs)
        setTimeout(() => window.location.reload(), 5000);
        return; 
    }

    const socket = io();
    if (typeof acompanharDemonstracao === 'function') acompanharDemonstracao(socket);
    let sorteioAtualId = null;
    let ultimasConfigsPremios = null;

    // --- Seletores do DOM ---
    const sorteioIdHeaderEl = document.getElementById('dash-sorteio-id-header');
    const estadoHeaderEl = document.getElementById('dash-estado-header');
    const jogadoresTotalEl = document.getElementById('dash-jogadores-total');
    const ultimoNumeroEl = document.getElementById('dash-ultimo-numero');
    const globoContainer = document.getElementById('dash-globo-numeros');
    const listaVencedoresContainer = document.getElementById('lista-ganhadores');
    const dashPremioLinhaEl = document.getElementById('dash-premio-linha');
    const dashPremioCheiaEl = document.getElementById('dash-premio-cheia');
    const btnToggleSom = document.getElementById('btn-toggle-som');
    const listaQuaseLaContainer = document.getElementById('lista-quase-la');
    const vencedorLinhaEl = document.getElementById('dash-vencedor-linha');
    const vencedorCheiaEl = document.getElementById('dash-vencedor-cheia');
    const tvMachineEl = document.getElementById('tv-machine');
    const tvDynamicBallEl = document.getElementById('tv-dynamic-ball');
    const tvDrawStatusEl = document.getElementById('tv-draw-status');
    const recentBallEls = [1,2,3,4,5].map(i => document.getElementById(`dash-recente-${i}`));
    const headlineAlertEl = document.getElementById('dash-headline-alert');
    const headlineSubEl = document.getElementById('dash-headline-sub');
    const tickerTextoEl = document.getElementById('dash-ticker-texto');
    const dashboardQrImg = document.getElementById('dashboard-qr-img');
    const dashboardQrLink = document.getElementById('dashboard-qr-link');
    const dashboardQrUrl = document.getElementById('dashboard-qr-url');
    const esperaEspecialCardEl = document.getElementById('espera-especial-card');
    const esperaEspecialDataEl = document.getElementById('espera-especial-data');
    const esperaEspecialValorEl = document.getElementById('espera-especial-valor');
    const esperaVencedorAtualEl = document.getElementById('espera-vencedor-atual');
    const esperaQrImg = document.getElementById('espera-qr-img');
    const esperaQrLink = document.getElementById('espera-qr-link');
    const esperaQrUrl = document.getElementById('espera-qr-url');
    const faixaPromocionalEl = document.getElementById('dash-faixa-promocional');
    const faixaPromocionalTextoEl = document.getElementById('dash-faixa-promocional-texto');
    
    // Overlays e Anúncios
    const anuncioVencedorOverlay = document.getElementById('anuncio-vencedor-overlay');
    const anuncioPremioEl = document.getElementById('anuncio-vencedor-premio');
    const anuncioNomeEl = document.getElementById('anuncio-vencedor-nome');
    const anuncioEsperaOverlay = document.getElementById('anuncio-espera-overlay');
    const esperaCronometroDisplay = document.getElementById('espera-cronometro-display');
    const esperaVencedoresListaEl = document.getElementById('espera-vencedores-lista');
    const dashboardAdStage = document.getElementById('dashboard-ad-stage');
    const dashboardAdImage = document.getElementById('dashboard-ad-image');
    const dashboardAdBackdrop = document.getElementById('dashboard-ad-backdrop');
    const dashboardAdCompany = document.getElementById('dashboard-ad-company');
    const dashboardAdEmpty = document.getElementById('dashboard-ad-empty');
    const advertiseQrImg = document.getElementById('advertise-qr-img');
    const advertiseQrLink = document.getElementById('advertise-qr-link');
    const advertiseUrl = document.getElementById('advertise-url');

    // Tela final profissional da rodada
    const resultadoFinalOverlay = document.getElementById('resultado-final-overlay');
    const finaleWinnerName = document.getElementById('finale-winner-name');
    const finalePrizeValue = document.getElementById('finale-prize-value');
    const finaleRoundId = document.getElementById('finale-round-id');
    const finaleCardId = document.getElementById('finale-card-id');
    const finaleParticipants = document.getElementById('finale-participants');
    const finaleLineWinner = document.getElementById('finale-line-winner');
    const finaleLineValue = document.getElementById('finale-line-value');
    const finaleLastNumbers = document.getElementById('finale-last-numbers');
    const finaleCountdown = document.getElementById('finale-countdown');
    const finaleFinishedAt = document.getElementById('finale-finished-at');

    let ultimoEstadoConhecido = null;
    let contadorPingFalhas = 0;
    let vencedoresCarousel = [];
    let indiceVencedorCarousel = 0;
    let timerVencedorCarousel = null;
    let timerResultadoFinal = null;
    let resultadoFinalVisivel = false;
    let numerosSorteadosAtuais = [];
    let filaAnimacaoNumeros = [];
    let animacaoNumeroEmAndamento = false;
    let timerAnimacaoNumero = null;
    let versaoAnimacao = 0;
    let timerAnuncioVencedor = null;
    let nomesPremiados = {};
    let ultimaChaveAnuncio = null;
    let anunciosComerciais = [];
    let indiceAnuncioComercial = 0;
    let timerAnuncioComercial = null;
    let timerRefreshAnuncios = null;

    // --- Lógica de Voz ---
    let somAtivo = false; 
    let synth = window.speechSynthesis || null; 
    let voces = [];
    
    function falar(texto) {
        if (!somAtivo || !synth) return;
        try {
            synth.cancel();
            const voz = new SpeechSynthesisUtterance(texto);
            voz.lang = "pt-BR";
            if (voces.length) voz.voice = voces[0];
            synth.speak(voz);
        } catch (e) { console.error("Erro voz:", e); }
    }

    if (synth) {
        function carregarVozes() { try { voces = synth.getVoices().filter(v => v.lang.startsWith('pt')); } catch (e){} }
        carregarVozes();
        if (speechSynthesis.onvoiceschanged !== undefined) speechSynthesis.onvoiceschanged = carregarVozes;


        if (btnToggleSom) {
            btnToggleSom.addEventListener('click', () => {
                somAtivo = !somAtivo;
                btnToggleSom.classList.toggle('som-ativo', somAtivo);
                const icon = btnToggleSom.querySelector('i');
                if (icon) {
                    if (somAtivo) { icon.className = 'fas fa-volume-high'; falar("Som ativado"); } 
                    else { icon.className = 'fas fa-volume-xmark'; }
                }
            });
        }
    }

    // --- Funções Auxiliares ---
    function formatarBRL(valor) { 
        const v = parseFloat(valor); 
        if (isNaN(v)) return 'R$ --,--'; 
        return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); 
    }
    
    function formatarTempo(tempo) {
        if(tempo < 0) return "00:00";
        const m = Math.floor(tempo / 60);
        const s = tempo % 60;
        return `${m}:${s < 10 ? '0' + s : s}`;
    }

    function ocultarResultadoFinal() {
        if (timerResultadoFinal) {
            clearInterval(timerResultadoFinal);
            timerResultadoFinal = null;
        }
        resultadoFinalVisivel = false;
        if (resultadoFinalOverlay) {
            resultadoFinalOverlay.classList.remove('is-visible');
            resultadoFinalOverlay.setAttribute('aria-hidden', 'true');
        }
    }

    function renderizarNumerosFinais(numeros) {
        if (!finaleLastNumbers) return;
        finaleLastNumbers.innerHTML = '';

        const lista = Array.isArray(numeros)
            ? numeros.map(n => Number(n)).filter(Number.isFinite).slice(-10)
            : [];

        if (lista.length === 0) {
            const vazio = document.createElement('span');
            vazio.textContent = 'Sem números disponíveis';
            vazio.style.color = '#8aa1b3';
            vazio.style.gridColumn = '1 / -1';
            vazio.style.textAlign = 'center';
            finaleLastNumbers.appendChild(vazio);
            return;
        }

        lista.forEach(numero => {
            const bolinha = document.createElement('b');
            bolinha.className = 'finale-number';
            bolinha.textContent = String(numero);
            finaleLastNumbers.appendChild(bolinha);
        });
    }

    function mostrarResultadoFinal(data, { anunciar = true } = {}) {
        if (!data || !resultadoFinalOverlay) return;

        interromperAnimacaoNumeros(data.numerosSorteados);
        const vencedor = data.vencedor || {};
        const linha = data.vencedorLinha || {};
        const empatados = Array.isArray(data.vencedores) ? data.vencedores : [];
        const linhas = Array.isArray(data.vencedoresLinha) ? data.vencedoresLinha : [];

        if (finaleWinnerName) finaleWinnerName.textContent = empatados.length > 1
            ? empatados.map(v => `${v.nome} (${v.cartelaId}): ${formatarBRL(v.valor)}`).join(' • ')
            : vencedor.nome || 'Ganhador';
        if (finalePrizeValue) finalePrizeValue.textContent = formatarBRL(vencedor.valor);
        if (finaleRoundId) finaleRoundId.textContent = `#${data.sorteioId ?? '---'}`;
        if (finaleCardId) finaleCardId.textContent = vencedor.cartelaId || '---';
        if (finaleParticipants) finaleParticipants.textContent = String(data.participantes ?? '--');
        if (finaleLineWinner) finaleLineWinner.textContent = linhas.length > 1
            ? linhas.map(v => `${v.nome}: ${formatarBRL(v.valor)}`).join(' • ')
            : linha.nome || 'Não informado';
        if (finaleLineValue) finaleLineValue.textContent = formatarBRL(linha.valor);
        if (finaleFinishedAt) {
            const d = data.encerradoEm ? new Date(data.encerradoEm) : new Date();
            finaleFinishedAt.textContent = `Encerrado às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
        }

        renderizarNumerosFinais(data.numerosSorteados);

        if (anuncioEsperaOverlay) anuncioEsperaOverlay.classList.add('oculto');
        if (anuncioVencedorOverlay) anuncioVencedorOverlay.style.display = 'none';

        resultadoFinalVisivel = true;
        resultadoFinalOverlay.classList.add('is-visible');
        resultadoFinalOverlay.setAttribute('aria-hidden', 'false');

        if (timerResultadoFinal) clearInterval(timerResultadoFinal);

        const fallbackMs = Math.max(1, Number(data.duracaoSegundos) || 25) * 1000;
        const alvo = Number(data.exibirAte) || (Date.now() + fallbackMs);

        const atualizarContador = () => {
            const restante = Math.max(0, Math.ceil((alvo - Date.now()) / 1000));
            if (finaleCountdown) finaleCountdown.textContent = String(restante);
            if (restante <= 0) {
                clearInterval(timerResultadoFinal);
                timerResultadoFinal = null;
                ocultarResultadoFinal();
            }
        };

        atualizarContador();
        timerResultadoFinal = setInterval(atualizarContador, 250);

        if (anunciar && ultimaChaveAnuncio !== `${data.sorteioId}:Cartela Cheia`) {
            falar(empatados.length > 1
                ? `Bingo encerrado! Prêmio de ${formatarBRL(vencedor.valor)} dividido entre ${empatados.map(v => v.nome).join(', ')}.`
                : `Bingo encerrado! Parabéns ${vencedor.nome || 'ao ganhador'}. Prêmio de ${formatarBRL(vencedor.valor)}.`);
        }
    }

    function configurarQrAnuncieAqui() {
        if (!advertiseQrImg || !advertiseQrLink) return;
        const destino = `${window.location.origin}/anuncie`;
        const qrEndpoint = 'https://api.qrserver.com/v1/create-qr-code/';
        advertiseQrImg.src = `${qrEndpoint}?size=320x320&margin=8&data=${encodeURIComponent(destino)}`;
        advertiseQrLink.href = destino;
        if (advertiseUrl) advertiseUrl.textContent = destino.replace(/^https?:\/\//, '');
    }

    async function registrarImpressaoAnuncio(adId) {
        if (!adId || !anuncioEsperaOverlay || anuncioEsperaOverlay.classList.contains('oculto')) return;
        try {
            await fetch(`/api/ads/${encodeURIComponent(adId)}/impression`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: '{}',
                keepalive: true
            });
        } catch (e) {}
    }

    function montarFilaAnuncios(ads) {
        const fila = [];
        (Array.isArray(ads) ? ads : []).forEach(ad => {
            (Array.isArray(ad.images) ? ad.images : []).forEach(image => {
                if (image?.data) {
                    fila.push({
                        adId: ad.id,
                        empresa: ad.empresa || 'Anunciante',
                        data: image.data,
                        segundos: Math.max(3, Number(ad.segundosExibicao) || 10)
                    });
                }
            });
        });
        return fila;
    }

    function pararRotacaoAnuncios() {
        if (timerAnuncioComercial) {
            clearTimeout(timerAnuncioComercial);
            timerAnuncioComercial = null;
        }
    }

    function exibirAnuncioComercial() {
        pararRotacaoAnuncios();

        if (!dashboardAdStage || !dashboardAdImage) return;

        if (!anunciosComerciais.length) {
            dashboardAdStage.classList.remove('has-ad');
            dashboardAdImage.removeAttribute('src');
            if (dashboardAdBackdrop) dashboardAdBackdrop.removeAttribute('src');
            if (dashboardAdCompany) dashboardAdCompany.textContent = 'Anuncie no Pix do Bingo';
            return;
        }

        if (indiceAnuncioComercial >= anunciosComerciais.length) indiceAnuncioComercial = 0;
        const item = anunciosComerciais[indiceAnuncioComercial];

        dashboardAdImage.style.opacity = '0';
        if (dashboardAdBackdrop) {
            dashboardAdBackdrop.style.opacity = '0';
            dashboardAdBackdrop.src = item.data;
            dashboardAdBackdrop.onload = () => {
                dashboardAdBackdrop.style.opacity = '1';
            };
        }
        dashboardAdImage.src = item.data;
        dashboardAdImage.onload = () => {
            dashboardAdStage.classList.add('has-ad');
            dashboardAdImage.style.opacity = '1';
        };
        if (dashboardAdCompany) dashboardAdCompany.textContent = item.empresa;

        registrarImpressaoAnuncio(item.adId);

        timerAnuncioComercial = setTimeout(() => {
            indiceAnuncioComercial = (indiceAnuncioComercial + 1) % anunciosComerciais.length;
            exibirAnuncioComercial();
        }, item.segundos * 1000);
    }

    async function carregarAnunciosComerciais() {
        try {
            const response = await fetch(`/api/ads/active/list?t=${Date.now()}`, { cache: 'no-store' });
            const data = await response.json();
            anunciosComerciais = montarFilaAnuncios(data?.ads || []);
            indiceAnuncioComercial = 0;
            exibirAnuncioComercial();
        } catch (e) {
            console.error('Falha ao carregar anúncios ativos:', e);
            anunciosComerciais = [];
            exibirAnuncioComercial();
        }
    }

    function configurarQrCompra() {
        if (!dashboardQrImg || !dashboardQrLink || !dashboardQrUrl) return;

        const destinoCompra = 'https://pix-do-bingo.onrender.com/';
        const qrEndpoint = 'https://api.qrserver.com/v1/create-qr-code/';
        const qrSrc = `${qrEndpoint}?size=280x280&margin=8&data=${encodeURIComponent(destinoCompra)}`;

        dashboardQrImg.src = qrSrc;
        if (esperaQrImg) esperaQrImg.src = qrSrc;
        dashboardQrLink.href = destinoCompra;
        if (esperaQrLink) esperaQrLink.href = destinoCompra;
        dashboardQrUrl.textContent = destinoCompra.replace(/^https?:\/\//, '');
        if (esperaQrUrl) esperaQrUrl.textContent = destinoCompra.replace(/^https?:\/\//, '');
    }

    // --- PING (Anti-Queda) ---
    setInterval(() => {
        if(socket.connected) contadorPingFalhas = 0;
        else { contadorPingFalhas++; if(contadorPingFalhas > 5) window.location.reload(); }
    }, 30000);

    // --- UI FUNCTIONS ---
    function gerarGlobo() {
        if (!globoContainer) return;
        globoContainer.innerHTML = '';
        for (let i = 1; i <= 75; i++) {
            const el = document.createElement('div');
            el.className = 'dash-globo-numero';
            el.textContent = i;
            el.id = `dash-globo-${i}`;
            globoContainer.appendChild(el);
        }
    }

    function atualizarVencedoresDaRodada(vencedores) {
        const lista = Array.isArray(vencedores) ? vencedores : [];
        const rodada = sorteioAtualId == null ? null : String(sorteioAtualId);
        const candidatos = rodada
            ? lista.filter(v => v?.sorteioId == null || String(v.sorteioId) === rodada)
            : lista;

        const linhas = candidatos.filter(v => String(v?.premio || '').toLowerCase().includes('linha'));
        const cheias = candidatos.filter(v => {
            const premio = String(v?.premio || '').toLowerCase();
            return premio.includes('cheia') || premio.includes('bingo');
        });

        if (vencedorLinhaEl) vencedorLinhaEl.textContent = nomesPremiados.Linha || linhas.map(v => v.nome).join(', ') || 'Aguardando...';
        if (vencedorCheiaEl) vencedorCheiaEl.textContent = nomesPremiados['Cartela Cheia'] || cheias.map(v => v.nome).join(', ') || 'Aguardando...';
    }

    function atualizarListaVencedores(vencedores, anunciar = false) {
        if (listaVencedoresContainer) {
            listaVencedoresContainer.innerHTML = '';

            if (!vencedores || vencedores.length === 0) {
                listaVencedoresContainer.innerHTML = '<p>Nenhum ganhador ainda.</p>';
            } else {
                vencedores.forEach((v, index) => {
                    const div = document.createElement('div');
                    div.textContent = `Sorteio #${v.sorteioId}: [${v.premio}] ${v.nome}`;
                    if (index === 0 && anunciar) {
                        div.classList.add('novo-vencedor');
                        setTimeout(() => div.classList.remove('novo-vencedor'), 3000);
                    }
                    listaVencedoresContainer.appendChild(div);
                });
            }
        }

        atualizarVencedoresDaRodada(vencedores);
    }

    function atualizarUltimosCinco(numeroAtual = null) {
        if (!recentBallEls.length) return;

        let limite = numerosSorteadosAtuais.length;
        const atual = Number(numeroAtual);

        if (Number.isFinite(atual)) {
            const idx = numerosSorteadosAtuais.lastIndexOf(atual);
            if (idx >= 0) limite = idx;
        } else if (limite > 0) {
            // Quando reconecta, a bola grande já é o último chamado.
            limite = Math.max(0, limite - 1);
        }

        const anteriores = numerosSorteadosAtuais.slice(Math.max(0, limite - 5), limite);
        const slots = Array(5 - anteriores.length).fill(null).concat(anteriores);

        recentBallEls.forEach((el, index) => {
            if (!el) return;
            const valor = slots[index];
            el.textContent = valor == null ? '--' : String(valor);
            el.classList.toggle('empty', valor == null);
        });
    }

    function atualizarGloboSorteados(nums) {
        if (!globoContainer) return;

        document.querySelectorAll('.dash-globo-numero').forEach(el => el.classList.remove('sorteado'));

        numerosSorteadosAtuais = Array.isArray(nums)
            ? nums.map(n => Number(n)).filter(Number.isFinite)
            : [];

        numerosSorteadosAtuais.forEach(n => {
            const el = document.getElementById(`dash-globo-${n}`);
            if (el) el.classList.add('sorteado');
        });

        if (numerosSorteadosAtuais.length > 0) {
            const ultimo = numerosSorteadosAtuais[numerosSorteadosAtuais.length - 1];
            if (ultimoNumeroEl) ultimoNumeroEl.textContent = String(ultimo);
            if (tvDrawStatusEl) tvDrawStatusEl.textContent = 'ÚLTIMA BOLA SORTEADA';
            atualizarUltimosCinco(ultimo);
        } else {
            if (ultimoNumeroEl) ultimoNumeroEl.textContent = '--';
            if (tvDrawStatusEl) tvDrawStatusEl.textContent = 'AGUARDANDO PRÓXIMA BOLA';
            atualizarUltimosCinco(null);
        }
    }

    function interromperAnimacaoNumeros(numeros) {
        versaoAnimacao++;
        if (timerAnimacaoNumero) clearTimeout(timerAnimacaoNumero);
        timerAnimacaoNumero = null;
        filaAnimacaoNumeros = [];
        animacaoNumeroEmAndamento = false;
        if (tvMachineEl) tvMachineEl.classList.remove('is-shuffling', 'is-revealing');
        if (Array.isArray(numeros)) atualizarGloboSorteados(numeros);
    }

    function finalizarAnimacaoNumero(numero) {
        if (ultimoNumeroEl) {
            ultimoNumeroEl.textContent = String(numero);
            ultimoNumeroEl.classList.remove('novo-numero');
            void ultimoNumeroEl.offsetWidth;
            ultimoNumeroEl.classList.add('novo-numero');
        }

        const el = document.getElementById(`dash-globo-${numero}`);
        if (el) el.classList.add('sorteado');
        atualizarUltimosCinco(numero);

        if (tvMachineEl) {
            tvMachineEl.classList.remove('is-shuffling');
            tvMachineEl.classList.add('is-revealing');
        }

        if (tvDrawStatusEl) tvDrawStatusEl.textContent = `BOLA ${numero} SORTEADA!`;
        if (tickerTextoEl) tickerTextoEl.textContent = `🎱 Saiu a pedra ${numero}`;

        falar(`${numero}`);

        const versao = versaoAnimacao;
        setTimeout(() => {
            if (versao !== versaoAnimacao) return;
            if (tvMachineEl) tvMachineEl.classList.remove('is-revealing');
            if (tvDrawStatusEl) tvDrawStatusEl.textContent = 'AGUARDANDO PRÓXIMA BOLA';
        }, 900);
    }

    function processarFilaAnimacaoNumeros() {
        if (animacaoNumeroEmAndamento || filaAnimacaoNumeros.length === 0) return;

        const versao = versaoAnimacao;
        const numero = filaAnimacaoNumeros.shift();
        animacaoNumeroEmAndamento = true;

        if (tvMachineEl) {
            tvMachineEl.classList.remove('is-revealing');
            tvMachineEl.classList.add('is-shuffling');
        }
        if (tvDrawStatusEl) tvDrawStatusEl.textContent = 'MISTURANDO AS BOLAS...';

        if (timerAnimacaoNumero) clearTimeout(timerAnimacaoNumero);
        timerAnimacaoNumero = setTimeout(() => {
            if (versao !== versaoAnimacao) return;
            finalizarAnimacaoNumero(numero);

            setTimeout(() => {
                if (versao !== versaoAnimacao) return;
                animacaoNumeroEmAndamento = false;
                processarFilaAnimacaoNumeros();
            }, 950);
        }, 1450);
    }

    function enfileirarNumeroSorteado(valor) {
        const numero = Number(valor);
        if (!Number.isFinite(numero)) return;

        // Evita repetir uma bola recebida novamente durante reconexão.
        if (numerosSorteadosAtuais.includes(numero)) return;

        numerosSorteadosAtuais.push(numero);
        filaAnimacaoNumeros.push(numero);
        processarFilaAnimacaoNumeros();
    }

    // --- CORREÇÃO DO STATUS (LINHA -> CHEIA) ---
    function atualizarEstadoVisual(estadoStr) {
        console.log("Atualizando Estado Visual:", estadoStr);
        ultimoEstadoConhecido = estadoStr;
        if (!estadoHeaderEl) return;

        // 1. Limpa TODAS as classes de cor
        estadoHeaderEl.className = 'estado-texto'; // Reseta para o básico
        
        // 2. Define texto e nova classe
        if (estadoStr === 'ESPERANDO') {
            estadoHeaderEl.textContent = "AGUARDANDO";
            estadoHeaderEl.classList.add('estado-esperando');
            if (headlineAlertEl) headlineAlertEl.textContent = '🔥 PREPARE-SE! O BINGO VAI COMEÇAR 🔥';
            if (headlineSubEl) headlineSubEl.textContent = 'Compre suas cartelas e acompanhe ao vivo.';
            if(!anuncioVencedorOverlay.classList.contains('ativo')) {
                anuncioEsperaOverlay.classList.remove('oculto');
            }
        } 
        else if (estadoStr === 'JOGANDO_LINHA') {
            estadoHeaderEl.textContent = "VALENDO LINHA";
            estadoHeaderEl.classList.add('estado-jogando-linha');
            if (headlineAlertEl) headlineAlertEl.textContent = '⚡ VALENDO LINHA AGORA! ⚡';
            if (headlineSubEl) headlineSubEl.textContent = 'Atenção no tabuleiro: o prêmio de linha pode sair a qualquer momento.';
            anuncioEsperaOverlay.classList.add('oculto');
        } 
        else if (estadoStr === 'JOGANDO_CHEIA') {
            estadoHeaderEl.textContent = "VALENDO BINGO";
            estadoHeaderEl.classList.add('estado-jogando-cheia');
            if (headlineAlertEl) headlineAlertEl.textContent = '🚨 AGORA É CARTELA CHEIA! 🚨';
            if (headlineSubEl) headlineSubEl.textContent = 'Foco total: o BINGO pode sair na próxima pedra.';
            anuncioEsperaOverlay.classList.add('oculto');
        }
        else {
            estadoHeaderEl.textContent = estadoStr || "...";
            estadoHeaderEl.classList.add('estado-esperando');
            if (headlineAlertEl) headlineAlertEl.textContent = '🎯 BINGO DO PIX AO VIVO';
            if (headlineSubEl) headlineSubEl.textContent = 'Acompanhe os números em tempo real.';
        }
    }

    // --- CORREÇÃO DO QUASE LÁ ---
    function processarQuaseLa(data) {
        if (!listaQuaseLaContainer) return;
        listaQuaseLaContainer.innerHTML = '';

        // Se não tiver dados ou array vazio
        if (!data || data.length === 0) {
            listaQuaseLaContainer.innerHTML = '<p>Aguardando...</p>';
            return;
        }

        // 1. FILTRO: Apenas quem falta 5 ou menos
        const filtrados = data.filter(item => item.faltam <= 5);

        // 2. ORDENAÇÃO: Quem falta menos primeiro
        filtrados.sort((a, b) => a.faltam - b.faltam);

        if (filtrados.length === 0) {
            listaQuaseLaContainer.innerHTML = '<p>Ninguém perto ainda...</p>';
            return;
        }

        // 3. EXIBIÇÃO
        filtrados.slice(0, 4).forEach(item => {
            const row = document.createElement('div');
            row.className = 'quase-item';

            let classeCor = 'azul';
            if (item.faltam === 1) classeCor = 'vermelho';
            else if (item.faltam === 2) classeCor = 'laranja';

            const nomeSeguro = item.nome ? item.nome.substring(0, 36) : 'Jogador';
            const textoBolas = item.faltam === 1 ? 'BOLA' : 'BOLAS';

            row.innerHTML = `
                <span class="quase-nome">${nomeSeguro}</span>
                <span class="quase-faltam ${classeCor}">FALTAM ${item.faltam} ${textoBolas}</span>
            `;

            listaQuaseLaContainer.appendChild(row);
        });

        if (tickerTextoEl && filtrados[0]) {
            tickerTextoEl.textContent = `🔥 Quase lá: ${filtrados[0].nome} (faltam ${filtrados[0].faltam})`;
        }
    }

    function atualizarListaVencedoresEspera(vencedores) {
        if (!esperaVencedoresListaEl) return;
        esperaVencedoresListaEl.innerHTML = '';

        if (!vencedores || vencedores.length === 0) {
            esperaVencedoresListaEl.innerHTML = '<p>Nenhum ganhador ainda.</p>';
            return;
        }

        vencedores.slice(0, 5).forEach(v => {
            const div = document.createElement('div');
            div.className = 'item-vencedor';
            div.textContent = `Sorteio #${v.sorteioId}: [${v.premio}] ${v.nome}`;
            esperaVencedoresListaEl.appendChild(div);
        });
    }

    function atualizarFaixaPromocional(configs) {
        if (!faixaPromocionalEl || !faixaPromocionalTextoEl) return;

        const texto = configs?.mensagem_promocional_dashboard || '';
        const ativoRaw = (configs?.mostrar_promocao_dashboard ?? 'true').toString().toLowerCase();
        const ativo = ativoRaw === 'true' || ativoRaw === '1';

        if (!ativo || !texto.trim()) {
            faixaPromocionalEl.classList.add('oculto');
            return;
        }

        faixaPromocionalTextoEl.textContent = texto.trim();
        faixaPromocionalEl.classList.remove('oculto');
    }

    function atualizarCardSorteioEspecial(configs) {
        if (!esperaEspecialCardEl || !esperaEspecialDataEl || !esperaEspecialValorEl) return;
        const ativo = String(configs?.sorteio_especial_ativo || 'false').toLowerCase() === 'true';
        const dataHoraRaw = (configs?.sorteio_especial_datahora || '').trim();
        const valorRaw = configs?.sorteio_especial_valor || '0';

        if (!ativo || !dataHoraRaw) {
            esperaEspecialCardEl.classList.add('oculto');
            return;
        }

        let dataFormatada = dataHoraRaw;
        try {
            const dt = new Date(dataHoraRaw);
            if (!Number.isNaN(dt.getTime())) dataFormatada = dt.toLocaleString('pt-BR');
        } catch (e) {}

        const valorNum = parseFloat(valorRaw);
        const valorFmt = Number.isFinite(valorNum)
            ? valorNum.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
            : 'R$ --';

        esperaEspecialDataEl.textContent = `Data: ${dataFormatada}`;
        esperaEspecialValorEl.textContent = `Prêmio: ${valorFmt}`;
        esperaEspecialCardEl.classList.remove('oculto');
    }

    function atualizarVencedoresCarousel(vencedores) {
        if (!esperaVencedorAtualEl) return;
        vencedoresCarousel = Array.isArray(vencedores) ? vencedores.slice(0, 10) : [];
        indiceVencedorCarousel = 0;

        if (vencedoresCarousel.length === 0) {
            esperaVencedorAtualEl.textContent = 'Aguardando vencedor...';
            return;
        }

        const v = vencedoresCarousel[0];
        esperaVencedorAtualEl.textContent = `Sorteio #${v.sorteioId} [${v.premio}] ${v.nome}`;
    }

    function iniciarVencedoresCarousel() {
        if (timerVencedorCarousel || !esperaVencedorAtualEl) return;
        timerVencedorCarousel = setInterval(() => {
            if (!vencedoresCarousel.length) return;
            indiceVencedorCarousel = (indiceVencedorCarousel + 1) % vencedoresCarousel.length;
            const v = vencedoresCarousel[indiceVencedorCarousel];
            esperaVencedorAtualEl.textContent = `Sorteio #${v.sorteioId} [${v.premio}] ${v.nome}`;
        }, 3000);
    }

    function atualizarPremios(configs, sorteioId) {
        if (!configs || !dashPremioLinhaEl || !dashPremioCheiaEl) return;
        
        ultimasConfigsPremios = configs;
        const isSpecial = String(configs.especial_em_andamento?.id || '') === String(sorteioId) || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(String(sorteioId || ''));
        const parentLinha = dashPremioLinhaEl.closest('.info-item');

        if (isSpecial) {
            if(parentLinha) parentLinha.style.display = 'none';
            dashPremioCheiaEl.textContent = formatarBRL(configs.especial_em_andamento?.valor ?? configs.sorteio_especial_valor);
        } else {
            if(parentLinha) parentLinha.style.display = 'flex';
            dashPremioLinhaEl.textContent = Number(configs.premio_linha_atual ?? configs.premio_linha) > 0 ? formatarBRL(configs.premio_linha_atual ?? configs.premio_linha) : 'Não disponível';
            dashPremioCheiaEl.textContent = formatarBRL(configs.premio_cheia_atual ?? configs.premio_cheia);
        }
    }

    function mostrarAnuncioVencedor(nome, premio, duracao = 15000) {
        if (!anuncioVencedorOverlay) return;
        
        const tipo = premio.includes('Linha') ? "LINHA BATIDA!" : "BINGO!";
        if(anuncioPremioEl) anuncioPremioEl.textContent = tipo;
        if(anuncioNomeEl) anuncioNomeEl.textContent = nome;
        if (tickerTextoEl) tickerTextoEl.textContent = `🏆 ${tipo} - ${nome}`;

        anuncioEsperaOverlay?.classList.add('oculto');
        anuncioVencedorOverlay.style.display = 'flex';
        anuncioVencedorOverlay.classList.add('ativo');

        if (timerAnuncioVencedor) clearTimeout(timerAnuncioVencedor);
        timerAnuncioVencedor = setTimeout(() => {
            anuncioVencedorOverlay.classList.remove('ativo');
            if (ultimoEstadoConhecido === 'ESPERANDO') {
                anuncioEsperaOverlay.classList.remove('oculto');
            }
        }, duracao);
    }

    function iniciarSlider() {
        const slides = document.querySelectorAll('.slide');
        if (slides.length <= 1) return;
        let idx = 0;
        slides[0].classList.add('ativo');
        setInterval(() => {
            slides[idx].classList.remove('ativo');
            idx = (idx + 1) % slides.length;
            slides[idx].classList.add('ativo');
        }, 5000);
    }

    // --- SOCKET EVENTS ---
    configurarQrCompra();
    configurarQrAnuncieAqui();
    carregarAnunciosComerciais();
    timerRefreshAnuncios = setInterval(carregarAnunciosComerciais, 60000);

    socket.on('estadoInicial', (data) => {
        if (!data) return;
        console.log("Estado Inicial:", data);
        gerarGlobo();
        sorteioAtualId = data.sorteioId ?? sorteioAtualId;
        if(sorteioIdHeaderEl) sorteioIdHeaderEl.textContent = `BINGO DO PIX - SORTEIO #${data.sorteioNome || data.configuracoes?.especial_em_andamento?.nome || data.sorteioId || '...'}`;
        if(jogadoresTotalEl) jogadoresTotalEl.textContent = data.jogadoresOnline || '--';
        
        atualizarEstadoVisual(data.estado);
        nomesPremiados = {};
        atualizarListaVencedores(data.ultimosVencedores, false);
        atualizarListaVencedoresEspera(data.ultimosVencedores);
        atualizarGloboSorteados(data.numerosSorteados);
        atualizarPremios(data.configuracoes, data.sorteioId);
        atualizarCardSorteioEspecial(data.configuracoes);
        atualizarVencedoresCarousel(data.ultimosVencedores);
        if (data.anuncioLinha) {
            nomesPremiados.Linha = data.anuncioLinha.nome;
            if (vencedorLinhaEl) vencedorLinhaEl.textContent = data.anuncioLinha.nome;
            if (Number(data.anuncioLinha.pausaAte) > Date.now()) anunciarPremio(data.anuncioLinha, false);
        }
        atualizarFaixaPromocional(data.configuracoes);
        if (data.resultadoFinal) {
            mostrarResultadoFinal(data.resultadoFinal, { anunciar: false });
        } else {
            ocultarResultadoFinal();
        }
        
        // Se já tiver lista de quase lá no estado inicial
        if(data.quaseLa) processarQuaseLa(data.quaseLa);

        if (data.estado === 'ESPERANDO') {
            anuncioEsperaOverlay.classList.remove('oculto');
            if(esperaCronometroDisplay) esperaCronometroDisplay.textContent = formatarTempo(data.tempoRestante);
        } else {
            anuncioEsperaOverlay.classList.add('oculto');
        }
    });

    socket.on('cronometroUpdate', (d) => {
        if(d.estado === 'ESPERANDO' && esperaCronometroDisplay) esperaCronometroDisplay.textContent = formatarTempo(d.tempo);
        // Garante que o estado visual esteja sincronizado
        if(d.estado !== ultimoEstadoConhecido) atualizarEstadoVisual(d.estado);
    });

    // --- CORREÇÃO: Múltiplos listeners para garantir atualização de estado ---
    socket.on('estadoJogoUpdate', (data) => {
        console.log("Update de Estado:", data);
        if (data.sorteioId) sorteioAtualId = data.sorteioId;
        atualizarPremios(ultimasConfigsPremios, sorteioAtualId);
        if(data.sorteioId && sorteioIdHeaderEl) sorteioIdHeaderEl.textContent = `BINGO DO PIX - SORTEIO #${data.sorteioNome || data.sorteioId}`;
        atualizarEstadoVisual(data.estado);
        if (data.estado === 'ESPERANDO') ocultarResultadoFinal();
    });

    socket.on('resultadoFinalRodada', (data) => {
        console.log('Resultado final da rodada:', data);
        mostrarResultadoFinal(data, { anunciar: true });
    });

    socket.on('novoNumeroSorteado', (n) => {
        if (!resultadoFinalVisivel && ultimoEstadoConhecido !== 'ANUNCIANDO_VENCEDOR') enfileirarNumeroSorteado(n);
    });

    socket.on('contagemJogadores', (d) => { if(jogadoresTotalEl) jogadoresTotalEl.textContent = d.total; });
    function anunciarPremio(data, narrar = true) {
        if (!data || !Array.isArray(data.vencedores)) return;
        const nome = data.nome || [...new Set(data.vencedores.map(v => v.nome))].join(', ');
        nomesPremiados[data.premio] = nome;
        const el = data.premio === 'Linha' ? vencedorLinhaEl : vencedorCheiaEl;
        if (el) el.textContent = nome;
        interromperAnimacaoNumeros(data.numerosSorteados);
        if (tvDrawStatusEl) tvDrawStatusEl.textContent = data.premio === 'Linha' ? 'PAUSADO PARA ANUNCIAR A LINHA' : 'SORTEIO ENCERRADO';
        const chave = `${data.sorteioId}:${data.premio}`;
        if (ultimaChaveAnuncio === chave) return;
        ultimaChaveAnuncio = chave;
        const duracao = data.premio === 'Linha' ? Math.max(1000, (Number(data.pausaAte) || Date.now() + 15000) - Date.now()) : 15000;
        mostrarAnuncioVencedor(nome, data.premio, duracao);
        if (narrar) falar(`${data.premio === 'Linha' ? 'Linha batida' : 'Bingo! Cartela cheia'}. Parabéns ${nome}!`);
    }
    socket.on('anuncioPremio', data => anunciarPremio(data));
    socket.on('atualizarVencedores', (vencedores) => {
        atualizarListaVencedores(vencedores, false);
        atualizarListaVencedoresEspera(vencedores);
        atualizarVencedoresCarousel(vencedores);
    });

// --- CORREÇÃO: Escuta ambos os nomes de evento para Quase Lá ---
    socket.on('listaQuaseLa', (data) => processarQuaseLa(data));
    socket.on('atualizarQuaseLa', (data) => processarQuaseLa(data));

    socket.on('iniciarJogo', () => {
        ocultarResultadoFinal();
        interromperAnimacaoNumeros();
        nomesPremiados = {};
        ultimaChaveAnuncio = null;
        gerarGlobo();

        if (timerAnimacaoNumero) {
            clearTimeout(timerAnimacaoNumero);
            timerAnimacaoNumero = null;
        }

        numerosSorteadosAtuais = [];
        filaAnimacaoNumeros = [];
        animacaoNumeroEmAndamento = false;
        atualizarUltimosCinco(null);

        if (tvMachineEl) tvMachineEl.classList.remove('is-shuffling', 'is-revealing');
        if (ultimoNumeroEl) ultimoNumeroEl.textContent = '--';
        if (tvDrawStatusEl) tvDrawStatusEl.textContent = 'AGUARDANDO PRÓXIMA BOLA';
        if (vencedorLinhaEl) vencedorLinhaEl.textContent = 'Aguardando...';
        if (vencedorCheiaEl) vencedorCheiaEl.textContent = 'Aguardando...';

        anuncioEsperaOverlay.classList.add('oculto');
        atualizarEstadoVisual('JOGANDO_LINHA');

        if (listaQuaseLaContainer) listaQuaseLaContainer.innerHTML = '<p>Iniciando...</p>';
        if (tickerTextoEl) tickerTextoEl.textContent = '🚀 Jogo iniciado! Boa sorte a todos!';
    });

    socket.on('configAtualizada', (data) => {
        atualizarPremios(data, sorteioAtualId);
        atualizarCardSorteioEspecial(data);
        atualizarFaixaPromocional(data);
    });

    iniciarSlider();
    iniciarVencedoresCarousel();
});


