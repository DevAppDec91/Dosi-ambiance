/* Traitement d'une période (mensuel ou trimestriel) — reprise des UserForm des anciens classeurs :
   ① choix de la période et dates de pose / retrait (le retrait devient la pose de la période suivante)
   ② lecture de l'extraction MonDosimètre (IRSN)
   ③ calcul (gamma brut avec bruit de fond proratisé, neutrons), contrôle, puis XML SARA + PDF du tableau */
'use strict';
const TR = { extraction: null, fichier: '', exclus: new Set(), auto: null };   // auto : date de l'extraction récupérée sur MonDosimètre   // extraction gardée d'une période à l'autre (un fichier couvre plusieurs périodes)

const STATUTS = { ok: ['b-ok', 'Transmis'], absent: ['b-bad', 'Absent'], doublon: ['b-bad', 'En double'], non_analyse: ['b-warn', 'Non analysé'], sans_cb: ['b-bad', 'Sans code-barre'], dates: ['b-bad', 'Dates'] };
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const fmtN = (x, d = 3) => x === null || x === undefined ? '—' : UI.fmt(x, d);
const annees = (periodes) => { const y = new Date().getFullYear(), s = new Set([y - 2, y - 1, y]); periodes.forEach(p => { const d = Dosi.decoder(p.periode); if (d) s.add(d.annee); }); return [...s].sort((a, b) => b - a); };

/* période proposée à l'ouverture : année en cours — la plus ancienne à traiter de l'année, sinon la période écoulée la plus récente */
function periodeParDefaut(per, periodes, traitements, instId) {
  const todo = aTraiter(periodes, traitements, instId, per, new Date().getFullYear());
  if (todo.length) return todo[0];
  const d = new Date(), y = d.getFullYear(), m = d.getMonth() + 1;
  if (per === 'M') return m === 1 ? Dosi.periode('M', y - 1, 12) : Dosi.periode('M', y, m - 1);
  const q = Math.ceil(m / 3); return q === 1 ? Dosi.periode('T', y - 1, 4) : Dosi.periode('T', y, q - 1);
}

