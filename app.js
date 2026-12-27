/* Enchaînement des écrans */

import { REGLAGES } from './reglages.js';
import { Appareil, jouerDeclic, lireFichier } from './appareil.js';
import { creerEnvoi, garder, numerosEnAttente, vider } from './envoi.js';
import { oublierGalerie, ouvrirGalerie } from './galerie.js';
import { pelliculeDeLAdresse, preparerInstallation } from './installation.js';
import { attendre, essai, interroger, maintenant, memoire, modeEssai, Refus, reglerHeure } from './serveur.js';

const $ = (id) => document.getElementById(id);
const PANNE = "La connexion n'a pas fonctionné. Vérifiez votre réseau, puis réessayez.";
const MAUVAIS_MOT_DE_PASSE = "Ce n'est pas le bon mot de passe. Il est écrit à côté du QR code.";

let reglages = memoire.lire('reglages'); // dates, nombre de poses, édition
let pellicule = memoire.lire('pellicule'); // { id, prenom, edition, prises }
let ecran = 'chargement';
let occupe = false;

const appareil = new Appareil($('video'), $('eclair'));

document.title = REGLAGES.titre;
document.querySelector('.titre').textContent = REGLAGES.titre;

/* ---------- Réglages et pellicule ---------- */

async function actualiserReglages() {
  const resultat = await interroger('etat');
  reglerHeure(resultat.maintenant);
  const ancienne = pellicule?.edition || reglages?.edition;
  reglages = resultat;
  memoire.ecrire('reglages', reglages);
  // Remise à zéro après une répétition : l'ancienne pellicule est oubliée
  if (ancienne && ancienne !== reglages.edition) {
    pellicule = null;
    memoire.effacer('pellicule');
    memoire.effacer('identifiant');
    await vider().catch(() => {});
    oublierGalerie();
  }
}

function noterPrises(nombre) {
  pellicule.prises = Math.max(pellicule.prises, nombre);
  memoire.ecrire('pellicule', pellicule);
}

// Après une interruption, le compteur repart du plus grand numéro connu
async function recalerCompteur() {
  if (!pellicule) return;
  const numeros = await numerosEnAttente().catch(() => []);
  noterPrises(Math.max(0, ...numeros));
}

async function ouvrirPellicule(prenom, confirme) {
  const id = pellicule?.id || memoire.lire('identifiant') || nouvelIdentifiant();
  memoire.ecrire('identifiant', id); // un second essai retrouve la même pellicule
  const resultat = await interroger('pellicule', { pellicule: id, prenom, confirme });
  pellicule = { id, prenom: resultat.prenom, edition: resultat.edition, prises: pellicule?.prises || 0 };
  noterPrises(Math.max(0, ...resultat.prises));
  memoire.effacer('identifiant');
}

// Ouverture depuis l'icône d'un iPhone : on retrouve la pellicule commencée dans Safari
async function reprendrePellicule() {
  const film = pelliculeDeLAdresse();
  if (!film || pellicule || maintenant() >= reglages.fin) return;
  memoire.ecrire('identifiant', film.id); // sert aussi si l'invité doit retaper son prénom
  memoire.ecrire('partagee', true);
  await ouvrirPellicule(film.prenom).catch(() => {});
}

// Pellicule partagée entre Safari et l'icône : le compteur se recale sur les photos reçues par Google
async function synchroniserPellicule() {
  if (!pellicule || !memoire.lire('partagee')) return;
  await ouvrirPellicule(pellicule.prenom, true);
  afficherCompteur();
}

function nouvelIdentifiant() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (o) => o.toString(16).padStart(2, '0')).join('');
}

/* ---------- Écrans ---------- */

function ecranVoulu() {
  if (!memoire.lire('mot-de-passe')) return 'mot-de-passe';
  if (!reglages) return 'chargement';
  const heure = maintenant();
  if (heure >= reglages.revelation) return 'galerie';
  if (heure < reglages.ouverture) return 'attente';
  if (heure >= reglages.fin) return 'finie';
  if (!pellicule) return 'prenom';
  return pellicule.prises >= reglages.poses ? 'finie' : 'viseur';
}

