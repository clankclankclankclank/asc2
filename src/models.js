// Characters built from primitives, drawn on the FINE ascii layer (half-size glyphs) so they read clearly.
// Silhouette + strong light/dark contrast matter more than polygon detail: dark voids, bright trims, glowing eyes.
import * as THREE from 'three';
import { flagged, FLAG_ASCII, FLAG_FINE, FLAG_RAW } from './ascii.js';

// world props (coarse layer)
export const lam = (color, emissive = 0x000000, ei = 1) =>
  flagged(new THREE.MeshLambertMaterial({ color, emissive, emissiveIntensity: ei }), FLAG_ASCII);
export const glow = color => flagged(new THREE.MeshBasicMaterial({ color }), FLAG_ASCII);
// characters / fx (fine layer)
export const lamF = (color, emissive = 0x000000) => flagged(new THREE.MeshLambertMaterial({ color, emissive }), FLAG_FINE);
export const glowF = color => flagged(new THREE.MeshBasicMaterial({ color }), FLAG_FINE);

const V2 = (x, y) => new THREE.Vector2(x, y);
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
const sph = (r, mat, x = 0, y = 0, z = 0, ws = 10, hs = 8) => mesh(new THREE.SphereGeometry(r, ws, hs), mat, x, y, z);
const capsule = (r, len, mat) => new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 8), mat);
// a limb hanging from its pivot (pivot at the top, so rotation.x swings it)
function limb(r, len, mat, x, y, z) {
  const piv = new THREE.Group(); piv.position.set(x, y, z);
  const c = capsule(r, len, mat); c.position.y = -len / 2 - r * 0.5; piv.add(c);
  return piv;
}

