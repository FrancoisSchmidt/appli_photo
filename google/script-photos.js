/* Script à coller dans le Google Sheets des photos : Extensions > Apps Script.
   L'application n'utilise ce fichier que dans son mode essai : c'est la copie de référence.
   Il est public : n'y écrivez jamais le mot de passe, il va dans l'onglet « Réglages ».

   Après toute modification dans Apps Script :
   Déployer > Gérer les déploiements > Modifier (crayon) > Version : Nouvelle version > Déployer. */

const REGLAGES = 'Réglages';
const PELLICULES = 'Pellicules';
const PHOTOS = 'Photos';
const FUSEAU = 'Europe/Paris';
const MOT_DE_PASSE_MARIES = 'Mot de passe des mariés';

const COLONNES_REGLAGES = ['Réglage', 'Valeur', 'Explication'];
const COLONNES_PELLICULES = ['Identifiant', 'Prénom', 'Créée le'];
const COLONNES_PHOTOS = [
  'Fichier', 'Pellicule', 'Pose', 'Prénom à l\'envoi', 'Prise le', 'Reçue le', 'Largeur', 'Hauteur', 'Retirer',
  'Préférée', 'Voir la photo',
];
const CASES_PHOTOS = ['Retirer', 'Préférée'];

// Garde-fous : l'adresse du script est publique
const PELLICULES_MAX = 400;
const TAILLE_MAX = 4 * 1024 * 1024;
const MINIATURES_MAX = 12;

/* ---------- Demandes envoyées par l'application ---------- */

function doPost(e) {
  let retour;
  try {
    retour = traiter(JSON.parse(e.postData.contents));
  } catch (erreur) {
    if (!erreur.refus) console.error(erreur.stack || erreur);
    retour = { ok: false, erreur: erreur.refus || 'technique' };
  }
  return ContentService.createTextOutput(JSON.stringify(retour))
    .setMimeType(ContentService.MimeType.JSON);
}

function traiter(demande) {
  const reglages = lireReglages();
  if (String(demande.action).startsWith('tri-')) return trier(reglages, demande);
  if (simplifier(demande.motDePasse) !== reglages.motDePasse) refuser('mot-de-passe');
  switch (demande.action) {
    case 'etat': return etat(reglages);
    case 'pellicule': return ouvrirPellicule(reglages, demande);
    case 'photo': return recevoirPhoto(reglages, demande);
    case 'galerie': return galerie(reglages);
    case 'telecharger': return telecharger(reglages, demande);
    default: return refuser('technique');
  }
}

function refuser(code) {
  const erreur = new Error(code);
  erreur.refus = code;
  throw erreur;
}

function etat(reglages) {
  return {
    ok: true,
    maintenant: Date.now(),
    edition: edition(),
    poses: reglages.poses,
    ouverture: reglages.ouverture,
    fin: reglages.fin,
    revelation: reglages.revelation,
  };
}

// Crée la pellicule, ou la retrouve si elle existe déjà : la demande peut être répétée sans risque
function ouvrirPellicule(reglages, demande) {
  const id = identifiant(demande.pellicule);
  const prenom = nettoyer(demande.prenom, 40);
  if (!prenom) refuser('prenom');

  return avecVerrou(() => {
    const pellicules = lireOnglet(PELLICULES);
    const connue = pellicules.find((p) => p['Identifiant'] === id);
    if (!connue) {
      if (Date.now() < reglages.ouverture) refuser('pas-ouvert');
      if (pellicules.length >= PELLICULES_MAX) refuser('complet');
      const dejaPris = pellicules.some((p) => simplifier(p['Prénom']) === simplifier(prenom));
      if (dejaPris && !demande.confirme) refuser('prenom-pris');
      ajouterLigne(PELLICULES, COLONNES_PELLICULES, {
        'Identifiant': id, 'Prénom': prenom, 'Créée le': new Date(),
      });
    }
    return {
      ok: true,
      edition: edition(),
      prenom: connue ? String(connue['Prénom']) : prenom,
      prises: posesRecues(id),
    };
  });
}

