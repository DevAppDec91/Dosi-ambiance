/* Référentiel (mode administrateur) : points de mesure, installations et seuils, reprise des anciens classeurs Excel */
'use strict';
const OUINON = v => v === false || v === 0 ? '<span class="muted">non</span>' : 'oui';
const CHAMPS_INST = [
  { k: 'nom', l: 'Nom (utilisé dans le nom du fichier XML)', ph: 'LPS' },
  { k: 'service', l: 'Service MonDosimètre (facultatif)', ph: 'AMBIANCES - OSIRIS - I84 - LPS', hint: "Si renseigné, seules les lignes de l'extraction de ce service sont lues." },
  { k: 'ld_gamma', l: 'Seuil gamma RPL = LD gamma (µSv)', t: 'num' }, { k: 'inc_gamma', l: 'Incertitude gamma', t: 'num' },
  { k: 'ld_neutron', l: 'Seuil neutron RPL = LD neutrons (µSv)', t: 'num' }, { k: 'inc_neutron', l: 'Incertitude neutrons', t: 'num' },
  { k: 'bdf', l: 'Bruit de fond gamma (µSv pour 30 jours)', t: 'num' },
  { k: 'commentaire', l: 'Commentaire', t: 'textarea' }
];
const CHAMPS_POINT = [
  { k: 'libelle', l: "Libellé du dosimètre (exactement comme dans MonDosimètre)", wide: true },
  { k: 'periodicite', l: 'Périodicité', t: 'seg', opts: [{ v: 'M', l: 'Mensuel' }, { v: 'T', l: 'Trimestriel' }] },
  { k: 'nom', l: 'Nom lisible (facultatif)', ph: 'ex. Pupitre salle de contrôle' },
  { k: 'groupe', l: 'Groupe (graphique de l\'accueil)', ph: 'ex. Hall réacteur' },
  { k: 'zonage', l: 'Zonage RP', t: 'seg', opts: [{ v: '', l: '—' }].concat(Dosi.ZONES.map(z => ({ v: z, l: z }))) },
  { k: 'cb_paire', l: 'Code-barre SARA · mois pairs' }, { k: 'cb_impaire', l: 'Code-barre SARA · mois impairs' },
  { k: 'gamma', l: 'Dosimètre gamma', t: 'check' }, { k: 'neutron', l: 'Dosimètre neutrons', t: 'check' }, { k: 'actif', l: 'Point actif (transmis à SARA)', t: 'check' },
  { k: 'commentaire', l: 'Commentaire', t: 'textarea' }
];

