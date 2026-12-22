"use strict";
{
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const calme = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TAU = Math.PI * 2;

/* ───────── Données reprises de l’appli ───────── */

// src/presets.rs : [fréquence, gain dB, Q] des bandes 2 à 7.
const S = 0.707;
const PRESETS = [
  ["Hi-Fi", "L’équilibre pour tout écouter : un peu plus d’assise et d’air, voix intactes.", [[90, 2.5, S], [220, -1, .9], [800, 0, 1], [2500, 0, 1], [5000, 0, 1], [11000, 1.5, S]]],
  ["Grave profond", "Du grave qui descend sans déborder sur les voix. Électro, hip-hop, bandes originales.", [[80, 5, S], [200, -2, .8], [800, 0, 1], [2500, 0, 1], [5000, 0, 1], [11000, 1, S]]],
  ["Détail", "Bas-médiums allégés et aigus aérés pour entendre les petits détails du mixage.", [[105, 0, S], [250, -1.5, .8], [800, 0, 1], [2500, 1, .9], [5000, 1, 1], [11000, 2.5, S]]],
  ["Voix et acoustique", "Voix et instruments au premier plan, sifflantes adoucies. Jazz, folk, chanson.", [[105, 0, S], [220, 1, .8], [900, .5, .8], [2800, 1.5, .8], [6500, -1.5, 2], [11000, 1.5, S]]],
  ["Scène large", "Haut-médiums en retrait : le son paraît moins collé à l’oreille. Live, classique.", [[90, 1.5, S], [250, -1, .8], [800, 0, 1], [2500, -2, .7], [5000, 0, 1], [11000, 2, S]]],
  ["Analogique", "Rond et doux, dans l’esprit d’une platine vinyle. Soul, rock ancien, lo-fi.", [[110, 2, S], [250, 1, .7], [800, 0, 1], [3000, -1, .8], [5000, 0, 1], [9000, -2, S]]],
  ["Écoute longue", "Adoucit les zones qui fatiguent l’oreille, pour écouter des heures.", [[100, 1, S], [250, 0, 1], [800, 0, 1], [3200, -2, .9], [6500, -2.5, 1.2], [10000, -1, S]]],
  ["Bas volume", "À faible volume, l’oreille perd les graves et les aigus : cette courbe les ramène.", [[100, 6, S], [250, 1, .8], [800, 0, 1], [2500, 0, 1], [5000, 0, 1], [9000, 3, S]]],
];
const NOMS = ["Graves", "Bas-médiums", "Médiums", "Présence", "Brillance", "Aigus"];
const TYPES = ["lowshelf", "peaking", "peaking", "peaking", "peaking", "highshelf"];
const GAIN_MAX = 9;

// src/theme.rs
const COULEURS = [["Braise", "#ff6a3d"], ["Ambre", "#ffb020"], ["Citron", "#d4e157"], ["Menthe", "#34d399"], ["Turquoise", "#1fd1c1"], ["Azur", "#2fa8ff"], ["Indigo", "#6a7dff"], ["Violet", "#9b6cff"], ["Fuchsia", "#e84cd8"], ["Corail", "#ff5c7a"]];

/* ───────── Couleur ───────── */

let accent = COULEURS[0][1];
const aRedessiner = [];
function couleur(c) {
  accent = c;
  document.documentElement.style.setProperty("--accent", c);
  document.querySelector("meta[name=theme-color]").content = c;
  [...$("couleurs").children].forEach((b, i) => b.setAttribute("aria-pressed", COULEURS[i][1] === c));
  aRedessiner.forEach((f) => f());
}
for (const [nom, c] of COULEURS) {
  const b = el("button", { type: "button", title: nom, ariaLabel: nom, onclick: () => couleur(c) });
  b.style.setProperty("--c", c);
  $("couleurs").append(b);
}

/* ───────── Mathématiques de l’égaliseur (dsp/src/biquad.rs) ───────── */

function coeffs(type, [freq, gain, q], sr = 48000) {
  const a = 10 ** (gain / 40), w = TAU * freq / sr, cos = Math.cos(w), al = Math.sin(w) / (2 * q);
  if (type === "peaking") return [1 + al * a, -2 * cos, 1 - al * a, 1 + al / a, -2 * cos, 1 - al / a];
  const s = type === "lowshelf" ? 1 : -1, r = 2 * Math.sqrt(a) * al, p = a + 1, m = a - 1;
  return [a * (p - s * m * cos + r), s * 2 * a * (m - s * p * cos), a * (p - s * m * cos - r),
          p + s * m * cos + r, -s * 2 * (m + s * p * cos), p + s * m * cos - r];
}
function reponse([b0, b1, b2, a0, a1, a2], f, sr = 48000) {
  const w = TAU * f / sr, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const n = (b0 + b1 * c1 + b2 * c2) ** 2 + (b1 * s1 + b2 * s2) ** 2;
  const d = (a0 + a1 * c1 + a2 * c2) ** 2 + (a1 * s1 + a2 * s2) ** 2;
  return 10 * Math.log10(n / d);
}

/* ───────── Musique : une boucle composée ici, aucun fichier ───────── */

let ctx, filtres, trim, analyseur, spectre, joue = false;

function bruitBlanc(c, duree) {
  const b = c.createBuffer(1, c.sampleRate * duree, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
// Une note : oscillateur + enveloppe. `vers` fait glisser la hauteur.
function note(c, sortie, t, f, duree, { type = "sine", vol = .3, vers = f, attaque = .005, coupe = 0, pan = 0 } = {}) {
  const o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(vers, t + duree);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + attaque);
  g.gain.exponentialRampToValueAtTime(.0001, t + duree);
  p.pan.value = pan;
  let n = o;
  if (coupe) { const l = c.createBiquadFilter(); l.frequency.value = coupe; n = o.connect(l); }
  n.connect(g).connect(p).connect(sortie);
  o.start(t); o.stop(t + duree + .02);
}
function souffle(c, sortie, t, duree, { type = "highpass", f = 7000, vol = .2, q = .7, pan = 0 } = {}) {
  const s = c.createBufferSource(), l = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner();
  s.buffer = c.bruit ??= bruitBlanc(c, 2);
  l.type = type; l.frequency.value = f; l.Q.value = q; p.pan.value = pan;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(.0001, t + duree);
  s.connect(l).connect(g).connect(p).connect(sortie);
  s.start(t, Math.random()); s.stop(t + duree + .02);
}
const midi = (n) => 440 * 2 ** ((n - 69) / 12);

async function composer(sr) {
  const pas = 60 / 104 / 4, tour = pas * 64;
  const c = new OfflineAudioContext(2, Math.ceil(tour * 2 * sr), sr);
  const mix = c.createGain(); mix.gain.value = .62; mix.connect(c.destination);
  const echo = c.createDelay(1), retour = c.createGain(), envoi = c.createGain();
  echo.delayTime.value = pas * 3; retour.gain.value = .38; envoi.gain.value = .3;
  envoi.connect(echo).connect(retour).connect(echo); echo.connect(mix);
  const ACCORDS = [[41, [60, 63, 67, 68]], [37, [60, 63, 65, 68]], [44, [58, 63, 67, 72]], [39, [58, 62, 65, 67]]];
  const CHANT = { 0: 84, 3: 82, 6: 79, 12: 75, 16: 77, 22: 80, 28: 79, 32: 84, 35: 87, 38: 82, 44: 79, 48: 77, 54: 74, 58: 75 };
  // Deux tours identiques : on boucle sur le second, qui contient déjà les échos du premier.
  for (let i = 0; i < 128; i++) {
    const k = i % 64, t = i * pas + (k % 2 ? pas * .16 : 0), [basse, accord] = ACCORDS[k >> 4], m = k % 16;
    if (m === 0 || m === 7 || m === 10) note(c, mix, t, 150, .32, { vers: 43, vol: .85, attaque: .002 });
    if (m === 4 || m === 12) { souffle(c, mix, t, .2, { type: "bandpass", f: 2100, vol: .55 }); note(c, mix, t, 210, .1, { vers: 150, vol: .3 }); }
    souffle(c, mix, t, m === 14 ? .22 : .045, { vol: k % 4 === 2 ? .17 : .08, pan: .3 });
    if ([0, 3, 7, 10, 14].includes(m)) {
      const f = midi(basse + (m === 14 ? 12 : 0));
      note(c, mix, t, f, pas * 3, { type: "sawtooth", vol: .32, coupe: 420 });
      note(c, mix, t, f, pas * 3, { vol: .38 });
    }
    if (m === 0 || m === 6 || m === 11) accord.forEach((n, j) => {
      note(c, mix, t, midi(n), m ? .5 : 1.1, { type: "triangle", vol: .13, pan: j / 2 - .75 });
      note(c, envoi, t, midi(n) * 1.003, .4, { type: "sawtooth", vol: .05, coupe: 2400 });
    });
    if (CHANT[k]) for (const s of [mix, envoi]) { note(c, s, t, midi(CHANT[k]), .5, { vol: .17, pan: -.2 }); note(c, s, t, midi(CHANT[k]) * 4, .07, { vol: .05 }); }
  }
  return { buffer: await c.startRendering(), tour };
}

function contexte() {
  if (!ctx) {
    ctx = new AudioContext();
    filtres = TYPES.map((type) => { const f = ctx.createBiquadFilter(); f.type = type; return f; });
    trim = ctx.createGain(); analyseur = ctx.createAnalyser();
    analyseur.fftSize = 4096; analyseur.smoothingTimeConstant = .8;
    spectre = new Uint8Array(analyseur.frequencyBinCount);
    filtres.reduce((a, b) => a.connect(b)).connect(trim).connect(analyseur).connect(ctx.destination);
  }
  ctx.resume();
  return ctx;
}

// Composer prend quelques secondes : on s’y met dès que la page est au repos, avant le clic.
let source, morceau;
const preparer = () => morceau ??= composer(44100);
(window.requestIdleCallback ?? ((f) => setTimeout(f, 600)))(preparer);

async function lire() {
  const b = $("lire");
  joue = !joue;
  b.setAttribute("aria-pressed", joue);
  b.lastElementChild.textContent = joue ? "La musique arrive…" : "Mettre la musique";
  if (!joue) { source?.stop(); source = null; return; }
  const c = contexte();
  const { buffer, tour } = await preparer();
  if (!joue || source) return;   // arrêté (ou relancé) pendant la préparation
  b.lastElementChild.textContent = "Arrêter la musique";
  source = c.createBufferSource();
  Object.assign(source, { buffer, loop: true, loopStart: tour, loopEnd: tour * 2 });
  source.connect(filtres[0]);
  source.start(0, tour);
  reveiller();
}

/* ───────── La scène : courbe, rails, boutons ───────── */

const scene = $("scene"), toile = $("courbe"), g2 = toile.getContext("2d");
const F0 = 32, F1 = 17500;
let L = 0, H = 0, sans = false;
let cible = PRESETS[1][2].map((b) => [...b]);        // ce qui est réglé
let vue = cible.map(([f, , q]) => [f, 0, q]);        // ce qui est affiché (rejoint la cible)

const xDe = (f) => L * Math.log(f / F0) / Math.log(F1 / F0);
const fDe = (x) => F0 * (F1 / F0) ** (x / L);
const pxParDb = () => H * .34 / GAIN_MAX;
const yDe = (db) => H * .42 - db * pxParDb();

const boutons = NOMS.map((nom, i) => {
  const valeur = el("output");
  const b = el("button", { type: "button", className: "bouton", ariaLabel: nom }, valeur);
  b.setAttribute("role", "slider");
  b.setAttribute("aria-orientation", "vertical");
  b.setAttribute("aria-valuemin", -GAIN_MAX);
  b.setAttribute("aria-valuemax", GAIN_MAX);
  // Un plateau n’a que la moitié de son gain à sa fréquence : on double pour que le bouton suive le doigt.
  const force = TYPES[i] === "peaking" ? 1 : 2;
  let depart = null;
  b.onpointerdown = (e) => { b.setPointerCapture(e.pointerId); depart = [e.clientY, cible[i][1]]; };
  b.onpointermove = (e) => { if (depart) regler(i, depart[1] + (depart[0] - e.clientY) / pxParDb() * force, true); };
  b.onpointerup = b.onpointercancel = () => { depart = null; };
  b.ondblclick = () => regler(i, 0);
  b.onkeydown = (e) => {
    const d = { ArrowUp: .5, ArrowRight: .5, ArrowDown: -.5, ArrowLeft: -.5, PageUp: 3, PageDown: -3 }[e.key];
    if (d) { e.preventDefault(); regler(i, cible[i][1] + d); }
  };
  const label = el("span", { className: "bande-nom" }, el("b", { textContent: nom }), el("span"));
  scene.append(label, b);
  return { b, valeur, label };
});

function regler(i, db, direct) {
  cible[i][1] = Math.max(-GAIN_MAX, Math.min(GAIN_MAX, Math.round(db * 10) / 10));
  if (direct) vue[i][1] = cible[i][1];
  if (sans) basculer();
  marquer(-1);
  reveiller();
}
function marquer(n) {
  [...$("reglages").children].forEach((b, i) => b.setAttribute("aria-pressed", i === n));
  $("indice").textContent = n < 0 ? "Ton réglage. Double-clique sur un bouton blanc pour le remettre à zéro." : PRESETS[n][1];
}
function basculer() {
  sans = !sans;
  $("sans").setAttribute("aria-pressed", sans);
  $("sans").textContent = sans ? "Remettre Mixeur" : "Écouter sans Mixeur";
  reveiller();
}
PRESETS.forEach(([nom, , bandes], n) => $("reglages").append(el("button", {
  type: "button", textContent: nom,
  onclick() { cible = bandes.map((b) => [...b]); if (sans) basculer(); marquer(n); reveiller(); },
})));
$("sans").onclick = basculer;
$("lire").onclick = lire;

const hz = (f) => f >= 1000 ? (f / 1000).toLocaleString("fr", { maximumFractionDigits: 1 }) + " kHz" : Math.round(f) + " Hz";
const decibels = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toLocaleString("fr", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " dB";

function avancer(dt) {
  const part = 1 - Math.exp(-dt / 75);   // même durée à 30, 60 ou 144 images par seconde
  let bouge = false;
  vue.forEach((b, i) => cible[i].forEach((v, j) => {
    const but = sans && j === 1 ? 0 : v, reste = but - b[j];
    if (calme || Math.abs(reste) < Math.abs(but) * .002 + .004) b[j] = but;
    else { b[j] += reste * part; bouge = true; }
  }));
  return bouge;
}

function dessiner() {
  if (!L || !H) return;   // scène masquée : rien à mesurer, donc rien à calculer
  const co = vue.map((b, i) => coeffs(TYPES[i], b));
  const courbe = (f) => co.reduce((s, c) => s + reponse(c, f), 0);
  const ligne = [];
  let pic = 0;
  for (let x = 0; x <= L + 4; x += 4) { const db = courbe(fDe(x)); pic = Math.max(pic, db); ligne.push(yDe(db)); }

  g2.clearRect(0, 0, L, H);
  // Le relief noir : tout ce qui est sous la courbe.
  g2.beginPath(); g2.moveTo(0, H);
  ligne.forEach((y, i) => g2.lineTo(i * 4, y));
  g2.lineTo(L + 4, H); g2.closePath();
  g2.fillStyle = "#0c0c0e"; g2.fill();

  // Le son, qui monte vers la courbe. À l’arrêt, un repos dessiné.
  if (joue && source) analyseur.getByteFrequencyData(spectre);
  const sol = H - 62;                       // les noms des bandes vivent dessous
  const largeur = Math.max(5, L / 150), ecart = largeur * .45;
  g2.fillStyle = accent;
  for (let x = ecart; x < L; x += largeur + ecart) {
    let n;
    if (joue && source) {
      const bin = ctx.sampleRate / analyseur.fftSize;
      const a = Math.floor(fDe(x) / bin), z = Math.max(a + 1, Math.ceil(fDe(x + largeur) / bin));
      n = 0; for (let i = a; i < z; i++) n = Math.max(n, spectre[i]);
      n = (n / 255) ** 1.25 * (.85 + .9 * x / L);
    } else n = .13 + .07 * Math.sin(x * .021) + .05 * Math.sin(x * .057 + 1);
    const haut = Math.min(.94, n) * Math.max(0, sol - ligne[Math.min(ligne.length - 1, Math.round(x / 4))]);
    g2.fillRect(x, sol - haut, largeur, haut);
  }

  // Les rails du logo.
  g2.fillStyle = "#ffffff8c";
  boutons.forEach(({ b, valeur, label }, i) => {
    const [f, gain] = vue[i], x = xDe(f), y = yDe(courbe(f));
    g2.beginPath(); g2.roundRect(x - 3, H * .05, 6, sol - H * .05, 3); g2.fill();
    b.style.left = label.style.left = x + "px"; b.style.top = y + "px";
    valeur.textContent = decibels(gain);
    label.lastChild.textContent = L < 600 ? hz(f).replace(" kHz", "k").replace(" Hz", "") : hz(f);
    b.setAttribute("aria-valuenow", gain.toFixed(1));
    b.setAttribute("aria-valuetext", `${decibels(gain)} à ${hz(f)}`);
  });

  if (ctx) {
    const t = ctx.currentTime;
    filtres.forEach((n, i) => { n.frequency.setTargetAtTime(vue[i][0], t, .015); n.gain.setTargetAtTime(vue[i][1], t, .015); n.Q.value = vue[i][2]; });
    // « Éviter la saturation » : on baisse de ce que la courbe ajoute (peak_boost_db).
    trim.gain.setTargetAtTime(10 ** (-pic / 20), t, .03);
  }
}

let image = 0, visible = true, avant = 0;
function reveiller() { image ||= requestAnimationFrame(boucle); }
function boucle(t) {
  image = 0;
  const bouge = avancer(Math.min(250, Math.max(8, t - avant)));
  avant = t;
  dessiner();
  if (bouge || (joue && source && visible)) reveiller();
}
function dimensionner(c, contexte2d) {
  const r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
  c.width = Math.round(r.width * d); c.height = Math.round(r.height * d);
  contexte2d.setTransform(d, 0, 0, d, 0, 0);
  return [r.width, r.height];
}
const tailleScene = new ResizeObserver(() => { [L, H] = dimensionner(toile, g2); dessiner(); reveiller(); });
tailleScene.observe(scene);
const vueScene = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) reveiller(); });
vueScene.observe(scene);
aRedessiner.push(reveiller);
marquer(1);

