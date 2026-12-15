window.criarPaginacaoAdmin = function (prefixo, carregar) {
    const anterior = document.getElementById(prefixo + '-anterior');
    const proxima = document.getElementById(prefixo + '-proxima');
    const estado = document.getElementById(prefixo + '-pagina');
    let pagina = 1, ultimaValida = 1, carregando = false, info = null;
    function botoes() {
        if (anterior) anterior.disabled = carregando || !info?.temAnterior;
        if (proxima) proxima.disabled = carregando || !info?.temProxima;
    }
    async function navegar(delta) {
        if (carregando) return;
        if (delta < 0 ? !info?.temAnterior : !info?.temProxima) return;
        pagina += delta;
        await carregar();
    }
    anterior?.addEventListener('click', () => navegar(-1));
    proxima?.addEventListener('click', () => navegar(1));
    return {
        get pagina() { return pagina; },
        resetar() { pagina = 1; },
        setCarregando(valor) { carregando = valor; botoes(); },
        atualizar(dados) {
            info = dados; pagina = dados.pagina; ultimaValida = pagina;
            if (estado) estado.textContent = dados.totalRegistros
                ? `Página ${pagina} de ${dados.totalPaginas} · ${dados.totalRegistros} registros`
                : 'Nenhum registro no período';
            botoes();
        },
        falhou() {
            pagina = ultimaValida;
            if (estado) estado.textContent = 'Falha ao carregar. Tente novamente.';
            botoes();
        }
    };
};