function recevoirPhoto(reglages, demande) {
  const id = identifiant(demande.pellicule);
  const maintenant = Date.now();
  if (maintenant < reglages.ouverture) refuser('pas-ouvert');
  const pellicule = lireOnglet(PELLICULES).find((p) => p['Identifiant'] === id);
  if (!pellicule) refuser('pellicule-inconnue');

  const pose = demande.numero;
  if (!Number.isInteger(pose) || pose < 1 || pose > reglages.poses) refuser('poses');
  if (posesRecues(id).includes(pose)) return { ok: true };

  // Une photo envoyée en retard est acceptée si elle a été prise pendant la fête
  const prise = Number(demande.prise) > 0 ? Math.min(Number(demande.prise), maintenant) : maintenant;
  if (prise > reglages.fin + 5 * 60 * 1000) refuser('termine');

  const image = String(demande.image || '');
  if (!image || image.length > TAILLE_MAX * 4 / 3 + 4) refuser('image');
  let octets;
  try {
    octets = Utilities.base64Decode(image);
  } catch (erreur) {
    refuser('image');
  }
  // Un JPEG commence toujours par FF D8 FF ; Google compte les octets de -128 à 127
  if ([255, 216, 255].some((attendu, i) => (octets[i] & 255) !== attendu)) refuser('image');

  const prenom = String(pellicule['Prénom']);
  const nom = prenom.replace(/[\\/:*?"<>|]/g, ' ') + ' - ' + ('0' + pose).slice(-2) + '.jpg';
  const fichier = dossier('album').createFile(Utilities.newBlob(octets, 'image/jpeg', nom));

  let enregistree = false;
  try {
    avecVerrou(() => {
      if (posesRecues(id).includes(pose)) return; // même photo reçue deux fois en même temps
      ajouterLigne(PHOTOS, COLONNES_PHOTOS, {
        'Fichier': fichier.getId(),
        'Pellicule': id,
        'Pose': pose,
        'Prénom à l\'envoi': prenom,
        'Prise le': new Date(prise),
        'Reçue le': new Date(),
        'Largeur': dimension(demande.largeur),
        'Hauteur': dimension(demande.hauteur),
        'Retirer': false,
        'Préférée': false,
      });
      enregistree = true; // la ligne existe : une erreur plus bas ne doit pas supprimer la photo
      finirLignesPhotos(classeur().getSheetByName(PHOTOS).getLastRow(), 1);
    });
  } finally {
    if (!enregistree) fichier.setTrashed(true);
  }
  return { ok: true };
}

// Avant l'heure, aucune information sur les photos ne sort d'ici
function galerie(reglages) {
  if (Date.now() < reglages.revelation) refuser('trop-tot');
  partagerAlbum();

  const pellicules = lireOnglet(PELLICULES);
  const rangs = {};
  pellicules.forEach((p, i) => { rangs[p['Identifiant']] = i; });
  const photos = lireOnglet(PHOTOS)
    .filter((p) => p['Fichier'] && p['Retirer'] !== true && p['Pellicule'] in rangs)
    .map((p) => ({
      id: String(p['Fichier']),
      auteur: rangs[p['Pellicule']],
      prise: new Date(p['Prise le']).getTime(),
      largeur: p['Largeur'],
      hauteur: p['Hauteur'],
      preferee: p['Préférée'] === true,
    }))
    .sort((a, b) => a.prise - b.prise);
  return {
    ok: true,
    album: 'https://drive.google.com/drive/folders/' + dossier('album').getId(),
    auteurs: pellicules.map((p) => String(p['Prénom'])),
    photos: photos,
  };
}

// Photo entière pour les invités sans compte Google : mêmes règles que la galerie
function telecharger(reglages, demande) {
  if (Date.now() < reglages.revelation) refuser('trop-tot');
  const visible = lireOnglet(PHOTOS).some((p) =>
    p['Fichier'] && p['Fichier'] === demande.id && p['Retirer'] !== true);
  if (!visible) refuser('photo-inconnue');
  return { ok: true, image: Utilities.base64Encode(DriveApp.getFileById(demande.id).getBlob().getBytes()) };
}

/* ---------- Page de tri des mariés (tri.html) ---------- */

const accesMariesOuvert = (reglages) =>
  reglages.motDePasseMaries !== '' && reglages.motDePasseMaries !== reglages.motDePasse;

// Ces demandes montrent les photos avant la révélation : elles ont leur propre mot de passe
function trier(reglages, demande) {
  if (!accesMariesOuvert(reglages)) refuser('maries-ferme');
  if (simplifier(demande.motDePasse) !== reglages.motDePasseMaries) refuser('mot-de-passe');
  switch (demande.action) {
    case 'tri-liste':
      return { ok: true, photos: listerPhotos() };
    case 'tri-miniatures':
      if (!Array.isArray(demande.ids) || demande.ids.length > MINIATURES_MAX) refuser('technique');
      return { ok: true, images: chargerMiniatures(photosDuTableau(demande.ids)) };
    case 'tri-grande':
      return { ok: true, image: chargerGrande(photosDuTableau([demande.id])[0]) };
    case 'tri-cocher':
      cocherPhoto(photosDuTableau([demande.id])[0], demande.titre, demande.valeur);
      return { ok: true };
    default:
      return refuser('technique');
  }
}

// Le script peut lire tout le Drive : seules les photos du tableau doivent en sortir
function photosDuTableau(ids) {
  const connues = new Set(lireOnglet(PHOTOS).map((p) => p['Fichier']).filter(Boolean));
  if (!ids.every((id) => connues.has(id))) refuser('photo-inconnue');
  return ids;
}

/* ---------- Partage de l'album ---------- */

// Appelée toutes les 10 minutes, et par la première visite de la galerie
function revelerSiLHeure() {
  let reglages;
  try {
    reglages = lireReglages();
  } catch (erreur) {
    return; // réglages incomplets : rien à révéler
  }
  if (Date.now() >= reglages.revelation) partagerAlbum();
  else refermerAlbum(); // la date a été repoussée après une répétition
}

// Une seule fois par édition : si vous coupez le partage dans Drive, il reste coupé
function partagerAlbum() {
  const memoire = PropertiesService.getScriptProperties();
  if (memoire.getProperty('partage') === edition()) return;
  dossier('album').setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  memoire.setProperty('partage', edition());
}

function refermerAlbum() {
  const memoire = PropertiesService.getScriptProperties();
  if (!memoire.getProperty('partage')) return;
  dossier('album').setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.EDIT);
  memoire.deleteProperty('partage');
}

// Case « Retirer » cochée ou décochée dans l'onglet Photos
function surModification(e) {
  const onglet = e.range.getSheet();
  if (onglet.getName() !== PHOTOS) return;
  const colonne = COLONNES_PHOTOS.indexOf('Retirer') + 1;
  if (e.range.getColumn() > colonne || e.range.getLastColumn() < colonne) return;
  for (let ligne = Math.max(2, e.range.getRow()); ligne <= e.range.getLastRow(); ligne++) {
    const fichier = String(onglet.getRange(ligne, 1).getValue());
    if (!fichier) continue;
    const retirer = onglet.getRange(ligne, colonne).getValue() === true;
    rangerFichier(fichier, retirer);
  }
}

function rangerFichier(id, retirer) {
  DriveApp.getFileById(id).moveTo(dossier(retirer ? 'retirees' : 'album'));
}

/* ---------- Fenêtre « Choisir les photos » du tableau ---------- */

function ouvrirChoix() {
  SpreadsheetApp.getUi().showModelessDialog(
    HtmlService.createHtmlOutput(PAGE_CHOIX).setWidth(1000).setHeight(680), 'Choisir les photos');
}

function listerPhotos() {
  const prenoms = {};
  lireOnglet(PELLICULES).forEach((p) => { prenoms[p['Identifiant']] = String(p['Prénom']); });
  return lireOnglet(PHOTOS).filter((p) => p['Fichier']).map((p) => ({
    id: String(p['Fichier']),
    prenom: prenoms[p['Pellicule']] || String(p['Prénom à l\'envoi']),
    prise: new Date(p['Prise le']).getTime(),
    heure: Utilities.formatDate(new Date(p['Prise le']), FUSEAU, "dd/MM HH'h'mm"),
    'Retirer': p['Retirer'] === true,
    'Préférée': p['Préférée'] === true,
  })).sort((a, b) => a.prise - b.prise);
}

// Les fichiers sont privés avant la révélation : l'image passe par le script, pas par un lien
function enImage(blob) {
  return 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
}

function chargerMiniatures(ids) {
  return ids.map((id) => {
    try {
      const fichier = DriveApp.getFileById(id);
      return enImage(fichier.getThumbnail() || fichier.getBlob()); // miniature pas encore créée par Drive
    } catch (erreur) {
      return ''; // fichier supprimé à la main dans Drive
    }
  });
}

function chargerGrande(id) {
  return enImage(DriveApp.getFileById(id).getBlob());
}

function cocherPhoto(id, titre, valeur) {
  if (!CASES_PHOTOS.includes(titre)) throw new Error('Case inconnue');
  avecVerrou(() => {
    const rang = lireOnglet(PHOTOS).findIndex((p) => p['Fichier'] === id);
    if (rang < 0) throw new Error('Photo introuvable dans le tableau');
    // Une case cochée par un script ne déclenche pas surModification.
    // Le fichier d'abord : s'il ne peut pas être déplacé, la case ne change pas.
    if (titre === 'Retirer') rangerFichier(id, valeur === true);
    classeur().getSheetByName(PHOTOS)
      .getRange(rang + 2, COLONNES_PHOTOS.indexOf(titre) + 1).setValue(valeur === true);
    SpreadsheetApp.flush();
  });
}

const PAGE_CHOIX = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><style>
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; color: #1a2930; font: 15px/1.4 'Segoe UI', Roboto, sans-serif; }
button, select { font: inherit; color: inherit; cursor: pointer; }
:focus-visible { outline: 3px solid #1a2930; outline-offset: 2px; }
#barre { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 10px 4px; background: #fff; border-bottom: 3px solid #e09b35; }
#barre button, #barre select, #outils button { min-height: 36px; padding: 4px 14px; border: 2px solid #1a2930; border-radius: 999px; background: #fff; }
button:disabled { opacity: .4; cursor: default; }
#message { flex: 1; min-width: 140px; }
#grille { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; padding: 12px 4px; }
.photo { padding: 8px; background: #fdf0d5; }
.photo.preferee { box-shadow: 0 0 0 3px #e09b35; }
.photo.retiree img { opacity: .3; }
.vue { display: block; width: 100%; height: 170px; padding: 0; border: 0; background: #f5dbab; }
.vue img { display: block; width: 100%; height: 100%; object-fit: contain; }
.photo p { margin: 6px 0; font-weight: 600; overflow-wrap: anywhere; }
.photo span { font-weight: 400; }
label { display: inline-flex; gap: 5px; align-items: center; margin-right: 10px; padding: 3px 0; cursor: pointer; }
input { width: 18px; height: 18px; margin: 0; accent-color: #a54217; }
#grand { position: fixed; inset: 0; z-index: 2; display: flex; flex-direction: column; background: #1a2930; color: #fff; }
#grand img { flex: 1; min-height: 0; width: 100%; object-fit: contain; }
#grand :focus-visible { outline-color: #fff; }
#outils { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: center; padding: 10px; }
#outils button { color: #1a2930; }
</style></head><body>
<div id="barre">
  <select id="filtre" aria-label="Photos à afficher">
    <option value="">Toutes</option><option value="Préférée">Préférées</option><option value="Retirer">Retirées</option>
  </select>
  <select id="auteur" aria-label="Prises par"></select>
  <span id="message" role="status"></span>
  <button id="avant">Page précédente</button><button id="apres">Page suivante</button>
  <button id="actualiser">Actualiser</button>
</div>
<div id="grille"></div>
<div id="grand" hidden>
  <img id="image" alt="">
  <div id="outils"><button id="gauche">Précédente</button><b id="nom"></b><span id="cases"></span>
  <button id="droite">Suivante</button><button id="fermer">Fermer</button></div>
</div>
<script>
var PAR_PAGE = 24, LOT = 6;
var photos = [], liste = [], page = 0, courante = -1, tour = 0, miniatures = {};
function $(id) { return document.getElementById(id); }
function appeler(nom, donnees, suite, echec) {
  var appel = google.script.run.withSuccessHandler(suite).withFailureHandler(function (e) {
    $('message').textContent = 'Erreur : ' + e.message;
    if (echec) echec();
  });
  appel[nom].apply(appel, donnees);
}
function charger() {
  $('message').textContent = 'Chargement…';
  appeler('listerPhotos', [], function (recues) {
    photos = recues;
    var choisi = $('auteur').value, noms = [];
    photos.forEach(function (p) { if (noms.indexOf(p.prenom) < 0) noms.push(p.prenom); });
    noms.sort(function (a, b) { return a.localeCompare(b, 'fr'); });
    $('auteur').replaceChildren(new Option('Tous les invités', ''));
    noms.forEach(function (n) { $('auteur').add(new Option(n, n)); });
    $('auteur').value = noms.indexOf(choisi) < 0 ? '' : choisi;
    filtrer(true);
  });
}
function filtrer(garderPage) {
  var cas = $('filtre').value, auteur = $('auteur').value;
  liste = photos.filter(function (p) { return (!cas || p[cas]) && (!auteur || p.prenom === auteur); });
  if (garderPage !== true) page = 0;
  afficher();
}
function creerCase(photo, titre) {
  var etiquette = document.createElement('label'), coche = document.createElement('input');
  coche.type = 'checkbox';
  coche.checked = photo[titre];
  coche.onchange = function () {
    var voulu = coche.checked;
    photo[titre] = voulu;
    marquer(photo);
    appeler('cocherPhoto', [photo.id, titre, voulu], function () { $('message').textContent = resume(); }, function () {
      photo[titre] = !voulu;
      marquer(photo);
    });
  };
  coche.dataset.titre = titre;
  etiquette.append(coche, titre);
  return etiquette;
}
function marquer(photo) {
  document.querySelectorAll('[data-id="' + photo.id + '"]').forEach(function (bloc) {
    bloc.classList.toggle('preferee', photo['Préférée']);
    bloc.classList.toggle('retiree', photo['Retirer']);
    bloc.querySelectorAll('input').forEach(function (c) { c.checked = photo[c.dataset.titre]; });
  });
}
function resume() {
  var n = photos.filter(function (p) { return p['Préférée']; }).length;
  var pages = Math.max(1, Math.ceil(liste.length / PAR_PAGE));
  return liste.length + ' photo(s), page ' + (page + 1) + ' sur ' + pages + ', ' + n + ' préférée(s)';
}
function afficher() {
  var moi = ++tour, pages = Math.max(1, Math.ceil(liste.length / PAR_PAGE));
  page = Math.min(page, pages - 1);
  $('avant').disabled = page === 0;
  $('apres').disabled = page === pages - 1;
  $('message').textContent = resume();
  var visibles = liste.slice(page * PAR_PAGE, (page + 1) * PAR_PAGE), images = {};
  $('grille').replaceChildren.apply($('grille'), visibles.map(function (photo, i) {
    var bloc = document.createElement('div'), vue = document.createElement('button');
    var image = document.createElement('img'), nom = document.createElement('p'), heure = document.createElement('span');
    bloc.className = 'photo';
    bloc.dataset.id = photo.id;
    vue.className = 'vue';
    vue.title = 'Voir en grand';
    vue.onclick = function () { ouvrir(page * PAR_PAGE + i); };
    image.alt = 'Photo de ' + photo.prenom;
    images[photo.id] = image;
    vue.append(image);
    heure.textContent = ', ' + photo.heure;
    nom.append(photo.prenom, heure);
    bloc.append(vue, nom, creerCase(photo, 'Préférée'), creerCase(photo, 'Retirer'));
    return bloc;
  }));
  visibles.forEach(marquer);
  window.scrollTo(0, 0);
  var aCharger = [];
  visibles.forEach(function (p) {
    if (miniatures[p.id]) images[p.id].src = miniatures[p.id];
    else aCharger.push(p.id);
  });
  (function suivant() {
    var lot = aCharger.splice(0, LOT);
    if (!lot.length || moi !== tour) return;
    appeler('chargerMiniatures', [lot], function (recues) {
      lot.forEach(function (id, i) {
        miniatures[id] = recues[i];
        if (recues[i]) images[id].src = recues[i];
      });
      suivant();
    });
  })();
}
function ouvrir(rang) {
  if (!liste[rang]) return;
  courante = rang;
  var photo = liste[rang];
  $('grand').hidden = false;
  $('grand').dataset.id = photo.id;
  $('image').removeAttribute('src');
  if (miniatures[photo.id]) $('image').src = miniatures[photo.id];
  $('image').alt = 'Photo de ' + photo.prenom;
  $('nom').textContent = photo.prenom + ', ' + photo.heure;
  $('cases').replaceChildren(creerCase(photo, 'Préférée'), creerCase(photo, 'Retirer'));
  $('gauche').disabled = rang === 0;
  $('droite').disabled = rang === liste.length - 1;
  appeler('chargerGrande', [photo.id], function (image) {
    if (courante === rang && liste[rang] === photo) $('image').src = image;
  });
}
function fermer() {
  $('grand').hidden = true;
  $('grand').dataset.id = '';
  var voulue = Math.floor(courante / PAR_PAGE);
  courante = -1;
  if (voulue !== page) { page = voulue; afficher(); }
}
$('filtre').onchange = filtrer;
$('auteur').onchange = filtrer;
$('avant').onclick = function () { page--; afficher(); };
$('apres').onclick = function () { page++; afficher(); };
$('actualiser').onclick = charger;
$('gauche').onclick = function () { ouvrir(courante - 1); };
$('droite').onclick = function () { ouvrir(courante + 1); };
$('fermer').onclick = fermer;
document.onkeydown = function (e) {
  if ($('grand').hidden) return;
  if (e.key === 'ArrowLeft') ouvrir(courante - 1);
  if (e.key === 'ArrowRight') ouvrir(courante + 1);
  if (e.key === 'Escape') fermer();
};
charger();
</script></body></html>`;

/* ---------- Lecture et écriture ---------- */

function classeur() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

// Une ligne devient un objet { titre de colonne: valeur }
function lireOnglet(nom) {
  const valeurs = classeur().getSheetByName(nom).getDataRange().getValues();
  const titres = valeurs[0];
  return valeurs.slice(1).map((ligne) => {
    const objet = {};
    titres.forEach((titre, i) => { objet[titre] = ligne[i]; });
    return objet;
  });
}

function ajouterLigne(nom, colonnes, valeurs) {
  const onglet = classeur().getSheetByName(nom);
  const ligne = onglet.getLastRow() + 1;
  if (ligne > onglet.getMaxRows()) onglet.insertRowsAfter(onglet.getMaxRows(), 200);
  onglet.getRange(ligne, 1, 1, colonnes.length).setValues([colonnes.map((c) => (c in valeurs ? cellule(valeurs[c]) : ''))]);
  SpreadsheetApp.flush();
}

// Cases à cocher et lien vers la photo, sur une ou plusieurs lignes de l'onglet Photos
function finirLignesPhotos(premiere, nombre) {
  if (nombre < 1) return;
  const onglet = classeur().getSheetByName(PHOTOS);
  const colonne = (titre) => COLONNES_PHOTOS.indexOf(titre) + 1;
  CASES_PHOTOS.forEach((titre) => onglet.getRange(premiere, colonne(titre), nombre, 1).insertCheckboxes());
  const fichiers = onglet.getRange(premiere, colonne('Fichier'), nombre, 1).getValues();
  onglet.getRange(premiere, colonne('Voir la photo'), nombre, 1).setFormulas(fichiers.map(([id]) =>
    [id ? '=HYPERLINK("https://drive.google.com/file/d/' + id + '/view")' : '']));
}

function posesRecues(id) {
  return lireOnglet(PHOTOS).filter((p) => p['Pellicule'] === id).map((p) => Number(p['Pose']));
}

function lireReglages() {
  const cache = CacheService.getScriptCache();
  const garde = cache.get('reglages');
  if (garde) return JSON.parse(garde);

  const valeurs = {};
  lireOnglet(REGLAGES).forEach((r) => { valeurs[r['Réglage']] = r['Valeur']; });
  const date = (nom) => {
    if (!(valeurs[nom] instanceof Date)) throw new Error('Date à corriger dans « Réglages » : ' + nom);
    return valeurs[nom].getTime();
  };
  const reglages = {
    motDePasse: simplifier(valeurs['Mot de passe']),
    motDePasseMaries: simplifier(valeurs[MOT_DE_PASSE_MARIES]),
    poses: Number(valeurs['Nombre de poses']),
    ouverture: date('Ouverture'),
    fin: date('Fin des prises de vue'),
    revelation: date('Révélation'),
  };
  if (!reglages.motDePasse) throw new Error('Mot de passe à remplir dans « Réglages »');
  if (!Number.isInteger(reglages.poses) || reglages.poses < 1) {
    throw new Error('Nombre de poses à corriger dans « Réglages »');
  }
  if (!(reglages.ouverture < reglages.fin && reglages.fin <= reglages.revelation)) {
    throw new Error('Dates dans le désordre dans « Réglages » : ouverture, puis fin, puis révélation');
  }
  cache.put('reglages', JSON.stringify(reglages), 30); // secondes
  return reglages;
}

function avecVerrou(action) {
  const verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    return action();
  } finally {
    verrou.releaseLock();
  }
}

function edition() {
  return PropertiesService.getScriptProperties().getProperty('edition');
}

function dossier(nom) {
  return DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty(nom));
}

function identifiant(valeur) {
  if (!/^[0-9a-f]{32}$/.test(String(valeur))) refuser('technique');
  return valeur;
}

// « Été », « ÉTÉ » et «  ete » sont équivalents
function simplifier(valeur) {
  return String(valeur == null ? '' : valeur).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

const nettoyer = (valeur, longueur) =>
  String(valeur == null ? '' : valeur).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, longueur).trim();
const dimension = (valeur) => (Number(valeur) > 0 && Number(valeur) < 10000 ? Math.round(Number(valeur)) : '');

// L'apostrophe, invisible dans le tableau, empêche qu'un texte soit lu comme une formule
const cellule = (valeur) => (typeof valeur === 'string' && valeur ? "'" + valeur : valeur);

/* ---------- Installation, menu du tableau ---------- */

// À exécuter une fois après avoir collé le script. Peut être relancée : rien n'est effacé.
function installer() {
  classeur().setSpreadsheetTimeZone(FUSEAU);
  classeur().setSpreadsheetLocale('fr_FR');

  if (!classeur().getSheetByName(REGLAGES)) {
    const onglet = creerOnglet(REGLAGES, COLONNES_REGLAGES);
    onglet.getRange(2, 1, 5, 3).setValues([
      ['Mot de passe', '', 'Celui écrit à côté du QR code. Majuscules et accents sont ignorés.'],
      ['Nombre de poses', 12, 'Photos par invité.'],
      ['Ouverture', new Date('2027-08-21T14:00:00+02:00'), 'Première photo possible.'],
      ['Fin des prises de vue', new Date('2027-08-22T06:00:00+02:00'), 'Dernière photo possible.'],
      ['Révélation', new Date('2027-08-22T11:00:00+02:00'), 'Ouverture de la galerie à tous.'],
    ]);
    onglet.getRange(4, 2, 3, 1).setNumberFormat('dd/mm/yyyy hh:mm');
  }
  if (!lireOnglet(REGLAGES).some((r) => r['Réglage'] === MOT_DE_PASSE_MARIES)) {
    const onglet = classeur().getSheetByName(REGLAGES);
    onglet.getRange(onglet.getLastRow() + 1, 1, 1, 3).setValues([[MOT_DE_PASSE_MARIES, '',
      'Pour la page de tri sur téléphone, qui montre les photos avant la révélation. ' +
      'Différent de celui des invités. Vide : page fermée.']]);
  }
  creerOnglet(PELLICULES, COLONNES_PELLICULES);
  // Un tableau créé par une version précédente reçoit les colonnes ajoutées depuis
  const photos = creerOnglet(PHOTOS, COLONNES_PHOTOS);
  photos.getRange(1, 1, 1, COLONNES_PHOTOS.length).setValues([COLONNES_PHOTOS]).setFontWeight('bold');
  finirLignesPhotos(2, photos.getLastRow() - 1);

  const memoire = PropertiesService.getScriptProperties();
  if (!memoire.getProperty('racine')) {
    memoire.setProperty('racine', DriveApp.createFolder('Photos jetables du mariage').getId());
  }
  if (!memoire.getProperty('album')) memoire.setProperty('album', dossier('racine').createFolder('Album').getId());
  if (!memoire.getProperty('retirees')) {
    memoire.setProperty('retirees', dossier('racine').createFolder('Photos retirées').getId());
  }
  if (!memoire.getProperty('edition')) memoire.setProperty('edition', String(Date.now()));

  ScriptApp.getProjectTriggers().forEach((d) => ScriptApp.deleteTrigger(d));
  ScriptApp.newTrigger('revelerSiLHeure').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('surModification').forSpreadsheet(classeur()).onEdit().create();
}

function creerOnglet(nom, titres) {
  let onglet = classeur().getSheetByName(nom);
  if (onglet) return onglet;
  onglet = classeur().insertSheet(nom);
  onglet.getRange(1, 1, 1, titres.length).setValues([titres]).setFontWeight('bold');
  onglet.setFrozenRows(1);
  return onglet;
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Appareil photo')
    .addItem('Choisir les photos', 'ouvrirChoix')
    .addItem('Vérifier les réglages', 'verifierReglages')
    .addItem('Remettre à zéro après une répétition', 'demanderRemiseAZero')
    .addToUi();
}

function verifierReglages() {
  let message;
  try {
    CacheService.getScriptCache().remove('reglages');
    const r = lireReglages();
    const lisible = (date) => Utilities.formatDate(new Date(date), FUSEAU, "dd/MM/yyyy 'à' HH:mm");
    message = 'Tout est bon.\n\n' + r.poses + ' photos par invité\nOuverture : ' + lisible(r.ouverture) +
      '\nFin : ' + lisible(r.fin) + '\nRévélation : ' + lisible(r.revelation) +
      '\nPage de tri des mariés : ' + (accesMariesOuvert(r) ? 'ouverte' :
        'fermée (mot de passe vide ou identique à celui des invités)');
  } catch (erreur) {
    message = erreur.message;
  }
  SpreadsheetApp.getUi().alert(message);
}

function demanderRemiseAZero() {
  const ui = SpreadsheetApp.getUi();
  const reponse = ui.alert('Remettre à zéro ?',
    'Tous les invités repartent avec une pellicule neuve et la galerie est vidée.\n' +
    'Les photos actuelles sont archivées dans Drive, pas supprimées.\n\nÀ ne jamais faire le jour du mariage.',
    ui.ButtonSet.YES_NO);
  if (reponse === ui.Button.YES) remettreAZero();
}

// Archive l'album et les deux onglets, puis en crée des neufs.
// Le nouveau numéro d'édition fait oublier aux téléphones leur ancienne pellicule.
function remettreAZero() {
  avecVerrou(() => {
    const memoire = PropertiesService.getScriptProperties();
    const suffixe = ' ' + Utilities.formatDate(new Date(), FUSEAU, 'yyyy-MM-dd HH-mm-ss');
    refermerAlbum();
    dossier('album').setName('Ancien album' + suffixe);
    memoire.setProperty('album', dossier('racine').createFolder('Album').getId());
    [[PELLICULES, COLONNES_PELLICULES], [PHOTOS, COLONNES_PHOTOS]].forEach(([nom, colonnes]) => {
      classeur().getSheetByName(nom).setName(nom + suffixe);
      creerOnglet(nom, colonnes);
    });
    memoire.setProperty('edition', String(Date.now()));
    SpreadsheetApp.flush();
  });
}
