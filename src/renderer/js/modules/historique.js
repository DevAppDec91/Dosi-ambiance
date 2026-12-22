/* Traitements réalisés : liste par installation et périodicité, détail, nouveau dépôt du XML, PDF, export Excel */
'use strict';
App.route('historique', {
  title: p => p.id ? 'Traitement' : 'Traitements réalisés',
  sub: 'Résultats transmis à SARA, fichiers produits',
  async render(v, p) {
    if (p.id) return detailTraitement(v, await api.get('traitements', p.id));
    const inst = Ref.courante();
    const L = (await api.list('traitements')).filter(t => !inst || t.installation_id === inst.id).sort((a, b) => String(b.periode).localeCompare(String(a.periode)) || String(a.periodicite).localeCompare(String(b.periodicite)));
    const f = p.per || '';
    // ouverture sur l'année en cours ; « Toutes » pour l'historique complet
    const y = new Date().getFullYear(), an = p.an === 'tous' ? 'tous' : +(p.an || y);
    const anDe = t => (Dosi.decoder(t.periode) || {}).annee;
    const ans = [...new Set([y, ...L.map(anDe).filter(Boolean)])].sort((a, b) => b - a);
    v.innerHTML = `<div class="wrap"><div class="bar">${App.selInstallation(inst && inst.id)}
        <div class="seg" id="h-per"><button data-v="" class="${!f ? 'on' : ''}">Tous</button><button data-v="M" class="${f === 'M' ? 'on' : ''}">Mensuels</button><button data-v="T" class="${f === 'T' ? 'on' : ''}">Trimestriels</button></div>
        <select id="h-an" data-kb="none" style="max-width:240px">${ans.map(a => `<option value="${a}" ${a === an ? 'selected' : ''}>${a}</option>`).join('')}<option value="tous" ${an === 'tous' ? 'selected' : ''}>Toutes les années (${L.length})</option></select>
        <span class="sp"></span><button class="btn" id="h-dir" data-ro-ok="1">Ouvrir le dossier des copies</button><button class="btn" id="h-xl" data-ro-ok="1">Exporter (Excel)</button></div><div id="h-l"></div></div>`;
    const vis = L.filter(t => (!f || t.periodicite === f) && (an === 'tous' || anDe(t) === an));
    $('#h-l', v).innerHTML = UI.table([
      { l: 'Période', f: t => `<b>${esc(Dosi.libelle(t.periode))}</b>` }, { l: 'Type', f: t => esc(Dosi.PERIODICITES[t.periodicite]) },
      { l: 'Pose → retrait', f: t => `${UI.date(t.pose)} → ${UI.date(t.retrait)}` },
      { l: 'Mesures', n: 1, f: t => (t.lignes || []).filter(l => l.statut === 'ok' && !l.exclu).length },
      { l: 'Gamma > LD', n: 1, f: t => { const k = (t.lignes || []).filter(l => l.statut === 'ok' && !l.exclu && l.infG === 'FAUX').length; return k ? `<span class="badge b-warn">${k}</span>` : '0'; } },
      { l: 'Neutrons > LD', n: 1, f: t => { const k = (t.lignes || []).filter(l => l.statut === 'ok' && !l.exclu && l.infN === 'FAUX').length; return k ? `<span class="badge b-warn">${k}</span>` : '0'; } },
      { l: 'Non transmis', n: 1, f: t => { const k = (t.lignes || []).filter(l => l.statut !== 'ok' || l.exclu).length; return k ? `<span class="badge b-bad">${k}</span>` : '0'; } },
      { l: 'Fichier SARA', f: t => t.xml_nom ? esc(t.xml_nom) : '<span class="badge b-bad">non déposé</span>' },
      { l: 'Le', f: t => `${UI.dateTime(t.updated_at)}<div class="small muted">${esc(t.operateur || '')}</div>` }
    ], vis, { click: true, empty: an === 'tous' ? 'Aucun traitement : utilisez les tuiles « Traitement mensuel » ou « Traitement trimestriel » de l\'accueil.' : 'Aucun traitement en ' + an + ' (choisir « Toutes les années » pour les autres).' });
    $$('#h-l tr.click', v).forEach(tr => tr.onclick = () => App.go('historique', { id: vis[+tr.dataset.i].id }));
    $$('#h-per button', v).forEach(b => b.onclick = () => { App.setParams({ per: b.dataset.v }); App.render(); });
    $('#h-an', v).onchange = e => { App.setParams({ an: e.target.value }); App.render(); };
    App.lierInstallation(v);
    $('#h-dir', v).onclick = () => api.openExports();
    $('#h-xl', v).onclick = () => {
      const rows = [['Installation', 'Type', 'Période', 'Point', 'Id mesure', 'Code barre', 'Pose', 'Retrait', 'Hp(10) mSv', 'Gamma brut µSv', 'Inférieur LD gamma', 'Nth + Nrp mSv', 'Neutrons brut µSv', 'Inférieur LD neutrons', 'Statut', 'Fichier SARA']];
      for (const t of vis) for (const l of t.lignes || []) rows.push([(Ref.instOf(t.installation_id) || {}).nom || '', Dosi.PERIODICITES[t.periodicite], t.periode, l.libelle, l.id || '', l.codeBarre, UI.date(l.pose), UI.date(l.retrait), l.hp10 ?? '', l.gamma ?? '', l.infG || '', l.nth === null || l.nth === undefined || l.nrp === null ? '' : Dosi.arrondi(l.nth + l.nrp, 6), l.neutron ?? '', l.infN || '', l.exclu ? 'écarté' : l.statut === 'ok' ? 'transmis' : (l.message || l.statut), t.xml_nom || '']);
      api.writeExcel('Dosi-Ambiance-traitements-' + UI.today() + '.xlsx', [{ name: 'Traitements', rows, cols: rows[0].map(h => Math.max(11, String(h).length + 2)) }]);
    };
  }
});