// ---------------------------------------------------------------- the wanderer (player)
// Matches the reference video's hero: a hooded figure in a long dark-navy coat, drawn in FINE ascii
// (dense small glyphs: navy body shading reads as = - rows), with pale steel trims that become the bright
// edge glyphs (pauldrons, bracers, belt, collar). Made a mage: staff with a glowing crystal. ~1.8 units tall.
export function makeWanderer() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const coat = lamF(0x34426a, 0x0a0e1c), coatDk = lamF(0x1e2744, 0x060914), steel = lamF(0xc9d3ea, 0x1a1e2a);
  const leather = lamF(0x3c3448, 0x0a080e), cloth = lamF(0x222a40), voidM = lamF(0x010103);
  // legs + boots (boots peek out under the coat)
  const legL = limb(0.065, 0.6, cloth, -0.09, 0.82, 0), legR = limb(0.065, 0.6, cloth, 0.09, 0.82, 0);
  for (const l of [legL, legR]) l.add(mesh(new THREE.BoxGeometry(0.12, 0.13, 0.22), leather, 0, -0.76, 0.035));
  // long coat: fitted chest, flaring skirt down to mid-shin
  const coatG = mesh(new THREE.LatheGeometry([V2(0.3, 0), V2(0.28, 0.08), V2(0.22, 0.5), V2(0.18, 0.86), V2(0.2, 1.1), V2(0.17, 1.2), V2(0, 1.22)], 22), coat, 0, 0.26, 0);
  const hem = mesh(new THREE.TorusGeometry(0.295, 0.02, 4, 26), coatDk, 0, 0.28, 0); hem.rotation.x = Math.PI / 2;
  const front = mesh(new THREE.BoxGeometry(0.045, 0.62, 0.02), steel, 0, 0.62, 0.255); front.rotation.x = -0.1;   // bright placket line
  const belt = mesh(new THREE.TorusGeometry(0.185, 0.028, 4, 22), steel, 0, 0.98, 0); belt.rotation.x = Math.PI / 2;
  const buckle = mesh(new THREE.BoxGeometry(0.08, 0.07, 0.03), steel, 0, 0.98, 0.19);
  const book = mesh(new THREE.BoxGeometry(0.1, 0.13, 0.05), leather, -0.17, 0.92, 0.07); book.rotation.y = -0.5;   // spellbook at the hip
  const capePiv = new THREE.Group();   // cloth cape (cloth.js) hangs from this body's shoulders
  // shoulders: rounded steel pauldrons + a high collar
  const mantle = mesh(new THREE.LatheGeometry([V2(0.25, 0), V2(0.23, 0.07), V2(0.14, 0.14), V2(0.07, 0.17)], 18), coatDk, 0, 1.33, 0);
  const pauL = sph(0.1, steel, -0.21, 1.42, 0); pauL.scale.set(1.15, 0.7, 1);
  const pauR = sph(0.1, steel, 0.21, 1.42, 0); pauR.scale.set(1.15, 0.7, 1);
  const collar = mesh(new THREE.TorusGeometry(0.095, 0.035, 6, 16), steel, 0, 1.5, 0); collar.rotation.x = Math.PI / 2;
  // head: round hood (no peak, like the reference), deep void face, two faint eye glints
  const head = new THREE.Group(); head.position.set(0, 1.65, 0);
  const hood = sph(0.15, coat, 0, 0.01, -0.02, 18, 14); hood.scale.set(1, 1.1, 1.12);
  const face = sph(0.1, voidM, 0, -0.025, 0.075); face.scale.set(1, 1.12, 0.6);
  const lip = mesh(new THREE.TorusGeometry(0.1, 0.022, 5, 16), coatDk, 0, -0.01, 0.09);
  const eyeM = glowF(0xbff4ff);
  head.add(hood, face, lip, sph(0.016, eyeM, -0.035, 0, 0.13, 6, 5), sph(0.016, eyeM, 0.035, 0, 0.13, 6, 5));
  // arms: coat sleeves, bright steel bracers, dark gloves
  const armL = limb(0.06, 0.48, coat, -0.24, 1.4, 0); armL.rotation.z = -0.12;
  armL.add(mesh(new THREE.CylinderGeometry(0.065, 0.06, 0.13, 8), steel, 0, -0.46, 0), sph(0.055, leather, 0, -0.62, 0));
  const armR = limb(0.06, 0.44, coat, 0.24, 1.4, 0); armR.rotation.z = 0.1;
  armR.add(mesh(new THREE.CylinderGeometry(0.065, 0.06, 0.13, 8), steel, 0, -0.42, 0), sph(0.055, leather, 0, -0.58, 0));
  // mage staff: tall shaft, steel cage, glowing crystal
  const staff = new THREE.Group(); staff.position.set(0, -0.58, 0.04); armR.add(staff);
  staff.add(mesh(new THREE.CylinderGeometry(0.026, 0.03, 1.75, 6), leather, 0, 0.3, 0));
  const cage = mesh(new THREE.TorusGeometry(0.08, 0.018, 4, 12), steel, 0, 1.22, 0);
  const orb = mesh(new THREE.OctahedronGeometry(0.07), glowF(0xbfefff), 0, 1.24, 0); orb.scale.y = 1.5;
  staff.add(cage, orb);
  const lant = mesh(new THREE.BoxGeometry(0.07, 0.09, 0.07), glowF(0xffc070), 0.19, 0.9, 0.07);
  body.add(legL, legR, coatG, hem, front, belt, buckle, book, capePiv, mantle, pauL, pauR, collar, head, armL, armR, lant);
  g.userData = { body, legL, legR, armL, armR, capePiv, head, staff, orb, mats: [coat, coatDk] };
  return g;
}
// ---------------------------------------------------------------- the knight (second hero)
// The reference video's swordsman, 1:1 in silhouette: hooded long-coat figure, pale steel edges, and the
// broad curved navy greatsword it carries low and sweeps in a wide crescent. Armoured up as a knight:
// layered pauldrons, cuirass, faulds, gauntlets, greaves, a steel brow under the hood. ~1.85 units tall.
export function makeKnight() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const coat = lamF(0x3a4a7a, 0x0a1020), coatDk = lamF(0x222c50, 0x06080f), steel = lamF(0xd2dcf2, 0x1c2030);
  const steelDk = lamF(0x7b88a8, 0x0c0f18), leather = lamF(0x3a3040, 0x0a080e), cloth = lamF(0x1e2538), voidM = lamF(0x010103);
  const bladeM = lamF(0x6276b8, 0x101a3c), edgeM = lamF(0xe8f0ff, 0x30384c);
  // legs: dark hose, steel knee cops, greaves and sabatons
  const legL = limb(0.07, 0.6, cloth, -0.1, 0.82, 0), legR = limb(0.07, 0.6, cloth, 0.1, 0.82, 0);
  for (const l of [legL, legR]) {
    l.add(sph(0.065, steel, 0, -0.36, 0.05, 8, 6));
    l.add(mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.3, 8), steelDk, 0, -0.56, 0.01));
    l.add(mesh(new THREE.BoxGeometry(0.13, 0.11, 0.24), steel, 0, -0.77, 0.04));
  }
  // long surcoat flaring to the shin, split at the front, over a cuirass
  const coatG = mesh(new THREE.LatheGeometry([V2(0.31, 0), V2(0.29, 0.08), V2(0.23, 0.48), V2(0.2, 0.8), V2(0.23, 1.06), V2(0.18, 1.2), V2(0, 1.22)], 22), coat, 0, 0.26, 0);
  const hem = mesh(new THREE.TorusGeometry(0.305, 0.022, 4, 26), steelDk, 0, 0.28, 0); hem.rotation.x = Math.PI / 2;
  const cuirass = sph(0.215, steel, 0, 1.2, 0.03, 16, 12); cuirass.scale.set(1.05, 1.05, 0.8);
  const ridge = mesh(new THREE.BoxGeometry(0.03, 0.3, 0.04), steelDk, 0, 1.2, 0.2);
  // faulds: three stacked steel lames over the hips, like Astra's warden
  const faulds = [0, 1, 2].map(i => { const f = mesh(new THREE.TorusGeometry(0.215 + i * 0.012, 0.03, 4, 22), i === 1 ? steelDk : steel, 0, 0.98 - i * 0.07, 0); f.rotation.x = Math.PI / 2; return f; });
  const buckle = mesh(new THREE.BoxGeometry(0.08, 0.07, 0.03), edgeM, 0, 0.98, 0.23);
  const capePiv = new THREE.Group();
  // shoulders: three-lame pauldrons each side and a gorget
  const pauls = [];
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
    const p = sph(0.12 - i * 0.012, i === 1 ? steelDk : steel, sx * (0.23 + i * 0.02), 1.46 - i * 0.065, 0); p.scale.set(1.2, 0.62, 1.1); pauls.push(p);
  }
  const gorget = mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.1, 14), steel, 0, 1.52, 0);
  const mantle = mesh(new THREE.LatheGeometry([V2(0.26, 0), V2(0.22, 0.07), V2(0.13, 0.13), V2(0.07, 0.16)], 18), coatDk, 0, 1.34, -0.02);
  // head: deep hood over a steel brow band and visor slit, two cold eye glints
  const head = new THREE.Group(); head.position.set(0, 1.68, 0);
  const hood = sph(0.155, coat, 0, 0.015, -0.025, 18, 14); hood.scale.set(1, 1.12, 1.14);
  const face = sph(0.1, voidM, 0, -0.025, 0.075); face.scale.set(1, 1.12, 0.6);
  const brow = mesh(new THREE.TorusGeometry(0.105, 0.022, 5, 18, Math.PI), steel, 0, 0.02, 0.07);
  const nasal = mesh(new THREE.BoxGeometry(0.022, 0.1, 0.02), steel, 0, -0.03, 0.15);
  const eyeM = glowF(0xcff6ff);
  head.add(hood, face, brow, nasal, sph(0.015, eyeM, -0.038, -0.005, 0.13, 6, 5), sph(0.015, eyeM, 0.038, -0.005, 0.13, 6, 5));
  // arms: sleeves, steel vambraces and gauntlets
  const arm = (x, len) => {
    const a = limb(0.062, len, coat, x, 1.42, 0);
    a.add(mesh(new THREE.CylinderGeometry(0.072, 0.064, 0.2, 8), steel, 0, -len + 0.02, 0), mesh(new THREE.BoxGeometry(0.1, 0.1, 0.11), steelDk, 0, -len - 0.12, 0));
    return a;
  };
  const armL = arm(-0.26, 0.48), armR = arm(0.26, 0.46);
  armL.rotation.z = -0.12; armR.rotation.z = 0.1;
  // the greatsword: broad curved blade (navy, pale cutting edge), steel guard, leather grip, pommel
  const sword = new THREE.Group(); sword.position.set(0, -0.6, 0.02); armR.add(sword);
  const L = 1.12, bs = new THREE.Shape();
  bs.moveTo(-0.05, 0); bs.lineTo(0.06, 0);
  bs.quadraticCurveTo(0.16, L * 0.5, 0.12, L * 0.86); bs.quadraticCurveTo(0.09, L * 0.98, 0.02, L);
  bs.quadraticCurveTo(-0.02, L * 0.7, -0.05, 0);
  const ex = { depth: 0.035, bevelEnabled: false, curveSegments: 10 };
  const blade = mesh(new THREE.ExtrudeGeometry(bs, ex), bladeM, 0, 0, -0.0175);
  const es = new THREE.Shape(); es.moveTo(0.06, 0.04); es.quadraticCurveTo(0.16, L * 0.5, 0.12, L * 0.86); es.quadraticCurveTo(0.09, L * 0.98, 0.02, L);
  es.quadraticCurveTo(0.08, L * 0.95, 0.1, L * 0.86); es.quadraticCurveTo(0.135, L * 0.5, 0.035, 0.04);
  const edge = mesh(new THREE.ExtrudeGeometry(es, { ...ex, depth: 0.045 }), edgeM, 0, 0, -0.0225);
  const fuller = mesh(new THREE.BoxGeometry(0.018, L * 0.6, 0.05), coatDk, 0.025, L * 0.36, 0);
  const bladeG = new THREE.Group(); bladeG.add(blade, edge, fuller); bladeG.position.y = 0.07; bladeG.rotation.x = Math.PI; bladeG.scale.set(1.6, 1, 1);   // blade runs along -y from the hand; broad slab like the video
  const guard = mesh(new THREE.BoxGeometry(0.3, 0.035, 0.06), steel, 0, 0.04, 0);
  const grip = mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.24, 6), leather, 0, 0.16, 0);
  const pommel = sph(0.035, edgeM, 0, 0.3, 0, 8, 6);
  sword.add(bladeG, guard, grip, pommel);
  body.add(legL, legR, coatG, hem, cuirass, ridge, ...faulds, buckle, capePiv, mantle, ...pauls, gorget, head, armL, armR);
  g.userData = { kind: 'knight', body, legL, legR, armL, armR, capePiv, head, staff: sword, orb: pommel, mats: [coat, coatDk] };
  return g;
}
// cast: 0..1 (1 = the instant a bolt leaves), dash: true while dashing
export function animWanderer(g, t, moving, cast = 0, dash = false) {
  const u = g.userData, w = moving ? t * 10 : 0, s = Math.sin(w);
  u.legL.rotation.x = s * 0.62; u.legR.rotation.x = -s * 0.62;
  u.body.position.y = moving ? Math.abs(Math.cos(w)) * 0.045 : Math.sin(t * 2) * 0.01;
  u.body.rotation.x = dash ? 0.4 : moving ? 0.1 : 0;
  u.body.rotation.z = moving ? s * 0.03 : 0;
  u.armL.rotation.x = -s * 0.55;
  if (u.kind === 'knight') {
    // greatsword: carried low and forward; a swing (cast 1 -> 0) whips the body round in a wide crescent
    const sw = cast > 0 ? 1 - cast : -1, e = sw < 0 ? 0 : 1 - (1 - sw) ** 3;
    u.body.rotation.y = sw < 0 ? 0 : 1.25 - e * 2.5;
    u.armR.rotation.x = sw < 0 ? -0.45 + (moving ? s * 0.12 : 0) : -1.45;
    u.armR.rotation.z = sw < 0 ? 0.25 : 0.1;
    u.staff.rotation.x = sw < 0 ? -0.75 : 0;
    u.armL.rotation.x = sw < 0 ? -s * 0.4 : -0.9;
    u.head.rotation.y = sw < 0 ? Math.sin(t * 0.7) * 0.08 : -u.body.rotation.y * 0.4;
    return;
  }
  const k = cast * cast;   // casting: the staff arm thrusts forward and snaps back
  u.armR.rotation.x = -0.12 + (moving ? s * 0.18 : 0) - k * 1.3;
  u.staff.rotation.x = k * 0.5;
  u.body.position.z = -k * 0.05;
  u.head.rotation.y = Math.sin(t * 0.7) * 0.08;
  u.orb.scale.set(1 + k * 1.4, (1 + k * 1.4) * 1.6, 1 + k * 1.4);
  u.orb.rotation.y = t * 2;
}

