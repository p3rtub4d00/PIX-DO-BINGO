(() => {
  const sidebar = document.getElementById('admin-sidebar');
  const toggle = document.getElementById('admin-menu-toggle');
  const close = document.getElementById('admin-menu-close');
  const backdrop = document.getElementById('admin-backdrop');
  const main = document.getElementById('admin-main');
  if (!sidebar || !toggle || !close || !backdrop) return;
  const mobile = window.matchMedia('(max-width: 900px)');
  let opened = false;
  document.body.classList.add('admin-nav-ready');

  function setOpen(value, restoreFocus = true) {
    opened = mobile.matches && value;
    document.body.classList.toggle('admin-menu-open', opened);
    backdrop.hidden = !opened;
    toggle.setAttribute('aria-expanded', String(opened));
    toggle.setAttribute('aria-label', opened ? 'Fechar menu' : 'Abrir menu');
    sidebar.inert = mobile.matches && !opened;
    sidebar.setAttribute('aria-hidden', String(mobile.matches && !opened));
    if (main) main.inert = opened;
    if (opened) (sidebar.querySelector('a[aria-current="page"]') || close).focus();
    else if (restoreFocus && mobile.matches) toggle.focus();
  }

  toggle.addEventListener('click', () => setOpen(!opened));
  close.addEventListener('click', () => setOpen(false));
  backdrop.addEventListener('click', () => setOpen(false));
  sidebar.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => { if (mobile.matches) setOpen(false, false); });
  });
  document.addEventListener('keydown', event => {
    if (!opened) return;
    if (event.key === 'Escape') { event.preventDefault(); setOpen(false); }
    if (event.key === 'Tab') {
      const items = [...sidebar.querySelectorAll('a[href], button:not([disabled])')]
        .filter(el => el.getClientRects().length);
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    }
  });
  const resize = () => setOpen(false, false);
  if (mobile.addEventListener) mobile.addEventListener('change', resize);
  else mobile.addListener(resize);
  setOpen(false, false);

  // Campos obrigatórios em grupos recolhidos continuam acessíveis na validação.
  document.querySelectorAll('form').forEach(form => form.addEventListener('invalid', event => {
    let parent = event.target.parentElement;
    while (parent) {
      if (parent.tagName === 'DETAILS') parent.open = true;
      parent = parent.parentElement;
    }
  }, true));
})();