App.route('traitement', {
  title: p => 'Traitement ' + (Dosi.PERIODICITES[p.per] || '').toLowerCase(),
  sub: p => p.per === 'T' ? 'Dosimètres trimestriels : extraction MonDosimètre → XML SARA (Dosi-Ambiance-Trimestriel)' : 'Dosimètres mensuels : extraction MonDosimètre → XML SARA (Dosi-Ambiance-Mensuel)',
  live: false,
  async render(v, p) {
    const per = p.per === 'T' ? 'T' : 'M';
    const inst = Ref.courante();
    if (!inst) { v.innerHTML = `<div class="wrap"><div class="empty">Aucune installation. <a href="#" id="go-ref">Référentiel → importer un ancien classeur</a></div></div>`; $('#go-ref', v).onclick = e => { e.preventDefault(); App.go('referentiel', { tab: 'import' }); }; return; }
    const [periodes, traitements, alertesCfg, zones] = await Promise.all([api.list('periodes', { where: { installation_id: inst.id } }), api.list('traitements', { where: { installation_id: inst.id } }), api.getParam('alertes', {}), api.getParam('zonage', null)]);
    const seuils = ((alertesCfg || {})[per]) || {};   // Configuration → Alertes
    if (!p.periode || !Dosi.decoder(p.periode) || Dosi.decoder(p.periode).per !== per) App.setParams({ periode: periodeParDefaut(per, periodes, traitements, inst.id) });
    const id = p.periode, dp = Dosi.decoder(id);
    const rec = periodes.find(x => x.periodicite === per && x.periode === id);
    const prec = periodes.find(x => x.periodicite === per && Dosi.suivante(x.periode) === id);
    const fait = traitements.find(t => t.periodicite === per && t.periode === id && t.xml_nom);
    // un seul enregistrement par période (y compris un ancien traitement resté « non déposé ») : il est mis à jour, jamais dupliqué
    const existant = fait || traitements.find(t => t.periodicite === per && t.periode === id);
    // points écartés : propres à la période affichée (ne se reportent pas sur une autre période ou installation)
    const cleP = inst.id + '|' + per + '|' + id;
    if (TR.cle !== cleP) { TR.cle = cleP; TR.exclus = new Set(); }
    const pts = Ref.actifs(inst.id, per);
    const nbP = per === 'T' ? 4 : 12;
    const todo = new Set(aTraiter(periodes, traitements, inst.id, per));
    const faits = new Set(traitements.filter(t => t.periodicite === per && t.xml_nom).map(t => t.periode));
    const boutonP = n => { const pid = Dosi.periode(per, dp.annee, n); return `<button data-n="${n}" class="${n === dp.n ? 'on' : ''}" title="${esc(Dosi.libelle(pid))}">${per === 'T' ? 'T' + n : MOIS_COURTS[n - 1]}${faits.has(pid) ? ' ✓' : todo.has(pid) ? ' •' : ''}</button>`; };

    v.innerHTML = `<div class="wrap">
      <div class="bar">${App.selInstallation(inst.id)}
        <select id="t-an" data-kb="none" style="max-width:130px">${annees(periodes).map(a => `<option ${a === dp.annee ? 'selected' : ''}>${a}</option>`).join('')}</select>
        <div class="seg" id="t-n">${Array.from({ length: nbP }, (_, i) => boutonP(i + 1)).join('')}</div>
        <span class="sp"></span><span class="muted small">✓ transmis · • à traiter</span></div>
      ${!pts.length ? `<ul class="alerts"><li class="bad">Aucun point de mesure ${per === 'T' ? 'trimestriel' : 'mensuel'} actif pour ${esc(inst.nom)} : Référentiel → Points de mesure.</li></ul>` : ''}
      ${fait ? `<ul class="alerts"><li class="ok">${esc(Dosi.libelle(id))} déjà transmise le ${UI.dateTime(fait.updated_at)} (${esc(fait.operateur || '')}) : ${esc(fait.xml_nom)}. <a href="#" id="t-voir">Voir ce traitement</a></li></ul>` : ''}
      <div class="card"><h3>① ${esc(Dosi.libelle(id))} · dates de pose et de retrait</h3>
        <div class="form">
          <div class="fld"><label for="t-pose">Date de pose</label><input id="t-pose" type="date" value="${esc((rec && rec.pose) || (prec && prec.retrait) || '')}"></div>
          <div class="fld"><label for="t-ret">Date de retrait (lecture)</label><input id="t-ret" type="date" value="${esc((rec && rec.retrait) || '')}"></div>
          <div class="fld"><span class="lbl">Durée d'exposition</span><div id="t-j" style="font-size:20px;font-weight:650;padding-top:8px">—</div></div>
          <div class="fld"><span class="lbl">Codes MonDosimètre / SARA</span><div style="padding-top:8px">Période de port <b>${Dosi.codeMonDosimetre(per, dp.annee, dp.n)}</b> · mois SARA <b>${Dosi.moisSara(per, dp.n)}</b> · codes-barres <b>${Dosi.moisSara(per, dp.n) % 2 === 0 ? 'pairs' : 'impairs'}</b></div></div>
        </div>
        <div class="bar" style="margin:12px 0 0"><span class="muted small" id="t-dmsg">${rec ? 'Dates du calendrier.' : prec && prec.retrait ? 'Pose reprise du retrait de la période précédente : à enregistrer.' : 'Période absente du calendrier : saisir les dates.'} À l'enregistrement, le retrait devient la date de pose de la période suivante.</span><span class="sp"></span><button class="btn" id="t-dsave">Enregistrer les dates</button></div></div>
      <div class="card"><h3>② Extraction MonDosimètre (IRSN)</h3>
        <div class="bar" style="margin:0"><button class="btn ${TR.extraction ? '' : 'pri'}" id="t-md">⬇ Récupérer sur MonDosimètre</button><button class="btn" id="t-file">📂 Choisir le fichier d'extraction…</button><span id="t-fname">${TR.extraction ? `<b>${esc(TR.fichier)}</b> <span class="muted small">· ${TR.extraction.lignes.length} ligne(s), feuille « ${esc(TR.extraction.feuille)} »</span>` : '<span class="muted">Fichier Excel exporté de MonDosimètre (feuille DOSIMÈTRES). Il peut couvrir plusieurs périodes.</span>'}</span></div></div>
      <div class="card" id="t-res"><h3>③ Résultats et envoi à SARA</h3><div id="t-out"><div class="empty">Choisissez l'extraction MonDosimètre pour calculer les résultats.</div></div></div>
    </div>`;

    const lireDates = () => ({ pose: $('#t-pose', v).value || null, retrait: $('#t-ret', v).value || null });
    const majJours = () => { const { pose, retrait } = lireDates(); const j = Dosi.jours(pose, retrait); const D = Dosi.DUREE[per];
      $('#t-j', v).innerHTML = j === null ? '—' : `${j} jour(s) ${j <= 0 ? '<span class="badge b-bad">incohérent</span>' : j < D[0] || j > D[1] ? '<span class="badge b-warn">inhabituel</span>' : ''}`; };
    majJours();
    const aller = (pid) => { App.setParams({ periode: pid }); App.render(); };
    App.lierInstallation(v);
    $('#t-an', v).onchange = e => aller(Dosi.periode(per, +e.target.value, dp.n));
    $$('#t-n button', v).forEach(b => b.onclick = () => aller(Dosi.periode(per, dp.annee, +b.dataset.n)));
    if ($('#t-voir', v)) $('#t-voir', v).onclick = e => { e.preventDefault(); App.go('historique', { id: fait.id }); };

    /* enregistrement des dates (et pose de la période suivante, comme RetraitM_Change / RetraitT_Change) */
    const enregistrerDates = async (silencieux) => {
      const { pose, retrait } = lireDates();
      if (pose && retrait && Dosi.jours(pose, retrait) <= 0) { UI.toast('La date de retrait doit suivre la date de pose.', 'bad'); return false; }
      const cur = rec || periodes.find(x => x.periodicite === per && x.periode === id);
      if (!cur || cur.pose !== pose || cur.retrait !== retrait) {
        const o = await api.save('periodes', Object.assign(cur ? { id: cur.id } : {}, { installation_id: inst.id, periodicite: per, periode: id, pose, retrait }));
        if (!cur) periodes.push(o); else Object.assign(cur, o);
      }
      if (retrait) {
        const sid = Dosi.suivante(id), suiv = periodes.find(x => x.periodicite === per && x.periode === sid);
        if (!suiv) periodes.push(await api.save('periodes', { installation_id: inst.id, periodicite: per, periode: sid, pose: retrait, retrait: null }));
        else if (!suiv.pose) Object.assign(suiv, await api.save('periodes', { id: suiv.id, pose: retrait }));
        else if (suiv.pose !== retrait && !silencieux && await UI.confirm(`La période suivante (${esc(Dosi.libelle(sid))}) a déjà une date de pose : ${UI.date(suiv.pose)}. La remplacer par le retrait saisi (${UI.date(retrait)}) ?`, { ok: 'Remplacer', title: 'Pose de la période suivante' }))
          Object.assign(suiv, await api.save('periodes', { id: suiv.id, pose: retrait }));
      }
      if (!silencieux) UI.toast('Dates enregistrées.', 'ok');
      $('#t-dmsg', v).textContent = 'Dates du calendrier. À l\'enregistrement, le retrait devient la date de pose de la période suivante.';
      return true;
    };
    $('#t-dsave', v).onclick = () => enregistrerDates(false);
    $('#t-pose', v).onchange = () => { majJours(); calculer(); };
    $('#t-ret', v).onchange = () => { majJours(); calculer(); };

    const utiliser = (x, auto) => {
      const e = Dosi.lireExtraction(x.sheets);
      if (e.erreur && !e.lignes.length) { UI.info('Fichier non reconnu', `<p>${esc(e.erreur)}</p>`); return false; }
      if (e.erreur) UI.toast(e.erreur, 'bad', 7000);
      TR.extraction = e; TR.fichier = x.name; TR.exclus = new Set(); TR.auto = auto ? x.date : null;
      $('#t-fname', v).innerHTML = `<b>${esc(x.name)}</b> <span class="muted small">· ${e.lignes.length} ligne(s), feuille « ${esc(e.feuille)} »${auto ? ' · récupérée sur MonDosimètre le ' + esc(UI.dateTime(x.date)) : ''}</span>`;
      $('#t-file', v).classList.remove('pri'); $('#t-md', v).classList.remove('pri');
      calculer(); return true;
    };
    $('#t-file', v).onclick = async () => {
      const x = await lireExcel({ extraction: true, title: "Extraction MonDosimètre (IRSN)" }); if (!x) return;
      utiliser(x, false);
    };
    /* extraction récupérée automatiquement (au lancement ou à la demande) : reprise si aucune n'est chargée, ou si elle est plus récente */
    const reprendreAuto = async () => {
      if (!document.body.contains(v)) { App._mdTraitement = null; return; }
      if (TR.extraction && !TR.auto) return;                          // un fichier choisi à la main n'est pas remplacé
      const x = await api.mdExtraction();
      if (x && (!TR.auto || x.date > TR.auto)) utiliser(x, true);
    };
    App._mdTraitement = reprendreAuto;
    $('#t-md', v).onclick = async () => {
      const b = $('#t-md', v); b.disabled = true; const t = b.textContent; b.textContent = '⏳ Récupération en cours…';
      const annees = [dp.annee];   // la période de port MonDosimètre porte l'année de la période (202604 = T4 2026)
      try { const r = await api.mdLancer({ annees }); if (r.ok) { const x = await api.mdExtraction(); if (x) utiliser(x, true); } }
      finally { b.disabled = false; b.textContent = t; }
    };

    let res = null;
    const lignesExport = () => { let k = 0; return res.lignes.filter(l => l.statut === 'ok' && !TR.exclus.has(l.point_id)).map(l => Object.assign({}, l, { id: ++k })); };
    function calculer() {
      if (!TR.extraction) return;
      const { pose, retrait } = lireDates();
      res = Dosi.calculer({ inst, points: pts, per, annee: dp.annee, n: dp.n, pose, retrait, extraction: TR.extraction, seuils, zones });
      // dépassement d'un seuil d'alerte : message à l'écran (une fois par période et par extraction), en plus de la liste des alertes
      const dep = res.depassements || [], cleAl = cleP + '|' + TR.fichier + '|' + JSON.stringify(dep);
      if (dep.length && TR.alerteVue !== cleAl) {
        TR.alerteVue = cleAl;
        setTimeout(() => UI.modal({ title: '⚠ Alerte dosimétrique · ' + Dosi.libelle(id), body: `<p style="margin-top:0">${dep.length} valeur(s) au-dessus d'un seuil d'alerte ou d'une limite de zonage (${per === 'T' ? 'trimestriel' : 'mensuel'}) :</p>
          ${UI.table([{ l: 'Point', f: x => `<b>${esc(x.libelle)}</b>${x.nom ? `<div class="small muted">${esc(x.nom)}</div>` : ''}` }, { l: 'Grandeur', f: x => esc(x.grandeur) }, { l: 'Valeur', n: 1, f: x => `<b style="color:var(--bad)">${UI.fmt(x.valeur)} ${esc(x.unite || 'µSv')}</b>` }, { l: 'Seuil / limite', n: 1, f: x => UI.fmt(x.seuil) + ' ' + esc(x.unite || 'µSv') }], dep)}
          <p class="muted small">Seuils et limites de zonage réglés dans Configuration → Alertes ; zonage de chaque point dans Configuration → Points de mesure. Le traitement peut être poursuivi ; les valeurs sont signalées dans le tableau et le PDF.</p>`,
          buttons: [{ label: 'J\'ai pris connaissance', cls: 'pri' }] }).el.dataset.roOk = 1, 0);
      }
      const out = $('#t-out', v), exp = lignesExport();
      const nonTransmis = res.lignes.filter(l => l.statut !== 'ok' || TR.exclus.has(l.point_id)).length;
      out.innerHTML = `${res.alertes.length ? `<ul class="alerts">${res.alertes.map(a => `<li class="${a.niveau === 'bad' ? 'bad' : a.niveau === 'info' ? 'ok' : ''}">${esc(a.texte)}</li>`).join('')}</ul>` : ''}
        <div class="kv" style="margin-bottom:12px"><span>Paramètres ${esc(inst.nom)}</span><span>LD gamma ${fmtN(res.parametres.ldG)} µSv (incertitude ${fmtN(res.parametres.incG)}) · LD neutrons ${fmtN(res.parametres.ldN)} µSv (incertitude ${fmtN(res.parametres.incN)}) · BDF ${fmtN(res.parametres.bdf)} µSv / 30 j</span>
          <span>Bruit de fond proratisé</span><span>${res.jours === null ? '—' : `${fmtN(res.parametres.bdf)} × ${res.jours} / 30 = ${fmtN(res.bdfPro, 2)} µSv`}${per === 'T' ? ' · gamma net ramené à la durée : Hp(10) × 1000 × jours / 90' : ''}</span></div>
        <div class="tbl-wrap" style="max-height:52vh"><table class="t"><thead><tr><th></th><th class="n">Id</th><th>Point (dosimètre)</th><th>Code-barre</th><th class="n">Hp(10) mSv</th><th class="n">Gamma brut µSv</th><th>&lt; LD</th><th class="n">Nth + Nrp mSv</th><th class="n">Neutrons brut µSv</th><th>&lt; LD</th><th class="n">Total γ + n µSv</th><th>Statut</th></tr></thead><tbody>
        ${res.lignes.map(l => { const ex = TR.exclus.has(l.point_id), ok = l.statut === 'ok', s = STATUTS[l.statut] || ['b-mut', l.statut], e = exp.find(x => x.point_id === l.point_id);
          return `<tr style="${ok && !ex ? '' : 'opacity:.75'}"><td>${ok ? `<input type="checkbox" data-inc="${esc(l.point_id)}" ${ex ? '' : 'checked'} title="Transmettre à SARA" style="width:24px;height:24px">` : ''}</td>
            <td class="n">${e ? e.id : ''}</td><td><b>${esc(l.libelle)}</b>${l.nom ? `<div class="small">${esc(l.nom)}</div>` : ''}${l.numero ? `<div class="small muted">n° ${esc(l.numero)}</div>` : ''}</td><td>${esc(l.codeBarre)}</td>
            <td class="n">${fmtN(l.hp10)}</td><td class="n"><b ${l.alerteG ? 'style="color:var(--bad)" title="Seuil d\'alerte dépassé"' : ''}>${l.alerteG ? '⚠ ' : ''}${fmtN(l.gamma, 2)}</b></td><td>${l.infG ? (l.infG === 'VRAI' ? 'oui' : 'non') : ''}</td>
            <td class="n">${l.nth === null || l.nth === undefined || l.nrp === null ? '—' : fmtN(Dosi.arrondi(l.nth + l.nrp, 6))}</td><td class="n"><b ${l.alerteN ? 'style="color:var(--bad)" title="Seuil d\'alerte dépassé"' : ''}>${l.alerteN ? '⚠ ' : ''}${fmtN(l.neutron, 2)}</b></td><td>${l.infN ? (l.infN === 'VRAI' ? 'oui' : 'non') : ''}</td>
            <td class="n">${l.total === undefined ? '—' : `<b ${l.alerteZ ? `style="color:var(--bad)" title="Limite ${esc(l.zonage)} dépassée : ${UI.fmt(l.valeurZ)} ${esc(l.uniteZ)} > ${UI.fmt(l.limiteZ)} ${esc(l.uniteZ)}"` : ''}>${l.alerteZ ? '⚠ ' : ''}${fmtN(l.total, 2)}</b>`}${l.zonage ? ` <span class="tag">${esc(l.zonage)}</span>` : ''}</td>
            <td><span class="badge ${ex ? 'b-mut' : s[0]}">${ex ? 'Écarté' : s[1]}</span>${l.message ? `<div class="small muted">${esc(l.message)}</div>` : ''}</td></tr>`; }).join('')}
        </tbody></table></div>
        <div class="bar" style="margin:14px 0 0"><span class="muted">${exp.length} mesure(s) à transmettre${nonTransmis ? ` · ${nonTransmis} point(s) non transmis` : ''}</span><span class="sp"></span>
          <button class="btn" id="t-xls" data-ro-ok="1">Exporter (Excel)</button><button class="btn" id="t-xml" data-ro-ok="1" ${exp.length ? '' : 'disabled'}>Aperçu du XML</button>
          <button class="btn pri" id="t-gen" ${exp.length ? '' : 'disabled'}>Générer le XML SARA et le PDF</button></div>`;
      $$('[data-inc]', out).forEach(c => c.onchange = () => { c.checked ? TR.exclus.delete(c.dataset.inc) : TR.exclus.add(c.dataset.inc); calculer(); });
      $('#t-xls', out).onclick = () => exporterExcel(inst, per, id, res.lignes.map(l => Object.assign({}, l, { id: (exp.find(x => x.point_id === l.point_id) || {}).id, exclu: TR.exclus.has(l.point_id) })));
      $('#t-xml', out).onclick = async () => { const sara = await api.getParam('sara', {}); UI.modal({ title: Dosi.nomFichier(inst.nom, per, dp.annee, res.mois), wide: true, body: `<pre style="max-height:65vh;overflow:auto;background:var(--field);padding:12px;border-radius:10px;font-size:13px">${esc(Dosi.genererXml({ lignes: exp, annee: dp.annee, mois: res.mois, nomApp: sara.nomApp, email: sara.email, decimale: sara.decimale }))}</pre>`, buttons: [{ label: 'Fermer', cls: 'pri' }] }).el.dataset.roOk = 1; };
      $('#t-gen', out).onclick = generer;
    }

    async function generer() {
      const { pose, retrait } = lireDates();
      if (!pose || !retrait) return UI.toast('Renseignez les dates de pose et de retrait.', 'bad');
      const sara = await api.getParam('sara', {}) || {};
      if (!String(sara.email || '').trim()) return UI.info('Paramètres SARA incomplets', `<p>L'adresse de contact (balise &lt;Email&gt; du fichier XML) n'est pas renseignée.</p><p>Configuration → <b>SARA</b> (mode administrateur).</p>`);
      const exp = lignesExport();
      const nonT = res.lignes.filter(l => l.statut !== 'ok' || TR.exclus.has(l.point_id));
      if (nonT.length && !await UI.confirm(`${nonT.length} point(s) ne seront pas transmis à SARA :<br><span class="small">${nonT.slice(0, 15).map(l => esc(l.libelle) + ' (' + esc(TR.exclus.has(l.point_id) ? 'écarté' : (STATUTS[l.statut] || [0, l.statut])[1].toLowerCase()) + ')').join(', ')}${nonT.length > 15 ? '…' : ''}</span><br><br>Générer quand même le fichier pour les ${exp.length} autre(s) ?`, { ok: 'Générer', title: 'Points non transmis' })) return;
      if (fait && !await UI.confirm(`${esc(Dosi.libelle(id))} a déjà été transmise (${esc(fait.xml_nom)}, ${UI.dateTime(fait.updated_at)}). Générer une nouvelle version du fichier ?`, { ok: 'Générer à nouveau', title: 'Période déjà transmise' })) return;
      if (!await enregistrerDates(true)) return;
      const btn = $('#t-gen', v); btn.disabled = true; btn.textContent = 'Génération…';
      try {
        const nomXml = Dosi.nomFichier(inst.nom, per, dp.annee, res.mois);
        const xml = Dosi.genererXml({ lignes: exp, annee: dp.annee, mois: res.mois, nomApp: sara.nomApp, email: sara.email, decimale: sara.decimale });
        const rx = await api.saraEcrire(nomXml, xml);
        // dépôt annulé : rien n'est enregistré (un traitement déjà transmis reste tel quel)
        if (!rx.ok) { UI.toast((rx.msg || 'Fichier XML non déposé.') + ' Aucun traitement enregistré.', 'bad', 7000); btn.disabled = false; btn.textContent = 'Générer le XML SARA et le PDF'; return; }
        const t = { installation_id: inst.id, periodicite: per, periode: id, annee: dp.annee, mois: res.mois, pose, retrait, fichier: TR.fichier,
          lignes: res.lignes.map(l => Object.assign({}, l, { id: (exp.find(x => x.point_id === l.point_id) || {}).id || null, exclu: TR.exclus.has(l.point_id) })),
          alertes: res.alertes, parametres: Object.assign({ jours: res.jours, bdfPro: res.bdfPro, code: res.code, decimale: sara.decimale || ',', seuils, zones }, res.parametres),
          xml_nom: nomXml, xml_chemin: rx.chemin, pdf_chemin: null, operateur: App.droits.compte, statut: 'transmis' };
        const enr = await api.save('traitements', Object.assign(existant ? { id: existant.id } : {}, t), { motif: fait ? 'nouvelle génération du fichier SARA' : undefined });
        const nomPdf = nomXml.replace(/^Dosi-Ambiance-/, 'Tableau-').replace(/\.xml$/, '.pdf');
        const rp = await imprimerPdf(enr, inst, nomPdf);
        if (rp) await api.save('traitements', { id: enr.id, pdf_chemin: rp.chemin });
        afficherFin(enr, rx, rp);
      } catch (e) { UI.toast('Génération impossible : ' + UI.errMsg(e), 'bad', 8000); btn.disabled = false; btn.textContent = 'Générer le XML SARA et le PDF'; }
    }
    function afficherFin(t, rx, rp) {
      const sid = Dosi.suivante(id);
      UI.modal({ title: 'Traitement ' + Dosi.libelle(id), body: `<ul class="alerts">
          <li class="ok">Fichier XML SARA déposé : <b>${esc(rx.chemin)}</b></li>
          ${rp ? `<li class="ok">PDF du tableau : <b>${esc(rp.chemin)}</b></li>` : '<li class="bad">PDF non produit.</li>'}
          <li class="ok">Copie conservée dans le dossier des données (exports).</li></ul>`,
        buttons: [{ label: 'Ouvrir le PDF', onClick: () => { if (rp) ouvrir(rp.chemin); return false; } }, { label: 'Afficher le XML', onClick: () => { ouvrir(rx.chemin, true); return false; } }, '|',
          { label: 'Période suivante : ' + Dosi.libelle(sid), cls: 'pri', onClick: () => { App.setParams({ periode: sid }); setTimeout(() => App.render(), 0); } }],
        onClose: () => { if (App.cur && App.cur.name === 'traitement' && App.cur.params.periode === id) App.render(); } }).el.dataset.roOk = 1;
    }
    calculer();
    reprendreAuto();
  }
});

