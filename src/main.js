import * as THREE from 'three';
import './world.js';
import { AsciiRenderer, occluderUniforms, flagged, FLAG_ASCII, FLAG_FINE, FLAG_RAW, SPECIALS } from './ascii.js';
import { buildWorld, GRASS_LAYER } from './scene.js';
import { Cape, selfTestCape } from './cloth.js';
import { makeWanderer, makeKnight, animWanderer, makeEnemy, animEnemy, prepFlash, lam, glowF, lamF } from './models.js';

const { genWorld, testWorld, SOLID } = globalThis.World;
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const params = new URLSearchParams(location.search);

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setClearColor(0x000000, 0);
renderer.autoClear = false;
document.body.prepend(renderer.domElement);
renderer.domElement.id = 'game';
const ascii = new AsciiRenderer(renderer);
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 2000);
camera.layers.enable(GRASS_LAYER);
const scene = new THREE.Scene();
const overlay = $('overlay'), octx = overlay.getContext('2d');

function resize() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  renderer.setPixelRatio(dpr); renderer.setSize(innerWidth, innerHeight);
  ascii.setSize(innerWidth, innerHeight, dpr);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  overlay.width = innerWidth * dpr; overlay.height = innerHeight * dpr;
  if (W3) syncAtlas();
}
function syncAtlas() {
  const m = W3.sparkMat.uniforms;
  m.tAtlas.value = ascii.fatlas.tex; m.uGrid.value.set(ascii.fatlas.cols, 2);   // meadow sparkles use the small glyphs
  m.uPx.value = ascii.fch; m.uAspect.value = ascii.fcw / ascii.fch;
  partMat.uniforms.tAtlas.value = ascii.fatlas.tex; partMat.uniforms.uGrid.value.set(ascii.fatlas.cols, 2);
  haloMat.uniforms.uVH.value = ascii.h * ascii.dpr;
  partMat.uniforms.uPx.value = Math.round(ascii.fch * 1.2); partMat.uniforms.uAspect.value = ascii.fcw / ascii.fch;
}

// lights: dim moonlight + warm lantern + a small pool reassigned to the nearest fires
scene.add(new THREE.AmbientLight(0x6878a8, 0.45));
const moonLight = new THREE.DirectionalLight(0xb8c6ff, 2.6); moonLight.position.set(-28, 40, 22); scene.add(moonLight, moonLight.target);
const lantern = new THREE.PointLight(0xffc890, 9, 11, 1.4); scene.add(lantern);
const fill = new THREE.DirectionalLight(0x8090c0, 0.9); fill.position.set(0, 6, 12); scene.add(fill, fill.target);
const muzzle = new THREE.PointLight(0x9fe8ff, 0, 7, 1.6); scene.add(muzzle);
const firePool = Array.from({ length: 5 }, () => { const l = new THREE.PointLight(0xff8a3a, 0, 9, 1.5); scene.add(l); return l; });
const bossLight = new THREE.PointLight(0xc040ff, 0, 10, 1.5); scene.add(bossLight);

// ---------- game data ----------
const ET = {
  slime:    { hp: 3,   spd: 1.7,  r: 0.42, dmg: 1, xp: 2, col: [70, 200, 100] },
  slimelet: { hp: 1,   spd: 2.4,  r: 0.28, dmg: 1, xp: 1, col: [100, 225, 130] },
  bat:      { hp: 1,   spd: 3.6,  r: 0.3,  dmg: 1, xp: 1, col: [150, 90, 200], fly: true },
  skel:     { hp: 3,   spd: 1.5,  r: 0.35, dmg: 1, xp: 3, col: [215, 210, 195] },
  brute:    { hp: 14,  spd: 1.25, r: 0.62, dmg: 2, xp: 7, col: [160, 80, 55] },
  wraith:   { hp: 4,   spd: 2.3,  r: 0.38, dmg: 1, xp: 3, col: [120, 230, 220], fly: true },
  spitter:  { hp: 5,   spd: 1.35, r: 0.44, dmg: 1, xp: 4, col: [180, 120, 235] },
  golem:    { hp: 26,  spd: 0.9,  r: 0.7,  dmg: 2, xp: 11, col: [160, 160, 170] },
  boss:     { hp: 120, spd: 1.0,  r: 1.15, dmg: 1, xp: 0, col: [150, 80, 220] },
};
// waves: every ~50s a pack spawns around you; composition escalates
const WAVE_POOL = [['slime', 'bat'], ['slime', 'bat', 'skel'], ['skel', 'spitter', 'bat', 'wraith'], ['spitter', 'wraith', 'brute', 'skel'],
  ['golem', 'wraith', 'spitter', 'brute', 'skel']];
const UPG = [
  { id: 'multi',   n: 'Split Bolt',     d: '+1 projectile per shot',        f: p => p.shots++, max: 5 },
  { id: 'rate',    n: 'Quickdraw',      d: 'Fire 18% faster',               f: p => (p.rate *= 0.82) },
  { id: 'dmg',     n: 'Moonsteel Tips', d: '+1 bolt damage',                f: p => p.dmg++ },
  { id: 'pierce',  n: 'Phantom Bolt',   d: 'Bolts pierce +1 enemy',         f: p => p.pierce++ },
  { id: 'bounce',  n: 'Ricochet',       d: 'Bolts bounce off walls +1',     f: p => p.bounce++ },
  { id: 'hp',      n: 'Heartwood',      d: '+2 max HP and heal fully',      f: p => { p.max += 2; p.hp = p.max; } },
  { id: 'speed',   n: 'Wind Step',      d: 'Move 12% faster',               f: p => (p.speed *= 1.12) },
  { id: 'dash',    n: 'Blink',          d: 'Dash recharges 30% faster',     f: p => (p.dashMax *= 0.7) },
  { id: 'explode', n: 'Starburst',      d: 'Bolts explode on hit',          f: p => p.explode++, max: 3 },
  { id: 'wisp',    n: 'Wisp',           d: '+1 orbiting spirit that burns foes', f: p => p.wisps++, max: 4 },
  { id: 'leech',   n: 'Blood Moon',     d: 'Kills may heal you',            f: p => p.leech++, max: 3 },
  { id: 'range',   n: 'Long Flight',    d: 'Bolts fly faster and farther',  f: p => (p.bspd *= 1.25) },
];
// arsenal: every weapon shares the boons (damage, fire rate, shots, pierce...) but uses them its own way
const WEAPONS = {
  staff:   { n: 'Moon Staff',   d: 'Reliable piercing bolts. Every boon applies.', rate: 0.9,    col: [170, 235, 255] },
  scatter: { n: 'Scatter Wand', d: 'Close-range burst of pellets with heavy knockback.', rate: 2.3, col: [255, 190, 110] },
  arc:     { n: 'Arc Lance',    d: 'Lightning that chains between nearby foes.', rate: 1.7,  col: [170, 200, 255] },
  ember:   { n: 'Ember Orb',    d: 'Slow fireball that bursts in a wide blast.',  rate: 3.4,  col: [255, 130, 60] },
  disc:    { n: 'Star Disc',    d: 'Returning blade that cuts through everything.', rate: 2.1, col: [255, 230, 120] },
  frost:   { n: 'Frost Needle', d: 'Rapid needles that slow whatever they hit.',  rate: 0.65, col: [150, 240, 255] },
  blade:   { n: 'Greatsword',   d: 'Wide crescent cleave. Extra shots fling slash waves.', rate: 1.5, col: [205, 220, 255], knight: true },
};
// heroes: the mage (staff, ranged) and the knight (greatsword, melee + lunge dash)
const HEROES = { mage: { n: 'The Wanderer', hp: 6, speed: 4.3, wep: 'staff' }, knight: { n: 'The Knight', hp: 8, speed: 4.1, wep: 'blade' } };
let HERO = new URLSearchParams(location.search).get('hero');
if (!HEROES[HERO]) { try { HERO = localStorage.getItem('moonwell.hero'); } catch { HERO = null; } if (!HEROES[HERO]) HERO = 'mage'; }
// boon text as the knight reads it
const KNIGHT_D = { multi: '+1 slash wave per swing', rate: 'Swing 18% faster', dmg: '+1 sword damage', pierce: 'Slash waves pierce +1 enemy', bounce: 'Slash waves bounce off walls +1', explode: 'Cuts and waves may burst', range: 'Longer reach, faster waves' };
for (const W of Object.values(WEAPONS)) W.c = W.col.map(v => v / 255);
const WEP_IDS = Object.keys(WEAPONS);
const icon = id => `<img class="ico" src="/art/${id}.png" alt="">`;
const ICONS = {};   // preloaded for the overlay canvas
for (const id of [...WEP_IDS, 'chest', 'potion', 'gem']) { ICONS[id] = new Image(); ICONS[id].src = `/art/${id}.png`; }

// ---------- sound: tiny WebAudio synth, no assets ----------
let AC = null, sfxGate = {};
function sfx(name) {
  if (!AC) return;
  const now = AC.currentTime;
  if ((sfxGate[name] || 0) > now) return;
  sfxGate[name] = now + 0.035;
  const tone = (f0, f1, dur, type = 'square', vol = 0.05, delay = 0) => {
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, now + delay); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + delay + dur);
    g.gain.setValueAtTime(vol, now + delay); g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
    o.connect(g).connect(AC.destination); o.start(now + delay); o.stop(now + delay + dur + 0.02);
  };
  const noise = (dur, vol = 0.12, lp = 900) => {
    const b = AC.createBuffer(1, AC.sampleRate * dur, AC.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
    const src = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
    f.type = 'lowpass'; f.frequency.value = lp; g.gain.value = vol; src.buffer = b; src.connect(f).connect(g).connect(AC.destination); src.start();
  };
  ({
    staff: () => tone(880, 440, 0.08, 'triangle', 0.05),
    scatter: () => { noise(0.12, 0.14, 2200); tone(220, 90, 0.1, 'square', 0.04); },
    arc: () => { tone(1400, 300, 0.12, 'sawtooth', 0.035); noise(0.08, 0.05, 5000); },
    ember: () => tone(180, 90, 0.25, 'sawtooth', 0.05),
    disc: () => tone(600, 1200, 0.12, 'triangle', 0.04),
    frost: () => tone(1800, 1300, 0.05, 'sine', 0.035),
    hit: () => tone(320, 160, 0.05, 'square', 0.025),
    kill: () => { tone(500, 120, 0.12, 'square', 0.04); noise(0.08, 0.05, 1500); },
    boom: () => { noise(0.4, 0.25, 700); tone(120, 40, 0.35, 'sine', 0.12); },
    hurt: () => { tone(200, 70, 0.25, 'sawtooth', 0.08); noise(0.15, 0.1, 800); },
    pick: () => tone(900, 1500, 0.06, 'sine', 0.035),
    level: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.14, 'triangle', 0.05, i * 0.07)),
    weapon: () => [392, 523, 784].forEach((f, i) => tone(f, f * 1.01, 0.18, 'square', 0.04, i * 0.08)),
    wave: () => { tone(110, 55, 0.7, 'sawtooth', 0.06); tone(165, 82, 0.7, 'sawtooth', 0.04); },
    swap: () => tone(700, 900, 0.04, 'square', 0.025),
    blade: () => { noise(0.16, 0.16, 3200); tone(260, 120, 0.12, 'triangle', 0.04); },
  })[name]?.();
}
function unlockAudio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* no audio */ } } else if (AC.state === 'suspended') AC.resume(); }

const MINI_COL = { g: [30, 70, 35], T: [12, 35, 18], w: [30, 60, 130], m: [60, 55, 35], d: [110, 85, 55], b: [140, 100, 60], c: [90, 90, 100], W: [150, 150, 165], f: [255, 140, 40] };

let S = null, W3 = null, mode = 'title', toastT = 0, lastHud = '', miniImg = null;
const keys = {}, mouse = { x: innerWidth / 2, y: innerHeight / 2, down: false };
const mini = $('mini'), mctx = mini.getContext('2d');
const wepEl = $('weps'), hudEl = $('hud'), menu = $('menu'), toastEl = $('toast'), bossEl = $('boss'), bossFill = bossEl.querySelector('.fill');
const bossLag = bossEl.querySelector('.lag'), bossNum = bossEl.querySelector('.bnum'), bossPh = bossEl.querySelector('.bphase');
const waveEl = $('wave'), waveLbl = waveEl.querySelector('.wlbl'), waveFill = waveEl.querySelector('.fill');

