/* Test de bout en bout de la récupération MonDosimètre contre un portail simulé (npm run test:md, sous xvfb).
   Le portail simulé reproduit ce qui compte pour l'automate : champs de connexion « Angular » (valeur prise
   seulement à l'événement input), favori + menu Appliquer, en-têtes d'étapes, liste des services avec recherche
   (overlay cdk), cases des années, carte « FORMAT XLSX » qui déclenche un téléchargement. */
'use strict';
const { app } = require('electron');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dosi-md-'));
app.setPath('userData', path.join(TMP, 'profil'));
app.on('window-all-closed', () => {});   // les fenêtres MonDosimètre se ferment entre deux essais
const FIXTURE = path.join(__dirname, 'fixtures', 'Extraction_MonDosimetre_synthetique.xlsx');
const ID = 'agent@cea.fr', MDP = 'Secret-123';
const journal = [];
let exportDemande = null, deconnexions = 0;

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>monDosimetre</title></head><body><app-root></app-root><script>
const ID=${JSON.stringify(ID)}, MDP=${JSON.stringify(MDP)};
const root=document.querySelector('app-root');
const st={step:1,fav:false,services:new Set(),annees:new Set()};
const SERVICES=['E0001-01-02 : SHFJ','E0001-01-03 : DSND','E0001-36-15 : AMBIANCES - OSIRIS - I84 - LPS','E0001-36-16 : AMBIANCES - AUTRE'];
const logged=()=>document.cookie.includes('auth=1');
function go(p){history.pushState({},'',p);render();}
function render(){
  const p=location.pathname;
  if(!logged()&&!p.endsWith('/account/login')){ root.innerHTML='<p>chargement…</p>'; return setTimeout(()=>{history.replaceState({},'','/portail/account/login');render();},500); }
  if(location.pathname.endsWith('/account/login')) return login();
  if(location.pathname.endsWith('/statistiques_m1legacy')) { root.innerHTML='<p>chargement</p>'; return setTimeout(generateur,900); }
  setTimeout(()=>{ root.innerHTML='<h1>Accueil</h1><p>DECOURTY</p><button mattooltip="Déconnexion"><span>power_settings_new</span></button>'; },300);
}
function login(){
  const v={email:'',password:''};
  root.innerHTML='<div class="cc"><button class="cc-dismiss" aria-label="dismiss cookie message">J\\'ai compris</button></div><form><input type="text" formcontrolname="email"><input type="password" formcontrolname="password"><div id="err"></div><button type="submit" class="btn btn-danger">CONNEXION</button></form>';
  root.querySelectorAll('input').forEach(i=>i.addEventListener('input',()=>{v[i.getAttribute('formcontrolname')]=i.value;}));
  root.querySelector('form').onsubmit=e=>{e.preventDefault();
    const err=root.querySelector('#err');
    if(!v.email||!v.password){err.innerHTML='<div class="invalid-feedback">Adresse e-mail requise</div>';return;}
    setTimeout(()=>{ if(v.email===ID&&v.password===MDP){document.cookie='auth=1;path=/';localStorage.setItem('jeton','abc');go('/portail/accueil');} else err.innerHTML='<div class="alert">Identifiant ou mot de passe incorrect</div>'; },400);
  };
}
function generateur(){
  const etapes=['Choix des données','Choix des filtres','Export du fichier'];
  root.innerHTML='<button mattooltip="Déconnexion"><span>power_settings_new</span></button><h1>GÉNÉRATEUR EXCEL</h1><div id="favs"><button><span>control_point</span></button><button id="fav">LPS annuel</button></div><div id="menu"></div>'
   +'<div id="et"></div><div role="tablist">'+etapes.map((t,i)=>'<div role="tab" data-i="'+(i+1)+'">'+t+'</div>').join('')+'</div><div id="panel"></div><div id="ov"></div>';
  root.querySelector('#fav').onclick=()=>{root.querySelector('#menu').innerHTML='<div role="menu"><button class="mat-mdc-menu-item" id="appl">Appliquer</button><button class="mat-mdc-menu-item">Renommer</button></div>';
    root.querySelector('#appl').onclick=()=>{st.fav=true;root.querySelector('#menu').innerHTML='';};};
  root.querySelectorAll('[role=tab]').forEach(t=>t.onclick=()=>{st.step=+t.dataset.i;panel();});
  panel();
}
function panel(){
  root.querySelector('#et').textContent='Etape '+st.step+'/3 - '+['Choix des données','Choix des filtres','Export du fichier'][st.step-1];
  const P=root.querySelector('#panel');
  if(st.step===1) P.innerHTML='<button>NOM DU DOSIMÈTRE</button>';
  if(st.step===2){
    P.innerHTML='<div>SERVICE <md-multi-select><ng-select class="serviceSelect ng-select-multiple"><div class="ng-select-container"><div class="ng-value-container"><div class="ng-placeholder">Liste des services</div>'+(st.services.size?'<div class="ng-value">'+st.services.size+' service</div>':'')+'<div role="combobox" class="ng-input"><input readonly></div></div></div></ng-select></md-multi-select></div>'
     +'<div>PÉRIODE DE PORT '+[2024,2025,2026,2027].map(y=>'<mat-checkbox><input type="checkbox" data-y="'+y+'" '+(st.annees.has(y)?'checked':'')+'><label>'+y+'</label></mat-checkbox>').join('')+'</div>';
    const ns=P.querySelector('ng-select'); ns.onclick=()=>{ window.__clicSansMousedown=true; };   // un simple clic n'ouvre pas ng-select
    ns.querySelector('.ng-select-container').addEventListener('mousedown',ouvrir);
    P.querySelectorAll('[data-y]').forEach(c=>c.onchange=()=>{c.checked?st.annees.add(+c.dataset.y):st.annees.delete(+c.dataset.y);});
  }
  if(st.step===3){ P.innerHTML='<mat-card id="xlsx"><div>FORMAT XLSX</div><p>Pour Excel</p></mat-card><mat-card><div>FORMAT CSV</div></mat-card>';
    P.querySelector('#xlsx').onclick=()=>{ setTimeout(()=>{ const q=new URLSearchParams({fav:st.fav,services:[...st.services].join('|'),annees:[...st.annees].join(',')});
      const a=document.createElement('a'); a.href='/api/export.xlsx?'+q; document.body.appendChild(a); a.click(); a.remove(); },700); };
  }
}
function ouvrir(){
  if(document.querySelector('ng-dropdown-panel')) return;
  const pn=document.createElement('ng-dropdown-panel'); document.body.appendChild(pn);   // panneau rattaché au body, comme le vrai
  pn.innerHTML='<div class="ng-dropdown-header"><input type="text"><div><a>Tout sélectionner</a><a>Tout désélectionner</a></div></div><div class="scroll-host"><div class="total-padding"></div><div id="opts"></div></div>';
  const liste=()=>{const q=pn.querySelector('.ng-dropdown-header input').value.toLowerCase();
    // liste virtuelle : seules les 2 premières lignes sont rendues (le service LPS est 3e : la recherche est indispensable)
    pn.querySelector('#opts').innerHTML=SERVICES.filter(s=>s.toLowerCase().includes(q)).slice(0,2).map(s=>'<div class="ng-option'+(st.services.has(s)?' ng-option-selected':'')+'" role="option" aria-selected="'+st.services.has(s)+'"><div>'+s+'</div></div>').join('');
    pn.querySelectorAll('.ng-option').forEach(o=>o.onclick=()=>{const s=o.textContent;st.services.has(s)?st.services.delete(s):st.services.add(s);liste();});};
  pn.querySelector('.ng-dropdown-header input').addEventListener('input',liste); liste();
  const fermer=e=>{ if(pn.contains(e.target)) return; document.removeEventListener('mousedown',fermer,true); pn.remove(); panel(); };
  setTimeout(()=>document.addEventListener('mousedown',fermer,true),0);
}
// déconnexion : appel au serveur, cookie et jeton supprimés, retour à la page de connexion
document.addEventListener('click',e=>{ if(!e.target.closest('[mattooltip="Déconnexion"]')) return;
  fetch('/api/logout').then(()=>{ document.cookie='auth=; Max-Age=0; path=/'; localStorage.removeItem('jeton'); go('/portail/account/login'); }); });