/* ───────── Les voix (réglages de src/studio.rs) ───────── */

const lettres = (mot, style = () => "") => [...mot].map((l, i) => { const n = el("i", { textContent: l }); n.style.transform = style(i); return n; });
const MARCHES = [0, -.24, -.24, .0, -.36, -.12];
const VOIX = [
  ["tpain", "T-Pain", "Autotune instantané : chaque syllabe saute sur sa note.", (i) => `translateY(${MARCHES[i]}em)`],
  ["demon", "Démon", "Huit demi-tons plus bas, dans une grande salle.", null],
  ["ecureuil", "Écureuil", "Neuf demi-tons plus haut.", null],
  ["chanteur", "Chanteur", "Le même autotune, plus lent : il corrige sans se faire remarquer.", (i) => `translateY(${(Math.sin(i * .9) * .11 - .1).toFixed(3)}em) rotate(${(Math.cos(i * .9) * 5).toFixed(1)}deg)`],
  ["robot", "Robot", "Voix métallique, notes figées.", null],
  ["talkie", "Talkie", "Graves et aigus rabotés, un peu de saturation.", null],
  ["stade", "Stade", "Un écho toutes les 420 millisecondes et beaucoup de réverb.", null],
];
for (const [cle, nom, texte, style] of VOIX) {
  const mot = el("span", { className: "mot" });
  mot.setAttribute("aria-hidden", "true");
  if (style) mot.append(...lettres(nom, style)); else mot.append(el("i", { textContent: nom }));
  $("mots").append(el("li", { className: cle }, mot, el("p", {}, el("strong", { textContent: nom + ". " }), texte)));
}