// ---------- pooled visuals for projectiles / pickups ----------
function pool(geo, mat, n) { const m = new THREE.InstancedMesh(geo, mat, n); m.count = 0; m.frustumCulled = false; scene.add(m); return m; }
// Projectiles and ground rings render as raw pixels: thin/small fine-flag geometry fails the fine cell
// coverage test and shows up as black specks/outlines instead of glyphs.
const glowRaw = color => flagged(new THREE.MeshBasicMaterial({ color }), FLAG_RAW);
// additive blend that leaves the destination alpha (= the ASCII flag of what's underneath) untouched
const addKeep = m => Object.assign(m, { transparent: true, depthWrite: false, blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
const boltPool = pool(new THREE.SphereGeometry(0.15, 10, 8), glowRaw(0xffffff), 300);
const trailPool = pool(new THREE.SphereGeometry(0.08, 6, 4), addKeep(glowRaw(0x2a6aa0)), 1500);
const orbPool = pool(new THREE.SphereGeometry(0.16, 10, 8), glowRaw(0xff5ad8), 400);
const gooPool = pool(new THREE.SphereGeometry(0.13, 8, 6), glowRaw(0xd8ff70), 120);
const markPool = pool(new THREE.TorusGeometry(1, 0.025, 4, 48).rotateX(Math.PI / 2), addKeep(glowRaw(0xffffff)), 64);
const arrowPool = pool(new THREE.CylinderGeometry(0.045, 0.045, 0.7, 5).rotateX(Math.PI / 2), glowRaw(0xffb070), 100);
const gemPool = pool(new THREE.OctahedronGeometry(0.12), glowF(0x7dffb0), 400);
const potPool = pool(new THREE.SphereGeometry(0.15, 8, 6), lamF(0xff4060, 0x600010), 40);
const wispPool = pool(new THREE.SphereGeometry(0.16, 10, 8), glowF(0xc8f4ff), 4);
// fx rings (shockwaves, telegraphs, level-up): fine-layer tori that the line detector turns into ( ) / \ -
const fxPool = pool(new THREE.TorusGeometry(1, 0.03, 4, 64).rotateX(Math.PI / 2), addKeep(glowRaw(0xffffff)), 80);
const ringPool = pool(new THREE.TorusGeometry(1, 0.035, 4, 40).rotateX(Math.PI / 2), flagged(new THREE.MeshBasicMaterial({ color: 0xffffff }), FLAG_ASCII), 24);
// soft additive halos around projectiles/pickups so they read at a glance
const HMAX = 900;
const haloGeo = new THREE.BufferGeometry();
haloGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(HMAX * 3), 3));
haloGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(HMAX * 3), 3));
haloGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(HMAX), 1));
const haloMat = addKeep(new THREE.ShaderMaterial({
  uniforms: { uVH: { value: innerHeight } },
  vertexShader: `attribute vec3 aColor; attribute float aSize; uniform float uVH; varying vec3 vC;
    void main(){ vC = aColor; vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = aSize * projectionMatrix[1][1] * uVH * 0.5 / -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 2.0);
    gl_FragColor = vec4(vC * a, 0.0); }`,
}));
const haloPts = new THREE.Points(haloGeo, haloMat); haloPts.frustumCulled = false; scene.add(haloPts);
let nh = 0;
function halo(x, y, z, c, size) {
  if (nh >= HMAX) return;
  const pa = haloGeo.attributes.position.array, ca = haloGeo.attributes.aColor.array, i = nh * 3;
  pa[i] = x; pa[i + 1] = y; pa[i + 2] = z; ca[i] = c[0]; ca[i + 1] = c[1]; ca[i + 2] = c[2]; haloGeo.attributes.aSize.array[nh++] = size;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();

// particles: raw glyph points (* + .) like the video's sparkles
const PMAX = 1500;
const partGeo = new THREE.BufferGeometry();
partGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PMAX * 3), 3));
partGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(PMAX * 3), 3));
partGeo.setAttribute('aGlyph', new THREE.BufferAttribute(new Float32Array(PMAX), 1));
const partMat = new THREE.ShaderMaterial({
  uniforms: { tAtlas: { value: null }, uGrid: { value: new THREE.Vector2(1, 2) }, uPx: { value: 14 }, uAspect: { value: 0.58 } },
  vertexShader: `attribute vec3 aColor; attribute float aGlyph; uniform float uPx; varying vec3 vC; varying float vG;
    void main(){ vC = aColor; vG = aGlyph; gl_PointSize = uPx; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tAtlas; uniform vec2 uGrid; uniform float uAspect; varying vec3 vC; varying float vG;
    void main(){ vec2 pc = gl_PointCoord; pc.x = (pc.x - 0.5) / uAspect + 0.5; if (pc.x < 0.0 || pc.x > 1.0) discard;
      float m = texture2D(tAtlas, vec2((vG + pc.x) / uGrid.x, 1.0 - (1.0 + pc.y) / uGrid.y)).r; if (m < 0.35) discard;
      gl_FragColor = vec4(vC, ${FLAG_RAW.toFixed(1)}); }`,
});
const partPts = new THREE.Points(partGeo, partMat); partPts.frustumCulled = false; scene.add(partPts);
const GL_SLASH = SPECIALS.indexOf(')'), GL_TILDE = SPECIALS.indexOf('~'), GL_STAR = SPECIALS.indexOf('*'), GL_PLUS = SPECIALS.indexOf('+'), GL_DOT = SPECIALS.indexOf('.'), GL_O = SPECIALS.indexOf('o');

// ---------- run setup ----------
function newRun() {
  const seed = params.get('seed') ? +params.get('seed') : (Math.random() * 1e9) | 0;
  const probs = testWorld(seed);
  console.assert(probs.length === 0, 'world self-test failed', seed, probs);
  const w = genWorld(seed);
  if (W3) for (const o of W3.dispose) scene.remove(o);
  if (S) { for (const e of S.en) scene.remove(e.mesh); scene.remove(S.pmesh); scene.remove(S.cape.mesh); S.cape.geo.dispose(); for (const c of S.chests) scene.remove(c.mesh); }
  W3 = buildWorld(w, scene, ascii, seed);
  syncAtlas();
  const H = HEROES[HERO], pmesh = HERO === 'knight' ? makeKnight() : makeWanderer(); scene.add(pmesh);
  S = {
    w, seed, t: 0, time: 0, used: false, shake: 0, hurtT: 0, pmesh, cape: new Cape(scene, pmesh.userData.body),
    cam: new THREE.Vector3(w.start.x, 0, w.start.y),
    p: { x: w.start.x + 0.5, y: w.start.y + 0.5, hp: H.hp, max: H.hp, inv: 0, dash: 0, dashCd: 0, ddx: 0, ddy: 0, fireCd: 0,
      ax: 0, ay: 1, moving: false, rate: 0.3, dmg: 1, shots: 1, pierce: 0, bounce: 0, speed: H.speed, bspd: 15,
      explode: 0, wisps: 0, leech: 0, dashMax: 1.1, lvl: 1, xp: 0, need: 5, upg: {}, weps: [H.wep], wi: 0, hero: HERO },
    en: [], bul: [], eb: [], parts: [], gems: [], pots: [], texts: [], rings: [], fx: [], ringT: 0, hitstop: 0, flashT: 0, auto: S ? S.auto : false, target: null, wave: { n: 0, t: 35, left: 0, total: 0 }, drops: [], zaps: [], slashes: [],
    chests: w.chests.map(c => ({ x: c.x + 0.5, y: c.y + 0.5, open: false })),
    kills: 0, flow: null, flowT: 0, boss: null, winT: 0, pending: 0, choices: null,
    campLeft: w.camps.map(() => 0), campsCleared: 0, explored: new Uint8Array(w.MW * w.MH),
  };
  for (const c of S.chests) { c.mesh = makeChest(); c.mesh.position.set(c.x, 0, c.y); c.mesh.rotation.y = Math.random() * 0.6 - 0.3; scene.add(c.mesh); }
  for (const s of w.spawns) {
    const e = spawnEnemy(s.type, s.x + 0.5, s.y + 0.5);
    e.camp = s.camp;
    if (s.camp >= 0) S.campLeft[s.camp]++;
  }
  mini.width = w.MW; mini.height = w.MH;
  miniImg = mctx.createImageData(w.MW, w.MH);
}
function makeChest() {
  const g = new THREE.Group(), wood = lam(0x9a5a2a), gold = lam(0xf0c050, 0x403010);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.4, 0.48), wood); box.position.y = 0.2;
  const lid = new THREE.Group(); lid.position.set(0, 0.4, -0.24);
  const lm = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.16, 0.5), wood); lm.position.set(0, 0.08, 0.24); lid.add(lm);
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.06, 0.06), gold); band.position.set(0, 0.25, 0.25);
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.04), glowF(0xffe090)); lock.position.set(0, 0.32, 0.26);
  g.add(box, lid, band, lock); g.userData.lid = lid; g.userData.lock = lock;
  return g;
}
function spawnEnemy(type, x, y, elite = false) {
  const d = ET[type];
  const e = { type, ...d, x, y, maxhp: d.hp, awake: false, cd: 1 + Math.random() * 2, st: 'chase', stT: 0,
    flash: 0, ph: Math.random() * 6.28, camp: -1, pat: 0, spiral: 0, spT: 0, wcd: 0, elite };
  if (elite) { e.hp = e.maxhp = Math.ceil(d.hp * 2.5); e.xp = d.xp * 3; e.r = d.r * 1.2; e.spd = d.spd * 1.1; }
  e.mesh = makeEnemy(type); prepFlash(e.mesh, elite);
  if (type === 'boss') e.mesh.scale.setScalar(1.15); else if (elite) e.mesh.scale.setScalar(1.25);
  e.mesh.position.set(x, 0, y); scene.add(e.mesh);
  S.en.push(e);
  if (type === 'boss') S.boss = e;
  return e;
}

// ---------- collision ----------
const tileAt = (x, y) => { const w = S.w; return x < 0 || y < 0 || x >= w.MW || y >= w.MH ? 'T' : w.t[y][x]; };
// fly: true = only walls block; 'wade' = the wanderer, who walks on water
const solidFor = (x, y, fly) => { const c = tileAt(Math.floor(x), Math.floor(y)); return fly === true ? c === 'W' : fly === 'wade' && c === 'w' ? false : SOLID.has(c); };
const bulletSolid = (x, y) => { const c = tileAt(Math.floor(x), Math.floor(y)); return c === 'W' || c === 'T'; };
const hits = (x, y, r, fly) => solidFor(x - r, y - r, fly) || solidFor(x + r, y - r, fly) || solidFor(x - r, y + r, fly) || solidFor(x + r, y + r, fly);
function move(o, dx, dy, r, fly) {
  let blocked = false;
  if (!hits(o.x + dx, o.y, r, fly)) o.x += dx; else blocked = true;
  if (!hits(o.x, o.y + dy, r, fly)) o.y += dy; else blocked = true;
  return blocked;
}
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];
function updateFlow() {
  const w = S.w, MW = w.MW, MH = w.MH;
  const d = S.flow || (S.flow = new Int16Array(MW * MH));
  d.fill(-1);
  const sx = Math.floor(S.p.x), sy = Math.floor(S.p.y), q = new Int32Array(MW * MH);
  const wet = w.t[sy]?.[sx] === 'w', block = c => SOLID.has(c) && !(wet && c === 'w');
  let h = 0, tl = 0;
  q[tl++] = sy * MW + sx; d[sy * MW + sx] = 0;
  while (h < tl) {
    const k = q[h++], x = k % MW, y = (k / MW) | 0;
    for (let i = 0; i < 8; i++) {
      const nx = x + DX[i], ny = y + DY[i];
      if (nx < 0 || ny < 0 || nx >= MW || ny >= MH || block(w.t[ny][nx])) continue;
      if (i >= 4 && (block(w.t[y][nx]) || block(w.t[ny][x]))) continue;
      const nk = ny * MW + nx;
      if (d[nk] < 0) { d[nk] = d[k] + 1; q[tl++] = nk; }
    }
  }
}
function chaseDir(e) {
  const p = S.p, dx = p.x - e.x, dy = p.y - e.y, dist = Math.hypot(dx, dy) || 1e-3;
  if (e.fly || dist < 1.6 || !S.flow) return [dx / dist, dy / dist];
  const w = S.w, MW = w.MW, ex = Math.floor(e.x), ey = Math.floor(e.y), cur = S.flow[ey * MW + ex];
  if (cur < 0) return [dx / dist, dy / dist];
  let best = cur, bx = ex, by = ey;
  for (let k = 0; k < 8; k++) {
    const nx = ex + DX[k], ny = ey + DY[k];
    if (nx < 0 || ny < 0 || nx >= MW || ny >= w.MH) continue;
    if (SOLID.has(w.t[ny][nx]) || (k >= 4 && (SOLID.has(w.t[ey][nx]) || SOLID.has(w.t[ny][ex])))) continue;
    const v = S.flow[ny * MW + nx];
    if (v >= 0 && v < best) { best = v; bx = nx; by = ny; }
  }
  if (bx === ex && by === ey) return [dx / dist, dy / dist];
  const tx = bx + 0.5 - e.x, ty = by + 0.5 - e.y, l = Math.hypot(tx, ty) || 1;
  return [tx / l, ty / l];
}

