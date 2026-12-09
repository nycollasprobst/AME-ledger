/* AME Ledger — "report ready" e-mail.
   After a new file goes in, the developer can tell the reader (e.g. the manager) that the tracker is ready.
   The message is built here, previewed live and sent by the Apps Script from the owner's account.
   The Apps Script only accepts company addresses as recipients. */
(function () {
  'use strict';
  // logo do AME Ledger (PNG 48x48), o mesmo do Code.gs; vai embutido no e-mail como cid:amelogo
  const LOGO_PNG = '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';
  const A = window.App, E = window.Engine, API = window.API;
  const { S, esc, $ } = A;

  const cfgOf = t => (t.notify = t.notify || { to: '', cc: '', note: '' });
  const splitList = s => String(s || '').split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
  const emailRe = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  const live = t => S.live[t.id] || S.data[t.id];
  const siteUrl = t => location.origin + location.pathname + '#' + t.id;
  const longDate = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); };
  const shortDate = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
  const time = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
  const ptDateTime = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };

  /** Figures for the message: the headline figures of each published table, in English formatting. */
  function figures(t) {
    if (!window.Hist || !window.Hist.summary) return [];
    let s = [];
    try { const keep = S.data[t.id]; S.data[t.id] = live(t); s = window.Hist.summary(t); S.data[t.id] = keep; } catch (e) { s = []; }
    return s.map(x => ({ view: x.view, label: x.label, value: E.format(x.value, x.fmt, 'number', 'en-US') }));
  }

  // ---------- the e-mail ----------
  function build(t, o) {
    const d = live(t), meta = (d && d.meta) || {};
    const subject = `${t.name} is ready to view (${shortDate(meta.uploadedAt)})`;
    const font = "font-family:'Segoe UI',Arial,Helvetica,sans-serif;";
    const figs = o.figs ? figures(t) : [];
    let figRows = '', lastView = null;
    figs.forEach(f => {
      if (f.view !== lastView) {
        figRows += `<tr><td colspan="2" style="padding:14px 0 6px;${font}font-size:12px;font-weight:700;color:#000000;border-bottom:2px solid #000000;">${esc(f.view)}</td></tr>`;
        lastView = f.view;
      }
      figRows += `<tr><td style="padding:8px 0;${font}font-size:14px;color:#434c54;border-bottom:1px solid #e2e6e9;">${esc(f.label)}</td><td align="right" style="padding:8px 0;${font}font-size:15px;font-weight:700;color:#000000;border-bottom:1px solid #e2e6e9;white-space:nowrap;">${esc(f.value)}</td></tr>`;
    });
    const note = String(o.note || '').trim();
    const sender = o.fromName ? esc(o.fromName) : esc(A.A.email || '');
    const card =
      '<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:560px;max-width:100%;background:#ffffff;border:1px solid #d5dbe0;border-collapse:collapse;">' +
        `<tr><td style="background:#000000;padding:18px 30px;${font}font-size:17px;font-weight:700;color:#ffffff;letter-spacing:-0.2px;"><img src="cid:amelogo" width="22" height="22" alt="" style="display:inline-block;width:22px;height:22px;vertical-align:-5px;border:0;margin-right:10px;">AME Ledger</td></tr>` +
        `<tr><td style="padding:30px 30px 6px;${font}color:#000000;">` +
          `<p style="margin:0 0 4px;font-size:13px;color:#434c54;">${esc(t.cadence || '')}${t.cadence ? ' report' : 'Report'}</p>` +
          `<p style="margin:0 0 10px;font-size:24px;line-height:30px;font-weight:700;">${esc(t.name)} is ready</p>` +
          `<p style="margin:0;font-size:15px;line-height:23px;color:#434c54;">The ${esc(t.name)} tracker was updated on <b style="color:#000000;">${esc(longDate(meta.uploadedAt))}</b> at ${esc(time(meta.uploadedAt))} and is ready to view.</p>` +
        '</td></tr>' +
        (note ? `<tr><td style="padding:18px 30px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-left:4px solid #000000;background:#f4f6f7;padding:12px 16px;${font}font-size:14px;line-height:21px;color:#000000;">${esc(note).replace(/\n/g, '<br>')}</td></tr></table></td></tr>` : '') +
        (figRows ? `<tr><td style="padding:12px 30px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${figRows}</table></td></tr>` : '') +
        `<tr><td style="padding:26px 30px 8px;"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#000000;padding:13px 24px;"><a href="${esc(siteUrl(t))}" style="${font}font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;">Open ${esc(t.name)}</a></td></tr></table></td></tr>` +
        `<tr><td style="padding:6px 30px 26px;${font}font-size:13px;line-height:20px;color:#6b747c;">Sign in with your company e-mail. A one-time code is sent to your inbox.</td></tr>` +
        (o.paste ? '' : `<tr><td style="border-top:1px solid #e2e6e9;padding:16px 30px;${font}font-size:12px;line-height:18px;color:#6b747c;">Sent by ${sender} from AME Ledger. Reply to this e-mail to reach them.</td></tr>`) +
      '</table>';
    const html = '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#eef1f3;">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f3;"><tr><td align="center" style="padding:32px 12px;">' + card +
      '</td></tr></table></body></html>';
    const text = [
      `${t.name} is ready`, '',
      `The ${t.name} tracker was updated on ${longDate(meta.uploadedAt)} at ${time(meta.uploadedAt)} and is ready to view.`,
      note ? '\n' + note : '',
      figs.length ? '\n' + figs.map(f => `${f.view}: ${f.label}: ${f.value}`).join('\n') : '',
      '', `Open ${t.name}: ${siteUrl(t)}`, '', `Sent by ${o.fromName || A.A.email || ''} from AME Ledger.`
    ].join('\n');
    return { subject, html, text, card };
  }

  // ---------- e-mail file (.eml) that opens in Outlook as a new, unsent message ----------
  function b64(str) {
    const u8 = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(bin).replace(/.{1,76}/g, '$&\r\n');
  }
  const hdr = s => /^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + b64(s).replace(/\r\n/g, '') + '?=';
  function eml(t, o, m) {
    const bd = 'ameledger-' + Date.now().toString(36);
    const lines = [
      'X-Unsent: 1',
      'To: ' + o.to.join(', '),
      o.cc.length ? 'Cc: ' + o.cc.join(', ') : null,
      'Subject: ' + hdr(m.subject),
      'MIME-Version: 1.0',
      'Content-Type: multipart/related; type="multipart/alternative"; boundary="' + bd + 'r"',
      '',
      '--' + bd + 'r',
      'Content-Type: multipart/alternative; boundary="' + bd + '"',
      '',
      '--' + bd,
      'Content-Type: text/plain; charset="utf-8"',
      'Content-Transfer-Encoding: base64',
      '',
      b64(m.text),
      '--' + bd,
      'Content-Type: text/html; charset="utf-8"',
      'Content-Transfer-Encoding: base64',
      '',
      b64(m.html),
      '--' + bd + '--',
      '',
      // logo no cabeçalho do e-mail (imagem embutida, referenciada como cid:amelogo)
      '--' + bd + 'r',
      'Content-Type: image/png; name="ame-ledger.png"',
      'Content-Transfer-Encoding: base64',
      'Content-ID: <amelogo>',
      'Content-Disposition: inline; filename="ame-ledger.png"',
      '',
      LOGO_PNG.replace(/(.{76})/g, '$1\r\n'),
      '--' + bd + 'r--',
      ''
    ].filter(x => x !== null).join('\r\n');
    const d = new Date(live(t).meta.uploadedAt), p = n => String(n).padStart(2, '0');
    const name = `${t.name} is ready ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.eml`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines], { type: 'message/rfc822' }));
    a.download = name; a.style.display = 'none';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return name;
  }

  // ---------- the box under the tracker title (Developer only) ----------
  function needsNotice(t) {
    const d = live(t), n = cfgOf(t);
    if (!d || !d.meta || !d.meta.uploadedAt || !(d.sources || []).length) return false;
    return !n.last || n.last.uploadedAt !== d.meta.uploadedAt;
  }
  function box(t) {
    if (!A.isDev() || S.snap[t.id]) return '';
    const d = live(t), n = cfgOf(t);
    if (!d || !d.meta) return '';
    if (needsNotice(t)) {
      return `
      <div class="upd ntf" role="status">
        <svg class="ntf-ic" viewBox="0 0 24 18" aria-hidden="true"><rect x="1" y="1" width="22" height="16" rx="1.5"/><path d="M2 2.5l10 7.5 10-7.5"/></svg>
        <div class="upd-t">
          <strong>${esc(t.name)} atualizado ${esc(ptDateTime(d.meta.uploadedAt))}. Avisar por e-mail que está pronto?</strong>
          <span>${n.to ? `O aviso vai para ${esc(splitList(n.to).join(', '))}${n.cc ? ', com cópia para ' + esc(splitList(n.cc).join(', ')) : ''}. Você vê o e-mail antes de enviar.` : 'Escolha quem recebe e veja o e-mail antes de enviar.'}</span>
        </div>
        <button class="btn ghost sm" data-act="ntf-skip">Agora não</button>
        <button class="btn primary sm" data-act="ntf-open">Preparar e-mail</button>
      </div>`;
    }
    if (n.last && n.last.sentAt) {
      return `<p class="ntf-done">Aviso ${n.last.via === 'outlook' ? 'preparado para o Outlook' : 'enviado'} ${esc(ptDateTime(n.last.sentAt))} para ${esc((n.last.to || []).join(', '))}. <button class="link" data-act="ntf-open">Enviar de novo</button></p>`;
    }
    return '';
  }

  // ---------- the composer ----------
  function open(t) {
    const n = cfgOf(t);
    const d = live(t);
    if (!d || !d.meta) return A.toast('Envie o arquivo do ' + t.name + ' antes de avisar.', true);
    A.modal(`
      <div class="m-head"><h2>Avisar que o ${esc(t.name)} está pronto</h2><button class="x" data-act="modal-close" aria-label="Fechar">×</button></div>
      <div class="ntf-grid">
        <div class="ntf-form">
          <label class="fld"><span class="fl">Para</span><input type="text" id="ntf-to" value="${esc(n.to || '')}" placeholder="nome@orange.com" autocomplete="off"></label>
          ${!n.to && A.A.email ? `<button class="link sm" data-act="ntf-me">Usar o meu e-mail (${esc(A.A.email)}) para testar</button>` : ''}
          <label class="fld"><span class="fl">Cópia (opcional)</span><input type="text" id="ntf-cc" value="${esc(n.cc || '')}" placeholder="separe vários com vírgula"></label>
          <label class="fld"><span class="fl">Seu nome (aparece no rodapé, só no envio direto)</span><input type="text" id="ntf-from" value="${esc(n.fromName || '')}" placeholder="${esc(A.A.email || 'Nycollas')}"></label>
          <label class="fld"><span class="fl">Recado (opcional, em inglês)</span><textarea id="ntf-note" rows="4" placeholder="Hi, this week's report is up. The main change is…">${esc(n.note || '')}</textarea></label>
          <label class="chk"><input type="checkbox" id="ntf-figs" ${n.figs === false ? '' : 'checked'}> <span>Incluir os números principais de cada tabela</span></label>
          <label class="chk"><input type="checkbox" id="ntf-keep" checked> <span>Lembrar destinatários, nome e recado para a próxima vez</span></label>
          <p class="hint"><b>Abrir no Outlook</b> (recomendado): baixa o e-mail pronto, com a formatação. Você abre, ele aparece como mensagem nova no Outlook e é só clicar em Enviar, pela sua conta da Orange.<br><b>Enviar direto</b>: o AME Ledger envia sozinho, sem abrir nada. Sai da conta do Apps Script, então use depois que a pessoa marcar o primeiro e-mail como "Não é lixo eletrônico".</p>
          <p class="err" id="ntf-err" hidden></p>
        </div>
        <div class="ntf-prev">
          <p class="ntf-subj"><span>Assunto</span><b id="ntf-subject"></b></p>
          <iframe id="ntf-frame" title="Prévia do e-mail" sandbox=""></iframe>
        </div>
      </div>
      <div class="ntf-how" id="ntf-how" hidden>
        <strong>Pronto. O e-mail foi baixado como arquivo.</strong>
        <ol><li>Abra o arquivo <b id="ntf-fname"></b> na barra de downloads do navegador.</li><li>Ele abre no Outlook como mensagem nova, já com destinatário, assunto e formatação.</li><li>Confira e clique em Enviar. Sai da sua conta da Orange.</li></ol>
      </div>
      <div class="m-actions"><button class="btn" data-act="modal-close">Cancelar</button><button class="btn ghost" id="ntf-send">Enviar direto (automático)</button><button class="btn primary" id="ntf-outlook">Abrir no Outlook</button></div>`, { wide: true });
    const read = () => ({ to: splitList($('#ntf-to').value), cc: splitList($('#ntf-cc').value), note: $('#ntf-note').value, figs: $('#ntf-figs').checked, fromName: $('#ntf-from').value.trim() });
    const paint = () => {
      const o = read(), m = build(t, o);
      $('#ntf-subject').textContent = m.subject;
      $('#ntf-frame').srcdoc = m.html.split('cid:amelogo').join('data:image/png;base64,' + LOGO_PNG);
    };
    paint();
    let tm = null;
    ['#ntf-note', '#ntf-from'].forEach(s => $(s).addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(paint, 250); }));
    $('#ntf-figs').addEventListener('change', paint);
    const me = $('[data-act=ntf-me]');
    if (me) me.addEventListener('click', e => { e.preventDefault(); $('#ntf-to').value = A.A.email; me.remove(); });
    const check = o => {
      const err = $('#ntf-err'), bad = o.to.concat(o.cc).filter(x => !emailRe.test(x));
      err.hidden = true;
      if (!o.to.length) { err.hidden = false; err.textContent = 'Coloque pelo menos um destinatário.'; $('#ntf-to').focus(); return false; }
      if (bad.length) { err.hidden = false; err.textContent = 'Endereço inválido: ' + bad.join(', '); return false; }
      return true;
    };
    const remember = (o, via) => {
      if ($('#ntf-keep').checked) { n.to = o.to.join(', '); n.cc = o.cc.join(', '); n.note = o.note; n.fromName = o.fromName; n.figs = o.figs; }
      n.last = { uploadedAt: live(t).meta.uploadedAt, sentAt: new Date().toISOString(), to: o.to, cc: o.cc, via };
      A.dirty({ now: true });
    };
    $('#ntf-outlook').onclick = () => {
      const o = read();
      if (!check(o)) return;
      const m = build(t, Object.assign({}, o, { paste: true }));
      const name = eml(t, o, m);
      remember(o, 'outlook');
      $('#ntf-fname').textContent = name;
      $('#ntf-how').hidden = false;
      $('#ntf-outlook').textContent = 'Baixar de novo';
      $('[data-act=modal-close].btn').textContent = 'Fechar';
      A.render();
    };
    $('#ntf-send').onclick = async () => {
      const o = read(), err = $('#ntf-err');
      const bad = o.to.concat(o.cc).filter(x => !emailRe.test(x));
      err.hidden = true;
      if (!o.to.length) { err.hidden = false; err.textContent = 'Coloque pelo menos um destinatário.'; return $('#ntf-to').focus(); }
      if (bad.length) { err.hidden = false; err.textContent = 'Endereço inválido: ' + bad.join(', '); return; }
      const m = build(t, o);
      const btn = $('#ntf-send'); btn.disabled = true; btn.textContent = 'Enviando…';
      try {
        const r = await API.notify({ to: o.to, cc: o.cc, subject: m.subject, html: m.html, text: m.text, fromName: 'AME Ledger' });
        remember(o, 'script');
        A.closeModal();
        A.toast('E-mail enviado para ' + o.to.join(', ') + '.');
        A.render();
      } catch (e) {
        btn.disabled = false; btn.textContent = 'Tentar de novo';
        err.hidden = false;
        err.textContent = /Unknown action/i.test(e.message) ? 'O Apps Script ainda não tem esta função. Cole o Code.gs novo e implante uma nova versão.' : 'Não consegui enviar: ' + e.message;
      }
    };
  }

  function click(act, el) {
    const t = A.T();
    if (!t) return false;
    if (act === 'ntf-open') { open(t); return true; }
    if (act === 'ntf-skip') {
      const n = cfgOf(t), d = live(t);
      n.last = { uploadedAt: d.meta.uploadedAt, skipped: true };
      A.dirty(); A.render();
      return true;
    }
    return false;
  }

  window.Notify = { box, open, click, build };
})();
