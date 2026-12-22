'use strict';
/* DOSI Ambiance — processus principal (Electron)
   Même architecture que SPRE Terrain : application portable, base SQLite locale + base réseau synchronisée,
   protocole app:// (pages servies depuis app.asar), API exposée par preload.js, mise à jour par app.asar signé. */
const { app, BrowserWindow, ipcMain, protocol, net, dialog, shell, Menu, screen, utilityProcess, safeStorage } = require('electron');
// une seule instance : la seconde s'arrête avant de toucher aux fichiers de données
if (!app.requestSingleInstanceLock()) { app.exit(0); process.exit(0); }
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { Store, uuid } = require('./db');
const seed = require('./seed');
const maj = require('./updater');
const { autorise } = require('./ouverture');
const monDosi = require('./mondosimetre');

const ROOT = path.join(__dirname, '..');           // src/
const UI = path.join(ROOT, 'renderer');
const AIDE = path.join(ROOT, 'aide');
const SHARED = path.join(ROOT, 'shared');
const NOM = 'DOSI Ambiance', EXE = 'DOSI_Ambiance';

/* ---------- Dossier de données : à côté du programme (DOSI_Ambiance.exe) s'il est accessible en écriture, sinon profil utilisateur ---------- */
function pickDataDir() {
  if (process.env.DOSI_DATA_DIR) return process.env.DOSI_DATA_DIR;
  if (app.isPackaged) {
    const d = path.join(path.dirname(process.execPath), 'DOSI_Ambiance_donnees');
    try { fs.mkdirSync(d, { recursive: true }); const t = path.join(d, '.ecriture'); fs.writeFileSync(t, 'ok'); fs.unlinkSync(t); return d; } catch (e) { /* dossier protégé */ }
  }
  return path.join(app.getPath('userData'), 'donnees');
}
const DATA_DIR = pickDataDir();
fs.mkdirSync(DATA_DIR, { recursive: true });
const EXPORTS = path.join(DATA_DIR, 'exports');     // copie de chaque XML / PDF produit
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const LOG_FILE = path.join(DATA_DIR, 'journal.log');

const DEFAULT_CONFIG = {
  deviceName: os.hostname(),
  deviceId: null,
  netDbPath: '',                 // ex. \\serveur\partage\SPRE\dosi_ambiance.sqlite
  syncIntervalSec: 60,
  vkbd: false,                   // clavier virtuel (tablette tactile)
  vkbdLayout: 'azerty',
  fullscreen: false,
  zoom: 'auto',
  installation: '',              // dernière installation choisie
  majSource: 'github',
  majDossier: '',
  majAuto: true,
  pdfDir: ''
};
let CONFIG = Object.assign({}, DEFAULT_CONFIG);
try { Object.assign(CONFIG, JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'))); } catch (e) { /* première ouverture */ }
if (!CONFIG.deviceId) CONFIG.deviceId = 'P-' + uuid().slice(0, 8);
function saveConfig() { fs.writeFileSync(CONFIG_FILE, JSON.stringify(CONFIG, null, 2)); }
saveConfig();

/* ---------- Journal ---------- */
const LOG = [];
function log(msg) {
  const line = new Date().toLocaleString('fr-FR') + ' · ' + msg;
  LOG.push(line); if (LOG.length > 300) LOG.shift();
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 2 * 1048576) fs.renameSync(LOG_FILE, LOG_FILE + '.1');
    fs.appendFileSync(LOG_FILE, line + os.EOL);
  } catch (e) {}
  send('log', line);
}

/* ---------- Protocole app:// ---------- */
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
function inside(base, p) { const r = path.relative(base, p); return r && !r.startsWith('..') && !path.isAbsolute(r); }
/* fichiers produits par l'application (XML, PDF, Excel) : seuls fichiers que l'interface peut faire ouvrir */
const PRODUITS = new Set();
function registerProtocol() {
  protocol.handle('app', async (req) => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    const servir = (base, f, filtre) => (!inside(base, f) || (filtre && !filtre.test(f)) || !fs.existsSync(f)) ? new Response('Introuvable', { status: 404 }) : net.fetch(pathToFileURL(f).toString());
    if (u.host === 'ui') return servir(UI, path.join(UI, rel || 'index.html'));
    if (u.host === 'shared') return servir(SHARED, path.join(SHARED, rel));
    if (u.host === 'aide') return servir(AIDE, path.join(AIDE, rel || 'index.html'), /\.(html|css|png)$/);
    if (u.host === 'logo') { const f = path.join(DATA_DIR, 'logo.png'); return fs.existsSync(f) ? net.fetch(pathToFileURL(f).toString()) : new Response(null, { status: 204 }); }
    return new Response('', { status: 404 });
  });
}

