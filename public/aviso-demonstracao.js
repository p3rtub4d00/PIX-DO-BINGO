function acompanharDemonstracao(socket) {
    const aviso = document.createElement('div');
    aviso.setAttribute('role', 'status');
    aviso.style.cssText = 'position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:2147483647;background:#ffdf72;color:#152334;padding:6px 14px;border-radius:0 0 10px 10px;font:700 14px system-ui;text-align:center;width:max-content;max-width:95vw;pointer-events:none';
    aviso.textContent = 'Demonstração • Nomes fictícios • Sem premiação real';
    aviso.hidden = true;
    document.body.appendChild(aviso);
    const atualizar = dados => { aviso.hidden = !dados.demonstracao; };
    socket.on('estadoInicial', atualizar);
    socket.on('contagemJogadores', atualizar);
}