// ---------- effects ----------
function burst(x, z, h, n, col, spd = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, s = (1.5 + Math.random() * 4) * spd;
    S.parts.push({ x, y: h, z, vx: Math.cos(a) * s, vy: 1 + Math.random() * 3, vz: Math.sin(a) * s, life: 0.35 + Math.random() * 0.5, max: 0.85,
      col: col.map(c => c / 255), g: [GL_STAR, GL_PLUS, GL_DOT][i % 3] });
  }
}
const addText = (x, z, h, s, c, big = 1) => S.texts.push({ x, z, h, s, c, life: 0.8, big, ox: (Math.random() - 0.5) * 0.4 });
// expanding ring: r0 -> r1 over dur seconds
const ring = (x, z, r0, r1, dur, col, y = 0.06) => S.fx.push({ x, z, y, r0, r1, dur, t: 0, col: col.map(c => c / 255) });
// directional spark spray (dx,dz = direction)
function spray(x, z, h, dx, dz, n, col, spd = 6, spread = 0.7, g = GL_STAR) {
  const a0 = Math.atan2(dz, dx);
  for (let i = 0; i < n; i++) {
    const a = a0 + (Math.random() - 0.5) * spread * 2, v = spd * (0.4 + Math.random() * 0.8);
    S.parts.push({ x, y: h, z, vx: Math.cos(a) * v, vy: 0.5 + Math.random() * 2, vz: Math.sin(a) * v, life: 0.15 + Math.random() * 0.25, max: 0.4,
      col: col.map(c => c / 255), g: i % 3 === 0 ? GL_PLUS : g });
  }
}
function toast(s) { toastEl.textContent = s; toastEl.style.opacity = 1; toastT = 2.6; }

// ---------- combat ----------
function fire() {
  const p = S.p, wid = p.weps[p.wi], W = WEAPONS[wid];
  p.fireCd = p.rate * W.rate; p.fireT = 0.14; S.flashT = 0.07;
  const a = Math.atan2(p.ay, p.ax), ox = p.x + p.ax * 0.45, oy = p.y + p.ay * 0.45;
  spray(p.x + p.ax * 0.55, p.y + p.ay * 0.55, 1.35, p.ax, p.ay, 3, W.col, 5, 0.5);
  sfx(wid);
  const shoot = (aa, spd, life, extra) => {
    const c = Math.cos(aa), sn = Math.sin(aa);
    S.bul.push({ x: ox, y: oy, vx: c * spd, vy: sn * spd, life, dmg: p.dmg, pierce: p.pierce, bounce: p.bounce, hit: new Set(), kind: wid, ...extra });
  };
  if (wid === 'staff') for (let i = 0; i < p.shots; i++) shoot(a + (i - (p.shots - 1) / 2) * 0.12, p.bspd, 0.75 * Math.sqrt(p.bspd / 15));
  else if (wid === 'scatter') {
    for (let i = 0, n = 6 + p.shots; i < n; i++) shoot(a + (Math.random() - 0.5) * 0.75, p.bspd * (0.75 + Math.random() * 0.4), 0.3, { pierce: 0, knock: 0.4 });
    S.shake = Math.max(S.shake, 0.08);
  } else if (wid === 'ember') shoot(a, 7.5, 1.5, { dmg: p.dmg * 2 + 2, pierce: 0, bounce: 0, r: 0.35 });
  else if (wid === 'disc') { const n = Math.min(2, p.shots); for (let i = 0; i < n; i++) shoot(a + (i - (n - 1) / 2) * 0.35, 13, 1.8, { pierce: 999, t: 0, hitT: new Map() }); }
  else if (wid === 'frost') shoot(a + (Math.random() - 0.5) * 0.08, p.bspd * 1.45, 0.6, { slow: true });
  else if (wid === 'arc') zap();
  else if (wid === 'blade') cleave(a);
}
const bladeReach = p => 1.9 * Math.sqrt(p.bspd / 15);
// Greatsword: everything in a ~140 degree crescent in front is cut and knocked back; extra shots fling slash waves
function cleave(a) {
  const p = S.p, R = bladeReach(p);
  p.fireT = 0.3; let hits = 0;
  for (const e of S.en) {
    if (e.dead) continue;
    const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy);
    if (d > R + e.r || (d > 0.35 && (dx * p.ax + dy * p.ay) / d < 0.34) || !canSee(p.x, p.y, e.x, e.y)) continue;
    damageEnemy(e, p.dmg * 2, dx, dy, 0.1); hits++;
    spray(e.x, e.y, 0.8, dx, dy, 4, [230, 240, 255], 5, 0.6, GL_SLASH);
    if (p.explode && Math.random() < 0.35) explode(e.x, e.y, p.explode);
  }
  if (hits) { S.shake = Math.max(S.shake, 0.1 + hits * 0.02); sfx('hit'); }
  S.slashes.push({ x: p.x, y: p.y, yaw: Math.atan2(p.ax, p.ay), R, t: 0, max: 0.24 });
  for (let i = 1; i < p.shots; i++) {
    const aa = a + (i - p.shots / 2) * 0.22, c = Math.cos(aa), sn = Math.sin(aa);
    S.bul.push({ x: p.x + c * 0.6, y: p.y + sn * 0.6, vx: c * 11, vy: sn * 11, life: 0.45, dmg: p.dmg + 1, pierce: 1 + p.pierce, bounce: p.bounce, hit: new Set(), kind: 'blade' });
  }
}
// Arc Lance: hitscan into the aim cone, then chain to the nearest unhit foe
function zap() {
  const p = S.p, hitSet = new Set();
  let from = { x: p.x + p.ax * 0.5, y: p.y + p.ay * 0.5 }, target = null, bd = 1e9;
  for (const e of S.en) {
    if (e.dead) continue;
    const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy) || 1e-3;
    if (d < 9.5 && (dx * p.ax + dy * p.ay) / d > 0.55 && d < bd && canSee(p.x, p.y, e.x, e.y)) { bd = d; target = e; }
  }
  if (!target) { bolt(from, { x: p.x + p.ax * 6, y: p.y + p.ay * 6 }); return; }
  for (let k = 0; k < 3 + p.shots && target; k++) {
    bolt(from, target); hitSet.add(target);
    damageEnemy(target, p.dmg + 1, target.x - from.x, target.y - from.y);
    shock(target, 0.6);
    from = target;
    let nx = null, nd = 4.5;
    for (const e of S.en) { if (e.dead || hitSet.has(e)) continue; const d = Math.hypot(e.x - from.x, e.y - from.y); if (d < nd) { nd = d; nx = e; } }
    target = nx;
  }
}
// status effects --------------------------------------------------------
// shock (Arc Lance): stunned, crackling, flickering blue; the boss only slows
function shock(e, t) {
  if (e.dead) return;
  e.shockT = Math.max(e.shockT || 0, e.type === 'boss' ? t * 0.5 : t);
  for (let i = 0; i < 6; i++) S.parts.push({ x: e.x, y: e.r + 0.2, z: e.y, vx: (Math.random() - 0.5) * 4, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 4,
    life: 0.25, max: 0.25, col: [0.75, 0.9, 1], g: i % 2 ? GL_PLUS : GL_STAR });
}
function crackle(e) {   // a short jagged arc jumping off a shocked enemy
  const a = Math.random() * 6.283, r = e.r + 0.25 + Math.random() * 0.4;
  bolt({ x: e.x, y: e.y }, { x: e.x + Math.cos(a) * r, y: e.y + Math.sin(a) * r }, 0.25);
}
function burn(e, t) { if (!e.dead) { e.burnT = Math.max(e.burnT || 0, t); e.burnTick = e.burnTick || 0.5; } }
// jagged lightning drawn with glyph sparks, plus a glowing beam (S.zaps -> halos) so it reads as electricity
function bolt(a, b, jag = 0.4) {
  S.zaps.push({ a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, t: 0.14, seed: Math.random() * 100 });
  const n = Math.max(4, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.3));
  for (let i = 0; i <= n; i++) {
    const t = i / n, j = i && i < n ? jag : 0;
    S.parts.push({ x: a.x + (b.x - a.x) * t + (Math.random() - 0.5) * j, y: 0.8 + (Math.random() - 0.5) * j, z: a.y + (b.y - a.y) * t + (Math.random() - 0.5) * j,
      vx: 0, vy: 0, vz: 0, life: 0.15, max: 0.15, col: [0.8, 0.88, 1], g: i % 2 ? GL_PLUS : GL_STAR, nograv: true });
  }
}
function emberBlast(x, y, dmg) {
  const r = 2.3 + 0.3 * S.p.explode;
  for (const e of S.en) if (!e.dead && Math.hypot(e.x - x, e.y - y) < r + e.r) { damageEnemy(e, dmg, e.x - x, e.y - y, 0.4); burn(e, 2.5); }
  burst(x, y, 0.5, 40, [255, 140, 60], 1.8); ring(x, y, 0.3, r, 0.3, [255, 160, 70]); ring(x, y, 0.2, r * 0.6, 0.2, [255, 230, 150]);
  S.shake = Math.max(S.shake, 0.22); sfx('boom');
}
function wake(e) {
  if (e.awake) return;
  e.awake = true;
  if (e.type === 'boss') toast('THE HOLLOW KING AWAKENS');
  if (e.camp >= 0) for (const o of S.en) if (o.camp === e.camp) o.awake = true;
}
function damageEnemy(e, d, kx, ky, knock = 0.15) {
  if (e.dead) return;
  e.hp -= d; e.flash = 0.12; wake(e);
  addText(e.x, e.y, e.r * 2.4 + 0.5, String(d), d >= 3 ? '#ffb040' : '#ffe08a', d >= 3 ? 1.5 : 1);
  const hl = Math.hypot(kx, ky);
  if (hl) spray(e.x, e.y, e.r + 0.3, kx / hl, ky / hl, 3, [255, 240, 190], 7, 0.6);
  burst(e.x, e.y, e.r, 2, e.col);
  if (d >= 2 || Math.random() < 0.25) ring(e.x, e.y, 0.2, e.r + 0.45, 0.16, [255, 245, 210], e.r);
  if (e.type !== 'boss' && e.st !== 'charge' && (kx || ky)) { const l = Math.hypot(kx, ky) || 1; move(e, kx / l * knock, ky / l * knock, e.r * 0.6, e.fly); }
  sfx('hit');
  if (e.hp <= 0) kill(e);
}
function kill(e) {
  const p = S.p;
  e.dead = true; S.kills++; scene.remove(e.mesh); sfx('kill');
  burst(e.x, e.y, e.r, e.type === 'boss' ? 90 : 14, e.col, e.type === 'boss' ? 1.8 : 1.2);
  ring(e.x, e.y, 0.3, e.r * 2.6 + 0.6, 0.35, e.col.map(c => Math.min(255, c + 60)));
  for (let i = 0; i < 4; i++) S.parts.push({ x: e.x + (Math.random() - 0.5) * 0.5, y: e.r, z: e.y + (Math.random() - 0.5) * 0.5, vx: 0, vy: 1.8 + Math.random(), vz: 0,
    life: 0.9, max: 0.9, col: [0.85, 0.9, 1], g: GL_O, nograv: true });
  S.hitstop = e.type === 'boss' ? 0.25 : 0.035;
  for (let i = 0; i < e.xp; i++) S.gems.push({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.5) * 6, ph: Math.random() * 6 });
  if (e.type !== 'boss' && Math.random() < 0.07) S.pots.push({ x: e.x, y: e.y });
  if (e.type === 'slime') for (const o of [-0.3, 0.3]) { const s = spawnEnemy('slimelet', solidFor(e.x + o, e.y) ? e.x : e.x + o, e.y); s.awake = true; }
  if (e.camp >= 0 && --S.campLeft[e.camp] === 0) { S.campsCleared++; toast('CAMP CLEARED'); }
  if (e.wave && e.wave === S.wave.n && --S.wave.left === 0) {
    toast(`WAVE ${S.wave.n} CLEARED`); S.wave.t = Math.min(S.wave.t, 25);
    if (p.hp < p.max) { p.hp++; addText(p.x, p.y, 1.9, '+1', '#7dffb0', 1.3); }
    ring(p.x, p.y, 0.3, 4, 0.7, [120, 255, 170]);
  }
  if ((e.elite && Math.random() < 0.25) || (e.wave && S.wave.left === 0 && e.wave === S.wave.n)) dropWeapon(e.x, e.y);
  if (e.elite) { for (let i = 0; i < 3; i++) S.gems.push({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 8, vy: (Math.random() - 0.5) * 8, ph: 0 }); if (Math.random() < 0.5) S.pots.push({ x: e.x + 0.3, y: e.y }); }
  if (p.leech && Math.random() < 0.1 * p.leech && p.hp < p.max) { p.hp++; addText(p.x, p.y, 1.8, '+1', '#7dffb0'); }
  S.shake = Math.max(S.shake, 0.08);
  if (e.type === 'boss') {
    S.winT = 2.5; S.shake = 0.8; toast('THE HOLLOW KING FALLS');
    for (const o of S.en) if (!o.dead && o !== e) { o.dead = true; scene.remove(o.mesh); burst(o.x, o.y, o.r, 10, o.col); }
    S.eb.length = 0;
  }
}
function explode(x, y, lvl) {
  const r = 1.2 + 0.4 * lvl;
  for (const e of S.en) if (!e.dead && Math.hypot(e.x - x, e.y - y) < r + e.r) damageEnemy(e, lvl, e.x - x, e.y - y);
  burst(x, y, 0.5, 22, [255, 170, 70], 1.4);
  ring(x, y, 0.2, r, 0.25, [255, 180, 80]);
  S.shake = Math.max(S.shake, 0.12);
}
function hurtPlayer(d) {
  const p = S.p;
  if (p.inv > 0 || mode !== 'play' || S.winT > 0) return;
  p.hp -= d; p.inv = 1; S.shake = 0.3; S.hurtT = 0.35; sfx('hurt');
  burst(p.x, p.y, 0.8, 14, [255, 80, 90]);
  ring(p.x, p.y, 0.3, 1.6, 0.3, [255, 70, 90]);
  addText(p.x, p.y, 1.9, '-' + d, '#ff6070', 1.4);
  if (p.hp <= 0) { p.hp = 0; burst(p.x, p.y, 0.8, 40, [150, 180, 255], 1.4); scene.remove(S.pmesh); endScreen(false); }
}
function eshoot(e, ang, spd, kind) {
  const c = Math.cos(ang), s = Math.sin(ang);
  S.eb.push({ x: e.x + c * e.r * 0.8, y: e.y + s * e.r * 0.8, vx: c * spd, vy: s * spd, life: 4, kind, r: kind === 'arrow' ? 0.1 : 0.14 });
}
function gainXp(n) {
  const p = S.p; p.xp += n;
  while (p.xp >= p.need) { p.xp -= p.need; p.lvl++; ring(p.x, p.y, 0.3, 3.2, 0.6, [255, 220, 120]); sfx('level'); burst(p.x, p.y, 0.6, 30, [255, 220, 120], 1.2); p.need = Math.round(p.need * 1.3 + 3); p.hp = Math.min(p.max, p.hp + 1); grantChoice('LEVEL ' + p.lvl); }
}
function grantChoice(title) { if (mode === 'choice') S.pending++; else openChoice(title); }

