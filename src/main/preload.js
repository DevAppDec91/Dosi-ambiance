'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const inv = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('api', {
  list: inv('db:list'), get: inv('db:get'), save: inv('db:save'), saveMany: inv('db:saveMany'), remove: inv('db:remove'), historique: inv('db:historique'),
  getParam: inv('param:get'), setParam: inv('param:set'),
  droits: inv('droits:get'), adminConnexion: inv('admin:connexion'), adminDeconnexion: inv('admin:deconnexion'), adminDefinir: inv('admin:definir'),
  syncNow: inv('sync:now'), netCheck: inv('net:check'), netTest: inv('net:test'), dirTest: inv('dir:test'),
  status: inv('status:get'), getConfig: inv('config:get'), setConfig: inv('config:set'),
  openDir: inv('dialog:openDir'), readExcel: inv('excel:read'), writeExcel: inv('excel:write'),
  saraEcrire: inv('sara:ecrire'), pdfAuto: inv('pdf:auto'), savePdf: inv('pdf:save'), print: inv('print'), existe: inv('fichier:existe'),
  openPath: inv('shell:open'), showItem: inv('shell:showItem'),
  exportDb: inv('db:exportCopy'), importDb: inv('db:importMerge'), setLogo: inv('logo:set'),
  quit: inv('app:quit'), pret: inv('app:pret'), createShortcut: inv('app:shortcut'), openDataDir: inv('app:openDataDir'), openExports: inv('app:openExports'),
  majEtat: inv('maj:etat'), majCheck: inv('maj:check'), majTelecharger: inv('maj:telecharger'), majFichier: inv('maj:fichier'), majInstaller: inv('maj:installer'), majRetour: inv('maj:retour'),
  mdGet: inv('md:get'), mdSet: inv('md:set'), mdLancer: inv('md:lancer'), mdEtat: inv('md:etat'), mdExtraction: inv('md:extraction'), mdOuvrir: inv('md:ouvrir'),
  on: (ch, fn) => { const ok = ['status', 'data-changed', 'log', 'maj-progress', 'maj-dispo', 'droits', 'mondosimetre']; if (!ok.includes(ch)) return; ipcRenderer.on(ch, (e, p) => fn(p)); }
});
