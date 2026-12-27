/* Échanges avec le script Google, mémoire du téléphone et heure exacte */

import { REGLAGES } from './reglages.js';

export const modeEssai = !REGLAGES.adresseScript || new URLSearchParams(location.search).has('essai');
export const prefixe = modeEssai ? 'jetable-essai' : 'jetable';
export const essai = modeEssai ? await import('./essais/faux-google.js') : null;

// Petite mémoire durable. Sans localStorage, elle ne dure que le temps de la visite.
const secours = new Map();
export const memoire = {
  lire(nom) {
    try {
      return JSON.parse(localStorage.getItem(`${prefixe}-${nom}`));
    } catch {
      return secours.get(nom) ?? null;
    }
  },
  ecrire(nom, valeur) {
    secours.set(nom, valeur);
    try {
      localStorage.setItem(`${prefixe}-${nom}`, JSON.stringify(valeur));
    } catch {
      // Navigation privée ou mémoire pleine : on garde la valeur en mémoire vive
    }
  },
  effacer(nom) {
    secours.delete(nom);
    try {
      localStorage.removeItem(`${prefixe}-${nom}`);
    } catch {
      // Rien à effacer
    }
  },
};

// Réponse claire du script (« mot-de-passe », « trop-tot »…), à ne pas confondre avec une panne
export class Refus extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export async function interroger(action, donnees = {}, delai = 30000) {
  const corps = JSON.stringify({ action, motDePasse: memoire.lire('mot-de-passe'), ...donnees });
  let resultat;
  if (modeEssai) {
    resultat = await essai.repondre(corps);
  } else {
    const arret = new AbortController();
    const minuterie = setTimeout(() => arret.abort(), delai);
    try {
      // Sans en-tête particulier : le navigateur bloquerait la requête vers Google sinon
      const retour = await fetch(REGLAGES.adresseScript, { method: 'POST', body: corps, signal: arret.signal });
      resultat = await retour.json();
    } finally {
      clearTimeout(minuterie);
    }
  }
  if (!resultat.ok) {
    // « technique » : Google est débordé ou en erreur, un nouvel essai peut suffire
    throw resultat.erreur === 'technique' ? new Error('technique') : new Refus(resultat.erreur);
  }
  return resultat;
}

export const attendre = (duree) => new Promise((suite) => { setTimeout(suite, duree); });

// 2 s, 4 s, 8 s… jusqu'à 1 min, avec une part de hasard pour que les téléphones ne réessaient pas ensemble
export const delaiAvantEssai = (echecs) =>
  Math.min(60000, 2000 * 2 ** (echecs - 1)) * (0.5 + Math.random());

// L'heure du script fait foi : un téléphone mal réglé n'ouvre rien en avance
let decalage = memoire.lire('decalage') || 0;
export const maintenant = () => Date.now() + decalage;
export function reglerHeure(heureDuScript) {
  decalage = heureDuScript - Date.now();
  memoire.ecrire('decalage', decalage);
}

export const adressePhoto = (id, largeur) => (modeEssai
  ? essai.adressePhoto(id)
  : `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${largeur}`);
export const adresseFichier = (id) => (modeEssai
  ? essai.adressePhoto(id)
  : `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`);
