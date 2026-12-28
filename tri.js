/* Page de tri des mariés : voir toutes les photos et cocher « Préférée » ou « Retirer ».
   Les images passent par le script Google, car les fichiers restent privés jusqu'à la révélation. */

import { attendre, interroger, memoire, modeEssai, Refus } from './serveur.js';

const $ = (id) => document.getElementById(id);
const CASES = ['Préférée', 'Retirer'];
const PAR_LOT = 6;
const GRANDES_GARDEES = 8;

let motDePasse = memoire.lire('mot-de-passe-maries');
let photos = [];
let liste = [];
let courante = -1;
const miniatures = new Map();
const grandes = new Map(); // promesses des dernières photos ouvertes

const messages = {
  'mot-de-passe': "Ce n'est pas le bon mot de passe. Il se trouve dans l'onglet « Réglages » du tableau.",
  'maries-ferme': "Page fermée. Dans l'onglet « Réglages » du tableau, remplissez « Mot de passe des mariés » : 8 caractères au moins, différent de celui des invités.",
};
const PANNE = 'Google ne répond pas. Vérifiez le réseau et réessayez.';

// Une panne passagère est réessayée, un refus clair ne l'est pas
async function demander(action, donnees = {}) {
  for (let essai = 1; ; essai += 1) {
    try {
      return await interroger(action, { motDePasse, ...donnees }, 60000);
    } catch (erreur) {
      if (erreur instanceof Refus && messages[erreur.code]) fermerAcces(messages[erreur.code]);
      if (erreur instanceof Refus || essai === 3) throw erreur;
      await attendre(essai * 1500);
    }
  }
}

function annoncer(texte = '') {
  $('etat').textContent = texte;
  $('etat').hidden = !texte;
}

/* ---------- Accès ---------- */

function montrerEcran(nom) {
  document.body.dataset.ecran = nom === 'tri' ? 'galerie' : nom;
  $('acces').hidden = nom !== 'acces';
  $('tri').hidden = nom !== 'tri';
}

function fermerAcces(raison = '') {
  memoire.effacer('mot-de-passe-maries');
  motDePasse = null;
  photos = [];
  liste = [];
  miniatures.clear();
  grandes.clear();
  $('visionneuse').close();
  $('photos').replaceChildren();
  $('mot-de-passe').value = '';
  $('acces-erreur').textContent = raison;
  annoncer();
  montrerEcran('acces');
}

$('form-acces').addEventListener('submit', async (e) => {
  e.preventDefault();
  const bouton = e.submitter || e.target.querySelector('button');
  if (bouton.disabled) return;
  motDePasse = $('mot-de-passe').value.trim();
  $('acces-erreur').textContent = motDePasse ? '' : 'Écrivez le mot de passe.';
  if (!motDePasse) return;
  bouton.disabled = true;
  try {
    await charger();
    memoire.ecrire('mot-de-passe-maries', motDePasse);
  } catch (erreur) {
    if (!(erreur instanceof Refus)) $('acces-erreur').textContent = PANNE;
  } finally {
    bouton.disabled = false;
  }
});

$('quitter').addEventListener('click', async () => {
  await enregistrements;
  fermerAcces();
});

/* ---------- Liste ---------- */

async function charger() {
  annoncer('Chargement des photos…');
  try {
    await enregistrements; // sinon une case tout juste cochée reviendrait en arrière
    photos = (await demander('tri-liste')).photos;
  } finally {
    annoncer();
  }
  const choix = $('auteur').value;
  const noms = [...new Set(photos.map((p) => p.prenom))].sort((a, b) => a.localeCompare(b, 'fr'));
  $('auteur').replaceChildren(new Option('Tous les invités', ''), ...noms.map((n) => new Option(n, n)));
  $('auteur').value = noms.includes(choix) ? choix : '';
  montrerEcran('tri');
  filtrer();
}

$('actualiser').addEventListener('click', () => {
  charger().catch((erreur) => { if (!(erreur instanceof Refus)) annoncer(PANNE); });
});