function afficher() {
  const voulu = ecranVoulu();
  if (voulu === ecran || occupe) return;
  ecran = voulu;
  document.body.dataset.ecran = ecran;
  document.querySelectorAll('[data-pour]').forEach((bloc) => { bloc.hidden = bloc.dataset.pour !== ecran; });
  window.scrollTo(0, 0);
  remplirTextes();
  actualiserRebours();
  if (ecran === 'viseur') demarrerCamera();
  else appareil.arreter();
  if (ecran === 'galerie') ouvrirGalerie(surRefus);
  if (ecran === 'mot-de-passe') $('mot-de-passe').value = '';
}

const enClair = (date) => new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris',
}).format(date).replace(/(\d\d):(\d\d)$/, '$1h$2');

function remplirTextes() {
  if (!reglages) return;
  document.querySelector('.poses-total').textContent = reglages.poses;
  document.querySelector('.date-ouverture').textContent = enClair(reglages.ouverture);
  document.querySelector('.date-revelation').textContent = enClair(reglages.revelation);
  $('finie-titre').textContent = pellicule && pellicule.prises >= reglages.poses
    ? `Pellicule terminée, merci ${pellicule.prenom} !`.replace(' !', '\u00a0!')
    : 'Les prises de vue sont terminées';
  afficherCompteur();
}

function afficherCompteur() {
  if (!pellicule || !reglages) return;
  const reste = Math.max(0, reglages.poses - pellicule.prises);
  $('restantes').textContent = reste;
  $('restantes-texte').textContent = `photo${reste > 1 ? 's' : ''} restante${reste > 1 ? 's' : ''}`;
}

function actualiserRebours() {
  if (ecran !== 'attente' && ecran !== 'finie') return;
  const cible = ecran === 'attente' ? reglages.ouverture : reglages.revelation;
  const reste = Math.max(0, Math.ceil((cible - maintenant()) / 1000));
  const jours = Math.floor(reste / 86400);
  const deux = (n) => String(n).padStart(2, '0');
  document.querySelector(`[data-pour=${ecran}] .rebours`).textContent =
    `${jours ? `${jours} j ` : ''}${deux(Math.floor(reste / 3600) % 24)} h ${deux(Math.floor(reste / 60) % 60)} min ${deux(reste % 60)} s`;
}

setInterval(() => {
  actualiserRebours();
  if (ecran !== 'chargement') afficher();
}, 1000);

/* ---------- Formulaires ---------- */

function gererFormulaire(formulaire, action) {
  const bouton = formulaire.querySelector('button');
  const champ = formulaire.querySelector('input');
  const erreur = formulaire.querySelector('.erreur');
  formulaire.addEventListener('submit', async (evenement) => {
    evenement.preventDefault();
    if (bouton.disabled) return;
    const libelle = bouton.textContent;
    bouton.disabled = true;
    bouton.textContent = 'Un instant…';
    erreur.textContent = '';
    let message = '';
    try {
      message = await action(champ.value.trim());
    } catch (e) {
      message = PANNE;
      if (!(e instanceof TypeError)) console.error(e);
    }
    bouton.disabled = false;
    bouton.textContent = libelle;
    if (message) {
      erreur.textContent = message;
      champ.focus();
    } else {
      champ.blur(); // referme le clavier
      afficher();
    }
  });
}

gererFormulaire($('form-mot-de-passe'), async (motDePasse) => {
  if (!motDePasse) return 'Saisissez le mot de passe écrit à côté du QR code.';
  memoire.ecrire('mot-de-passe', motDePasse);
  try {
    await actualiserReglages();
  } catch (erreur) {
    memoire.effacer('mot-de-passe');
    if (erreur instanceof Refus) return MAUVAIS_MOT_DE_PASSE;
    throw erreur;
  }
  await reprendrePellicule();
  relancerEnvoi();
  return '';
});

let prenomPris = null;
gererFormulaire($('form-prenom'), async (prenom) => {
  if (!prenom) return 'Saisissez votre prénom.';
  try {
    await ouvrirPellicule(prenom, prenom === prenomPris);
  } catch (erreur) {
    if (!(erreur instanceof Refus)) throw erreur;
    if (erreur.code === 'prenom-pris') {
      prenomPris = prenom;
      return `Il y a déjà « ${prenom} ». Ajoutez l'initiale de votre nom, ou validez encore une fois pour garder ce prénom.`;
    }
    if (erreur.code === 'complet') return 'Toutes les pellicules ont été distribuées. Parlez-en aux mariés.';
    if (erreur.code === 'prenom') return 'Saisissez votre prénom.';
    surRefus(erreur.code);
  }
  return '';
});