// ---------------------------------------------------------------- enemies
export function makeEnemy(type) {
  const g = new THREE.Group(), u = { mats: [] };
  if (type === 'slime' || type === 'slimelet') {
    const s = type === 'slime' ? 1 : 0.65;
    const m = lamF(0x5ae088, 0x0c4020), core = lamF(0x1c7a44, 0x0a3018), white = glowF(0xf4fff6), black = lamF(0x020604);
    const blob = new THREE.Group(); g.add(blob);
    const body = sph(0.44 * s, m, 0, 0.36 * s, 0, 18, 14); body.scale.set(1, 0.85, 1);
    const inner = sph(0.2 * s, core, 0.05 * s, 0.3 * s, -0.08 * s);
    const shine = sph(0.08 * s, white, -0.17 * s, 0.6 * s, 0.2 * s); shine.scale.set(1, 0.6, 1);
    blob.add(body, inner, shine);
    for (const x of [-0.14, 0.14]) {
      const e = sph(0.085 * s, white, x * s, 0.44 * s, 0.33 * s); e.scale.z = 0.6;
      blob.add(e, sph(0.045 * s, black, x * s, 0.43 * s, 0.39 * s, 6, 5));
    }
    const mouth = mesh(new THREE.TorusGeometry(0.07 * s, 0.018 * s, 4, 10, Math.PI), black, 0, 0.3 * s, 0.38 * s); mouth.rotation.z = Math.PI;
    blob.add(mouth);
    for (let i = 0; i < 5; i++) { const a = i * 1.26; blob.add(sph(0.07 * s, m, Math.cos(a) * 0.36 * s, 0.05 * s, Math.sin(a) * 0.36 * s, 6, 5)); }
    Object.assign(u, { blob, s, mats: [m] });
  } else if (type === 'bat') {
    const m = lamF(0x7a52b0), wm = lamF(0x5a3290, 0x100420), eye = glowF(0xff3040), fang = glowF(0xffffff);
    const rig = new THREE.Group(); g.add(rig);
    const body = sph(0.15, m); body.scale.set(1, 1.15, 1);
    const headB = sph(0.11, m, 0, 0.15, 0.06);
    const earL = mesh(new THREE.ConeGeometry(0.04, 0.14, 5), wm, -0.06, 0.28, 0.04); earL.rotation.z = 0.3;
    const earR = mesh(new THREE.ConeGeometry(0.04, 0.14, 5), wm, 0.06, 0.28, 0.04); earR.rotation.z = -0.3;
    // scalloped membrane wing
    const sh = new THREE.Shape(); sh.moveTo(0, 0.05); sh.lineTo(0.3, 0.2); sh.lineTo(0.72, 0.1); sh.quadraticCurveTo(0.6, -0.02, 0.58, -0.16);
    sh.quadraticCurveTo(0.45, -0.04, 0.38, -0.14); sh.quadraticCurveTo(0.26, -0.02, 0.18, -0.12); sh.lineTo(0, -0.06);
    const wgeo = new THREE.ShapeGeometry(sh); wgeo.rotateX(-Math.PI / 2);
    wm.side = THREE.DoubleSide;
    const wingL = new THREE.Group(), wingR = new THREE.Group();
    wingR.add(new THREE.Mesh(wgeo, wm));
    const wl = new THREE.Mesh(wgeo, wm); wl.scale.x = -1; wingL.add(wl);
    const f1 = mesh(new THREE.ConeGeometry(0.012, 0.05, 4), fang, -0.025, 0.09, 0.15), f2 = mesh(new THREE.ConeGeometry(0.012, 0.05, 4), fang, 0.025, 0.09, 0.15);
    f1.rotation.x = f2.rotation.x = Math.PI;
    rig.add(body, headB, earL, earR, wingL, wingR, sph(0.03, eye, -0.045, 0.18, 0.15, 6, 5), sph(0.03, eye, 0.045, 0.18, 0.15, 6, 5), f1, f2);
    Object.assign(u, { rig, wingL, wingR, mats: [m] });
  } else if (type === 'skel') {
    const bone = lamF(0xece6d2), dark = lamF(0x050506), wood = lamF(0x8a6038), eye = glowF(0x7ae6ff), cloth = lamF(0x4a3050);
    const body = new THREE.Group(); g.add(body);
    const head = new THREE.Group(); head.position.set(0, 1.12, 0);
    const skull = sph(0.17, bone, 0, 0, 0, 12, 10); skull.scale.set(1, 1.05, 1.05);
    const jaw = mesh(new THREE.BoxGeometry(0.17, 0.07, 0.13), bone, 0, -0.14, 0.05);
    head.add(skull, jaw, sph(0.05, dark, -0.065, 0.01, 0.13, 6, 5), sph(0.05, dark, 0.065, 0.01, 0.13, 6, 5),
      sph(0.022, eye, -0.065, 0.01, 0.165, 6, 5), sph(0.022, eye, 0.065, 0.01, 0.165, 6, 5), mesh(new THREE.ConeGeometry(0.025, 0.05, 3), dark, 0, -0.06, 0.16));
    body.add(head, mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.6, 6), bone, 0, 0.72, -0.02));
    for (let i = 0; i < 4; i++) {
      const r = mesh(new THREE.TorusGeometry(0.15 - i * 0.017, 0.018, 4, 14, Math.PI * 1.6), bone, 0, 0.92 - i * 0.09, 0);
      r.rotation.x = Math.PI / 2; r.rotation.z = Math.PI * 1.2; body.add(r);
    }
    const pelvis = mesh(new THREE.TorusGeometry(0.1, 0.03, 4, 10), bone, 0, 0.45, 0); pelvis.rotation.x = Math.PI / 2;
    body.add(pelvis, mesh(new THREE.BoxGeometry(0.26, 0.22, 0.05), cloth, 0, 0.36, 0.08));
    const legL = limb(0.032, 0.36, bone, -0.08, 0.44, 0), legR = limb(0.032, 0.36, bone, 0.08, 0.44, 0);
    // bow arm forward, draw arm back
    const armL = limb(0.028, 0.34, bone, -0.17, 0.95, 0); armL.rotation.x = -1.35;
    const armR = limb(0.028, 0.3, bone, 0.17, 0.95, 0); armR.rotation.x = -1.1;
    const bow = mesh(new THREE.TorusGeometry(0.3, 0.02, 5, 16, Math.PI), wood, 0, -0.42, 0.02); bow.rotation.set(0, Math.PI / 2, Math.PI / 2);
    armL.add(bow);
    const quiver = mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.38, 6), wood, 0.1, 0.85, -0.16); quiver.rotation.z = -0.3;
    body.add(legL, legR, armL, armR, quiver);
    Object.assign(u, { body, legL, legR, armL, armR, head, mats: [bone] });
  } else if (type === 'brute') {
    const m = lamF(0xb06a48), dark = lamF(0x3a2218), horn = lamF(0xeee4c8), eye = glowF(0xffa040), metal = lamF(0x8a8f9e), wood = lamF(0x6a4428);
    const body = new THREE.Group(); g.add(body);
    const torso = sph(0.56, m, 0, 0.85, -0.05, 16, 12); torso.scale.set(1.05, 0.95, 0.85);
    const belly = sph(0.36, lamF(0xc88a64), 0, 0.72, 0.22); belly.scale.set(1, 1, 0.6);
    const head = new THREE.Group(); head.position.set(0, 1.42, 0.22);
    head.add(sph(0.24, m), sph(0.045, eye, -0.09, 0.04, 0.2, 6, 5), sph(0.045, eye, 0.09, 0.04, 0.2, 6, 5),
      mesh(new THREE.BoxGeometry(0.28, 0.05, 0.06), dark, 0, 0.12, 0.17));
    for (const x of [-1, 1]) {
      const h = mesh(new THREE.ConeGeometry(0.06, 0.34, 6), horn, x * 0.2, 0.2, -0.02); h.rotation.z = -x * 0.7; head.add(h);
      const tusk = mesh(new THREE.ConeGeometry(0.03, 0.13, 5), horn, x * 0.08, -0.12, 0.2); tusk.rotation.x = -0.3; head.add(tusk);
      body.add(mesh(new THREE.SphereGeometry(0.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), metal, x * 0.55, 1.18, -0.05));
      body.add(mesh(new THREE.ConeGeometry(0.05, 0.16, 5), horn, x * 0.6, 1.36, -0.05));
    }
    const armL = limb(0.15, 0.5, m, -0.66, 1.1, 0.05), armR = limb(0.15, 0.5, m, 0.66, 1.1, 0.05);
    // spiked club in the right hand
    const club = new THREE.Group(); club.position.set(0, -0.75, 0.05); armR.add(club);
    club.add(mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.5, 6), wood, 0, 0.2, 0.18).rotateX(1.3), sph(0.17, wood, 0, 0.27, 0.45));
    for (let i = 0; i < 6; i++) { const a = i * 1.05; const sp = mesh(new THREE.ConeGeometry(0.03, 0.1, 4), metal, Math.cos(a) * 0.17, 0.27 + Math.sin(a) * 0.17, 0.45); sp.rotation.z = a - Math.PI / 2; club.add(sp); }
    const legL = limb(0.14, 0.22, dark, -0.24, 0.42, 0), legR = limb(0.14, 0.22, dark, 0.24, 0.42, 0);
    body.add(torso, belly, head, mesh(new THREE.BoxGeometry(0.5, 0.3, 0.06), dark, 0, 0.36, 0.32), armL, armR, legL, legR);
    Object.assign(u, { body, legL, legR, armL, armR, head, mats: [m] });
  } else if (type === 'boss') {
    const robe = lamF(0x6c42a0, 0x12041e), robeDk = lamF(0x3a2058, 0x0a0214), gold = lamF(0xf2c660, 0x3a2408), voidM = lamF(0x020103);
    const eye = glowF(0xff2a40), shardM = lamF(0xc080ff, 0x5a20a0);
    const body = new THREE.Group(); g.add(body);
    const gown = mesh(new THREE.LatheGeometry([V2(1.0, 0), V2(0.9, 0.25), V2(0.62, 1.1), V2(0.46, 1.7), V2(0.34, 1.95), V2(0, 2.0)], 20), robe);
    const hem = mesh(new THREE.TorusGeometry(0.98, 0.04, 4, 28), gold, 0, 0.04, 0); hem.rotation.x = Math.PI / 2;
    const stripe = mesh(new THREE.BoxGeometry(0.16, 1.7, 0.04), gold, 0, 0.95, 0.64); stripe.rotation.x = 0.17;
    robeDk.side = THREE.DoubleSide;
    const cape = mesh(new THREE.LatheGeometry([V2(1.15, 0), V2(0.95, 0.9), V2(0.55, 2.0), V2(0.4, 2.1)], 20, Math.PI * 0.6, Math.PI * 0.8), robeDk);
    const collar = mesh(new THREE.ConeGeometry(0.55, 0.5, 12, 1, true), robeDk, 0, 2.1, -0.05); collar.rotation.x = Math.PI;
    const head = new THREE.Group(); head.position.set(0, 2.25, 0);
    const face = sph(0.29, voidM, 0, -0.03, 0.15); face.scale.z = 0.55;
    gold.side = THREE.DoubleSide;
    head.add(sph(0.38, robe, 0, 0, 0, 14, 10), face, mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.16, 12, 1, true), gold, 0, 0.36, 0),
      sph(0.055, eye, -0.11, 0, 0.33, 8, 6), sph(0.055, eye, 0.11, 0, 0.33, 8, 6), sph(0.06, glowF(0xff60ff), 0, 0.42, 0.36, 8, 6));
    for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; head.add(mesh(new THREE.ConeGeometry(0.055, i % 2 ? 0.2 : 0.32, 5), gold, Math.cos(a) * 0.35, i % 2 ? 0.52 : 0.58, Math.sin(a) * 0.35)); }
    // floating claw hands + scepter
    const handL = new THREE.Group(), handR = new THREE.Group();
    for (const [hnd, x] of [[handL, -1], [handR, 1]]) {
      hnd.position.set(x * 1.05, 1.35, 0.35); hnd.add(sph(0.14, robeDk));
      for (let i = 0; i < 3; i++) { const c = mesh(new THREE.ConeGeometry(0.03, 0.2, 4), gold, (i - 1) * 0.07, -0.14, 0.06); c.rotation.x = Math.PI + 0.4; hnd.add(c); }
    }
    handR.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6), gold, 0, 0.2, 0), mesh(new THREE.OctahedronGeometry(0.16), glowF(0xd070ff), 0, 1.05, 0));
    body.add(gown, hem, stripe, cape, collar, head, handL, handR);
    const shards = new THREE.Group(); g.add(shards);
    for (let i = 0; i < 6; i++) shards.add(mesh(new THREE.OctahedronGeometry(0.17), shardM));
    Object.assign(u, { shards, body, gown, head, handL, handR, mats: [robe, robeDk] });
  } else if (type === 'wraith') {
    // hooded ghost: wide shoulders tapering to a ragged tail, cyan eyes, reaching claws
    const m = lamF(0x86e6dc, 0x124a44), dk = lamF(0x1e4a50, 0x061a1c), eye = glowF(0xd8fffa), voidM = lamF(0x010303);
    const rig = new THREE.Group(); g.add(rig);
    m.side = THREE.DoubleSide;
    const robe = mesh(new THREE.LatheGeometry([V2(0.02, -0.7), V2(0.18, -0.45), V2(0.3, -0.1), V2(0.34, 0.25), V2(0.28, 0.45), V2(0, 0.5)], 14), m);
    const hood = sph(0.2, dk, 0, 0.6, 0, 12, 10); hood.scale.set(1, 1.15, 1.1);
    const face = sph(0.13, voidM, 0, 0.58, 0.1); face.scale.z = 0.5;
    rig.add(robe, hood, face, sph(0.03, eye, -0.05, 0.6, 0.17, 6, 5), sph(0.03, eye, 0.05, 0.6, 0.17, 6, 5));
    for (let i = 0; i < 6; i++) { const a = i * 1.05, c = mesh(new THREE.ConeGeometry(0.05, 0.28, 4), m, Math.cos(a) * 0.12, -0.72, Math.sin(a) * 0.12); c.rotation.x = Math.PI; rig.add(c); }
    const armL = limb(0.04, 0.38, dk, -0.3, 0.35, 0.05), armR = limb(0.04, 0.38, dk, 0.3, 0.35, 0.05);
    for (const a of [armL, armR]) for (let i = 0; i < 3; i++) { const c = mesh(new THREE.ConeGeometry(0.015, 0.1, 3), eye, (i - 1) * 0.03, -0.5, 0.02); c.rotation.x = Math.PI; a.add(c); }
    rig.add(armL, armR);
    Object.assign(u, { rig, armL, armR, mats: [m] });
  } else if (type === 'spitter') {
    // bloated purple slime with a gaping spout on top and poison spots
    const m = lamF(0xb478e8, 0x2a0a40), spot = lamF(0xe8ff70, 0x405010), black = lamF(0x050208), white = glowF(0xffffff);
    const blob = new THREE.Group(); g.add(blob);
    const body = sph(0.44, m, 0, 0.38, 0, 18, 14); body.scale.set(1, 0.9, 1);
    const spout = mesh(new THREE.CylinderGeometry(0.12, 0.17, 0.26, 10, 1, true), m, 0, 0.82, 0.02); spout.material.side = THREE.DoubleSide;
    blob.add(body, spout, sph(0.11, black, 0, 0.9, 0.02, 8, 6));
    for (let i = 0; i < 6; i++) { const a = i * 1.1 + 0.3; blob.add(sph(0.06, spot, Math.cos(a) * 0.36, 0.3 + (i % 3) * 0.12, Math.sin(a) * 0.36, 6, 5)); }
    for (const x of [-0.13, 0.13]) blob.add(sph(0.07, white, x, 0.48, 0.36, 8, 6), sph(0.04, black, x, 0.47, 0.42, 6, 5));
    Object.assign(u, { blob, s: 1, spout, mats: [m] });
  } else if (type === 'golem') {
    // stacked stone blocks with glowing rune cracks and a mossy back
    const st = lamF(0x9a9aa6), dk = lamF(0x55555f), rune = glowF(0xffa040), moss = lamF(0x4a9a4a);
    const body = new THREE.Group(); g.add(body);
    const torso = mesh(new THREE.BoxGeometry(0.95, 0.85, 0.65), st, 0, 1.0, 0); torso.rotation.y = 0.05;
    const hips = mesh(new THREE.BoxGeometry(0.7, 0.3, 0.5), dk, 0, 0.5, 0);
    const head = new THREE.Group(); head.position.set(0, 1.6, 0.12);
    head.add(mesh(new THREE.BoxGeometry(0.4, 0.32, 0.36), st), mesh(new THREE.BoxGeometry(0.28, 0.05, 0.02), rune, 0, 0.0, 0.19));
    body.add(torso, hips, head, mesh(new THREE.BoxGeometry(0.85, 0.2, 0.3), moss, 0, 1.38, -0.22),
      mesh(new THREE.BoxGeometry(0.05, 0.5, 0.02), rune, -0.15, 1.0, 0.335), mesh(new THREE.BoxGeometry(0.3, 0.04, 0.02), rune, -0.02, 0.85, 0.335),
      mesh(new THREE.BoxGeometry(0.04, 0.3, 0.02), rune, 0.2, 1.15, 0.335));
    const armL = limb(0.17, 0.55, st, -0.65, 1.3, 0), armR = limb(0.17, 0.55, st, 0.65, 1.3, 0);
    armL.add(mesh(new THREE.BoxGeometry(0.36, 0.3, 0.36), dk, 0, -0.85, 0)); armR.add(mesh(new THREE.BoxGeometry(0.36, 0.3, 0.36), dk, 0, -0.85, 0));
    const legL = limb(0.16, 0.2, dk, -0.22, 0.42, 0), legR = limb(0.16, 0.2, dk, 0.22, 0.42, 0);
    body.add(armL, armR, legL, legR);
    Object.assign(u, { body, head, armL, armR, legL, legR, mats: [st] });
  }
  g.userData = u;
  return g;
}

