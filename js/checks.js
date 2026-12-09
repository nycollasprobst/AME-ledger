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
  /** Data do report pelo nome do arquivo ("Daily Global AR as on 07-10-2026"). order: 'dmy' (Brasil, padrão) ou 'mdy' (EUA). */
  function fileDate(file, order) {
    const name = file.name || '';
    const us = order === 'mdy';
    let m = name.match(/(\d{4})[-_.](\d{1,2})[-_.](\d{1,2})/);
    if (m) { const d = new Date(+m[1], +m[2] - 1, +m[3]); if (!isNaN(d)) return { date: d, how: 'name' }; }
    m = name.match(/(\d{1,2})[-_.](\d{1,2})[-_.](\d{4})/);
    if (m) {
      const a = +m[1], b = +m[2];
      // segue o formato configurado; se um dos números não puder ser mês, usa o outro jeito
      let mon = us ? a : b, day = us ? b : a;
      if (mon > 12 && day <= 12) { const x = mon; mon = day; day = x; }
      const d = new Date(+m[3], mon - 1, day); if (!isNaN(d) && mon >= 1 && mon <= 12) return { date: d, how: 'name' };
    }
    if (file.lastModified) return { date: new Date(file.lastModified), how: 'modified' };
    return null;
  }
  const dayOnly = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const fmtD = d => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const fmtLongD = d => d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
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
    const fd = fileDate(file, t.fileDateOrder);
    let older = false;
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
          const txt = `"${c}" não veio, e apareceu "${best}"${tag}, com nome parecido. Pode ser a mesma coluna renomeada.`;
          items.push({ level: isUsed ? 'bad' : 'warn', text: txt + (isUsed ? ' Ela é usada nas tabelas.' : ' Ela não é usada nas tabelas.'), pick: { source: s.source, from: c, to: best, used: isUsed } });
        } else items.push({ level: isUsed ? 'bad' : 'warn', text: `A coluna "${c}" não veio neste arquivo${tag}.${isUsed ? ' Ela é usada nas tabelas, que vão ficar sem esses dados.' : ' Ela não é usada nas tabelas.'}`, pick: { source: s.source, from: c, to: null, used: isUsed } });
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
      if (cur && d < dayOnly(cur)) {
        older = true;
        items.push({ level: 'bad', text: `O arquivo é de ${fmtLongD(d)} (${how}), mais antigo que o arquivo atual, de ${fmtLongD(cur)}. Já deixei marcada a opção de guardar só no histórico, com essa data; confira e envie, ou desmarque se for para atualizar o tracker.` });
      } else if (days >= 2) {
        older = true;
        items.push({ level: 'warn', text: `O arquivo é de ${fmtLongD(d)}, de ${days} dias atrás (${how}). Já deixei marcada a opção de guardar só no histórico, com essa data; se este for o report mais recente, desmarque para atualizar o tracker.` });
      }
    }
    // mesmo arquivo de novo
    if (live && live.meta && live.meta.fileName === file.name) {
      const cnt = sheets.filter(s => !s.blocked).reduce((a, s) => a + s.rows.length, 0);
      if (cnt === live.meta.rowCount) items.push({ level: 'warn', text: `Parece o mesmo arquivo que já está valendo (mesmo nome e mesma quantidade de linhas).` });
    }
    return { items, fileDate: fd ? fd.date : null, older };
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

  // ---------- comparar e escolher a coluna ----------
  /** Onde a coluna é usada na configuração (nomes legíveis). */
  function usageOf(t, source, col) {
    const out = [];
    const hit = o => JSON.stringify(o).includes(JSON.stringify(col)) || JSON.stringify(o).includes('[' + col + ']');
    t.views.forEach(v => { if (v.source === source && hit({ f: v.filters, c: v.columns, g: v.groupBy, p: v.pivot, k: v.kpis, vf: v.viewerFilters, ch: v.charts, x: v.changes })) out.push('tabela ' + v.name); });
    t.calcColumns.forEach(c => { if (c.source === source && hit({ col: c.col, e: c.expr })) out.push('coluna calculada ' + c.name); });
    t.manualColumns.forEach(m => { if (m.source === source && m.keyColumn === col) out.push('coluna manual ' + m.name + ' (chave)'); });
    (t.suppFiles || []).forEach(f => { if (f.source === source && f.matchCol === col) out.push('arquivo de apoio ' + f.name); });
    (t.importFilters || []).forEach(f => { if (f.col === col) out.push('filtro de entrada'); });
    return [...new Set(out)];
  }
  const TYPE_PT = { number: 'número', text: 'texto', date: 'data' };
  function profile(columns, types, rows, col) {
    const i = columns.indexOf(col);
    if (i < 0) return null;
    const type = (types || {})[col] || 'text';
    let filled = 0, sum = 0;
    const distinct = new Set(), sample = [];
    rows.forEach(r => {
      const v = r[i];
      if (v === null || v === undefined || String(v).trim() === '') return;
      filled++;
      if (distinct.size < 5000) distinct.add(String(v).trim().toLowerCase());
      const n = typeof v === 'number' ? v : type === 'number' ? Number(String(v).replace(/[^0-9.\-]/g, '')) : NaN;
      if (isFinite(n)) sum += n;
      if (sample.length < 8) sample.push(v);
    });
    return { pos: i + 1, type, total: rows.length, filled, distinct, sum, sample };
  }
  function showVal(v, type) {
    if (typeof v === 'string' && type === 'number' && v.trim() !== '' && isFinite(Number(v))) v = Number(v);
    if (typeof v === 'string' && type === 'date' && /^\d{4}-\d\d-\d\d/.test(v)) { const d = new Date(v); if (!isNaN(d)) return fmtD(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); }
    if (typeof v === 'number') {
      if (type === 'date' && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 864e5)); return fmtD(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); }
      return v.toLocaleString(A.locale(), { maximumFractionDigits: 2 });
    }
    if (v instanceof Date) return fmtD(v);
    return String(v);
  }
  /** Os valores das duas colunas se parecem? */
  function likeness(a, b) {
    if (!a || !b || !a.filled || !b.filled) return null;
    if (a.type !== b.type) return { ok: false, text: `Tipos diferentes: antes ${TYPE_PT[a.type] || a.type}, agora ${TYPE_PT[b.type] || b.type}.` };
    if (a.type === 'number') {
      const r = a.sum && b.sum ? b.sum / a.sum : null;
      if (r !== null && Math.abs(r - 1) < 0.005) return { ok: true, text: `Os totais são iguais: ${showVal(a.sum)} no último arquivo e neste.` };
      if (r !== null && r > 0.8 && r < 1.25) return { ok: true, text: `Os totais se parecem: a soma era ${showVal(a.sum)} e agora é ${showVal(b.sum)} (${r > 1 ? '+' : ''}${((r - 1) * 100).toFixed(1)}%).` };
      return { ok: false, text: `Os totais são bem diferentes: a soma era ${showVal(a.sum)} e agora é ${showVal(b.sum)}.` };
    }
    const inter = [...b.distinct].filter(x => a.distinct.has(x)).length;
    const share = inter / Math.max(1, Math.min(a.distinct.size, b.distinct.size));
    if (share >= 0.4) return { ok: true, text: `${Math.round(share * 100)}% dos valores diferentes também aparecem no último arquivo.` };
    return { ok: false, text: `Poucos valores em comum com o último arquivo (${Math.round(share * 100)}%).` };
  }
  function profHtml(p, title) {
    if (!p) return `<div class="cp-col"><h4>${title}</h4><p class="hint">Escolha uma coluna para comparar.</p></div>`;
    return `<div class="cp-col"><h4>${title}</h4>
      <dl><div><dt>Posição</dt><dd>${ord(p.pos)} coluna</dd></div><div><dt>Tipo</dt><dd>${esc(TYPE_PT[p.type] || p.type)}</dd></div>
        <div><dt>Preenchidas</dt><dd>${A.nInt(p.filled)} de ${A.nInt(p.total)}</dd></div><div><dt>Valores diferentes</dt><dd>${A.nInt(p.distinct.size)}${p.distinct.size >= 5000 ? '+' : ''}</dd></div>
        ${p.type === 'number' ? `<div><dt>Soma</dt><dd>${esc(showVal(p.sum))}</dd></div>` : ''}</dl>
      <ol class="cp-vals">${p.sample.length ? p.sample.map(v => `<li>${esc(showVal(v, p.type))}</li>`).join('') : '<li class="hint">sem valores</li>'}</ol></div>`;
  }
  let layer = null;
  function closeLayer() { if (layer) { layer.remove(); layer = null; } }
  /**
   * Janela por cima do envio: mostra a coluna do último arquivo ao lado da candidata deste arquivo,
   * com posição, tipo, exemplos e totais, para decidir qual coluna usar.
   * ctx: { t, sheet, pick, chosen, onChoose(to|null) }
   */
  function openPick(ctx) {
    const { t, sheet, pick } = ctx;
    const live = S.live[t.id] || S.data[t.id];
    const old = live && live.sources ? live.sources.find(x => x.source === pick.source) : null;
    const known = (t.schema[pick.source] || {}).columns || [];
    const pOld = old ? profile(old.columns, old.types || (t.schema[pick.source] || {}).types, old.rows, pick.from) : null;
    const fresh = sheet.columns.filter(c => !known.includes(c));
    const others = sheet.columns.filter(c => known.includes(c));
    const rank = list => list.slice().sort((a, b) => similar(pick.from, b) - similar(pick.from, a));
    let cur = ctx.chosen || pick.to || rank(fresh)[0] || '';
    const uses = usageOf(t, pick.source, pick.from);
    closeLayer();
    layer = document.createElement('div');
    layer.className = 'cp-layer';
    const paint = () => {
      const pNew = cur ? profile(sheet.columns, sheet.types, sheet.rows, cur) : null;
      const lk = likeness(pOld, pNew);
      const opt = c => `<option value="${esc(c)}"${c === cur ? ' selected' : ''}>${esc(c)} (${ord(sheet.columns.indexOf(c) + 1)})</option>`;
      layer.innerHTML = `<div class="scrim" data-cp="close"></div>
        <div class="modal wide cp-dlg" role="dialog" aria-modal="true" aria-labelledby="cp-h">
          <div class="m-head"><h2 id="cp-h">Coluna "${esc(pick.from)}"</h2><button class="x" data-cp="close" aria-label="Fechar">×</button></div>
          <p class="m-sub">${pOld ? `No último arquivo ela era a ${ord(pOld.pos)} coluna.` : 'Ela existia nos arquivos anteriores.'} Neste arquivo não veio nenhuma coluna com esse nome exato.
            ${uses.length ? `<br><b>Usada em:</b> ${esc(uses.join(', '))}.` : '<br>Ela não é usada nas tabelas; trocar ou não, nada muda no report.'}</p>
          <div class="cp-grid">
            ${profHtml(pOld, `Último arquivo: <b>${esc(pick.from)}</b>`)}
            <div class="cp-mid" aria-hidden="true">→</div>
            <div class="cp-right">
              <label class="fld"><span class="fl">Coluna deste arquivo para usar no lugar</span>
                <select id="cp-sel"><option value="">Escolha uma coluna…</option>
                  ${fresh.length ? `<optgroup label="Colunas novas neste arquivo">${rank(fresh).map(opt).join('')}</optgroup>` : ''}
                  <optgroup label="Colunas que já existiam">${rank(others).map(opt).join('')}</optgroup>
                </select></label>
              ${profHtml(pNew, cur ? `Este arquivo: <b>${esc(cur)}</b>` : 'Este arquivo')}
            </div>
          </div>
          ${lk ? `<p class="cp-note ${lk.ok ? 'ok' : 'bad'}">${esc(lk.text)}</p>` : ''}
          ${cur && others.includes(cur) ? `<p class="cp-note bad">"${esc(cur)}" já é uma coluna do relatório. Usá-la aqui faz as duas apontarem para os mesmos dados.</p>` : ''}
          <div class="m-actions">
            <button class="btn" data-cp="none">${pick.used ? 'Seguir sem esta coluna' : 'Não trocar'}</button>
            <button class="btn primary" data-cp="use"${cur ? '' : ' disabled'}>${cur ? `Usar "${esc(cur)}"` : 'Usar esta coluna'}</button>
          </div>
        </div>`;
      layer.querySelector('#cp-sel').onchange = e => { cur = e.target.value; paint(); const s2 = layer.querySelector('#cp-sel'); if (s2) s2.focus(); };
    };
    paint();
    layer.addEventListener('click', e => {
      const b = e.target.closest('[data-cp]'); if (!b) return;
      const a = b.dataset.cp;
      if (a === 'use' && cur) { closeLayer(); ctx.onChoose(cur); }
      else if (a === 'none') { closeLayer(); ctx.onChoose(null); }
      else if (a === 'close') closeLayer();
    });
    layer.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeLayer(); } }, true);
    document.body.appendChild(layer);
    setTimeout(() => { const f = layer && layer.querySelector('#cp-sel'); if (f) f.focus(); }, 30);
  }

  function render(res) {
    if (!res.items.length) return `<div class="up-checks ok"><p><b>Arquivo conferido.</b> Mesmas colunas, na mesma posição${res.fileDate ? (dayOnly(res.fileDate).getTime() === dayOnly(new Date()).getTime() ? ', arquivo de hoje' : `, arquivo de ${fmtLongD(res.fileDate)}`) : ''}.</p></div>`;
    const lv = { bad: 'Atenção', warn: 'Aviso', info: 'Informação' };
    const order = { bad: 0, warn: 1, info: 2 };
    return `<div class="up-checks"><p class="up-ck-h"><b>Conferência do arquivo</b> comparado com o último enviado</p><ul>${res.items.slice().sort((a, b) => order[a.level] - order[b.level]).map((it, i) => `
      <li class="lv-${it.level}"><span class="up-ck-t">${lv[it.level]}</span><span>${esc(it.text)}${it.pick ? ` <button class="btn sm" data-act="up-pick" data-i="${res.items.indexOf(it)}">${it.pick.to ? 'Comparar as duas colunas e decidir' : 'Ver e escolher outra coluna'}</button>` : ''}</span></li>`).join('')}</ul></div>`;
  }

  window.Checks = { check, render, renameColumn, fileDate, similar, openPick, closeLayer, usageOf };
})();
