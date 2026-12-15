// O jogo roda em um processo; serializa vendas confirmadas e troca de rodada.
let fila = Promise.resolve();
function comProtecaoRegular(tarefa) {
    const atual = fila.then(tarefa);
    fila = atual.catch(() => {});
    return atual;
}
module.exports = { comProtecaoRegular };
