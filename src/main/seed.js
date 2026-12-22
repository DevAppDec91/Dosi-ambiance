/* Valeurs initiales d'une base neuve : paramètres SARA (repris des macros des anciens classeurs).
   Horodatage fixe très ancien : toute modification réelle (sur n'importe quel poste) reste prioritaire à la synchronisation.
   Le dossier de dépôt et l'adresse de contact sont à renseigner dans Configuration → SARA (mode administrateur). */
'use strict';
const SEED_TIME = '2000-01-01T00:00:00.000Z';
const SARA_DEFAUT = { nomApp: 'VERTUOSE', email: '', dossierXml: '', dossierPdf: '', decimale: ',' };

function put(store, table, obj) {
  if (store.get(table, obj.id)) return false;
  const { SCHEMA } = require('./db');
  const row = { id: obj.id, updated_at: SEED_TIME, deleted: 0, origin: 'seed' };
  for (const c of SCHEMA[table].cols) {
    const v = obj[c];
    row[c] = v === undefined ? null : (SCHEMA[table].json.includes(c) ? JSON.stringify(v) : v);
  }
  const cols = Object.keys(row);
  store.db.run(`INSERT INTO ${table} (${cols.map(c => `"${c}"`).join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map(c => row[c]));
  return true;
}
function run(store) { put(store, 'params', { id: 'sara', valeur: SARA_DEFAUT }); }
module.exports = { run, SARA_DEFAUT, SEED_TIME };