export function animEnemy(e, t) {
  const u = e.mesh.userData;
  // hit flash beats status tints: shock flickers blue-white, burn pulses orange, frost tints cold blue
  const shockOn = e.shockT > 0 && Math.sin(t * 70) > 0;
  for (const m of u.mats) {
    if (e.flash > 0) m.emissive.setRGB(1, 1, 1);
    else if (shockOn) m.emissive.setRGB(0.45, 0.7, 1);
    else if (e.burnT > 0) m.emissive.setRGB(0.5 + 0.2 * Math.sin(t * 22), 0.16, 0.02);
    else if (e.slowT > 0) m.emissive.setRGB(0.1, 0.28, 0.45);
    else if (m.userData.base !== undefined) m.emissive.setHex(m.userData.base);
  }
  const pop = e.flash > 0 ? 1 + e.flash * 2.2 : 1;   // hit squash while flashing
  switch (e.type) {
    case 'slime': case 'slimelet': {
      const hop = Math.max(0, Math.sin(e.ph * 5)), sq = (1 + 0.22 * Math.cos(e.ph * 10)) * pop;
      u.blob.scale.set(sq, 1 / sq, sq); u.blob.position.y = hop * 0.3 * u.s;
      break;
    }
    case 'bat': {
      const f = Math.sin(e.ph * 16);
      u.wingL.rotation.z = -f * 0.9; u.wingR.rotation.z = f * 0.9;
      u.rig.position.y = 0.9 + Math.sin(e.ph * 3) * 0.15; u.rig.rotation.x = 0.3;
      u.rig.scale.setScalar(pop);
      break;
    }
    case 'skel': {
      const s = Math.sin(e.ph * 8);
      u.legL.rotation.x = s * 0.5; u.legR.rotation.x = -s * 0.5;
      const draw = e.awake ? THREE.MathUtils.clamp(1 - e.cd / 0.5, 0, 1) : 0;   // draw the bow as the shot comes up
      u.armR.rotation.x = -1.1 + draw * 0.5; u.armR.position.z = -draw * 0.1;
      u.head.rotation.z = Math.sin(e.ph * 4) * 0.08;
      u.body.scale.set(pop, 1 / pop, pop);
      break;
    }
    case 'brute': {
      const s = Math.sin(e.ph * 6); u.legL.rotation.x = s * 0.4; u.legR.rotation.x = -s * 0.4;
      const wind = e.st === 'wind', charge = e.st === 'charge';
      u.armR.rotation.x = wind ? -2.6 : charge ? -0.6 : -0.4 + s * 0.3;
      u.armL.rotation.x = wind ? -1.2 : charge ? -1.0 : -s * 0.3;
      u.body.rotation.x = charge ? 0.35 : wind ? -0.15 : 0.08;
      if (e.flash <= 0) u.mats[0].emissive.setRGB(wind ? 0.5 + 0.3 * Math.sin(t * 30) : 0, 0, 0);
      u.body.scale.set(pop, 1 / pop, pop);
      break;
    }
    case 'wraith': {
      const lunge = e.st === 'charge', wind = e.st === 'wind';
      u.rig.position.y = 0.9 + Math.sin(e.ph * 2.2) * 0.15;
      u.rig.rotation.x = lunge ? 0.6 : wind ? -0.3 : 0.1;
      u.armL.rotation.x = u.armR.rotation.x = wind || lunge ? -1.5 : -0.4 + Math.sin(e.ph * 3) * 0.3;
      u.rig.scale.setScalar(pop);
      break;
    }
    case 'spitter': {
      const sq = (1 + 0.12 * Math.cos(e.ph * 6)) * pop, puff = e.cd < 0.4 ? 1 + (0.4 - e.cd) * 1.2 : 1;
      u.blob.scale.set(sq * puff, 1 / sq, sq * puff);
      break;
    }
    case 'golem': {
      const s = Math.sin(e.ph * 3.5), wind = e.st === 'wind';
      u.legL.rotation.x = s * 0.35; u.legR.rotation.x = -s * 0.35;
      u.armL.rotation.x = u.armR.rotation.x = wind ? -2.8 : e.st === 'rest' ? -0.2 : s * 0.25;
      u.body.rotation.x = e.st === 'rest' ? 0.3 : 0;
      u.body.scale.set(pop, 1 / pop, pop);
      break;
    }
    case 'boss': {
      u.shards.children.forEach((c, i) => {
        const a = t * 1.3 + (i / 6) * Math.PI * 2;
        c.position.set(Math.cos(a) * 1.7, 1.7 + Math.sin(t * 2 + i) * 0.35, Math.sin(a) * 1.7); c.rotation.y = t * 3;
      });
      u.gown.scale.set(1 + Math.sin(t * 3) * 0.03, 1, 1 + Math.sin(t * 3) * 0.03);
      const atk = e.cd < 0.35 ? 1 - e.cd / 0.35 : 0;   // raise the hands before every pattern
      u.handL.position.y = 1.35 + Math.sin(t * 2.1) * 0.12 + atk * 0.6;
      u.handR.position.y = 1.35 + Math.sin(t * 2.1 + 1) * 0.12 + atk * 0.6;
      u.body.position.y = Math.sin(t * 1.6) * 0.06;
      u.head.rotation.y = Math.sin(t * 0.8) * 0.15;
      break;
    }
  }
}
// remember each flashing material's resting emissive so the flash can be undone
export function prepFlash(g, elite = false) {
  for (const m of g.userData.mats) {
    if (elite) m.emissive.setHex(0x4a3400);
    else if (m.emissive.getHex() === 0) m.emissive.copy(m.color).multiplyScalar(0.18);
    m.userData.base = m.emissive.getHex();
  }
}