/* ---------- Base de données ---------- */
let win = null;
function send(ch, payload) { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); }
let lastDb = null;
const store = new Store({
  localPath: path.join(DATA_DIR, 'dosi_ambiance_local.sqlite'),
  deviceId: CONFIG.deviceId,
  netPath: CONFIG.netDbPath,
  onStatus: s => { lastDb = s; send('status', { db: s }); },
  onData: () => send('data-changed', {}),
  log,
  auteur: () => auteurCourant()
});
let checkTimer = null, syncTimer = null;
function startLoops() {
  clearInterval(checkTimer); clearInterval(syncTimer);
  checkTimer = setInterval(() => store.check(), 10000);
  syncTimer = setInterval(() => { if (store.status.reachable) store.sync('périodique'); }, Math.max(15, +CONFIG.syncIntervalSec || 60) * 1000);
}

/* ---------- Fenêtre ---------- */
function facteurZoom() {
  const z = CONFIG.zoom;
  if (z !== 'auto' && z !== undefined && z !== null && +z > 0) return +z;
  if (!win || win.isDestroyed()) return 1;
  const [w, h] = win.getContentSize();
  return Math.round(Math.max(0.75, Math.min(1.6, Math.min(w / 1280, h / 800))) * 100) / 100;
}
function appliquerZoom() { if (win && !win.isDestroyed()) win.webContents.setZoomFactor(facteurZoom()); }
function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1366, width), height: Math.min(900, height), minWidth: 800, minHeight: 560,
    title: NOM, backgroundColor: '#f3f4f6', show: false, autoHideMenuBar: true,
    fullscreen: !!CONFIG.fullscreen,
    icon: path.join(UI, 'img', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false }
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { win.show(); if (!CONFIG.fullscreen) win.maximize(); });
  win.webContents.on('did-finish-load', appliquerZoom);
  let tz = null; win.on('resize', () => { clearTimeout(tz); tz = setTimeout(appliquerZoom, 150); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  win.loadURL('app://ui/index.html');
}

/* ---------- IPC ---------- */
function h(ch, fn) { ipcMain.handle(ch, async (e, ...a) => { try { return await fn(...a); } catch (err) { log('Erreur ' + ch + ' : ' + err.message); throw err; } }); }

/* ---------- Opérateur et mode administrateur ----------
   Opérateur = compte Windows (tracé dans l'historique). Le traitement des périodes et le calendrier sont ouverts à tous ;
   le référentiel (installations, seuils, points, paramètres SARA) et la mise à jour demandent le mode administrateur.
   Le mot de passe (au moins 6 caractères) est enregistré haché (PBKDF2) dans la base, donc partagé par la base réseau. */
const COMPTE = String(process.env.DOSI_UTILISATEUR || (() => { try { return os.userInfo().username; } catch (e) { return process.env.USERNAME || ''; } })()).trim();
let adminJusqua = 0, adminEchecs = 0, adminBloqueJusqua = 0;
const ADMIN_DUREE = 30 * 60 * 1000;
const adminActif = () => Date.now() < adminJusqua;
function auteurCourant() { return (COMPTE || '?') + (adminActif() ? ' (administrateur)' : ''); }
function identite() { return { compte: COMPTE, admin: adminActif(), adminJusqua, adminDefini: !!store.getParam('admin_mdp', null) }; }
function exiger(ok, quoi) {
  if (ok) { if (adminActif()) adminJusqua = Date.now() + ADMIN_DUREE; return; }
  log(`Action refusée (${quoi}) — compte ${COMPTE}.`);
  throw new Error(`Mode administrateur nécessaire pour ${quoi} (bouton 🔑).`);
}
const TABLES_LIBRES = new Set(['periodes', 'traitements']);
const PARAMS_LIBRES = new Set(['derniere_extraction']);
const exigerTable = (t) => exiger(TABLES_LIBRES.has(t) || adminActif(), 'modifier « ' + t + ' »');
let notifDroits = '';
function envoyerDroits() { const d = identite(); const k = JSON.stringify(d); if (k !== notifDroits) { notifDroits = k; send('droits', d); } }
setInterval(() => { if (adminJusqua && !adminActif()) { adminJusqua = 0; log('Mode administrateur terminé (inactivité).'); } envoyerDroits(); }, 15000);

const mdpHash = (mdp, sel) => crypto.pbkdf2Sync(String(mdp), 'dosi-admin:' + sel, 200000, 32, 'sha256').toString('hex');
h('droits:get', () => identite());
h('admin:connexion', (mdp) => {
  if (Date.now() < adminBloqueJusqua) throw new Error('Trop d\'essais : réessayez dans quelques secondes.');
  const enr = store.getParam('admin_mdp', null);
  if (!enr) throw new Error('Aucun mot de passe administrateur n\'est encore défini.');
  const ok = crypto.timingSafeEqual(Buffer.from(enr.hash, 'hex'), Buffer.from(mdpHash(mdp || '', enr.sel), 'hex'));
  if (!ok) { if (++adminEchecs >= 5) { adminBloqueJusqua = Date.now() + 30000; adminEchecs = 0; } log(`Mot de passe administrateur erroné (compte ${COMPTE}).`); return false; }
  adminEchecs = 0; adminJusqua = Date.now() + ADMIN_DUREE; log(`Mode administrateur ouvert (compte ${COMPTE}).`); envoyerDroits(); return true;
});
h('admin:deconnexion', () => { adminJusqua = 0; log('Mode administrateur fermé.'); envoyerDroits(); return true; });
h('admin:definir', (mdp) => {
  if (store.getParam('admin_mdp', null)) exiger(adminActif(), 'changer le mot de passe administrateur');
  if (String(mdp || '').length < 6) throw new Error('le mot de passe doit comporter au moins 6 caractères');
  const sel = crypto.randomBytes(16).toString('hex');
  store.save('params', { id: 'admin_mdp', valeur: { sel, hash: mdpHash(mdp, sel) } }, { motif: 'mot de passe administrateur défini' });
  adminJusqua = Date.now() + ADMIN_DUREE; log(`Mot de passe administrateur défini (compte ${COMPTE}).`); envoyerDroits(); return true;
});

const PARAM_INTERDIT = new Set(['admin_mdp']);
const filtre = (t, o) => t === 'params' && PARAM_INTERDIT.has(o.id) ? Object.assign({}, o, { valeur: null }) : o;
h('db:list', (t, o) => store.list(t, o).map(x => filtre(t, x)));
h('db:get', (t, id) => { const x = store.get(t, id); return x ? filtre(t, x) : x; });
h('db:save', (t, o, ctx) => { exigerTable(t); return store.save(t, o, ctx); });
h('db:saveMany', (t, l, ctx) => { exigerTable(t); return store.saveMany(t, l, ctx); });
h('db:remove', (t, id, ctx) => { exigerTable(t); return store.remove(t, id, ctx); });
h('db:historique', (o) => store.historique(o));
h('param:get', (k, d) => PARAM_INTERDIT.has(k) ? d : store.getParam(k, d));
h('param:set', (k, v) => { if (PARAM_INTERDIT.has(k)) throw new Error('paramètre protégé'); exiger(PARAMS_LIBRES.has(k) || adminActif(), 'modifier les paramètres'); return store.setParam(k, v); });
h('sync:now', () => store.status.reachable || CONFIG.netDbPath ? store.sync('manuelle') : { ok: false, msg: 'Aucun emplacement réseau configuré.' });
h('net:check', () => store.check());
h('status:get', () => ({ db: lastDb || store.status, config: CONFIG, dataDir: DATA_DIR, version: app.getVersion(), log: LOG.slice(-100) }));
h('config:get', () => CONFIG);
const CONFIG_MODIFIABLE = ['deviceName', 'netDbPath', 'syncIntervalSec', 'vkbd', 'vkbdLayout', 'fullscreen', 'zoom', 'installation', 'majSource', 'majDossier', 'majAuto'];
const CONFIG_LIBRE = new Set(['installation', 'vkbd', 'vkbdLayout', 'fullscreen', 'zoom']);
h('config:set', async (patch) => {
  const before = Object.assign({}, CONFIG);
  patch = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => CONFIG_MODIFIABLE.includes(k)));
  if (Object.keys(patch).some(k => !CONFIG_LIBRE.has(k))) exiger(adminActif(), 'modifier la configuration du poste');
  Object.assign(CONFIG, patch); saveConfig();
  if (patch.netDbPath !== undefined && patch.netDbPath !== before.netDbPath) { log('Emplacement de la base réseau : ' + (CONFIG.netDbPath || '(aucun)')); await store.setNetPath(CONFIG.netDbPath); }
  if (patch.syncIntervalSec !== undefined) startLoops();
  if (patch.fullscreen !== undefined && win) win.setFullScreen(!!CONFIG.fullscreen);
  if (patch.zoom !== undefined) appliquerZoom();
  return CONFIG;
});
async function dossierAccessible(dir, ms = 6000) { return Promise.race([fs.promises.stat(dir).then(s => s.isDirectory()), new Promise(r => setTimeout(() => r(false), ms))]).catch(() => false); }
async function testerDossier(dir) {
  const t0 = Date.now(), ok = await dossierAccessible(dir);
  let writable = false;
  if (ok) { const probe = path.join(dir, '.dosi_test_' + CONFIG.deviceId); writable = await fs.promises.writeFile(probe, 'ok').then(() => fs.promises.unlink(probe)).then(() => true).catch(() => false); }
  return { ok, writable, ms: Date.now() - t0 };
}
h('net:test', async (p) => Object.assign(await testerDossier(path.dirname(p || '')), { exists: !!p && fs.existsSync(p) }));
h('dir:test', (d) => testerDossier(String(d || '')));