/* ouverture d'un fichier produit (PDF) ou affichage dans l'Explorateur (XML) : erreur affichée, jamais silencieuse */
async function ouvrir(chemin, dansDossier) {
  try {
    if (!chemin) throw new Error('aucun fichier');
    if (dansDossier) await api.showItem(chemin);
    else { const err = await api.openPath(chemin); if (err) throw new Error(err); }
  } catch (e) { UI.toast('Ouverture impossible : ' + UI.errMsg(e), 'bad', 6000); }
}

/* ---------- PDF du tableau (Exporter_Tableau_PDF : plage L6:Y) ---------- */
function htmlTableau(t, inst, logo) {
  const P = t.parametres || {}, L = t.lignes || [];
  const exp = L.filter(l => l.statut === 'ok' && !l.exclu).sort((a, b) => a.id - b.id), non = L.filter(l => l.statut !== 'ok' || l.exclu);
  const n = (x, d = 2) => x === null || x === undefined ? '' : Number(x).toLocaleString('fr-FR', { maximumFractionDigits: d });
  return `<div class="ph">${logo ? `<img src="${logo}">` : ''}<div style="flex:1"><div class="k">Dosimétrie d'ambiance · ${esc(Dosi.PERIODICITES[t.periodicite])}</div><h1>${esc((inst && inst.nom) || '')} — ${esc(Dosi.libelle(t.periode))}</h1></div></div>
    <div class="meta"><div><span>Pose :</span> ${UI.date(t.pose)}</div><div><span>Retrait / mesure :</span> ${UI.date(t.retrait)}</div><div><span>Durée :</span> ${P.jours ?? '—'} j</div><div><span>BDF proratisé :</span> ${n(P.bdfPro)} µSv</div>
      <div><span>Période MonDosimètre :</span> ${esc(P.code || '')}</div><div><span>Mois SARA :</span> ${esc(t.mois)}</div><div><span>LD γ / n :</span> ${n(P.ldG)} / ${n(P.ldN)} µSv</div><div><span>Incertitudes γ / n :</span> ${n(P.incG)} / ${n(P.incN)}</div>
      <div style="grid-column:span 2"><span>Extraction :</span> ${esc(t.fichier || '')}</div><div style="grid-column:span 2"><span>Fichier SARA :</span> ${esc(t.xml_nom || 'non déposé')}</div></div>
    <table><thead><tr><th>Id mesure</th><th>Point</th><th>Date de pose</th><th>Date de retrait</th><th>Date de mesure</th><th>Code barre</th><th>Gamma brut µSv</th><th>Incertitude</th><th>Inférieur LD</th><th>LD gamma</th><th>Neutrons brut µSv</th><th>Incertitude</th><th>Inférieur LD</th><th>LD neutron</th><th>Unité</th></tr></thead>
    <tbody>${exp.map(l => `<tr><td class="n">${l.id}</td><td>${esc(l.libelle)}</td><td>${UI.date(l.pose)}</td><td>${UI.date(l.retrait)}</td><td>${UI.date(l.mesure)}</td><td>${esc(l.codeBarre)}</td><td class="n">${l.alerteG ? '⚠ <b>' + n(l.gamma) + '</b>' : n(l.gamma)}</td><td class="n">${n(l.incG)}</td><td>${l.infG}</td><td class="n">${n(l.ldG)}</td><td class="n">${l.alerteN ? '⚠ <b>' + n(l.neutron) + '</b>' : n(l.neutron)}</td><td class="n">${n(l.incN)}</td><td>${l.infN}</td><td class="n">${n(l.ldN)}</td><td>${esc(l.unite)}</td></tr>`).join('')}</tbody></table>
    ${exp.some(l => l.alerteG || l.alerteN) ? `<p style="margin:8px 0 2px"><b>⚠ Seuils d'alerte dépassés</b> (gamma ${P.seuils && P.seuils.gamma !== null && P.seuils.gamma !== undefined ? n(P.seuils.gamma) + ' µSv' : '—'}, neutrons ${P.seuils && P.seuils.neutron !== null && P.seuils.neutron !== undefined ? n(P.seuils.neutron) + ' µSv' : '—'}) : ${exp.filter(l => l.alerteG || l.alerteN).map(l => `${esc(l.libelle)} (${[l.alerteG ? 'γ ' + n(l.gamma) : '', l.alerteN ? 'n ' + n(l.neutron) : ''].filter(Boolean).join(', ')} µSv)`).join(' ; ')}</p>` : ''}
    ${exp.some(l => l.alerteZ) ? `<p style="margin:8px 0 2px"><b>⚠ Limites de zonage dépassées</b> (total gamma + neutrons) : ${exp.filter(l => l.alerteZ).map(l => `${esc(l.libelle)}${l.nom ? ' – ' + esc(l.nom) : ''} (${esc(l.zonage)} : ${n(l.valeurZ, 4)} ${esc(l.uniteZ)} > ${n(l.limiteZ, 4)} ${esc(l.uniteZ)})`).join(' ; ')}</p>` : ''}
    ${non.length ? `<p style="margin:8px 0 2px"><b>Points non transmis :</b> ${non.map(l => `${esc(l.libelle)} (${esc(l.exclu ? 'écarté par l\'opérateur' : l.message || l.statut)})`).join(' ; ')}</p>` : ''}
    <div class="foot">DOSI Ambiance v${esc(App.version)} · généré le ${new Date().toLocaleString('fr-FR')} par ${esc(t.operateur || '')}</div>`;
}
async function imprimerPdf(t, inst, nom) {
  const pr = $('#print-root'); pr.innerHTML = `<div class="pr">${htmlTableau(t, inst, await UI.logoUrl())}</div>`;
  await new Promise(r => setTimeout(r, 200));
  try { return await api.pdfAuto(nom, { landscape: true }); }
  catch (e) { UI.toast('PDF impossible : ' + UI.errMsg(e), 'bad'); return null; }
  finally { pr.innerHTML = ''; }
}
function exporterExcel(inst, per, periode, lignes) {
  const rows = [['Id mesure', 'Point', 'N° dosimètre', 'Code barre', 'Date de pose', 'Date de retrait', 'Date de mesure', 'Hp(10) mSv', 'Hp(0,07) mSv', 'Nth mSv', 'Nrp mSv', 'Gamma brut µSv', 'Incertitude gamma', 'Inférieur LD gamma', 'LD gamma', 'Neutrons brut µSv', 'Incertitude neutrons', 'Inférieur LD neutrons', 'LD neutrons', 'Unité', 'Nom', 'Groupe', 'Zonage RP', 'Total γ + n µSv', 'Alerte', 'Statut']];
  for (const l of lignes) rows.push([l.id || '', l.libelle, l.numero || '', l.codeBarre, UI.date(l.pose), UI.date(l.retrait), UI.date(l.mesure), l.hp10 ?? '', l.hp007 ?? '', l.nth ?? '', l.nrp ?? '', l.gamma ?? '', l.incG, l.infG || '', l.ldG, l.neutron ?? '', l.incN, l.infN || '', l.ldN, l.unite, l.nom || '', l.groupe || '', l.zonage || '', l.total ?? '',
    [l.alerteG ? 'seuil gamma' : '', l.alerteN ? 'seuil neutrons' : '', l.alerteZ ? 'limite ' + l.zonage : ''].filter(Boolean).join(', '),
    l.exclu ? 'écarté' : l.statut === 'ok' ? 'transmis' : (l.message || l.statut)]);
  return api.writeExcel(`Dosi-Ambiance-${Dosi.PERIODICITES[per]}-${inst.nom}-${periode}.xlsx`, [{ name: 'Résultats', rows, cols: rows[0].map(h => Math.max(10, String(h).length + 2)) }]);
}
