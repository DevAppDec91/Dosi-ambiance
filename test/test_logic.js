/* Tests des calculs (node test/test_logic.js) : classeurs synthétiques de test/fixtures.
   Avec les vrais fichiers (non versionnés) : REEL_EXTRACTION=…xlsx REEL_MENSUEL=…xlsm REEL_TRIMESTRIEL=…xlsm node test/test_logic.js
   → le calcul doit redonner exactement le tableau L8:Y déjà présent dans chaque ancien classeur. */
'use strict';
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const D = require('../src/shared/dosi');
const { readExcel } = require('../src/main/excel');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const FX = f => path.join(__dirname, 'fixtures', f);

/* ---------- outils ---------- */
eq(D.num('0,35'), 0.35, 'nombre à virgule'); eq(D.num(' 1 234,5 '), 1234.5, 'espaces ignorés'); eq(D.num(''), null, 'vide'); eq(D.num('abc'), null, 'texte');
eq(D.dateIso('02/03/2026'), '2026-03-02', 'date JJ/MM/AAAA'); eq(D.dateIso('2026-03-02'), '2026-03-02', 'date ISO'); eq(D.dateIso('31/02/2026'), null, 'date impossible');
eq(D.dateIso(46083), '2026-03-02', 'numéro de série Excel'); eq(D.jours('2026-02-02', '2026-03-02'), 28, 'DateDiff en jours');
eq(D.periode('M', 2026, 3), '2026-03', 'période mensuelle'); eq(D.periode('T', 2026, 2), '2026-T2', 'période trimestrielle');
eq(D.codeMonDosimetre('M', 2026, 3), '202603', 'code MonDosimètre mensuel'); eq(D.codeMonDosimetre('T', 2026, 2), '202602', 'code MonDosimètre trimestriel (année + n° du trimestre)');
eq([1, 2, 3, 4].map(q => D.moisSara('T', q)), [3, 6, 9, 12], 'mois SARA des trimestres (macro ImporterT)');
eq(D.suivante('2026-12'), '2027-01', 'mois suivant'); eq(D.suivante('2026-T4'), '2027-T1', 'trimestre suivant (« 05 » → « 01 »)');
eq(D.libelle('2026-T2'), 'T2 2026 (T02/2026)', 'libellé trimestre');
eq(D.nomFichier('LPS', 'M', 2026, 3), 'Dosi-Ambiance-Mensuel-LPS-2026-3.xml', 'nom du fichier XML (mois non complété, comme la macro)');
eq(D.nomFichier('LPS', 'T', 2026, 6), 'Dosi-Ambiance-Trimestriel-LPS-2026-6.xml', 'nom du fichier XML trimestriel');

/* ---------- reprise des anciens classeurs ---------- */
const cm = D.lireClasseur(readExcel(FX('Classeur_dosi_ambiance_XML-TST-Mensuel-OK.xlsx')).sheets, 'Classeur_dosi_ambiance_XML-TST-Mensuel-OK.xlsx');
eq(cm.installation, { ld_gamma: 50, inc_gamma: 10, ld_neutron: 100, inc_neutron: 10, bdf: 46, nom: 'TST' }, 'seuils L1:M5 et nom de l\'installation');
eq(cm.points.map(p => [p.periodicite, p.libelle, p.cb_paire, p.cb_impaire]), [['M', 'M 1-1', '900002', '900001'], ['M', 'M 1-2', '900004', '900003'], ['M', 'M 1-3', '900006', '900005']], 'points mensuels');
eq(cm.periodes, [{ periodicite: 'M', periode: '2026-01', pose: '2026-01-05', retrait: '2026-02-02' }, { periodicite: 'M', periode: '2026-02', pose: '2026-02-02', retrait: '2026-03-02' }, { periodicite: 'M', periode: '2026-03', pose: '2026-03-02', retrait: null }], 'calendrier mensuel (date ou texte en colonne H)');
const ct = D.lireClasseur(readExcel(FX('Classeur_dosi_ambiance_XML-TST-Trimestriel-OK.xlsx')).sheets, 'x-TST-Trimestriel.xlsm');
eq(ct.periodes.map(p => p.periode), ['2026-T1', '2026-T2', '2026-T3'], 'calendrier trimestriel « T01/2026 »');
ok(D.lireClasseur([{ name: 'X', rows: [['a', 'b']] }]).erreur, 'classeur non reconnu');

