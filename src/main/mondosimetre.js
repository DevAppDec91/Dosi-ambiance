'use strict';
/* Récupération automatique de l'extraction MonDosimètre (CEA Dosimétrie)
   Une fenêtre Electron cachée (session séparée, en mémoire seulement, effacée à la fin) refait ce que fait l'opérateur :
     1. connexion (adresse e-mail + mot de passe) sur /portail/account/login (nouvelle à chaque récupération) ;
     2. Exploitation des données → Générateur Excel (/portail/statistiques_m1legacy) ;
     3. favori (ex. « LPS annuel ») → Appliquer : choix des colonnes ;
     4. étape 2 : service (ex. E0001-36-15) et années de la période de port — le favori ne les garde pas ;
        années : celle de la période affichée (écran de traitement), sinon l'année en cours, plus l'année précédente
        de janvier à mars (périodes de décembre / 4e trimestre) ; une année pas encore proposée par le portail est ignorée ;
     5. étape 3 : Format XLSX → le téléchargement est intercepté et enregistré dans le dossier indiqué ;
     6. dans tous les cas (réussite, erreur, délai) : clic sur « Déconnexion », fenêtre détruite, session effacée.
   Le portail est une application Angular : les champs sont remplis en envoyant les événements « input »,
   sans quoi le formulaire les considère comme vides. Aucun captcha n'est contourné : si la page demande
   autre chose (code, nouvelle page), l'opération échoue et l'opérateur peut ouvrir la fenêtre visible. */
const { BrowserWindow, session } = require('electron');
const path = require('path');
const fs = require('fs');

const BASE = process.env.DOSI_MD_BASE || 'https://mondosimetre.cea.fr';   // DOSI_MD_BASE : portail simulé des tests
const URL_ACCUEIL = BASE + '/portail/accueil';
const URL_GENERATEUR = BASE + '/portail/statistiques_m1legacy';
/* session en mémoire seulement (rien sur le disque) et vidée après chaque récupération :
   la connexion au portail ne survit ni à la fin de la récupération, ni à la fermeture de l'application.
   ANCIENNE_PARTITION : session enregistrée sur le disque par les versions 1.0.2 à 1.1.0, effacée au démarrage. */
const PARTITION = 'mondosimetre';
const ANCIENNE_PARTITION = 'persist:mondosimetre';

const pause = ms => new Promise(r => setTimeout(r, ms));

