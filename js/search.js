/* AME Ledger — busca rápida (Ctrl+K).
   Procura clientes (abre a ficha), tickets do EBs on HOLD (abre a tabela já filtrada),
   account owners (abre os cartões dessa pessoa) e abas, nos dois trackers. */
(function () {
  'use strict';
  const A = window.App, E = window.Engine;
  const { S, esc, $ } = A;
  const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  let idx = null, idxSig = '', sel = 0, hits = [];

  function build() {
    const sig = A.trackers().map(t => { const d = S.live[t.id] || S.data[t.id]; return t.id + ':' + (d && d.meta ? d.meta.uploadedAt : '') + ':' + (S.listV || 0); }).join('|') + '|' + t0();
    if (idx && sig === idxSig) return idx;
    const out = [];
    A.trackers().forEach(t => {
      t.views.filter(v => v.published).forEach(v => out.push({ kind: 'tab', label: v.name, sub: t.name, k: fold(v.name + ' ' + t.name), t: t.id, v: v.id }));
      const d = S.live[t.id] || S.data[t.id];
      if (!d || !(d.sources || []).length) return;
      const ent = window.Cmp && window.Cmp.entity(t);
      if (ent) {
        const v = t.views.find(x => x.type === 'charts' || x.type === 'compare') || t.views[0];
        const rows = A.rowsOf(t, v.source, d), cust = new Map(), owners = new Map();
        rows.forEach(r => {
          const k = r[ent.customer]; if (k === null || k === undefined || k === '') return;
          const val = typeof r[ent.amount] === 'number' ? r[ent.amount] : 0;
          const c = cust.get(String(k)) || { key: String(k), name: r[ent.customerName] || String(k), v: 0 };
          c.v += val; cust.set(String(k), c);
          const o = r[ent.owner] ? String(r[ent.owner]).trim() : ''; if (o) owners.set(o, (owners.get(o) || 0) + val);
        });
        cust.forEach(c => out.push({ kind: 'cust', label: c.name, sub: 'Customer ' + c.key + ', ' + A.fv(c.v, ent.fmt, 'number'), k: fold(c.name + ' ' + c.key), t: t.id, key: c.key }));
        const ov = t.views.find(x => x.type === 'owners');
        if (ov) owners.forEach((val, o) => out.push({ kind: 'owner', label: o, sub: 'Account owner, ' + A.fv(val, ent.fmt, 'number'), k: fold(o), t: t.id, v: ov.id, owner: o }));
      }
      const tv = t.views.find(x => x.changes && x.changes.key) || t.views.find(x => x.type === 'pivot' && (x.pivot.rows || []).includes('Reference'));
      if (tv) {
        const key = (tv.changes && tv.changes.key) || 'Reference', rows = A.rowsOf(t, tv.source, d), seen = new Set();
        rows.forEach(r => {
          const ref = r[key]; if (!ref || seen.has(ref)) return; seen.add(ref);
          const nm = r['IC01 Name'] || r['Customer Name'] || '';
          out.push({ kind: 'ticket', label: String(ref), sub: (nm ? nm + ', ' : '') + t.name, k: fold(ref + ' ' + E.refKey(ref) + ' ' + nm + ' ' + (r.IC01 || '')), t: t.id, v: tv.id, ref: String(ref) });
        });
      }
    });
    idx = out; idxSig = sig;
    return out;
  }
  function t0() { return (S.cfg && S.cfg.trackers || []).map(t => t.views.length).join(','); }

  const KIND = { cust: 'Customer', ticket: 'Ticket', owner: 'Owner', tab: 'Tab' };
  function search(q) {
    const all = build(), f = fold(q).trim();
    if (!f) return all.filter(x => x.kind === 'tab').slice(0, 12);
    const words = f.split(/\s+/);
    const scored = [];
    for (const it of all) {
      if (!words.every(w => it.k.includes(w))) continue;
      const lab = fold(it.label);
      const s = (lab.startsWith(f) ? 0 : lab.includes(f) ? 1 : 2) + ({ cust: 0, ticket: 0.1, owner: 0.2, tab: 0.3 }[it.kind] || 0);
      scored.push([s, it]);
      if (scored.length > 400) break;
    }
    return scored.sort((a, b) => a[0] - b[0] || a[1].label.localeCompare(b[1].label)).slice(0, 14).map(x => x[1]);
  }
  function paint() {
    const list = $('#qs-list'); if (!list) return;
    list.innerHTML = hits.length ? hits.map((h, i) => `<li role="option" id="qs-o${i}" aria-selected="${i === sel}" class="${i === sel ? 'on' : ''}" data-i="${i}"><span class="qs-k k-${h.kind}">${KIND[h.kind]}</span><span class="qs-l">${esc(h.label)}</span><span class="qs-s">${esc(h.sub || '')}</span></li>`).join('')
      : `<li class="qs-none">Nothing found. Try a customer name, an IC01, a ticket like EB 123456, an account owner or a tab.</li>`;
    const inp = $('#qs-in'); if (inp) inp.setAttribute('aria-activedescendant', hits.length ? 'qs-o' + sel : '');
    const on = list.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  }
  function open() {
    if ($('#qs')) return;
    const el = document.createElement('div');
    el.id = 'qs'; el.className = 'qs';
    el.innerHTML = `<div class="qs-scrim" data-qs="close"></div><div class="qs-box" role="dialog" aria-label="Search">
      <input id="qs-in" type="search" placeholder="Search customers, tickets, account owners and tabs" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="qs-list">
      <ul id="qs-list" role="listbox"></ul>
      <p class="qs-ft"><kbd>↑</kbd><kbd>↓</kbd> to move, <kbd>Enter</kbd> to open, <kbd>Esc</kbd> to close</p></div>`;
    document.body.appendChild(el);
    const inp = $('#qs-in');
    sel = 0; hits = search(''); paint();
    inp.focus();
    inp.addEventListener('input', () => { sel = 0; hits = search(inp.value); paint(); });
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(hits.length - 1, sel + 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (hits[sel]) go(hits[sel]); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    el.addEventListener('click', e => {
      if (e.target.dataset.qs === 'close') return close();
      const li = e.target.closest('li[data-i]'); if (li) go(hits[+li.dataset.i]);
    });
  }
  function close() { const el = $('#qs'); if (el) el.remove(); }
  function go(h) {
    close();
    if (h.kind === 'cust') { if (window.Cmp) window.Cmp.card(h.t, h.key); return; }
    if (S.mode === 'dev') A.setMode('view');
    if (window.Hist) window.Hist.restoreAll();
    S.tid = h.t; if (S.page) S.page[h.t] = 'latest';
    if (h.v) S.vid[h.t] = h.v;
    if (h.kind === 'ticket') { S.ui.q[h.v] = h.ref; }
    if (h.kind === 'owner') { S.ui.ow = S.ui.ow || {}; S.ui.ow[h.v] = h.owner; }
    A.render();
    window.scrollTo({ top: 0 });
    if (h.kind === 'ticket') setTimeout(() => { const td = [...document.querySelectorAll('.vb-table td')].find(x => x.textContent.trim().startsWith(h.ref)); if (td) { const tr = td.closest('tr'); tr.classList.add('qs-hit'); tr.scrollIntoView({ block: 'center' }); setTimeout(() => tr.classList.remove('qs-hit'), 2400); } }, 120);
  }
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      if (!S.cfg || $('.modal')) return;
      e.preventDefault(); $('#qs') ? close() : open();
    }
  });
  window.QuickSearch = { open, close };
})();
