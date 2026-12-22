/* Coquille de l'application : navigation, barre d'état (base), opérateur, mode administrateur, rafraîchissement */
'use strict';
const App = {
  routes: {}, stack: [], cur: null, config: {}, status: { db: {} }, modalOpen: 0, dirty: false,
  droits: { admin: false, compte: '' },

  route(name, def) { this.routes[name] = def; },

  /* Aide : page correspondant à l'écran affiché */
  pageAide() {
    const c = this.cur || { name: 'home', params: {} };
    return { home: 'index', traitement: 'traitement', calendrier: 'calendrier', historique: 'historique', referentiel: 'referentiel', config: 'configuration' }[c.name] || 'index';
  },
  aide(page) {
    page = page || this.pageAide();
    const m = UI.modal({ title: 'Aide de DOSI Ambiance', wide: true, body: `<iframe src="app://aide/${page}.html" style="width:100%;height:72vh;border:0;background:#fff"></iframe>`,
      buttons: [{ label: 'Sommaire', onClick: () => { m.el.querySelector('iframe').src = 'app://aide/index.html'; return false; } }, '|', { label: 'Fermer', cls: 'pri' }] });
    m.el.dataset.roOk = 1;
  },

  async start() {
    const s = await api.status();
    this.config = s.config; this.status.db = s.db; this.version = s.version; this.dataDir = s.dataDir;
    window.VKBD_ENABLED = this.config.vkbd === true;
    await Ref.load();
    this.majDroits(await api.droits());
    $('#b-home').onclick = () => this.home();
    $('#b-back').onclick = () => this.back();
    $('#b-quit').onclick = async () => {
      const d = this.status.db || {};
      const msg = d.pending ? (d.reachable ? "Quitter l'application ? Les modifications en attente vont être envoyées sur la base réseau avant la fermeture."
        : "Quitter l'application ? Des modifications ne sont pas encore envoyées sur la base réseau (réseau inaccessible) : elles restent sur ce poste et seront envoyées au prochain lancement avec le réseau.")
        : "Quitter l'application ?";
      if (await UI.confirm(msg, { ok: 'Quitter', title: 'Quitter DOSI Ambiance' })) api.quit();
    };
    $('#b-aide').onclick = () => this.aide();
    document.addEventListener('keydown', e => { if (e.key === 'F1') { e.preventDefault(); this.aide(); } });
    $('#st-db').onclick = () => this.go('config', { tab: 'base' });
    $('#b-ident').onclick = () => UI.info('Opérateur', `<p>Compte Windows : <b>${esc(this.droits.compte || '?')}</b><br>Mode administrateur : <b>${this.droits.admin ? 'ouvert jusqu\'à ' + new Date(this.droits.adminJusqua).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + ' (prolongé à chaque modification)' : 'fermé'}</b></p>
      <p class="muted">Le traitement des périodes et le calendrier de pose / retrait sont ouverts à tous. Les installations, seuils, points de mesure, paramètres SARA et la mise à jour demandent le mode administrateur (bouton 🔑). Chaque modification est enregistrée dans l'historique avec le compte Windows.</p>`);
    $('#b-admin').onclick = () => this.basculerAdmin();
    api.on('droits', d => this.majDroits(d));
    window.addEventListener('unhandledrejection', e => { const m = UI.errMsg(e.reason); if (/Mode administrateur nécessaire/.test(m)) { e.preventDefault(); UI.toast(m, 'bad', 6000); } });
    new MutationObserver(() => this.lectureSeule()).observe(document.body, { childList: true, subtree: true });
    const view = $('#view');
    view.addEventListener('input', () => { this.dirty = true; });
    api.on('status', p => { Object.assign(this.status, p); this.paintStatus(); if (this.cur && this.routes[this.cur.name].onStatus) this.routes[this.cur.name].onStatus(this.status); });
    api.on('data-changed', () => this.onDataChanged());
    api.on('mondosimetre', e => {
      if (this._mdPaint) this._mdPaint();
      if (e.enCours) return;
      if (e.ok) { UI.toast('Extraction MonDosimètre récupérée : ' + e.nom, 'ok', 5000); if (this._mdTraitement) this._mdTraitement(); }
      else UI.toast('Récupération MonDosimètre impossible : ' + (e.erreur || '?') + ' (Configuration → MonDosimètre)', 'bad', 10000);
    });
    api.on('maj-progress', p => { if (this._majProgress) this._majProgress(p); });
    api.on('maj-dispo', r => { this.majDispo = r.dispo.version; UI.toast(`Mise à jour ${r.dispo.version} disponible : Configuration → Mise à jour.`, '', 8000); if (this.cur && this.cur.name === 'home') this.render(); });
    this.paintStatus();
    this.go('home');
    api.pret();   // marqueur « démarrage réussi » (contrôle après une mise à jour)
  },

  /* ---------- Mode administrateur ---------- */
  estAdmin() { return !!this.droits.admin; },
  majDroits(d) {
    const avant = this.droits.admin;
    this.droits = d;
    const b = $('#b-ident');
    b.textContent = (d.admin ? '🔑 ' : '👤 ') + (d.compte || '?');
    b.className = 'op-sel' + (d.admin ? ' admin' : '');
    $('#b-admin').classList.toggle('on', !!d.admin);
    $('#b-admin').title = d.admin ? 'Quitter le mode administrateur' : 'Mode administrateur';
    if (this.cur && avant !== d.admin && !this.dirty && !this.modalOpen) this.render();
  },
  /* pages du référentiel hors mode administrateur : consultation seule (boutons de modification masqués) */
  lectureSeule() {
    if (!this.cur || this._ro_en_cours) return;
    const r = this.routes[this.cur.name] || {};
    const ro = !!(r.admin && (typeof r.admin !== 'function' || r.admin(this.cur.params || {}))) && !this.estAdmin();
    document.body.classList.toggle('ro', ro);
    if (!ro) return;
    this._ro_en_cours = true;
    const RE = /^\s*(＋|\+|Enregistrer|Supprimer|Importer|Modifier|Dupliquer|Valider|Ajouter|Retirer|Créer|Restaurer|Remplacer|Changer|Définir|Monter|Descendre|↑|↓)/i;
    $$('#view button, .modal-bg:not([data-ro-ok]) button').forEach(b => { if (!b.dataset.roOk && RE.test(b.textContent) && !b.hidden) { b.hidden = true; b.dataset.roMasque = 1; } });
    $$('.modal-bg:not([data-ro-ok]) .form input, .modal-bg:not([data-ro-ok]) .form select, .modal-bg:not([data-ro-ok]) .form textarea').forEach(i => { if (!i.dataset.roOk) { i.readOnly = true; if (i.tagName !== 'INPUT' || /checkbox|radio/.test(i.type)) i.disabled = true; } });
    this._ro_en_cours = false;
  },
  rafraichirDroits() { setTimeout(async () => { this.majDroits(await api.droits()); this.render(); }, 60); },
  async basculerAdmin() {
    const d = this.droits;
    if (d.admin) { if (await UI.confirm('Quitter le mode administrateur ?', { ok: 'Quitter le mode admin' })) { await api.adminDeconnexion(); UI.toast('Mode administrateur fermé.'); this.rafraichirDroits(); } return; }
    if (!d.adminDefini) {
      const md = UI.modal({ title: 'Définir le mot de passe administrateur', body: `<p class="muted" style="margin-top:0">Aucun mot de passe administrateur n'existe encore. Il sera partagé par tous les postes reliés à la même base réseau et enregistré sous forme chiffrée (jamais en clair). Au moins 6 caractères.</p>
        <div class="form"><div class="fld"><label for="ad-a">Mot de passe</label><input id="ad-a" type="password" autocomplete="off"></div><div class="fld"><label for="ad-b">Confirmation</label><input id="ad-b" type="password" autocomplete="off"></div></div>`,
        buttons: ['|', { label: 'Annuler' }, { label: 'Définir et ouvrir le mode admin', cls: 'pri', onClick: async mm => {
          const x = $('#ad-a', mm.body).value, y = $('#ad-b', mm.body).value;
          if (x.length < 6) { UI.toast('Au moins 6 caractères.', 'bad'); return false; }
          if (x !== y) { UI.toast('Les deux saisies diffèrent.', 'bad'); return false; }
          try { await api.adminDefinir(x); UI.toast('Mot de passe défini : mode administrateur ouvert.', 'ok'); this.rafraichirDroits(); } catch (e) { UI.toast(UI.errMsg(e), 'bad'); return false; }
        } }] });
      md.el.dataset.roOk = 1;
      return;
    }
    const ma = UI.modal({ title: 'Mode administrateur', body: `<p class="muted" style="margin-top:0">Modification des installations, seuils, points de mesure, paramètres SARA et mise à jour. Le mode se ferme après 30 minutes sans modification.</p>
      <div class="form"><div class="fld"><label for="ad-m">Mot de passe administrateur</label><input id="ad-m" type="password" autocomplete="off"></div></div>`,
      buttons: ['|', { label: 'Annuler' }, { label: 'Ouvrir', cls: 'pri', onClick: async mm => {
        try { if (!await api.adminConnexion($('#ad-m', mm.body).value)) { UI.toast('Mot de passe incorrect.', 'bad'); return false; } UI.toast('Mode administrateur ouvert.', 'ok'); this.rafraichirDroits(); }
        catch (e) { UI.toast(UI.errMsg(e), 'bad'); return false; }
      } }] });
    ma.el.dataset.roOk = 1;
    setTimeout(() => { const i = $('#ad-m', ma.body); if (i) i.focus(); }, 50);
  },

  async onDataChanged() {
    await Ref.load();
    if (this.modalOpen > 0 || this.dirty) { UI.toast('Données mises à jour depuis le réseau.'); return; }
    if (this.cur && this.routes[this.cur.name].live !== false) this.render();
    UI.toast('Données mises à jour depuis le réseau.');
  },

  go(name, params = {}, { replace = false } = {}) {
    if (!this.routes[name]) { UI.toast('Module introuvable : ' + name, 'bad'); return; }
    if (this.cur && !replace) this.stack.push(this.cur);
    if (window.VKBD) VKBD.hide();
    this.cur = { name, params };
    this.dirty = false;
    this.render();
  },
  back() { if (!this.stack.length) return this.home(); if (window.VKBD) VKBD.hide(); this.cur = this.stack.pop(); this.dirty = false; this.render(); },
  home() { this.stack = []; this.cur = null; this.go('home'); },

  async render() {
    const r = this.routes[this.cur.name], main = $('#view');
    this.dirty = false;
    main.scrollTop = 0;
    main.innerHTML = ''; const v = document.createElement('div'); v.className = 'view-in'; main.appendChild(v);
    const title = typeof r.title === 'function' ? r.title(this.cur.params) : r.title;
    $('#t-title').innerHTML = `<span class="logo-dot"></span>${esc(title || 'DOSI Ambiance')}`;
    $('#t-sub').textContent = (typeof r.sub === 'function' ? r.sub(this.cur.params) : r.sub) || (this.cur.name === 'home' ? `Dosimétrie d'ambiance · MonDosimètre (IRSN) → SARA · v${this.version}` : 'DOSI Ambiance');
    $('#b-back').hidden = this.cur.name === 'home';
    if (r.admin && (typeof r.admin !== 'function' || r.admin(this.cur.params || {})) && !this.estAdmin()) {
      const bn = document.createElement('div'); bn.className = 'ro-bandeau'; bn.textContent = '👁 Consultation seule : ouvrez le mode administrateur (🔑) pour modifier le référentiel.'; main.insertBefore(bn, v);
    }
    try { await r.render(v, this.cur.params || {}); }
    catch (e) { console.error(e); v.innerHTML = `<div class="wrap"><ul class="alerts"><li class="bad">Erreur d'affichage : ${esc(e.message)}</li></ul></div>`; }
  },
  setParams(p) { if (this.cur) Object.assign(this.cur.params, p); },

  paintStatus() {
    const d = this.status.db || {};
    const cd = $('#st-db');
    const net = d.mode === 'reseau';
    cd.className = 'chip-st ' + (d.syncing ? 'syncing ' : '') + (!d.netPath ? 'warn' : net ? (d.pending ? 'warn' : 'ok') : 'bad');
    $('.txt', cd).textContent = !d.netPath ? 'Base locale' : net ? (d.pending ? 'Réseau · envoi…' : 'Réseau') : `Local${d.pending ? ' · modifs en attente' : ''}`;
    cd.title = (d.error || '') + (d.lastSync ? '\nDernière synchro : ' + UI.dateTime(d.lastSync) : '') + (d.horloge ? '\n' + d.horloge : '');
    if (d.horloge && !this._horlogeVue) { this._horlogeVue = true; UI.toast(d.horloge, 'bad', 10000); }
    if (d.conflits && d.conflits !== this._conflitsVus) { this._conflitsVus = d.conflits; UI.toast(`${d.conflits} conflit(s) de synchronisation : versions écartées conservées (Configuration → Historique).`, 'bad', 8000); }
  },

  /* sélecteur d'installation commun aux écrans (mémorisé sur le poste) */
  selInstallation(id) {
    return Ref.inst.length > 1 ? `<select id="sel-inst" data-kb="none" style="max-width:260px">${Ref.inst.map(i => `<option value="${esc(i.id)}" ${i.id === id ? 'selected' : ''}>${esc(i.nom)}</option>`).join('')}</select>`
      : Ref.inst.length ? `<span class="tag" style="font-size:15px;padding:8px 14px">${esc(Ref.inst[0].nom)}</span>` : '';
  },
  lierInstallation(v, cb) {
    const s = $('#sel-inst', v); if (!s) return;
    s.onchange = async () => { this.config = await api.setConfig({ installation: s.value }); cb ? cb(s.value) : this.render(); };
  }
};