/* ───────── Avant / après suppression de bruit ───────── */

const onde = $("onde"), g3 = onde.getContext("2d");
let ondeL = 0, ondeH = 0;
const hasard = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
// Trois phrases, avec leurs syllabes ; ailleurs, du silence.
function voixEn(u) {
  const phrase = [[.05, .27], [.36, .63], [.74, .95]].find(([a, b]) => u > a && u < b);
  if (!phrase) return 0;
  const p = (u - phrase[0]) / (phrase[1] - phrase[0]);
  return Math.sin(Math.PI * p) ** .4 * (.3 + .7 * Math.abs(Math.sin(u * 74 + Math.sin(u * 31) * 1.4)));
}
function dessinerOnde() {
  const part = $("partage").value / 100, milieu = ondeH * .54, pas = 5;
  $("onde").parentElement.style.setProperty("--x", part * 100 + "%");
  g3.clearRect(0, 0, ondeL, ondeH);
  for (let x = 0, n = 0; x < ondeL; x += pas, n++) {
    const u = x / ondeL, v = voixEn(u) * (.55 + .45 * hasard(n)), brut = u < part;
    const touche = hasard(n + 900) > .93 ? .35 + .4 * hasard(n + 50) : 0;
    const a = brut ? Math.max(v, .11 + .13 * hasard(n + 300), touche) : v;
    const h = Math.max(3, a * ondeH * .74);
    g3.fillStyle = brut ? "#0c0c0e" : accent;
    g3.fillRect(x, milieu - h / 2, 3, h);
  }
}
$("partage").oninput = dessinerOnde;
aRedessiner.push(dessinerOnde);
const tailleOnde = new ResizeObserver(() => { [ondeL, ondeH] = dimensionner(onde, g3); dessinerOnde(); });
tailleOnde.observe(onde);

