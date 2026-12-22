/* Configuration : paramètres SARA, base réseau (emplacement, test, synchro), interface, mise à jour, historique, poste et journal */
'use strict';
App.route('config', {
  title: 'Configuration', live: false,
  admin: p => ['sara', 'base', 'alertes', 'points'].includes(p.tab || 'sara'),
  async render(v, p) {
    const tabs = [['sara', 'SARA'], ['points', 'Points de mesure'], ['alertes', 'Alertes'], ['md', 'MonDosimètre'], ['base', 'Base de données'], ['ui', 'Interface'], ['maj', 'Mise à jour'], ['histo', 'Historique'], ['poste', 'Poste & journal']];
    const tab = tabs.some(([k]) => k === p.tab) ? p.tab : 'sara';
    if (tab !== p.tab) App.setParams({ tab });
    v.innerHTML = `<div class="wrap"><div class="tabs">${tabs.map(([k, l]) => `<button data-t="${k}" data-ro-ok="1" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div id="pane"></div></div>`;
    $$('.tabs button', v).forEach(b => b.onclick = () => { App.setParams({ tab: b.dataset.t }); App.render(); });
    const pane = $('#pane', v);
    const cfg = await api.getConfig();
    ({ sara: cfgSara, points: cfgPoints, alertes: cfgAlertes, md: cfgMd, base: cfgBase, ui: cfgUi, maj: cfgMaj, histo: cfgHisto, poste: cfgPoste })[tab](pane, cfg);
  },
  onStatus() { const f = App._cfgPaint; if (f) f(); }
});

/* ---------- Seuils d'alerte : un message apparaît au traitement quand une valeur brute (µSv) dépasse le seuil ---------- */
const CHAMPS_ALERTES = [
  { k: 'Mg', l: 'Mensuel · gamma brut (µSv)', t: 'num', ph: 'aucune alerte' }, { k: 'Mn', l: 'Mensuel · neutrons brut (µSv)', t: 'num', ph: 'aucune alerte' },
  { k: 'Tg', l: 'Trimestriel · gamma brut (µSv)', t: 'num', ph: 'aucune alerte' }, { k: 'Tn', l: 'Trimestriel · neutrons brut (µSv)', t: 'num', ph: 'aucune alerte' }
];
async function cfgAlertes(pane) {
  const a = await api.getParam('alertes', {}) || {}, M = a.M || {}, T = a.T || {};
  const z = Object.assign({ unite: 'dose', M: {}, T: {}, debit: {} }, await api.getParam('zonage', {}) || {});
  const champ = (id, v) => `<input type="text" inputmode="decimal" data-kb="num" id="${id}" value="${v === null || v === undefined ? '' : esc(String(v).replace('.', ','))}" placeholder="aucune" style="max-width:140px">`;
  pane.innerHTML = `<div class="card"><h3>Seuils d'alerte gamma et neutrons</h3>
    <p class="muted" style="margin-top:0">Quand une valeur calculée (gamma ou neutrons brut, celle transmise à SARA) est <b>strictement supérieure</b> au seuil, un message apparaît à l'écran de traitement, la valeur est signalée dans le tableau et le PDF, et le graphique de l'accueil la marque. Laisser vide : pas d'alerte. Les seuils sont communs à toutes les installations et partagés par la base réseau.</p>
    ${UI.form(CHAMPS_ALERTES, { Mg: M.gamma ?? null, Mn: M.neutron ?? null, Tg: T.gamma ?? null, Tn: T.neutron ?? null })}</div>
    <div class="card"><h3>Limites de zonage RP · total gamma + neutrons</h3>
    <p class="muted" style="margin-top:0">Pour chaque point de mesure dont le zonage est renseigné (Configuration → Points de mesure), le total <b>gamma brut + neutrons brut</b> est comparé à la limite de sa zone : s'il est <b>strictement supérieur</b>, une fenêtre d'alerte apparaît au traitement. Laisser vide : pas de limite pour cette zone.</p>
    <div class="bar" style="margin:0 0 10px"><span>Limites exprimées en</span><div class="seg" id="z-unite"><button data-v="dose" class="${z.unite !== 'debit' ? 'on' : ''}">Dose sur la période (µSv)</button><button data-v="debit" class="${z.unite === 'debit' ? 'on' : ''}">Débit moyen (µSv/h)</button></div></div>
    <p class="muted small" id="z-aide"></p>
    <div class="tbl-wrap"><table class="t"><thead><tr><th>Zone</th><th class="z-dose">Mensuel (µSv / mois)</th><th class="z-dose">Trimestriel (µSv / trimestre)</th><th class="z-debit">Débit moyen (µSv/h)</th></tr></thead><tbody>
      ${Dosi.ZONES.map(k => `<tr><td><b>${k}</b></td><td class="z-dose">${champ('zM-' + k, z.M[k] ?? (k === 'ZCJ' ? z.M.ZVJ : null))}</td><td class="z-dose">${champ('zT-' + k, z.T[k] ?? (k === 'ZCJ' ? z.T.ZVJ : null))}</td><td class="z-debit">${champ('zD-' + k, z.debit[k] ?? (k === 'ZCJ' ? z.debit.ZVJ : null))}</td></tr>`).join('')}
    </tbody></table></div></div>
    <div class="bar"><span class="sp"></span><button class="btn pri" id="a-save">Enregistrer</button></div>`;
  UI.bind(pane);
  let unite = z.unite === 'debit' ? 'debit' : 'dose';
  const montrer = () => {
    $$('.z-dose', pane).forEach(e => { e.style.display = unite === 'dose' ? '' : 'none'; });
    $$('.z-debit', pane).forEach(e => { e.style.display = unite === 'debit' ? '' : 'none'; });
    $('#z-aide', pane).textContent = unite === 'debit' ? 'Débit moyen = total (µSv) / (durée d\'exposition en jours × 24 h) ; une seule limite par zone, valable en mensuel et en trimestriel.' : 'Total de la période comparé directement à la limite mensuelle ou trimestrielle de la zone.';
  };
  $$('#z-unite button', pane).forEach(b => b.onclick = () => { unite = b.dataset.v; $$('#z-unite button', pane).forEach(x => x.classList.toggle('on', x === b)); montrer(); });
  montrer();
  $('#a-save', pane).onclick = async () => {
    const o = UI.read(pane, CHAMPS_ALERTES);
    if (Object.values(o).some(x => x !== null && !(x >= 0))) return UI.toast('Seuil : valeur positive en µSv, ou vide.', 'bad');
    const lire = id => { const t = $('#' + id, pane).value.trim(); return t === '' ? null : Dosi.num(t); };
    const zz = { unite, M: {}, T: {}, debit: {} };
    for (const k of Dosi.ZONES) for (const [c, pre] of [['M', 'zM-'], ['T', 'zT-'], ['debit', 'zD-']]) {
      const t = $('#' + pre + k, pane).value.trim(), v = lire(pre + k);
      if (t !== '' && !(v >= 0)) return UI.toast(`Limite ${k} : valeur positive, ou vide.`, 'bad');
      zz[c][k] = v;
    }
    try {
      await api.setParam('alertes', { M: { gamma: o.Mg, neutron: o.Mn }, T: { gamma: o.Tg, neutron: o.Tn } });
      await api.setParam('zonage', zz);
      UI.toast('Seuils et limites de zonage enregistrés.', 'ok');
    } catch (e) { UI.toast(UI.errMsg(e), 'bad'); }
  };
  App._cfgPaint = null;
}

/* ---------- Points de mesure : nom, groupe et zonage RP de chaque point (saisie en tableau) ---------- */
async function cfgPoints(pane) {
  const inst = Ref.courante();
  if (!inst) { pane.innerHTML = '<div class="empty">Aucune installation : Référentiel → reprise d\'un ancien classeur.</div>'; return; }
  const L = [...Ref.pointsDe(inst.id, 'M'), ...Ref.pointsDe(inst.id, 'T')];
  const groupes = [...new Set(Ref.points.map(p => p.groupe).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
  pane.innerHTML = `<div class="bar">${App.selInstallation(inst.id)}<span class="muted">Nom lisible, groupe (pour le graphique de l'accueil) et zonage RP (limite d'alerte du total gamma + neutrons) de chaque point.</span>
      <span class="sp"></span><button class="btn" id="p-ref" data-ro-ok="1">Codes-barres, ordre… (Référentiel)</button><button class="btn" id="p-imp">Importer (Excel)…</button><button class="btn pri" id="p-save">Enregistrer</button></div>
    <datalist id="p-groupes">${groupes.map(g => `<option value="${esc(g)}">`).join('')}</datalist>
    ${!L.length ? '<div class="empty">Aucun point de mesure.</div>' : `<div class="tbl-wrap"><table class="t"><thead><tr><th>Type</th><th>Libellé MonDosimètre</th><th>Nom</th><th>Groupe</th><th>Zonage RP</th><th>Actif</th></tr></thead><tbody>
      ${L.map(p => `<tr data-id="${esc(p.id)}"><td>${p.periodicite === 'T' ? 'Trimestriel' : 'Mensuel'}</td><td><b>${esc(p.libelle)}</b></td>
        <td><input type="text" data-f="nom" value="${esc(p.nom || '')}" placeholder="ex. Pupitre salle de contrôle" style="min-width:220px"></td>
        <td><input type="text" data-f="groupe" list="p-groupes" value="${esc(p.groupe || '')}" placeholder="ex. Hall réacteur" style="min-width:170px"></td>
        <td><select data-f="zonage" data-kb="none" style="min-width:110px"><option value="">—</option>${Dosi.ZONES.map(z => `<option ${Dosi.zoneCle(p.zonage) === z ? 'selected' : ''}>${z}</option>`).join('')}</select></td>
        <td>${p.actif === false || p.actif === 0 ? '<span class="badge b-mut">inactif</span>' : '<span class="badge b-ok">actif</span>'}</td></tr>`).join('')}
    </tbody></table></div>`}`;
  App.lierInstallation(pane);
  $('#p-ref', pane).onclick = () => App.go('referentiel', { tab: 'points' });
  $('#p-imp', pane).onclick = () => importerPointsExcel(inst);
  $('#p-save', pane).onclick = async () => {
    const ops = [];
    for (const tr of $$('tr[data-id]', pane)) {
      const p = L.find(x => x.id === tr.dataset.id), o = {};
      for (const f of ['nom', 'groupe', 'zonage']) { const v = $(`[data-f="${f}"]`, tr).value.trim(); if (v !== (p[f] || '')) o[f] = v || null; }
      if (Object.keys(o).length) ops.push(Object.assign({ id: p.id }, o));
    }
    if (!ops.length) return UI.toast('Aucune modification.');
    try { await api.saveMany('points', ops, { motif: 'nom, groupe, zonage des points' }); await Ref.load(); UI.toast(`${ops.length} point(s) mis à jour.`, 'ok'); App.render(); }
    catch (e) { UI.toast(UI.errMsg(e), 'bad'); }
  };
  App._cfgPaint = null;
}

/* ---------- Paramètres SARA (remplacent les valeurs écrites dans les macros : CheminXML, NomApp, Email) ---------- */
const CHAMPS_SARA = [
  { k: 'dossierXml', l: 'Dossier de dépôt des fichiers XML SARA', t: 'dir', wide: true, ph: '\\\\alba\\PARTAGE_APPLIS\\SARA', hint: "Dossier surveillé par SARA. S'il est inaccessible au moment du traitement, l'application demande où enregistrer le fichier." },
  { k: 'dossierPdf', l: 'Dossier des PDF des tableaux (facultatif)', t: 'dir', wide: true, hint: 'Sinon : dossier des données de l\'application (exports).' },
  { k: 'nomApp', l: 'Application déclarée (balise NomApp)', ph: 'VERTUOSE' },
  { k: 'email', l: 'Adresse de contact (balise Email)', ph: 'prenom.nom@cea.fr' },
  { k: 'decimale', l: 'Séparateur décimal des valeurs', t: 'seg', opts: [{ v: ',', l: 'Virgule (comme les macros sous Windows français)' }, { v: '.', l: 'Point' }] }
];
async function cfgSara(pane) {
  const s = Object.assign({ nomApp: 'VERTUOSE', decimale: ',' }, await api.getParam('sara', {}));
  pane.innerHTML = `<div class="card"><h3>Fichier XML SARA</h3>${UI.form(CHAMPS_SARA, s)}
    <div class="bar" style="margin:14px 0 0"><button class="btn" id="s-test" data-ro-ok="1">Tester le dossier SARA</button><span id="s-res"></span><span class="sp"></span><button class="btn pri" id="s-save">Enregistrer</button></div></div>
    <div class="card"><h3>Fichier produit</h3><p class="muted small" style="margin-top:0">Nom : <code>Dosi-Ambiance-Mensuel-&lt;installation&gt;-&lt;année&gt;-&lt;mois&gt;.xml</code> ou <code>Dosi-Ambiance-Trimestriel-…-&lt;3, 6, 9 ou 12&gt;.xml</code>, contenu identique à celui des macros (balises SARA_XML, NomApp, Email, Annee, Mois puis un bloc ID_MESURE par point). Une copie de chaque fichier est gardée dans le dossier des données.</p></div>`;
  UI.bind(pane);
  $('#s-test', pane).onclick = async () => { const d = $('[data-k="dossierXml"]', pane).value.trim(); if (!d) return; const r = await api.dirTest(d);
    $('#s-res', pane).innerHTML = !r.ok ? '<span class="badge b-bad">Dossier inaccessible</span>' : r.writable ? `<span class="badge b-ok">Accessible en écriture (${r.ms} ms)</span>` : '<span class="badge b-warn">Lecture seule</span>'; };
  $('#s-save', pane).onclick = async () => {
    const o = UI.read(pane, CHAMPS_SARA);
    if (o.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.email)) return UI.toast('Adresse de contact invalide.', 'bad');
    try { await api.setParam('sara', Object.assign({}, s, o)); UI.toast('Paramètres SARA enregistrés.', 'ok'); } catch (e) { UI.toast(UI.errMsg(e), 'bad'); }
  };
  App._cfgPaint = null;
}

/* ---------- MonDosimètre : récupération automatique de l'extraction (réglages propres au poste) ---------- */
function mdEtatHtml(e) {
  if (!e || (!e.enCours && e.ok === undefined)) return '<span class="muted">Aucune récupération depuis le démarrage.</span>';
  if (e.enCours) return '<span class="badge b-warn">Récupération en cours…</span>';
  return e.ok ? `<span class="badge b-ok">Extraction prête</span> ${esc(e.nom || '')} <span class="muted small">· ${UI.dateTime(e.date)} · ${esc(e.origine || '')}${e.deconnexion ? ' · ' + esc(e.deconnexion) : ''}</span>`
    : `<span class="badge b-bad">Échec</span> ${esc(e.erreur || '')} <span class="muted small">· ${UI.dateTime(e.date)}</span>`;
}
async function cfgMd(pane) {
  const m = await api.mdGet();
  pane.innerHTML = `<div class="card"><h3>Compte MonDosimètre</h3>
      <p class="muted" style="margin-top:0">Au lancement, l'application peut se connecter à MonDosimètre, appliquer votre favori du Générateur Excel, choisir le service et les années, puis télécharger l'extraction. Le traitement mensuel ou trimestriel l'utilise directement ; le dépôt SARA reste validé par le bouton « Générer ».</p>
      <div class="form">
        <div class="fld"><label for="m-id">Adresse e-mail de connexion</label><input id="m-id" type="text" autocomplete="off" value="${esc(m.identifiant || '')}"></div>
        <div class="fld"><label for="m-mdp">Mot de passe</label><input id="m-mdp" type="password" autocomplete="new-password" placeholder="${m.mdpEnregistre ? '•••••••• (enregistré — laisser vide pour le garder)' : ''}"></div>
        <div class="fld"><label for="m-fav">Favori du Générateur Excel</label><input id="m-fav" type="text" value="${esc(m.favori || '')}" placeholder="LPS annuel"></div>
        <div class="fld"><label for="m-svc">Service (code ou nom)</label><input id="m-svc" type="text" value="${esc(m.service || '')}" placeholder="E0001-36-15"></div>
        <div class="fld wide"><span class="lbl">&nbsp;</span><label class="chk"><input type="checkbox" id="m-auto" ${m.auto ? 'checked' : ''}> Récupérer l'extraction au lancement de l'application</label></div>
      </div>
      <p class="small muted">${m.chiffrement ? 'Le mot de passe est chiffré par Windows : seul votre compte Windows peut le relire. Il n\'est jamais envoyé dans la base réseau.' : '<span class="badge b-bad">Chiffrement Windows indisponible</span> : le mot de passe ne peut pas être enregistré sur ce poste.'}</p>
      <div class="bar" style="margin-top:14px">${m.mdpEnregistre ? '<button class="btn" id="m-eff">Effacer le mot de passe</button>' : ''}<span class="sp"></span><button class="btn pri" id="m-save">Enregistrer</button></div></div>
    <div class="card"><h3>Récupération</h3><div id="m-etat"></div>
      <div class="bar" style="margin-top:14px"><button class="btn pri" id="m-run" data-ro-ok="1">Récupérer maintenant</button><button class="btn" id="m-open" data-ro-ok="1">Ouvrir MonDosimètre (manuel)</button><span class="sp"></span><button class="btn" id="m-dir" data-ro-ok="1">Dossier des données</button></div>
      <p class="small muted">« Ouvrir MonDosimètre » affiche le portail : si la récupération automatique échoue, faites l'export vous-même (Format XLSX), le fichier est repris automatiquement. Les extractions sont rangées dans <code>DOSI_Ambiance_donnees\\extractions</code>.</p></div>`;
  const paint = async () => { const el = $('#m-etat', pane); if (el) el.innerHTML = mdEtatHtml(await api.mdEtat()); };
  App._cfgPaint = null; App._mdPaint = paint; paint();
  const lire = () => ({ identifiant: $('#m-id', pane).value.trim(), favori: $('#m-fav', pane).value.trim(), service: $('#m-svc', pane).value.trim(), auto: $('#m-auto', pane).checked });
  $('#m-save', pane).onclick = async () => {
    const o = lire(), mdp = $('#m-mdp', pane).value;
    if (o.identifiant && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.identifiant)) return UI.toast('Adresse e-mail invalide.', 'bad');
    if (!o.favori) return UI.toast('Indiquez le nom du favori du Générateur Excel.', 'bad');
    if (mdp) o.motDePasse = mdp;
    try { await api.mdSet(o); UI.toast('Réglages MonDosimètre enregistrés.', 'ok'); App.render(); } catch (e) { UI.toast(UI.errMsg(e), 'bad'); }
  };
  if ($('#m-eff', pane)) $('#m-eff', pane).onclick = async () => { if (await UI.confirm('Effacer le mot de passe MonDosimètre enregistré sur ce poste ?', { ok: 'Effacer' })) { await api.mdSet({ effacerMdp: true }); App.render(); } };
  $('#m-run', pane).onclick = async () => {
    const b = $('#m-run', pane); b.disabled = true; paint();
    try { const r = await api.mdLancer(); UI.toast(r.ok ? 'Extraction récupérée : ' + r.nom : 'Échec : ' + r.erreur, r.ok ? 'ok' : 'bad', r.ok ? 4000 : 9000); } finally { b.disabled = false; paint(); }
  };
  $('#m-open', pane).onclick = () => api.mdOuvrir();
  $('#m-dir', pane).onclick = () => api.openDataDir();
}

function cfgBase(pane, cfg) {
  pane.innerHTML = `
    <div class="card"><h3>Emplacement de la base réseau</h3>
      <p class="muted" style="margin-top:0">Fichier SQLite partagé sur le réseau (ex. <code>\\\\serveur\\partage\\SPRE\\dosi_ambiance.sqlite</code>). Le poste travaille toujours sur sa base locale et la synchronise avec ce fichier dès que le réseau est accessible ; hors réseau, il bascule automatiquement en mode local et envoie ses modifications à la reconnexion.</p>
      <div class="form"><div class="fld wide"><label for="c-net">Fichier de la base réseau</label><div class="inrow"><input id="c-net" type="text" value="${esc(cfg.netDbPath || '')}" placeholder="\\\\serveur\\partage\\SPRE\\dosi_ambiance.sqlite"><button class="btn" id="c-browse">Choisir le dossier…</button></div></div>
      <div class="fld"><label for="c-int">Synchronisation périodique (s)</label><input id="c-int" type="text" inputmode="numeric" data-kb="num" value="${esc(cfg.syncIntervalSec)}"></div></div>
      <div class="bar" style="margin-top:14px"><button class="btn" id="c-test">Tester l'emplacement</button><span id="c-tres"></span><span class="sp"></span><button class="btn pri" id="c-save">Enregistrer</button></div>
    </div>
    <div class="card"><h3>État</h3><div class="kv" id="c-st"></div>
      <div class="bar" style="margin-top:14px"><button class="btn pri" id="c-sync">Synchroniser maintenant</button><button class="btn" id="c-chk">Vérifier le réseau</button><span class="sp"></span>
      <button class="btn" id="c-exp">Copie de la base locale…</button><button class="btn" id="c-imp">Fusionner une base…</button></div></div>`;
  const paint = () => {
    const d = App.status.db || {};
    $('#c-st', pane).innerHTML = [
      ['Mode', d.mode === 'reseau' ? '<span class="badge b-ok">Réseau</span>' : '<span class="badge b-warn">Local</span>'],
      ['Base réseau', d.netPath ? esc(d.netPath) : '<span class="muted">non configurée</span>'],
      ['Accessible', d.netPath ? UI.yn(!!d.reachable) : '—'],
      ['Dernière synchronisation', UI.dateTime(d.lastSync)],
      ['Modifications locales en attente', d.pending ? '<span class="badge b-warn">Oui</span>' : '<span class="badge b-ok">Non</span>'],
      ['Synchronisation en cours', d.syncing ? 'Oui' : 'Non'],
      ['Message', esc(d.error || '—')],
      ['Horloge', d.horloge ? `<span class="badge b-bad">${esc(d.horloge)}</span>` : '<span class="badge b-ok">cohérente avec le serveur</span>'],
      ['Conflits depuis le démarrage', d.conflits ? `<span class="badge b-warn">${d.conflits}</span> (voir l'onglet Historique)` : '0']
    ].map(([k, x]) => `<span>${k}</span><span>${x}</span>`).join('');
  };
  App._cfgPaint = paint; paint();
  $('#c-browse', pane).onclick = async () => { const d = await api.openDir({ title: 'Dossier réseau de la base' }); if (d) $('#c-net', pane).value = d.replace(/[\\/]+$/, '') + (d.includes('/') && !d.includes('\\') ? '/' : '\\') + 'dosi_ambiance.sqlite'; };
  $('#c-test', pane).onclick = async () => {
    const r = await api.netTest($('#c-net', pane).value.trim());
    $('#c-tres', pane).innerHTML = !r.ok ? '<span class="badge b-bad">Dossier inaccessible</span>' : !r.writable ? '<span class="badge b-warn">Accessible en lecture seule</span>'
      : `<span class="badge b-ok">OK (${r.ms} ms) · ${r.exists ? 'base existante' : 'la base sera créée'}</span>`;
  };
  $('#c-save', pane).onclick = async () => {
    const netDbPath = $('#c-net', pane).value.trim();
    if (netDbPath && !/\.(sqlite|db)$/i.test(netDbPath)) return UI.toast('Indique le chemin complet du fichier (…\\dosi_ambiance.sqlite).', 'bad');
    App.config = await api.setConfig({ netDbPath, syncIntervalSec: Math.max(15, Dosi.num($('#c-int', pane).value) || 60) });
    UI.toast('Configuration enregistrée.', 'ok');
  };
  $('#c-sync', pane).onclick = async () => { const r = await api.syncNow(); UI.toast(r.ok ? `Synchronisé : ${r.recues} reçue(s), ${r.envoyees} envoyée(s).` : r.msg, r.ok ? 'ok' : 'bad'); };
  $('#c-chk', pane).onclick = () => api.netCheck();
  $('#c-exp', pane).onclick = async () => { const f = await api.exportDb(); if (f) UI.toast('Copie enregistrée.', 'ok'); };
  $('#c-imp', pane).onclick = async () => { const r = await api.importDb(); if (r) { UI.toast(`Fusion : ${r.toA} ligne(s) reçue(s).`, 'ok'); await Ref.load(); App.render(); } };
}

function cfgUi(pane, cfg) {
  pane.innerHTML = `<div class="card"><h3>Interface tactile</h3><div class="form">
      <div class="fld"><span class="lbl">&nbsp;</span><label class="chk"><input type="checkbox" id="u-kb" ${cfg.vkbd === true ? 'checked' : ''}> Clavier virtuel automatique (tablette tactile : chiffres, calendrier, lettres)</label></div>
      <div class="fld"><span class="lbl">&nbsp;</span><label class="chk"><input type="checkbox" id="u-fs" ${cfg.fullscreen ? 'checked' : ''}> Plein écran</label></div>
      <div class="fld"><label>Taille de l'affichage</label><div class="seg" id="u-zoom"><button data-z="auto" class="${cfg.zoom === 'auto' || cfg.zoom === undefined ? 'on' : ''}">Automatique</button>${[0.8, 0.9, 1, 1.1, 1.25, 1.4].map(z => `<button data-z="${z}" class="${+cfg.zoom === z ? 'on' : ''}">${Math.round(z * 100)} %</button>`).join('')}</div><span class="small muted">Automatique : l'affichage s'adapte à la taille de l'écran et de la fenêtre (et de la fenêtre).</span></div>
    </div><div class="bar" style="margin-top:14px"><button class="btn" id="u-logo">Logo des PDF (PNG)…</button><span class="sp"></span><button class="btn pri" id="u-save">Enregistrer</button></div></div>
    <div class="card"><h3>Essai du clavier</h3><div class="form"><div class="fld"><label>Texte</label><input type="text"></div><div class="fld"><label>Nombre</label><input type="text" inputmode="decimal" data-kb="num"></div><div class="fld"><label>Date</label><input type="date"></div></div></div>`;
  $$('#u-zoom button', pane).forEach(b => b.onclick = () => $$('#u-zoom button', pane).forEach(x => x.classList.toggle('on', x === b)));
  $('#u-logo', pane).onclick = async () => { if (await api.setLogo()) UI.toast('Logo enregistré.', 'ok'); };
  $('#u-save', pane).onclick = async () => {
    const z = $('#u-zoom .on', pane);
    App.config = await api.setConfig({ vkbd: $('#u-kb', pane).checked, fullscreen: $('#u-fs', pane).checked, zoom: !z || z.dataset.z === 'auto' ? 'auto' : +z.dataset.z });
    window.VKBD_ENABLED = App.config.vkbd === true; if (!window.VKBD_ENABLED && window.VKBD) VKBD.hide();
    UI.toast('Préférences enregistrées.', 'ok');
  };
}

async function cfgPoste(pane, cfg) {
  const s = await api.status();
  pane.innerHTML = `<div class="card"><h3>Poste</h3><div class="form"><div class="fld"><label for="p-name">Nom du poste</label><input id="p-name" type="text" value="${esc(cfg.deviceName || '')}"></div>
      <div class="fld"><label>Identifiant</label><input type="text" readonly data-kb="none" value="${esc(cfg.deviceId)}"></div></div>
      <div class="kv" style="margin-top:12px"><span>Version</span><span>${esc(s.version)}</span><span>Dossier des données</span><span>${esc(s.dataDir)}</span></div>
      <div class="bar" style="margin-top:14px"><button class="btn" id="p-dir">Ouvrir le dossier des données</button><button class="btn" id="p-lnk">Créer un raccourci sur le Bureau</button><span class="sp"></span><button class="btn danger" id="p-quit">Quitter l'application</button><button class="btn pri" id="p-save">Enregistrer</button></div></div>
    <div class="card"><h3>Journal</h3><div id="p-log" style="font:13px/1.5 Consolas,monospace;max-height:45vh;overflow:auto;background:var(--field);border-radius:10px;padding:10px">${s.log.slice().reverse().map(esc).join('<br>') || '—'}</div></div>`;
  $('#p-dir', pane).onclick = () => api.openDataDir();
  $('#p-lnk', pane).onclick = async () => { const r = await api.createShortcut(); UI.toast(r.ok ? 'Raccourci « DOSI Ambiance » créé sur le Bureau.' : (r.msg || 'Création du raccourci impossible.'), r.ok ? 'ok' : 'bad'); };
  $('#p-quit', pane).onclick = async () => { if (await UI.confirm("Quitter l'application ? Les modifications en attente sont envoyées si le réseau est accessible.", { ok: 'Quitter' })) api.quit(); };
  $('#p-save', pane).onclick = async () => { App.config = await api.setConfig({ deviceName: $('#p-name', pane).value.trim() }); UI.toast('Enregistré.', 'ok'); };
  App._cfgPaint = null;
}

/* ---------- Mise à jour de l'application ---------- */
const mo = n => n ? (n / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' Mo' : '—';
async function cfgMaj(pane, cfg) {
  const e = await api.majEtat();
  pane.innerHTML = `
    <div class="card"><h3>Version installée</h3><div class="kv">
      <span>DOSI Ambiance</span><span>${esc(e.actuelle)}</span><span>Moteur Electron</span><span>${esc(e.electron)}</span>
      <span>Dossier du programme</span><span>${esc(e.dossierProgramme)}</span>
      <span>Installation automatique</span><span>${e.installable ? (e.ecriture ? '<span class="badge b-ok">possible</span>' : '<span class="badge b-bad">dossier du programme en lecture seule</span>') : '<span class="badge b-mut">uniquement dans l\'application Windows</span>'}</span>
      <span>Version précédente conservée</span><span>${e.precedente ? esc(e.precedente) : '—'}</span></div></div>
    <div class="card"><h3>Où chercher les mises à jour</h3><div class="form">
      <div class="fld"><label>Source</label><div class="seg" id="mj-src"><button data-v="github" class="${cfg.majSource !== 'dossier' ? 'on' : ''}">GitHub (Internet)</button><button data-v="dossier" class="${cfg.majSource === 'dossier' ? 'on' : ''}">Dossier réseau</button></div></div>
      <div class="fld wide" id="mj-dir-f"><label for="mj-dir">Dossier contenant les fichiers DOSI_Ambiance-x.y.z-mise-a-jour.zip (et .sha256)</label><div class="inrow"><input id="mj-dir" type="text" value="${esc(cfg.majDossier || '')}" placeholder="\\\\serveur\\partage\\SPRE\\mises_a_jour"><button class="btn" id="mj-dir-b">Parcourir…</button></div></div>
      <div class="fld"><span class="lbl">&nbsp;</span><label class="chk"><input type="checkbox" id="mj-auto" ${cfg.majAuto !== false ? 'checked' : ''}> Rechercher automatiquement au démarrage</label></div></div>
      <div class="bar" style="margin-top:12px"><span class="muted small">GitHub : releases « DOSI Ambiance » du dépôt DevAppDec91/dosi-ambiance. Dossier réseau : utile si les postes n'ont pas accès à Internet.</span><span class="sp"></span><button class="btn" id="mj-save">Enregistrer</button></div></div>
    <div class="card"><h3>Rechercher et installer</h3>
      <div class="bar"><button class="btn pri" id="mj-chk">Rechercher une mise à jour</button><button class="btn" id="mj-file">Installer depuis un fichier zip…</button><span class="sp"></span>${e.precedente ? `<button class="btn danger" id="mj-back">Revenir à la version ${esc(e.precedente)}</button>` : ''}</div>
      <div id="mj-res"></div></div>`;
  const src = () => $('#mj-src .on', pane).dataset.v;
  const showDir = () => { $('#mj-dir-f', pane).style.display = src() === 'dossier' ? '' : 'none'; };
  $$('#mj-src button', pane).forEach(b => b.onclick = () => { $$('#mj-src button', pane).forEach(x => x.classList.toggle('on', x === b)); showDir(); });
  showDir();
  $('#mj-dir-b', pane).onclick = async () => { const d = await api.openDir({ title: 'Dossier des mises à jour' }); if (d) $('#mj-dir', pane).value = d; };
  const save = async () => { App.config = await api.setConfig({ majSource: src(), majDossier: $('#mj-dir', pane).value.trim(), majAuto: $('#mj-auto', pane).checked }); };
  $('#mj-save', pane).onclick = async () => { await save(); UI.toast('Réglages de mise à jour enregistrés.', 'ok'); };
  const res = $('#mj-res', pane);
  const pret = (r) => {
    res.innerHTML = `<ul class="alerts"><li class="ok">Version ${esc(r.version)} téléchargée et contrôlée${r.sha ? ' (empreinte SHA-256 vérifiée)' : ''}${r.plusRecente ? '' : ' — attention : elle n\'est pas plus récente que la version installée'}.</li></ul>
      <div class="bar"><span class="muted">L'application va se fermer, remplacer son code (app.asar ; le programme .exe et vos données ne changent pas) puis redémarrer. Les modifications en attente sont d'abord envoyées sur la base réseau.</span><span class="sp"></span><button class="btn pri" id="mj-go">Installer et redémarrer</button></div>`;
    $('#mj-go', res).onclick = async () => {
      if (!await UI.confirm(`Installer la version ${esc(r.version)} et redémarrer DOSI Ambiance ?`, { ok: 'Installer et redémarrer' })) return;
      const x = await api.majInstaller(); if (!x.ok) UI.info('Installation impossible', `<p>${esc(x.msg)}</p>`); else res.innerHTML = '<ul class="alerts"><li>Installation en cours : l\'application redémarre…</li></ul>';
    };
  };
  const telecharger = async (info) => {
    res.innerHTML = `<div class="subcard"><b>Téléchargement de la version ${esc(info.version)}…</b><div style="height:14px;background:var(--line);border-radius:8px;margin-top:10px;overflow:hidden"><div id="mj-bar" style="height:100%;width:0;background:var(--accent)"></div></div><div class="small muted" id="mj-txt"></div></div>`;
    try { pret(await api.majTelecharger(info)); } catch (err) { res.innerHTML = `<ul class="alerts"><li class="bad">Échec : ${esc(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))}</li></ul>`; }
  };
  App._majProgress = p => { const b = $('#mj-bar', pane); if (!b) return; const pc = p.t ? Math.round(100 * p.d / p.t) : 0; b.style.width = pc + '%'; $('#mj-txt', pane).textContent = `${mo(p.d)} / ${mo(p.t)}`; };
  $('#mj-chk', pane).onclick = async () => {
    await save();
    res.innerHTML = '<div class="muted">Recherche…</div>';
    const r = await api.majCheck();
    if (r.erreur) { res.innerHTML = `<ul class="alerts"><li class="bad">Recherche impossible (${r.source === 'dossier' ? 'dossier réseau' : 'GitHub'}) : ${esc(r.erreur)}</li></ul>`; return; }
    if (!r.dispo) { res.innerHTML = '<ul class="alerts"><li>Aucun fichier de mise à jour trouvé.</li></ul>'; return; }
    if (!r.nouvelle) { res.innerHTML = `<ul class="alerts"><li class="ok">DOSI Ambiance est à jour (version ${esc(r.actuelle)} ; dernière publiée : ${esc(r.dispo.version)}).</li></ul>`; return; }
    res.innerHTML = `<div class="subcard"><b style="font-size:17px">Version ${esc(r.dispo.version)} disponible</b> <span class="muted">(installée : ${esc(r.actuelle)}) · ${esc(r.dispo.nom)} · ${mo(r.dispo.taille)}${r.dispo.date ? ' · ' + UI.dateTime(r.dispo.date) : ''}</span>
      ${r.dispo.notes ? `<div class="small" style="white-space:pre-wrap;max-height:180px;overflow:auto;margin-top:8px">${esc(r.dispo.notes.replace(/[*#`]/g, '').trim())}</div>` : ''}
      <div class="bar" style="margin:10px 0 0"><span class="sp"></span><button class="btn pri" id="mj-dl">Télécharger et vérifier</button></div></div>`;
    $('#mj-dl', res).onclick = () => telecharger(r.dispo);
  };
  $('#mj-file', pane).onclick = async () => { try { const r = await api.majFichier(); if (r) pret(r); } catch (err) { res.innerHTML = `<ul class="alerts"><li class="bad">${esc(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))}</li></ul>`; } };
  const back = $('#mj-back', pane);
  if (back) back.onclick = async () => { if (!await UI.confirm(`Revenir à la version ${esc(e.precedente)} et redémarrer ?`, { ok: 'Revenir et redémarrer', danger: true })) return; const x = await api.majRetour(); if (!x.ok) UI.info('Retour impossible', `<p>${esc(x.msg)}</p>`); };
  App._cfgPaint = null;
}

/* ---------- Historique des modifications (traçabilité) ---------- */
async function cfgHisto(pane) {
  pane.innerHTML = `<div class="bar"><select id="h-t" data-kb="none" style="max-width:260px"><option value="">Toutes les données</option>${Object.entries(UI.LIB_TABLES).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
    <select id="h-a" data-kb="none" style="max-width:220px"><option value="">Toutes les actions</option><option value="création">Créations</option><option value="modification">Modifications</option><option value="suppression">Suppressions</option><option value="conflit">Conflits de synchronisation</option></select>
    <input type="text" id="h-q" placeholder="Rechercher (opérateur, motif, valeur…)" style="max-width:320px"><span class="sp"></span><button class="btn" id="h-xl">Export Excel</button></div><div id="h-l"></div>`;
  let L = [];
  const load = async () => { L = await api.historique({ table: $('#h-t', pane).value || undefined, action: $('#h-a', pane).value || undefined, limite: 1500 }); paint(); };
  const paint = () => { const q = UI.norm($('#h-q', pane).value); $('#h-l', pane).innerHTML = UI.histoTable(L.filter(h => !q || UI.norm([h.auteur, h.motif, h.poste, JSON.stringify(h.avant), JSON.stringify(h.apres)].join(' ')).includes(q)).slice(0, 500)); };
  $('#h-t', pane).onchange = load; $('#h-a', pane).onchange = load; $('#h-q', pane).oninput = paint;
  $('#h-xl', pane).onclick = () => api.writeExcel('Historique_DOSI_Ambiance_' + UI.today() + '.xlsx', [{ name: 'Historique', cols: [20, 14, 18, 22, 12, 40, 60, 60],
    rows: [['Date', 'Action', 'Données', 'Opérateur', 'Poste', 'Motif', 'Avant', 'Après'], ...L.map(h => [UI.dateTime(h.updated_at), h.action, UI.LIB_TABLES[h.table_nom] || h.table_nom, h.auteur || '', h.poste || '', h.motif || '', JSON.stringify(h.avant || {}), JSON.stringify(h.apres || {})])] }]);
  App._cfgPaint = null;
  load();
}


/* ---------- import Excel des points (Installation, Secteur, Pièce, Zonage radioprotection, Période, Libellé,
   Dosimètre Gamma, Dosimètre Neutron, Code Barre Paire, Code Barre Impaire, Durée de présence du TS hebdo) ----------
   met à jour : nom (libellé sans son code « M 2-18 »), zonage, codes-barres pair / impair, gamma, neutron ; aperçu avant enregistrement */
const CHAMPS_IMPORT = { nom: 'Nom', zonage: 'Zonage', cb_paire: 'Code-barre pair', cb_impaire: 'Code-barre impair', gamma: 'Gamma', neutron: 'Neutron' };
async function importerPointsExcel(inst) {
  if (!App.estAdmin()) return UI.toast('Ouvrez d\'abord le mode administrateur (🔑).', 'bad');
  const x = await lireExcel({ title: 'Points de mesure (Excel)' }); if (!x) return;
  const r = Dosi.lirePointsExcel(x.sheets);
  if (r.erreur) return UI.info('Fichier non reconnu', `<p>${esc(r.erreur)}</p>`);
  await Ref.load();
  const plan = Dosi.rapprocherPoints(r.lignes, Ref.points, Ref.inst, inst && inst.id);
  const val = (k, v) => v === null || v === undefined || v === '' ? '—' : typeof v === 'boolean' || k === 'gamma' || k === 'neutron' ? (v === true || v === 1 ? 'oui' : 'non') : esc(String(v));
  const avecPer = plan.introuvables.filter(l => l.periodicite);
  const m = UI.modal({ title: 'Import des points · ' + x.name, wide: true, body: `
    <div class="kv" style="margin-bottom:10px"><span>Lignes lues</span><span>${r.lignes.length} (feuille « ${esc(r.feuille)} »)</span>
      <span>Résultat</span><span><b>${plan.maj.length}</b> point(s) à mettre à jour · ${plan.identiques.length} déjà à jour · ${plan.introuvables.length} absent(s) de l'application${plan.autresInstallations.length ? ` · ${plan.autresInstallations.length} d'une installation inconnue` : ''}${plan.ambigus.length ? ` · ${plan.ambigus.length} ambigu(s)` : ''}</span>
      <span>Champs mis à jour</span><span>nom (libellé sans son code), zonage, codes-barres pair / impair, gamma, neutron ; une cellule vide ne change rien. Secteur, pièce et durée de présence ne sont pas importés.</span></div>
    ${r.erreurs.length ? `<ul class="alerts">${r.erreurs.slice(0, 15).map(e => `<li class="bad">Ligne ${e.ligne} : ${esc(e.texte)}</li>`).join('')}${r.erreurs.length > 15 ? `<li class="bad">… et ${r.erreurs.length - 15} autre(s)</li>` : ''}</ul>` : ''}
    ${plan.maj.length ? UI.table([{ l: 'Point', f: o => `<b>${esc(o.point.libelle)}</b><div class="small muted">${o.point.periodicite === 'T' ? 'trimestriel' : 'mensuel'}${Ref.inst.length > 1 ? ' · ' + esc(o.installation) : ''}</div>` },
      { l: 'Modifications', f: o => Object.keys(o.patch).map(k => `<div><span class="muted">${CHAMPS_IMPORT[k]} :</span> ${val(k, o.point[k])} → <b>${val(k, o.patch[k])}</b></div>`).join('') }], plan.maj) : '<div class="empty">Aucun point à mettre à jour.</div>'}
    ${plan.introuvables.length ? `<h3 style="margin:16px 0 6px">Points absents de l'application</h3>
      <p class="muted small" style="margin-top:0">${plan.introuvables.map(l => esc(l.libelle)).join(' · ')}</p>
      ${avecPer.length ? `<label class="chk"><input type="checkbox" id="ip-creer"> Créer ces ${avecPer.length} point(s) (libellé MonDosimètre = code du libellé, ex. « GT 4-24 » ; à vérifier ensuite)</label>` : ''}` : ''}
    ${plan.autresInstallations.length ? `<p class="muted small">Installation inconnue (créer l'installation d'abord) : ${[...new Set(plan.autresInstallations.map(l => l.installation))].map(esc).join(', ')}.</p>` : ''}`,
    buttons: [{ label: 'Annuler' }, { label: 'Importer', cls: 'pri', onClick: async mm => {
      const creer = !!($('#ip-creer', mm.body) || {}).checked;
      const ops = plan.maj.map(o => Object.assign({ id: o.point.id }, o.patch));
      const nouv = creer ? avecPer.map((l, k) => {
        const ordre = Math.max(0, ...Ref.pointsDe(l.installation_id, l.periodicite).map(p => +p.ordre || 0)) + 1 + k;
        return { installation_id: l.installation_id, periodicite: l.periodicite, libelle: l.code || l.libelle, nom: l.nom, zonage: l.zonage, cb_paire: l.cb_paire, cb_impaire: l.cb_impaire,
          gamma: l.gamma !== false, neutron: l.neutron !== false, actif: true, ordre };
      }) : [];
      if (!ops.length && !nouv.length) return;
      try {
        if (ops.length) await api.saveMany('points', ops, { motif: 'import Excel des points ' + x.name });
        if (nouv.length) await api.saveMany('points', nouv, { motif: 'import Excel des points ' + x.name });
      } catch (e) { UI.toast(UI.errMsg(e), 'bad', 6000); return false; }
      await Ref.load();
      UI.toast(`Points : ${ops.length} mis à jour${nouv.length ? `, ${nouv.length} créé(s)` : ''}.`, 'ok', 6000);
      App.render();
    } }] });
  m.el.dataset.roOk = 1;
}
