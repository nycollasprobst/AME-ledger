/* AME Ledger — Charts tab.
   A view of type "charts" turns the tracker data into a small dashboard: headline tiles,
   balance by aging, the trend from the history and balance by customer.
   Everything follows the reader filters and the aging selection at the top.
   Drawn as plain SVG so it uses the page's own colors and themes. */
(function () {
  'use strict';
  const A = window.App, E = window.Engine;
  const { S, esc, $ } = A;

  const NS = 'http://www.w3.org/2000/svg';
  const st = v => { S.ui.ch = S.ui.ch || {}; return (S.ui.ch[v.id] = S.ui.ch[v.id] || { aging: 'donut', cust: 'bars', custN: 15, owner: 'stack', trend: 'line', trendMode: 'month', ages: 'default' }); };
  const cfgOf = v => Object.assign({ amount: 'Dollar Value', aging: 'Aging', agingOrder: window.AR_AGING_ORDER || '', customer: 'c:cust', customerName: 'Customer Name', owner: 'c:owner', fmt: 'usda', overdue: (window.AR_OVERDUE || []).join(', '), startWith: 'all' }, v.charts || {});
  const list = s => (Array.isArray(s) ? s : String(s || '').split(',')).map(x => String(x).trim()).filter(Boolean);
  const isDark = () => document.documentElement.dataset.theme === 'dark';

  // ---------- numbers ----------
  function money(v, fmt) { return A.fv(v, fmt, 'number'); }
  function short(v, fmt) {
    const cur = /usd/.test(fmt) ? '$' : /eur/.test(fmt) ? '€' : /brl/.test(fmt) ? 'R$' : '';
    const a = Math.abs(v);
    const body = a >= 1e9 ? (a / 1e9).toFixed(a >= 1e10 ? 0 : 1) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(a >= 1e7 ? 1 : 2) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K' : a.toFixed(0);
    return (v < 0 ? '-' : '') + cur + body;
  }
  // porcentagens sempre com uma casa decimal, no formato de números da ferramenta (ex.: 0,4%)
  const pct = x => new Intl.NumberFormat(A.locale(), { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(isFinite(x) ? x : 0);

  // ---------- data ----------
  function prep(t, v, opt) {
    const c = cfgOf(v), { rows } = opt && opt.rows ? opt : A.viewRows(t, v);
    const order = list(c.agingOrder);
    const seen = new Set(order);
    rows.forEach(r => { const a = r[c.aging] == null ? '' : String(r[c.aging]); if (!seen.has(a)) { seen.add(a); order.push(a); } });
    const s = st(v);
    // ao abrir a aba: por padrão, só os atrasados (tudo menos Not Yet Due)
    if (opt && opt.all) { /* prévia do histórico: todos os períodos, sem mexer na escolha da aba */ }
    else if (s.ages === 'default') s.ages = c.startWith === 'due' ? order.filter(a => !notDue(a)) : c.startWith === 'over' ? order.filter(a => list(c.overdue).includes(a)) : null;
    if (s.ages && (!s.ages.length || s.ages.length === order.length)) s.ages = null;
    const sel = opt && opt.all ? null : s.ages ? s.ages.filter(a => order.includes(a)) : null;
    const inSel = a => !sel || sel.includes(a);
    const over = new Set(list(c.overdue));
    const byAge = new Map(order.map(a => [a, 0]));
    const cust = new Map(), owners = new Map();
    let total = 0, overTotal = 0;
    rows.forEach(r => {
      const val = typeof r[c.amount] === 'number' ? r[c.amount] : E.toNumber(r[c.amount]) || 0;
      const a = r[c.aging] == null ? '' : String(r[c.aging]);
      total += val; if (over.has(a)) overTotal += val;
      byAge.set(a, (byAge.get(a) || 0) + val);
      if (!inSel(a)) return;
      const k = r[c.customer] == null || r[c.customer] === '' ? '(no customer)' : String(r[c.customer]);
      let x = cust.get(k);
      if (!x) cust.set(k, x = { key: k, name: r[c.customerName] ? String(r[c.customerName]) : k, total: 0, by: {}, over: 0, owner: r[c.owner] ? String(r[c.owner]) : '' });
      x.total += val; x.by[a] = (x.by[a] || 0) + val; if (over.has(a)) x.over += val;
      const ok = r[c.owner] == null || String(r[c.owner]).trim() === '' ? '(no owner)' : String(r[c.owner]).trim();
      let o = owners.get(ok);
      if (!o) owners.set(ok, o = { key: ok, name: ok, total: 0, by: {}, over: 0, n: new Set() });
      o.total += val; o.by[a] = (o.by[a] || 0) + val; if (over.has(a)) o.over += val; o.n.add(k);
    });
    const shownAges = order.filter(inSel);
    const custs = [...cust.values()].sort((a, b) => b.total - a.total);
    const owns = [...owners.values()].sort((a, b) => b.total - a.total);
    const selTotal = custs.reduce((s2, x) => s2 + x.total, 0);
    return { c, rows, order, sel, shownAges, byAge, custs, owns, total, overTotal, selTotal, fmt: c.fmt };
  }
  // Not yet due: azul. Atrasados: uma escala de vermelho, do mais claro (recente) ao mais escuro (mais antigo).
  const notDue = a => /not yet|current|a vencer/i.test(a || '');
  function ageFill(D, a) {
    if (notDue(a)) return 'var(--ag-ok)';
    const due = D.order.filter(x => !notDue(x)), i = due.indexOf(a);
    const ix = due.length <= 1 ? 6 : 1 + Math.round(Math.max(0, i) * 5 / (due.length - 1));
    return `var(--ag${ix})`;
  }

  // ---------- shell ----------
  function shell(t, v) {
    const s = st(v);
    const sw = (key, cur, opts) => `<div class="ch-sw" role="group">${opts.map(([k, l]) => `<button data-act="ch-type" data-k="${key}" data-v="${k}" class="${cur === k ? 'on' : ''}" aria-pressed="${cur === k}">${l}</button>`).join('')}</div>`;
    return `
      <div class="ch-scope"></div>
      <div class="ch-tiles"></div>
      <div class="ch-grid">
        <section class="ch-p" data-p="aging">
          <header><div><h3>Balance by aging</h3><p class="ch-sub">How long the open balance has been pending. Choose the periods at the top; click a bar to keep only that period.</p></div>
            ${sw('aging', s.aging, [['col', 'Columns'], ['donut', 'Donut'], ['strip', 'Share'], ['table', 'Table']])}</header>
          <div class="ch-body"></div>
        </section>
        <section class="ch-p" data-p="trend">
          <header><div><h3>Trend</h3><p class="ch-sub ch-trend-sub">From the history of uploads.</p></div>
            ${sw('trend', s.trend, [['line', 'Line'], ['col', 'Columns'], ['table', 'Table']])}</header>
          <div class="ch-tools ch-trend-tools"></div>
          <div class="ch-body"></div>
        </section>
        <section class="ch-p wide" data-p="cust">
          <header><div><h3>Balance by customer</h3><p class="ch-sub">The largest balances first. Click a customer to see its open items.</p></div>
            ${sw('cust', s.cust, [['bars', 'Bars'], ['donut', 'Donut'], ['tree', 'Treemap'], ['cum', 'Concentration'], ['table', 'Table']])}</header>
          <div class="ch-tools"><label class="ch-n">Show <select data-act="ch-n">${[10, 15, 25, 40].map(n => `<option value="${n}"${s.custN === n ? ' selected' : ''}>top ${n}</option>`).join('')}</select></label></div>
          <div class="ch-body"></div>
        </section>
      </div>`;
  }

  // ---------- scope (aging selection) ----------
  function scope(D) {
    const presets = [['all', 'All periods', null], ['due', 'Past due', D.order.filter(a => !/not yet/i.test(a))], ['over', 'Over 90 days', D.order.filter(a => list(D.c.overdue).includes(a))]];
    const same = (a, b) => (!a && !b) || (a && b && a.length === b.length && a.every(x => b.includes(x)));
    return `<span class="ch-scope-l">Aging in view</span>
      <div class="ch-pre" role="group" aria-label="Aging presets">${presets.map(([k, l, arr]) => `<button data-act="ch-pre" data-k="${k}" class="${same(D.sel && D.sel.length === D.order.length ? null : D.sel, arr) ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="ch-ages" role="group" aria-label="Aging periods">${D.order.map(a => `<button data-act="ch-age" data-a="${esc(a)}" class="${!D.sel || D.sel.includes(a) ? 'on' : ''}" aria-pressed="${!D.sel || D.sel.includes(a)}"><i style="background:${ageFill(D, a)}"></i>${esc(a || E.EMPTY_LABEL)}</button>`).join('')}</div>`;
  }

  // ---------- tiles ----------
  function tiles(D) {
    const pos = D.custs.filter(x => x.total > 0), posSum = pos.reduce((s, x) => s + x.total, 0);
    const top10 = pos.slice(0, 10).reduce((s, x) => s + x.total, 0);
    const credits = D.custs.filter(x => x.total < 0), credSum = credits.reduce((s, x) => s + x.total, 0);
    const same = arr => D.sel && D.sel.length === arr.length && arr.every(x => D.sel.includes(x));
    const scopeTxt = !D.sel ? 'all aging periods' : same(D.order.filter(a => !notDue(a))) ? 'past due' : same(D.order.filter(a => list(D.c.overdue).includes(a))) ? 'over 90 days' : D.sel.length === 1 ? D.sel[0] : D.sel.length + ' aging periods';
    const top = pos[0];
    return `
      <div class="ch-t hero"><span>Balance in view</span><b>${esc(money(D.selTotal, D.fmt))}</b><em>${esc(scopeTxt)}, ${A.nInt(D.custs.length)} customers</em></div>
      <div class="ch-t"><span>Over 90 days</span><b>${esc(money(D.overTotal, D.fmt))}</b><em>${esc(pct(D.total ? D.overTotal / D.total : 0))} of the total balance</em>
        <div class="ch-meter red" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, D.total ? D.overTotal / D.total * 100 : 0)).toFixed(1)}%"></i></div></div>
      <div class="ch-t"><span>Top 10 customers</span><b>${esc(pct(posSum ? top10 / posSum : 0))}</b><em>${top ? `of the balance in view. Largest: ${esc(top.name)}, ${esc(pct(top.total / posSum))}` : 'No balance in view'}</em>
        <div class="ch-meter" aria-hidden="true"><i style="width:${(posSum ? top10 / posSum * 100 : 0).toFixed(1)}%"></i></div></div>
      <div class="ch-t"><span>Credits</span><b class="${credSum < 0 ? 'neg' : ''}">${esc(money(credSum, D.fmt))}</b><em>${A.nInt(credits.length)} customer${credits.length === 1 ? '' : 's'} with a net credit balance</em></div>`;
  }

  // ---------- svg helpers ----------
  const tx = (x, y, s, cls, anchor, extra) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" class="${cls || ''}"${anchor ? ` text-anchor="${anchor}"` : ''}${extra || ''}>${esc(s)}</text>`;
  const clip = (s, px, size = 12) => { const max = Math.max(3, Math.floor(px / (size * 0.56))); return s.length > max ? s.slice(0, max - 1) + '…' : s; };
  function roundedBar(x, y, w, h, r, side) { // r on the far end only (side: 'top' | 'right' | 'left' | 'bottom')
    r = Math.max(0, Math.min(r, Math.abs(side === 'top' || side === 'bottom' ? h : w) / 2, Math.abs(side === 'top' || side === 'bottom' ? w : h) / 2));
    if (r < 0.5) return `M${x},${y}h${w}v${h}h${-w}z`;
    if (side === 'top') return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}z`;
    if (side === 'bottom') return `M${x},${y}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + w - r}Q${x + w},${y + h} ${x + w},${y + h - r}V${y}z`;
    if (side === 'right') return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}z`;
    return `M${x + w},${y}H${x + r}Q${x},${y} ${x},${y + r}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + w}z`;
  }
  function niceTicks(min, max, n = 4) {
    const span = max - min || Math.abs(max) || 1;
    const step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) || mag * 10;
    const out = [];
    for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
  }
  const svgOpen = (W, H, label) => `<svg class="ch-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(label)}">`;
  const legendAges = (D, ages) => `<div class="ch-leg">${ages.map(a => `<span><i style="background:${ageFill(D, a)}"></i>${esc(a || E.EMPTY_LABEL)}</span>`).join('')}</div>`;

  // ---------- aging ----------
  function drawAging(D, W, s) {
    // só os períodos escolhidos no topo; a escala e as porcentagens se ajustam a eles
    const items = D.shownAges.map(a => ({ a, v: D.byAge.get(a) || 0, on: true }));
    const TOT = items.reduce((t, x) => t + x.v, 0);
    if (!items.length) return `<p class="ch-empty">No aging period selected.</p>`;
    if (s.aging === 'table') return table(['Aging', 'Balance', 'Share'], items.map(x => [x.a || E.EMPTY_LABEL, money(x.v, D.fmt), pct(TOT ? x.v / TOT : 0)]), ['Total', money(TOT, D.fmt), '100%']);
    if (s.aging === 'donut') {
      const pos = items.filter(x => x.v > 0), sum = pos.reduce((a, x) => a + x.v, 0);
      const neg = items.filter(x => x.v < 0);
      const R = Math.min(120, (Math.min(W * 0.45, 260)) / 2), r = R * 0.62, cx = R + 4, cy = R + 4, H = 2 * R + 8;
      let a0 = -Math.PI / 2, arcs = '';
      const gap = pos.length > 1 ? 2 / R : 0; // 2px surface gap
      pos.forEach(x => {
        const ang = x.v / sum * Math.PI * 2, s0 = a0 + gap / 2, s1 = a0 + ang - gap / 2;
        a0 += ang;
        if (s1 <= s0) return;
        const large = s1 - s0 > Math.PI ? 1 : 0;
        const p = (rad, an) => `${(cx + rad * Math.cos(an)).toFixed(2)},${(cy + rad * Math.sin(an)).toFixed(2)}`;
        arcs += `<path class="ch-mk${x.on ? '' : ' dim'}" d="M${p(R, s0)}A${R},${R} 0 ${large} 1 ${p(R, s1)}L${p(r, s1)}A${r},${r} 0 ${large} 0 ${p(r, s0)}Z" style="fill:${ageFill(D, x.a)}" data-act="ch-age" data-a="${esc(x.a)}" data-tip="${esc(x.a)}|${esc(money(x.v, D.fmt))}|${esc(pct(TOT ? x.v / TOT : 0))} of the balance shown"></path>`;
      });
      const center = `${tx(cx, cy - 4, short(TOT, D.fmt), 'ch-dn-v', 'middle')}${tx(cx, cy + 14, D.sel ? 'balance shown' : 'total balance', 'ch-dn-l', 'middle')}`;
      const lg = `<ul class="ch-dleg">${items.map(x => `<li class="${x.on ? '' : 'dim'}"><i style="background:${ageFill(D, x.a)}"></i><span>${esc(x.a || E.EMPTY_LABEL)}</span><b class="${x.v < 0 ? 'neg' : ''}">${esc(short(x.v, D.fmt))}</b><em class="${x.v < 0 ? 'neg' : ''}">${esc(pct(TOT ? x.v / TOT : 0))}</em></li>`).join('')}</ul>`;
      return `<div class="ch-donut">${svgOpen(2 * R + 8, H, 'Balance by aging, donut')}${arcs}${center}</svg>${lg}</div>` +
        (neg.length ? `<p class="ch-note">Percentages are of the balance shown. ${neg.map(x => esc(x.a)).join(', ')} ${neg.length > 1 ? 'have' : 'has'} a negative balance (credits), so ${neg.length > 1 ? 'they have' : 'it has'} no slice in the donut.</p>` : '');
    }
    if (s.aging === 'strip') {
      const pos = items.filter(x => x.v > 0), sum = pos.reduce((a, x) => a + x.v, 0);
      const H = 120, y = 30, h = 34;
      let x0 = 0, out = svgOpen(W, H, 'Share of the balance by aging');
      pos.forEach((x, i) => {
        const w = x.v / sum * W, gap = i < pos.length - 1 ? 2 : 0;
        if (w - gap > 0) out += `<rect class="ch-mk${x.on ? '' : ' dim'}" x="${x0.toFixed(1)}" y="${y}" width="${(w - gap).toFixed(1)}" height="${h}" rx="${i === 0 || i === pos.length - 1 ? 4 : 0}" style="fill:${ageFill(D, x.a)}" data-act="ch-age" data-a="${esc(x.a)}" data-tip="${esc(x.a)}|${esc(money(x.v, D.fmt))}|${esc(pct(x.v / sum))} of the positive balance"></rect>`;
        if (w > 44) out += tx(x0 + 2, y - 8, pct(x.v / sum), 'ch-v', 'start');
        x0 += w;
      });
      // marca o início dos atrasados há mais de 90 dias
      const over = list(D.c.overdue);
      let cut = 0, found = false;
      for (const x of pos) { if (over.includes(x.a)) { found = true; break; } cut += x.v / sum * W; }
      if (found) out += `<line x1="${cut.toFixed(1)}" x2="${cut.toFixed(1)}" y1="${y - 4}" y2="${y + h + 22}" class="ch-ref"/>${tx(Math.min(cut + 6, W - 4), y + h + 20, 'Over 90 days: ' + pct(items.filter(x => list(D.c.overdue).includes(x.a)).reduce((t, x) => t + x.v, 0) / (sum || 1)), 'ch-ref-l', cut + 6 > W - 140 ? 'end' : 'start')}`;
      return out + '</svg>' + legendAges(D, pos.map(x => x.a));
    }
    // colunas
    const H = 260, pad = { l: 8, r: 8, t: 22, b: 40 };
    const vals = items.map(x => x.v), max = Math.max(0, ...vals), min = Math.min(0, ...vals);
    const span = (max - min) || 1, y = val => pad.t + (max - val) / span * (H - pad.t - pad.b);
    const slot = (W - pad.l - pad.r) / items.length, bw = Math.min(64, slot * 0.66);
    let out = svgOpen(W, H, 'Balance by aging, columns');
    niceTicks(min, max, 4).forEach(tk => { out += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(tk).toFixed(1)}" y2="${y(tk).toFixed(1)}" class="ch-grid${tk === 0 ? ' zero' : ''}"/>`; });
    items.forEach((x, i) => {
      const cx = pad.l + slot * i + slot / 2, y0 = y(0), y1 = y(x.v), top = Math.min(y0, y1), hh = Math.max(1, Math.abs(y1 - y0));
      out += `<path class="ch-mk${x.on ? '' : ' dim'}" d="${roundedBar(cx - bw / 2, top, bw, hh, 4, x.v < 0 ? 'bottom' : 'top')}" style="fill:${ageFill(D, x.a)}" data-act="ch-age" data-a="${esc(x.a)}" data-tip="${esc(x.a)}|${esc(money(x.v, D.fmt))}|${esc(pct(TOT ? x.v / TOT : 0))} of the balance shown"></path>`;
      out += `<rect class="ch-hit" x="${(pad.l + slot * i).toFixed(1)}" y="${pad.t}" width="${slot.toFixed(1)}" height="${H - pad.t - pad.b}" data-act="ch-age" data-a="${esc(x.a)}" data-tip="${esc(x.a)}|${esc(money(x.v, D.fmt))}|${esc(pct(TOT ? x.v / TOT : 0))} of the balance shown"></rect>`;
      out += tx(cx, x.v < 0 ? top + hh + 13 : top - 6, short(x.v, D.fmt), 'ch-v' + (x.on ? '' : ' dim'), 'middle');
      const words = (x.a || E.EMPTY_LABEL).split(' ');
      out += tx(cx, H - pad.b + 16, slot < 70 && words.length > 1 ? words[0] : (x.a || E.EMPTY_LABEL), 'ch-x' + (x.on ? '' : ' dim'), 'middle');
      if (slot < 70 && words.length > 1) out += tx(cx, H - pad.b + 30, words.slice(1).join(' '), 'ch-x' + (x.on ? '' : ' dim'), 'middle');
    });
    return out + '</svg>';
  }

  // ---------- customers ----------
  function drawCust(D, W, s, t, v) {
    const N = s.custN, cs = D.custs;
    if (!cs.length) return `<p class="ch-empty">No balance for the aging periods in view.</p>`;
    if (s.cust === 'stack') s.cust = 'donut';
    if (s.cust === 'table') return table(['Customer', 'Customer name', 'Balance', 'Over 90 days', 'Share'], cs.slice(0, N).map(x => [x.key, x.name, money(x.total, D.fmt), money(x.over, D.fmt), pct(D.selTotal ? x.total / D.selTotal : 0)]));
    if (s.cust === 'cum') return drawCum(D, W);
    if (s.cust === 'tree') return drawTree(D, W, N);
    if (s.cust === 'donut') return drawCustDonut(D, W);
    const top = cs.slice(0, N);
    const stacked = false;
    return hbars(D, W, top.map(x => ({ key: x.key, label: x.name, sub: x.key, total: x.total, by: x.by, tip: `${x.name}|${money(x.total, D.fmt)}|${x.over ? 'Over 90 days: ' + money(x.over, D.fmt) : 'Nothing over 90 days'}${x.owner ? '|Owner: ' + x.owner : ''}` })), stacked, 'ch-cust', 'Balance by customer');
  }

  /** Donut of the largest customers: 7 slices with their own color, everyone else in "Other". */
  function drawCustDonut(D, W) {
    const pos = D.custs.filter(x => x.total > 0);
    if (!pos.length) return `<p class="ch-empty">No positive balance in view.</p>`;
    const top = pos.slice(0, 7), topSum = top.reduce((a, x) => a + x.total, 0);
    const other = D.selTotal - topSum, nOther = D.custs.length - top.length;
    const items = top.map((x, i) => ({ key: x.key, label: x.name, v: x.total, color: `var(--cat${i + 1})` }));
    if (other > 0 && nOther > 0) items.push({ key: '', label: `${nOther} other customer${nOther > 1 ? 's' : ''}`, v: other, color: 'var(--ag-none)', other: true });
    const sum = items.reduce((a, x) => a + x.v, 0), base = D.selTotal || sum;
    const R = Math.min(130, Math.max(90, W * 0.16)), r = R * 0.62, cx = R + 4, cy = R + 4, H = 2 * R + 8;
    let a0 = -Math.PI / 2, arcs = '';
    const gap = items.length > 1 ? 2 / R : 0;
    items.forEach(x => {
      const ang = x.v / sum * Math.PI * 2, s0 = a0 + gap / 2, s1 = a0 + ang - gap / 2;
      a0 += ang;
      if (s1 <= s0) return;
      const large = s1 - s0 > Math.PI ? 1 : 0;
      const p = (rad, an) => `${(cx + rad * Math.cos(an)).toFixed(2)},${(cy + rad * Math.sin(an)).toFixed(2)}`;
      arcs += `<path class="ch-mk${x.other ? ' other' : ''}" d="M${p(R, s0)}A${R},${R} 0 ${large} 1 ${p(R, s1)}L${p(r, s1)}A${r},${r} 0 ${large} 0 ${p(r, s0)}Z" style="fill:${x.color}" ${x.other ? '' : `data-act="ch-cust" data-k="${esc(x.key)}"`} data-tip="${esc(x.label)}|${esc(money(x.v, D.fmt))}|${esc(pct(x.v / base))} of the balance in view${x.other ? '' : '|Click to see the open items'}"></path>`;
    });
    const center = `${tx(cx, cy - 4, short(D.selTotal, D.fmt), 'ch-dn-v', 'middle')}${tx(cx, cy + 14, 'balance in view', 'ch-dn-l', 'middle')}`;
    const lg = `<ul class="ch-dleg wide">${items.map(x => `<li${x.other ? '' : ` data-act="ch-cust" data-k="${esc(x.key)}" class="clk"`}><i style="background:${x.color}"></i><span title="${esc(x.label)}">${esc(x.label)}</span><b>${esc(short(x.v, D.fmt))}</b><em>${esc(pct(x.v / base))}</em></li>`).join('')}</ul>`;
    const credits = D.custs.filter(x => x.total < 0);
    return `<div class="ch-donut">${svgOpen(2 * R + 8, H, 'Share of the balance by customer')}${arcs}${center}</svg>${lg}</div>` +
      `<p class="ch-note">The 7 largest customers have their own color; everyone else is grouped in "Other"${credits.length ? `, already net of ${credits.length} customer${credits.length > 1 ? 's' : ''} with credits` : ''}. Percentages are of the balance in view.</p>`;
  }

  /** Horizontal bars, optionally stacked by aging. Negative values go left of zero. */
  function hbars(D, W, items, stacked, act, label) {
    const rowH = 28, barH = 16, pad = { t: 8, b: 26 };
    const lw = Math.min(230, Math.max(110, W * 0.3)), vw = 62;
    const x0p = lw + 10, x1p = W - vw;
    let lo = 0, hi = 0;
    items.forEach(it => {
      if (stacked) { let p = 0, n = 0; D.shownAges.forEach(a => { const val = it.by[a] || 0; if (val > 0) p += val; else n += val; }); hi = Math.max(hi, p); lo = Math.min(lo, n); }
      else { hi = Math.max(hi, it.total); lo = Math.min(lo, it.total); }
    });
    const span = (hi - lo) || 1, X = val => x0p + (val - lo) / span * (x1p - x0p), zx = X(0);
    const H = pad.t + items.length * rowH + pad.b;
    let out = svgOpen(W, H, label);
    niceTicks(lo, hi, 4).forEach(tk => { const xx = X(tk); out += `<line x1="${xx.toFixed(1)}" x2="${xx.toFixed(1)}" y1="${pad.t - 2}" y2="${H - pad.b + 2}" class="ch-grid${tk === 0 ? ' zero' : ''}"/>` + tx(xx, H - 8, short(tk, D.fmt), 'ch-ax', 'middle'); });
    items.forEach((it, i) => {
      const yc = pad.t + i * rowH + rowH / 2, y = yc - barH / 2;
      out += `<rect class="ch-hit" x="0" y="${(yc - rowH / 2).toFixed(1)}" width="${W}" height="${rowH}" data-act="${act}" data-k="${esc(it.key)}" data-tip="${esc(it.tip)}"></rect>`;
      out += tx(lw, yc + 4, clip(it.label, lw), 'ch-y', 'end');
      if (stacked) {
        let p = 0, n = 0;
        const segs = D.shownAges.map(a => ({ a, val: it.by[a] || 0 })).filter(x => x.val);
        const posS = segs.filter(x => x.val > 0), negS = segs.filter(x => x.val < 0);
        posS.forEach((sg, j) => {
          const xa = X(p), xb = X(p + sg.val); p += sg.val;
          const w = xb - xa - (j < posS.length - 1 ? 2 : 0);
          if (w > 0) out += `<path class="ch-mk" d="${roundedBar(xa, y, w, barH, j === posS.length - 1 ? 4 : 0, 'right')}" style="fill:${ageFill(D, sg.a)}" data-act="${act}" data-k="${esc(it.key)}" data-tip="${esc(it.label)}|${esc(sg.a)}: ${esc(money(sg.val, D.fmt))}|Total: ${esc(money(it.total, D.fmt))}"></path>`;
        });
        negS.forEach((sg, j) => {
          const xa = X(n + sg.val), xb = X(n); n += sg.val;
          const w = xb - xa - (j < negS.length - 1 ? 2 : 0);
          if (w > 0) out += `<path class="ch-mk" d="${roundedBar(xa + (j < negS.length - 1 ? 2 : 0), y, w, barH, j === negS.length - 1 ? 4 : 0, 'left')}" style="fill:${ageFill(D, sg.a)}" opacity=".75" data-act="${act}" data-k="${esc(it.key)}" data-tip="${esc(it.label)}|${esc(sg.a)}: ${esc(money(sg.val, D.fmt))}|Total: ${esc(money(it.total, D.fmt))}"></path>`;
        });
      } else {
        const xa = Math.min(zx, X(it.total)), w = Math.max(1, Math.abs(X(it.total) - zx));
        out += `<path class="ch-mk${it.total < 0 ? ' neg' : ''}" d="${roundedBar(xa, y, w, barH, 4, it.total < 0 ? 'left' : 'right')}" data-act="${act}" data-k="${esc(it.key)}" data-tip="${esc(it.tip)}"></path>`;
      }
      out += tx(W - 2, yc + 4, short(it.total, D.fmt), 'ch-v' + (it.total < 0 ? ' neg' : ''), 'end');
    });
    return out + '</svg>' + (stacked ? legendAges(D, D.shownAges) : '');
  }

  /** Concentration: share of the positive balance held by the largest customers. */
  function drawCum(D, W) {
    const pos = D.custs.filter(x => x.total > 0), sum = pos.reduce((a, x) => a + x.total, 0);
    if (!pos.length) return `<p class="ch-empty">No positive balance in view.</p>`;
    const H = 300, pad = { l: 44, r: 16, t: 18, b: 34 };
    const n = pos.length, X = i => pad.l + (i / n) * (W - pad.l - pad.r), Y = p => pad.t + (1 - p) * (H - pad.t - pad.b);
    let acc = 0;
    const pts = [[0, 0]].concat(pos.map((x, i) => { acc += x.total; return [i + 1, acc / sum]; }));
    let out = svgOpen(W, H, 'Share of the balance held by the largest customers');
    [0, .25, .5, .75, 1].forEach(p => { out += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(p).toFixed(1)}" y2="${Y(p).toFixed(1)}" class="ch-grid${p === 0 ? ' zero' : ''}"/>` + tx(pad.l - 6, Y(p) + 4, pct(p), 'ch-ax', 'end'); });
    out += `<line x1="${X(0)}" y1="${Y(0)}" x2="${X(n)}" y2="${Y(1)}" class="ch-even"/>`;
    out += `<path class="ch-area" d="M${X(0)},${Y(0)}${pts.map(p => `L${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('')}L${X(n).toFixed(1)},${Y(0)}Z"/>`;
    out += `<path class="ch-line" d="${pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('')}"/>`;
    // 80% e marcos
    const k80 = pts.findIndex(p => p[1] >= 0.8);
    if (k80 > 0) out += `<line x1="${X(k80).toFixed(1)}" x2="${X(k80).toFixed(1)}" y1="${Y(0)}" y2="${Y(pts[k80][1]).toFixed(1)}" class="ch-ref"/>` + tx(X(k80) + 6, Y(0.8) + 16, `80% of the balance: top ${k80} of ${n} customers`, 'ch-ref-l', X(k80) > W * 0.6 ? 'end' : 'start', X(k80) > W * 0.6 ? ` dx="-12"` : '');
    [5, 10, 20].filter(k => k < n).forEach(k => { out += `<circle cx="${X(k).toFixed(1)}" cy="${Y(pts[k][1]).toFixed(1)}" r="4.5" class="ch-dot"/>` + tx(X(k) + 6, Y(pts[k][1]) + 20, `Top ${k}: ${pct(pts[k][1])}`, 'ch-v', 'start'); });
    out += tx(pad.l, H - 8, 'Customers, largest balance first', 'ch-ax', 'start') + tx(W - pad.r, H - 8, String(n), 'ch-ax', 'end');
    out += `<line class="ch-cross" x1="0" x2="0" y1="${pad.t}" y2="${Y(0)}" visibility="hidden"/><circle class="ch-crossdot" r="5" visibility="hidden"/>`;
    out += `<rect class="ch-hit ch-cumhit" x="${pad.l}" y="${pad.t}" width="${W - pad.l - pad.r}" height="${H - pad.t - pad.b}" data-n="${n}"></rect>`;
    out += '</svg>';
    // dados para o cursor
    window.__chCum = { pts, n, X, Y, names: pos.map(x => x.name), fmt: D.fmt, sum };
    return out;
  }

  /** Treemap of the top customers; darker = more of the balance over 90 days. */
  function drawTree(D, W, N) {
    const pos = D.custs.filter(x => x.total > 0);
    if (!pos.length) return `<p class="ch-empty">No positive balance in view.</p>`;
    const top = pos.slice(0, N), rest = pos.slice(N);
    const items = top.map(x => ({ key: x.key, label: x.name, v: x.total, over: x.over }));
    if (rest.length) items.push({ key: '', label: `${rest.length} other customers`, v: rest.reduce((a, x) => a + x.total, 0), over: rest.reduce((a, x) => a + Math.max(0, x.over), 0), other: true });
    const H = 360, sum = items.reduce((a, x) => a + x.v, 0);
    const rects = squarify(items.map(x => Object.assign({}, x, { area: x.v / sum * W * H })), 0, 0, W, H);
    let out = svgOpen(W, H, 'Treemap of balance by customer');
    rects.forEach(r => {
      const share = r.v > 0 ? Math.max(0, Math.min(1, r.over / r.v)) : 0, ix = share < 0.02 ? 0 : 1 + Math.round(share * 5);
      const darkTxt = isDark() ? ix >= 4 : ix <= 2;
      const g = 1;
      const w = Math.max(0, r.w - 2 * g), h = Math.max(0, r.h - 2 * g);
      out += `<rect class="ch-mk tm${r.other ? ' other' : ''}" x="${(r.x + g).toFixed(1)}" y="${(r.y + g).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="3" style="fill:var(${ix ? '--ag' + ix : '--ag-none'})" ${r.other ? '' : `data-act="ch-cust" data-k="${esc(r.key)}"`} data-tip="${esc(r.label)}|${esc(money(r.v, D.fmt))}|${esc(pct(share))} of it over 90 days"></rect>`;
      if (w > 60 && h > 34) {
        out += tx(r.x + 8, r.y + 19, clip(r.label, w - 14), 'tm-l ' + (darkTxt ? 'ink' : 'paper'), 'start');
        out += tx(r.x + 8, r.y + 35, short(r.v, D.fmt) + (h > 52 ? '' : ''), 'tm-v ' + (darkTxt ? 'ink' : 'paper'), 'start');
        if (h > 54 && w > 90) out += tx(r.x + 8, r.y + 51, pct(share) + ' over 90 days', 'tm-s ' + (darkTxt ? 'ink' : 'paper'), 'start');
      }
    });
    out += '</svg>';
    return out + `<div class="ch-leg ch-ramp"><span>Share of the balance over 90 days</span><span class="ramp">${['--ag-none', '--ag1', '--ag2', '--ag3', '--ag4', '--ag5', '--ag6'].map(c => `<i style="background:var(${c})"></i>`).join('')}</span><span class="ramp-l"><em>0%</em><em>100%</em></span></div>`;
  }
  function squarify(items, x, y, w, h) {
    const out = [];
    let row = [], rest = items.slice();
    const worst = (r, side) => { const s = r.reduce((a, b) => a + b.area, 0), mx = Math.max(...r.map(i => i.area)), mn = Math.min(...r.map(i => i.area)); return Math.max(side * side * mx / (s * s), (s * s) / (side * side * mn)); };
    const layout = (r) => {
      const s = r.reduce((a, b) => a + b.area, 0);
      if (w >= h) { const cw = s / h; let yy = y; r.forEach(i => { const ih = i.area / cw; out.push(Object.assign(i, { x, y: yy, w: cw, h: ih })); yy += ih; }); x += cw; w -= cw; }
      else { const ch = s / w; let xx = x; r.forEach(i => { const iw = i.area / ch; out.push(Object.assign(i, { x: xx, y, w: iw, h: ch })); xx += iw; }); y += ch; h -= ch; }
    };
    while (rest.length) {
      const it = rest[0], side = Math.min(w, h);
      if (!row.length || worst(row.concat(it), side) <= worst(row, side)) { row.push(it); rest.shift(); }
      else { layout(row); row = []; }
    }
    if (row.length) layout(row);
    return out;
  }

  // ---------- trend (from the history) ----------
  function trendData(t, s) {
    const h = S.hist[t.id];
    if (!h || !h.entries) return null;
    const metrics = [];
    const seen = new Map();
    h.entries.forEach(e => (e.summary || []).forEach(m => { if (typeof m.value === 'number') seen.set(m.id, m); }));
    seen.forEach(m => metrics.push(m));
    if (!s.trendMetric || !seen.has(s.trendMetric)) s.trendMetric = metrics.length ? metrics[0].id : '';
    let es = h.entries.slice();
    if (s.trendMode === 'month') {
      const first = new Map();
      es.forEach(e => { const d = new Date(e.uploadedAt), k = d.getFullYear() * 12 + d.getMonth(); if (!first.has(k) || new Date(first.get(k).uploadedAt) > d) first.set(k, e); });
      es = [...first.values()].sort((a, b) => String(a.uploadedAt).localeCompare(String(b.uploadedAt)));
    }
    es = es.slice(-24);
    const m = seen.get(s.trendMetric);
    const pts = es.map(e => { const x = (e.summary || []).find(y => y.id === s.trendMetric); return { e, d: new Date(e.uploadedAt), v: x && typeof x.value === 'number' ? x.value : null }; }).filter(p => p.v !== null);
    return { h, metrics, m, pts };
  }
  function trendTools(t, s, T) {
    if (!T || !T.metrics.length) return '';
    return `<label class="ch-n">Show <select data-act="ch-metric">${T.metrics.map(m => `<option value="${esc(m.id)}"${m.id === s.trendMetric ? ' selected' : ''}>${esc(m.view)}: ${esc(m.label)}</option>`).join('')}</select></label>
      <div class="ch-sw sm" role="group"><button data-act="ch-type" data-k="trendMode" data-v="month" class="${s.trendMode === 'month' ? 'on' : ''}">First report of each month</button><button data-act="ch-type" data-k="trendMode" data-v="all" class="${s.trendMode === 'all' ? 'on' : ''}">Every update</button></div>`;
  }
  function drawTrend(t, W, s) {
    const T = trendData(t, s);
    if (!T) return `<div class="state small"><div class="spin"></div><p>Loading the history…</p></div>`;
    if (T.h.err === 'update') return `<p class="ch-empty">The trend needs the latest Apps Script.</p>`;
    if (T.pts.length < 2) return `<p class="ch-empty">The trend appears once there are two ${s.trendMode === 'month' ? 'months' : 'updates'} in the history. ${T.pts.length ? 'So far: ' + esc(T.pts[0].d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })) + '.' : ''}</p>`;
    const fmt = T.m.fmt, lab = p => s.trendMode === 'month' ? p.d.toLocaleDateString('en-US', { month: 'short' }) + (p.d.getMonth() === 0 || p === T.pts[0] ? " '" + String(p.d.getFullYear()).slice(2) : '') : p.d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    if (s.trend === 'table') return table(['Report', T.m.label, 'Change'], T.pts.map((p, i) => [p.d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }), money(p.v, fmt), i ? delta(p.v - T.pts[i - 1].v, T.pts[i - 1].v, fmt) : '']));
    const H = 260, pad = { l: 8, r: 8, t: 26, b: 30 };
    const vs = T.pts.map(p => p.v), max = Math.max(0, ...vs), min = Math.min(0, ...vs);
    const span = (max - min) || 1, Y = v => pad.t + (max - v) / span * (H - pad.t - pad.b);
    const n = T.pts.length, slot = (W - pad.l - pad.r) / n, X = i => pad.l + slot * i + slot / 2;
    let out = svgOpen(W, H, 'Trend of ' + T.m.label);
    niceTicks(min, max, 4).forEach(tk => { out += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(tk).toFixed(1)}" y2="${Y(tk).toFixed(1)}" class="ch-grid${tk === 0 ? ' zero' : ''}"/>`; });
    const every = Math.ceil(n / Math.max(1, Math.floor((W - 20) / 56)));
    if (s.trend === 'col') {
      const bw = Math.min(46, slot * 0.6);
      T.pts.forEach((p, i) => {
        const y0 = Y(0), y1 = Y(p.v), top = Math.min(y0, y1), hh = Math.max(1, Math.abs(y1 - y0));
        out += `<path class="ch-mk tr${i === n - 1 ? ' last' : ''}" d="${roundedBar(X(i) - bw / 2, top, bw, hh, 4, p.v < 0 ? 'bottom' : 'top')}"></path>`;
      });
    } else {
      out += `<path class="ch-line" d="${T.pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.v).toFixed(1)}`).join('')}"/>`;
      T.pts.forEach((p, i) => { out += `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="${i === n - 1 ? 5 : 3.5}" class="ch-dot${i === n - 1 ? ' last' : ''}"/>`; });
    }
    // rótulo só do primeiro e do último ponto
    [0, n - 1].forEach(i => { const p = T.pts[i]; out += tx(Math.min(Math.max(X(i), 30), W - 30), (s.trend === 'col' ? Math.min(Y(p.v), Y(0)) : Y(p.v)) - 9, short(p.v, fmt), 'ch-v' + (i === n - 1 ? ' strong' : ''), 'middle'); });
    T.pts.forEach((p, i) => { if (i % every === 0 || i === n - 1) out += tx(X(i), H - 10, lab(p), 'ch-x', 'middle'); });
    T.pts.forEach((p, i) => {
      const prev = i ? T.pts[i - 1].v : null;
      out += `<rect class="ch-hit" x="${(X(i) - slot / 2).toFixed(1)}" y="${pad.t}" width="${slot.toFixed(1)}" height="${H - pad.t - pad.b}" data-act="ch-snap" data-id="${esc(p.e.id)}" data-tip="${esc(p.d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}|${esc(money(p.v, fmt))}|${prev === null ? 'First point' : esc(delta(p.v - prev, prev, fmt)) + ' vs. previous'}|Click to open this update"></rect>`;
    });
    return out + '</svg>';
  }
  const delta = (d, base, fmt) => `${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${money(Math.abs(d), fmt)}${base ? ` (${pct(Math.abs(d / base))})` : ''}`;

  function table(head, rows, foot) {
    return `<div class="tbl-wrap ch-tbl"><table class="grid">
      <thead><tr>${head.map((h, i) => `<th class="${i >= head.length - 3 && i > 0 ? 'num' : ''}">${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td class="${i >= head.length - 3 && i > 0 ? 'num' : 'txt'}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
      ${foot ? `<tfoot><tr>${foot.map((c, i) => `<td class="${i > 0 ? 'num' : ''}">${esc(c)}</td>`).join('')}</tr></tfoot>` : ''}</table></div>`;
  }

  // ---------- render ----------
  function fill(t, v) {
    const root = $(`.vb[data-vid="${CSS.escape(v.id)}"]`);
    if (!root) return;
    const box = root.querySelector('.ch-root');
    if (!box) return;
    if (!box.dataset.ready) { box.innerHTML = shell(t, v); box.dataset.ready = '1'; observe(box, t, v); }
    paint(t, v, box);
    if (window.Hist && window.Hist.list && !(S.hist[t.id] && S.hist[t.id].entries)) {
      window.Hist.list(t).then(() => { const b = $(`.vb[data-vid="${CSS.escape(v.id)}"] .ch-root`); if (b) paintTrend(t, v, b); });
    }
  }
  function paint(t, v, box) {
    const D = prep(t, v), s = st(v);
    box.__D = D;
    box.querySelector('.ch-scope').innerHTML = scope(D);
    box.querySelector('.ch-tiles').innerHTML = tiles(D);
    const w = sel => { const b = box.querySelector(`[data-p="${sel}"] .ch-body`); return Math.max(260, Math.floor(b.clientWidth)); };
    box.querySelector('[data-p="aging"] .ch-body').innerHTML = drawAging(D, w('aging'), s);
    box.querySelector('[data-p="cust"] .ch-body').innerHTML = drawCust(D, w('cust'), s, t, v);
    box.querySelector('[data-p="cust"] .ch-tools').hidden = s.cust === 'cum' || s.cust === 'donut';
    paintTrend(t, v, box);
  }
  function paintTrend(t, v, box) {
    const s = st(v), b = box.querySelector('[data-p="trend"] .ch-body');
    const T = trendData(t, s);
    box.querySelector('.ch-trend-tools').innerHTML = trendTools(t, s, T);
    box.querySelector('.ch-trend-sub').textContent = s.trendMode === 'month' ? 'The first report of each month, from the history of uploads.' : 'Every update in the history of uploads.';
    b.innerHTML = drawTrend(t, Math.max(260, Math.floor(b.clientWidth)), s);
  }
  function observe(box, t, v) {
    if (!window.ResizeObserver) return;
    let last = box.clientWidth, tm = null;
    const ro = new ResizeObserver(() => {
      if (!document.body.contains(box)) { ro.disconnect(); return; }
      if (Math.abs(box.clientWidth - last) < 8) return;
      last = box.clientWidth; clearTimeout(tm);
      tm = setTimeout(() => paint(A.T(), v, box), 120);
    });
    ro.observe(box);
  }

  // ---------- tooltip ----------
  function tipFor(box) { let tip = box.querySelector('.ch-tip'); if (!tip) { tip = document.createElement('div'); tip.className = 'ch-tip'; tip.hidden = true; box.appendChild(tip); } return tip; }
  function showTip(box, html, ev) {
    const tip = tipFor(box);
    tip.innerHTML = html; tip.hidden = false;
    const br = box.getBoundingClientRect();
    let x = ev.clientX - br.left + 14, y = ev.clientY - br.top + 14;
    if (x + tip.offsetWidth > br.width - 4) x = ev.clientX - br.left - tip.offsetWidth - 14;
    if (y + tip.offsetHeight > br.height - 4) y = ev.clientY - br.top - tip.offsetHeight - 14;
    tip.style.left = Math.max(0, x) + 'px'; tip.style.top = Math.max(0, y) + 'px';
  }
  document.addEventListener('mousemove', e => {
    const box = e.target.closest && e.target.closest('.ch-root');
    if (!box) return;
    const cum = e.target.closest('.ch-cumhit');
    $$('.ch-mk.hover', box).forEach(x => x.classList.remove('hover'));
    if (cum && window.__chCum) {
      const C = window.__chCum, svg = cum.ownerSVGElement, r = svg.getBoundingClientRect();
      const sx = (e.clientX - r.left) * (svg.viewBox.baseVal.width / r.width);
      const i = Math.max(1, Math.min(C.n, Math.round((sx - C.X(0)) / (C.X(C.n) - C.X(0)) * C.n)));
      const p = C.pts[i];
      const line = svg.querySelector('.ch-cross'), dot = svg.querySelector('.ch-crossdot');
      line.setAttribute('x1', C.X(i)); line.setAttribute('x2', C.X(i)); line.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', C.X(i)); dot.setAttribute('cy', C.Y(p[1])); dot.setAttribute('visibility', 'visible');
      showTip(box, `<b>Top ${i} customer${i > 1 ? 's' : ''}: ${esc(pct(p[1]))}</b><span>of the positive balance in view</span><span>Customer #${i}: ${esc(C.names[i - 1])}</span>`, e);
      return;
    }
    const mk = e.target.closest('[data-tip]');
    if (!mk) { tipFor(box).hidden = true; $$('.ch-cross,.ch-crossdot', box).forEach(x => x.setAttribute('visibility', 'hidden')); return; }
    if (mk.classList.contains('ch-mk')) mk.classList.add('hover');
    else if (mk.dataset.k) $$(`.ch-mk[data-k="${CSS.escape(mk.dataset.k)}"]`, mk.ownerSVGElement || box).forEach(x => x.classList.add('hover'));
    else if (mk.dataset.a !== undefined) $$(`.ch-mk[data-a="${CSS.escape(mk.dataset.a)}"]`, mk.ownerSVGElement || box).forEach(x => x.classList.add('hover'));
    const [h1, ...rest] = mk.dataset.tip.split('|');
    showTip(box, `<b>${esc(h1)}</b>${rest.map(x => `<span>${esc(x)}</span>`).join('')}`, e);
  });
  document.addEventListener('mouseleave', e => { if (e.target.classList && e.target.classList.contains('ch-root')) tipFor(e.target).hidden = true; }, true);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];

  // ---------- clicks ----------
  function drillCustomer(t, v, key) {
    const c = cfgOf(v), D = $(`.vb[data-vid="${CSS.escape(v.id)}"] .ch-root`).__D;
    const rows = D.rows.filter(r => String(r[c.customer]) === key && (!D.sel || D.sel.includes(String(r[c.aging] == null ? '' : r[c.aging]))));
    const meta = A.metaMap(t, v.source), typeOf = k => (meta.get(k) || {}).type || 'text';
    const pv = t.views.find(x => x.type === 'pivot' && (x.pivot.detail || []).length);
    let cols = ((v.charts && v.charts.detail) || (pv ? pv.pivot.detail : [])).filter(k => meta.has(k));
    if (!cols.length) cols = [c.customerName, c.aging, c.amount].filter(k => meta.has(k));
    const name = rows[0] && rows[0][c.customerName] ? rows[0][c.customerName] : key;
    const sum = rows.reduce((a, r) => a + (typeof r[c.amount] === 'number' ? r[c.amount] : 0), 0);
    const shown = rows.slice(0, 1000);
    A.modal(`
      <div class="m-head"><h2>${esc(name)}</h2><button class="x" data-act="modal-close" aria-label="Close">×</button></div>
      <p class="m-sub">${A.nInt(rows.length)} open items, ${esc(money(sum, c.fmt))}${D.sel ? ' in the aging periods in view' : ''}</p>
      <div class="tbl-wrap m-tbl"><table class="grid">
        <thead><tr>${cols.map(k => `<th class="${typeOf(k) === 'number' || typeOf(k) === 'date' ? 'num' : ''}">${esc(A.labelOf(meta, k))}</th>`).join('')}</tr></thead>
        <tbody>${shown.map(r => `<tr>${cols.map(k => { const ty = typeOf(k), x = r[k]; return `<td class="${ty === 'number' || ty === 'date' ? 'num' : ''}${typeof x === 'number' && x < 0 ? ' neg' : ''}">${esc(k === c.amount ? money(x, c.fmt) : A.fv(x, 'auto', ty))}</td>`; }).join('')}</tr>`).join('')}</tbody>
      </table></div>`, { wide: true });
  }
  function click(act, el) {
    if (!/^ch-/.test(act)) return false;
    const t = A.T(), vb = el.closest('.vb'), v = t && vb ? t.views.find(x => x.id === vb.dataset.vid) : null;
    if (!v) return true;
    const s = st(v), box = vb.querySelector('.ch-root');
    const D = box && box.__D;
    if (act === 'ch-type') {
      s[el.dataset.k] = el.dataset.v;
      el.parentElement.querySelectorAll('button').forEach(b => { const on = b === el; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      if (el.dataset.k === 'trend' || el.dataset.k === 'trendMode') paintTrend(t, v, box); else paint(t, v, box);
      return true;
    }
    if (act === 'ch-age' && D) {
      const a = el.dataset.a;
      let cur = s.ages ? s.ages.slice() : D.order.slice();
      // clicar no gráfico com tudo selecionado foca só naquele período
      if (el.closest('svg')) cur = s.ages && s.ages.length === 1 && s.ages[0] === a ? D.order.slice() : [a]; // clicar na barra: só aquele período (de novo: volta a todos)
      else if (cur.includes(a)) cur = cur.filter(x => x !== a); else cur.push(a);
      s.ages = !cur.length || cur.length === D.order.length ? null : cur;
      paint(t, v, box); return true;
    }
    if (act === 'ch-pre' && D) {
      const k = el.dataset.k;
      s.ages = k === 'all' ? null : k === 'due' ? D.order.filter(a => !/not yet/i.test(a)) : D.order.filter(a => list(D.c.overdue).includes(a));
      paint(t, v, box); return true;
    }
    if (act === 'ch-cust') { if (window.Cmp) window.Cmp.card(t.id, el.dataset.k); else drillCustomer(t, v, el.dataset.k); return true; }
    if (act === 'ch-snap') { if (window.Hist && window.Hist.open) window.Hist.open(t, el.dataset.id); return true; }
    return true;
  }
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.act !== 'ch-n' && el.dataset.act !== 'ch-metric') return;
    const t = A.T(), vb = el.closest('.vb'), v = t && vb ? t.views.find(x => x.id === vb.dataset.vid) : null;
    if (!v) return;
    const s = st(v), box = vb.querySelector('.ch-root');
    if (el.dataset.act === 'ch-n') { s.custN = +el.value; paint(t, v, box); }
    else { s.trendMetric = el.value; paintTrend(t, v, box); }
  });

  /** Donut do saldo por aging de um report guardado (prévia do histórico). '' quando o tracker não tem a aba Charts. */
  function agingDonut(t, d) {
    const v = t.views.find(x => x.type === 'charts');
    if (!v) return '';
    const meta = A.metaMap(t, v.source), typeOf = k => (meta.get(k) || {}).type || 'text';
    const rows = E.applyFilters(A.rowsOf(t, v.source, d), v.filters, v.filterMode, typeOf, A.refDate(d));
    const D = prep(t, v, { rows, all: true });
    return drawAging(D, 560, { aging: 'donut' });
  }
  window.Charts = { fill, click, agingDonut };
})();