/* ---------- extraction MonDosimètre ---------- */
const ex = D.lireExtraction(readExcel(FX('Extraction_MonDosimetre_synthetique.xlsx')).sheets);
ok(!ex.erreur && ex.feuille === 'DOSIMÈTRES' && ex.lignes.length === 11, 'extraction lue');
eq([ex.lignes[0].nom, ex.lignes[0].periode, ex.lignes[0].periodicite, ex.lignes[0].hp10, ex.lignes[0].nrp], ['M 1-1', '202602', 'M', 0.12, 0.35], 'colonnes reconnues par leur titre');
ok(D.lireExtraction([{ name: 'X', rows: [['Nom du dosimètre', 'Période de Port']] }]).erreur.includes('Dose Hp(10)'), 'colonne obligatoire manquante signalée');

const inst = cm.installation;
const pts = [...cm.points, ...ct.points].map((p, i) => Object.assign({ id: 'p' + i }, p));

/* ---------- calcul mensuel (février 2026) ---------- */
const m = D.calculer({ inst, points: pts, per: 'M', annee: 2026, n: 2, pose: '2026-02-02', retrait: '2026-03-02', extraction: ex });
eq([m.code, m.mois, m.jours, m.bdfPro], ['202602', 2, 28, 42.9333], 'période, mois SARA, jours, BDF proratisé (46 × 28 / 30)');
const [a, b, c] = m.lignes;
eq([a.statut, a.id, a.codeBarre, a.gamma, a.infG, a.neutron, a.infN], ['ok', 1, '900002', 162.93, 'FAUX', 350, 'FAUX'], 'mensuel : 0,12 mSv × 1000 + 42,93 → 162,93 µSv ; neutrons 0,35 mSv → 350 µSv ; code-barre pair (février)');
eq([b.statut, b.id, b.gamma, b.infG, b.neutron, b.infN], ['ok', 2, 50, 'VRAI', 100, 'VRAI'], 'dose nulle → LD gamma 50 et LD neutrons 100, « inférieure LD » VRAI');
eq([c.statut, c.id], ['absent', undefined], 'point absent de l\'extraction signalé, sans numéro');
ok(m.alertes.some(x => x.niveau === 'info' && /TEMOIN 001/.test(x.texte)) && m.alertes.some(x => /AMB/.test(x.texte)), 'témoin affiché, AMB ignoré');
ok(m.alertes.some(x => x.niveau === 'bad' && /absent/.test(x.texte)), 'alerte : point absent');
const mJan = D.calculer({ inst, points: pts, per: 'M', annee: 2026, n: 1, pose: '2026-01-05', retrait: '2026-02-02', extraction: ex });
eq(mJan.lignes.map(l => l.codeBarre), ['900001', '900003', '900005'], 'janvier : codes-barres impairs');

/* ---------- calcul trimestriel (T2 2026) ---------- */
const t = D.calculer({ inst, points: pts, per: 'T', annee: 2026, n: 2, pose: '2026-04-01', retrait: '2026-06-30', extraction: ex });
eq([t.code, t.mois, t.jours, t.bdfPro], ['202602', 6, 90, 138], 'trimestre : code 202602, mois SARA 6, 90 jours, BDF 138');
eq([t.lignes[0].gamma, t.lignes[0].neutron, t.lignes[0].codeBarre], [338, 150, '910002'], 'trimestriel : 0,20 × 1000 × 90 / 90 + 138 = 338 µSv ; (0,10 + 0,05) × 1000 = 150 ; code-barre pair (mois 6)');
eq(t.lignes[1].statut, 'non_analyse', 'dosimètre « Expédié » : non analysé');
const t85 = D.calculer({ inst, points: pts, per: 'T', annee: 2026, n: 2, pose: '2026-04-01', retrait: '2026-06-25', extraction: ex });
eq(t85.lignes[0].gamma, D.arrondi(200 * 85 / 90 + 85 * 46 / 30, 2), 'trimestriel : dose nette ramenée à la durée (Hp(10) × 1000 / (90 / jours))');
ok(!t.lignes.some(l => l.libelle.startsWith('M ')), 'les points mensuels ne sont pas traités en trimestriel');