h('dialog:openDir', async (opts = {}) => {
  const r = await dialog.showOpenDialog(win, { title: opts.title || 'Choisir un dossier', defaultPath: opts.defaultPath, properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

/* Lecture / écriture Excel dans un processus isolé et limité dans le temps (SheetJS) */
function excelIsole(msg, delai = 60000) {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(path.join(__dirname, 'excel_worker.js'), [], { serviceName: NOM + ' - Excel' });
    const t = setTimeout(() => { child.kill(); reject(new Error('lecture du fichier Excel trop longue (arrêtée après ' + delai / 1000 + ' s)')); }, delai);
    child.once('message', m => { clearTimeout(t); child.kill(); m.ok ? resolve(m.data) : reject(new Error(m.error)); });
    child.once('exit', code => { clearTimeout(t); reject(new Error('le traitement du fichier Excel s\'est arrêté (code ' + code + ')')); });
    child.postMessage(msg);
  });
}
h('excel:read', async (opts = {}) => {
  const dernier = store.getParam('derniere_extraction', null);
  const r = await dialog.showOpenDialog(win, { title: opts.title || 'Ouvrir un fichier Excel', defaultPath: opts.extraction && dernier ? dernier : undefined, properties: ['openFile'], filters: [{ name: 'Excel', extensions: ['xlsx', 'xlsm', 'xls', 'csv'] }] });
  if (r.canceled) return null;
  const x = await excelIsole({ op: 'read', file: r.filePaths[0] });
  if (opts.extraction) store.setParam('derniere_extraction', path.dirname(r.filePaths[0]));
  if (x.tronque) log(`Lecture Excel ${x.name} : limitée aux ${x.maxLignes} premières lignes.`);
  return x;
});
h('excel:write', async (defaultName, sheets) => {
  const r = await dialog.showSaveDialog(win, { title: 'Exporter en Excel', defaultPath: path.join(app.getPath('documents'), path.basename(String(defaultName))), filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
  if (r.canceled) return null;
  await excelIsole({ op: 'write', file: r.filePath, sheets });
  PRODUITS.add(path.resolve(r.filePath)); log('Export Excel : ' + r.filePath);
  return r.filePath;
});

/* ---------- Récupération automatique de l'extraction MonDosimètre ----------
   Réglages propres au poste, dans DOSI_Ambiance_donnees\mondosimetre.json (jamais dans la base réseau).
   Le mot de passe est chiffré par Windows (safeStorage / DPAPI) : seul le compte Windows qui l'a saisi peut le relire,
   et il ne repasse jamais par l'interface. Le fichier téléchargé est rangé dans DOSI_Ambiance_donnees\extractions. */
const MD_FILE = path.join(DATA_DIR, 'mondosimetre.json');
const EXTRACTIONS = path.join(DATA_DIR, 'extractions');
const MD_DEFAUT = { identifiant: '', mdp: '', service: 'E0001-36-15', favori: 'LPS annuel', auto: false };
let MD = Object.assign({}, MD_DEFAUT);
try { Object.assign(MD, JSON.parse(fs.readFileSync(MD_FILE, 'utf8'))); } catch (e) { /* pas encore configuré */ }
function saveMd() { fs.writeFileSync(MD_FILE, JSON.stringify(MD, null, 2)); }
const chiffrementDispo = () => { try { return safeStorage.isEncryptionAvailable(); } catch (e) { return false; } };
function lireMdp() {
  if (!MD.mdp) return '';
  try { return safeStorage.decryptString(Buffer.from(MD.mdp, 'base64')); } catch (e) { throw new Error("mot de passe MonDosimètre illisible sur ce compte Windows : le saisir à nouveau (Configuration → MonDosimètre)"); }
}
const mdPublic = () => ({ identifiant: MD.identifiant, service: MD.service, favori: MD.favori, auto: !!MD.auto, mdpEnregistre: !!MD.mdp, chiffrement: chiffrementDispo(), dossier: EXTRACTIONS });
let mdEtat = { enCours: false };
let mdExtraction = null;            // dernier fichier lu : { name, sheets, date, fichier }
let mdPromesse = null;
async function chargerExtraction(fichier, origine, deconnexion) {
  const x = await excelIsole({ op: 'read', file: fichier });
  mdExtraction = { name: x.name, sheets: x.sheets, fichier, date: new Date().toISOString(), origine };
  mdEtat = { enCours: false, ok: true, nom: x.name, fichier, date: mdExtraction.date, origine, deconnexion };
  log(`MonDosimètre : extraction ${x.name} prête (${origine}).`);
  send('mondosimetre', mdEtat);
  return mdEtat;
}
function recupererExtraction(opts = {}) {
  if (mdPromesse) return mdPromesse;
  mdEtat = { enCours: true, debut: new Date().toISOString() }; send('mondosimetre', mdEtat);
  const annees = Array.isArray(opts.annees) && opts.annees.length ? [...new Set(opts.annees.map(Number).filter(y => y > 2000 && y < 2100))].sort() : monDosi.anneesParDefaut();
  mdPromesse = (async () => {
    try {
      const { fichier, deconnexion } = await monDosi.recuperer({ identifiant: MD.identifiant, motDePasse: lireMdp(), favori: MD.favori, service: MD.service, annees, dossier: EXTRACTIONS, log });
      monDosi.menage(EXTRACTIONS);
      return await chargerExtraction(fichier, 'automatique', deconnexion);
    } catch (e) {
      log('MonDosimètre : échec — ' + e.message);
      mdEtat = { enCours: false, ok: false, erreur: e.message, date: new Date().toISOString() };
      send('mondosimetre', mdEtat);
      return mdEtat;
    } finally { mdPromesse = null; }
  })();
  return mdPromesse;
}
h('md:get', () => mdPublic());
h('md:set', (patch = {}) => {
  for (const k of ['identifiant', 'service', 'favori']) if (patch[k] !== undefined) MD[k] = String(patch[k]).trim().slice(0, 200);
  if (patch.auto !== undefined) MD.auto = !!patch.auto;
  if (patch.effacerMdp) MD.mdp = '';
  if (patch.motDePasse) {
    if (!chiffrementDispo()) throw new Error("le chiffrement Windows n'est pas disponible sur ce poste : mot de passe non enregistré");
    MD.mdp = safeStorage.encryptString(String(patch.motDePasse)).toString('base64');
  }
  saveMd(); log('MonDosimètre : réglages enregistrés (compte ' + COMPTE + ').');
  return mdPublic();
});
h('md:lancer', (opts) => recupererExtraction(opts || {}));
h('md:etat', () => mdEtat);
h('md:extraction', () => mdExtraction ? { name: mdExtraction.name, sheets: mdExtraction.sheets, date: mdExtraction.date, origine: mdExtraction.origine } : null);
h('md:ouvrir', () => { monDosi.ouvrirVisible({ dossier: EXTRACTIONS, log, surFichier: f => chargerExtraction(f, 'manuelle').catch(e => log('MonDosimètre : lecture impossible — ' + e.message)) }); return true; });

/* ---------- Fichiers produits : XML SARA et PDF du tableau ----------
   Le dossier de dépôt SARA vient des paramètres enregistrés (jamais de la page) ; une copie est toujours gardée
   dans DOSI_Ambiance_donnees\exports. Si le dossier SARA est inaccessible, l'utilisateur choisit un autre emplacement. */
const nomSur = (n, ext) => { const b = path.basename(String(n || '')); if (!new RegExp('^[A-Za-z0-9_. -]+\\.' + ext + '$').test(b)) throw new Error('nom de fichier invalide : ' + b); return b; };
function copieExport(nom, contenu) { fs.mkdirSync(EXPORTS, { recursive: true }); const f = path.join(EXPORTS, nom); fs.writeFileSync(f, contenu); PRODUITS.add(path.resolve(f)); return f; }
h('sara:ecrire', async (nom, xml, { choisir } = {}) => {
  nom = nomSur(nom, 'xml');
  const contenu = Buffer.from(String(xml), 'utf8');
  const copie = copieExport(nom, contenu);
  const sara = store.getParam('sara', {}) || {};
  let dest = null;
  if (!choisir && sara.dossierXml && await dossierAccessible(sara.dossierXml)) {
    const f = path.join(sara.dossierXml, nom);
    try { await fs.promises.writeFile(f, contenu); dest = f; } catch (e) { log('Dépôt SARA impossible (' + e.message + ')'); }
  }
  if (!dest) {
    const r = await dialog.showSaveDialog(win, { title: sara.dossierXml && !choisir ? 'Dossier SARA inaccessible : enregistrer le fichier XML' : 'Enregistrer le fichier XML SARA', defaultPath: path.join(sara.dossierXml && !choisir ? app.getPath('documents') : (sara.dossierXml || app.getPath('documents')), nom), filters: [{ name: 'XML', extensions: ['xml'] }] });
    if (r.canceled) return { ok: false, copie, msg: 'Fichier XML non déposé (copie conservée dans le dossier des données).' };
    fs.writeFileSync(r.filePath, contenu); dest = r.filePath;
  }
  PRODUITS.add(path.resolve(dest)); log('Fichier XML SARA : ' + dest);
  return { ok: true, chemin: dest, copie };
});
async function pdfBuffer(landscape) {
  return win.webContents.printToPDF({ pageSize: 'A4', landscape: !!landscape, printBackground: true, margins: { marginType: 'custom', top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 } });
}
h('pdf:auto', async (nom, opts = {}) => {
  nom = nomSur(nom, 'pdf');
  const buf = await pdfBuffer(opts.landscape);
  const copie = copieExport(nom, buf);
  const sara = store.getParam('sara', {}) || {};
  let dest = copie;
  if (sara.dossierPdf && await dossierAccessible(sara.dossierPdf)) { try { const f = path.join(sara.dossierPdf, nom); await fs.promises.writeFile(f, buf); dest = f; PRODUITS.add(path.resolve(f)); } catch (e) { log('PDF : dossier inaccessible en écriture (' + e.message + ')'); } }
  log('PDF : ' + dest);
  return { ok: true, chemin: dest, copie };
});
h('pdf:save', async (name, opts = {}) => {
  const r = await dialog.showSaveDialog(win, { title: 'Enregistrer en PDF', defaultPath: path.join(CONFIG.pdfDir || app.getPath('documents'), path.basename(String(name))), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, await pdfBuffer(opts.landscape)); PRODUITS.add(path.resolve(r.filePath));
  CONFIG.pdfDir = path.dirname(r.filePath); saveConfig();
  log('PDF enregistré : ' + r.filePath); shell.openPath(r.filePath);
  return r.filePath;
});
h('print', () => new Promise(res => win.webContents.print({ printBackground: true }, (ok) => res(ok))));
h('fichier:existe', (p) => !p ? false : Promise.race([fs.promises.access(String(p)).then(() => true, () => false), new Promise(r => setTimeout(() => r(false), 4000))]));
const ouvrable = (p) => { const sara = store.getParam('sara', {}) || {}; return autorise(p, { produits: PRODUITS, dataDir: DATA_DIR, exports: EXPORTS, dossiers: [sara.dossierXml, sara.dossierPdf] }); };
h('shell:open', (p) => {
  if (!ouvrable(p)) throw new Error('ouverture non autorisée : ' + path.basename(String(p || '')));
  return shell.openPath(path.resolve(String(p)));
});
h('shell:showItem', (p) => { if (!ouvrable(p)) throw new Error('non autorisé'); shell.showItemInFolder(path.resolve(String(p))); return true; });
h('db:exportCopy', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Copie de la base locale', defaultPath: path.join(app.getPath('documents'), 'dosi_ambiance_' + new Date().toISOString().slice(0, 10) + '.sqlite'), filters: [{ name: 'SQLite', extensions: ['sqlite'] }] });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, store.exportBuffer()); PRODUITS.add(path.resolve(r.filePath));
  return r.filePath;
});
h('db:importMerge', async () => {
  exiger(adminActif(), 'fusionner une autre base');
  const r = await dialog.showOpenDialog(win, { title: 'Fusionner une base SQLite', properties: ['openFile'], filters: [{ name: 'SQLite', extensions: ['sqlite', 'db'] }] });
  if (r.canceled) return null;
  const res = await store.importDatabase(r.filePaths[0]);
  log(`Fusion de ${path.basename(r.filePaths[0])} : ${res.toA} ligne(s) reçue(s).`);
  return res;
});
h('logo:set', async () => {
  exiger(adminActif(), 'changer le logo');
  const r = await dialog.showOpenDialog(win, { title: 'Logo (PNG)', properties: ['openFile'], filters: [{ name: 'Image PNG', extensions: ['png'] }] });
  if (r.canceled) return null;
  fs.copyFileSync(r.filePaths[0], path.join(DATA_DIR, 'logo.png'));
  return true;
});
h('app:quit', () => app.quit());
const MARQUEUR = path.join(DATA_DIR, 'demarrage_ok.txt');
h('app:pret', () => { try { fs.writeFileSync(MARQUEUR, app.getVersion() + ' ' + new Date().toISOString()); } catch (e) {} return true; });
h('app:shortcut', () => {
  if (process.platform !== 'win32') return { ok: false, msg: 'Disponible uniquement sous Windows.' };
  const dir = path.dirname(process.execPath), ico = path.join(dir, EXE + '.ico');
  const lnk = path.join(app.getPath('desktop'), NOM + '.lnk');
  const ok = shell.writeShortcutLink(lnk, 'create', { target: process.execPath, cwd: dir, description: NOM, icon: fs.existsSync(ico) ? ico : process.execPath, iconIndex: 0, appUserModelId: 'fr.spre.dosi-ambiance' });
  log(ok ? 'Raccourci créé : ' + lnk : 'Création du raccourci impossible.');
  return { ok, path: lnk };
});
h('app:openDataDir', () => shell.openPath(DATA_DIR));
h('app:openExports', () => { fs.mkdirSync(EXPORTS, { recursive: true }); return shell.openPath(EXPORTS); });

/* ---------- Mise à jour de l'application (même mécanisme que SPRE Terrain : app.asar signé, .exe inchangé) ---------- */
const MAJ_DIR = path.join(DATA_DIR, 'maj');
const ELECTRON_V = process.versions.electron;
let majPrete = null, majDispo = null;
const majCache = {};
function majInfoBase() {
  const res = process.resourcesPath, bak = path.join(res, 'app.asar.bak');
  let bakVersion = null;
  try { if (fs.existsSync(bak)) bakVersion = maj.asarPackage(fs.readFileSync(bak)).version; } catch (e) {}
  return { actuelle: app.getVersion(), electron: ELECTRON_V, installable: app.isPackaged && process.platform === 'win32',
    ecriture: app.isPackaged ? maj.canWrite(res) : false, dossierProgramme: path.dirname(process.execPath), precedente: bakVersion, prete: majPrete ? majPrete.version : null };
}
async function majCheck() {
  const base = majInfoBase();
  try {
    let dispo = null;
    if (CONFIG.majSource === 'dossier') {
      if (!CONFIG.majDossier) throw new Error('aucun dossier de mise à jour configuré');
      dispo = await Promise.race([maj.checkDir(CONFIG.majDossier), new Promise((_, r) => setTimeout(() => r(new Error('dossier inaccessible')), 8000))]);
    } else dispo = await maj.checkGithub(net.fetch, majCache);
    majDispo = dispo;
    return Object.assign(base, { dispo, nouvelle: !!dispo && maj.cmpVer(dispo.version, base.actuelle) > 0, source: CONFIG.majSource });
  } catch (e) { return Object.assign(base, { erreur: e.message, source: CONFIG.majSource }); }
}
h('maj:etat', () => majInfoBase());
h('maj:check', () => majCheck());
h('maj:telecharger', async () => {
  exiger(adminActif(), 'mettre à jour l\'application');
  const info = majDispo;
  if (!info) throw new Error("rechercher d'abord une mise à jour");
  await fs.promises.mkdir(MAJ_DIR, { recursive: true });
  const zip = path.join(MAJ_DIR, path.basename(info.nom));
  if (info.source === 'github') await maj.fetchTo(net.fetch, info.url, zip, (d, t) => send('maj-progress', { d, t }));
  else { send('maj-progress', { d: 0, t: info.taille }); await fs.promises.copyFile(info.chemin, zip); send('maj-progress', { d: info.taille, t: info.taille }); }
  const sha = await maj.shaOf(net.fetch, info);
  const r = await maj.prepare(zip, { current: app.getVersion(), electron: ELECTRON_V, expectedSha: sha, outDir: MAJ_DIR, signature: () => maj.sigOf(net.fetch, info) });
  fs.promises.unlink(zip).catch(() => {});
  majPrete = r; log(`Mise à jour ${r.version} téléchargée et contrôlée${sha ? ' (SHA-256 vérifié)' : ''}.`);
  return Object.assign({ sha: !!sha }, r);
});
h('maj:fichier', async () => {
  exiger(adminActif(), 'mettre à jour l\'application');
  const d = await dialog.showOpenDialog(win, { title: 'Zip de mise à jour DOSI Ambiance', properties: ['openFile'], filters: [{ name: 'Zip', extensions: ['zip'] }] });
  if (d.canceled) return null;
  const f = d.filePaths[0];
  let sha = null; try { const t = fs.readFileSync(f + '.sha256', 'utf8'); const m = /([0-9a-f]{64})/i.exec(t); sha = m ? m[1] : null; } catch (e) {}
  const sigFichier = v => { for (const c of [path.join(path.dirname(f), maj.nomSig(v)), f + '.sig']) { try { return fs.readFileSync(c, 'utf8'); } catch (e) {} } return null; };
  const r = await maj.prepare(f, { current: app.getVersion(), electron: ELECTRON_V, expectedSha: sha, outDir: MAJ_DIR, signature: sigFichier });
  majPrete = r; log(`Mise à jour ${r.version} préparée depuis ${f}.`);
  return Object.assign({ sha: !!sha }, r);
});
function lancerScript(opts) {
  const base = majInfoBase();
  if (!base.installable) return { ok: false, msg: "Installation possible uniquement depuis l'application Windows (DOSI_Ambiance.exe)." };
  if (!base.ecriture) return { ok: false, msg: `Le dossier du programme (${base.dossierProgramme}) n'est pas modifiable par cet utilisateur : copier app.asar à la main ou demander les droits.` };
  const script = path.join(app.getPath('temp'), 'dosi_ambiance_maj_' + Date.now() + '.cmd');
  fs.writeFileSync(script, maj.installScript(Object.assign({ pid: process.pid, exe: process.execPath, resources: process.resourcesPath, marqueur: MARQUEUR }, opts)));
  const l = maj.lanceur(script);
  require('child_process').spawn(l.cmd, l.args, l.opts).unref();
  setTimeout(() => app.quit(), 300);
  return { ok: true };
}
h('maj:installer', () => {
  exiger(adminActif(), 'mettre à jour l\'application');
  if (!majPrete || !fs.existsSync(majPrete.file)) return { ok: false, msg: "Aucune mise à jour prête : la télécharger d'abord." };
  log(`Installation de la version ${majPrete.version} (redémarrage).`);
  return lancerScript({ newAsar: majPrete.file });
});
h('maj:retour', () => {
  exiger(adminActif(), 'revenir à la version précédente');
  if (!fs.existsSync(path.join(process.resourcesPath, 'app.asar.bak'))) return { ok: false, msg: 'Aucune version précédente conservée.' };
  log('Retour à la version précédente (redémarrage).');
  return lancerScript({ restore: true });
});
async function majAuto() {
  if (!CONFIG.majAuto) return;
  const r = await majCheck();
  if (r.nouvelle) { log(`Mise à jour disponible : version ${r.dispo.version}.`); send('maj-dispo', r); }
}

/* ---------- Démarrage ---------- */
app.commandLine.appendSwitch('touch-events', 'enabled');
app.commandLine.appendSwitch('lang', 'fr-FR');
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
if (process.platform === 'win32') app.setAppUserModelId('fr.spre.dosi-ambiance');
app.whenReady().then(async () => {
  registerProtocol();
  await store.open(s => seed.run(s));
  monDosi.purgerAncienne().catch(() => {});   // session MonDosimètre laissée sur le disque par une version antérieure
  log(`Démarrage ${NOM} ${app.getVersion()} · poste ${CONFIG.deviceName} (${CONFIG.deviceId}) · compte ${COMPTE} · données : ${DATA_DIR}`);
  createWindow();
  store.check();
  startLoops();
  setTimeout(majAuto, 20000); setInterval(majAuto, 6 * 3600 * 1000);
  if (MD.auto && MD.identifiant && MD.mdp) setTimeout(() => recupererExtraction(), 4000);
});
let quitting = false;
app.on('before-quit', async (e) => {
  if (quitting) return;
  e.preventDefault(); quitting = true;
  clearInterval(checkTimer); clearInterval(syncTimer);
  try { store.flush(); if (store.status.reachable && store.status.pending) await Promise.race([store.sync('fermeture'), new Promise(r => setTimeout(r, 8000))]); } catch (err) {}
  store.flush();
  app.exit(0);
});
app.on('window-all-closed', () => app.quit());
