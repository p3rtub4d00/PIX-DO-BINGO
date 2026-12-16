/* Comprovante gerado a partir do resultado autorizado de Meus prêmios. */
(function (root) {
    'use strict';
    const texto = value => String(value ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
    function linhas(p) {
        const valor = p.valor_premio == null ? 'Consultar administração' : Number(p.valor_premio).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        return [
            'PIX DO BINGO', 'COMPROVANTE DE PREMIAÇÃO', '',
            `Registro: ${texto(p._id) || 'Consultar administração'}`,
            `Sorteio: #${texto(p.sorteio_id)}`,
            `Cartela: ${texto(p.cartela_id) || 'Não informada'}`,
            `Ganhador: ${texto(p.nome)}`,
            `Telefone: ${texto(p.telefone) || 'Não registrado'}`,
            `Prêmio: ${texto(p.premio)}`,
            `Valor individual: ${valor}`,
            ...(Number(p.quantidade_vencedores) > 1 ? [`Prêmio dividido entre ${Number(p.quantidade_vencedores)} cartelas.`] : []),
            `Data do prêmio: ${texto(p.data_formatada) || 'Não informada'}`,
            `Situação do pagamento: ${texto(p.status_pagamento) || 'Consultar administração'}`,
            '', 'Apresente este documento à administração para solicitar o pagamento.',
            'A administração confere o registro e a situação atual no sistema.',
            'Este documento comprova a premiação; não é recibo de pagamento.',
            'WhatsApp da administração: (69) 99969-5779'
        ];
    }
    function quebrar(text) {
        const result = [];
        for (let rest = text; rest.length > 0;) {
            let end = rest.length <= 85 ? rest.length : rest.lastIndexOf(' ', 85);
            if (end <= 0) end = Math.min(85, rest.length);
            result.push(rest.slice(0, end)); rest = rest.slice(end).trimStart();
        }
        return result.length ? result : [''];
    }
    function pdf(p) {
        // Helvetica/WinAnsi suporta os acentos portugueses sem bibliotecas externas.
        const literal = s => s.replace(/[^\x20-\xff]/g, '?').replace(/([\\()])/g, '\\$1');
        const content = 'BT /F1 12 Tf 50 790 Td 19 TL\n' + linhas(p).flatMap(quebrar).map(s => `(${literal(s)}) Tj T*`).join('\n') + '\nET';
        const objects = [
            '<< /Type /Catalog /Pages 2 0 R >>',
            '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
            `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
        ];
        let output = '%PDF-1.4\n'; const offsets = [0];
        objects.forEach((obj, i) => { offsets.push(output.length); output += `${i + 1} 0 obj\n${obj}\nendobj\n`; });
        const xref = output.length;
        output += `xref\n0 6\n0000000000 65535 f \n` + offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('');
        output += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
        return Uint8Array.from(output, c => c.charCodeAt(0));
    }
    function baixar(p) {
        const url = URL.createObjectURL(new Blob([pdf(p)], {type: 'application/pdf'}));
        const a = document.createElement('a'); a.href = url;
        a.download = `premio-${texto(p.sorteio_id)}-${texto(p._id || p.cartela_id)}`.replace(/[^a-zA-Z0-9_-]/g, '_') + '.pdf';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        return true;
    }
    function imprimir(p) {
        const janela = window.open('', '_blank');
        if (!janela) { window.alert('Permita abrir a janela de impressão ou utilize Baixar PDF.'); return false; }
        janela.opener = null;
        janela.document.title = 'Comprovante de premiação - Pix do Bingo';
        const style = janela.document.createElement('style');
        style.textContent = 'body{font:16px Arial,sans-serif;color:#102c38;margin:32px;line-height:1.6}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}button{padding:12px 20px}@media print{button{display:none}}';
        janela.document.head.appendChild(style);
        const pre = janela.document.createElement('pre'); pre.textContent = linhas(p).join('\n'); janela.document.body.appendChild(pre);
        const button = janela.document.createElement('button'); button.textContent = 'Imprimir comprovante'; button.onclick = () => janela.print(); janela.document.body.appendChild(button);
        janela.focus(); janela.print();
        return true;
    }
    root.BingoComprovante = {linhas, pdf, baixar, imprimir};
})(typeof window !== 'undefined' ? window : globalThis);
