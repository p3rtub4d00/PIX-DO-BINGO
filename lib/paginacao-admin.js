const POR_PAGINA = 50;
function lerPagina(query = {}) {
    const valor = query.pagina ?? '1';
    if (typeof valor !== 'string' || !/^[1-9]\d{0,8}$/.test(valor)) {
        const error = new Error('Página inválida.'); error.status = 400; throw error;
    }
    return Number(valor);
}
function paginacaoAdmin(pagina, totalRegistros) {
    const totalPaginas = Math.max(1, Math.ceil(totalRegistros / POR_PAGINA));
    pagina = Math.min(pagina, totalPaginas);
    return { pagina, totalPaginas, totalRegistros, porPagina: POR_PAGINA,
        temAnterior: pagina > 1, temProxima: pagina < totalPaginas };
}
module.exports = { lerPagina, paginacaoAdmin };