App.route('referentiel', {
  title: 'Référentiel', admin: true, live: true,
  sub: 'Points de mesure, installations et seuils, reprise des anciens classeurs Excel',
  async render(v, p) {
    const tabs = [['points', 'Points de mesure'], ['inst', 'Installations & seuils'], ['import', 'Reprise d\'un ancien classeur']];
    const tab = tabs.some(([k]) => k === p.tab) ? p.tab : 'points';
    v.innerHTML = `<div class="wrap"><div class="tabs">${tabs.map(([k, l]) => `<button data-t="${k}" data-ro-ok="1" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div id="pane"></div></div>`;
    $$('.tabs button', v).forEach(b => b.onclick = () => { App.setParams({ tab: b.dataset.t }); App.render(); });
    ({ points: refPoints, inst: refInst, import: refImport })[tab]($('#pane', v), p);
  }
});

/* ---------- points de mesure ---------- */
function refPoints(pane, p) {
  const inst = Ref.courante();
  if (!inst) { pane.innerHTML = '<div class="empty">Créez d\'abord une installation (onglet « Installations & seuils ») ou reprenez un ancien classeur.</div>'; return; }
  const per = p.per === 'T' ? 'T' : 'M';
  const L = Ref.pointsDe(inst.id, per);
  pane.innerHTML = `<div class="bar">${App.selInstallation(inst.id)}
      <div class="seg" id="r-per"><button data-v="M" data-ro-ok="1" class="${per === 'M' ? 'on' : ''}">Mensuels (${Ref.pointsDe(inst.id, 'M').length})</button><button data-v="T" data-ro-ok="1" class="${per === 'T' ? 'on' : ''}">Trimestriels (${Ref.pointsDe(inst.id, 'T').length})</button></div>
      <span class="sp"></span><button class="btn" id="r-xl" data-ro-ok="1">Exporter (Excel)</button><button class="btn" id="r-imp">Importer (Excel)…</button><button class="btn pri" id="r-add">＋ Ajouter un point</button></div>
    <p class="muted small" style="margin-top:0">L'ordre de la liste est l'ordre des mesures dans le fichier SARA (Id mesure). Code-barre « pair » utilisé quand le mois déclaré à SARA est pair (février, avril… ; 2e et 4e trimestres), « impair » sinon.</p>
    ${UI.table([
      { l: '#', n: 1, f: (x) => L.indexOf(x) + 1 }, { l: 'Libellé (MonDosimètre)', f: x => `<b>${esc(x.libelle)}</b>${x.commentaire ? `<div class="small muted">${esc(x.commentaire)}</div>` : ''}` },
      { l: 'Nom', f: x => esc(x.nom || '') }, { l: 'Groupe', f: x => esc(x.groupe || '') }, { l: 'Zonage', f: x => x.zonage ? `<span class="tag">${esc(Dosi.zoneCle(x.zonage))}</span>` : '' },
      { l: 'Code-barre pair', f: x => esc(x.cb_paire) }, { l: 'Code-barre impair', f: x => esc(x.cb_impaire) },
      { l: 'Gamma', f: x => OUINON(x.gamma) }, { l: 'Neutrons', f: x => OUINON(x.neutron) },
      { l: 'Actif', f: x => x.actif === false || x.actif === 0 ? '<span class="badge b-mut">inactif</span>' : '<span class="badge b-ok">actif</span>' },
      { l: '', n: 1, f: x => `<button class="btn sm" data-up="${esc(x.id)}" title="Monter">↑</button> <button class="btn sm" data-down="${esc(x.id)}" title="Descendre">↓</button>` }
    ], L, { click: true, empty: 'Aucun point ' + (per === 'T' ? 'trimestriel' : 'mensuel') + '.' })}`;
  App.lierInstallation(pane);
  $$('#r-per button', pane).forEach(b => b.onclick = () => { App.setParams({ per: b.dataset.v }); App.render(); });
  $$('tr.click', pane).forEach(tr => tr.onclick = e => { if (e.target.closest('button')) return; editPoint(L[+tr.dataset.i], inst, per); });
  $('#r-add', pane).onclick = () => editPoint(null, inst, per);
  $('#r-imp', pane).onclick = () => importerPointsExcel(inst);
  const deplacer = async (id, d) => {
    const i = L.findIndex(x => x.id === id), j = i + d; if (j < 0 || j >= L.length) return;
    const o = L.slice(); [o[i], o[j]] = [o[j], o[i]];
    await api.saveMany('points', o.map((x, k) => ({ id: x.id, ordre: k + 1 })).filter((x, k) => +o[k].ordre !== k + 1));
    await Ref.load(); App.render();
  };
  $$('[data-up]', pane).forEach(b => b.onclick = () => deplacer(b.dataset.up, -1));
  $$('[data-down]', pane).forEach(b => b.onclick = () => deplacer(b.dataset.down, 1));
  $('#r-xl', pane).onclick = () => exporterClasseur(inst);
}
function editPoint(x, inst, per) {
  const val = x ? Object.assign({}, x, { zonage: Dosi.zoneCle(x.zonage), gamma: x.gamma !== false && x.gamma !== 0, neutron: x.neutron !== false && x.neutron !== 0, actif: x.actif !== false && x.actif !== 0 }) : { periodicite: per, gamma: true, neutron: true, actif: true };
  const md = UI.modal({ title: x ? 'Point ' + x.libelle : 'Nouveau point de mesure', wide: true, body: UI.form(CHAMPS_POINT, val),
    buttons: [...(x ? [{ label: 'Supprimer', cls: 'danger', onClick: async () => { if (!await UI.confirm(`Supprimer le point « ${esc(x.libelle)} » ? Les traitements déjà réalisés sont conservés.`, { ok: 'Supprimer', danger: true })) return false; await api.remove('points', x.id); await Ref.load(); App.render(); } },
      { label: 'Historique', onClick: () => { UI.historique('points', x.id, x.libelle); return false; } }] : []), '|', { label: 'Annuler' },
    { label: 'Enregistrer', cls: 'pri', onClick: async m => {
      const o = UI.read(m.body, CHAMPS_POINT);
      if (!o.libelle) { UI.toast('Libellé obligatoire.', 'bad'); return false; }
      if (!o.periodicite) { UI.toast('Choisissez la périodicité.', 'bad'); return false; }
      if (Ref.pointsDe(inst.id, o.periodicite).some(y => y.id !== (x && x.id) && Dosi.cle(y.libelle) === Dosi.cle(o.libelle))) { UI.toast('Ce libellé existe déjà pour cette périodicité.', 'bad'); return false; }
      if (!x) o.ordre = Math.max(0, ...Ref.pointsDe(inst.id, o.periodicite).map(y => +y.ordre || 0)) + 1;
      try { await api.save('points', Object.assign(x ? { id: x.id } : { installation_id: inst.id }, o)); } catch (e) { UI.toast(UI.errMsg(e), 'bad'); return false; }
      await Ref.load(); App.render();
    } }] });
  UI.bind(md.body);
}

/* ---------- installations ---------- */
function refInst(pane) {
  pane.innerHTML = `<div class="bar"><span class="muted">Seuils et incertitudes transmis à SARA, bruit de fond gamma ajouté à la dose mesurée (proratisé à la durée d'exposition).</span><span class="sp"></span><button class="btn pri" id="i-add">＋ Nouvelle installation</button></div>
    ${UI.table([
      { l: 'Installation', f: i => `<b>${esc(i.nom)}</b>${i.service ? `<div class="small muted">${esc(i.service)}</div>` : ''}` },
      { l: 'LD gamma µSv', n: 1, f: i => UI.fmt(i.ld_gamma) }, { l: 'Incert. gamma', n: 1, f: i => UI.fmt(i.inc_gamma) },
      { l: 'LD neutrons µSv', n: 1, f: i => UI.fmt(i.ld_neutron) }, { l: 'Incert. neutrons', n: 1, f: i => UI.fmt(i.inc_neutron) },
      { l: 'BDF µSv / 30 j', n: 1, f: i => UI.fmt(i.bdf) },
      { l: 'Points M / T', n: 1, f: i => `${Ref.pointsDe(i.id, 'M').length} / ${Ref.pointsDe(i.id, 'T').length}` }
    ], Ref.inst, { click: true, empty: 'Aucune installation.' })}`;
  $$('tr.click', pane).forEach(tr => tr.onclick = () => editInst(Ref.inst[+tr.dataset.i]));
  $('#i-add', pane).onclick = () => editInst(null);
}
function editInst(x) {
  UI.modal({ title: x ? 'Installation ' + x.nom : 'Nouvelle installation', wide: true, body: UI.form(CHAMPS_INST, x || { ld_gamma: 50, inc_gamma: 10, ld_neutron: 100, inc_neutron: 10, bdf: 46 }),
    buttons: [...(x ? [{ label: 'Supprimer', cls: 'danger', onClick: async () => {
      if (Ref.pointsDe(x.id).length) { UI.toast('Supprimez ou déplacez d\'abord les points de mesure de cette installation.', 'bad', 5000); return false; }
      if (!await UI.confirm(`Supprimer l'installation ${esc(x.nom)} ?`, { ok: 'Supprimer', danger: true })) return false;
      await api.remove('installations', x.id); await Ref.load(); App.render(); } }, { label: 'Historique', onClick: () => { UI.historique('installations', x.id, x.nom); return false; } }] : []),
    '|', { label: 'Annuler' }, { label: 'Enregistrer', cls: 'pri', onClick: async m => {
      const o = UI.read(m.body, CHAMPS_INST);
      o.nom = String(o.nom || '').trim().toUpperCase();
      if (!/^[A-Z0-9_-]{1,20}$/.test(o.nom)) { UI.toast('Nom : lettres, chiffres, - ou _ (20 caractères au plus) : il entre dans le nom du fichier XML.', 'bad', 6000); return false; }
      if (Ref.inst.some(i => i.id !== (x && x.id) && i.nom === o.nom)) { UI.toast('Cette installation existe déjà.', 'bad'); return false; }
      for (const k of ['ld_gamma', 'inc_gamma', 'ld_neutron', 'inc_neutron', 'bdf']) if (o[k] === null || o[k] < 0) { UI.toast('Valeur numérique positive attendue pour chaque seuil.', 'bad'); return false; }
      try { const r = await api.save('installations', Object.assign(x ? { id: x.id } : {}, o)); if (!x) App.config = await api.setConfig({ installation: r.id }); } catch (e) { UI.toast(UI.errMsg(e), 'bad'); return false; }
      await Ref.load(); App.render();
    } }] });
}

