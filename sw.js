/* Garde une copie de l'application : la page s'ouvre même quand le réseau est mauvais.
   Le réseau reste prioritaire, une mise à jour est donc visible tout de suite. */

const COPIE = 'jetable-v7';
const FICHIERS = [
  './', 'style.css', 'icone.svg', 'images/logo.svg', 'images/alerion.svg', 'images/hero-mobile.svg', 'reglages.js', 'serveur.js', 'appareil.js', 'envoi.js', 'galerie.js', 'installation.js', 'app.js',
];
const PATIENCE = 4000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(COPIE).then((copie) => copie.addAll(FICHIERS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil(
  // Efface les copies des versions précédentes de l'application, et seulement celles-là
  caches.keys()
    .then((noms) => Promise.all(noms.filter((n) => n.startsWith('jetable-') && n !== COPIE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()),
));

self.addEventListener('fetch', (e) => {
  const adresse = new URL(e.request.url);
  if (e.request.method !== 'GET' || adresse.origin !== location.origin) return;
  e.respondWith(repondre(e.request));
});

async function repondre(requete) {
  const copie = await caches.open(COPIE);
  const reseau = fetch(requete, { cache: 'no-cache' }).then((reponse) => {
    if (reponse.ok) copie.put(requete, reponse.clone());
    return reponse;
  });
  const lent = new Promise((_, echec) => { setTimeout(echec, PATIENCE); });
  try {
    return await Promise.race([reseau, lent]);
  } catch {
    return (await copie.match(requete, { ignoreSearch: true })) || reseau;
  }
}
