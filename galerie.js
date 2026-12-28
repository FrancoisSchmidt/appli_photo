/* La galerie commune du lendemain : toutes les photos, avec le prénom de leur auteur */

import { adresseFichier, adressePhoto, attendre, delaiAvantEssai, interroger, Refus } from './serveur.js';

const $ = (id) => document.getElementById(id);
const heure = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
const essaisParImage = 4;

let auteurs = [];
let photos = [];
let visibles = []; // photos parcourues dans la vue en grand
let courante = 0;
let chargement = null;
let derniereLecture = 0;
let aRafraichir = false;

const auteurDe = (photo) => auteurs[photo.auteur];

// Google Drive refuse parfois une image quand il est très sollicité : on réessaie un peu plus tard
function chargerImage(image, id, largeur) {
  let essais = 0;
  image.referrerPolicy = 'no-referrer';
  image.onerror = async () => {
    essais += 1;
    if (essais >= essaisParImage) return;
    await attendre(delaiAvantEssai(essais));
    if (image.dataset.photo === id) image.src = `${adressePhoto(id, largeur)}#${essais}`;
  };
  image.dataset.photo = id;
  image.src = adressePhoto(id, largeur);
}

function creerTirage(photo, rang, liste) {
  const ligne = document.createElement('li');
  const bouton = document.createElement('button');
  bouton.type = 'button';
  bouton.className = 'tirage';
  const image = document.createElement('img');
  image.loading = 'lazy';
  image.alt = '';
  chargerImage(image, photo.id, 480);
  const nom = document.createElement('span');
  nom.textContent = `Photo de ${auteurDe(photo)}`;
  bouton.append(image, nom);
  bouton.addEventListener('click', () => ouvrir(liste, rang));
  ligne.append(bouton);
  return ligne;
}

function afficherTirages() {
  const choix = $('filtre').value;
  const liste = choix === '' ? photos : photos.filter((p) => p.auteur === Number(choix));
  // Les préférées des mariés viennent en premier, et restent à leur place dans l'ensemble
  const preferees = choix === '' ? photos.filter((p) => p.preferee) : [];
  $('preferees').hidden = !preferees.length;
  $('tirages-preferees').replaceChildren(...preferees.map(creerTirage));
  $('tirages').replaceChildren(...liste.map(creerTirage));
}

function remplirFiltre() {
  const choix = $('filtre').value;
  const nombres = new Map();
  photos.forEach((p) => nombres.set(p.auteur, (nombres.get(p.auteur) || 0) + 1));
  const options = [...nombres.keys()]
    .sort((a, b) => auteurs[a].localeCompare(auteurs[b], 'fr'))
    .map((rang) => new Option(`${auteurs[rang]} (${nombres.get(rang)})`, rang));
  $('filtre').replaceChildren(new Option(`tout le monde (${photos.length})`, ''), ...options);
  $('filtre').value = nombres.has(Number(choix)) && choix !== '' ? choix : '';
}

/* ---------- Photo en grand ---------- */

function montrer(rang) {
  courante = rang;
  const photo = visibles[rang];
  $('grande').alt = `Photo de ${auteurDe(photo)}`;
  $('grande').removeAttribute('src');
  chargerImage($('grande'), photo.id, 1920);
  $('legende').textContent = `Photo de ${auteurDe(photo)}, à ${heure.format(photo.prise).replace(':', 'h')}`;
  $('telecharger').href = adresseFichier(photo.id);
  $('precedente').disabled = rang === 0;
  $('suivante').disabled = rang === visibles.length - 1;
}

function ouvrir(liste, rang) {
  visibles = liste;
  montrer(rang);
  $('visionneuse').showModal();
}

const deplacer = (pas) => {
  if (visibles[courante + pas]) montrer(courante + pas);
};

$('precedente').addEventListener('click', () => deplacer(-1));
$('suivante').addEventListener('click', () => deplacer(1));
$('fermer').addEventListener('click', () => $('visionneuse').close());
$('visionneuse').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') deplacer(-1);
  if (e.key === 'ArrowRight') deplacer(1);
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
$('filtre').addEventListener('change', afficherTirages);

// Pendant qu'une photo est affichée en grand, la mise à jour attend sa fermeture
function rafraichir() {
  aRafraichir = $('visionneuse').open;
  if (aRafraichir) return;
  remplirFiltre();
  afficherTirages();
}
$('visionneuse').addEventListener('close', () => {
  if (aRafraichir) rafraichir();
});

/* ---------- Chargement ---------- */

async function lire(surRefus) {
  if (!photos.length) $('galerie-etat').textContent = 'Développement des photos en cours…';
  for (let echecs = 1; ; echecs += 1) {
    try {
      const resultat = await interroger('galerie');
      derniereLecture = Date.now();
      $('album').href = resultat.album;
      const identique = JSON.stringify([auteurs, photos]) === JSON.stringify([resultat.auteurs, resultat.photos]);
      auteurs = resultat.auteurs;
      photos = resultat.photos;
      $('galerie-outils').hidden = !photos.length;
      const nombre = new Set(photos.map((p) => p.auteur)).size;
      $('galerie-etat').textContent = photos.length
        ? `${photos.length} photo${photos.length > 1 ? 's' : ''}, prise${photos.length > 1 ? 's' : ''} par ${nombre} invité${nombre > 1 ? 's' : ''}.`
        : "Aucune photo pour l'instant.";
      if (!identique) rafraichir();
      return;
    } catch (erreur) {
      if (erreur instanceof Refus) {
        await surRefus(erreur.code);
        // À la seconde près, le téléphone peut être en avance sur Google : on insiste
        if (erreur.code !== 'trop-tot' || document.body.dataset.ecran !== 'galerie') return;
      }
      if (!photos.length) {
        $('galerie-etat').textContent = 'Beaucoup de monde devant le labo photo. Nouvel essai dans quelques secondes…';
      }
      await attendre(delaiAvantEssai(echecs));
    }
  }
}

// Des photos en retard peuvent encore arriver : relecture au retour sur la page, une fois par minute au plus
export function ouvrirGalerie(surRefus) {
  if (chargement || Date.now() - derniereLecture < 60000) return;
  chargement = lire(surRefus).finally(() => { chargement = null; });
}

export function oublierGalerie() {
  auteurs = [];
  photos = [];
  derniereLecture = 0;
  if ($('visionneuse').open) $('visionneuse').close();
  $('preferees').hidden = true;
  $('tirages-preferees').replaceChildren();
  $('tirages').replaceChildren();
}