/* ---------- Fonctions exécutées dans la page (sérialisées : aucune variable extérieure) ---------- */
/* global document, window, location, KeyboardEvent, MouseEvent */
function outils() {
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const vis = el => !!(el && el.getClientRects().length);
  const txt = el => norm(el.innerText || el.textContent);
  const all = sel => [...document.querySelectorAll(sel)].filter(vis);
  const M = {
    norm, vis, txt, all,
    parTexte(sel, t, exact = true) { const n = norm(t); return all(sel).find(e => exact ? txt(e) === n : txt(e).includes(n)) || null; },
    clic(el) { if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; },
    saisir(el, v) {
      const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
      el.focus(); d.set.call(el, v);
      for (const t of ['input', 'change']) el.dispatchEvent(new Event(t, { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
    },
    etape() { const m = /etape\s*(\d)\s*\/\s*3/.exec(norm(document.body ? document.body.innerText : '')); return m ? +m[1] : 0; },
    cookies() { const b = document.querySelector('.cc-dismiss, [aria-label="dismiss cookie message"]'); if (b && vis(b)) b.click(); },
    /* liste des services : ng-select (ouverture au « mousedown », liste virtuelle : 10 lignes affichées, d'où la recherche
       par le champ d'en-tête) ; mat-select reste reconnu au cas où le portail en changerait */
    champServices() {
      const ng = all('ng-select').find(s => s.classList.contains('serviceSelect') || txt(s).includes('liste des services'));
      if (ng) return { type: 'ng', el: ng };
      const mat = all('mat-select, [role="combobox"]').find(s => { const f = s.closest('mat-form-field, .mat-mdc-form-field') || s.parentElement; return f && txt(f).includes('liste des services'); });
      return mat ? { type: 'mat', el: mat } : null;
    },
    panneauServices() { return document.querySelector('ng-dropdown-panel') || document.querySelector('.cdk-overlay-pane'); },
    /* bouton « suivant » de l'assistant : en-tête d'étape, sinon flèche */
    allerEtape(n, libelle) {
      const tab = all('[role="tab"], .mat-step-header').find(e => txt(e).includes(norm(libelle)));
      if (tab) { tab.click(); return 'entete'; }
      const f = all('[mattooltip="Suivant"], [ng-reflect-message="Suivant"], [aria-label="Suivant"]')[0]
        || all('button').find(b => { const i = b.querySelector('mat-icon, .material-icons'); return i && /^(arrow_forward|arrow_circle_right|navigate_next|arrow_forward_ios|east)$/.test(txt(i)); });
      if (f) { f.click(); return 'fleche'; }
      return null;
    }
  };
  window.__md = M;
  return true;
}
function pageEtat() {
  const M = window.__md;
  const mdp = document.querySelector('input[formcontrolname="password"], input[type="password"]');
  const alerte = M.all('.alert, mat-error, .mat-mdc-snack-bar-label, .toast-message, .invalid-feedback').map(M.txt).filter(Boolean).join(' · ');
  const corps = M.norm(document.body ? document.body.innerText : '');
  const connecte = !!document.querySelector('[mattooltip="Déconnexion"], [aria-label="Déconnexion"], [title="Déconnexion"]') || corps.includes('power_settings_new');
  return { chemin: location.pathname, login: !!(mdp && M.vis(mdp)), connecte, alerte, etape: M.etape(), charge: document.readyState === 'complete' && !!document.querySelector('app-root *, [ng-version] *') };
}
function pageConnexion(a) {
  const M = window.__md; M.cookies();
  const mail = document.querySelector('input[formcontrolname="email"]') || document.querySelector('input[type="email"], input[type="text"]');
  const mdp = document.querySelector('input[formcontrolname="password"], input[type="password"]');
  if (!mail || !mdp) return 'champs de connexion introuvables';
  M.saisir(mail, a.identifiant); M.saisir(mdp, a.motDePasse);
  const b = document.querySelector('button[type="submit"]') || M.parTexte('button', 'connexion');
  if (!b) return 'bouton CONNEXION introuvable';
  if (b.disabled) return 'formulaire refusé par la page (champs vides ?)';
  b.click(); return '';
}
function pageFavori(a) {
  const M = window.__md; M.cookies();
  const fav = M.parTexte('button', a.favori);
  if (!fav) return { ok: false, attente: true };
  const item = M.parTexte('[role="menuitem"], .mat-mdc-menu-item, .mat-menu-item', 'appliquer');
  if (item) { item.click(); return { ok: true }; }
  fav.click(); return { ok: false, menu: true };
}
function pageFavoris() { const M = window.__md; return M.all('button').map(b => (b.innerText || '').replace(/\s+/g, ' ').trim()).filter(t => t && !/^control_point$/.test(t)).slice(0, 40); }
function pageEtape(a) { const M = window.__md; if (M.etape() === a.n) return 'deja'; return M.allerEtape(a.n, a.libelle); }
/* Liste des services : composant ng-select (s'ouvre au « mousedown », liste virtuelle de 10 lignes affichées,
   d'où la recherche par le champ d'en-tête). mat-select reste reconnu au cas où le portail en changerait. */
function pageServiceOuvrir() {
  const c = window.__md.champServices();
  if (!c) return false;
  if (document.querySelector('ng-dropdown-panel .ng-option, .cdk-overlay-pane mat-option, .cdk-overlay-pane [role="option"]')) return true;
  if (c.type === 'ng') {
    const cible = c.el.querySelector('.ng-select-container') || c.el;
    cible.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  } else c.el.click();
  return !!document.querySelector('ng-dropdown-panel, .cdk-overlay-pane');
}
function pageServiceChoisir(a) {
  const M = window.__md;
  const pane = M.panneauServices();
  if (!pane) return { ok: false, msg: 'liste des services non ouverte' };
  const opts = () => [...pane.querySelectorAll('.ng-option, mat-option, [role="option"]')].filter(o => !o.classList.contains('ng-option-disabled'));
  const choisi = o => o.getAttribute('aria-selected') === 'true' || o.classList.contains('ng-option-selected');
  const code = M.norm(a.service);
  // désélectionne tout autre service resté coché
  for (const o of opts()) if (choisi(o) && !M.txt(o).includes(code)) o.click();
  const cherche = pane.querySelector('.ng-dropdown-header input, input');
  if (cherche && a.etape === 1) { M.saisir(cherche, a.service); cherche.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: String(a.service).slice(-1) })); return { ok: false, attente: true }; }
  const o = opts().find(x => M.txt(x).includes(code));
  if (!o) return { ok: false, msg: `service « ${a.service} » absent de la liste`, liste: opts().slice(0, 30).map(x => x.textContent.replace(/\s+/g, ' ').trim()) };
  if (!choisi(o)) o.click();
  return { ok: true, libelle: o.textContent.replace(/\s+/g, ' ').trim() };
}
function pageServiceFermer() {
  if (document.querySelector('ng-dropdown-panel')) { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  const bd = document.querySelector('.cdk-overlay-backdrop'); if (bd) bd.click();
  const c = window.__md.champServices();
  return c ? (c.el.innerText || '').replace(/[×\s]+/g, ' ').replace(/^\s*liste des services\s*/i, '').trim() : '';
}
function pageAnnees(a) {
  const M = window.__md, res = {};
  const cases = M.all('mat-checkbox, .mat-mdc-checkbox');
  for (const y of a.annees) {
    const cb = cases.find(c => M.txt(c) === String(y));
    const inp = cb && cb.querySelector('input[type="checkbox"]');
    if (!inp) { res[y] = 'absente'; continue; }
    if (!inp.checked || inp.indeterminate) inp.click();
    res[y] = inp.checked && !inp.indeterminate ? 'cochée' : 'à revoir';
  }
  return res;
}
/* bouton « Déconnexion » du portail (icône power_settings_new) */
function pageDeconnexion() {
  const M = window.__md;
  const b = [...document.querySelectorAll('[mattooltip="Déconnexion"], [aria-label="Déconnexion"], [title="Déconnexion"]')].find(M.vis)
    || M.all('mat-icon, .material-icons, span, i').find(e => M.txt(e) === 'power_settings_new');
  if (!b) return false;
  (b.closest('button, a') || b).click();
  return true;
}
function pageXlsx() { const M = window.__md; const t = M.parTexte('*', 'format xlsx'); if (!t) return false; M.clic(t.closest('mat-card, .card, button, a') || t); return true; }

/* ---------- Pilotage ---------- */
class Recuperation {
  constructor(opts) {
    this.o = Object.assign({ visible: false, delai: 180000, log: () => {} }, opts);
    this.win = null;
  }
  async js(fn, arg) {
    const w = this.win;
    if (!w || w.isDestroyed()) throw new Error('fenêtre MonDosimètre fermée');
    return w.webContents.executeJavaScript(`(${outils})(); (${fn})(${JSON.stringify(arg === undefined ? null : arg)})`, true);
  }
  async attendre(test, ms, quoi) {
    const fin = Date.now() + ms;
    for (;;) {
      let r = null;
      try { r = await test(); } catch (e) { /* page en cours de chargement */ }
      if (r) return r;
      if (Date.now() > fin) throw new Error('délai dépassé : ' + quoi);
      await pause(500);
    }
  }
  async charger(url) {
    await this.win.loadURL(url).catch(() => {});   // une redirection interne d'Angular rejette parfois la promesse : l'état est vérifié ensuite
    // attendre un état stable : formulaire de connexion affiché, ou session ouverte (bouton de déconnexion)
    return this.attendre(async () => { const e = await this.js(pageEtat); return e.charge && (e.login || e.connecte) ? e : null; }, 30000, 'chargement de ' + url);
  }
  async connecter() {
    const { identifiant, motDePasse, log } = this.o;
    if (!identifiant || !motDePasse) throw new Error('identifiant ou mot de passe MonDosimètre non renseigné (Configuration → MonDosimètre)');
    log('MonDosimètre : connexion…');
    const err = await this.js(pageConnexion, { identifiant, motDePasse });
    if (err) throw new Error('connexion : ' + err);
    const e = await this.attendre(async () => { const s = await this.js(pageEtat); return (!s.login && s.connecte) || s.alerte ? s : null; }, 30000, 'réponse à la connexion');
    if (e.login || !e.connecte) throw new Error('connexion refusée' + (e.alerte ? ' : ' + e.alerte : ' (identifiant ou mot de passe ?)'));
  }
  async executer() {
    const { favori, service, annees, dossier, log } = this.o;
    const ses = session.fromPartition(PARTITION);
    this.win = new BrowserWindow({ show: this.o.visible, width: 1300, height: 900, title: 'MonDosimètre — DOSI Ambiance', autoHideMenuBar: true,
      webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
    this.win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(BASE + '/')) e.preventDefault(); });

    // téléchargement : premier fichier reçu dans cette session
    fs.mkdirSync(dossier, { recursive: true });
    let finTelechargement;
    const telechargement = new Promise((res, rej) => { finTelechargement = { res, rej }; });
    telechargement.catch(() => {});   // rejet sans objet si l'opération échoue avant l'export
    const surTelechargement = (e, item) => {
      const nom = path.basename(item.getFilename() || 'Extraction_monDosimetre.xlsx').replace(/[^A-Za-z0-9_. -]/g, '_');
      const dest = path.join(dossier, nom.toLowerCase().endsWith('.xlsx') ? nom : nom + '.xlsx');
      item.setSavePath(dest);
      item.once('done', (ev, etat) => etat === 'completed' ? finTelechargement.res(dest) : finTelechargement.rej(new Error('téléchargement ' + etat)));
    };
    ses.on('will-download', surTelechargement);
    this.win.on('closed', () => finTelechargement.rej(new Error('fenêtre MonDosimètre fermée')));

    try {
      // 1. connexion (session vide : la précédente a été effacée)
      let e = await this.charger(URL_ACCUEIL);
      if (e.login) await this.connecter();
      // 2. générateur Excel (si la session a expiré entre-temps, nouvelle connexion)
      log('MonDosimètre : générateur Excel, favori « ' + favori + ' »');
      e = await this.charger(URL_GENERATEUR);
      if (e.login) { await this.connecter(); e = await this.charger(URL_GENERATEUR); }
      if (e.login) throw new Error('session refusée par le portail');
      // 3. favori → Appliquer
      await this.attendre(async () => (await this.js(pageFavori, { favori })).ok, 25000, `favori « ${favori} »`)
        .catch(async err => { const l = await this.js(pageFavoris).catch(() => []); throw new Error(`${err.message} (boutons vus : ${l.join(', ') || 'aucun'})`); });
      await pause(1500);
      // 4. filtres : service et années
      await this.attendre(async () => { const r = await this.js(pageEtape, { n: 2, libelle: 'choix des filtres' }); await pause(800); return r && (await this.js(pageEtat)).etape === 2; }, 15000, 'étape 2 (filtres)');
      if (service) {
        await this.attendre(() => this.js(pageServiceOuvrir), 15000, 'liste des services');
        await pause(800);
        await this.js(pageServiceChoisir, { service, etape: 1 });
        await pause(1200);
        const r = await this.js(pageServiceChoisir, { service, etape: 2 });
        if (!r.ok) throw new Error(r.msg + (r.liste ? ' (vus : ' + r.liste.join(' | ') + ')' : ''));
        const aff = await this.js(pageServiceFermer);
        log('MonDosimètre : service ' + r.libelle + (aff ? ' (' + aff + ')' : ''));
        await pause(800);
      }
      await this.js(pageAnnees, { annees });            // 1er passage : coche ; le 2e relit l'état
      await pause(600);
      const ann2 = await this.js(pageAnnees, { annees });
      // une année absente du portail (ex. nouvelle année en janvier, avant tout dosimètre) est ignorée ; il en faut au moins une cochée
      const ko = Object.entries(ann2).filter(([, v]) => v === 'à revoir');
      if (ko.length) throw new Error('période de port : ' + ko.map(([y, v]) => y + ' ' + v).join(', '));
      const cochees = Object.keys(ann2).filter(y => ann2[y] === 'cochée'), absentes = Object.keys(ann2).filter(y => ann2[y] === 'absente');
      if (!cochees.length) throw new Error('période de port : année(s) ' + absentes.join(', ') + ' absente(s) du portail');
      log('MonDosimètre : années ' + cochees.join(', ') + (absentes.length ? ' (absente(s) du portail, ignorée(s) : ' + absentes.join(', ') + ')' : ''));
      // 5. export XLSX
      await this.attendre(async () => { const r = await this.js(pageEtape, { n: 3, libelle: 'export du fichier' }); await pause(800); return r && (await this.js(pageEtat)).etape === 3; }, 15000, 'étape 3 (export)');
      if (!await this.js(pageXlsx)) throw new Error('bouton « Format XLSX » introuvable');
      log('MonDosimètre : export demandé, attente du fichier…');
      const fichier = await Promise.race([telechargement, pause(this.o.delai).then(() => { throw new Error('délai dépassé : fichier d\'export'); })]);
      return { fichier };
    } finally {
      ses.removeListener('will-download', surTelechargement);
    }
  }
  /* fin de récupération (réussie ou non) : déconnexion du compte sur le portail, puis fenêtre détruite et session effacée */
  async deconnecter() {
    const log = this.o.log;
    let compte = 'pas de session ouverte';
    try {
      if (this.win && !this.win.isDestroyed()) {
        const e = await this.js(pageEtat).catch(() => null);
        if (e && e.connecte && !e.login) {
          if (await this.js(pageDeconnexion)) {
            const fin = await this.attendre(async () => (await this.js(pageEtat)).login, 10000, 'page de connexion après déconnexion').then(() => true, () => false);
            compte = fin ? 'compte déconnecté' : 'déconnexion demandée (page de connexion non revue)';
          } else compte = 'bouton Déconnexion introuvable';
        }
      }
    } catch (err) { compte = 'déconnexion impossible (' + err.message + ')'; }
    this.fermer();
    await viderSession(session.fromPartition(PARTITION));
    log('MonDosimètre : ' + compte + ', fenêtre fermée, session effacée.');
    return compte;
  }
  fermer() { if (this.win && !this.win.isDestroyed()) this.win.destroy(); }
}

