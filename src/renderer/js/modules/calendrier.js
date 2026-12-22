/* Calendrier de pose / retrait (colonnes H, I, J de l'ancienne feuille Feuil1) */
'use strict';
App.route('calendrier', {
  title: 'Calendrier de pose / retrait',
  sub: 'Dates de pose et de retrait des dosimètres, période par période',
  async render(v, p) {
    const inst = Ref.courante();
    if (!inst) { v.innerHTML = '<div class="wrap"><div class="empty">Aucune installation.</div></div>'; return; }
    const per = p.per === 'T' ? 'T' : 'M';
    const [periodes, traitements] = await Promise.all([api.list('periodes', { where: { installation_id: inst.id } }), api.list('traitements', { where: { installation_id: inst.id } })]);
    // ouverture sur l'année en cours ; « Toutes » pour l'historique complet
    const y = new Date().getFullYear(), an = p.an === 'tous' ? 'tous' : +(p.an || y);
    const tousPer = periodes.filter(x => x.periodicite === per);
    const ans = [...new Set([y, ...tousPer.map(x => (Dosi.decoder(x.periode) || {}).annee).filter(Boolean)])].sort((a, b) => b - a);
    const L = tousPer.filter(x => an === 'tous' || (Dosi.decoder(x.periode) || {}).annee === an).sort((a, b) => String(b.periode).localeCompare(String(a.periode)));
    const tr = id => traitements.find(t => t.periodicite === per && t.periode === id && t.xml_nom);
    v.innerHTML = `<div class="wrap"><div class="bar">${App.selInstallation(inst.id)}
        <div class="seg" id="c-per"><button data-v="M" class="${per === 'M' ? 'on' : ''}">Mensuel</button><button data-v="T" class="${per === 'T' ? 'on' : ''}">Trimestriel</button></div>
        <select id="c-an" data-kb="none" style="max-width:240px">${ans.map(a => `<option value="${a}" ${a === an ? 'selected' : ''}>${a}</option>`).join('')}<option value="tous" ${an === 'tous' ? 'selected' : ''}>Toutes les années (${tousPer.length})</option></select>
        <span class="sp"></span><button class="btn" id="c-xl" data-ro-ok="1">Exporter (Excel)</button><button class="btn" id="c-imp">Importer des dates (Excel)…</button><button class="btn pri" id="c-add">＋ Ajouter une période</button></div>
      <p class="muted small" style="margin-top:0">Les dates sont enregistrées dès leur modification. Saisir un retrait crée la période suivante avec la même date de pose (comme dans l'ancien classeur).</p>
      ${!L.length ? `<div class="empty">Aucune période${an === 'tous' ? '' : ' en ' + an}. « ＋ Ajouter une période », « Importer des dates (Excel) » ou saisissez les dates depuis l'écran de traitement.</div>` : `<div class="tbl-wrap"><table class="t"><thead><tr><th>Période</th><th>Date de pose</th><th>Date de retrait</th><th class="n">Durée</th><th>Traitement</th><th></th></tr></thead><tbody>
        ${L.map(x => { const j = Dosi.jours(x.pose, x.retrait), D = Dosi.DUREE[per], t = tr(x.periode);
          return `<tr data-id="${esc(x.id)}"><td><b>${esc(Dosi.libelle(x.periode))}</b></td>
            <td><input type="date" data-f="pose" value="${esc(x.pose || '')}" style="max-width:190px"></td><td><input type="date" data-f="retrait" value="${esc(x.retrait || '')}" style="max-width:190px"></td>
            <td class="n">${j === null ? '—' : j + ' j' + (j <= 0 ? ' <span class="badge b-bad">!</span>' : j < D[0] || j > D[1] ? ' <span class="badge b-warn">?</span>' : '')}</td>
            <td>${t ? `<span class="badge b-ok">Transmis</span> <span class="small muted">${esc(t.xml_nom)}</span>` : x.retrait ? `<button class="btn sm" data-go="${esc(x.periode)}" data-ro-ok="1">Traiter</button>` : '<span class="muted small">dosimètres en place</span>'}</td>
            <td class="n"><button class="btn sm danger" data-del="${esc(x.id)}" title="Supprimer cette période">✕</button></td></tr>`; }).join('')}</tbody></table></div>`}</div>`;
    App.lierInstallation(v);
    $$('#c-per button', v).forEach(b => b.onclick = () => { App.setParams({ per: b.dataset.v }); App.render(); });
    $('#c-an', v).onchange = e => { App.setParams({ an: e.target.value }); App.render(); };
    $('#c-xl', v).onclick = () => exporterCalendrier(inst, periodes);
    $('#c-imp', v).onclick = () => importerCalendrier(inst, periodes, per);
    $$('input[data-f]', v).forEach(i => i.onchange = async () => {
      const tr0 = i.closest('tr'), x = L.find(y => y.id === tr0.dataset.id), patch = { [i.dataset.f]: i.value || null };
      const pose = patch.pose !== undefined ? patch.pose : x.pose, ret = patch.retrait !== undefined ? patch.retrait : x.retrait;
      if (pose && ret && Dosi.jours(pose, ret) <= 0) { UI.toast('La date de retrait doit suivre la date de pose.', 'bad'); i.value = x[i.dataset.f] || ''; return; }
      await api.save('periodes', Object.assign({ id: x.id }, patch));
      if (i.dataset.f === 'retrait' && ret) {
        const sid = Dosi.suivante(x.periode), s = periodes.find(y => y.periodicite === per && y.periode === sid);
        if (!s) await api.save('periodes', { installation_id: inst.id, periodicite: per, periode: sid, pose: ret, retrait: null });
        else if (!s.pose) await api.save('periodes', { id: s.id, pose: ret });
      }
      UI.toast('Enregistré.', 'ok'); App.render();
    });
    $$('[data-go]', v).forEach(b => b.onclick = () => App.go('traitement', { per, periode: b.dataset.go }));
    $$('[data-del]', v).forEach(b => b.onclick = async () => {
      const x = L.find(y => y.id === b.dataset.del);
      if (await UI.confirm(`Supprimer la période ${esc(Dosi.libelle(x.periode))} du calendrier ? Les traitements déjà réalisés sont conservés.`, { ok: 'Supprimer', danger: true })) { await api.remove('periodes', x.id); App.render(); }
    });
    $('#c-add', v).onclick = () => {
      const y = new Date().getFullYear();
      const m = UI.modal({ title: 'Ajouter une période', body: `<div class="form">
          <div class="fld"><label for="ca-a">Année</label><select id="ca-a" data-kb="none">${[y + 1, y, y - 1, y - 2].map(a => `<option ${a === y ? 'selected' : ''}>${a}</option>`).join('')}</select></div>
          <div class="fld"><label for="ca-n">${per === 'T' ? 'Trimestre' : 'Mois'}</label><select id="ca-n" data-kb="none">${per === 'T' ? [1, 2, 3, 4].map(n => `<option value="${n}">T${n}</option>`).join('') : Dosi.MOIS.map((mo, i) => `<option value="${i + 1}">${mo}</option>`).join('')}</select></div>
          <div class="fld"><label for="ca-p">Date de pose</label><input id="ca-p" type="date"></div><div class="fld"><label for="ca-r">Date de retrait</label><input id="ca-r" type="date"></div></div>`,
        buttons: [{ label: 'Annuler' }, { label: 'Ajouter', cls: 'pri', onClick: async mm => {
          const id = Dosi.periode(per, +$('#ca-a', mm.body).value, +$('#ca-n', mm.body).value);
          if (periodes.some(x => x.periodicite === per && x.periode === id)) { UI.toast('Cette période existe déjà.', 'bad'); return false; }
          await api.save('periodes', { installation_id: inst.id, periodicite: per, periode: id, pose: $('#ca-p', mm.body).value || null, retrait: $('#ca-r', mm.body).value || null });
          App.render();
        } }] });
      m.el.dataset.roOk = 1;
    };
  }
});

