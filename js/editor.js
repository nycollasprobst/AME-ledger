/* AME Ledger — developer area: build tables, filters, calculated and manual columns. */
(function () {
  'use strict';
  const A = window.App, E = window.Engine;
  const { S, esc, $, $$ } = A;

  // ---------- caminhos ----------
  function getPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }
  function setPath(obj, path, val) {
    const ks = path.split('.');
    let o = obj;
    for (let i = 0; i < ks.length - 1; i++) {
      if (o[ks[i]] == null) o[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {};
      o = o[ks[i]];
    }
    o[ks[ks.length - 1]] = val;
  }

  function curView(t) { return t.views.find(v => v.id === S.edit.id); }
  function objFor(kind, t) {
    if (kind === 'view') return curView(t);
    if (kind === 'calc') return t.calcColumns.find(c => c.id === S.edit.id);
    if (kind === 'manual') return t.manualColumns.find(c => c.id === S.edit.id);
    if (kind === 'tracker') return t;
    if (kind === 'settings') return S.cfg.settings;
    if (kind === 'supp') return (t.suppFiles || []).find(f => f.id === S.edit.id);
    if (kind === 'list') return (S.cfg.lists || {})[S.edit.id];
    return null;
  }

  // ---------- construtores de campos ----------
  const opt = (opts, val) => opts.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(val === undefined || val === null ? '' : val) ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const flags = a => `${a.rr ? ' data-rerender' : ''}${a.nav ? ' data-nav' : ''}${a.type ? ` data-type="${a.type}"` : ''}${a.label ? ` aria-label="${esc(a.label)}"` : ''}`;
  function sel(path, val, opts, a) { a = a || {}; return `<select data-bind="${path}"${flags(a)}>${opt(opts, val)}</select>`; }
  function inp(path, val, a) {
    a = a || {};
    return `<input type="${a.t || 'text'}" data-bind="${path}" data-live${flags(a)} value="${esc(val === undefined || val === null ? '' : val)}"${a.ph ? ` placeholder="${esc(a.ph)}"` : ''}${a.list ? ` list="${a.list}"` : ''}${a.t === 'number' ? ' step="any"' : ''}>`;
  }
  function ta(path, val, a) { a = a || {}; return `<textarea data-bind="${path}" data-live rows="${a.rows || 2}"${flags(a)}${a.ph ? ` placeholder="${esc(a.ph)}"` : ''}>${esc(val || '')}</textarea>`; }
  function chk(path, val, label, a) { a = a || {}; return `<label class="chk"><input type="checkbox" data-bind="${path}" data-type="bool"${val ? ' checked' : ''}${flags(a)}> <span>${esc(label)}</span></label>`; }
  let segN = 0;
  function seg(path, val, opts) {
    const n = 'seg' + (++segN);
    return `<div class="seg" role="radiogroup">${opts.map(([v, l]) => `<label><input type="radio" name="${n}" data-bind="${path}" data-rerender data-nav value="${esc(v)}"${v === val ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
  }
  function fld(label, ctl, hint) { return `<div class="fld"><span class="fl">${esc(label)}</span>${ctl}${hint ? `<span class="hint">${esc(hint)}</span>` : ''}</div>`; }
  function sec(title, body, hint) { return `<section class="es"><h3>${esc(title)}</h3>${hint ? `<p class="hint">${esc(hint)}</p>` : ''}${body}</section>`; }
  function colOpts(cols, empty) {
    const g = (kind, label) => { const l = cols.filter(c => c.kind === kind); return l.length ? `<optgroup label="${label}">${l.map(c => `<option value="${esc(c.key)}">${esc(c.label)}</option>`).join('')}</optgroup>` : ''; };
    return (empty !== undefined ? `<option value="">${esc(empty)}</option>` : '') + g('raw', 'File columns') + g('calc', 'Calculated columns') + g('manual', 'Manual columns');
  }
  function colSel(path, val, cols, a) {
    a = a || {};
    let html = colOpts(cols, a.empty !== undefined ? a.empty : 'Choose a column…');
    if (val && !cols.some(c => c.key === val)) html += `<option value="${esc(val)}">${esc(val)} (missing)</option>`;
    html = html.replace(`value="${esc(val || '')}"`, `value="${esc(val || '')}" selected`);
    return `<select data-bind="${path}"${flags(a)}>${html}</select>`;
  }
  function addSel(path, cols, label, field) {
    return `<select data-act="add-sel" data-path="${path}"${field ? ` data-field="${field}"` : ''} aria-label="${esc(label)}">${colOpts(cols, label)}</select>`;
  }
  const del = (path, i, label) => `<button class="ic" data-act="del" data-path="${path}" data-i="${i}" aria-label="${esc(label || 'Remove')}">×</button>`;
  const addBtn = (path, tpl, label) => `<button class="btn ghost sm" data-act="add" data-path="${path}" data-tpl="${esc(JSON.stringify(tpl))}">${esc(label)}</button>`;
  const mv = (path, i) => `<span class="mvb"><button class="ic" data-act="mv" data-path="${path}" data-i="${i}" data-d="-1" aria-label="Move up">↑</button><button class="ic" data-act="mv" data-path="${path}" data-i="${i}" data-d="1" aria-label="Move down">↓</button></span>`;

  function fmtOpts(type) {
    const F = E.FMT_LABEL;
    const keys = type === 'number' ? ['auto', 'int', 'num2', 'usd', 'usda', 'eur', 'eura', 'brl', 'compact', 'pct', 'text'] : type === 'date' ? ['auto', 'date', 'datetime', 'text'] : ['auto', 'text'];
    return keys.map(k => [k, F[k]]);
  }
  const AGG_OPTS = Object.entries(E.AGG_LABEL);
  const TONES = [['yellow', 'Yellow (bold)'], ['red', 'Red'], ['amber', 'Amber'], ['green', 'Green'], ['blue', 'Blue'], ['gray', 'Gray']];

  // ---------- condição (filtro, destaque, indicador) ----------
  let dlN = 0;
  function picker(path, arr, t, source, col) {
    const rows = A.rowsOf(t, source);
    const vals = rows.length ? E.distinct(rows, col, 400) : [];
    const sum = arr.length ? `${arr.length} selected: ${arr.slice(0, 3).map(x => x || E.EMPTY_LABEL).join(', ')}${arr.length > 3 ? '…' : ''}` : 'Choose values';
    return `<details class="pick"><summary>${esc(sum)}</summary><div class="pick-pop">
        ${vals.length ? `<input type="search" placeholder="Filter options" data-act="qf-search"><div class="qf-list">${vals.map(x => `<label><input type="checkbox" data-act="pick" data-path="${path}" value="${esc(x.value)}"${arr.includes(x.value) ? ' checked' : ''}><span>${esc(x.value || E.EMPTY_LABEL)}</span><em>${A.nInt(x.count)}</em></label>`).join('')}</div>`
        : '<p class="hint">Upload a file to pick from a list. For now, type the values below.</p>'}
      </div></details>
      <input type="text" data-bind="${path}" data-type="list" data-rerender value="${esc(arr.join('; '))}" placeholder="or type them, separated by ;">`;
  }
  function valIn(t, source, base, f, type) {
    if (f.op === 'empty' || f.op === 'nempty') return '';
    if (f.op === 'in' || f.op === 'nin') {
      if (!Array.isArray(f.v)) f.v = E.isBlank(f.v) ? [] : [String(f.v)];
      return picker(base + '.v', f.v, t, source, f.col);
    }
    if (Array.isArray(f.v)) f.v = f.v[0] || '';
    const days = f.op === 'lastN' || f.op === 'olderN';
    const it = type === 'number' || days ? 'number' : type === 'date' ? 'date' : 'text';
    if (f.op === 'between') return inp(base + '.v', f.v, { t: it, ph: 'from' }) + inp(base + '.v2', f.v2, { t: it, ph: 'to' });
    if (it === 'text') {
      const id = 'dl' + (++dlN);
      const rows = A.rowsOf(t, source);
      const vals = rows.length ? E.distinct(rows, f.col, 200) : [];
      return inp(base + '.v', f.v, { ph: 'value', list: id }) + `<datalist id="${id}">${vals.map(x => `<option value="${esc(x.value)}">`).join('')}</datalist>`;
    }
    return inp(base + '.v', f.v, { t: it, ph: days ? 'days' : 'value' });
  }
  function condRow(t, source, cols, base, f, tail, opts) {
    const m = cols.find(c => c.key === f.col);
    const type = m ? m.type : 'text';
    const ops = E.OPS[type];
    if (!ops.includes(f.op)) f.op = type === 'date' ? 'before' : 'eq';
    return `<div class="crow">${opts && opts.lead ? `<span class="lead">${esc(opts.lead)}</span>` : ''}${colSel(base + '.col', f.col, cols, { rr: 1, empty: opts && opts.empty || 'Choose a column…' })}${f.col ? sel(base + '.op', f.op, ops.map(o => [o, E.OP_LABEL[o]]), { rr: 1 }) + valIn(t, source, base, f, type) : ''}${tail || ''}</div>`;
  }

  // ================= editor de tabela =================
  function edView(t, v) {
    const cols = A.columnsOf(t, v.source), meta = new Map(cols.map(c => [c.key, c]));
    const srcs = A.sourcesOf(t);
    let h = `<div class="ed" data-obj="view">
      <div class="ed-head"><h2>${esc(v.name || 'Untitled')}</h2>
        <div class="ed-acts"><button class="btn ghost sm" data-act="dup-view">Duplicate</button><button class="btn ghost sm danger" data-act="del-view">Delete</button></div></div>`;
    h += sec('General',
      fld('Table name', inp('name', v.name, { nav: 1 })) +
      fld('Description for readers', ta('description', v.description, { ph: 'One sentence on what this table shows' })) +
      fld('Type', seg('type', v.type, [['list', 'Row list'], ['pivot', 'Grouped summary']])) +
      (srcs.length > 1 ? fld('Source sheet', sel('source', v.source, srcs.map(s => [s, s]), { rr: 1 }), 'This file has more than one sheet; each table uses one.') : '') +
      chk('published', v.published, 'Published (visible to readers)', { nav: 1 }));
    h += sec('Filters',
      `<div class="inline">Show rows that match ${sel('filterMode', v.filterMode, [['all', 'all conditions'], ['any', 'any condition']])}</div>` +
      v.filters.map((f, i) => condRow(t, v.source, cols, 'filters.' + i, f, del('filters', i, 'Remove filter'))).join('') +
      addBtn('filters', { col: '', op: 'eq', v: '' }, 'Add filter'),
      'Only rows that pass these filters make it into the table.');
    if (v.type === 'list') {
      h += sec('Columns', columnsEd(v, cols, meta));
      h += sec('Group and sort',
        fld('Group rows by', colSel('groupBy', v.groupBy, cols, { empty: 'No grouping', rr: 1 }), 'Creates blocks with subtotals that readers can collapse.') +
        `<span class="fl">Sort by</span>` +
        v.sort.map((s, i) => `<div class="crow">${colSel('sort.' + i + '.col', s.col, cols)}${sel('sort.' + i + '.dir', s.dir, [['asc', 'Ascending'], ['desc', 'Descending']])}${del('sort', i)}</div>`).join('') +
        addBtn('sort', { col: '', dir: 'desc' }, 'Add sort'));
      h += sec('Highlights', v.cond.map((c, i) => condRow(t, v.source, cols, 'cond.' + i, c,
        sel('cond.' + i + '.tone', c.tone, TONES) + sel('cond.' + i + '.target', c.target, [['cell', 'cell only'], ['row', 'whole row']]) + del('cond', i))).join('') +
        addBtn('cond', { col: '', op: 'gt', v: '', tone: 'red', target: 'cell' }, 'Add highlight') +
        (v.cond.length ? chk('condOn', v.condOn !== false, 'Highlights on (readers can switch them off with the Highlights button)') : ''),
        'Colors cells or rows that meet a condition.');
    } else {
      h += sec('Summary', pivotEd(v, cols, t));
    }
    h += sec('Headline figures', kpiEd(t, v, cols), 'The first one is shown large; the others sit beside it.');
    h += sec('Reader filters', chipsEd('viewerFilters', v.viewerFilters, cols, meta), 'Shown as menus above the table for readers.');
    if (v.type === 'pivot') h += sec('Drill-down columns', chipsEd('pivot.detail', v.pivot.detail, cols, meta), 'Columns shown when a reader clicks a value. Leave empty to pick automatically.');
    return h + '</div>';
  }

  function columnsEd(v, cols, meta) {
    const list = v.columns.map((c, i) => {
      const m = meta.get(c.col), type = m ? m.type : 'text';
      const numeric = type === 'number';
      return `<div class="colrow${m ? '' : ' missing'}">
        ${mv('columns', i)}
        <div class="cr-main"><span class="cr-name">${esc(m ? m.label : c.col)}${m ? '' : ' (not in the file)'}</span>
          <div class="cr-opts">${inp('columns.' + i + '.label', c.label || '', { ph: 'Label (optional)' })}${sel('columns.' + i + '.fmt', c.fmt || 'auto', fmtOpts(type))}${numeric ? chk('columns.' + i + '.total', c.total, 'Total') : ''}</div></div>
        ${del('columns', i, 'Remove column')}</div>`;
    }).join('');
    const avail = cols.filter(c => !v.columns.some(x => x.col === c.key));
    return list + `<div class="addrow">${addSel('columns', avail, 'Add column…', 'col')}<button class="btn ghost sm" data-act="add-all-cols">Add all</button>${v.columns.length ? '<button class="btn ghost sm" data-act="clear" data-path="columns">Clear</button>' : ''}</div>`;
  }

  function pivotEd(v, cols, t) {
    const p = v.pivot;
    p.labels = p.labels || {}; p.attrs = p.attrs || []; p.cond = p.cond || [];
    const numCols = cols.filter(c => c.type === 'number');
    const dims = cols.filter(c => c.type !== 'number' || c.kind === 'calc');
    const flat = p.layout === 'flat';
    const lbl = c => `<input type="text" data-act="plabel" data-col="${esc(c)}" value="${esc(p.labels[c] || '')}" placeholder="Header (optional)" aria-label="Header for ${esc(c)}">`;
    // valores conhecidos da coluna que vira colunas (para destaques)
    let colVals = String(p.colOrder || '').split(',').map(x => x.trim()).filter(Boolean);
    if (p.colDim) { const rs = A.rowsOf(t, v.source); if (rs.length) E.distinct(rs, p.colDim, 60).forEach(x => { if (x.value && !colVals.some(c => c.toLowerCase() === x.value.toLowerCase())) colVals.push(x.value); }); }
    let h = fld('Layout', seg('pivot.layout', p.layout || 'nested', [['flat', 'One row per group'], ['nested', 'Nested with subtotals']])) +
      `<span class="fl">Group rows by</span>` +
      p.rows.map((c, i) => `<div class="crow">${colSel('pivot.rows.' + i, c, cols, { rr: 1 })}${c ? lbl(c) : ''}${mv('pivot.rows', i)}${del('pivot.rows', i)}</div>`).join('') +
      (p.rows.length < (flat ? 4 : 3) ? `<div class="addrow">${addSel('pivot.rows', cols, p.rows.length ? (flat ? 'Add another grouping column…' : 'Add sub-level…') : 'Choose a column…')}</div>` : '');
    if (flat) {
      h += `<span class="fl">Info columns</span><p class="hint">Show a value of each group without splitting it, e.g. the OTC owner of each customer (most frequent value). Manual columns stay editable here.</p>` +
        p.attrs.map((a, i) => `<div class="crow">${colSel('pivot.attrs.' + i + '.col', a.col, cols, { rr: 1 })}${inp('pivot.attrs.' + i + '.label', a.label, { ph: 'Header (optional)' })}${sel('pivot.attrs.' + i + '.pos', a.pos || 'before', [['before', 'before the groups'], ['middle', 'after the groups'], ['after', 'after the totals']])}${(cols.find(c => c.key === a.col) || {}).type === 'number' ? sel('pivot.attrs.' + i + '.fmt', a.fmt || 'auto', fmtOpts('number')) : ''}${mv('pivot.attrs', i)}${del('pivot.attrs', i)}</div>`).join('') +
        addBtn('pivot.attrs', { col: '', label: '', pos: 'before' }, 'Add info column');
    }
    h += fld('Split into columns by', colSel('pivot.colDim', p.colDim, dims, { empty: 'Nothing (measures only)', rr: 1 }), 'E.g. Aging, entity, status.');
    if (p.colDim) {
      h += fld('Column order', inp('pivot.colOrder', p.colOrder, { ph: colVals.join(', ') || 'Not Yet Due, 1-30 days, …', rr: 1 }), 'Comma-separated. Values not listed go at the end, alphabetically.') +
        fld('Header of the label column', lbl(p.colDim));
    }
    h += `<span class="fl">Measures</span>` +
      p.measures.map((m, i) => `<div class="crow">${sel('pivot.measures.' + i + '.agg', m.agg, AGG_OPTS, { rr: 1 })}${m.agg === 'count' ? '' : colSel('pivot.measures.' + i + '.col', m.col, m.agg === 'distinct' ? cols : numCols, { rr: 1 })}${inp('pivot.measures.' + i + '.label', m.label, { ph: 'Label' })}${sel('pivot.measures.' + i + '.fmt', m.fmt || 'auto', fmtOpts('number'))}${p.measures.length > 1 ? del('pivot.measures', i) : ''}</div>`).join('') +
      addBtn('pivot.measures', { agg: 'sum', col: '', label: '', fmt: 'auto' }, 'Add measure') +
      fld('Total column header', inp('pivot.totalLabel', p.totalLabel, { ph: 'Total' })) +
      fld('Totals row', sel('pivot.totalRow', p.totalRow || 'all', [['all', 'every column'], ['grand', 'grand total only'], ['none', 'no totals row']])) +
      `<div class="crow"><span class="lead">Sort groups by</span>${sel('pivot.sortBy', p.sortBy, [['label', 'group name']].concat(p.measures.map((m, i) => ['m' + i, m.label || 'measure ' + (i + 1)])))}${sel('pivot.sortDir', p.sortDir, [['asc', 'ascending'], ['desc', 'descending']])}</div>` +
      `<div class="crow"><span class="lead">Show only the top</span>${inp('pivot.topN', p.topN || '', { t: 'number', type: 'num', ph: 'all', rr: 1 })}<span class="lead">groups</span></div>` +
      (p.topN > 0 ? chk('pivot.topOther', p.topOther, 'Add an "Other" row with the rest') : '');
    if (p.colDim) {
      const cvOpts = [['*', 'any value column'], ['__total', 'the total column']].concat(colVals.map(c => [c, c]));
      h += `<span class="fl">Highlights</span><p class="hint">Color cells of a column when the value meets a condition.</p>` +
        p.cond.map((c, i) => `<div class="crow">${sel('pivot.cond.' + i + '.cv', c.cv, cvOpts)}${sel('pivot.cond.' + i + '.op', c.op, ['gt', 'gte', 'lt', 'lte', 'between', 'eq', 'neq'].map(o => [o, E.OP_LABEL[o]]), { rr: 1 })}${inp('pivot.cond.' + i + '.v', c.v, { t: 'number', ph: c.op === 'between' ? 'from' : 'value' })}${c.op === 'between' ? inp('pivot.cond.' + i + '.v2', c.v2, { t: 'number', ph: 'to' }) : ''}${sel('pivot.cond.' + i + '.tone', c.tone, TONES)}${del('pivot.cond', i)}</div>`).join('') +
        addBtn('pivot.cond', { cv: colVals[0] || '*', op: 'gt', v: '0', tone: 'yellow' }, 'Add highlight') +
        (p.cond.length ? chk('condOn', v.condOn !== false, 'Highlights on (readers can switch them off with the Highlights button)') : '') +
        chk('pivot.heat', p.heat, 'Heat map on cells');
    }
    return h;
  }

  function kpiEd(t, v, cols) {
    const numCols = cols.filter(c => c.type === 'number');
    return v.kpis.map((k, i) => {
      if (!k.filter) k.filter = { col: '', op: 'eq', v: '' };
      return `<div class="kpirow">
        <div class="crow">${inp('kpis.' + i + '.label', k.label, { ph: 'Figure name' })}${sel('kpis.' + i + '.agg', k.agg, AGG_OPTS, { rr: 1 })}${k.agg === 'count' ? '' : colSel('kpis.' + i + '.col', k.col, k.agg === 'distinct' ? cols : numCols)}${sel('kpis.' + i + '.fmt', k.fmt || 'auto', fmtOpts('number'))}${mv('kpis', i)}${del('kpis', i)}</div>
        ${condRow(t, v.source, cols, 'kpis.' + i + '.filter', k.filter, '', { lead: 'only when', empty: 'always (no condition)' })}
      </div>`;
    }).join('') + addBtn('kpis', { label: '', agg: 'sum', col: '', fmt: 'auto' }, 'Add figure');
  }

  function chipsEd(path, arr, cols, meta) {
    return `<div class="chips">${arr.map((c, i) => `<span class="chip">${esc(meta.has(c) ? meta.get(c).label : c + ' (missing)')}<button data-act="del" data-path="${path}" data-i="${i}" aria-label="Remove">×</button></span>`).join('')}</div>` +
      `<div class="addrow">${addSel(path, cols.filter(c => !arr.includes(c.key)), 'Add column…')}</div>`;
  }

  // ================= colunas calculadas =================
  const CALC_TYPES = [['lookup', 'Look up in a list'], ['days', 'Days since a date'], ['bucket', 'Value buckets'], ['map', 'Value mapping'], ['formula', 'Formula']];
  function edCalc(t, c) {
    const idx = t.calcColumns.indexOf(c);
    const earlier = new Set(t.calcColumns.slice(0, idx).map(x => 'c:' + x.id));
    const cols = A.columnsOf(t, c.source).filter(x => x.kind === 'raw' || earlier.has(x.key));
    let p = '';
    if (c.type === 'days') {
      p = fld('Date column', colSel('col', c.col, cols.filter(x => x.type === 'date'), { rr: 1 })) +
        fld('Count up to', sel('ref', c.ref || 'upload', [['upload', 'the date the file was uploaded'], ['today', 'today (the day someone opens it)']], { rr: 1 }),
          'Positive = the date has passed. E.g. days past due from the due date.');
    } else if (c.type === 'bucket') {
      const labels = E.bucketLabels(c);
      p = fld('Numeric column', colSel('col', c.col, cols.filter(x => x.type === 'number'), { rr: 1 })) +
        fld('Bucket limits', inp('edges', c.edges, { ph: '0, 30, 60, 90', rr: 1 }), 'Each number closes a bucket (inclusive).') +
        fld('Bucket names (optional)', inp('labels', c.labels, { ph: labels.join(', '), rr: 1 }), 'Comma-separated, in order. Leave empty to use automatic names.') +
        `<div class="chips ro">${labels.map(l => `<span class="chip">${esc(l)}</span>`).join('')}</div>`;
    } else if (c.type === 'lookup') {
      const lists = S.cfg.lists || {};
      const L = lists[c.list];
      const lc = L ? L.columns.map(x => [x, x]) : [];
      p = fld('Value to look up', colSel('col', c.col, cols, { rr: 1 }), 'Works like XLOOKUP. Spaces, capital letters and leading zeros are ignored when matching.') +
        fld('Look it up in', sel('list', c.list, Object.keys(lists).map(id => [id, lists[id].name || id]), { rr: 1 })) +
        (L ? fld('Matching list column', sel('listKey', c.listKey, lc, { rr: 1 })) + fld('Bring back', sel('ret', c.ret, lc, { rr: 1 })) : '') +
        fld('When not found', inp('fallbackText', c.fallbackText, { ph: 'leave blank' }));
      const rows = A.rowsOf(t, c.source);
      if (rows.length && c.col) {
        const keys = new Set(rows.map(r => E.normKey(r[c.col])).filter(Boolean));
        const miss = new Set(rows.filter(r => E.isBlank(r['c:' + c.id]) && E.normKey(r[c.col])).map(r => E.normKey(r[c.col])));
        p += `<p class="hint">${A.nInt(keys.size - miss.size)} of ${A.nInt(keys.size)} values found in the list.${miss.size ? ` <button class="link" data-act="ed" data-kind="list" data-id="${esc(c.list)}">See the ${A.nInt(miss.size)} missing</button>` : ''}</p>`;
      }
    } else if (c.type === 'map') {
      p = fld('Source column', colSel('col', c.col, cols, { rr: 1 })) +
        fld('Rules (one per line)', ta('mapping', c.mapping, { rows: 6, ph: 'BR1 => Brazil\nMX1 => Mexico' }), 'Format: original value => new value. Not case-sensitive.') +
        fld('When no rule matches', sel('fallback', c.fallback || 'keep', [['keep', 'keep the original value'], ['text', 'use a fixed text']], { rr: 1 })) +
        (c.fallback === 'text' ? fld('Fixed text', inp('fallbackText', c.fallbackText, { ph: 'Other' })) : '');
    } else {
      p = fld('Formula', ta('expr', c.expr, { rows: 4, ph: "[Days Late] > 90 ? 'Critical' : 'Normal'" }),
        'Use [Column name]. Functions: num(x) turns a value into a number, days(date) counts days up to the upload. JavaScript operators: + - * / > < ? :') +
        fld('Result type', sel('resultType', c.resultType || 'number', [['number', 'number'], ['text', 'text'], ['date', 'date']], { rr: 1 }));
    }
    const rows = A.rowsOf(t, c.source);
    const dist = rows.length ? E.distinct(rows, 'c:' + c.id, 14) : [];
    const fmt = x => A.fv(x, 'auto', E.calcType(c));
    return `<div class="ed" data-obj="calc">
      <div class="ed-head"><h2>${esc(c.label || 'Calculated column')}</h2><div class="ed-acts"><button class="btn ghost sm danger" data-act="del-calc">Delete</button></div></div>
      ${sec('Definition', fld('Column name', inp('label', c.label, { nav: 1 })) + (A.sourcesOf(t).length > 1 ? fld('Source sheet', sel('source', c.source, A.sourcesOf(t).map(s => [s, s]), { rr: 1 })) : '') + fld('Calculation', seg('type', c.type, CALC_TYPES)) + p)}
      ${sec('Result on current data', dist.length ? `<table class="grid mini"><thead><tr><th>Value</th><th class="num">Rows</th></tr></thead><tbody>${dist.map(x => `<tr><td>${esc(x.value === '' ? E.EMPTY_LABEL : fmt(x.value))}</td><td class="num">${A.nInt(x.count)}</td></tr>`).join('')}</tbody></table>` : '<p class="hint">Upload a file to see the result.</p>',
        'Calculated columns can use the ones listed before them.')}
    </div>`;
  }

  function edManual(t, m) {
    const cols = A.columnsOf(t, m.source).filter(x => x.kind === 'raw');
    const d = S.data[t.id], n = d && d.notes && d.notes[m.id] ? Object.keys(d.notes[m.id]).length : 0;
    return `<div class="ed" data-obj="manual">
      <div class="ed-head"><h2>${esc(m.label || 'Manual column')}</h2><div class="ed-acts"><button class="btn ghost sm danger" data-act="del-manual">Delete</button></div></div>
      ${sec('Definition',
        fld('Column name', inp('label', m.label, { nav: 1 })) +
        (A.sourcesOf(t).length > 1 ? fld('Source sheet', sel('source', m.source, A.sourcesOf(t).map(s => [s, s]), { rr: 1 })) : '') +
        fld('Key column', colSel('keyColumn', m.keyColumn, cols, { rr: 1 }), 'Uniquely identifies each row (e.g. Reference). What you type stays linked to that row in future files.') +
        fld('Field type', sel('type', m.type || 'text', [['text', 'free text'], ['select', 'list of options']], { rr: 1 })) +
        (m.type === 'select' ? fld('Options', inp('options', m.options, { ph: 'Chased, Waiting on customer, Escalated' }), 'Comma-separated.') : ''))}
      ${sec('How to use it', `<p class="hint">Add this column to a row-list table. While signed in as developer, click a cell to type; it saves right away. ${n ? `${A.nInt(n)} values filled in so far.` : ''}</p>`)}
    </div>`;
  }

  // ================= arquivo e colunas =================
  function edFile(t) {
    const d = S.data[t.id];
    const srcs = A.sourcesOf(t);
    const ov = t.typeOverrides;
    const TY = [['', 'as detected'], ['text', 'text'], ['number', 'number'], ['date', 'date']];
    const tyLabel = { text: 'text', number: 'number', date: 'date' };
    const srcTables = srcs.map(s => {
      const sd = A.srcData(t, s);
      const cols = sd ? sd.columns : (t.schema[s] || {}).columns || [];
      const det = Object.assign({}, (t.schema[s] || {}).types, sd ? sd.types : {});
      const sample = {};
      if (sd) cols.forEach((c, i) => { const r = sd.rows.find(r => r[i] !== '' && r[i] !== null); sample[c] = r ? r[i] : ''; });
      return `<h4 class="src-h">${esc(s)} <span class="hint">${cols.length} columns${sd ? ', ' + A.nInt(sd.rows.length) + ' rows' : ', no data yet'}</span></h4>
        <div class="tbl-wrap"><table class="grid mini"><thead><tr><th>Column</th><th>Detected</th><th>Treat as</th><th>Example</th></tr></thead><tbody>
        ${cols.map(c => `<tr><td>${esc(c)}</td><td>${esc(tyLabel[det[c]] || 'text')}</td><td><select data-act="type-ov" data-src="${esc(s)}" data-col="${esc(c)}" aria-label="Type of ${esc(c)}">${opt(TY, (ov[s] || {})[c] || '')}</select></td><td class="long" title="${esc(sample[c] || '')}">${esc(String(sample[c] || '').slice(0, 40))}</td></tr>`).join('')}
        </tbody></table></div>`;
    }).join('');
    return `<div class="ed" data-obj="tracker">
      <div class="ed-head"><h2>File and columns</h2></div>
      ${sec('Current file',
        `<p>${d && d.meta ? `<b>${esc(d.meta.fileName)}</b>, uploaded ${esc(A.fmtDateTime(d.meta.uploadedAt))}, ${A.nInt(d.meta.rowCount)} rows.` : 'No file uploaded yet.'}</p>
         <div class="addrow"><button class="btn primary" data-act="upload">Upload ${esc(t.name)} file</button>${d && d.hasPrev ? '<button class="btn ghost" data-act="restore">Restore previous upload</button>' : ''}</div>`)}
      ${sec('Reading the file',
        fld('Header row', inp('headerRow', t.headerRow, { t: 'number', type: 'num' }), t.id === 'ebs' ? 'EBs on HOLD always comes with rows 1 and 2 blank, so the header is on row 3.' : 'Rows above the header are skipped. If that row is empty, the app looks for the header on its own.') +
        (srcs.length > 1 ? fld('Default sheet for new tables', sel('defaultSource', t.defaultSource, srcs.map(s => [s, s]))) : '') +
        fld('Ignore sheets whose name starts with', `<input type="text" data-bind="ignoreSheets" data-type="list" data-rerender value="${esc((t.ignoreSheets || []).join('; '))}" placeholder="e.g. Fusion">`, 'These sheets are skipped on every upload. Separate several with ;'))}
      ${sec('Known columns', srcTables, 'If a number column arrives as text (or the other way round), fix its type here. Applies to every table.')}
    </div>`;
  }

  function edSettings(t) {
    return `<div class="ed">
      <div class="ed-head"><h2>Settings</h2></div>
      <div data-obj="tracker">${sec('This tracker',
        fld('Name', inp('name', t.name, { nav: 1 })) + fld('Update day', sel('updateDay', t.updateDay === undefined ? '' : t.updateDay, [['', 'No reminder']].concat(A.DAYS.map((d, i) => [i, d])), { type: 'day' }), 'On this day, until the new file is uploaded, readers see a note that the update is not in yet.') + fld('Frequency label', inp('cadence', t.cadence, { nav: 1, ph: 'Every Monday' })) + fld('Subtitle', inp('blurb', t.blurb)))}</div>
      <div data-obj="settings">${sec('Number and date format', fld('Format', sel('locale', S.cfg.settings.locale, [['en-US', 'US (1,234.56 and 12/08/2026)'], ['en-GB', 'UK (1,234.56 and 08/12/2026)'], ['pt-BR', 'Brazil (1.234,56 and 08/12/2026)']], { rr: 1 })))}</div>
      ${sec('Settings backup',
        `<p class="hint">Every table, filter and column of both trackers in a single text. The Apps Script already keeps the last 50 versions in the _history sheet; this is an extra copy.</p>
         <div class="addrow"><button class="btn ghost" data-act="export-config">View settings</button><button class="btn ghost" data-act="import-config">Paste settings</button></div>`)}
      ${sec('Session', `<div class="addrow"><button class="btn ghost" data-act="logout">${A.A.isLocal ? 'Go to Reader' : 'Leave Developer mode and forget the password here'}</button></div>`)}
    </div>`;
  }

  // ================= arquivos de apoio =================
  function edSupp(t, f) {
    const cols = A.columnsOf(t, f.source).filter(x => x.kind === 'raw');
    const fileCols = (f.columns || []).map(c => [c, c]);
    const d = S.data[t.id];
    const filled = (f.bring || []).map(c => [c, d && d.notes && d.notes[A.suppKey(f, c)] ? Object.keys(d.notes[A.suppKey(f, c)]).length : 0]);
    return `<div class="ed" data-obj="supp">
      <div class="ed-head"><h2>${esc(f.name || 'Supplementary file')}</h2><div class="ed-acts"><button class="btn ghost sm danger" data-act="del-supp">Delete</button></div></div>
      ${sec('Upload', `<p class="hint">Works like an XLOOKUP into a file you upload every week. Only the values brought in are kept, linked to each row; the file itself is not stored. Upload the main ${esc(t.name)} file first.</p>
        <div class="addrow"><button class="btn primary" data-act="supp" data-id="${esc(f.id)}">Upload ${esc(f.name)}</button></div>
        ${filled.length ? `<p class="hint">${filled.map(([c, n]) => `${esc(c)}: ${A.nInt(n)} rows filled so far`).join('. ')}.</p>` : ''}`)}
      ${sec('Definition',
        fld('Name', inp('name', f.name, { nav: 1 })) +
        fld('Match this tracker column', colSel('matchCol', f.matchCol, cols, { rr: 1 })) +
        fld('…with this column of the file', fileCols.length ? sel('fileKey', f.fileKey, fileCols, { rr: 1 }) : inp('fileKey', f.fileKey, { ph: 'Reference' })) +
        `<span class="fl">Columns to bring</span><div class="chips">${(f.bring || []).map((c, i) => `<span class="chip">${esc(c)}<button data-act="del" data-path="bring" data-i="${i}" aria-label="Remove">×</button></span>`).join('')}</div>` +
        (fileCols.length ? `<div class="addrow"><select data-act="add-sel" data-path="bring" aria-label="Add column"><option value="">Add column…</option>${f.columns.filter(c => !(f.bring || []).includes(c)).map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></div>` : ''),
        'Each column brought in can be added to tables as "' + ((f.bring || [])[0] || 'Column') + ' (' + f.name + ')".')}
    </div>`;
  }

  // ================= listas de consulta (Account owner) =================
  const cleanCell = v => String(v === null || v === undefined ? '' : v).replace(/\s*\n\s*/g, ' / ').replace(/\s+/g, ' ').replace(/^\/ | \/$/g, '').trim();
  function edList(id) {
    const L = S.cfg.lists[id];
    const ki = Math.max(0, L.columns.indexOf(L.key));
    const count = {};
    L.rows.forEach(r => { const k = E.normKey(r[ki]); if (k) count[k] = (count[k] || 0) + 1; });
    const dups = Object.keys(count).filter(k => count[k] > 1).length;
    return `<div class="ed list-ed">
      <div class="ed-head"><h2>${esc(L.name)}</h2></div>
      ${sec('About this list', `<p class="hint">Shared by both trackers. Tables use it through a "Look up in a list" calculated column, matching on <b>${esc(L.key)}</b> (like XLOOKUP). Edits save on their own.</p>
        <div class="addrow"><button class="btn primary" data-act="list-import">Import from Excel</button><button class="btn ghost" data-act="list-export">Download Excel</button><button class="btn ghost" data-act="list-add">Add row</button></div>`)}
      <section class="es">
        <div class="crow"><input type="search" data-act="list-search" placeholder="Search ${A.nInt(L.rows.length)} rows" aria-label="Search the list"></div>
        ${dups ? `<p class="hint warn-t">${A.nInt(dups)} ${esc(L.key)} value(s) appear more than once (marked). The first row wins.</p>` : ''}
        <div class="tbl-wrap list-wrap"><table class="grid mini list-tbl">
          <thead><tr>${L.columns.map(c => `<th>${esc(c)}</th>`).join('')}<th></th></tr></thead>
          <tbody>${L.rows.map((r, i) => `<tr${count[E.normKey(r[ki])] > 1 ? ' class="dup"' : ''}>${L.columns.map((c, j) => `<td><input type="text" data-act="lcell" data-r="${i}" data-c="${j}" value="${esc(r[j] === null || r[j] === undefined ? '' : r[j])}" aria-label="${esc(c)}"></td>`).join('')}<td><button class="ic" data-act="ldel" data-r="${i}" aria-label="Delete row">×</button></td></tr>`).join('') || `<tr><td colspan="${L.columns.length + 1}" class="empty">The list is empty. Import the ${esc(L.name)} file or add rows.</td></tr>`}</tbody>
        </table></div>
      </section>
    </div>`;
  }

  /** Valores dos trackers que a lista ainda não cobre (ex.: clientes sem dono). */
  function listGaps(id) {
    const out = [];
    A.trackers().forEach(t => (t.calcColumns || []).filter(c => c.type === 'lookup' && c.list === id && c.col).forEach(c => {
      const rows = A.rowsOf(t, c.source);
      if (!rows.length) return;
      const nameCol = A.columnsOf(t, c.source).find(x => x.kind === 'raw' && /name/i.test(x.key) && x.key !== c.col);
      const seen = new Map();
      rows.forEach(r => { if (!E.isBlank(r['c:' + c.id])) return; const k = E.normKey(r[c.col]); if (!k || seen.has(k)) return; seen.set(k, { key: String(r[c.col]).replace(/^0+(?=\d)/, ''), name: nameCol ? r[nameCol.key] : '' }); });
      out.push({ t, c, items: [...seen.values()] });
    }));
    return out;
  }
  function listPreview(id) {
    const L = S.cfg.lists[id];
    const gaps = listGaps(id);
    if (!gaps.length) return `<div class="pv-head"><h3>Missing from the list</h3></div><div class="state small"><p>Upload a tracker file to see which values are not in the ${esc(L.name)} list yet.</p></div>`;
    return gaps.map(g => `<div class="pv-head"><h3>Not in the list: ${esc(g.t.name)}</h3><span>${A.nInt(g.items.length)} value(s) of ${esc(g.c.col)} without a match</span></div>
      ${g.items.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${esc(g.c.col)}</th><th>Name in the file</th><th></th></tr></thead><tbody>
        ${g.items.slice(0, 300).map(x => `<tr><td>${esc(x.key)}</td><td>${esc(x.name || '')}</td><td class="num"><button class="btn ghost sm" data-act="list-add" data-key="${esc(x.key)}" data-name="${esc(x.name || '')}">Add to list</button></td></tr>`).join('')}
      </tbody></table></div>` : `<div class="state small"><p>Every value is covered.</p></div>`}`).join('');
  }

  function listImport(id) {
    const L = S.cfg.lists[id];
    A.modal(`<div class="m-head"><h2>Import ${esc(L.name)}</h2><button class="x" data-act="modal-close" aria-label="Close">×</button></div>
      <p class="m-sub">Use a file with the columns ${L.columns.map(c => '<b>' + esc(c) + '</b>').join(', ')} in the first row.</p>
      <label class="drop" id="drop"><input type="file" id="file-in" accept=".xlsx,.xls,.csv" hidden><strong>Drag the file here</strong><span>or click to choose it</span></label>
      <div id="up-res"></div>`, { wide: true });
    const inp = $('#file-in'), drop = $('#drop');
    const go = async file => {
      const box = $('#up-res');
      let sheets;
      try { sheets = await A.parseWorkbook(file, { headerRow: 1, ignoreSheets: [] }); } catch (e) { box.innerHTML = `<p class="err">Could not read the file: ${esc(e.message)}</p>`; return; }
      const lc = x => String(x).trim().toLowerCase();
      const sh = sheets.find(x => x.columns.some(c => lc(c) === lc(L.key)));
      if (!sh) { box.innerHTML = `<p class="err">No "${esc(L.key)}" column found.</p>`; return; }
      const map = L.columns.map(c => sh.columns.findIndex(x => lc(x) === lc(c)));
      const incoming = sh.rows.map(r => map.map(i => i < 0 ? '' : cleanCell(r[i]))).filter(r => r.some(Boolean));
      const ki = L.columns.indexOf(L.key);
      const cur = new Map(L.rows.map(r => [E.normKey(r[ki]), r]));
      let added = 0, changed = 0;
      incoming.forEach(r => { const c = cur.get(E.normKey(r[ki])); if (!c) added++; else if (c.join('\u0001') !== r.join('\u0001')) changed++; });
      box.innerHTML = `<table class="grid up-tbl"><tbody>
          <tr><td>Rows in the file</td><td class="num">${A.nInt(incoming.length)}</td></tr>
          <tr><td>New ${esc(L.key)} values</td><td class="num">${A.nInt(added)}</td></tr>
          <tr><td>Rows that change</td><td class="num">${A.nInt(changed)}</td></tr></tbody></table>
        ${map.some(i => i < 0) ? `<p class="err">Missing columns: ${esc(L.columns.filter((c, j) => map[j] < 0).join(', '))}.</p>` : ''}
        <p class="m-sub">Line breaks and extra spaces inside cells are cleaned up.</p>
        <div class="m-actions"><button class="btn" data-act="modal-close">Cancel</button><button class="btn ghost" id="imp-replace">Replace the whole list</button><button class="btn primary" id="imp-merge">Add new and update existing</button></div>`;
      const done = msg => { S.listV = (S.listV || 0) + 1; A.closeModal(); A.dirty(); A.render(); A.toast(msg); };
      $('#imp-merge').onclick = () => {
        incoming.forEach(r => { const k = E.normKey(r[ki]); const c = L.rows.find(x => E.normKey(x[ki]) === k); if (c) L.columns.forEach((_, j) => { if (r[j] !== '') c[j] = r[j]; }); else L.rows.push(r); });
        done(`${L.name}: ${A.nInt(added)} added, ${A.nInt(changed)} updated.`);
      };
      $('#imp-replace').onclick = () => { L.rows = incoming; done(`${L.name} replaced with ${A.nInt(incoming.length)} rows.`); };
    };
    inp.onchange = () => inp.files[0] && go(inp.files[0]);
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) go(f); });
  }

  // ================= quem tem acesso =================
  let ACC = null, accBusy = false;
  async function loadAccess(force) {
    if (ACC && !force) return;
    try { ACC = await A.A.getAccess(); } catch (e) { ACC = { error: e.message }; }
    if (S.edit.kind === 'access') render(A.T());
  }
  function edAccess() {
    if (A.A.isLocal) return `<div class="ed"><div class="ed-head"><h2>People with access</h2></div>${sec('Local mode', '<p class="hint">Access control works once the Apps Script URL is set in js/config.js. In local mode everything stays in this browser.</p>')}</div>`;
    if (!ACC) { loadAccess(); return `<div class="ed"><div class="ed-head"><h2>People with access</h2></div><div class="state small"><div class="spin"></div><p>Loading…</p></div></div>`; }
    if (ACC.error) return `<div class="ed"><div class="ed-head"><h2>People with access</h2></div><p class="err">Could not load the list: ${esc(ACC.error)}</p><button class="btn ghost" data-act="acc-reload">Try again</button></div>`;
    const dom = (ACC.domains || []).map(d => '@' + d).join(' or ');
    return `<div class="ed">
      <div class="ed-head"><h2>People with access</h2></div>
      ${ACC.open ? `<div class="upd acc-open"><div class="upd-t"><strong>Anyone with an ${esc(dom)} e-mail can sign in right now</strong><span>Add people below, or put your e-mail in ADMIN_EMAILS in the Apps Script, to limit access to the list.</span></div></div>` : ''}
      ${sec('Add a person', `<p class="hint">They sign in with this e-mail and a one-time code. Only ${esc(dom)} addresses can be added. Changes apply right away.</p>
        <form class="crow" id="acc-form"><input type="email" id="acc-email" placeholder="name${ACC.domains && ACC.domains[0] ? '@' + esc(ACC.domains[0]) : ''}" aria-label="E-mail to add"><button class="btn primary"${accBusy ? ' disabled' : ''}>Add</button></form>`)}
      ${sec('Can sign in', `
        ${(ACC.admins || []).map(e => `<div class="acc-row"><span>${esc(e)}</span><span class="tag">Admin, set in the Apps Script</span></div>`).join('')}
        ${(ACC.emails || []).map(e => `<div class="acc-row"><span>${esc(e)}</span><button class="btn ghost sm danger" data-act="acc-del" data-email="${esc(e)}"${accBusy ? ' disabled' : ''}>Remove access</button></div>`).join('') || '<p class="hint">Nobody added yet.</p>'}`,
        'Removing someone blocks them immediately, even if they are signed in.')}
    </div>`;
  }
  function accessPreview() {
    if (A.A.isLocal || !ACC || ACC.error) return '';
    const ss = (ACC.sessions || []).slice().sort((a, b) => a.email.localeCompare(b.email));
    const f = iso => new Date(iso).toLocaleDateString(A.locale(), { day: '2-digit', month: 'short', year: 'numeric' });
    return `<div class="pv-head"><h3>Signed in now</h3><span>${A.nInt(ss.length)} active sign-in(s)</span></div>
      ${ss.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>E-mail</th><th>Since</th><th>Until</th><th></th></tr></thead><tbody>
        ${ss.map(x => `<tr><td>${esc(x.email)}</td><td>${esc(f(x.since))}</td><td>${esc(f(x.until))}</td><td class="num"><button class="btn ghost sm" data-act="acc-revoke" data-email="${esc(x.email)}">Sign out everywhere</button></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="state small"><p>Nobody is signed in.</p></div>'}`;
  }
  async function accSave(emails, msg) {
    accBusy = true; render(A.T());
    try { ACC = await A.A.saveAccess(emails); A.toast(msg); }
    catch (e) { A.toast('Could not save: ' + e.message, true); }
    accBusy = false; render(A.T());
  }
  document.addEventListener('submit', e => {
    if (e.target.id !== 'acc-form') return;
    e.preventDefault();
    const v = $('#acc-email').value.trim().toLowerCase();
    if (!v) return;
    const okDom = (ACC.domains || []).some(d => v.endsWith('@' + d.toLowerCase()));
    if (!okDom) return A.toast('Only ' + (ACC.domains || []).map(d => '@' + d).join(' or ') + ' addresses can be added.', true);
    if ((ACC.emails || []).includes(v) || (ACC.admins || []).map(x => x.toLowerCase()).includes(v)) return A.toast(v + ' already has access.');
    const me = String(A.A.email || '').toLowerCase();
    const list = (ACC.emails || []).concat([v]);
    const isAdmin = (ACC.admins || []).map(x => x.toLowerCase()).includes(me);
    // ao criar a lista, inclui você mesmo, senão você perderia o acesso na hora
    if (me && !isAdmin && !list.includes(me)) list.unshift(me);
    accSave(list, v + ' can now sign in.' + (list.length === 2 && list[0] === me && v !== me ? ' You were added too, so you keep your access.' : ''));
  });

  // ================= navegação e prévia =================
  function nav(t) {
    const on = (k, id) => S.edit.kind === k && (!id || S.edit.id === id) ? ' on' : '';
    return `
      <div class="nav-sec"><h3>Tables</h3>
        <ol class="nav-list">${t.views.map((v, i) => `<li class="${on('view', v.id)}">
          <button class="nl" data-act="ed" data-kind="view" data-id="${esc(v.id)}"><span class="nl-t">${esc(v.name || 'Untitled')}</span><span class="nl-m">${v.type === 'pivot' ? 'Summary' : 'Row list'}${v.published ? '' : '<span class="tag">Draft</span>'}</span></button>
          <span class="mvb"><button class="ic" data-act="mv-view" data-i="${i}" data-d="-1" aria-label="Move up">↑</button><button class="ic" data-act="mv-view" data-i="${i}" data-d="1" aria-label="Move down">↓</button></span></li>`).join('')}
        </ol><button class="btn ghost sm" data-act="new-view">New table</button></div>
      <div class="nav-sec"><h3>Data</h3>
        <button class="nl${on('file')}" data-act="ed" data-kind="file"><span class="nl-t">File and columns</span></button>
      </div>
      <div class="nav-sec"><h3>Calculated columns</h3>
        ${t.calcColumns.map(c => `<button class="nl${on('calc', c.id)}" data-act="ed" data-kind="calc" data-id="${esc(c.id)}"><span class="nl-t">${esc(c.label || 'Untitled')}</span><span class="nl-m">${esc((CALC_TYPES.find(x => x[0] === c.type) || [])[1] || '')}</span></button>`).join('')}
        <button class="btn ghost sm" data-act="new-calc">New calculated column</button></div>
      <div class="nav-sec"><h3>Manual columns</h3>
        ${t.manualColumns.map(m => `<button class="nl${on('manual', m.id)}" data-act="ed" data-kind="manual" data-id="${esc(m.id)}"><span class="nl-t">${esc(m.label || 'Untitled')}</span><span class="nl-m">key: ${esc(m.keyColumn || '?')}</span></button>`).join('')}
        <button class="btn ghost sm" data-act="new-manual">New manual column</button></div>
      <div class="nav-sec"><h3>Supplementary files</h3>
        ${(t.suppFiles || []).map(f => `<button class="nl${on('supp', f.id)}" data-act="ed" data-kind="supp" data-id="${esc(f.id)}"><span class="nl-t">${esc(f.name || 'Untitled')}</span><span class="nl-m">brings ${esc((f.bring || []).join(', ') || '?')}</span></button>`).join('')}
        <button class="btn ghost sm" data-act="new-supp">New supplementary file</button></div>
      <div class="nav-sec"><h3>Lookup lists</h3>
        ${Object.keys(S.cfg.lists || {}).map(id => { const L = S.cfg.lists[id]; return `<button class="nl${on('list', id)}" data-act="ed" data-kind="list" data-id="${esc(id)}"><span class="nl-t">${esc(L.name || id)}</span><span class="nl-m">${A.nInt((L.rows || []).length)} rows, shared by both trackers</span></button>`; }).join('')}
      </div>
      <div class="nav-sec"><h3>Access</h3>
        <button class="nl${on('access')}" data-act="ed" data-kind="access"><span class="nl-t">People with access</span><span class="nl-m">who can sign in and see the data</span></button></div>
      <div class="nav-sec"><button class="nl${on('settings')}" data-act="ed" data-kind="settings"><span class="nl-t">Settings and backup</span></button></div>`;
  }

  function rawPreview(t, source, focus) {
    const rows = A.rowsOf(t, source);
    if (!rows.length) return `<div class="state small"><p>No data for this sheet yet. Upload a file to see a preview.</p></div>`;
    let cols = A.columnsOf(t, source);
    if (focus) { const f = cols.find(c => c.key === focus); if (f) cols = [f].concat(cols.filter(c => c !== f)); }
    cols = cols.slice(0, 14);
    return `<div class="tbl-wrap"><table class="grid">
      <thead><tr>${cols.map(c => `<th class="${c.type === 'number' ? 'num' : ''}${c.key === focus ? ' focus' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody>${rows.slice(0, 60).map(r => `<tr>${cols.map(c => `<td class="${c.type === 'number' ? 'num' : ''}${c.key === focus ? ' focus' : ''}${typeof r[c.key] === 'number' && r[c.key] < 0 ? ' neg' : ''}">${esc(A.fv(r[c.key], 'auto', c.type))}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div><div class="more"><span>First 60 of ${A.nInt(rows.length)} rows, up to 14 columns</span></div>`;
  }

  function previewHtml(t) {
    const k = S.edit.kind;
    if (k === 'list') return listPreview(S.edit.id);
    if (k === 'access') return accessPreview();
    if (k === 'supp') { const f = objFor('supp', t); return f ? `<div class="pv-head"><h3>Data with the values brought in</h3><span>${esc(f.source)}</span></div>${rawPreview(t, f.source, A.suppKey(f, (f.bring || [])[0] || ''))}` : ''; }
    if (k === 'view') {
      const v = curView(t);
      if (!v) return '';
      const d = S.data[t.id];
      const note = !d ? 'Loading data…' : !(d.sources || []).length ? 'No data yet: the table stays empty until the first upload.' : v.published ? 'This is how readers see this table.' : 'Draft: readers cannot see this table yet.';
      return `<div class="pv-head"><h3>Preview</h3><span>${esc(note)}</span></div>${A.viewShell(t, v, true)}`;
    }
    if (k === 'calc') { const c = objFor('calc', t); return c ? `<div class="pv-head"><h3>Data with the calculated column</h3><span>${esc(c.source)}</span></div>${rawPreview(t, c.source, 'c:' + c.id)}` : ''; }
    if (k === 'manual') { const m = objFor('manual', t); return m ? `<div class="pv-head"><h3>Data</h3><span>${esc(m.source)}</span></div>${rawPreview(t, m.source, 'm:' + m.id)}` : ''; }
    const s = t.defaultSource || A.sourcesOf(t)[0];
    return `<div class="pv-head"><h3>Raw data</h3><span>${esc(s || '')}</span></div>${s ? rawPreview(t, s) : ''}`;
  }

  function render(t) {
    if (S.edit.kind === 'view' && !curView(t)) S.edit.id = t.views[0] ? t.views[0].id : null;
    if (S.edit.kind === 'view' && !S.edit.id) S.edit.kind = 'file';
    if (['calc', 'manual', 'supp', 'list'].includes(S.edit.kind) && !objFor(S.edit.kind, t)) S.edit = { kind: 'file', id: null };
    const main = $('#main');
    const prevScroll = $('#dev-ed') ? $('#dev-ed').scrollTop : 0;
    const sameTarget = render._last === S.edit.kind + S.edit.id + t.id;
    render._last = S.edit.kind + S.edit.id + t.id;
    main.innerHTML = `
      <div class="page dev-page">
        ${A.trackerHead(t)}
        <div class="dev${S.edit.kind === 'list' ? ' wide-ed' : ''}">
          <aside class="dev-nav" id="dev-nav">${nav(t)}</aside>
          <section class="dev-ed" id="dev-ed">${editorHtml(t)}</section>
          <section class="dev-pv" id="dev-pv">${previewHtml(t)}</section>
        </div>
      </div>`;
    if (sameTarget) $('#dev-ed').scrollTop = prevScroll;
    paintPreviewData(t);
  }
  function editorHtml(t) {
    const k = S.edit.kind;
    if (k === 'view') return edView(t, curView(t));
    if (k === 'calc') return edCalc(t, objFor('calc', t));
    if (k === 'manual') return edManual(t, objFor('manual', t));
    if (k === 'settings') return edSettings(t);
    if (k === 'supp') return edSupp(t, objFor('supp', t));
    if (k === 'list') return edList(S.edit.id);
    if (k === 'access') return edAccess();
    return edFile(t);
  }
  function paintPreviewData(t) { if (S.edit.kind === 'view') { const v = curView(t); if (v) A.fillView(t, v); } }
  function rerenderEditor(t) {
    const ed = $('#dev-ed'); if (!ed) return render(t);
    const st = ed.scrollTop; ed.innerHTML = editorHtml(t); ed.scrollTop = st;
  }
  function rerenderNav(t) { const n = $('#dev-nav'); if (n) n.innerHTML = nav(t); }
  let pvT;
  function refreshPreview(t, now) {
    clearTimeout(pvT);
    pvT = setTimeout(() => { const pv = $('#dev-pv'); if (!pv) return; pv.innerHTML = previewHtml(t); paintPreviewData(t); }, now ? 0 : 220);
  }

  // ================= eventos do editor =================
  function bindValue(el) {
    const ty = el.dataset.type;
    if (el.type === 'checkbox') return el.checked;
    if (ty === 'num') return el.value === '' ? 0 : Number(el.value);
    if (ty === 'day') return el.value === '' ? '' : Number(el.value);
    if (ty === 'list') return el.value.split(';').map(s => s.trim()).filter(Boolean);
    return el.value;
  }
  function onBind(el, isInput) {
    const t = A.T();
    const box = el.closest('[data-obj]');
    if (!box) return;
    const obj = objFor(box.dataset.obj, t);
    if (!obj) return;
    if (isInput && (el.type === 'checkbox' || el.type === 'radio' || el.tagName === 'SELECT')) return;
    if (el.type === 'radio' && !el.checked) return;
    setPath(obj, el.dataset.bind, bindValue(el));
    if (el.dataset.bind === 'condOn' && obj.id) { delete S.ui.hl[obj.id]; A.A.LS.set('razao.hl', JSON.stringify(S.ui.hl)); }
    if (el.dataset.bind === 'updateDay' && obj.updateDay !== '') obj.cadence = 'Every ' + A.DAYS[obj.updateDay];
    if (box.dataset.obj === 'view' && el.dataset.bind === 'type') {
      const v = obj; // ao virar resumo sem agrupamento, sugere a primeira coluna de texto
      if (v.type === 'pivot' && !v.pivot.rows.length) { const c = A.columnsOf(t, v.source).find(c => c.type === 'text'); if (c) v.pivot.rows = [c.key]; }
    }
    if (box.dataset.obj === 'settings' || (box.dataset.obj === 'tracker' && ['name', 'cadence', 'blurb', 'updateDay'].includes(el.dataset.bind))) {
      if (!isInput) { A.dirty(); A.render(); }
      else A.dirty();
      return;
    }
    if (!isInput && el.hasAttribute('data-rerender')) rerenderEditor(t);
    if (el.hasAttribute('data-nav')) {
      rerenderNav(t);
      const h2 = $('#dev-ed .ed-head h2'); if (h2 && (el.dataset.bind === 'name' || el.dataset.bind === 'label')) h2.textContent = el.value || 'Untitled';
    }
    refreshPreview(t);
    A.dirty();
  }

  document.addEventListener('input', e => {
    if (e.target.matches('[data-bind][data-live]')) return onBind(e.target, true);
    if (e.target.dataset.act === 'lcell') {
      const L = S.cfg.lists[S.edit.id]; if (!L) return;
      const r = +e.target.dataset.r, c = +e.target.dataset.c;
      L.rows[r][c] = e.target.value;
      S.listV = (S.listV || 0) + 1; A.dirty(); refreshPreview(A.T());
      return;
    }
    if (e.target.dataset.act === 'list-search') {
      const q = e.target.value.trim().toLowerCase();
      $$('.list-tbl tbody tr').forEach(tr => { tr.hidden = q && ![...tr.querySelectorAll('input')].some(i => i.value.toLowerCase().includes(q)); });
      return;
    }
    if (e.target.dataset.act === 'plabel') {
      const t = A.T(), v = curView(t); if (!v) return;
      v.pivot.labels = v.pivot.labels || {};
      if (e.target.value.trim()) v.pivot.labels[e.target.dataset.col] = e.target.value; else delete v.pivot.labels[e.target.dataset.col];
      refreshPreview(t); A.dirty();
    }
  });
  document.addEventListener('change', e => {
    const el = e.target, t = A.T();
    if (el.matches('[data-bind]')) return onBind(el, false);
    if (el.dataset.act === 'add-sel') {
      if (!el.value) return;
      const box = el.closest('[data-obj]'), obj = objFor(box.dataset.obj, t);
      const arr = getPath(obj, el.dataset.path);
      arr.push(el.dataset.field ? { [el.dataset.field]: el.value } : el.value);
      rerenderEditor(t); refreshPreview(t); A.dirty();
    } else if (el.dataset.act === 'pick') {
      const box = el.closest('[data-obj]'), obj = objFor(box.dataset.obj, t);
      const set = new Set(getPath(obj, el.dataset.path) || []);
      el.checked ? set.add(el.value) : set.delete(el.value);
      const arr = [...set];
      setPath(obj, el.dataset.path, arr);
      const det = el.closest('details');
      det.querySelector('summary').textContent = arr.length ? `${arr.length} selected: ${arr.slice(0, 3).map(x => x || E.EMPTY_LABEL).join(', ')}${arr.length > 3 ? '…' : ''}` : 'Choose values';
      const txt = det.nextElementSibling; if (txt) txt.value = arr.join('; ');
      refreshPreview(t); A.dirty();
    } else if (el.dataset.act === 'type-ov') {
      const s = el.dataset.src, c = el.dataset.col;
      t.typeOverrides[s] = t.typeOverrides[s] || {};
      if (el.value) t.typeOverrides[s][c] = el.value; else delete t.typeOverrides[s][c];
      refreshPreview(t); A.dirty();
    }
  });

  async function click(act, el) {
    const t = A.T();
    if (!t) return;
    const box = el.closest('[data-obj]');
    const obj = box ? objFor(box.dataset.obj, t) : null;
    switch (act) {
      case 'ed': S.edit = { kind: el.dataset.kind, id: el.dataset.id || null }; if (S.edit.kind === 'access') ACC = null; render(t); break;
      case 'new-view': {
        const v = A.normView({}, t);
        v.columns = A.columnsOf(t, v.source).filter(c => c.kind === 'raw').slice(0, 6).map(c => ({ col: c.key }));
        t.views.push(v); S.edit = { kind: 'view', id: v.id }; render(t); A.dirty(); break;
      }
      case 'dup-view': {
        const v = curView(t), c = JSON.parse(JSON.stringify(v));
        c.id = A.uid(); c.name = v.name + ' (copy)'; c.published = false;
        t.views.splice(t.views.indexOf(v) + 1, 0, c); S.edit.id = c.id; render(t); A.dirty(); break;
      }
      case 'del-view': {
        const v = curView(t);
        if (!(await A.confirmDlg('Delete the table "' + v.name + '"?', 'Delete table', true))) return;
        t.views.splice(t.views.indexOf(v), 1); S.edit.id = null; render(t); A.dirty(); break;
      }
      case 'mv-view': {
        const i = +el.dataset.i, j = i + +el.dataset.d;
        if (j < 0 || j >= t.views.length) return;
        [t.views[i], t.views[j]] = [t.views[j], t.views[i]]; rerenderNav(t); A.dirty(); break;
      }
      case 'add': getPath(obj, el.dataset.path).push(JSON.parse(el.dataset.tpl)); rerenderEditor(t); refreshPreview(t); A.dirty(); break;
      case 'del': getPath(obj, el.dataset.path).splice(+el.dataset.i, 1); rerenderEditor(t); refreshPreview(t); A.dirty(); break;
      case 'clear': setPath(obj, el.dataset.path, []); rerenderEditor(t); refreshPreview(t); A.dirty(); break;
      case 'mv': {
        const arr = getPath(obj, el.dataset.path), i = +el.dataset.i, j = i + +el.dataset.d;
        if (j < 0 || j >= arr.length) return;
        [arr[i], arr[j]] = [arr[j], arr[i]]; rerenderEditor(t); refreshPreview(t); A.dirty(); break;
      }
      case 'add-all-cols': {
        const v = curView(t);
        A.columnsOf(t, v.source).forEach(c => { if (!v.columns.some(x => x.col === c.key)) v.columns.push({ col: c.key }); });
        rerenderEditor(t); refreshPreview(t); A.dirty(); break;
      }
      case 'new-calc': {
        const src = t.defaultSource || A.sourcesOf(t)[0];
        const c = { id: A.uid(), label: 'New column', source: src, type: 'days', col: '', ref: 'upload' };
        t.calcColumns.push(c); S.edit = { kind: 'calc', id: c.id }; render(t); A.dirty(); break;
      }
      case 'del-calc': {
        const c = objFor('calc', t);
        if (!(await A.confirmDlg('Delete the calculated column "' + c.label + '"? Tables that use it will lose this column.', 'Delete column', true))) return;
        t.calcColumns.splice(t.calcColumns.indexOf(c), 1); S.edit = { kind: 'file', id: null }; render(t); A.dirty(); break;
      }
      case 'new-manual': {
        const src = t.defaultSource || A.sourcesOf(t)[0];
        const cols = A.columnsOf(t, src).filter(c => c.kind === 'raw');
        const key = (cols.find(c => /reference|number|id$/i.test(c.key)) || cols[0] || {}).key || '';
        const m = { id: A.uid(), label: 'New column', source: src, keyColumn: key, type: 'text', options: '' };
        t.manualColumns.push(m); S.edit = { kind: 'manual', id: m.id }; render(t); A.dirty(); break;
      }
      case 'del-manual': {
        const m = objFor('manual', t);
        if (!(await A.confirmDlg('Delete the manual column "' + m.label + '"? What was already typed stays in the _notes sheet.', 'Delete column', true))) return;
        t.manualColumns.splice(t.manualColumns.indexOf(m), 1); S.edit = { kind: 'file', id: null }; render(t); A.dirty(); break;
      }
      case 'export-config': {
        A.modal(`<div class="m-head"><h2>Current settings</h2><button class="x" data-act="modal-close" aria-label="Close">×</button></div>
          <p class="m-sub">Copy this text and keep it somewhere safe.</p>
          <textarea class="code" id="cfg-out" readonly rows="16">${esc(JSON.stringify(S.cfg, null, 2))}</textarea>
          <div class="m-actions"><button class="btn primary" data-act="copy-cfg">Copy</button></div>`, { wide: true });
        break;
      }
      case 'copy-cfg': {
        const ta = $('#cfg-out');
        try { await navigator.clipboard.writeText(ta.value); A.toast('Settings copied.'); }
        catch (e) { ta.select(); A.toast('Text selected; press Ctrl+C to copy.'); }
        break;
      }
      case 'import-config': {
        A.modal(`<div class="m-head"><h2>Paste settings</h2><button class="x" data-act="modal-close" aria-label="Close">×</button></div>
          <p class="m-sub">This replaces every table and column of both trackers. Uploaded data does not change.</p>
          <textarea class="code" id="cfg-in" rows="14" placeholder="Paste the text copied from View settings"></textarea>
          <p class="err" id="cfg-err" hidden></p>
          <div class="m-actions"><button class="btn" data-act="modal-close">Cancel</button><button class="btn danger" data-act="apply-cfg">Replace settings</button></div>`, { wide: true });
        break;
      }
      case 'apply-cfg': {
        try {
          const c = JSON.parse($('#cfg-in').value);
          if (!c || !Array.isArray(c.trackers) || !c.trackers.length) throw new Error('the text has no list of trackers.');
          S.cfg = c; A.S.cfg = c;
          window.App.S.cfg = c;
          // normaliza usando a mesma rotina da carga
          c.trackers.forEach(tr => { tr.views = tr.views || []; tr.calcColumns = tr.calcColumns || []; tr.manualColumns = tr.manualColumns || []; tr.schema = tr.schema || {}; tr.typeOverrides = tr.typeOverrides || {}; tr.views.forEach(v => A.normView(v, tr)); });
          c.settings = c.settings || { locale: 'en-US' };
          S.edit = { kind: 'view', id: null };
          A.closeModal(); A.dirty({ now: true }); A.render(); A.toast('Settings replaced.');
        } catch (e) { const er = $('#cfg-err'); er.hidden = false; er.textContent = 'Invalid text: ' + e.message; }
        break;
      }
      case 'list-add': {
        const L = S.cfg.lists[S.edit.kind === 'list' ? S.edit.id : 'owners'];
        const row = L.columns.map(() => '');
        if (el.dataset.key) { row[L.columns.indexOf(L.key)] = el.dataset.key; const ci = L.columns.findIndex(c => /customer|name/i.test(c) && c !== L.key); if (ci >= 0) row[ci] = el.dataset.name || ''; }
        L.rows.unshift(row); S.listV = (S.listV || 0) + 1;
        if (S.edit.kind !== 'list') S.edit = { kind: 'list', id: 'owners' };
        render(t); A.dirty();
        const first = $('.list-tbl tbody input[data-c="' + (el.dataset.key ? L.columns.length - 1 : 0) + '"]'); if (first) first.focus();
        break;
      }
      case 'ldel': {
        const L = S.cfg.lists[S.edit.id];
        L.rows.splice(+el.dataset.r, 1); S.listV = (S.listV || 0) + 1;
        rerenderEditor(t); refreshPreview(t); rerenderNav(t); A.dirty(); break;
      }
      case 'list-import': listImport(S.edit.id); break;
      case 'list-export': {
        const L = S.cfg.lists[S.edit.id];
        if (!window.XLSX) return A.toast('The Excel library did not load.', true);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([L.columns].concat(L.rows)), 'List');
        try { XLSX.writeFile(wb, L.name + '.xlsx'); } catch (e) { A.toast('The browser blocked the download.', true); }
        break;
      }
      case 'new-supp': {
        const src = t.defaultSource || A.sourcesOf(t)[0];
        const f = { id: A.uid(), name: 'New file', source: src, matchCol: '', fileKey: '', bring: [], columns: [] };
        t.suppFiles.push(f); S.edit = { kind: 'supp', id: f.id }; render(t); A.dirty(); break;
      }
      case 'del-supp': {
        const f = objFor('supp', t);
        if (!(await A.confirmDlg('Delete the supplementary file "' + f.name + '"? Values already brought in stay in the _notes sheet.', 'Delete', true))) return;
        t.suppFiles.splice(t.suppFiles.indexOf(f), 1); S.edit = { kind: 'file', id: null }; render(t); A.dirty(); break;
      }
      case 'acc-reload': ACC = null; render(t); break;
      case 'acc-del': {
        const em = el.dataset.email;
        const me = String(A.A.email || '').toLowerCase();
        const selfLock = em === me && !(ACC.admins || []).map(x => x.toLowerCase()).includes(me);
        if (!(await A.confirmDlg(selfLock ? 'This is your own e-mail. Removing it signs you out and you lose access until an admin adds you back. Continue?' : 'Remove access for ' + em + '? They are signed out right away.', 'Remove access', true))) return;
        accSave((ACC.emails || []).filter(x => x !== em), em + ' no longer has access.'); break;
      }
      case 'acc-revoke': {
        try { ACC = await A.A.revokeEmail(el.dataset.email); A.toast(el.dataset.email + ' was signed out everywhere.'); } catch (e) { A.toast(e.message, true); }
        render(t); break;
      }
      case 'logout':
        if (!A.A.isLocal) { A.A.setDevKey(''); S.devOk = false; }
        A.setMode('view'); break;
    }
  }

  window.Editor = { render, click };
})();