function resumer() {
  const nombre = (titre) => photos.filter((p) => p[titre]).length;
  const s = (n) => (n > 1 ? 's' : '');
  const [p, r] = CASES.map(nombre);
  $('resume').textContent = photos.length
    ? `${photos.length} photo${s(photos.length)}, dont ${p} préférée${s(p)} et ${r} retirée${s(r)}. ${liste.length} affichée${s(liste.length)}.`
    : "Aucune photo pour l'instant.";
}

function creerCase(photo, titre) {
  const bouton = document.createElement('button');
  bouton.type = 'button';
  bouton.dataset.case = titre;
  bouton.textContent = titre;
  bouton.addEventListener('click', () => basculer(photo, titre));
  return bouton;
}

function creerPhoto(photo, rang) {
  const bloc = document.createElement('li');
  bloc.className = 'photo';
  bloc.dataset.id = photo.id;
  const vue = document.createElement('button');
  vue.type = 'button';
  vue.className = 'vue';
  vue.addEventListener('click', () => ouvrir(rang));
  const image = document.createElement('img');
  image.alt = `Voir en grand la photo de ${photo.prenom}, ${photo.heure}`;
  if (miniatures.get(photo.id)) image.src = miniatures.get(photo.id);
  vue.append(image);
  const nom = document.createElement('p');
  nom.textContent = `${photo.prenom}, ${photo.heure}`;
  bloc.append(vue, nom, ...CASES.map((titre) => creerCase(photo, titre)));
  marquerBloc(bloc, photo);
  return bloc;
}

function filtrer() {
  const titre = $('filtre').value;
  const auteur = $('auteur').value;
  liste = photos.filter((p) => (!titre || p[titre]) && (!auteur || p.prenom === auteur));
  observateur.disconnect();
  aCharger.clear();
  $('photos').replaceChildren(...liste.map(creerPhoto));
  for (const bloc of $('photos').children) if (!miniatures.has(bloc.dataset.id)) observateur.observe(bloc);
  resumer();
}
$('filtre').addEventListener('change', filtrer);
$('auteur').addEventListener('change', filtrer);

/* ---------- Miniatures : seulement celles qui approchent de l'écran ---------- */

const aCharger = new Set();
let enCharge = false;
const observateur = new IntersectionObserver((entrees) => {
  entrees.forEach(({ target, isIntersecting }) => {
    if (isIntersecting && !miniatures.has(target.dataset.id)) aCharger.add(target.dataset.id);
    else aCharger.delete(target.dataset.id);
  });
  chargerMiniatures();
}, { rootMargin: '600px 0px' });

const blocDe = (id) => $('photos').querySelector(`[data-id="${CSS.escape(id)}"]`);

async function chargerMiniatures() {
  if (enCharge) return;
  enCharge = true;
  try {
    while (aCharger.size) {
      const lot = [...aCharger].slice(0, PAR_LOT);
      const { images } = await demander('tri-miniatures', { ids: lot });
      if (!motDePasse) return; // page refermée entre-temps
      lot.forEach((id, i) => {
        aCharger.delete(id);
        miniatures.set(id, images[i]);
        const bloc = blocDe(id);
        if (!bloc) return;
        observateur.unobserve(bloc);
        if (images[i]) bloc.querySelector('img').src = images[i];
      });
    }
  } catch (erreur) {
    aCharger.clear();
    if (!(erreur instanceof Refus)) annoncer(`${PANNE} Touchez « Actualiser ».`);
  } finally {
    enCharge = false;
  }
}

/* ---------- Cases : affichées tout de suite, enregistrées l'une après l'autre ---------- */

let enregistrements = Promise.resolve();
let restants = 0;

function marquerBloc(bloc, photo) {
  bloc.classList.toggle('retiree', photo['Retirer']);
  bloc.querySelectorAll('[data-case]').forEach((b) => b.setAttribute('aria-pressed', photo[b.dataset.case]));
}

