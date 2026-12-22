/* Fichiers que l'interface peut faire ouvrir (ou afficher dans l'Explorateur) :
   - fichiers produits pendant la session (XML, PDF, Excel, copie de base) ;
   - dossier des données et copies « exports » ;
   - PDF et XML rangés dans les dossiers SARA configurés (traitements des sessions précédentes).
   Jamais un programme ou un script, quel que soit l'emplacement. */
'use strict';
const path = require('path');
const EXECUTABLES = /\.(exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msp|scr|hta|cpl|lnk|url|jar|reg|pif|appref-ms)$/i;
const dans = (base, p) => { if (!base) return false; const r = path.relative(path.resolve(base), p); return !!r && !r.startsWith('..') && !path.isAbsolute(r); };
function autorise(fichier, { produits, dataDir, exports, dossiers = [] }) {
  const f = path.resolve(String(fichier || ''));
  if (!fichier || EXECUTABLES.test(f)) return false;
  if (produits && produits.has(f)) return true;
  if (f === path.resolve(dataDir) || f === path.resolve(exports) || dans(exports, f)) return true;
  return /\.(pdf|xml)$/i.test(f) && dossiers.some(d => dans(d, f));
}
module.exports = { autorise, EXECUTABLES };
