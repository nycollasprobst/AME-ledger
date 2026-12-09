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


  // ================= números contando =================
  // Todo valor que aparece na página (cartões, células de valor, totais, blocos dos gráficos e da comparação,
  // cartões por owner, ficha do cliente) conta do valor anterior até o novo: 2 s, ou 3,5 s acima de 10 milhões.
  // Só conta quando o número muda (primeira vez, filtro, outro report); ordenar ou buscar não refaz a contagem.
  const VAL_SEL = '.late b, .grid td.num, .grid tfoot td, .kpi-main strong, .kpi-s strong, .ch-t b, .cc-tiles b, .ow-bal, .ow-meta b, .ch-dleg b';
  const seen = new Map();
  const running = new Set();
  const fmts = new Map();
  let sep = null;
  const still = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function seps() {
    const loc = (window.App && App.locale && App.locale()) || 'en-US';
    if (sep && sep.loc === loc) return sep;
    const parts = new Intl.NumberFormat(loc).formatToParts(12345.6);
    const g = (parts.find(x => x.type === 'group') || { value: ',' }).value, d = (parts.find(x => x.type === 'decimal') || { value: '.' }).value;
    const q = c => c.replace(/[.*+?^${}()|[\]\\\s]/g, m => /\s/.test(m) ? '\\s' : '\\' + m);
    sep = { loc, g, d, re: new RegExp('^([^0-9]*?)(\\d{1,3}(?:' + q(g) + '\\d{3})+|\\d+)(?:' + q(d) + '(\\d+))?([^0-9]*)$') };
    fmts.clear();
    return sep;
  }
  const DATE = /\d{1,4}[\/.-]\d{1,2}[\/.-]\d{1,4}|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\d:\d\d/i;
  function parse(text, strict) {
    const str = text.trim();
    if (!str || str.length > 36 || DATE.test(str)) return null;
    const S = seps(), m = S.re.exec(str);
    if (!m) return null;
    const [, pre, int, frac, post] = m;
    const grouped = int.indexOf(S.g) >= 0;
    // células comuns: só valores com cara de valor (moeda, %, casas decimais ou separador de milhar), para não "contar" códigos
    if (strict && !grouped && !frac && !/[$€£%]|R\$/.test(pre + post)) return null;
    const abs = Number(int.split(S.g).join('') + (frac ? '.' + frac : ''));
    if (!isFinite(abs)) return null;
    const neg = /[-(\u2212]|\u25BC/.test(pre);
    return { pre, post, abs, dec: frac ? frac.length : 0, grouped, signed: neg ? -abs : abs };
  }
  function nf(dec, grouped) {
    const k = dec + ':' + grouped;
    if (!fmts.has(k)) fmts.set(k, new Intl.NumberFormat(seps().loc, { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: grouped }));
    return fmts.get(k);
  }
  function textNodeOf(el) {
    // o único pedaço de texto com dígitos dentro do elemento (pode estar dentro de um botão, como nas células clicáveis)
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let hit = null, n;
    while ((n = w.nextNode())) if (/\d/.test(n.nodeValue)) { if (hit) return null; hit = n; }
    return hit;
  }
  function keyOf(el) {
    const tid = (window.App && App.S && App.S.tid) || '';
    const vb = el.closest('[data-vid]');
    const pane = el.closest('#cc-pane');
    const scope = vb ? vb.dataset.vid : pane ? 'cc:' + ((pane.querySelector('.cc-kicker') || {}).textContent || '') : '';
    if (el.tagName === 'TD') {
      const tr = el.parentElement;
      let rk = '';
      for (let i = 0; i < Math.min(3, tr.cells.length); i++) { const c = tr.cells[i]; if (c !== el && !c.classList.contains('num')) rk += c.textContent.trim().slice(0, 40) + '|'; }
      return [tid, scope, tr.parentElement.tagName, rk, el.cellIndex].join('/');
    }
    const host = el.parentElement;
    const lab = host && host.firstElementChild && host.firstElementChild !== el ? host.firstElementChild.textContent.trim().slice(0, 40) : '';
    const card = (el.closest('[data-k]') || {}).dataset ? (el.closest('[data-k]').dataset.k || '') : '';
    return [tid, scope, card, el.className, lab, host ? [...host.children].indexOf(el) : 0].join('/');
  }
  const armed = new WeakSet();
  function arm(el, vh) {
    if (armed.has(el)) return; // o mesmo elemento pode chegar duas vezes (pai e filho adicionados juntos)
    armed.add(el);
    if (el.closest('.sk-wrap, [data-preview], .modal, td.note')) return;
    const node = textNodeOf(el);
    if (!node) return;
    const body = el.tagName === 'TD' && !el.closest('tfoot');
    const p = parse(node.nodeValue, body);
    if (!p) return;
    const key = keyOf(el);
    const prev = seen.get(key);
    seen.set(key, p.signed);
    if (prev === p.signed || p.abs === 0 || still()) return;
    const r = el.getBoundingClientRect();
    if (r.bottom < -40 || r.top > vh + 40 || (!r.width && !r.height)) return;
    const from = prev !== undefined && Math.sign(prev) === Math.sign(p.signed) ? Math.abs(prev) : 0;
    running.add({ node, el, p, from, t0: performance.now(), dur: p.abs > 10e6 ? 3500 : 2000, final: node.nodeValue });
    node.nodeValue = p.pre + nf(p.dec, p.grouped).format(from) + p.post;
    if (!raf) raf = requestAnimationFrame(tick);
  }
  let raf = 0;
  function tick(now) {
    raf = 0;
    for (const a of running) {
      if (!a.el.isConnected || !a.el.contains(a.node)) { running.delete(a); continue; }
      const k = Math.min(1, (now - a.t0) / a.dur), e = 1 - Math.pow(1 - k, 4);
      if (k >= 1) { a.node.nodeValue = a.final; running.delete(a); continue; }
      let x = a.from + (a.p.abs - a.from) * e;
      if (!a.p.dec) x = Math.round(x);
      a.node.nodeValue = a.p.pre + nf(a.p.dec, a.p.grouped).format(x) + a.p.post;
    }
    if (running.size) raf = requestAnimationFrame(tick);
  }
  let pend = new Set(), flushT = 0;
  function flush() {
    flushT = 0;
    const vh = window.innerHeight, list = pend; pend = new Set();
    list.forEach(root => {
      if (!root.isConnected) return;
      if (root.matches && root.matches('.tbl-wrap')) hx(root);
      root.querySelectorAll && root.querySelectorAll('.tbl-wrap').forEach(hx);
      if (root.matches && root.matches(VAL_SEL)) arm(root, vh);
      root.querySelectorAll && root.querySelectorAll(VAL_SEL).forEach(el => arm(el, vh));
    });
  }
  const mo = new MutationObserver(muts => {
    for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1 && !n.classList.contains('tip')) pend.add(n);
    if (pend.size && !flushT) flushT = requestAnimationFrame(flush);
  });


  // ================= rolagem lateral das tabelas =================
  // A tabela cresce até o fim (quem rola é a página) e a barra de rolagem lateral fica em cima, logo acima dos títulos.
  // O cabeçalho, a barra e a linha de total ficam presos na tela enquanto a tabela estiver visível.
  const HX_SKIP = '.modal, #cc-pane, .dev-ed, .list-wrap';
  const sxMem = new Map();
  function appTop() {
    const t = document.querySelector('.top');
    if (!t) return 0;
    const cs = getComputedStyle(t);
    return cs.display !== 'none' && cs.position === 'sticky' ? t.offsetHeight : 0;
  }
  function inScroller(el) {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if (o === 'auto' || o === 'scroll') return true; }
    return false;
  }
  function hx(wrap) {
    if (wrap._hx || wrap.closest(HX_SKIP)) return;
    const tbl = wrap.querySelector(':scope > table.grid');
    if (!tbl || tbl.classList.contains('mini')) return;
    wrap._hx = true;
    wrap.classList.add('hx');
    const bar = document.createElement('div');
    bar.className = 'hx-bar'; bar.setAttribute('aria-hidden', 'true'); bar.innerHTML = '<div></div>';
    wrap.parentNode.insertBefore(bar, wrap);
    const vb = wrap.closest('[data-vid]'), key = vb ? vb.dataset.vid : '';
    let sx = key && sxMem.has(key) ? sxMem.get(key) : 0, raf = 0;
    const apply = () => { raf = 0; wrap.style.setProperty('--sx', sx + 'px'); wrap.classList.toggle('scx', sx > 2); };
    const size = () => {
      if (!wrap.isConnected) return;
      const over = tbl.offsetWidth - wrap.clientWidth;
      bar.firstChild.style.width = tbl.offsetWidth + 'px';
      bar.hidden = over <= 1;
      sx = over <= 1 ? 0 : Math.min(sx, over);
      if (!bar.hidden && Math.abs(bar.scrollLeft - sx) > 1) bar.scrollLeft = sx;
      apply();
      const top = inScroller(wrap) ? 0 : appTop();
      bar.style.top = top + 'px';
      wrap.style.setProperty('--hx-top', (top + (bar.hidden ? 0 : bar.offsetHeight)) + 'px');
    };
    bar.addEventListener('scroll', () => { sx = bar.scrollLeft; if (key) sxMem.set(key, sx); if (!raf) raf = requestAnimationFrame(apply); }, { passive: true });
    // rodinha do mouse na horizontal (ou Shift + rodinha) também move a tabela para os lados
    wrap.addEventListener('wheel', e => {
      if (bar.hidden) return;
      const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (!dx) return;
      e.preventDefault(); bar.scrollLeft += dx;
    }, { passive: false });
    if (window.ResizeObserver) { const ro = new ResizeObserver(size); ro.observe(wrap); ro.observe(tbl); }
    wrap.addEventListener('hx-size', size);
    size();
  }
  window.addEventListener('resize', () => document.querySelectorAll('.tbl-wrap.hx').forEach(w => w.dispatchEvent(new Event('hx-size'))));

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
  window.Polish = { check, reload, parse, hx };

  document.addEventListener('DOMContentLoaded', () => {
    document.body.appendChild(tip);
    mo.observe(document.body, { childList: true, subtree: true });
    setTimeout(check, 4000);
    setInterval(check, 10 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  });
})();
