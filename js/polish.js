/* Acabamentos: dicas (tooltips) no visual do site e aviso de versão nova. */
(function () {
  'use strict';

  // ================= dicas =================
  // Troca a caixinha padrão do navegador (atributo title) por uma no estilo da ferramenta.
  const tip = document.createElement('div');
  tip.className = 'tip'; tip.setAttribute('role', 'tooltip'); tip.id = 'tip'; tip.hidden = true;
  let cur = null, timer = null;

  function adopt(el) {
    const t = el.getAttribute('title');
    if (t) {
      el.dataset.tip = t;
      el.removeAttribute('title');
      // botões só com ícone dependiam do title como nome acessível
      if (!el.getAttribute('aria-label') && !el.textContent.trim()) el.setAttribute('aria-label', t);
    }
    return el.dataset.tip || '';
  }
  function place(el) {
    const r = el.getBoundingClientRect();
    tip.style.left = '0px'; tip.style.top = '0px';
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight, vw = document.documentElement.clientWidth, vh = window.innerHeight;
    let x = r.left + r.width / 2 - w / 2;
    x = Math.max(8, Math.min(x, vw - w - 8));
    let y = r.bottom + 8, below = true;
    if (y + h > vh - 8) { y = r.top - h - 8; below = false; }
    tip.style.left = Math.round(x) + 'px';
    tip.style.top = Math.round(Math.max(8, y)) + 'px';
    tip.classList.toggle('up', !below);
  }
  function show(el) {
    const text = adopt(el);
    if (!text) return;
    cur = el;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (cur !== el || !el.isConnected) return;
      tip.textContent = text;
      place(el);
      el.setAttribute('aria-describedby', 'tip');
      requestAnimationFrame(() => tip.classList.add('on'));
    }, tip.classList.contains('on') ? 60 : 280);
  }
  function hide() {
    clearTimeout(timer);
    if (cur) cur.removeAttribute('aria-describedby');
    cur = null;
    tip.classList.remove('on'); tip.hidden = true;
  }
  const target = e => (e.target && e.target.closest ? e.target.closest('[title],[data-tip]') : null);
  document.addEventListener('mouseover', e => {
    const el = target(e);
    if (el === cur) return;
    if (!el) return hide();
    show(el);
  });
  document.addEventListener('mouseout', e => { if (cur && !cur.contains(e.relatedTarget)) hide(); });
  document.addEventListener('focusin', e => { const el = target(e); if (el && el.matches(':focus-visible')) show(el); });
  document.addEventListener('focusout', hide);
  ['mousedown', 'scroll', 'wheel'].forEach(ev => document.addEventListener(ev, hide, true));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });

  // ================= versão nova =================
  // version.json é publicado junto com o site; se ficar diferente da versão carregada, oferece recarregar.
  const MINE = window.APP_VERSION || '';
  let shown = false;
  async function check() {
    if (!MINE || shown || location.protocol === 'file:') return;
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      if (j && j.v && j.v !== MINE) offer(j.v);
    } catch (e) { /* sem rede: tenta de novo depois */ }
  }
  function offer() {
    shown = true;
    const bar = document.createElement('div');
    bar.className = 'newver'; bar.setAttribute('role', 'status');
    bar.innerHTML = '<span class="nv-dot" aria-hidden="true"></span><span>A new version of AME Ledger is available.</span><button class="nv-go" type="button">Reload</button><button class="nv-x" type="button" aria-label="Dismiss" title="Not now">×</button>';
    document.body.appendChild(bar);
    requestAnimationFrame(() => bar.classList.add('on'));
    bar.querySelector('.nv-x').onclick = () => { bar.classList.remove('on'); setTimeout(() => bar.remove(), 250); };
    bar.querySelector('.nv-go').onclick = reload;
  }
  /** Busca de novo os arquivos do site, ignorando o cache, e recarrega (sem precisar de Ctrl+F5). */
  async function reload(e) {
    const btn = e && e.currentTarget; if (btn) { btn.disabled = true; btn.textContent = 'Reloading…'; }
    try { if (window.App && App.S && App.S.save === 'pending' && App.saveNow) await App.saveNow(); } catch (err) { /* segue */ }
    const urls = new Set([location.pathname]);
    document.querySelectorAll('script[src],link[rel=stylesheet][href]').forEach(n => {
      const u = new URL(n.src || n.href, location.href);
      if (u.origin === location.origin) urls.add(u.pathname);
    });
    await Promise.all([...urls].map(u => fetch(u, { cache: 'reload' }).catch(() => {})));
    location.reload();
  }
  window.Polish = { check, reload };

  document.addEventListener('DOMContentLoaded', () => {
    document.body.appendChild(tip);
    setTimeout(check, 4000);
    setInterval(check, 10 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  });
})();