/* efface tout ce que la session garde : cookies, stockage local, cache, authentification, connexions ouvertes */
async function viderSession(ses) {
  await ses.clearStorageData().catch(() => {});
  await ses.clearCache().catch(() => {});
  await ses.clearAuthCache().catch(() => {});
  if (typeof ses.closeAllConnections === 'function') await ses.closeAllConnections().catch(() => {});
}
/* au démarrage : session laissée sur le disque par une version antérieure */
async function purgerAncienne() { await viderSession(session.fromPartition(ANCIENNE_PARTITION)); }

/* Années à cocher : celles des périodes demandées ; par défaut l'année en cours, et la précédente de janvier à mars
   (traitement de décembre et du 4e trimestre). */
function anneesParDefaut(d = new Date()) { const y = d.getFullYear(); return d.getMonth() < 3 ? [y - 1, y] : [y]; }

/* Ouverture visible, pour finir à la main : le premier fichier téléchargé dans la fenêtre est récupéré. */
function ouvrirVisible({ dossier, log, surFichier }) {
  const ses = session.fromPartition(PARTITION);
  const win = new BrowserWindow({ show: true, width: 1300, height: 900, title: 'MonDosimètre — DOSI Ambiance', autoHideMenuBar: true,
    webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(BASE + '/')) e.preventDefault(); });
  fs.mkdirSync(dossier, { recursive: true });
  const dl = (e, item, wc) => {
    if (wc !== win.webContents) return;
    const nom = path.basename(item.getFilename() || 'Extraction_monDosimetre.xlsx').replace(/[^A-Za-z0-9_. -]/g, '_');
    const dest = path.join(dossier, nom);
    item.setSavePath(dest);
    item.once('done', (ev, etat) => { if (etat === 'completed') { log('MonDosimètre : fichier reçu ' + nom); surFichier(dest); } });
  };
  ses.on('will-download', dl);
  // à la fermeture : clic sur « Déconnexion » si la session est ouverte, puis session effacée
  let fin = false;
  win.on('close', e => {
    if (fin) return;
    e.preventDefault(); fin = true;
    (async () => {
      let ok = false;
      try {
        ok = await win.webContents.executeJavaScript(`(${outils})(); (() => { const e = (${pageEtat})(); return e.connecte && !e.login ? (${pageDeconnexion})() : false; })()`, true);
        if (ok) await pause(2500);
      } catch (err) { /* page fermée */ }
      if (!win.isDestroyed()) win.destroy();
      log('MonDosimètre : fenêtre fermée' + (ok ? ', compte déconnecté' : '') + ', session effacée.');
    })();
  });
  win.on('closed', () => { ses.removeListener('will-download', dl); viderSession(ses); });
  win.loadURL(URL_GENERATEUR);
  return win;
}

/* garde les n fichiers les plus récents du dossier des extractions */
function menage(dossier, n = 12) {
  try {
    const f = fs.readdirSync(dossier).filter(x => /\.xlsx$/i.test(x)).map(x => ({ x, t: fs.statSync(path.join(dossier, x)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const { x } of f.slice(n)) fs.unlinkSync(path.join(dossier, x));
  } catch (e) { /* dossier absent */ }
}

async function recuperer(opts) {
  const r = new Recuperation(opts);
  let res, err;
  try { res = await r.executer(); } catch (e) { err = e; }
  const deconnexion = await r.deconnecter();      // toujours : succès, erreur ou délai dépassé
  if (err) throw err;
  return Object.assign(res, { deconnexion });
}

module.exports = { recuperer, ouvrirVisible, anneesParDefaut, menage, purgerAncienne, viderSession, PARTITION, ANCIENNE_PARTITION, BASE, _page: { outils, pageEtat, pageConnexion, pageFavori, pageEtape, pageServiceOuvrir, pageServiceChoisir, pageServiceFermer, pageAnnees, pageXlsx, pageDeconnexion } };
