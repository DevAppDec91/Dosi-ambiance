# DOSI Ambiance

Application Windows portable (moteur Electron), construite sur le même modèle que SPRE Terrain. Elle remplace les deux classeurs Excel à macros :

- `dosi_ambiance_XML-LPS-Mensuel-OK.xlsm`
- `dosi_ambiance_XML-LPS-Trimestriel-OK.xlsm`

À partir de l'extraction **MonDosimètre** (IRSN), elle calcule les doses gamma et neutrons de chaque point de dosimétrie d'ambiance. Elle produit ensuite le **fichier XML déposé pour SARA** et le **PDF du tableau**.

## Installation

1. Décompressez `DOSI_Ambiance-x.y.z-windows-x64.zip` dans un dossier où vous pouvez écrire, par exemple `C:\Outils\DOSI_Ambiance`. Si votre antivirus bloque les programmes non signés, excluez ce dossier **avant** de décompresser.
2. Lancez `DOSI_Ambiance.exe`. Les données sont rangées dans `DOSI_Ambiance_donnees`, à côté du programme :
   - la base locale ;
   - `config.json` ;
   - le journal ;
   - le dossier `exports`, avec une copie de chaque XML et de chaque PDF.
3. `DOSI_Ambiance.exe` est le programme Electron officiel, sans aucune modification. Il est identique d'une version à l'autre : seul `resources\app.asar` change.

## Première utilisation

1. Ouvrez le mode administrateur avec le bouton 🔑 et choisissez un mot de passe d'au moins 6 caractères. Ce mot de passe est enregistré sous forme chiffrée et partagé par la base réseau. Il remplace le mot de passe qui était écrit en clair dans les macros.
2. Allez dans **Référentiel → Reprise d'un ancien classeur**. Importez le classeur mensuel, puis le classeur trimestriel. L'application lit la feuille `Feuil1` :
   - points et codes-barres pairs/impairs (A:F) ;
   - calendrier de pose et de lecture (H:J) ;
   - seuils RPL, incertitudes et Bdf (L1:M5).

   Les macros ne sont pas exécutées.
