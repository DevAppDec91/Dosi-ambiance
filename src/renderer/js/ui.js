/* Outils d'interface communs : formatage, fenêtres, formulaires, cache du référentiel */
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => s === null || s === undefined ? '' : String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const UI = {
  fmt(x, d = 2) {
    if (x === null || x === undefined || x === '' || !isFinite(x)) return '—';
    if (Math.abs(x) > 0 && Math.abs(x) < 0.01) return x.toLocaleString('fr-FR', { maximumSignificantDigits: 2 });
    return Number(x).toLocaleString('fr-FR', { maximumFractionDigits: d });
  },
  date(iso) { if (!iso) return ''; const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? `${m[3]}/${m[2]}/${m[1]}` : iso; },
  dateTime(iso) { if (!iso) return '—'; const d = new Date(iso); return isNaN(d) ? iso : d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }); },
  today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; },
  yn(v) { return v === true || v === 'Oui' ? '<span class="badge b-ok">Oui</span>' : v === false || v === 'Non' ? '<span class="badge b-bad">Non</span>' : '<span class="muted">—</span>'; },
  norm(s) { return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); },

  toast(msg, cls = '', ms = 2600) {
    const t = document.createElement('div'); t.className = 'toast ' + cls; t.textContent = msg;
    const box = $('#toasts'); box.appendChild(t); setTimeout(() => t.remove(), ms);
    while (box.children.length > 2) box.firstChild.remove();
  },

  modal({ title, body = '', wide = false, buttons = [], onClose }) {
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}"><div class="mh"><b>${esc(title)}</b><button class="btn sm" data-x>Fermer ✕</button></div><div class="mb">${body}</div><div class="mf"></div></div>`;
    const mf = $('.mf', bg);
    const api = { el: bg, body: $('.mb', bg), close() { if (window.VKBD) VKBD.hide(); bg.remove(); App.modalOpen--; if (onClose) onClose(); } };
    buttons.forEach(b => {
      if (b === '|') { const s = document.createElement('span'); s.className = 'sp'; mf.appendChild(s); return; }
      const e = document.createElement('button'); e.className = 'btn ' + (b.cls || ''); e.textContent = b.label;
      e.onclick = async () => { if (b.onClick) { const r = await b.onClick(api); if (r === false) return; } api.close(); };
      mf.appendChild(e);
    });
    if (!buttons.length) mf.remove();
    $('[data-x]', bg).onclick = () => api.close();
    document.body.appendChild(bg); App.modalOpen++;
    return api;
  },
  confirm(msg, { ok = 'Confirmer', danger = false, title = 'Confirmation' } = {}) {
    return new Promise(res => {
      let done = false;
      UI.modal({ title, body: `<p style="font-size:17px;margin:4px 0 8px">${msg}</p>`, onClose: () => { if (!done) res(false); },
        buttons: [{ label: 'Annuler', onClick: () => { done = true; res(false); } }, { label: ok, cls: danger ? 'danger' : 'pri', onClick: () => { done = true; res(true); } }] });
    });
  },
  info(title, html) { UI.modal({ title, body: html, buttons: [{ label: 'OK', cls: 'pri' }] }); },

  /* ----- formulaires -----
     champ : { k, l, t: text|num|date|time|textarea|select|multi|check|yn|dir|seg|ro|html, opts, wide, hint, ph } */
  opts(o) { return (o || []).map(x => typeof x === 'object' ? x : { v: x, l: x }); },
  field(f, v) {
    const id = 'f_' + f.k + '_' + Math.random().toString(36).slice(2, 7);
    const lab = f.l ? `<label for="${id}">${esc(f.l)}</label>` : '';
    const hint = f.hint ? `<span class="hint">${f.hint}</span>` : '';
    const cls = 'fld' + (f.wide || f.t === 'textarea' || f.t === 'multi' ? ' wide' : '');
    const val = v === null || v === undefined ? '' : v;
    let inp = '';
    switch (f.t || 'text') {
      case 'num': inp = `<input id="${id}" type="text" inputmode="decimal" data-kb="num" data-k="${f.k}" value="${esc(typeof val === 'number' ? String(val).replace('.', ',') : val)}" placeholder="${esc(f.ph || '')}">`; break;
      case 'date': inp = `<input id="${id}" type="date" data-k="${f.k}" value="${esc(val)}">`; break;
      case 'time': inp = `<input id="${id}" type="time" data-k="${f.k}" value="${esc(val)}">`; break;
      case 'textarea': inp = `<textarea id="${id}" data-k="${f.k}" rows="${f.rows || 3}" placeholder="${esc(f.ph || '')}">${esc(val)}</textarea>`; break;
      case 'select': inp = `<select id="${id}" data-k="${f.k}" data-kb="none">${f.empty !== false ? '<option value=""></option>' : ''}${UI.opts(f.opts).map(o => `<option value="${esc(o.v)}" ${String(o.v) === String(val) ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select>`; break;
      case 'multi': { const sel = Array.isArray(v) ? v.map(String) : [];
        inp = `<div class="chips" data-k="${f.k}" data-t="multi">${UI.opts(f.opts).map(o => `<button type="button" class="c ${sel.includes(String(o.v)) ? 'on' : ''}" data-v="${esc(o.v)}">${esc(o.l)}</button>`).join('') || '<span class="muted small">Aucun choix disponible.</span>'}</div>`; break; }
      case 'seg': case 'yn': { const o = f.t === 'yn' ? [{ v: 'Oui', l: 'OUI' }, { v: 'Non', l: 'NON' }] : UI.opts(f.opts);
        inp = `<div class="seg" data-k="${f.k}" data-t="seg" data-v="${esc(val)}">${o.map(x => `<button type="button" data-v="${esc(x.v)}" class="${String(x.v) === String(val) ? 'on' : ''} ${f.t === 'yn' ? 'v-' + String(x.v).toLowerCase() : ''}">${esc(x.l)}</button>`).join('')}</div>`; break; }
      case 'check': return `<div class="${cls}"><span class="lbl">&nbsp;</span><label class="chk"><input type="checkbox" data-k="${f.k}" ${v ? 'checked' : ''}> ${esc(f.l)}</label>${hint}</div>`;
      case 'dir': inp = `<div class="inrow"><input id="${id}" type="text" data-k="${f.k}" value="${esc(val)}" placeholder="${esc(f.ph || '')}"><button type="button" class="btn" data-dir="${f.k}">Parcourir…</button></div>`; break;
      case 'ro': inp = `<input id="${id}" type="text" readonly data-k="${f.k}" data-kb="none" value="${esc(val)}">`; break;
      case 'html': return `<div class="${cls}">${lab}${f.html || ''}</div>`;
      default: inp = `<input id="${id}" type="text" data-k="${f.k}" value="${esc(val)}" placeholder="${esc(f.ph || '')}" ${f.list ? `list="${f.list}"` : ''}>`;
    }
    return `<div class="${cls}" data-fld="${f.k}">${lab}${inp}${hint}</div>`;
  },
  form(fields, values = {}) { return `<div class="form">${fields.map(f => UI.field(f, values[f.k])).join('')}</div>`; },
  bind(root, onChange) {
    root.addEventListener('click', async e => {
      const c = e.target.closest('.chips[data-t=multi] .c');
      if (c) { c.classList.toggle('on'); onChange && onChange(c.parentElement.dataset.k); return; }
      const s = e.target.closest('.seg[data-t=seg] button');
      if (s) {
        const seg = s.parentElement, was = s.classList.contains('on');
        $$('button', seg).forEach(b => b.classList.remove('on'));
        if (!was || seg.dataset.req) { s.classList.add('on'); seg.dataset.v = s.dataset.v; } else seg.dataset.v = '';
        onChange && onChange(seg.dataset.k); return;
      }
      const d = e.target.closest('[data-dir]');
      if (d) { const inp = $(`[data-k="${d.dataset.dir}"]`, root); const p = await api.openDir({ defaultPath: inp.value || undefined }); if (p) { inp.value = p; onChange && onChange(d.dataset.dir); } }
    });
    if (onChange) { root.addEventListener('input', e => { if (e.target.dataset.k) onChange(e.target.dataset.k); }); root.addEventListener('change', e => { if (e.target.dataset.k) onChange(e.target.dataset.k); }); }
  },
  read(root, fields) {
    const o = {};
    for (const f of fields) {
      const el = $(`[data-k="${f.k}"]`, root); if (!el) continue;
      const t = f.t || 'text';
      if (t === 'num') o[f.k] = Dosi.num(el.value);
      else if (t === 'multi') o[f.k] = $$('.c.on', el).map(b => b.dataset.v);
      else if (t === 'seg' || t === 'yn') o[f.k] = el.dataset.v || '';
      else if (t === 'check') o[f.k] = el.checked;
      else if (t === 'html' || t === 'ro') continue;
      else o[f.k] = el.value.trim();
    }
    return o;
  },

  /* tableau simple avec recherche */
  table(cols, rows, { click, empty = 'Aucune donnée.' } = {}) {
    if (!rows.length) return `<div class="empty">${empty}</div>`;
    return `<div class="tbl-wrap"><table class="t"><thead><tr>${cols.map(c => `<th class="${c.n ? 'n' : ''}">${c.l}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) =>
      `<tr class="${click ? 'click' : ''}" data-i="${i}">${cols.map(c => `<td class="${c.n ? 'n' : ''}">${c.f ? c.f(r) : esc(r[c.k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  },

  /* impression / PDF : contenu placé dans #print-root puis rendu par Electron */
  async pdf(html, name, opts = {}) {
    const pr = $('#print-root'); pr.innerHTML = `<div class="pr">${html}</div>`;
    await new Promise(r => setTimeout(r, 150));
    try { const f = await api.savePdf(name, opts); if (f) UI.toast('PDF enregistré.', 'ok'); }
    catch (e) { UI.toast('PDF impossible : ' + e.message, 'bad'); }
    finally { pr.innerHTML = ''; }
  },
  async logoUrl() {
    try { const r = await fetch('app://logo/logo.png', { cache: 'no-store' }); return r.status === 200 ? 'app://logo/logo.png?' + Date.now() : ''; } catch (e) { return ''; }
  }
};

/* Motif obligatoire (traçabilité) : renvoie le texte saisi ou null si annulé */
UI.motif = (titre, explication) => new Promise(res => {
  let ok = false;
  const m = UI.modal({ title: titre, body: `<p style="margin-top:0">${explication || ''}</p><div class="fld"><label for="mt-x">Motif (obligatoire, conservé dans l'historique)</label><textarea id="mt-x" rows="3"></textarea></div>`,
    onClose: () => { if (!ok) res(null); },
    buttons: [{ label: 'Annuler' }, { label: 'Valider', cls: 'pri', onClick: mm => { const v = $('#mt-x', mm.body).value.trim(); if (v.length < 3) { UI.toast('Indiquez le motif.', 'bad'); return false; } ok = true; res(v); } }] });
  setTimeout(() => { const t = $('#mt-x', m.body); if (t) t.focus(); }, 50);
});
/* Historique d'une ligne (ou d'une table) */
UI.LIB_TABLES = { installations: 'Installations', points: 'Points de mesure', periodes: 'Calendrier (pose / retrait)', traitements: 'Traitements', params: 'Paramètres' };
UI.histoTable = (L) => !L.length ? '<div class="empty">Aucune entrée.</div>' : `<div class="tbl-wrap" style="max-height:60vh"><table class="t"><thead><tr><th>Date</th><th>Action</th><th>Données</th><th>Opérateur</th><th>Poste</th><th>Motif</th><th>Détail</th></tr></thead><tbody>${L.map(h => {
  const keys = Object.keys(Object.assign({}, h.avant || {}, h.apres || {}));
  const det = keys.slice(0, 12).map(k => `<div class="small"><b>${esc(k)}</b> : ${h.avant && k in h.avant ? `<span class="muted">${esc(JSON.stringify(h.avant[k])).slice(0, 120)}</span> → ` : ''}${h.apres && k in h.apres ? esc(JSON.stringify(h.apres[k])).slice(0, 160) : ''}</div>`).join('') + (keys.length > 12 ? `<div class="small muted">… ${keys.length - 12} autre(s) champ(s)</div>` : '');
  const cls = h.action === 'conflit' ? 'b-bad' : h.action === 'suppression' ? 'b-warn' : h.action === 'création' ? 'b-ok' : 'b-mut';
  return `<tr><td class="n">${UI.dateTime(h.updated_at)}</td><td><span class="badge ${cls}">${esc(h.action)}</span></td><td>${esc(UI.LIB_TABLES[h.table_nom] || h.table_nom)}</td><td>${esc(h.auteur || '—')}</td><td class="small">${esc(h.poste || '')}</td><td>${esc(h.motif || '')}</td><td>${det}</td></tr>`;
}).join('')}</tbody></table></div>`;
UI.historique = async (table, id, titre) => {
  const L = await api.historique({ table, ligne: id });
  UI.modal({ title: 'Historique · ' + (titre || UI.LIB_TABLES[table] || table), wide: true, body: UI.histoTable(L), buttons: [{ label: 'Fermer', cls: 'pri' }] });
};

/* Lecture d'un fichier Excel choisi par l'utilisateur (processus isolé) : signale une lecture tronquée */
async function lireExcel(opts) {
  try {
    const x = await api.readExcel(opts);
    if (x && x.tronque) UI.toast(`Fichier très long : seules les ${x.maxLignes} premières lignes de chaque feuille ont été lues.`, 'bad', 7000);
    return x;
  } catch (e) { UI.toast('Lecture du fichier Excel impossible : ' + UI.errMsg(e), 'bad', 6000); return null; }
}

/* ----- Cache du référentiel : installations et points de mesure ----- */
const Ref = {
  inst: [], points: [],
  async load() {
    const [inst, points] = await Promise.all([api.list('installations'), api.list('points')]);
    this.inst = inst.sort((a, b) => (+a.ordre || 99) - (+b.ordre || 99) || String(a.nom || '').localeCompare(String(b.nom || ''), 'fr'));
    this.points = points.sort((a, b) => (+a.ordre || 0) - (+b.ordre || 0) || String(a.libelle || '').localeCompare(String(b.libelle || ''), 'fr', { numeric: true }));
  },
  instOf(id) { return this.inst.find(x => x.id === id); },
  pointsDe(instId, per) { return this.points.filter(p => p.installation_id === instId && (!per || p.periodicite === per)); },
  actifs(instId, per) { return this.pointsDe(instId, per).filter(p => p.actif !== false && p.actif !== 0); },
  /* installation courante : choix mémorisé sur le poste, sinon la première */
  courante() { return this.instOf(App.config.installation) || this.inst[0] || null; }
};
/* message d'une erreur renvoyée par le processus principal, sans le préfixe technique d'Electron */
UI.errMsg = e => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
