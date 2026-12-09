/* AME Ledger — aba "By account owner".
   Um cartão por account owner (saldo, acima de 90 dias e a mistura de aging).
   Ao clicar num cartão, aparece a tabela base (All AME accounts) filtrada por aquela pessoa. */
(function () {
  'use strict';
  const A = window.App, E = window.Engine;
  const { S, esc, $ } = A;
  S.virt = S.virt || {}; S.ui.ow = S.ui.ow || {};
  const NONE = '__none__';
  const notDue = a => /not yet|current|a vencer/i.test(a || '');
  const list = s => (Array.isArray(s) ? s : String(s || '').split(',')).map(x => String(x).trim()).filter(Boolean);

  function cfg(t, v) {
    const o = Object.assign({ base: '', col: 'c:owner' }, v.owners || {});
    const base = t.views.find(x => x.id === o.base && x.type === 'pivot') || t.views.find(x => x.type === 'pivot' && !(x.pivot.topN > 0)) || t.views.find(x => x.type === 'pivot');
    const ch = (window.Cmp && window.Cmp.entity && window.Cmp.entity(t)) || { amount: 'Dollar Value', aging: 'Aging', agingOrder: window.AR_AGING_ORDER || '', overdue: (window.AR_OVERDUE || []).join(', '), fmt: 'usda' };
    return { col: o.col, base, ch };
  }
  function ageFill(order, a) {
    if (notDue(a)) return 'var(--ag-ok)';
    const due = order.filter(x => !notDue(x)), i = due.indexOf(a);
    return `var(--ag${due.length <= 1 ? 6 : 1 + Math.round(Math.max(0, i) * 5 / (due.length - 1))})`;
  }
  /** A tabela base, filtrada pela pessoa escolhida (fica registrada para exportar, filtrar e abrir detalhes). */
  function virtual(t, v, C, who) {
    const b = JSON.parse(JSON.stringify(C.base));
    b.id = v.id + '--' + (who === NONE ? 'none' : who.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
    b.name = C.base.name + ' - ' + (who === NONE ? 'No account owner' : who);
    b.description = '';
    b.published = true;
    b.filters = (b.filters || []).concat([who === NONE ? { col: C.col, op: 'empty', v: '' } : { col: C.col, op: 'in', v: [who] }]);
    b.filterMode = 'all';
    b.viewerFilters = (b.viewerFilters || []).filter(c => c !== C.col);
    S.virt[b.id] = b;
    return b;
  }

  function fill(t, v) {
    const root = $(`.vb[data-vid="${CSS.escape(v.id)}"] .ow-root`);
    if (!root) return;
    const C = cfg(t, v);
    if (!C.base) { root.innerHTML = `<p class="ch-empty">This tab needs a summary table to show. Pick one in Developer mode.</p>`; return; }
    const who = S.ui.ow[v.id];
    if (who) {
      const vv = virtual(t, v, C, who);
      root.innerHTML = `<div class="ow-bar"><button class="btn ghost" data-act="ow-back">← All account owners</button><h3>${esc(who === NONE ? 'No account owner' : who)}</h3></div>` + A.viewShell(t, vv, !!root.closest('[data-preview="1"]'));
      A.fillView(t, vv);
      return;
    }
    // cartões
    const meta = A.metaMap(t, C.base.source), typeOf = k => (meta.get(k) || {}).type || 'text';
    const rows = E.applyFilters(A.rowsOf(t, C.base.source), C.base.filters, C.base.filterMode, typeOf, A.refDate(S.data[t.id]));
    const c = C.ch, order = list(c.agingOrder), ov = new Set(list(c.overdue));
    rows.forEach(r => { const a = r[c.aging] == null ? '' : String(r[c.aging]); if (!order.includes(a)) order.push(a); });
    const by = new Map();
    let total = 0;
    rows.forEach(r => {
      const raw = r[C.col], k = raw === null || raw === undefined || String(raw).trim() === '' ? NONE : String(raw).trim();
      const val = typeof r[c.amount] === 'number' ? r[c.amount] : E.toNumber(r[c.amount]) || 0;
      const a = r[c.aging] == null ? '' : String(r[c.aging]);
      let o = by.get(k); if (!o) by.set(k, o = { k, v: 0, over: 0, ages: {}, acc: new Set() });
      o.v += val; total += val; if (ov.has(a)) o.over += val;
      o.ages[a] = (o.ages[a] || 0) + val;
      o.acc.add(String(r[c.customer] || r['Customer Number'] || ''));
    });
    const owners = [...by.values()].sort((p, q) => (p.k === NONE) - (q.k === NONE) || q.v - p.v);
    const fmt = c.fmt || 'usda';
    const pct = x => new Intl.NumberFormat(A.locale(), { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(isFinite(x) ? x : 0);
    if (!owners.length) { root.innerHTML = `<p class="ch-empty">No data yet.</p>`; return; }
    root.innerHTML = `<div class="ow-grid">${owners.map(o => {
      const pos = order.map(a => [a, Math.max(0, o.ages[a] || 0)]).filter(x => x[1] > 0), sum = pos.reduce((s, x) => s + x[1], 0);
      const name = o.k === NONE ? 'No account owner' : o.k;
      return `<button class="ow-card${o.k === NONE ? ' none' : ''}" data-act="ow-pick" data-k="${esc(o.k)}" aria-label="Open the accounts of ${esc(name)}">
        <span class="ow-name">${esc(name)}</span>
        <span class="ow-bal">${esc(A.fv(o.v, fmt, 'number'))}</span>
        <span class="ow-mix" aria-hidden="true">${pos.map(([a, x]) => `<i style="flex:${(x / sum).toFixed(4)};background:${ageFill(order, a)}" title="${esc(a)}"></i>`).join('')}</span>
        <span class="ow-meta"><span>Over 90 days <b>${esc(A.fv(o.over, fmt, 'number'))}</b></span><span>${esc(pct(total ? o.v / total : 0))} of the total</span></span>
        <span class="ow-go">${o.acc.size} account${o.acc.size === 1 ? '' : 's'}</span>
      </button>`;
    }).join('')}</div>
    <div class="ch-leg ow-leg">${order.map(a => `<span><i style="background:${ageFill(order, a)}"></i>${esc(a || E.EMPTY_LABEL)}</span>`).join('')}</div>`;
  }

  function click(act, el) {
    if (act !== 'ow-pick' && act !== 'ow-back') return false;
    const t = A.T(), vb = el.closest('.ow-vb'), v = t && vb ? t.views.find(x => x.id === vb.dataset.vid) : null;
    if (!v) return true;
    if (act === 'ow-pick') S.ui.ow[v.id] = el.dataset.k; else delete S.ui.ow[v.id];
    fill(t, v);
    vb.scrollIntoView({ block: 'nearest' });
    return true;
  }
  window.Owners = { fill, click };
})();