/* ---------- export au format de l'ancienne feuille Feuil1 (réimportable) ---------- */
function exporterClasseur(inst) {
  return api.list('periodes', { where: { installation_id: inst.id } }).then(P => {
    const rows = [['Période', 'Libellé', 'Code Barre Paire', 'Code Barre Impaire', 'Dosimètre Gamma', 'Dosimètre Neutron', '', '', 'Pose', 'Lecture', '', 'Seuil Gamma RPL', inst.ld_gamma]];
    const pts = [...Ref.pointsDe(inst.id, 'M'), ...Ref.pointsDe(inst.id, 'T')];
    const cal = P.slice().sort((a, b) => String(a.periodicite).localeCompare(String(b.periodicite)) || String(a.periode).localeCompare(String(b.periode)));
    const seuils = [['Incertitude gamma', inst.inc_gamma], ['Seuil Neutron RPL', inst.ld_neutron], ['Incertitude Neutron', inst.inc_neutron], ['Bdf', inst.bdf]];
    for (let i = 0; i < Math.max(pts.length, cal.length, seuils.length); i++) {
      const x = pts[i], c = cal[i], s = seuils[i], d = c && Dosi.decoder(c.periode);
      rows.push([x ? (x.periodicite === 'T' ? 'Trimestre' : 'Mois') : '', x ? x.libelle : '', x ? x.cb_paire || '' : '', x ? x.cb_impaire || '' : '', x ? x.gamma !== false && x.gamma !== 0 : '', x ? x.neutron !== false && x.neutron !== 0 : '', '',
        d ? (d.per === 'T' ? `T0${d.n}/${d.annee}` : `01/${String(d.n).padStart(2, '0')}/${d.annee}`) : '', c ? Dosi.dateFr(c.pose) : '', c ? Dosi.dateFr(c.retrait) : '', '', s ? s[0] : '', s ? s[1] : '']);
    }
    return api.writeExcel(`DOSI_Ambiance-${inst.nom}-configuration-${UI.today()}.xlsx`, [{ name: 'Feuil1', rows, cols: [11, 28, 16, 16, 15, 16, 3, 12, 12, 12, 3, 20, 8] }]);
  });
}