async function detailTraitement(v, t) {
  if (!t) { v.innerHTML = '<div class="wrap"><div class="empty">Traitement introuvable.</div></div>'; return; }
  const inst = Ref.instOf(t.installation_id) || { nom: '?' }, P = t.parametres || {};
  const [pdfOk, xmlOk] = await Promise.all([api.existe(t.pdf_chemin), api.existe(t.xml_chemin)]);
  v.innerHTML = `<div class="wrap">
    <div class="card"><h3>${esc(inst.nom)} · ${esc(Dosi.PERIODICITES[t.periodicite])} · ${esc(Dosi.libelle(t.periode))}</h3><div class="kv">
      <span>Pose → retrait</span><span>${UI.date(t.pose)} → ${UI.date(t.retrait)} (${P.jours ?? '—'} jours)</span>
      <span>Paramètres de calcul</span><span>LD gamma ${UI.fmt(P.ldG)} µSv, incertitude ${UI.fmt(P.incG)} · LD neutrons ${UI.fmt(P.ldN)} µSv, incertitude ${UI.fmt(P.incN)} · BDF ${UI.fmt(P.bdf)} µSv/30 j → ${UI.fmt(P.bdfPro)} µSv</span>
      <span>Extraction MonDosimètre</span><span>${esc(t.fichier || '—')} (période ${esc(P.code || '')})</span>
      <span>Fichier SARA</span><span>${t.xml_nom ? esc(t.xml_chemin || t.xml_nom) : '<span class="badge b-bad">non déposé</span>'}</span>
      <span>PDF</span><span>${t.pdf_chemin ? esc(t.pdf_chemin) : '—'}</span>
      <span>Généré par</span><span>${esc(t.operateur || '—')} · ${UI.dateTime(t.updated_at)}</span></div>
      <div class="bar" style="margin:14px 0 0">
        <button class="btn" id="d-pdf" data-ro-ok="1" ${pdfOk ? '' : 'disabled'}>Ouvrir le PDF</button><button class="btn" id="d-xmlv" data-ro-ok="1" ${xmlOk ? '' : 'disabled'}>Afficher le XML</button>
        <button class="btn" id="d-xls" data-ro-ok="1">Exporter (Excel)</button><button class="btn" id="d-hist" data-ro-ok="1">Historique</button>
        <span class="sp"></span>
        <button class="btn" id="d-repdf" data-ro-ok="1">Refaire le PDF</button><button class="btn" id="d-rexml" data-ro-ok="1">Déposer à nouveau le XML…</button>
        <button class="btn pri" id="d-tr" data-ro-ok="1">Ouvrir dans le traitement</button></div></div>
    ${(t.alertes || []).length ? `<ul class="alerts">${t.alertes.map(a => `<li class="${a.niveau === 'bad' ? 'bad' : a.niveau === 'info' ? 'ok' : ''}">${esc(a.texte)}</li>`).join('')}</ul>` : ''}
    <div class="pr card" style="overflow:auto">${htmlTableau(t, inst, '')}</div></div>`;
  $('#d-pdf', v).onclick = () => ouvrir(t.pdf_chemin);
  $('#d-xmlv', v).onclick = () => ouvrir(t.xml_chemin, true);
  $('#d-xls', v).onclick = () => exporterExcel(inst, t.periodicite, t.periode, t.lignes || []);
  $('#d-hist', v).onclick = () => UI.historique('traitements', t.id, Dosi.libelle(t.periode));
  $('#d-tr', v).onclick = () => App.go('traitement', { per: t.periodicite, periode: t.periode });
  $('#d-repdf', v).onclick = async () => {
    const nom = t.xml_nom ? t.xml_nom.replace(/^Dosi-Ambiance-/, 'Tableau-').replace(/\.xml$/, '.pdf') : Dosi.nomFichier(inst.nom, t.periodicite, t.annee, t.mois, 'pdf').replace(/^Dosi-Ambiance-/, 'Tableau-');
    const r = await imprimerPdf(t, inst, nom); if (!r) return;
    await api.save('traitements', { id: t.id, pdf_chemin: r.chemin }); UI.toast('PDF enregistré : ' + r.chemin, 'ok', 5000); App.render();
  };
  /* le fichier est reconstruit à partir des résultats enregistrés (aucun nouveau calcul) */
  $('#d-rexml', v).onclick = async () => {
    const sara = await api.getParam('sara', {}) || {};
    const exp = (t.lignes || []).filter(l => l.statut === 'ok' && !l.exclu).sort((a, b) => a.id - b.id);
    if (!exp.length) return UI.toast('Aucune mesure transmise dans ce traitement.', 'bad');
    const nom = Dosi.nomFichier(inst.nom, t.periodicite, t.annee, t.mois);
    const xml = Dosi.genererXml({ lignes: exp, annee: t.annee, mois: t.mois, nomApp: sara.nomApp, email: sara.email, decimale: P.decimale || sara.decimale });
    const r = await api.saraEcrire(nom, xml, { choisir: true });
    if (!r.ok) return UI.toast(r.msg, 'bad');
    await api.save('traitements', { id: t.id, xml_nom: nom, xml_chemin: r.chemin, statut: 'transmis' }, { motif: 'nouveau dépôt du fichier SARA' });
    UI.toast('Fichier XML enregistré : ' + r.chemin, 'ok', 5000); App.render();
  };
}
