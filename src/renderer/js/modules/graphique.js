/* Encart de l'accueil : résultats dosimétriques transmis sur 12 mois glissants (mensuel) ou 4 trimestres (trimestriel).
   Une courbe gamma et une courbe neutrons (µSv, une seule échelle) : maximum des points de chaque période, ou un point choisi.
   « Afficher les limites » : LD gamma / neutrons de l'installation et seuils d'alerte (Configuration → Alertes).
   SVG dessiné ici (pas de bibliothèque : la page n'en charge aucune), infobulle au survol, clic = détail du traitement. */
'use strict';
const Graphique = {
  etat: (() => { try { return Object.assign({ per: 'M', limites: true, point: '' }, JSON.parse(localStorage.getItem('dosi_graphique') || '{}')); } catch (e) { return { per: 'M', limites: true, point: '' }; } })(),
  memoriser() { try { localStorage.setItem('dosi_graphique', JSON.stringify(this.etat)); } catch (e) { /* stockage indisponible */ } },
  COUL: { g: '#257de0', n: '#f47230' },      // couleurs de série 1 et 2 de la palette validée (bleu, orange)

  html() {
    const e = this.etat;
    return `<div class="card graph" id="graph">
      <div class="graph-tete"><h3 style="margin:0">Résultats · 12 mois glissants</h3><span id="gr-bdg"></span></div>
      <div class="bar graph-filtres">
        <div class="seg" id="gr-per"><button data-v="M" data-ro-ok="1" class="${e.per === 'M' ? 'on' : ''}">Mensuel</button><button data-v="T" data-ro-ok="1" class="${e.per === 'T' ? 'on' : ''}">Trimestriel</button></div>
        <label class="chk"><input type="checkbox" id="gr-lim" ${e.limites ? 'checked' : ''}> Afficher les limites</label>
        <select id="gr-pt" data-kb="none" style="max-width:280px;min-width:240px"></select></div>
      <div class="graph-leg" id="gr-leg"></div>
      <div class="graph-zone" id="gr-zone" style="height:262px"></div>
      <div class="graph-bulle" id="gr-bulle" hidden></div>
    </div>`;
  },

  async monter(racine, inst, traitements) {
    const el = $('#graph', racine); if (!el) return;
    const alertes = await api.getParam('alertes', {}) || {};
    const peindre = () => this.dessiner(el, inst, traitements, alertes);
    $$('#gr-per button', el).forEach(b => b.onclick = () => { this.etat.per = b.dataset.v; this.etat.point = ''; this.memoriser(); $$('#gr-per button', el).forEach(x => x.classList.toggle('on', x === b)); peindre(); });
    $('#gr-lim', el).onchange = e => { this.etat.limites = e.target.checked; this.memoriser(); peindre(); };
    $('#gr-pt', el).onchange = e => { this.etat.point = e.target.value; this.memoriser(); peindre(); };
    peindre();
    // redessin seulement quand la largeur change vraiment (sinon le dessin, qui change la hauteur, se relancerait sans fin)
    let t = null, l0 = $('#gr-zone', el).clientWidth;
    new ResizeObserver(() => { const l = $('#gr-zone', el).clientWidth; if (Math.abs(l - l0) < 4) return; l0 = l; clearTimeout(t); t = setTimeout(peindre, 120); }).observe($('#gr-zone', el));
  },

  dessiner(el, inst, traitements, alertes) {
    const e = this.etat, per = e.per, zone = $('#gr-zone', el), bulle = $('#gr-bulle', el);
    if (!inst) { zone.innerHTML = '<div class="empty">Aucune installation.</div>'; return; }
    const pts = Ref.pointsDe(inst.id, per);
    // sélection : tous les points (maximum), un groupe (maximum du groupe, valeur « g:nom ») ou un point (identifiant)
    const groupes = [...new Set(pts.map(p => p.groupe).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
    const nomPt = p => p.nom ? `${p.nom} (${p.libelle})` : p.libelle;
    if (e.point && !(e.point.startsWith('g:') ? groupes.includes(e.point.slice(2)) : pts.some(p => p.id === e.point))) e.point = '';
    $('#gr-pt', el).innerHTML = `<option value="">Maximum (tous les points)</option>`
      + (groupes.length ? `<optgroup label="Groupes">${groupes.map(g => `<option value="g:${esc(g)}" ${e.point === 'g:' + g ? 'selected' : ''}>Groupe ${esc(g)} (${pts.filter(p => p.groupe === g).length} points)</option>`).join('')}</optgroup>` : '')
      + `<optgroup label="Points">${pts.map(p => `<option value="${esc(p.id)}" ${p.id === e.point ? 'selected' : ''}>${esc(nomPt(p))}${p.zonage ? ' · ' + esc(Dosi.zoneCle(p.zonage)) : ''}</option>`).join('')}</optgroup>`;
    const grp = e.point.startsWith('g:') ? e.point.slice(2) : '';
    const filtre = grp ? pts.filter(p => p.groupe === grp).map(p => p.id) : (e.point || undefined);
    const mesT = traitements.filter(t => t.installation_id === inst.id);
    // seuils d'alerte : réappliqués aux valeurs enregistrées (un seuil réglé après coup marque aussi les périodes passées)
    const S = (alertes || {})[per] || {}, sG = Dosi.num(S.gamma), sN = Dosi.num(S.neutron);
    const data = Dosi.serieGraphe(mesT, per, new Date(), filtre)
      .map(d => Object.assign(d, { alerteG: sG !== null && d.gamma !== null && d.gamma > sG, alerteN: sN !== null && d.neutron !== null && d.neutron > sN }));
    const nbAl = data.filter(d => d.alerteG || d.alerteN || d.alerteZ).length;
    $('#gr-bdg', el).innerHTML = nbAl ? `<span class="badge b-bad">⚠ ${nbAl} période(s) avec alerte</span>` : '';
    const sel = pts.find(p => p.id === e.point);
    const nomL = lib => { const p = pts.find(x => x.libelle === lib); return p && p.nom ? p.nom : lib; };
    $('#gr-leg', el).innerHTML = `<span><i style="background:${this.COUL.g}"></i>Gamma brut${sel ? '' : ' (max.)'}</span><span><i style="background:${this.COUL.n}"></i>Neutrons brut${sel ? '' : ' (max.)'}</span><span class="muted">µSv${sel ? ' · ' + esc(nomPt(sel)) : grp ? ' · groupe ' + esc(grp) + ' (max.)' : ''}</span>`;
    if (!data.some(d => d.gamma !== null || d.neutron !== null)) {
      zone.innerHTML = `<div class="empty" style="padding:40px 10px">Aucun traitement ${per === 'T' ? 'trimestriel' : 'mensuel'} transmis sur ${per === 'T' ? 'les 4 derniers trimestres' : 'les 12 derniers mois'}.</div>`;
      return;
    }
    // limites affichées : LD de l'installation, seuils d'alerte
    const lim = [];
    if (e.limites) {
      const ldG = Dosi.num(inst.ld_gamma), ldN = Dosi.num(inst.ld_neutron);
      if (ldG !== null) lim.push({ v: ldG, c: this.COUL.g, t: 'LD γ ' + UI.fmt(ldG), tir: '5 4' });
      if (ldN !== null) lim.push({ v: ldN, c: this.COUL.n, t: 'LD n ' + UI.fmt(ldN), tir: '5 4' });
      if (sG !== null) lim.push({ v: sG, c: 'var(--bad)', t: 'Alerte γ ' + UI.fmt(sG), tir: '2 3', al: true });
      if (sN !== null) lim.push({ v: sN, c: 'var(--bad)', t: 'Alerte n ' + UI.fmt(sN), tir: '2 3', al: true });
    }
    const W = Math.max(320, zone.clientWidth || 600), H = 260, G = 44, D = 96, Ht = 14, B = 30;
    const vals = data.flatMap(d => [d.gamma, d.neutron]).filter(x => x !== null).concat(lim.map(l => l.v));
    const pas = (() => { const m = Math.max(1, ...vals) * 1.1, brut = m / 4, p10 = Math.pow(10, Math.floor(Math.log10(brut))); return [1, 2, 2.5, 5, 10].map(k => k * p10).find(k => k >= brut); })();
    const yMax = pas * Math.ceil(Math.max(1, ...vals) * 1.08 / pas);
    const X = i => G + (W - G - D) * (data.length === 1 ? 0.5 : i / (data.length - 1)), Y = v => Ht + (H - Ht - B) * (1 - v / yMax);
    const fmtX = id => { const d = Dosi.decoder(id); return d.per === 'T' ? `T${d.n} ${String(d.annee).slice(2)}` : (d.n === 1 || id === data[0].periode ? `${MOIS_COURTS[d.n - 1]} ${String(d.annee).slice(2)}` : MOIS_COURTS[d.n - 1]); };
    const trace = k => { let p = '', ouvert = false; data.forEach((d, i) => { if (d[k] === null) { ouvert = false; return; } p += (ouvert ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(d[k]).toFixed(1); ouvert = true; }); return p; };
    let svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Résultats dosimétriques ${per === 'T' ? 'trimestriels' : 'mensuels'} sur 12 mois glissants">`;
    for (let v = 0; v <= yMax + 1e-9; v += pas) svg += `<line x1="${G}" x2="${W - D}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)" stroke-width="1"/><text x="${G - 6}" y="${Y(v) + 4}" text-anchor="end" class="gt">${UI.fmt(v)}</text>`;
    data.forEach((d, i) => { svg += `<text x="${X(i)}" y="${H - 10}" text-anchor="middle" class="gt${d.transmis ? '' : ' gt-vide'}">${fmtX(d.periode)}</text>`; });
    // limites : trait pointillé + étiquette à droite (texte en encre de texte, pas en couleur de série)
    const occ = [];
    for (const l of lim.sort((a, b) => b.v - a.v)) {
      let ty = Y(l.v) + 4; while (occ.some(o => Math.abs(o - ty) < 12)) ty += 12; occ.push(ty);
      svg += `<line x1="${G}" x2="${W - D}" y1="${Y(l.v)}" y2="${Y(l.v)}" stroke="${l.c}" stroke-width="1.5" stroke-dasharray="${l.tir}"/><text x="${W - D + 6}" y="${ty}" class="gt${l.al ? ' gt-al' : ''}">${l.t}</text>`;
    }
    svg += `<path d="${trace('neutron')}" fill="none" stroke="${this.COUL.n}" stroke-width="2" stroke-linejoin="round"/><path d="${trace('gamma')}" fill="none" stroke="${this.COUL.g}" stroke-width="2" stroke-linejoin="round"/>`;
    data.forEach((d, i) => {
      for (const [k, c, a] of [['neutron', this.COUL.n, 'alerteN'], ['gamma', this.COUL.g, 'alerteG']]) {
        if (d[k] === null) continue;
        svg += `<circle cx="${X(i)}" cy="${Y(d[k])}" r="${d[a] ? 6 : 4.5}" fill="${c}" stroke="${d[a] ? 'var(--bad)' : 'var(--card)'}" stroke-width="${d[a] ? 2.5 : 2}"/>`;
        if (d[a]) svg += `<text x="${X(i)}" y="${Y(d[k]) - 10}" text-anchor="middle" class="gt gt-al">⚠</text>`;
      }
      // limite de zonage dépassée par un point de la sélection : ⚠ au-dessus du marqueur le plus haut
      if (d.alerteZ && !d.alerteG && !d.alerteN && d.gamma !== null) svg += `<text x="${X(i)}" y="${Y(Math.max(d.gamma, d.neutron ?? 0)) - 10}" text-anchor="middle" class="gt gt-al">⚠</text>`;
    });
    const larg = (W - G - D) / Math.max(1, data.length - 1);
    data.forEach((d, i) => { svg += `<rect class="gr-cible" data-i="${i}" x="${X(i) - larg / 2}" y="${Ht}" width="${larg}" height="${H - Ht - B}" fill="transparent" style="cursor:${d.traitement_id || d.transmis ? 'pointer' : 'default'}"/>`; });
    svg += '<line id="gr-repere" pointer-events="none" y1="' + Ht + '" y2="' + (H - B) + '" stroke="var(--muted)" stroke-width="1" visibility="hidden"/></svg>';
    zone.innerHTML = svg;
    const rep = $('#gr-repere', zone);
    const tid = d => (mesT.find(t => t.periodicite === per && t.periode === d.periode && t.xml_nom) || {}).id;
    $$('.gr-cible', zone).forEach(r => {
      const d = data[+r.dataset.i];
      r.onmouseenter = () => {
        rep.setAttribute('x1', X(+r.dataset.i)); rep.setAttribute('x2', X(+r.dataset.i)); rep.setAttribute('visibility', 'visible');
        bulle.innerHTML = `<b>${esc(Dosi.libelle(d.periode))}</b>` + (!d.transmis ? '<div class="muted">Pas de traitement transmis</div>'
          : `<div><i style="background:${this.COUL.g}"></i>Gamma ${UI.fmt(d.gamma)} µSv${sel ? '' : ` <span class="muted">· ${esc(nomL(d.pointG))}</span>`}${d.alerteG ? ' <b style="color:var(--bad)">⚠ seuil</b>' : ''}</div>
             <div><i style="background:${this.COUL.n}"></i>Neutrons ${UI.fmt(d.neutron)} µSv${sel ? '' : ` <span class="muted">· ${esc(nomL(d.pointN))}</span>`}${d.alerteN ? ' <b style="color:var(--bad)">⚠ seuil</b>' : ''}</div>
             ${d.alerteZ ? `<div><b style="color:var(--bad)">⚠ limite de zonage dépassée</b> <span class="muted">· ${esc(d.pointsZ.map(nomL).join(', '))}</span></div>` : ''}
             <div class="muted small">${d.n || 0} mesure(s) · cliquer pour le détail</div>`);
        bulle.hidden = false;
        const zr = zone.getBoundingClientRect(), er = el.getBoundingClientRect(), x = zr.left - er.left + X(+r.dataset.i) * zr.width / W;
        bulle.style.left = Math.min(Math.max(8, x + 12), el.clientWidth - bulle.offsetWidth - 8) + 'px';
        bulle.style.top = (zr.top - er.top + 18) + 'px';
      };
      r.onmouseleave = () => { bulle.hidden = true; rep.setAttribute('visibility', 'hidden'); };
      r.onclick = ev => { ev.stopPropagation(); const id = tid(d); if (id) App.go('historique', { id }); };
    });
  }
};