window.onpopstate=render; render();
</script></body></html>`;

const serveur = http.createServer((req, res) => {
  journal.push(req.method + ' ' + req.url);
  if (req.url.startsWith('/api/logout')) { deconnexions++; res.writeHead(200); return res.end('ok'); }
  if (req.url.startsWith('/api/export.xlsx')) {
    exportDemande = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="Extraction_monDosimetreIRSN_16_12_2026.xlsx"' });
    return fs.createReadStream(FIXTURE).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(PAGE);
});

let n = 0, echecs = 0;
const ok = (c, m) => { n++; if (!c) { echecs++; console.error('✗ ' + m); } };

app.whenReady().then(async () => {
  await new Promise(r => serveur.listen(0, '127.0.0.1', r));
  process.env.DOSI_MD_BASE = 'http://127.0.0.1:' + serveur.address().port;
  const md = require('../src/main/mondosimetre');
  const dossier = path.join(TMP, 'extractions'), log = m => console.log('  ' + m);
  try {
    // 1. mauvais mot de passe : erreur claire
    const e1 = await md.recuperer({ identifiant: ID, motDePasse: 'faux', favori: 'LPS annuel', service: 'E0001-36-15', annees: [2026], dossier, log }).then(() => null, e => e);
    ok(e1 && /connexion refusée/.test(e1.message) && /incorrect/.test(e1.message), 'mot de passe faux signalé : ' + (e1 && e1.message));
    // 2. parcours complet
    const r = await md.recuperer({ identifiant: ID, motDePasse: MDP, favori: 'LPS annuel', service: 'E0001-36-15', annees: [2025, 2026], dossier, log });
    ok(r.fichier && fs.existsSync(r.fichier), 'fichier téléchargé');
    ok(path.basename(r.fichier) === 'Extraction_monDosimetreIRSN_16_12_2026.xlsx', 'nom du fichier conservé : ' + path.basename(r.fichier));
    ok(fs.statSync(r.fichier).size === fs.statSync(FIXTURE).size, 'contenu complet');
    ok(exportDemande && exportDemande.fav === 'true', 'favori appliqué');
    ok(exportDemande && exportDemande.services === 'E0001-36-15 : AMBIANCES - OSIRIS - I84 - LPS', 'seul le service LPS est choisi : ' + (exportDemande && exportDemande.services));
    ok(exportDemande && exportDemande.annees.split(',').sort().join(',') === '2025,2026', 'années 2025 et 2026 cochées : ' + (exportDemande && exportDemande.annees));
    // 3. le fichier est reconnu par l'analyseur de l'application
    const { readExcel } = require('../src/main/excel');
    const Dosi = require('../src/shared/dosi');
    const x = Dosi.lireExtraction(readExcel(r.fichier).sheets);
    ok(!x.erreur && x.lignes.length > 0, 'extraction lisible (' + x.lignes.length + ' lignes)');
    // 4. fin de récupération : compte déconnecté sur le portail, fenêtre détruite, session effacée
    const { session, BrowserWindow } = require('electron');
    const ses = session.fromPartition(md.PARTITION);
    const vide = async () => (await ses.cookies.get({})).length === 0;
    ok(deconnexions === 1 && r.deconnexion === 'compte déconnecté', 'déconnexion du compte après la récupération (' + deconnexions + ', ' + r.deconnexion + ')');
    ok(await vide(), 'aucun cookie MonDosimètre conservé');
    ok(BrowserWindow.getAllWindows().length === 0, 'fenêtre MonDosimètre fermée');
    ok(!md.PARTITION.startsWith('persist:'), 'session en mémoire (rien sur le disque)');
    ok(deconnexions === 1 && e1, 'mot de passe faux : rien à déconnecter');
    // 4b. la session n'est pas réutilisée : sans identifiants, la récupération suivante échoue
    const e2 = await md.recuperer({ identifiant: '', motDePasse: '', favori: 'LPS annuel', service: 'E0001-36-15', annees: [2026], dossier, log }).then(() => null, e => e);
    ok(e2 && /non renseigné/.test(e2.message), 'session non conservée : nouvelle connexion nécessaire (' + (e2 && e2.message) + ')');
    exportDemande = null;
    const r3 = await md.recuperer({ identifiant: ID, motDePasse: MDP, favori: 'LPS annuel', service: 'E0001-36-15', annees: [2026], dossier, log });
    ok(r3.fichier && exportDemande && deconnexions === 2 && await vide(), 'nouvelle récupération : connexion puis déconnexion');
    // 5. favori inexistant : message utile
    // année pas encore proposée par le portail (2028) : ignorée, l'export porte sur 2026
    exportDemande = null;
    const r4 = await md.recuperer({ identifiant: ID, motDePasse: MDP, favori: 'LPS annuel', service: 'E0001-36-15', annees: [2026, 2028], dossier, log });
    ok(r4.fichier && exportDemande && exportDemande.annees === '2026', 'année absente du portail ignorée, année en cours cochée : ' + (exportDemande && exportDemande.annees));
    const e5 = await md.recuperer({ identifiant: ID, motDePasse: MDP, favori: 'LPS annuel', service: 'E0001-36-15', annees: [2030], dossier, log }).then(() => null, e => e);
    ok(e5 && /absente\(s\) du portail/.test(e5.message), 'aucune année disponible : échec explicite (' + (e5 && e5.message) + ')');
    ok(JSON.stringify(md.anneesParDefaut(new Date(2026, 11, 23))) === '[2026]' && JSON.stringify(md.anneesParDefaut(new Date(2027, 0, 5))) === '[2026,2027]', 'années par défaut : année en cours, plus la précédente de janvier à mars');
    const e3 = await md.recuperer({ identifiant: ID, motDePasse: MDP, favori: 'Autre favori', service: 'E0001-36-15', annees: [2026], dossier, log }).then(() => null, e => e);
    ok(e3 && /favori « Autre favori »/.test(e3.message) && /LPS annuel/.test(e3.message), 'favori absent signalé : ' + (e3 && e3.message));
    // 6. service absent
    const e4 = await md.recuperer({ identifiant: ID, motDePasse: MDP, favori: 'LPS annuel', service: 'E9999', annees: [2026], dossier, log }).then(() => null, e => e);
    ok(e4 && /service « E9999 » absent/.test(e4.message), 'service absent signalé : ' + (e4 && e4.message));
    ok(deconnexions === 6 && await vide() && BrowserWindow.getAllWindows().length === 0, 'échec après connexion (favori, service) : compte déconnecté quand même (' + deconnexions + ')');
    // 7. fenêtre visible (« Ouvrir MonDosimètre ») : déconnexion à la fermeture
    await ses.cookies.set({ url: process.env.DOSI_MD_BASE, name: 'auth', value: '1' });
    const wv = md.ouvrirVisible({ dossier, log, surFichier: () => {} });
    await new Promise(r => setTimeout(r, 2500));
    wv.close();
    await new Promise(r => setTimeout(r, 4500));
    ok(deconnexions === 7 && wv.isDestroyed() && await vide(), 'fenêtre visible fermée : compte déconnecté, session effacée (' + deconnexions + ')');
    // 8. session laissée sur le disque par une ancienne version : effacée au démarrage
    const anc = session.fromPartition(md.ANCIENNE_PARTITION);
    await anc.cookies.set({ url: process.env.DOSI_MD_BASE, name: 'auth', value: '1' });
    await md.purgerAncienne();
    ok((await anc.cookies.get({})).length === 0, 'ancienne session persistante effacée');
    ok(JSON.stringify(md.anneesParDefaut(new Date(2027, 0, 15))) === '[2026,2027]' && JSON.stringify(md.anneesParDefaut(new Date(2026, 11, 16))) === '[2026]', 'années par défaut');
  } catch (e) { echecs++; console.error('✗ exception : ' + e.stack); }
  console.log(echecs ? `✗ ${echecs} échec(s) sur ${n}` : `✓ ${n} vérifications réussies (récupération MonDosimètre, portail simulé)`);
  serveur.close(); fs.rmSync(TMP, { recursive: true, force: true });
  app.exit(echecs ? 1 : 0);
});
