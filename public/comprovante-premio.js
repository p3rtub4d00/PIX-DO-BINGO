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
        const pago = p.status_pagamento === 'Pago';
        const comandos = [];
        const rect = (x,y,w,h,color) => comandos.push(color+' rg '+x+' '+y+' '+w+' '+h+' re f');
        const label = (str,x,y,size=11,color='0.10 0.18 0.22') => comandos.push('BT /F1 '+size+' Tf '+color+' rg '+x+' '+y+' Td ('+literal(texto(str))+') Tj ET');
        rect(0,730,595,112,'0.03 0.30 0.23');
        // Emblema vetorial da marca, legível também na impressão.
        [[54,789],[40,775],[68,775],[54,761]].forEach(([x,y]) => comandos.push('0.20 0.87 0.57 rg '+x+' '+(y+9)+' m '+(x+9)+' '+y+' l '+x+' '+(y-9)+' l '+(x-9)+' '+y+' l h f'));
        label('PIX DO BINGO',92,787,23,'1 1 1');
        label('COMPROVANTE DE PREMIAÇÃO',92,761,11,'0.75 0.94 0.84');
        label('VALOR DO PRÊMIO',40,696,10,'0.36 0.44 0.48');
        label(p.valor_premio == null ? 'Consultar administração' : Number(p.valor_premio).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),40,659,30,'0.03 0.42 0.29');
        rect(40,600,515,36,pago ? '0.88 0.97 0.92' : '1 0.95 0.83');
        label(pago ? 'PAGO - CONFIRMADO PELA ADMINISTRAÇÃO' : 'AGUARDANDO PAGAMENTO',54,613,12,pago ? '0.05 0.39 0.24' : '0.55 0.32 0.03');
        let y=565;
        const campos = [['GANHADOR',p.nome],['TELEFONE',p.telefone],['SORTEIO / PRÊMIO','#'+texto(p.sorteio_id)+' / '+texto(p.premio)],['CARTELA',p.cartela_id||'Não informada'],['DATA DO PRÊMIO',p.data_formatada],['CÓDIGO DO REGISTRO',p._id]];
        campos.forEach(([nome,valor]) => {
            label(nome,40,y,9,'0.40 0.47 0.50'); y-=19;
            quebrar(texto(valor)||'Não informado').forEach(t=>{label(t,40,y,12);y-=17;});
            y-=16;
        });
        if(Number(p.quantidade_vencedores)>1) label('Valor individual: prêmio dividido entre '+Number(p.quantidade_vencedores)+' cartelas.',40,y,10);
        rect(40,106,515,58,pago ? '0.88 0.97 0.92' : '0.95 0.97 0.96');
        label(pago ? 'PAGO - Este prêmio já foi quitado.' : 'Apresente este comprovante à administração.',54,143,12,pago ? '0.05 0.39 0.24' : '0.10 0.18 0.22');
        label('Confira sempre a situação atual no sistema antes de pagar.',54,122,10);
        label('WhatsApp da administração: (69) 99969-5779',40,80,10);
        label('Este documento registra a premiação e o status consultado na emissão.',40,59,9,'0.40 0.47 0.50');
        const content = comandos.join('\n');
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
    function imprimir(p, janelaExistente) {
        const janela = janelaExistente || window.open('', '_blank');
        if (!janela) { window.alert('Permita abrir a janela de impressão ou utilize Baixar PDF.'); return false; }
        janela.opener = null;
        janela.document.title = 'Comprovante de premiação - Pix do Bingo';
        janela.document.body.replaceChildren();
        const viewport = janela.document.createElement('meta'); viewport.name = 'viewport'; viewport.content = 'width=device-width, initial-scale=1'; janela.document.head.appendChild(viewport);
        const style = janela.document.createElement('style');
        style.textContent = '*{box-sizing:border-box}body{font:15px Arial,sans-serif;color:#183b32;margin:0;background:#edf3f0;line-height:1.5}main{width:calc(100% - 32px);max-width:680px;margin:24px auto;padding:32px;background:#fff;border:1px solid #dce7e1;border-top:7px solid #087b55;border-radius:12px;box-shadow:0 8px 30px #173c2a0c}header{color:#087b55;border-bottom:1px solid #e5ece8;padding-bottom:20px}h1{font-size:23px;letter-spacing:.5px;margin:0 0 6px}h2{font-size:11px;letter-spacing:1.5px;font-weight:600;margin:0;color:#64796e}.valor-label{font-size:11px;color:#6b7e73;text-transform:uppercase;letter-spacing:1px;margin-top:24px}.valor{font-size:36px;line-height:1.2;font-weight:700;margin:6px 0 22px;color:#075c40}.status{padding:13px 16px;border-radius:8px;background:#fff3d9;color:#855c0d;font-size:13px;font-weight:600}.pago{background:#e5f6ec;color:#17633c}.dados{display:grid;grid-template-columns:1fr 1fr;gap:0 28px;margin:24px 0 0}.campo{min-width:0;border-bottom:1px solid #e8eeeb;padding:15px 0}.campo.wide{grid-column:1/-1}.campo dt{font-size:10px;font-weight:700;letter-spacing:1px;color:#74847b;margin-bottom:6px;text-transform:uppercase}.campo dd{font-size:15px;font-weight:600;margin:0;color:#233d31;overflow-wrap:anywhere}.campo.registro dd{font:12px monospace;letter-spacing:.3px}.divisao{font-size:12px;color:#64796e;margin-top:16px}footer{margin-top:24px;font-size:12px;line-height:1.7;color:#687a70}footer.pago{padding:14px 16px;border-radius:8px}.contato{font-size:12px;color:#687a70;margin-top:18px}button{width:100%;padding:14px 20px;background:#087b55;color:#fff;border:0;border-radius:8px;margin-top:18px;font-size:14px;font-weight:600;cursor:pointer}@media(max-width:480px){main{padding:24px 20px;margin:16px auto}.dados{grid-template-columns:1fr;gap:0}.valor{font-size:32px}.campo{padding:13px 0}.campo dd{font-size:14px}}@media print{@page{size:A4;margin:16mm}body{background:#fff}main{width:100%;max-width:none;margin:0;padding:24px;border-radius:0;box-shadow:none}.dados{grid-template-columns:1fr 1fr;gap:0 28px}button{display:none}main,.campo,.status,footer{break-inside:avoid}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}}';
        janela.document.head.appendChild(style);
        const main = janela.document.createElement('main');
        const header = janela.document.createElement('header');
        const h1 = janela.document.createElement('h1'); h1.textContent = 'PIX DO BINGO';
        const h2 = janela.document.createElement('h2'); h2.textContent = 'COMPROVANTE DE PREMIAÇÃO';
        header.append(h1,h2); main.append(header);
        const valorLabel = janela.document.createElement('div'); valorLabel.className = 'valor-label'; valorLabel.textContent = 'Valor individual do prêmio'; main.append(valorLabel);
        const valor = janela.document.createElement('div'); valor.className = 'valor';
        valor.textContent = p.valor_premio == null ? 'Consultar administração' : Number(p.valor_premio).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}); main.append(valor);
        const pago = p.status_pagamento === 'Pago';
        const status = janela.document.createElement('div'); status.className = 'status'+(pago?' pago':'');
        status.textContent = pago ? 'PAGO - Confirmado pela administração' : 'Aguardando pagamento'; main.append(status);
        const dados = janela.document.createElement('dl'); dados.className = 'dados';
        const campos = [
            ['Ganhador', p.nome, 'wide'], ['Telefone', p.telefone],
            ['Sorteio', '#'+texto(p.sorteio_id)], ['Tipo de prêmio', p.premio],
            ['Cartela', p.cartela_id || 'Não informada'],
            ['Data do prêmio', p.data_formatada, 'wide'],
            ['Código do registro', p._id || 'Consultar administração', 'wide registro']
        ];
        campos.forEach(([rotulo, valorCampo, classe]) => {
            const campo = janela.document.createElement('div'); campo.className = 'campo '+(classe || '');
            const dt = janela.document.createElement('dt'); dt.textContent = rotulo;
            const dd = janela.document.createElement('dd'); dd.textContent = texto(valorCampo) || 'Não informado';
            campo.append(dt,dd); dados.append(campo);
        });
        main.append(dados);
        if (Number(p.quantidade_vencedores)>1) {
            const divisao = janela.document.createElement('p'); divisao.className = 'divisao';
            divisao.textContent = 'Prêmio dividido entre '+Number(p.quantidade_vencedores)+' cartelas. O valor acima corresponde a esta cartela.';
            main.append(divisao);
        }
        const footer = janela.document.createElement('footer');
        footer.textContent = pago ? 'PAGO - Este prêmio já foi quitado. Confira o registro no sistema.' : 'Apresente este documento à administração. Confira o registro no sistema antes de pagar.';
        if(pago) footer.className = 'status pago';
        main.append(footer);
        const contato = janela.document.createElement('p'); contato.className = 'contato'; contato.textContent = 'WhatsApp: (69) 99969-5779'; main.append(contato);
        const button = janela.document.createElement('button'); button.textContent = 'Imprimir comprovante'; button.onclick = () => janela.print(); main.append(button);
        janela.document.body.append(main);
        janela.focus(); janela.print();
        return true;
    }
    root.BingoComprovante = {linhas, pdf, baixar, imprimir};
})(typeof window !== 'undefined' ? window : globalThis);
