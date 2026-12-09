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
    if (kind.indexOf('tracker:') === 0) return S.cfg.trackers.find(x => x.id === kind.slice(8));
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
    return (empty !== undefined ? `<option value="">${esc(empty)}</option>` : '') + g('raw', 'Colunas do arquivo') + g('calc', 'Colunas calculadas') + g('manual', 'Colunas manuais');
  }
  function colSel(path, val, cols, a) {
    a = a || {};
    let html = colOpts(cols, a.empty !== undefined ? a.empty : 'Escolha a coluna…');
    if (val && !cols.some(c => c.key === val)) html += `<option value="${esc(val)}">${esc(val)} (não existe)</option>`;
    html = html.replace(`value="${esc(val || '')}"`, `value="${esc(val || '')}" selected`);
    return `<select data-bind="${path}"${flags(a)}>${html}</select>`;
  }
  function addSel(path, cols, label, field) {
    return `<select data-act="add-sel" data-path="${path}"${field ? ` data-field="${field}"` : ''} aria-label="${esc(label)}">${colOpts(cols, label)}</select>`;
  }
  const del = (path, i, label) => `<button class="ic" data-act="del" data-path="${path}" data-i="${i}" aria-label="${esc(label || 'Remover')}">×</button>`;
  const addBtn = (path, tpl, label) => `<button class="btn ghost sm" data-act="add" data-path="${path}" data-tpl="${esc(JSON.stringify(tpl))}">${esc(label)}</button>`;
  const mv = (path, i) => `<span class="mvb"><button class="ic" data-act="mv" data-path="${path}" data-i="${i}" data-d="-1" aria-label="Subir">↑</button><button class="ic" data-act="mv" data-path="${path}" data-i="${i}" data-d="1" aria-label="Descer">↓</button></span>`;

  function fmtOpts(type) {
    const F = E.FMT_LABEL_PT;
    const keys = type === 'number' ? ['auto', 'int', 'num2', 'usd', 'usda', 'eur', 'eura', 'brl', 'compact', 'pct', 'text'] : type === 'date' ? ['auto', 'date', 'datetime', 'text'] : ['auto', 'text'];
    return keys.map(k => [k, F[k]]);
  }
  const AGG_OPTS = Object.entries(E.AGG_LABEL_PT);
  const TONES = [['yellow', 'Amarelo (negrito)'], ['red', 'Vermelho'], ['amber', 'Âmbar'], ['green', 'Verde'], ['blue', 'Azul'], ['gray', 'Cinza']];

  // ---------- condição (filtro, destaque, indicador) ----------
  let dlN = 0;
  function picker(path, arr, t, source, col) {
    const rows = A.rowsOf(t, source);
    const vals = rows.length ? E.distinct(rows, col, 400) : [];
    const sum = arr.length ? `${arr.length} escolhido(s): ${arr.slice(0, 3).map(x => x || E.EMPTY_LABEL).join(', ')}${arr.length > 3 ? '…' : ''}` : 'Escolher valores';
    return `<details class="pick"><summary>${esc(sum)}</summary><div class="pick-pop">
        ${vals.length ? `<input type="search" placeholder="Filtrar opções" data-act="qf-search"><div class="qf-list">${vals.map(x => `<label><input type="checkbox" data-act="pick" data-path="${path}" value="${esc(x.value)}"${arr.includes(x.value) ? ' checked' : ''}><span>${esc(x.value || E.EMPTY_LABEL)}</span><em>${A.nInt(x.count)}</em></label>`).join('')}</div>`
        : '<p class="hint">Envie um arquivo para escolher da lista. Por enquanto, digite os valores abaixo.</p>'}
      </div></details>
      <input type="text" data-bind="${path}" data-type="list" data-rerender value="${esc(arr.join('; '))}" placeholder="ou digite, separados por ;">`;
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
    if (f.op === 'between') return inp(base + '.v', f.v, { t: it, ph: 'de' }) + inp(base + '.v2', f.v2, { t: it, ph: 'até' });
    if (it === 'text') {
      const id = 'dl' + (++dlN);
      const rows = A.rowsOf(t, source);
      const vals = rows.length ? E.distinct(rows, f.col, 200) : [];
      return inp(base + '.v', f.v, { ph: 'valor', list: id }) + `<datalist id="${id}">${vals.map(x => `<option value="${esc(x.value)}">`).join('')}</datalist>`;
    }
    return inp(base + '.v', f.v, { t: it, ph: days ? 'dias' : 'valor' });
  }
  function condRow(t, source, cols, base, f, tail, opts) {
    const m = cols.find(c => c.key === f.col);
    const type = m ? m.type : 'text';
    const ops = E.OPS[type];
    if (!ops.includes(f.op)) f.op = type === 'date' ? 'before' : 'eq';
    return `<div class="crow">${opts && opts.lead ? `<span class="lead">${esc(opts.lead)}</span>` : ''}${colSel(base + '.col', f.col, cols, { rr: 1, empty: opts && opts.empty || 'Escolha a coluna…' })}${f.col ? sel(base + '.op', f.op, ops.map(o => [o, E.OP_LABEL_PT[o]]), { rr: 1 }) + valIn(t, source, base, f, type) : ''}${tail || ''}</div>`;
  }

  // ================= editor de tabela =================
  // modo do editor: 'excel' (tabela dinâmica, arrastar campos) ou 'detail' (todas as opções)
  S.ui.edMode = A.A.LS.get('razao.edmode') || 'excel';
  function modeSwitch() {
    return `<div class="ed-top"><button class="btn ghost sm" data-act="undo" title="Desfazer a última alteração (Ctrl+Z)"${undoStack.length ? '' : ' disabled'}>↶ Desfazer</button><button class="btn ghost sm" data-act="redo" title="Refazer (Ctrl+Y)"${redoStack.length ? '' : ' disabled'}>↷ Refazer</button></div><div class="ed-mode" role="group" aria-label="Modo do editor">
      <button data-act="ed-mode" data-m="excel" class="${S.ui.edMode === 'excel' ? 'on' : ''}">Estilo Excel</button>
      <button data-act="ed-mode" data-m="detail" class="${S.ui.edMode === 'detail' ? 'on' : ''}">Ajustes</button></div>`;
  }
  function edView(t, v) {
    if (S.ui.edMode === 'excel') return edExcel(t, v);
    return edDetail(t, v);
  }
  function edCharts(t, v) {
    const cols = A.columnsOf(t, v.source), meta = new Map(cols.map(c => [c.key, c]));
    v.charts = v.charts || {};
    const ch = v.charts, num = cols.filter(c => c.type === 'number'), txt = cols.filter(c => c.type !== 'number');
    return `<div class="ed" data-obj="view">
      <div class="ed-head"><h2>${esc(v.name || 'Sem nome')}</h2>
        <div class="ed-acts"><button class="btn ghost sm" data-act="dup-view">Duplicar</button><button class="btn ghost sm danger" data-act="del-view">Excluir</button></div></div>
      ${sec('Geral',
        fld('Nome da aba', inp('name', v.name, { nav: 1 })) +
        fld('Descrição para o leitor', ta('description', v.description, { ph: 'Uma frase dizendo o que os gráficos mostram' })) +
        chk('published', v.published, 'Publicada (aparece para os leitores)', { nav: 1 }))}
      ${sec('De onde vêm os números',
        fld('Valor', colSel('charts.amount', ch.amount, num, { rr: 1 })) +
        fld('Formato do valor', sel('charts.fmt', ch.fmt || 'usda', fmtOpts('number'), { rr: 1 })) +
        fld('Aging (período em aberto)', colSel('charts.aging', ch.aging, txt, { rr: 1 })) +
        fld('Ordem dos períodos', inp('charts.agingOrder', ch.agingOrder, { ph: 'Not Yet Due, 1-30 days, …', rr: 1 }), 'Do mais novo para o mais antigo, separados por vírgula. A cor escurece com a idade.') +
        fld('Períodos considerados "mais de 90 dias"', inp('charts.overdue', ch.overdue, { ph: '91-180 days, 181-360 days, 360+ days', rr: 1 })) +
        fld('Ao abrir a aba, mostrar', sel('charts.startWith', ch.startWith || 'all', [['all', 'Todos os períodos'], ['due', 'Só atrasados (tudo menos Not Yet Due)'], ['over', 'Só mais de 90 dias']], { rr: 1 }), 'O leitor pode trocar nos botões "Aging in view".') +
        fld('Código do cliente', colSel('charts.customer', ch.customer, cols, { rr: 1 })) +
        fld('Nome do cliente', colSel('charts.customerName', ch.customerName, txt, { rr: 1 })) +
        fld('Dono da conta', colSel('charts.owner', ch.owner, txt, { rr: 1 })),
        'Os gráficos somam o valor por aging, por cliente e por dono, e a tendência vem do histórico.')}
      ${sec('Filtros', `<div class="inline">Mostrar linhas que atendem a ${sel('filterMode', v.filterMode, [['all', 'todas as condições'], ['any', 'qualquer condição']])}</div>` +
        v.filters.map((f, i) => condRow(t, v.source, cols, 'filters.' + i, f, del('filters', i, 'Remover filtro'))).join('') +
        addBtn('filters', { col: '', op: 'in', v: [] }, 'Adicionar filtro'), 'Só as linhas que passam por estes filtros entram nos gráficos.')}
      ${sec('Filtros para o leitor', chipsEd('viewerFilters', v.viewerFilters, cols, meta), 'Viram menus acima dos gráficos.')}
    </div>`;
  }
  function edOwners(t, v) {
    v.owners = v.owners || { base: '', col: 'c:owner' };
    const pivots = t.views.filter(x => x.type === 'pivot');
    const cols = A.columnsOf(t, v.source).filter(c => c.type !== 'number');
    return `<div class="ed" data-obj="view">
      <div class="ed-head"><h2>${esc(v.name || 'Sem nome')}</h2>
        <div class="ed-acts"><button class="btn ghost sm" data-act="dup-view">Duplicar</button><button class="btn ghost sm danger" data-act="del-view">Excluir</button></div></div>
      ${sec('Geral',
        fld('Nome da aba', inp('name', v.name, { nav: 1 })) +
        fld('Descrição para o leitor', ta('description', v.description, { ph: 'Uma frase dizendo o que a aba mostra' })) +
        chk('published', v.published, 'Publicada (aparece para os leitores)', { nav: 1 }))}
      ${sec('Cartões',
        fld('Um cartão para cada valor de', colSel('owners.col', v.owners.col, cols, { rr: 1 })) +
        fld('Ao clicar, mostrar a tabela', sel('owners.base', v.owners.base, pivots.map(x => [x.id, x.name]), { rr: 1 }), 'A tabela aparece filtrada pela pessoa do cartão, com os mesmos destaques, filtros e exportação.'),
        'Os cartões mostram o saldo, o acima de 90 dias e a mistura de aging de cada pessoa.')}
    </div>`;
  }
  // ----- aba Ajustes: o que a montagem no Estilo Excel não cobre, em blocos com título -----
  const dcard = (id, title, desc, body, open) => `<section class="dt-card" id="dt-${id}"><header><h3>${esc(title)}</h3>${desc ? `<p>${esc(desc)}</p>` : ''}</header><div class="dt-b">${body}</div></section>`;
  function kpiCards(t, v, cols) {
    const numCols = cols.filter(c => c.type === 'number');
    const cards = v.kpis.map((k, i) => {
      if (!k.filter) k.filter = { col: '', op: 'eq', v: '' };
      return `<div class="kc">
        <div class="kc-h"><span class="kc-n">${i === 0 ? 'Principal (cartão preto)' : 'Indicador ' + (i + 1)}</span><span class="kc-tools">${mv('kpis', i)}${del('kpis', i, 'Remover indicador')}</span></div>
        <div class="kc-g">
          ${fld('Nome', inp('kpis.' + i + '.label', k.label, { ph: 'Total open balance' }))}
          ${fld('Formato', sel('kpis.' + i + '.fmt', k.fmt || 'auto', fmtOpts('number')))}
        </div>
        <div class="kc-calc"><span class="fl">Cálculo</span><div class="crow">${sel('kpis.' + i + '.agg', k.agg, AGG_OPTS, { rr: 1 })}${k.agg === 'count' ? '<span class="lead">das linhas</span>' : '<span class="lead">de</span>' + colSel('kpis.' + i + '.col', k.col, k.agg === 'distinct' ? cols : numCols)}</div></div>
        <details class="kc-more"${k.filter && k.filter.col ? ' open' : ''}><summary>Contar só algumas linhas${k.filter && k.filter.col ? '' : ' (opcional)'}</summary>
          ${condRow(t, v.source, cols, 'kpis.' + i + '.filter', k.filter, '', { lead: 'só quando', empty: 'todas as linhas' })}</details>
        ${v.type === 'pivot' && v.pivot.topN > 0 ? fld('Calcular sobre', sel('kpis.' + i + '.scope', k.scope || 'all', [['shown', `só os ${v.pivot.topN} grupos mostrados na tabela`], ['all', 'todas as linhas da tabela']], { rr: 1 })) : ''}
        ${i === 0 ? fld('Botão de filtro no cartão', colSel('kpis.0.pick', k.pick || '', cols.filter(c => c.type !== 'number'), { empty: 'Sem botão' }), 'O leitor escolhe valores desta coluna (ex.: Aging) e o cartão mostra só a soma deles.') : ''}
      </div>`;
    }).join('');
    return `<div class="kc-list">${cards || '<p class="hint">Nenhum indicador. A tabela aparece sem os cartões do topo.</p>'}</div>` + addBtn('kpis', { label: '', agg: 'sum', col: '', fmt: 'auto' }, 'Adicionar indicador');
  }
  function colValsOf(t, v) {
    const p = v.pivot;
    let vals = String(p.colOrder || '').split(',').map(x => x.trim()).filter(Boolean);
    if (p.colDim) { const rs = A.rowsOf(t, v.source); if (rs.length) E.distinct(rs, p.colDim, 60).forEach(x => { if (x.value && !vals.some(c => c.toLowerCase() === x.value.toLowerCase())) vals.push(x.value); }); }
    return vals;
  }
  function pivotHighlights(t, v) {
    const p = v.pivot; p.cond = p.cond || [];
    if (!p.colDim) return '<p class="hint">Os destaques de célula usam a área Colunas do Estilo Excel (por exemplo, Aging). Coloque um campo lá para pintar valores.</p>' + chk('pivot.heat', p.heat, 'Mapa de calor nas células');
    const vals = colValsOf(t, v);
    const cvOpts = [['*', 'qualquer coluna de valor'], ['__total', 'a coluna de total']].concat(vals.map(c => [c, c]));
    const rows = p.cond.map((c, i) => `<div class="hr">
        <div class="hr-s"><span class="lead">Na coluna</span>${sel('pivot.cond.' + i + '.cv', c.cv, cvOpts)}</div>
        <div class="hr-s"><span class="lead">quando o valor for</span>${sel('pivot.cond.' + i + '.op', c.op, ['gt', 'gte', 'lt', 'lte', 'between', 'eq', 'neq'].map(o => [o, E.OP_LABEL_PT[o]]), { rr: 1 })}${inp('pivot.cond.' + i + '.v', c.v, { t: 'number', ph: c.op === 'between' ? 'de' : 'valor' })}${c.op === 'between' ? inp('pivot.cond.' + i + '.v2', c.v2, { t: 'number', ph: 'até' }) : ''}</div>
        <div class="hr-s"><span class="lead">pintar de</span>${sel('pivot.cond.' + i + '.tone', c.tone, TONES)}<span class="hr-sw tone-${esc(c.tone || 'yellow')}">1.234</span>${del('pivot.cond', i, 'Remover destaque')}</div>
      </div>`).join('');
    return `<div class="hr-list">${rows || '<p class="hint">Nenhum destaque ainda.</p>'}</div>` +
      addBtn('pivot.cond', { cv: vals[0] || '*', op: 'gt', v: '0', tone: 'yellow' }, 'Adicionar destaque') +
      `<div class="dt-opts">${p.cond.length ? chk('condOn', v.condOn !== false, 'Destaques ligados ao abrir (o leitor pode desligar no botão Highlights)') : ''}${chk('pivot.heat', p.heat, 'Mapa de calor nas células')}</div>`;
  }
  function pivotColumns(t, v, cols) {
    const p = v.pivot; p.labels = p.labels || {}; p.attrs = p.attrs || [];
    const flat = p.layout === 'flat';
    let h = '';
    if (p.colDim) {
      const vals = colValsOf(t, v);
      h += fld('Ordem das colunas de ' + ((cols.find(c => c.key === p.colDim) || {}).label || p.colDim), inp('pivot.colOrder', p.colOrder, { ph: vals.join(', ') || 'Not Yet Due, 1-30 days, …', rr: 1 }), 'Separadas por vírgula, da primeira para a última. Valores que não estiverem aqui vão para o fim.');
    }
    h += `<div class="dt-2">${fld('Título da coluna de total', inp('pivot.totalLabel', p.totalLabel, { ph: 'Grand Total' }))}${p.colDim ? fld('Título acima dos rótulos', `<input type="text" data-act="plabel" data-col="${esc(p.colDim)}" value="${esc(p.labels[p.colDim] || '')}" placeholder="opcional">`) : ''}</div>`;
    if (flat && p.attrs.length) {
      h += `<span class="fl">Onde fica cada coluna de "Informação ao lado"</span>` +
        p.attrs.map((a, i) => { const c = cols.find(x => x.key === a.col) || {}; return `<div class="crow"><span class="dt-pill">${esc(a.label || c.label || a.col)}</span>${sel('pivot.attrs.' + i + '.pos', a.pos || 'before', [['before', 'antes dos grupos'], ['middle', 'depois dos grupos'], ['after', 'depois dos totais']])}${c.type === 'number' ? sel('pivot.attrs.' + i + '.fmt', a.fmt || 'auto', fmtOpts('number')) : ''}</div>`; }).join('');
    }
    h += '<p class="hint">Para renomear, mover, mudar largura ou formato de uma coluna, use a prévia ao lado: dois cliques no título renomeiam e o botão direito mostra as opções.</p>';
    return h;
  }
  function edDetail(t, v) {
    if (v.type === 'owners') return edOwners(t, v);
    if (v.type === 'charts' || v.type === 'compare') return edCharts(t, v);
    const cols = A.columnsOf(t, v.source), meta = new Map(cols.map(c => [c.key, c]));
    const srcs = A.sourcesOf(t);
    const isPivot = v.type === 'pivot';
    const blocks = [];
    blocks.push(['leitor', 'Para o leitor', 'O que aparece em volta da tabela.',
      (isPivot ? '' : fld('Nome da tabela', inp('name', v.name, { nav: 1 }))) +
      fld('Descrição', ta('description', v.description, { ph: 'Uma frase dizendo o que a tabela mostra' }), 'Aparece logo abaixo do nome da aba.') +
      (isPivot ? fld('Como chamar as linhas (em inglês)', inp('countLabel', v.countLabel, { ph: 'Lines in the table' }), 'Usado no e-mail de aviso e no histórico, por exemplo "Open tickets".') : '') +
      chk('late', !!v.late, 'Mostrar "Late balance" (saldo em atraso, sem Not Yet Due) e a variação em relação ao report anterior') +
      `<span class="fl">Menus de filtro acima da tabela</span>` + chipsEd('viewerFilters', v.viewerFilters, cols, meta) +
      (isPivot ? '' : chk('published', v.published, 'Publicada (aparece para os leitores)', { nav: 1 }))]);
    blocks.push(['kpis', 'Indicadores no topo', 'Os cartões acima da tabela. O primeiro é o cartão preto em destaque.', kpiCards(t, v, cols)]);
    if (isPivot) {
      blocks.push(['cores', 'Destaques por cor', 'Pinta as células que chamam atenção, como valores acima de 90 dias.', pivotHighlights(t, v)]);
      blocks.push(['colunas', 'Colunas', 'Ordem e títulos.', pivotColumns(t, v, cols)]);
    } else {
      blocks.push(['colunas', 'Colunas', 'Quais colunas aparecem, em que ordem e com que nome.', columnsEd(v, cols, meta)]);
      blocks.push(['ordem', 'Agrupar e ordenar', '',
        fld('Agrupar linhas por', colSel('groupBy', v.groupBy, cols, { empty: 'Sem agrupamento', rr: 1 }), 'Cria blocos com subtotal, que o leitor pode recolher.') +
        `<span class="fl">Ordenar por</span>` +
        v.sort.map((x, i) => `<div class="crow">${colSel('sort.' + i + '.col', x.col, cols)}${sel('sort.' + i + '.dir', x.dir, [['asc', 'Crescente'], ['desc', 'Decrescente']])}${del('sort', i)}</div>`).join('') +
        addBtn('sort', { col: '', dir: 'desc' }, 'Adicionar ordenação')]);
      blocks.push(['cores', 'Destaques por cor', 'Pinta células ou linhas que atendem a uma condição.',
        `<div class="hr-list">${v.cond.map((c, i) => `<div class="hr">${condRow(t, v.source, cols, 'cond.' + i, c, '', { lead: 'Quando' })}<div class="hr-s"><span class="lead">pintar</span>${sel('cond.' + i + '.target', c.target, [['cell', 'só a célula'], ['row', 'a linha inteira']])}<span class="lead">de</span>${sel('cond.' + i + '.tone', c.tone, TONES)}${del('cond', i, 'Remover destaque')}</div></div>`).join('') || '<p class="hint">Nenhum destaque ainda.</p>'}</div>` +
        addBtn('cond', { col: '', op: 'gt', v: '', tone: 'red', target: 'cell' }, 'Adicionar destaque') +
        (v.cond.length ? `<div class="dt-opts">${chk('condOn', v.condOn !== false, 'Destaques ligados ao abrir (o leitor pode desligar no botão Highlights)')}</div>` : '')]);
    }
    const condIx = isPivot ? v.filters.map((f, i) => [f, i]).filter(([f]) => f.op !== 'in' && f.op !== 'nin') : v.filters.map((f, i) => [f, i]);
    blocks.push(['filtros', isPivot ? 'Filtros por condição' : 'Filtros', isPivot ? 'Para regras como "maior que", "entre" ou "contém". Filtros escolhendo valores de uma lista ficam na área Filtros do Estilo Excel.' : 'Só as linhas que passam por estes filtros entram na tabela.',
      (condIx.length > 1 ? `<div class="inline">Mostrar linhas que atendem a ${sel('filterMode', v.filterMode, [['all', 'todas as condições'], ['any', 'qualquer condição']])}</div>` : '') +
      condIx.map(([f, i]) => condRow(t, v.source, cols, 'filters.' + i, f, del('filters', i, 'Remover filtro'))).join('') +
      addBtn('filters', { col: '', op: isPivot ? 'gt' : 'eq', v: '' }, isPivot ? 'Adicionar condição' : 'Adicionar filtro')]);
    if (isPivot) blocks.push(['detalhe', 'Ao clicar num valor', 'Colunas da janela que abre com as linhas por trás de um número. Vazio: a ferramenta escolhe.', chipsEd('pivot.detail', v.pivot.detail, cols, meta)]);
    const adv = fld('Tipo da tabela', seg('type', v.type, [['pivot', 'Tabela dinâmica'], ['list', 'Lista de linhas']])) +
      (srcs.length > 1 ? fld('Aba do arquivo', sel('source', v.source, srcs.map(x => [x, x]), { rr: 1 }), 'O arquivo tem mais de uma aba; cada tabela usa uma.') : '') +
      (isPivot && v.pivot.topN > 0 ? chk('pivot.topOther', v.pivot.topOther, 'Juntar o resto numa linha "Other" quando mostra só os maiores') : '');
    return `<div class="ed dt" data-obj="view">
      ${modeSwitch()}
      <div class="ed-head"><h2>${esc(v.name || 'Sem nome')}</h2>
        <div class="ed-acts"><button class="btn ghost sm" data-act="dup-view">Duplicar</button><button class="btn ghost sm danger" data-act="del-view">Excluir</button></div></div>
      <nav class="dt-nav" aria-label="Ir para">${blocks.map(([id, title]) => `<button data-act="dt-jump" data-id="${id}">${esc(title)}</button>`).join('')}<button data-act="dt-jump" data-id="avancado">Avançado</button></nav>
      ${blocks.map(([id, title, desc, body]) => dcard(id, title, desc, body)).join('')}
      <details class="dt-card dt-adv" id="dt-avancado"><summary><h3>Avançado</h3><p>Tipo da tabela e aba do arquivo. Raramente é preciso mexer.</p></summary><div class="dt-b">${adv}</div></details>
    </div>`;
  }

  // ================= modo tabela dinâmica (estilo Excel) =================
  const ZONES = [['filters', 'Filtros'], ['cols', 'Colunas'], ['rows', 'Linhas'], ['values', 'Valores']];
  const AGG_SHORT = { sum: 'Soma de', count: 'Contagem de', avg: 'Média de', min: 'Mínimo de', max: 'Máximo de', distinct: 'Distintos de' };
  /** Áreas do modo Excel: tabela dinâmica (com "Informação" no formato Tabular) ou lista de linhas. */
  function zonesFor(v) {
    if (v.type === 'list') return [['filters', 'Filtros'], ['lcols', 'Colunas da lista']];
    return ZONES.concat(v.pivot.layout === 'flat' ? [['attrs', 'Informação ao lado']] : []);
  }
  function zoneItems(v, z) {
    const p = v.pivot;
    if (z === 'attrs') return (p.attrs || []).map((a, i) => ({ key: a.col, i, a }));
    if (z === 'lcols') return (v.columns || []).map((c, i) => ({ key: c.col, i, c }));
    if (z === 'rows') return p.rows.map((k, i) => ({ key: k, i }));
    if (z === 'cols') return p.colDim ? [{ key: p.colDim, i: 0 }] : [];
    if (z === 'values') return p.measures.map((m, i) => ({ key: m.col || '', i, m }));
    return v.filters.map((f, i) => ({ key: f.col, i, f }));
  }
  function usedKeys(v) {
    const set = new Set();
    zonesFor(v).forEach(([z]) => zoneItems(v, z).forEach(x => { if (x.key) set.add(x.key); }));
    if (v.type !== 'list') (v.pivot.attrs || []).forEach(a => set.add(a.col));
    return set;
  }
  function chipLabel(v, z, x, meta) {
    const L = k => (meta.get(k) || {}).label || k;
    if (z === 'values') return x.m.label ? x.m.label : x.m.agg === 'count' && !x.m.col ? 'Contagem de linhas' : `${AGG_SHORT[x.m.agg] || ''} ${L(x.key)}`;
    if (z === 'filters') {
      const f = x.f;
      if (!f.col) return 'Filtro sem coluna';
      if (f.op === 'in') return `${L(f.col)}: ${Array.isArray(f.v) && f.v.length ? (f.v.length === 1 ? (f.v[0] || '(vazio)') : f.v.length + ' itens') : 'Todos'}`;
      if (f.op === 'nin') return `${L(f.col)}: ${Array.isArray(f.v) && f.v.length ? (f.v.length === 1 ? 'sem ' + (f.v[0] || '(vazio)') : 'sem ' + f.v.length + ' itens') : 'Todos'}`;
      return `${L(f.col)} ${E.OP_LABEL_PT[f.op] || ''} ${E.isBlank(f.v) ? '' : f.v}${f.op === 'between' ? ' e ' + (f.v2 || '') : ''}`;
    }
    if (z === 'attrs') return x.a.label || L(x.key);
    if (z === 'lcols') return x.c.label || L(x.key);
    if (z === 'rows') return (v.pivot.labels || {})[x.key] || L(x.key);
    return L(x.key);
  }
  function edExcel(t, v) {
    if (v.type === 'owners') return edOwners(t, v);
    if (v.type === 'charts' || v.type === 'compare') return edCharts(t, v);
    const cols = A.columnsOf(t, v.source), meta = new Map(cols.map(c => [c.key, c]));
    const used = usedKeys(v);
    const badge = c => c.type === 'number' ? '123' : c.type === 'date' ? 'data' : 'abc';
    const isList = v.type === 'list';
    const fields = cols.map(c => `<li class="xf${used.has(c.key) ? ' on' : ''}" draggable="true" data-drag="field" data-key="${esc(c.key)}" title="${esc(c.label)}: arraste para uma área, ou marque para incluir">
        <label><input type="checkbox" data-act="xf-toggle" data-key="${esc(c.key)}"${used.has(c.key) ? ' checked' : ''}><span>${esc(c.label)}</span></label><em>${badge(c)}</em></li>`).join('');
    const zone = ([z, label]) => {
      const items = zoneItems(v, z);
      return `<div class="xz" data-zone="${z}">
        <div class="xz-h">${esc(label)}</div>
        <div class="xz-list" data-zone="${z}">
          ${items.map(x => `<div class="xc" draggable="true" data-drag="chip" data-zone="${z}" data-i="${x.i}" data-key="${esc(x.key)}" title="Do arquivo: ${esc((meta.get(x.key) || {}).label || x.key)}">
              <span class="xc-l"${z === 'filters' ? ' data-act="xc-filter"' : ''} data-zone="${z}" data-i="${x.i}">${esc(chipLabel(v, z, x, meta))}</span>
              <button class="xc-m" data-act="xc-menu" data-zone="${z}" data-i="${x.i}" aria-label="Opções de ${esc(chipLabel(v, z, x, meta))}">▾</button></div>`).join('') || `<p class="xz-empty">Arraste campos aqui</p>`}
        </div></div>`;
    };
    const p = v.pivot;
    return `<div class="ed xl" data-obj="view">
      ${modeSwitch()}
      <div class="ed-head"><h2>${esc(v.name || 'Sem nome')}</h2>
        <div class="ed-acts"><button class="btn ghost sm" data-act="dup-view">Duplicar</button><button class="btn ghost sm danger" data-act="del-view">Excluir</button></div></div>
      <section class="es">
        <h3>${isList ? 'Campos do arquivo' : 'Campos da tabela dinâmica'}</h3>
        <p class="hint">${isList ? 'Os nomes como vêm no arquivo. Marque um campo para virar coluna da lista, ou arraste para Filtros.' : 'Os nomes como vêm no arquivo. Marque um campo para incluir, ou arraste para a área que quiser: números vão para Valores (soma), textos para Linhas.'} Para dar outro nome a uma coluna, dê dois cliques no título dela na prévia.</p>
        <input type="search" class="xf-q" data-act="xf-search" placeholder="Procurar campo" aria-label="Procurar campo">
        <ul class="xf-list">${fields}</ul>
      </section>
      <section class="es">
        <h3>Arraste os campos entre as áreas abaixo</h3>
        <div class="xz-grid${isList ? ' two' : ''}">${zonesFor(v).map(zone).join('')}</div>
        ${!isList && p.layout === 'flat' ? '<p class="hint">Informação ao lado: mostra um valor de cada grupo sem dividi-lo, como o OTC owner ao lado de cada cliente.</p>' : ''}
      </section>
      ${isList ? sec('Ajustes rápidos',
        fld('Nome da tabela', inp('name', v.name, { nav: 1 })) +
        fld('Agrupar linhas por', colSel('groupBy', v.groupBy, cols, { empty: 'Sem agrupamento', rr: 1 })) +
        `<div class="crow"><span class="lead">Ordenar por</span>${colSel('sort.0.col', (v.sort[0] || {}).col || '', cols, { empty: 'ordem do arquivo', rr: 1 })}${sel('sort.0.dir', (v.sort[0] || {}).dir || 'desc', [['asc', 'crescente'], ['desc', 'decrescente']], { rr: 1 })}</div>` +
        fld('Tipo da tabela', seg('type', v.type, [['list', 'Lista de linhas'], ['pivot', 'Tabela dinâmica']])) +
        chk('published', v.published, 'Publicada (aparece para os leitores)', { nav: 1 })) : sec('Ajustes rápidos',
        fld('Nome da tabela', inp('name', v.name, { nav: 1 })) +
        fld('Formato', seg('pivot.layout', p.layout || 'nested', [['flat', 'Tabular (uma linha por grupo)'], ['nested', 'Compacto (com subtotais)']])) +
        `<div class="crow"><span class="lead">Ordenar por</span>${sel('pivot.sortBy', p.sortBy, [['label', 'rótulo das linhas']].concat(p.measures.map((m, i) => ['m' + i, chipLabel(v, 'values', { key: m.col, m }, meta)])))}${sel('pivot.sortDir', p.sortDir, [['asc', 'crescente'], ['desc', 'decrescente']])}</div>` +
        `<div class="crow"><span class="lead">Mostrar só os</span>${inp('pivot.topN', p.topN || '', { t: 'number', type: 'num', ph: 'todos', rr: 1 })}<span class="lead">maiores</span></div>` +
        fld('Linha de total', sel('pivot.totalRow', p.totalRow || 'all', [['all', 'em todas as colunas'], ['grand', 'só no total geral'], ['none', 'sem linha de total']])) +
        fld('Tipo da tabela', seg('type', v.type, [['pivot', 'Tabela dinâmica'], ['list', 'Lista de linhas']])) +
        chk('published', v.published, 'Publicada (aparece para os leitores)', { nav: 1 }))}
    </div>`;
  }

  // ----- mover campos entre as áreas -----
  function takeFrom(v, z, i) {
    const p = v.pivot;
    if (z === 'attrs') { const a = p.attrs.splice(i, 1)[0]; return { key: a.col }; }
    if (z === 'lcols') { const c = v.columns.splice(i, 1)[0]; return { key: c.col, c }; }
    if (z === 'rows') return { key: p.rows.splice(i, 1)[0] };
    if (z === 'cols') { const k = p.colDim; p.colDim = ''; return { key: k }; }
    if (z === 'values') { const m = p.measures.splice(i, 1)[0]; return { key: m.col, m }; }
    const f = v.filters.splice(i, 1)[0]; return { key: f.col, f };
  }
  function putInto(t, v, z, item, at) {
    const p = v.pivot, cols = A.columnsOf(t, v.source), c = cols.find(x => x.key === item.key) || { type: 'text' };
    const pos = (arr) => (at === undefined || at < 0 || at > arr.length) ? arr.length : at;
    if (z === 'attrs') { if (!item.key) return; p.attrs = (p.attrs || []).filter(a => a.col !== item.key); p.attrs.splice(pos(p.attrs), 0, { col: item.key, label: '', pos: 'after' }); return; }
    if (z === 'lcols') { if (!item.key) return; const old = v.columns.findIndex(c => c.col === item.key); const c0 = item.c || (old >= 0 ? v.columns[old] : { col: item.key }); if (old >= 0) v.columns.splice(old, 1); v.columns.splice(pos(v.columns), 0, c0); return; }
    if (z === 'rows') { if (!item.key) return; const old = p.rows.indexOf(item.key); if (old >= 0) p.rows.splice(old, 1); p.rows.splice(pos(p.rows), 0, item.key); }
    else if (z === 'cols') {
      if (!item.key) return;
      if (p.colDim && p.colDim !== item.key) A.toast('A área Colunas aceita um campo por vez; ' + ((cols.find(x => x.key === p.colDim) || {}).label || p.colDim) + ' saiu.');
      p.colDim = item.key; p.rows = p.rows.filter(k => k !== item.key);
    }
    else if (z === 'values') p.measures.splice(pos(p.measures), 0, item.m || { agg: c.type === 'number' ? 'sum' : 'count', col: item.key, label: '', fmt: 'auto' });
    else v.filters.splice(pos(v.filters), 0, item.f || (c.type === 'number' ? { col: item.key, op: 'gt', v: '' } : { col: item.key, op: 'in', v: [] }));
  }
  function afterChange(t) { rerenderEditor(t); rerenderNav(t); refreshPreview(t); A.dirty(); }

  let drag = null;
  document.addEventListener('dragstart', e => {
    const el = e.target.closest && e.target.closest('[data-drag]');
    if (!el || !el.closest('.xl')) return;
    drag = el.dataset.drag === 'field' ? { src: 'field', key: el.dataset.key } : { src: 'chip', zone: el.dataset.zone, i: +el.dataset.i, key: el.dataset.key };
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', el.dataset.key); } catch (x) { /* ignore */ }
    el.classList.add('dragging');
  });
  document.addEventListener('dragend', e => { drag = null; $$('.dragging,.xz.over').forEach(x => x.classList.remove('dragging', 'over')); $$('.xc.ins').forEach(x => x.classList.remove('ins')); });
  function dropIndex(list, y) {
    const chips = [...list.querySelectorAll('.xc')];
    for (let k = 0; k < chips.length; k++) { const r = chips[k].getBoundingClientRect(); if (y < r.top + r.height / 2) return k; }
    return chips.length;
  }
  document.addEventListener('dragover', e => {
    if (!drag) return;
    const z = e.target.closest && e.target.closest('.xz');
    const listArea = e.target.closest && e.target.closest('.xf-list');
    if (!z && !listArea) return;
    e.preventDefault(); e.stopPropagation();
    $$('.xz.over').forEach(x => x.classList.remove('over'));
    if (z) z.classList.add('over');
  });
  document.addEventListener('drop', e => {
    if (!drag) return;
    const z = e.target.closest && e.target.closest('.xz');
    const backToList = e.target.closest && e.target.closest('.xf-list');
    if (!z && !backToList) return;
    e.preventDefault(); e.stopPropagation();
    const t = A.T(), v = curView(t), d = drag; drag = null;
    if (!v) return;
    if (backToList) { if (d.src === 'chip') { takeFrom(v, d.zone, d.i); afterChange(t); } return; }
    const to = z.dataset.zone;
    let at = dropIndex(z.querySelector('.xz-list'), e.clientY);
    let item;
    if (d.src === 'chip') {
      if (d.zone === to && d.i < at) at--;
      item = takeFrom(v, d.zone, d.i);
      if (d.zone !== to && to !== 'values' && item.f) item = { key: item.key };
      if (d.zone !== to && item.m && to !== 'values') item = { key: item.key };
    } else item = { key: d.key };
    putInto(t, v, to, item, at);
    afterChange(t);
  });

  // ----- menus e filtros dos campos -----
  function popAt(anchor, html) {
    const old = $('#xl-pop'); if (old) old.remove();
    const pop = document.createElement('div');
    pop.id = 'xl-pop'; pop.className = 'hf-pop xl-pop'; pop.innerHTML = html;
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8) + 'px';
    pop.style.top = (r.bottom + h + 8 > window.innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
    return pop;
  }
  function closePop() { const p = $('#xl-pop'); if (p) p.remove(); }
  document.addEventListener('click', e => { if ($('#xl-pop') && !e.target.closest('#xl-pop') && !e.target.closest('[data-act=xc-menu],[data-act=xc-filter]')) closePop(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });

  function chipMenu(t, v, z, i, anchor) {
    const moves = zonesFor(v).filter(([zz]) => zz !== z).map(([zz, l]) => `<button data-x="move" data-to="${zz}">Mover para ${l}</button>`).join('');
    const colsM = new Map(A.columnsOf(t, v.source).map(c => [c.key, c]));
    let extra = '';
    if (z === 'values') {
      const m = v.pivot.measures[i];
      extra = `<div class="xp-h">Resumir valores por</div>` + Object.entries(AGG_SHORT).map(([a, l]) => `<button data-x="agg" data-agg="${a}" class="${m.agg === a ? 'on' : ''}">${l.replace(' de', '')}</button>`).join('') +
        `<div class="xp-h">Mostrar valores como</div><select data-x="show">${[['', 'Valor normal'], ['pctGrand', '% do total geral'], ['pctRow', '% do total da linha'], ['pctCol', '% do total da coluna']].map(([k, l]) => `<option value="${k}"${(m.show || '') === k ? ' selected' : ''}>${l}</option>`).join('')}</select>` +
        `<div class="xp-h">Formato do número</div><select data-x="fmt">${fmtOpts('number').map(([k, l]) => `<option value="${k}"${(m.fmt || 'auto') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
         <div class="xp-h">Nome na tabela</div><input type="text" data-x="label" value="${esc(m.label || '')}" placeholder="${esc(chipLabel(v, 'values', { key: m.col, m }, new Map(A.columnsOf(t, v.source).map(c => [c.key, c]))))}">`;
    }
    if (z === 'rows') {
      const k = v.pivot.rows[i];
      extra = `<div class="xp-h">Cabeçalho na tabela</div><input type="text" data-x="plabel" value="${esc((v.pivot.labels || {})[k] || '')}" placeholder="${esc((colsM.get(k) || {}).label || k)}">`;
    }
    if (z === 'attrs') {
      const a = v.pivot.attrs[i], ty = (colsM.get(a.col) || {}).type;
      extra = `<div class="xp-h">Cabeçalho na tabela</div><input type="text" data-x="alabel" value="${esc(a.label || '')}" placeholder="${esc((colsM.get(a.col) || {}).label || a.col)}">
        <div class="xp-h">Onde fica</div><select data-x="apos">${[['before', 'antes dos grupos'], ['middle', 'depois dos grupos'], ['after', 'depois dos totais']].map(([k, l]) => `<option value="${k}"${(a.pos || 'before') === k ? ' selected' : ''}>${l}</option>`).join('')}</select>` +
        (ty === 'number' || ty === 'date' ? `<div class="xp-h">Formato</div><select data-x="afmt">${fmtOpts(ty).map(([k, l]) => `<option value="${k}"${(a.fmt || 'auto') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>` : '');
    }
    if (z === 'lcols') {
      const c = v.columns[i], ty = (colsM.get(c.col) || {}).type || 'text';
      extra = `<div class="xp-h">Cabeçalho na tabela</div><input type="text" data-x="clabel" value="${esc(c.label || '')}" placeholder="${esc((colsM.get(c.col) || {}).label || c.col)}">
        <div class="xp-h">Formato</div><select data-x="cfmt">${fmtOpts(ty).map(([k, l]) => `<option value="${k}"${(c.fmt || 'auto') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>` +
        (ty === 'number' ? `<label class="xp-chk"><input type="checkbox" data-x="ctotal"${c.total ? ' checked' : ''}> Somar na linha de total</label>` : '');
    }
    const n = zoneItems(v, z).length;
    const pop = popAt(anchor, `<div class="xp">
      ${extra}
      ${z !== 'cols' && n > 1 ? `<div class="xp-h">Posição</div><button data-x="up"${i === 0 ? ' disabled' : ''}>Mover para cima</button><button data-x="down"${i === n - 1 ? ' disabled' : ''}>Mover para baixo</button>` : ''}
      <div class="xp-h">Área</div>${moves}
      <button data-x="remove" class="danger">Remover campo</button></div>`);
    pop.addEventListener('click', e => {
      const b = e.target.closest('button[data-x]'); if (!b || b.disabled) return;
      const x = b.dataset.x;
      if (x === 'agg') { v.pivot.measures[i].agg = b.dataset.agg; if (b.dataset.agg === 'count' && !v.pivot.measures[i].col) v.pivot.measures[i].col = ''; }
      else if (x === 'up' || x === 'down') {
        const arr = z === 'rows' ? v.pivot.rows : z === 'values' ? v.pivot.measures : z === 'attrs' ? v.pivot.attrs : z === 'lcols' ? v.columns : v.filters, j = i + (x === 'up' ? -1 : 1);
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      else if (x === 'move') { let item = takeFrom(v, z, i); if (b.dataset.to !== 'values' && item.m) item = { key: item.key }; if (b.dataset.to !== 'filters' && item.f) item = { key: item.key }; putInto(t, v, b.dataset.to, item); }
      else if (x === 'remove') takeFrom(v, z, i);
      closePop(); afterChange(t);
    });
    pop.addEventListener('change', e => {
      const el = e.target;
      if (el.dataset.x === 'fmt') { v.pivot.measures[i].fmt = el.value; refreshPreview(t); A.dirty(); }
      if (el.dataset.x === 'show') { if (el.value) v.pivot.measures[i].show = el.value; else delete v.pivot.measures[i].show; refreshPreview(t); rerenderEditor(t); A.dirty(); }
      if (el.dataset.x === 'apos') { v.pivot.attrs[i].pos = el.value; refreshPreview(t); A.dirty(); }
      if (el.dataset.x === 'afmt') { v.pivot.attrs[i].fmt = el.value; refreshPreview(t); A.dirty(); }
      if (el.dataset.x === 'cfmt') { v.columns[i].fmt = el.value; refreshPreview(t); A.dirty(); }
      if (el.dataset.x === 'ctotal') { v.columns[i].total = el.checked; refreshPreview(t); A.dirty(); }
    });
    pop.addEventListener('input', e => {
      const el = e.target;
      if (el.dataset.x === 'label') { v.pivot.measures[i].label = el.value; refreshPreview(t); A.dirty(); }
      if (el.dataset.x === 'alabel') { v.pivot.attrs[i].label = el.value; refreshPreview(t); A.dirty(); }
      if (el.dataset.x === 'clabel') { v.columns[i].label = el.value; refreshPreview(t); A.dirty(); }
      if (el.dataset.x === 'plabel') { const k = v.pivot.rows[i]; v.pivot.labels = v.pivot.labels || {}; if (el.value.trim()) v.pivot.labels[k] = el.value; else delete v.pivot.labels[k]; refreshPreview(t); A.dirty(); }
    });
  }

  function filterPop(t, v, i, anchor) {
    const f = v.filters[i];
    if (f.op !== 'in' && f.op !== 'nin') {
      // filtro por condição (maior que, entre, contém…), direto aqui
      const ty = (A.columnsOf(t, v.source).find(c => c.key === f.col) || {}).type || 'text';
      const ops = ty === 'number' ? ['gt', 'gte', 'lt', 'lte', 'between', 'eq', 'neq', 'empty', 'nempty'] : ty === 'date' ? ['gte', 'lte', 'between', 'eq', 'empty', 'nempty'] : ['contains', 'ncontains', 'starts', 'eq', 'neq', 'empty', 'nempty'];
      const it = ty === 'number' ? 'number' : ty === 'date' ? 'date' : 'text';
      const pop = popAt(anchor, `<div class="xp xp-cond">
        <div class="xp-h">Mostrar linhas em que ${esc((A.columnsOf(t, v.source).find(c => c.key === f.col) || {}).label || f.col)}</div>
        <select data-x="op">${ops.map(o => `<option value="${o}"${f.op === o ? ' selected' : ''}>${esc(E.OP_LABEL_PT[o] || o)}</option>`).join('')}</select>
        <input type="${it}" data-x="v" value="${esc(f.v == null ? '' : f.v)}" placeholder="valor">
        <input type="${it}" data-x="v2" value="${esc(f.v2 == null ? '' : f.v2)}" placeholder="até"${f.op === 'between' ? '' : ' hidden'}>
        <div class="hf-actions"><button class="btn ghost sm" data-x="clear">Remover filtro</button><button class="btn primary sm" data-x="ok">OK</button></div></div>`);
      const opSel = pop.querySelector('[data-x=op]'), v1 = pop.querySelector('[data-x=v]'), v2 = pop.querySelector('[data-x=v2]');
      const sync = () => { v2.hidden = opSel.value !== 'between'; v1.hidden = ['empty', 'nempty'].includes(opSel.value); };
      opSel.onchange = sync; sync();
      setTimeout(() => v1.focus(), 0);
      const ok = () => { f.op = opSel.value; f.v = v1.value; if (f.op === 'between') f.v2 = v2.value; else delete f.v2; closePop(); afterChange(t); };
      pop.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
      pop.addEventListener('click', e => {
        const b = e.target.closest('button[data-x]'); if (!b) return;
        if (b.dataset.x === 'clear') { v.filters.splice(i, 1); closePop(); afterChange(t); } else ok();
      });
      return;
    }
    const rows = A.rowsOf(t, v.source);
    const vals = rows.length ? E.distinct(rows, f.col, 2000) : [];
    const isNin = f.op === 'nin';
    // "nin" (ocultar valores): marcado = aparece; desmarcado = oculto
    const sel = isNin ? (Array.isArray(f.v) && f.v.length ? new Set(vals.map(x => x.value).filter(x => !f.v.includes(x))) : null) : (Array.isArray(f.v) && f.v.length ? new Set(f.v) : null);
    const pop = popAt(anchor, `
      ${vals.length ? `<input type="search" class="hf-q" placeholder="Procurar" aria-label="Procurar valores">
        <label class="hf-all"><input type="checkbox" class="hf-allbox"${!sel ? ' checked' : ''}><span>(Selecionar tudo)</span></label>
        <div class="hf-list">${vals.map(x => `<label><input type="checkbox" value="${esc(x.value)}"${!sel || sel.has(x.value) ? ' checked' : ''}><span>${esc(x.value || E.EMPTY_LABEL)}</span><em>${A.nInt(x.count)}</em></label>`).join('')}</div>`
      : `<p class="hint">Envie um arquivo para escolher da lista. Por enquanto, digite os valores separados por ;</p><input type="text" class="xf-typed" value="${esc((f.v || []).join('; '))}">`}
      <div class="hf-actions"><button class="btn ghost sm" data-x="all">Limpar filtro</button><button class="btn primary sm" data-x="ok">OK</button></div>`);
    const boxes = () => [...pop.querySelectorAll('.hf-list input[type=checkbox]')];
    const allBox = pop.querySelector('.hf-allbox');
    if (allBox) {
      allBox.onchange = () => boxes().forEach(b => { if (!b.closest('label').hidden) b.checked = allBox.checked; });
      pop.querySelector('.hf-list').onchange = () => { allBox.checked = boxes().every(b => b.checked); };
      pop.querySelector('.hf-q').oninput = e => { const q = e.target.value.toLowerCase(); boxes().forEach(b => { b.closest('label').hidden = !b.closest('label').textContent.toLowerCase().includes(q); }); };
    }
    pop.addEventListener('click', e => {
      const b = e.target.closest('button[data-x]'); if (!b) return;
      if (b.dataset.x === 'all') f.v = [];
      else if (allBox && isNin) { const off = boxes().filter(x => !x.checked).map(x => x.value); f.v = off; }
      else if (allBox) { const all = boxes(), on = all.filter(x => x.checked).map(x => x.value); f.v = on.length === all.length ? [] : on; }
      else f.v = pop.querySelector('.xf-typed').value.split(';').map(x => x.trim()).filter(Boolean);
      closePop(); afterChange(t);
    });
  }

  function columnsEd(v, cols, meta) {
    const list = v.columns.map((c, i) => {
      const m = meta.get(c.col), type = m ? m.type : 'text';
      const numeric = type === 'number';
      return `<div class="colrow${m ? '' : ' missing'}">
        ${mv('columns', i)}
        <div class="cr-main"><span class="cr-name">${esc(m ? m.label : c.col)}${m ? '' : ' (não existe no arquivo)'}</span>
          <div class="cr-opts">${inp('columns.' + i + '.label', c.label || '', { ph: 'Rótulo (opcional)' })}${sel('columns.' + i + '.fmt', c.fmt || 'auto', fmtOpts(type))}${numeric ? chk('columns.' + i + '.total', c.total, 'Somar') : ''}</div></div>
        ${del('columns', i, 'Remover coluna')}</div>`;
    }).join('');
    const avail = cols.filter(c => !v.columns.some(x => x.col === c.key));
    return list + `<div class="addrow">${addSel('columns', avail, 'Adicionar coluna…', 'col')}<button class="btn ghost sm" data-act="add-all-cols">Todas</button>${v.columns.length ? '<button class="btn ghost sm" data-act="clear" data-path="columns">Limpar</button>' : ''}</div>`;
  }

  function pivotEd(v, cols, t) {
    const p = v.pivot;
    p.labels = p.labels || {}; p.attrs = p.attrs || []; p.cond = p.cond || [];
    const flat = p.layout === 'flat';
    const lbl = c => `<input type="text" data-act="plabel" data-col="${esc(c)}" value="${esc(p.labels[c] || '')}" placeholder="Cabeçalho (opcional)" aria-label="Cabeçalho de ${esc(c)}">`;
    // valores conhecidos da coluna que vira colunas (para destaques)
    let colVals = String(p.colOrder || '').split(',').map(x => x.trim()).filter(Boolean);
    if (p.colDim) { const rs = A.rowsOf(t, v.source); if (rs.length) E.distinct(rs, p.colDim, 60).forEach(x => { if (x.value && !colVals.some(c => c.toLowerCase() === x.value.toLowerCase())) colVals.push(x.value); }); }
    let h = '';
    if (flat) {
      h += `<span class="fl">Colunas de informação</span><p class="hint">Mostram um valor de cada grupo sem dividi-lo, por exemplo o OTC owner de cada cliente (o valor mais frequente). Colunas manuais continuam editáveis aqui.</p>` +
        p.attrs.map((a, i) => `<div class="crow">${colSel('pivot.attrs.' + i + '.col', a.col, cols, { rr: 1 })}${inp('pivot.attrs.' + i + '.label', a.label, { ph: 'Cabeçalho (opcional)' })}${sel('pivot.attrs.' + i + '.pos', a.pos || 'before', [['before', 'antes dos grupos'], ['middle', 'depois dos grupos'], ['after', 'depois dos totais']])}${(cols.find(c => c.key === a.col) || {}).type === 'number' ? sel('pivot.attrs.' + i + '.fmt', a.fmt || 'auto', fmtOpts('number')) : ''}${mv('pivot.attrs', i)}${del('pivot.attrs', i)}</div>`).join('') +
        addBtn('pivot.attrs', { col: '', label: '', pos: 'before' }, 'Adicionar coluna de informação');
    } else {
      h += `<p class="hint">Colunas de informação (como o OTC owner ao lado de cada cliente) existem no formato Tabular. Troque o formato no Estilo Excel para usá-las.</p>`;
    }
    if (p.colDim) {
      h += fld('Ordem das colunas', inp('pivot.colOrder', p.colOrder, { ph: colVals.join(', ') || 'Not Yet Due, 1-30 days, …', rr: 1 }), 'Separadas por vírgula. Valores não listados vão para o fim, em ordem alfabética.') +
        fld('Cabeçalho da coluna de rótulos', lbl(p.colDim));
    }
    h += fld('Cabeçalho da coluna de total', inp('pivot.totalLabel', p.totalLabel, { ph: 'Total' })) +
      (p.topN > 0 ? chk('pivot.topOther', p.topOther, 'Juntar o resto numa linha "Other" (quando mostra só os maiores)') : '');
    if (p.colDim) {
      const cvOpts = [['*', 'qualquer coluna de valor'], ['__total', 'a coluna de total']].concat(colVals.map(c => [c, c]));
      h += `<span class="fl">Destaques</span><p class="hint">Pinta as células de uma coluna quando o valor atende a uma condição.</p>` +
        p.cond.map((c, i) => `<div class="crow">${sel('pivot.cond.' + i + '.cv', c.cv, cvOpts)}${sel('pivot.cond.' + i + '.op', c.op, ['gt', 'gte', 'lt', 'lte', 'between', 'eq', 'neq'].map(o => [o, E.OP_LABEL_PT[o]]), { rr: 1 })}${inp('pivot.cond.' + i + '.v', c.v, { t: 'number', ph: c.op === 'between' ? 'de' : 'valor' })}${c.op === 'between' ? inp('pivot.cond.' + i + '.v2', c.v2, { t: 'number', ph: 'até' }) : ''}${sel('pivot.cond.' + i + '.tone', c.tone, TONES)}${del('pivot.cond', i)}</div>`).join('') +
        addBtn('pivot.cond', { cv: colVals[0] || '*', op: 'gt', v: '0', tone: 'yellow' }, 'Adicionar destaque') +
        (p.cond.length ? chk('condOn', v.condOn !== false, 'Destaques ligados (o leitor pode desligar no botão Highlights)') : '') +
        chk('pivot.heat', p.heat, 'Mapa de calor nas células');
    }
    return h;
  }

  function kpiEd(t, v, cols) {
    const numCols = cols.filter(c => c.type === 'number');
    return v.kpis.map((k, i) => {
      if (!k.filter) k.filter = { col: '', op: 'eq', v: '' };
      return `<div class="kpirow">
        <div class="crow">${inp('kpis.' + i + '.label', k.label, { ph: 'Nome do indicador' })}${sel('kpis.' + i + '.agg', k.agg, AGG_OPTS, { rr: 1 })}${k.agg === 'count' ? '' : colSel('kpis.' + i + '.col', k.col, k.agg === 'distinct' ? cols : numCols)}${sel('kpis.' + i + '.fmt', k.fmt || 'auto', fmtOpts('number'))}${mv('kpis', i)}${del('kpis', i)}</div>
        ${condRow(t, v.source, cols, 'kpis.' + i + '.filter', k.filter, '', { lead: 'só quando', empty: 'sempre (sem condição)' })}
        ${i === 0 ? fld('Filtro para o leitor (botão no canto do indicador)', colSel('kpis.0.pick', k.pick || '', cols.filter(c => c.type !== 'number'), { empty: 'Sem filtro' }), 'O leitor escolhe um ou mais valores desta coluna (ex.: Aging) e o indicador mostra só a soma deles.') : ''}
      </div>`;
    }).join('') + addBtn('kpis', { label: '', agg: 'sum', col: '', fmt: 'auto' }, 'Adicionar indicador');
  }

  function chipsEd(path, arr, cols, meta) {
    return `<div class="chips">${arr.map((c, i) => `<span class="chip">${esc(meta.has(c) ? meta.get(c).label : c + ' (não existe)')}<button data-act="del" data-path="${path}" data-i="${i}" aria-label="Remover">×</button></span>`).join('')}</div>` +
      `<div class="addrow">${addSel(path, cols.filter(c => !arr.includes(c.key)), 'Adicionar coluna…')}</div>`;
  }

  // ================= colunas calculadas =================
  const CALC_TYPES = [['lookup', 'Buscar numa lista'], ['days', 'Dias desde uma data'], ['bucket', 'Faixas de valores'], ['map', 'De-para'], ['formula', 'Fórmula']];
  function edCalc(t, c) {
    const idx = t.calcColumns.indexOf(c);
    const earlier = new Set(t.calcColumns.slice(0, idx).map(x => 'c:' + x.id));
    const cols = A.columnsOf(t, c.source).filter(x => x.kind === 'raw' || earlier.has(x.key));
    let p = '';
    if (c.type === 'days') {
      p = fld('Coluna de data', colSel('col', c.col, cols.filter(x => x.type === 'date'), { rr: 1 })) +
        fld('Contar até', sel('ref', c.ref || 'upload', [['upload', 'a data em que o arquivo foi enviado'], ['today', 'hoje (o dia em que alguém abre)']], { rr: 1 }),
          'Resultado positivo = a data já passou. Ex.: dias de atraso a partir do vencimento.');
    } else if (c.type === 'bucket') {
      const labels = E.bucketLabels(c);
      p = fld('Coluna numérica', colSel('col', c.col, cols.filter(x => x.type === 'number'), { rr: 1 })) +
        fld('Limites das faixas', inp('edges', c.edges, { ph: '0, 30, 60, 90', rr: 1 }), 'Cada número fecha uma faixa (inclusive).') +
        fld('Nomes das faixas (opcional)', inp('labels', c.labels, { ph: labels.join(', '), rr: 1 }), 'Separados por vírgula, na ordem. Deixe vazio para usar os nomes automáticos.') +
        `<div class="chips ro">${labels.map(l => `<span class="chip">${esc(l)}</span>`).join('')}</div>`;
    } else if (c.type === 'lookup') {
      const lists = S.cfg.lists || {};
      const L = lists[c.list];
      const lc = L ? L.columns.map(x => [x, x]) : [];
      p = fld('Valor a buscar', colSel('col', c.col, cols, { rr: 1 }), 'Funciona como o PROCX (XLOOKUP). Espaços, maiúsculas e zeros à esquerda são ignorados no cruzamento.') +
        fld('Buscar na lista', sel('list', c.list, Object.keys(lists).map(id => [id, lists[id].name || id]), { rr: 1 })) +
        (L ? fld('Coluna da lista para cruzar', sel('listKey', c.listKey, lc, { rr: 1 })) + fld('Trazer a coluna', sel('ret', c.ret, lc, { rr: 1 })) : '') +
        fld('Quando não encontrar', inp('fallbackText', c.fallbackText, { ph: 'deixar em branco' }));
      const rows = A.rowsOf(t, c.source);
      if (rows.length && c.col) {
        const keys = new Set(rows.map(r => E.normKey(r[c.col])).filter(Boolean));
        const miss = new Set(rows.filter(r => E.isBlank(r['c:' + c.id]) && E.normKey(r[c.col])).map(r => E.normKey(r[c.col])));
        p += `<p class="hint">${A.nInt(keys.size - miss.size)} de ${A.nInt(keys.size)} valores encontrados na lista.${miss.size ? ` <button class="link" data-act="ed" data-kind="list" data-id="${esc(c.list)}">Ver os ${A.nInt(miss.size)} que faltam</button>` : ''}</p>`;
      }
    } else if (c.type === 'map') {
      p = fld('Coluna de origem', colSel('col', c.col, cols, { rr: 1 })) +
        fld('Regras (uma por linha)', ta('mapping', c.mapping, { rows: 6, ph: 'GNK => Holanda\nGS5 => Reino Unido' }), 'Formato: valor original => novo valor. Não diferencia maiúsculas.') +
        fld('Quando não houver regra', sel('fallback', c.fallback || 'keep', [['keep', 'manter o valor original'], ['text', 'usar um texto fixo']], { rr: 1 })) +
        (c.fallback === 'text' ? fld('Texto fixo', inp('fallbackText', c.fallbackText, { ph: 'Outros' })) : '');
    } else {
      p = fld('Fórmula', ta('expr', c.expr, { rows: 4, ph: "[Days Late] > 90 ? 'Crítico' : 'Normal'" }),
        'Use [Nome da coluna]. Funções: num(x) converte em número, days(data) conta dias até o envio. Operadores de JavaScript: + - * / > < ? :') +
        fld('O resultado é', sel('resultType', c.resultType || 'number', [['number', 'número'], ['text', 'texto'], ['date', 'data']], { rr: 1 }));
    }
    const rows = A.rowsOf(t, c.source);
    const dist = rows.length ? E.distinct(rows, 'c:' + c.id, 14) : [];
    const fmt = x => A.fv(x, 'auto', E.calcType(c));
    return `<div class="ed" data-obj="calc">
      <div class="ed-head"><h2>${esc(c.label || 'Coluna calculada')}</h2><div class="ed-acts"><button class="btn ghost sm danger" data-act="del-calc">Excluir</button></div></div>
      ${sec('Definição', fld('Nome da coluna', inp('label', c.label, { nav: 1 })) + (A.sourcesOf(t).length > 1 ? fld('Aba do arquivo', sel('source', c.source, A.sourcesOf(t).map(s => [s, s]), { rr: 1 })) : '') + fld('Tipo de cálculo', seg('type', c.type, CALC_TYPES)) + p)}
      ${sec('Resultado nos dados atuais', dist.length ? `<table class="grid mini"><thead><tr><th>Valor</th><th class="num">Linhas</th></tr></thead><tbody>${dist.map(x => `<tr><td>${esc(x.value === '' ? E.EMPTY_LABEL : fmt(x.value))}</td><td class="num">${A.nInt(x.count)}</td></tr>`).join('')}</tbody></table>` : '<p class="hint">Envie um arquivo para ver o resultado.</p>',
        'Colunas calculadas podem usar as que vêm antes delas na lista.')}
    </div>`;
  }

  function edManual(t, m) {
    const cols = A.columnsOf(t, m.source).filter(x => x.kind === 'raw');
    const d = S.data[t.id], n = d && d.notes && d.notes[m.id] ? Object.keys(d.notes[m.id]).length : 0;
    return `<div class="ed" data-obj="manual">
      <div class="ed-head"><h2>${esc(m.label || 'Coluna manual')}</h2><div class="ed-acts"><button class="btn ghost sm danger" data-act="del-manual">Excluir</button></div></div>
      ${sec('Definição',
        fld('Nome da coluna', inp('label', m.label, { nav: 1 })) +
        (A.sourcesOf(t).length > 1 ? fld('Aba do arquivo', sel('source', m.source, A.sourcesOf(t).map(s => [s, s]), { rr: 1 })) : '') +
        fld('Coluna-chave', colSel('keyColumn', m.keyColumn, cols, { rr: 1 }), 'Identifica cada linha de forma única (ex.: Reference). O que você digitar continua ligado à linha nos próximos arquivos.') +
        fld('Tipo de campo', sel('type', m.type || 'text', [['text', 'texto livre'], ['select', 'lista de opções']], { rr: 1 })) +
        (m.type === 'select' ? fld('Opções', inp('options', m.options, { ph: 'Cobrado, Aguardando cliente, Escalado' }), 'Separadas por vírgula.') : ''))}
      ${sec('Como usar', `<p class="hint">Adicione esta coluna a uma tabela do tipo lista. Com a senha de desenvolvedor ativa, clique na célula para escrever; o valor é salvo na hora. ${n ? `Hoje há ${A.nInt(n)} valores preenchidos.` : ''}</p>`)}
    </div>`;
  }

  // ================= arquivo e colunas =================
  function edFile(t) {
    const d = S.data[t.id];
    const srcs = A.sourcesOf(t);
    const ov = t.typeOverrides;
    const TY = [['', 'como detectado'], ['text', 'texto'], ['number', 'número'], ['date', 'data']];
    const tyLabel = { text: 'texto', number: 'número', date: 'data' };
    const srcTables = srcs.map(s => {
      const sd = A.srcData(t, s);
      const cols = sd ? sd.columns : (t.schema[s] || {}).columns || [];
      const det = Object.assign({}, (t.schema[s] || {}).types, sd ? sd.types : {});
      const sample = {};
      if (sd) cols.forEach((c, i) => { const r = sd.rows.find(r => r[i] !== '' && r[i] !== null); sample[c] = r ? r[i] : ''; });
      return `<h4 class="src-h">${esc(s)} <span class="hint">${cols.length} colunas${sd ? ', ' + A.nInt(sd.rows.length) + ' linhas' : ', sem dados ainda'}</span></h4>
        <div class="tbl-wrap"><table class="grid mini"><thead><tr><th>Coluna</th><th>Detectado</th><th>Tratar como</th><th>Exemplo</th></tr></thead><tbody>
        ${cols.map(c => `<tr><td>${esc(c)}</td><td>${esc(tyLabel[det[c]] || 'texto')}</td><td><select data-act="type-ov" data-src="${esc(s)}" data-col="${esc(c)}" aria-label="Tipo de ${esc(c)}">${opt(TY, (ov[s] || {})[c] || '')}</select></td><td class="long" title="${esc(sample[c] || '')}">${esc(String(sample[c] || '').slice(0, 40))}</td></tr>`).join('')}
        </tbody></table></div>`;
    }).join('');
    return `<div class="ed" data-obj="tracker">
      <div class="ed-head"><h2>Arquivo e colunas</h2></div>
      ${sec('Arquivo atual',
        `<p>${d && d.meta ? `<b>${esc(d.meta.fileName)}</b>, enviado em ${esc(A.fmtDateTime(d.meta.uploadedAt))}, ${A.nInt(d.meta.rowCount)} linhas.` : 'Nenhum arquivo enviado ainda.'}</p>
         <div class="addrow"><button class="btn primary" data-act="upload">Enviar arquivo do ${esc(t.name)}</button>${d && d.hasPrev ? '<button class="btn ghost" data-act="restore">Restaurar envio anterior</button>' : ''}</div>`)}
      ${sec('Leitura do arquivo',
        fld('Linha do cabeçalho', inp('headerRow', t.headerRow, { t: 'number', type: 'num' }), t.id === 'ebs' ? 'O EBs on HOLD sempre vem com as linhas 1 e 2 em branco, por isso o cabeçalho fica na linha 3.' : 'As linhas acima do cabeçalho são ignoradas. Se a linha estiver vazia, o app procura o cabeçalho sozinho.') +
        (srcs.length > 1 ? fld('Aba padrão para tabelas novas', sel('defaultSource', t.defaultSource, srcs.map(s => [s, s]))) : '') +
        fld('Ignorar abas cujo nome começa com', `<input type="text" data-bind="ignoreSheets" data-type="list" data-rerender value="${esc((t.ignoreSheets || []).join('; '))}" placeholder="ex.: Fusion">`, 'Essas abas são descartadas em todo envio. Separe várias com ;'))}
      ${sec('Filtro na entrada', (() => {
        t.importFilters = t.importFilters || [];
        const rawCols = A.columnsOf(t, t.defaultSource || srcs[0]).filter(c => c.kind === 'raw');
        return `<p class="hint">Só as linhas que atendem a estes filtros são gravadas quando você envia o arquivo; o resto é descartado. Os dados já gravados também passam pelo filtro.</p>` +
          t.importFilters.map((f, i) => `<div class="crow">${colSel('importFilters.' + i + '.col', f.col, rawCols, { rr: 1 })}<span class="lead">é um destes</span><input type="text" data-bind="importFilters.${i}.v" data-type="list" data-rerender value="${esc((f.v || []).join('; '))}" placeholder="ex.: AME (vários separados por ;)">${del('importFilters', i, 'Remover filtro')}</div>`).join('') +
          addBtn('importFilters', { col: '', op: 'in', v: [] }, 'Adicionar filtro na entrada');
      })())}
      ${sec('Colunas conhecidas', srcTables, 'Se uma coluna de números vier como texto (ou o contrário), corrija o tipo aqui. Vale para todas as tabelas.')}
    </div>`;
  }

  // ----- lembrete automático -----
  let REM = null, remBusy = false;
  async function loadRem(force) {
    if ((REM && !force) || remBusy) return;
    remBusy = true;
    try { REM = await A.A.reminderStatus(); } catch (e) { REM = { error: e.message }; }
    remBusy = false;
    if (S.edit.kind === 'mail') rerenderEditor(A.T());
  }
  // ================= atividade =================
  let ACT = null, actBusy = false;
  const ACT_KINDS = [['', 'Tudo'], ['upload', 'Arquivos'], ['config', 'Configuração'], ['note', 'Comentários'], ['history', 'Histórico'], ['access', 'Acesso'], ['email', 'E-mails'], ['reminder', 'Lembretes'], ['signin', 'Entradas']];
  async function loadAct(force) {
    if ((ACT && !force) || actBusy) return;
    actBusy = true;
    try { ACT = await A.A.activity(500); } catch (e) { ACT = { error: e.message }; }
    actBusy = false;
    if (S.edit.kind === 'activity') render(A.T());
  }
  function edActivity() {
    const head = admHead('Atividade', 'Quem enviou arquivos, mudou a configuração, editou comentários e mudou acessos, e quando. As últimas 5.000 ações ficam na aba _activity da planilha.', '<button class="btn ghost sm" data-act="act-reload">Atualizar</button>');
    if (A.A.isLocal) return `<div class="ed adm">${head}<p class="hint">O registro de atividade funciona quando a URL do Apps Script está configurada.</p></div>`;
    if (!ACT) { loadAct(); return `<div class="ed adm">${head}<div class="state small"><div class="spin"></div><p>Carregando…</p></div></div>`; }
    if (ACT.error) return `<div class="ed adm">${head}<p class="err">${/Unknown action/i.test(ACT.error) ? 'O Apps Script ainda não tem o registro de atividade. Cole o Code.gs novo e implante uma nova versão.' : 'Não consegui carregar: ' + esc(ACT.error)}</p></div>`;
    const kind = S.ui.actKind || '', q = (S.ui.actQ || '').toLowerCase();
    const items = (ACT.items || []).filter(x => (!kind || x.action === kind) && (!q || (x.who + ' ' + x.detail).toLowerCase().includes(q)));
    const L = Object.fromEntries(ACT_KINDS);
    let lastDay = '';
    const rows = items.slice(0, 400).map(x => {
      const d = new Date(x.at), day = d.toLocaleDateString(A.locale(), { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
      const sep = day !== lastDay ? `<li class="act-day">${esc(day)}</li>` : ''; lastDay = day;
      return sep + `<li class="act-it k-${esc(x.action)}"><span class="act-t">${esc(d.toLocaleTimeString(A.locale(), { hour: '2-digit', minute: '2-digit' }))}</span><span class="act-k">${esc(L[x.action] || x.action)}</span><span class="act-d"><b>${esc(x.who || 'Automático')}</b> ${esc(x.detail)}</span></li>`;
    }).join('');
    return `<div class="ed adm">${head}
      <div class="act-f"><div class="ch-pre">${ACT_KINDS.map(([k, l]) => `<button data-act="act-kind" data-k="${k}" class="${kind === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <input type="search" data-act="act-q" placeholder="Procurar pessoa ou detalhe" value="${esc(S.ui.actQ || '')}"></div>
      ${items.length ? `<ol class="act-list">${rows}</ol>` : '<p class="hint">Nada encontrado.</p>'}
    </div>`;
  }

  // ================= arquivos de apoio =================
  function edSupp(t, f) {
    const cols = A.columnsOf(t, f.source).filter(x => x.kind === 'raw');
    const fileCols = (f.columns || []).map(c => [c, c]);
    const d = S.data[t.id];
    const filled = (f.bring || []).map(c => [c, d && d.notes && d.notes[A.suppKey(f, c)] ? Object.keys(d.notes[A.suppKey(f, c)]).length : 0]);
    return `<div class="ed" data-obj="supp">
      <div class="ed-head"><h2>${esc(f.name || 'Arquivo de apoio')}</h2><div class="ed-acts"><button class="btn ghost sm danger" data-act="del-supp">Excluir</button></div></div>
      ${sec('Envio', `<p class="hint">Funciona como um PROCX num arquivo que você envia toda semana. Só os valores trazidos ficam guardados, ligados a cada linha; o arquivo em si não é armazenado. Envie antes o arquivo principal do ${esc(t.name)}.</p>
        <div class="addrow"><button class="btn primary" data-act="supp" data-id="${esc(f.id)}">Enviar ${esc(f.name)}</button></div>
        ${filled.length ? `<p class="hint">${filled.map(([c, n]) => `${esc(c)}: ${A.nInt(n)} linhas preenchidas até agora`).join('. ')}.</p>` : ''}`)}
      ${sec('Definição',
        fld('Nome', inp('name', f.name, { nav: 1 })) +
        fld('Cruzar esta coluna do tracker', colSel('matchCol', f.matchCol, cols, { rr: 1 })) +
        fld('…com esta coluna do arquivo', fileCols.length ? sel('fileKey', f.fileKey, fileCols, { rr: 1 }) : inp('fileKey', f.fileKey, { ph: 'Reference' })) +
        `<span class="fl">Colunas a trazer</span><div class="chips">${(f.bring || []).map((c, i) => `<span class="chip">${esc(c)}<button data-act="del" data-path="bring" data-i="${i}" aria-label="Remover">×</button></span>`).join('')}</div>` +
        (fileCols.length ? `<div class="addrow"><select data-act="add-sel" data-path="bring" aria-label="Adicionar coluna"><option value="">Adicionar coluna…</option>${f.columns.filter(c => !(f.bring || []).includes(c)).map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></div>` : ''),
        'Cada coluna trazida pode ser adicionada às tabelas como "' + ((f.bring || [])[0] || 'Coluna') + ' (' + f.name + ')".')}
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
      ${sec('Sobre esta lista', `<p class="hint">Compartilhada pelos dois trackers. As tabelas usam a lista por uma coluna calculada do tipo "Buscar numa lista", cruzando pelo <b>${esc(L.key)}</b> (como o PROCX). As edições são salvas sozinhas.</p>
        <div class="addrow"><button class="btn primary" data-act="list-import">Importar do Excel</button><button class="btn ghost" data-act="list-export">Baixar Excel</button><button class="btn ghost" data-act="list-add">Adicionar linha</button></div>`)}
      <section class="es">
        <div class="crow"><input type="search" data-act="list-search" placeholder="Buscar em ${A.nInt(L.rows.length)} linhas" aria-label="Buscar na lista"></div>
        ${dups ? `<p class="hint warn-t">${A.nInt(dups)} valor(es) de ${esc(L.key)} aparecem mais de uma vez (marcados). Vale a primeira linha.</p>` : ''}
        <div class="tbl-wrap list-wrap"><table class="grid mini list-tbl">
          <thead><tr>${L.columns.map(c => `<th>${esc(c)}</th>`).join('')}<th></th></tr></thead>
          <tbody>${L.rows.map((r, i) => `<tr${count[E.normKey(r[ki])] > 1 ? ' class="dup"' : ''}>${L.columns.map((c, j) => `<td><input type="text" data-act="lcell" data-r="${i}" data-c="${j}" value="${esc(r[j] === null || r[j] === undefined ? '' : r[j])}" aria-label="${esc(c)}"></td>`).join('')}<td><button class="ic" data-act="ldel" data-r="${i}" aria-label="Excluir linha">×</button></td></tr>`).join('') || `<tr><td colspan="${L.columns.length + 1}" class="empty">A lista está vazia. Importe o arquivo ${esc(L.name)} ou adicione linhas.</td></tr>`}</tbody>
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
    if (!gaps.length) return `<div class="pv-head"><h3>Faltando na lista</h3></div><div class="state small"><p>Envie o arquivo de um tracker para ver quais valores ainda não estão na lista ${esc(L.name)}.</p></div>`;
    return gaps.map(g => `<div class="pv-head"><h3>Fora da lista: ${esc(g.t.name)}</h3><span>${A.nInt(g.items.length)} valor(es) de ${esc(g.c.col)} sem correspondência</span></div>
      ${g.items.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${esc(g.c.col)}</th><th>Nome no arquivo</th><th></th></tr></thead><tbody>
        ${g.items.slice(0, 300).map(x => `<tr><td>${esc(x.key)}</td><td>${esc(x.name || '')}</td><td class="num"><button class="btn ghost sm" data-act="list-add" data-key="${esc(x.key)}" data-name="${esc(x.name || '')}">Adicionar à lista</button></td></tr>`).join('')}
      </tbody></table></div>` : `<div class="state small"><p>Todos os valores estão na lista.</p></div>`}`).join('');
  }

  function listImport(id) {
    const L = S.cfg.lists[id];
    A.modal(`<div class="m-head"><h2>Importar ${esc(L.name)}</h2><button class="x" data-act="modal-close" aria-label="Fechar">×</button></div>
      <p class="m-sub">Use um arquivo com as colunas ${L.columns.map(c => '<b>' + esc(c) + '</b>').join(', ')} na primeira linha.</p>
      <label class="drop" id="drop"><input type="file" id="file-in" accept=".xlsx,.xls,.csv" hidden><strong>Arraste o arquivo aqui</strong><span>ou clique para escolher</span></label>
      <div id="up-res"></div>`, { wide: true });
    const inp = $('#file-in'), drop = $('#drop');
    const go = async file => {
      const box = $('#up-res');
      let sheets;
      try { sheets = await A.parseWorkbook(file, { headerRow: 1, ignoreSheets: [] }); } catch (e) { box.innerHTML = `<p class="err">Não consegui ler o arquivo: ${esc(e.message)}</p>`; return; }
      const lc = x => String(x).trim().toLowerCase();
      const sh = sheets.find(x => x.columns.some(c => lc(c) === lc(L.key)));
      if (!sh) { box.innerHTML = `<p class="err">Não encontrei a coluna "${esc(L.key)}".</p>`; return; }
      const map = L.columns.map(c => sh.columns.findIndex(x => lc(x) === lc(c)));
      const incoming = sh.rows.map(r => map.map(i => i < 0 ? '' : cleanCell(r[i]))).filter(r => r.some(Boolean));
      const ki = L.columns.indexOf(L.key);
      const cur = new Map(L.rows.map(r => [E.normKey(r[ki]), r]));
      let added = 0, changed = 0;
      incoming.forEach(r => { const c = cur.get(E.normKey(r[ki])); if (!c) added++; else if (c.join('\u0001') !== r.join('\u0001')) changed++; });
      box.innerHTML = `<table class="grid up-tbl"><tbody>
          <tr><td>Linhas no arquivo</td><td class="num">${A.nInt(incoming.length)}</td></tr>
          <tr><td>Novos valores de ${esc(L.key)}</td><td class="num">${A.nInt(added)}</td></tr>
          <tr><td>Linhas que mudam</td><td class="num">${A.nInt(changed)}</td></tr></tbody></table>
        ${map.some(i => i < 0) ? `<p class="err">Colunas faltando: ${esc(L.columns.filter((c, j) => map[j] < 0).join(', '))}.</p>` : ''}
        <p class="m-sub">Quebras de linha e espaços extras dentro das células são limpos.</p>
        <div class="m-actions"><button class="btn" data-act="modal-close">Cancelar</button><button class="btn ghost" id="imp-replace">Substituir a lista inteira</button><button class="btn primary" id="imp-merge">Adicionar novos e atualizar existentes</button></div>`;
      const done = msg => { S.listV = (S.listV || 0) + 1; A.closeModal(); A.dirty(); A.render(); A.toast(msg); };
      $('#imp-merge').onclick = () => {
        incoming.forEach(r => { const k = E.normKey(r[ki]); const c = L.rows.find(x => E.normKey(x[ki]) === k); if (c) L.columns.forEach((_, j) => { if (r[j] !== '') c[j] = r[j]; }); else L.rows.push(r); });
        done(`${L.name}: ${A.nInt(added)} adicionados, ${A.nInt(changed)} atualizados.`);
      };
      $('#imp-replace').onclick = () => { L.rows = incoming; done(`${L.name} substituída por ${A.nInt(incoming.length)} linhas.`); };
    };
    inp.onchange = () => inp.files[0] && go(inp.files[0]);
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) go(f); });
  }

  // ================= quem tem acesso =================
  let ACC = null, accBusy = false;
  // ----- logins novos: bolinha em "Quem tem acesso" (e no botão Developer) até você abrir a página -----
  const SEEN_K = 'razao.accSeen';
  let PEEK = null, peekAt = 0, accPrev = null;
  function seenTs() { let v = +A.A.LS.get(SEEN_K) || 0; if (!v) { v = Date.now(); A.A.LS.set(SEEN_K, v); } return v; }
  function newSessions(list, since) {
    const me = String(A.A.email || '').toLowerCase(), t = since || seenTs();
    return (list || []).filter(x => new Date(x.since).getTime() > t && String(x.email).toLowerCase() !== me);
  }
  function accNew() { const src = PEEK || (ACC && !ACC.error ? ACC : null); return src && src.sessions ? newSessions(src.sessions).length : 0; }
  function paintAccDot() {
    const n = accNew();
    const b = document.querySelector('[data-act=mode][data-m=dev]');
    if (b) {
      // bolinha verde: login novo; bolinha vermelha (à esquerda): Saúde do sistema precisa de atenção (ex.: Apps Script desatualizado)
      const bad = HEALTH ? healthChecks().filter(x => x.st === 'bad') : [];
      b.classList.toggle('has-new', n > 0);
      b.classList.toggle('has-bad', bad.length > 0);
      const tips = [];
      if (bad.length) tips.push('Saúde do sistema: ' + bad.map(x => x.title).join(', '));
      if (n) tips.push(`${n} login${n > 1 ? 's' : ''} novo${n > 1 ? 's' : ''}: veja Quem tem acesso`);
      b.title = tips.join(' · ');
    }
    const nl = document.querySelector('.nl[data-kind=access] .nl-t');
    if (nl) { let d = nl.querySelector('.acc-new'); if (n && !d) { d = document.createElement('span'); d.className = 'acc-new'; nl.appendChild(d); } if (d) { if (n) { d.textContent = n === 1 ? '1 novo' : n + ' novos'; d.setAttribute('aria-label', d.textContent + ' login'); } else d.remove(); } }
  }
  /** Confere em segundo plano (no máximo uma vez por minuto) se alguém novo entrou. Só para quem tem a senha de desenvolvedor. */
  async function peekAccess(force) {
    if (A.A.isLocal || !A.S.devOk || (!force && Date.now() - peekAt < 60000)) return;
    peekAt = Date.now();
    try { const r = await A.A.getAccess(); if (r && !r.error && !r.local) { PEEK = r; seenTs(); if (S.edit.kind !== 'access') ACC = null; } } catch (e) { /* tenta de novo depois */ }
    if (!HEALTH || Date.now() - healthAt > 30 * 60 * 1000) loadHealth(true);
    paintAccDot();
  }
  setInterval(() => { if (!document.hidden) peekAccess(); }, 5 * 60 * 1000);
  async function loadAccess(force) {
    if (ACC && !force) return;
    try { ACC = await A.A.getAccess(); } catch (e) { ACC = { error: e.message }; }
    if (ACC && !ACC.error) { PEEK = ACC; if (S.edit.kind === 'access') { accPrev = seenTs(); A.A.LS.set(SEEN_K, Date.now()); } }
    if (S.edit.kind === 'access') render(A.T());
    paintAccDot();
  }
  function edAccess() {
    if (A.A.isLocal) return `<div class="ed"><div class="ed-head"><h2>Quem tem acesso</h2></div>${sec('Modo local', '<p class="hint">O controle de acesso funciona quando a URL do Apps Script está no js/config.js. No modo local, tudo fica só neste navegador.</p>')}</div>`;
    if (!ACC) { loadAccess(); return `<div class="ed"><div class="ed-head"><h2>Quem tem acesso</h2></div><div class="state small"><div class="spin"></div><p>Carregando…</p></div></div>`; }
    if (ACC.error) return `<div class="ed"><div class="ed-head"><h2>Quem tem acesso</h2></div><p class="err">Não consegui carregar a lista: ${esc(ACC.error)}</p><button class="btn ghost" data-act="acc-reload">Tentar de novo</button></div>`;
    const dom = (ACC.domains || []).map(d => '@' + d).join(' or ');
    return `<div class="ed adm">
      ${admHead('Quem tem acesso', 'Quem pode entrar no site com o código enviado por e-mail.')}
      ${ACC.open ? `<div class="upd acc-open"><div class="upd-t"><strong>Neste momento, qualquer pessoa com e-mail ${esc(dom)} consegue entrar</strong><span>Adicione pessoas abaixo, ou coloque o seu e-mail em ADMIN_EMAILS no Apps Script, para limitar o acesso à lista.</span></div></div>` : ''}
      ${sec('Adicionar pessoa', `<p class="hint">A pessoa entra com este e-mail e um código de uso único. Só endereços ${esc(dom)} podem ser adicionados. Vale na hora.</p>
        <form class="crow" id="acc-form"><input type="email" id="acc-email" placeholder="name${ACC.domains && ACC.domains[0] ? '@' + esc(ACC.domains[0]) : ''}" aria-label="E-mail a adicionar"><button class="btn primary"${accBusy ? ' disabled' : ''}>Adicionar</button></form>`)}
      ${sec('Podem entrar', `
        <div class="acc-head"><span>E-mail</span><span>Pode usar o modo Developer</span><span></span></div>
        ${(ACC.admins || []).map(e => `<div class="acc-row"><span>${esc(e)}</span><span class="tag ok">Sim, admin (definido no Apps Script)</span><span></span></div>`).join('')}
        ${(ACC.emails || []).map(e => { const on = (ACC.devs || []).includes(e); return `<div class="acc-row"><span>${esc(e)}</span>
            <label class="acc-dev"><input type="checkbox" data-act="acc-dev" data-email="${esc(e)}"${on ? ' checked' : ''}${accBusy ? ' disabled' : ''}><span>${on ? 'Desenvolvedor' : 'Só leitura'}</span></label>
            <button class="btn ghost sm danger" data-act="acc-del" data-email="${esc(e)}"${accBusy ? ' disabled' : ''}>Remover acesso</button></div>`; }).join('') || '<p class="hint">Ninguém adicionado ainda.</p>'}`,
        'Quem é desenvolvedor vê o botão Developer no topo e pode mudar as tabelas e enviar arquivos (com a senha de desenvolvedor). Quem é só leitura vê apenas os reports, sem o botão. Quem é removido fica bloqueado na hora, mesmo se estiver logado.')}
      <section class="es">${accessPreview()}</section>
    </div>`;
  }
  function accessPreview() {
    if (A.A.isLocal || !ACC || ACC.error) return '';
    const fresh = new Set(newSessions(ACC.sessions, accPrev || seenTs()).map(x => x.email + x.since));
    const ss = (ACC.sessions || []).slice().sort((a, b) => (fresh.has(b.email + b.since) - fresh.has(a.email + a.since)) || new Date(b.since) - new Date(a.since));
    const f = iso => new Date(iso).toLocaleDateString(A.locale(), { day: '2-digit', month: 'short', year: 'numeric' });
    return `<div class="pv-head"><h3>Logados agora</h3><span>${A.nInt(ss.length)} login(s) ativo(s)</span></div>
      ${ss.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>E-mail</th><th>Desde</th><th>Até</th><th></th></tr></thead><tbody>
        ${ss.map(x => `<tr${fresh.has(x.email + x.since) ? ' class="acc-fresh"' : ''}><td>${esc(x.email)}${fresh.has(x.email + x.since) ? ' <span class="tag new">novo</span>' : ''}</td><td>${esc(f(x.since))}</td><td>${esc(f(x.until))}</td><td class="num"><button class="btn ghost sm" data-act="acc-revoke" data-email="${esc(x.email)}">Desconectar de todos os lugares</button></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="state small"><p>Ninguém logado.</p></div>'}`;
  }
  async function accSave(emails, msg, devs) {
    accBusy = true; render(A.T());
    try { ACC = await A.A.saveAccess(emails, devs || ACC.devs || []); A.toast(msg); }
    catch (e) { A.toast('Não consegui salvar: ' + e.message, true); }
    accBusy = false; render(A.T());
  }
  document.addEventListener('submit', e => {
    if (e.target.id !== 'acc-form') return;
    e.preventDefault();
    const v = $('#acc-email').value.trim().toLowerCase();
    if (!v) return;
    const okDom = (ACC.domains || []).some(d => v.endsWith('@' + d.toLowerCase()));
    if (!okDom) return A.toast('Só endereços ' + (ACC.domains || []).map(d => '@' + d).join(' ou ') + ' podem ser adicionados.', true);
    if ((ACC.emails || []).includes(v) || (ACC.admins || []).map(x => x.toLowerCase()).includes(v)) return A.toast(v + ' já tem acesso.');
    const me = String(A.A.email || '').toLowerCase();
    const list = (ACC.emails || []).concat([v]);
    const isAdmin = (ACC.admins || []).map(x => x.toLowerCase()).includes(me);
    // ao criar a lista, inclui você mesmo, senão você perderia o acesso na hora
    let devs = (ACC.devs || []).slice();
    if (me && !isAdmin && !list.includes(me)) { list.unshift(me); if (!devs.includes(me)) devs.push(me); } // você continua desenvolvedor
    accSave(list, v + ' já pode entrar.' + (list.length === 2 && list[0] === me && v !== me ? ' Você também foi incluído, como desenvolvedor, para não perder o acesso.' : ''), devs);
  });

  // ================= administração =================
  const ADM = [
    ['report', 'Este report', 'nome, dia de atualização, textos'],
    ['mail', 'E-mails e lembretes', 'aviso de pronto e lembrete das 11:30'],
    ['history', 'Histórico', 'ver e excluir reports guardados'],
    ['access', 'Quem tem acesso', 'quem pode entrar e quem está logado'],
    ['activity', 'Atividade', 'quem fez o quê, e quando'],
    ['health', 'Saúde do sistema', 'Apps Script, lembretes, limites'],
    ['backup', 'Cópia de segurança', 'baixar e restaurar a configuração'],
    ['prefs', 'Preferências', 'formato dos números, sessão'],
  ];
  const ADM_KINDS = ADM.map(x => x[0]);
  const isAdm = k => ADM_KINDS.includes(k);
  const card = (title, body, hint, cls) => `<section class="adm-card${cls ? ' ' + cls : ''}"><header><h3>${esc(title)}</h3>${hint ? `<p>${esc(hint)}</p>` : ''}</header>${body}</section>`;
  const admHead = (title, desc, extra) => `<header class="adm-head"><div><h2>${esc(title)}</h2>${desc ? `<p>${esc(desc)}</p>` : ''}</div>${extra || ''}</header>`;
  const trkSwitch = t => S.cfg.trackers.length > 1 ? `<div class="adm-trk" role="group" aria-label="Report">${S.cfg.trackers.map(x => `<button data-act="tracker" data-id="${esc(x.id)}" class="${x.id === t.id ? 'on' : ''}">${esc(x.name)}</button>`).join('')}</div>` : '';
  const DAY_PT = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

  function edReport(t) {
    return `<div class="ed adm" data-obj="tracker">
      ${admHead('Este report', 'O que o leitor vê no topo da página e quando o report deve ser atualizado.', trkSwitch(t))}
      <div class="adm-grid">
        ${card('Como aparece para o leitor',
          fld('Nome (em inglês)', inp('name', t.name, { nav: 1 })) + fld('Subtítulo (em inglês)', inp('blurb', t.blurb)) +
          `<div class="adm-pv" aria-hidden="true"><b>${esc(t.name)}</b><span>${esc(t.blurb || '')}</span><em>${esc(t.cadence || '')}</em></div>`)}
        ${card('Atualização',
          fld('Dia de atualização', sel('updateDay', t.updateDay === undefined ? '' : t.updateDay, [['', 'Sem dia fixo']].concat(DAY_PT.map((d, i) => [i, d])), { type: 'day' })) +
          fld('Texto da frequência (em inglês)', inp('cadence', t.cadence, { nav: 1, ph: 'Every Monday' }), 'Preenchido sozinho quando você muda o dia; dá para ajustar.') +
          fld('Data no nome do arquivo', sel('fileDateOrder', t.fileDateOrder || 'dmy', [['dmy', 'Dia-mês-ano, como no Brasil (07-10-2026 = 7 de outubro)'], ['mdy', 'Mês-dia-ano, como nos EUA (07-10-2026 = 10 de julho)']]), 'Usada para saber se o arquivo é do dia ou antigo, e para sugerir a data ao guardar no histórico.'),
          'Nesse dia, até o arquivo novo entrar, os leitores veem o aviso de atualização pendente e a bolinha vermelha na aba.')}
      </div>
    </div>`;
  }

  function edMail(t) {
    const trs = S.cfg.trackers;
    const status = A.A.isLocal ? '<p class="hint">Os e-mails automáticos funcionam quando a URL do Apps Script está configurada.</p>' : remGlobal();
    const col = tr => {
      const n = tr.notify || {}, r = tr.reminder || {};
      const last = REM && !REM.error ? (REM.sent || []).filter(x => x.key.indexOf(tr.id + '_') === 0).pop() : null;
      return `<section class="adm-card mail-card" data-obj="tracker:${esc(tr.id)}">
        <header><h3>${esc(tr.name)}</h3><p>${tr.updateDay === '' || tr.updateDay === undefined ? 'Sem dia de atualização' : 'Atualizado toda ' + esc(DAY_PT[tr.updateDay].toLowerCase())}</p></header>
        <div class="mail-sub"><h4>Aviso de report pronto</h4>
          ${fld('Para', inp('notify.to', n.to, { ph: 'nome@orange.com' }))}
          ${fld('Cópia', inp('notify.cc', n.cc, { ph: 'opcional' }))}
          <div class="addrow"><button class="btn ghost sm" data-act="ntf-open-t" data-t="${esc(tr.id)}">Ver e enviar o aviso agora</button></div></div>
        <div class="mail-sub"><h4>Lembrete se não for atualizado</h4>
          ${chk('reminder.on', r.on !== false, 'Mandar lembrete no dia de atualização')}
          <div class="crow"><span class="lead">se até</span>${inp('reminder.time', r.time || '11:30', { t: 'time' })}<span class="lead">o arquivo não tiver sido enviado</span></div>
          ${fld('Para', inp('reminder.to', r.to, { ph: 'vazio = administradores (ADMIN_EMAILS)' }))}
          <div class="addrow"><button class="btn ghost sm" data-act="rem-test" data-t="${esc(tr.id)}">Mandar um lembrete de teste</button>${last ? `<span class="hint">Último lembrete: ${esc(new Date(last.at).toLocaleString(A.locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}</span>` : ''}</div></div>
      </section>`;
    };
    return `<div class="ed adm">
      ${admHead('E-mails e lembretes', 'Quem recebe o aviso de que o report ficou pronto e o lembrete quando ele não é atualizado a tempo. Separe vários endereços com vírgula; só endereços @orange.com.')}
      ${card('Lembretes automáticos', status, 'Funcionam mesmo com o site fechado: o Apps Script confere a cada 15 minutos.', 'wide')}
      <div class="adm-grid">${trs.map(col).join('')}</div>
    </div>`;
  }
  function remGlobal() {
    if (!REM) { loadRem(); return '<p class="hint">Verificando…</p>'; }
    if (REM.error) return /Unknown action/i.test(REM.error) ? '<p class="err">O Apps Script ainda não tem os lembretes. Cole o Code.gs novo e implante uma nova versão.</p>' : `<p class="err">Não consegui verificar: ${esc(REM.error)}</p>`;
    return `<div class="rem-st ${REM.active ? 'on' : 'off'}"><b>${REM.active ? 'Ativos.' : 'Desligados no Apps Script.'}</b>${REM.active ? '' : '<div class="addrow"><button class="btn primary sm" data-act="rem-setup">Ativar lembretes</button></div>'}</div>`;
  }

  function edPrefs() {
    return `<div class="ed adm">
      ${admHead('Preferências')}
      <div class="adm-grid">
        <div data-obj="settings">${card('Formato dos números e datas', fld('Padrão', sel('locale', S.cfg.settings.locale, [['pt-BR', 'Brasil (1.234,56 e 08/12/2026)'], ['en-US', 'EUA (1,234.56 e 12/08/2026)'], ['en-GB', 'Reino Unido (1,234.56 e 08/12/2026)']], { rr: 1 })), 'Vale para todos os leitores.')}</div>
        ${card('Sessão', `<div class="addrow"><button class="btn ghost" data-act="logout">${A.A.isLocal ? 'Ir para leitura' : 'Sair e esquecer a senha neste navegador'}</button></div>`, 'A senha de desenvolvedor fica guardada só neste navegador.')}
      </div>
    </div>`;
  }

  // ----- histórico: ver e excluir -----
  const HX = { month: 'all', busy: false };
  function edHistory(t) {
    const head = admHead('Histórico', 'Todos os reports guardados deste tracker. Exclua um envio ou um dia inteiro; o report que está valendo agora continua na página, só sai do histórico.', trkSwitch(t));
    const h = A.S.hist[t.id];
    if (A.A.isLocal) return `<div class="ed adm">${head}<p class="hint">O histórico fica no Apps Script; funciona quando a URL está configurada.</p></div>`;
    if (!h || !h.entries) {
      window.Hist.list(t).then(() => { if (S.edit.kind === 'history' && A.T().id === t.id) rerenderEditor(t); });
      return `<div class="ed adm">${head}<div class="state small"><div class="spin"></div><p>Carregando…</p></div></div>`;
    }
    if (h.err) return `<div class="ed adm">${head}<p class="err">${h.err === 'update' ? 'O Apps Script ainda não tem o histórico. Cole o Code.gs novo e implante uma nova versão.' : 'Não consegui carregar: ' + esc(h.err)}</p></div>`;
    const list = h.entries.slice().reverse();
    if (!list.length) return `<div class="ed adm">${head}<p class="hint">Nenhum report guardado ainda.</p></div>`;
    const dkey = e => { const d = new Date(e.uploadedAt); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    const mkey = e => dkey(e).slice(0, 7);
    const months = [...new Set(list.map(mkey))];
    if (HX.month !== 'all' && !months.includes(HX.month)) HX.month = 'all';
    const shown = HX.month === 'all' ? list : list.filter(e => mkey(e) === HX.month);
    const days = [];
    shown.forEach(e => { const k = dkey(e); let g = days.find(x => x.k === k); if (!g) days.push(g = { k, items: [] }); g.items.push(e); });
    const live = (A.S.live[t.id] || A.S.data[t.id] || {}).meta;
    const isLive = e => live && live.uploadedAt === e.uploadedAt;
    const mLabel = k => { const [y, m] = k.split('-'); return new Date(+y, +m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); };
    const main = e => (e.summary || []).find(m => typeof m.value === 'number');
    const row = e => {
      const m = main(e), d = new Date(e.uploadedAt);
      return `<li class="hx-it"><span class="hx-time">${esc(d.toLocaleTimeString(A.locale(), { hour: '2-digit', minute: '2-digit' }))}</span>
        <span class="hx-file"><b>${esc(e.fileName || '')}</b><span>${A.nInt(e.rowCount || 0)} linhas${m ? ' · ' + esc(m.label) + ' ' + esc(A.fv(m.value, m.fmt, 'number')) : ''}</span></span>
        ${isLive(e) ? '<span class="tag ok">valendo agora</span>' : '<span></span>'}
        <button class="btn ghost sm danger" data-act="hx-del" data-ids="${esc(e.id)}"${HX.busy ? ' disabled' : ''}>Excluir</button></li>`;
    };
    return `<div class="ed adm">${head}
      <div class="hx-bar-f"><label class="fld inline"><span class="fl">Mostrar</span><select data-act="hx-month"><option value="all">Todos os meses (${list.length} reports)</option>${months.map(k => `<option value="${k}"${k === HX.month ? ' selected' : ''}>${esc(mLabel(k))} (${list.filter(e => mkey(e) === k).length})</option>`).join('')}</select></label></div>
      <div class="hx-days">${days.map(g => {
        const d = new Date(g.items[0].uploadedAt);
        return `<section class="adm-card hx-day"><header class="hx-dh"><div><h3>${esc(d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }))}</h3><p>${g.items.length} report${g.items.length > 1 ? 's' : ''} guardado${g.items.length > 1 ? 's' : ''} neste dia</p></div>
          <button class="btn ghost sm danger" data-act="hx-del" data-day="${g.k}" data-ids="${esc(g.items.map(e => e.id).join(','))}"${HX.busy ? ' disabled' : ''}>Excluir o dia inteiro</button></header>
          <ul class="hx-list">${g.items.map(row).join('')}</ul></section>`;
      }).join('')}</div>
    </div>`;
  }

  document.addEventListener('change', e => { if (e.target.dataset && e.target.dataset.act === 'hx-month') { HX.month = e.target.value; rerenderEditor(A.T()); } });

  // ----- cópia de segurança (arquivo) -----
  function edBackup() {
    const nT = S.cfg.trackers.map(tr => `${tr.views.length} tabela${tr.views.length === 1 ? '' : 's'} no ${tr.name}`).join(', ');
    const nL = Object.values(S.cfg.lists || {}).map(L => `${A.nInt((L.rows || []).length)} linhas na lista ${L.name}`).join(', ');
    return `<div class="ed adm">
      ${admHead('Cópia de segurança', 'Um arquivo com toda a configuração: tabelas, colunas calculadas e manuais, filtros, gráficos, e-mails, lembretes e as listas de consulta. Os arquivos enviados (Weekly AR, EBs) não vão junto; eles continuam na planilha e no histórico.')}
      <div class="adm-grid">
        ${card('Baixar', `<p class="hint">Hoje: ${esc(nT)}${nL ? '; ' + esc(nL) : ''}.</p><div class="addrow"><button class="btn primary" data-act="bk-down">Baixar cópia de segurança</button></div>`,
          'Guarde num lugar só seu (OneDrive, pasta pessoal). Como inclui a lista de Account owner, não coloque o arquivo no GitHub.')}
        ${card('Restaurar', `<label class="drop sm" id="bk-drop"><input type="file" id="bk-in" accept=".json,application/json" hidden><strong>Arraste a cópia aqui</strong><span>ou clique para escolher o arquivo .json</span></label><div id="bk-res"></div>`,
          'Você vê o que tem no arquivo antes de confirmar. Os dados enviados não mudam.')}
      </div>
      <p class="hint">O Apps Script também guarda sozinho as últimas 20 versões da configuração, na aba _history da planilha.</p>
    </div>`;
  }
  function bkFile() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const body = { app: 'AME Ledger', kind: 'config-backup', savedAt: d.toISOString(), by: A.A.email || '', version: A.S.ver || 0, site: window.APP_VERSION || '', config: S.cfg };
    const blob = new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `AME Ledger - configuracao - ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    A.toast('Cópia de segurança baixada.');
  }
  let BK = null;
  async function bkRead(file) {
    const box = $('#bk-res'); if (!box) return;
    try {
      const j = JSON.parse(await file.text());
      const c = j && j.config ? j.config : j;
      if (!c || !Array.isArray(c.trackers) || !c.trackers.length) throw new Error('o arquivo não tem a configuração do AME Ledger.');
      BK = c;
      const when = j.savedAt ? new Date(j.savedAt).toLocaleString(A.locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
      const rows = c.trackers.map(tr => { const cur = S.cfg.trackers.find(x => x.id === tr.id); return `<tr><td>${esc(tr.name)}</td><td class="num">${(tr.views || []).length}</td><td class="num">${cur ? cur.views.length : '–'}</td></tr>`; }).join('') +
        Object.keys(c.lists || {}).map(id => `<tr><td>Lista ${esc(c.lists[id].name || id)} (linhas)</td><td class="num">${A.nInt((c.lists[id].rows || []).length)}</td><td class="num">${S.cfg.lists && S.cfg.lists[id] ? A.nInt((S.cfg.lists[id].rows || []).length) : '–'}</td></tr>`).join('');
      box.innerHTML = `<p><b>${esc(file.name)}</b>${when ? `, salva em ${esc(when)}` : ''}${j.by ? ` por ${esc(j.by)}` : ''}.</p>
        <table class="grid mini"><thead><tr><th></th><th class="num">Na cópia</th><th class="num">Hoje</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="addrow"><button class="btn danger" data-act="bk-apply">Restaurar esta cópia</button><button class="btn ghost" data-act="bk-cancel">Cancelar</button></div>`;
    } catch (e) { BK = null; box.innerHTML = `<p class="err">Não consegui ler: ${esc(e.message)}</p>`; }
  }
  function bkWire() {
    const inp = $('#bk-in'), drop = $('#bk-drop');
    if (!inp || inp._w) return; inp._w = true;
    inp.onchange = () => inp.files[0] && bkRead(inp.files[0]);
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) bkRead(f); });
  }
  function applyConfig(c) {
    S.cfg = c; A.S.cfg = c; window.App.S.cfg = c;
    c.trackers.forEach(tr => { tr.views = tr.views || []; tr.calcColumns = tr.calcColumns || []; tr.manualColumns = tr.manualColumns || []; tr.schema = tr.schema || {}; tr.typeOverrides = tr.typeOverrides || {}; tr.views.forEach(v => A.normView(v, tr)); });
    c.settings = c.settings || { locale: 'pt-BR' };
    if (!c.trackers.find(x => x.id === A.S.tid)) A.S.tid = c.trackers[0].id;
    S.listV = (S.listV || 0) + 1;
    A.dirty({ now: true }); A.render();
  }

  // ----- saúde do sistema -----
  const GS_EXPECTED = '2026-12-09b';
  let HEALTH = null, healthBusy = false, healthAt = 0;
  async function loadHealth(force) {
    if ((HEALTH && !force) || healthBusy) return;
    healthBusy = true;
    let latest = null;
    try { const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) latest = (await r.json()).v; } catch (e) { /* sem version.json */ }
    try { HEALTH = await A.A.health(); } catch (e) { HEALTH = { error: e.message }; }
    HEALTH.siteLatest = latest;
    healthBusy = false; healthAt = Date.now();
    paintAccDot();
    if (S.edit.kind === 'health') render(A.T()); else rerenderNav(A.T());
  }
  function healthChecks() {
    const H = HEALTH, out = [];
    const add = (st, title, detail, fix) => out.push({ st, title, detail, fix });
    const mine = window.APP_VERSION || '';
    add(!H.siteLatest || H.siteLatest === mine ? 'ok' : 'warn', 'Site', `Versão ${mine || 'desconhecida'}` + (H.siteLatest && H.siteLatest !== mine ? `; há uma mais nova (${H.siteLatest})` : ', a mais recente'), H.siteLatest && H.siteLatest !== mine ? 'Recarregue a página.' : '');
    if (H.error) {
      add('bad', 'Apps Script', /Unknown action/i.test(H.error) ? 'O Apps Script é de uma versão anterior a esta página.' : 'Não respondeu: ' + H.error, 'Cole a parte nova do Code.gs e implante uma nova versão.');
      return out;
    }
    add(H.codeVersion >= GS_EXPECTED ? 'ok' : 'bad', 'Apps Script', `Versão ${H.codeVersion || 'desconhecida'}`, H.codeVersion >= GS_EXPECTED ? '' : 'Cole a parte nova do Code.gs e implante uma nova versão.');
    const rem = (H.triggers || []).some(x => x.fn === 'reminderCheck');
    add(rem ? 'ok' : 'warn', 'Lembretes automáticos', rem ? 'Ativos; o Apps Script confere a cada 15 minutos.' : 'Desligados.', rem ? '' : 'Em E-mails e lembretes, clique em Ativar lembretes.');
    if (typeof H.mailQuota === 'number') add(H.mailQuota >= 20 ? 'ok' : H.mailQuota > 0 ? 'warn' : 'bad', 'E-mails restantes hoje', `${A.nInt(H.mailQuota)} (limite diário da conta Google para códigos de entrada, avisos e lembretes)`, H.mailQuota < 20 ? 'Evite reenvios até amanhã; o limite volta a cada 24 horas.' : '');
    add(H.devKeyDefault ? 'bad' : 'ok', 'Senha de desenvolvedor', H.devKeyDefault ? 'Ainda é a senha de exemplo do Code.gs.' : 'Definida.', H.devKeyDefault ? 'Troque DEV_KEY no topo do Code.gs e implante uma nova versão.' : '');
    add(H.adminsSet ? 'ok' : 'warn', 'Administradores', H.adminsSet ? `${H.adminsSet} e-mail(s) em ADMIN_EMAILS` : 'ADMIN_EMAILS está vazio.', H.adminsSet ? '' : 'Coloque o seu e-mail em ADMIN_EMAILS no topo do Code.gs: ele recebe os lembretes quando o campo Para está vazio.');
    S.cfg.trackers.forEach(tr => {
      const u = (H.uploads || {})[tr.id], late = A.updatePending(tr);
      add(!u ? 'warn' : late ? 'warn' : 'ok', 'Último envio: ' + tr.name, u ? `${u.file}, ${A.nInt(u.rows)} linhas, ${A.fmtDateTime(u.at)}` : 'Nenhum arquivo ainda.', late ? 'A atualização desta semana ainda não entrou.' : '');
    });
    const url = S.cfg.settings && S.cfg.settings.siteUrl;
    add(url ? 'ok' : 'warn', 'Link do site nos e-mails', url || 'Ainda não registrado.', url ? '' : 'Abra o modo Developer pelo endereço publicado do site uma vez.');
    if (H.cells) {
      const pct = H.cells / 10e6;
      add(pct < 0.7 ? 'ok' : pct < 0.9 ? 'warn' : 'bad', 'Tamanho da planilha', `${A.nInt(H.cells)} células de 10 milhões (${(pct * 100).toFixed(1)}%)`, pct >= 0.7 ? 'Exclua reports antigos do histórico que não forem mais necessários.' : '');
    }
    return out;
  }
  function healthDot() {
    if (!HEALTH) return '';
    const c = healthChecks(), worst = c.some(x => x.st === 'bad') ? 'bad' : c.some(x => x.st === 'warn') ? 'warn' : 'ok';
    return worst === 'ok' ? '' : `<span class="hl-dot ${worst}" aria-label="${worst === 'bad' ? 'Precisa de atenção' : 'Aviso'}"></span>`;
  }
  function edHealth() {
    const head = admHead('Saúde do sistema', 'Tudo o que faz a ferramenta funcionar, conferido agora.', '<button class="btn ghost sm" data-act="health-reload">Verificar de novo</button>');
    if (A.A.isLocal) return `<div class="ed adm">${head}<p class="hint">Funciona quando a URL do Apps Script está configurada.</p></div>`;
    if (!HEALTH) { loadHealth(); return `<div class="ed adm">${head}<div class="state small"><div class="spin"></div><p>Conferindo…</p></div></div>`; }
    const checks = healthChecks();
    const bad = checks.filter(x => x.st === 'bad').length, warn = checks.filter(x => x.st === 'warn').length;
    const sum = bad ? `${bad} ${bad === 1 ? 'item precisa' : 'itens precisam'} de atenção` : warn ? `Tudo funcionando, com ${warn} aviso${warn === 1 ? '' : 's'}` : 'Tudo funcionando';
    const H = HEALTH;
    const stats = H.error ? '' : `<div class="hl-stats">
        <div><span>Reports no histórico</span><b>${H.archives === null ? '–' : A.nInt(H.archives)}</b></div>
        <div><span>Registros de atividade</span><b>${H.activity === null ? '–' : A.nInt(H.activity)}</b></div>
        <div><span>Logins ativos</span><b>${H.sessions === null ? '–' : A.nInt(H.sessions)}</b></div>
        <div><span>Versão da configuração</span><b>${H.configVersion === null ? '–' : A.nInt(H.configVersion)}</b></div></div>`;
    const sheets = H.sheets ? `<details class="hl-sheets"><summary>Abas da planilha (${H.sheets.length})</summary><table class="grid mini"><thead><tr><th>Aba</th><th class="num">Linhas usadas</th><th class="num">Células</th></tr></thead><tbody>${H.sheets.slice().sort((a, b) => b.maxRows * b.cols - a.maxRows * a.cols).map(x => `<tr><td>${esc(x.name)}</td><td class="num">${A.nInt(x.rows)}</td><td class="num">${A.nInt(x.maxRows * x.cols)}</td></tr>`).join('')}</tbody></table></details>` : '';
    return `<div class="ed adm">${head}
      <div class="hl-sum ${bad ? 'bad' : warn ? 'warn' : 'ok'}"><span class="hl-dot ${bad ? 'bad' : warn ? 'warn' : 'ok'}"></span><b>${esc(sum)}</b><span class="hint">Conferido às ${esc(new Date().toLocaleTimeString(A.locale(), { hour: '2-digit', minute: '2-digit' }))}</span></div>
      <ul class="hl-list">${checks.map(c => `<li class="${c.st}"><span class="hl-dot ${c.st}" aria-hidden="true"></span><div><b>${esc(c.title)}</b><span>${esc(c.detail)}</span>${c.fix ? `<em>${esc(c.fix)}</em>` : ''}</div></li>`).join('')}</ul>
      ${stats}${sheets}
    </div>`;
  }

  // ================= navegação e prévia =================
  function nav(t) {
    if (navMin()) {
      const cur = S.edit.kind === 'view' ? (curView(t) || {}).name : '';
      return `<button class="nav-bar" data-act="nav-min" title="Mostrar o menu" aria-label="Mostrar o menu"><span class="nav-bar-ic" aria-hidden="true">›</span><span class="nav-bar-t">Menu${cur ? ': ' + esc(cur) : ''}</span></button>`;
    }
    const on = (k, id) => S.edit.kind === k && (!id || S.edit.id === id) ? ' on' : '';
    return `<button class="nav-hide" data-act="nav-min" title="Recolher o menu para ganhar espaço">‹ Recolher menu</button>
      <div class="nav-sec"><h3>Tabelas</h3>
        <ol class="nav-list">${t.views.map((v, i) => `<li class="${on('view', v.id)}">
          <button class="nl" data-act="ed" data-kind="view" data-id="${esc(v.id)}"><span class="nl-t">${esc(v.name || 'Sem nome')}</span><span class="nl-m">${v.type === 'pivot' ? 'Resumo' : v.type === 'charts' ? 'Gráficos' : v.type === 'compare' ? 'Comparação' : v.type === 'owners' ? 'Por pessoa' : 'Lista'}${v.published ? '' : '<span class="tag">Rascunho</span>'}</span></button>
          <span class="mvb"><button class="ic" data-act="mv-view" data-i="${i}" data-d="-1" aria-label="Subir">↑</button><button class="ic" data-act="mv-view" data-i="${i}" data-d="1" aria-label="Descer">↓</button></span></li>`).join('')}
        </ol><button class="btn ghost sm" data-act="new-view">Nova tabela</button></div>
      <div class="nav-sec"><h3>Dados</h3>
        <button class="nl${on('file')}" data-act="ed" data-kind="file"><span class="nl-t">Arquivo e colunas</span></button>
      </div>
      <div class="nav-sec"><h3>Colunas calculadas</h3>
        ${t.calcColumns.map(c => `<button class="nl${on('calc', c.id)}" data-act="ed" data-kind="calc" data-id="${esc(c.id)}"><span class="nl-t">${esc(c.label || 'Sem nome')}</span><span class="nl-m">${esc((CALC_TYPES.find(x => x[0] === c.type) || [])[1] || '')}</span></button>`).join('')}
        <button class="btn ghost sm" data-act="new-calc">Nova coluna calculada</button></div>
      <div class="nav-sec"><h3>Colunas manuais</h3>
        ${t.manualColumns.map(m => `<button class="nl${on('manual', m.id)}" data-act="ed" data-kind="manual" data-id="${esc(m.id)}"><span class="nl-t">${esc(m.label || 'Sem nome')}</span><span class="nl-m">chave: ${esc(m.keyColumn || '?')}</span></button>`).join('')}
        <button class="btn ghost sm" data-act="new-manual">Nova coluna manual</button></div>
      <div class="nav-sec"><h3>Arquivos de apoio</h3>
        ${(t.suppFiles || []).map(f => `<button class="nl${on('supp', f.id)}" data-act="ed" data-kind="supp" data-id="${esc(f.id)}"><span class="nl-t">${esc(f.name || 'Sem nome')}</span><span class="nl-m">traz ${esc((f.bring || []).join(', ') || '?')}</span></button>`).join('')}
        <button class="btn ghost sm" data-act="new-supp">Novo arquivo de apoio</button></div>
      <div class="nav-sec"><h3>Listas de consulta</h3>
        ${Object.keys(S.cfg.lists || {}).map(id => { const L = S.cfg.lists[id]; return `<button class="nl${on('list', id)}" data-act="ed" data-kind="list" data-id="${esc(id)}"><span class="nl-t">${esc(L.name || id)}</span><span class="nl-m">${A.nInt((L.rows || []).length)} linhas, usada nos dois trackers</span></button>`; }).join('')}
      </div>
      <div class="nav-sec nav-adm"><h3>Administração</h3>
        ${ADM.map(([k, l, m]) => `<button class="nl${on(k)}" data-act="ed" data-kind="${k}"><span class="nl-t">${esc(l)}${k === 'health' ? healthDot() : ''}</span><span class="nl-m">${esc(m)}</span></button>`).join('')}</div>`;
  }

  function rawPreview(t, source, focus) {
    const rows = A.rowsOf(t, source);
    if (!rows.length) return `<div class="state small"><p>Sem dados desta aba ainda. Envie um arquivo para ver a prévia.</p></div>`;
    let cols = A.columnsOf(t, source);
    if (focus) { const f = cols.find(c => c.key === focus); if (f) cols = [f].concat(cols.filter(c => c !== f)); }
    cols = cols.slice(0, 14);
    return `<div class="tbl-wrap"><table class="grid">
      <thead><tr>${cols.map(c => `<th class="${c.type === 'number' ? 'num' : ''}${c.key === focus ? ' focus' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody>${rows.slice(0, 60).map(r => `<tr>${cols.map(c => `<td class="${c.type === 'number' ? 'num' : ''}${c.key === focus ? ' focus' : ''}${typeof r[c.key] === 'number' && r[c.key] < 0 ? ' neg' : ''}">${esc(A.fv(r[c.key], 'auto', c.type))}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div><div class="more"><span>Primeiras 60 de ${A.nInt(rows.length)} linhas, até 14 colunas</span></div>`;
  }

  function previewHtml(t) {
    const k = S.edit.kind;
    if (k === 'list') return listPreview(S.edit.id);
    if (isAdm(k)) return '';
    if (k === 'supp') { const f = objFor('supp', t); return f ? `<div class="pv-head"><h3>Dados com os valores trazidos</h3><span>${esc(f.source)}</span></div>${rawPreview(t, f.source, A.suppKey(f, (f.bring || [])[0] || ''))}` : ''; }
    if (k === 'view') {
      const v = curView(t);
      if (!v) return '';
      const d = S.data[t.id];
      const note = !d ? 'Carregando dados…' : !(d.sources || []).length ? 'Sem dados ainda: a tabela aparece vazia até o primeiro envio.' : v.published ? 'É assim que o leitor vê esta tabela.' : 'Rascunho: os leitores ainda não veem esta tabela.';
      const tip = ['charts', 'compare', 'owners'].includes(v.type) ? '' : '<p class="pv-tip"><b>Edite direto na tabela:</b> dois cliques no título renomeia a coluna; botão direito abre formato, ordem, destaques e mais; arraste o título para mudar a ordem; puxe a borda do título para mudar a largura.</p>';
      return `<div class="pv-head"><h3>Prévia</h3><span>${esc(note)}</span></div>${tip}${A.viewShell(t, v, true)}`;
    }
    if (k === 'calc') { const c = objFor('calc', t); return c ? `<div class="pv-head"><h3>Dados com a coluna calculada</h3><span>${esc(c.source)}</span></div>${rawPreview(t, c.source, 'c:' + c.id)}` : ''; }
    if (k === 'manual') { const m = objFor('manual', t); return m ? `<div class="pv-head"><h3>Dados</h3><span>${esc(m.source)}</span></div>${rawPreview(t, m.source, 'm:' + m.id)}` : ''; }
    const s = t.defaultSource || A.sourcesOf(t)[0];
    return `<div class="pv-head"><h3>Dados brutos</h3><span>${esc(s || '')}</span></div>${s ? rawPreview(t, s) : ''}`;
  }

  function render(t) {
    primeUndo();
    // o endereço do site vai para a configuração, para os e-mails automáticos (lembretes) terem o link
    const here = location.origin + location.pathname;
    if (/^https?:/.test(location.href) && !A.A.isLocal && S.cfg.settings && S.cfg.settings.siteUrl !== here) { S.cfg.settings.siteUrl = here; A.dirty(); }
    if (S.edit.kind === 'settings') S.edit = { kind: 'report', id: null };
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
        <div class="dev${S.edit.kind === 'list' ? ' wide-ed' : ''}${isAdm(S.edit.kind) ? ' adm-on' : ''}${navMin() ? ' nav-min' : ''}">
          <aside class="dev-nav" id="dev-nav">${nav(t)}</aside>
          <section class="dev-ed" id="dev-ed">${editorHtml(t)}</section>
          <section class="dev-pv" id="dev-pv">${previewHtml(t)}</section>
        </div>
      </div>`;
    if (sameTarget) $('#dev-ed').scrollTop = prevScroll;
    paintPreviewData(t);
    if (S.edit.kind === 'backup') bkWire();
    if (!HEALTH && !A.A.isLocal) setTimeout(() => loadHealth(), 1500);
    paintAccDot(); peekAccess();
  }
  function editorHtml(t) {
    const k = S.edit.kind;
    if (k === 'view') return edView(t, curView(t));
    if (k === 'calc') return edCalc(t, objFor('calc', t));
    if (k === 'manual') return edManual(t, objFor('manual', t));
    if (k === 'report' || k === 'settings') return edReport(t);
    if (k === 'mail') return edMail(t);
    if (k === 'health') return edHealth();
    if (k === 'backup') return edBackup();
    if (k === 'history') return edHistory(t);
    if (k === 'prefs') return edPrefs();
    if (k === 'supp') return edSupp(t, objFor('supp', t));
    if (k === 'list') return edList(S.edit.id);
    if (k === 'access') return edAccess();
    if (k === 'activity') return edActivity();
    return edFile(t);
  }
  function paintPreviewData(t) { if (S.edit.kind === 'view') { const v = curView(t); if (v) A.fillView(t, v); } }
  function rerenderEditor(t) {
    const ed = $('#dev-ed'); if (!ed) return render(t);
    const st = ed.scrollTop; ed.innerHTML = editorHtml(t); ed.scrollTop = st;
    if (S.edit.kind === 'backup') bkWire();
  }
  function rerenderNav(t) { const n = $('#dev-nav'); if (n) n.innerHTML = nav(t); paintAccDot(); }
  function navMin() { if (S.ui.navMin === undefined) S.ui.navMin = A.A.LS.get('razao.navmin') === '1'; return S.ui.navMin; }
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
      const h2 = $('#dev-ed .ed-head h2'); if (h2 && (el.dataset.bind === 'name' || el.dataset.bind === 'label')) h2.textContent = el.value || 'Sem nome';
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
    if (e.target.dataset.act === 'act-q') {
      S.ui.actQ = e.target.value; clearTimeout(window.__actT);
      window.__actT = setTimeout(() => { rerenderEditor(A.T()); const i = $('[data-act=act-q]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
      return;
    }
    if (e.target.dataset.act === 'xf-search') {
      const q = e.target.value.trim().toLowerCase();
      $$('.xf-list .xf').forEach(li => { li.hidden = q && !li.textContent.toLowerCase().includes(q); });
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
    if (el.dataset.act === 'xf-toggle') {
      const v = curView(t); if (!v) return;
      const key = el.dataset.key, c = A.columnsOf(t, v.source).find(x => x.key === key) || { type: 'text' };
      if (v.type === 'list') {
        if (el.checked) putInto(t, v, 'lcols', { key });
        else { v.columns = v.columns.filter(x => x.col !== key); v.filters = v.filters.filter(f => f.col !== key); }
        return afterChange(t);
      }
      if (el.checked) putInto(t, v, c.type === 'number' ? 'values' : 'rows', { key });
      else {
        v.pivot.rows = v.pivot.rows.filter(k => k !== key);
        if (v.pivot.colDim === key) v.pivot.colDim = '';
        v.pivot.measures = v.pivot.measures.filter(m => m.col !== key);
        v.filters = v.filters.filter(f => f.col !== key);
        v.pivot.attrs = (v.pivot.attrs || []).filter(a => a.col !== key);
      }
      return afterChange(t);
    }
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
      det.querySelector('summary').textContent = arr.length ? `${arr.length} escolhido(s): ${arr.slice(0, 3).map(x => x || E.EMPTY_LABEL).join(', ')}${arr.length > 3 ? '…' : ''}` : 'Escolher valores';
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
      case 'ed': S.edit = { kind: el.dataset.kind, id: el.dataset.id || null }; if (S.edit.kind === 'access') { ACC = null; accPrev = null; } if (S.edit.kind === 'activity') ACT = null; if (S.edit.kind === 'mail') REM = null; if (S.edit.kind === 'health') HEALTH = null; render(t); break;
      case 'health-reload': HEALTH = null; render(t); break;
      case 'hx-del': {
        const ids = el.dataset.ids.split(',').filter(Boolean);
        const h = A.S.hist[t.id], es = (h.entries || []).filter(e => ids.includes(e.id));
        if (!es.length || HX.busy) return;
        const d = new Date(es[0].uploadedAt).toLocaleDateString('pt-BR');
        const live = (A.S.live[t.id] || A.S.data[t.id] || {}).meta;
        const hasLive = live && es.some(e => e.uploadedAt === live.uploadedAt);
        const msg = (es.length > 1 ? `Excluir do histórico os ${es.length} reports de ${d}` : `Excluir do histórico o report de ${d} (${es[0].fileName})`) +
          `? Isso não pode ser desfeito.${hasLive ? ' O report que está valendo agora continua na página; ele só sai do histórico.' : ''}`;
        if (!(await A.confirmDlg(msg, el.dataset.day ? 'Excluir o dia' : 'Excluir', true))) return;
        HX.busy = true; rerenderEditor(t);
        try { const n = await window.Hist.remove(t, ids); A.toast(n > 1 ? `${n} reports excluídos do histórico.` : 'Report excluído do histórico.'); }
        catch (x) { A.toast('Não consegui excluir: ' + x.message, true); await window.Hist.list(t, true); }
        HX.busy = false; rerenderEditor(t);
        break;
      }
      case 'bk-down': bkFile(); break;
      case 'bk-cancel': BK = null; rerenderEditor(t); break;
      case 'bk-apply': {
        if (!BK) return;
        if (!(await A.confirmDlg('Substituir toda a configuração atual pela desta cópia? Você pode baixar uma cópia da configuração atual antes, por segurança.', 'Restaurar cópia', true))) return;
        const c = BK; BK = null; applyConfig(c); A.toast('Configuração restaurada.'); break;
      }
      case 'ntf-open-t': {
        const id = el.dataset.t;
        if (id !== A.S.tid) { A.S.tid = id; A.A.LS.set('razao.tracker', id); history.replaceState(null, '', '#' + id); A.render(); }
        if (window.Notify) window.Notify.click('ntf-open', el);
        break;
      }
      case 'act-reload': ACT = null; render(t); break;
      case 'act-kind': S.ui.actKind = el.dataset.k; rerenderEditor(t); break;
      case 'rem-setup': {
        el.disabled = true; el.textContent = 'Ativando…';
        try { await A.A.reminderSetup(); REM = null; A.toast('Lembretes ativados.'); } catch (e) { A.toast(/permission|autoriz|authoriz/i.test(e.message) ? 'O Apps Script pediu autorização: abra o editor do Apps Script e rode a função setupReminders uma vez.' : 'Não consegui ativar: ' + e.message, true); }
        rerenderEditor(t); break;
      }
      case 'rem-test': {
        el.disabled = true; el.textContent = 'Enviando…';
        try { if (A.saveNow) await A.saveNow(); const r = await A.A.reminderTest(el.dataset.t || t.id); A.toast('Lembrete de teste enviado para ' + (r.to || []).join(', ') + '.'); } catch (e) { A.toast('Não consegui enviar: ' + e.message, true); }
        el.disabled = false; el.textContent = 'Mandar um lembrete de teste agora'; break;
      }
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'nav-min': S.ui.navMin = !navMin(); A.A.LS.set('razao.navmin', S.ui.navMin ? '1' : ''); render(t); break;
      case 'dt-jump': { const x = $('#dt-' + el.dataset.id); if (x) { if (x.tagName === 'DETAILS') x.open = true; x.scrollIntoView({ behavior: 'smooth', block: 'start' }); } break; }
      case 'ed-mode': S.ui.edMode = el.dataset.m; A.A.LS.set('razao.edmode', S.ui.edMode); rerenderEditor(t); break;
      case 'to-pivot': {
        const v = curView(t); v.type = 'pivot';
        if (!v.pivot.rows.length) { const c = A.columnsOf(t, v.source).find(c => c.type === 'text'); if (c) v.pivot.rows = [c.key]; }
        render(t); A.dirty(); break;
      }
      case 'xc-menu': { const v = curView(t); if (v) chipMenu(t, v, el.dataset.zone, +el.dataset.i, el); break; }
      case 'xc-filter': { const v = curView(t); if (v) filterPop(t, v, +el.dataset.i, el); break; }
      case 'new-view': {
        const v = A.normView({}, t);
        v.columns = A.columnsOf(t, v.source).filter(c => c.kind === 'raw').slice(0, 6).map(c => ({ col: c.key }));
        if (S.ui.edMode === 'excel') { v.type = 'pivot'; v.name = 'Nova tabela dinâmica'; v.pivot.rows = []; v.pivot.measures = []; v.pivot.layout = 'flat'; }
        t.views.push(v); S.edit = { kind: 'view', id: v.id }; render(t); A.dirty(); break;
      }
      case 'dup-view': {
        const v = curView(t), c = JSON.parse(JSON.stringify(v));
        c.id = A.uid(); c.name = v.name + ' (cópia)'; c.published = false;
        t.views.splice(t.views.indexOf(v) + 1, 0, c); S.edit.id = c.id; render(t); A.dirty(); break;
      }
      case 'del-view': {
        const v = curView(t);
        if (!(await A.confirmDlg('Excluir a tabela "' + v.name + '"?', 'Excluir tabela', true))) return;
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
        const c = { id: A.uid(), label: 'Nova coluna', source: src, type: 'days', col: '', ref: 'upload' };
        t.calcColumns.push(c); S.edit = { kind: 'calc', id: c.id }; render(t); A.dirty(); break;
      }
      case 'del-calc': {
        const c = objFor('calc', t);
        if (!(await A.confirmDlg('Excluir a coluna calculada "' + c.label + '"? Tabelas que a usam vão perder essa coluna.', 'Excluir coluna', true))) return;
        t.calcColumns.splice(t.calcColumns.indexOf(c), 1); S.edit = { kind: 'file', id: null }; render(t); A.dirty(); break;
      }
      case 'new-manual': {
        const src = t.defaultSource || A.sourcesOf(t)[0];
        const cols = A.columnsOf(t, src).filter(c => c.kind === 'raw');
        const key = (cols.find(c => /reference|number|id$/i.test(c.key)) || cols[0] || {}).key || '';
        const m = { id: A.uid(), label: 'Nova coluna', source: src, keyColumn: key, type: 'text', options: '' };
        t.manualColumns.push(m); S.edit = { kind: 'manual', id: m.id }; render(t); A.dirty(); break;
      }
      case 'del-manual': {
        const m = objFor('manual', t);
        if (!(await A.confirmDlg('Excluir a coluna manual "' + m.label + '"? O que já foi digitado fica guardado na aba _notas.', 'Excluir coluna', true))) return;
        t.manualColumns.splice(t.manualColumns.indexOf(m), 1); S.edit = { kind: 'file', id: null }; render(t); A.dirty(); break;
      }
      case 'export-config': {
        A.modal(`<div class="m-head"><h2>Configuração atual</h2><button class="x" data-act="modal-close" aria-label="Fechar">×</button></div>
          <p class="m-sub">Copie e guarde este texto num lugar seguro.</p>
          <textarea class="code" id="cfg-out" readonly rows="16">${esc(JSON.stringify(S.cfg, null, 2))}</textarea>
          <div class="m-actions"><button class="btn primary" data-act="copy-cfg">Copiar</button></div>`, { wide: true });
        break;
      }
      case 'copy-cfg': {
        const ta = $('#cfg-out');
        try { await navigator.clipboard.writeText(ta.value); A.toast('Configuração copiada.'); }
        catch (e) { ta.select(); A.toast('Selecionei o texto; use Ctrl+C para copiar.'); }
        break;
      }
      case 'import-config': {
        A.modal(`<div class="m-head"><h2>Colar configuração</h2><button class="x" data-act="modal-close" aria-label="Fechar">×</button></div>
          <p class="m-sub">Isto substitui todas as tabelas e colunas dos dois trackers. Os dados enviados não mudam.</p>
          <textarea class="code" id="cfg-in" rows="14" placeholder="Cole aqui o texto copiado em Ver configuração"></textarea>
          <p class="err" id="cfg-err" hidden></p>
          <div class="m-actions"><button class="btn" data-act="modal-close">Cancelar</button><button class="btn danger" data-act="apply-cfg">Substituir configuração</button></div>`, { wide: true });
        break;
      }
      case 'apply-cfg': {
        try {
          const c = JSON.parse($('#cfg-in').value);
          if (!c || !Array.isArray(c.trackers) || !c.trackers.length) throw new Error('O texto não tem a lista de trackers.');
          S.cfg = c; A.S.cfg = c;
          window.App.S.cfg = c;
          // normaliza usando a mesma rotina da carga
          c.trackers.forEach(tr => { tr.views = tr.views || []; tr.calcColumns = tr.calcColumns || []; tr.manualColumns = tr.manualColumns || []; tr.schema = tr.schema || {}; tr.typeOverrides = tr.typeOverrides || {}; tr.views.forEach(v => A.normView(v, tr)); });
          c.settings = c.settings || { locale: 'pt-BR' };
          S.edit = { kind: 'view', id: null };
          A.closeModal(); A.dirty({ now: true }); A.render(); A.toast('Configuração substituída.');
        } catch (e) { const er = $('#cfg-err'); er.hidden = false; er.textContent = 'Texto inválido: ' + e.message; }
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
        if (!window.XLSX) return A.toast('A biblioteca do Excel não carregou.', true);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([L.columns].concat(L.rows)), 'List');
        try { XLSX.writeFile(wb, L.name + '.xlsx'); } catch (e) { A.toast('O navegador bloqueou o download.', true); }
        break;
      }
      case 'new-supp': {
        const src = t.defaultSource || A.sourcesOf(t)[0];
        const f = { id: A.uid(), name: 'Novo arquivo', source: src, matchCol: '', fileKey: '', bring: [], columns: [] };
        t.suppFiles.push(f); S.edit = { kind: 'supp', id: f.id }; render(t); A.dirty(); break;
      }
      case 'del-supp': {
        const f = objFor('supp', t);
        if (!(await A.confirmDlg('Excluir o arquivo de apoio "' + f.name + '"? Os valores já trazidos ficam guardados na aba _notes.', 'Excluir', true))) return;
        t.suppFiles.splice(t.suppFiles.indexOf(f), 1); S.edit = { kind: 'file', id: null }; render(t); A.dirty(); break;
      }
      case 'acc-reload': ACC = null; render(t); break;
      case 'acc-dev': {
        const em = el.dataset.email, on = el.checked, me = String(A.A.email || '').toLowerCase();
        const isAdmin = (ACC.admins || []).map(x => x.toLowerCase()).includes(me);
        if (!on && em === me && !isAdmin && !(await A.confirmDlg('Tirar o seu próprio acesso de desenvolvedor? Você deixa de ver o modo Developer assim que sair desta página.', 'Tirar meu acesso', true))) { el.checked = true; return; }
        const devs = (ACC.devs || []).filter(x => x !== em).concat(on ? [em] : []);
        accSave(ACC.emails || [], on ? em + ' agora é desenvolvedor.' : em + ' agora é só leitura.', devs);
        break;
      }
      case 'acc-del': {
        const em = el.dataset.email;
        const me = String(A.A.email || '').toLowerCase();
        const selfLock = em === me && !(ACC.admins || []).map(x => x.toLowerCase()).includes(me);
        if (!(await A.confirmDlg(selfLock ? 'Este é o seu próprio e-mail. Ao remover, você é desconectado e perde o acesso até um admin te adicionar de novo. Continuar?' : 'Remover o acesso de ' + em + '? A pessoa é desconectada na hora.', 'Remover acesso', true))) return;
        accSave((ACC.emails || []).filter(x => x !== em), em + ' não tem mais acesso.'); break;
      }
      case 'acc-revoke': {
        try { ACC = await A.A.revokeEmail(el.dataset.email); A.toast(el.dataset.email + ' foi desconectado de todos os lugares.'); } catch (e) { A.toast(e.message, true); }
        render(t); break;
      }
      case 'logout':
        if (!A.A.isLocal) { A.A.setDevKey(''); S.devOk = false; }
        A.setMode('view'); break;
    }
  }

  // ================= desfazer (Ctrl+Z) =================
  // Guarda uma cópia da configuração antes de cada alteração feita no modo Developer.
  const undoStack = [], redoStack = [];
  let lastCfg = null, lastPush = 0;
  const rawDirty = A.dirty;
  A.dirty = function (o) {
    if (S.cfg) {
      const cur = JSON.stringify(S.cfg);
      if (lastCfg !== null && cur !== lastCfg) {
        const now = Date.now();
        if (now - lastPush > 900) { undoStack.push(lastCfg); if (undoStack.length > 60) undoStack.shift(); }
        lastPush = now; redoStack.length = 0;
      }
      lastCfg = cur;
    }
    const b = $('[data-act=undo]'); if (b) b.disabled = !undoStack.length;
    const r = $('[data-act=redo]'); if (r) r.disabled = !redoStack.length;
    return rawDirty.call(A, o);
  };
  function primeUndo() { if (lastCfg === null && S.cfg) lastCfg = JSON.stringify(S.cfg); }
  function restoreCfg(json) {
    S.cfg = JSON.parse(json); lastCfg = json; lastPush = 0;
    S.listV = (S.listV || 0) + 1;
    rawDirty.call(A);
    A.render();
  }
  function undo() {
    if (!undoStack.length) return A.toast('Nada para desfazer.');
    redoStack.push(JSON.stringify(S.cfg));
    restoreCfg(undoStack.pop());
    A.toast('Alteração desfeita.');
  }
  function redo() {
    if (!redoStack.length) return A.toast('Nada para refazer.');
    undoStack.push(JSON.stringify(S.cfg));
    restoreCfg(redoStack.pop());
    A.toast('Alteração refeita.');
  }
  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase(), isRedo = k === 'y' || (k === 'z' && e.shiftKey), isUndo = k === 'z' && !e.shiftKey;
    if (!isUndo && !isRedo) return;
    if (!A.isDev() || $('.modal-bg, .modal')) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    e.preventDefault(); if (isRedo) redo(); else undo();
  });

  window.Editor = { peekAccess, paintAccDot, accNew, render, click, undo, primeUndo, _: { curView, refreshPreview, rerenderEditor, rerenderNav, fmtOpts, TONES, afterChange: t => afterChange(t) } };
})();
