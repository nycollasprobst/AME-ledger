/* Talks to the Apps Script. With no URL configured it runs in "local mode"
   (everything stays in this browser), which is handy for testing before publishing. */
(function () {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const URL_ = (CFG.API_URL || '').trim();
  const LS = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };
  const mem = {};
  const NS = 'razao.local.' + (CFG.DEMO_DATA ? String(CFG.DEMO_DATA).replace(/\W/g, '') + '.' : '');
  const local = {
    get(k) { const v = LS.get(NS + k); return v !== null ? JSON.parse(v) : (k in mem ? mem[k] : null); },
    set(k, v) { mem[k] = v; if (!LS.set(NS + k, JSON.stringify(v))) return false; return true; }
  };

  async function call(method, params, keepalive) {
    if (!URL_) throw new Error('sem_url');
    let res;
    params = Object.assign({ s: API.session || '' }, params);
    if (method === 'GET') {
      const q = new URLSearchParams(params).toString();
      res = await fetch(URL_ + (URL_.includes('?') ? '&' : '?') + q, { method: 'GET', redirect: 'follow' });
    } else {
      res = await fetch(URL_, {
        method: 'POST', redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // avoids the CORS preflight
        body: JSON.stringify(params), keepalive: !!keepalive
      });
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const j = await res.json();
    if (!j.ok) { const e = new Error(j.error || 'error'); e.payload = j; throw e; }
    return j;
  }

  const API = {
    isLocal: !URL_,
    devKey: LS.get('razao.devkey') || '',
    session: LS.get('razao.session') || '',
    email: LS.get('razao.email') || '',
    setDevKey(k) { this.devKey = k; k ? LS.set('razao.devkey', k) : LS.del('razao.devkey'); },
    LS,

    async ping() { if (this.isLocal) return {}; const r = await fetch(URL_ + (URL_.includes('?') ? '&' : '?') + 'action=ping'); return r.json(); },
    async requestCode(email) { return call('POST', { action: 'requestCode', email }); },
    async verifyCode(email, code) {
      const r = await call('POST', { action: 'verifyCode', email, code });
      this.session = r.token; this.email = r.email;
      LS.set('razao.session', r.token); LS.set('razao.email', r.email);
      return r;
    },
    async signOut() {
      const s = this.session;
      this.session = ''; this.email = ''; this.setDevKey('');
      LS.del('razao.session'); LS.del('razao.email');
      if (s && !this.isLocal) { try { await call('POST', { action: 'signOut', s }); } catch (e) { /* already gone */ } }
    },

    async checkKey(key) {
      if (this.isLocal) return true;
      await call('POST', { action: 'checkKey', key });
      return true;
    },

    async loadConfig() {
      if (this.isLocal) {
        const c = local.get('config');
        return { config: c ? c.config : null, version: c ? c.version : 0 };
      }
      return call('GET', { action: 'config' });
    },

    async saveConfig(config, baseVersion, leaving) {
      if (this.isLocal) {
        const version = (baseVersion || 0) + 1;
        if (!local.set('config', { config, version })) console.warn('localStorage unavailable: settings kept in memory only');
        return { version };
      }
      const body = { action: 'saveConfig', key: this.devKey, config, baseVersion };
      return call('POST', body, leaving && JSON.stringify(body).length < 60000);
    },

    async loadData(tracker) {
      if (this.isLocal) {
        const d = local.get('data.' + tracker);
        if (d) return d;
        if (CFG.DEMO_DATA) {
          try { const r = await fetch(CFG.DEMO_DATA); const all = await r.json(); if (all[tracker]) { local.set('data.' + tracker, all[tracker]); return all[tracker]; } } catch (e) { /* no demo */ }
        }
        return { sources: [], meta: null, hasPrev: false, notes: {} };
      }
      return call('GET', { action: 'data', tracker });
    },

    /** sources: [{source, columns, types, rows:[[str]]}] ; onProgress(0..1) */
    async upload(tracker, sources, meta, onProgress) {
      if (this.isLocal) {
        const prev = local.get('data.' + tracker);
        const notes = prev ? prev.notes : {};
        const d = { sources, meta, hasPrev: !!(prev && prev.meta), notes };
        if (prev && prev.meta) local.set('prev.' + tracker, Object.assign({}, prev, { notes: undefined }));
        if (!local.set('data.' + tracker, d)) console.warn('File too large for local storage; kept for this session only.');
        onProgress && onProgress(1);
        return { meta };
      }
      const uploadId = Date.now().toString(36);
      const CH = 1500;
      const total = sources.reduce((a, s) => a + Math.max(1, Math.ceil(s.rows.length / CH)) + 1, 0) + 1;
      let done = 0;
      const tick = () => onProgress && onProgress(++done / total);
      for (let i = 0; i < sources.length; i++) {
        const s = sources[i];
        await call('POST', { action: 'uploadStart', key: this.devKey, tracker, uploadId, index: i, source: s.source, columns: s.columns });
        tick();
        if (!s.rows.length) tick();
        for (let off = 0; off < s.rows.length; off += CH) {
          await call('POST', { action: 'uploadChunk', key: this.devKey, uploadId, index: i, offset: off, rows: s.rows.slice(off, off + CH) });
          tick();
        }
      }
      const r = await call('POST', {
        action: 'uploadCommit', key: this.devKey, tracker, uploadId, meta,
        sources: sources.map((s, i) => ({ index: i, source: s.source, columns: s.columns, types: s.types, rowCount: s.rows.length }))
      });
      tick();
      return r;
    },

    async restorePrev(tracker) {
      if (this.isLocal) {
        const prev = local.get('prev.' + tracker), cur = local.get('data.' + tracker);
        if (!prev) throw new Error('There is no previous upload to restore.');
        local.set('data.' + tracker, Object.assign({}, prev, { notes: cur ? cur.notes : {}, hasPrev: true }));
        local.set('prev.' + tracker, Object.assign({}, cur, { notes: undefined }));
        return { meta: prev.meta };
      }
      return call('POST', { action: 'restorePrev', key: this.devKey, tracker });
    },

    async getAccess() { if (this.isLocal) return { local: true }; return call('POST', { action: 'getAccess', key: this.devKey }); },
    async activity(limit) { if (this.isLocal) return { items: [] }; return call('POST', { action: 'activity', key: this.devKey, limit }); },
    async reminderStatus() { if (this.isLocal) return { local: true }; return call('POST', { action: 'reminderStatus', key: this.devKey }); },
    async reminderSetup() { return call('POST', { action: 'reminderSetup', key: this.devKey }); },
    async health() { if (this.isLocal) return { local: true }; return call('POST', { action: 'health', key: this.devKey }); },
    async reminderTest(tracker) { return call('POST', { action: 'reminderTest', key: this.devKey, tracker }); },
    async saveAccess(emails, devs) { return call('POST', { action: 'saveAccess', key: this.devKey, emails, devs }); },
    async revokeEmail(email) { return call('POST', { action: 'revokeEmail', key: this.devKey, email }); },

    // ---------- histórico ----------
    async archiveList(tracker) {
      if (this.isLocal) return { entries: (local.get('archive.' + tracker) || []).map(e => Object.assign({}, e)) };
      return call('GET', { action: 'archiveList', tracker });
    },
    async archiveGet(id) {
      if (this.isLocal) { const d = local.get('archive.data.' + id); if (!d) throw new Error('Snapshot not found.'); return d; }
      return call('GET', { action: 'archiveGet', id });
    },
    async archiveSave(entry) {
      if (this.isLocal) {
        const list = (local.get('archive.' + entry.tracker) || []).filter(e => e.id !== entry.id);
        list.push({ id: entry.id, uploadedAt: entry.uploadedAt, fileName: entry.fileName, rowCount: entry.rowCount, summary: entry.summary, hasNotes: false });
        if (!local.set('archive.data.' + entry.id, { data: entry.data, notes: '' })) throw new Error('local storage is full');
        local.set('archive.' + entry.tracker, list);
        return {};
      }
      return call('POST', Object.assign({ action: 'archiveSave', key: this.devKey }, entry));
    },
    async archiveNotes(tracker, id, notes) {
      if (this.isLocal) {
        const d = local.get('archive.data.' + id); if (!d) return {};
        d.notes = notes; local.set('archive.data.' + id, d);
        const list = local.get('archive.' + tracker) || []; const e = list.find(x => x.id === id); if (e) e.hasNotes = true; local.set('archive.' + tracker, list);
        return {};
      }
      return call('POST', { action: 'archiveNotes', key: this.devKey, id, notes });
    },
    async pruneNotes(tracker, drop) {
      if (this.isLocal) {
        const d = local.get('data.' + tracker) || { sources: [], notes: {} };
        const n = d.notes || {}; let removed = 0;
        Object.keys(drop).forEach(f => (drop[f] || []).forEach(k => { if (n[f] && k in n[f]) { delete n[f][k]; removed++; } }));
        local.set('data.' + tracker, d); return { removed };
      }
      return call('POST', { action: 'pruneNotes', key: this.devKey, tracker, drop });
    },
    async notify(msg) {
      if (this.isLocal) { const box = local.get('outbox') || []; box.push(Object.assign({ at: new Date().toISOString() }, msg)); local.set('outbox', box.slice(-20)); return { ok: true, sentAt: new Date().toISOString(), to: msg.to, cc: msg.cc || [] }; }
      return call('POST', Object.assign({ action: 'notify', key: this.devKey }, msg));
    },
    async archiveDelete(tracker, id) {
      if (this.isLocal) { local.set('archive.' + tracker, (local.get('archive.' + tracker) || []).filter(e => e.id !== id)); LS.del(NS + 'archive.data.' + id); return {}; }
      return call('POST', { action: 'archiveDelete', key: this.devKey, id });
    },

    async saveNotesBulk(tracker, field, entries) {
      if (this.isLocal) {
        const d = local.get('data.' + tracker) || { sources: [], notes: {} };
        d.notes = d.notes || {};
        d.notes[field] = Object.assign(d.notes[field] || {}, entries);
        local.set('data.' + tracker, d);
        return {};
      }
      return call('POST', { action: 'saveNotesBulk', key: this.devKey, tracker, field, entries });
    },

    async saveNote(tracker, field, k, value) {
      if (this.isLocal) {
        const d = local.get('data.' + tracker) || { sources: [], notes: {} };
        d.notes = d.notes || {};
        (d.notes[field] = d.notes[field] || {})[k] = value;
        if (value === '' || value === null) delete d.notes[field][k];
        local.set('data.' + tracker, d);
        return {};
      }
      return call('POST', { action: 'saveNote', key: this.devKey, tracker, field, k, value });
    }
  };
  window.API = API;
})();
