/* Test d'interface de bout en bout (Electron + Playwright, sous Xvfb) : npm run test:ui
   reprise des deux classeurs synthétiques, paramètres SARA, traitement mensuel et trimestriel, XML + PDF */
'use strict';
const { _electron: electron } = require('playwright-core');
const path = require('path'), fs = require('fs'), os = require('os');
const OUT = process.env.SHOTS || '/tmp/dosi_shots'; fs.mkdirSync(OUT, { recursive: true });
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'dosi-ui-'));
const SARA = path.join(DATA, 'SARA'); fs.mkdirSync(SARA);
const PDFS = path.join(DATA, 'PDF'); fs.mkdirSync(PDFS);
const FX = n => path.join(__dirname, 'fixtures', n);
const errors = [];
(async () => {
  fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ fullscreen: false, deviceName: 'TEST', majAuto: false }));
  const app = await electron.launch({ executablePath: require('electron'), args: [path.join(__dirname, '..'), '--no-sandbox'], env: Object.assign({}, process.env, { DOSI_DATA_DIR: DATA, DOSI_UTILISATEUR: 'mcurie' }) });
  const win = await app.firstWindow();
  win.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 120)); });
  win.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setFullScreen(false); w.unmaximize(); w.setSize(1280, 800); });
  const shot = async n => { await win.waitForTimeout(400); await win.screenshot({ path: path.join(OUT, n + '.png') }); };
  const mockOpen = f => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, f);
  await app.evaluate(({ shell }) => { shell.openPath = async () => ''; shell.showItemInFolder = () => {}; });
  // horloge de la page figée au 21/12/2026 : résultats indépendants de la date du test (« année en cours » = 2026)
  await win.clock.install({ time: new Date('2026-12-21T10:00:00') }); await win.reload();
  await win.waitForSelector('.tile');
  await shot('01_accueil_vide');

  // mot de passe administrateur
  await win.click('#b-admin'); await win.waitForSelector('.modal #ad-a');
  await win.fill('#ad-a', 'motdepasse1'); await win.fill('#ad-b', 'motdepasse1'); await win.click('.modal .btn.pri');
  await win.waitForSelector('#b-ident.admin');

  // reprise des deux classeurs
  for (const f of ['Classeur_dosi_ambiance_XML-TST-Mensuel-OK.xlsx', 'Classeur_dosi_ambiance_XML-TST-Trimestriel-OK.xlsx']) {
    await win.click('#b-home'); await win.click('button.btn[data-go=referentiel], .tile[data-p*=points]');
    await win.click('.tabs button[data-t=import]');
    await mockOpen(FX(f)); await win.click('#im-go'); await win.waitForSelector('.modal #ip-n');
    if (await win.inputValue('#ip-n') !== 'TST') throw new Error('nom d\'installation non repris du nom de fichier');
    await shot('02_apercu_import'); await win.click('.modal .btn.pri'); await win.waitForSelector('.tabs button[data-t=points].on');
  }
  const nbT = await win.$$eval('table.t tbody tr', l => l.length); if (nbT !== 2) throw new Error('points trimestriels : ' + nbT);
  await win.click('#r-per button[data-v=M]'); await win.waitForSelector('#r-per button[data-v=M].on');
  await shot('03_points');
  const nbM = await win.$$eval('table.t tbody tr', l => l.length); if (nbM !== 3) throw new Error('points mensuels : ' + nbM);

  // paramètres SARA
  await win.click('#b-home'); await win.click('.tile[data-p*=sara]'); await win.waitForSelector('[data-k=dossierXml]');
  await win.fill('[data-k=dossierXml]', SARA); await win.fill('[data-k=email]', 'marie.curie@exemple.fr'); await win.fill('[data-k=dossierPdf]', PDFS);
  await win.click('#s-test'); await win.waitForSelector('#s-res .badge'); await win.click('#s-save'); await shot('04_sara');
  // seuils d'alerte : gamma mensuel 100 µSv (M 1-1 de février : 162,93 µSv)
  // points de mesure : nom, groupe, zonage
  await win.click('.tabs button[data-t=points]'); await win.waitForSelector('#p-save');
  const ligne = lib => `tr:has(td b:text-is("${lib}"))`;
  await win.fill(ligne('M 1-1') + ' [data-f=nom]', 'Pupitre'); await win.fill(ligne('M 1-1') + ' [data-f=groupe]', 'Hall'); await win.selectOption(ligne('M 1-1') + ' [data-f=zonage]', 'ZS');
  await win.fill(ligne('M 1-2') + ' [data-f=groupe]', 'Hall'); await win.selectOption(ligne('M 1-2') + ' [data-f=zonage]', 'ZNR');
  await win.click('#p-save'); await win.waitForSelector('.toast >> text=2 point(s) mis à jour'); await shot('04b_points_zonage');
  await win.click('.tabs button[data-t=alertes]'); await win.waitForSelector('[data-k=Mg]');
  await win.fill('[data-k=Mg]', '100'); await win.fill('#zM-ZS', '500'); await shot('04c_alertes'); await win.click('#a-save'); await win.waitForSelector('.toast >> text=Seuils et limites de zonage enregistrés');

  // calendrier : ouvert sur l'année en cours, import Excel des dates depuis le début (sans remplacer une date différente)
  const evalJS = js => app.evaluate(async ({ BrowserWindow }, js) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(js), js);
  await win.click('#b-home'); await win.click('.tile[data-go=calendrier]'); await win.waitForSelector('#c-an');
  if (await win.inputValue('#c-an') !== '2026') throw new Error('calendrier : année en cours non sélectionnée');
  await mockOpen(FX('Calendrier_synthetique.xlsx')); await win.click('#c-imp'); await win.waitForSelector('.modal #ci-rempl');
  const resume = await win.textContent('.modal'); if (!/5 nouvelle\(s\) · 1 avec des dates différentes/.test(resume) || !/Ligne 6/.test(resume)) throw new Error('aperçu import : ' + resume.slice(0, 300));
  await shot('05b_import_calendrier'); await win.click('.modal .btn.pri'); await win.waitForSelector('.toast >> text=5 période(s) ajoutée(s)');
  const cal = await evalJS('api.list("periodes").then(l => l.map(x => x.periodicite + x.periode + ":" + x.retrait).sort().join(" "))');
  if (!/M2025-12:2026-01-05/.test(cal) || !/M2026-02:2026-03-02/.test(cal) || !/T2024-T4:2025-01-06/.test(cal)) throw new Error('calendrier après import : ' + cal);
  await win.selectOption('#c-an', 'tous'); await win.waitForSelector('text=octobre 2025'); await shot('05c_calendrier_toutes');

  // traitement mensuel : ouverture sur l'année en cours → décembre 2025 (retiré le 05/01/2026) ; novembre 2025 non proposé
  await win.click('#b-home'); await win.waitForSelector('.tile[data-p*=\'"per":"M"\']');
  const tuile = await win.textContent('.tile[data-p*=\'"per":"M"\']'); if (!/décembre 2025/.test(tuile) || /novembre 2025|octobre 2025/.test(tuile)) throw new Error('tuile à traiter : ' + tuile);
  await win.click('#b-home'); await win.waitForSelector('.tile[data-p*=\'"per":"M"\']'); await shot('05_accueil');
  await win.click('.tile[data-p*=\'"per":"M"\']'); await win.waitForSelector('#t-pose');
  if (await win.inputValue('#t-pose') !== '2025-12-01') throw new Error('période proposée inattendue : ' + await win.inputValue('#t-pose'));
  await win.selectOption('#t-an', '2026'); await win.waitForSelector('#t-an >> option[selected] >> text=2026', { state: 'attached' });
  await win.click('#t-n button[data-n="2"]'); await win.waitForSelector('.card h3 >> text=février 2026');
  if (await win.inputValue('#t-ret') !== '2026-03-02') throw new Error('retrait de février non repris');
  await mockOpen(FX('Extraction_MonDosimetre_synthetique.xlsx')); await win.click('#t-file');
  await win.waitForSelector('.modal >> text=Alerte dosimétrique'); await shot('06a_alerte_seuil');
  if (!/M 1-1/.test(await win.textContent('.modal')) || !/162,93/.test(await win.textContent('.modal'))) throw new Error('message de dépassement incomplet');
  if (!/total γ \+ n · ZS/.test(await win.textContent('.modal')) || !/512,93/.test(await win.textContent('.modal'))) throw new Error('limite ZS absente de la fenêtre d\'alerte : ' + await win.textContent('.modal'));
  await win.click('.modal .btn.pri');
  if (!/⚠ 162,93/.test(await win.textContent('#t-out tbody tr:first-child'))) throw new Error('valeur au-dessus du seuil non signalée dans le tableau');
  await win.waitForSelector('#t-gen'); await shot('06_traitement_mensuel');
  const g = await win.textContent('#t-out tbody tr:first-child'); if (!/162,93/.test(g) || !/350/.test(g)) throw new Error('valeurs mensuelles : ' + g);
  await win.click('#t-gen'); await win.waitForSelector('.modal >> text=Points non transmis'); await win.click('.modal .btn.pri');
  await win.waitForSelector('.modal >> text=Fichier XML SARA déposé'); await shot('07_fin_mensuel');
  const xml = path.join(SARA, 'Dosi-Ambiance-Mensuel-TST-2026-2.xml');
  if (!fs.existsSync(xml) || !/<MesureBruteGamma>162,93</.test(fs.readFileSync(xml, 'utf8'))) throw new Error('XML mensuel absent ou incorrect');
  if (!fs.existsSync(path.join(DATA, 'exports', 'Tableau-Mensuel-TST-2026-2.pdf')) || !fs.existsSync(path.join(PDFS, 'Tableau-Mensuel-TST-2026-2.pdf'))) throw new Error('PDF absent');
  await win.click('.modal .btn.pri'); await win.waitForSelector('.card h3 >> text=mars 2026');
  if (await win.inputValue('#t-pose') !== '2026-03-02') throw new Error('période suivante : pose non reprise du retrait');

  // trimestriel T2 : dates à saisir dans le calendrier (absentes du classeur synthétique pour T2 → présentes) puis génération
  await win.click('#b-home'); await win.click('.tile[data-p*=\'"per":"T"\']'); await win.waitForSelector('#t-pose');
  if (await win.inputValue('#t-pose') !== '2025-10-01') throw new Error('trimestriel : T4 2025 (retiré en janvier 2026) non proposé');
  await win.selectOption('#t-an', '2026'); await win.waitForSelector('#t-an >> option[selected] >> text=2026', { state: 'attached' });
  await win.click('#t-n button[data-n="2"]'); await win.waitForSelector('#t-gen');
  const gt = await win.textContent('#t-out tbody tr:first-child'); if (!/338/.test(gt)) throw new Error('valeur trimestrielle : ' + gt);
  await shot('08_traitement_trimestriel');
  await win.click('#t-gen'); await win.waitForSelector('.modal >> text=Points non transmis'); await win.click('.modal .btn.pri');
  await win.waitForSelector('.modal >> text=Fichier XML SARA déposé'); await win.click('.modal [data-x]');
  if (!fs.existsSync(path.join(SARA, 'Dosi-Ambiance-Trimestriel-TST-2026-6.xml'))) throw new Error('XML trimestriel absent');

  // nouvelle génération de février avec dossier SARA inaccessible et enregistrement annulé : aucun traitement modifié ni créé
  const nbTr = () => app.evaluate(async ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript('api.list("traitements").then(l => l.map(t => t.periode + ":" + (t.xml_nom || "-")).sort().join(" "))'));
  const avant = await nbTr();
  fs.renameSync(SARA, SARA + '_hors_ligne');
  await app.evaluate(({ dialog }) => { dialog.showSaveDialog = async () => ({ canceled: true }); });
  await win.click('#b-home'); await win.click('.tile[data-p*=\'"per":"M"\']'); await win.waitForSelector('#t-n');
  await win.selectOption('#t-an', '2026'); await win.waitForSelector('#t-an >> option[selected] >> text=2026', { state: 'attached' });
  await win.click('#t-n button[data-n="2"]'); await win.waitForSelector('.card h3 >> text=février 2026');
  await mockOpen(FX('Extraction_MonDosimetre_synthetique.xlsx')); await win.click('#t-file'); await win.waitForSelector('#t-gen:not([disabled])');
  await win.click('#t-gen'); await win.waitForSelector('.modal >> text=Points non transmis'); await win.click('.modal .btn.pri');
  await win.waitForSelector('.modal >> text=Période déjà transmise'); await win.click('.modal .btn.pri');
  await win.waitForSelector('.toast >> text=Aucun traitement enregistré', { timeout: 15000 });
  const apres = await nbTr();
  if (avant !== apres) throw new Error('dépôt annulé : traitements modifiés (' + avant + ' → ' + apres + ')');
  fs.renameSync(SARA + '_hors_ligne', SARA);

  // historique, calendrier, consultation hors mode admin
  // accueil : graphique des 12 mois glissants (février 2026 au-dessus du seuil), bascule trimestriel, limites
  await win.click('#b-home'); await win.waitForSelector('#gr-zone svg');
  if (!/1 période\(s\) avec alerte/.test(await win.textContent('#gr-bdg'))) throw new Error('graphique : dépassement non signalé');
  // sélection d'un groupe puis d'un point
  await win.selectOption('#gr-pt', 'g:Hall'); await win.waitForTimeout(200);
  if (!/groupe Hall/.test(await win.textContent('#gr-leg'))) throw new Error('graphique : groupe non sélectionné');
  const optPt = await win.$eval('#gr-pt', s => [...s.options].find(o => /Pupitre/.test(o.text)).value);
  await win.selectOption('#gr-pt', optPt); await win.waitForTimeout(200);
  if (!/Pupitre \(M 1-1\)/.test(await win.textContent('#gr-leg'))) throw new Error('graphique : point non sélectionné');
  await win.selectOption('#gr-pt', '');
  if (!/Alerte γ 100/.test(await win.textContent('#gr-zone')) || !/LD γ 50/.test(await win.textContent('#gr-zone'))) throw new Error('graphique : limites absentes');
  await win.hover('.gr-cible[data-i="1"]'); await win.waitForSelector('#gr-bulle:not([hidden])');
  if (!/février 2026/.test(await win.textContent('#gr-bulle')) || !/162,93/.test(await win.textContent('#gr-bulle'))) throw new Error('infobulle : ' + await win.textContent('#gr-bulle'));
  await shot('08b_accueil_graphique');
  await win.click('#gr-lim'); await win.waitForTimeout(200);
  if (/Alerte γ/.test(await win.textContent('#gr-zone'))) throw new Error('limites non masquées');
  await win.click('#gr-per button[data-v=T]'); await win.waitForTimeout(300);
  if (!/T2 26/.test(await win.textContent('#gr-zone'))) throw new Error('graphique trimestriel : ' + await win.textContent('#gr-zone'));
  await shot('08c_accueil_trimestriel');
  await win.click('#gr-per button[data-v=M]'); await win.click('#gr-lim');
  await win.click('#b-home'); await win.click('.tile[data-go=historique]'); await win.waitForSelector('#h-l tr.click'); await shot('09_historique');
  await win.click('#h-l tr.click'); await win.waitForSelector('#d-repdf'); await shot('10_detail');
  await win.click('#b-home'); await win.click('.tile[data-go=calendrier]'); await win.waitForSelector('input[data-f=pose]'); await shot('11_calendrier');
  // import Excel des points (colonnes A à K) : aperçu puis mise à jour du nom, du zonage, des codes-barres, gamma / neutron
  await win.click('#b-home'); await win.click('.tile[data-go=config]'); await win.click('.tabs button[data-t=points]'); await win.waitForSelector('#p-imp');
  await mockOpen(FX('Points_synthetiques.xlsx')); await win.click('#p-imp'); await win.waitForSelector('.modal >> text=Import des points');
  const ap = await win.textContent('.modal');
  if (!/4 point\(s\) à mettre à jour/.test(ap) || !/1 absent\(s\)/.test(ap) || !/P23A Couloir µsonde/.test(ap) || !/ZQ/.test(ap)) throw new Error('aperçu import points : ' + ap.slice(0, 400));
  await win.check('#ip-creer'); await shot('11b_import_points'); await win.click('.modal .btn.pri'); await win.waitForSelector('.toast >> text=4 mis à jour, 1 créé(s)');
  const P = await evalJS('api.list("points").then(l => l.map(p => [p.libelle, p.nom, p.zonage, p.cb_paire, p.neutron].join("|")).sort().join(" ; "))');
  if (!/M 1-1\|P23A Couloir µsonde\|ZS\|900002/.test(P) || !/M 1-2\|P23C - Labo électronique\|ZNR\|900014\|0/.test(P) || !/GT 4-24\|P13B GX NITON\|ZCV\|920002/.test(P)) throw new Error('points après import : ' + P);
  await shot('11c_points_apres_import');
  await app.evaluate(async ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript('api.adminDeconnexion()'));
  await win.waitForTimeout(400);
  await win.click('#b-home'); await win.click('.tile[data-p*=points]'); await win.waitForSelector('.ro-bandeau');
  if (await win.isVisible('#r-add')) throw new Error('ajout de point visible hors mode administrateur'); await shot('12_consultation');
  await win.click('#b-home'); await win.click('.tile[data-p*=\'"tab":"maj"\']'); await win.waitForSelector('#mj-chk'); await shot('13_maj');
  // MonDosimètre : réglages du poste, ouverts hors mode administrateur ; le mot de passe ne revient jamais à l'interface
  await win.evaluate(() => App.go('config', { tab: 'md' })); await win.waitForSelector('#m-save');
  await win.fill('#m-id', 'agent@cea.fr'); await win.fill('#m-mdp', 'Secret-123'); await win.fill('#m-fav', 'LPS annuel'); await win.fill('#m-svc', 'E0001-36-15');
  const chiffre = await win.evaluate(() => api.mdGet().then(m => m.chiffrement));
  if (!chiffre) {   // Linux sans trousseau : l'enregistrement du mot de passe doit être refusé, le reste enregistré
    await win.click('#m-save'); await win.waitForSelector('.toast >> text=chiffrement Windows'); await win.fill('#m-mdp', '');
  }
  await win.click('#m-save'); await win.waitForTimeout(600); await shot('14_mondosimetre');
  const mdj = JSON.parse(fs.readFileSync(path.join(DATA, 'mondosimetre.json'), 'utf8'));
  if (mdj.identifiant !== 'agent@cea.fr' || mdj.favori !== 'LPS annuel' || mdj.service !== 'E0001-36-15') throw new Error('réglages MonDosimètre non enregistrés');
  if (JSON.stringify(mdj).includes('Secret-123') || fs.readFileSync(path.join(DATA, 'config.json'), 'utf8').includes('Secret-123')) throw new Error('mot de passe MonDosimètre en clair');
  if (chiffre && !mdj.mdp) throw new Error('mot de passe chiffré absent');
  const vu = await win.evaluate(() => api.mdGet());
  if ('mdp' in vu || JSON.stringify(vu).includes('Secret')) throw new Error('le mot de passe remonte à l\'interface');
  await win.evaluate(() => App.go('traitement', { per: 'M' }));
  await win.waitForSelector('#t-md'); await shot('15_traitement_md');
  await app.close();

  // redémarrage : le PDF d'un traitement d'une session précédente s'ouvre depuis l'historique
  const app2 = await electron.launch({ executablePath: require('electron'), args: [path.join(__dirname, '..'), '--no-sandbox'], env: Object.assign({}, process.env, { DOSI_DATA_DIR: DATA, DOSI_UTILISATEUR: 'mcurie' }) });
  const w2 = await app2.firstWindow();
  w2.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await app2.evaluate(({ shell }) => { global.__ouverts = []; shell.openPath = async (f) => { global.__ouverts.push(f); return ''; }; });
  await w2.waitForSelector('.tile'); await w2.click('.tile[data-go=historique]'); await w2.waitForSelector('#h-l tr.click');
  await w2.click('#h-l tr.click >> text=février 2026'); await w2.waitForSelector('#d-pdf:not([disabled])'); await w2.click('#d-pdf'); await w2.waitForTimeout(500);
  const ouverts = await app2.evaluate(() => global.__ouverts);
  if (!ouverts.length || !ouverts[0].endsWith('Tableau-Mensuel-TST-2026-2.pdf')) throw new Error('PDF non ouvert après redémarrage : ' + JSON.stringify(ouverts));
  if (await w2.$('.toast >> text=Ouverture impossible')) throw new Error('message d\'erreur à l\'ouverture du PDF');
  await app2.close();
  console.log('captures : ' + OUT);
  if (errors.length) { console.log(errors.join('\n')); process.exit(1); }
  console.log('✓ test d\'interface réussi : reprise des classeurs, XML mensuel et trimestriel, PDF, dépôt annulé, réouverture après redémarrage, historique, droits');
})().catch(e => { console.error(e); console.log(errors.join('\n')); process.exit(1); });
