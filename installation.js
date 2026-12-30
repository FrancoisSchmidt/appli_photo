/* Bouton « Ajouter à l'écran d'accueil ».
   Android : le navigateur ouvre sa propre fenêtre d'installation.
   iPhone : Apple impose de passer par le menu Partager, on affiche donc la marche à suivre. */

import { memoire } from './serveur.js';

const $ = (id) => document.getElementById(id);
const boutons = document.querySelectorAll('.ajouter-icone');
export const surIphone = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const dejaSurAccueil = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

let invitation = null;
const afficherBoutons = (visible) => boutons.forEach((b) => { b.hidden = !visible; });
afficherBoutons(!dejaSurAccueil);

// Sur iPhone, l'icône garde l'adresse affichée (voir plus bas) : un manifeste la remplacerait
if (!surIphone) {
  const lien = document.createElement('link');
  lien.rel = 'manifest';
  lien.href = 'manifest.webmanifest';
  document.head.append(lien);
}

window.addEventListener('beforeinstallprompt', (evenement) => {
  evenement.preventDefault();
  invitation = evenement;
});
window.addEventListener('appinstalled', () => afficherBoutons(false));

/* Sur iPhone, l'icône s'ouvre avec une mémoire vide, séparée de Safari. On met donc la pellicule
   dans l'adresse pendant que la marche à suivre est affichée, et seulement à ce moment-là. */
export function pelliculeDeLAdresse() {
  const parametres = new URLSearchParams(location.search);
  const id = parametres.get('p');
  return /^[0-9a-f]{32}$/.test(id || '') ? { id, prenom: parametres.get('n') || '' } : null;
}

export function preparerInstallation({ pellicule, photosEnAttente }) {
  const adresse = location.href;

  boutons.forEach((bouton) => bouton.addEventListener('click', async () => {
    if (invitation) {
      const demande = invitation;
      invitation = null; // une invitation ne sert qu'une fois
      await demande.prompt();
      return;
    }
    const enAttente = surIphone && (await photosEnAttente()) > 0;
    $('installation-attente').hidden = !enAttente;
    $('installation-iphone').hidden = !surIphone || enAttente;
    $('installation-android').hidden = surIphone;
    if (surIphone && !enAttente) {
      const film = pellicule();
      const url = new URL(adresse);
      url.searchParams.set('p', film.id);
      url.searchParams.set('n', film.prenom);
      history.replaceState(null, '', url);
      memoire.ecrire('partagee', true);
    }
    $('installation').showModal();
  }));

  $('installation-fermer').addEventListener('click', () => $('installation').close());
  $('installation').addEventListener('close', () => history.replaceState(null, '', adresse));
}