// ---------- update ----------
const ray = new THREE.Raycaster(), aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.6), aimHit = new THREE.Vector3(), ndc = new THREE.Vector2();
function update(dt) {
  const p = S.p, w = S.w;
  S.t += dt; S.time += dt;
  let mx = ((keys.KeyD || keys.ArrowRight) ? 1 : 0) - ((keys.KeyA || keys.ArrowLeft) ? 1 : 0);
  let my = ((keys.KeyS || keys.ArrowDown) ? 1 : 0) - ((keys.KeyW || keys.ArrowUp) ? 1 : 0);
  const ml = Math.hypot(mx, my); if (ml) { mx /= ml; my /= ml; }
  ndc.set((mouse.x / innerWidth) * 2 - 1, -(mouse.y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  // in auto mode the cursor doesn't steer: face the target, else the way you walk
  if (S.auto && !mouse.down) { if (ml) { p.ax = mx; p.ay = my; } }
  else if (ray.ray.intersectPlane(aimPlane, aimHit)) {
    const ax = aimHit.x - p.x, ay = aimHit.z - p.y, al = Math.hypot(ax, ay);
    if (al > 0.05) { p.ax = ax / al; p.ay = ay / al; }
  }
  p.inv -= dt; p.dashCd -= dt; p.fireCd -= dt; p.fireT = (p.fireT || 0) - dt;
  S.shake = Math.max(0, S.shake - dt); S.hurtT -= dt;
  if (keys.Space && p.dashCd <= 0) {
    keys.Space = false;
    p.dash = 0.17; p.dashCd = p.dashMax; p.inv = Math.max(p.inv, 0.3);
    ring(p.x, p.y, 0.2, 1.3, 0.25, [120, 190, 255]);
    p.ddx = ml ? mx : p.ax; p.ddy = ml ? my : p.ay;
    p.dashHit = new Set();
  }
  p.moving = false;
  if (p.dash > 0) {
    p.dash -= dt; move(p, p.ddx * 15 * dt, p.ddy * 15 * dt, 0.26, 'wade'); p.moving = true;
    if (p.hero === 'knight') for (const e of S.en) {   // knight's dash is a lunge: it cuts what it passes through
      if (e.dead || p.dashHit.has(e) || Math.hypot(e.x - p.x, e.y - p.y) > 0.55 + e.r) continue;
      p.dashHit.add(e); damageEnemy(e, p.dmg * 2 + 1, p.ddx, p.ddy, 0.4); spray(e.x, e.y, 0.8, p.ddx, p.ddy, 5, [230, 240, 255], 6, 0.5, GL_SLASH);
    }
    S.parts.push({ x: p.x, y: 0.6 + Math.random() * 0.5, z: p.y, vx: 0, vy: 0.5, vz: 0, life: 0.35, max: 0.35, col: [0.35, 0.6, 1], g: GL_STAR });
  } else if (ml) { move(p, mx * p.speed * dt, my * p.speed * dt, 0.26, 'wade'); p.moving = true; }
  // F: auto-aim at the nearest visible enemy and fire on its own
  S.target = S.auto ? autoTarget() : null;
  if (S.target) { const dx = S.target.x - p.x, dy = S.target.y - p.y, l = Math.hypot(dx, dy) || 1; p.ax = dx / l; p.ay = dy / l; }
  const melee = p.weps[p.wi] === 'blade', inReach = S.target && Math.hypot(S.target.x - p.x, S.target.y - p.y) < bladeReach(p) + S.target.r + 0.5;
  if ((mouse.down || (S.target && (!melee || inReach))) && p.fireCd <= 0) fire();
  if (!(S.boss && S.boss.awake)) { S.wave.t -= dt; if (S.wave.t <= 0) spawnWave(); }

  S.flowT -= dt;
  if (S.flowT <= 0) { S.flowT = 0.25; updateFlow(); }
  updateEnemies(dt);
  updateBullets(dt);
  updatePickups(dt);
  updateWisps();
  if (S.winT > 0) { S.winT -= dt; if (S.winT <= 0) endScreen(true); }
  reveal();
}

function canSee(x0, y0, x1, y1) {
  const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 0.3);
  for (let i = 1; i < n; i++) if (bulletSolid(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n)) return false;
  return true;
}
function autoTarget() {
  const p = S.p; let best = null, bs = 1e9;
  for (const e of S.en) {
    if (e.dead) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d > 13) continue;
    const score = d - (e === S.target ? 1.5 : 0) - (e.type === 'boss' ? 2 : 0);   // sticky, prefers the boss
    if (score < bs && canSee(p.x, p.y, e.x, e.y)) { bs = score; best = e; }
  }
  return best;
}
function spawnWave() {
  const W = S.wave, p = S.p; W.n++;
  const pool = WAVE_POOL[Math.min(W.n - 1, WAVE_POOL.length - 1)], n = 4 + W.n * 2;
  W.total = 0; W.left = 0; W.t = 50;
  for (let i = 0; i < n; i++) for (let tries = 0; tries < 25; tries++) {
    const a = Math.random() * 6.283, r = 11 + Math.random() * 4, x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
    const tl = tileAt(Math.floor(x), Math.floor(y));
    if (hits(x, y, 0.45) || tl === 'w') continue;
    const e = spawnEnemy(pool[(Math.random() * pool.length) | 0], x, y, Math.random() < 0.05 + W.n * 0.025);
    e.awake = true; e.wave = W.n; W.left++; W.total++;
    ring(x, y, 1.6, 0.2, 0.6, [255, 70, 70]); burst(x, y, 0.4, 8, [255, 90, 90]);
    break;
  }
  toast(`WAVE ${W.n}\n${W.total} hunters close in`); sfx('wave');
}
function updateEnemies(dt0) {
  const p = S.p;
  for (const e of S.en) {
    if (e.dead) continue;
    if (e.slowT > 0) e.slowT -= dt0;
    const dt = e.slowT > 0 ? dt0 * (e.type === 'boss' ? 0.75 : 0.45) : dt0;
    e.flash -= dt0; e.ph += dt;
    if (e.burnT > 0) {
      e.burnT -= dt0; e.burnTick -= dt0;
      if (Math.random() < dt0 * 18) S.parts.push({ x: e.x + (Math.random() - 0.5) * e.r, y: e.r * 0.8, z: e.y + (Math.random() - 0.5) * e.r, vx: 0, vy: 1.5 + Math.random(), vz: 0,
        life: 0.4, max: 0.4, col: [1, 0.5 + Math.random() * 0.3, 0.15], g: Math.random() < 0.5 ? GL_STAR : GL_DOT, nograv: true });
      if (e.burnTick <= 0) { e.burnTick = 0.5; damageEnemy(e, 1, 0, 0, 0); if (e.dead) continue; }
    }
    if (e.shockT > 0) {
      e.shockT -= dt0;
      if (Math.random() < dt0 * 12) crackle(e);
      if (e.type !== 'boss') { e.cd = Math.max(e.cd, 0.2); if (e.st === 'charge' || e.st === 'wind') { e.st = 'rest'; e.stT = 0.4; } continue; }   // stunned
    }
    if (e.slowT > 0 && Math.random() < dt0 * 4) S.parts.push({ x: e.x + (Math.random() - 0.5) * e.r * 1.6, y: e.r * 1.2, z: e.y, vx: 0, vy: -0.4, vz: 0, life: 0.5, max: 0.5, col: [0.6, 0.9, 1], g: GL_STAR, nograv: true });
    const dx = p.x - e.x, dy = p.y - e.y, dist = Math.hypot(dx, dy) || 1e-3;
    if (dist > 30 && e.type !== 'boss') continue;
    if (!e.awake) { if (dist < (e.type === 'boss' ? 9 : 8.5)) wake(e); else continue; }
    e.cd -= dt;
    const gr = e.r * 0.6;
    switch (e.type) {
      case 'bat': {
        const wob = Math.sin(e.ph * 6) * 0.9, ux = dx / dist, uy = dy / dist;
        move(e, (ux - uy * wob) * e.spd * dt, (uy + ux * wob) * e.spd * dt, gr, true);
        break;
      }
      case 'skel': {
        let ux, uy;
        if (dist < 4) { ux = -dx / dist; uy = -dy / dist; }
        else if (dist > 7) [ux, uy] = chaseDir(e);
        else { const sd = Math.sin(e.ph * 0.7) > 0 ? 0.6 : -0.6; ux = -dy / dist * sd; uy = dx / dist * sd; }
        move(e, ux * e.spd * dt, uy * e.spd * dt, gr);
        if (e.cd <= 0 && dist < 11) { e.cd = 1.9 + Math.random() * 0.6; eshoot(e, Math.atan2(dy, dx), 8, 'arrow'); spray(e.x, e.y, 0.9, dx / dist, dy / dist, 4, [255, 190, 120], 4, 0.4); }
        break;
      }
      case 'brute': {
        if (e.st === 'chase') {
          const [ux, uy] = chaseDir(e); move(e, ux * e.spd * dt, uy * e.spd * dt, gr);
          if (dist < 5.5 && e.cd <= 0) { e.st = 'wind'; e.stT = 0.65; e.cx = dx / dist; e.cy = dy / dist; ring(e.x, e.y, 1.6, 0.4, 0.65, [255, 60, 40]); }
        } else if (e.st === 'wind') { e.stT -= dt; if (e.stT <= 0) { e.st = 'charge'; e.stT = 0.5; } }
        else if (e.st === 'charge') {
          e.stT -= dt;
          const hit = move(e, e.cx * 10 * dt, e.cy * 10 * dt, gr);
          if (Math.random() < 0.5) S.parts.push({ x: e.x, y: 0.1, z: e.y, vx: (Math.random() - 0.5) * 2, vy: 1, vz: (Math.random() - 0.5) * 2, life: 0.4, max: 0.4, col: [0.55, 0.45, 0.32], g: GL_DOT });
          if (hit || e.stT <= 0) { e.st = 'rest'; e.stT = 0.6; if (hit) S.shake = 0.2; }
        } else { e.stT -= dt; if (e.stT <= 0) { e.st = 'chase'; e.cd = 1.5; } }
        break;
      }
      case 'wraith': {
        if (e.st === 'chase') {
          const ux = dx / dist, uy = dy / dist, wob = Math.sin(e.ph * 2.5);
          move(e, (ux * 0.8 - uy * wob * 0.6) * e.spd * dt, (uy * 0.8 + ux * wob * 0.6) * e.spd * dt, gr, true);
          if (dist < 4.5 && e.cd <= 0) { e.st = 'wind'; e.stT = 0.5; e.cx = ux; e.cy = uy; ring(e.x, e.y, 1.3, 0.3, 0.5, [120, 255, 240]); }
        } else if (e.st === 'wind') { e.stT -= dt; if (e.stT <= 0) { e.st = 'charge'; e.stT = 0.35; } }
        else {
          e.stT -= dt; move(e, e.cx * 12 * dt, e.cy * 12 * dt, gr, true);
          S.parts.push({ x: e.x, y: 0.9, z: e.y, vx: 0, vy: 0.2, vz: 0, life: 0.3, max: 0.3, col: [0.5, 1, 0.95], g: GL_STAR, nograv: true });
          if (e.stT <= 0) { e.st = 'chase'; e.cd = 2 + Math.random(); }
        }
        break;
      }
      case 'spitter': {
        let ux = 0, uy = 0;
        if (dist < 4.5) { ux = -dx / dist; uy = -dy / dist; } else if (dist > 7.5) [ux, uy] = chaseDir(e);
        move(e, ux * e.spd * dt, uy * e.spd * dt, gr);
        if (e.cd <= 0 && dist < 10) {
          e.cd = 2.2 + Math.random() * 0.6; const a = Math.atan2(dy, dx);
          for (const o of e.elite ? [-0.4, -0.2, 0, 0.2, 0.4] : [-0.25, 0, 0.25]) eshoot(e, a + o, 5.5, 'goo');
          spray(e.x, e.y, 0.9, dx / dist, dy / dist, 8, [200, 255, 110], 4, 0.5);
        }
        break;
      }
      case 'golem': {
        if (e.st === 'chase') {
          const [ux, uy] = chaseDir(e); move(e, ux * e.spd * dt, uy * e.spd * dt, gr);
          if (dist < 2.8 && e.cd <= 0) { e.st = 'wind'; e.stT = 0.85; ring(e.x, e.y, 0.3, 2.7, 0.85, [255, 150, 60]); }
        } else if (e.st === 'wind') {
          e.stT -= dt;
          if (e.stT <= 0) {
            e.st = 'rest'; e.stT = 0.7; S.shake = 0.35;
            ring(e.x, e.y, 0.4, 3, 0.3, [255, 210, 130]); burst(e.x, e.y, 0.2, 30, [170, 150, 120], 1.4);
            if (Math.hypot(p.x - e.x, p.y - e.y) < 2.8) hurtPlayer(2);
          }
        } else { e.stT -= dt; if (e.stT <= 0) { e.st = 'chase'; e.cd = 1.4; } }
        break;
      }
      case 'boss': bossAI(e, dt, dx, dy, dist); break;
      default: {
        const hop = Math.sin(e.ph * 5) > 0 ? 1.6 : 0.3;
        const [ux, uy] = chaseDir(e); move(e, ux * e.spd * hop * dt, uy * e.spd * hop * dt, gr);
      }
    }
    if (dist < e.r + 0.25) hurtPlayer(e.dmg);
  }
  const en = S.en;
  for (let a = 0; a < en.length; a++) {
    const A = en[a]; if (A.dead || !A.awake) continue;
    for (let b = a + 1; b < en.length; b++) {
      const Bq = en[b]; if (Bq.dead) continue;
      const dx = Bq.x - A.x, dy = Bq.y - A.y, d = Math.hypot(dx, dy), m = (A.r + Bq.r) * 0.8;
      if (d > 0 && d < m) {
        const push = (m - d) / 2 / d;
        if (A.type !== 'boss') move(A, -dx * push, -dy * push, A.r * 0.6, A.fly);
        if (Bq.type !== 'boss') move(Bq, dx * push, dy * push, Bq.r * 0.6, Bq.fly);
      }
    }
  }
  S.en = en.filter(e => !e.dead);
}
function bossAI(e, dt, dx, dy, dist) {
  const rage = e.hp < e.maxhp / 2;
  const [ux, uy] = chaseDir(e), k = dist > 5 ? 1 : dist < 3.5 ? -1 : 0;
  move(e, ux * k * e.spd * dt, uy * k * e.spd * dt, e.r * 0.6);
  if (e.cd <= 0) {
    const n = e.pat++ % 4, aim = Math.atan2(dy, dx);
    ring(e.x, e.y, 0.6, 4, 0.5, [200, 100, 255]); S.shake = Math.max(S.shake, 0.1);
    if (n === 0) { const m = rage ? 16 : 12; for (let i = 0; i < m; i++) eshoot(e, (i / m) * 6.283 + e.ph, 4.5, 'orb'); }
    else if (n === 1) { for (let i = -2; i <= 2; i++) eshoot(e, aim + i * 0.22, 5.5, 'orb'); }
    else if (n === 2) {
      const minions = S.en.filter(o => !o.dead && o.type !== 'boss' && Math.hypot(o.x - e.x, o.y - e.y) < 12).length;
      if (minions < 5)
        for (const type of rage ? ['skel', 'bat'] : ['bat', 'bat'])
          for (let tries = 0; tries < 10; tries++) {
            const x = e.x + (Math.random() - 0.5) * 5, y = e.y + (Math.random() - 0.5) * 4;
            if (!hits(x, y, 0.3)) { const s = spawnEnemy(type, x, y); s.awake = true; burst(x, y, 0.5, 10, [180, 90, 255]); break; }
          }
    } else e.spiral = 1.1;
    e.cd = rage ? 1.9 : 2.6;
  }
  if (e.spiral > 0) {
    e.spiral -= dt; e.spT -= dt;
    if (e.spT <= 0) { e.spT = rage ? 0.09 : 0.12; for (const o of [0, Math.PI]) eshoot(e, S.t * 3 + o, 5, 'orb'); }
  }
}
function updateBullets(dt) {
  const p = S.p;
  for (const b of S.bul) {
    b.life -= dt;
    if (b.kind === 'disc') {   // fly out, then home back to the wanderer
      b.t += dt;
      if (b.t > 0.42) { const dx = p.x - b.x, dy = p.y - b.y, l = Math.hypot(dx, dy) || 1; b.vx = dx / l * 16; b.vy = dy / l * 16; if (l < 0.6) b.life = 0; }
    }
    for (let s = 0; s < 2 && b.life > 0; s++) {
      const nx = b.x + b.vx * dt / 2, ny = b.y + b.vy * dt / 2;
      if (b.kind !== 'disc' && bulletSolid(nx, ny)) {
        if (b.bounce > 0) { b.bounce--; if (bulletSolid(nx, b.y)) b.vx *= -1; if (bulletSolid(b.x, ny)) b.vy *= -1; }
        else {
          b.life = 0; burst(b.x, b.y, 0.55, 3, WEAPONS[b.kind].col);
          if (b.kind === 'ember') emberBlast(b.x, b.y, b.dmg); else if (p.explode) explode(b.x, b.y, p.explode);
        }
        break;
      }
      b.x = nx; b.y = ny;
      if (s === 0 && Math.random() < 0.2) S.parts.push({ x: b.x, y: 0.75 + (Math.random() - 0.5) * 0.1, z: b.y, vx: (Math.random() - 0.5) * 0.6, vy: 0, vz: (Math.random() - 0.5) * 0.6,
        life: 0.22, max: 0.22, col: WEAPONS[b.kind].c, g: Math.random() < 0.5 ? GL_DOT : GL_STAR, nograv: true });
      for (const e of S.en) {
        if (e.dead) continue;
        if (b.kind === 'disc' ? (b.hitT.get(e) || 0) > S.time : b.hit.has(e)) continue;
        if (Math.hypot(e.x - b.x, e.y - b.y) < e.r + (b.r || 0.25)) {
          if (b.kind === 'disc') b.hitT.set(e, S.time + 0.25); else b.hit.add(e);
          if (b.kind === 'ember') { emberBlast(b.x, b.y, b.dmg); b.life = 0; break; }
          damageEnemy(e, b.dmg, b.vx, b.vy, b.knock || 0.15);
          if (b.slow) { e.slowT = 1.6; burst(e.x, e.y, e.r, 3, [150, 240, 255]); }
          if (p.explode) explode(b.x, b.y, p.explode);
          if (b.pierce-- <= 0) { b.life = 0; break; }
        }
      }
    }
  }
  S.bul = S.bul.filter(b => b.life > 0);
  for (const b of S.eb) {
    b.life -= dt; b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.kind === 'goo' && Math.random() < 0.3) S.parts.push({ x: b.x, y: 0.6, z: b.y, vx: 0, vy: -0.3, vz: 0, life: 0.35, max: 0.35, col: [0.8, 1, 0.4], g: GL_DOT, nograv: true });
    if (b.kind === 'orb' && Math.random() < 0.25) S.parts.push({ x: b.x, y: 0.8, z: b.y, vx: 0, vy: 0.3, vz: 0, life: 0.3, max: 0.3, col: [1, 0.4, 0.9], g: GL_DOT, nograv: true });
    if (bulletSolid(b.x, b.y)) { b.life = 0; burst(b.x, b.y, 0.55, 2, [255, 150, 120]); }
    else if (Math.hypot(b.x - p.x, b.y - p.y) < 0.3 + b.r) { b.life = 0; hurtPlayer(1); }
  }
  S.eb = S.eb.filter(b => b.life > 0);
}
function dropWeapon(x, y) {
  const missing = WEP_IDS.filter(id => !S.p.weps.includes(id) && !!WEAPONS[id].knight === (S.p.hero === 'knight') && !S.drops.some(d => d.wep === id));
  if (!missing.length) return;
  S.drops.push({ x, y, wep: missing[(Math.random() * missing.length) | 0], t: 0 });
  ring(x, y, 0.2, 1.4, 0.5, [255, 230, 140]);
}
function giveWeapon(id) {
  const p = S.p;
  if (!p.weps.includes(id)) p.weps.push(id);
  p.wi = p.weps.indexOf(id); sfx('weapon');
  toast(`NEW WEAPON: ${WEAPONS[id].n.toUpperCase()}\npress ${p.wi + 1} or Q to switch`);
  ring(p.x, p.y, 0.3, 2.5, 0.5, WEAPONS[id].col);
}
function updatePickups(dt) {
  const p = S.p;
  for (const g of S.gems) {
    const dx = p.x - g.x, dy = p.y - g.y, d = Math.hypot(dx, dy) || 1e-3;
    if (d < 3.2) { const a = 25 * (1 - d / 3.5) + 8; g.vx += dx / d * a * dt; g.vy += dy / d * a * dt; }
    else { g.vx *= 1 - 3 * dt; g.vy *= 1 - 3 * dt; }
    g.x += g.vx * dt; g.y += g.vy * dt; g.ph += dt;
    if (d < 0.45) { g.got = true; gainXp(1); sfx('pick'); }
  }
  S.gems = S.gems.filter(g => !g.got);
  for (const q of S.pots) if (Math.hypot(p.x - q.x, p.y - q.y) < 0.6 && p.hp < p.max) { q.got = true; p.hp = Math.min(p.max, p.hp + 2); addText(p.x, p.y, 1.9, '+2', '#7dffb0'); }
  S.pots = S.pots.filter(q => !q.got);
  for (const d of S.drops) { d.t += dt; if (Math.hypot(p.x - d.x, p.y - d.y) < 0.8) { d.got = true; giveWeapon(d.wep); } }
  S.drops = S.drops.filter(d => !d.got);
  for (const c of S.chests)
    if (!c.open && Math.hypot(p.x - c.x, p.y - c.y) < 0.9) { c.open = true; burst(c.x, c.y, 0.5, 26, [255, 220, 120]); grantChoice('TREASURE'); }
}
const wispPos = i => { const p = S.p, a = S.t * 2.6 + (i * Math.PI * 2) / p.wisps; return { x: p.x + Math.cos(a) * 1.6, y: p.y + Math.sin(a) * 1.6 }; };
function updateWisps() {
  const p = S.p;
  for (let i = 0; i < p.wisps; i++) {
    const w = wispPos(i);
    for (const e of S.en)
      if (!e.dead && e.wcd < S.time && Math.hypot(e.x - w.x, e.y - w.y) < e.r + 0.35) { e.wcd = S.time + 0.4; damageEnemy(e, 1 + (p.dmg > 2 ? 1 : 0), 0, 0); }
  }
}
function ambient(dt) {
  for (const q of S.parts) { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.vx *= 1 - 3 * dt; q.vz *= 1 - 3 * dt; if (!q.nograv) q.vy -= 4 * dt; }
  for (const r of S.fx) r.t += dt;
  S.fx = S.fx.filter(r => r.t < r.dur);
  S.flashT -= dt;
  S.parts = S.parts.filter(q => q.life > 0 && q.y > -0.2);
  if (S.parts.length > PMAX) S.parts.splice(0, S.parts.length - PMAX);
  for (const q of S.texts) { q.life -= dt; q.h += dt * 0.9; }
  S.texts = S.texts.filter(q => q.life > 0);
  for (const f of W3.fires)
    if (f.kind === 'fire' && Math.random() < dt * 6)
      S.parts.push({ x: f.x + (Math.random() - 0.5) * 0.3, y: 0.8, z: f.y + (Math.random() - 0.5) * 0.3, vx: 0, vy: 1.6 + Math.random(), vz: 0, life: 1.2, max: 1.2, col: [1, 0.55, 0.2], g: GL_DOT });
  // ripples on the water around the player
  const p = S.p; S.ringT -= dt;
  const nearW = W3.groundH(p.x, p.y) < -0.06 || W3.groundH(p.x, p.y + 0.6) < -0.2;
  const onW = tileAt(Math.floor(p.x), Math.floor(p.y)) === 'w';
  if (nearW && S.ringT <= 0 && mode === 'play') {
    S.ringT = onW ? (p.moving ? 0.22 : 0.9) : p.moving ? 0.45 : 1.1; S.rings.push({ x: p.x, z: p.y, t: 0 });
    if (onW && p.moving) for (let i = 0; i < 3; i++) S.parts.push({ x: p.x + (Math.random() - 0.5) * 0.4, y: -0.05, z: p.y + (Math.random() - 0.5) * 0.4,
      vx: (Math.random() - 0.5) * 1.5, vy: 1.2 + Math.random(), vz: (Math.random() - 0.5) * 1.5, life: 0.4, max: 0.4, col: [0.6, 0.8, 1], g: GL_TILDE });
  }
  for (const r of S.rings) r.t += dt;
  S.rings = S.rings.filter(r => r.t < 2.2);
  for (const z of S.zaps) z.t -= dt;
  S.zaps = S.zaps.filter(z => z.t > 0);
  toastT -= dt; if (toastT <= 0) toastEl.style.opacity = 0;
}

