/* AME Ledger — animação curta na tela de entrada: como tirar o e-mail do código do lixo eletrônico (Junk Email).
   Uma janela de e-mail no estilo do Outlook: o cursor abre Junk Email, clica com o botão direito na mensagem,
   desce até Junk > Not Junk e confirma "Always trust" + OK.
   Um quadrado de destaque acompanha o cursor e marca onde clicar. Com "reduzir animações" ligado, mostra os passos parados. */
(function () {
  'use strict';
  const STEPS = [
    'Open the Junk Email folder',
    'Right-click the message from AME Ledger',
    'Go down to Junk, then click Not Junk',
    'Tick "Always trust" and click OK',
    'Done: the next codes arrive in your Inbox',
  ];
  const MENU = ['Copy', 'Quick Print', 'Reply', 'Reply All', 'Forward', 'Mark as Unread', 'Categorize', 'Follow Up', 'Move', 'Junk', 'Delete'];
  const SUB = ['Block Sender', 'Never Block Sender', "Never Block Sender's Domain", 'Not Junk', 'Junk E-mail Options…'];
  const ARROW = ['Categorize', 'Follow Up', 'Move', 'Junk'];

  function html() {
    return `<figure class="jd" aria-labelledby="jd-cap-sr">
      <figcaption id="jd-cap-sr" class="sr-only">If the code went to Junk Email: open the Junk Email folder, right-click the message from AME Ledger, choose Junk and then Not Junk, tick Always trust e-mail from AME Ledger and click OK. The next codes will arrive in your Inbox.</figcaption>
      <div class="jd-win" aria-hidden="true">
        <div class="jd-top"><i></i><i></i><i></i><span class="jd-search">Search</span></div>
        <div class="jd-body">
          <ul class="jd-folders">
            <li class="jd-f on" data-f="inbox"><span>Inbox</span><b class="jd-cnt">3</b></li>
            <li class="jd-f" data-f="junk"><span>Junk Email</span><b class="jd-jcnt">1</b></li>
            <li class="jd-f"><span>Sent Items</span></li>
            <li class="jd-f"><span>Archive</span></li>
          </ul>
          <div class="jd-main">
            <div class="jd-list jd-inbox">
              <div class="jd-row ph"><i></i><em></em></div><div class="jd-row ph"><i></i><em></em></div><div class="jd-row ph"><i></i><em></em></div>
            </div>
            <div class="jd-list jd-junk">
              <div class="jd-row jd-msg"><b>AME Ledger</b><span>Your AME Ledger sign-in code</span></div>
            </div>
          </div>
        </div>
        <ul class="jd-menu">${MENU.map(m => `<li data-m="${m}"${m === 'Delete' || m === 'Copy' ? ' class="sep-' + (m === 'Copy' ? 'a' : 'b') + '"' : ''}><span>${m}</span>${ARROW.includes(m) ? '<i>›</i>' : ''}</li>`).join('')}</ul>
        <ul class="jd-sub">${SUB.map(m => `<li data-s="${m}"><span>${m}</span></li>`).join('')}</ul>
        <div class="jd-dlg">
          <div class="jd-dh">Mark as Not Junk</div>
          <p>This message will be moved back into the Inbox folder.</p>
          <label><span class="jd-box"></span>Always trust e-mail from "AME Ledger"</label>
          <div class="jd-db"><span class="jd-ok">OK</span><span>Cancel</span></div>
        </div>
        <div class="jd-focus"></div>
        <div class="jd-cur"><svg viewBox="0 0 20 24" width="18" height="22"><path d="M2 1.5v17.2l4.4-4.1 2.9 6.8 3.1-1.3-2.9-6.7h6.1z" fill="#000" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg><span class="jd-ring"></span></div>
        <div class="jd-toast">Moved to Inbox</div>
      </div>
      <p class="jd-cap" aria-hidden="true"><span class="jd-n">1</span><span class="jd-t">${STEPS[0]}</span></p>
    </figure>`;
  }

  /** Liga a animação dentro de root (o elemento que recebeu html()). Devolve uma função para parar. */
  function start(root) {
    const fig = root.querySelector('.jd'); if (!fig) return () => {};
    const win = fig.querySelector('.jd-win'), cur = fig.querySelector('.jd-cur'), focus = fig.querySelector('.jd-focus');
    const q = s => fig.querySelector(s);
    const menu = q('.jd-menu'), sub = q('.jd-sub'), dlg = q('.jd-dlg');
    const still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let timers = [], alive = true;
    const at = (ms, fn) => timers.push(setTimeout(() => { if (alive && fig.isConnected) fn(); }, ms));
    const last = STEPS.length - 1;
    const cap = i => { q('.jd-n').textContent = i < last ? i + 1 : '✓'; q('.jd-t').textContent = STEPS[i]; q('.jd-cap').classList.toggle('done', i === last); };
    const spot = el => { const w = win.getBoundingClientRect(), r = el.getBoundingClientRect(); return { x: r.left - w.left, y: r.top - w.top, w: r.width, h: r.height }; };
    const moveTo = (el, dx, dy, fast) => { const s = spot(el); cur.classList.toggle('fast', !!fast); cur.style.transform = `translate(${s.x + s.w * (dx === undefined ? 0.5 : dx)}px, ${s.y + s.h * (dy === undefined ? 0.55 : dy)}px)`; };
    const frame = el => { if (!el) { focus.classList.remove('on'); return; } const s = spot(el), p = 2; focus.style.transform = `translate(${s.x - p}px, ${s.y - p}px)`; focus.style.width = s.w + 2 * p + 'px'; focus.style.height = s.h + 2 * p + 'px'; focus.classList.add('on'); };
    const click = () => { cur.classList.remove('click'); void cur.offsetWidth; cur.classList.add('click'); };
    const hover = (list, el) => { list.querySelectorAll('li').forEach(li => li.classList.toggle('hl', li === el)); };
    function reset() {
      fig.className = 'jd';
      q('[data-f=inbox]').classList.add('on'); q('[data-f=junk]').classList.remove('on');
      q('.jd-cnt').textContent = '3'; q('.jd-jcnt').hidden = false;
      hover(menu, null); hover(sub, null);
      focus.classList.remove('on');
      const w = win.getBoundingClientRect();
      cur.style.transition = 'none';
      cur.style.transform = `translate(${w.width * 0.8}px, ${w.height * 0.85}px)`;
      void cur.offsetWidth; cur.style.transition = '';
      cap(0);
    }
    // posiciona o menu de contexto onde o cursor clicou, e o submenu ao lado do item Junk
    function placeMenus() {
      const m = spot(q('.jd-msg')), W = win.clientWidth, H = win.clientHeight;
      const mx = Math.max(4, Math.min(m.x + m.w * 0.3, W - menu.offsetWidth - sub.offsetWidth + 10));
      const my = Math.max(4, Math.min(m.y + m.h * 0.5, H - menu.offsetHeight - 4)); // como num menu de verdade: sobe se não couber
      menu.style.left = mx + 'px'; menu.style.top = my + 'px';
      const j = q('[data-m=Junk]');
      sub.style.left = (mx + menu.offsetWidth - 4) + 'px';
      sub.style.top = Math.max(4, Math.min(my + j.offsetTop - 3, H - sub.offsetHeight - 4)) + 'px';
    }
    function run() {
      reset();
      // 1. pasta Junk Email
      at(500, () => { moveTo(q('[data-f=junk]'), 0.42); frame(q('[data-f=junk]')); });
      at(1500, () => { click(); q('[data-f=inbox]').classList.remove('on'); q('[data-f=junk]').classList.add('on'); fig.classList.add('s-junk'); });
      // 2. botão direito na mensagem
      at(2300, () => { cap(1); moveTo(q('.jd-msg'), 0.35); frame(q('.jd-msg')); });
      at(3300, () => { click(); fig.classList.add('s-sel', 's-menu'); placeMenus(); frame(null); });
      // 3. descer pelo menu até Junk, depois Not Junk
      at(3900, () => cap(2));
      const order = ['Reply', 'Forward', 'Categorize', 'Move', 'Junk'];
      order.forEach((m, i) => at(4000 + i * 330, () => { const li = q(`[data-m="${m}"]`); moveTo(li, 0.3, 0.55, true); hover(menu, li); if (m === 'Junk') frame(li); }));
      at(5700, () => fig.classList.add('s-sub'));
      at(6100, () => { const li = q('[data-s="Not Junk"]'); moveTo(li, 0.25, 0.55); hover(sub, li); frame(li); });
      at(7100, () => { click(); });
      at(7350, () => { fig.classList.remove('s-menu', 's-sub'); frame(null); fig.classList.add('s-dlg'); });
      // 4. Always trust + OK
      at(7700, () => { cap(3); moveTo(q('.jd-box'), 0.5, 0.55); frame(q('.jd-dlg label')); });
      at(8650, () => { click(); fig.classList.add('s-trust'); });
      at(9050, () => { moveTo(q('.jd-ok'), 0.5, 0.6); frame(q('.jd-ok')); });
      at(9950, () => { click(); });
      at(10150, () => { fig.classList.remove('s-dlg'); fig.classList.add('s-done'); q('.jd-jcnt').hidden = true; frame(null); });
      at(10650, () => { q('.jd-cnt').textContent = '4'; q('[data-f=inbox]').classList.add('bump'); cap(4); });
      at(11250, () => q('[data-f=inbox]').classList.remove('bump'));
      at(13200, () => fig.classList.add('s-fade'));
      at(13800, run);
    }
    if (still) {
      // sem animação: a mensagem com o menu aberto em Junk > Not Junk e os passos escritos
      fig.classList.add('s-junk', 's-sel', 's-menu', 's-sub', 'still');
      requestAnimationFrame(() => { placeMenus(); hover(menu, q('[data-m=Junk]')); hover(sub, q('[data-s="Not Junk"]')); });
      q('.jd-cap').innerHTML = STEPS.slice(0, last).map((s2, i) => `<span class="jd-n">${i + 1}</span><span class="jd-t">${s2}</span>`).join('');
      return () => {};
    }
    requestAnimationFrame(() => requestAnimationFrame(run));
    return () => { alive = false; timers.forEach(clearTimeout); timers = []; };
  }

  window.JunkDemo = { html, start };
})();
