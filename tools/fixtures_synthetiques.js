/* Classeurs synthétiques pour les tests (aucune donnée réelle) : npm run fixtures
   - Classeur_Mensuel_synthetique.xlsx / Classeur_Trimestriel_synthetique.xlsx : même feuille Feuil1 que les anciens .xlsm
   - Extraction_MonDosimetre_synthetique.xlsx : même feuille DOSIMÈTRES que l'export MonDosimètre */
'use strict';
const XLSX = require('xlsx');
const path = require('path');
const OUT = path.join(__dirname, '..', 'test', 'fixtures');
const ecrire = (nom, feuilles) => { const wb = XLSX.utils.book_new(); for (const [n, rows] of feuilles) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), n); XLSX.writeFile(wb, path.join(OUT, nom)); };
const ENTETE = ['Période', 'Libellé', 'Code Barre Paire', 'Code Barre Impaire', 'Dosimètre Gamma', 'Dosimètre Neutron', null, null, 'Pose', 'Lecture', null, 'Seuil Gamma RPL', 50];
const SEUILS = [['Incertitude gamma', 10], ['Seuil Neutron RPL', 100], ['Incertitude Neutron', 10], ['Bdf', 46]];
function classeur(type, points, cal) {
  const rows = [ENTETE];
  for (let i = 0; i < Math.max(points.length, cal.length, SEUILS.length); i++) {
    const p = points[i], c = cal[i], s = SEUILS[i];
    rows.push([p ? type : null, p ? p[0] : null, p ? p[1] : null, p ? p[2] : null, p ? true : null, p ? true : null, null, c ? c[0] : null, c ? c[1] : null, c ? c[2] : null, null, s ? s[0] : null, s ? s[1] : null]);
  }
  return [['2021-ANALYSE', [['Étiquettes de colonnes']]], ['Feuil1', rows]];
}
ecrire('Classeur_dosi_ambiance_XML-TST-Mensuel-OK.xlsx', classeur('Mois',
  [['M 1-1', '900002', '900001'], ['M 1-2', '900004', '900003'], ['M 1-3', '900006', '900005']],
  [[new Date(Date.UTC(2026, 0, 1)), '05/01/2026', '02/02/2026'], ['01/02/2026', '02/02/2026', '02/03/2026'], ['01/03/2026', '02/03/2026', null]]));
ecrire('Classeur_dosi_ambiance_XML-TST-Trimestriel-OK.xlsx', classeur('Trimestre',
  [['T 2-11', '910002', '910001'], ['T 2-13', '910004', '910003']],
  [['T01/2026', '05/01/2026', '01/04/2026'], ['T02/2026', '01/04/2026', '30/06/2026'], ['T03/2026', '30/06/2026', null]]));
const H = ['Numero Abonnement', 'N° dosimètre', 'Nom du dosimètre', 'CODE UD', 'Service', 'Période de Port', 'Périodicité', 'Dose Hp(10) en mSv', 'Dose Hp(0,07) en mSv', 'Dose Hp(3) en mSv', 'N° dosimètre / neutron associé', 'Dose Nth en mSv', 'Dose Nrp en mSv', 'Etat', 'Date de génération du rapport'];
const L = (n, nom, per, p, hp10, hp007, nth, nrp, etat) => ['E0000', n, nom, 'E00000000', 'AMBIANCES - TEST - TST', per, p, hp10, hp007, null, n + 1, nth, nrp, etat || 'Analysé', etat === 'Expédié' ? '' : '10/04/2026'];
ecrire('Extraction_MonDosimetre_synthetique.xlsx', [['DOSIMÈTRES', [H,
  L(1001, 'M 1-1', 202602, 'M', '0,12', '0,11', '0,00', '0,35'),
  L(1002, 'M 1-2', 202602, 'M', '0,00', '0,00', '0,00', '0,00'),
  L(1003, 'TEMOIN 001', 202602, 'M', '0,068', '0,081', '0,000', '0,000'),
  L(1004, 'AMB 001', 202602, 'M', '0,00', '0,00', '0,00', '0,00'),
  L(1005, 'M 1-1', 202601, 'M', '0,00', '0,00', '0,00', '0,00'),
  L(1006, 'M 1-2', 202601, 'M', '0,00', '0,00', '0,00', '0,00'),
  L(1007, 'M 1-3', 202601, 'M', '0,00', '0,00', '0,00', '0,00'),
  L(1008, 'T 2-11', 202602, 'T', '0,20', '0,19', '0,10', '0,05'),
  L(1009, 'T 2-13', 202602, 'T', null, null, null, null, 'Expédié'),
  L(1010, 'T 2-11', 202601, 'T', '0,00', '0,00', '0,00', '0,00'),
  L(1011, 'T 2-13', 202601, 'T', '0,00', '0,00', '0,00', '0,00')]]]);
/* calendrier depuis le début (modèle de l'export) : formats de période variés, une date différente (février 2026), une ligne fausse */
ecrire('Calendrier_synthetique.xlsx', [['Calendrier', [['Périodicité', 'Période', 'Pose', 'Retrait'],
  ['Mensuel', '10/2025', '01/10/2025', '03/11/2025'],
  ['Mensuel', 'novembre 2025', '03/11/2025', '01/12/2025'],
  ['M', new Date(Date.UTC(2025, 11, 1)), '01/12/2025', '05/01/2026'],
  ['Mensuel', '02/2026', '02/02/2026', '03/03/2026'],
  ['Mensuel', '13/2025', '01/01/2025', '01/02/2025'],
  ['Trimestriel', 'T4 2025', '01/10/2025', '05/01/2026'],
  ['T', 202404, '01/10/2024', '06/01/2025']]]]);
/* points de mesure (colonnes A à K) : mise à jour du nom, du zonage, des codes-barres, gamma / neutron */
ecrire('Points_synthetiques.xlsx', [['Points', [['Installation', 'Secteur', 'Pièce', 'Zonage radioprotection', 'Période', 'Libellé', 'Dosimètre Gamma', 'Dosimètre Neutron', 'Code Barre Paire', 'Code Barre Impaire', 'Durée de présence du TS hebdo (h)'],
  ['TST', 'Hall', 'P23A', 'ZS', 'Mois', 'M 1-1 - P23A Couloir µsonde', 'VRAI', 'VRAI', 900002, 900001, 10],
  ['TST', 'Labo', 'P23C', 'Zone non réglementée', 'Mois', 'M1-2-P23C - Labo électronique', 'VRAI', 'FAUX', 900014, 900013, 2],
  ['TST', 'Hall', 'P24', 'ZQ', 'Mois', 'M 1-3 - P24 Mur voie 90°', 'VRAI', 'VRAI', '', '', 4],
  ['TST', 'Extérieur', '', 'ZNR', 'Trimestre', 'T 2-11 - Mur extérieur Nord', 'VRAI', 'VRAI', 910002, 910001, 1],
  ['TST', 'P13B', 'P13B', 'ZCV', 'Mois', 'GT 4-24 - P13B GX NITON', 'VRAI', 'FAUX', 920002, 920001, 6],
  ['AUTRE', 'X', 'X', 'ZS', 'Mois', 'M 9-9 - Ailleurs', 'VRAI', 'VRAI', 1, 2, 0]]]]);
console.log('Classeurs synthétiques écrits dans ' + OUT);
