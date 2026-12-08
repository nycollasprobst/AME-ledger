/* AME Ledger — data engine (pure, no DOM).
   Filters, calculated columns, sorting, aggregation, pivot summaries and formatting. */
(function (root) {
  'use strict';

  const DAY = 86400000;

  // ---------- tipos e valores ----------
  function isBlank(v) { return v === null || v === undefined || (typeof v === 'string' && v.trim() === ''); }

  function parseDate(v) {
    if (isBlank(v)) return null;
    if (v instanceof Date) return isNaN(v) ? null : v;
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); // dd/mm/aaaa
    if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
    return null;
  }

  function toNumber(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (isBlank(v)) return null;
    let s = String(v).trim().replace(/\s/g, '');
    if (/^(null|n\/a|na|-)$/i.test(s)) return null;
    // aceita 1.234,56 e 1,234.56
    if (/^-?[\d.]+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
    const n = Number(s);
    return isFinite(n) ? n : null;
  }

  function isoDate(d, withTime) {
    const p = n => String(n).padStart(2, '0');
    let s = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    if (withTime) s += ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    return s;
  }

  function coerce(v, type) {
    if (isBlank(v)) return null;
    if (type === 'number') return toNumber(v);
    if (type === 'date') {
      if (v instanceof Date) return isoDate(v, v.getHours() || v.getMinutes());
      const d = parseDate(v);
      return d ? String(v).trim() : String(v);
    }
    return typeof v === 'string' ? v.trim() : String(v);
  }

  function inferType(values) {
    let n = 0, d = 0, t = 0;
    for (const v of values) {
      if (isBlank(v)) continue;
      if (typeof v === 'number') n++;
      else if (v instanceof Date) d++;
      else t++;
      if (n + d + t > 400) break;
    }
    if (n && !d && !t) return 'number';
    if (d && !n && !t) return 'date';
    return 'text';
  }

  // ---------- colunas calculadas ----------
  function bucketLabels(def) {
    const edges = parseEdges(def.edges);
    const custom = String(def.labels || '').split(',').map(s => s.trim()).filter(Boolean);
    const auto = [];
    edges.forEach((e, i) => {
      if (i === 0) auto.push('≤ ' + e);
      else auto.push((edges[i - 1] + 1) + '–' + e);
    });
    if (edges.length) auto.push('> ' + edges[edges.length - 1]);
    return auto.map((a, i) => custom[i] || a);
  }
  function parseEdges(s) {
    return String(s || '').split(/[;,\s]+/).map(Number).filter(x => isFinite(x)).sort((a, b) => a - b);
  }

  function compileFormula(expr) {
    const js = String(expr || '').replace(/\[([^\]]+)\]/g, (_, c) => 'r[' + JSON.stringify(c) + ']');
    try {
      // eslint-disable-next-line no-new-func
      return new Function('r', 'num', 'days', 'date', '"use strict"; return (' + js + ');');
    } catch (e) { return null; }
  }

  /** Chave de cruzamento: sem espaços nas pontas, sem maiúsculas e sem zeros à esquerda. */
  function normKey(v) {
    if (isBlank(v)) return '';
    let s = typeof v === 'number' ? String(v) : String(v).trim();
    s = s.toLowerCase();
    if (/^\d+(\.0+)?$/.test(s)) s = s.replace(/\.0+$/, '').replace(/^0+(?=\d)/, '');
    return s;
  }

  /** Chave para cruzar arquivos de apoio (ex.: CARA report) pela referência do ticket.
   *  "EB123456", "EB 123456", "eb-123456" viram todos "eb123456"; outros valores perdem os espaços internos. */
  function refKey(v) {
    let s = normKey(v);
    if (!s) return '';
    const m = s.match(/(?:^|[^a-z])eb\s*[-_.]?\s*(\d{6})(?!\d)/);
    return m ? 'eb' + m[1] : s.replace(/\s+/g, '');
  }

  function makeCalc(def, refDate, ctx) {
    const key = 'c:' + def.id;
    if (def.type === 'lookup') {
      const L = ctx && ctx.lists ? ctx.lists[def.list] : null;
      const map = new Map();
      if (L && L.columns) {
        const ki = L.columns.indexOf(def.listKey), ri = L.columns.indexOf(def.ret);
        if (ki >= 0 && ri >= 0) (L.rows || []).forEach(r => { const k = normKey(r[ki]); if (k && !map.has(k)) map.set(k, r[ri]); });
      }
      return r => {
        const k = normKey(r[def.col]);
        const v = k && map.has(k) ? map.get(k) : null;
        return isBlank(v) ? (def.fallbackText || null) : v;
      };
    }
    if (def.type === 'days') {
      return r => {
        const d = parseDate(r[def.col]);
        if (!d) return null;
        const a = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
        const b = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        return Math.round((a - b) / DAY);
      };
    }
    if (def.type === 'bucket') {
      const edges = parseEdges(def.edges), labels = bucketLabels(def);
      return r => {
        const v = toNumber(r[def.col]);
        if (v === null) return null;
        for (let i = 0; i < edges.length; i++) if (v <= edges[i]) return labels[i];
        return labels[edges.length];
      };
    }
    if (def.type === 'map') {
      const map = new Map();
      String(def.mapping || '').split('\n').forEach(line => {
        const m = line.split(/=>|→/);
        if (m.length >= 2) map.set(m[0].trim().toLowerCase(), m.slice(1).join('=>').trim());
      });
      return r => {
        const raw = r[def.col];
        const k = isBlank(raw) ? '' : String(raw).trim().toLowerCase();
        if (map.has(k)) return map.get(k);
        return def.fallback === 'keep' || !def.fallback ? (isBlank(raw) ? null : raw) : def.fallbackText || null;
      };
    }
    if (def.type === 'formula') {
      const fn = compileFormula(def.expr);
      const days = v => { const d = parseDate(v); return d ? Math.round((refDate - d) / DAY) : null; };
      return r => {
        if (!fn) return null;
        try { const v = fn(r, toNumber, days, parseDate); return v === undefined || (typeof v === 'number' && !isFinite(v)) ? null : v; }
        catch (e) { return null; }
      };
    }
    return () => null;
  }

  function calcType(def) {
    if (def.type === 'days') return 'number';
    if (def.type === 'formula') return def.resultType || 'number';
    return 'text'; // bucket, map, lookup
  }

  /** Acrescenta colunas calculadas (na ordem) a cópias das linhas. */
  function materialize(rows, calcDefs, refDate) {
    if (!calcDefs || !calcDefs.length) return rows;
    const fns = calcDefs.map(d => [ 'c:' + d.id, makeCalc(d, refDate) ]);
    return rows.map(r => {
      const o = Object.assign({}, r);
      for (const [k, f] of fns) o[k] = f(o);
      return o;
    });
  }

  // ---------- filtros ----------
  const OPS = {
    text:   ['eq', 'neq', 'in', 'nin', 'contains', 'ncontains', 'starts', 'empty', 'nempty'],
    number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'in', 'nin', 'empty', 'nempty'],
    date:   ['before', 'after', 'between', 'lastN', 'olderN', 'eq', 'empty', 'nempty']
  };
  const OP_LABEL = {
    eq: 'equals', neq: 'does not equal', in: 'is one of', nin: 'is none of',
    contains: 'contains', ncontains: 'does not contain', starts: 'starts with',
    gt: 'greater than', gte: 'at least', lt: 'less than', lte: 'at most', between: 'between',
    empty: 'is blank', nempty: 'is not blank',
    before: 'before', after: 'after', lastN: 'in the last N days', olderN: 'more than N days ago'
  };

  const OP_LABEL_PT = {
    eq: 'é igual a', neq: 'é diferente de', in: 'é um destes', nin: 'não é nenhum destes',
    contains: 'contém', ncontains: 'não contém', starts: 'começa com',
    gt: 'maior que', gte: 'maior ou igual a', lt: 'menor que', lte: 'menor ou igual a', between: 'entre',
    empty: 'está vazio', nempty: 'não está vazio',
    before: 'antes de', after: 'depois de', lastN: 'nos últimos N dias', olderN: 'há mais de N dias'
  };

  function norm(v) { return isBlank(v) ? '' : String(v).trim().toLowerCase(); }

  function test(value, cond, type, refDate) {
    const op = cond.op;
    if (op === 'empty') return isBlank(value);
    if (op === 'nempty') return !isBlank(value);
    if (op === 'in' || op === 'nin') {
      const list = (Array.isArray(cond.v) ? cond.v : [cond.v]).map(norm);
      const hit = list.includes(norm(value));
      return op === 'in' ? hit : !hit;
    }
    if (type === 'number') {
      const n = toNumber(value), a = toNumber(cond.v), b = toNumber(cond.v2);
      if (op === 'neq') return n !== a;
      if (n === null) return false;
      switch (op) {
        case 'eq': return n === a;
        case 'gt': return a !== null && n > a;
        case 'gte': return a !== null && n >= a;
        case 'lt': return a !== null && n < a;
        case 'lte': return a !== null && n <= a;
        case 'between': return (a === null || n >= a) && (b === null || n <= b);
      }
      return true;
    }
    if (type === 'date') {
      const d = parseDate(value);
      if (!d) return false;
      const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
      const t = day(d), a = parseDate(cond.v), b = parseDate(cond.v2);
      switch (op) {
        case 'before': return a ? t < day(a) : true;
        case 'after': return a ? t > day(a) : true;
        case 'eq': return a ? t === day(a) : true;
        case 'between': return (!a || t >= day(a)) && (!b || t <= day(b));
        case 'lastN': { const n = toNumber(cond.v); return n === null || (day(refDate) - t) / DAY <= n && t <= day(refDate); }
        case 'olderN': { const n = toNumber(cond.v); return n === null || (day(refDate) - t) / DAY > n; }
      }
      return true;
    }
    const s = norm(value), v = norm(cond.v);
    switch (op) {
      case 'eq': return s === v;
      case 'neq': return s !== v;
      case 'contains': return s.includes(v);
      case 'ncontains': return !s.includes(v);
      case 'starts': return s.startsWith(v);
    }
    return true;
  }

  function isActive(f) {
    if (!f || !f.col || !f.op) return false;
    if (f.op === 'empty' || f.op === 'nempty') return true;
    if (f.op === 'in' || f.op === 'nin') return Array.isArray(f.v) && f.v.length > 0;
    if (f.op === 'between') return !isBlank(f.v) || !isBlank(f.v2);
    return !isBlank(f.v);
  }

  function applyFilters(rows, filters, mode, typeOf, refDate) {
    const act = (filters || []).filter(isActive);
    if (!act.length) return rows;
    const any = mode === 'any';
    return rows.filter(r => {
      for (const f of act) {
        const ok = test(r[f.col], f, typeOf(f.col), refDate);
        if (any && ok) return true;
        if (!any && !ok) return false;
      }
      return !any;
    });
  }

  // ---------- ordenação ----------
  function cmp(a, b, type) {
    const ba = isBlank(a), bb = isBlank(b);
    if (ba && bb) return 0;
    if (ba) return 1;
    if (bb) return -1;
    if (type === 'number') return toNumber(a) - toNumber(b);
    if (type === 'date') { const x = parseDate(a), y = parseDate(b); return (x ? x.getTime() : 0) - (y ? y.getTime() : 0); }
    return String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
  }

  function sortRows(rows, sort, typeOf) {
    const s = (sort || []).filter(x => x.col);
    if (!s.length) return rows;
    return rows.slice().sort((x, y) => {
      for (const k of s) {
        const c = cmp(x[k.col], y[k.col], typeOf(k.col));
        if (c) return k.dir === 'desc' ? -c : c;
      }
      return 0;
    });
  }

  // ---------- agregação ----------
  const AGG_LABEL = { count: 'Row count', sum: 'Sum', avg: 'Average', min: 'Minimum', max: 'Maximum', distinct: 'Distinct count' };

  const AGG_LABEL_PT = { count: 'Contagem de linhas', sum: 'Soma', avg: 'Média', min: 'Mínimo', max: 'Máximo', distinct: 'Contagem de distintos' };

  function aggregate(rows, agg, col) {
    if (agg === 'count') return rows.length;
    if (agg === 'distinct') { const s = new Set(); for (const r of rows) if (!isBlank(r[col])) s.add(norm(r[col])); return s.size; }
    let sum = 0, n = 0, min = null, max = null;
    for (const r of rows) {
      const v = toNumber(r[col]);
      if (v === null) continue;
      sum += v; n++;
      if (min === null || v < min) min = v;
      if (max === null || v > max) max = v;
    }
    if (agg === 'sum') return Math.round(sum * 1e8) / 1e8;
    if (agg === 'avg') return n ? sum / n : null;
    if (agg === 'min') return min;
    if (agg === 'max') return max;
    return null;
  }

  function distinct(rows, col, limit) {
    const m = new Map();
    for (const r of rows) {
      const v = r[col];
      const k = isBlank(v) ? '' : String(v).trim();
      m.set(k, (m.get(k) || 0) + 1);
    }
    let arr = [...m.entries()].map(([value, count]) => ({ value, count }));
    arr.sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'en', { numeric: true }));
    if (limit) arr = arr.slice(0, limit);
    return arr;
  }

  // ---------- resumo (pivot) ----------
  const EMPTY_LABEL = '(blank)';
  function keyOf(v) { return isBlank(v) ? EMPTY_LABEL : String(v).trim(); }

  function orderValues(values, orderHint, typeHint) {
    if (orderHint && orderHint.length) {
      const pos = new Map(orderHint.map((v, i) => [v, i]));
      return values.slice().sort((a, b) => (pos.has(a) ? pos.get(a) : 1e9) - (pos.has(b) ? pos.get(b) : 1e9) || cmp(a, b, 'text'));
    }
    return values.slice().sort((a, b) => {
      if (a === EMPTY_LABEL) return 1;
      if (b === EMPTY_LABEL) return -1;
      return cmp(a, b, typeHint || 'text');
    });
  }

  /**
   * def: { rows:[col], colDim, measures:[{agg,col}], sortBy:'label'|'m0'.., sortDir, topN }
   * hints: { order: {col: [values]}, type: col => type }
   */
  function pivot(rows, def, hints) {
    hints = hints || {};
    const order = hints.order || {};
    const typeOf = hints.type || (() => 'text');
    const dims = (def.rows || []).filter(Boolean);
    const measures = (def.measures && def.measures.length) ? def.measures : [{ agg: 'count' }];
    const colDim = def.colDim || null;

    let colValues = [null];
    if (colDim) {
      const set = new Set(rows.map(r => keyOf(r[colDim])));
      const custom = String(def.colOrder || '').split(',').map(x => x.trim()).filter(Boolean);
      const hint = custom.length ? custom : order[colDim];
      const lower = hint ? hint.map(x => String(x).toLowerCase()) : null;
      const vals = [...set];
      colValues = lower ? vals.slice().sort((a, b) => { const ia = lower.indexOf(a.toLowerCase()), ib = lower.indexOf(b.toLowerCase()); return ((ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib)) || cmp(a, b, 'text'); })
                        : orderValues(vals, null, typeOf(colDim));
    }

    function cellsFor(subset) {
      const out = {};
      const byCol = new Map();
      if (colDim) for (const r of subset) { const k = keyOf(r[colDim]); if (!byCol.has(k)) byCol.set(k, []); byCol.get(k).push(r); }
      if (colDim) colValues.forEach(cv => { out['#|' + cv] = (byCol.get(cv) || []).length; });
      out['#|*'] = subset.length;
      measures.forEach((m, mi) => {
        if (colDim) colValues.forEach(cv => { out[mi + '|' + cv] = aggregate(byCol.get(cv) || [], m.agg, m.col); });
        out[mi + '|*'] = aggregate(subset, m.agg, m.col);
      });
      return out;
    }

    const sortIdx = def.sortBy && def.sortBy !== 'label' ? +String(def.sortBy).replace('m', '') : -1;
    const dir = def.sortDir === 'asc' ? 1 : -1;

    function build(subset, level, path) {
      if (level >= dims.length) return [];
      const col = dims[level];
      const groups = new Map();
      for (const r of subset) { const k = keyOf(r[col]); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
      let nodes = [...groups.entries()].map(([label, rs]) => ({
        label, level, path: path.concat([[col, label]]), rows: rs, cells: cellsFor(rs), children: null
      }));
      if (sortIdx >= 0 && measures[sortIdx]) {
        nodes.sort((a, b) => ((a.cells[sortIdx + '|*'] || 0) - (b.cells[sortIdx + '|*'] || 0)) * dir);
      } else {
        const ordered = orderValues(nodes.map(n => n.label), order[col], typeOf(col));
        const pos = new Map(ordered.map((v, i) => [v, i]));
        nodes.sort((a, b) => pos.get(a.label) - pos.get(b.label));
        if (def.sortBy === 'label' && def.sortDir === 'desc') nodes.reverse();
      }
      if (level === 0) nodes = applyTop(nodes, level);
      for (const n of nodes) if (!n.other) n.children = build(n.rows, level + 1, n.path);
      return nodes;
    }

    let cut = false;
    function applyTop(nodes, level) {
      if (!(def.topN > 0) || nodes.length <= def.topN) return nodes;
      const rest = nodes.slice(def.topN);
      nodes = nodes.slice(0, def.topN);
      if (def.topOther) {
        const rs = [].concat(...rest.map(n => n.rows));
        nodes.push({ label: 'Other (' + rest.length + ')', level, path: null, rows: rs, cells: cellsFor(rs), children: null, other: true });
      } else cut = true;
      return nodes;
    }
    function cmpVal(a, b, col) {
      const hint = order[col];
      if (hint && hint.length) { const ia = hint.indexOf(a), ib = hint.indexOf(b); if (ia !== ib) return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib); }
      if (a === b) return 0;
      if (a === EMPTY_LABEL) return 1;
      if (b === EMPTY_LABEL) return -1;
      return cmp(a, b, typeOf(col));
    }

    let tree;
    if (def.layout === 'flat' && dims.length) {
      // uma linha por combinação de agrupamentos, sem subtotais
      const groups = new Map();
      for (const r of rows) {
        const vals = dims.map(d => keyOf(r[d]));
        const k = vals.join('\u0001');
        if (!groups.has(k)) groups.set(k, { vals, rows: [] });
        groups.get(k).rows.push(r);
      }
      let nodes = [...groups.values()].map(g => ({ label: g.vals.join(' › '), vals: g.vals, level: 0, path: dims.map((d, i) => [d, g.vals[i]]), rows: g.rows, cells: cellsFor(g.rows), children: null }));
      if (sortIdx >= 0 && measures[sortIdx]) nodes.sort((a, b) => ((a.cells[sortIdx + '|*'] || 0) - (b.cells[sortIdx + '|*'] || 0)) * dir);
      else {
        const d2 = def.sortBy === 'label' && def.sortDir === 'desc' ? -1 : 1;
        nodes.sort((a, b) => { for (let i = 0; i < dims.length; i++) { const c = cmpVal(a.vals[i], b.vals[i], dims[i]); if (c) return c * d2; } return 0; });
      }
      tree = applyTop(nodes, 0);
    } else {
      tree = build(rows, 0, []);
    }
    const shownRows = cut ? [].concat(...tree.map(n => n.rows)) : rows;
    return { dims, colDim, colValues, measures, tree, total: cellsFor(shownRows), count: shownRows.length, cut };
  }

  // ---------- formatação ----------
  const FMT_LABEL = {
    auto: 'Automatic', text: 'Text', int: 'Whole number', num2: 'Number (2 decimals)',
    eur: 'Euro (€)', usd: 'US dollar ($)', usda: 'US dollar, negatives in ( )', eura: 'Euro, negatives in ( )', brl: 'Brazilian real (R$)', compact: 'Compact (1.2M)',
    pct: 'Percent', date: 'Date', datetime: 'Date and time'
  };

  const FMT_LABEL_PT = {
    auto: 'Automático', text: 'Texto', int: 'Número inteiro', num2: 'Número (2 casas)',
    eur: 'Euro (€)', usd: 'Dólar (US$)', usda: 'Dólar, negativos entre ( )', eura: 'Euro, negativos entre ( )', brl: 'Real (R$)', compact: 'Compacto (1,2 mi)',
    pct: 'Percentual', date: 'Data', datetime: 'Data e hora'
  };
  const nfCache = {};
  function nf(locale, opts) {
    const k = locale + JSON.stringify(opts);
    return nfCache[k] || (nfCache[k] = new Intl.NumberFormat(locale, opts));
  }

  function format(v, fmt, type, locale) {
    locale = locale || 'en-US';
    if (isBlank(v)) return '';
    if (!fmt || fmt === 'auto') fmt = type === 'number' ? 'num2' : type === 'date' ? 'date' : 'text';
    if (fmt === 'text') return String(v);
    if (fmt === 'date' || fmt === 'datetime') {
      const d = parseDate(v);
      if (!d) return String(v);
      const o = { day: '2-digit', month: '2-digit', year: 'numeric' };
      if (fmt === 'datetime') { o.hour = '2-digit'; o.minute = '2-digit'; }
      return d.toLocaleString(locale, o);
    }
    const n = toNumber(v);
    if (n === null) return String(v);
    switch (fmt) {
      case 'int': return nf(locale, { maximumFractionDigits: 0 }).format(n);
      case 'num2': return nf(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
      case 'eur': return nf(locale, { style: 'currency', currency: 'EUR' }).format(n);
      case 'usd': return nf(locale, { style: 'currency', currency: 'USD' }).format(n);
      case 'usda': return nf(locale, { style: 'currency', currency: 'USD', currencySign: 'accounting' }).format(n);
      case 'eura': return nf(locale, { style: 'currency', currency: 'EUR', currencySign: 'accounting' }).format(n);
      case 'brl': return nf(locale, { style: 'currency', currency: 'BRL' }).format(n);
      case 'compact': return nf(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
      case 'pct': return nf(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n / 100);
    }
    return String(v);
  }

  const api = {
    DAY, OPS, OP_LABEL, AGG_LABEL, FMT_LABEL, OP_LABEL_PT, AGG_LABEL_PT, FMT_LABEL_PT, EMPTY_LABEL,
    isBlank, parseDate, toNumber, isoDate, coerce, inferType,
    bucketLabels, parseEdges, compileFormula, makeCalc, normKey, calcType, materialize, refKey,
    test, isActive, applyFilters, cmp, sortRows, aggregate, distinct, pivot, keyOf, orderValues, format
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof window !== 'undefined' ? window : this);
