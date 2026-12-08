/* AME Ledger — edição direto na prévia (modo Developer).
   Na prévia da tabela, como no Excel:
   - dois cliques no título: renomeia a coluna (o nome original do arquivo continua no painel de campos);
   - botão direito no título: menu com renomear, formato, ordenar, mover, destacar, ocultar/remover;
   - arrastar o título: muda a ordem das colunas do mesmo tipo;
   - puxar a borda direita do título: muda a largura. */
(function () {
  'use strict';
  const A = window.App, E = window.Engine;
  const { S, esc, $ } = A;
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const ED = () => window.Editor._;

  const inPreview = el => el && el.closest && el.closest('.vb[data-preview="1"]') && A.isDev() && S.edit && S.edit.kind === 'view';
  function ctx() {
    const t = A.T(), v = t && ED().curView(t);
    if (!v) return null;
    const cols = A.columnsOf(t, v.source), meta = new Map(cols.map(c => [c.key, c]));
    return { t, v, meta, p: v.pivot };
  }
  function parse(ed) {
    const i = ed.indexOf(':');
    return i < 0 ? { kind: ed, key: '' } : { kind: ed.slice(0, i), key: ed.slice(i + 1) };
  }
  const rawName = (C, key) => (C.meta.get(key) || {}).label || key;
  const typeOf = (C, key) => (C.meta.get(key) || {}).type || 'text';

  function after(C, opts) {
    A.dirty();
    ED().refreshPreview(C.t, true);
    if (!opts || opts.editor !== false) ED().rerenderEditor(C.t);
  }

  // ---------- nomes ----------
  function currentLabel(C, T) {
    const p = C.p;
    if (T.kind === 'dim') return (p.labels || {})[T.key] || '';
    if (T.kind === 'attr') { const a = (p.attrs || []).find(x => x.col === T.key); return a ? a.label || '' : ''; }
    if (T.kind === 'cv') return (p.colLabels || {})[T.key] || '';
    if (T.kind === 'tot') return p.totalLabel || '';
    if (T.kind === 'm') { const m = p.measures[+T.key]; return m ? m.label || '' : ''; }
    if (T.kind === 'lc') { const c = C.v.columns.find(x => x.col === T.key); return c ? c.label || '' : ''; }
    return '';
  }
  function originalName(C, T) {
    if (T.kind === 'dim' || T.kind === 'attr' || T.kind === 'lc') return rawName(C, T.key);
    if (T.kind === 'cv') return T.key + ' (valor de ' + rawName(C, C.p.colDim) + ')';
    if (T.kind === 'tot') return 'Total';
    if (T.kind === 'm') { const m = C.p.measures[+T.key]; return m ? (E.AGG_LABEL_PT[m.agg] || m.agg) + (m.col ? ' de ' + rawName(C, m.col) : '') : ''; }
    return '';
  }
  function setLabel(C, T, val) {
    const p = C.p, v = String(val || '').trim();
    if (T.kind === 'dim') { p.labels = p.labels || {}; if (v) p.labels[T.key] = v; else delete p.labels[T.key]; }
    if (T.kind === 'attr') { const a = (p.attrs || []).find(x => x.col === T.key); if (a) a.label = v; }
    if (T.kind === 'cv') { p.colLabels = p.colLabels || {}; if (v && v !== T.key) p.colLabels[T.key] = v; else delete p.colLabels[T.key]; }
    if (T.kind === 'tot') p.totalLabel = v;
    if (T.kind === 'm') { const m = p.measures[+T.key]; if (m) m.label = v; }
    if (T.kind === 'lc') { const c = C.v.columns.find(x => x.col === T.key); if (c) c.label = v; }
  }
  function startRename(th) {
    const C = ctx(); if (!C) return;
    const T = parse(th.dataset.ed);
    const span = th.querySelector('.th-l'); if (!span || th.querySelector('.th-ren')) return;
    const shown = span.textContent;
    const inp = document.createElement('input');
    inp.className = 'th-ren'; inp.value = currentLabel(C, T) || shown;
    inp.placeholder = originalName(C, T);
    inp.setAttribute('aria-label', 'Novo nome da coluna');
    span.replaceWith(inp);
    inp.focus(); inp.select();
    let done = false;
    const finish = save => {
      if (done) return; done = true;
      if (save && inp.value.trim() !== shown) { setLabel(C, T, inp.value); after(C); A.toast(inp.value.trim() ? 'Coluna renomeada.' : 'Voltou ao nome original.'); }
      else ED().refreshPreview(C.t, true);
    };
    inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('click', e => e.stopPropagation());
  }
  // na prévia, clicar no título da lista não ordena (a ordem fica no menu do botão direito), para não atrapalhar os dois cliques
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('th[data-ed] button[data-act=sort]');
    if (b && inPreview(b)) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  document.addEventListener('dblclick', e => {
    const th = e.target.closest && e.target.closest('th[data-ed]');
    if (!th || !inPreview(th) || e.target.closest('.hf-btn')) return;
    e.preventDefault(); startRename(th);
  });

  // ---------- ordem ----------
  function orderInfo(C, T) {
    const p = C.p, v = C.v;
    if (T.kind === 'dim') return { arr: p.rows, idx: p.rows.indexOf(T.key) };
    if (T.kind === 'attr') return { arr: p.attrs, idx: p.attrs.findIndex(a => a.col === T.key) };
    if (T.kind === 'm') return { arr: p.measures, idx: +T.key };
    if (T.kind === 'lc') return { arr: v.columns, idx: v.columns.findIndex(c => c.col === T.key) };
    if (T.kind === 'cv') {
      const vals = $$('.vb[data-preview="1"] th[data-ed^="cv:"]').map(th => parse(th.dataset.ed).key);
      return { arr: vals, idx: vals.indexOf(T.key), cv: true };
    }
    return null;
  }
  function move(C, T, toIdx) {
    const o = orderInfo(C, T);
    if (!o || o.idx < 0 || toIdx < 0 || toIdx >= o.arr.length || toIdx === o.idx) return false;
    const [x] = o.arr.splice(o.idx, 1);
    o.arr.splice(toIdx, 0, x);
    if (o.cv) C.p.colOrder = o.arr.join(', ');
    return true;
  }

  // ---------- menu do botão direito ----------
  function closeMenu() { const m = $('#lv-pop'); if (m) m.remove(); }
  function menu(th, x, y) {
    const C = ctx(); if (!C) return;
    const T = parse(th.dataset.ed), p = C.p, v = C.v;
    closeMenu();
    const o = orderInfo(C, T);
    const canL = o && o.idx > 0, canR = o && o.idx >= 0 && o.idx < o.arr.length - 1;
    let fmtSel = '';
    const fmtRow = (cur, ty) => `<div class="xp-h">Formato</div><select data-lv="fmt">${ED().fmtOpts(ty).map(([k, l]) => `<option value="${k}"${(cur || 'auto') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    if (T.kind === 'm') fmtSel = fmtRow(p.measures[+T.key].fmt, 'number');
    if ((T.kind === 'cv' || T.kind === 'tot') && p.measures.length === 1) fmtSel = fmtRow(p.measures[0].fmt, 'number');
    if (T.kind === 'attr') { const a = p.attrs.find(q => q.col === T.key), ty = typeOf(C, T.key); if (a && ty !== 'text') fmtSel = fmtRow(a.fmt, ty); }
    if (T.kind === 'lc') { const c = v.columns.find(q => q.col === T.key); fmtSel = fmtRow(c.fmt, typeOf(C, T.key)); }
    let sortBtns = '';
    if (T.kind === 'm' || T.kind === 'tot') sortBtns = `<button data-lv="sort" data-dir="desc">Ordenar a tabela: maior primeiro</button><button data-lv="sort" data-dir="asc">Ordenar a tabela: menor primeiro</button>`;
    if (T.kind === 'dim') sortBtns = `<button data-lv="sort" data-dir="asc">Ordenar a tabela: A → Z</button><button data-lv="sort" data-dir="desc">Ordenar a tabela: Z → A</button>`;
    if (T.kind === 'lc') sortBtns = `<button data-lv="sort" data-dir="desc">Ordenar a tabela: decrescente</button><button data-lv="sort" data-dir="asc">Ordenar a tabela: crescente</button>`;
    // destaques desta coluna
    const isVal = T.kind === 'cv' || T.kind === 'tot' || (T.kind === 'm' && p.colDim) || (T.kind === 'lc' && typeOf(C, T.key) === 'number');
    let hl = '';
    if (isVal) {
      const mine = T.kind === 'lc' ? (v.cond || []).map((c, i) => [c, i]).filter(([c]) => c.col === T.key) : (p.cond || []).map((c, i) => [c, i]).filter(([c]) => T.kind === 'tot' ? c.cv === '__total' : T.kind === 'm' ? c.cv === '*' : String(c.cv).toLowerCase() === T.key.toLowerCase());
      hl = `<div class="xp-h">Destacar valores desta coluna</div>
        ${mine.map(([c, i]) => `<div class="lv-hl"><i class="tone-dot tone-${esc(c.tone)}"></i><span>${esc(E.OP_LABEL_PT[c.op] || c.op)} ${esc(c.v)}</span><button data-lv="hl-del" data-i="${i}" aria-label="Remover destaque">×</button></div>`).join('')}
        <div class="lv-hlf"><select data-lv="hl-op">${['gt', 'lt', 'gte', 'lte', 'eq'].map(k => `<option value="${k}">${esc(E.OP_LABEL_PT[k])}</option>`).join('')}</select><input type="number" data-lv="hl-v" value="0" aria-label="Valor"><select data-lv="hl-tone">${ED().TONES.map(([k, l]) => `<option value="${k}">${esc(l.replace(' (negrito)', ''))}</option>`).join('')}</select><button class="btn sm" data-lv="hl-add">Adicionar</button></div>`;
    }
    let pos = '';
    if (T.kind === 'attr') {
      const a = p.attrs.find(q => q.col === T.key);
      pos = `<div class="xp-h">Onde fica</div><select data-lv="apos">${[['before', 'antes dos grupos'], ['middle', 'depois dos grupos'], ['after', 'depois dos totais']].map(([k, l]) => `<option value="${k}"${(a.pos || 'before') === k ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    }
    const totChk = T.kind === 'lc' && typeOf(C, T.key) === 'number' ? `<label class="xp-chk"><input type="checkbox" data-lv="ctotal"${v.columns.find(q => q.col === T.key).total ? ' checked' : ''}> Somar na linha de total</label>` : '';
    const w = (v.widths || {})[th.dataset.ed];
    let remove = '';
    if (T.kind === 'dim') remove = p.rows.length > 1 ? '<button data-lv="remove" class="danger">Remover das linhas</button>' : '';
    if (T.kind === 'attr') remove = '<button data-lv="remove" class="danger">Remover coluna</button>';
    if (T.kind === 'm') remove = p.measures.length > 1 ? '<button data-lv="remove" class="danger">Remover este valor</button>' : '';
    if (T.kind === 'lc') remove = '<button data-lv="remove" class="danger">Remover coluna</button>';
    if (T.kind === 'cv') remove = '<button data-lv="remove" class="danger">Ocultar esta coluna</button>';
    const pop = document.createElement('div');
    pop.id = 'lv-pop'; pop.className = 'hf-pop xl-pop lv-pop';
    pop.innerHTML = `<div class="xp">
      <div class="lv-orig">Do arquivo: <b>${esc(originalName(C, T))}</b></div>
      <button data-lv="rename">Renomear… <kbd>dois cliques</kbd></button>
      ${fmtSel}${pos}${totChk}
      ${sortBtns ? `<div class="xp-h">Ordem das linhas</div>${sortBtns}` : ''}
      ${o && o.arr.length > 1 ? `<div class="xp-h">Posição da coluna</div><div class="lv-row"><button data-lv="left"${canL ? '' : ' disabled'}>← Esquerda</button><button data-lv="right"${canR ? '' : ' disabled'}>Direita →</button></div>` : ''}
      ${hl}
      ${w ? '<button data-lv="autow">Largura automática</button>' : ''}
      ${remove}
    </div>`;
    document.body.appendChild(pop);
    const W = pop.offsetWidth, H = pop.offsetHeight;
    pop.style.left = Math.min(x, window.innerWidth - W - 8) + 'px';
    pop.style.top = Math.max(8, Math.min(y, window.innerHeight - H - 8)) + 'px';
    pop.addEventListener('click', e => {
      const b = e.target.closest('button[data-lv]'); if (!b || b.disabled) return;
      const a = b.dataset.lv;
      if (a === 'rename') { closeMenu(); return startRename(th); }
      if (a === 'left' || a === 'right') { if (move(C, T, o.idx + (a === 'left' ? -1 : 1))) after(C); closeMenu(); return; }
      if (a === 'sort') {
        if (T.kind === 'm') { p.sortBy = 'm' + T.key; p.sortDir = b.dataset.dir; }
        if (T.kind === 'tot') { p.sortBy = 'm0'; p.sortDir = b.dataset.dir; }
        if (T.kind === 'dim') { p.sortBy = 'label'; p.sortDir = b.dataset.dir; }
        if (T.kind === 'lc') v.sort = [{ col: T.key, dir: b.dataset.dir }];
        delete S.ui.psort[v.id]; delete S.ui.sort[v.id];
        after(C); closeMenu(); return;
      }
      if (a === 'hl-add') {
        const op = pop.querySelector('[data-lv=hl-op]').value, val = pop.querySelector('[data-lv=hl-v]').value, tone = pop.querySelector('[data-lv=hl-tone]').value;
        // o destaque novo vem primeiro, para valer sobre os que já existiam na mesma coluna
        if (T.kind === 'lc') (v.cond = v.cond || []).unshift({ col: T.key, op, v: val, tone, target: 'cell' });
        else (p.cond = p.cond || []).unshift({ cv: T.kind === 'tot' ? '__total' : T.kind === 'm' ? '*' : T.key, op, v: val, tone });
        v.condOn = true; delete S.ui.hl[v.id];
        after(C); closeMenu(); A.toast('Destaque adicionado.'); return;
      }
      if (a === 'hl-del') { if (T.kind === 'lc') v.cond.splice(+b.dataset.i, 1); else p.cond.splice(+b.dataset.i, 1); after(C); closeMenu(); return; }
      if (a === 'autow') { delete v.widths[th.dataset.ed]; after(C, { editor: false }); closeMenu(); return; }
      if (a === 'remove') {
        if (T.kind === 'dim') p.rows = p.rows.filter(k => k !== T.key);
        if (T.kind === 'attr') p.attrs = p.attrs.filter(q => q.col !== T.key);
        if (T.kind === 'm') p.measures.splice(+T.key, 1);
        if (T.kind === 'lc') v.columns = v.columns.filter(q => q.col !== T.key);
        if (T.kind === 'cv') {
          let f = v.filters.find(q => q.col === p.colDim && q.op === 'nin');
          if (!f) v.filters.push(f = { col: p.colDim, op: 'nin', v: [] });
          if (!f.v.includes(T.key)) f.v.push(T.key);
          A.toast(`"${T.key}" ficou oculta e saiu dos totais. Para mostrar de novo, clique no filtro de ${rawName(C, p.colDim)} na área Filtros.`);
        }
        after(C); closeMenu(); return;
      }
    });
    pop.addEventListener('change', e => {
      const el = e.target, a = el.dataset.lv;
      if (a === 'fmt') {
        if (T.kind === 'm') p.measures[+T.key].fmt = el.value;
        if (T.kind === 'cv' || T.kind === 'tot') p.measures[0].fmt = el.value;
        if (T.kind === 'attr') p.attrs.find(q => q.col === T.key).fmt = el.value;
        if (T.kind === 'lc') v.columns.find(q => q.col === T.key).fmt = el.value;
        after(C);
      }
      if (a === 'apos') { p.attrs.find(q => q.col === T.key).pos = el.value; after(C); closeMenu(); }
      if (a === 'ctotal') { v.columns.find(q => q.col === T.key).total = el.checked; after(C); }
    });
  }
  document.addEventListener('contextmenu', e => {
    const th = e.target.closest && e.target.closest('th[data-ed]');
    if (!th || !inPreview(th)) return;
    e.preventDefault(); menu(th, e.clientX, e.clientY);
  });
  document.addEventListener('mousedown', e => { if ($('#lv-pop') && !e.target.closest('#lv-pop')) closeMenu(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });

  // ---------- arrastar para mudar a ordem, e largura pela borda ----------
  let dragEd = null, resize = null;
  const EDGE = 7;
  const nearEdge = (th, x) => { const r = th.getBoundingClientRect(); return r.right - x <= EDGE && r.right - x >= -2; };
  document.addEventListener('mousemove', e => {
    if (resize) {
      const w = Math.max(48, Math.round(resize.w0 + e.clientX - resize.x0));
      resize.th.style.width = resize.th.style.minWidth = resize.th.style.maxWidth = w + 'px';
      resize.w = w; return;
    }
    const th = e.target.closest && e.target.closest('th[data-ed]');
    $$('th.rs-edge').forEach(x => { if (x !== th) x.classList.remove('rs-edge'); });
    if (th && inPreview(th)) th.classList.toggle('rs-edge', nearEdge(th, e.clientX));
  });
  document.addEventListener('mousedown', e => {
    const th = e.target.closest && e.target.closest('th[data-ed]');
    if (!th || !inPreview(th) || e.button !== 0 || e.target.closest('input, .hf-btn')) return;
    if (nearEdge(th, e.clientX)) {
      e.preventDefault();
      th.draggable = false;
      resize = { th, x0: e.clientX, w0: th.getBoundingClientRect().width, w: null };
      document.body.classList.add('lv-resizing');
      return;
    }
    th.draggable = true;
  });
  document.addEventListener('mouseup', () => {
    if (!resize) return;
    const r = resize; resize = null;
    document.body.classList.remove('lv-resizing');
    if (r.w) { const C = ctx(); if (C) { C.v.widths = C.v.widths || {}; C.v.widths[r.th.dataset.ed] = r.w; A.dirty(); } }
  });
  document.addEventListener('dragstart', e => {
    const th = e.target.closest && e.target.closest('th[data-ed]');
    if (!th || !inPreview(th)) return;
    dragEd = th.dataset.ed;
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', dragEd); } catch (x) { /* ignore */ }
    th.classList.add('lv-drag');
  });
  const sameKind = (a, b) => parse(a).kind === parse(b).kind;
  document.addEventListener('dragover', e => {
    if (!dragEd) return;
    const th = e.target.closest && e.target.closest('th[data-ed]');
    $$('th.lv-over').forEach(x => x.classList.remove('lv-over'));
    if (!th || !inPreview(th) || !sameKind(th.dataset.ed, dragEd)) return;
    e.preventDefault(); th.classList.add('lv-over');
  });
  document.addEventListener('drop', e => {
    if (!dragEd) return;
    const th = e.target.closest && e.target.closest('th[data-ed]');
    const from = dragEd; dragEd = null;
    $$('th.lv-over, th.lv-drag').forEach(x => x.classList.remove('lv-over', 'lv-drag'));
    if (!th || !inPreview(th) || !sameKind(th.dataset.ed, from) || th.dataset.ed === from) return;
    e.preventDefault(); e.stopPropagation();
    const C = ctx(); if (!C) return;
    const T = parse(from), target = orderInfo(C, parse(th.dataset.ed));
    if (target && move(C, T, target.idx)) after(C);
  });
  document.addEventListener('dragend', () => { dragEd = null; $$('th.lv-over, th.lv-drag').forEach(x => x.classList.remove('lv-over', 'lv-drag')); });
})();