/* ───────── Soundboard : huit sons fabriqués à la volée ───────── */

function victoire(n, t) {
  // TODO(human) : compose le jingle de la touche 8 (pour l’instant, une seule note).
  n(t, 784, .5, { type: "square", vol: .12 });
}

// Chaque son reçoit n = note(quand, fréquence, durée, options), s = souffle(quand, durée, options), t = maintenant.
const SONS = [
  ["Klaxon", (n, s, t) => [0, .22].forEach((d, i) => [349, 440].forEach((f) => n(t + d, f, i ? .6 : .16, { type: "sawtooth", vol: .16, attaque: .02, coupe: 2600 })))],
  ["Ba-dum-tss", (n, s, t) => { n(t, 190, .16, { vers: 120, vol: .6 }); n(t + .17, 140, .22, { vers: 80, vol: .7 }); s(t + .42, 1.1, { f: 5500, vol: .4 }); }],
  ["Mauvaise réponse", (n, s, t) => [0, .28].forEach((d) => [110, 116.5].forEach((f) => n(t + d, f, d ? .7 : .2, { type: "square", vol: .15, attaque: .01 })))],
  ["Pièce", (n, s, t) => { n(t, 988, .09, { type: "square", vol: .1 }); n(t + .08, 1319, .55, { type: "square", vol: .1 }); }],
  ["Laser", (n, s, t) => [0, .13, .26].forEach((d) => n(t + d, 2400, .17, { type: "sawtooth", vers: 130, vol: .16 }))],
  ["Trombone triste", (n, s, t) => [[0, 294, .3], [.34, 277, .3], [.68, 262, .3], [1.02, 247, 1.1]].forEach(([d, f, l]) => n(t + d, f, l, { type: "sawtooth", vers: d > 1 ? 225 : f * .985, vol: .24, attaque: .05, coupe: 1100 }))],
  ["Cloche", (n, s, t) => [1, 2.01, 2.76, 5.4].forEach((h, i) => n(t, 523 * h, 2.2 / (i + 1), { vol: .28 / (i + 1) }))],
  ["Victoire", (n, s, t) => victoire(n, t)],
];
let sortieBoard;
function jouer(i) {
  const c = contexte();
  if (!sortieBoard) { sortieBoard = c.createDynamicsCompressor(); sortieBoard.connect(c.destination); }
  SONS[i][1]((...a) => note(c, sortieBoard, ...a), (...a) => souffle(c, sortieBoard, ...a), c.currentTime + .01);
  const b = $("touches").children[i];
  b.classList.add("bas");
  setTimeout(() => b.classList.remove("bas"), 130);
}
SONS.forEach(([nom], i) => $("touches").append(el("button", { type: "button", onclick: () => jouer(i) }, el("b", { textContent: i + 1 }), el("span", { textContent: nom }))));
addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  // e.code : la rangée du haut marche aussi en AZERTY, sans Maj.
  const n = /^(?:Digit|Numpad)([1-8])$/.exec(e.code);
  if (n) jouer(n[1] - 1);
});

couleur(accent);
}
