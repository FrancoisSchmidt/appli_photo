/* Mode essai : exécute le vrai script google/script-photos.js dans le navigateur,
   avec une imitation de Google Sheets et de Drive. Rien ne quitte le téléphone.
   Le mot de passe du mode essai est « essai », et « essai-maries » pour la page de tri. */

const CLE = 'jetable-faux-google';
const HEURE = 3600000;

/* ---------- Mémoire : tableau dans localStorage, fichiers dans IndexedDB ---------- */

const promesse = (demande) => new Promise((ok, echec) => {
  demande.onsuccess = () => ok(demande.result);
  demande.onerror = () => echec(demande.error);
});
const ouverture = indexedDB.open(CLE, 1);
ouverture.onupgradeneeded = () => ouverture.result.createObjectStore('fichiers');
const base = await promesse(ouverture);
const magasin = (mode) => base.transaction('fichiers', mode).objectStore('fichiers');

function serialiser(valeur) {
  return JSON.stringify(valeur, function remplacer(cle, v) {
    return this[cle] instanceof Date ? { date: this[cle].getTime() } : v;
  });
}
const deserialiser = (texte) => JSON.parse(texte, (cle, v) =>
  (v && typeof v === 'object' && typeof v.date === 'number' && Object.keys(v).length === 1 ? new Date(v.date) : v));

const donnees = deserialiser(localStorage.getItem(CLE) || 'null') || {
  onglets: {}, proprietes: {}, dossiers: {}, fichiers: {}, compteur: 0,
};
const octets = {};
for (const id of Object.keys(donnees.fichiers)) octets[id] = await promesse(magasin('readonly').get(id));
const enregistrer = () => localStorage.setItem(CLE, serialiser(donnees));

/* ---------- Imitation des services Google ---------- */

const creerPlage = (nom, ligne, colonne, nbLignes = 1, nbColonnes = 1) => {
  const cases = donnees.onglets[nom];
  const plage = {
    getSheet: () => creerOnglet(nom),
    getRow: () => ligne,
    getLastRow: () => ligne + nbLignes - 1,
    getColumn: () => colonne,
    getLastColumn: () => colonne + nbColonnes - 1,
    getValues: () => Array.from({ length: nbLignes }, (_, i) =>
      Array.from({ length: nbColonnes }, (_, j) => cases[ligne - 1 + i]?.[colonne - 1 + j] ?? '')),
    getValue: () => plage.getValues()[0][0],
    setValues: (valeurs) => {
      if (valeurs.length !== nbLignes || valeurs.some((v) => v.length !== nbColonnes)) {
        throw new Error('Dimensions incorrectes');
      }
      valeurs.forEach((v, i) => {
        cases[ligne - 1 + i] ||= [];
        v.forEach((valeur, j) => {
          // Comme dans Google Sheets, l'apostrophe de tête force le texte et n'est pas relue
          cases[ligne - 1 + i][colonne - 1 + j] =
            typeof valeur === 'string' && valeur.startsWith("'") ? valeur.slice(1) : valeur;
        });
      });
      return plage;
    },
    setValue: (valeur) => plage.setValues([[valeur]]),
    setFormulas: (formules) => plage.setValues(formules),
    insertCheckboxes: () => plage.setValues(plage.getValues().map((l) => l.map((v) => v === true))),
    setNumberFormat: () => plage,
    setFontWeight: () => plage,
  };
  return plage;
};

const creerOnglet = (depart) => {
  let nom = depart;
  const cases = donnees.onglets[nom];
  return {
    getName: () => nom,
    setName: (nouveau) => {
      delete donnees.onglets[nom];
      nom = nouveau;
      donnees.onglets[nom] = cases;
    },
    getLastRow: () => cases.length,
    getMaxRows: () => 1000,
    insertRowsAfter: () => {},
    setFrozenRows: () => {},
    getRange: (l, c, nl, nc) => creerPlage(nom, l, c, nl, nc),
    getDataRange: () => creerPlage(nom, 1, 1, cases.length, Math.max(...cases.map((l) => l.length))),
  };
};

const tableau = {
  getSheetByName: (nom) => (donnees.onglets[nom] ? creerOnglet(nom) : null),
  insertSheet: (nom) => {
    donnees.onglets[nom] = [];
    return creerOnglet(nom);
  },
  setSpreadsheetTimeZone: () => {},
  setSpreadsheetLocale: () => {},
};

const nouvelId = (type) => `${type}-${(donnees.compteur += 1)}-${Math.random().toString(36).slice(2, 10)}`;

