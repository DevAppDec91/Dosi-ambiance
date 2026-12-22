/* Clavier virtuel tactile (autonome, injectable dans les pages intégrées de même origine).
   S'ouvre automatiquement selon le champ :
     - chiffres  : input type=number, inputmode=decimal/numeric, data-kb="num"
     - calendrier: input type=date, data-kb="date"
     - heure     : input type=time
     - lettres   : texte, textarea (AZERTY, accents, symboles)
   data-kb="none" sur un champ : pas de clavier. Désactivation globale : window.top.VKBD_ENABLED = false. */
(function () {
  'use strict';
  if (window.__vkbd) return;
  window.__vkbd = true;
  const D = document;

  const CSS = `
#vk,#vk *{box-sizing:border-box}
#vk{position:fixed!important;left:0!important;right:0!important;bottom:0!important;width:auto!important;margin:0!important;z-index:2147483000;background:#2b2f36;padding:6px 6px 8px;box-shadow:0 -6px 24px rgba(0,0,0,.25);
  font:500 20px/1 "Segoe UI",system-ui,sans-serif;user-select:none;-webkit-user-select:none;touch-action:manipulation;display:none}
#vk.vk-on{display:block}
#vk .vk-bar{display:flex;align-items:center;gap:8px;color:#cfd3da;font-size:13px;padding:0 4px 6px}
#vk .vk-bar .vk-lbl{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#vk .vk-bar .vk-val{font:600 16px "Segoe UI",system-ui;color:#fff;background:#3a3f48;border-radius:6px;padding:4px 10px;max-width:50%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#vk .vk-rows{display:flex;flex-direction:column;gap:6px;max-width:1100px;margin:0 auto}
#vk .vk-row{display:flex;gap:6px}
#vk button{flex:1 1 0;min-width:0;width:auto;height:56px;margin:0;text-transform:none;letter-spacing:0;border:0;border-radius:9px;background:#4a505b;color:#fff;font:inherit;cursor:pointer;box-shadow:0 2px 0 #1c1f24;padding:0}
#vk button:active,#vk button.vk-down{background:#6b7280;transform:translateY(1px)}
#vk button.vk-fn{background:#3a3f48;font-size:17px}
#vk button.vk-ok{background:#c8102e}
#vk button.vk-sh{background:#e5e7eb;color:#111}
#vk button.vk-w2{flex-grow:2}#vk button.vk-w3{flex-grow:3}#vk button.vk-w5{flex-grow:6}
#vk.vk-num .vk-rows{max-width:560px}
#vk .vk-cal{max-width:560px;margin:0 auto;color:#fff}
#vk .vk-cal .vk-head{display:flex;gap:6px;align-items:center;margin-bottom:6px}
#vk .vk-cal .vk-title{flex:3;text-align:center;font-size:19px;font-weight:600}
#vk .vk-cal .vk-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:5px}
#vk .vk-cal .vk-dow{text-align:center;color:#9ca3af;font-size:13px;padding:4px 0}
#vk .vk-cal .vk-grid button{height:46px}
#vk .vk-cal .vk-grid button.vk-out{opacity:.35}
#vk .vk-cal .vk-grid button.vk-today{outline:2px solid #fbbf24}
#vk .vk-cal .vk-grid button.vk-sel{background:#c8102e}
#vk .vk-cal .vk-years{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
input[type=date]::-webkit-calendar-picker-indicator{display:none}
`;
  const st = D.createElement('style'); st.textContent = CSS; (D.head || D.documentElement).appendChild(st);
  const kb = D.createElement('div'); kb.id = 'vk'; kb.setAttribute('aria-hidden', 'true');
  const mount = () => D.body.appendChild(kb);
  if (D.body) mount(); else D.addEventListener('DOMContentLoaded', mount);

  let target = null, mode = null, shift = false, caps = false, page = 'abc', initial = '', calView = null, yearMode = false;

  const KB_PARAM = (() => { try { return new URLSearchParams(location.search).get('kb'); } catch (e) { return null; } })();
  function enabled() {
    if (KB_PARAM === '0' || window.__VKBD_OFF) return false;
    try { return window.top.VKBD_ENABLED !== false; } catch (e) { return true; }   // page d'une autre origine : réglage passé par ?kb=
  }
  function kindOf(el) {
    if (!el || el.disabled || el.readOnly || !el.tagName) return null;
    if (el.dataset && el.dataset.kb) return el.dataset.kb === 'none' ? null : el.dataset.kb;
    if (el.tagName === 'TEXTAREA') return 'text';
    if (el.tagName !== 'INPUT') return null;
    const t = (el.dataset.vkType || el.getAttribute('type') || 'text').toLowerCase();
    if (t === 'number' || t === 'tel') return 'num';
    if (t === 'date') return 'date';
    if (t === 'time') return 'time';
    if (['text', 'search', 'email', 'url', 'password', ''].includes(t)) {
      const im = (el.getAttribute('inputmode') || '').toLowerCase();
      return im === 'decimal' || im === 'numeric' ? 'num' : 'text';
    }
    return null;
  }
  function fire(el, type) { el.dispatchEvent(new Event(type, { bubbles: true })); }
  function label(el) {
    let l = '';
    if (el.id) { const lb = D.querySelector('label[for="' + el.id + '"]'); if (lb) l = lb.textContent; }
    if (!l) { const p = el.closest('label, .field, .fld'); if (p) { const lb = p.querySelector('label, .lbl'); l = (lb || p).textContent; } }
    return (l || el.placeholder || el.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  }

  /* ----- saisie ----- */
  function sel(el) {
    try { const s = el.selectionStart, e = el.selectionEnd; if (s !== null && s !== undefined) return [s, e]; } catch (x) {}
    return [el.value.length, el.value.length];
  }
  function insert(s) {
    const el = target; if (!el) return;
    const [a, b] = sel(el);
    if (el.maxLength > 0 && el.value.length - (b - a) + s.length > el.maxLength) return;
    try { el.setRangeText(s, a, b, 'end'); } catch (e) { el.value = el.value.slice(0, a) + s + el.value.slice(b); }
    fire(el, 'input'); showVal();
    if (mode === 'text' && shift && !caps) { shift = false; render(); }
  }
  function backspace() {
    const el = target; if (!el) return;
    const [a, b] = sel(el);
    if (a === b && a === 0) return;
    try { el.setRangeText('', a === b ? a - 1 : a, b, 'end'); } catch (e) { el.value = el.value.slice(0, -1); }
    fire(el, 'input'); showVal();
  }
  function move(d) {
    const el = target; if (!el) return;
    const [a] = sel(el); const p = Math.max(0, Math.min(el.value.length, a + d));
    try { el.setSelectionRange(p, p); } catch (e) {}
  }
  function focusables() {
    return Array.from(D.querySelectorAll('input,textarea,select'))
      .filter(e => e === target || (!e.disabled && !e.readOnly && e.type !== 'hidden' && e.offsetParent !== null && (e.tagName === 'SELECT' || kindOf(e) !== null)));
  }
  function next() {
    const L = focusables(), i = L.indexOf(target);
    const n = L[i + 1];
    if (n) n.focus(); else close(true);
  }
  function close(blur) {
    const el = target;
    hide();
    if (el && blur) el.blur();
  }

  /* ----- dispositions ----- */
  const ROWS = {
    abc: [
      ['a', 'z', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p', ['⌫', 'bs', 'vk-fn vk-w2']],
      ['q', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'm', ['↵', 'enter', 'vk-fn vk-w2']],
      [['⇧', 'shift', 'vk-fn vk-w2'], 'w', 'x', 'c', 'v', 'b', 'n', "'", ',', '.', '-', ['⇥', 'next', 'vk-fn vk-w2']],
      [['123', 'p123', 'vk-fn vk-w2'], 'é', 'è', 'à', 'ç', ['espace', 'space', 'vk-w5'], 'ù', 'ê', ['◀', 'left', 'vk-fn'], ['▶', 'right', 'vk-fn'], ['OK', 'ok', 'vk-ok vk-w2']]
    ],
    p123: [
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', ['⌫', 'bs', 'vk-fn vk-w2']],
      ['@', '#', '&', '(', ')', '/', '\\', ':', ';', '"', ['↵', 'enter', 'vk-fn vk-w2']],
      [['#+=', 'psym', 'vk-fn vk-w2'], '+', '=', '%', '*', '?', '!', '_', '°', 'µ', ['⇥', 'next', 'vk-fn vk-w2']],
      [['ABC', 'abc', 'vk-fn vk-w2'], 'ô', 'î', 'â', 'ï', ['espace', 'space', 'vk-w5'], 'ë', 'ü', ['◀', 'left', 'vk-fn'], ['▶', 'right', 'vk-fn'], ['OK', 'ok', 'vk-ok vk-w2']]
    ],
    psym: [
      ['[', ']', '{', '}', '<', '>', '|', '~', '^', '€', ['⌫', 'bs', 'vk-fn vk-w2']],
      ['²', '³', '±', '×', '÷', '≤', '≥', '≈', '§', '$', ['↵', 'enter', 'vk-fn vk-w2']],
      [['123', 'p123', 'vk-fn vk-w2'], 'α', 'β', 'γ', 'σ', '·', '«', '»', '…', '’', ['⇥', 'next', 'vk-fn vk-w2']],
      [['ABC', 'abc', 'vk-fn vk-w2'], ['espace', 'space', 'vk-w5'], ['◀', 'left', 'vk-fn'], ['▶', 'right', 'vk-fn'], ['OK', 'ok', 'vk-ok vk-w2']]
    ],
    num: [
      ['7', '8', '9', ['⌫', 'bs', 'vk-fn']],
      ['4', '5', '6', ['−', 'minus', 'vk-fn']],
      ['1', '2', '3', ['E', 'exp', 'vk-fn']],
      ['0', [',', 'dec'], ['◀', 'left', 'vk-fn'], ['▶', 'right', 'vk-fn']],
      [['Effacer', 'clear', 'vk-fn'], ['Suivant ⇥', 'next', 'vk-fn vk-w2'], ['OK', 'ok', 'vk-ok']]
    ],
    time: [
      ['7', '8', '9', ['⌫', 'bs', 'vk-fn']],
      ['4', '5', '6', [':', 'colon', 'vk-fn']],
      ['1', '2', '3', ['Effacer', 'clear', 'vk-fn']],
      ['0', ['Suivant ⇥', 'next', 'vk-fn vk-w2'], ['OK', 'ok', 'vk-ok']]
    ]
  };

  function keyHtml(k) {
    if (Array.isArray(k)) return `<button type="button" data-a="${k[1]}" class="${k[2] || ''}">${k[0]}</button>`;
    const c = shift && page === 'abc' ? k.toUpperCase() : k;
    return `<button type="button" data-c="${c.replace(/"/g, '&quot;')}">${c.replace(/</g, '&lt;')}</button>`;
  }
  function render() {
    kb.className = 'vk-on vk-' + (mode === 'num' || mode === 'time' ? 'num' : mode);
    let body = '';
    if (mode === 'date') body = calHtml();
    else {
      const rows = mode === 'num' ? ROWS.num : mode === 'time' ? ROWS.time : ROWS[page];
      body = '<div class="vk-rows">' + rows.map(r => '<div class="vk-row">' + r.map(keyHtml).join('') + '</div>').join('') + '</div>';
    }
    kb.innerHTML = `<div class="vk-bar"><span class="vk-lbl">${(target ? label(target) : '').replace(/</g, '&lt;')}</span><span class="vk-val"></span><button type="button" data-a="hide" class="vk-fn" style="flex:0 0 auto;height:34px;padding:0 14px;font-size:14px">Masquer ▾</button></div>` + body;
    if (mode === 'text') { const b = kb.querySelector('[data-a=shift]'); if (b && shift) b.classList.add('vk-sh'); }
    showVal(); pad();
  }
  function showVal() {
    const v = kb.querySelector('.vk-val'); if (!v || !target) return;
    const t = target.value;
    v.textContent = mode === 'date' ? (t ? t.split('-').reverse().join('/') : '—') : (target.type === 'password' ? '•'.repeat(t.length) : t || ' ');
    v.style.display = mode === 'text' && target.tagName === 'TEXTAREA' ? 'none' : '';
  }

  /* ----- calendrier ----- */
  const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  const pad2 = n => String(n).padStart(2, '0');
  const isoOf = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`;
  function curDate() {
    const v = target ? target.value : '';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v) || /^(\d{2})\/(\d{2})\/(\d{4})/.exec(v);
    if (!m) return null;
    return m[1].length === 4 ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : { y: +m[3], m: +m[2] - 1, d: +m[1] };
  }
  function calHtml() {
    const c = curDate(), now = new Date();
    if (!calView) calView = c ? { y: c.y, m: c.m } : { y: now.getFullYear(), m: now.getMonth() };
    const { y, m } = calView;
    let h = `<div class="vk-cal"><div class="vk-head">
      <button type="button" data-a="py" class="vk-fn">«</button><button type="button" data-a="pm" class="vk-fn">‹</button>
      <button type="button" data-a="ym" class="vk-title vk-fn">${yearMode ? (y - 6) + ' – ' + (y + 5) : MOIS[m] + ' ' + y}</button>
      <button type="button" data-a="nm" class="vk-fn">›</button><button type="button" data-a="ny" class="vk-fn">»</button></div>`;
    if (yearMode) {
      h += '<div class="vk-years">';
      for (let i = y - 6; i <= y + 5; i++) h += `<button type="button" data-y="${i}" class="${c && c.y === i ? 'vk-sel' : ''}">${i}</button>`;
      h += '</div>';
    } else {
      h += '<div class="vk-grid">' + ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<div class="vk-dow">${x}</div>`).join('');
      const first = new Date(y, m, 1), off = (first.getDay() + 6) % 7, start = new Date(y, m, 1 - off);
      const today = isoOf(now.getFullYear(), now.getMonth(), now.getDate()), cur = c ? isoOf(c.y, c.m, c.d) : '';
      for (let i = 0; i < 42; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const iso = isoOf(d.getFullYear(), d.getMonth(), d.getDate());
        h += `<button type="button" data-d="${iso}" class="${d.getMonth() !== m ? 'vk-out' : ''} ${iso === today ? 'vk-today' : ''} ${iso === cur ? 'vk-sel' : ''}">${d.getDate()}</button>`;
      }
      h += '</div>';
    }
    h += `<div class="vk-row" style="margin-top:6px"><button type="button" data-a="today" class="vk-fn">Aujourd'hui</button><button type="button" data-a="clear" class="vk-fn">Effacer</button><button type="button" data-a="next" class="vk-fn">Suivant ⇥</button><button type="button" data-a="ok" class="vk-ok">OK</button></div></div>`;
    return h;
  }
  function setDate(iso) {
    const el = target; if (!el) return;
    el.value = (el.type === 'date' || el.dataset.vkType === 'date') ? iso : iso.split('-').reverse().join('/');
    fire(el, 'input'); fire(el, 'change'); initial = el.value;
  }

  /* ----- actions ----- */
  function act(a) {
    const el = target;
    switch (a) {
      case 'bs': backspace(); break;
      case 'space': insert(' '); break;
      case 'enter': if (el && el.tagName === 'TEXTAREA') insert('\n'); else next(); break;
      case 'next': next(); break;
      case 'ok': close(true); break;
      case 'hide': close(true); break;
      case 'left': move(-1); break;
      case 'right': move(1); break;
      case 'shift': if (shift && !caps) caps = true; else if (caps) { caps = false; shift = false; } else shift = true; render(); break;
      case 'p123': page = 'p123'; render(); break;
      case 'psym': page = 'psym'; render(); break;
      case 'abc': page = 'abc'; render(); break;
      case 'minus': {
        if (!el) break; const [a0] = sel(el);
        if (a0 === 0 || /e$/i.test(el.value.slice(0, a0))) insert('-');
        else if (el.value.startsWith('-')) { el.value = el.value.slice(1); fire(el, 'input'); showVal(); } else { el.value = '-' + el.value; fire(el, 'input'); showVal(); }
        break;
      }
      case 'exp': if (el && !/e/i.test(el.value)) insert('E'); break;
      case 'dec': if (el && !/[.,]/.test(el.value)) insert(el.dataset.vkWasNumber ? '.' : ','); break;
      case 'colon': insert(':'); break;
      case 'clear': if (el) { el.value = ''; fire(el, 'input'); if (mode === 'date') fire(el, 'change'); showVal(); } break;
      case 'pm': calView.m--; if (calView.m < 0) { calView.m = 11; calView.y--; } render(); break;
      case 'nm': calView.m++; if (calView.m > 11) { calView.m = 0; calView.y++; } render(); break;
      case 'py': calView.y -= yearMode ? 12 : 1; render(); break;
      case 'ny': calView.y += yearMode ? 12 : 1; render(); break;
      case 'ym': yearMode = !yearMode; render(); break;
      case 'today': { const n = new Date(); setDate(isoOf(n.getFullYear(), n.getMonth(), n.getDate())); calView = null; render(); break; }
    }
  }
  kb.addEventListener('pointerdown', e => { e.preventDefault(); const b = e.target.closest('button'); if (b) { b.classList.add('vk-down'); if (b.dataset.a === 'bs') startRepeat(); } });
  kb.addEventListener('mousedown', e => e.preventDefault());
  let rep = null, repT = null;
  function startRepeat() { stopRepeat(); repT = setTimeout(() => { rep = setInterval(backspace, 70); }, 450); }
  function stopRepeat() { clearTimeout(repT); clearInterval(rep); }
  D.addEventListener('pointerup', () => { stopRepeat(); kb.querySelectorAll('.vk-down').forEach(b => b.classList.remove('vk-down')); }, true);
  kb.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    e.preventDefault();
    if (b.dataset.c !== undefined) insert(b.dataset.c);
    else if (b.dataset.d) { setDate(b.dataset.d); render(); setTimeout(() => close(true), 120); }
    else if (b.dataset.y) { calView.y = +b.dataset.y; yearMode = false; render(); }
    else if (b.dataset.a) act(b.dataset.a);
  });

  /* ----- ouverture / fermeture ----- */
  function pad() {
    const hgt = kb.offsetHeight;
    D.documentElement.style.setProperty('--vkbd-h', hgt + 'px');
    if (D.body) D.body.style.paddingBottom = hgt + 'px';
    if (target) {
      const r = target.getBoundingClientRect();
      if (r.bottom > window.innerHeight - hgt - 10 || r.top < 0) target.scrollIntoView({ block: 'center' });
    }
  }
  function show(el, k) {
    if (target && target !== el) release(target);
    target = el; mode = k; shift = false; caps = false; page = 'abc'; calView = null; yearMode = false;
    initial = el.value;
    if (el.type === 'number') { el.dataset.vkWasNumber = '1'; try { el.type = 'text'; } catch (e) {} }
    if (el.getAttribute('inputmode') !== 'none') { el.dataset.vkIm = el.getAttribute('inputmode') || ''; el.setAttribute('inputmode', 'none'); }
    render();
  }
  function release(el) {
    if (!el) return;
    if (el.value !== initial) fire(el, 'change');
    if (el.dataset.vkWasNumber) { delete el.dataset.vkWasNumber; try { el.type = 'number'; } catch (e) {} }
    if (el.dataset.vkIm !== undefined) { if (el.dataset.vkIm) el.setAttribute('inputmode', el.dataset.vkIm); else el.removeAttribute('inputmode'); delete el.dataset.vkIm; }
  }
  function hide() {
    if (target) release(target);
    target = null; mode = null; kb.className = ''; kb.innerHTML = '';
    D.documentElement.style.setProperty('--vkbd-h', '0px');
    if (D.body) D.body.style.paddingBottom = '';
  }
  D.addEventListener('focusin', e => {
    if (!enabled()) return;
    const el = e.target, k = kindOf(el);
    if (k) { if (el !== target) show(el, k); }
  });
  D.addEventListener('focusout', () => {
    setTimeout(() => {
      const a = D.activeElement;
      if (!target) return;
      if (a === target) return;
      if (a && kindOf(a)) return; // un autre champ a pris le relais (focusin s'en occupe)
      hide();
    }, 60);
  });
  // date : une touche sur un champ déjà actif rouvre le calendrier
  D.addEventListener('pointerdown', e => {
    if (!enabled()) return;
    const el = e.target;
    if (el === D.activeElement && !target && kindOf(el)) show(el, kindOf(el));
  }, true);
  window.addEventListener('resize', () => { if (target) pad(); });
  // cadres imbriqués de même origine (ex. GammaFinder dans l'outil Radioprotection) : clavier injecté aussi
  function injectInto(fr) {
    try {
      const d = fr.contentDocument; if (!d || d.getElementById('vk') || !d.head) return;
      const s = d.createElement('script'); s.src = 'app://ui/js/vkbd.js'; d.head.appendChild(s);
    } catch (e) { /* autre origine */ }
  }
  D.addEventListener('load', e => { if (e.target && e.target.tagName === 'IFRAME') injectInto(e.target); }, true);
  window.VKBD = { hide, refresh: () => { if (target) render(); } };
})();
