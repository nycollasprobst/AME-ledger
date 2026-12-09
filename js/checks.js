/* AME Ledger — conferência do arquivo antes de gravar.
   Compara o arquivo novo com o último enviado e avisa:
   colunas que sumiram ou apareceram, coluna que parece ter sido renomeada (com troca em um clique),
   colunas fora da posição de antes, coluna que mudou de tipo, valores novos em colunas de ordem fixa
   (ex.: um período de aging novo), arquivo com data antiga e arquivo igual ao atual. */
(function () {
  'use strict';
  const A = window.App, E = window.Engine;
  const { S, esc } = A;

  // ---------- semelhança entre nomes de coluna ----------
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  function lev(a, b) {
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  function similar(a, b) {
    const x = norm(a), y = norm(b);
    if (!x || !y) return 0;
    if (x === y) return 1;
    const ed = 1 - lev(x, y) / Math.max(x.length, y.length);
    const tx = new Set(x.split(' ')), ty = new Set(y.split(' '));
    const inter = [...tx].filter(w => ty.has(w)).length, uni = new Set([...tx, ...ty]).size;
    return Math.max(ed, inter / uni);
  }

  // ---------- data do arquivo ----------
  function fileDate(file) {
    const name = file.name || '';
    let m = name.match(/(\d{4})[-_.](\d{1,2})[-_.](\d{1,2})/);
    if (m) { const d = new Date(+m[1], +m[2] - 1, +m[3]); if (!isNaN(d)) return { date: d, how: 'name' }; }
    m = name.match(/(\d{1,2})[-_.](\d{1,2})[-_.](\d{4})/);
    if (m) {
      let a = +m[1], b = +m[2];
      // dia-mês por padrão; mês-dia só quando o primeiro número não pode ser mês… ou o segundo não pode ser mês
      let day = a, mon = b;
      if (b > 12 && a <= 12) { day = b; mon = a; }
      const d = new Date(+m[3], mon - 1, day); if (!isNaN(d) && mon >= 1 && mon <= 12) return { date: d, how: 'name' };
    }
    if (file.lastModified) return { date: new Date(file.lastModified), how: 'modified' };
    return null;
  }
  const dayOnly = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const fmtD = d => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const ord = n => n + 'ª';

  /** Colunas usadas pela configuração deste tracker (por aba). */
  function usedCols(t) {
    const used = new Set();
    t.views.forEach(v => {
      const add = c => { if (c && !/^[cmx]:/.test(c)) used.add(v.source + '\u0001' + c); };
      (v.filters || []).forEach(f => add(f.col)); (v.columns || []).forEach(c => add(c.col)); add(v.groupBy);
      (v.pivot.rows || []).forEach(add); add(v.pivot.colDim); (v.pivot.measures || []).forEach(m => add(m.col));
      (v.pivot.attrs || []).forEach(a => add(a.col)); (v.pivot.detail || []).forEach(add);
      (v.kpis || []).forEach(k => { add(k.col); if (k.filter) add(k.filter.col); if (k.pick) add(k.pick); }); (v.viewerFilters || []).forEach(add);
      if (v.charts) [v.charts.amount, v.charts.aging, v.charts.customerName].forEach(add);
      if (v.changes) add(v.changes.key);
    });
    t.calcColumns.forEach(c => { if (c.col) used.add(c.source + '\u0001' + c.col); String(c.expr || '').replace(/\[([^\]]+)\]/g, (_, n) => used.add(c.source + '\u0001' + n)); });
    t.manualColumns.forEach(m => { if (m.keyColumn) used.add(m.source + '\u0001' + m.keyColumn); });
    (t.suppFiles || []).forEach(f => { if (f.matchCol) used.add(f.source + '\u0001' + f.matchCol); });
    (t.importFilters || []).forEach(f => { (A.sourcesOf(t).length ? A.sourcesOf(t) : ['Sheet1']).forEach(s => used.add(s + '\u0001' + f.col)); });
    return used;
  }

  /** Lista de avisos para o arquivo lido (uma ou mais abas). */
  function check(t, sheets, file) {
    const items = [], used = usedCols(t);
    const live = S.live[t.id] || S.data[t.id];
    const fd = fileDate(file);
    sheets.forEach(s => {
      if (s.blocked) return;
      const known = (t.schema[s.source] || {}).columns, ktypes = (t.schema[s.source] || {}).types || {};
      const tag = sheets.length > 1 ? ` (aba ${s.source})` : '';
      if (!known) { items.push({ level: 'info', text: `Primeira vez que esta aba chega${tag}.` }); return; }
      const missing = known.filter(c => !s.columns.includes(c)), added = s.columns.filter(c => !known.includes(c));
      // renomeadas: coluna que sumiu + coluna nova com nome parecido
      const taken = new Set();
      missing.forEach(c => {
        let best = null, sc = 0;
        added.forEach(n => { if (taken.has(n)) return; const x = similar(c, n); if (x > sc) { sc = x; best = n; } });
        const isUsed = used.has(s.source + '\u0001' + c);
        if (best && sc >= 0.55) {
          taken.add(best);
          items.push({ level: isUsed ? 'bad' : 'warn', text: `"${c}" sumiu e apareceu "${best}"${tag}. Parece a mesma coluna com outro nome.${isUsed ? ' Ela é usada nas tabelas.' : ''}`, fix: { source: s.source, from: c, to: best } });
        } else items.push({ level: isUsed ? 'bad' : 'warn', text: `A coluna "${c}" não veio neste arquivo${tag}.${isUsed ? ' Ela é usada nas tabelas, que vão ficar sem esses dados.' : ''}` });
      });
      added.filter(n => !taken.has(n)).forEach(n => items.push({ level: 'info', text: `Coluna nova: "${n}"${tag}.` }));
      // posição: entre as colunas que existem nos dois, quais mudaram de lugar
      const common = known.filter(c => s.columns.includes(c));
      const pk = new Map(known.map((c, i) => [c, i])), pn = new Map(s.columns.map((c, i) => [c, i]));
      // menor conjunto de colunas que saíram do lugar (as demais mantêm a ordem relativa entre si)
      const byK = common.slice().sort((a, b) => pk.get(a) - pk.get(b)), seq = byK.map(c => pn.get(c));
      const lis = (() => { const tails = [], idx = [], prev = new Array(seq.length).fill(-1);
        seq.forEach((x, i) => { let lo = 0, hi = tails.length; while (lo < hi) { const m = (lo + hi) >> 1; if (seq[tails[m]] < x) lo = m + 1; else hi = m; } prev[i] = lo ? tails[lo - 1] : -1; tails[lo] = i; });
        const keep = new Set(); let k = tails.length ? tails[tails.length - 1] : -1; while (k >= 0) { keep.add(k); k = prev[k]; } return keep; })();
      const moved = byK.filter((c, i) => !lis.has(i));
      if (moved.length) {
        const list = moved.slice(0, 6).map(c => `"${c}" (era a ${ord(pk.get(c) + 1)}, agora é a ${ord(pn.get(c) + 1)})`).join(', ');
        items.push({ level: 'warn', text: `${moved.length} coluna${moved.length > 1 ? 's mudaram' : ' mudou'} de posição${tag}: ${list}${moved.length > 6 ? '…' : ''}. A ferramenta lê as colunas pelo nome, então as tabelas continuam certas; vale conferir se é o relatório de sempre.` });
      }
      // tipo
      common.forEach(c => {
        const a = ktypes[c], b = (s.types || {})[c];
        if (a && b && a !== b && used.has(s.source + '\u0001' + c) && !(t.typeOverrides[s.source] || {})[c]) {
          const L = { number: 'número', text: 'texto', date: 'data' };
          items.push({ level: 'bad', text: `"${c}" veio como ${L[b] || b} (antes era ${L[a] || a})${tag}. Somas e filtros podem sair errados. Se for engano, corrija o tipo em Arquivo e colunas.` });
        }
      });
      // valores novos em colunas com ordem fixa (ex.: Aging)
      const fixed = new Map();
      t.views.forEach(v => {
        if (v.type === 'pivot' && v.pivot.colDim && v.pivot.colOrder) fixed.set(v.pivot.colDim, String(v.pivot.colOrder));
        if (v.charts && v.charts.aging && v.charts.agingOrder) fixed.set(v.charts.aging, String(v.charts.agingOrder));
      });
      fixed.forEach((orderStr, col) => {
        const i = s.columns.indexOf(col); if (i < 0) return;
        const okv = new Set(orderStr.split(',').map(x => x.trim().toLowerCase()));
        const seen = new Set();
        s.rows.forEach(r => { const x = r[i]; if (x !== null && x !== undefined && String(x).trim() !== '' && !okv.has(String(x).trim().toLowerCase())) seen.add(String(x).trim()); });
        if (seen.size) items.push({ level: 'warn', text: `Valor novo em "${col}"${tag}: ${[...seen].slice(0, 5).map(x => `"${x}"`).join(', ')}. Ele não está na ordem das colunas configurada, então vai aparecer no fim. Ajuste a ordem no Developer se precisar.` });
      });
    });
    // data do arquivo
    if (fd) {
      const today = dayOnly(new Date()), d = dayOnly(fd.date), days = Math.round((today - d) / 864e5);
      const how = fd.how === 'name' ? 'pelo nome' : 'pela data de modificação';
      const cur = live && live.meta ? (live.meta.fileDate ? new Date(live.meta.fileDate) : null) : null;
      if (cur && d < dayOnly(cur)) items.push({ level: 'bad', text: `O arquivo parece ser de ${fmtD(d)} (${how}), mais antigo que o arquivo atual (${fmtD(cur)}). Se for de uma semana anterior, marque a opção abaixo para guardar só no histórico.` });
      else if (days >= 2) items.push({ level: 'warn', text: `O arquivo parece ser de ${fmtD(d)}, de ${days} dias atrás (${how}). Confira se é o report mais recente.` });
    }
    // mesmo arquivo de novo
    if (live && live.meta && live.meta.fileName === file.name) {
      const cnt = sheets.filter(s => !s.blocked).reduce((a, s) => a + s.rows.length, 0);
      if (cnt === live.meta.rowCount) items.push({ level: 'warn', text: `Parece o mesmo arquivo que já está valendo (mesmo nome e mesma quantidade de linhas).` });
    }
    return { items, fileDate: fd ? fd.date : null };
  }

  /** Troca o nome de uma coluna em toda a configuração do tracker (tabelas, filtros, gráficos, colunas calculadas…). */
  function renameColumn(t, source, from, to) {
    const pre = ['dim:', 'lc:', 'attr:'];
    const fixStr = s => {
      if (s === from) return to;
      for (const p of pre) if (s === p + from) return p + to;
      if (s.includes('[' + from + ']')) return s.split('[' + from + ']').join('[' + to + ']');
      return s;
    };
    const walk = o => {
      if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) { if (typeof o[i] === 'string') o[i] = fixStr(o[i]); else if (o[i] && typeof o[i] === 'object') walk(o[i]); } return; }
      Object.keys(o).forEach(k => {
        let v = o[k];
        if (typeof v === 'string') v = o[k] = fixStr(v); else if (v && typeof v === 'object') walk(v);
        const nk = fixStr(k);
        if (nk !== k && !(nk in o)) { o[nk] = o[k]; delete o[k]; }
      });
    };
    ['views', 'calcColumns', 'manualColumns', 'suppFiles', 'importFilters', 'typeOverrides'].forEach(k => { if (t[k]) walk(t[k]); });
    S.cache.clear && S.cache.clear();
  }

  function render(res) {
    if (!res.items.length) return `<div class="up-checks ok"><p><b>Arquivo conferido.</b> Mesmas colunas, na mesma posição${res.fileDate ? `, arquivo de ${fmtD(res.fileDate)}` : ''}.</p></div>`;
    const lv = { bad: 'Atenção', warn: 'Aviso', info: 'Informação' };
    const order = { bad: 0, warn: 1, info: 2 };
    return `<div class="up-checks"><p class="up-ck-h"><b>Conferência do arquivo</b> comparado com o último enviado</p><ul>${res.items.slice().sort((a, b) => order[a.level] - order[b.level]).map((it, i) => `
      <li class="lv-${it.level}"><span class="up-ck-t">${lv[it.level]}</span><span>${esc(it.text)}${it.fix ? ` <button class="btn sm" data-act="up-fix" data-i="${res.items.indexOf(it)}">Usar "${esc(it.fix.to)}" no lugar de "${esc(it.fix.from)}" em todas as tabelas</button>` : ''}</span></li>`).join('')}</ul></div>`;
  }

  window.Checks = { check, render, renameColumn, fileDate, similar };
})();
