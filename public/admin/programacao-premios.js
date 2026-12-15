(() => {
    const form = document.getElementById('form-programacao-premios');
    if (!form) return;
    const lista = document.getElementById('lista-combinacoes');
    const modo = document.getElementById('modo-premios');
    const fixo = document.getElementById('combinacao-fixa');
    const status = document.getElementById('programacao-status');
    const salvar = document.getElementById('salvar-programacao');
    const adicionar = document.getElementById('adicionar-combinacao');
    let perfis = [], versao = null;
    const avisar = (texto, erro = false) => { status.textContent = texto; status.style.color = erro ? '#ff8a96' : ''; };
    function opcoesFixo() {
        const anterior = fixo.value; fixo.replaceChildren(new Option('Usar valores do Sorteio padrão', ''));
        perfis.filter(p=>p.ativo).forEach(p=>fixo.add(new Option(p.nome || 'Sem nome', p.id)));
        fixo.value = perfis.some(p=>p.id===anterior&&p.ativo) ? anterior : '';
        fixo.disabled = modo.value !== 'fixo';
    }
    function renderizar() {
        lista.replaceChildren();
        perfis.forEach(p => {
            const card = document.createElement('fieldset'); card.className = 'combinacao-card';
            const titulo = document.createElement('legend'); titulo.textContent = 'Combinação'; card.append(titulo);
            const grid = document.createElement('div'); grid.className = 'combinacao-grid';
            for (const [chave, rotulo] of [['nome','Nome'],['linha','Linha (R$)'],['cheia','Cartela cheia (R$)'],['preco','Preço da cartela (R$)']]) {
                const label = document.createElement('label'); label.textContent = rotulo;
                const input = document.createElement('input'); input.type = chave==='nome'?'text':'number'; input.value = p[chave]; input.required = true;
                input.setAttribute('aria-label',rotulo); if(chave==='nome')input.maxLength=80; else { input.step='0.01'; input.min=chave==='preco'?'0.01':'0'; }
                input.addEventListener('input',()=>{p[chave]=input.value;if(chave==='nome')opcoesFixo();});
                label.append(input); grid.append(label);
            }
            const acoes = document.createElement('div'); acoes.className='combinacao-acoes';
            const label = document.createElement('label'); const ativo = document.createElement('input'); ativo.type='checkbox'; ativo.checked=p.ativo;
            ativo.addEventListener('change',()=>{p.ativo=ativo.checked;opcoesFixo();}); label.append(ativo,document.createTextNode(' Ativa'));
            const excluir = document.createElement('button'); excluir.type='button'; excluir.textContent='Excluir';
            excluir.addEventListener('click',()=>{if(confirm('Excluir esta combinação da programação futura? Os sorteios já anunciados serão preservados.')){perfis=perfis.filter(x=>x.id!==p.id);renderizar();}});
            acoes.append(label,excluir); card.append(grid,acoes); lista.append(card);
        });
        if(!perfis.length){const p=document.createElement('p');p.textContent='Nenhuma combinação cadastrada. O modo fixo usa os valores do Sorteio padrão.';lista.append(p);}
        opcoesFixo();
    }
    modo.addEventListener('change',opcoesFixo);
    adicionar.addEventListener('click',()=>{
        if(perfis.length>=200)return avisar('Limite de 200 combinações.',true);
        perfis.push({id:crypto.randomUUID(),nome:'',linha:'',cheia:'',preco:'',ativo:true});renderizar();
        lista.lastElementChild.querySelector('input').focus();
    });
    document.getElementById('recarregar-programacao').addEventListener('click',()=>{if(confirm('Recarregar e descartar alterações ainda não salvas?'))carregar();});
    async function carregar() {
        salvar.disabled=true;adicionar.disabled=true;
        try {
            const r=await fetch('/admin/api/programacao-premios',{cache:'no-store'});const data=await r.json();if(!r.ok)throw Error(data.message||'Falha ao consultar combinações.');
            perfis=data.programa.perfis;versao=data.versao;modo.value=data.programa.modo;renderizar();fixo.value=data.programa.fixo;opcoesFixo();
            avisar('Alterações passam a valer em rodadas que ainda não abriram vendas.');salvar.disabled=false;adicionar.disabled=false;
        } catch(e){avisar(e.message,true);}
    }
    form.addEventListener('submit',async e=>{
        e.preventDefault();if(salvar.disabled||!versao)return;salvar.disabled=true;
        try {
            const r=await fetch('/admin/api/programacao-premios',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({versao,programa:{modo:modo.value,fixo:fixo.value,perfis}})});
            const data=await r.json();if(!r.ok)throw Error(data.message||'Falha ao salvar.');versao=data.versao;
            avisar('Programação salva. As rodadas já anunciadas continuam com os mesmos valores.');
        } catch(e){avisar(e.message,true);}finally{salvar.disabled=false;}
    });
    carregar();
})();
