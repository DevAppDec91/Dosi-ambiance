/* Dosimétrie d'ambiance : calculs repris des classeurs « dosi_ambiance_XML-LPS-Mensuel » et « …-Trimestriel »
   (macros UserForm1 : RemplirValeurs, RetraitM/T_Change, ImporterM/T_Click, Export_SARA).
   Module sans dépendance, utilisé par l'interface (script) et par les tests (Node). */
'use strict';
(function (root) {
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const PERIODICITES = { M: 'Mensuel', T: 'Trimestriel' };
  const UNITE = 'µSv';
  /* zonage radioprotection des points de mesure ; limite d'alerte sur le total gamma + neutrons (Configuration → Alertes) */
  const ZONES = ['ZNR', 'ZS', 'ZCV', 'ZCJ'];
  /* « ZVJ » (saisie erronée de la 1.4.0) lu comme « ZCJ » (zone contrôlée jaune) */
  const zoneCle = z => z === 'ZVJ' ? 'ZCJ' : (z || '');

  /* ---------- outils ---------- */
  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'boolean') return null;
    const s = String(v).trim().replace(/[\s\u00a0]/g, '').replace(',', '.');
    if (!s || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return null;
    return Number(s);
  }
  const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  /* comparaison des libellés de dosimètres : comme Application.Match (casse ignorée), espaces multiples ramenés à un seul */
  const cle = s => String(s ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
  const arrondi = (x, d) => { const f = Math.pow(10, d); return Math.round((x + Number.EPSILON * Math.sign(x)) * f) / f; };
  const pad = n => String(n).padStart(2, '0');

  /* date → AAAA-MM-JJ ; accepte AAAA-MM-JJ, JJ/MM/AAAA, JJ-MM-AAAA, nombre de série Excel, objet Date */
  function dateIso(v) {
    if (v === null || v === undefined || v === '') return null;
    if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
    if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000); return d.toISOString().slice(0, 10); }
    const s = String(v).trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) return valide(+m[1], +m[2], +m[3]);
    m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
    if (m) return valide(+m[3], +m[2], +m[1]);
    return null;
  }
  function valide(a, m, j) {
    const d = new Date(Date.UTC(a, m - 1, j));
    return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j ? `${a}-${pad(m)}-${pad(j)}` : null;
  }
  const dateFr = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
  /* nombre de jours entre deux dates (DateDiff("d", pose, mesure)) */
  function jours(a, b) {
    const A = dateIso(a), B = dateIso(b); if (!A || !B) return null;
    return Math.round((Date.parse(B + 'T00:00:00Z') - Date.parse(A + 'T00:00:00Z')) / 86400000);
  }

  /* ---------- périodes ----------
     identifiant : « 2026-03 » (mensuel) ou « 2026-T2 » (trimestriel)
     code MonDosimètre (colonne « Période de Port ») : 202603 ou 202602 (année + n° du trimestre sur 2 chiffres)
     mois déclaré à SARA : 3, ou 6 pour le 2e trimestre (dernier mois du trimestre, comme les macros) */
  function periode(per, annee, n) { return per === 'T' ? `${annee}-T${n}` : `${annee}-${pad(n)}`; }
  function decoder(id) {
    let m = /^(\d{4})-T([1-4])$/.exec(id || ''); if (m) return { per: 'T', annee: +m[1], n: +m[2] };
    m = /^(\d{4})-(\d{2})$/.exec(id || ''); if (m && +m[2] >= 1 && +m[2] <= 12) return { per: 'M', annee: +m[1], n: +m[2] };
    return null;
  }
  const codeMonDosimetre = (per, annee, n) => `${annee}${pad(n)}`;
  const moisSara = (per, n) => per === 'T' ? n * 3 : n;
  function libelle(id) {
    const d = decoder(id); if (!d) return id || '';
    return d.per === 'T' ? `T${d.n} ${d.annee} (T${pad(d.n)}/${d.annee})` : `${MOIS[d.n - 1]} ${d.annee}`;
  }
  function suivante(id) {
    const d = decoder(id); if (!d) return null;
    const max = d.per === 'T' ? 4 : 12;
    return d.n === max ? periode(d.per, d.annee + 1, 1) : periode(d.per, d.annee, d.n + 1);
  }
  /* durée normale d'exposition (contrôle de vraisemblance des dates saisies) */
  const DUREE = { M: [20, 45], T: [70, 110] };

  /* ---------- lecture de l'extraction MonDosimètre (IRSN) ----------
     colonnes reconnues par leur titre, comme SupprimerColonnesNonConformes (casse et espaces ignorés) */
  const COLS = {
    nom: ['nom du dosimetre'], periode: ['periode de port'], periodicite: ['periodicite'],
    hp10: ['dose hp 10 en msv'], hp007: ['dose hp 0 07 en msv'], nth: ['dose nth en msv'], nrp: ['dose nrp en msv'],
    etat: ['etat'], numero: ['n dosimetre', 'no dosimetre'], service: ['service'], rapport: ['date de generation du rapport']
  };
  const OBLIGATOIRES = { nom: 'Nom du dosimètre', periode: 'Période de Port', hp10: 'Dose Hp(10) en mSv', nth: 'Dose Nth en mSv', nrp: 'Dose Nrp en mSv' };
  function lireExtraction(sheets) {
    let best = null;
    for (const sh of sheets || []) {
      const rows = sh.rows || [];
      for (let r = 0; r < Math.min(15, rows.length); r++) {
        const H = (rows[r] || []).map(norm), idx = {};
        for (const [k, noms] of Object.entries(COLS)) { const i = H.findIndex(h => noms.includes(h)); if (i >= 0) idx[k] = i; }
        if (idx.nom === undefined || idx.periode === undefined) continue;
        const manquantes = Object.keys(OBLIGATOIRES).filter(k => idx[k] === undefined).map(k => OBLIGATOIRES[k]);
        const lignes = [];
        for (let i = r + 1; i < rows.length; i++) {
          const row = rows[i] || [], g = k => idx[k] === undefined ? null : row[idx[k]];
          const nom = String(g('nom') ?? '').trim(); if (!nom) continue;
          const p = num(g('periode'));
          lignes.push({ ligne: i + 1, nom, periode: p === null ? String(g('periode') ?? '').trim() : String(Math.round(p)),
            periodicite: String(g('periodicite') ?? '').trim().toUpperCase().slice(0, 1),
            hp10: num(g('hp10')), hp007: num(g('hp007')), nth: num(g('nth')), nrp: num(g('nrp')),
            etat: String(g('etat') ?? '').trim(), numero: g('numero') === null ? '' : String(g('numero')).replace(/\.0+$/, ''), service: String(g('service') ?? '').trim() });
        }
        if (!best || lignes.length > best.lignes.length) best = { feuille: sh.name, entete: r + 1, manquantes, lignes };
        break;
      }
    }
    if (!best) return { erreur: "Aucune feuille ne contient les colonnes « Nom du dosimètre » et « Période de Port » : ce fichier n'est pas une extraction MonDosimètre.", lignes: [] };
    if (best.manquantes.length) best.erreur = 'Colonne(s) absente(s) de l\'extraction : ' + best.manquantes.join(', ') + '.';
    return best;
  }

  /* ---------- calcul d'une période ----------
     inst : { nom, ld_gamma, inc_gamma, ld_neutron, inc_neutron, bdf, service }
     points : points de l'installation (périodicité choisie), dans l'ordre d'envoi
     Gamma brut (µSv) : Hp(10) nulle → LD gamma ; sinon
        mensuel     : Hp(10) × 1000 + BDF × jours / 30                    (arrondi à 0,01)
        trimestriel : Hp(10) × 1000 × jours / 90 + BDF × jours / 30       (arrondi à 0,01)
     Neutrons brut (µSv) : Nth + Nrp nulle → LD neutron ; sinon (Nth + Nrp) × 1000
     Inférieure LD : VRAI si la valeur est inférieure ou égale à la LD (les macros ne testaient que l'égalité)
     Code-barre : colonne « paire » si le mois déclaré est pair, sinon « impaire » */
  /* limite de zonage applicable à un point : zones = { unite: 'dose' | 'debit', M: {ZNR…}, T: {ZNR…}, debit: {ZNR…} }
     dose : µSv sur la période (valeur mensuelle ou trimestrielle) ; debit : µSv/h moyen = total / (jours × 24) */
  function limiteZone(zones, per, zonage) {
    zonage = zoneCle(zonage);
    if (!zones || !zonage || !ZONES.includes(zonage)) return null;
    const lire = o => { o = o || {}; return num(o[zonage] ?? (zonage === 'ZCJ' ? o.ZVJ : null)); };
    const v = zones.unite === 'debit' ? lire(zones.debit) : lire(zones[per]);
    return v === null ? null : { valeur: v, unite: zones.unite === 'debit' ? 'µSv/h' : 'µSv' };
  }
  function calculer({ inst, points, per, annee, n, pose, retrait, extraction, seuils, zones }) {
    inst = inst || {};
    const P = { ldG: num(inst.ld_gamma) ?? 50, incG: num(inst.inc_gamma) ?? 10, ldN: num(inst.ld_neutron) ?? 100, incN: num(inst.inc_neutron) ?? 10, bdf: num(inst.bdf) ?? 0 };
    const code = codeMonDosimetre(per, annee, n), mois = moisSara(per, n);
    const alertes = [];
    const ajoute = (niveau, texte) => alertes.push({ niveau, texte });
    const poseI = dateIso(pose), retraitI = dateIso(retrait);
    const j = jours(poseI, retraitI);
    if (!poseI) ajoute('bad', 'Date de pose non renseignée pour cette période.');
    if (!retraitI) ajoute('bad', 'Date de retrait non renseignée pour cette période.');
    if (j !== null && j <= 0) ajoute('bad', `La date de retrait (${dateFr(retraitI)}) n'est pas postérieure à la date de pose (${dateFr(poseI)}).`);
    else if (j !== null && (j < DUREE[per][0] || j > DUREE[per][1])) ajoute('warn', `Durée d'exposition inhabituelle : ${j} jours entre la pose et le retrait.`);
    const bdfPro = j === null ? null : j * P.bdf / 30;

    const L = (extraction && extraction.lignes) || [];
    const serv = norm(inst.service);
    const dePeriode = L.filter(r => r.periode === code && (!serv || !r.service || norm(r.service) === serv));
    const pts = (points || []).filter(p => p.periodicite === per && p.actif !== false && p.actif !== 0 && String(p.libelle || '').trim());
    const connus = new Set(pts.map(p => cle(p.libelle)));
    let id = 0;
    const lignes = pts.map(p => {
      const k = cle(p.libelle);
      const cb = mois % 2 === 0 ? p.cb_paire : p.cb_impaire;
      const base = { point_id: p.id, libelle: p.libelle, nom: p.nom || '', groupe: p.groupe || '', zonage: zoneCle(p.zonage), codeBarre: cb === null || cb === undefined ? '' : String(cb).replace(/\.0+$/, ''),
        pose: poseI, retrait: retraitI, mesure: retraitI, incG: P.incG, ldG: P.ldG, incN: P.incN, ldN: P.ldN, unite: UNITE };
      const tous = dePeriode.filter(r => cle(r.nom) === k);
      const C = tous.filter(r => !r.periodicite || r.periodicite === per);
      if (!C.length) {
        const autre = tous.find(r => r.periodicite && r.periodicite !== per);
        return Object.assign(base, { statut: 'absent', message: autre ? `présent dans l'extraction en périodicité « ${autre.periodicite} » et non « ${per} »` : `absent de l'extraction pour la période ${code}` });
      }
      if (C.length > 1) return Object.assign(base, { statut: 'doublon', message: `${C.length} lignes dans l'extraction pour la période ${code} (lignes ${C.map(r => r.ligne).join(', ')})` });
      const r = C[0];
      Object.assign(base, { numero: r.numero, etat: r.etat, hp10: r.hp10, hp007: r.hp007, nth: r.nth, nrp: r.nrp, ligneSource: r.ligne });
      if (r.hp10 === null || r.nth === null || r.nrp === null) return Object.assign(base, { statut: 'non_analyse', message: `dose non disponible (état « ${r.etat || '?'} »)` });
      if (!base.codeBarre) return Object.assign(base, { statut: 'sans_cb', message: `code-barre ${mois % 2 === 0 ? 'pair' : 'impair'} non renseigné pour ce point` });
      let gamma;
      if (r.hp10 === 0) gamma = P.ldG;
      else if (bdfPro === null) gamma = null;
      else gamma = arrondi(per === 'T' ? r.hp10 * 1000 * j / 90 + bdfPro : r.hp10 * 1000 + bdfPro, 2);
      const sn = r.nth + r.nrp;
      const neutron = sn === 0 ? P.ldN : arrondi(sn * 1000, 6);
      if (gamma === null) return Object.assign(base, { statut: 'dates', message: 'dates de pose et de retrait nécessaires au calcul' });
      return Object.assign(base, { statut: 'ok', id: ++id, gamma, infG: gamma <= P.ldG ? 'VRAI' : 'FAUX', neutron, infN: neutron <= P.ldN ? 'VRAI' : 'FAUX' });
    });
    /* seuils d'alerte (Configuration → Alertes) : valeur brute strictement supérieure au seuil */
    const SG = num(seuils && seuils.gamma), SN = num(seuils && seuils.neutron);
    for (const l of lignes) if (l.statut === 'ok') { l.alerteG = SG !== null && l.gamma > SG; l.alerteN = SN !== null && l.neutron > SN; }
    const depG = lignes.filter(l => l.alerteG), depN = lignes.filter(l => l.alerteN);
    const fmt = x => String(x).replace('.', ',');
    /* limite de zonage : total gamma + neutrons de chaque point comparé à la limite de sa zone (strictement supérieur) */
    for (const l of lignes) if (l.statut === 'ok') {
      l.total = arrondi(l.gamma + l.neutron, 2);
      const lim = limiteZone(zones, per, l.zonage);
      if (!lim) { l.alerteZ = false; continue; }
      const v = lim.unite === 'µSv/h' ? (j > 0 ? arrondi(l.total / (j * 24), 4) : null) : l.total;
      l.alerteZ = v !== null && v > lim.valeur;
      if (l.alerteZ) Object.assign(l, { valeurZ: v, limiteZ: lim.valeur, uniteZ: lim.unite });
    }
    const depZ = lignes.filter(l => l.alerteZ);
    if (depZ.length) ajoute('bad', `⚠ Limite de zonage dépassée (total gamma + neutrons) : ${depZ.map(l => `${l.libelle} (${l.zonage}) = ${fmt(l.valeurZ)} ${l.uniteZ} > ${fmt(l.limiteZ)} ${l.uniteZ}`).join(' ; ')}.`);
    if (depG.length) ajoute('bad', `⚠ Seuil d'alerte gamma (${fmt(SG)} µSv) dépassé : ${depG.map(l => `${l.libelle} = ${fmt(l.gamma)} µSv`).join(' ; ')}.`);
    if (depN.length) ajoute('bad', `⚠ Seuil d'alerte neutrons (${fmt(SN)} µSv) dépassé : ${depN.map(l => `${l.libelle} = ${fmt(l.neutron)} µSv`).join(' ; ')}.`);
    const nb = s => lignes.filter(l => l.statut === s).length;
    if (!dePeriode.length) ajoute('bad', `L'extraction ne contient aucun dosimètre pour la période ${code}${serv ? ' et le service « ' + inst.service + ' »' : ''}.`);
    if (nb('absent')) ajoute('bad', `${nb('absent')} point(s) absent(s) de l'extraction.`);
    if (nb('doublon')) ajoute('bad', `${nb('doublon')} point(s) en double dans l'extraction.`);
    if (nb('non_analyse')) ajoute('bad', `${nb('non_analyse')} dosimètre(s) non encore analysé(s) par l'IRSN.`);
    if (nb('sans_cb')) ajoute('bad', `${nb('sans_cb')} point(s) sans code-barre SARA.`);
    const autres = dePeriode.filter(r => !connus.has(cle(r.nom)) && (!r.periodicite || r.periodicite === per));
    const temoins = autres.filter(r => /^TEMOIN/i.test(r.nom)), ambs = autres.filter(r => /^AMB/i.test(r.nom)), inconnus = autres.filter(r => !/^(TEMOIN|AMB)/i.test(r.nom));
    for (const t of temoins) ajoute('info', `Témoin ${t.nom} : Hp(10) ${t.hp10 ?? '—'} mSv, neutrons ${t.nth === null || t.nrp === null ? '—' : arrondi(t.nth + t.nrp, 6)} mSv (non transmis à SARA).`);
    if (ambs.length) ajoute('info', `${ambs.length} dosimètre(s) « AMB… » ignoré(s), comme dans l'ancien classeur.`);
    if (inconnus.length) ajoute('warn', `${inconnus.length} dosimètre(s) de l'extraction ne correspondent à aucun point de mesure : ${inconnus.slice(0, 12).map(r => r.nom).join(', ')}${inconnus.length > 12 ? '…' : ''}.`);
    return { code, mois, jours: j, bdfPro: bdfPro === null ? null : arrondi(bdfPro, 4), parametres: P, lignes, alertes,
      depassements: depG.map(l => ({ libelle: l.libelle, nom: l.nom, grandeur: 'gamma', valeur: l.gamma, seuil: SG, unite: 'µSv' }))
        .concat(depN.map(l => ({ libelle: l.libelle, nom: l.nom, grandeur: 'neutrons', valeur: l.neutron, seuil: SN, unite: 'µSv' })))
        .concat(depZ.map(l => ({ libelle: l.libelle, nom: l.nom, grandeur: `total γ + n · ${l.zonage}`, valeur: l.valeurZ, seuil: l.limiteZ, unite: l.uniteZ }))) };
  }

  /* ---------- fichier XML SARA (Export_SARA) ----------
     même structure et même mise en forme que le fichier produit par MSXML : tabulation avant chaque élément,
     retour à la ligne (CRLF) après ; nombres décimaux avec le séparateur choisi (virgule sous Windows français) */
  const escXml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
  function nombre(v, dec) { if (v === null || v === undefined || v === '') return ''; const s = String(v); return dec === '.' ? s : s.replace('.', dec || ','); }
  function genererXml({ lignes, annee, mois, nomApp, email, decimale }) {
    const CRLF = '\r\n';
    const el = (k, v) => '\t' + `<${k}>${escXml(v)}</${k}>` + CRLF;
    let x = '<?xml version="1.0" encoding="UTF-8"?>' + CRLF + '<SARA_XML>' + CRLF;
    x += el('NomApp', nomApp || 'VERTUOSE') + el('Email', email || '') + el('Annee', annee) + el('Mois', mois);
    for (const l of lignes) {
      x += '<ID_MESURE>' + CRLF
        + el('TypeDispositif', 'Dosimetre') + el('NumeroIdMesure', l.id)
        + el('DateMesure', l.mesure) + el('DatePose', l.pose) + el('DatePrelevement', l.retrait)
        + el('CodeBarre', l.codeBarre)
        + el('MesureBruteGamma', nombre(l.gamma, decimale)) + el('IncertitudeGamma', nombre(l.incG, decimale)) + el('InferieureGamma', l.infG) + el('LDGamma', nombre(l.ldG, decimale))
        + el('MesureBruteNeutron', nombre(l.neutron, decimale)) + el('IncertitudeNeutron', nombre(l.incN, decimale)) + el('InferieureNeutron', l.infN) + el('LDNeutron', nombre(l.ldN, decimale))
        + el('Unite', l.unite || UNITE)
        + '</ID_MESURE>';
    }
    return x + CRLF + '</SARA_XML>' + CRLF;
  }
  const nomFichier = (inst, per, annee, mois, ext) => `Dosi-Ambiance-${PERIODICITES[per]}-${String(inst || 'INST').replace(/[^A-Za-z0-9_-]+/g, '_')}-${annee}-${mois}.${ext || 'xml'}`;

  /* ---------- reprise d'un ancien classeur (feuille Feuil1) ----------
     A : « Mois » / « Trimestre » · B : libellé · C : code-barre pair · D : impair · E, F : dosimètre gamma / neutron
     H : période (date du 1er du mois ou « T01/2026 ») · I : pose · J : retrait (lecture)
     L1:M5 : seuil gamma RPL, incertitude gamma, seuil neutron RPL, incertitude neutron, Bdf */
  const SEUILS = { 'seuil gamma rpl': 'ld_gamma', 'incertitude gamma': 'inc_gamma', 'seuil neutron rpl': 'ld_neutron', 'incertitude neutron': 'inc_neutron', 'bdf': 'bdf' };
  const oui = v => v === true || /^(vrai|true|oui|1|x)$/i.test(String(v ?? '').trim());
  function lireClasseur(sheets, nomFichierSource) {
    const sh = (sheets || []).find(s => { const h = ((s.rows || [])[0] || []).map(norm); return h[0] === 'periode' && h[1] === 'libelle'; });
    if (!sh) return { erreur: "Feuille de configuration introuvable (colonnes « Période » et « Libellé » en A1:B1, feuille Feuil1 de l'ancien classeur)." };
    const rows = sh.rows, inst = {}, points = [], periodes = [], pers = new Set();
    for (const r of rows.slice(0, 12)) { const k = SEUILS[norm(r[11])]; if (k && num(r[12]) !== null) inst[k] = num(r[12]); }
    const m = /XML-([A-Za-z0-9]+)-(Mensuel|Trimestriel)/i.exec(nomFichierSource || '');
    if (m) inst.nom = m[1].toUpperCase();
    rows.slice(1).forEach((r, i) => {
      const t = norm(r[0]), per = t === 'mois' ? 'M' : t === 'trimestre' ? 'T' : null;
      if (per && String(r[1] ?? '').trim()) {
        pers.add(per);
        points.push({ periodicite: per, libelle: String(r[1]).trim(), cb_paire: r[2] === null ? '' : String(r[2]).replace(/\.0+$/, ''), cb_impaire: r[3] === null ? '' : String(r[3]).replace(/\.0+$/, ''),
          gamma: r[4] === null ? true : oui(r[4]), neutron: r[5] === null ? true : oui(r[5]), ordre: points.length + 1, actif: true });
      }
      const h = r[7]; if (h === null || h === undefined || h === '') return;
      let id = null;
      const tq = /^T0?([1-4])\/(\d{4})$/i.exec(String(h).trim());
      if (tq) id = periode('T', +tq[2], +tq[1]);
      else { const d = dateIso(h); if (d) id = d.slice(0, 7); }
      if (id) periodes.push({ periodicite: tq ? 'T' : 'M', periode: id, pose: dateIso(r[8]), retrait: dateIso(r[9]) });
    });
    if (!points.length) return { erreur: 'Aucun point de mesure (lignes « Mois » ou « Trimestre » en colonne A).' };
    return { feuille: sh.name, installation: inst, points, periodes, periodicites: [...pers] };
  }

  /* ---------- calendrier importé d'un fichier Excel (dates de pose / retrait depuis le début) ----------
     colonnes reconnues par leur titre : Périodicité (facultative), Période, Pose, Retrait (ou Lecture) ;
     ou feuille Feuil1 d'un ancien classeur (colonnes H, I, J).
     Période acceptée : 03/2026, 01/03/2026 (date), mars 2026, 2026-03, 202603, T1 2026, T01/2026, 2026-T1 */
  const perDe = v => { const t = norm(v); if (/^(m|mois|mensuel(le)?)$/.test(t)) return 'M'; if (/^(t|trim|trimestre|trimestriel(le)?)$/.test(t)) return 'T'; return null; };
  function lirePeriode(v, per) {
    if (v === null || v === undefined || v === '') return null;
    const vers = (p, an, mois) => p === 'T' ? periode('T', an, Math.ceil(mois / 3)) : periode('M', an, mois);
    if (typeof v === 'number' && v >= 190001 && v <= 299912 && Number.isInteger(v)) v = String(v);
    const s = String(v).trim();
    let m = /^T\s*0?([1-4])\s*[/ -]?\s*(\d{4})$/i.exec(s) || /^(\d{4})\s*-\s*T([1-4])$/i.exec(s);
    if (m) return /^T/i.test(s) ? periode('T', +m[2], +m[1]) : periode('T', +m[1], +m[2]);
    m = /^(\d{4})(\d{2})$/.exec(s);                                   // code MonDosimètre : année + mois, ou année + n° du trimestre
    if (m) { const n = +m[2]; if (per === 'T') return n >= 1 && n <= 4 ? periode('T', +m[1], n) : null; return n >= 1 && n <= 12 ? periode('M', +m[1], n) : null; }
    m = /^(\d{4})-(\d{1,2})$/.exec(s) || /^(\d{1,2})[/.-](\d{4})$/.exec(s);
    if (m) { const an = s.indexOf('-') === 4 ? +m[1] : +m[2], mo = s.indexOf('-') === 4 ? +m[2] : +m[1]; return mo >= 1 && mo <= 12 ? vers(per, an, mo) : null; }
    m = /^([a-zéû.]+)\s*[ -]\s*(\d{4})$/i.exec(s);
    if (m) { const k = norm(m[1]).replace(/\s/g, ''); const i = k.length >= 3 ? MOIS.findIndex(x => norm(x).startsWith(k)) : -1; if (i >= 0) return vers(per, +m[2], i + 1); }
    const d = dateIso(v);
    return d ? vers(per, +d.slice(0, 4), +d.slice(5, 7)) : null;
  }
  const COLS_CAL = { periodicite: ['periodicite', 'type', 'frequence'], periode: ['periode', 'mois', 'trimestre', 'periode de port'],
    pose: ['pose', 'date de pose', 'date pose'], retrait: ['retrait', 'date de retrait', 'date retrait', 'lecture', 'date de lecture', 'depose', 'date de depose'] };
  function lireCalendrier(sheets, perDefaut) {
    const vieux = lireClasseur(sheets);
    if (!vieux.erreur && vieux.periodes.length) return { feuille: vieux.feuille, periodes: vieux.periodes.map(p => Object.assign({ ligne: null }, p)), erreurs: [] };
    for (const sh of sheets || []) {
      const rows = sh.rows || [];
      for (let r = 0; r < Math.min(10, rows.length); r++) {
        const H = (rows[r] || []).map(norm), idx = {};
        for (const [k, noms] of Object.entries(COLS_CAL)) { const i = H.findIndex(h => noms.includes(h)); if (i >= 0) idx[k] = i; }
        if (idx.periode === undefined || (idx.pose === undefined && idx.retrait === undefined)) continue;
        const res = { feuille: sh.name, periodes: [], erreurs: [] }, vus = new Map();
        for (let i = r + 1; i < rows.length; i++) {
          const row = rows[i] || [], g = k => idx[k] === undefined ? null : row[idx[k]];
          if ([g('periode'), g('pose'), g('retrait')].every(x => x === null || x === undefined || String(x).trim() === '')) continue;
          const per = perDe(g('periodicite')) || (/^\s*T\s*0?[1-4]|^\d{4}\s*-\s*T/i.test(String(g('periode') ?? '')) ? 'T' : perDefaut || 'M');
          const id = lirePeriode(g('periode'), per), pose = dateIso(g('pose')), retrait = dateIso(g('retrait'));
          const err = t => res.erreurs.push({ ligne: i + 1, texte: t });
          if (!id) { err(`période « ${g('periode') ?? ''} » non reconnue`); continue; }
          if (g('pose') !== null && g('pose') !== '' && !pose) { err(`date de pose « ${g('pose')} » non reconnue`); continue; }
          if (g('retrait') !== null && g('retrait') !== '' && !retrait) { err(`date de retrait « ${g('retrait')} » non reconnue`); continue; }
          if (pose && retrait && jours(pose, retrait) <= 0) { err(`${libelle(id)} : retrait (${dateFr(retrait)}) pas après la pose (${dateFr(pose)})`); continue; }
          const k = per + id;
          if (vus.has(k)) { err(`${libelle(id)} en double (ligne ${vus.get(k).ligne} remplacée)`); res.periodes.splice(res.periodes.indexOf(vus.get(k)), 1); }
          const o = { ligne: i + 1, periodicite: per, periode: id, pose, retrait };
          vus.set(k, o); res.periodes.push(o);
        }
        res.periodes.sort((a, b) => a.periodicite.localeCompare(b.periodicite) || a.periode.localeCompare(b.periode));
        return res;
      }
    }
    return { erreur: "Colonnes non trouvées : il faut au moins « Période » et « Pose » ou « Retrait » (titres en première ligne), ou la feuille Feuil1 d'un ancien classeur.", periodes: [], erreurs: [] };
  }
  /* période en cours d'année : de l'année courante, ou dont le retrait tombe dans l'année (décembre traité en janvier) */
  const deLAnnee = (p, annee) => { const d = decoder(p.periode); return !!d && (d.annee >= annee || String(p.retrait || '') >= annee + '-01-01'); };

  /* ---------- graphique de l'accueil : résultats transmis sur 12 mois glissants ----------
     mensuel : les 12 mois jusqu'au mois de « aujourdhui » ; trimestriel : les 4 trimestres jusqu'au trimestre en cours.
     Par période : maximum gamma et neutrons parmi les points transmis (avec le point concerné), ou valeurs d'un point choisi. */
  function fenetre(per, aujourdhui) {
    const d = dateIso(aujourdhui || new Date()), a = +d.slice(0, 4), m = +d.slice(5, 7);
    const L = [];
    if (per === 'T') { let q = Math.ceil(m / 3), y = a; for (let i = 0; i < 4; i++) { L.unshift(periode('T', y, q)); if (--q === 0) { q = 4; y--; } } }
    else { let mm = m, y = a; for (let i = 0; i < 12; i++) { L.unshift(periode('M', y, mm)); if (--mm === 0) { mm = 12; y--; } } }
    return L;
  }
  /* filtre : identifiant d'un point, ou liste d'identifiants (groupe de points), ou rien (tous les points) */
  function serieGraphe(traitements, per, aujourdhui, filtre) {
    const garde = !filtre ? () => true : Array.isArray(filtre) ? (s => id => s.has(id))(new Set(filtre)) : id => id === filtre;
    return fenetre(per, aujourdhui).map(pid => {
      const t = (traitements || []).find(x => x.periodicite === per && x.periode === pid && x.xml_nom);
      const o = { periode: pid, libelle: libelle(pid), transmis: !!t, gamma: null, neutron: null, pointG: '', pointN: '', alerteG: false, alerteN: false, alerteZ: false };
      if (!t) return o;
      const L = (t.lignes || []).filter(l => l.statut === 'ok' && !l.exclu && garde(l.point_id));
      if (!L.length) return o;
      const mg = L.reduce((a, b) => (b.gamma > a.gamma ? b : a)), mn = L.reduce((a, b) => (b.neutron > a.neutron ? b : a));
      return Object.assign(o, { gamma: mg.gamma, pointG: mg.libelle, neutron: mn.neutron, pointN: mn.libelle, alerteG: L.some(l => l.alerteG), alerteN: L.some(l => l.alerteN), alerteZ: L.some(l => l.alerteZ), pointsZ: L.filter(l => l.alerteZ).map(l => l.libelle), n: L.length });
    });
  }

  /* ---------- import Excel des points de mesure ----------
     colonnes (titres en première ligne) : Installation, Secteur, Pièce, Zonage radioprotection, Période, Libellé,
     Dosimètre Gamma, Dosimètre Neutron, Code Barre Paire, Code Barre Impaire, Durée de présence du TS hebdo (h) */
  /* « M 2-18 - Mur extérieur Sud » → code « M 2-18 », nom « Mur extérieur Sud » ; « M1-8-P23A - Porte » → « P23A - Porte » */
  function nomDepuisLibelle(lib) {
    const s = String(lib ?? '').trim();
    const m = /^([A-Za-z]{1,4})\s*(\d+)\s*-\s*(\d+)(?=\s|-|$)\s*-?\s*(.*)$/.exec(s);
    if (!m) return { code: null, nom: s };
    return { code: `${m[1].toUpperCase()} ${m[2]}-${m[3]}`, nom: m[4].trim() };
  }
  const cleCode = s => String(s ?? '').replace(/\s+/g, '').toUpperCase();
  function zonageDe(v) {
    const t = norm(v), c = t.replace(/\s/g, '').toUpperCase();
    if (!t) return null;
    if (ZONES.includes(zoneCle(c))) return zoneCle(c);
    if (/non regl/.test(t)) return 'ZNR';
    if (/surveill/.test(t)) return 'ZS';
    if (/verte/.test(t)) return 'ZCV';
    if (/jaune/.test(t)) return 'ZCJ';
    return undefined;     // valeur non reconnue
  }
  const COLS_PTS = { installation: ['installation'], secteur: ['secteur'], piece: ['piece'], zonage: ['zonage radioprotection', 'zonage rp', 'zonage'],
    periodicite: ['periode', 'periodicite'], libelle: ['libelle'], gamma: ['dosimetre gamma', 'gamma'], neutron: ['dosimetre neutron', 'neutron', 'neutrons'],
    cb_paire: ['code barre paire', 'code barre pair', 'cb paire'], cb_impaire: ['code barre impaire', 'code barre impair', 'cb impaire'],
    duree: ['duree de presence du ts hebdo h', 'duree de presence du ts hebdo', 'duree de presence'] };
  function lirePointsExcel(sheets) {
    for (const sh of sheets || []) {
      const rows = sh.rows || [];
      for (let r = 0; r < Math.min(10, rows.length); r++) {
        const H = (rows[r] || []).map(norm), idx = {};
        for (const [k, noms] of Object.entries(COLS_PTS)) { const i = H.findIndex(h => noms.includes(h)); if (i >= 0) idx[k] = i; }
        if (idx.libelle === undefined || Object.keys(idx).length < 3) continue;
        const res = { feuille: sh.name, lignes: [], erreurs: [] };
        const texte = v => v === null || v === undefined ? '' : String(v).replace(/\.0+$/, '').trim();
        for (let i = r + 1; i < rows.length; i++) {
          const row = rows[i] || [], g = k => idx[k] === undefined ? null : row[idx[k]];
          const libelle = texte(g('libelle')); if (!libelle) continue;
          const err = t => res.erreurs.push({ ligne: i + 1, texte: `${libelle} : ${t}` });
          const { code, nom } = nomDepuisLibelle(libelle);
          const z = zonageDe(g('zonage'));
          if (z === undefined) err(`zonage « ${texte(g('zonage'))} » non reconnu (ZNR, ZS, ZCV, ZCJ) : non mis à jour`);
          const perTxt = texte(g('periodicite')), per = perDe(perTxt);
          if (perTxt && !per) err(`période « ${perTxt} » non reconnue (Mois / Trimestre)`);
          const bool = v => texte(v) === '' ? null : oui(v);
          res.lignes.push({ ligne: i + 1, installation: texte(g('installation')).toUpperCase(), secteur: texte(g('secteur')), piece: texte(g('piece')),
            zonage: z || null, periodicite: per, libelle, code, nom, gamma: bool(g('gamma')), neutron: bool(g('neutron')),
            cb_paire: texte(g('cb_paire')), cb_impaire: texte(g('cb_impaire')), duree: num(g('duree')) });
        }
        return res;
      }
    }
    return { erreur: "Colonnes non trouvées : il faut au moins « Libellé » et deux autres colonnes (Installation, Zonage radioprotection, Période, Code Barre Paire…), titres en première ligne.", lignes: [], erreurs: [] };
  }
  /* rapprochement avec les points de l'application : même installation (si renseignée), même périodicité (si renseignée),
     libellé MonDosimètre = code du libellé Excel (espaces ignorés), ou libellé complet.
     Champs mis à jour : nom, zonage, codes-barres pair / impair, gamma, neutron ; une cellule vide ne change rien. */
  function rapprocherPoints(lignes, points, installations, instDefaut) {
    const plan = { maj: [], identiques: [], introuvables: [], ambigus: [], autresInstallations: [] };
    const instNom = id => ((installations || []).find(x => x.id === id) || {}).nom;
    for (const l of lignes || []) {
      const inst = l.installation ? (installations || []).find(x => String(x.nom).toUpperCase() === l.installation) : (installations || []).find(x => x.id === instDefaut);
      if (!inst) { plan.autresInstallations.push(l); continue; }
      const cands = (points || []).filter(p => p.installation_id === inst.id && (!l.periodicite || p.periodicite === l.periodicite)
        && ((l.code && cleCode(p.libelle) === cleCode(l.code)) || cleCode(p.libelle) === cleCode(l.libelle)));
      if (!cands.length) { plan.introuvables.push(Object.assign({ installation_id: inst.id }, l)); continue; }
      if (cands.length > 1) { plan.ambigus.push(l); continue; }
      const p = cands[0], patch = {};
      const pose = (k, v) => { if (v === null || v === undefined || v === '') return; const a = p[k] === undefined ? null : p[k]; const egal = typeof v === 'boolean' ? (a !== false && a !== 0 && a !== null) === v && a !== null : String(a ?? '') === String(v); if (!egal) patch[k] = v; };
      pose('nom', l.nom); pose('zonage', l.zonage); pose('cb_paire', l.cb_paire); pose('cb_impaire', l.cb_impaire); pose('gamma', l.gamma); pose('neutron', l.neutron);
      (Object.keys(patch).length ? plan.maj : plan.identiques).push({ point: p, ligne: l, patch, installation: instNom(p.installation_id) });
    }
    return plan;
  }

  const Dosi = { MOIS, PERIODICITES, UNITE, ZONES, zoneCle, limiteZone, DUREE, num, norm, cle, arrondi, dateIso, dateFr, jours, periode, decoder, codeMonDosimetre, moisSara, libelle, suivante,
    lireExtraction, calculer, genererXml, nomFichier, lireClasseur, lirePeriode, lireCalendrier, deLAnnee, fenetre, serieGraphe, nomDepuisLibelle, zonageDe, lirePointsExcel, rapprocherPoints };
  if (typeof module !== 'undefined' && module.exports) module.exports = Dosi; else root.Dosi = Dosi;
})(typeof window !== 'undefined' ? window : globalThis);