const creerDossier = (id) => ({
  getId: () => id,
  createFolder: (nom) => nouveauDossier(nom),
  setName: (nom) => { donnees.dossiers[id].nom = nom; },
  setSharing: (acces) => { donnees.dossiers[id].partage = acces; },
  createFile: (blob) => {
    const fichier = nouvelId('fichier');
    donnees.fichiers[fichier] = { nom: blob.nom, dossier: id };
    octets[fichier] = blob.octets;
    magasin('readwrite').put(blob.octets, fichier);
    return creerFichier(fichier);
  },
});
const nouveauDossier = (nom) => {
  const id = nouvelId('dossier');
  donnees.dossiers[id] = { nom, partage: 'prive' };
  return creerDossier(id);
};
const creerFichier = (id) => ({
  getId: () => id,
  getThumbnail: () => null,
  getBlob: () => ({ getContentType: () => 'image/jpeg', getBytes: () => octets[id] }),
  moveTo: (dossier) => { donnees.fichiers[id].dossier = dossier.getId(); },
  setTrashed: () => {
    delete donnees.fichiers[id];
    delete octets[id];
    magasin('readwrite').delete(id);
  },
});

const declencheur = { timeBased: () => declencheur, everyMinutes: () => declencheur, forSpreadsheet: () => declencheur, onEdit: () => declencheur, create: () => {} };
const cache = new Map();

const services = {
  SpreadsheetApp: { getActiveSpreadsheet: () => tableau, flush: () => {} },
  DriveApp: {
    createFolder: nouveauDossier,
    getFolderById: (id) => {
      if (!donnees.dossiers[id]) throw new Error('Dossier introuvable');
      return creerDossier(id);
    },
    getFileById: (id) => {
      if (!donnees.fichiers[id]) throw new Error('Fichier introuvable');
      return creerFichier(id);
    },
    Access: { ANYONE_WITH_LINK: 'lien', PRIVATE: 'prive' },
    Permission: { VIEW: 'lecture', EDIT: 'modification' },
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: (nom) => donnees.proprietes[nom] ?? null,
      setProperty: (nom, valeur) => { donnees.proprietes[nom] = String(valeur); },
      deleteProperty: (nom) => { delete donnees.proprietes[nom]; },
    }),
  },
  CacheService: {
    getScriptCache: () => ({
      get: (nom) => cache.get(nom) ?? null,
      put: (nom, valeur) => { cache.set(nom, valeur); },
      remove: (nom) => { cache.delete(nom); },
    }),
  },
  LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
  ContentService: {
    MimeType: { JSON: 'json' },
    createTextOutput: (texte) => ({ texte, setMimeType() { return this; } }),
  },
  ScriptApp: { getProjectTriggers: () => [], deleteTrigger: () => {}, newTrigger: () => declencheur },
  Utilities: {
    base64Decode: (texte) => Int8Array.from(atob(texte), (c) => c.charCodeAt(0)),
    base64Encode: (contenu) => btoa(Array.from(contenu, (o) => String.fromCharCode(o & 255)).join('')),
    newBlob: (contenu, type, nom) => ({ octets: contenu, type, nom }),
    formatDate: (date) => date.toISOString().replace(/[T:.]/g, '-').slice(0, 19),
  },
};

const source = await (await fetch(new URL('../google/script-photos.js', import.meta.url))).text();
export const script = new Function(...Object.keys(services),
  `${source}\nreturn { doPost, installer, remettreAZero, surModification, revelerSiLHeure,
    PAGE_CHOIX, listerPhotos, chargerMiniatures, chargerGrande, cocherPhoto };`)(...Object.values(services));

/* ---------- Commandes du mode essai ---------- */

export function regler(nom, valeur) {
  donnees.onglets['Réglages'].find((ligne) => ligne[0] === nom)[1] = valeur;
  cache.clear();
  enregistrer();
}

export function pendantLaFete() {
  regler('Ouverture', new Date(Date.now() - HEURE));
  regler('Fin des prises de vue', new Date(Date.now() + 12 * HEURE));
  regler('Révélation', new Date(Date.now() + 17 * HEURE));
}

export function leLendemain() {
  // Deux préférées, pour montrer la rubrique
  donnees.onglets['Photos'].slice(1, 3).forEach((ligne) => { ligne[9] = true; });
  regler('Fin des prises de vue', new Date(Date.now() - 1000));
  regler('Révélation', new Date(Date.now() - 1000));
}

const premiereFois = !donnees.onglets['Réglages'];
script.installer();
regler('Mot de passe des mariés', 'essai-maries');
if (premiereFois) {
  regler('Mot de passe', 'essai');
  pendantLaFete();
}

export function recommencer() {
  script.remettreAZero();
  pendantLaFete();
}

export async function repondre(corps) {
  await new Promise((suite) => { setTimeout(suite, 300); }); // délai proche du réseau
  const retour = script.doPost({ postData: { contents: corps } });
  enregistrer();
  return JSON.parse(retour.texte);
}

export const adressePhoto = (id) =>
  URL.createObjectURL(new Blob([octets[id]], { type: 'image/jpeg' }));

export { donnees, services };