/* ---------- Appareil photo ---------- */

// Le format change selon la caméra et quand le téléphone tourne
const fenetre = document.querySelector('.fenetre');
function ajusterCadre() {
  const { videoWidth, videoHeight } = $('video');
  if (!videoWidth || !videoHeight) return;
  fenetre.style.setProperty('--ratio', videoWidth / videoHeight);
  fenetre.classList.add('cadree');
}
['loadedmetadata', 'resize'].forEach((nom) => $('video').addEventListener(nom, ajusterCadre));

const pause = () => { $('declencheur').disabled = true; };

async function demarrerCamera(face) {
  pause();
  $('secours').hidden = true;
  let probleme = null;
  try {
    await appareil.demarrer(face);
  } catch (erreur) {
    probleme = erreur;
  }
  if (ecran !== 'viseur') return;
  if (probleme) {
    $('secours-texte').textContent = {
      NotAllowedError: "L'accès à la caméra est refusé. Autorisez-la pour ce site dans les réglages de votre navigateur, puis réessayez.",
      NotSupportedError: "Ce navigateur ne donne pas accès à la caméra. Ouvrez cette page dans Safari sur iPhone, ou dans Chrome sur Android.",
    }[probleme.name] || "La caméra ne répond pas. Fermez les autres applications qui l'utilisent, puis réessayez.";
    $('secours').hidden = false;
    fenetre.classList.remove('cadree'); // toute la place pour le message
  }
  afficherOptions();
  $('declencheur').disabled = Boolean(probleme);
}

function afficherOptions() {
  const flash = memoire.lire('flash') === true;
  $('flash').disabled = !appareil.flashPossible;
  $('flash').textContent = appareil.flashPossible ? `Flash ${flash ? 'activé' : 'coupé'}` : 'Flash indisponible';
  $('flash').setAttribute('aria-pressed', String(flash && appareil.flashPossible));
  $('retourner').textContent = appareil.estSelfie ? 'Caméra arrière' : 'Selfie';
  const son = memoire.lire('son') !== false;
  $('son').textContent = `Son ${son ? 'activé' : 'coupé'}`;
  $('son').setAttribute('aria-pressed', String(son));
}

function declic() {
  document.body.classList.add('prise');
  if (memoire.lire('son') !== false) jouerDeclic();
  setTimeout(() => document.body.classList.remove('prise'), 250);
}

// capturer() renvoie { octets, largeur, hauteur }
async function prendre(capturer) {
  if (occupe || !pellicule || pellicule.prises >= reglages.poses || maintenant() >= reglages.fin) return;
  occupe = true; // l'écran ne change pas pendant la prise
  pause();
  try {
    const prise = maintenant();
    const photo = await capturer();
    // Le compteur ne baisse qu'une fois la photo bien enregistrée sur le téléphone
    const numero = pellicule.prises + 1;
    await garder({ numero, prise, ...photo });
    noterPrises(numero);
    afficherCompteur();
    relancerEnvoi();
    document.body.classList.add('rembobinage');
    await attendre(950);
  } catch (erreur) {
    console.error(erreur);
    await recalerCompteur();
    afficherCompteur();
    annoncer("La photo n'a pas été prise. Réessayez.");
  } finally {
    document.body.classList.remove('rembobinage');
    occupe = false;
    $('declencheur').disabled = !$('secours').hidden;
    afficher();
  }
}

$('declencheur').addEventListener('click', () => prendre(() => appareil.prendre(memoire.lire('flash') === true, declic)));
$('secours-fichier').addEventListener('change', async ({ target }) => {
  const [fichier] = target.files;
  if (fichier) await prendre(() => lireFichier(fichier));
  target.value = '';
});
$('secours-reessayer').addEventListener('click', () => demarrerCamera());
$('retourner').addEventListener('click', () => {
  if (!occupe) demarrerCamera(appareil.estSelfie ? 'environment' : 'user');
});
$('flash').addEventListener('click', () => {
  memoire.ecrire('flash', memoire.lire('flash') !== true);
  afficherOptions();
});
$('son').addEventListener('click', () => {
  memoire.ecrire('son', memoire.lire('son') === false);
  afficherOptions();
});