/* ---------- reprise d'un ancien classeur (…Mensuel-OK.xlsm, …Trimestriel-OK.xlsm) ou d'un export ---------- */
function refImport(pane) {
  pane.innerHTML = `<div class="card"><h3>Reprendre un ancien classeur Excel</h3>
      <p style="margin-top:0">Lit la feuille <b>Feuil1</b> des classeurs <code>dosi_ambiance_XML-…-Mensuel.xlsm</code> et <code>…-Trimestriel.xlsm</code> (ou d'un export de cet écran) :</p>
      <ul class="small"><li>colonnes A à F : points de mesure (Mois / Trimestre, libellé, codes-barres pair et impair, dosimètres gamma et neutrons) ;</li>
        <li>colonnes H à J : calendrier (période, pose, lecture) ;</li><li>L1:M5 : seuil gamma RPL, incertitude gamma, seuil neutron RPL, incertitude neutron, Bdf.</li></ul>
      <p class="muted small">Les macros ne sont pas exécutées. Importez les deux classeurs l'un après l'autre : les points mensuels et trimestriels s'ajoutent à la même installation. Un aperçu est affiché avant tout enregistrement.</p>
      <div class="bar" style="margin:0"><button class="btn pri" id="im-go">Importer un classeur…</button></div></div>`;
  $('#im-go', pane).onclick = async () => {
    if (!App.estAdmin()) return UI.toast('Ouvrez d\'abord le mode administrateur (🔑).', 'bad');
    const x = await lireExcel({ title: 'Ancien classeur dosimétrie d\'ambiance (.xlsm)' }); if (!x) return;
    const r = Dosi.lireClasseur(x.sheets, x.name);
    if (r.erreur) return UI.info('Classeur non reconnu', `<p>${esc(r.erreur)}</p>`);
    apercuImport(x.name, r);
  };
}
async function apercuImport(nom, r) {
  const periodes = await api.list('periodes');
  const nomInst = (r.installation.nom || (Ref.courante() || {}).nom || '').toUpperCase();
  const I = r.installation, lib = { M: 'mensuel', T: 'trimestriel' };
  const m = UI.modal({ title: 'Reprise de ' + nom, wide: true, body: `
    <div class="form"><div class="fld"><label for="ip-n">Installation</label><input id="ip-n" type="text" value="${esc(nomInst)}" placeholder="LPS"><span class="hint">Installation existante (même nom) ou nouvelle.</span></div>
      <div class="fld"><span class="lbl">&nbsp;</span><label class="chk"><input type="checkbox" id="ip-s" checked> Reprendre les seuils, incertitudes et BDF du classeur</label></div>
      <div class="fld"><span class="lbl">&nbsp;</span><label class="chk"><input type="checkbox" id="ip-c" checked> Reprendre le calendrier de pose / retrait</label></div></div>
    <div class="kv" style="margin:12px 0"><span>Seuils du classeur</span><span>LD gamma ${UI.fmt(I.ld_gamma)} · incertitude gamma ${UI.fmt(I.inc_gamma)} · LD neutrons ${UI.fmt(I.ld_neutron)} · incertitude neutrons ${UI.fmt(I.inc_neutron)} · BDF ${UI.fmt(I.bdf)}</span>
      <span>Points de mesure</span><span>${r.periodicites.map(p => `${r.points.filter(x => x.periodicite === p).length} ${lib[p]}(s)`).join(' · ')}</span>
      <span>Calendrier</span><span>${r.periodes.length} période(s)${r.periodes.length ? ` : de ${esc(Dosi.libelle(r.periodes[0].periode))} à ${esc(Dosi.libelle(r.periodes[r.periodes.length - 1].periode))}` : ''}</span></div>
    ${UI.table([{ l: 'Type', f: x => lib[x.periodicite] }, { l: 'Libellé', f: x => `<b>${esc(x.libelle)}</b>` }, { l: 'Code-barre pair', f: x => esc(x.cb_paire) }, { l: 'Code-barre impair', f: x => esc(x.cb_impaire) }], r.points)}`,
    buttons: [{ label: 'Annuler' }, { label: 'Importer', cls: 'pri', onClick: async mm => {
      const n = $('#ip-n', mm.body).value.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{1,20}$/.test(n)) { UI.toast('Nom d\'installation : lettres, chiffres, - ou _.', 'bad'); return false; }
      try {
        let inst = Ref.inst.find(i => i.nom === n);
        const seuils = $('#ip-s', mm.body).checked ? Object.fromEntries(['ld_gamma', 'inc_gamma', 'ld_neutron', 'inc_neutron', 'bdf'].filter(k => I[k] !== undefined).map(k => [k, I[k]])) : {};
        inst = await api.save('installations', Object.assign(inst ? { id: inst.id } : { nom: n, ld_gamma: 50, inc_gamma: 10, ld_neutron: 100, inc_neutron: 10, bdf: 0 }, seuils), { motif: 'reprise de ' + nom });
        await Ref.load();
        let crees = 0, maj = 0;
        const ops = r.points.map(x => {
          const ex = Ref.pointsDe(inst.id, x.periodicite).find(y => Dosi.cle(y.libelle) === Dosi.cle(x.libelle));
          ex ? maj++ : crees++;
          return Object.assign(ex ? { id: ex.id } : { installation_id: inst.id }, x);
        });
        await api.saveMany('points', ops, { motif: 'reprise de ' + nom });
        let np = 0;
        if ($('#ip-c', mm.body).checked) {
          const opsP = [];
          for (const c of r.periodes) {
            const ex = periodes.find(y => y.installation_id === inst.id && y.periodicite === c.periodicite && y.periode === c.periode);
            if (ex && ex.pose === c.pose && ex.retrait === c.retrait) continue;
            opsP.push(Object.assign(ex ? { id: ex.id } : { installation_id: inst.id, periodicite: c.periodicite, periode: c.periode }, { pose: c.pose, retrait: c.retrait }));
          }
          await api.saveMany('periodes', opsP, { motif: 'reprise de ' + nom }); np = opsP.length;
        }
        App.config = await api.setConfig({ installation: inst.id });
        await Ref.load();
        UI.toast(`${inst.nom} : ${crees} point(s) créé(s), ${maj} mis à jour, ${np} période(s) du calendrier.`, 'ok', 6000);
        App.setParams({ tab: 'points', per: r.periodicites[0] }); App.render();
      } catch (e) { UI.toast(UI.errMsg(e), 'bad', 6000); return false; }
    } }] });
  m.el.dataset.roOk = 1;
}