function marquer(photo) {
  const bloc = blocDe(photo.id);
  if (bloc) marquerBloc(bloc, photo);
  if (liste[courante] === photo) marquerBloc($('visionneuse'), photo);
  resumer();
}

function basculer(photo, titre) {
  const valeur = !photo[titre];
  photo[titre] = valeur;
  marquer(photo);
  restants += 1;
  annoncer('Enregistrement…');
  enregistrements = enregistrements.then(async () => {
    let echec = false;
    try {
      await demander('tri-cocher', { id: photo.id, titre, valeur });
    } catch {
      echec = true;
      if (photo[titre] === valeur) { // pas rechangée depuis
        photo[titre] = !valeur;
        marquer(photo);
      }
    }
    restants -= 1;
    if (!motDePasse) return;
    if (echec) annoncer(`Une case n'a pas été enregistrée, elle est revenue en arrière. ${PANNE}`);
    else if (!restants) annoncer();
  });
}

window.addEventListener('beforeunload', (e) => { if (restants) e.preventDefault(); });

/* ---------- Photo en grand ---------- */

function chargerGrande(id) {
  if (!grandes.has(id)) {
    const promesse = demander('tri-grande', { id }).then((r) => r.image);
    promesse.catch(() => grandes.delete(id));
    grandes.set(id, promesse);
    if (grandes.size > GRANDES_GARDEES) grandes.delete(grandes.keys().next().value);
  }
  return grandes.get(id);
}

async function montrer(rang) {
  courante = rang;
  const photo = liste[rang];
  const legende = `${photo.prenom}, ${photo.heure}`;
  $('grande').alt = `Photo de ${photo.prenom}`;
  $('grande').src = miniatures.get(photo.id) || 'data:,';
  $('legende').textContent = legende;
  $('precedente').disabled = rang === 0;
  $('suivante').disabled = rang === liste.length - 1;
  marquerBloc($('visionneuse'), photo);
  try {
    const image = await chargerGrande(photo.id);
    if (liste[courante] !== photo) return;
    $('grande').src = image;
    if (liste[rang + 1]) chargerGrande(liste[rang + 1].id).catch(() => {}); // la suivante, d'avance
  } catch {
    if (liste[courante] === photo) $('legende').textContent = `${legende} (photo nette indisponible)`;
  }
}

function ouvrir(rang) {
  montrer(rang);
  $('visionneuse').showModal();
}
const deplacer = (pas) => { if (liste[courante + pas]) montrer(courante + pas); };

$('precedente').addEventListener('click', () => deplacer(-1));
$('suivante').addEventListener('click', () => deplacer(1));
$('fermer').addEventListener('click', () => $('visionneuse').close());
$('visionneuse').querySelectorAll('[data-case]').forEach((b) =>
  b.addEventListener('click', () => basculer(liste[courante], b.dataset.case)));
$('visionneuse').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') deplacer(-1);
  if (e.key === 'ArrowRight') deplacer(1);
});
$('visionneuse').addEventListener('close', () => {
  const photo = liste[courante];
  courante = -1;
  if (photo) blocDe(photo.id)?.scrollIntoView({ block: 'nearest' });
});
let depart = null;
$('grande').addEventListener('touchstart', (e) => {
  depart = e.touches.length === 1 ? e.touches[0].clientX : null;
}, { passive: true });
$('grande').addEventListener('touchend', (e) => {
  if (depart === null || window.visualViewport?.scale > 1.05) return;
  const ecart = e.changedTouches[0].clientX - depart;
  if (Math.abs(ecart) > 50) deplacer(ecart < 0 ? 1 : -1);
});

/* ---------- Démarrage ---------- */

$('essai').hidden = !modeEssai;
if (motDePasse) {
  charger().catch((erreur) => {
    if (erreur instanceof Refus) return;
    montrerEcran('acces'); // le mot de passe reste mémorisé pour la prochaine visite
    $('acces-erreur').textContent = PANNE;
  });
} else {
  montrerEcran('acces');
}