// ---------- sync 3D scene with game state ----------
const camOff = new THREE.Vector3(0, 9.6, 10.2), camLook = new THREE.Vector3(), camRight = new THREE.Vector3();
function sync(dt) {
  const p = S.p, t = S.t, gh = W3.groundH;
  // camera
  const tx = p.x + p.ax * 1.2, tz = p.y + p.ay * 0.9;
  if (mode === 'title') { S.cam.set(p.x + Math.sin(t * 0.08) * 6, 0, p.y - 3 + Math.cos(t * 0.06) * 4); }
  else S.cam.lerp(_p.set(tx, 0, tz), Math.min(1, dt * 5));
  const sh = S.shake > 0 ? S.shake * 0.35 : 0;
  camera.position.copy(S.cam).add(camOff).add(_p.set((Math.random() - 0.5) * sh, 0, (Math.random() - 0.5) * sh));
  camLook.copy(S.cam); camLook.y = 0.5; camera.lookAt(camLook);
  camera.updateMatrixWorld();
  camRight.setFromMatrixColumn(camera.matrixWorld, 0);
  // moon: placed so its mirror image sits on the ponds, upper-right of the view
  // moon: aim it so its mirror image lands on the nearest pond in view (reflect the camera ray at that water point)
  if (!S.moonT || S.t > S.moonT) {
    S.moonT = S.t + 0.5; S.moonAt = null;
    const w = S.w, cx = Math.floor(S.cam.x + 2), cz = Math.floor(S.cam.z - 2);
    let bd = 1e9;
    for (let y = cz - 7; y <= cz + 5; y++) for (let x = cx - 10; x <= cx + 10; x++)
      if (w.t[y]?.[x] === 'w' && w.t[y - 1]?.[x] === 'w' && w.t[y]?.[x - 1] === 'w') { const d = (x - cx) ** 2 + (y - cz) ** 2; if (d < bd) { bd = d; S.moonAt = [x + 0.5, y + 0.5]; } }
  }
  if (S.moonAt) {
    const wp = _p.set(S.moonAt[0], -0.14, S.moonAt[1]), d = wp.clone().sub(camera.position).normalize();
    d.y = -d.y;
    W3.moon.position.copy(wp).addScaledVector(d, 400); W3.moon.visible = true;
    W3.moon.lookAt(wp);
  } else W3.moon.visible = false;

  // player
  const alive = mode !== 'dead';
  S.pmesh.visible = alive && !(p.inv > 0 && p.dash <= 0 && Math.floor(t * 14) % 2);
  S.pmesh.position.set(p.x, Math.max(gh(p.x, p.y), -0.12), p.y);   // stands on the water surface
  // turn the body toward the aim quickly but visibly (shortest way round)
  const want = Math.atan2(p.ax, p.ay), cur = S.pmesh.rotation.y, d = ((want - cur + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  const r = cur + d * Math.min(1, dt * 16); S.pmesh.rotation.y = Math.atan2(Math.sin(r), Math.cos(r));
  animWanderer(S.pmesh, t, p.moving, clamp(p.fireT / (p.hero === 'knight' && p.weps[p.wi] === 'blade' ? 0.3 : 0.14), 0, 1), p.dash > 0);
  S.cape.update(dt, p.x, p.y, S.pmesh.position.y, t, S.pmesh.visible && !!S.pmesh.parent);
  lantern.position.set(p.x, 1.6, p.y + 0.4);
  lantern.intensity = alive ? 9 * (0.9 + 0.1 * Math.sin(t * 9) * Math.sin(t * 5.3)) : 0;
  muzzle.position.set(p.x + p.ax * 0.6, 1.4, p.y + p.ay * 0.6); muzzle.intensity = S.flashT > 0 ? 22 * S.flashT / 0.07 : 0;
  occluderUniforms.uCam.value.copy(camera.position);
  occluderUniforms.uPlayer.value.set(p.x, 0.8, p.y);
  W3.grassMat.uniforms.uTime.value = t; W3.grassMat.uniforms.uPlayer.value.set(p.x, 0, p.y); W3.grassMat.uniforms.uCamRight.value.copy(camRight);
  W3.sparkMat.uniforms.uTime.value = t;
  W3.water.material.uniforms.time.value = t;

  // enemies
  for (const e of S.en) {
    e.mesh.position.set(e.x, e.fly ? 0 : Math.max(gh(e.x, e.y), -0.3), e.y);
    if (e.shockT > 0) { e.mesh.position.x += (Math.random() - 0.5) * 0.08; e.mesh.position.z += (Math.random() - 0.5) * 0.08; }   // electrocuted jitter
    const a = Math.atan2(p.x - e.x, p.y - e.y);
    e.mesh.rotation.y += (((a - e.mesh.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 8);
    animEnemy(e, t);
  }
  const b = S.boss;
  bossLight.intensity = b && b.awake && !b.dead ? 6 : 0;
  if (b) bossLight.position.set(b.x, 2.5, b.y);

  // fires: flicker + nearest-five light pool
  for (const f of W3.fires) { const k = 0.85 + 0.25 * Math.sin(t * 13 + f.x) * Math.sin(t * 7.1 + f.y); f.flame.scale.set(k, 0.8 + k * 0.4, k); f.d = Math.hypot(f.x - p.x, f.y - p.y); }
  const near = [...W3.fires].sort((a2, b2) => a2.d - b2.d);
  firePool.forEach((l, i) => {
    const f = near[i];
    if (!f || f.d > 22) { l.intensity = 0; return; }
    l.position.set(f.x, f.y3, f.y); l.intensity = (f.kind === 'fire' ? 6 : 3.5) * (0.85 + 0.15 * Math.sin(t * 11 + i));
  });

  // chests
  for (const c of S.chests) { const lid = c.mesh.userData.lid; lid.rotation.x += ((c.open ? -1.9 : 0) - lid.rotation.x) * Math.min(1, dt * 6); c.mesh.userData.lock.visible = !c.open; }

  // pools
  let n = 0, nt = 0; nh = 0;
  for (const bl of S.bul) {
    const k = bl.kind;
    _q.setFromAxisAngle(_s.set(0, 1, 0), k === 'disc' ? t * 25 : Math.atan2(bl.vx, bl.vy));
    if (k === 'ember') _s.setScalar(2.6 + Math.sin(t * 30) * 0.3);
    else if (k === 'disc') _s.set(2.4, 0.45, 2.4);
    else if (k === 'frost') _s.set(0.5, 0.5, 2.2);
    else if (k === 'scatter') _s.setScalar(0.65);
    else if (k === 'blade') _s.set(3.4, 0.4, 0.7);
    else _s.setScalar(1);
    const wc = WEAPONS[k].c;
    _m.compose(_p.set(bl.x, 0.75, bl.y), _q, _s); boltPool.setColorAt(n, _c.setRGB(0.55 + wc[0] * 0.6, 0.55 + wc[1] * 0.6, 0.55 + wc[2] * 0.6)); boltPool.setMatrixAt(n++, _m);
    halo(bl.x, 0.75, bl.y, [wc[0] * 0.5, wc[1] * 0.5, wc[2] * 0.5], k === 'ember' ? 1.0 : k === 'disc' || k === 'blade' ? 0.75 : k === 'scatter' ? 0.32 : 0.5);
    if (k === 'ember' && Math.random() < 0.5) S.parts.push({ x: bl.x, y: 0.8, z: bl.y, vx: (Math.random() - 0.5), vy: 1.2, vz: (Math.random() - 0.5), life: 0.35, max: 0.35, col: [1, 0.55, 0.2], g: GL_STAR, nograv: true });
    const l = Math.hypot(bl.vx, bl.vy) || 1;
    for (let j = 1; j <= 4; j++) { _m.compose(_p.set(bl.x - bl.vx / l * j * 0.14, 0.75, bl.y - bl.vy / l * j * 0.14), _q.identity(), _s.setScalar(1.3 - j * 0.24)); trailPool.setColorAt(nt, _c.setRGB(wc[0] * 0.5, wc[1] * 0.5, wc[2] * 0.5)); trailPool.setMatrixAt(nt++, _m); }
  }
  boltPool.count = n; trailPool.count = nt; boltPool.instanceMatrix.needsUpdate = trailPool.instanceMatrix.needsUpdate = true;
  if (boltPool.instanceColor) boltPool.instanceColor.needsUpdate = true;
  if (trailPool.instanceColor) trailPool.instanceColor.needsUpdate = true;
  // lightning beams: a jagged chain of glow points that re-jitters every frame
  for (const z of S.zaps) {
    const dx = z.b.x - z.a.x, dy = z.b.y - z.a.y, len = Math.hypot(dx, dy) || 1e-3, n = Math.max(3, Math.ceil(len / 0.2)), k = z.t / 0.14;
    const px = -dy / len, py = dx / len;
    for (let i = 0; i <= n; i++) {
      const f = i / n, j = i && i < n ? (Math.random() - 0.5) * 0.35 : 0;
      const x = z.a.x + dx * f + px * j, y = z.a.y + dy * f + py * j;
      halo(x, 0.8, y, [0.45 * k, 0.65 * k, 1.5 * k], 0.6); halo(x, 0.8, y, [1.2 * k, 1.3 * k, 1.6 * k], 0.2);
    }
  }
  // greatsword crescents: a glowing arc that sweeps the same way the body turns, shedding ) glyphs at its edge
  for (const sl of S.slashes) {
    sl.t += dt;
    const q = Math.min(1, sl.t / sl.max), e = 1 - (1 - q) ** 3, fade = 1 - Math.max(0, (sl.t - sl.max) / 0.12), n = 26;
    for (let i = 0; i <= n; i++) {
      const f = (i / n) * e, ph = sl.yaw + 1.25 - f * 2.5, lead = 1 - (e - f) / Math.max(e, 1e-3);
      const k = fade * (0.25 + 0.75 * lead), x = sl.x + Math.sin(ph) * sl.R, y = sl.y + Math.cos(ph) * sl.R;
      halo(x, 0.85, y, [0.35 * k, 0.45 * k, 0.9 * k], 0.34); halo(x, 0.85, y, [1.1 * k, 1.15 * k, 1.3 * k], 0.13);
      const r2 = sl.R * 0.8; halo(sl.x + Math.sin(ph) * r2, 0.85, sl.y + Math.cos(ph) * r2, [0.5 * k, 0.55 * k, 0.8 * k], 0.09);
    }
    if (q < 1) { const ph = sl.yaw + 1.25 - e * 2.5; S.parts.push({ x: sl.x + Math.sin(ph) * sl.R, y: 0.85, z: sl.y + Math.cos(ph) * sl.R, vx: Math.cos(ph) * 1.5, vy: 0.4, vz: -Math.sin(ph) * 1.5, life: 0.25, max: 0.25, col: [0.85, 0.9, 1], g: GL_SLASH, nograv: true }); }
  }
  S.slashes = S.slashes.filter(sl => sl.t < sl.max + 0.12);
  // status auras: shocked enemies flicker blue, burning ones glow orange
  for (const e of S.en) {
    if (e.shockT > 0 && Math.random() < 0.7) halo(e.x, e.r, e.y, [0.3, 0.5, 1.3], e.r * 2.6);
    if (e.burnT > 0) halo(e.x, e.r * 0.8, e.y, [0.5, 0.18, 0.02].map(v => v * (0.7 + 0.3 * Math.sin(t * 25 + e.x))), e.r * 2.2);
  }
  let no = 0, na = 0, ngo = 0;
  for (const e of S.eb) {
    halo(e.x, 0.75, e.y, e.kind === 'goo' ? [0.4, 0.55, 0.1] : e.kind === 'orb' ? [0.65, 0.1, 0.5] : [0.6, 0.3, 0.08], e.kind === 'orb' ? 0.62 : 0.5);
    if (e.kind === 'goo') { _m.compose(_p.set(e.x, 0.6 + Math.sin(t * 12 + e.x) * 0.1, e.y), _q.identity(), _s.setScalar(1)); gooPool.setMatrixAt(ngo++, _m); }
    else if (e.kind === 'orb') { _m.compose(_p.set(e.x, 0.8, e.y), _q.identity(), _s.setScalar(1 + Math.sin(t * 20 + e.x) * 0.15)); orbPool.setMatrixAt(no++, _m); }
    else { _q.setFromAxisAngle(_s.set(0, 1, 0), Math.atan2(e.vx, e.vy)); _m.compose(_p.set(e.x, 0.75, e.y), _q, _s.set(1, 1, 1)); arrowPool.setMatrixAt(na++, _m); }
  }
  gooPool.count = ngo; gooPool.instanceMatrix.needsUpdate = true;
  // persistent ground markers: player ring, auto-target ring, elite rings
  let nm = 0;
  const mark = (x, z, r, c) => { if (nm >= 64) return; _m.compose(_p.set(x, 0.05, z), _q.identity(), _s.set(r, 1, r)); markPool.setMatrixAt(nm, _m); markPool.setColorAt(nm++, _c.setRGB(c[0], c[1], c[2])); };
  if (S.target) mark(S.target.x, S.target.y, S.target.r + 0.35 + Math.sin(t * 10) * 0.05, [1, 0.35, 0.3]);
  for (const e of S.en) if (e.elite) mark(e.x, e.y, e.r + 0.25, [1, 0.8, 0.3]);
  markPool.count = nm; markPool.instanceMatrix.needsUpdate = true; if (markPool.instanceColor) markPool.instanceColor.needsUpdate = true;
  orbPool.count = no; arrowPool.count = na; orbPool.instanceMatrix.needsUpdate = arrowPool.instanceMatrix.needsUpdate = true;
  let ng = 0;
  for (const g of S.gems) { _q.setFromAxisAngle(_s.set(0, 1, 0), g.ph * 3); _m.compose(_p.set(g.x, 0.35 + Math.sin(g.ph * 3) * 0.08, g.y), _q, _s.set(1, 1.4, 1)); gemPool.setMatrixAt(ng++, _m); }
  for (const d of S.drops) { _m.compose(_p.set(d.x, 0.6 + Math.sin(t * 3) * 0.12, d.y), _q.setFromAxisAngle(_s.set(0, 1, 0), t * 2), _s.set(1.6, 2.2, 1.6)); gemPool.setMatrixAt(ng++, _m); }
  gemPool.count = ng; gemPool.instanceMatrix.needsUpdate = true;
  for (const g of S.gems) halo(g.x, 0.35, g.y, [0.05, 0.25, 0.12], 0.32);
  for (const d of S.drops) halo(d.x, 0.7, d.y, [0.5, 0.4, 0.15], 1.2);
  for (const q of S.pots) halo(q.x, 0.25, q.y, [0.45, 0.06, 0.12], 0.45);
  haloGeo.setDrawRange(0, nh); haloGeo.attributes.position.needsUpdate = haloGeo.attributes.aColor.needsUpdate = haloGeo.attributes.aSize.needsUpdate = true;
  let np = 0;
  for (const q of S.pots) { _m.makeTranslation(q.x, 0.2, q.y); potPool.setMatrixAt(np++, _m); }
  potPool.count = np; potPool.instanceMatrix.needsUpdate = true;
  for (let i = 0; i < p.wisps; i++) { const w = wispPos(i); _m.makeTranslation(w.x, 0.9 + Math.sin(t * 3 + i) * 0.15, w.y); wispPool.setMatrixAt(i, _m); }
  wispPool.count = p.wisps; wispPool.instanceMatrix.needsUpdate = true;
  let nr = 0;
  for (const r of S.rings) {
    const s = 0.6 + r.t * 1.1, k = 1.25 * (1 - r.t / 2.2);
    _m.compose(_p.set(r.x, -0.1, r.z), _q.identity(), _s.set(s, 1, s * 0.85)); ringPool.setMatrixAt(nr, _m);
    ringPool.setColorAt(nr++, _c.setRGB(0.75 * k, 0.85 * k, 1 * k));
  }
  ringPool.count = nr; ringPool.instanceMatrix.needsUpdate = true; if (ringPool.instanceColor) ringPool.instanceColor.needsUpdate = true;
  let nf = 0;
  for (const r of S.fx) {
    if (nf >= 80) break;
    const k = r.t / r.dur, e2 = 1 - (1 - k) * (1 - k), rr = r.r0 + (r.r1 - r.r0) * e2, f = 1 - k * k;
    _m.compose(_p.set(r.x, r.y, r.z), _q.identity(), _s.set(rr, 1, rr)); fxPool.setMatrixAt(nf, _m);
    fxPool.setColorAt(nf++, _c.setRGB(r.col[0] * f, r.col[1] * f, r.col[2] * f));
  }
  fxPool.count = nf; fxPool.instanceMatrix.needsUpdate = true; if (fxPool.instanceColor) fxPool.instanceColor.needsUpdate = true;

  // particles
  const pa = partGeo.attributes.position.array, ca = partGeo.attributes.aColor.array, ga = partGeo.attributes.aGlyph.array;
  let k = 0;
  for (const q of S.parts) {
    if (k >= PMAX) break;
    const f = Math.max(0, q.life / q.max);
    pa[k * 3] = q.x; pa[k * 3 + 1] = q.y; pa[k * 3 + 2] = q.z;
    ca[k * 3] = q.col[0] * f + 0.05; ca[k * 3 + 1] = q.col[1] * f + 0.05; ca[k * 3 + 2] = q.col[2] * f + 0.05; ga[k] = q.g; k++;
  }
  partGeo.setDrawRange(0, k);
  partGeo.attributes.position.needsUpdate = partGeo.attributes.aColor.needsUpdate = partGeo.attributes.aGlyph.needsUpdate = true;
}

// name tag + floating numbers, drawn on a 2D overlay canvas
function drawOverlay() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  octx.clearRect(0, 0, innerWidth, innerHeight);
  const proj = (x, h, z) => { _p.set(x, h, z).project(camera); return [(_p.x + 1) / 2 * innerWidth, (1 - _p.y) / 2 * innerHeight, _p.z < 1]; };
  octx.textAlign = 'center'; octx.textBaseline = 'middle';
  if (mode !== 'dead') {
    const [x, y] = proj(S.p.x, 2.15, S.p.y);
    octx.font = '11px Menlo, monospace'; octx.fillStyle = 'rgba(225,232,245,.9)'; octx.fillText(S.p.hero === 'knight' ? 'knight' : 'wanderer', x, y);
  }
  // enemy health bars (damaged or elite), drawn as tiny glyph bars
  octx.font = '9px Menlo, monospace';
  for (const e of S.en) {
    if (e.type === 'boss' || e.dead || (!e.elite && e.hp >= e.maxhp)) continue;
    const top = e.r * 2.2 + (e.fly ? 1.1 : 0.45) + (e.type === 'golem' || e.type === 'brute' ? 0.7 : 0);
    const [x, y, ok] = proj(e.x, top, e.y); if (!ok) continue;
    const w = 26 + e.r * 20, f = clamp(e.hp / e.maxhp, 0, 1);
    octx.fillStyle = 'rgba(0,0,0,.7)'; octx.fillRect(x - w / 2 - 1, y - 3, w + 2, 5);
    octx.fillStyle = e.elite ? '#ffc840' : f > 0.5 ? '#ff6a5a' : '#ff3048'; octx.fillRect(x - w / 2, y - 2, w * f, 3);
    if (e.elite) { octx.fillStyle = '#ffd870'; octx.fillText('★ elite', x, y - 10); }
  }
  // off-screen threat arrows
  if (mode === 'play') {
    const cx = innerWidth / 2, cy = innerHeight / 2;
    octx.font = 'bold 16px Menlo, monospace';
    for (const e of S.en) {
      if (!e.awake || e.dead) continue;
      const d = Math.hypot(e.x - S.p.x, e.y - S.p.y); if (d > 24) continue;
      const [x, y] = proj(e.x, 0.5, e.y);
      if (x > 20 && x < innerWidth - 20 && y > 20 && y < innerHeight - 20) continue;
      const ang = Math.atan2(y - cy, x - cx), m = 26;
      const k = Math.min((cx - m) / Math.abs(Math.cos(ang) || 1e-3), (cy - m) / Math.abs(Math.sin(ang) || 1e-3));
      octx.save(); octx.translate(cx + Math.cos(ang) * k, cy + Math.sin(ang) * k); octx.rotate(ang + Math.PI / 2);
      octx.globalAlpha = clamp(1.2 - d / 24, 0.35, 1); octx.fillStyle = e.type === 'boss' ? '#d070ff' : e.elite ? '#ffc840' : '#ff5060';
      octx.fillText('▲', 0, 0); octx.restore();
    }
    octx.globalAlpha = 1;
  }
  // auto-aim brackets on the current target
  if (S.target && !S.target.dead) {
    const [x, y] = proj(S.target.x, S.target.r + 0.4, S.target.y), r = 16 + S.target.r * 18 + Math.sin(S.t * 10) * 2;
    octx.font = 'bold 18px Menlo, monospace'; octx.fillStyle = '#ff6a5a';
    octx.fillText('[', x - r, y); octx.fillText(']', x + r, y);
  }
  // ASCII reticle at the mouse (system cursor hidden over the game)
  if (mode === 'play' && !S.auto) {
    octx.font = 'bold 14px Menlo, monospace'; octx.fillStyle = 'rgba(190,240,255,.95)';
    const sp = 9 + (S.p.fireCd > 0 ? 3 * S.p.fireCd / S.p.rate : 0);
    octx.fillText('+', mouse.x, mouse.y); octx.fillText('(', mouse.x - sp, mouse.y); octx.fillText(')', mouse.x + sp, mouse.y);
  }
  // soft vignette: frames the scene like the reference
  const vg = octx.createRadialGradient(innerWidth / 2, innerHeight / 2, innerHeight * 0.45, innerWidth / 2, innerHeight / 2, innerWidth * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.55)');
  octx.fillStyle = vg; octx.fillRect(0, 0, innerWidth, innerHeight);
  octx.font = 'bold 13px Menlo, monospace';
  for (const q of S.texts) {
    const [x, y] = proj(q.x + q.ox, q.h, q.z), pop = 1 + Math.max(0, q.life - 0.65) * 5;   // pop in, then float
    octx.font = `bold ${Math.round(14 * q.big * pop)}px Menlo, monospace`;
    octx.globalAlpha = Math.min(1, q.life * 2); octx.strokeStyle = '#000'; octx.lineWidth = 3; octx.strokeText(q.s, x, y);
    octx.fillStyle = q.c; octx.fillText(q.s, x, y);
  }
  octx.globalAlpha = 1;
  if (S.hurtT > 0) { octx.fillStyle = `rgba(255,30,50,${S.hurtT * 0.4})`; octx.fillRect(0, 0, innerWidth, innerHeight); }
  if (mode === 'play' && S.p.hp <= 2) {
    const a = 0.22 + 0.13 * Math.sin(S.t * 6), gr = octx.createRadialGradient(innerWidth / 2, innerHeight / 2, innerHeight * 0.3, innerWidth / 2, innerHeight / 2, innerWidth * 0.7);
    gr.addColorStop(0, 'rgba(255,0,30,0)'); gr.addColorStop(1, `rgba(255,0,30,${a})`);
    octx.fillStyle = gr; octx.fillRect(0, 0, innerWidth, innerHeight);
  }
}

// ---------- HUD, minimap, menus ----------
const ARROWS = '→↘↓↙←↖↑↗';
const bar = (v, max, n, on = '█', off = '░') => { const f = Math.round(clamp(v / max, 0, 1) * n); return on.repeat(f) + off.repeat(n - f); };
let lastWep = '';
function hud() {
  const p = S.p, W = S.wave;
  const a = Math.round(Math.atan2(S.w.gate.y + 0.5 - p.y, S.w.gate.x + 0.5 - p.x) / (Math.PI / 4));
  const s = `${icon('hp')}<span class="hp">${bar(p.hp, p.max, Math.min(p.max * 2, 24))}</span> <span class="hpn">${p.hp}/${p.max}</span>\n` +
    `${icon('gem')}<span class="xp">${bar(p.xp, p.need, 14, '▰', '▱')}</span> <span class="dim">LV</span> ${p.lvl}\n` +
    `${icon('dash')}${p.dashCd <= 0 ? '<span class="xp">READY</span>  ' : '<span class="dim">' + bar(p.dashMax - p.dashCd, p.dashMax, 7, '▪', '·') + '</span>'}` +
    `  ${icon('crosshair')}${S.auto ? '<span class="auto">AUTO</span>' : '<span class="dim">auto</span>'} <span class="dim">[F]</span>\n` +
    `${icon('skull')}${S.kills}  ${icon('lantern')}<span class="dim">${S.campsCleared}/${S.w.camps.length}</span>  ${icon('compass')}<span class="dim">ruins ${ARROWS[(a + 8) % 8]}</span>`;
  if (s !== lastHud) { hudEl.innerHTML = s; lastHud = s; }
  const wk = p.weps.join() + p.wi;
  if (wk !== lastWep) {
    lastWep = wk;
    wepEl.innerHTML = p.weps.map((id, i) => `<div class="slot${i === p.wi ? ' on' : ''}"><span class="k">${i + 1}</span>${icon(id)}<span class="n">${WEAPONS[id].n}</span></div>`).join('');
  }
  const b = S.boss, bossOn = b && b.awake && !b.dead;
  if (bossOn) {
    bossEl.style.display = 'block';
    const f = 100 * Math.max(0, b.hp) / b.maxhp;
    S.bossLag = Math.max(f, (S.bossLag ?? 100) - 0.35);   // white "recent damage" trail
    bossFill.style.width = f + '%'; bossLag.style.width = S.bossLag + '%';
    bossNum.textContent = `${Math.max(0, Math.ceil(b.hp))} / ${b.maxhp}`;
    const rage = b.hp < b.maxhp / 2;
    bossPh.textContent = rage ? '— ENRAGED —' : '— phase I —';
    bossEl.classList.toggle('rage', rage);
  } else bossEl.style.display = 'none';
  // wave bar: enemies left in the current wave, else countdown to the next one
  waveEl.style.display = mode === 'play' || mode === 'paused' || mode === 'choice' ? 'block' : 'none';
  waveEl.style.top = bossOn ? '104px' : '12px';
  if (bossOn) { waveLbl.textContent = 'THE KING HOLDS THE WAVES'; waveFill.style.width = '0%'; }
  else if (W.left > 0) { waveLbl.textContent = `WAVE ${W.n} · ${W.left}/${W.total} REMAIN`; waveFill.style.width = (100 * W.left / W.total) + '%'; waveEl.classList.add('live'); }
  else { waveLbl.textContent = `WAVE ${W.n + 1} IN ${Math.ceil(W.t)}s`; waveFill.style.width = (100 * (1 - W.t / (W.n ? 50 : 35))) + '%'; waveEl.classList.remove('live'); }
}
function reveal() {
  const w = S.w, p = S.p, px = Math.floor(p.x), py = Math.floor(p.y), d = miniImg.data;
  for (let y = py - 9; y <= py + 9; y++)
    for (let x = px - 11; x <= px + 11; x++) {
      if (x < 0 || y < 0 || x >= w.MW || y >= w.MH || ((x - px) ** 2) / 121 + ((y - py) ** 2) / 81 > 1) continue;
      const k = y * w.MW + x;
      if (S.explored[k]) continue;
      S.explored[k] = 1;
      const c = MINI_COL[w.t[y][x]] || [0, 0, 0];
      d[k * 4] = c[0]; d[k * 4 + 1] = c[1]; d[k * 4 + 2] = c[2]; d[k * 4 + 3] = 255;
    }
}
function drawMini() {
  const w = S.w, p = S.p;
  mctx.putImageData(miniImg, 0, 0);
  mctx.fillStyle = '#d070ff'; mctx.fillRect(w.bossPos.x - 1, w.bossPos.y - 1, 3, 3);
  mctx.fillStyle = '#ffd060';
  for (const c of S.chests) if (!c.open && S.explored[Math.floor(c.y) * w.MW + Math.floor(c.x)]) mctx.fillRect(c.x | 0, c.y | 0, 1, 1);
  mctx.fillStyle = '#ff4050';
  for (const e of S.en) if (Math.hypot(e.x - p.x, e.y - p.y) < 13) mctx.fillRect(e.x | 0, e.y | 0, 1, 1);
  if (Math.floor(S.t * 4) % 2 === 0) { mctx.fillStyle = '#fff'; mctx.fillRect((p.x | 0) - 1, (p.y | 0) - 1, 2, 2); }
}
function openChoice(title) {
  const p = S.p, pool2 = UPG.filter(u => !u.max || (p.upg[u.id] || 0) < u.max), ch = [];
  const missing = WEP_IDS.filter(id => !p.weps.includes(id) && !!WEAPONS[id].knight === (p.hero === 'knight'));
  if (missing.length && (title === 'TREASURE' || Math.random() < 0.25)) {
    const id = missing[(Math.random() * missing.length) | 0];
    ch.push({ wep: id, n: WEAPONS[id].n, d: WEAPONS[id].d });
  }
  while (ch.length < 3 && pool2.length) ch.push(pool2.splice((Math.random() * pool2.length) | 0, 1)[0]);
  S.choices = ch; mode = 'choice'; mouse.down = false;
  menu.innerHTML = `<div class="box"><div class="big">${title}</div><p>Choose one · press 1, 2 or 3</p><div class="cards">${ch
    .map((u, i) => `<button class="card${u.wep ? ' wep' : ''}" data-i="${i}"><img class="art" src="/art/${u.wep || u.id}.png" alt=""><b>[${i + 1}] ${u.n}</b>${u.wep ? '<span class="tag">NEW WEAPON</span>' : ''}${(p.hero === 'knight' && KNIGHT_D[u.id]) || u.d}${p.upg[u.id] ? ` <span class="dim">(have ${p.upg[u.id]})</span>` : ''}</button>`)
    .join('')}</div></div>`;
  menu.classList.remove('hidden');
}
function pickChoice(i) {
  const u = S.choices && S.choices[i];
  if (!u) return;
  if (u.wep) giveWeapon(u.wep);
  else { u.f(S.p); S.p.upg[u.id] = (S.p.upg[u.id] || 0) + 1; toast(u.n.toUpperCase()); }
  S.choices = null;
  if (S.pending > 0) { S.pending--; openChoice('ANOTHER BOON'); }
  else { mode = 'play'; menu.classList.add('hidden'); }
}
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function endScreen(won) {
  mode = won ? 'win' : 'dead'; mouse.down = false;
  const p = S.p;
  const ups = Object.entries(p.upg).map(([id, n]) => UPG.find(u => u.id === id).n + (n > 1 ? ' x' + n : '')).join(', ') || 'none';
  menu.innerHTML = `<div class="box"><div class="big" style="color:${won ? '#ffe08a' : '#ff5a6e'}">${won ? 'THE HOLLOW KING IS SLAIN' : 'YOU FELL'}</div>
    <p>${won ? 'Moonlight returns to the well.' : 'The meadow claims another wanderer.'}</p>
    <p>Time ${fmt(S.time)} · Level ${p.lvl} · Kills ${S.kills} · Camps ${S.campsCleared}/${S.w.camps.length}</p>
    <p class="dim">Boons: ${ups}</p>
    <p>Press <span class="key">R</span> or click for a new run on a new map · <span class="key">1</span> Wanderer / <span class="key">2</span> Knight to switch hero</p></div>`;
  setTimeout(() => menu.classList.remove('hidden'), won ? 0 : 700);
}
function clearInput() { for (const k in keys) delete keys[k]; mouse.down = false; }
function startRun() {
  if (S.used) newRun();
  S.used = true; mode = 'play'; clearInput(); menu.classList.add('hidden'); menu.classList.remove('title');
  toast('Follow the dirt path to the ruins.\nSlay the Hollow King.');
}
function restart() { newRun(); startRun(); }
function pickHero(h) {
  if (h !== HERO) { HERO = h; newRun(); }
  try { localStorage.setItem('moonwell.hero', h); } catch { /* private mode */ }
  startRun();
}
for (const b of document.querySelectorAll('.card.hero')) b.classList.toggle('sel', b.dataset.hero === HERO);
function pause() { mode = 'paused'; clearInput(); menu.innerHTML = '<div class="box"><div class="big">PAUSED</div><p>Press <span class="key">ESC</span> or click to resume</p></div>'; menu.classList.remove('hidden'); }
function resume() { mode = 'play'; menu.classList.add('hidden'); }

addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === 'BracketLeft' || e.code === 'BracketRight') {   // live glyph size tuning
    const d = e.code === 'BracketLeft' ? -1 : 1;
    ascii.cellCss.w = clamp(ascii.cellCss.w + d, 4, 14); ascii.cellCss.h = Math.round(ascii.cellCss.w * 1.72);
    resize(); toast(`glyph size ${ascii.cellCss.w}x${ascii.cellCss.h}`);
  }
  if (mode === 'play' && S) {
    const p = S.p, k = /^Digit([1-7])$/.exec(e.code);
    if (k && p.weps[+k[1] - 1]) { p.wi = +k[1] - 1; sfx('swap'); }
    if (e.code === 'KeyQ') { p.wi = (p.wi + 1) % p.weps.length; sfx('swap'); }
  }
  if (e.code === 'KeyF' && S) { S.auto = !S.auto; toast(S.auto ? 'AUTO AIM + FIRE: ON' : 'AUTO AIM + FIRE: OFF'); }
  if (mode === 'title' && (e.code === 'Digit1' || e.code === 'Digit2')) pickHero(e.code === 'Digit1' ? 'mage' : 'knight');
  else if (mode === 'title' && (e.code === 'Enter' || e.code === 'Space')) startRun();
  else if (mode === 'choice' && /^Digit[123]$/.test(e.code)) pickChoice(+e.code[5] - 1);
  else if ((mode === 'dead' || mode === 'win') && e.code === 'KeyR') restart();
  else if ((mode === 'dead' || mode === 'win') && (e.code === 'Digit1' || e.code === 'Digit2')) { HERO = e.code === 'Digit1' ? 'mage' : 'knight'; try { localStorage.setItem('moonwell.hero', HERO); } catch { /* blocked */ } restart(); }
  else if (e.code === 'Escape') { if (mode === 'play') pause(); else if (mode === 'paused') resume(); }
});
addEventListener('keyup', e => { delete keys[e.code]; });
addEventListener('blur', () => { if (mode === 'play' && !params.has('debug')) pause(); else clearInput(); });
addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
renderer.domElement.addEventListener('mousedown', e => { if (e.button === 0) mouse.down = true; });
addEventListener('wheel', e => { if (mode === 'play' && S.p.weps.length > 1) { S.p.wi = (S.p.wi + (e.deltaY > 0 ? 1 : S.p.weps.length - 1)) % S.p.weps.length; sfx('swap'); } }, { passive: true });
addEventListener('pointerdown', unlockAudio); addEventListener('keydown', unlockAudio);
addEventListener('mouseup', () => { mouse.down = false; });
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
menu.addEventListener('click', e => {
  const h = e.target.closest('.hero');
  if (h) return pickHero(h.dataset.hero);
  const c = e.target.closest('.card');
  if (c) return pickChoice(+c.dataset.i);
  if (mode === 'title') startRun();
  else if (mode === 'dead' || mode === 'win') restart();
  else if (mode === 'paused') resume();
});
addEventListener('resize', resize);