/* ---------- cas d'erreur ---------- */
const dbl = { lignes: ex.lignes.concat([Object.assign({}, ex.lignes[0], { ligne: 99 })]) };
eq(D.calculer({ inst, points: pts, per: 'M', annee: 2026, n: 2, pose: '2026-02-02', retrait: '2026-03-02', extraction: dbl }).lignes[0].statut, 'doublon', 'doublon dans l\'extraction');
const sansDates = D.calculer({ inst, points: pts, per: 'M', annee: 2026, n: 2, pose: null, retrait: null, extraction: ex });
ok(sansDates.alertes.filter(x => x.niveau === 'bad' && /Date de/.test(x.texte)).length === 2, 'dates manquantes : bloquant');
ok(sansDates.lignes[1].statut === 'ok' && sansDates.lignes[1].gamma === 50, 'sans dates, une dose nulle reste à la LD');
ok(sansDates.lignes[0].statut === 'dates', 'sans dates, une dose mesurée ne peut pas être calculée');
ok(D.calculer({ inst, points: pts, per: 'M', annee: 2026, n: 2, pose: '2026-03-02', retrait: '2026-02-02', extraction: ex }).alertes.some(x => x.niveau === 'bad' && /postérieure/.test(x.texte)), 'retrait avant la pose : bloquant');
ok(D.calculer({ inst, points: pts, per: 'M', annee: 2026, n: 2, pose: '2026-01-02', retrait: '2026-03-02', extraction: ex }).alertes.some(x => x.niveau === 'warn' && /inhabituelle/.test(x.texte)), 'durée inhabituelle signalée');
const bas = D.calculer({ inst: Object.assign({}, inst, { ld_gamma: 200, ld_neutron: 400 }), points: pts, per: 'M', annee: 2026, n: 2, pose: '2026-02-02', retrait: '2026-03-02', extraction: ex }).lignes[0];
eq([bas.gamma, bas.infG, bas.neutron, bas.infN], [162.93, 'VRAI', 350, 'VRAI'], 'valeur mesurée sous la LD (162,93 < 200 ; 350 < 400) : « inférieure LD » VRAI, valeur mesurée conservée');
const sansCb = pts.map(p => p.libelle === 'M 1-2' ? Object.assign({}, p, { cb_paire: '' }) : p);
eq(D.calculer({ inst, points: sansCb, per: 'M', annee: 2026, n: 2, pose: '2026-02-02', retrait: '2026-03-02', extraction: ex }).lignes[1].statut, 'sans_cb', 'code-barre manquant signalé');
const filtre = D.calculer({ inst: Object.assign({ service: 'AUTRE SERVICE' }, inst), points: pts, per: 'M', annee: 2026, n: 2, pose: '2026-02-02', retrait: '2026-03-02', extraction: ex });
ok(filtre.lignes.every(l => l.statut === 'absent'), 'filtre sur le service MonDosimètre');
eq(D.calculer({ inst, points: [{ id: 'x', periodicite: 'M', libelle: 'm  1-1', cb_paire: '7' }], per: 'M', annee: 2026, n: 2, pose: '2026-02-02', retrait: '2026-03-02', extraction: ex }).lignes[0].statut, 'ok', 'libellé : casse et espaces multiples ignorés');

