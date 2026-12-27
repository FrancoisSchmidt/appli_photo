/* Caméra : viseur, flash, déclenchement, sons */

import { attendre } from './serveur.js';

const COTE_MAX = 2048;
const QUALITE = 0.85;

export class Appareil {
  constructor(video, eclair) {
    this.video = video;
    this.eclair = eclair; // voile blanc qui sert de flash pour les selfies
    this.face = 'environment';
    this.flux = null;
    this.demande = 0;
  }

  get piste() {
    return this.flux?.getVideoTracks()[0];
  }

  get estSelfie() {
    return this.face === 'user';
  }

  // À l'arrière, le flash dépend du téléphone et du navigateur
  get flashPossible() {
    return this.estSelfie || Boolean(this.piste?.getCapabilities?.().torch);
  }

  async demarrer(face = this.face) {
    this.arreter();
    this.face = face;
    const demande = this.demande;
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('Caméra absente', 'NotSupportedError');
    const flux = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: face }, width: { ideal: 1920 }, height: { ideal: 1440 } },
    });
    // L'écran a changé pendant que le téléphone demandait l'autorisation
    if (demande !== this.demande) {
      flux.getTracks().forEach((piste) => piste.stop());
      return;
    }
    this.flux = flux;
    this.video.srcObject = flux;
    this.video.classList.toggle('miroir', this.estSelfie);
    await this.video.play().catch(() => {});
  }

  arreter() {
    this.demande += 1;
    this.flux?.getTracks().forEach((piste) => piste.stop());
    this.flux = null;
    this.video.srcObject = null;
  }

  get pret() {
    return this.piste?.readyState === 'live' && this.video.readyState >= 2 && this.video.videoWidth > 0;
  }

  // surDeclic est appelé dès que l'image est saisie, avant la compression
  async prendre(avecFlash, surDeclic) {
    if (!this.pret) throw new Error('Caméra pas prête');
    const flash = avecFlash && this.flashPossible;
    let toile;
    try {
      if (flash) await this.allumer(true);
      toile = figer(this.video, this.video.videoWidth, this.video.videoHeight);
    } finally {
      if (flash) this.allumer(false);
    }
    surDeclic();
    return encoder(toile);
  }

  async allumer(actif) {
    if (this.estSelfie) this.eclair.hidden = !actif;
    else await this.piste?.applyConstraints({ advanced: [{ torch: actif }] }).catch(() => {});
    if (actif) await attendre(600); // le temps que la caméra s'adapte à la lumière
  }
}

function figer(source, largeur, hauteur) {
  const echelle = Math.min(1, COTE_MAX / Math.max(largeur, hauteur));
  const l = Math.round(largeur * echelle);
  const h = Math.round(hauteur * echelle);
  let toile;
  let dessin = null;
  if (window.OffscreenCanvas) {
    toile = new OffscreenCanvas(l, h);
    dessin = toile.getContext('2d'); // absent sur certains iPhone
  }
  if (!dessin) {
    toile = Object.assign(document.createElement('canvas'), { width: l, height: h });
    dessin = toile.getContext('2d');
  }
  dessin.drawImage(source, 0, 0, l, h);
  return toile;
}

// toBlob attend que le navigateur soit au repos, ce qui peut durer : convertToBlob est plus direct
async function encoder(toile) {
  const image = toile.convertToBlob
    ? await toile.convertToBlob({ type: 'image/jpeg', quality: QUALITE })
    : await new Promise((ok) => { toile.toBlob(ok, 'image/jpeg', QUALITE); });
  if (image?.type !== 'image/jpeg') throw new Error('Image illisible');
  return { octets: await image.arrayBuffer(), largeur: toile.width, hauteur: toile.height };
}

// Secours : photo faite avec l'application d'appareil photo du téléphone
export async function lireFichier(fichier) {
  const image = new Image();
  image.src = URL.createObjectURL(fichier);
  try {
    await image.decode();
    return await encoder(figer(image, image.naturalWidth, image.naturalHeight));
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

/* ---------- Sons : le déclic, puis la molette ---------- */

let audio;
function bruit(debut, duree, frequence, volume) {
  const tampon = audio.createBuffer(1, Math.ceil(audio.sampleRate * duree), audio.sampleRate);
  const valeurs = tampon.getChannelData(0);
  for (let i = 0; i < valeurs.length; i += 1) valeurs[i] = (Math.random() * 2 - 1) * (1 - i / valeurs.length) ** 3;
  const source = audio.createBufferSource();
  source.buffer = tampon;
  const filtre = audio.createBiquadFilter();
  filtre.type = 'bandpass';
  filtre.frequency.value = frequence;
  const gain = audio.createGain();
  gain.gain.value = volume;
  source.connect(filtre).connect(gain).connect(audio.destination);
  source.start(audio.currentTime + debut);
}

export function jouerDeclic() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
    bruit(0, 0.03, 2600, 0.9);
    bruit(0.05, 0.05, 900, 0.7);
    for (let i = 0; i < 9; i += 1) bruit(0.3 + i * 0.07, 0.02, 1800, 0.35);
  } catch {
    // Pas de son : la photo compte plus
  }
}