/* ---------- Envoi ---------- */

let effacement;
function annoncer(message, duree = 5000) {
  clearTimeout(effacement);
  $('etat').textContent = message;
  $('etat').hidden = !message;
  if (message && duree) effacement = setTimeout(() => annoncer(''), duree);
}

const relancerEnvoi = creerEnvoi({
  pellicule: () => pellicule?.id,
  surChangement(nombre, enPanne) {
    if (!nombre) annoncer('');
    else if (enPanne) {
      annoncer(`Réseau faible : ${nombre} photo${nombre > 1 ? 's' : ''} en attente. Gardez cette page ouverte.`.replace(' :', '\u00a0:'), 0);
    } else annoncer(`Envoi de ${nombre} photo${nombre > 1 ? 's' : ''}. Gardez cette page ouverte.`, 0);
  },
  surRefus,
});

// Renvoie true s'il faut garder la photo et réessayer
async function surRefus(code) {
  if (code === 'mot-de-passe') {
    memoire.effacer('mot-de-passe');
    afficher();
    return true;
  }
  if (['pellicule-inconnue', 'pas-ouvert', 'trop-tot'].includes(code)) {
    // Dates changées ou remise à zéro : on relit les réglages
    try {
      await actualiserReglages();
      if (code === 'pellicule-inconnue' && pellicule) await ouvrirPellicule(pellicule.prenom, true);
    } catch {
      // Nouvel essai au prochain envoi
    }
    afficher();
    return true;
  }
  console.error(`Photo refusée : ${code}`);
  annoncer("Une photo n'a pas pu être acceptée.");
  return false;
}

/* ---------- Démarrage et retour sur la page ---------- */

async function demarrer() {
  $('reessayer').hidden = true;
  if (memoire.lire('mot-de-passe')) {
    try {
      await actualiserReglages();
      await reprendrePellicule();
      await synchroniserPellicule().catch(() => {});
    } catch (erreur) {
      if (erreur instanceof Refus) memoire.effacer('mot-de-passe');
      else if (!reglages) {
        $('chargement-texte').textContent = PANNE;
        $('reessayer').hidden = false;
        return;
      }
      // Sinon, les réglages gardés en mémoire suffisent pour prendre des photos hors réseau
    }
  }
  await recalerCompteur();
  afficher();
  relancerEnvoi();
}

$('reessayer').addEventListener('click', demarrer);
window.addEventListener('online', () => relancerEnvoi());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (!occupe) appareil.arreter();
    return;
  }
  relancerEnvoi();
  if (ecran === 'viseur' && !occupe) demarrerCamera();
  if (!memoire.lire('mot-de-passe')) return;
  actualiserReglages().then(synchroniserPellicule).catch(() => {}).then(() => {
    remplirTextes();
    if (ecran === 'galerie' && ecranVoulu() === 'galerie') ouvrirGalerie(surRefus);
  });
});

if (modeEssai) {
  $('essai').hidden = false;
  $('essai-lendemain').addEventListener('click', async () => {
    essai.leLendemain();
    await actualiserReglages().catch(() => {});
    afficher();
  });
  $('essai-recommencer').addEventListener('click', () => {
    essai.recommencer();
    ['mot-de-passe', 'reglages'].forEach((nom) => memoire.effacer(nom));
    location.reload();
  });
}

preparerInstallation({
  // Avant le prénom, le numéro de pellicule est réservé : Safari et l'icône auront la même
  pellicule() {
    if (pellicule) return pellicule;
    const id = memoire.lire('identifiant') || nouvelIdentifiant();
    memoire.ecrire('identifiant', id);
    return { id, prenom: '' };
  },
  photosEnAttente: async () => (await numerosEnAttente().catch(() => [])).length,
});

navigator.storage?.persist?.().catch(() => {});
navigator.serviceWorker?.register('sw.js').catch(() => {});
demarrer();
