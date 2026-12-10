/* AME Ledger — comparações com reports anteriores e ficha do cliente.
   - Aba "Compare" (tipo de tabela 'compare'): o report atual contra outro (por padrão, o primeiro do mês anterior).
   - TOP 20: coluna de variação e mudança de posição contra um report anterior (pivot.delta).
   - EBs on HOLD: tickets novos (selo "New") e tickets que saíram, contra o report anterior (view.changes).
   - Ficha do cliente: painel lateral com aging, evolução, itens em aberto e tickets do EBs on HOLD do mesmo IC01. */
(function () {
  'use strict';
  const A = window.App, E = window.Engine, API = window.API;
  const { S, esc, $ } = A;
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  S.snapP = S.snapP || {}; S.snapD = S.snapD || {};
  S.ui.dbase = S.ui.dbase || {}; S.ui.cp = S.ui.cp || {}; S.ui.onlyNew = S.ui.onlyNew || {};

  // ================= reports do histórico =================
  const liveData = t => S.live[t.id] || S.data[t.id];
  const curData = t => S.data[t.id];
  const atOf = d => d && d.meta && d.meta.uploadedAt ? new Date(d.meta.uploadedAt) : null;
  const entriesNow = t => (S.hist[t.id] && S.hist[t.id].entries) || null;
  const dateOf = e => new Date(e.uploadedAt);
  const sameDay = (a, b) => a && b && a.toDateString() === b.toDateString();
  const dShort = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const dLong = d => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const mKey = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const mLabel = k => { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); };
  let listAsked = {};
  function ensureList(t, cb) {
    if (entriesNow(t)) return true;
    if (!listAsked[t.id] && window.Hist && window.Hist.list) { listAsked[t.id] = true; window.Hist.list(t).then(() => { listAsked[t.id] = false; cb && cb(); }); }
    return false;
  }
  /** Entradas anteriores a uma data (o próprio report atual fica de fora). */
  function before(t, at) { return (entriesNow(t) || []).filter(e => dateOf(e) < at && !(sameDay(dateOf(e), at) && Math.abs(dateOf(e) - at) < 60000)); }
  function prevEntry(t, at) { const es = before(t, at); return es.length ? es[es.length - 1] : null; }
  function firstOfMonthBefore(t, at) {
    const es = before(t, at); if (!es.length) return null;
    const pm = new Date(at.getFullYear(), at.getMonth() - 1, 1), k = mKey(pm);
    const inPm = es.filter(e => mKey(dateOf(e)) === k);
    if (inPm.length) return inPm[0];
    const older = es.filter(e => mKey(dateOf(e)) < mKey(at));
    if (older.length) { const lastM = mKey(dateOf(older[older.length - 1])); return older.find(e => mKey(dateOf(e)) === lastM); }
    return es[0];
  }
  /** Carrega um report do histórico (descompactado), uma vez por sessão. */
  function load(t, id) {
    if (S.snapD[id]) return Promise.resolve(S.snapD[id]);
    if (!S.snapP[id]) {
      S.snapP[id] = (async () => {
        const got = await API.archiveGet(id);
        const data = await window.Hist.unpack(got.data);
        const notes = got.notes ? await window.Hist.unpack(got.notes) : {};
        return (S.snapD[id] = { sources: data.sources || [], meta: data.meta || {}, notes: notes || {}, _id: id, _v: 1 });
      })().catch(e => { delete S.snapP[id]; throw e; });
    }
    return S.snapP[id];
  }
  function refill(t, v) { const vb = $(`.vb[data-vid="${CSS.escape(v.id)}"]`); if (vb && A.T() && A.T().id === t.id) A.fillView(t, v); }

  /** Linhas de um report antigo com os mesmos filtros da tabela (e os do leitor). */
  function rowsFor(t, v, d, viewer) {
    const meta = A.metaMap(t, v.source), typeOf = k => (meta.get(k) || {}).type || 'text', ref = A.refDate(d);
    let rows = E.applyFilters(A.rowsOf(t, v.source, d), v.filters, v.filterMode, typeOf, ref);
    if (viewer !== false) {
      const qf = S.ui.qf[v.id] || {};
      for (const col in qf) if (qf[col] && qf[col].length) rows = E.applyFilters(rows, [{ col, op: 'in', v: qf[col] }], 'all', typeOf, ref);
    }
    return rows;
  }

  // ================= base de comparação (TOP 20 e EBs) =================
  function baseMode(t) { return S.ui.dbase[t.id] || 'prev'; }
  /** { entry, data } da base atual, ou { loading } / { none }. */
  function baseState(t, v) {
    if (!ensureList(t, () => refill(t, v))) return { loading: true };
    const at = atOf(curData(t)); if (!at) return { none: true };
    const e = baseMode(t) === 'month' ? firstOfMonthBefore(t, at) : prevEntry(t, at);
    if (!e) return { none: true };
    if (S.snapD[e.id]) return { entry: e, data: S.snapD[e.id] };
    load(t, e.id).then(() => refill(t, v)).catch(err => A.toast('Could not load the earlier report: ' + err.message, true));
    return { entry: e, loading: true };
  }
  function baseChoices(t) {
    const at = atOf(curData(t)); if (!at || !entriesNow(t)) return [];
    const p = prevEntry(t, at), m = firstOfMonthBefore(t, at), out = [];
    if (p) out.push(['prev', 'Previous report (' + dShort(dateOf(p)) + ')']);
    if (m && (!p || m.id !== p.id)) out.push(['month', 'First report of last month (' + dShort(dateOf(m)) + ')']);
    return out;
  }

  // ----- TOP 20: variação e posição -----
  const memo = new Map();
  function deltaMap(t, v, base) {
    const k = v.id + '|' + base.entry.id + '|' + JSON.stringify([v.filters, v.pivot.rows, v.pivot.measures, v.pivot.sortBy, v.pivot.sortDir, S.ui.qf[v.id] || {}, S.listV || 0]);
    if (memo.has(k)) return memo.get(k);
    const rows = rowsFor(t, v, base.data);
    const meta = A.metaMap(t, v.source), typeOf = x => (meta.get(x) || {}).type || 'text';
    const res = E.pivot(rows, Object.assign({}, v.pivot, { topN: 0, colDim: '' }), { order: A.orderHints(t, v.source), type: typeOf });
    const map = new Map();
    res.tree.filter(n => !n.other).forEach((n, i) => map.set(String(n.vals ? n.vals[0] : n.label), { v: n.cells['0|*'], rank: i + 1 }));
    if (memo.size > 30) memo.clear();
    memo.set(k, map);
    return map;
  }

  // ----- EBs: tickets novos e que saíram -----
  function changeSets(t, v, base) {
    const key = v.changes.key;
    const k = v.id + '|c|' + base.entry.id + '|' + (curData(t)._v || 0) + JSON.stringify(v.filters);
    if (memo.has(k)) return memo.get(k);
    const cur = A.viewRows(t, v, false).rows, old = rowsFor(t, v, base.data, false);
    const ck = new Set(cur.map(r => E.refKey(r[key])).filter(Boolean));
    const okeys = new Map();
    old.forEach(r => { const x = E.refKey(r[key]); if (x && !okeys.has(x)) okeys.set(x, r); });
    const newSet = new Set([...ck].filter(x => !okeys.has(x)));
    const left = [...okeys.entries()].filter(([x]) => !ck.has(x)).map(([, r]) => r);
    const out = { newSet, left, oldRows: old };
    memo.set(k, out);
    return out;
  }
  function onlyNewFilter(t, v, rows) {
    if (!S.ui.onlyNew[v.id] || !v.changes) return rows;
    const b = baseState(t, v);
    if (!b.data) return rows;
    const cs = changeSets(t, v, b);
    return rows.filter(r => cs.newSet.has(E.refKey(r[v.changes.key])));
  }

  /** Faixa acima da tabela: "comparado com…", novos e que saíram. */
  function strip(t, v) {
    if (!(v.changes || (v.type === 'pivot' && v.pivot.delta))) return '';
    const ch = baseChoices(t);
    if (!entriesNow(t)) { ensureList(t, () => refill(t, v)); return `<div class="chg"><span class="chg-l">Loading the history…</span></div>`; }
    if (!ch.length) return `<div class="chg"><span class="chg-l">Changes appear here once the history has an earlier report.</span></div>`;
    const b = baseState(t, v);
    const sel = `<label class="chg-sel">Compared with <select data-act="dbase">${ch.map(([k, l]) => `<option value="${k}"${baseMode(t) === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
    if (b.loading) return `<div class="chg">${sel}<span class="chg-l">Loading that report…</span></div>`;
    if (!b.data || !v.changes) return `<div class="chg">${sel}</div>`;
    const cs = changeSets(t, v, b), nN = cs.newSet.size, nL = cs.left.length, on = !!S.ui.onlyNew[v.id];
    return `<div class="chg">${sel}
      <span class="chg-it"><span class="badge-new">New</span><b>${nN}</b> new ticket${nN === 1 ? '' : 's'}${nN ? ` <button class="link" data-act="only-new">${on ? 'Show all tickets' : 'Show only new'}</button>` : ''}</span>
      <span class="chg-it"><span class="badge-left">Left</span><b>${nL}</b> ticket${nL === 1 ? '' : 's'} no longer on hold${nL ? ` <button class="link" data-act="left-list">See which</button>` : ''}</span>
    </div>`;
  }
  function leftList(t, v) {
    const b = baseState(t, v); if (!b.data) return;
    const cs = changeSets(t, v, b);
    const meta = A.metaMap(t, v.source), typeOf = k => (meta.get(k) || {}).type || 'text';
    const p = v.pivot;
    let cols = [v.changes.key].concat((p.attrs || []).map(a => a.col), (p.measures || []).map(m => m.col)).filter((c, i, a) => c && meta.has(c) && a.indexOf(c) === i);
    const lab = c => { const a = (p.attrs || []).find(x => x.col === c && x.label); return a ? a.label : (p.labels || {})[c] || A.labelOf(meta, c); };
    A.modal(`
      <div class="m-head"><h2>Tickets no longer on hold</h2><button class="x" data-act="modal-close" aria-label="Close">×</button></div>
      <p class="m-sub">${cs.left.length} ticket${cs.left.length === 1 ? ' that was' : 's that were'} in the ${esc(dShort(dateOf(b.entry)))} report and ${cs.left.length === 1 ? 'is' : 'are'} not in this one. Values as they were then.</p>
      <div class="tbl-wrap m-tbl"><table class="grid">
        <thead><tr>${cols.map(c => `<th class="${typeOf(c) === 'number' ? 'num' : ''}">${esc(lab(c))}</th>`).join('')}</tr></thead>
        <tbody>${cs.left.map(r => `<tr>${cols.map(c => { const ty = typeOf(c), x = r[c]; return `<td class="${ty === 'number' ? 'num' : ''}">${esc(A.fv(x, ty === 'number' ? ((p.measures || []).find(m => m.col === c) || {}).fmt || 'auto' : 'auto', ty))}</td>`; }).join('')}</tr>`).join('')}</tbody>
      </table></div>`, { wide: true });
  }

  // ================= ganchos da tabela resumo =================
  const ar = () => A.trackers().find(x => x.id === 'ar');
  function entity(t) {
    const v = (t.views || []).find(x => (x.type === 'charts' || x.type === 'compare') && x.charts);
    if (v) return Object.assign({ amount: 'Dollar Value', aging: 'Aging', customer: 'c:cust', customerName: 'Customer Name', owner: 'c:owner', fmt: 'usda', agingOrder: window.AR_AGING_ORDER || '', overdue: (window.AR_OVERDUE || []).join(', ') }, v.charts);
    return null;
  }
  /** Extras de uma tabela resumo: colunas de variação (TOP 20), selo "New" (EBs) e links para a ficha do cliente. */
  function extras(t, v, sp) {
    const ent = entity(t), arT = ar();
    const wantDelta = v.type === 'pivot' && v.pivot.delta && sp.flat;
    const ch = v.changes && v.changes.key;
    const linkCols = ent ? [ent.customer, ent.customerName] : [];
    const ebsLink = !ent && arT && entity(arT) ? 'IC01' : null;
    if (!wantDelta && !ch && !linkCols.length && !ebsLink) return null;
    const b = (wantDelta || ch) ? baseState(t, v) : null;
    const dmap = wantDelta && b && b.data ? deltaMap(t, v, b) : null;
    const cs = ch && b && b.data ? changeSets(t, v, b) : null;
    const m0 = sp.ms[0], fmt = m0 ? sp.mFmt(m0) : 'auto';
    const ownView = ent ? t.views.find(x => x.type === 'owners') : null;
    const custKey = n => ent ? (n.vals && sp.res.dims.indexOf(ent.customer) >= 0 ? n.vals[sp.res.dims.indexOf(ent.customer)] : firstVal(n.rows, ent.customer)) : null;
    return {
      n: wantDelta ? 2 : 0,
      head(rs) {
        if (!wantDelta) return '';
        const when = b && b.entry ? 'vs ' + dShort(dateOf(b.entry)) : '';
        return `<th class="num dl-h"${rs}><div class="th-in"><span class="th-l">Change<small>${esc(when)}</small></span></div></th><th class="num dl-h"${rs}><div class="th-in"><span class="th-l">Rank</span></div></th>`;
      },
      cells(n, i) {
        if (!wantDelta) return '';
        if (n.other) return '<td></td><td></td>';
        if (!dmap) return `<td class="num dl wait">${b && b.none ? '' : '…'}</td><td class="num dl wait"></td>`;
        const o = dmap.get(String(n.vals ? n.vals[0] : n.label));
        if (!o) return `<td class="num dl"><span class="badge-new">New</span></td><td class="num dl"><span class="badge-new">New</span></td>`;
        const d = (n.cells['0|*'] || 0) - (o.v || 0), r = o.rank - (i + 1);
        return `<td class="num dl ${d > 0 ? 'up' : d < 0 ? 'down' : ''}" title="Then: ${esc(A.fv(o.v, fmt, 'number'))}">${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${esc(A.fv(Math.abs(d), fmt, 'number'))}</td>
          <td class="num dl rk ${r > 0 ? 'up-rk' : r < 0 ? 'down-rk' : ''}" title="Then: #${o.rank}">${r > 0 ? '↑' + r : r < 0 ? '↓' + Math.abs(r) : '='}</td>`;
      },
      foot() { return wantDelta ? '<td></td><td></td>' : ''; },
      dim(n, d, x) {
        let h = esc(x);
        if (ent && linkCols.includes(d) && !n.other) { const k = custKey(n); if (k !== null && k !== undefined) h = `<button class="cust-l" data-act="cust" data-t="${esc(t.id)}" data-k="${esc(k)}">${h}</button>`; }
        if (ebsLink && d === ebsLink && x) h = `<button class="cust-l" data-act="cust" data-t="ar" data-k="${esc(x)}">${h}</button>`;
        // nome do account owner: abre o cartão da pessoa na aba By account owner
        if (ownView && d === ent.owner && x && !n.other && v.id !== ownView.id && !(S.virt && S.virt[v.id])) h = `<button class="cust-l own-l" data-act="go-owner" data-t="${esc(t.id)}" data-k="${esc(String(x).trim())}" title="Open ${esc(x)} in By account owner">${h}</button>`;
        if (cs && d === ch && cs.newSet.has(E.refKey(x))) h += ' <span class="badge-new">New</span>';
        return h;
      },
      attr(n, a, html) {
        if (ownView && a.col === ent.owner && !n.other && v.id !== ownView.id && !(S.virt && S.virt[v.id])) {
          const x = firstVal(n.rows, a.col);
          if (x && String(x).trim()) return `<button class="cust-l own-l" data-act="go-owner" data-t="${esc(t.id)}" data-k="${esc(String(x).trim())}" title="Open ${esc(x)} in By account owner">${html}</button>`;
        }
        if (ebsLink && a.col === ebsLink) { const x = firstVal(n.rows, a.col); if (x) return `<button class="cust-l" data-act="cust" data-t="ar" data-k="${esc(x)}">${html}</button>`; }
        return html;
      },
      exportCells(n, i) {
        if (!wantDelta) return [];
        if (n.other || !dmap) return [{ raw: '', text: '' }, { raw: '', text: '' }];
        const o = dmap.get(String(n.vals ? n.vals[0] : n.label));
        if (!o) return [{ raw: 'New', text: 'New' }, { raw: 'New', text: 'New' }];
        const d = (n.cells['0|*'] || 0) - (o.v || 0), r = o.rank - (i + 1);
        return [{ raw: d, text: A.fv(d, fmt, 'number'), num: true, fmt }, { raw: r > 0 ? '↑' + r : r < 0 ? '↓' + -r : '=', text: r > 0 ? '↑' + r : r < 0 ? '↓' + -r : '=' }];
      },
      exportHead() { return wantDelta ? ['Change' + (b && b.entry ? ' vs ' + dShort(dateOf(b.entry)) : ''), 'Rank change'] : []; }
    };
  }
  function firstVal(rows, col) { for (const r of rows || []) { const x = r[col]; if (x !== null && x !== undefined && x !== '') return x; } return null; }

  // ================= aba Compare =================
  const cfgOf = v => Object.assign({ amount: 'Dollar Value', aging: 'Aging', agingOrder: window.AR_AGING_ORDER || '', customer: 'c:cust', customerName: 'Customer Name', owner: 'c:owner', fmt: 'usda', overdue: (window.AR_OVERDUE || []).join(', ') }, v.charts || {});
  const list = s => (Array.isArray(s) ? s : String(s || '').split(',')).map(x => String(x).trim()).filter(Boolean);
  const notDue = a => /not yet|current|a vencer/i.test(a || '');
  const cst = v => (S.ui.cp[v.id] = S.ui.cp[v.id] || { a: 'live', bm: '', b: '', x: [], ages: null, sort: 'd', dir: 'desc', q: '', all: false });
  const money = (x, f) => A.fv(x, f, 'number');
  const pct = x => new Intl.NumberFormat(A.locale(), { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(isFinite(x) ? x : 0);
  function ageFill(order, a) {
    if (notDue(a)) return 'var(--ag-ok)';
    const due = order.filter(x => !notDue(x)), i = due.indexOf(a);
    return `var(--ag${due.length <= 1 ? 6 : 1 + Math.round(Math.max(0, i) * 5 / (due.length - 1))})`;
  }
  const arrow = d => d > 0 ? '▲' : d < 0 ? '▼' : '=';
  const dcls = d => d > 0 ? 'up' : d < 0 ? 'down' : '';

  function pickA(t, s) { if (s.a === 'live') return { data: liveData(t), at: atOf(liveData(t)), label: 'Latest' }; const e = (entriesNow(t) || []).find(x => x.id === s.a); return e ? { entry: e, at: dateOf(e), data: S.snapD[e.id] } : { data: liveData(t), at: atOf(liveData(t)), label: 'Latest' }; }
  function pickB(t, s, at) {
    const es = before(t, at);
    if (!es.length) return null;
    let e = s.b ? es.find(x => x.id === s.b) : null;
    if (!e && s.bm) e = es.find(x => mKey(dateOf(x)) === s.bm);
    if (!e) e = firstOfMonthBefore(t, at);
    return e;
  }
  /** Report de um mês a mais na comparação: o escolhido, ou o primeiro daquele mês. */
  function pickX(t, x, at) {
    const es = before(t, at);
    let e = x.b ? es.find(q => q.id === x.b) : null;
    if (!e && x.bm) e = es.filter(q => mKey(dateOf(q)) === x.bm).sort((p, q) => dateOf(p) - dateOf(q))[0];
    return e || null;
  }
  function agg(rows, c, order, sel) {
    const byAge = new Map(order.map(a => [a, 0])), cust = new Map();
    let total = 0, over = 0;
    const ov = new Set(list(c.overdue));
    rows.forEach(r => {
      const a = r[c.aging] == null ? '' : String(r[c.aging]);
      if (sel && !sel.includes(a)) return;
      const val = typeof r[c.amount] === 'number' ? r[c.amount] : E.toNumber(r[c.amount]) || 0;
      total += val; if (ov.has(a)) over += val;
      byAge.set(a, (byAge.get(a) || 0) + val);
      const k = r[c.customer] == null || r[c.customer] === '' ? '(no customer)' : String(r[c.customer]);
      let x = cust.get(k); if (!x) cust.set(k, x = { key: k, name: r[c.customerName] ? String(r[c.customerName]) : k, owner: r[c.owner] ? String(r[c.owner]).trim() : '', v: 0 });
      x.v += val;
    });
    return { byAge, cust, total, over };
  }
  function fillCompare(t, v) {
    const root = $(`.vb[data-vid="${CSS.escape(v.id)}"] .cp-root`); if (!root) return;
    if (!ensureList(t, () => refill(t, v))) { root.innerHTML = `<div class="state small"><div class="spin"></div><p>Loading the history…</p></div>`; return; }
    const s = cst(v), c = cfgOf(v);
    const A1 = pickA(t, s);
    if (!A1.data && A1.entry) { root.innerHTML = `<div class="state small"><div class="spin"></div><p>Loading the ${esc(dShort(A1.at))} report…</p></div>`; load(t, A1.entry.id).then(() => refill(t, v)); return; }
    const eB = A1.at ? pickB(t, s, A1.at) : null;
    const allE = (entriesNow(t) || []).slice().reverse();
    const liveAt = atOf(liveData(t));
    const aOpts = [['live', 'Latest: ' + (liveAt ? dLong(liveAt) : '')]].concat(allE.filter(e => !(liveAt && Math.abs(dateOf(e) - liveAt) < 60000)).map(e => [e.id, dLong(dateOf(e))]));
    const head = (bSel) => `<div class="cp-pick">
        <label><span>Report</span><select data-act="cp-a">${aOpts.map(([k, l]) => `<option value="${esc(k)}"${s.a === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <span class="cp-vs">compared with</span>${bSel}</div>`;
    if (!eB) { root.innerHTML = head('') + `<p class="ch-empty">There is no earlier report in the history to compare with yet. Earlier weeks can be added in Developer mode ("this file is from an earlier week").</p>`; return; }
    const bes = before(t, A1.at), months = [...new Set(bes.map(e => mKey(dateOf(e))))].sort().reverse();
    const bm = mKey(dateOf(eB)), inM = bes.filter(e => mKey(dateOf(e)) === bm);
    let bSel = `<label><span>Month</span><select data-act="cp-bm">${months.map(k => `<option value="${k}"${k === bm ? ' selected' : ''}>${esc(mLabel(k))}</option>`).join('')}</select></label>
      <label><span>Report of that month</span><select data-act="cp-b">${inM.map((e, i) => `<option value="${esc(e.id)}"${e.id === eB.id ? ' selected' : ''}>${esc(dLong(dateOf(e)))}${i === 0 ? ' (first of the month)' : ''}</option>`).join('')}</select></label>`;
    // meses a mais na comparação
    s.x = s.x || [];
    const xs = s.x.map(x => pickX(t, x, A1.at)).map((e, i) => ({ e, i })).filter(o => o.e && o.e.id !== eB.id);
    const xSel = xs.map(({ e, i }) => {
      const xm = mKey(dateOf(e)), xin = bes.filter(q => mKey(dateOf(q)) === xm);
      return `<div class="cp-x"><label><span>Also with: month</span><select data-act="cp-xm" data-i="${i}">${months.map(k => `<option value="${k}"${k === xm ? ' selected' : ''}>${esc(mLabel(k))}</option>`).join('')}</select></label>
        <label><span>Report of that month</span><select data-act="cp-x" data-i="${i}">${xin.map((q, j) => `<option value="${esc(q.id)}"${q.id === e.id ? ' selected' : ''}>${esc(dLong(dateOf(q)))}${j === 0 ? ' (first of the month)' : ''}</option>`).join('')}</select></label>
        <button class="cp-xdel" data-act="cp-xdel" data-i="${i}" aria-label="Remove ${esc(mLabel(xm))} from the comparison" title="Remove from the comparison">×</button></div>`;
    }).join('');
    const usedM = new Set([bm].concat(xs.map(o => mKey(dateOf(o.e)))));
    const canAdd = s.x.length < 3 && months.some(k => !usedM.has(k));
    const addBtn = canAdd ? `<button class="cp-add" data-act="cp-xadd"><span aria-hidden="true">+</span> Add a month</button>` : '';
    bSel += xSel + addBtn;
    const dB = S.snapD[eB.id];
    const missing = xs.find(o => !S.snapD[o.e.id]);
    if (dB && missing) { root.innerHTML = head(bSel) + `<div class="state small"><div class="spin"></div><p>Loading the ${esc(dShort(dateOf(missing.e)))} report…</p></div>`; load(t, missing.e.id).then(() => refill(t, v)).catch(e => A.toast('Could not load that report: ' + e.message, true)); return; }
    if (!dB) { root.innerHTML = head(bSel) + `<div class="state small"><div class="spin"></div><p>Loading the ${esc(dShort(dateOf(eB)))} report…</p></div>`; load(t, eB.id).then(() => refill(t, v)).catch(e => A.toast('Could not load that report: ' + e.message, true)); return; }
    // dados
    const rA = rowsFor(t, v, A1.data), rB = rowsFor(t, v, dB);
    const order = list(c.agingOrder); [...rA, ...rB].forEach(r => { const a = r[c.aging] == null ? '' : String(r[c.aging]); if (!order.includes(a)) order.push(a); });
    const sel = s.ages ? s.ages.filter(a => order.includes(a)) : null;
    const rX = xs.map(o => rowsFor(t, v, S.snapD[o.e.id]));
    rX.forEach(rr => rr.forEach(r => { const a = r[c.aging] == null ? '' : String(r[c.aging]); if (!order.includes(a)) order.push(a); }));
    const gA = agg(rA, c, order, sel), gB = agg(rB, c, order, sel);
    const gX = xs.map((o, j) => ({ when: dShort(dateOf(o.e)), at: dateOf(o.e), g: agg(rX[j], c, order, sel) }));
    const shown = sel || order;
    const fmt = c.fmt, dT = gA.total - gB.total, dO = gA.over - gB.over;
    const bWhen = dShort(dateOf(eB)), aWhen = dShort(A1.at);
    // escopo de aging
    const presets = [['all', 'All periods', null], ['due', 'Past due', order.filter(a => !notDue(a))], ['over', 'Over 90 days', order.filter(a => list(c.overdue).includes(a))]];
    const same = (x, y) => (!x && !y) || (x && y && x.length === y.length && x.every(q => y.includes(q)));
    const scope = `<div class="ch-scope"><span class="ch-scope-l">Aging in view</span>
      <div class="ch-pre">${presets.map(([k, l, arr]) => `<button data-act="cp-pre" data-k="${k}" class="${same(sel, arr) ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="ch-ages">${order.map(a => `<button data-act="cp-age" data-a="${esc(a)}" class="${!sel || sel.includes(a) ? 'on' : ''}"><i style="background:${ageFill(order, a)}"></i>${esc(a || E.EMPTY_LABEL)}</button>`).join('')}</div></div>`;
    const tiles = `<div class="ch-tiles cp-tiles">
      <div class="ch-t hero"><span>Change since ${esc(bWhen)}</span><b>${arrow(dT)} ${esc(money(Math.abs(dT), fmt))}</b><em>${esc(pct(gB.total ? dT / Math.abs(gB.total) : 0))}, from ${esc(money(gB.total, fmt))} to ${esc(money(gA.total, fmt))}</em></div>
      <div class="ch-t"><span>Balance on ${esc(aWhen)}</span><b>${esc(money(gA.total, fmt))}</b><em>${esc(bWhen)}: ${esc(money(gB.total, fmt))}</em></div>
      <div class="ch-t"><span>Over 90 days</span><b>${esc(money(gA.over, fmt))}</b><em class="${dcls(dO)}">${arrow(dO)} ${esc(money(Math.abs(dO), fmt))} (${esc(pct(gB.over ? dO / Math.abs(gB.over) : 0))}) since ${esc(bWhen)}</em></div>
      ${gX.map(x => { const d = gA.total - x.g.total; return `<div class="ch-t"><span>Change since ${esc(x.when)}</span><b class="${dcls(d)}">${arrow(d)} ${esc(money(Math.abs(d), fmt))}</b><em>${esc(pct(x.g.total ? d / Math.abs(x.g.total) : 0))}, from ${esc(money(x.g.total, fmt))}</em></div>`; }).join('')}
    </div>`;
    // por aging
    const ageRows = shown.map(a => ({ a, b: gB.byAge.get(a) || 0, x: gA.byAge.get(a) || 0 })).map(r => Object.assign(r, { d: r.x - r.b }));
    const maxA = Math.max(1, ...ageRows.map(r => Math.abs(r.d)));
    const gXo = gX.slice().sort((p, q) => p.at - q.at);
    // colunas de valores em ordem de data: os meses a mais e a base principal, do mais antigo para o mais recente
    const baseCols = gXo.map((x, j) => ({ when: x.when, at: x.at, g: x.g, j })).concat([{ when: bWhen, at: dateOf(eB), g: gB, j: -1 }]).sort((p, q) => p.at - q.at);
    const bar = (d, max) => `<div class="cp-bar"><i class="${dcls(d)}" style="${d >= 0 ? 'left:50%' : 'right:50%'};width:${(Math.abs(d) / max * 50).toFixed(2)}%"></i></div>`;
    const agePanel = `<section class="ch-p"><header><div><h3>Change by aging</h3><p class="ch-sub">${esc(bWhen)} against ${esc(aWhen)}. ▲ the balance went up, ▼ it went down.</p></div></header>
      <div class="tbl-wrap cp-wrap"><table class="grid cp-tbl"><thead><tr><th>Aging</th>${baseCols.map(x => `<th class="num">${esc(x.when)}</th>`).join('')}<th class="num">${esc(aWhen)}</th><th class="num">Change${gX.length ? ' vs ' + esc(bWhen) : ''}</th>${gXo.map(x => `<th class="num">Change vs ${esc(x.when)}</th>`).join('')}<th class="cp-barh"></th></tr></thead>
      <tbody>${ageRows.map(r => `<tr><td><i class="cp-sw" style="background:${ageFill(order, r.a)}"></i>${esc(r.a || E.EMPTY_LABEL)}</td>${baseCols.map(x => `<td class="num">${esc(money(x.g.byAge.get(r.a) || 0, fmt))}</td>`).join('')}<td class="num">${esc(money(r.x, fmt))}</td><td class="num ${dcls(r.d)}">${arrow(r.d)} ${esc(money(Math.abs(r.d), fmt))}<small>${r.b ? ' ' + esc(pct(r.d / Math.abs(r.b))) : ''}</small></td>${gXo.map(x => { const xb = x.g.byAge.get(r.a) || 0, d = r.x - xb; return `<td class="num ${dcls(d)}">${arrow(d)} ${esc(money(Math.abs(d), fmt))}<small>${xb ? ' ' + esc(pct(d / Math.abs(xb))) : ''}</small></td>`; }).join('')}<td>${bar(r.d, maxA)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Total</td>${baseCols.map(x => `<td class="num">${esc(money(x.g.total, fmt))}</td>`).join('')}<td class="num">${esc(money(gA.total, fmt))}</td><td class="num ${dcls(dT)}">${arrow(dT)} ${esc(money(Math.abs(dT), fmt))}</td>${gXo.map(x => { const d = gA.total - x.g.total; return `<td class="num ${dcls(d)}">${arrow(d)} ${esc(money(Math.abs(d), fmt))}</td>`; }).join('')}<td></td></tr></tfoot></table></div></section>`;
    // por cliente
    const keys = new Set([...gA.cust.keys(), ...gB.cust.keys()]);
    gX.forEach(x => x.g.cust.forEach((_, k) => keys.add(k)));
    const cs = [...keys].map(k => { const a = gA.cust.get(k), b = gB.cust.get(k), any = a || b || gX.map(x => x.g.cust.get(k)).find(Boolean); return { key: k, name: any.name, owner: any.owner, x: a ? a.v : 0, b: b ? b.v : 0, xs: gXo.map(x => { const o = x.g.cust.get(k); return o ? o.v : 0; }), isNew: !b, gone: !a }; }).map(r => Object.assign(r, { d: r.x - r.b })).filter(r => Math.abs(r.d) >= 0.005 || r.x || r.b);
    const inc = cs.filter(r => r.d > 0.005).sort((p, q) => q.d - p.d).slice(0, 10), dec = cs.filter(r => r.d < -0.005).sort((p, q) => p.d - q.d).slice(0, 10);
    const maxC = Math.max(1, ...inc.concat(dec).map(r => Math.abs(r.d)));
    const tag = r => r.isNew ? '<span class="badge-new">New</span>' : r.gone ? '<span class="badge-left">Cleared</span>' : '';
    const moverList = (arr, kind) => arr.length ? `<ol class="cp-mv">${arr.map(r => `<li><button class="cust-l" data-act="cust" data-t="${esc(t.id)}" data-k="${esc(r.key)}">${esc(r.name)}</button>${tag(r)}
        <span class="cp-mv-d ${dcls(r.d)}">${arrow(r.d)} ${esc(money(Math.abs(r.d), fmt))}</span>
        <span class="cp-mv-bar"><i class="${kind}" style="width:${(Math.abs(r.d) / maxC * 100).toFixed(1)}%"></i></span>
        <span class="cp-mv-ft">${esc(money(r.b, fmt))} → ${esc(money(r.x, fmt))}</span></li>`).join('')}</ol>` : `<p class="ch-empty">None.</p>`;
    const movers = `<section class="ch-p"><header><div><h3>Biggest increases</h3><p class="ch-sub">Customers whose balance went up the most.</p></div></header>${moverList(inc, 'up')}</section>
      <section class="ch-p"><header><div><h3>Biggest decreases</h3><p class="ch-sub">Customers whose balance went down the most.</p></div></header>${moverList(dec, 'down')}</section>`;
    // tabela completa
    const q = (s.q || '').toLowerCase();
    let all = cs.filter(r => !q || r.name.toLowerCase().includes(q) || r.key.toLowerCase().includes(q));
    const sk = { name: r => r.name, b: r => r.b, x: r => r.x, d: r => r.d, p: r => r.b ? r.d / Math.abs(r.b) : (r.d ? Infinity : 0) }[s.sort] ||
      (/^e\d$/.test(s.sort) ? r => r.xs[+s.sort[1]] || 0 : /^f\d$/.test(s.sort) ? r => r.x - (r.xs[+s.sort[1]] || 0) : (r => r.d));
    all.sort((p, qq) => { const a1 = sk(p), b1 = sk(qq); const cmp = typeof a1 === 'string' ? a1.localeCompare(b1) : a1 - b1; return s.dir === 'asc' ? cmp : -cmp; });
    const nAll = all.length; if (!s.all) all = all.slice(0, 50);
    const th = (k, l, cls) => `<th class="${cls || ''}"><button class="cp-sort" data-act="cp-sort" data-k="${k}">${esc(l)}${s.sort === k ? (s.dir === 'asc' ? ' ↑' : ' ↓') : ''}</button></th>`;
    const table = `<section class="ch-p wide"><header><div><h3>All customers</h3><p class="ch-sub">Every customer with a balance in either report. Click a column to sort, a name to open the customer.</p></div>
        <label class="search cp-q"><span class="sr">Search</span><input type="search" data-act="cp-q" placeholder="Search customer" value="${esc(s.q || '')}"></label></header>
      <div class="tbl-wrap"><table class="grid"><thead><tr>${th('name', 'Customer name')}<th>Customer</th>${baseCols.map(x => x.j < 0 ? th('b', bWhen, 'num') : th('e' + x.j, x.when, 'num')).join('')}${th('x', aWhen, 'num')}${th('d', gX.length ? 'Change vs ' + bWhen : 'Change', 'num')}${th('p', 'Change %', 'num')}${gXo.map((x, j) => th('f' + j, 'Change vs ' + x.when, 'num')).join('')}</tr></thead>
      <tbody>${all.map(r => `<tr><td class="txt"><button class="cust-l" data-act="cust" data-t="${esc(t.id)}" data-k="${esc(r.key)}">${esc(r.name)}</button> ${tag(r)}</td><td>${esc(r.key)}</td>${baseCols.map(x => `<td class="num">${esc(money(x.j < 0 ? r.b : r.xs[x.j], fmt))}</td>`).join('')}<td class="num">${esc(money(r.x, fmt))}</td><td class="num ${dcls(r.d)}">${arrow(r.d)} ${esc(money(Math.abs(r.d), fmt))}</td><td class="num ${dcls(r.d)}">${r.b ? esc(pct(r.d / Math.abs(r.b))) : r.isNew ? 'New' : ''}</td>${r.xs.map(xv => { const d = r.x - xv; return `<td class="num ${dcls(d)}">${arrow(d)} ${esc(money(Math.abs(d), fmt))}</td>`; }).join('')}</tr>`).join('') || `<tr><td colspan="${6 + 2 * gXo.length}" class="empty">No customer matches.</td></tr>`}</tbody></table></div>
      ${nAll > 50 ? `<div class="more"><span>${s.all ? nAll : 50} of ${nAll} customers</span><button class="btn ghost sm" data-act="cp-all">${s.all ? 'Show the first 50' : 'Show all'}</button></div>` : ''}</section>`;
    root.innerHTML = head(bSel) + scope + tiles + `<div class="ch-grid">${agePanel.replace('<section class="ch-p">', '<section class="ch-p wide">')}${movers}${table}</div>`;
  }

  // ================= ficha do cliente =================
  function custSummaries(t) { return (entriesNow(t) || []).map(e => { const x = (e.summary || []).find(m => m.id === '__cust'); return x ? { e, d: x.data } : null; }).filter(Boolean); }
  function card(tid, key) {
    const t = A.trackers().find(x => x.id === tid) || ar();
    if (!t) return;
    const c = entity(t); if (!c) return;
    const d = liveData(t);
    if (!d || !(d.sources || []).length) return A.toast('The ' + t.name + ' data is still loading.', true);
    ensureList(t, () => { if ($('#cc-pane') && $('#cc-pane').dataset.k === key) card(tid, key); });
    const v = t.views.find(x => x.type === 'charts' || x.type === 'compare') || t.views[0];
    const nk = E.normKey(key);
    const rowsAll = A.rowsOf(t, v.source, d);
    const rows = rowsAll.filter(r => E.normKey(r[c.customer]) === nk);
    const fmt = c.fmt, order = list(c.agingOrder);
    rows.forEach(r => { const a = r[c.aging] == null ? '' : String(r[c.aging]); if (!order.includes(a)) order.push(a); });
    const g = agg(rows, c, order, null), tot = agg(rowsAll, c, order, null).total;
    const name = rows[0] ? (rows[0][c.customerName] || key) : key, owner = rows[0] ? (rows[0][c.owner] || '') : '';
    const ages = order.map(a => ({ a, x: g.byAge.get(a) || 0 })).filter(r => r.x);
    const maxAg = Math.max(1, ...ages.map(r => Math.abs(r.x)));
    // evolução (resumos guardados no histórico)
    const pts = custSummaries(t).map(s => ({ at: dateOf(s.e), v: s.d[nk] ? s.d[nk][0] : 0 }));
    const lat = atOf(d); if (lat && !pts.some(p => Math.abs(p.at - lat) < 60000)) pts.push({ at: lat, v: g.total });
    pts.sort((p, q) => p.at - q.at);
    let spark = '';
    if (pts.length >= 2) {
      const W = 380, H = 80, mx = Math.max(...pts.map(p => p.v), 0), mn = Math.min(...pts.map(p => p.v), 0), sp = (mx - mn) || 1;
      const X = i => 8 + i * (W - 16) / (pts.length - 1), Y = val => 8 + (mx - val) / sp * (H - 24);
      spark = `<svg class="cc-spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="Balance over time"><path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.v).toFixed(1)}`).join('')}"/>${pts.map((p, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="${i === pts.length - 1 ? 4 : 2.5}"><title>${esc(dShort(p.at))}: ${esc(money(p.v, fmt))}</title></circle>`).join('')}<text x="8" y="${H - 2}">${esc(dShort(pts[0].at))}</text><text x="${W - 8}" y="${H - 2}" text-anchor="end">${esc(dShort(pts[pts.length - 1].at))}</text></svg>`;
    }
    const prev = pts.length >= 2 ? pts[pts.length - 2] : null;
    // tickets do EBs on HOLD (mesmo IC01)
    const ebT = A.trackers().find(x => x.id === 'ebs');
    let tk = '';
    if (ebT && S.data.ebs && (S.data.ebs.sources || []).length) {
      const ev = ebT.views.find(x => x.type === 'pivot') || ebT.views[0];
      const er = A.rowsOf(ebT, ev.source, liveData(ebT)).filter(r => E.normKey(r.IC01) === nk);
      const meta = A.metaMap(ebT, ev.source);
      const amtCol = ((ev.pivot && ev.pivot.measures) || [])[0] ? ev.pivot.measures[0].col : null, amtFmt = amtCol ? (ev.pivot.measures[0].fmt || 'auto') : 'auto';
      const has = k => meta.has(k);
      const byRef = new Map(); er.forEach(r => { const k = String(r.Reference || ''); const o = byRef.get(k) || { r, amt: 0 }; o.amt += amtCol ? (r[amtCol] || 0) : 0; byRef.set(k, o); });
      tk = `<section class="cc-sec"><h3>EBs on HOLD</h3>${byRef.size ? `<table class="grid cc-tbl"><thead><tr><th>Reference</th>${has('Aging') ? '<th class="num">Aging</th>' : ''}${amtCol ? '<th class="num">Total</th>' : ''}<th>Comments</th></tr></thead><tbody>${[...byRef.values()].map(({ r, amt }) => `<tr><td>${esc(r.Reference)}</td>${has('Aging') ? `<td class="num">${esc(A.fv(r.Aging, 'int', 'number'))}</td>` : ''}${amtCol ? `<td class="num">${esc(A.fv(amt, amtFmt, 'number'))}</td>` : ''}<td class="txt">${esc(r['m:obs'] || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="cc-none">No tickets on hold for this customer.</p>'}</section>`;
    }
    let pane = $('#cc-pane');
    if (!pane) { pane = document.createElement('aside'); pane.id = 'cc-pane'; pane.className = 'cc-pane'; pane.setAttribute('role', 'dialog'); pane.setAttribute('aria-label', 'Customer'); document.body.appendChild(pane); }
    pane.dataset.k = key;
    pane.innerHTML = `
      <header class="cc-head"><div><span class="cc-kicker">Customer ${esc(key)}</span><h2>${esc(name)}</h2>${owner ? `<p>Account owner: ${t.views.some(x => x.type === 'owners') ? `<button class="cust-l own-l" data-act="go-owner" data-t="${esc(t.id)}" data-k="${esc(owner)}"><b>${esc(owner)}</b></button>` : `<b>${esc(owner)}</b>`}</p>` : ''}</div><button class="x" data-act="cc-close" aria-label="Close">×</button></header>
      <div class="cc-tiles"><div><span>Balance</span><b class="${g.total < 0 ? 'neg' : ''}">${esc(money(g.total, fmt))}</b></div><div><span>Over 90 days</span><b>${esc(money(g.over, fmt))}</b></div><div><span>Share of the total</span><b>${esc(pct(tot ? g.total / tot : 0).replace('+', ''))}</b></div></div>
      <section class="cc-sec"><h3>By aging</h3>${ages.length ? ages.map(r => `<div class="cc-ag"><span>${esc(r.a)}</span><span class="cc-agb"><i style="width:${(Math.abs(r.x) / maxAg * 100).toFixed(1)}%;background:${r.x < 0 ? 'var(--red)' : ageFill(order, r.a)}"></i></span><b class="${r.x < 0 ? 'neg' : ''}">${esc(money(r.x, fmt))}</b></div>`).join('') : '<p class="cc-none">No open balance.</p>'}</section>
      <section class="cc-sec"><h3>Over time</h3>${spark || '<p class="cc-none">The trend appears as more reports are saved in the history.</p>'}${prev ? `<p class="cc-chg ${dcls(g.total - prev.v)}">${arrow(g.total - prev.v)} ${esc(money(Math.abs(g.total - prev.v), fmt))} since ${esc(dShort(prev.at))}</p>` : ''}</section>
      ${tk}
`;
    pane.classList.add('open');
    document.body.classList.add('cc-open');
    pane.querySelector('.x').focus({ preventScroll: true });
  }
  function closeCard() { const p = $('#cc-pane'); if (p) p.classList.remove('open'); document.body.classList.remove('cc-open'); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#cc-pane.open') && !$('.modal')) closeCard(); });
  document.addEventListener('mousedown', e => { const p = $('#cc-pane.open'); if (p && !p.contains(e.target) && !e.target.closest('[data-act=cust]') && !e.target.closest('.modal')) closeCard(); });

  /** Resumo por cliente guardado com cada report (para a evolução na ficha). */
  function custSummary(t) {
    const c = entity(t); if (!c) return null;
    const v = t.views.find(x => x.type === 'charts' || x.type === 'compare') || t.views[0];
    const rows = A.rowsOf(t, v.source), ov = new Set(list(c.overdue)), out = {};
    rows.forEach(r => {
      const k = E.normKey(r[c.customer]); if (!k) return;
      const val = typeof r[c.amount] === 'number' ? r[c.amount] : 0;
      const o = out[k] || (out[k] = [0, 0]);
      o[0] += val; if (ov.has(String(r[c.aging]))) o[1] += val;
    });
    Object.keys(out).forEach(k => { out[k] = [Math.round(out[k][0] * 100) / 100, Math.round(out[k][1] * 100) / 100]; });
    return { id: '__cust', data: out };
  }

  // ================= eventos =================
  /** Vai para a aba By account owner já aberta no cartão desta pessoa. */
  function goOwner(tid, who) {
    const t = S.cfg.trackers.find(x => x.id === tid); if (!t) return;
    const ov = t.views.find(x => x.type === 'owners'); if (!ov) return;
    closeCard();
    S.ui.ow = S.ui.ow || {}; S.ui.ow[ov.id] = String(who || '').trim();
    S.tid = t.id; S.vid[t.id] = ov.id;
    A.render();
    const vb = document.querySelector('.vtabs') || document.querySelector('.vb'); if (vb) vb.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function click(act, el) {
    if (act === 'cust') { card(el.dataset.t || A.T().id, el.dataset.k); return true; }
    if (act === 'go-owner') { goOwner(el.dataset.t || A.T().id, el.dataset.k); return true; }
    if (act === 'cc-close') { closeCard(); return true; }
    const t = A.T(), vb = el.closest && el.closest('.vb'), v = t && vb ? t.views.find(x => x.id === vb.dataset.vid) : null;
    if (!v) return false;
    if (act === 'only-new') { S.ui.onlyNew[v.id] = !S.ui.onlyNew[v.id]; A.fillView(t, v); return true; }
    if (act === 'left-list') { leftList(t, v); return true; }
    const s = cst(v);
    if (act === 'cp-sort') { const k = el.dataset.k; if (s.sort === k) s.dir = s.dir === 'asc' ? 'desc' : 'asc'; else { s.sort = k; s.dir = k === 'name' ? 'asc' : 'desc'; } fillCompare(t, v); return true; }
    if (act === 'cp-all') { s.all = !s.all; fillCompare(t, v); return true; }
    if (act === 'cp-xdel') { s.x.splice(+el.dataset.i, 1); fillCompare(t, v); return true; }
    if (act === 'cp-xadd') {
      // sugere o mês anterior ao mais antigo já escolhido
      const used = $$('.cp-root select[data-act=cp-bm], .cp-root select[data-act=cp-xm]', vb).map(x => x.value);
      const opts = $$('.cp-root select[data-act=cp-bm] option', vb).map(o => o.value);
      const oldest = used.slice().sort()[0];
      const next = opts.filter(k => !used.includes(k)).sort().reverse().find(k => k < oldest) || opts.find(k => !used.includes(k));
      if (next) { s.x = s.x || []; s.x.push({ bm: next, b: '' }); }
      fillCompare(t, v); return true;
    }
    if (act === 'cp-pre') {
      const c = cfgOf(v), order = list(c.agingOrder);
      s.ages = el.dataset.k === 'all' ? null : el.dataset.k === 'due' ? order.filter(a => !notDue(a)) : order.filter(a => list(c.overdue).includes(a));
      fillCompare(t, v); return true;
    }
    if (act === 'cp-age') {
      const order = $$('.cp-root .ch-ages button', vb).map(b => b.dataset.a);
      let cur = s.ages ? s.ages.slice() : order.slice();
      const a = el.dataset.a; cur = cur.includes(a) ? cur.filter(x => x !== a) : cur.concat(a);
      s.ages = !cur.length || cur.length === order.length ? null : cur;
      fillCompare(t, v); return true;
    }
    return false;
  }
  document.addEventListener('change', e => {
    const el = e.target, act = el.dataset && el.dataset.act;
    if (!['dbase', 'cp-a', 'cp-bm', 'cp-b', 'cp-xm', 'cp-x'].includes(act)) return;
    const t = A.T(), vb = el.closest('.vb'), v = t && vb ? t.views.find(x => x.id === vb.dataset.vid) : null;
    if (!v) return;
    if (act === 'dbase') { S.ui.dbase[t.id] = el.value; A.fillView(t, v); return; }
    const s = cst(v);
    if (act === 'cp-a') { s.a = el.value; s.b = ''; s.bm = ''; }
    if (act === 'cp-bm') { s.bm = el.value; s.b = ''; }
    if (act === 'cp-b') s.b = el.value;
    if (act === 'cp-xm') s.x[+el.dataset.i] = { bm: el.value, b: '' };
    if (act === 'cp-x') s.x[+el.dataset.i].b = el.value;
    fillCompare(t, v);
  });
  let qT;
  document.addEventListener('input', e => {
    if (!(e.target.dataset && e.target.dataset.act === 'cp-q')) return;
    const t = A.T(), vb = e.target.closest('.vb'), v = t && vb ? t.views.find(x => x.id === vb.dataset.vid) : null;
    if (!v) return;
    cst(v).q = e.target.value; clearTimeout(qT);
    qT = setTimeout(() => { fillCompare(t, v); const i = $(`.vb[data-vid="${CSS.escape(v.id)}"] [data-act=cp-q]`); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
  });

  // ================= Late balance (All AME accounts) =================
  // Saldo em atraso (tudo menos Not Yet Due) agora e no report anterior, com a variação em %.
  const notDueA = a => /not yet|current|a vencer/i.test(a == null ? '' : String(a));
  function lateCfg(t) {
    const ch = (t.views.find(x => x.type === 'charts') || {}).charts || {};
    return { amount: ch.amount || 'Dollar Value', aging: ch.aging || 'Aging', fmt: ch.fmt || 'usda' };
  }
  function lateSum(t, v, d, c) {
    let s = 0;
    rowsFor(t, v, d, true).forEach(r => { if (notDueA(r[c.aging])) return; const x = typeof r[c.amount] === 'number' ? r[c.amount] : E.toNumber(r[c.amount]) || 0; s += x; });
    return s;
  }
  function late(t, v) {
    if (!v.late) return '';
    const cur = curData(t); // num report antigo aberto do histórico, S.data já é esse report
    const at = atOf(cur); if (!at) return '';
    const c = lateCfg(t), money = x => A.fv(x, c.fmt, 'number');
    const now = lateSum(t, v, cur, c);
    const head = `<span class="late-l">Late balance</span><b>${esc(money(now))}</b>`;
    if (!ensureList(t, () => refill(t, v))) return `<div class="late">${head}<span class="late-vs">Loading last week…</span></div>`;
    const pe = prevEntry(t, at);
    if (!pe) return `<div class="late">${head}<span class="late-vs">The change appears once the history has an earlier report.</span></div>`;
    const pd = S.snapD[pe.id];
    if (!pd) { load(t, pe.id).then(() => refill(t, v)).catch(() => {}); return `<div class="late">${head}<span class="late-vs">Loading last week…</span></div>`; }
    const was = lateSum(t, v, pd, c), diff = now - was, pct = was ? diff / Math.abs(was) : null;
    const dir = diff > 0 ? 'up' : diff < 0 ? 'down' : '';
    return `<div class="late" title="Everything except Not Yet Due. ${esc(dShort(dateOf(pe)))}: ${esc(money(was))}">${head}
      <span class="late-d ${dir}">${diff > 0 ? '▲' : diff < 0 ? '▼' : '='} ${pct !== null && isFinite(pct) ? (Math.abs(pct) * 100).toFixed(1) + '%' : ''}<em>(${diff >= 0 ? '+' : '−'}${esc(money(Math.abs(diff)))})</em></span>
      <span class="late-vs">vs. last report, ${esc(dLong(dateOf(pe)))}</span></div>`;
  }

  window.Cmp = { load, late, extras, strip, onlyNewFilter, fillCompare, click, card, custSummary, entity };
})();
