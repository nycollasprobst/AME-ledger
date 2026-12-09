/* AME Ledger — history: every uploaded file is kept (compressed) and can be reopened by year, month and day. */
(function () {
  'use strict';
  const A = window.App, E = window.Engine, API = window.API;
  const { S, esc, $, $$ } = A;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // ---------- compressão ----------
  async function pack(obj) {
    const json = JSON.stringify(obj);
    if (window.CompressionStream) {
      const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
      const u8 = new Uint8Array(await new Response(stream).arrayBuffer());
      let bin = '';
      for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      return 'gz:' + btoa(bin);
    }
    return 'js:' + json;
  }
  async function unpack(str) {
    if (!str) return null;
    if (str.startsWith('js:')) return JSON.parse(str.slice(3));
    if (str.startsWith('gz:')) {
      if (!window.DecompressionStream) throw new Error('this browser cannot open compressed history; use a recent Chrome or Edge');
      const bin = atob(str.slice(3)), u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
      return JSON.parse(await new Response(stream).text());
    }
    return JSON.parse(str);
  }

  // ---------- números-resumo de cada envio (para o gráfico) ----------
  function computeSummary(t) {
    const out = [];
    t.views.filter(v => v.published && v.type !== 'charts').forEach(v => {
      const { rows, typeOf, meta, ref } = A.viewRows(t, v, false);
      const kp = (v.kpis || []).filter(k => k.agg);
      if (kp.length) {
        kp.forEach((k, i) => {
          let rs = k.scope === 'shown' ? A.scopeRows(t, v, rows, typeOf) : rows;
          if (k.filter && E.isActive(k.filter)) rs = E.applyFilters(rs, [k.filter], 'all', typeOf, ref);
          const label = k.label || (k.agg === 'count' ? 'Rows' : E.AGG_LABEL[k.agg] + ' of ' + A.labelOf(meta, k.col));
          out.push({ id: v.id + '|k' + i, view: v.name, label, value: E.aggregate(rs, k.agg, k.col), fmt: k.fmt && k.fmt !== 'auto' ? k.fmt : A.defFmt(typeOf(k.col), k.agg) });
        });
      } else if (v.type === 'pivot' && (v.pivot.rows || []).length) {
        const res = E.pivot(rows, v.pivot, { order: A.orderHints(t, v.source), type: typeOf });
        const m = res.measures[0];
        if (m) {
          const label = m.label || (m.agg === 'count' ? 'Rows' : E.AGG_LABEL[m.agg] + ' of ' + A.labelOf(meta, m.col));
          out.push({ id: v.id + '|t', view: v.name, label: 'Total ' + label.replace(/^Total\s*/i, '').toLowerCase(), value: res.total['0|*'], fmt: m.fmt && m.fmt !== 'auto' ? m.fmt : A.defFmt(typeOf(m.col), m.agg) });
        }
        out.push({ id: v.id + '|g', view: v.name, label: (v.countLabel || '').trim() || 'Lines in the table', value: res.tree.filter(n => !n.other).length, fmt: 'int' });
      } else {
        out.push({ id: v.id + '|r', view: v.name, label: 'Rows', value: rows.length, fmt: 'int' });
      }
    });
    const res = out.slice(0, 16);
    const cs = window.Cmp && window.Cmp.custSummary ? window.Cmp.custSummary(t) : null; // saldo por cliente, para a evolução na ficha do cliente
    if (cs) res.push(cs);
    return res;
  }

  /** Calcula o resumo de um conjunto de dados sem trocar o que está na tela. */
  function summaryFor(t, dataset) {
    const keep = S.data[t.id];
    S.data[t.id] = Object.assign({ notes: (keep && keep.notes) || {} }, dataset, { _v: Date.now() + Math.random() });
    try { return computeSummary(t); } finally { S.data[t.id] = keep; if (keep) keep._v = Date.now() + Math.random(); }
  }

  // ---------- lista ----------
  async function loadList(t, force) {
    const h = S.hist[t.id] = S.hist[t.id] || {};
    if (h.entries && !force) return h;
    h.loading = true; h.err = null;
    try {
      const r = await API.archiveList(t.id);
      h.entries = (r.entries || []).slice().sort((a, b) => String(a.uploadedAt).localeCompare(String(b.uploadedAt)));
    } catch (e) {
      h.err = /Unknown action/i.test(e.message) ? 'update' : e.message;
      h.entries = [];
    }
    h.loading = false;
    return h;
  }
  const dateOf = e => new Date(e.uploadedAt);
  const latestEntry = h => (h.entries && h.entries.length ? h.entries[h.entries.length - 1] : null);

  // ---------- guardar no histórico ----------
  async function afterUpload(t, oldData, newData) {
    try {
      const h = await loadList(t, true);
      if (h.err) { if (h.err === 'update') A.toast('Arquivo enviado. Para guardar no histórico, atualize o Apps Script com o Code.gs novo.', true); return false; }
      // O arquivo que estava valendo até agora: garante que ele está no histórico, com os comentários da semana.
      const om = oldData && oldData.meta, hasNotes = oldData && oldData.notes && Object.keys(oldData.notes).length;
      if (om && (oldData.sources || []).length) {
        let oldIn = h.entries.find(e => e.uploadedAt === om.uploadedAt);
        if (!oldIn) {
          oldIn = { id: t.id + '-' + Date.parse(om.uploadedAt).toString(36) };
          await API.archiveSave({ tracker: t.id, id: oldIn.id, uploadedAt: om.uploadedAt, fileName: om.fileName, rowCount: om.rowCount,
            summary: summaryFor(t, oldData), data: await pack({ sources: oldData.sources, meta: om }) });
        }
        if (!oldIn.hasNotes && hasNotes) await API.archiveNotes(t.id, oldIn.id, await pack(oldData.notes));
      }
      const meta = newData.meta;
      const entry = {
        tracker: t.id, id: t.id + '-' + Date.parse(meta.uploadedAt).toString(36),
        uploadedAt: meta.uploadedAt, fileName: meta.fileName, rowCount: meta.rowCount,
        summary: computeSummary(t),
        data: await pack({ sources: newData.sources, meta })
      };
      await API.archiveSave(entry);
      await loadList(t, true);
      await pruneNotes(t, oldData, newData);
      return true;
    } catch (e) {
      A.toast('O arquivo foi enviado, mas não consegui guardar no histórico: ' + e.message, true);
      return false;
    }
  }

  /** Comentários e valores trazidos (ex.: EB creator) de linhas que não estão nem no arquivo novo nem no anterior
   *  saem da aba _notes. Eles continuam guardados no histórico, com a semana a que pertencem. */
  async function pruneNotes(t, oldData, newData) {
    try {
      const notes = (newData && newData.notes) || {};
      const fields = [];
      (t.manualColumns || []).forEach(m => { if (m.keyColumn && !/^[cmx]:/.test(m.keyColumn)) fields.push({ id: m.id, source: m.source, col: m.keyColumn }); });
      (t.suppFiles || []).forEach(f => (f.bring || []).forEach(c => { if (f.matchCol && !/^[cmx]:/.test(f.matchCol)) fields.push({ id: A.suppKey(f, c), source: f.source, col: f.matchCol }); }));
      const drop = {};
      let total = 0;
      fields.forEach(fd => {
        const store = notes[fd.id];
        if (!store || !Object.keys(store).length) return;
        const seen = new Set();
        let found = false;
        [newData, oldData].forEach(d => (d && d.sources || []).forEach(s => {
          if (fd.source && s.source !== fd.source) return;
          const i = s.columns.indexOf(fd.col);
          if (i < 0) return;
          found = true;
          const ty = (s.types || {})[fd.col] || 'text';
          s.rows.forEach(r => {
            const raw = r[i];
            if (raw === null || raw === undefined || raw === '') return;
            seen.add(String(raw)); seen.add(String(E.coerce(raw, ty))); seen.add(E.normKey(raw)); seen.add(E.refKey(raw));
          });
        }));
        if (!found || !seen.size) return; // sem a coluna-chave, não mexe em nada
        const gone = Object.keys(store).filter(k => !seen.has(k) && !seen.has(E.normKey(k)) && !seen.has(E.refKey(k)));
        // segurança: se quase tudo sumiria, algo está estranho com o arquivo; não apaga
        if (gone.length && (gone.length < Object.keys(store).length * 0.9 || Object.keys(store).length <= 20)) { drop[fd.id] = gone; total += gone.length; }
      });
      if (!total) return;
      await API.pruneNotes(t.id, drop);
      Object.keys(drop).forEach(f => drop[f].forEach(k => { delete notes[f][k]; }));
    } catch (e) { /* limpeza é opcional; tenta de novo no próximo envio */ }
  }

  /** Se o arquivo que está valendo ainda não está no histórico (enviado antes do histórico existir), guarda sozinho. */
  async function ensureCurrent(t) {
    const h = S.hist[t.id] = S.hist[t.id] || {};
    if (h.checked || S.snap[t.id]) return;
    h.checked = true;
    const d = S.data[t.id];
    if (!d || !d.meta || !d.meta.uploadedAt || !(d.sources || []).length) return;
    try {
      await loadList(t);
      if (h.err) return;
      if (h.entries.some(e => e.uploadedAt === d.meta.uploadedAt)) return;
      await addCurrent(t, true);
    } catch (e) { /* tenta de novo na próxima vez */ h.checked = false; }
  }

  async function backfill(t, sheets, fileName, day) {
    const [y, m, d] = day.split('-').map(Number);
    const when = new Date(y, m - 1, d, 12, 0, 0);
    const sources = sheets.map(s => ({ source: s.source, columns: s.columns, types: s.types, rows: s.rows }));
    const meta = { fileName, uploadedAt: when.toISOString(), rowCount: sources.reduce((a, s) => a + s.rows.length, 0), backfilled: true };
    const h = await loadList(t, true);
    if (h.err === 'update') throw new Error('atualize o Apps Script com o Code.gs novo para usar o histórico');
    const dataset = { sources, meta, notes: {}, hasPrev: false };
    await API.archiveSave({
      tracker: t.id, id: t.id + '-' + when.getTime().toString(36), uploadedAt: meta.uploadedAt, fileName, rowCount: meta.rowCount,
      summary: summaryFor(t, dataset), data: await pack({ sources, meta })
    });
    await loadList(t, true);
    A.toast(`Guardado no histórico com a data ${when.toLocaleDateString('pt-BR')}.`);
    S.page[t.id] = 'history'; const hh = S.hist[t.id]; hh.year = y; hh.month = m - 1;
    A.render();
  }

  async function addCurrent(t, quiet) {
    const d = S.live[t.id] || S.data[t.id];
    if (!d || !d.meta) return A.toast('Ainda não há arquivo enviado neste tracker.', true);
    const entry = {
      tracker: t.id, id: t.id + '-' + Date.parse(d.meta.uploadedAt).toString(36),
      uploadedAt: d.meta.uploadedAt, fileName: d.meta.fileName, rowCount: d.meta.rowCount,
      summary: summaryFor(t, d), data: await pack({ sources: d.sources, meta: d.meta })
    };
    await API.archiveSave(entry);
    await loadList(t, true);
    if (!quiet) { A.toast('O arquivo atual foi guardado no histórico.'); A.render(); }
    else if (S.page[t.id] === 'history' && S.tid === t.id) A.render();
  }

  // ---------- abrir um envio antigo ----------
  /**
   * Prévia de um report guardado: o donut do saldo por aging e os números principais,
   * com um botão grande para abrir o report completo.
   */
  async function preview(t, id, prev, firstOfMonth) {
    const h = S.hist[t.id] || {}, e = (h.entries || []).find(x => x.id === id);
    if (!e) return;
    const d = dateOf(e);
    const when = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    const title = firstOfMonth ? `First report of ${d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}` : `Report of ${d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`;
    const metric = metricsOf(h.entries || []).find(m => m.key === h.metric);
    const view = metric ? metric.view : null;
    const facts = (e.summary || []).filter(m => typeof m.value === 'number' && (!view || m.view === view)).slice(0, 4);
    const pv = m2 => prev && (prev.summary || []).find(x => mkey(x) === mkey(m2));
    const fact = m => {
      const p = pv(m);
      let delta = '';
      if (p && typeof p.value === 'number') {
        const diff = m.value - p.value, pct = p.value ? diff / Math.abs(p.value) : null;
        delta = `<em class="${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff > 0 ? '▲' : diff < 0 ? '▼' : '='} ${esc(A.fv(Math.abs(diff), m.fmt, 'number'))}${pct !== null && isFinite(pct) ? ` (${(Math.abs(pct) * 100).toFixed(1)}%)` : ''} vs. ${esc(dateOf(prev).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}</em>`;
      }
      return `<div class="hp-f"><span>${esc(m.label)}</span><b>${esc(A.fv(m.value, m.fmt, 'number'))}</b>${delta}</div>`;
    };
    const shell = body => `<div class="m-head"><div><h2>${esc(title)}</h2><p class="m-sub">${esc(when)} · ${esc(e.fileName || '')}</p></div><button class="x" data-act="modal-close" aria-label="Close">×</button></div>
      ${facts.length ? `<div class="hp-facts">${facts.map(fact).join('')}</div>` : ''}
      <section class="hp-chart"><h3>Balance by aging</h3>${body}</section>
      <button class="btn primary hp-open" data-act="snap-open" data-id="${esc(id)}">Open the full report of ${esc(d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}</button>`;
    A.modal(shell('<div class="state small"><div class="spin"></div><p>Loading the report…</p></div>'), { wide: true });
    try {
      const data = await window.Cmp.load(t, id);
      if ($('#modal-root').hidden || !$('.hp-chart')) return; // fechou enquanto carregava
      const chart = window.Charts && window.Charts.agingDonut ? window.Charts.agingDonut(t, data) : '';
      $('.hp-chart').innerHTML = `<h3>Balance by aging</h3>${chart || '<p class="hint">This report has no aging chart.</p>'}`;
    } catch (err) {
      const c = $('.hp-chart'); if (c) c.innerHTML = `<h3>Balance by aging</h3><p class="err">Could not load this report: ${esc(err.message)}</p>`;
    }
  }

  async function openSnapshot(t, id) {
    const h = await loadList(t);
    const entry = (h.entries || []).find(e => e.id === id);
    if (!entry) return;
    $('#main').querySelector('.hist, .vb') && A.toast('Opening the ' + dateOf(entry).toLocaleDateString(A.locale(), { month: 'short', day: 'numeric', year: 'numeric' }) + ' update…');
    let got, data, notes;
    try {
      got = await API.archiveGet(id);
      data = await unpack(got.data);
      notes = got.notes ? await unpack(got.notes) : null;
    } catch (e) { return A.toast('Could not open this update: ' + e.message, true); }
    const live = S.live[t.id] || S.data[t.id];
    const isLatest = live && live.meta && latestEntry(h) && latestEntry(h).id === id && live.meta.uploadedAt === entry.uploadedAt;
    if (!S.live[t.id]) S.live[t.id] = S.data[t.id];
    S.data[t.id] = { sources: data.sources || [], meta: data.meta || { fileName: entry.fileName, uploadedAt: entry.uploadedAt, rowCount: entry.rowCount }, notes: notes || (isLatest ? (live.notes || {}) : {}), hasPrev: false, _v: Date.now(), _snap: true };
    S.snap[t.id] = entry;
    S.ui.hf = {}; S.ui.psort = {};
    A.render();
    window.scrollTo({ top: 0 });
  }
  function restore(t) {
    if (!S.snap[t.id]) return;
    S.data[t.id] = S.live[t.id];
    if (S.data[t.id]) S.data[t.id]._v = Date.now();
    delete S.live[t.id]; delete S.snap[t.id];
  }
  function restoreAll() { A.trackers().forEach(restore); }

  function banner(t) {
    const e = S.snap[t.id];
    const h = S.hist[t.id] || {};
    const list = h.entries || [];
    const i = list.findIndex(x => x.id === e.id);
    const prev = i > 0 ? list[i - 1] : null, next = i >= 0 && i < list.length - 1 ? list[i + 1] : null;
    const d = dateOf(e);
    const f = x => x.toLocaleDateString(A.locale(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    return `
      <div class="snap-bar" role="status">
        <div class="snap-t"><strong>You're viewing the update of ${esc(f(d))}</strong><span>${esc(e.fileName)}, ${A.nInt(e.rowCount)} rows. The latest data is one click away.</span></div>
        <div class="snap-acts">
          <button class="btn ghost sm" data-act="snap-open" data-id="${esc(prev ? prev.id : '')}"${prev ? '' : ' disabled'} aria-label="Previous update">‹ Previous</button>
          <button class="btn ghost sm" data-act="snap-open" data-id="${esc(next ? next.id : '')}"${next ? '' : ' disabled'} aria-label="Next update">Next ›</button>
          <button class="btn ghost sm" data-act="page" data-p="history">All history</button>
          <button class="btn primary sm" data-act="page" data-p="latest">Back to latest</button>
        </div>
      </div>`;
  }

  // ---------- página de histórico ----------
  async function render(t) {
    const h = S.hist[t.id] || {};
    if (!h.entries && !h.loading) { $('#main').innerHTML = `<div class="page">${A.trackerHead(t)}<div class="state"><div class="spin"></div><p>Loading history…</p></div></div>`; await loadList(t); if (S.page[t.id] === 'history' && A.T().id === t.id) A.render(); return; }
    const list = h.entries || [];
    let body;
    if (h.err === 'update') {
      body = `<div class="state"><h2>History is almost ready</h2><p>${A.S.devOk ? 'Atualize o Apps Script com o Code.gs novo (Implantar → Gerenciar implantações → Nova versão) para ligar o histórico.' : 'The history for this tracker will appear here soon.'}</p></div>`;
    } else if (h.err) {
      body = `<div class="state"><h2>Could not load the history</h2><p>${esc(h.err)}</p><button class="btn primary" data-act="hist-reload">Try again</button></div>`;
    } else if (!list.length) {
      body = `<div class="state"><h2>No updates saved yet</h2><p>Every file uploaded from now on is kept here, organized by year, month and day.</p>
        ${A.S.devOk ? `<div class="addrow" style="justify-content:center"><button class="btn primary" data-act="hist-add-current">Guardar o arquivo atual no histórico</button></div><p class="hint">Para incluir semanas anteriores, use "Enviar arquivo" no modo Developer e marque a opção de guardar só no histórico.</p>` : ''}</div>`;
    } else {
      body = historyBody(t, h, list);
    }
    $('#main').innerHTML = `<div class="page">${A.trackerHead(t)}${body}</div>`;
    drawChart(t);
  }

  // Um indicador é identificado pela posição E pelo nome: se o indicador k1 mudou de "Over 90 days" para "91-180 days",
  // são dois números diferentes e não se misturam no gráfico.
  const mkey = m => m.id + '::' + m.label;
  function metricsOf(list) {
    const seen = new Map();
    list.forEach(e => (e.summary || []).forEach(m => { if (typeof m.value === 'number') { const k = mkey(m); seen.delete(k); seen.set(k, Object.assign({}, m, { key: k })); } }));
    // os do report mais recente primeiro, na ordem da tela
    const last = list.length ? list[list.length - 1] : null, lk = new Set(last ? (last.summary || []).map(mkey) : []);
    const all = [...seen.values()];
    return all.filter(m => lk.has(m.key)).sort((a, b) => [...lk].indexOf(a.key) - [...lk].indexOf(b.key)).concat(all.filter(m => !lk.has(m.key)));
  }

  function historyBody(t, h, list) {
    const years = [...new Set(list.map(e => dateOf(e).getFullYear()))].sort((a, b) => b - a);
    const last = dateOf(list[list.length - 1]);
    if (!years.includes(h.year)) h.year = last.getFullYear();
    const inYear = list.filter(e => dateOf(e).getFullYear() === h.year);
    const byMonth = MONTHS.map((_, m) => inYear.filter(e => dateOf(e).getMonth() === m));
    if (h.month === undefined || !byMonth[h.month] || !byMonth[h.month].length) {
      const lastIn = inYear[inYear.length - 1];
      h.month = lastIn ? dateOf(lastIn).getMonth() : 0;
    }
    const metrics = metricsOf(list);
    if (!metrics.find(m => m.key === h.metric)) h.metric = metrics[0] ? metrics[0].key : null;
    const metric = metrics.find(m => m.key === h.metric);
    const valOf = e => { const m = (e.summary || []).find(x => mkey(x) === h.metric); return m ? m.value : null; };
    const days = byMonth[h.month].slice().reverse();
    const idxAll = e => list.findIndex(x => x.id === e.id);
    const fmt = v => metric ? A.fv(v, metric.fmt, 'number') : '';
    const card = e => {
      const d = dateOf(e), i = idxAll(e), prev = i > 0 ? list[i - 1] : null;
      const v = valOf(e), pv = prev ? valOf(prev) : null;
      let delta = '';
      if (v !== null && pv !== null && pv !== undefined) {
        const diff = v - pv, pct = pv ? diff / Math.abs(pv) : null;
        delta = `<span class="hd-delta ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff > 0 ? '▲' : diff < 0 ? '▼' : '='} ${esc(fmt(Math.abs(diff)))}${pct !== null && isFinite(pct) ? ` (${(Math.abs(pct) * 100).toFixed(1)}%)` : ''} <em>vs. ${esc(dateOf(prev).toLocaleDateString(A.locale(), { month: 'short', day: 'numeric' }))}</em></span>`;
      }
      const viewing = S.snap[t.id] && S.snap[t.id].id === e.id;
      return `<article class="hd${viewing ? ' on' : ''}">
          <button class="hd-main" data-act="snap-preview" data-id="${esc(e.id)}" aria-label="Preview the update of ${esc(d.toDateString())}">
            <span class="hd-day">${String(d.getDate()).padStart(2, '0')}</span>
            <span class="hd-txt"><b>${esc(d.toLocaleDateString(A.locale(), { weekday: 'long' }))}</b><span>${esc(d.toLocaleDateString(A.locale(), { month: 'long', year: 'numeric' }))}, ${esc(d.toLocaleTimeString(A.locale(), { hour: '2-digit', minute: '2-digit' }))}</span></span>
          </button>
          <dl class="hd-facts">
            ${metric ? `<div><dt>${esc(metric.label)}</dt><dd>${v === null ? '–' : esc(fmt(v))}</dd></div>` : ''}
            <div><dt>Rows</dt><dd>${A.nInt(e.rowCount)}</dd></div>
          </dl>
          ${delta}
          <p class="hd-file" title="${esc(e.fileName)}">${esc(e.fileName)}</p>
          <div class="hd-acts"><button class="btn primary sm" data-act="snap-open" data-id="${esc(e.id)}">View tables</button>${A.S.devOk && A.S.mode !== 'dev' ? `<button class="btn ghost sm danger" data-act="hist-del" data-id="${esc(e.id)}" title="Excluir do histórico">Excluir</button>` : ''}</div>
        </article>`;
    };
    return `
      <section class="hist">
        <div class="hist-top">
          <div><h2>History</h2><p>${A.nInt(list.length)} update${list.length > 1 ? 's' : ''} saved since ${esc(dateOf(list[0]).toLocaleDateString(A.locale(), { month: 'long', year: 'numeric' }))}. Pick a day to see the tables exactly as they were.</p></div>
          <div class="hist-years" role="group" aria-label="Year">${years.map(y => `<button data-act="hist-year" data-y="${y}" class="${y === h.year ? 'on' : ''}">${y}</button>`).join('')}</div>
        </div>
        ${metrics.length ? `
        <div class="hist-chart">
          <div class="hc-head">
            <label class="hc-pick"><span>Showing</span><select data-act="hist-metric" aria-label="Figure shown in the chart">${metrics.map(m => `<option value="${esc(m.key)}"${m.key === h.metric ? ' selected' : ''}>${esc(m.view)}: ${esc(m.label)}</option>`).join('')}</select></label>
            <span class="hc-sub">Month by month in ${h.year}, always the first report of each month. Click a bar to open it.</span>
          </div>
          <div class="hc-fig" id="hc-fig"><svg id="hc-svg" role="img" aria-label="${esc(metric ? metric.label : '')}, first report of each month"></svg><div class="hc-tip" hidden></div></div>
        </div>` : ''}
        <div class="hist-months" role="group" aria-label="Month">
          ${MONTHS.map((mn, m) => { const n = byMonth[m].length; return `<button data-act="hist-month" data-m="${m}" class="hm${m === h.month ? ' on' : ''}"${n ? '' : ' disabled'}><b>${mn}</b><span>${n ? n + ' update' + (n > 1 ? 's' : '') : '—'}</span><i aria-hidden="true">${'<em></em>'.repeat(Math.min(n, 6))}</i></button>`; }).join('')}
        </div>
        <h3 class="hist-mh">${esc(new Date(h.year, h.month, 1).toLocaleDateString(A.locale(), { month: 'long', year: 'numeric' }))}</h3>
        <div class="hist-days">${days.map(card).join('') || '<p class="hint">No updates this month.</p>'}</div>
      </section>`;
  }

  /** O quadro comparativo: um mês por barra, sempre com o primeiro report atualizado naquele mês. */
  function firstOfMonths(h) {
    const out = Array.from({ length: 12 }, () => null);
    (h.entries || []).forEach(e => { const d = dateOf(e); if (d.getFullYear() !== h.year) return; const m = d.getMonth(); if (!out[m] || dateOf(out[m]) > d) out[m] = e; });
    return out;
  }
  function drawChart(t) {
    const svg = $('#hc-svg'), fig = $('#hc-fig');
    if (!svg || !fig) return;
    const h = S.hist[t.id];
    const valOf = e => { if (!e) return null; const m = (e.summary || []).find(x => mkey(x) === h.metric); return m && typeof m.value === 'number' ? m.value : null; };
    const metric = metricsOf(h.entries).find(m => m.key === h.metric);
    const months = firstOfMonths(h), vals = months.map(valOf);
    const W = fig.clientWidth, H = fig.clientHeight, pad = { l: 8, r: 8, t: 24, b: 38 };
    const nums = vals.filter(v => v !== null);
    if (!nums.length || !W || !metric) { svg.innerHTML = ''; return; }
    const max = Math.max(0, ...nums), min = Math.min(0, ...nums);
    const span = (max - min) || 1;
    const y = v => pad.t + (max - v) / span * (H - pad.t - pad.b);
    const slot = (W - pad.l - pad.r) / 12, bw = Math.max(10, Math.min(56, slot * 0.6));
    const cur = /usd/.test(metric.fmt) ? '$' : /eur/.test(metric.fmt) ? '€' : /brl/.test(metric.fmt) ? 'R$' : '';
    const short = v => (v < 0 ? '-' : '') + cur + E.format(Math.abs(v), 'compact', 'number', 'en-US');
    const md = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    let out = `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(0)}" y2="${y(0)}" class="hc-axis"/>`;
    months.forEach((e, m) => {
      const v = vals[m], cx = pad.l + slot * m + slot / 2;
      const sel = m === h.month, viewing = e && S.snap[t.id] && S.snap[t.id].id === e.id;
      if (v !== null) {
        const y0 = y(0), y1 = y(v), top = Math.min(y0, y1), hh = Math.max(1, Math.abs(y1 - y0));
        out += `<rect class="hc-bar${sel ? ' cur' : ''}${v < 0 ? ' neg' : ''}${viewing ? ' view' : ''}" x="${(cx - bw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" rx="2" data-id="${esc(e.id)}" data-m="${m}" tabindex="0" role="button" aria-label="${esc(MONTHS[m])}: ${esc(A.fv(v, metric.fmt, 'number'))}. Open a preview"></rect>`;
        out += `<text class="hc-v${sel ? ' cur' : ''}" x="${cx.toFixed(1)}" y="${(v < 0 ? top + hh + 13 : top - 6).toFixed(1)}" text-anchor="middle">${esc(short(v))}</text>`;
      } else {
        out += `<line class="hc-none" x1="${(cx - bw / 2).toFixed(1)}" x2="${(cx + bw / 2).toFixed(1)}" y1="${y(0) - 1}" y2="${y(0) - 1}"/>`;
      }
      out += `<text class="hc-x${e ? '' : ' off'}${sel ? ' cur' : ''}" x="${cx.toFixed(1)}" y="${H - 20}" text-anchor="middle">${MONTHS[m]}</text>`;
      if (e) out += `<text class="hc-d" x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(md(dateOf(e)))}</text>`;
    });
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = out;
    const tip = fig.querySelector('.hc-tip');
    svg.onmousemove = ev => {
      const r = ev.target.closest && ev.target.closest('.hc-bar');
      if (!r) { tip.hidden = true; return; }
      const m = +r.dataset.m, e = months[m], v = vals[m];
      let pm = m - 1; while (pm >= 0 && vals[pm] === null) pm--;
      let delta = '';
      if (pm >= 0) {
        const pv = vals[pm], diff = v - pv, pct = pv ? diff / Math.abs(pv) : null;
        delta = `<span class="${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff > 0 ? '▲' : diff < 0 ? '▼' : '='} ${esc(A.fv(Math.abs(diff), metric.fmt, 'number'))}${pct !== null && isFinite(pct) ? ` (${(Math.abs(pct) * 100).toFixed(1)}%)` : ''} vs. ${MONTHS[pm]}</span>`;
      }
      tip.innerHTML = `<b>${esc(A.fv(v, metric.fmt, 'number'))}</b><span>First report of ${esc(new Date(h.year, m, 1).toLocaleDateString('en-US', { month: 'long' }))}: ${esc(dateOf(e).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }))}</span>${delta}`;
      tip.hidden = false;
      const fr = fig.getBoundingClientRect(), br = r.getBoundingClientRect();
      tip.style.left = Math.min(Math.max(0, br.left - fr.left + br.width / 2 - tip.offsetWidth / 2), fr.width - tip.offsetWidth) + 'px';
      tip.style.top = Math.max(0, br.top - fr.top - tip.offsetHeight - 6) + 'px';
    };
    svg.onmouseleave = () => { tip.hidden = true; };
    const prevOf = m => { let pm = m - 1; while (pm >= 0 && !months[pm]) pm--; return pm >= 0 ? months[pm] : null; };
    svg.onclick = ev => { const r = ev.target.closest && ev.target.closest('.hc-bar'); if (r) { tip.hidden = true; preview(t, r.dataset.id, prevOf(+r.dataset.m), true); } };
    svg.onkeydown = ev => { if (ev.key === 'Enter') { const r = ev.target.closest && ev.target.closest('.hc-bar'); if (r) preview(t, r.dataset.id, prevOf(+r.dataset.m), true); } };
  }
  let rsT;
  window.addEventListener('resize', () => { clearTimeout(rsT); rsT = setTimeout(() => { const t = A.T(); if (t && S.page[t.id] === 'history' && !S.snap[t.id]) drawChart(t); }, 150); });

  // ---------- cliques ----------
  function click(act, el) {
    const t = A.T();
    if (!t) return false;
    const h = S.hist[t.id] = S.hist[t.id] || {};
    switch (act) {
      case 'page':
        if (el.dataset.p === 'latest') { restore(t); S.page[t.id] = 'latest'; }
        else { restore(t); S.page[t.id] = 'history'; }
        S.ui.hf = {}; S.ui.psort = {};
        A.render(); return true;
      case 'snap-open': A.closeModal(); if (el.dataset.id) openSnapshot(t, el.dataset.id); return true;
      case 'snap-preview': if (el.dataset.id) { const L = h.entries || [], i = L.findIndex(x => x.id === el.dataset.id); preview(t, el.dataset.id, i > 0 ? L[i - 1] : null, false); } return true;
      case 'hist-year': h.year = +el.dataset.y; h.month = undefined; render(t); return true;
      case 'hist-month': h.month = +el.dataset.m; render(t); return true;
      case 'hist-reload': h.entries = null; render(t); return true;
      case 'hist-add-current': addCurrent(t).catch(e => A.toast('Não consegui guardar: ' + e.message, true)); return true;
      case 'hist-del': {
        const e = (h.entries || []).find(x => x.id === el.dataset.id); if (!e) return true;
        A.confirmDlg('Excluir do histórico o envio de ' + dateOf(e).toLocaleDateString('pt-BR') + ' (' + e.fileName + ')? Isso não pode ser desfeito.', 'Excluir do histórico', true).then(async ok => {
          if (!ok) return;
          try { await API.archiveDelete(t.id, e.id); await loadList(t, true); A.toast('Envio excluído do histórico.'); render(t); }
          catch (x) { A.toast('Não consegui excluir: ' + x.message, true); }
        });
        return true;
      }
    }
    return false;
  }
  document.addEventListener('change', e => {
    if (e.target.dataset.act !== 'hist-metric') return;
    const t = A.T(); S.hist[t.id].metric = e.target.value; render(t);
  });

  /** Exclui reports do histórico (Developer → Histórico). Devolve quantos saíram. */
  async function remove(t, ids) {
    let n = 0;
    for (const id of ids) {
      await API.archiveDelete(t.id, id);
      n++;
      delete S.snapD[id]; delete S.snapP[id];
      if (S.snap[t.id] && S.snap[t.id].id === id) delete S.snap[t.id];
    }
    await loadList(t, true);
    return n;
  }
  window.Hist = { render, banner, afterUpload, backfill, restoreAll, click, pack, unpack, ensureCurrent, summary: computeSummary, list: loadList, open: openSnapshot, remove };
})();