/* ---------- XML SARA ---------- */
const xml = D.genererXml({ lignes: m.lignes.filter(l => l.statut === 'ok'), annee: 2026, mois: 2, nomApp: 'VERTUOSE', email: 'a@b.fr', decimale: ',' });
ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\r\n<SARA_XML>\r\n\t<NomApp>VERTUOSE</NomApp>\r\n\t<Email>a@b.fr</Email>\r\n\t<Annee>2026</Annee>\r\n\t<Mois>2</Mois>\r\n<ID_MESURE>\r\n\t<TypeDispositif>Dosimetre</TypeDispositif>\r\n'), 'en-tête XML identique à MSXML (tabulations, CRLF)');
ok(xml.includes('\t<MesureBruteGamma>162,93</MesureBruteGamma>\r\n') && xml.includes('\t<DatePose>2026-02-02</DatePose>') && xml.includes('\t<CodeBarre>900002</CodeBarre>') && xml.includes('\t<Unite>µSv</Unite>\r\n</ID_MESURE><ID_MESURE>'), 'valeurs, dates AAAA-MM-JJ, virgule décimale, blocs ID_MESURE');
ok(xml.endsWith('</ID_MESURE>\r\n</SARA_XML>\r\n') && (xml.match(/<ID_MESURE>/g) || []).length === 2, 'fin du fichier');
ok(D.genererXml({ lignes: [Object.assign({}, a)], annee: 2026, mois: 2, decimale: '.' }).includes('<MesureBruteGamma>162.93<'), 'séparateur décimal point (option)');
ok(D.genererXml({ lignes: [], annee: 2026, mois: 2, email: 'a<b' }).includes('<Email>a&lt;b</Email>'), 'caractères spéciaux échappés');

/* ---------- vrais classeurs (facultatif) : le calcul redonne le tableau L8:Y déjà présent ---------- */
const R = { ex: process.env.REEL_EXTRACTION, M: process.env.REEL_MENSUEL, T: process.env.REEL_TRIMESTRIEL };
if (R.ex && (R.M || R.T)) {
  const exR = D.lireExtraction(readExcel(R.ex).sheets);
  for (const per of ['M', 'T']) {
    if (!R[per]) continue;
    const wb = readExcel(R[per]), cl = D.lireClasseur(wb.sheets, path.basename(R[per]));
    const rows = wb.sheets.find(s => s.name === cl.feuille).rows;
    const tab = rows.slice(7).filter(r => typeof r[11] === 'number');   // L8:Y : Id, pose, retrait, mesure, code-barre, gamma… neutrons
    const pose = tab[0][12], retrait = tab[0][13];
    const cal = cl.periodes.find(x => x.pose === pose && x.retrait === retrait);   // période dont les dates sont celles du tableau
    ok(cal, `vrai classeur ${per} : période du tableau L8:Y retrouvée dans le calendrier`);
    const { annee: an, n: nP } = D.decoder(cal.periode);
    const r = D.calculer({ inst: cl.installation, points: cl.points.map((p, i) => Object.assign({ id: 'r' + i }, p)), per, annee: an, n: nP, pose, retrait, extraction: exR });
    const calc = r.lignes.filter(l => l.statut === 'ok').map(l => [l.id, String(l.codeBarre), l.gamma, l.neutron]);
    const attendu = tab.map(x => [x[11], String(x[15]), x[16], x[20]]);
    eq(calc, attendu, `vrai classeur ${per === 'T' ? 'trimestriel' : 'mensuel'} (${D.libelle(D.periode(per, an, nP))}) : tableau L8:Y retrouvé`);
  }
}

