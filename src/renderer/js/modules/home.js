/* Accueil : rectangles cliquables par sous-ensemble */
'use strict';
/* périodes à traiter : retrait saisi et pas encore de fichier XML ; avec « annee », seulement celles de l'année
   (ou dont le retrait tombe dans l'année) : les années reprises de l'ancien classeur ne sont pas proposées */
function aTraiter(periodes, traitements, instId, per, annee) {
  const faits = new Set(traitements.filter(t => t.installation_id === instId && t.periodicite === per && t.xml_nom).map(t => t.periode));
  return periodes.filter(p => p.installation_id === instId && p.periodicite === per && p.retrait && !faits.has(p.periode) && (!annee || Dosi.deLAnnee(p, annee))).map(p => p.periode).sort();
}
App.route('home', {
  title: 'DOSI Ambiance',
  async render(v) {
    const inst = Ref.courante();
    const [periodes, traitements] = await Promise.all([api.list('periodes'), api.list('traitements')]);
    const T = (route, ic, tt, st, c, bdg, params) =>
      `<button class="tile" style="--tc:var(${c})" data-go="${route}" ${params ? `data-p='${esc(JSON.stringify(params))}'` : ''}>
        ${bdg !== undefined && bdg !== '' ? `<span class="bdg">${esc(bdg)}</span>` : ''}
        <div><div class="ic">${ic}</div><div class="tt">${tt}</div></div><div class="st">${st}</div></button>`;
    const d = App.status.db || {};
    const tuileTraitement = (per, ic, c) => {
      if (!inst) return T('traitement', ic, 'Traitement ' + Dosi.PERIODICITES[per].toLowerCase(), 'Aucune installation : commencez par le référentiel.', c, '', { per });
      const n = Ref.actifs(inst.id, per).length, todo = aTraiter(periodes, traitements, inst.id, per, new Date().getFullYear());
      const der = traitements.filter(t => t.installation_id === inst.id && t.periodicite === per && t.xml_nom).sort((a, b) => String(b.periode).localeCompare(String(a.periode)))[0];
      const st = todo.length ? `À traiter : ${todo.slice(0, 3).map(Dosi.libelle).join(' · ')}${todo.length > 3 ? '…' : ''}` : der ? `Dernière période transmise : ${Dosi.libelle(der.periode)}` : 'Extraction MonDosimètre → calcul gamma / neutrons → XML SARA + PDF';
      return T('traitement', ic, 'Traitement ' + Dosi.PERIODICITES[per].toLowerCase(), st, todo.length ? '--c1' : c, n + ' point(s)', { per });
    };
    v.innerHTML = `<div class="wrap">
      ${!d.netPath ? `<ul class="alerts"><li>Aucun emplacement de base réseau configuré : l'application fonctionne sur la base locale de ce poste. <a href="#" data-go="config" data-p='{"tab":"base"}'>Configurer</a></li></ul>` : ''}
      ${!Ref.inst.length ? `<div class="card"><h3>Première utilisation</h3><p style="margin-top:0">Reprenez la configuration des anciens classeurs Excel (<code>dosi_ambiance_XML-LPS-Mensuel.xlsm</code> et <code>…-Trimestriel.xlsm</code>) : points de mesure, codes-barres SARA, seuils, BDF et calendrier de pose / retrait sont importés en une fois. Ouvrez d'abord le mode administrateur (🔑).</p>
        <div class="bar" style="margin:0"><button class="btn pri" data-go="referentiel" data-p='{"tab":"import"}'>Importer un ancien classeur…</button><button class="btn" data-go="referentiel" data-p='{"tab":"inst"}'>Créer une installation</button></div></div>` : ''}
      ${Ref.inst.length > 1 ? `<div class="bar">Installation : ${App.selInstallation(inst && inst.id)}</div>` : ''}
      <div class="accueil-haut"><div>
      <h2 class="sec">Traitement des dosimètres${inst && Ref.inst.length === 1 ? ' · ' + esc(inst.nom) : ''}</h2>
      <div class="tiles big">
        ${tuileTraitement('M', '📅', '--c2')}
        ${tuileTraitement('T', '🗓️', '--c3')}
      </div>
      <h2 class="sec">Suivi</h2>
      <div class="tiles">
        ${T('calendrier', '📌', 'Calendrier de pose / retrait', 'Dates de pose et de retrait des dosimètres, période par période', '--c5', inst ? periodes.filter(p => p.installation_id === inst.id).length + ' période(s)' : '')}
        ${T('historique', '🗂️', 'Traitements réalisés', 'Résultats, fichiers XML et PDF, nouvelle génération, export Excel', '--c4', traitements.length + ' traitement(s)')}
      </div></div>
      ${Graphique.html()}</div>
      <h2 class="sec">Référentiel</h2>
      <div class="tiles">
        ${T('referentiel', '📍', 'Points de mesure', 'Libellés des dosimètres (MonDosimètre), codes-barres SARA pairs / impairs, ordre', '--c6', inst ? Ref.pointsDe(inst.id).length + ' point(s)' : '', { tab: 'points' })}
        ${T('referentiel', '🏭', 'Installations & seuils', 'LD gamma / neutrons (RPL), incertitudes, bruit de fond gamma', '--c6', Ref.inst.length, { tab: 'inst' })}
        ${T('config', '📤', 'Paramètres SARA', 'Dossier de dépôt des XML, dossier des PDF, application, adresse de contact', '--c6', '', { tab: 'sara' })}
      </div>
      <h2 class="sec">Système</h2>
      <div class="tiles">
        ${T('config', '⚙️', 'Configuration', 'Base réseau, interface, historique des modifications, poste et journal', '--c6', '', { tab: 'base' })}
        ${T('config', '⬆️', 'Mise à jour', App.majDispo ? 'Version ' + App.majDispo + ' disponible : installer' : 'Version installée : ' + App.version, App.majDispo ? '--c1' : '--c6', App.majDispo ? 'Nouvelle version' : '', { tab: 'maj' })}
        ${T('aide', '❓', 'Aide', "Mode d'emploi (touche F1 ou bouton ? sur chaque écran)", '--c6', '')}
      </div></div>`;
    App.lierInstallation(v);
    Graphique.monter(v, inst, traitements);
    v.onclick = e => {
      const t = e.target.closest('[data-go]'); if (!t) return;
      e.preventDefault();
      if (t.dataset.go === 'aide') return App.aide('index');
      App.go(t.dataset.go, t.dataset.p ? JSON.parse(t.dataset.p) : {});
    };
  }
});
