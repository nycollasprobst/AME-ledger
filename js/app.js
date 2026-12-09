/* AME Ledger — app: state, loading, reader view (trackers and tables), file upload and export. */
(function () {
  'use strict';
  const E = window.Engine, A = window.API;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 9);
  const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };

  const S = {
    cfg: null, ver: 0, ready: false, mode: 'view', devOk: false, tid: null,
    vid: {}, data: {}, loading: {}, loadErr: {}, cache: new Map(),
    ui: { q: {}, qf: {}, sort: {}, limit: {}, collapsed: {} },
    edit: { kind: 'view', id: null }, save: A.isLocal ? 'local' : 'idle', saveTimer: null, pivots: {},
    page: {}, snap: {}, live: {}, hist: {}
  };

  // ================= helpers de configuração =================
  function trackers() { return S.cfg ? S.cfg.trackers : []; }
  function T(id) { return trackers().find(t => t.id === (id || S.tid)); }
  function locale() { return (S.cfg && S.cfg.settings && S.cfg.settings.locale) || 'pt-BR'; }

  function normView(v, t) {
    const d = {
      id: uid(), name: 'New table', type: 'list', source: t.defaultSource || sourcesOf(t)[0] || '', published: false, description: '',
      filters: [], filterMode: 'all', columns: [], sort: [], groupBy: '', cond: [], kpis: [], viewerFilters: [],
      pivot: { layout: 'flat', rows: [], labels: {}, attrs: [], colDim: '', colOrder: '', measures: [{ agg: 'count', col: '', label: 'Rows', fmt: 'int' }], sortBy: 'label', sortDir: 'asc', topN: 0, topOther: false, heat: false, totalLabel: '', totalRow: 'all', cond: [], detail: [] }
    };
    for (const k in d) if (v[k] === undefined) v[k] = d[k];
    for (const k in d.pivot) if (v.pivot[k] === undefined) v.pivot[k] = d.pivot[k];
    return v;
  }
  function normConfig(c) {
    const def = window.makeDefaultConfig();
    c.settings = c.settings || def.settings;
    // v2: o Weekly AR AME passa a ter as tabelas "All AME accounts" e "TOP 20 AME"
    if ((c.schemaVersion || 1) < 2) {
      const ar = (c.trackers || []).find(t => t.id === 'ar');
      if (ar) {
        ar.views = (ar.views || []).filter(v => !['Balance by Credit Controller', 'Items over 90 days'].includes(v.name));
        if (!ar.views.some(v => v.name === 'All AME accounts')) ar.views = window.makeArViews().concat(ar.views);
        ar.calcColumns = (ar.calcColumns || []).filter(x => x.id !== 'faixa');
        if (!ar.calcColumns.some(x => x.id === 'cust')) ar.calcColumns.unshift(def.trackers[0].calcColumns[0]);
      }
      c.schemaVersion = 2;
    }
    // v3: lista "Account owner" (cruzada pelo IC01) e arquivo de apoio "CARA report" no EBs on HOLD
    if (!c.lists || typeof c.lists !== 'object' || Array.isArray(c.lists)) c.lists = window.makeDefaultLists();
    if (!c.lists.owners) c.lists.owners = window.makeDefaultLists().owners;
    if ((c.schemaVersion || 1) < 3) {
      const ar = (c.trackers || []).find(t => t.id === 'ar');
      if (ar) {
        ar.calcColumns = ar.calcColumns || [];
        if (!ar.calcColumns.some(x => x.id === 'owner')) ar.calcColumns.push(JSON.parse(JSON.stringify(window.AR_OWNER_CALC)));
        (ar.views || []).forEach(v => {
          if (v.pivot && v.pivot.attrs) v.pivot.attrs.forEach(a => { if (a.col === 'Credit Controller' && /OTC/i.test(a.label || '')) a.col = 'c:owner'; });
          if (['All AME accounts'].includes(v.name)) v.viewerFilters = (v.viewerFilters || []).map(x => x === 'Credit Controller' ? 'c:owner' : x);
        });
      }
      const eb = (c.trackers || []).find(t => t.id === 'ebs');
      if (eb) {
        eb.suppFiles = eb.suppFiles || [];
        if (!eb.suppFiles.some(x => x.id === 'cara')) eb.suppFiles.push(window.makeCaraDef());
        const ot = (eb.views || []).find(v => v.name === 'Open tickets' && v.type === 'list');
        if (ot && !ot.columns.some(x => x.col === 'x:cara:Creator')) ot.columns.splice(Math.min(4, ot.columns.length), 0, { col: 'x:cara:Creator', label: 'Opened by' });
      }
      c.schemaVersion = 3;
    }
    // v4: EBs on HOLD no formato do report (Reference, IC01, IC01 Name, Aging, Total, EB creator, Account owner, Comments)
    if ((c.schemaVersion || 1) < 4) {
      const eb = (c.trackers || []).find(t => t.id === 'ebs');
      if (eb) {
        eb.calcColumns = eb.calcColumns || [];
        if (!eb.calcColumns.some(x => x.id === 'owner')) eb.calcColumns.push(JSON.parse(JSON.stringify(window.EBS_OWNER_CALC)));
        const obs = (eb.manualColumns || []).find(m => m.id === 'obs');
        if (obs && obs.label === 'Note') obs.label = 'Comments';
        eb.views = (eb.views || []).filter(v => !(v.name === 'Tickets by analyst' && v.type === 'pivot') && !(v.name === 'Open tickets' && v.type === 'list'));
        if (!eb.views.some(v => v.name === 'Open tickets')) eb.views.unshift(window.makeEbsView());
      }
      c.schemaVersion = 4;
    }
    // v5: Weekly AR AME só com Sales Region = AME (filtrado já na entrada)
    if ((c.schemaVersion || 1) < 5) {
      const ar = (c.trackers || []).find(t => t.id === 'ar');
      if (ar && !ar.importFilters) ar.importFilters = [{ col: 'Sales Region', op: 'in', v: ['AME'] }];
      c.schemaVersion = Math.max(c.schemaVersion || 1, 5);
    }
    // v6: EBs on HOLD só com Sales Region = Americas (filtrado já na entrada)
    if ((c.schemaVersion || 1) < 6) {
      const eb = (c.trackers || []).find(t => t.id === 'ebs');
      if (eb && !(eb.importFilters || []).length) eb.importFilters = [{ col: 'Sales Region', op: 'in', v: ['Americas'] }];
      c.schemaVersion = 6;
    }
    // v7: filtro de Aging no indicador principal do All AME accounts
    if ((c.schemaVersion || 1) < 7) {
      const ar = (c.trackers || []).find(t => t.id === 'ar');
      (ar ? ar.views : []).forEach(v => { const k = (v.kpis || [])[0]; if (k && k.col === 'Dollar Value' && k.agg === 'sum' && !(k.filter && k.filter.col) && k.pick === undefined) k.pick = 'Aging'; });
      c.schemaVersion = 7;
    }
    // v8: o CARA report é cruzado pela referência do ticket (Reference), nunca pelo IC01
    if ((c.schemaVersion || 1) < 8) {
      const eb = (c.trackers || []).find(t => t.id === 'ebs');
      ((eb && eb.suppFiles) || []).forEach(f => { if (f.id === 'cara') { f.matchCol = 'Reference'; f.fileKey = 'Reference'; } });
      c.schemaVersion = 8;
    }
    // v9: no e-mail e no histórico, a contagem de linhas do EBs on HOLD se chama "Open tickets"
    if ((c.schemaVersion || 1) < 9) {
      const eb = (c.trackers || []).find(t => t.id === 'ebs');
      ((eb && eb.views) || []).forEach(v => { if (v.type === 'pivot' && !v.countLabel) v.countLabel = 'Open tickets'; });
      c.schemaVersion = 9;
    }
    // v10: aba de gráficos no Weekly AR AME
    if ((c.schemaVersion || 1) < 10) {
      const ar = (c.trackers || []).find(t => t.id === 'ar');
      if (ar && !(ar.views || []).some(v => v.type === 'charts')) ar.views.push(window.makeArCharts());
      c.schemaVersion = 10;
    }
    // v11: o gráfico por dono saiu da aba de gráficos
    if ((c.schemaVersion || 1) < 11) {
      const ar = (c.trackers || []).find(t => t.id === 'ar');
      ((ar && ar.views) || []).forEach(v => { if (v.type === 'charts' && v.description === 'Where the open balance sits: by aging, by customer and by owner.') v.description = 'Where the open balance sits: by aging and by customer, and how it has moved.'; });
      c.schemaVersion = 11;
    }
    // v12: aba Compare, variação no TOP 20 e tickets novos/que saíram no EBs on HOLD
    if ((c.schemaVersion || 1) < 12) {
      const ar = (c.trackers || []).find(t => t.id === 'ar'), eb = (c.trackers || []).find(t => t.id === 'ebs');
      if (ar) {
        const top = (ar.views || []).find(v => v.type === 'pivot' && v.pivot && v.pivot.topN > 0);
        if (top && top.pivot.delta === undefined) top.pivot.delta = true;
        if (!(ar.views || []).some(v => v.type === 'compare')) { const i = ar.views.findIndex(v => v.type === 'charts'); ar.views.splice(i < 0 ? ar.views.length : i + 1, 0, window.makeArCompare()); }
      }
      ((eb && eb.views) || []).forEach(v => { if (v.type === 'pivot' && !v.changes && (v.pivot.rows || []).includes('Reference')) v.changes = { key: 'Reference' }; });
      c.schemaVersion = 12;
    }
    // v13: aba por account owner, logo depois do TOP 20
    if ((c.schemaVersion || 1) < 13) {
      const ar = (c.trackers || []).find(t => t.id === 'ar');
      if (ar && !(ar.views || []).some(v => v.type === 'owners')) {
        const base = ar.views.find(v => v.type === 'pivot' && !(v.pivot.topN > 0)) || ar.views.find(v => v.type === 'pivot');
        const top = ar.views.findIndex(v => v.type === 'pivot' && v.pivot.topN > 0);
        ar.views.splice(top < 0 ? ar.views.length : top + 1, 0, window.makeArOwners(base ? base.id : ''));
      }
      c.schemaVersion = 13;
    }
    if ((c.schemaVersion || 1) < 14) {
      // (desfeito na versão 16) All AME accounts com uma linha para cada período acima de 90 dias
      const ar = (c.trackers || []).find(t => t.id === 'ar');
      (ar ? ar.views : []).forEach(v => {
        const k = v.kpis || [];
        if (k.length === 3 && k[1].label === 'Over 90 days' && k[2].label === 'Accounts') {
          const col = k[0].col || 'Dollar Value', fmt = k[1].fmt || k[0].fmt || 'usda';
          v.kpis = [k[0]].concat(window.AR_OVERDUE.map(a => ({ label: a, agg: 'sum', col, fmt, filter: { col: 'Aging', op: 'in', v: [a] } })));
        }
      });
      c.schemaVersion = 14;
    }
    if ((c.schemaVersion || 1) < 15) {
      // TOP 20 AME: total das 20 contas à esquerda e, à direita, uma linha para cada período acima de 90 dias
      const ar = (c.trackers || []).find(t => t.id === 'ar');
      (ar ? ar.views : []).forEach(v => {
        if (v.type === 'pivot' && v.pivot && v.pivot.topN > 0 && !(v.kpis || []).length && /top/i.test(v.name || '')) v.kpis = window.makeTopKpis();
      });
      c.schemaVersion = 15;
    }
    if ((c.schemaVersion || 1) < 16) {
      // All AME accounts volta a ter Over 90 days e Accounts ao lado do total (a troca pelos três períodos foi engano)
      const ar = (c.trackers || []).find(t => t.id === 'ar');
      (ar ? ar.views : []).forEach(v => {
        const k = v.kpis || [];
        if (k.length === 4 && !k.some(x => x.scope === 'shown') && window.AR_OVERDUE.every((a, i) => k[i + 1].label === a)) {
          const col = k[1].col || k[0].col || 'Dollar Value', fmt = k[1].fmt || 'usda';
          v.kpis = [k[0],
            { label: 'Over 90 days', agg: 'sum', col, fmt, filter: { col: 'Aging', op: 'in', v: window.AR_OVERDUE.slice() } },
            { label: 'Accounts', agg: 'distinct', col: 'Customer Number', fmt: 'int' }];
        }
      });
      c.schemaVersion = 16;
    }
    if ((c.schemaVersion || 1) < 17) {
      // Weekly AR: sem o menu "Region" para o leitor (a coluna Region não é a região de venda e confundia)
      const ar = (c.trackers || []).find(t => t.id === 'ar');
      (ar ? ar.views : []).forEach(v => { if (Array.isArray(v.viewerFilters)) v.viewerFilters = v.viewerFilters.filter(x => x !== 'Region'); });
      c.schemaVersion = 17;
    }
    if ((c.schemaVersion || 1) < 18) {
      // All AME accounts: linha "Late balance" com a variação em relação ao report anterior
      const ar = (c.trackers || []).find(t => t.id === 'ar');
      const v0 = ar && ar.views.find(v => v.type === 'pivot' && /all ame/i.test(v.name || ''));
      if (v0 && v0.late === undefined) v0.late = true;
      c.schemaVersion = 18;
    }
    def.trackers.forEach(dt => { if (!c.trackers.find(t => t.id === dt.id)) c.trackers.push(dt); });
    c.trackers.forEach(t => {
      ['calcColumns', 'manualColumns', 'views', 'suppFiles'].forEach(k => { t[k] = t[k] || []; });
      t.schema = t.schema || {}; t.typeOverrides = t.typeOverrides || {};
      t.notify = t.notify || { to: '', cc: '', note: '' };
      t.reminder = t.reminder || { on: true, time: '11:30', to: '' };
      if (!t.headerRow) t.headerRow = t.id === 'ebs' ? 3 : 1;
      if (!t.ignoreSheets) t.ignoreSheets = t.id === 'ar' ? ['Fusion'] : [];
      if (t.updateDay === undefined) t.updateDay = t.id === 'ar' ? 1 : t.id === 'ebs' ? 5 : '';
      Object.keys(t.schema).forEach(k => { if (isIgnored(t, k)) delete t.schema[k]; });
      const first = Object.keys(t.schema)[0] || 'Sheet1';
      if (!t.defaultSource || isIgnored(t, t.defaultSource)) t.defaultSource = first;
      t.views.forEach(v => { normView(v, t); if (isIgnored(t, v.source)) v.source = t.defaultSource; });
      t.calcColumns.concat(t.manualColumns).forEach(c => { if (isIgnored(t, c.source)) c.source = t.defaultSource; });
    });
    return c;
  }

  /** Filtro na entrada (ex.: Sales Region = AME): linhas fora dele nem são gravadas. */
  function entryFilter(t, columns) {
    const fs = (t.importFilters || []).filter(f => f.col && Array.isArray(f.v) && f.v.length);
    if (!fs.length) return { ok: true, test: null, active: [] };
    const lc = x => String(x === null || x === undefined ? '' : x).trim().toLowerCase();
    const idx = fs.map(f => columns.findIndex(c => lc(c) === lc(f.col)));
    const missing = fs.filter((f, i) => idx[i] < 0).map(f => f.col);
    if (missing.length) return { ok: false, missing, active: fs };
    const sets = fs.map(f => new Set(f.v.map(lc)));
    return { ok: true, active: fs, test: arr => sets.every((st, i) => st.has(lc(arr[idx[i]]))) };
  }
  function isIgnored(t, name) { return (t.ignoreSheets || []).some(p => p && String(name).toLowerCase().startsWith(String(p).toLowerCase())); }
  function sourcesOf(t) {
    const set = new Set(Object.keys(t.schema || {}));
    const d = S.data[t.id];
    if (d && d.sources) d.sources.forEach(s => set.add(s.source));
    return [...set];
  }
  function srcData(t, source, dd) { const d = dd || S.data[t.id]; return d && d.sources ? d.sources.find(s => s.source === source) : null; }
  function colTypes(t, source, dd) {
    const src = srcData(t, source, dd);
    return Object.assign({}, (t.schema[source] || {}).types, src ? src.types : {}, t.typeOverrides[source] || {});
  }
  function columnsOf(t, source) {
    const src = srcData(t, source);
    const raw = src ? src.columns : ((t.schema[source] || {}).columns || []);
    const types = colTypes(t, source);
    const list = raw.map(c => ({ key: c, label: c, type: types[c] || 'text', kind: 'raw' }));
    t.calcColumns.filter(c => c.source === source).forEach(c => list.push({ key: 'c:' + c.id, label: c.label || 'Calculated', type: E.calcType(c), kind: 'calc' }));
    t.manualColumns.filter(m => m.source === source).forEach(m => list.push({ key: 'm:' + m.id, label: m.label || 'Manual', type: 'text', kind: 'manual' }));
    (t.suppFiles || []).filter(f => f.source === source).forEach(f => (f.bring || []).forEach(col => list.push({ key: suppKey(f, col), label: col + ' (' + f.name + ')', type: 'text', kind: 'supp' })));
    return list;
  }
  function suppKey(f, col) { return 'x:' + f.id + ':' + col; }
  function metaMap(t, source) { return new Map(columnsOf(t, source).map(c => [c.key, c])); }
  function labelOf(meta, key) { const m = meta.get(key); return m ? m.label : key; }

  function refDate(d) {
    if (d && d.meta && d.meta.uploadedAt) { const x = new Date(d.meta.uploadedAt); if (!isNaN(x)) return new Date(x.getFullYear(), x.getMonth(), x.getDate()); }
    return today();
  }
  function orderHints(t, source) {
    const o = {};
    t.calcColumns.filter(c => c.source === source && c.type === 'bucket').forEach(c => { o['c:' + c.id] = E.bucketLabels(c); });
    return o;
  }

  /** Linhas tipadas + calculadas + manuais (com cache). */
  /** dd: outro conjunto de dados (ex.: um report antigo do histórico, para comparar); o padrão é o atual. */
  function rowsOf(t, source, dd) {
    const d = dd || S.data[t.id];
    const src = srcData(t, source, d);
    if (!src) return [];
    const calcDefs = t.calcColumns.filter(c => c.source === source);
    const mans = t.manualColumns.filter(m => m.source === source);
    const supps = (t.suppFiles || []).filter(f => f.source === source);
    const ef = entryFilter(t, src.columns);
    const sig = [d._v || 0, d._nv || 0, S.listV || 0, JSON.stringify(t.importFilters || []), JSON.stringify(calcDefs), JSON.stringify(mans), JSON.stringify(supps.map(f => [f.id, f.matchCol, f.bring])), JSON.stringify(t.typeOverrides[source] || {})].join('|');
    const key = t.id + '|' + source + (dd ? '|' + (dd._id || 'x') : '');
    const hit = S.cache.get(key);
    if (hit && hit.sig === sig) return hit.rows;
    const types = colTypes(t, source, d), cols = src.columns, ref = refDate(d);
    const ctx = { lists: S.cfg.lists || {} };
    const calcs = calcDefs.map(def => ['c:' + def.id, E.makeCalc(def, def.ref === 'today' ? today() : ref, ctx)]);
    const sp = [];
    supps.forEach(f => (f.bring || []).forEach(col => sp.push([suppKey(f, col), f.matchCol, (d.notes || {})[suppKey(f, col)] || {}])));
    const notes = d.notes || {};
    const base = ef.ok && ef.test ? src.rows.filter(ef.test) : src.rows;
    const rows = base.map(arr => {
      const o = {};
      for (let i = 0; i < cols.length; i++) o[cols[i]] = E.coerce(arr[i], types[cols[i]]);
      for (const [k, f] of calcs) o[k] = f(o);
      for (const [k, mc, store] of sp) { const kv = E.refKey(o[mc]); const old = kv && store[kv] === undefined ? E.normKey(o[mc]) : ''; o[k] = kv && store[kv] !== undefined ? store[kv] : old && store[old] !== undefined ? store[old] : null; }
      for (const m of mans) { const kv = o[m.keyColumn]; const n = notes[m.id] || {}; o['m:' + m.id] = kv === null || kv === undefined ? null : (n[String(kv)] !== undefined ? n[String(kv)] : null); }
      return o;
    });
    S.cache.set(key, { sig, rows });
    return rows;
  }

  // ---------- filtros por coluna (como no Excel) ----------
  S.ui.hf = {}; S.ui.psort = {};
  const hfOf = v => S.ui.hf[v.id] || {};
  const hfCount = v => Object.keys(hfOf(v)).length;
  const blankKey = x => (E.isBlank(x) ? '' : String(x).trim());
  function numTest(val, f) {
    const blank = val === null || val === undefined || val === '' || (typeof val === 'number' && isNaN(val));
    const n = blank ? null : E.toNumber(val), a = E.toNumber(f.v);
    switch (f.op) {
      case 'nonblank': return !blank;
      case 'blank': return blank;
      case 'gt': return !blank && a !== null && n > a;
      case 'lt': return !blank && a !== null && n < a;
      case 'gte': return !blank && a !== null && n >= a;
      case 'lte': return !blank && a !== null && n <= a;
      case 'eq': return !blank && a !== null && n === a;
    }
    return true;
  }
  function rowHf(rows, v, except) {
    const hf = hfOf(v);
    for (const k in hf) {
      if (k === except || k.startsWith('v:')) continue;
      const f = hf[k];
      if (f.type === 'in') { const set = new Set(f.vals); rows = rows.filter(r => set.has(blankKey(r[k]))); }
      else rows = rows.filter(r => numTest(r[k], f));
    }
    return rows;
  }
  function hfBtn(v, key, label) {
    const on = !!hfOf(v)[key] || (S.ui.psort[v.id] && S.ui.psort[v.id].key === key) || (v.type === 'list' && S.ui.sort[v.id] && S.ui.sort[v.id].col === key);
    return `<button class="hf-btn${hfOf(v)[key] ? ' on' : ''}" data-act="hf" data-key="${esc(key)}" aria-label="Filter ${esc(label)}" title="Filter and sort"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 2h10L7.2 6.6V10L4.8 11V6.6z"/></svg></button>`;
  }
  /** Cabeçalho de coluna com o botão de filtro. */
  /** Largura escolhida no editor (arrastando a borda do título), se houver. */
  function wStyle(v, ed) { const w = ed && v.widths && v.widths[ed]; return w ? ` style="width:${w}px;min-width:${w}px;max-width:${w}px"` : ''; }
  /** ed: identifica a coluna para a edição direto na prévia (renomear, mover, formato…). */
  function hth(v, key, label, cls, extra, ed) {
    return `<th${cls ? ` class="${cls}"` : ''}${extra || ''}${ed ? ` data-ed="${esc(ed)}"` : ''}${wStyle(v, ed)}><div class="th-in"><span class="th-l">${esc(label)}</span>${hfBtn(v, key, label)}</div></th>`;
  }
  function hfNote(v) {
    const n = hfCount(v);
    return n ? `<span class="hf-note">Filtered by ${n} column${n > 1 ? 's' : ''}. <button class="link" data-act="hf-clear-all">Clear filters</button></span>` : '';
  }

  function viewRows(t, v, viewer, except) {
    const meta = metaMap(t, v.source);
    const typeOf = k => (meta.get(k) || {}).type || 'text';
    const ref = refDate(S.data[t.id]);
    let rows = E.applyFilters(rowsOf(t, v.source), v.filters, v.filterMode, typeOf, ref);
    if (viewer !== false) {
      const qf = S.ui.qf[v.id] || {};
      for (const col in qf) if (qf[col] && qf[col].length) rows = E.applyFilters(rows, [{ col, op: 'in', v: qf[col] }], 'all', typeOf, ref);
      const q = (S.ui.q[v.id] || '').trim().toLowerCase();
      if (q) {
        const cols = v.type === 'list' ? v.columns.map(c => c.col) : (v.pivot.rows || []).concat(v.pivot.detail || [], (v.pivot.attrs || []).map(a => a.col));
        rows = rows.filter(r => cols.some(c => { const x = r[c]; return x !== null && x !== undefined && String(x).toLowerCase().includes(q); }));
      }
      rows = rowHf(rows, v, except);
      if (window.Cmp) rows = window.Cmp.onlyNewFilter(t, v, rows);
    }
    return { rows, typeOf, meta, ref };
  }

  // ================= formatação =================
  function defFmt(type, agg) { if (agg === 'count' || agg === 'distinct') return 'int'; return type === 'number' ? 'num2' : type === 'date' ? 'date' : 'text'; }
  function fv(v, fmt, type) { return E.format(v, fmt, type, locale()); }
  function isNum(type, fmt) { return type === 'number' || ['int', 'num2', 'eur', 'usd', 'brl', 'compact', 'pct'].includes(fmt); }
  function fmtDateTime(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' at ' + d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  }
  function fmtLong(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' }) + ', ' + d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  }
  function ago(iso) {
    const d = new Date(iso); if (isNaN(d)) return '';
    const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()), n = today();
    const days = Math.round((n - a) / 864e5);
    return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago';
  }
  function nInt(n) { return E.format(n, 'int', 'number', locale()); }

  // ================= salvar configuração =================
  function dirty(opts) {
    S.cache.forEach((v, k) => { /* cache se invalida sozinho pela assinatura */ });
    if (!S.ready) return;
    if (!S.devOk) return;
    S.save = 'pending'; paintSync();
    clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(saveNow, opts && opts.now ? 10 : 800);
  }
  async function saveNow() {
    if (!S.ready || !S.devOk) return;
    S.save = 'saving'; paintSync();
    try {
      const r = await A.saveConfig(S.cfg, S.ver);
      S.ver = r.version;
      S.save = A.isLocal ? 'local' : 'saved';
    } catch (e) {
      S.save = e.message === 'conflict' ? 'conflict' : 'error';
      S.saveErr = e.message;
    }
    paintSync();
  }
  function paintSync() {
    const el = $('#sync');
    if (!el) return;
    const map = {
      idle: ['', 'Connected'], saved: ['ok', 'All changes saved'], pending: ['wait', 'Unsaved changes'],
      saving: ['wait', 'Saving…'], error: ['bad', 'Save failed. Retry'],
      conflict: ['bad', 'Settings changed elsewhere. Reload the page'], local: ['local', (window.APP_CONFIG || {}).DEMO_DATA ? 'Preview with sample data' : 'Local mode (no Apps Script)']
    };
    let st = S.save;
    if (st === 'idle' || !st) {
      const busy = !S.ready || Object.keys(S.loading || {}).some(k => S.loading[k]);
      st = S.connErr ? 'offline' : busy ? 'connecting' : 'idle';
    }
    map.connecting = ['conn', 'Connecting…'];
    map.offline = ['bad', 'Not connected'];
    map.idle = ['live', 'Connected'];
    const [cls, txt] = map[st] || map.idle;
    el.className = 'sync ' + cls;
    el.textContent = txt;
    el.disabled = S.save !== 'error';
    el.setAttribute('aria-live', 'polite');
  }
  window.addEventListener('pagehide', () => { if (S.save === 'pending') { clearTimeout(S.saveTimer); A.saveConfig(S.cfg, S.ver, true).catch(() => {}); } });
  window.addEventListener('beforeunload', e => { if (S.save === 'pending' || S.save === 'saving') { e.preventDefault(); e.returnValue = ''; } });

  // ================= modal, toast, confirmação =================
  function modal(html, opts) {
    const root = $('#modal-root');
    root.innerHTML = `<div class="scrim" data-act="modal-close"></div><div class="modal ${opts && opts.wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    root.hidden = false;
    const f = root.querySelector('[autofocus]') || root.querySelector('input,button,select,textarea');
    if (f) setTimeout(() => f.focus(), 30);
  }
  function closeModal() { const r = $('#modal-root'); r.hidden = true; r.innerHTML = ''; if (window.Checks) window.Checks.closeLayer(); }
  function toast(msg, bad) {
    const el = $('#toast');
    el.textContent = msg; el.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toast._t); toast._t = setTimeout(() => { el.className = 'toast'; }, 3800);
  }
  function confirmDlg(text, ok, danger) {
    return new Promise(res => {
      modal(`<h2>${esc(text)}</h2><div class="m-actions"><button class="btn" data-act="modal-close">Cancelar</button><button class="btn ${danger ? 'danger' : 'primary'}" id="cfm-ok" autofocus>${esc(ok)}</button></div>`);
      $('#cfm-ok').onclick = () => { closeModal(); res(true); };
      const root = $('#modal-root');
      const obs = new MutationObserver(() => { if (root.hidden) { obs.disconnect(); res(false); } });
      obs.observe(root, { attributes: true });
    });
  }

  // ================= carregamento =================
  async function init() {
    renderShell();
    $('#main').innerHTML = `<div class="state"><div class="spin"></div><p>Loading settings…</p></div>`;
    try {
      const r = await A.loadConfig();
      S.cfg = normConfig(r.config || window.makeDefaultConfig());
      S.ver = r.version || 0;
      // só quem está cadastrado como desenvolvedor vê o modo Developer (Apps Script antigo não manda o campo: libera)
      S.isDev = A.isLocal || r.dev !== false;
      const DEMO = (window.APP_CONFIG || {}).DEMO_DATA;
      if (A.isLocal && DEMO && !S.cfg.lists.owners.rows.length) {
        try { const dj = await (await fetch(DEMO)).json(); if (dj._lists) Object.assign(S.cfg.lists, dj._lists); } catch (e) { /* sem lista de exemplo */ }
      }
      S.ready = true;
    } catch (e) {
      if (e.message === 'login') return renderLogin('email');
      S.connErr = true; paintSync();
      $('#main').innerHTML = `<div class="state"><h2>Could not reach the Apps Script</h2><p>${esc(e.message)}. Check the URL in <code>js/config.js</code> and that the deployment is set to "Anyone".</p><button class="btn primary" data-act="reload">Try again</button></div>`;
      return;
    }
    if (A.devKey && S.isDev) {
      try { await A.checkKey(A.devKey); S.devOk = true; } catch (e) { A.setDevKey(''); }
    }
    if (!S.isDev) { S.devOk = false; S.mode = 'view'; A.setDevKey(''); }
    if (A.isLocal) S.devOk = true;
    const h = location.hash.replace('#', '');
    const saved = A.LS.get('razao.tracker');
    S.tid = T(h) ? h : T(saved) ? saved : trackers()[0].id;
    if (A.LS.get('razao.mode') === 'dev' && S.devOk && S.isDev) S.mode = 'dev';
    render();
  }

  async function ensureData(tid, force) {
    if (!force && (S.data[tid] || S.loading[tid] || S.snap[tid])) return;
    S.loading[tid] = true; S.loadErr[tid] = null; paintSync();
    try {
      const d = await A.loadData(tid);
      d._v = Date.now(); d.notes = d.notes || {};
      const tr = T(tid); d.sources = (d.sources || []).filter(s => !tr || !isIgnored(tr, s.source));
      S.data[tid] = d;
    } catch (e) {
      if (e.message === 'login') { S.loading[tid] = false; return renderLogin('email'); }
      S.loadErr[tid] = e.message;
    }
    S.loading[tid] = false; paintSync();
    if (tid === S.tid) render(); else renderTabs();
    const tr2 = T(tid);
    if (tr2 && S.devOk && window.Hist && S.data[tid]) window.Hist.ensureCurrent(tr2);
  }

  let loginInfo = null, resendAt = 0, resendTimer = null;
  let stopJunk = null;
  function renderLogin(step, email, err) {
    S.ready = false;
    renderShell();
    document.body.dataset.auth = 'out';
    const doms = loginInfo && loginInfo.domains && loginInfo.domains.length ? loginInfo.domains : null;
    const dom = doms ? doms.map(d => '@' + d).join(' or ') : 'company';
    const days = loginInfo && loginInfo.sessionDays ? loginInfo.sessionDays : 180;
    const isCode = step === 'code';
    const errHtml = err ? `<p class="lg-err" role="alert">${esc(err)}</p>` : '';
    const steps = [
      ['Enter your work e-mail', `Use your ${dom} address.`],
      ['Type the 6-digit code', 'We e-mail it to you. It works for 10 minutes.'],
      ['See the trackers', `This browser stays signed in for ${days} days.`]
    ];
    $('#main').innerHTML = `
      <div class="lg">
        <section class="lg-intro">
          <h1>Weekly AR AME and EBs on HOLD, in one place</h1>
          <p>Sign in with your work e-mail. There is no password: a one-time code proves the address is yours.</p>
          <ol class="lg-steps">
            ${steps.map((x, i) => `<li class="${(isCode ? 1 : 0) === i ? 'on' : (isCode && i === 0 ? 'done' : '')}"><span class="lg-n" aria-hidden="true">${isCode && i === 0 ? '✓' : i + 1}</span><span><b>${esc(x[0])}</b><em>${esc(x[1])}</em></span></li>`).join('')}
          </ol>
        </section>
        <section class="lg-card">
          ${isCode ? `
            <h2>Check your inbox</h2>
            <p>We sent a 6-digit code to <b>${esc(email)}</b>.</p>
            <form class="lg-form" id="lg-form" novalidate>
              <label class="fld"><span class="fl">Code</span>
                <input id="lg-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" aria-describedby="lg-help" autofocus></label>
              ${errHtml}
              <button class="btn primary">Sign in</button>
            </form>
            <p class="lg-alt"><button class="link" id="lg-resend" type="button"></button><button class="link" id="lg-back" type="button">Use a different e-mail</button></p>
            <div class="lg-junk" id="lg-help"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17.5v.01"/></svg><span><b>Didn't get it?</b> Look in <b>Junk Email</b>. The e-mail comes from “AME Ledger” and sign-in codes are sometimes flagged as suspicious; marking it as not junk fixes it for next time.</span></div>
            <div id="lg-jd">${window.JunkDemo ? window.JunkDemo.html() : ''}</div>`
          : `
            <h2>Sign in</h2>
            <p>Enter your work e-mail and we'll send you a code.</p>
            <form class="lg-form" id="lg-form" novalidate>
              <label class="fld"><span class="fl">Work e-mail</span>
                <input id="lg-email" type="email" autocomplete="email" value="${esc(email || A.email || '')}" placeholder="name${doms ? '@' + esc(doms[0]) : '@company.com'}" autofocus></label>
              ${errHtml}
              <button class="btn primary">Send me a code</button>
            </form>
            <p class="hint">Only people who were given access can sign in. If you don't have access yet, ask the person who shared this link with you.</p>`}
        </section>
      </div>`;
    const f = $('#lg-form'), btn = f.querySelector('button');
    const ERR = {
      domain: `That address can't be used here. Use your ${dom} e-mail.`,
      not_allowed: 'This e-mail does not have access yet. Ask the person who shared this link with you to add it.',
      too_many: 'Too many attempts. Wait 15 minutes and try again.',
      code_expired: 'This code has expired. Send yourself a new one below.',
      code_wrong: "That code doesn't match. Check the latest e-mail and try again."
    };
    const msg = e => ERR[e.message] || ('Something went wrong (' + e.message + '). Try again in a moment.');
    const send = async (addr) => {
      btn.disabled = true; btn.textContent = 'Sending…';
      try { await A.requestCode(addr); resendAt = Date.now() + 30000; renderLogin('code', addr); }
      catch (e) { renderLogin('email', addr, msg(e)); }
    };
    clearInterval(resendTimer);
    if (stopJunk) { stopJunk(); stopJunk = null; }
    if (isCode) {
      if (window.JunkDemo && $('#lg-jd')) stopJunk = window.JunkDemo.start($('#lg-jd'));
      const code = $('#lg-code');
      const submit = async () => {
        const v = code.value.replace(/\D/g, '');
        if (v.length !== 6) { renderLogin('code', email, 'Type all 6 digits of the code.'); return; }
        btn.disabled = true; btn.textContent = 'Checking…'; code.disabled = true;
        try { await A.verifyCode(email, v); init(); }
        catch (e) { renderLogin('code', email, msg(e)); }
      };
      f.onsubmit = ev => { ev.preventDefault(); submit(); };
      code.addEventListener('input', () => { code.value = code.value.replace(/\D/g, '').slice(0, 6); if (code.value.length === 6) submit(); });
      const rs = $('#lg-resend');
      const tick = () => {
        const left = Math.ceil((resendAt - Date.now()) / 1000);
        rs.disabled = left > 0;
        rs.textContent = left > 0 ? `Send a new code in ${left} s` : 'Send a new code';
        if (left <= 0) clearInterval(resendTimer);
      };
      tick(); resendTimer = setInterval(tick, 1000);
      rs.onclick = () => { if (!rs.disabled) send(email); };
      $('#lg-back').onclick = () => renderLogin('email', email);
    } else {
      f.onsubmit = ev => {
        ev.preventDefault();
        const v = $('#lg-email').value.trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { renderLogin('email', v, 'Enter a full e-mail address, like name@' + (doms ? doms[0] : 'company.com') + '.'); return; }
        send(v);
      };
      if (!loginInfo) A.ping().then(r => {
        if (!(r && r.domains)) return;
        loginInfo = r;
        const el = $('#lg-email'); if (!el) return;
        const v = el.value, pos = el.selectionStart;
        renderLogin('email', v, err);
        const n = $('#lg-email'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) { /* email input */ } }
      }).catch(() => {});
    }
  }

  async function signOut() {
    await A.signOut();
    S.devOk = false; S.mode = 'view'; S.data = {}; S.cache.clear();
    renderLogin('email');
  }

  // ================= casca =================
  function themeBtn() {
    const dark = document.documentElement.dataset.theme === 'dark';
    return `<div class="theme" role="group" aria-label="Theme">
      <button data-act="theme" data-th="light" title="Light theme" class="${dark ? '' : 'on'}" aria-pressed="${!dark}"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/></svg><span>Light</span></button>
      <button data-act="theme" data-th="dark" title="Dark theme" class="${dark ? 'on' : ''}" aria-pressed="${dark}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 9.6A5.6 5.6 0 0 1 6.4 2.5a5.6 5.6 0 1 0 7.1 7.1z"/></svg><span>Dark</span></button>
    </div>`;
  }
  function renderShell() {
    $('#app').innerHTML = `
      <header class="top">
        <div class="brand"><span class="mark" aria-hidden="true"></span><span>AME Ledger</span></div>
        <nav class="trk" id="trk" aria-label="Trackers"></nav>
        <div class="top-r">
          <button class="sync" id="sync" data-act="retry-save" disabled></button>
          ${A.email && !A.isLocal ? `<span class="who" title="Signed in as ${esc(A.email)}">${esc(A.email)}</span><button class="link inv" data-act="signout">Sign out</button>` : ''}
          <button class="qs-b" data-act="qs" title="Search customers, tickets and tabs (Ctrl+K)"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.6"/><path d="M10.4 10.4 14 14"/></svg><span>Search</span><kbd>Ctrl K</kbd></button>
          ${themeBtn()}
          <div class="mode" id="mode-sw" role="group" aria-label="Mode" hidden>
            <button data-act="mode" data-m="view">Reader</button>
            <button data-act="mode" data-m="dev">Developer</button>
          </div>
        </div>
      </header>
      <main id="main"></main>`;
    paintSync();
  }

  /** Tabela pelo id, incluindo as tabelas montadas na hora (ex.: a aba por account owner). */
  function viewOf(t, id) { return (t.views || []).find(x => x.id === id) || (S.virt && S.virt[id]) || null; }
  // ---------- bolinha de status nas abas dos trackers ----------
  // Verde: chegou um arquivo novo desde a última vez que esta pessoa abriu o tracker (some ao abrir).
  // Vermelha: é dia de atualizar e ainda não foi atualizado.
  const seenKey = id => 'razao.seen.' + id;
  function liveMeta(x) { const d = S.live[x.id] || S.data[x.id]; return d && d.meta && d.meta.uploadedAt ? d.meta : null; }
  function markSeen(x) {
    const m = liveMeta(x); if (!m) return;
    if (A.LS.get(seenKey(x.id)) !== m.uploadedAt) A.LS.set(seenKey(x.id), m.uploadedAt);
  }
  function tabDot(x) {
    if (updatePending(x)) return { cls: 'due', label: 'Update pending' };
    const m = liveMeta(x); if (!m) return null;
    const seen = A.LS.get(seenKey(x.id));
    if (!seen) { A.LS.set(seenKey(x.id), m.uploadedAt); return null; } // primeira visita: nada a avisar
    return new Date(m.uploadedAt) > new Date(seen) ? { cls: 'new', label: 'Updated since your last visit' } : null;
  }
  /** Ícone e título da aba do navegador: logo, nome do report aberto e ponto vermelho se houver atualização pendente. */
  // Ícone da aba: o logo parado, com ponto vermelho quando há atualização pendente.
  let favDue = false, favAng = 0, favLink = null;
  const favCv = document.createElement('canvas'); favCv.width = favCv.height = 64;
  function drawFav(ang) {
    const c = favCv.getContext('2d'); if (!c) return;
    c.clearRect(0, 0, 64, 64);
    c.beginPath(); c.arc(32, 32, 30, 0, Math.PI * 2); c.fillStyle = '#000'; c.fill();
    const quad = [['#fff', -90], ['#000', 0], ['#fff', 90], ['#d81e13', 180]];
    quad.forEach(([col, st]) => { const a0 = (st + ang) * Math.PI / 180; c.beginPath(); c.moveTo(32, 32); c.arc(32, 32, 25, a0, a0 + Math.PI / 2); c.closePath(); c.fillStyle = col; c.fill(); });
    c.beginPath(); c.arc(32, 32, 25, 0, Math.PI * 2); c.lineWidth = 3.5; c.strokeStyle = '#fff'; c.stroke();
    if (favDue) { c.beginPath(); c.arc(51, 13, 11, 0, Math.PI * 2); c.fillStyle = '#d81e13'; c.fill(); c.lineWidth = 4; c.strokeStyle = '#fff'; c.stroke(); }
    if (!favLink) { favLink = document.querySelector('link[rel=icon]') || document.createElement('link'); favLink.rel = 'icon'; if (!favLink.parentNode) document.head.appendChild(favLink); }
    favLink.type = 'image/png';
    favLink.href = favCv.toDataURL('image/png');
  }
  function paintFavicon() {
    const t = S.ready && S.tid ? T(S.tid) : null;
    const due = !!(S.ready && trackers().some(x => updatePending(x)));
    const title = (due ? '\u25CF ' : '') + (t ? t.name + ' \u00B7 ' : '') + 'AME Ledger';
    if (document.title !== title) document.title = title;
    if (due !== favDue || !favLink) { favDue = due; drawFav(favAng); }
  }
  function renderTabs() {
    paintFavicon();
    const ms = $('#mode-sw'); if (ms) ms.hidden = !(S.ready && S.isDev);
    if (S.ready && S.devOk && window.Editor && window.Editor.peekAccess) { window.Editor.paintAccDot(); window.Editor.peekAccess(); }
    const el = $('#trk'); if (!el) return;
    const cur = trackers().find(x => x.id === S.tid);
    if (cur && !S.snap[cur.id]) markSeen(cur);
    el.innerHTML = trackers().map(x => {
      const dot = tabDot(x);
      return `
      <button class="trk-b ${x.id === S.tid ? 'on' : ''}" data-act="tracker" data-id="${esc(x.id)}" aria-current="${x.id === S.tid}"${dot ? ` title="${esc(dot.label)}"` : ''}>
        <span class="trk-n">${esc(x.name)}${dot ? `<span class="trk-dot ${dot.cls}" role="img" aria-label="${esc(dot.label)}"></span>` : ''}</span><span class="trk-c">${updatePending(x) ? '<span class="trk-due">Update pending</span>' : dot && dot.cls === 'new' ? '<span class="trk-new">New update</span>' : esc(x.cadence || '')}</span>
      </button>`;
    }).join('');
  }

  function render() {
    if (!S.ready) return;
    const t = T();
    renderTabs();
    $$('.mode button').forEach(b => b.classList.toggle('on', b.dataset.m === S.mode));
    document.body.dataset.mode = S.mode;
    document.body.dataset.auth = 'in';
    ensureData(t.id);
    trackers().forEach(x => { if (x.id !== t.id) ensureData(x.id); });
    if (S.mode === 'dev' && S.devOk) window.Editor.render(t);
    else renderViewer(t);
  }

  // ================= leitura =================
  // ---------- destaques: liga/desliga ----------
  S.ui.hl = (() => { try { return JSON.parse(A.LS.get('razao.hl') || '{}'); } catch (e) { return {}; } })();
  const isDev = () => S.devOk && S.mode === 'dev';
  function hasHl(v) { return v.type === 'pivot' ? (v.pivot.cond || []).length > 0 : (v.cond || []).length > 0; }
  function hlOn(v) { return S.ui.hl[v.id] !== undefined ? S.ui.hl[v.id] : v.condOn !== false; }

  // ---------- dia de atualização ----------
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  /** null quando está em dia; senão, a data em que a atualização era esperada. */
  function updatePending(t) {
    if (t.updateDay === '' || t.updateDay === null || t.updateDay === undefined) return null;
    const d = S.live[t.id] || S.data[t.id];
    if (!d || !d.meta || !d.meta.uploadedAt) return null;
    const now = today();
    const due = new Date(now); due.setDate(now.getDate() - ((now.getDay() - Number(t.updateDay) + 7) % 7));
    const up = new Date(d.meta.uploadedAt);
    const upDay = new Date(up.getFullYear(), up.getMonth(), up.getDate());
    return upDay < due ? due : null;
  }
  function updateBanner(t) {
    const due = updatePending(t);
    if (!due) return '';
    const d = S.live[t.id] || S.data[t.id], isToday = due.getTime() === today().getTime();
    const fmtD = x => x.toLocaleDateString(locale(), { weekday: 'long', month: 'short', day: 'numeric' });
    const up = new Date(d.meta.uploadedAt);
    return `
      <div class="upd" role="status">
        <span class="upd-ic" aria-hidden="true"></span>
        <div class="upd-t">
          <strong>${isToday ? `Today's update is not in yet` : `The update due ${esc(fmtD(due))} is not in yet`}</strong>
          <span>${esc(t.name)} is updated every ${esc(DAYS[Number(t.updateDay)])}. The figures below are from the file uploaded ${esc(fmtD(up))}.</span>
        </div>
        ${isDev() ? `<button class="btn primary sm" data-act="upload">Enviar arquivo do ${esc(t.name)}</button>` : ''}
      </div>`;
  }

  /** Aviso no modo Developer quando uma lista usada nas buscas (ex.: Account owner) está vazia. */
  function listNotice(t) {
    if (!isDev()) return '';
    const ids = [...new Set((t.calcColumns || []).filter(c => c.type === 'lookup' && c.list).map(c => c.list))];
    const empty = ids.filter(id => S.cfg.lists && S.cfg.lists[id] && !(S.cfg.lists[id].rows || []).length);
    if (!empty.length) return '';
    const L = S.cfg.lists[empty[0]];
    return `
      <div class="upd" role="status">
        <span class="upd-ic" aria-hidden="true"></span>
        <div class="upd-t">
          <strong>A lista ${esc(L.name)} está vazia</strong>
          <span>As colunas que buscam nela (por exemplo, o dono de cada conta pelo ${esc(L.key)}) ficam em branco até você importar o arquivo. Isso é feito uma vez só; depois a lista fica salva.</span>
        </div>
        <button class="btn primary sm" data-act="ed" data-kind="list" data-id="${esc(empty[0])}">Importar ${esc(L.name)}</button>
      </div>`;
  }

  function trackerHead(t) {
    const d = S.data[t.id];
    let meta = '';
    if (S.loading[t.id] && !d) meta = 'Loading data…';
    else if (S.loadErr[t.id]) meta = 'Could not load data: ' + S.loadErr[t.id];
    else if (d && d.meta) {
      const cur = S.live[t.id] || d;
      meta = `<span class="t-upd${updatePending(t) ? ' late' : ''}">Last updated <b>${esc(fmtLong(cur.meta.uploadedAt))}</b> <span class="t-ago">${esc(ago(cur.meta.uploadedAt))}</span></span><span class="t-file">File ${esc(cur.meta.fileName)}, ${nInt(cur.meta.rowCount)} rows</span>`;
    }
    else meta = 'No file uploaded yet';
    return `
      <section class="t-head">
        <div class="t-title">
          <h1>${esc(t.name)}</h1>
          <p class="t-blurb">${esc(t.blurb || '')}</p>
        </div>
        <div class="t-meta">
          ${S.mode !== 'dev' ? `<button class="pres-b" data-act="present" title="Presentation mode (P)"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="8.5" rx="1"/><path d="M8 11v2.5M5 14h6"/></svg><span>Present</span></button>` : ''}
          ${S.mode !== 'dev' && window.Hist ? `<div class="t-nav" role="group" aria-label="Show"><button data-act="page" data-p="latest" class="${S.page[t.id] !== 'history' && !S.snap[t.id] ? 'on' : ''}">Latest</button><button data-act="page" data-p="history" class="${S.page[t.id] === 'history' || S.snap[t.id] ? 'on' : ''}">History</button></div>` : ''}
          <p class="t-when">${meta}</p>
          ${isDev() ? `<button class="btn primary" data-act="upload">Enviar arquivo do ${esc(t.name)}</button><button class="btn ghost" data-act="ntf-open">Avisar por e-mail</button>` + (t.suppFiles || []).map(f => `<button class="btn ghost" data-act="supp" data-id="${esc(f.id)}">Enviar ${esc(f.name)}</button>`).join('') : ''}
        </div>
      </section>
      ${S.snap[t.id] && window.Hist ? window.Hist.banner(t) : updateBanner(t)}
      ${window.Notify ? window.Notify.box(t) : ''}
      ${listNotice(t)}`;
  }

  /** Esqueleto de carregamento: blocos no formato dos cartões e da tabela enquanto os dados chegam. */
  function skeleton() {
    const W = [10, 13, 15, 11, 11, 11, 11, 11];
    const row = i => `<div class="sk-row">${W.map((w, j) => `<span class="sk" style="width:${j === 2 ? w - (i * 5) % 7 : w - 3}%"></span>`).join('')}</div>`;
    return `<div class="vb sk-wrap" aria-busy="true" aria-label="Loading data">
      <span class="sk sk-desc"></span>
      <div class="sk-kpis"><div class="sk-main"><span class="sk sk-l"></span><span class="sk sk-big"></span></div>
        <div class="sk-strips">${[0, 1].map(() => '<div class="sk-s"><span class="sk" style="width:22%"></span><span class="sk sk-num"></span></div>').join('')}</div></div>
      <div class="sk-bar"><span class="sk" style="width:104px"></span><span class="sk" style="width:84px"></span><span class="sk" style="width:180px"></span><i></i><span class="sk" style="width:100px"></span><span class="sk" style="width:110px"></span><span class="sk" style="width:110px"></span></div>
      <div class="sk-table"><div class="sk-row sk-head">${W.map(w => `<span class="sk" style="width:${w - 4}%"></span>`).join('')}</div>${Array.from({ length: 8 }, (_, i) => row(i)).join('')}</div>
    </div>`;
  }

  /** Rodapé discreto: de onde vêm os números mostrados na página. */
  function pageFoot(t) {
    const d = S.data[t.id];
    const m = d && d.meta;
    const bits = [];
    if (m) {
      bits.push(`Source <b>${esc(m.fileName || t.name)}</b>`);
      if (m.fileDate) bits.push(`file dated ${esc(new Date(m.fileDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }))}`);
      if (m.uploadedAt) bits.push(`uploaded ${m.by ? 'by ' + esc(m.by) + ' ' : ''}on ${esc(new Date(m.uploadedAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}`);
    }
    const vm = /^(\d{4})\.(\d\d)\.(\d\d)-(\d\d)(\d\d)$/.exec(window.APP_VERSION || '');
    const vd = vm ? new Date(+vm[1], vm[2] - 1, +vm[3], +vm[4], +vm[5]) : null;
    const ver = `<span class="pf-v"${window.APP_VERSION ? ` title="Site version ${esc(window.APP_VERSION)}"` : ''}>AME Ledger${vd ? ', site updated ' + esc(vd.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })) : ''}</span>`;
    return `<footer class="pfoot">${bits.length ? `<span class="pf-src">${bits.join(', ')}</span>` : '<span></span>'}<span class="pf-r"><button class="link pf-k" data-act="keys">Keyboard shortcuts <kbd>?</kbd></button>${ver}</span></footer>`;
  }

  function renderViewer(t) {
    if (window.Hist && S.page[t.id] === 'history' && !S.snap[t.id]) return window.Hist.render(t);
    const views = t.views.filter(v => v.published);
    let v = views.find(x => x.id === S.vid[t.id]) || views[0];
    if (v) S.vid[t.id] = v.id;
    const d = S.data[t.id];
    let body;
    if (!views.length) body = `<div class="state"><h2>No published tables</h2><p>${S.devOk ? 'Build the first one in Developer mode.' : 'The tables for this tracker are still being set up.'}</p>${S.devOk ? '<button class="btn primary" data-act="mode" data-m="dev">Open Developer mode</button>' : ''}</div>`;
    else if (!d) body = skeleton();
    else if (!(d.sources || []).length) body = `<div class="state"><h2>No data yet</h2><p>${S.devOk ? 'Upload the raw ' + esc(t.name) + ' file in Developer mode to fill the tables.' : 'This week\'s file has not been uploaded yet.'}</p>${S.devOk ? '<button class="btn primary" data-act="mode" data-m="dev">Open Developer mode</button>' : ''}</div>`;
    else body = viewShell(t, v, false);
    $('#main').innerHTML = `
      <div class="page">
        ${trackerHead(t)}
        ${views.length > 1 ? `<nav class="vtabs" aria-label="Tabelas">${views.map(x => `<button class="${x.id === (v && v.id) ? 'on' : ''}" data-act="view-tab" data-id="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</nav>` : ''}
        ${body}
        ${pageFoot(t)}
      </div>`;
    if (v && d && (d.sources || []).length) fillView(t, v);
  }

  /** Table skeleton (used in the reader view and in the developer preview). */
  function viewShell(t, v, preview) {
    if (!v) return '';
    const src = srcData(t, v.source);
    if (S.data[t.id] && !src) return `<div class="vb"><div class="state small"><p>The latest file has no <b>${esc(v.source)}</b> sheet. Pick another source sheet or upload a file that has it.</p></div></div>`;
    const meta = metaMap(t, v.source);
    const qfs = (v.viewerFilters || []).filter(c => meta.has(c));
    if (v.type === 'owners') return `
      <div class="vb ow-vb" data-vid="${esc(v.id)}" ${preview ? 'data-preview="1"' : ''}>
        ${v.description ? `<p class="vb-desc">${esc(v.description)}</p>` : ''}
        <div class="ow-root"></div>
      </div>`;
    if (v.type === 'charts' || v.type === 'compare') return `
      <div class="vb ch-vb" data-vid="${esc(v.id)}" ${preview ? 'data-preview="1"' : ''}>
        ${v.description ? `<p class="vb-desc">${esc(v.description)}</p>` : ''}
        ${qfs.length ? `<div class="vb-tools"><div class="qf-row">${qfs.map(c => qfControl(t, v, c, meta)).join('')}</div></div>` : ''}
        <div class="${v.type === 'charts' ? 'ch-root' : 'cp-root ch-root'}"></div>
      </div>`;
    return `
      <div class="vb" data-vid="${esc(v.id)}" ${preview ? 'data-preview="1"' : ''}>
        ${v.description ? `<p class="vb-desc">${esc(v.description)}</p>` : ''}
        <div class="vb-late" hidden></div>
        <div class="vb-kpis"></div>
        <div class="vb-tools">
          <div class="qf-row">
            ${qfs.map(c => qfControl(t, v, c, meta)).join('')}
            <label class="search"><span class="sr">Search</span><input type="search" placeholder="Search this table" data-act="search" value="${esc(S.ui.q[v.id] || '')}"></label>
          </div>
          <div class="tool-btns">
            ${hasHl(v) ? `<button class="hl-sw" data-act="hl" role="switch" aria-checked="${hlOn(v)}"><span class="sw" aria-hidden="true"></span>Highlights</button>` : ''}
            <button class="btn ghost" data-act="copy">Copy for email</button>
            <button class="btn ghost" data-act="export">Download Excel</button>
          </div>
        </div>
        <div class="vb-chg"></div>
        <div class="vb-table"></div>
      </div>`;
  }

  /** Rótulo de uma coluna dentro de uma tabela (usa os cabeçalhos definidos no resumo). */
  function viewLabel(v, col, meta) {
    if (v.type === 'pivot') {
      const a = (v.pivot.attrs || []).find(x => x.col === col && x.label);
      if (a) return a.label;
      if ((v.pivot.labels || {})[col]) return v.pivot.labels[col];
    } else {
      const c = (v.columns || []).find(x => x.col === col && x.label);
      if (c) return c.label;
    }
    return labelOf(meta, col);
  }
  function qfControl(t, v, col, meta) {
    const sel = (S.ui.qf[v.id] || {})[col] || [];
    const base = E.applyFilters(rowsOf(t, v.source), v.filters, v.filterMode, k => (meta.get(k) || {}).type || 'text', refDate(S.data[t.id]));
    const vals = E.distinct(base, col, 400);
    return `
      <details class="qf" data-col="${esc(col)}">
        <summary><span class="qf-l">${esc(viewLabel(v, col, meta))}</span><span class="qf-v">${sel.length ? sel.length === 1 ? esc(sel[0] || E.EMPTY_LABEL) : sel.length + ' selected' : 'All'}</span></summary>
        <div class="qf-pop">
          <input type="search" placeholder="Filter options" data-act="qf-search">
          <div class="qf-list">
            ${vals.map(x => `<label><input type="checkbox" data-act="qf" data-col="${esc(col)}" value="${esc(x.value)}" ${sel.includes(x.value) ? 'checked' : ''}><span>${esc(x.value || E.EMPTY_LABEL)}</span><em>${nInt(x.count)}</em></label>`).join('')}
          </div>
          <button class="btn ghost sm" data-act="qf-clear" data-col="${esc(col)}">Clear</button>
        </div>
      </details>`;
  }

  function fillView(t, v) {
    const root = $(`.vb[data-vid="${CSS.escape(v.id)}"]`);
    if (!root) return;
    if (v.type === 'charts') { if (window.Charts) window.Charts.fill(t, v); return; }
    if (v.type === 'compare') { if (window.Cmp) window.Cmp.fillCompare(t, v); return; }
    if (v.type === 'owners') { if (window.Owners) window.Owners.fill(t, v); return; }
    const chg = root.querySelector('.vb-chg');
    if (chg && window.Cmp) { const h = window.Cmp.strip(t, v); chg.innerHTML = h; chg.hidden = !h; }
    const lt = root.querySelector('.vb-late');
    if (lt && window.Cmp) { const h = window.Cmp.late(t, v); lt.innerHTML = h; lt.hidden = !h; }
    const { rows, typeOf, meta, ref } = viewRows(t, v);
    // indicadores
    const kp = (v.kpis || []).filter(k => k.agg);
    root.querySelector('.vb-kpis').innerHTML = kp.length ? kpiBand(kp, rows, typeOf, meta, ref, v) : '';
    root.querySelector('.vb-kpis').hidden = !kp.length;
    if (kp.length && window.Hist && !S.hist[t.id]) {
      // carrega o histórico uma vez para as mini tendências e redesenha só os indicadores
      window.Hist.list(t).then(() => {
        const r2 = $(`.vb[data-vid="${CSS.escape(v.id)}"] .vb-kpis`);
        if (r2 && S.hist[t.id] && (S.hist[t.id].entries || []).length) { const x = viewRows(t, v); r2.innerHTML = kpiBand(kp, x.rows, x.typeOf, x.meta, x.ref, v); }
      }).catch(() => {});
    }
    root.querySelector('.vb-table').innerHTML = v.type === 'pivot' ? pivotTable(t, v, rows, typeOf, meta) : listTable(t, v, rows, typeOf, meta);
    freeze(root.querySelector('.vb-table'));
  }

  function kpiRaw(k, rows, typeOf, ref, pickSel) {
    let rs = rows;
    if (k.filter && E.isActive(k.filter)) rs = E.applyFilters(rows, [k.filter], 'all', typeOf, ref);
    if (k.pick && pickSel) rs = rs.filter(r => pickSel.includes(r[k.pick] == null ? '' : String(r[k.pick])));
    return { val: E.aggregate(rs, k.agg, k.col), fmt: k.fmt && k.fmt !== 'auto' ? k.fmt : defFmt(typeOf(k.col), k.agg) };
  }
  function kpiValue(k, rows, typeOf, ref, pickSel) { const r = kpiRaw(k, rows, typeOf, ref, pickSel); return fv(r.val, r.fmt, 'number'); }
  function kpiNum(k, rows, typeOf, ref, pickSel) { return `<strong>${esc(kpiValue(k, rows, typeOf, ref, pickSel))}</strong>`; }
  /** Opções do filtro do indicador, na ordem das colunas da tabela quando ela usa a mesma coluna. */
  function kpiOpts(k, rows, v) {
    const vals = E.distinct(rows, k.pick, 200).map(x => x.value);
    const order = v && v.type === 'pivot' && v.pivot && v.pivot.colDim === k.pick ? (v.pivot.colOrder || []) : [];
    const ix = x => { const i = order.indexOf(x); return i < 0 ? 1e6 : i; };
    return vals.sort((a, b) => ix(a) - ix(b) || String(a).localeCompare(String(b), undefined, { numeric: true }));
  }
  function kpiPickNote(sel, opts) {
    if (!sel) return '';
    if (!sel.length) return 'No period selected';
    const nm = sel.map(x => x || E.EMPTY_LABEL);
    if (nm.length <= 3) return nm.length === 1 ? nm[0] : nm.slice(0, -1).join(', ') + ' and ' + nm[nm.length - 1];
    return `${sel.length} of ${opts.length} periods`;
  }
  /** Mini tendência do indicador: primeiro report de cada um dos meses anteriores (até 5) e o valor de agora. */
  function spark(v, i, cur, kind) {
    if (!v || typeof cur !== 'number' || !isFinite(cur)) return '';
    const t = T(), h = S.hist[t.id];
    if (!h || !h.entries || !h.entries.length) return '';
    // com filtros do leitor ligados, o número não é comparável com o histórico
    const qf = S.ui.qf[v.id] || {}, hf = (S.ui.hf || {})[v.id] || {};
    if ((S.ui.q[v.id] || '').trim() || Object.keys(qf).some(c => (qf[c] || []).length) || Object.keys(hf).length) return '';
    const d = S.data[t.id], now = d && d.meta && d.meta.uploadedAt ? new Date(d.meta.uploadedAt) : new Date();
    const curK = now.getFullYear() * 12 + now.getMonth();
    const first = new Map();
    h.entries.forEach(e => { const dt = new Date(e.uploadedAt), k = dt.getFullYear() * 12 + dt.getMonth(); if (k >= curK) return; if (!first.has(k) || new Date(first.get(k).uploadedAt) > dt) first.set(k, e); });
    const id = v.id + '|k' + i, kp = (v.kpis || [])[i] || {};
    // mesmo indicador = mesma posição e mesmo nome (um indicador que mudou de significado não entra na tendência)
    const sameName = x => !kp.label || x.label === kp.label;
    const pts = [...first.keys()].sort((a, b) => a - b).slice(-5).map(k => { const m = (first.get(k).summary || []).find(x => x.id === id && sameName(x)); return m && typeof m.value === 'number' ? { k, v: m.value } : null; }).filter(Boolean);
    if (!pts.length) return '';
    pts.push({ k: curK, v: cur });
    const W = kind === 'big' ? 200 : 64, H = kind === 'big' ? 34 : 18, pad = 3;
    const vs = pts.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
    const xy = pts.map((p, j) => [pad + (W - 2 * pad) * (j / (pts.length - 1)), H - pad - (H - 2 * pad) * ((p.v - lo) / span)]);
    const line = xy.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ');
    const last = xy[xy.length - 1];
    const base = pts[0].v, diff = cur - base, pc = base ? diff / Math.abs(base) : null;
    const mon = k => new Date(Math.floor(k / 12), k % 12, 1).toLocaleDateString('en-US', { month: 'short' });
    const txt = `${diff > 0 ? '▲' : diff < 0 ? '▼' : '='} ${pc !== null && isFinite(pc) ? (Math.abs(pc) * 100).toFixed(1) + '%' : ''} since ${mon(pts[0].k)}`;
    const tip = pts.map(p => `${mon(p.k)}: ${fv(p.v, 'compact', 'number')}`).join(' · ');
    const svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${line}" fill="none" vector-effect="non-scaling-stroke"/><path class="sp-end" d="M${last[0].toFixed(1)} ${last[1].toFixed(1)}h0" vector-effect="non-scaling-stroke"/></svg>`;
    if (kind === 'big') return `<div class="spark big" title="${esc('First report of each month, and now. ' + tip)}">${svg}<span>${esc(mon(pts[0].k))}–${esc(mon(curK))}, ${esc(txt)}</span></div>`;
    return `<span class="spark mini" title="${esc(txt + '. ' + tip)}">${svg}</span>`;
  }
  /** Linhas dos grupos mostrados na tabela (ex.: só as 20 contas do TOP 20), para indicadores com scope 'shown'. */
  function scopeRows(t, v, rows, typeOf) {
    if (!v || v.type !== 'pivot' || !(v.pivot.topN > 0) || !(v.pivot.rows || []).length) return rows;
    const res = E.pivot(rows, v.pivot, { order: orderHints(t, v.source), type: typeOf });
    return [].concat(...res.tree.filter(n => !n.other).map(n => n.rows));
  }
  function kpiBand(kp, rows0, typeOf, meta, ref, v) {
    let shown = null;
    const rowsOf2 = k => k.scope === 'shown' ? (shown = shown || scopeRows(T(), v, rows0, typeOf)) : rows0;
    const [first, ...rest] = kp;
    const rows = rowsOf2(first);
    const sub = k => k.agg === 'count' ? 'Rows' : `${E.AGG_LABEL[k.agg]} of ${labelOf(meta, k.col)}`;
    const canPick = first.pick && meta.has(first.pick) && v;
    const opts = canPick ? kpiOpts(first, rows, v) : [];
    let sel = canPick ? (S.ui.kf || {})[v.id] : null;
    if (sel) { sel = sel.filter(x => opts.includes(x)); if (sel.length === opts.length) sel = null; }
    const pickLabel = canPick ? labelOf(meta, first.pick) : '';
    return `
      <div class="kpi-main${sel ? ' picked' : ''}">
        <div class="kpi-top">
          <span class="kpi-l">${esc(first.label || sub(first))}${sel ? `<em class="kpi-note">${esc(kpiPickNote(sel, opts))}</em>` : ''}</span>
          ${canPick ? `<button class="kpi-f${sel ? ' on' : ''}" data-act="kpi-f" aria-expanded="false" aria-label="Filter by ${esc(pickLabel)}" title="Filter by ${esc(pickLabel)}"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 2h10L7.2 6.6V10L4.8 11V6.6z"/></svg></button>` : ''}
        </div>
        ${kpiNum(first, rows, typeOf, ref, sel, (v ? v.id : '') + ':0')}
        ${!sel ? spark(v, 0, kpiRaw(first, rows, typeOf, ref).val, 'big') : ''}
        ${canPick ? `<div class="kpi-pop" role="dialog" aria-label="Filter by ${esc(pickLabel)}" hidden>
          <span class="kpi-pop-h">${esc(pickLabel)}</span>
          <label class="kp-all"><input type="checkbox" data-act="kpi-all" ${!sel ? 'checked' : ''}><span>All</span></label>
          ${opts.map(x => `<label><input type="checkbox" data-act="kpi-pick" value="${esc(x)}" ${!sel || sel.includes(x) ? 'checked' : ''}><span>${esc(x || E.EMPTY_LABEL)}</span></label>`).join('')}
        </div>` : ''}
      </div>
      ${rest.length ? `<div class="kpi-strips">${rest.map((k, i) => `<div class="kpi-s"><span>${esc(k.label || sub(k))}</span>${spark(v, i + 1, kpiRaw(k, rowsOf2(k), typeOf, ref).val, 'mini')}${kpiNum(k, rowsOf2(k), typeOf, ref, null, (v ? v.id : '') + ':' + (i + 1))}</div>`).join('')}</div>` : ''}`;
  }

  // ---------- tabela de linhas ----------
  function toneOf(v, r, typeOf, ref, col) {
    let cell = '', row = '';
    if (!hlOn(v)) return { cell, row };
    for (const c of (v.cond || [])) {
      if (!E.isActive(c)) continue;
      if (E.test(r[c.col], c, typeOf(c.col), ref)) {
        if (c.target === 'row') row = row || c.tone;
        else if (c.col === col) cell = cell || c.tone;
      }
    }
    return { cell, row };
  }

  /** Colunas fixas ao rolar para o lado: as primeiras colunas de texto (até 3), ou o que estiver definido na tabela. */
  function fzList(v, cols, numeric) {
    if (v.freeze !== undefined && v.freeze !== '' && v.freeze !== null) return Number(v.freeze) || 0;
    let n = 0; while (n < cols.length && n < 3 && !numeric(cols[n])) n++;
    return n;
  }
  function fzPivot(v, lead) {
    if (v.freeze !== undefined && v.freeze !== '' && v.freeze !== null) return Math.min(Number(v.freeze) || 0, lead);
    return Math.min(lead, 3);
  }
  /** Prende as colunas marcadas em data-fz à esquerda (position: sticky), medindo onde cada uma começa. */
  function freeze(box) {
    const tbl = box && box.querySelector('table.grid[data-fz]');
    if (!tbl) return;
    const wrap = tbl.parentElement;
    tbl.querySelectorAll('.fz').forEach(c => { c.classList.remove('fz', 'fz-last'); c.style.left = ''; });
    let n = Number(tbl.dataset.fz) || 0;
    const ref = n && [...(tbl.tBodies[0] ? tbl.tBodies[0].rows : [])].find(r => r.cells.length >= n && ![...r.cells].some(c => c.colSpan > 1));
    if (!ref) return;
    const tb = tbl.getBoundingClientRect(), z = tb.width / (tbl.offsetWidth || tb.width || 1); // z: zoom do modo apresentação
    const rect = c => { const r = c.getBoundingClientRect(); return [(r.left - tb.left) / z, (r.right - tb.left) / z]; };
    const cells = [...ref.cells];
    while (n > 0 && rect(cells[n - 1])[1] > wrap.clientWidth * 0.6) n--;
    if (!n) return;
    const edge = rect(cells[n - 1])[1];
    for (const row of tbl.rows) {
      for (const c of row.cells) {
        const [l, r] = rect(c);
        if (l >= edge - 2) break;
        if (r <= edge + 2) {
          c.classList.add('fz'); c.style.left = Math.round(l) + 'px';
          if (Math.abs(r - edge) <= 2) c.classList.add('fz-last');
        }
      }
    }
    if (!wrap._fz) {
      wrap._fz = true;
      if (window.ResizeObserver) { let w = wrap.clientWidth; new ResizeObserver(() => { if (Math.abs(wrap.clientWidth - w) > 4) { w = wrap.clientWidth; freeze(wrap.parentElement); } }).observe(wrap); }
    }
  }

  function listTable(t, v, rows, typeOf, meta) {
    const cols = (v.columns || []).filter(c => meta.has(c.col));
    if (!cols.length) return `<div class="state small"><p>Choose the columns for this table in the editor.</p></div>`;
    const ref = refDate(S.data[t.id]);
    const usr = S.ui.sort[v.id];
    rows = E.sortRows(rows, usr ? [usr] : v.sort, typeOf);
    const limit = S.ui.limit[v.id] || 300;
    const canNote = S.devOk && !S.snap[t.id];
    const fmtOf = c => c.fmt && c.fmt !== 'auto' ? c.fmt : defFmt(typeOf(c.col));
    const anyTotal = cols.some(c => c.total);

    const cellHtml = (r, c) => {
      const val = r[c.col], type = typeOf(c.col), fmt = fmtOf(c);
      const num = isNum(type, fmt);
      const tone = toneOf(v, r, typeOf, ref, c.col).cell;
      const cls = [num || type === 'date' ? 'num' : '', num && typeof val === 'number' && val < 0 ? 'neg' : '', tone ? 'tone-' + tone : ''];
      if (c.col.startsWith('m:')) {
        const m = t.manualColumns.find(x => 'm:' + x.id === c.col);
        const k = m ? r[m.keyColumn] : null;
        if (canNote && m && k !== null && k !== undefined) return `<td class="note ${cls.join(' ')}" data-act="note" data-m="${esc(m.id)}" data-k="${esc(k)}" tabindex="0" title="Click to edit">${esc(val || '')}</td>`;
        return `<td class="note-ro">${esc(val || '')}</td>`;
      }
      const long = !num && typeof val === 'string' && val.length > 60;
      return `<td class="${cls.join(' ')}${long ? ' long' : ''}"${long ? ` title="${esc(val)}"` : ''}>${esc(fv(val, fmt, type))}</td>`;
    };
    const rowHtml = r => {
      const rt = (v.cond || []).length ? toneOf(v, r, typeOf, ref, null).row : '';
      return `<tr${rt ? ` class="rtone-${rt}"` : ''}>${cols.map(c => cellHtml(r, c)).join('')}</tr>`;
    };
    const totals = rs => cols.map((c, i) => {
      if (c.total) { const s = E.aggregate(rs, 'sum', c.col); return `<td class="num${s < 0 ? ' neg' : ''}">${esc(fv(s, fmtOf(c), 'number'))}</td>`; }
      return '<td></td>';
    });

    let body = '', shown = 0;
    if (v.groupBy && meta.has(v.groupBy)) {
      const groups = new Map();
      for (const r of rows) { const k = E.keyOf(r[v.groupBy]); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
      const order = E.orderValues([...groups.keys()], orderHints(t, v.source)[v.groupBy], typeOf(v.groupBy));
      for (const g of order) {
        const rs = groups.get(g);
        const ck = v.id + '|' + g, closed = S.ui.collapsed[ck];
        const tds = totals(rs);
        tds[0] = `<td class="g-l"><button class="g-t" data-act="collapse" data-k="${esc(ck)}" aria-expanded="${!closed}">${esc(g)}</button><span class="g-n">${nInt(rs.length)}</span></td>`;
                body += `<tr class="grp">${tds.join('')}</tr>`;
        if (closed) continue;
        for (const r of rs) { if (shown >= limit) break; body += rowHtml(r); shown++; }
        if (shown >= limit) break;
      }
    } else {
      for (const r of rows) { if (shown >= limit) break; body += rowHtml(r); shown++; }
    }
    const sortMark = c => {
      const s = usr || (v.sort || [])[0];
      if (!s || s.col !== c.col) return '';
      return s.dir === 'desc' ? ' <span class="sm-ar" aria-label="decrescente">↓</span>' : ' <span class="sm-ar" aria-label="crescente">↑</span>';
    };
    let foot = '';
    if (anyTotal) { const tds = totals(rows); if (!cols[0].total) tds[0] = '<td class="t-l">Total</td>'; foot = `<tfoot><tr>${tds.join('')}</tr></tfoot>`; }
    const more = rows.length > shown && !(v.groupBy && Object.keys(S.ui.collapsed).some(k => k.startsWith(v.id + '|')))
      ? `<div class="more"><span>Showing ${nInt(shown)} of ${nInt(rows.length)} rows ${hfNote(v)}</span><button class="btn ghost sm" data-act="more">Show 500 more</button></div>`
      : `<div class="more"><span>${nInt(rows.length)} rows ${hfNote(v)}</span></div>`;
    return `
      <div class="tbl-wrap"><table class="grid" data-fz="${fzList(v, cols, c => isNum(typeOf(c.col), fmtOf(c)) || typeOf(c.col) === 'date')}">
        <thead><tr>${cols.map(c => { const lb = c.label || labelOf(meta, c.col), ed = 'lc:' + c.col; return `<th class="${isNum(typeOf(c.col), fmtOf(c)) || typeOf(c.col) === 'date' ? 'num' : ''}" data-ed="${esc(ed)}"${wStyle(v, ed)}><div class="th-in"><button data-act="sort" data-col="${esc(c.col)}"><span class="th-l">${esc(lb)}</span>${sortMark(c)}</button>${hfBtn(v, c.col, lb)}</div></th>`; }).join('')}</tr></thead>
        <tbody>${body || `<tr><td colspan="${cols.length}" class="empty">No rows match the filters.</td></tr>`}</tbody>
        ${foot}
      </table></div>${more}`;
  }

  // ---------- tabela resumo ----------
  function attrVal(rows, col) {
    const m = new Map(); let best = null, n = 0;
    for (const r of rows) { const x = r[col]; if (E.isBlank(x)) continue; const k = String(x); const c = (m.get(k) || 0) + 1; m.set(k, c); if (c > n) { n = c; best = x; } }
    return best;
  }
  /** Tudo que a tela e a exportação precisam saber sobre um resumo. */
  function pivotSpec(t, v, rows, typeOf, meta) {
    const p = v.pivot;
    const res = E.pivot(rows, p, { order: orderHints(t, v.source), type: typeOf });
    const ms = res.measures;
    // filtros e ordenação escolhidos pelo leitor no cabeçalho
    const hf = hfOf(v), gkeys = Object.keys(hf).filter(k => k.startsWith('v:')), ps = S.ui.psort[v.id];
    const nodeVal = (n, key) => {
      if (key.startsWith('v:')) { const [ck, mi] = key.slice(2).split('|'); const m = ms[+mi]; if (!m) return null; return !n.cells['#|' + ck] && m.agg !== 'count' ? null : n.cells[mi + '|' + ck]; }
      const di = res.dims.indexOf(key);
      if (di >= 0) return n.vals ? n.vals[di] : (di === 0 ? n.label : null);
      return attrVal(n.rows, key);
    };
    if (gkeys.length || ps) {
      let nodes = res.tree.filter(n => !(gkeys.length && n.other));
      if (gkeys.length) nodes = nodes.filter(n => n.other || gkeys.every(k => numTest(nodeVal(n, k), hf[k])));
      if (ps) {
        const ty = ps.key.startsWith('v:') ? 'number' : typeOf(ps.key);
        nodes = nodes.slice().sort((a, b) => { if (a.other) return 1; if (b.other) return -1; const c = E.cmp(nodeVal(a, ps.key), nodeVal(b, ps.key), ty); return ps.dir === 'desc' ? -c : c; });
      }
      res.tree = nodes;
      if (gkeys.length) {
        const rs = [].concat(...nodes.map(n => n.rows));
        res.total = E.pivot(rs, Object.assign({}, p, { topN: 0 }), { order: orderHints(t, v.source), type: typeOf }).total;
        res.count = rs.length; res.cut = true;
      }
    }
    const labels = p.labels || {};
    const L = col => labels[col] || labelOf(meta, col);
    const flat = p.layout === 'flat';
    const attrs = flat ? (p.attrs || []).filter(x => x.col && meta.has(x.col)) : [];
    const spec = {
      p, res, ms, flat, L,
      before: attrs.filter(x => !x.pos || x.pos === 'before'), middle: attrs.filter(x => x.pos === 'middle'), after: attrs.filter(x => x.pos === 'after'),
      colKeys: res.colDim ? res.colValues.concat(['*']) : ['*'],
      totalLabel: p.totalLabel || 'Total',
      totalRow: p.totalRow || 'all',
      mFmt: m => m.fmt && m.fmt !== 'auto' ? m.fmt : defFmt(typeOf(m.col), m.agg),
      mLabel: m => m.label || ((m.agg === 'count' ? 'Rows' : E.AGG_LABEL[m.agg] + ' of ' + labelOf(meta, m.col)) + ({ pctGrand: ' (% of grand total)', pctRow: ' (% of row)', pctCol: ' (% of column)' }[m.show] || '')),
      attrText: (n, a) => { const x = attrVal(n.rows, a.col); return fv(x, a.fmt && a.fmt !== 'auto' ? a.fmt : (typeOf(a.col) === 'number' ? 'int' : 'auto'), typeOf(a.col)); },
      attrNum: a => typeOf(a.col) === 'number',
      attrCtr: a => typeOf(a.col) === 'number' || typeOf(a.col) === 'date',
      tone: (val, ck) => {
        if (!hlOn(v)) return '';
        for (const c of (p.cond || [])) {
          if (!c.cv || !E.isActive({ col: 'x', op: c.op, v: c.v, v2: c.v2 })) continue;
          const hit = c.cv === '*' ? ck !== '*' : c.cv === '__total' ? ck === '*' : String(ck).toLowerCase() === String(c.cv).toLowerCase();
          if (hit && E.test(val, c, 'number', today())) return c.tone;
        }
        return '';
      }
    };
    /** "Mostrar valores como" (como no Excel): % do total geral, da linha ou da coluna. */
    spec.disp = (n, mi, ck, val) => {
      const m = ms[mi];
      if (!m || !m.show) return { v: val, fmt: spec.mFmt(m) };
      const base = m.show === 'pctGrand' ? res.total[mi + '|*'] : m.show === 'pctRow' ? (n.cells || {})[mi + '|*'] : res.total[mi + '|' + ck];
      return { v: base && typeof val === 'number' ? val / base * 100 : null, fmt: 'pct' };
    };
    spec.valHead = ck => ck === '*' ? spec.totalLabel : ((p.colLabels || {})[ck] || ck);
    return spec;
  }

  /** Célula de coluna de informação; colunas manuais (ex.: Comments) ficam editáveis. */
  function attrTd(t, sp, n, a, X) {
    if (n.other) return '<td></td>';
    if (a.col.startsWith('m:')) {
      const m = t.manualColumns.find(x => 'm:' + x.id === a.col);
      const k = m ? attrVal(n.rows, m.keyColumn) : null;
      const val = attrVal(n.rows, a.col) || '';
      if (S.devOk && !S.snap[t.id] && m && k !== null) return `<td class="note" data-act="note" data-m="${esc(m.id)}" data-k="${esc(k)}" tabindex="0" title="Click to edit">${esc(val)}</td>`;
      return `<td class="note-ro">${esc(val)}</td>`;
    }
    const txt = sp.attrText(n, a);
    return `<td class="${sp.attrCtr(a) ? 'num' : 'txt'}"${txt.length > 34 ? ` title="${esc(txt)}"` : ''}>${X ? X.attr(n, a, esc(txt)) : esc(txt)}</td>`;
  }

  function pivotTable(t, v, rows, typeOf, meta) {
    const p = v.pivot;
    if (!(p.rows || []).filter(Boolean).length) return `<div class="state small"><p>Choose at least one column to group rows by.</p></div>`;
    const sp = pivotSpec(t, v, rows, typeOf, meta);
    const { res, ms, colKeys, flat } = sp;
    const flatNodes = [];
    S.pivots[v.id] = flatNodes;

    let max = 0;
    const leafLevel = flat ? 0 : res.dims.length - 1;
    const walkMax = ns => ns.forEach(n => { if (n.level === leafLevel || n.other) { ms.forEach((m, mi) => res.colValues.forEach(cv => { if (cv !== null) { const x = n.cells[mi + '|' + cv] || 0; if (x > max) max = x; } })); } if (n.children) walkMax(n.children); });
    if (p.heat && res.colDim) walkMax(res.tree);

    const cell = (n, idx, mi, ck, isTotal) => {
      const m = ms[mi];
      const cnt = n.cells['#|' + ck];
      const val = n.cells[mi + '|' + ck];
      if (isTotal && sp.totalRow === 'grand' && ck !== '*') return '<td class="num"></td>';
      if (!cnt && m.agg !== 'count') return `<td class="num nil"></td>`;
      let style = '';
      if (p.heat && res.colDim && ck !== '*' && max > 0 && (n.level === leafLevel || n.other)) {
        const a = Math.min(1, Math.max(0, val || 0) / max);
        if (a > 0.02) style = ` style="--h:${(a * 0.55).toFixed(3)}"`;
      }
      const tone = isTotal ? '' : sp.tone(val, ck); // a linha de total nunca é pintada
      const neg = typeof val === 'number' && val < 0;
      const d = sp.disp(n, mi, ck, val);
      return `<td class="num${neg ? ' neg' : ''}${ck === '*' && res.colDim ? ' tot' : ''}${style ? ' heat' : ''}${tone ? ' tone-' + tone : ''}"${style}><button class="drill" data-act="drill" data-i="${idx}" data-c="${esc(ck)}">${esc(fv(d.v, d.fmt, 'number'))}</button></td>`;
    };
    const valueCells = (n, idx, isTotal) => { const tds = []; colKeys.forEach(ck => ms.forEach((m, mi) => tds.push(cell(n, idx, mi, ck, isTotal)))); return tds.join(''); };

    // cabeçalho
    const two = res.colDim && ms.length > 1;
    const rs = two ? ' rowspan="2"' : '';
    let valHead1, valHead2 = '';
    if (two) {
      valHead1 = colKeys.map(ck => `<th colspan="${ms.length}" class="num grp-h${ck === '*' ? ' tot' : ''}" data-ed="${ck === '*' ? 'tot' : 'cv:' + esc(ck)}"><div class="th-in"><span class="th-l">${esc(sp.valHead(ck))}</span></div></th>`).join('');
      valHead2 = `<tr>${colKeys.map(ck => ms.map((m, mi) => hth(v, 'v:' + ck + '|' + mi, sp.mLabel(m), 'num' + (ck === '*' ? ' tot' : ''), '', 'm:' + mi)).join('')).join('')}</tr>`;
    } else if (res.colDim) {
      valHead1 = colKeys.map(ck => hth(v, 'v:' + ck + '|0', sp.valHead(ck), 'num' + (ck === '*' ? ' tot' : ''), '', ck === '*' ? 'tot' : 'cv:' + ck)).join('');
    } else {
      valHead1 = ms.map((m, mi) => hth(v, 'v:*|' + mi, sp.mLabel(m), 'num', '', 'm:' + mi)).join('');
    }
    let head, body = '', foot = '';
    if (flat) {
      const ah = a => hth(v, a.col, a.label || sp.L(a.col), sp.attrCtr(a) ? 'num' : '', rs, 'attr:' + a.col);
      const X = window.Cmp ? window.Cmp.extras(t, v, sp) : null;
      head = `<tr>${sp.before.map(ah).join('')}${res.dims.map(d => hth(v, d, sp.L(d), '', rs, 'dim:' + d)).join('')}${sp.middle.map(ah).join('')}${valHead1}${X ? X.head(rs) : ''}${sp.after.map(ah).join('')}</tr>${valHead2}`;
      let rank = 0;
      res.tree.forEach(n => {
        const idx = flatNodes.push(n) - 1;
        const dimTds = n.other ? `<td colspan="${res.dims.length}"><em>${esc(n.label)}</em></td>` : n.vals.map((x, di) => `<td class="txt"${String(x).length > 34 ? ` title="${esc(x)}"` : ''}>${X ? X.dim(n, res.dims[di], x) : esc(x)}</td>`).join('');
        body += `<tr>${sp.before.map(a => attrTd(t, sp, n, a, X)).join('')}${dimTds}${sp.middle.map(a => attrTd(t, sp, n, a, X)).join('')}${valueCells(n, idx, false)}${X ? X.cells(n, n.other ? -1 : rank++) : ''}${sp.after.map(a => attrTd(t, sp, n, a, X)).join('')}</tr>`;
      });
      if (sp.totalRow !== 'none') {
        const totIdx = flatNodes.push({ label: 'Total', rows: [].concat(...res.tree.map(n => n.rows)), cells: res.total, path: [] }) - 1;
        const lead = sp.before.length + res.dims.length + sp.middle.length;
        foot = `<tfoot><tr><td colspan="${lead}" class="t-l">Total</td>${valueCells({ cells: res.total, level: -1 }, totIdx, true)}${X ? X.foot() : ''}${sp.after.map(() => '<td></td>').join('')}</tr></tfoot>`;
      }
    } else {
      const dimHead = res.dims.map(d => sp.L(d)).join(' › ');
      head = `<tr><th${rs} class="p-l">${esc(dimHead)}${res.colDim && !two ? `<span class="p-sub">${esc(sp.mLabel(ms[0]))} by ${esc(sp.L(res.colDim))}</span>` : ''}</th>${valHead1}</tr>${valHead2}`;
      const walk = nodes => nodes.forEach(n => {
        const idx = flatNodes.push(n) - 1;
        const hasKids = n.children && n.children.length;
        const ck = v.id + '|p|' + (n.path ? n.path.map(x => x[1]).join('›') : n.label);
        const closed = S.ui.collapsed[ck];
        const label = hasKids ? `<button class="g-t" data-act="collapse" data-k="${esc(ck)}" aria-expanded="${!closed}">${esc(n.label)}</button>` : `<span>${esc(n.label)}</span>`;
        body += `<tr class="lv${n.level}${hasKids ? ' parent' : ''}"><th scope="row" class="p-l" style="--lv:${n.level}">${label}</th>${valueCells(n, idx, false)}</tr>`;
        if (hasKids && !closed) walk(n.children);
      });
      walk(res.tree);
      if (sp.totalRow !== 'none') {
        const totIdx = flatNodes.push({ label: 'Total', rows, cells: res.total, path: [] }) - 1;
        foot = `<tfoot><tr><th scope="row" class="p-l">Total</th>${valueCells({ cells: res.total, level: -1 }, totIdx, true)}</tr></tfoot>`;
      }
    }
    const groups = res.tree.filter(n => !n.other).length;
    return `
      <div class="tbl-wrap"><table class="grid pivot${flat ? ' flat' : ''}${p.heat ? ' heatmap' : ''}" data-fz="${fzPivot(v, flat ? sp.before.length + res.dims.length + sp.middle.length : 1)}">
        <thead>${head}</thead>
        <tbody>${body || `<tr><td colspan="99" class="empty">No rows match the filters.</td></tr>`}</tbody>
        ${foot}
      </table></div>
      <div class="more"><span>${res.cut ? `${nInt(groups)} groups shown, ${nInt(res.count)} of ${nInt(rows.length)} rows.` : `${nInt(rows.length)} rows grouped.`} Click any value to see the rows behind it. ${hfNote(v)}</span></div>`;
  }

  function openDrill(t, v, idx, ck) {
    const node = (S.pivots[v.id] || [])[+idx];
    if (!node) return;
    const meta = metaMap(t, v.source);
    const typeOf = k => (meta.get(k) || {}).type || 'text';
    let rows = node.rows;
    if (v.pivot.colDim && ck !== '*') rows = rows.filter(r => E.keyOf(r[v.pivot.colDim]) === ck);
    let cols = (v.pivot.detail || []).filter(c => meta.has(c));
    if (!cols.length) {
      cols = (v.pivot.rows || []).concat(v.pivot.colDim ? [v.pivot.colDim] : [], v.pivot.measures.map(m => m.col)).filter(c => c && meta.has(c));
      columnsOf(t, v.source).forEach(c => { if (cols.length < 9 && !cols.includes(c.key) && c.kind === 'raw') cols.push(c.key); });
    }
    const title = (node.path && node.path.length ? node.path.map(x => x[1]).join(' › ') : node.label) + (ck !== '*' && v.pivot.colDim ? ' › ' + ck : '');
    const shown = rows.slice(0, 1000);
    modal(`
      <div class="m-head"><h2>${esc(title)}</h2><button class="x" data-act="modal-close" aria-label="Close">×</button></div>
      <p class="m-sub">${nInt(rows.length)} rows${rows.length > 1000 ? ', showing the first 1,000' : ''}</p>
      <div class="tbl-wrap m-tbl"><table class="grid">
        <thead><tr>${cols.map(c => `<th class="${typeOf(c) === 'number' || typeOf(c) === 'date' ? 'num' : ''}">${esc(labelOf(meta, c))}</th>`).join('')}</tr></thead>
        <tbody>${shown.map(r => `<tr>${cols.map(c => { const ty = typeOf(c), x = r[c]; return `<td class="${ty === 'number' || ty === 'date' ? 'num' : ''}${typeof x === 'number' && x < 0 ? ' neg' : ''}">${esc(fv(x, 'auto', ty))}</td>`; }).join('')}</tr>`).join('')}</tbody>
      </table></div>`, { wide: true });
  }

  // ---------- edição de notas ----------
  function editNote(td) {
    if (td.querySelector('input,select')) return;
    const t = T(), m = t.manualColumns.find(x => x.id === td.dataset.m);
    if (!m) return;
    const k = td.dataset.k, old = td.textContent;
    const opts = String(m.options || '').split(',').map(s => s.trim()).filter(Boolean);
    td.innerHTML = m.type === 'select' && opts.length
      ? `<select class="note-in"><option value=""></option>${opts.map(o => `<option ${o === old ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`
      : `<input class="note-in" value="${esc(old)}">`;
    const inp = td.firstElementChild;
    inp.focus();
    let done = false;
    const finish = async (save) => {
      if (done) return; done = true;
      const val = save ? inp.value.trim() : old;
      td.textContent = val;
      if (!save || val === old) return;
      const d = S.data[t.id];
      (d.notes[m.id] = d.notes[m.id] || {})[k] = val;
      if (!val) delete d.notes[m.id][k];
      d._nv = (d._nv || 0) + 1;
      td.classList.add('saving');
      try { await A.saveNote(t.id, m.id, k, val); td.classList.remove('saving'); }
      catch (e) { td.classList.remove('saving'); td.classList.add('err'); toast('Could not save the note: ' + e.message, true); }
    };
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } if (e.key === 'Escape') finish(false); });
    if (inp.tagName === 'SELECT') inp.addEventListener('change', () => inp.blur());
  }

  // ---------- janela de filtro da coluna ----------
  function closeHf() { const p = $('#hf-pop'); if (p) p.remove(); S.hfAnchor = null; }
  /** Posiciona a janela de filtro junto ao botão; fecha se o botão saiu da tela. */
  function placeHf() {
    const pop = $('#hf-pop'), btn = S.hfAnchor;
    if (!pop || !btn) return;
    if (!btn.isConnected) return closeHf();
    const r = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    if (r.bottom < 0 || r.top > window.innerHeight) return closeHf();
    const left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
  }
  function openHf(btn, t, v, key) {
    closeHf();
    const { meta, typeOf } = viewRows(t, v, true, key);
    const group = key.startsWith('v:');
    const type = group ? 'number' : typeOf(key);
    const numeric = type === 'number';
    const cur = hfOf(v)[key];
    const th = btn.closest('th');
    const label = th ? th.textContent.trim() : key;
    let body;
    if (numeric) {
      const op = cur && cur.type === 'num' ? cur.op : 'all';
      const val = cur && cur.v !== undefined ? cur.v : '';
      const opt = (o, l, withVal) => `<label class="hf-opt"><input type="radio" name="hf-op" value="${o}"${op === o ? ' checked' : ''}><span>${l}</span>${withVal ? `<input type="number" step="any" class="hf-v" data-for="${o}" value="${op === o ? esc(val) : ''}">` : ''}</label>`;
      body = `<div class="hf-ops">${opt('all', 'Show all')}${opt('nonblank', 'Has a value')}${opt('blank', 'Is blank')}${opt('gt', 'Greater than', true)}${opt('lt', 'Less than', true)}${opt('eq', 'Equals', true)}</div>`;
    } else {
      const { rows } = viewRows(t, v, true, key);
      const vals = E.distinct(rows, key, 2000).map(x => ({ value: blankKey(x.value), count: x.count }));
      const sel = cur && cur.type === 'in' ? new Set(cur.vals) : null;
      if (sel) sel.forEach(x => { if (!vals.some(y => y.value === x)) vals.push({ value: x, count: 0 }); });
      vals.sort((a, b) => (a.value === '' ? 1 : b.value === '' ? -1 : E.cmp(a.value, b.value, type)));
      body = `<input type="search" class="hf-q" placeholder="Search" aria-label="Search values">
        <label class="hf-all"><input type="checkbox" class="hf-allbox"${!sel ? ' checked' : ''}><span>(Select all)</span></label>
        <div class="hf-list">${vals.map(x => `<label><input type="checkbox" value="${esc(x.value)}"${!sel || sel.has(x.value) ? ' checked' : ''}><span>${esc(x.value === '' ? '(Blanks)' : type === 'date' ? fv(x.value, 'date', 'date') : x.value)}</span><em>${nInt(x.count)}</em></label>`).join('')}</div>`;
    }
    const pop = document.createElement('div');
    pop.id = 'hf-pop'; pop.className = 'hf-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Filter ' + label);
    pop.innerHTML = `
      <div class="hf-sort">
        <button data-hf="asc">${numeric ? 'Sort smallest to largest' : 'Sort A to Z'}</button>
        <button data-hf="desc">${numeric ? 'Sort largest to smallest' : 'Sort Z to A'}</button>
      </div>
      ${body}
      <div class="hf-actions"><button class="btn ghost sm" data-hf="clear"${cur ? '' : ' disabled'}>Clear filter</button><button class="btn primary sm" data-hf="ok">OK</button></div>`;
    document.body.appendChild(pop);
    S.hfAnchor = btn;
    placeHf();
    const q = pop.querySelector('.hf-q, .hf-v, input');
    if (q) q.focus({ preventScroll: true });
    const boxes = () => [...pop.querySelectorAll('.hf-list input[type=checkbox]')];
    const allBox = pop.querySelector('.hf-allbox');
    if (allBox) {
      allBox.onchange = () => boxes().forEach(b => { if (!b.closest('label').hidden) b.checked = allBox.checked; });
      pop.querySelector('.hf-list').onchange = () => { allBox.checked = boxes().every(b => b.checked); };
      pop.querySelector('.hf-q').oninput = e => { const s2 = e.target.value.toLowerCase(); boxes().forEach(b => { b.closest('label').hidden = !b.closest('label').textContent.toLowerCase().includes(s2); }); };
    }
    pop.querySelectorAll('.hf-v').forEach(i => i.addEventListener('focus', () => { const rb = pop.querySelector(`input[name=hf-op][value="${i.dataset.for}"]`); if (rb) rb.checked = true; }));
    const done = () => { closeHf(); S.ui.limit[v.id] = 300; fillView(t, v); };
    pop.addEventListener('click', e => {
      const b = e.target.closest('[data-hf]'); if (!b) return;
      const a = b.dataset.hf, map = S.ui.hf[v.id] = S.ui.hf[v.id] || {};
      if (a === 'asc' || a === 'desc') {
        if (v.type === 'list') S.ui.sort[v.id] = { col: key, dir: a }; else S.ui.psort[v.id] = { key, dir: a };
        return done();
      }
      if (a === 'clear') { delete map[key]; return done(); }
      if (numeric) {
        const op = (pop.querySelector('input[name=hf-op]:checked') || {}).value || 'all';
        const vi = pop.querySelector(`.hf-v[data-for="${op}"]`);
        if (op === 'all') delete map[key];
        else if (vi && vi.value === '') { vi.focus(); return; }
        else map[key] = { type: 'num', op, v: vi ? vi.value : '' };
      } else {
        const all = boxes(), on = all.filter(x => x.checked).map(x => x.value);
        if (on.length === all.length) delete map[key]; else map[key] = { type: 'in', vals: on };
      }
      done();
    });
    pop.addEventListener('keydown', e => { if (e.key === 'Escape') { closeHf(); btn.focus(); } if (e.key === 'Enter' && e.target.matches('input:not([type=checkbox])')) { e.preventDefault(); pop.querySelector('[data-hf=ok]').click(); } });
  }

  // ================= exportação =================
  /** Neutral model of the current table: used by Excel export and "Copy for email". */
  function exportModel(t, v) {
    const { rows, typeOf, meta } = viewRows(t, v);
    if (v.type === 'list') {
      const cols = v.columns.filter(c => meta.has(c.col));
      const usr = S.ui.sort[v.id];
      const sorted = E.sortRows(rows, usr ? [usr] : v.sort, typeOf);
      const fmtOf = c => c.fmt && c.fmt !== 'auto' ? c.fmt : defFmt(typeOf(c.col));
      const refD = refDate(S.data[t.id]);
      const mk = (r, c) => { const x = r[c.col]; const ty = typeOf(c.col); const tn = toneOf(v, r, typeOf, refD, c.col); return { raw: x, text: fv(x, fmtOf(c), ty), num: isNum(ty, fmtOf(c)), date: ty === 'date', fmt: fmtOf(c), tone: tn.cell || tn.row }; };
      const out = [];
      const totalRow = rs => cols.map((c, i) => c.total ? (s => ({ raw: s, text: fv(s, fmtOf(c), 'number'), num: true, fmt: fmtOf(c) }))(E.aggregate(rs, 'sum', c.col)) : { raw: '', text: '' });
      if (v.groupBy && meta.has(v.groupBy)) {
        const groups = new Map();
        for (const r of sorted) { const k = E.keyOf(r[v.groupBy]); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
        E.orderValues([...groups.keys()], orderHints(t, v.source)[v.groupBy], typeOf(v.groupBy)).forEach(g => {
          const rs = groups.get(g), cells = totalRow(rs);
          cells[0] = { raw: g + ' (' + rs.length + ')', text: g + ' (' + rs.length + ')' };
          out.push({ kind: 'group', cells });
          rs.forEach(r => out.push({ kind: 'row', cells: cols.map(c => mk(r, c)) }));
        });
      } else sorted.forEach(r => out.push({ kind: 'row', cells: cols.map(c => mk(r, c)) }));
      if (cols.some(c => c.total)) { const cells = totalRow(rows); if (!cols[0].total) cells[0] = { raw: 'Total', text: 'Total' }; out.push({ kind: 'total', cells }); }
      return { headers: cols.map(c => c.label || labelOf(meta, c.col)), rows: out };
    }
    const sp = pivotSpec(t, v, rows, typeOf, meta);
    const { res, ms, colKeys, flat } = sp;
    const valHeads = [];
    colKeys.forEach(ck => ms.forEach(m => valHeads.push(res.colDim ? sp.valHead(ck) + (ms.length > 1 ? ' › ' + sp.mLabel(m) : '') : sp.mLabel(m))));
    const cellsOf = (n, isTotal) => { const cs = []; colKeys.forEach(ck => ms.forEach((m, mi) => {
      const val = n.cells[mi + '|' + ck];
      const empty = (!n.cells['#|' + ck] && m.agg !== 'count') || (isTotal && sp.totalRow === 'grand' && ck !== '*');
      const dd = empty ? null : sp.disp(n, mi, ck, val);
      cs.push(empty ? { raw: '', text: '', num: true } : { raw: dd.v, text: fv(dd.v, dd.fmt, 'number'), num: true, fmt: dd.fmt, tone: isTotal ? '' : sp.tone(val, ck), bold: ck === '*' });
    })); return cs; };
    const out = [];
    let headers;
    if (flat) {
      const X = window.Cmp ? window.Cmp.extras(t, v, sp) : null;
      headers = sp.before.map(a => a.label || sp.L(a.col)).concat(res.dims.map(d => sp.L(d)), sp.middle.map(a => a.label || sp.L(a.col)), valHeads, X ? X.exportHead() : [], sp.after.map(a => a.label || sp.L(a.col)));
      let rank = 0;
      res.tree.forEach(n => {
        const txt = x => ({ raw: x, text: x });
        const dimCells = n.other ? [txt(n.label)].concat(res.dims.slice(1).map(() => txt(''))) : n.vals.map(txt);
        const at = a => n.other ? txt('') : (sp.attrNum(a) ? { raw: attrVal(n.rows, a.col), text: sp.attrText(n, a), num: true, fmt: a.fmt && a.fmt !== 'auto' ? a.fmt : 'int' } : txt(sp.attrText(n, a)));
        out.push({ kind: 'row', cells: sp.before.map(at).concat(dimCells, sp.middle.map(at), cellsOf(n, false), X ? X.exportCells(n, n.other ? -1 : rank++) : [], sp.after.map(at)) });
      });
      if (sp.totalRow !== 'none') {
        const lead = sp.before.length + res.dims.length + sp.middle.length;
        const cells = [{ raw: 'Total', text: 'Total' }].concat(Array.from({ length: lead - 1 }, () => ({ raw: '', text: '' })), cellsOf({ cells: res.total }, true), X && X.n ? [{ raw: '', text: '' }, { raw: '', text: '' }] : [], sp.after.map(() => ({ raw: '', text: '' })));
        out.push({ kind: 'total', cells });
      }
    } else {
      headers = [res.dims.map(d => sp.L(d)).join(' › ')].concat(valHeads);
      const walk = ns => ns.forEach(n => {
        out.push({ kind: n.children && n.children.length ? 'group' : 'row', level: n.level, cells: [{ raw: '  '.repeat(n.level) + n.label, text: n.label }].concat(cellsOf(n, false)) });
        if (n.children) walk(n.children);
      });
      walk(res.tree);
      if (sp.totalRow !== 'none') out.push({ kind: 'total', cells: [{ raw: 'Total', text: 'Total' }].concat(cellsOf({ cells: res.total }, true)) });
    }
    return { headers, rows: out };
  }

  // ---------- Excel formatado (ExcelJS, carregado só quando alguém baixa) ----------
  const EXCELJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
  let exceljsP = null;
  function loadExcelJS() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    if (!exceljsP) exceljsP = new Promise((ok, bad) => {
      const s = document.createElement('script'); s.src = EXCELJS_URL; s.async = true;
      s.onload = () => window.ExcelJS ? ok(window.ExcelJS) : bad(new Error('ExcelJS'));
      s.onerror = () => { exceljsP = null; bad(new Error('ExcelJS')); };
      document.head.appendChild(s);
    });
    return exceljsP;
  }
  const XL_FMT = {
    // sem o preenchimento do formato contábil, para o valor poder ficar centralizado na célula
    usda: '"$"#,##0.00;[Red]("$"#,##0.00);"$"0.00',
    eura: '[$€-x-euro2] #,##0.00;[Red]([$€-x-euro2] #,##0.00);[$€-x-euro2] 0.00',
    usd: '"$"#,##0.00;[Red]-"$"#,##0.00', eur: '[$€-x-euro2] #,##0.00;[Red]-[$€-x-euro2] #,##0.00', brl: '"R$" #,##0.00;[Red]-"R$" #,##0.00',
    int: '#,##0;[Red]-#,##0', num2: '#,##0.00;[Red]-#,##0.00', compact: '#,##0', pct: '0.0"%"', date: 'dd/mm/yyyy', datetime: 'dd/mm/yyyy hh:mm'
  };
  const XL_TONE = { yellow: ['FFFFFF00', 'FF000000'], red: ['FFFDE3E0', 'FFD81E13'], amber: ['FFFDECCC', 'FF8A4B00'], green: ['FFDCF3E3', 'FF13662F'], blue: ['FFDDE8FB', 'FF1B4FA0'], gray: ['FFE7EAED', 'FF000000'] };
  async function exportExcelStyled(t, v) {
    const XL = await loadExcelJS();
    const m = exportModel(t, v);
    const wb = new XL.Workbook(); wb.creator = 'AME Ledger'; wb.created = new Date();
    const sheetName = v.name.slice(0, 31).replace(/[:\\/?*\[\]]/g, ' ');
    const ws = wb.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] });
    const nCol = m.headers.length;
    const live = S.data[t.id], meta = live && live.meta;
    const font = { name: 'Arial', size: 10 };
    // título
    ws.getCell(1, 1).value = `${t.name}: ${v.name}`;
    ws.getCell(1, 1).font = { name: 'Arial', size: 14, bold: true };
    ws.getCell(2, 1).value = (S.snap[t.id] ? 'Update of ' : 'Data as of ') + (meta ? fmtLong(meta.uploadedAt) : '') + `. Exported ${fmtLong(new Date().toISOString())}.` + (hfNoteText(v) ? ' ' + hfNoteText(v) : '');
    ws.getCell(2, 1).font = { name: 'Arial', size: 9, color: { argb: 'FF434C54' } };
    ws.getRow(1).height = 22;
    // cabeçalho
    const thin = c => ({ style: 'thin', color: { argb: c } });
    const numCol = m.headers.map((_, i) => m.rows.some(r => r.cells[i] && (r.cells[i].num || r.cells[i].date) && r.cells[i].raw !== '' && r.cells[i].raw != null));
    const hr = ws.getRow(4);
    m.headers.forEach((h, i) => {
      const c = hr.getCell(i + 1);
      c.value = h;
      c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF000000' } };
      c.alignment = { vertical: 'middle', horizontal: numCol[i] ? 'center' : 'left', wrapText: true };
      c.border = { top: thin('FF000000'), bottom: thin('FF000000'), left: thin('FF5D666E'), right: thin('FF5D666E') };
    });
    hr.height = 30;
    // linhas
    m.rows.forEach((r, ri) => {
      const row = ws.getRow(5 + ri);
      r.cells.forEach((cl, i) => {
        const c = row.getCell(i + 1);
        let val = cl.raw === null || cl.raw === undefined ? '' : cl.raw;
        if (cl.date && val) { const d = E.parseDate(val); if (d) val = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes())); }
        else if (cl.num && val !== '' && typeof val !== 'number') { const n = E.toNumber(val); if (n !== null) val = n; }
        if (i === 0 && r.level && typeof val === 'string') val = val.trim();
        c.value = val === '' ? null : val;
        const f = cl.date ? (cl.fmt === 'datetime' ? XL_FMT.datetime : XL_FMT.date) : cl.num ? (XL_FMT[cl.fmt] || XL_FMT.num2) : null;
        if (f) c.numFmt = f;
        const bold = r.kind !== 'row' || (cl.bold && r.kind === 'row');
        const tone = cl.tone && XL_TONE[cl.tone];
        c.font = Object.assign({}, font, { bold: bold || !!tone }, tone ? { color: { argb: tone[1] } } : {});
        const bg = tone ? tone[0] : r.kind === 'total' ? 'FFD5DBE0' : r.kind === 'group' ? 'FFEEF1F3' : null;
        if (bg) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        c.alignment = { vertical: 'middle', horizontal: cl.num || cl.date ? 'center' : 'left', indent: i === 0 && r.level ? Math.min(r.level, 6) : 0 };
        c.border = r.kind === 'total'
          ? { top: { style: 'medium', color: { argb: 'FF000000' } }, bottom: thin('FF000000'), left: thin('FFB4BDC4'), right: thin('FFB4BDC4') }
          : { top: thin('FFE2E6E9'), bottom: thin('FFE2E6E9'), left: thin('FFE2E6E9'), right: thin('FFE2E6E9') };
      });
    });
    // larguras
    m.headers.forEach((h, i) => {
      const longest = Math.max(String(h).length * 0.9, ...m.rows.slice(0, 400).map(r => String(r.cells[i] ? r.cells[i].text : '').length + (numCol[i] ? 3 : 1)));
      ws.getColumn(i + 1).width = Math.min(46, Math.max(numCol[i] ? 13 : 10, Math.ceil(longest + 1)));
    });
    if (m.rows.some(r => r.kind === 'row')) {
      const lastData = 4 + m.rows.filter(r => r.kind !== 'total').length;
      ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: lastData, column: nCol } };
    }
    ws.pageSetup = { orientation: nCol > 7 ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' };
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = exportName(t, v);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function exportName(t, v) {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return `${t.name} - ${v.name} - ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.xlsx`;
  }
  function hfNoteText(v) {
    const n = Object.keys(hfOf(v) || {}).length + Object.values(S.ui.qf[v.id] || {}).filter(x => x && x.length).length + (S.ui.q[v.id] ? 1 : 0);
    return n ? `Filtered view (${n} filter${n > 1 ? 's' : ''} applied).` : '';
  }
  async function exportExcel(t, v) {
    toast('Preparing the Excel file…');
    try { await exportExcelStyled(t, v); return; }
    catch (e) { console.warn('formatted export failed, falling back', e); }
    exportExcelPlain(t, v);
  }

  function exportExcelPlain(t, v) {
    if (!window.XLSX) return toast('The Excel library did not load. Check your connection.', true);
    const m = exportModel(t, v);
    const aoa = [m.headers].concat(m.rows.map(r => r.cells.map(c => {
      if (c.date && c.raw) { const d = E.parseDate(c.raw); return d || c.raw; }
      return c.raw === null || c.raw === undefined ? '' : c.raw;
    })));
    const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
    ws['!cols'] = m.headers.map((h, i) => ({ wch: Math.min(48, Math.max(10, String(h).length + 2, ...m.rows.slice(0, 200).map(r => String(r.cells[i] ? r.cells[i].text : '').length + 1))) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, v.name.slice(0, 31).replace(/[:\\/?*\[\]]/g, ' '));
    try { XLSX.writeFile(wb, exportName(t, v)); toast('Downloaded without formatting (the formatting library did not load).', true); }
    catch (e) { toast('The browser blocked the download.', true); }
  }

  async function copyForEmail(t, v) {
    const m = exportModel(t, v);
    const max = 600;
    const rs = m.rows.length > max ? m.rows.slice(0, max) : m.rows;
    const th = 'background:#000;color:#fff;font-weight:600;padding:6px 10px;border:1px solid #000;text-align:left;white-space:nowrap';
    const td = 'padding:5px 10px;border:1px solid #d5dbe0;white-space:nowrap';
    const TONE = { red: 'background:#fde3e0;color:#d81e13;font-weight:600;', amber: 'background:#fdeccc;color:#8a4b00;font-weight:600;', green: 'background:#dcf3e3;color:#13662f;font-weight:600;',
      blue: 'background:#dde8fb;color:#1b4fa0;font-weight:600;', gray: 'background:#e7eaed;', yellow: 'background:#ffff00;color:#000;font-weight:700;' };
    const rowsHtml = rs.map(r => {
      const bg = r.kind === 'group' ? 'background:#eef1f3;font-weight:600;' : r.kind === 'total' ? 'background:#d5dbe0;font-weight:700;border-top:2px solid #000;' : '';
      return '<tr>' + r.cells.map((c, i) => `<td style="${td};${bg}${c.num || c.date ? 'text-align:center;' : ''}${typeof c.raw === 'number' && c.raw < 0 ? 'color:#c81e14;' : ''}${c.tone ? TONE[c.tone] || '' : ''}${c.bold && r.kind === 'row' ? 'font-weight:600;' : ''}${i === 0 && r.level ? 'padding-left:' + (10 + r.level * 16) + 'px;' : ''}">${esc(c.text)}</td>`).join('') + '</tr>';
    }).join('');
    const html = `<table style="border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;font-size:12px"><thead><tr>${m.headers.map((h, i) => `<th style="${th}${i > 0 && m.rows[0] && m.rows[0].cells[i] && (m.rows[0].cells[i].num || m.rows[0].cells[i].date) ? ';text-align:center' : ''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table>`;
    const text = [m.headers.join('\t')].concat(rs.map(r => r.cells.map(c => c.text).join('\t'))).join('\n');
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
    } catch (e) {
      const box = document.createElement('div');
      box.contentEditable = 'true'; box.style.cssText = 'position:fixed;left:-9999px;top:0';
      box.innerHTML = html; document.body.appendChild(box);
      const range = document.createRange(); range.selectNodeContents(box);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
      let ok = false; try { ok = document.execCommand('copy'); } catch (x) { ok = false; }
      sel.removeAllRanges(); box.remove();
      if (!ok) return toast('The browser did not allow copying. Use "Download Excel".', true);
    }
    toast(`Table copied${m.rows.length > max ? ' (first ' + max + ' rows)' : ''}. Paste it straight into your email.`);
  }

  // ================= envio de arquivo =================
  function openUpload(file) {
    const t = T();
    modal(`
      <div class="m-head"><h2>Enviar arquivo do ${esc(t.name)}</h2><button class="x" data-act="modal-close" aria-label="Close">×</button></div>
      <p class="m-sub">Solte o arquivo bruto exatamente como ele vem. O cabeçalho é lido na linha ${esc(t.headerRow)}${t.headerRow > 1 ? ' (as linhas acima são ignoradas)' : ''}.</p>
      <label class="drop" id="drop">
        <input type="file" id="file-in" accept=".xlsx,.xlsm,.xls,.csv" hidden>
        <strong>Arraste o arquivo aqui</strong><span>ou clique para escolher (.xlsx, .xls, .csv)</span>
      </label>
      <div id="up-res"></div>`, { wide: true });
    const inp = $('#file-in'), drop = $('#drop');
    inp.onchange = () => inp.files[0] && analyze(inp.files[0]);
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) analyze(f); });
    if (file) analyze(file);
  }

  function stringify(v) {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) {
      const d = new Date(v.getTime() + 30000); // round off Excel's sub-minute noise
      const hasTime = d.getHours() || d.getMinutes();
      return E.isoDate(d, hasTime);
    }
    if (typeof v === 'number') return String(Math.round(v * 1e8) / 1e8);
    return String(v).trim();
  }

  async function readWorkbook(file) {
    if (/\.csv$/i.test(file.name)) {
      const buf = await file.arrayBuffer();
      let text = new TextDecoder('utf-8').decode(buf);
      if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(buf); // CSV salvo sem UTF-8
      if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
      return XLSX.read(text, { type: 'string', raw: true });
    }
    return XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  }

  async function parseWorkbook(file, t) {
    const wb = await readWorkbook(file);
    const out = [];
    out.ignored = [];
    for (const name of wb.SheetNames) {
      if (isIgnored(t, name)) { out.ignored.push(name); continue; }
      const ws = wb.Sheets[name];
      if (!ws['!ref']) continue;
      const rng = XLSX.utils.decode_range(ws['!ref']);
      rng.s.r = 0; rng.s.c = 0;
      const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true, range: rng });
      const filled = r => (r || []).filter(x => x !== null && String(x).trim() !== '').length;
      let hi = (t.headerRow || 1) - 1;
      if (filled(aoa[hi]) < 2) { // configured row is empty: look for the header in the first 15 rows
        hi = aoa.slice(0, 15).findIndex(r => filled(r) >= 2);
        if (hi < 0) continue;
      }
      const hdr = aoa[hi];
      let last = hdr.length - 1;
      while (last >= 0 && (hdr[last] === null || String(hdr[last]).trim() === '')) last--;
      const seen = {};
      const columns = hdr.slice(0, last + 1).map((h, i) => {
        let n = h === null || String(h).trim() === '' ? 'Coluna ' + XLSX.utils.encode_col(i) : String(h).trim();
        if (seen[n]) n = n + ' (' + (++seen[n]) + ')'; else seen[n] = 1;
        return n;
      });
      // Maiúsculas/minúsculas e espaços não contam como mudança: "Euro value" é a mesma coluna "Euro Value" de antes,
      // então o nome volta a ser o de sempre e nada é avisado.
      const known = t.schema && t.schema[name] && t.schema[name].columns;
      if (known) {
        const key = x => String(x).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
        const byKey = new Map();
        known.forEach(k => { const kk = key(k); byKey.set(kk, byKey.has(kk) ? null : k); });
        columns.forEach((c, i) => { if (known.includes(c)) return; const k = byKey.get(key(c)); if (k && !columns.includes(k)) columns[i] = k; });
      }
      const data = aoa.slice(hi + 1).filter(r => filled(r) > 0).map(r => columns.map((_, i) => r[i] === undefined ? null : r[i]));
      const types = {};
      columns.forEach((c, i) => { types[c] = E.inferType(data.map(r => r[i])); });
      out.push({ source: name, headerRow: hi + 1, columns, types, rows: data.map(r => r.map(stringify)) });
    }
    return out;
  }

  async function analyze(file) {
    const t = T(), box = $('#up-res');
    if (!window.XLSX) { box.innerHTML = `<p class="err">A leitura de Excel não carregou. Verifique a conexão e recarregue.</p>`; return; }
    box.innerHTML = `<div class="state small"><div class="spin"></div><p>Lendo ${esc(file.name)}…</p></div>`;
    let sheets;
    try { sheets = await parseWorkbook(file, t); }
    catch (e) { box.innerHTML = `<p class="err">Não consegui ler o arquivo: ${esc(e.message)}</p>`; return; }
    if (!document.contains(box)) return; // a janela foi fechada ou trocada enquanto o arquivo era lido
    const ignoredNote = sheets.ignored.length ? `<p class="m-sub">Ignorada(s), como configurado: ${sheets.ignored.map(esc).join(', ')}.</p>` : '';
    if (!sheets.length) { box.innerHTML = `<p class="err">Não encontrei nenhuma aba com cabeçalho neste arquivo.</p>${ignoredNote}`; return; }
    const used = new Set();
    t.views.forEach(v => {
      const add = c => { if (c && !c.startsWith('c:') && !c.startsWith('m:')) used.add(v.source + '\u0001' + c); };
      (v.filters || []).forEach(f => add(f.col)); (v.columns || []).forEach(c => add(c.col)); add(v.groupBy);
      (v.pivot.rows || []).forEach(add); add(v.pivot.colDim); (v.pivot.measures || []).forEach(m => add(m.col));
      (v.kpis || []).forEach(k => add(k.col)); (v.viewerFilters || []).forEach(add);
      if ((v.type === 'charts' || v.type === 'compare') && v.charts) [v.charts.amount, v.charts.aging, v.charts.customerName].forEach(add);
    });
    t.calcColumns.forEach(c => { if (c.col) used.add(c.source + '\u0001' + c.col); });
    // filtro na entrada: aplica antes de mostrar o resumo e de gravar
    let efErr = '';
    sheets.forEach(s => {
      const ef = entryFilter(t, s.columns);
      s.total = s.rows.length;
      if (!ef.ok) { efErr += `<p class="err">A aba ${esc(s.source)} não tem a coluna ${esc(ef.missing.join(', '))}, usada no filtro de entrada. Confira o arquivo ou ajuste o filtro em Arquivo e colunas.</p>`; s.blocked = true; return; }
      if (ef.test) { s.rows = s.rows.filter(ef.test); s.filtered = ef.active.map(f => f.col + ' = ' + f.v.join(' ou ')).join(', '); }
    });
    const rowsHtml = sheets.map((s, i) => {
      const known = (t.schema[s.source] || {}).columns;
      const missing = known ? known.filter(c => !s.columns.includes(c)) : [];
      const added = known ? s.columns.filter(c => !known.includes(c)) : [];
      const broken = missing.filter(c => used.has(s.source + '\u0001' + c));
      return `<tr>
        <td><label class="chk"><input type="checkbox" data-sheet="${i}"${s.blocked ? ' disabled' : ' checked'}> <b>${esc(s.source)}</b></label></td>
        <td class="num">${esc(s.headerRow)}</td>
        <td class="num">${s.filtered ? `<b>${nInt(s.rows.length)}</b> <span class="hint">de ${nInt(s.total)}</span>` : nInt(s.rows.length)}</td>
        <td class="num">${s.columns.length}</td>
        <td>${!known ? '<span class="tag">Aba nova</span>' : (!missing.length && !added.length ? '<span class="tag ok">Colunas iguais</span>' : '')}
            ${missing.length ? `<span class="tag ${broken.length ? 'bad' : 'warn'}" title="${esc(missing.join(', '))}">${missing.length} coluna(s) sumiram${broken.length ? ', usadas em tabelas' : ''}</span>` : ''}
            ${added.length ? `<span class="tag" title="${esc(added.join(', '))}">${added.length} coluna(s) nova(s)</span>` : ''}</td>
      </tr>`;
    }).join('');
    const ck = window.Checks ? window.Checks.check(t, sheets, file) : { items: [] };
    box.innerHTML = `
      <table class="grid up-tbl"><thead><tr><th>Aba</th><th class="num">Cabeçalho na linha</th><th class="num">Linhas</th><th class="num">Colunas</th><th>Comparação com o último arquivo</th></tr></thead><tbody>${rowsHtml}</tbody></table>
      ${ignoredNote}${efErr}
      ${sheets.some(s => s.filtered) ? `<p class="m-sub">Filtro na entrada: só serão gravadas as linhas com <b>${esc(sheets.find(s => s.filtered).filtered)}</b>. As demais são descartadas.</p>` : ''}
      ${sheets.some(s => s.filtered && !s.rows.length) ? `<p class="err">Nenhuma linha passou pelo filtro de entrada. Confira se o arquivo é o certo antes de enviar.</p>` : ''}
      <div id="up-checks">${window.Checks ? window.Checks.render(ck) : ''}</div>
      <p class="m-sub">Os dados atuais ficam guardados como "envio anterior" e podem ser restaurados. Comentários digitados continuam ligados a cada linha pela coluna-chave.</p>
      <label class="chk up-hist"><input type="checkbox" id="up-hist"> <span>Este arquivo é de uma semana anterior: guardar só no histórico, sem mudar os dados atuais</span></label>
      <div class="up-hist-d" hidden><label class="fld"><span class="fl">Data do report</span><input type="date" id="up-hist-date"></label></div>
      <div class="prog" hidden><div></div></div>
      <div class="m-actions"><button class="btn" data-act="modal-close">Cancelar</button><button class="btn primary" id="up-go">Enviar e atualizar o tracker</button></div>`;
    const hb = box.querySelector('#up-hist');
    if (!hb) return;
    const goLabel = () => hb.checked ? 'Guardar no histórico' : ck.items.some(x => x.level === 'bad') ? 'Enviar mesmo assim' : 'Enviar e atualizar o tracker';
    $('#up-go').textContent = goLabel();
    const pad = n => String(n).padStart(2, '0');
    hb.onchange = () => {
      $('.up-hist-d').hidden = !hb.checked; $('#up-go').textContent = goLabel();
      const di = $('#up-hist-date'); if (hb.checked && ck.fileDate && !di.value) di.value = `${ck.fileDate.getFullYear()}-${pad(ck.fileDate.getMonth() + 1)}-${pad(ck.fileDate.getDate())}`;
    };
    // arquivo mais antigo que o atual: já sugere guardar no histórico, com a data do nome do arquivo
    if (ck.older) { hb.checked = true; hb.onchange(); }
    // troca de nome de coluna em um clique (coluna renomeada no arquivo): vale quando o arquivo for enviado
    const pend = [];
    const applyRename = (tt, f) => {
      window.Checks.renameColumn(tt, f.source, f.from, f.to);
      const sc = tt.schema[f.source];
      if (sc) { sc.columns = sc.columns.map(c => c === f.from ? f.to : c); if (sc.types && f.from in sc.types) { sc.types[f.to] = sc.types[f.from]; delete sc.types[f.from]; } }
    };
    const applyPending = () => { if (!pend.length) return; pend.forEach(f => applyRename(t, f)); pend.length = 0; dirty({ now: true }); };
    const repaintChecks = () => {
      const clone = JSON.parse(JSON.stringify(t)); pend.forEach(f => applyRename(clone, f));
      ck.items = window.Checks.check(clone, sheets, file).items;
      $('#up-checks').innerHTML = window.Checks.render(ck) + (pend.length ? `<div class="up-pend"><b>Ao enviar:</b><ul>${pend.map((f, i) => `<li>"${esc(f.from)}" passa a ser "${esc(f.to)}" em todas as tabelas, filtros e gráficos <button class="link" data-act="up-undo" data-i="${i}">desfazer</button></li>`).join('')}</ul></div>` : '');
      $('#up-go').textContent = goLabel();
    };
    $('#up-res').onclick = e => {
      const u = e.target.closest('[data-act=up-undo]');
      if (u) { pend.splice(+u.dataset.i, 1); repaintChecks(); return; }
      const b = e.target.closest('[data-act=up-pick]'); if (!b) return;
      const it = ck.items[+b.dataset.i]; if (!it || !it.pick) return;
      const sheet = sheets.find(x => x.source === it.pick.source);
      window.Checks.openPick({ t, sheet, pick: it.pick, onChoose: to => {
        if (!to) { toast(it.pick.used ? `Segue sem "${it.pick.from}"; as tabelas que usam essa coluna ficam sem esses dados.` : 'Nada muda.'); return; }
        pend.push({ source: it.pick.source, from: it.pick.from, to });
        repaintChecks();
      } });
    };
    $('#up-go').onclick = async () => {
      const pick = $$('#up-res input[data-sheet]').filter(x => x.checked && !x.disabled).map(x => sheets[+x.dataset.sheet]);
      if (!pick.length) return toast('Escolha pelo menos uma aba.', true);
      if ($('#up-hist') && $('#up-hist').checked) {
        const dv = $('#up-hist-date').value;
        if (!dv) { $('#up-hist-date').focus(); return toast('Escolha a data do report.', true); }
        const curD = (S.live[t.id] || S.data[t.id] || {}).meta;
        if (curD && curD.uploadedAt) {
          const cu = new Date(curD.uploadedAt), cuDay = `${cu.getFullYear()}-${String(cu.getMonth() + 1).padStart(2, '0')}-${String(cu.getDate()).padStart(2, '0')}`;
          if (dv >= cuDay) { $('#up-hist-date').focus(); return toast('Essa data não é anterior ao arquivo atual. Para atualizar o tracker, desmarque a opção e envie normalmente.', true); }
        }
        const b2 = $('#up-go'); b2.disabled = true; b2.textContent = 'Guardando…';
        try { await window.Hist.backfill(t, pick, file.name, dv); closeModal(); }
        catch (e) { b2.disabled = false; b2.textContent = 'Tentar de novo'; toast('Não consegui guardar no histórico: ' + e.message, true); }
        return;
      }
      applyPending(); // troca de nome de coluna, só quando o arquivo passa a ser o atual
      const btn = $('#up-go'); btn.disabled = true; btn.textContent = 'Enviando…';
      const prog = $('#up-res .prog'); prog.hidden = false;
      const meta = { fileName: file.name, uploadedAt: new Date().toISOString(), rowCount: pick.reduce((a, s) => a + s.rows.length, 0) };
      if (A.email) meta.by = A.email;
      if (ck.fileDate) meta.fileDate = ck.fileDate.toISOString();
      try {
        await A.upload(t.id, pick.map(s => ({ source: s.source, columns: s.columns, types: s.types, rows: s.rows })), meta, f => { prog.firstElementChild.style.width = Math.round(f * 100) + '%'; });
      } catch (e) {
        btn.disabled = false; btn.textContent = 'Tentar de novo';
        toast('O envio falhou: ' + e.message + '. Os dados anteriores continuam valendo.', true);
        return;
      }
      const old = S.data[t.id] || {};
      S.data[t.id] = { sources: pick.map(s => ({ source: s.source, columns: s.columns, types: s.types, rows: s.rows })), meta, hasPrev: !!old.meta, notes: old.notes || {}, _v: Date.now() };
      pick.forEach(s => { t.schema[s.source] = { columns: s.columns, types: s.types }; });
      if (!t.defaultSource || !pick.find(s => s.source === t.defaultSource)) t.defaultSource = t.defaultSource || pick[0].source;
      dirty({ now: true });
      let kept = false;
      if (window.Hist) { btn.textContent = 'Guardando no histórico…'; kept = await window.Hist.afterUpload(t, old, S.data[t.id]); }
      closeModal();
      if (S.page) S.page[t.id] = 'latest';
      toast(`${t.name} atualizado com ${nInt(meta.rowCount)} linhas${kept ? ' e guardado no histórico' : ''}.`);
      applyPendingSupp(t);
      render();
    };
  }

  // ================= arquivo de apoio (ex.: CARA report) =================
  // Só os valores trazidos (ex.: Creator) são guardados, ligados a cada linha do tracker; o arquivo em si não.
  S.suppPending = {};
  function currentKeys(t, f) {
    const src = srcData(t, f.source);
    if (!src) return [];
    const i = src.columns.indexOf(f.matchCol);
    if (i < 0) return [];
    const set = new Set();
    src.rows.forEach(r => { const k = E.refKey(r[i]); if (k) set.add(k); });
    return [...set];
  }
  async function saveSupp(t, f, map, keys) {
    const d = S.data[t.id];
    d.notes = d.notes || {};
    let matched = 0;
    for (const col of f.bring || []) {
      const field = suppKey(f, col), entries = {};
      keys.forEach(k => { const hit = map.get(k); if (hit && !E.isBlank(hit[col])) entries[k] = hit[col]; });
      matched = Math.max(matched, Object.keys(entries).length);
      if (!Object.keys(entries).length) continue;
      await A.saveNotesBulk(t.id, field, entries);
      d.notes[field] = Object.assign(d.notes[field] || {}, entries);
    }
    d._nv = (d._nv || 0) + 1;
    return matched;
  }
  async function applyPendingSupp(t) {
    for (const f of t.suppFiles || []) {
      const map = S.suppPending[t.id + '|' + f.id];
      if (!map) continue;
      try { const n = await saveSupp(t, f, map, currentKeys(t, f)); toast(`${f.name} aplicado de novo ao arquivo novo: ${nInt(n)} linhas preenchidas.`); render(); }
      catch (e) { toast('Não consegui aplicar o ' + f.name + ': ' + e.message, true); }
    }
  }
  function openSupp(fid, file) {
    const t = T(), f = (t.suppFiles || []).find(x => x.id === fid);
    if (!f) return;
    modal(`
      <div class="m-head"><h2>Enviar ${esc(f.name)}</h2><button class="x" data-act="modal-close" aria-label="Close">×</button></div>
      <p class="m-sub">Preenche <b>${esc((f.bring || []).join(', '))}</b> em cada linha dos dados atuais do ${esc(t.name)}, cruzando <b>${esc(f.matchCol)}</b> com a coluna <b>${esc(f.fileKey)}</b> do arquivo (referências como EB123456 e EB 123456 são tratadas como iguais). Só esses valores ficam guardados; o arquivo em si não é armazenado.</p>
      <label class="drop" id="drop">
        <input type="file" id="file-in" accept=".csv,.xlsx,.xls" hidden>
        <strong>Arraste o ${esc(f.name)} aqui</strong><span>ou clique para escolher (.csv)</span>
      </label>
      <div id="up-res"></div>`, { wide: true });
    const inp = $('#file-in'), drop = $('#drop');
    inp.onchange = () => inp.files[0] && analyzeSupp(t, f, inp.files[0]);
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => { const x = e.dataTransfer.files[0]; if (x) analyzeSupp(t, f, x); });
    if (file) analyzeSupp(t, f, file);
  }
  async function analyzeSupp(t, f, file) {
    const box = $('#up-res');
    if (!window.XLSX) { box.innerHTML = `<p class="err">A leitura de arquivos não carregou. Verifique a conexão e recarregue.</p>`; return; }
    box.innerHTML = `<div class="state small"><div class="spin"></div><p>Lendo ${esc(file.name)}…</p></div>`;
    let sheets;
    try { sheets = await parseWorkbook(file, { headerRow: 1, ignoreSheets: [] }); }
    catch (e) { box.innerHTML = `<p class="err">Não consegui ler o arquivo: ${esc(e.message)}</p>`; return; }
    const lc = x => String(x).trim().toLowerCase();
    const sh = sheets.find(x => x.columns.some(c => lc(c) === lc(f.fileKey)));
    if (!sh) { box.innerHTML = `<p class="err">Não encontrei a coluna "${esc(f.fileKey)}" neste arquivo. Colunas encontradas: ${esc((sheets[0] ? sheets[0].columns : []).join(', '))}</p>`; return; }
    const idx = c => sh.columns.findIndex(x => lc(x) === lc(c));
    const ki = idx(f.fileKey);
    const missing = (f.bring || []).filter(c => idx(c) < 0);
    if (missing.length === (f.bring || []).length) { box.innerHTML = `<p class="err">Nenhuma das colunas a trazer (${esc((f.bring || []).join(', '))}) está neste arquivo.</p>`; return; }
    const map = new Map();
    sh.rows.forEach(r => {
      const k = E.refKey(r[ki]); if (!k) return;
      const cur = map.get(k) || {};
      (f.bring || []).forEach(c => { const i = idx(c); if (i >= 0 && E.isBlank(cur[c]) && !E.isBlank(r[i])) cur[c] = String(r[i]).trim(); });
      map.set(k, cur);
    });
    const keys = currentKeys(t, f);
    const hits = keys.filter(k => map.has(k));
    const noData = !keys.length;
    box.innerHTML = `
      <table class="grid up-tbl"><tbody>
        <tr><td>Linhas no ${esc(f.name)}</td><td class="num">${nInt(sh.rows.length)}</td></tr>
        <tr><td>Linhas nos dados atuais do ${esc(t.name)}</td><td class="num">${nInt(keys.length)}</td></tr>
        <tr><td>Encontradas</td><td class="num"><b>${nInt(hits.length)}</b></td></tr>
        <tr><td>Não encontradas no ${esc(f.name)}</td><td class="num">${nInt(keys.length - hits.length)}</td></tr>
      </tbody></table>
      ${missing.length ? `<p class="err">Faltando neste arquivo: ${esc(missing.join(', '))}.</p>` : ''}
      <p class="m-sub">${noData ? `Ainda não há dados do ${esc(t.name)}. O cruzamento roda quando você enviar o arquivo nesta sessão.` : `Linhas não encontradas mantêm o valor que já tinham, se houver. Se você enviar um arquivo novo do ${esc(t.name)} depois, nesta sessão, este ${esc(f.name)} é aplicado a ele automaticamente.`}</p>
      <div class="m-actions"><button class="btn" data-act="modal-close">Cancelar</button><button class="btn primary" id="up-go">${noData ? 'Guardar para esta sessão' : 'Preencher ' + esc((f.bring || []).join(', '))}</button></div>`;
    $('#up-go').onclick = async () => {
      S.suppPending[t.id + '|' + f.id] = map;
      if (JSON.stringify(f.columns) !== JSON.stringify(sh.columns)) { f.columns = sh.columns; dirty(); }
      if (noData) { closeModal(); toast(f.name + ' guardado para esta sessão.'); return; }
      const btn = $('#up-go'); btn.disabled = true; btn.textContent = 'Salvando…';
      try { const n = await saveSupp(t, f, map, keys); closeModal(); toast(`${nInt(n)} linhas preenchidas a partir do ${f.name}.`); render(); }
      catch (e) { btn.disabled = false; btn.textContent = 'Tentar de novo'; toast('Não consegui salvar: ' + e.message, true); }
    };
  }

  async function restorePrev() {
    const t = T();
    if (!(await confirmDlg('Voltar para o envio anterior do ' + t.name + '?', 'Restaurar envio anterior'))) return;
    try { await A.restorePrev(t.id); S.data[t.id] = null; await ensureData(t.id, true); toast('Envio anterior restaurado.'); }
    catch (e) { toast(e.message, true); }
  }

  // ================= login do desenvolvedor =================
  function askDevKey() {
    modal(`
      <div class="m-head"><h2>Entrar no modo Developer</h2><button class="x" data-act="modal-close" aria-label="Close">×</button></div>
      <p class="m-sub">Use a senha definida em <code>DEV_KEY</code> no Apps Script. Ela fica lembrada neste navegador.</p>
      <form class="inline-form" id="dk-form"><input type="password" id="dk" placeholder="Senha" autofocus autocomplete="current-password"><button class="btn primary">Entrar</button></form>
      <p class="err" id="dk-err" hidden></p>`);
    $('#dk-form').onsubmit = async e => {
      e.preventDefault();
      const k = $('#dk').value.trim();
      try { await A.checkKey(k); A.setDevKey(k); S.devOk = true; closeModal(); setMode('dev'); if (window.Hist) trackers().forEach(x => { if (S.data[x.id]) window.Hist.ensureCurrent(x); }); }
      catch (x) { const el = $('#dk-err'); el.hidden = false; el.textContent = x.message === 'dev_key' ? 'Senha incorreta.' : x.message === 'not_dev' ? 'Seu e-mail não está cadastrado como desenvolvedor.' : 'Erro: ' + x.message; }
    };
  }
  function setMode(m) {
    if (m === 'dev' && !S.isDev) return;
    if (m === 'dev' && !S.devOk) return askDevKey();
    if (m === 'dev' && window.Hist) window.Hist.restoreAll();
    S.mode = m; A.LS.set('razao.mode', m); render();
  }

  // ================= eventos =================
  document.addEventListener('click', e => {
    if (!e.target.closest('#hf-pop') && !e.target.closest('[data-act=hf]')) closeHf();
    if (!e.target.closest('.kpi-pop') && !e.target.closest('[data-act=kpi-f]')) closeKpiPop();
    const el = e.target.closest('[data-act]');
    if (!el) {
      // fecha popovers de filtro ao clicar fora
      $$('details.qf[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; });
      return;
    }
    const act = el.dataset.act, t = T();
    const vb = el.closest('.vb'), v = vb && t ? viewOf(t, vb.dataset.vid) : null;
    switch (act) {
      case 'reload': location.reload(); break;
      case 'tracker': S.tid = el.dataset.id; A.LS.set('razao.tracker', S.tid); history.replaceState(null, '', '#' + S.tid); if (!['report', 'mail', 'history', 'access', 'activity', 'health', 'backup', 'prefs'].includes(S.edit.kind)) S.edit = { kind: 'view', id: null }; render(); break;
      case 'mode': setMode(el.dataset.m); break;
      case 'qs': if (window.QuickSearch) window.QuickSearch.open(); break;
      case 'theme': {
        const dark = el.dataset.th === 'dark';
        if (dark) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
        A.LS.set('razao.theme', dark ? 'dark' : 'light');
        el.closest('.theme').outerHTML = themeBtn();
        break;
      }
      case 'view-tab': S.vid[t.id] = el.dataset.id; render(); break;
      case 'present': present(!document.body.classList.contains('present')); break;
      case 'pres-step': stepView(Number(el.dataset.d)); break;
      case 'keys': showKeys(); break;
      case 'retry-save': saveNow(); break;
      case 'signout': signOut(); break;
      case 'modal-close': closeModal(); break;
      case 'upload': if (isDev()) openUpload(); break;
      case 'supp': if (isDev()) openSupp(el.dataset.id); break;
      case 'kpi-f': {
        const pop = el.closest('.kpi-main').querySelector('.kpi-pop');
        const open = pop.hidden; closeKpiPop();
        if (open) { pop.hidden = false; el.setAttribute('aria-expanded', 'true'); const f = pop.querySelector('input'); if (f) f.focus({ preventScroll: true }); }
        break;
      }
      case 'hf': if (v) { if ($('#hf-pop') && S.hfAnchor === el) closeHf(); else openHf(el, t, v, el.dataset.key); } break;
      case 'hf-clear-all': if (v) { delete S.ui.hf[v.id]; delete S.ui.psort[v.id]; fillView(t, v); } break;
      case 'hl': if (v) { S.ui.hl[v.id] = !hlOn(v); A.LS.set('razao.hl', JSON.stringify(S.ui.hl)); el.setAttribute('aria-checked', hlOn(v)); fillView(t, v); } break;
      case 'restore': restorePrev(); break;
      case 'sort': {
        if (!v) break;
        const col = el.dataset.col, cur = S.ui.sort[v.id];
        S.ui.sort[v.id] = !cur || cur.col !== col ? { col, dir: 'asc' } : cur.dir === 'asc' ? { col, dir: 'desc' } : null;
        fillView(t, v); break;
      }
      case 'more': if (v) { S.ui.limit[v.id] = (S.ui.limit[v.id] || 300) + 500; fillView(t, v); } break;
      case 'collapse': if (v) { const k = el.dataset.k; S.ui.collapsed[k] = !S.ui.collapsed[k]; if (!S.ui.collapsed[k]) delete S.ui.collapsed[k]; fillView(t, v); } break;
      case 'drill': if (v) openDrill(t, v, el.dataset.i, el.dataset.c); break;
      case 'note': editNote(el); break;
      case 'export': if (v) exportExcel(t, v); break;
      case 'copy': if (v) copyForEmail(t, v); break;
      case 'qf-clear': if (v) { (S.ui.qf[v.id] || {})[el.dataset.col] = []; refreshView(t, v, true); } break;
      default:
        if (window.Owners && window.Owners.click(act, el, e)) break;
        if (window.Cmp && window.Cmp.click(act, el, e)) break;
        if (window.Charts && window.Charts.click(act, el, e)) break;
        if (window.Hist && window.Hist.click(act, el, e)) break;
        if (window.Notify && window.Notify.click(act, el, e)) break;
        if (window.Editor) window.Editor.click(act, el, e);
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('#modal-root').hidden) closeModal();
    if (e.key === 'Enter' && e.target.matches('td.note')) { e.preventDefault(); editNote(e.target); }
  });
  let searchT;
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.act === 'search') {
      const t = T(), vb = el.closest('.vb'), v = viewOf(t, vb.dataset.vid);
      S.ui.q[v.id] = el.value; clearTimeout(searchT); searchT = setTimeout(() => fillView(t, v), 180);
    } else if (el.dataset.act === 'qf-search') {
      const q = el.value.toLowerCase();
      $$('label', el.parentElement.querySelector('.qf-list')).forEach(l => { l.hidden = !l.textContent.toLowerCase().includes(q); });
    }
  });
  function closeKpiPop() { $$('.kpi-pop:not([hidden])').forEach(p => { p.hidden = true; const b = p.closest('.kpi-main').querySelector('.kpi-f'); if (b) b.setAttribute('aria-expanded', 'false'); }); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('.kpi-pop:not([hidden])')) { const b = $('.kpi-pop:not([hidden])').closest('.kpi-main').querySelector('.kpi-f'); closeKpiPop(); if (b) b.focus(); } });
  /** Atualiza só o indicador principal, mantendo a janelinha do filtro aberta. */
  function kpiApply(el) {
    const t = T(), vb = el.closest('.vb'), v = t && vb ? viewOf(t, vb.dataset.vid) : null;
    if (!v) return;
    const pop = el.closest('.kpi-pop'), boxes = $$('input[data-act=kpi-pick]', pop);
    if (el.dataset.act === 'kpi-all') boxes.forEach(b => { b.checked = el.checked; });
    const picked = boxes.filter(b => b.checked).map(b => b.value);
    S.ui.kf = S.ui.kf || {};
    if (picked.length === boxes.length) delete S.ui.kf[v.id]; else S.ui.kf[v.id] = picked;
    const { rows, typeOf, meta, ref } = viewRows(t, v);
    const kp = (v.kpis || []).filter(k => k.agg);
    const tmp = document.createElement('div'); tmp.innerHTML = kpiBand(kp, rows, typeOf, meta, ref, v);
    const main = vb.querySelector('.kpi-main'), fresh = tmp.querySelector('.kpi-main');
    main.className = fresh.className;
    main.querySelector('.kpi-top').replaceWith(fresh.querySelector('.kpi-top'));
    main.querySelector('strong').replaceWith(fresh.querySelector('strong'));
    main.querySelector('.kpi-f').setAttribute('aria-expanded', 'true');
    const all = pop.querySelector('[data-act=kpi-all]'); all.checked = picked.length === boxes.length; all.indeterminate = picked.length > 0 && picked.length < boxes.length;
  }
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.act === 'kpi-pick' || el.dataset.act === 'kpi-all') return kpiApply(el);
    if (el.dataset.act === 'qf') {
      const t = T(), vb = el.closest('.vb'), v = viewOf(t, vb.dataset.vid);
      const m = S.ui.qf[v.id] = S.ui.qf[v.id] || {};
      const set = new Set(m[el.dataset.col] || []);
      el.checked ? set.add(el.value) : set.delete(el.value);
      m[el.dataset.col] = [...set];
      refreshView(t, v, false, el.closest('details'));
    }
  });
  function refreshView(t, v, rebuild, det) {
    if (det) {
      const sel = (S.ui.qf[v.id] || {})[det.dataset.col] || [];
      det.querySelector('.qf-v').textContent = sel.length ? sel.length === 1 ? (sel[0] || E.EMPTY_LABEL) : sel.length + ' selected' : 'All';
    }
    if (rebuild) { const vb = $(`.vb[data-vid="${CSS.escape(v.id)}"]`); if (vb) { vb.outerHTML = viewShell(t, v, vb.dataset.preview === '1'); } }
    fillView(t, v);
  }
  // arrastar arquivo para a página (desenvolvedor)
  document.addEventListener('dragover', e => { if (isDev() && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  document.addEventListener('drop', e => {
    if (!isDev() || e.target.closest('#drop')) return;
    const f = e.dataTransfer && e.dataTransfer.files[0];
    if (f) { e.preventDefault(); const t = T(); const sf = (t.suppFiles || [])[0]; if (sf && /\.csv$/i.test(f.name)) openSupp(sf.id, f); else openUpload(f); }
  });
  window.addEventListener('resize', () => placeHf());
  document.addEventListener('scroll', e => { if (!(e.target.closest && e.target.closest('#hf-pop'))) placeHf(); }, true);
  window.addEventListener('hashchange', () => { const h = location.hash.replace('#', ''); if (S.ready && T(h) && h !== S.tid) { S.tid = h; render(); } });

  // ================= arrastar o arquivo para qualquer lugar =================
  function dropTargets() {
    const out = [];
    trackers().forEach(tr => {
      out.push({ tid: tr.id, kind: 'main', label: tr.name, sub: 'arquivo principal' });
      (tr.suppFiles || []).forEach(f => out.push({ tid: tr.id, kind: 'supp', fid: f.id, label: f.name, sub: 'arquivo de apoio do ' + tr.name }));
    });
    return out;
  }
  function guessTarget(name, list) {
    const n = name.toLowerCase();
    const score = x => {
      if (x.kind === 'supp') return n.includes(x.label.toLowerCase().split(/\s+/)[0]) ? 3 : 0;
      const words = x.label.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1 && !['on', 'the', 'ame'].includes(w));
      return words.filter(w => n.includes(w)).length;
    };
    let best = null, bs = 0;
    list.forEach((x, i) => { const sc = score(x); if (sc > bs) { bs = sc; best = i; } });
    return best;
  }
  function askDrop(file) {
    const list = dropTargets(), g = guessTarget(file.name, list);
    modal(`<div class="m-head"><h2>Qual arquivo é este?</h2><button class="x" data-act="modal-close" aria-label="Close">×</button></div>
      <p class="m-sub"><b>${esc(file.name)}</b></p>
      <div class="dt-list">${list.map((x, i) => `<button class="dt-opt${i === g ? ' sug' : ''}" data-i="${i}"><b>${esc(x.label)}</b><span>${esc(x.sub)}</span>${i === g ? '<em>sugerido pelo nome</em>' : ''}</button>`).join('')}</div>`);
    $$('.dt-opt').forEach(b => b.onclick = () => {
      const x = list[Number(b.dataset.i)];
      closeModal();
      if (x.tid !== S.tid) { S.tid = x.tid; A.LS.set('razao.tracker', x.tid); history.replaceState(null, '', '#' + x.tid); render(); }
      setTimeout(() => x.kind === 'supp' ? openSupp(x.fid, file) : openUpload(file), 30);
    });
    const sug = $('.dt-opt.sug'); if (sug) sug.focus();
  }
  let dragN = 0;
  const hasFiles = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  const dropOk = () => S.ready && S.devOk && $('#modal-root').hidden && !$('#bk-drop');
  function dropVeil(on) {
    let v = $('#drop-veil');
    if (on && !v) { v = document.createElement('div'); v.id = 'drop-veil'; v.className = 'drop-veil'; const names = dropTargets().map(x => x.label); v.innerHTML = `<div><strong>Solte para enviar</strong><span>Em seguida você escolhe qual arquivo é: ${esc(names.slice(0, -1).join(', ') + (names.length > 1 ? ' ou ' : '') + names[names.length - 1])}.</span></div>`; document.body.appendChild(v); }
    if (!on && v) v.remove();
  }
  window.addEventListener('dragenter', e => { if (!hasFiles(e) || !dropOk()) return; dragN++; dropVeil(true); });
  window.addEventListener('dragleave', () => { if (dragN > 0 && --dragN === 0) dropVeil(false); });
  window.addEventListener('dragover', e => { if (hasFiles(e) && $('#drop-veil')) e.preventDefault(); });
  window.addEventListener('drop', e => {
    if (!$('#drop-veil')) return;
    e.preventDefault(); dragN = 0; dropVeil(false);
    const f = e.dataTransfer.files[0];
    if (f) askDrop(f);
  });

  // ================= modo apresentação =================
  function present(on) {
    document.body.classList.toggle('present', on);
    let bar = $('#pres-bar');
    if (on) {
      if (S.mode === 'dev') setMode('view');
      if (!bar) { bar = document.createElement('div'); bar.id = 'pres-bar'; bar.className = 'pres-bar'; document.body.appendChild(bar); }
      paintPresBar();
      const de = document.documentElement;
      if (de.requestFullscreen && !document.fullscreenElement) de.requestFullscreen().catch(() => {});
      window.scrollTo({ top: 0 });
    } else {
      if (bar) bar.remove();
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }
    $$('.vb-table').forEach(b => freeze(b));
  }
  function paintPresBar() {
    const bar = $('#pres-bar'); if (!bar) return;
    const t = T(), views = t.views.filter(v => v.published), i = views.findIndex(v => v.id === S.vid[t.id]);
    bar.innerHTML = `<button data-act="pres-step" data-d="-1" aria-label="Previous tab" title="Previous tab (←)">‹</button><span>${esc(t.name)} · ${esc(views[i] ? views[i].name : '')}</span><button data-act="pres-step" data-d="1" aria-label="Next tab" title="Next tab (→)">›</button><button class="pres-x" data-act="present">Exit <kbd>Esc</kbd></button>`;
  }
  function stepView(d) {
    const t = T(), views = t.views.filter(v => v.published);
    if (views.length < 2) return;
    const i = Math.max(0, views.findIndex(v => v.id === S.vid[t.id]));
    S.vid[t.id] = views[(i + d + views.length) % views.length].id;
    render(); paintPresBar();
  }
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('present')) present(false); });

  // ================= atalhos de teclado =================
  // [rótulo, [combinação, combinação…]]; cada combinação é a lista de teclas apertadas juntas
  const KEYS = [
    ['Search customers, tickets and tabs', [['Ctrl', 'K']]],
    ['Search in the current table', [['/']]],
    ['Previous / next tab', [['['], [']']]],
    ['Switch report (Weekly AR, EBs)', [['1'], ['2']]],
    ['Presentation mode', [['P']]],
    ['Light / dark theme', [['T']]],
    ['Close a window or menu', [['Esc']]],
    ['Show this list', [['?']]],
  ];
  const KEYS_DEV = [
    ['Undo / redo (Developer)', [['Ctrl', 'Z'], ['Ctrl', 'Y']]],
    ['Save changes now (Developer)', [['Ctrl', 'S']]],
  ];
  function showKeys() {
    const rows = [...KEYS, ...(S.devOk ? KEYS_DEV : [])].map(([l, cs]) => `<tr><td>${esc(l)}</td><td class="k-keys">${cs.map(c => c.map(x => `<kbd>${esc(x)}</kbd>`).join('<i>+</i>')).join('<span>/</span>')}</td></tr>`);
    modal(`<h2>Keyboard shortcuts</h2><table class="keys-t"><tbody>${rows.join('')}</tbody></table><p class="hint">In the search window, ↑ ↓ choose and Enter opens. In presentation mode, ← → change the tab. Shortcuts with a single key work when you are not typing in a field.</p><div class="m-actions"><button class="btn primary" data-act="modal-close" autofocus>Close</button></div>`);
  }
  const typing = el => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  document.addEventListener('keydown', e => {
    if (!S.ready) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's' && S.mode === 'dev' && S.devOk) { e.preventDefault(); clearTimeout(S.saveTimer); saveNow(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || !$('#modal-root').hidden || $('#qs')) return;
    const pres = document.body.classList.contains('present');
    const k = e.key;
    if (k === '?') { e.preventDefault(); showKeys(); }
    else if (k === '/') { const i = $('.vb [data-act=search]'); if (i) { e.preventDefault(); i.focus(); i.select(); } }
    else if (k === '[' || (pres && k === 'ArrowLeft')) { e.preventDefault(); stepView(-1); }
    else if (k === ']' || (pres && k === 'ArrowRight')) { e.preventDefault(); stepView(1); }
    else if (k.toLowerCase() === 'p' && !e.shiftKey) { e.preventDefault(); present(!pres); }
    else if (k.toLowerCase() === 't' && !e.shiftKey) { const dark = document.documentElement.dataset.theme === 'dark'; const b = $(`[data-act=theme][data-th=${dark ? 'light' : 'dark'}]`); if (b) b.click(); }
    else if (/^[1-9]$/.test(k)) { const tr = trackers()[Number(k) - 1]; const b = tr && $(`[data-act=tracker][data-id="${CSS.escape(tr.id)}"]`); if (b) { b.click(); if (pres) setTimeout(paintPresBar, 50); } }
    else if (k === 'Escape' && pres) present(false);
  });

  window.App = {
    S, E, A, $, $$, esc, uid, T, viewOf, scopeRows, isIgnored, trackers, locale, normView, sourcesOf, srcData, columnsOf, metaMap, labelOf, colTypes,
    rowsOf, viewRows, refDate, orderHints, fv, defFmt, nInt, fmtDateTime, dirty, render, renderViewer, viewShell, fillView,
    trackerHead, updatePending, DAYS, isDev, modal, closeModal, toast, confirmDlg, openUpload, openSupp, readWorkbook, parseWorkbook, suppKey, restorePrev, setMode, saveNow
  };
  document.addEventListener('DOMContentLoaded', init);
})();