// ---------- main loop ----------
resize();
newRun();
if (params.has('autostart')) startRun();
if (params.has('debug')) {
  console.log('cape self-test drop', selfTestCape().toFixed(3));
  window.__dbg = { openChoice, giveWeapon, pickChoice, spawnEnemy,  S: () => S, mode: () => mode, update, frame: dt => frame(dt), camera };
  const tp = params.get('tp');  // ?tp=pond|camp|castle|x,y : jump somewhere for screenshots
  if (tp) {
    const w = S.w, p = S.p;
    let x, y;
    if (tp === 'castle') [x, y] = [w.bossPos.x + 0.5, w.bossPos.y + 4.5];
    else if (tp === 'camp') [x, y] = [w.camps[0].x + 0.5, w.camps[0].y + 3.5];
    else if (tp === 'pond') { outer: for (let yy = 3; yy < w.MH - 3; yy++) for (let xx = 3; xx < w.MW - 3; xx++) if (w.t[yy][xx] === 'm' && w.t[yy + 2]?.[xx] === 'w') { x = xx + 0.5; y = yy + 1.2; break outer; } }
    else [x, y] = tp.split(',').map(Number);
    if (x !== undefined) { p.x = x; p.y = y; S.cam.set(x, 0, y); }
  }
}
function frame(dt) {
  if (S.hitstop > 0) { S.hitstop -= dt; S.t += dt * 0.1; }   // brief freeze on kills: sells the impact
  else if (mode === 'play') update(dt); else S.t += dt;
  ambient(dt);
  sync(dt);
  ascii.render(scene, camera, S.t);
  drawOverlay();
  hud();
  drawMini();
}
let last = performance.now(), fpsN = 0, fpsT = 0;
const helpEl = $('help'), helpBase = helpEl.textContent;
function loop(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05); last = now;
  frame(dt);
  fpsN++; fpsT += now - (loop.prev || now); loop.prev = now;
  if (fpsT > 1000) { helpEl.textContent = `${helpBase} · ${Math.round(fpsN * 1000 / fpsT)} fps`; fpsN = 0; fpsT = 0; }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
