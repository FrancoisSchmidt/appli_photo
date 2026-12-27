/* Les photos sont d'abord gardées sur le téléphone, puis envoyées une par une.
   Une photo n'est effacée du téléphone qu'après la confirmation du script. */

import { attendre, delaiAvantEssai, interroger, prefixe, Refus } from './serveur.js';

const promesse = (demande) => new Promise((ok, echec) => {
  demande.onsuccess = () => ok(demande.result);
  demande.onerror = () => echec(demande.error);
});

let ouverture;
function ouvrirBase() {
  ouverture ||= new Promise((ok, echec) => {
    const demande = indexedDB.open(`${prefixe}-photos`, 1);
    demande.onupgradeneeded = () => demande.result.createObjectStore('photos', { keyPath: 'numero' });
    demande.onsuccess = () => ok(demande.result);
    demande.onerror = () => echec(demande.error);
  });
  return ouverture;
}
const magasin = async (mode) => (await ouvrirBase()).transaction('photos', mode).objectStore('photos');

export const numerosEnAttente = async () => promesse((await magasin('readonly')).getAllKeys());

// Échoue si ce numéro existe déjà : deux onglets ouverts ne peuvent pas s'écraser
export async function garder(photo) {
  const depot = await magasin('readwrite');
  const ecriture = new Promise((ok, echec) => {
    depot.transaction.oncomplete = ok;
    depot.transaction.onabort = () => echec(depot.transaction.error);
  });
  depot.add(photo);
  await ecriture;
}

export async function vider() {
  await promesse((await magasin('readwrite')).clear());
}

function enBase64(octets) {
  return new Promise((ok, echec) => {
    const lecteur = new FileReader();
    lecteur.onload = () => ok(lecteur.result.split(',')[1]);
    lecteur.onerror = () => echec(lecteur.error);
    lecteur.readAsDataURL(new Blob([octets]));
  });
}

/* pellicule() renvoie l'identifiant actuel ; surChangement(nombre, enPanne) met l'écran à jour ;
   surRefus(code) règle le problème et renvoie true s'il faut garder la photo et réessayer. */
export function creerEnvoi({ pellicule, surChangement, surRefus }) {
  let actif = false;
  let reveil = () => {};

  async function vidange() {
    let echecs = 0;
    for (;;) {
      const [numero] = await numerosEnAttente();
      if (numero === undefined || !pellicule()) return;
      const photo = await promesse((await magasin('readonly')).get(numero));
      if (!photo) continue; // envoyée entre-temps par un autre onglet
      let terminee = false;
      try {
        await interroger('photo', {
          pellicule: pellicule(),
          numero,
          prise: photo.prise,
          largeur: photo.largeur,
          hauteur: photo.hauteur,
          image: await enBase64(photo.octets),
        }, 90000);
        terminee = true;
      } catch (erreur) {
        if (erreur instanceof Refus) terminee = !(await surRefus(erreur.code));
      }
      if (terminee) {
        await promesse((await magasin('readwrite')).delete(numero));
        echecs = 0;
        surChangement((await numerosEnAttente()).length, false);
      } else {
        echecs += 1;
        surChangement((await numerosEnAttente()).length, true);
        await Promise.race([attendre(delaiAvantEssai(echecs)), new Promise((ok) => { reveil = ok; })]);
      }
    }
  }

  return async function relancer() {
    reveil();
    if (actif) return;
    actif = true;
    try {
      surChangement((await numerosEnAttente()).length, false);
      await vidange();
    } catch (erreur) {
      console.error(erreur);
    } finally {
      actif = false;
    }
    // Une photo a pu être ajoutée pendant la dernière vérification
    if (pellicule() && (await numerosEnAttente().catch(() => [])).length) setTimeout(relancer, 1000);
  };
}
