/* Script à coller dans le Google Sheets des photos : Extensions > Apps Script.
   L'application n'utilise ce fichier que dans son mode essai : c'est la copie de référence.
   Il est public : n'y écrivez jamais le mot de passe, il va dans l'onglet « Réglages ».

   Après toute modification dans Apps Script :
   Déployer > Gérer les déploiements > Modifier (crayon) > Version : Nouvelle version > Déployer. */

const REGLAGES = 'Réglages';
const PELLICULES = 'Pellicules';
const PHOTOS = 'Photos';
const FUSEAU = 'Europe/Paris';

const COLONNES_REGLAGES = ['Réglage', 'Valeur', 'Explication'];
const COLONNES_PELLICULES = ['Identifiant', 'Prénom', 'Créée le'];
const COLONNES_PHOTOS = [
  'Fichier', 'Pellicule', 'Pose', 'Prénom à l\'envoi', 'Prise le', 'Reçue le', 'Largeur', 'Hauteur', 'Retirer',
];

// Garde-fous : l'adresse du script est publique
const PELLICULES_MAX = 400;
const TAILLE_MAX = 4 * 1024 * 1024;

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
  if (simplifier(demande.motDePasse) !== reglages.motDePasse) refuser('mot-de-passe');
  switch (demande.action) {
    case 'etat': return etat(reglages);
    case 'pellicule': return ouvrirPellicule(reglages, demande);
    case 'photo': return recevoirPhoto(reglages, demande);
    case 'galerie': return galerie(reglages);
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
      }, 'Retirer');
      enregistree = true;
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
    }))
    .sort((a, b) => a.prise - b.prise);
  return {
    ok: true,
    album: 'https://drive.google.com/drive/folders/' + dossier('album').getId(),
    auteurs: pellicules.map((p) => String(p['Prénom'])),
    photos: photos,
  };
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
    DriveApp.getFileById(fichier).moveTo(dossier(retirer ? 'retirees' : 'album'));
  }
}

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

function ajouterLigne(nom, colonnes, valeurs, caseACocher) {
  const onglet = classeur().getSheetByName(nom);
  const ligne = onglet.getLastRow() + 1;
  if (ligne > onglet.getMaxRows()) onglet.insertRowsAfter(onglet.getMaxRows(), 200);
  onglet.getRange(ligne, 1, 1, colonnes.length).setValues([colonnes.map((c) => cellule(valeurs[c]))]);
  if (caseACocher) onglet.getRange(ligne, colonnes.indexOf(caseACocher) + 1).insertCheckboxes();
  SpreadsheetApp.flush();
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
  creerOnglet(PELLICULES, COLONNES_PELLICULES);
  creerOnglet(PHOTOS, COLONNES_PHOTOS);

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
      '\nFin : ' + lisible(r.fin) + '\nRévélation : ' + lisible(r.revelation);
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