/* ---------- export / import Excel du calendrier ----------
   L'export sert aussi de modèle : Périodicité | Période | Pose | Retrait (dates JJ/MM/AAAA). */
function exporterCalendrier(inst, periodes) {
  const rows = [['Périodicité', 'Période', 'Pose', 'Retrait']];
  const L = periodes.slice().sort((a, b) => String(a.periodicite).localeCompare(String(b.periodicite)) || String(a.periode).localeCompare(String(b.periode)));
  for (const x of L) { const d = Dosi.decoder(x.periode); if (!d) continue;
    rows.push([Dosi.PERIODICITES[d.per], d.per === 'T' ? `T${d.n} ${d.annee}` : `${String(d.n).padStart(2, '0')}/${d.annee}`, Dosi.dateFr(x.pose), Dosi.dateFr(x.retrait)]); }
  if (rows.length === 1) rows.push(['Mensuel', '01/2026', '05/01/2026', '02/02/2026'], ['Trimestriel', 'T1 2026', '05/01/2026', '01/04/2026']);
  return api.writeExcel(`DOSI_Ambiance-${inst.nom}-calendrier-${UI.today()}.xlsx`, [{ name: 'Calendrier', rows, cols: [14, 12, 13, 13] }]);
}
async function importerCalendrier(inst, periodes, perAffiche) {
  const x = await lireExcel({ title: 'Dates de pose et de retrait (Excel)' }); if (!x) return;
  const r = Dosi.lireCalendrier(x.sheets, perAffiche);
  if (r.erreur) return UI.info('Fichier non reconnu', `<p>${esc(r.erreur)}</p><p class="muted">Modèle : bouton « Exporter (Excel) » du calendrier. Colonnes Périodicité (Mensuel / Trimestriel, facultative), Période (03/2026, mars 2026, T1 2026…), Pose, Retrait.</p>`);
  const existe = c => periodes.find(y => y.periodicite === c.periodicite && y.periode === c.periode);
  const nouv = [], diff = [], ident = [];
  for (const c of r.periodes) { const e = existe(c); if (!e) nouv.push(c); else if ((e.pose || null) === c.pose && (e.retrait || null) === c.retrait) ident.push(c); else diff.push(Object.assign({ avant: e }, c)); }
  const de = l => l.length ? `${Dosi.libelle(l[0].periode)} → ${Dosi.libelle(l[l.length - 1].periode)}` : '';
  const parPer = per => r.periodes.filter(c => c.periodicite === per);
  const m = UI.modal({ title: 'Import du calendrier · ' + x.name, wide: true, body: `
    <div class="kv" style="margin-bottom:10px"><span>Installation</span><span><b>${esc(inst.nom)}</b></span>
      ${['M', 'T'].filter(p => parPer(p).length).map(p => `<span>${Dosi.PERIODICITES[p]}</span><span>${parPer(p).length} période(s) : ${esc(de(parPer(p)))}</span>`).join('')}
      <span>Résultat</span><span>${nouv.length} nouvelle(s) · ${diff.length} avec des dates différentes · ${ident.length} identique(s)${r.erreurs.length ? ` · <b style="color:var(--bad)">${r.erreurs.length} ligne(s) ignorée(s)</b>` : ''}</span></div>
    ${r.erreurs.length ? `<ul class="alerts">${r.erreurs.slice(0, 20).map(e => `<li class="bad">Ligne ${e.ligne} : ${esc(e.texte)}</li>`).join('')}${r.erreurs.length > 20 ? `<li class="bad">… et ${r.erreurs.length - 20} autre(s)</li>` : ''}</ul>` : ''}
    ${diff.length ? `<label class="chk" style="margin:6px 0 10px"><input type="checkbox" id="ci-rempl"> Remplacer les dates déjà saisies dans l'application par celles du fichier (${diff.length} période(s))</label>
      ${UI.table([{ l: 'Période', f: c => `<b>${esc(Dosi.libelle(c.periode))}</b>` }, { l: 'Dans l\'application', f: c => `${UI.date(c.avant.pose) || '—'} → ${UI.date(c.avant.retrait) || '—'}` }, { l: 'Dans le fichier', f: c => `${UI.date(c.pose) || '—'} → ${UI.date(c.retrait) || '—'}` }], diff)}` : ''}
    ${!nouv.length && !diff.length ? '<div class="empty">Rien à importer : toutes les dates du fichier sont déjà dans l\'application.</div>' : ''}`,
    buttons: [{ label: 'Annuler' }, { label: 'Importer', cls: 'pri', onClick: async mm => {
      const rempl = !!($('#ci-rempl', mm.body) || {}).checked;
      const ops = nouv.map(c => ({ installation_id: inst.id, periodicite: c.periodicite, periode: c.periode, pose: c.pose, retrait: c.retrait }))
        .concat(rempl ? diff.map(c => ({ id: c.avant.id, pose: c.pose, retrait: c.retrait })) : []);
      if (!ops.length) return;
      try { await api.saveMany('periodes', ops, { motif: 'import du calendrier ' + x.name }); }
      catch (e) { UI.toast(UI.errMsg(e), 'bad', 6000); return false; }
      UI.toast(`Calendrier : ${nouv.length} période(s) ajoutée(s)${rempl ? `, ${diff.length} modifiée(s)` : diff.length ? `, ${diff.length} conservée(s) sans changement` : ''}.`, 'ok', 6000);
      App.render();
    } }] });
  m.el.dataset.roOk = 1;
}