3. Allez dans **Configuration → SARA** et renseignez :
   - le dossier de dépôt des XML (auparavant `\\alba\PARTAGE_APPLIS\SARA\` dans la macro) ;
   - l'adresse de contact (balise `Email`) ;
   - si besoin, le dossier des PDF.
4. *(Facultatif)* Dans **Configuration → Base de données**, indiquez un fichier `.sqlite` sur un partage réseau. Les postes se synchronisent avec ce fichier ; hors réseau, chacun continue sur sa base locale.

## Accueil : graphique des résultats

À droite des tuiles de traitement et de suivi, un encart montre les résultats transmis sur **12 mois glissants** : une courbe gamma brut et une courbe neutrons brut (µSv), avec pour chaque période la valeur maximale des points, la valeur maximale d'un **groupe**, ou celle d'un **point** choisi dans la liste. **Mensuel / Trimestriel** change de série (4 derniers trimestres en trimestriel). **Afficher les limites** trace les LD gamma et neutrons de l'installation et les seuils d'alerte. Le survol d'une période donne les valeurs et le point concerné ; le clic ouvre le traitement.

## Points de mesure : nom, groupe, zonage RP

**Configuration → Points de mesure** (mode administrateur) : un tableau de tous les points de l'installation, avec trois colonnes à saisir : **Nom** (lisible, à côté du libellé MonDosimètre), **Groupe** (sélection dans le graphique de l'accueil) et **Zonage RP** (ZNR, ZS, ZCV, ZCJ). Les mêmes champs sont dans Référentiel → Points de mesure.

**Importer (Excel)…** (même onglet, ou Référentiel → Points de mesure) met à jour les points à partir d'un fichier dont les colonnes sont : Installation, Secteur, Pièce, Zonage radioprotection, Période, Libellé, Dosimètre Gamma, Dosimètre Neutron, Code Barre Paire, Code Barre Impaire, Durée de présence du TS hebdo (h) — titres en première ligne.

- Chaque ligne est rapprochée du point dont le libellé MonDosimètre est le code en tête du libellé (`M 2-18`, `M1-8`, `GT 4-24` ; espaces ignorés), dans la même installation et la même périodicité.
- Champs mis à jour : **nom** (le libellé sans son code : `M 2-18 - Mur extérieur Sud` → `Mur extérieur Sud`, `M1-8-P23A - Porte accès µsonde` → `P23A - Porte accès µsonde`), **zonage** (ZNR, ZS, ZCV, ZCJ, ou « Zone surveillée »…), **codes-barres pair et impair**, **gamma**, **neutron**. Une cellule vide ne change rien.
- Un aperçu montre chaque modification (avant → après), les lignes en erreur et les points absents de l'application, qu'on peut créer en cochant une case.
- Secteur, pièce et durée de présence ne sont pas importés.

## Seuils d'alerte et limites de zonage

**Configuration → Alertes** (mode administrateur) :

- **Seuils gamma et neutrons**, en mensuel et en trimestriel (µSv, valeurs brutes transmises à SARA ; vide = pas d'alerte).
- **Limites de zonage ZNR, ZS, ZCV, ZCJ** sur le **total gamma + neutrons** de chaque point, selon le zonage du point. Elles s'expriment au choix en dose sur la période (µSv, une limite mensuelle et une trimestrielle par zone) ou en débit moyen (µSv/h = total / (jours × 24), une limite par zone).

Quand une valeur est strictement supérieure au seuil ou à la limite, une fenêtre d'alerte apparaît à l'écran de traitement ; la valeur est marquée ⚠ dans le tableau, le PDF et le graphique de l'accueil.

## Calendrier : dates depuis le début

**Calendrier de pose / retrait → Importer des dates (Excel)…** charge toutes les dates de pose et de retrait depuis le début. Colonnes : Périodicité (facultative), Période (`03/2026`, `mars 2026`, `T1 2026`…), Pose, Retrait ; le bouton **Exporter (Excel)** fournit le modèle. Un aperçu montre les périodes nouvelles, celles dont les dates diffèrent (remplacées seulement sur demande) et les lignes ignorées.

Les écrans de traitement, le calendrier et l'historique s'ouvrent sur l'année en cours ; les années reprises de l'ancien classeur ne sont plus proposées « à traiter ».

## Traitement d'une période

Cliquez sur la tuile **Traitement mensuel** ou **Traitement trimestriel**, puis :

1. Choisissez la période. L'application propose la plus ancienne période dont le retrait est saisi et qui n'a pas encore été transmise.
2. Vérifiez la pose et le retrait. Quand vous enregistrez le retrait, il devient la date de pose de la période suivante.
3. L'extraction MonDosimètre est déjà chargée si la récupération automatique est réglée (voir ci-dessous). Sinon, cliquez sur **⬇ Récupérer sur MonDosimètre** ou choisissez le fichier à la main.
4. Contrôlez le tableau et les messages, puis cliquez sur **Générer le XML SARA et le PDF**.

Calculs repris des macros :

| | Mensuel | Trimestriel |
|---|---|---|
| Période MonDosimètre | année + mois (`202603`) | année + n° du trimestre (`202602` = T2) |
| Mois déclaré à SARA | le mois | 3, 6, 9 ou 12 |
| Code-barre | « pair » si le mois déclaré est pair, sinon « impair » | idem |
| BDF proratisé | BDF × jours / 30 | idem |
| Gamma brut (µSv) | Hp(10) = 0 → LD gamma ; sinon Hp(10) × 1000 + BDF proratisé | Hp(10) = 0 → LD gamma ; sinon Hp(10) × 1000 × jours / 90 + BDF proratisé |
| Neutrons brut (µSv) | Nth + Nrp = 0 → LD neutrons ; sinon (Nth + Nrp) × 1000 | idem |
| Inférieure LD (gamma, neutrons) | VRAI si la valeur est inférieure ou égale à la LD (ex. 30 µSv avec une LD de 50) | idem |

Le fichier XML a la même structure et le même nom que celui des macros : `Dosi-Ambiance-Mensuel-LPS-2026-3.xml` ou `Dosi-Ambiance-Trimestriel-LPS-2026-6.xml`.

Contrôles que les macros ne faisaient pas :

- Un point absent de l'extraction est signalé. Les macros décalaient alors les codes-barres des points suivants.
- Un dosimètre non encore analysé (état « Expédié ») est signalé. Les macros s'arrêtaient sur une erreur.
- Les doublons, les codes-barres manquants et les dates incohérentes ou inhabituelles sont signalés.
- Les témoins sont affichés pour information.

## Récupération automatique de l'extraction MonDosimètre

Dans **Configuration → MonDosimètre**, chaque poste peut enregistrer :

- l'adresse e-mail et le mot de passe du portail `mondosimetre.cea.fr` ;
- le nom du favori du Générateur Excel (par défaut « LPS annuel ») ;
- le service (par défaut `E0001-36-15`, AMBIANCES - OSIRIS - I84 - LPS) ;
- la case « Récupérer l'extraction au lancement de l'application ».

Au lancement, une fenêtre cachée se connecte, ouvre **Exploitation des données → Générateur Excel**, applique le favori, coche le service et les années, puis télécharge le fichier XLSX. Le favori ne garde ni le service ni la période, c'est pourquoi l'application les coche elle-même : l'année en cours, et l'année précédente de janvier à mars. Le fichier est rangé dans `DOSI_Ambiance_donnees\extractions` (les 12 derniers sont gardés), puis chargé dans l'écran de traitement.

Le mot de passe est chiffré par Windows (DPAPI, `safeStorage` d'Electron) : seul le compte Windows qui l'a saisi peut le relire. Il est rangé dans `mondosimetre.json`, jamais dans la base réseau, et ne repasse jamais par l'interface.

À la fin de chaque récupération, réussie ou non, l'application clique sur **Déconnexion** dans le portail, ferme la fenêtre et efface la session (cookies, stockage, cache). La session n'est jamais enregistrée sur le disque : chaque récupération refait la connexion. La fenêtre **Ouvrir MonDosimètre (manuel)** se déconnecte de la même façon quand on la ferme. Au démarrage, la session laissée sur le disque par les versions 1.0.2 à 1.1.0 est effacée.

Le dépôt du XML SARA reste validé par le bouton **Générer le XML SARA et le PDF**. En cas d'échec, l'étape en cause est écrite dans le journal. Le bouton **Ouvrir MonDosimètre (manuel)** affiche alors le portail : le fichier exporté à la main est repris automatiquement.

## Mise à jour

Allez dans **Configuration → Mise à jour**. Deux sources sont possibles : les releases GitHub `dosi-v…` du dépôt `DevAppDec91/dosi-ambiance`, ou un dossier réseau.

Avant installation, l'application contrôle le zip `DOSI_Ambiance-x.y.z-mise-a-jour.zip` :

- empreinte SHA-256 ;
- signature Ed25519 (même clé que SPRE Terrain, secret `SPRE_SIGN_KEY`) ;
- version du moteur Electron.

Seul `app.asar` est remplacé. L'ancien est gardé en `app.asar.bak`, ce qui permet de revenir à la version précédente.

## Développement

```
npm ci
npm start              # lancer l'application
npm test               # calculs, XML, reprise des classeurs, base, mises à jour
npm run test:ui        # interface sous Xvfb (Linux)
npm run test:md        # récupération MonDosimètre contre un portail simulé (Xvfb)
npm run lint
npm run build:win      # dossier dist/win-unpacked (Windows)
```

Les classeurs de test (`test/fixtures`) sont synthétiques et sont générés par `npm run fixtures`.

Pour comparer avec les vrais classeurs (non versionnés), lancez :

```
REEL_EXTRACTION=… REEL_MENSUEL=… REEL_TRIMESTRIEL=… node test/test_logic.js
```

Le test vérifie que l'application retrouve exactement le tableau L8:Y présent dans chaque classeur.