/* ---------- seuils d'alerte ---------- */
{
  const al = D.calculer({ inst, points: pts, per: 'M', annee: 2026, n: 2, pose: '2026-02-02', retrait: '2026-03-02', extraction: ex, seuils: { gamma: 100, neutron: '350' } });
  eq([al.lignes[0].alerteG, al.lignes[0].alerteN, al.lignes[1].alerteG], [true, false, false], 'seuil gamma 100 µSv dépassé (162,93) ; neutrons 350 = seuil : pas d\'alerte (strictement supérieur)');
  eq(al.depassements, [{ libelle: 'M 1-1', nom: '', grandeur: 'gamma', valeur: 162.93, seuil: 100, unite: 'µSv' }], 'liste des dépassements');
  ok(al.alertes.some(x => x.niveau === 'bad' && /Seuil d'alerte gamma \(100 µSv\) dépassé : M 1-1 = 162,93 µSv/.test(x.texte)), 'message de dépassement');
  ok(!D.calculer({ inst, points: pts, per: 'M', annee: 2026, n: 2, pose: '2026-02-02', retrait: '2026-03-02', extraction: ex, seuils: { gamma: '', neutron: null } }).alertes.some(x => /Seuil d'alerte/.test(x.texte)), 'seuils vides : aucune alerte');

  /* graphique : 12 mois glissants / 4 trimestres */
  eq(D.fenetre('M', '2026-03-15'), ['2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'], '12 mois glissants');
  eq(D.fenetre('T', '2026-02-01'), ['2025-T2', '2025-T3', '2025-T4', '2026-T1'], '4 trimestres glissants');
  const trs = [{ periodicite: 'M', periode: '2026-02', xml_nom: 'x', lignes: al.lignes.map(l => Object.assign({ exclu: false }, l)) }, { periodicite: 'M', periode: '2026-01', xml_nom: null, lignes: al.lignes }, { periodicite: 'M', periode: '2024-02', xml_nom: 'x', lignes: al.lignes }];
  const sg = D.serieGraphe(trs, 'M', '2026-03-10');
  eq(sg.length, 12, '12 périodes');
  eq([sg[10].periode, sg[10].gamma, sg[10].pointG, sg[10].neutron, sg[10].alerteG], ['2026-02', 162.93, 'M 1-1', 350, true], 'maximum gamma / neutrons de la période et point concerné');
  ok(sg[9].gamma === null && !sg[9].transmis && sg.every(x => x.periode >= '2025-04'), 'période non transmise : pas de valeur ; hors fenêtre ignoré');
  eq(D.serieGraphe(trs, 'M', '2026-03-10', al.lignes[1].point_id)[10].gamma, 50, 'valeurs d\'un point choisi');
}

/* ---------- calendrier importé d'Excel ---------- */
eq([['03/2026', 'M'], ['mars 2026', 'M'], ['juil. 2025', 'M'], ['01/05/2026', 'M'], ['2026-03', 'M'], [202603, 'M'], [202602, 'T'], ['T1 2026', 'M'], ['2026-T4', 'M'], ['01/05/2026', 'T'], ['13/2026', 'M'], ['ju 2026', 'M']].map(([v, p]) => D.lirePeriode(v, p)),
  ['2026-03', '2026-03', '2025-07', '2026-05', '2026-03', '2026-03', '2026-T2', '2026-T1', '2026-T4', '2026-T2', null, null], 'formats de période (mois, date, nom, code MonDosimètre, trimestre)');
const cal = D.lireCalendrier(readExcel(FX('Calendrier_synthetique.xlsx')).sheets, 'M');
eq(cal.periodes.map(c => [c.periodicite, c.periode, c.pose, c.retrait]), [
  ['M', '2025-10', '2025-10-01', '2025-11-03'], ['M', '2025-11', '2025-11-03', '2025-12-01'], ['M', '2025-12', '2025-12-01', '2026-01-05'], ['M', '2026-02', '2026-02-02', '2026-03-03'],
  ['T', '2024-T4', '2024-10-01', '2025-01-06'], ['T', '2025-T4', '2025-10-01', '2026-01-05']], 'calendrier Excel : périodes et dates');
eq(cal.erreurs.map(e => e.ligne), [6], 'ligne à période invalide signalée et ignorée');
eq(D.lireCalendrier([{ name: 'C', rows: [['Période', 'Pose', 'Retrait'], ['03/2026', '02/03/2026', '01/03/2026'], ['03/2026', '02/03/2026', '01/04/2026'], ['04/2026', '01/04/2026', '']] }], 'M').periodes.map(c => c.periode + ':' + c.retrait), ['2026-03:2026-04-01', '2026-04:null'], 'retrait avant pose refusé, retrait vide accepté');
eq(D.lireCalendrier(readExcel(FX('Classeur_dosi_ambiance_XML-TST-Mensuel-OK.xlsx')).sheets, 'M').periodes.length, 3, 'calendrier repris aussi d\'un ancien classeur (Feuil1 H:J)');
ok(D.lireCalendrier([{ name: 'X', rows: [['a', 'b']] }]).erreur, 'fichier sans colonnes reconnues');
ok(D.deLAnnee({ periode: '2026-03' }, 2026) && D.deLAnnee({ periode: '2025-12', retrait: '2026-01-05' }, 2026) && !D.deLAnnee({ periode: '2025-11', retrait: '2025-12-01' }, 2026), 'période de l\'année (décembre retiré en janvier inclus)');

/* ---------- limites de zonage (total gamma + neutrons) ---------- */
{
  const ptsZ = pts.map(p => p.libelle === 'M 1-1' ? Object.assign({}, p, { nom: 'Pupitre', groupe: 'Hall', zonage: 'ZS' }) : p.libelle === 'M 1-2' ? Object.assign({}, p, { zonage: 'ZNR' }) : p);
  const base = { inst, points: ptsZ, per: 'M', annee: 2026, n: 2, pose: '2026-02-02', retrait: '2026-03-02', extraction: ex };
  const z1 = D.calculer(Object.assign({ zones: { unite: 'dose', M: { ZNR: 100, ZS: 500 }, T: {} } }, base));
  eq([z1.lignes[0].total, z1.lignes[0].alerteZ, z1.lignes[1].total, z1.lignes[1].alerteZ], [512.93, true, 150, true], 'total γ + n comparé à la limite de la zone du point (512,93 > 500 en ZS ; 150 > 100 en ZNR)');
  eq([z1.lignes[0].nom, z1.lignes[0].groupe, z1.lignes[0].zonage], ['Pupitre', 'Hall', 'ZS'], 'nom, groupe et zonage repris dans les lignes');
  ok(z1.depassements.some(d => /ZS/.test(d.grandeur) && d.valeur === 512.93 && d.seuil === 500) && z1.alertes.some(a => /Limite de zonage/.test(a.texte)), 'dépassement de zonage dans la fenêtre d\'alerte');
  const z2 = D.calculer(Object.assign({ zones: { unite: 'dose', M: { ZS: 600 } } }, base));
  ok(!z2.lignes[0].alerteZ && !z2.lignes[1].alerteZ, 'sous la limite, ou zone sans limite : pas d\'alerte');
  const z3 = D.calculer(Object.assign({ zones: { unite: 'debit', debit: { ZS: 0.7 } } }, base));
  eq([z3.lignes[0].alerteZ, z3.lignes[0].valeurZ, z3.lignes[0].uniteZ], [true, D.arrondi(512.93 / (28 * 24), 4), 'µSv/h'], 'limite en débit : total / (jours × 24)');
  eq(D.calculer(Object.assign({ zones: { unite: 'dose', T: { ZS: 1 } } }, base)).lignes[0].alerteZ, false, 'limites trimestrielles non appliquées au mensuel');
  ok(D.calculer(Object.assign({ seuils: { gamma: 100 }, zones: { unite: 'dose', M: { ZS: 500 } } }, base)).depassements.length === 2, 'seuils gamma / neutrons conservés à côté du zonage');
  const tz = [{ periodicite: 'M', periode: '2026-02', xml_nom: 'x', lignes: z1.lignes }];
  const g = D.serieGraphe(tz, 'M', '2026-12-21', [ptsZ[1].id]);
  eq([g[1].gamma, g[1].neutron, g[1].alerteZ], [50, 100, true], 'graphique : groupe de points (liste d\'identifiants)');
  eq(D.serieGraphe(tz, 'M', '2026-12-21', ptsZ[0].id)[1].gamma, 162.93, 'graphique : point individuel');
}

/* ---------- import Excel des points de mesure (A à K) ---------- */
{
  const EXEMPLES = [['M 2-18 - Mur extérieur Sud', 'Mur extérieur Sud'], ['M1-8-P23A - Porte accès µsonde', 'P23A - Porte accès µsonde'], ['M 1-5 - P24 Mur voie 90°', 'P24 Mur voie 90°'],
    ['M 1-3 - P23B Salle de commande', 'P23B Salle de commande'], ['M 1-2 - P23C Labo électronique', 'P23C Labo électronique'], ['M 3-26 - P18 ZA P24', 'P18 ZA P24'], ['M 1-7 - P25 Mur sud', 'P25 Mur sud'],
    ['M 1-1 - P23A Couloir µsonde', 'P23A Couloir µsonde'], ['GT 4-24 - P13B GX NITON', 'P13B GX NITON'], ['GT 4-25 - P13B GX NITON', 'P13B GX NITON'], ['GT 4-26 - P13B GX RIGAKU', 'P13B GX RIGAKU'],
    ['M 1-4 - P24 Chambre analyse voie 90°', 'P24 Chambre analyse voie 90°'], ['T 2-11 - Mur extérieur Nord', 'Mur extérieur Nord'], ['T 2-13 - P23 Porte accès P23A', 'P23 Porte accès P23A']];
  eq(EXEMPLES.map(([l]) => D.nomDepuisLibelle(l).nom), EXEMPLES.map(([, n]) => n), 'nom tiré du libellé : les 14 exemples');
  eq([D.nomDepuisLibelle('M1-8-P23A - Porte').code, D.nomDepuisLibelle('GT 4-24 - X').code, D.nomDepuisLibelle('Couloir').code], ['M 1-8', 'GT 4-24', null], 'code du point extrait du libellé');
  eq(['ZS', 'zcv', 'Zone non réglementée', 'Zone surveillée', 'zone contrôlée jaune', '', 'ZQ'].map(D.zonageDe), ['ZS', 'ZCV', 'ZNR', 'ZS', 'ZCJ', null, undefined], 'zonage reconnu (code ou libellé)');
  eq([D.zonageDe('ZCJ'), D.zonageDe('ZVJ'), D.zoneCle('ZVJ'), D.ZONES.join(' ')], ['ZCJ', 'ZCJ', 'ZCJ', 'ZNR ZS ZCV ZCJ'], 'ZCJ (zone contrôlée jaune) ; « ZVJ » saisi en 1.4.0 lu comme ZCJ');
  eq([D.limiteZone({ unite: 'dose', M: { ZVJ: 200 } }, 'M', 'ZVJ'), D.limiteZone({ unite: 'dose', M: { ZVJ: 200 } }, 'M', 'ZCJ'), D.limiteZone({ unite: 'dose', M: { ZCJ: 300, ZVJ: 200 } }, 'M', 'ZVJ')].map(x => x && x.valeur), [200, 200, 300], 'limite et zonage enregistrés en « ZVJ » repris en ZCJ');
  const xp = D.lirePointsExcel(readExcel(FX('Points_synthetiques.xlsx')).sheets);
  eq(xp.lignes.length, 6, 'six lignes lues');
  eq([xp.lignes[1].code, xp.lignes[1].nom, xp.lignes[1].zonage, xp.lignes[1].neutron, xp.lignes[1].cb_paire, xp.lignes[1].duree], ['M 1-2', 'P23C - Labo électronique', 'ZNR', false, '900014', 2], 'ligne lue : code, nom, zonage, neutron, code-barre, durée');
  ok(xp.erreurs.some(e => e.ligne === 4 && /ZQ/.test(e.texte)), 'zonage inconnu signalé');
  const ptsI = pts.map(p => Object.assign({ installation_id: 'i1' }, p));
  const plan = D.rapprocherPoints(xp.lignes, ptsI, [{ id: 'i1', nom: 'TST' }], 'i1');
  const m1 = plan.maj.find(x => x.point.libelle === 'M 1-1'), m2 = plan.maj.find(x => x.point.libelle === 'M 1-2'), m3 = plan.maj.find(x => x.point.libelle === 'M 1-3');
  eq(m1.patch, { nom: 'P23A Couloir µsonde', zonage: 'ZS' }, 'M 1-1 : nom et zonage mis à jour, codes-barres identiques non modifiés');
  eq(m2.patch, { nom: 'P23C - Labo électronique', zonage: 'ZNR', cb_paire: '900014', cb_impaire: '900013', neutron: false }, 'M1-2 (sans espace) rapproché de « M 1-2 » : codes-barres et neutron mis à jour');
  eq(m3.patch, { nom: 'P24 Mur voie 90°' }, 'cellules vides ou zonage inconnu : rien d\'effacé');
  ok(plan.maj.some(x => x.point.libelle === 'T 2-11' && x.patch.zonage === 'ZNR'), 'point trimestriel');
  eq(plan.introuvables.map(l => l.libelle), ['GT 4-24 - P13B GX NITON'], 'point absent de l\'application signalé');
  eq(plan.autresInstallations.map(l => l.installation), ['AUTRE'], 'installation inconnue signalée');
  eq(D.rapprocherPoints(xp.lignes.slice(0, 1), ptsI.map(p => p.libelle === 'M 1-1' ? Object.assign({}, p, { nom: 'P23A Couloir µsonde', zonage: 'ZS', gamma: 1, neutron: 1 }) : p), [{ id: 'i1', nom: 'TST' }], 'i1').identiques.length, 1, 'point déjà à jour : identique');
}

/* ---------- ouverture des fichiers depuis l'interface ---------- */
{
  const { autorise } = require('../src/main/ouverture');
  const P = p => path.resolve(p);
  const ctx = { produits: new Set([P('/doc/Export.xlsx')]), dataDir: P('/data'), exports: P('/data/exports'), dossiers: [P('/partage/SARA'), P('/partage/PDF'), undefined] };
  ok(autorise(P('/partage/PDF/Tableau-Mensuel-LPS-2026-3.pdf'), ctx) && autorise(P('/partage/SARA/Dosi-Ambiance-Mensuel-LPS-2026-3.xml'), ctx), 'PDF / XML des dossiers SARA ouvrables après redémarrage');
  ok(autorise(P('/data/exports/x.pdf'), ctx) && autorise(P('/doc/Export.xlsx'), ctx), 'copies et fichiers produits pendant la session');
  ok(!autorise(P('/partage/SARA/outil.exe'), ctx) && !autorise(P('/data/exports/a.cmd'), ctx) && !autorise(P('/partage/SARA/notes.docx'), ctx), 'programmes et autres fichiers refusés');
  ok(!autorise(P('/partage/SARA/../autre/x.pdf'), ctx) && !autorise(P('/partage/SARA2/x.pdf'), ctx) && !autorise('', ctx), 'hors des dossiers configurés : refusé');
}

/* ---------- base : tables de l'application et historique ---------- */
(async () => {
  const { Store } = require('../src/main/db');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dosi-db-'));
  const A = new Store({ localPath: path.join(dir, 'a.sqlite'), deviceId: 'A', netPath: path.join(dir, 'net.sqlite'), log: () => {}, auteur: () => 'mcurie' });
  await A.open(s => require('../src/main/seed').run(s));
  eq(A.getParam('sara', null).nomApp, 'VERTUOSE', 'paramètres SARA initiaux');
  const i = A.save('installations', { nom: 'TST', ld_gamma: 50 });
  A.save('points', { installation_id: i.id, periodicite: 'M', libelle: 'M 1-1', cb_paire: '1', cb_impaire: '2', ordre: 1 });
  const tr = A.save('traitements', { installation_id: i.id, periodicite: 'M', periode: '2026-02', lignes: m.lignes, alertes: m.alertes, parametres: m.parametres, xml_nom: 'x.xml' });
  eq(A.get('traitements', tr.id).lignes[0].gamma, 162.93, 'traitement enregistré (lignes en JSON)');
  ok(A.historique({ table: 'traitements' })[0].auteur === 'mcurie', 'historique avec l\'opérateur');
  await A.check(); await A.sync('test');
  const B = new Store({ localPath: path.join(dir, 'b.sqlite'), deviceId: 'B', netPath: path.join(dir, 'net.sqlite'), log: () => {} });
  await B.open(); await B.check();
  eq(B.list('points').length, 1, 'second poste : données reçues par la base réseau');
  A.flush(); B.flush();
  console.log(`✓ ${n} vérifications réussies (calculs, XML SARA, reprise des classeurs, base)`);
})().catch(e => { console.error(e); process.exit(1); });
