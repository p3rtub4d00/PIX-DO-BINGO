(() => {
    const iniciar = () => {
        const header = document.querySelector('.site-header');
        const nav = document.getElementById('home-menu');
        const button = document.getElementById('home-menu-toggle');
        if (!header || !nav || !button) return;
        const mobile = matchMedia('(max-width: 900px)');
        let aberto = false;
        const definir = (valor, foco = false) => {
            aberto = mobile.matches && valor;
            document.body.classList.toggle('home-menu-open', aberto);
            button.setAttribute('aria-expanded', String(aberto));
            button.setAttribute('aria-label', aberto ? 'Fechar menu' : 'Abrir menu');
            nav.inert = mobile.matches && !aberto;
            nav.setAttribute('aria-hidden', String(mobile.matches && !aberto));
            if (foco) button.focus();
        };
        document.body.classList.add('home-menu-ready');
        button.addEventListener('click', () => definir(!aberto));
        nav.querySelectorAll('a').forEach(link => link.addEventListener('click', () => definir(false)));
        document.addEventListener('click', event => { if (aberto && !header.contains(event.target)) definir(false); });
        document.addEventListener('keydown', event => {
            if (aberto && event.key === 'Escape') { event.preventDefault(); definir(false, true); }
        });
        header.addEventListener('focusout', event => {
            if (aberto && event.relatedTarget && !header.contains(event.relatedTarget)) definir(false);
        });
        const ajustar = () => definir(false);
        if (mobile.addEventListener) mobile.addEventListener('change', ajustar);
        else mobile.addListener(ajustar);
        definir(false);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
    else iniciar();
})();
