'use strict';
(() => {
const { genWorld, testWorld, SOLID } = window.World;

// ---------- ASCII renderer setup ----------
// Each screen cell is CW x CH px. One world unit (tile) = TX x TY cells.
const CW = 6, CH = 10, TX = 6, TY = 4, PXU = CW * TX, PYU = CH * TY;
const GLYPHS = " .,:;'\"`-~=+*^|/\\_<>ioO0@#%&8xX!?()";
const GI = {}; [...GLYPHS].forEach((c, i) => (GI[c] = i));
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];

const $ = id => document.getElementById(id);
const cv = $('game'), ctx = cv.getContext('2d');
const hudEl = $('hud'), menu = $('menu'), toastEl = $('toast'), bossEl = $('boss'), bossFill = bossEl.querySelector('.fill');
const mini = $('mini'), mctx = mini.getContext('2d');
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function hash(x, y) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

let dpr, cols, rows, N, R, G, B, GL, WA, LR, LG, LB, img, colorCv, colorCtx, glyphCv, glyphCtx, atlas, aw, ah, bloomCv, bloomCtx;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cols = Math.ceil(innerWidth / CW); rows = Math.ceil(innerHeight / CH); N = cols * rows;
  cv.width = Math.round(cols * CW * dpr); cv.height = Math.round(rows * CH * dpr);
  cv.style.width = cols * CW + 'px'; cv.style.height = rows * CH + 'px';
  R = new Float32Array(N); G = new Float32Array(N); B = new Float32Array(N);
  GL = new Uint8Array(N); WA = new Uint8Array(N);
  LR = new Float32Array(N); LG = new Float32Array(N); LB = new Float32Array(N);
  colorCv = document.createElement('canvas'); colorCv.width = cols; colorCv.height = rows;
  colorCtx = colorCv.getContext('2d'); img = colorCtx.createImageData(cols, rows);
  glyphCv = document.createElement('canvas'); glyphCv.width = cv.width; glyphCv.height = cv.height;
  glyphCtx = glyphCv.getContext('2d');
  bloomCv = document.createElement('canvas'); bloomCv.width = Math.ceil(cv.width / 8); bloomCv.height = Math.ceil(cv.height / 8);
  bloomCtx = bloomCv.getContext('2d');
  aw = CW * dpr; ah = CH * dpr;
  atlas = document.createElement('canvas'); atlas.width = Math.ceil(GLYPHS.length * aw); atlas.height = Math.ceil(ah);
  const a = atlas.getContext('2d');
  a.fillStyle = '#fff'; a.font = `bold ${Math.round(10 * dpr)}px Menlo, Monaco, monospace`;
  a.textAlign = 'center'; a.textBaseline = 'middle';
  [...GLYPHS].forEach((c, i) => a.fillText(c, i * aw + aw / 2, ah / 2 + dpr * 0.5));
}
resize();
addEventListener('resize', resize);

// ---------- game data ----------
const ET = {
  slime:    { hp: 3,   spd: 1.7, r: 0.42, dmg: 1, xp: 2, col: [70, 200, 100] },
  slimelet: { hp: 1,   spd: 2.4, r: 0.28, dmg: 1, xp: 1, col: [100, 225, 130] },
  bat:      { hp: 1,   spd: 3.6, r: 0.3,  dmg: 1, xp: 1, col: [150, 90, 200], fly: true },
  skel:     { hp: 3,   spd: 1.5, r: 0.35, dmg: 1, xp: 3, col: [215, 210, 195] },
  brute:    { hp: 14,  spd: 1.25, r: 0.62, dmg: 2, xp: 7, col: [160, 80, 55] },
  boss:     { hp: 170, spd: 1.1, r: 1.15, dmg: 2, xp: 0, col: [110, 60, 150] },
};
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
const MINI_COL = { g: [30, 70, 35], T: [12, 35, 18], w: [30, 60, 130], m: [60, 55, 35], d: [110, 85, 55], b: [140, 100, 60], c: [90, 90, 100], W: [150, 150, 165], f: [255, 140, 40] };

let S = null, mode = 'title', miniImg = null, toastT = 0, lastHud = '';
const keys = {}, mouse = { x: innerWidth / 2, y: innerHeight / 2, down: false };
const params = new URLSearchParams(location.search);
let camX = 0, camY = 0, EYES = [];
let Or = 0, Og = 0, Ob = 0, Oc = 0; // scratch output for sprite functions

function newRun() {
  const seed = params.get('seed') ? +params.get('seed') : (Math.random() * 1e9) | 0;
  const probs = testWorld(seed);
  console.assert(probs.length === 0, 'world self-test failed', seed, probs);
  const w = genWorld(seed);
  S = {
    w, seed, t: 0, time: 0, used: false,
    cam: { x: w.start.x - cols / TX / 2, y: w.start.y - rows / TY / 2 }, shake: 0, hurtT: 0,
    p: { x: w.start.x + 0.5, y: w.start.y + 0.5, hp: 6, max: 6, inv: 0, dash: 0, dashCd: 0, ddx: 0, ddy: 0, fireCd: 0,
      ax: 1, ay: 0, walk: 0, rate: 0.3, dmg: 1, shots: 1, pierce: 0, bounce: 0, speed: 4.3, bspd: 15,
      explode: 0, wisps: 0, leech: 0, dashMax: 1.1, lvl: 1, xp: 0, need: 5, upg: {} },
    en: [], bul: [], eb: [], parts: [], gems: [], pots: [], texts: [], flashes: [],
    chests: w.chests.map(c => ({ x: c.x + 0.5, y: c.y + 0.6, open: false })),
    kills: 0, flow: null, flowT: 0, boss: null, winT: 0, pending: 0, choices: null,
    campLeft: w.camps.map(() => 0), campsCleared: 0, ff: [], explored: new Uint8Array(w.MW * w.MH),
  };
  for (const s of w.spawns) {
    const e = spawnEnemy(s.type, s.x + 0.5, s.y + 0.5);
    e.camp = s.camp;
    if (s.camp >= 0) S.campLeft[s.camp]++;
  }
  for (let i = 0; i < 110; i++) S.ff.push({ x: Math.random() * w.MW, y: Math.random() * w.MH, ph: Math.random() * 6.28 });
  mini.width = w.MW; mini.height = w.MH;
  miniImg = mctx.createImageData(w.MW, w.MH);
}

function spawnEnemy(type, x, y) {
  const d = ET[type];
  const e = { type, ...d, x, y, maxhp: d.hp, awake: false, cd: 1 + Math.random() * 2, st: 'chase', stT: 0,
    flash: 0, ph: Math.random() * 6.28, camp: -1, pat: 0, spiral: 0, spT: 0, wcd: 0 };
  S.en.push(e);
  if (type === 'boss') S.boss = e;
  return e;
}

// ---------- collision ----------
const tileAt = (x, y) => { const w = S.w; return x < 0 || y < 0 || x >= w.MW || y >= w.MH ? 'T' : w.t[y][x]; };
const solidFor = (x, y, fly) => { const c = tileAt(Math.floor(x), Math.floor(y)); return fly ? c === 'W' : SOLID.has(c); };
const bulletSolid = (x, y) => { const c = tileAt(Math.floor(x), Math.floor(y)); return c === 'W' || c === 'T'; };
const hits = (x, y, r, fly) => solidFor(x - r, y - r, fly) || solidFor(x + r, y - r, fly) || solidFor(x - r, y + r, fly) || solidFor(x + r, y + r, fly);
function move(o, dx, dy, r, fly) {
  let blocked = false;
  if (!hits(o.x + dx, o.y, r, fly)) o.x += dx; else blocked = true;
  if (!hits(o.x, o.y + dy, r, fly)) o.y += dy; else blocked = true;
  return blocked;
}
const nearWater = (x, y) => {
  const tx = Math.floor(x), ty = Math.floor(y);
  for (let k = 0; k <= 3; k++) for (let j = -1; j <= 1; j++) if (tileAt(tx + j, ty + k) === 'w') return true;
  return false;
};

// BFS flow field from the player so ground enemies path around trees, walls and ponds.
function updateFlow() {
  const w = S.w, MW = w.MW, MH = w.MH;
  const d = S.flow || (S.flow = new Int16Array(MW * MH));
  d.fill(-1);
  const sx = Math.floor(S.p.x), sy = Math.floor(S.p.y), q = new Int32Array(MW * MH);
  let h = 0, tl = 0;
  q[tl++] = sy * MW + sx; d[sy * MW + sx] = 0;
  while (h < tl) {
    const k = q[h++], x = k % MW, y = (k / MW) | 0;
    for (let i = 0; i < 8; i++) {
      const nx = x + DX[i], ny = y + DY[i];
      if (nx < 0 || ny < 0 || nx >= MW || ny >= MH || SOLID.has(w.t[ny][nx])) continue;
      if (i >= 4 && (SOLID.has(w.t[y][nx]) || SOLID.has(w.t[ny][x]))) continue;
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
    if (k >= 4 && (SOLID.has(w.t[ey][nx]) || SOLID.has(w.t[ny][ex]))) continue;
    const v = S.flow[ny * MW + nx];
    if (v >= 0 && v < best) { best = v; bx = nx; by = ny; }
  }
  if (bx === ex && by === ey) return [dx / dist, dy / dist];
  const tx = bx + 0.5 - e.x, ty = by + 0.5 - e.y, l = Math.hypot(tx, ty) || 1;
  return [tx / l, ty / l];
}

// ---------- effects ----------
const part = (x, y, vx, vy, life, col, g) => ({ x, y, vx, vy, life, max: life, col, g: GI[g] });
function burst(x, y, n, col) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, s = 2 + Math.random() * 5;
    S.parts.push(part(x, y, Math.cos(a) * s, Math.sin(a) * s * 0.8, 0.3 + Math.random() * 0.5, col, '*+.'[i % 3]));
  }
}
const addText = (x, y, s, c) => S.texts.push({ x, y, s, c, life: 0.8 });
function toast(s) { toastEl.textContent = s; toastEl.style.opacity = 1; toastT = 2.6; }

// ---------- combat ----------
function fire() {
  const p = S.p; p.fireCd = p.rate;
  const a = Math.atan2(p.ay, p.ax);
  for (let i = 0; i < p.shots; i++) {
    const aa = a + (i - (p.shots - 1) / 2) * 0.12, c = Math.cos(aa), s = Math.sin(aa);
    S.bul.push({ x: p.x + c * 0.35, y: p.y + s * 0.35, vx: c * p.bspd, vy: s * p.bspd, life: 0.75 * Math.sqrt(p.bspd / 15),
      dmg: p.dmg, pierce: p.pierce, bounce: p.bounce, hit: new Set() });
  }
  S.flashes.push({ x: p.x + p.ax * 0.4, y: p.y - 0.5 + p.ay * 0.3, r: 3, life: 0.07, max: 0.07, c: [0.5, 0.8, 1] });
}
function wake(e) {
  if (e.awake) return;
  e.awake = true;
  if (e.type === 'boss') toast('THE HOLLOW KING AWAKENS');
  if (e.camp >= 0) for (const o of S.en) if (o.camp === e.camp) o.awake = true;
}
function damageEnemy(e, d, kx, ky) {
  if (e.dead) return;
  e.hp -= d; e.flash = 0.1; wake(e);
  addText(e.x, e.y - e.r * 2 - 0.3, String(d), '#ffe08a');
  burst(e.x, e.y - e.r, 4, e.col);
  if (e.type !== 'boss' && e.st !== 'charge' && (kx || ky)) {
    const l = Math.hypot(kx, ky) || 1;
    move(e, kx / l * 0.15, ky / l * 0.15, e.r * 0.6, e.fly);
  }
  if (e.hp <= 0) kill(e);
}
function kill(e) {
  const p = S.p;
  e.dead = true; S.kills++;
  burst(e.x, e.y - e.r, e.type === 'boss' ? 90 : 14, e.col);
  for (let i = 0; i < e.xp; i++) S.gems.push({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.5) * 6, ph: Math.random() * 6 });
  if (e.type !== 'boss' && Math.random() < 0.07) S.pots.push({ x: e.x, y: e.y });
  if (e.type === 'slime')
    for (const o of [-0.3, 0.3]) {
      const s = spawnEnemy('slimelet', solidFor(e.x + o, e.y) ? e.x : e.x + o, e.y);
      s.awake = true;
    }
  if (e.camp >= 0 && --S.campLeft[e.camp] === 0) { S.campsCleared++; toast('CAMP CLEARED'); }
  if (p.leech && Math.random() < 0.1 * p.leech && p.hp < p.max) { p.hp++; addText(p.x, p.y - 1.4, '+1', '#7dffb0'); }
  S.shake = Math.max(S.shake, 0.08);
  if (e.type === 'boss') {
    S.winT = 2.5; S.shake = 0.8; toast('THE HOLLOW KING FALLS');
    for (const o of S.en) if (!o.dead && o !== e) { o.dead = true; burst(o.x, o.y - o.r, 10, o.col); }
    S.eb.length = 0;
  }
}
function explode(x, y, lvl) {
  const r = 1.2 + 0.4 * lvl;
  for (const e of S.en) if (!e.dead && Math.hypot(e.x - x, e.y - y) < r + e.r) damageEnemy(e, lvl, e.x - x, e.y - y);
  burst(x, y - 0.5, 16, [255, 170, 70]);
  S.flashes.push({ x, y: y - 0.5, r: 4, life: 0.2, max: 0.2, c: [1.2, 0.7, 0.3] });
}
function hurtPlayer(d) {
  const p = S.p;
  if (p.inv > 0 || mode !== 'play' || S.winT > 0) return;
  p.hp -= d; p.inv = 1; S.shake = 0.3; S.hurtT = 0.35;
  burst(p.x, p.y - 0.5, 10, [255, 80, 90]);
  addText(p.x, p.y - 1.4, '-' + d, '#ff6070');
  if (p.hp <= 0) { p.hp = 0; burst(p.x, p.y - 0.5, 40, [150, 180, 255]); endScreen(false); }
}
function eshoot(e, ang, spd, kind) {
  const c = Math.cos(ang), s = Math.sin(ang);
  S.eb.push({ x: e.x + c * e.r * 0.8, y: e.y + s * e.r * 0.8, vx: c * spd, vy: s * spd, life: 4, kind, r: kind === 'orb' ? 0.2 : 0.1 });
}
function gainXp(n) {
  const p = S.p; p.xp += n;
  while (p.xp >= p.need) {
    p.xp -= p.need; p.lvl++; p.need = Math.round(p.need * 1.3 + 3); p.hp = Math.min(p.max, p.hp + 1);
    grantChoice('LEVEL ' + p.lvl);
  }
}
function grantChoice(title) { if (mode === 'choice') S.pending++; else openChoice(title); }

// ---------- update ----------
function update(dt) {
  const p = S.p, w = S.w;
  S.t += dt; S.time += dt;
  let mx = ((keys.KeyD || keys.ArrowRight) ? 1 : 0) - ((keys.KeyA || keys.ArrowLeft) ? 1 : 0);
  let my = ((keys.KeyS || keys.ArrowDown) ? 1 : 0) - ((keys.KeyW || keys.ArrowUp) ? 1 : 0);
  const ml = Math.hypot(mx, my); if (ml) { mx /= ml; my /= ml; }
  const ax = camX + mouse.x / PXU - p.x, ay = camY + mouse.y / PYU - (p.y - 0.5), al = Math.hypot(ax, ay) || 1;
  p.ax = ax / al; p.ay = ay / al;
  p.inv -= dt; p.dashCd -= dt; p.fireCd -= dt;
  S.shake = Math.max(0, S.shake - dt); S.hurtT -= dt;

  if (keys.Space && p.dashCd <= 0) {
    keys.Space = false;
    p.dash = 0.17; p.dashCd = p.dashMax; p.inv = Math.max(p.inv, 0.3);
    p.ddx = ml ? mx : p.ax; p.ddy = ml ? my : p.ay;
  }
  if (p.dash > 0) {
    p.dash -= dt; move(p, p.ddx * 15 * dt, p.ddy * 15 * dt, 0.26);
    S.parts.push(part(p.x + (Math.random() - 0.5) * 0.3, p.y - 0.5, 0, 0, 0.3, [90, 160, 255], '*'));
  } else if (ml) { move(p, mx * p.speed * dt, my * p.speed * dt, 0.26); p.walk += dt * 10; }
  if (mouse.down && p.fireCd <= 0) fire();

  S.flowT -= dt;
  if (S.flowT <= 0) { S.flowT = 0.25; updateFlow(); }
  updateEnemies(dt);
  updateBullets(dt);
  updatePickups(dt);
  updateWisps();
  if (S.winT > 0) { S.winT -= dt; if (S.winT <= 0) endScreen(true); }

  const vw = cols / TX, vh = rows / TY;
  const tx = p.x + p.ax * 2 - vw / 2, ty = p.y - 0.5 + p.ay * 1.5 - vh / 2, k = Math.min(1, dt * 5);
  S.cam.x += (tx - S.cam.x) * k; S.cam.y += (ty - S.cam.y) * k;
  S.cam.x = clamp(S.cam.x, 0, Math.max(0, w.MW - vw)); S.cam.y = clamp(S.cam.y, 0, Math.max(0, w.MH - vh));
  reveal();
}

function updateEnemies(dt) {
  const p = S.p;
  for (const e of S.en) {
    if (e.dead) continue;
    e.flash -= dt; e.ph += dt;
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
        if (e.cd <= 0 && dist < 11) { e.cd = 1.9 + Math.random() * 0.6; eshoot(e, Math.atan2(dy, dx), 8, 'arrow'); }
        break;
      }
      case 'brute': {
        if (e.st === 'chase') {
          const [ux, uy] = chaseDir(e); move(e, ux * e.spd * dt, uy * e.spd * dt, gr);
          if (dist < 5.5 && e.cd <= 0) { e.st = 'wind'; e.stT = 0.65; e.cx = dx / dist; e.cy = dy / dist; }
        } else if (e.st === 'wind') {
          e.stT -= dt; if (e.stT <= 0) { e.st = 'charge'; e.stT = 0.5; }
        } else if (e.st === 'charge') {
          e.stT -= dt;
          const hit = move(e, e.cx * 10 * dt, e.cy * 10 * dt, gr);
          if (Math.random() < 0.5) S.parts.push(part(e.x, e.y, (Math.random() - 0.5) * 2, -1, 0.4, [140, 110, 80], '.'));
          if (hit || e.stT <= 0) { e.st = 'rest'; e.stT = 0.6; if (hit) S.shake = 0.2; }
        } else { e.stT -= dt; if (e.stT <= 0) { e.st = 'chase'; e.cd = 1.5; } }
        break;
      }
      case 'boss': bossAI(e, dt, dx, dy, dist); break;
      default: { // slimes hop
        const hop = Math.sin(e.ph * 5) > 0 ? 1.6 : 0.3;
        const [ux, uy] = chaseDir(e); move(e, ux * e.spd * hop * dt, uy * e.spd * hop * dt, gr);
      }
    }
    if (dist < e.r + 0.25) hurtPlayer(e.dmg);
  }
  // keep enemies from stacking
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
    if (n === 0) { const m = rage ? 24 : 16; for (let i = 0; i < m; i++) eshoot(e, (i / m) * 6.283 + e.ph, 4.5, 'orb'); }
    else if (n === 1) { for (let i = -2; i <= 2; i++) eshoot(e, aim + i * 0.18, 6.5, 'orb'); }
    else if (n === 2) {
      const minions = S.en.filter(o => !o.dead && o.type !== 'boss' && Math.hypot(o.x - e.x, o.y - e.y) < 12).length;
      if (minions < 8)
        for (const type of ['skel', 'bat', 'bat']) {
          for (let tries = 0; tries < 10; tries++) {
            const x = e.x + (Math.random() - 0.5) * 5, y = e.y + (Math.random() - 0.5) * 4;
            if (!hits(x, y, 0.3)) { const s = spawnEnemy(type, x, y); s.awake = true; burst(x, y - 0.4, 10, [180, 90, 255]); break; }
          }
        }
    } else e.spiral = 1.6;
    e.cd = rage ? 1.3 : 2.0;
  }
  if (e.spiral > 0) {
    e.spiral -= dt; e.spT -= dt;
    if (e.spT <= 0) { e.spT = rage ? 0.05 : 0.07; for (const o of [0, Math.PI]) eshoot(e, S.t * 3 + o, 5, 'orb'); }
  }
}

function updateBullets(dt) {
  const p = S.p;
  for (const b of S.bul) {
    b.life -= dt;
    for (let s = 0; s < 2 && b.life > 0; s++) {
      const nx = b.x + b.vx * dt / 2, ny = b.y + b.vy * dt / 2;
      if (bulletSolid(nx, ny)) {
        if (b.bounce > 0) {
          b.bounce--;
          if (bulletSolid(nx, b.y)) b.vx *= -1;
          if (bulletSolid(b.x, ny)) b.vy *= -1;
        } else { b.life = 0; burst(b.x, b.y - 0.5, 3, [150, 200, 255]); if (p.explode) explode(b.x, b.y, p.explode); }
        break;
      }
      b.x = nx; b.y = ny;
      for (const e of S.en) {
        if (e.dead || b.hit.has(e)) continue;
        if (Math.hypot(e.x - b.x, e.y - b.y) < e.r + 0.25) {
          b.hit.add(e);
          damageEnemy(e, b.dmg, b.vx, b.vy);
          if (p.explode) explode(b.x, b.y, p.explode);
          if (b.pierce-- <= 0) { b.life = 0; break; }
        }
      }
    }
  }
  S.bul = S.bul.filter(b => b.life > 0);
  for (const b of S.eb) {
    b.life -= dt; b.x += b.vx * dt; b.y += b.vy * dt;
    if (bulletSolid(b.x, b.y)) { b.life = 0; burst(b.x, b.y - 0.5, 2, [255, 150, 120]); }
    else if (Math.hypot(b.x - p.x, b.y - p.y) < 0.3 + b.r) { b.life = 0; hurtPlayer(1); }
  }
  S.eb = S.eb.filter(b => b.life > 0);
}

function updatePickups(dt) {
  const p = S.p;
  for (const g of S.gems) {
    const dx = p.x - g.x, dy = p.y - g.y, d = Math.hypot(dx, dy) || 1e-3;
    if (d < 3.2) { const a = 25 * (1 - d / 3.5) + 8; g.vx += dx / d * a * dt; g.vy += dy / d * a * dt; }
    else { g.vx *= 1 - 3 * dt; g.vy *= 1 - 3 * dt; }
    g.x += g.vx * dt; g.y += g.vy * dt; g.ph += dt;
    if (d < 0.45) { g.got = true; gainXp(1); }
  }
  S.gems = S.gems.filter(g => !g.got);
  for (const q of S.pots)
    if (Math.hypot(p.x - q.x, p.y - q.y) < 0.6 && p.hp < p.max) {
      q.got = true; p.hp = Math.min(p.max, p.hp + 2); addText(p.x, p.y - 1.4, '+2', '#7dffb0');
    }
  S.pots = S.pots.filter(q => !q.got);
  for (const c of S.chests)
    if (!c.open && Math.hypot(p.x - c.x, p.y - c.y) < 0.9) {
      c.open = true; burst(c.x, c.y - 0.4, 24, [255, 220, 120]);
      S.flashes.push({ x: c.x, y: c.y - 0.4, r: 5, life: 0.4, max: 0.4, c: [1.2, 1, 0.5] });
      grantChoice('TREASURE');
    }
}

const wispPos = i => {
  const p = S.p, a = S.t * 2.6 + (i * Math.PI * 2) / p.wisps;
  return { x: p.x + Math.cos(a) * 1.6, y: p.y - 0.4 + Math.sin(a) * 1.1 };
};
function updateWisps() {
  const p = S.p;
  for (let i = 0; i < p.wisps; i++) {
    const w = wispPos(i);
    for (const e of S.en)
      if (!e.dead && e.wcd < S.time && Math.hypot(e.x - w.x, e.y - e.r * 0.5 - w.y) < e.r + 0.35) {
        e.wcd = S.time + 0.4; damageEnemy(e, 1 + (p.dmg > 2 ? 1 : 0), 0, 0);
      }
  }
}

// ambient things that animate on every screen (title, menus too)
function ambient(dt) {
  for (const q of S.parts) { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 1 - 3 * dt; q.vy *= 1 - 3 * dt; }
  S.parts = S.parts.filter(q => q.life > 0);
  if (S.parts.length > 700) S.parts.splice(0, S.parts.length - 700);
  for (const q of S.texts) { q.life -= dt; q.y -= dt * 0.9; }
  S.texts = S.texts.filter(q => q.life > 0);
  for (const f of S.flashes) f.life -= dt;
  S.flashes = S.flashes.filter(f => f.life > 0);
  for (const q of S.ff) { q.x += Math.sin(S.t * 0.6 + q.ph) * dt * 0.4; q.y += Math.cos(S.t * 0.5 + q.ph * 1.3) * dt * 0.3; }
  for (const f of S.w.fires)
    if (f.kind === 'fire' && Math.random() < dt * 5)
      S.parts.push(part(f.x + (Math.random() - 0.5) * 0.3, f.y - 0.5, (Math.random() - 0.5) * 0.6, -1.5 - Math.random(), 1 + Math.random(), [255, 150, 60], '.'));
  toastT -= dt; if (toastT <= 0) toastEl.style.opacity = 0;
}

// ---------- rendering ----------
function spr(x, y, w, h, fn, refl) {
  const c0 = Math.max(0, Math.floor((x - w / 2 - camX) * TX)), c1 = Math.min(cols, Math.ceil((x + w / 2 - camX) * TX));
  const r0 = Math.max(0, Math.floor((y - h - camY) * TY)), r1 = Math.min(rows, Math.ceil((y - camY) * TY));
  for (let sy = r0; sy < r1; sy++) {
    const ly = camY + (sy + 0.5) / TY - y;
    for (let sx = c0; sx < c1; sx++)
      if (fn(camX + (sx + 0.5) / TX - x, ly)) { const i = sy * cols + sx; R[i] = Or; G[i] = Og; B[i] = Ob; GL[i] = Oc; }
  }
  if (!refl || !nearWater(x, y)) return;
  // mirrored copy below the feet, only on water cells, with a ripple wobble
  const q0 = Math.max(0, Math.floor((y - camY) * TY)), q1 = Math.min(rows, Math.ceil((y + h - camY) * TY));
  for (let sy = q0; sy < q1; sy++) {
    const wy = camY + (sy + 0.5) / TY, ly = -(wy - y), wob = Math.sin(wy * 5 + S.t * 2.5) * 0.07;
    for (let sx = c0; sx < c1; sx++) {
      const i = sy * cols + sx;
      if (WA[i] && fn(camX + (sx + 0.5) / TX - x + wob, ly)) {
        R[i] = R[i] * 0.4 + Or * 0.3; G[i] = G[i] * 0.4 + Og * 0.3; B[i] = B[i] * 0.4 + Ob * 0.38 + 8; GL[i] = Oc;
      }
    }
  }
}
function shadow(x, y, rx, ry, k) {
  const c0 = Math.max(0, Math.floor((x - rx - camX) * TX)), c1 = Math.min(cols, Math.ceil((x + rx - camX) * TX));
  const r0 = Math.max(0, Math.floor((y - ry - camY) * TY)), r1 = Math.min(rows, Math.ceil((y + ry - camY) * TY));
  for (let sy = r0; sy < r1; sy++) {
    const dy = (camY + (sy + 0.5) / TY - y) / ry;
    for (let sx = c0; sx < c1; sx++) {
      const dx = (camX + (sx + 0.5) / TX - x) / rx;
      if (dx * dx + dy * dy < 1) { const i = sy * cols + sx; R[i] *= k; G[i] *= k; B[i] *= k; }
    }
  }
}
function light(x, y, rad, lr, lg, lb) {
  const c0 = Math.max(0, Math.floor((x - rad - camX) * TX)), c1 = Math.min(cols, Math.ceil((x + rad - camX) * TX));
  const r0 = Math.max(0, Math.floor((y - rad - camY) * TY)), r1 = Math.min(rows, Math.ceil((y + rad - camY) * TY));
  const inv = 1 / (rad * rad);
  for (let sy = r0; sy < r1; sy++) {
    const dy = camY + (sy + 0.5) / TY - y;
    for (let sx = c0; sx < c1; sx++) {
      const dx = camX + (sx + 0.5) / TX - x, d = (dx * dx + dy * dy) * inv;
      if (d < 1) { const f = (1 - d) * (1 - d), i = sy * cols + sx; LR[i] += lr * f; LG[i] += lg * f; LB[i] += lb * f; }
    }
  }
}
function pt(x, y, r, g, b, gl) {
  const sx = Math.floor((x - camX) * TX), sy = Math.floor((y - camY) * TY);
  if (sx < 0 || sy < 0 || sx >= cols || sy >= rows) return;
  const i = sy * cols + sx; R[i] = r; G[i] = g; B[i] = b; GL[i] = GI[gl];
}
function emitFn(x, y, rx, ry, fn) {
  const c0 = Math.max(0, Math.floor((x - rx - camX) * TX)), c1 = Math.min(cols, Math.ceil((x + rx - camX) * TX));
  const r0 = Math.max(0, Math.floor((y - ry - camY) * TY)), r1 = Math.min(rows, Math.ceil((y + ry - camY) * TY));
  for (let sy = r0; sy < r1; sy++) {
    const dy = (camY + (sy + 0.5) / TY - y) / ry;
    for (let sx = c0; sx < c1; sx++) {
      const dx = (camX + (sx + 0.5) / TX - x) / rx, d = dx * dx + dy * dy;
      if (d < 1 && fn(dx, dy, d)) { const i = sy * cols + sx; R[i] = Or; G[i] = Og; B[i] = Ob; GL[i] = Oc; }
    }
  }
}

function groundPass() {
  const w = S.w, T = w.t, MW = w.MW, MH = w.MH, t = S.t;
  let i = 0;
  for (let sy = 0; sy < rows; sy++) {
    const wy = camY + (sy + 0.5) / TY, ty = Math.floor(wy), hy = Math.floor(wy * TY);
    const row = ty >= 0 && ty < MH ? T[ty] : null;
    for (let sx = 0; sx < cols; sx++, i++) {
      const wx = camX + (sx + 0.5) / TX, tx = Math.floor(wx), hx = Math.floor(wx * TX);
      const c = row && tx >= 0 && tx < MW ? row[tx] : 'T';
      const h = hash(hx, hy);
      let r, g, b, gl;
      WA[i] = 0;
      switch (c) {
        case 'g': {
          const n = noise(wx * 0.3, wy * 0.3), n2 = noise(wx * 1.3 + 5, wy * 1.3);
          if (h < 0.012) {
            const f = hash(hy, hx);
            r = f < 0.5 ? 230 : 200; g = f < 0.5 ? 220 : 150; b = f < 0.5 ? 130 : 230; gl = GI['*'];
            break;
          }
          const sw = Math.sin(t * 1.7 + wx * 0.6 + wy * 0.3 + n * 4), v = 0.55 + 0.6 * h;
          r = (20 + n2 * 30) * v; g = (70 + n * 110 + n2 * 40) * v; b = (30 + n * 25) * v;
          gl = h > 0.9 ? GI['"'] : h > 0.8 ? GI[','] : sw > 0.4 ? GI['/'] : sw < -0.4 ? GI['\\'] : h < 0.45 ? GI['|'] : GI["'"];
          break;
        }
        case 'T': r = 22; g = 42; b = 24; gl = h < 0.5 ? GI['.'] : GI[','];
          break;
        case 'd': {
          const n = noise(wx * 0.8, wy * 0.8), v = 0.7 + 0.4 * n;
          r = 110 * v; g = 84 * v; b = 58 * v;
          gl = h < 0.08 ? GI['o'] : h < 0.5 ? GI['.'] : h < 0.8 ? GI[','] : GI[':'];
          break;
        }
        case 'm':
          if (h > 0.86) { r = 55; g = 120; b = 60; gl = GI['|']; }
          else { r = 62; g = 56; b = 38; gl = h < 0.5 ? GI[','] : GI['.']; }
          break;
        case 'w': {
          WA[i] = 1;
          const rip = noise(wx * 0.7 + t * 0.2, wy * 1.8 - t * 0.15), wv = Math.sin(wy * 6 + rip * 7 + t * 1.3);
          if (wv > 0.82) { r = 70; g = 105; b = 150; gl = GI['~']; }
          else if (wv > 0.35) { r = 28; g = 45; b = 80; gl = GI['-']; }
          else { r = 14; g = 24; b = 48; gl = h < 0.5 ? GI['.'] : 0; }
          break;
        }
        case 'b': {
          const v = 0.75 + 0.4 * hash(hy, 7);
          if (((hy % 3) + 3) % 3 === 0) { r = 50; g = 35; b = 20; gl = GI['_']; }
          else { r = 135 * v; g = 95 * v; b = 58 * v; gl = GI['=']; }
          break;
        }
        case 'c': {
          const v0 = wy * 1.6, row2 = Math.floor(v0), u = wx * 1.6 + (row2 % 2) * 0.5, fu = u - Math.floor(u), fv = v0 - row2;
          if (Math.min(fu, 1 - fu) < 0.08 || Math.min(fv, 1 - fv) < 0.12) { r = 18; g = 18; b = 24; gl = h < 0.5 ? GI['.'] : 0; }
          else {
            const k = 0.6 + 0.4 * hash(Math.floor(u), row2), moss = noise(wx * 0.5, wy * 0.5) > 0.66;
            r = (moss ? 40 : 58) * k; g = (moss ? 75 : 58) * k; b = (moss ? 45 : 68) * k;
            gl = GI['.:o0'[(h * 4) | 0]];
          }
          break;
        }
        case 'W': {
          const v0 = wy / 0.33, row2 = Math.floor(v0), u = wx / 0.66 + (row2 % 2) * 0.5, fu = u - Math.floor(u), fv = v0 - row2;
          const face = tileAt(tx, ty + 1) !== 'W' && wy - ty > 0.55 ? 0.6 : 1;
          if (fv < 0.18 || fu < 0.08) { r = 40 * face; g = 40 * face; b = 48 * face; gl = GI['_']; }
          else if (noise(wx * 0.9, wy * 0.9) > 0.7) { r = 50 * face; g = 110 * face; b = 55 * face; gl = GI['%']; }
          else { const k = (0.7 + 0.4 * hash(row2, Math.floor(u))) * face; r = 100 * k; g = 104 * k; b = 120 * k; gl = GI['#']; }
          break;
        }
        case 'f': r = 70; g = 50; b = 35; gl = GI['=']; break;
        default: r = g = b = 0; gl = 0;
      }
      R[i] = r; G[i] = g; B[i] = b; GL[i] = gl;
    }
  }
}

function drawTree(tr) {
  const p = S.p, r = tr.r, top = 1.7;
  const behind = Math.abs(p.x - tr.x) < r * 0.9 && p.y < tr.y && p.y > tr.y - top - r * 0.6;
  const sway = Math.sin(S.t * 0.9 + tr.x * 0.7) * 0.06;
  spr(tr.x, tr.y, r * 2 + 0.4, top + r + 0.2, (lx, ly) => {
    const cx = lx + sway * ly, cy = ly + top, d = Math.hypot(cx / r, cy / (r * 0.8));
    const n = noise((tr.x + lx) * 2.3, (tr.y + ly) * 2.3);
    if (d + (n - 0.5) * 0.35 < 1) {
      // see-through dither when the player walks behind the canopy
      if (behind && hash(Math.floor(lx * 37 + tr.x * 99), Math.floor(ly * 29)) < 0.55) return false;
      const k = (0.75 + 0.55 * Math.max(0, -cx / r * 0.5 - cy / r * 0.6)) * (0.7 + 0.5 * n) * (1 - d * 0.25);
      Or = (22 + tr.hue * 25) * k; Og = (85 + n * 70) * k; Ob = (35 + tr.hue * 20) * k;
      Oc = n > 0.66 ? GI['@'] : n > 0.52 ? GI['&'] : n > 0.38 ? GI['%'] : GI['*'];
      return true;
    }
    if (ly > -1.0 && ly < 0 && Math.abs(lx) < 0.14) {
      Or = 78; Og = 52; Ob = 34; Oc = GI[lx < -0.05 ? '(' : lx > 0.05 ? ')' : '|'];
      return true;
    }
    return false;
  }, true);
}

function drawPlayer() {
  const p = S.p, step = Math.sin(p.walk) * 0.06, facing = p.ay > -0.3;
  spr(p.x, p.y, 1, 1.35, (lx, ly) => {
    const hx = lx / 0.21, hy = (ly + 1.05) / 0.22, hd = hx * hx + hy * hy;
    if (hd < 1) {
      if (facing && hy > 0.05 && Math.abs(hx) < 0.55) { Or = 8; Og = 8; Ob = 16; Oc = GI['#']; return true; }
      const k = 0.75 + 0.45 * (-hx * 0.5 - hy * 0.4);
      Or = 48 * k; Og = 55 * k; Ob = 98 * k; Oc = hd > 0.6 ? GI['%'] : GI['@'];
      return true;
    }
    if (ly > -0.9 && ly < -0.08) {
      const half = 0.13 + ((ly + 0.9) / 0.82) * 0.2;
      if (Math.abs(lx) < half) {
        if (Math.abs(ly + 0.5) < 0.05) { Or = 150; Og = 115; Ob = 60; Oc = GI['=']; return true; }
        const e = Math.abs(lx) / half, k = 0.7 + 0.5 * (-lx / half * 0.5) + (e > 0.8 ? 0.15 : 0);
        Or = 38 * k; Og = 52 * k; Ob = 105 * k; Oc = e > 0.75 ? GI[lx < 0 ? '/' : '\\'] : GI['#'];
        return true;
      }
    }
    if (ly >= -0.1 && ly < 0 && (Math.abs(lx - 0.07 - step) < 0.05 || Math.abs(lx + 0.07 + step) < 0.05)) {
      Or = 30; Og = 30; Ob = 45; Oc = GI['|']; return true;
    }
    return false;
  }, true);
  if (facing) { EYES.push({ x: p.x - 0.09, y: p.y - 1.0, c: [140, 220, 255] }, { x: p.x + 0.09, y: p.y - 1.0, c: [140, 220, 255] }); }
}

function drawEnemy(e) {
  const t = S.t, white = e.flash > 0;
  let fn, w = e.r * 2.6, h = e.r * 2.6;
  switch (e.type) {
    case 'slime': case 'slimelet': {
      const hop = Math.max(0, Math.sin(e.ph * 5)), sq = 1 + 0.22 * Math.cos(e.ph * 10);
      const rx = e.r * sq, ry = (e.r * 0.85) / sq, cy = -ry - hop * 0.25 * e.r;
      fn = (lx, ly) => {
        const dx = lx / rx, dy = (ly - cy) / ry, d = dx * dx + dy * dy;
        if (d > 1) return false;
        if (Math.abs(dy + 0.15) < 0.16 && Math.abs(Math.abs(dx) - 0.35) < 0.12) { Or = 10; Og = 30; Ob = 15; Oc = GI['0']; return true; }
        const hl = dx < -0.2 && dy < -0.3 && d < 0.5, k = 0.55 + 0.6 * (1 - d) + (hl ? 0.6 : 0);
        Or = e.col[0] * k; Og = e.col[1] * k; Ob = e.col[2] * k; Oc = GI[d > 0.8 ? 'o' : hl ? '@' : 'O'];
        return true;
      };
      break;
    }
    case 'bat': {
      const hov = 0.75 + Math.sin(e.ph * 3) * 0.12, fl = Math.abs(Math.sin(e.ph * 16));
      h = 1.3; w = 1.4;
      fn = (lx, ly) => {
        const dy = ly + hov, ax = Math.abs(lx);
        if ((lx / 0.12) ** 2 + (dy / 0.14) ** 2 < 1) { Or = 75; Og = 45; Ob = 95; Oc = GI['@']; return true; }
        if (ax < 0.62 && dy < 0.07 && dy > -(0.05 + 0.32 * fl) * (1 - ax / 0.62)) {
          const k = 0.6 + 0.6 * (1 - ax / 0.62);
          Or = 120 * k; Og = 65 * k; Ob = 165 * k; Oc = GI[fl > 0.5 ? (lx < 0 ? '\\' : '/') : '~'];
          return true;
        }
        return false;
      };
      EYES.push({ x: e.x - 0.09, y: e.y - hov - 0.02, c: [255, 60, 60] }, { x: e.x + 0.09, y: e.y - hov - 0.02, c: [255, 60, 60] });
      break;
    }
    case 'skel': {
      h = 1.3; w = 1;
      const ang = Math.atan2(S.p.y - e.y, S.p.x - e.x), bx = Math.cos(ang) * 0.28, by = -0.6 + Math.sin(ang) * 0.15;
      fn = (lx, ly) => {
        const ax = Math.abs(lx), sk = (lx / 0.17) ** 2 + ((ly + 1.0) / 0.17) ** 2;
        if (sk < 1) { Or = 225; Og = 220; Ob = 200; Oc = GI[sk > 0.6 ? (lx > 0 ? ')' : '(') : '@']; return true; }
        if (Math.hypot(lx - bx, ly - by) < 0.09) { Or = 140; Og = 100; Ob = 60; Oc = GI[')']; return true; }
        if (ly > -0.82 && ly < -0.42 && ax < 0.16) {
          if (ax < 0.03) { Or = 200; Og = 195; Ob = 180; Oc = GI['|']; return true; }
          if (Math.floor((ly + 0.82) * TY) % 2) { Or = 210; Og = 205; Ob = 190; Oc = GI['=']; return true; }
          return false;
        }
        if (ly >= -0.42 && ly < -0.3 && ax < 0.12) { Or = 190; Og = 185; Ob = 170; Oc = GI['-']; return true; }
        if (ly >= -0.3 && ly < 0 && Math.abs(ax - 0.07) < 0.04) { Or = 200; Og = 195; Ob = 180; Oc = GI['|']; return true; }
        return false;
      };
      EYES.push({ x: e.x - 0.08, y: e.y - 1.0, c: [120, 230, 255] }, { x: e.x + 0.08, y: e.y - 1.0, c: [120, 230, 255] });
      break;
    }
    case 'brute': {
      const wind = e.st === 'wind';
      h = 1.5; w = 1.6;
      fn = (lx, ly) => {
        const ax = Math.abs(lx);
        if (Math.hypot(ax - 0.38, ly + 1.15) < 0.1) { Or = 225; Og = 215; Ob = 185; Oc = GI['^']; return true; }
        const d = (lx / 0.58) ** 2 + ((ly + 0.6) / 0.58) ** 2;
        if (d < 1) {
          const k = 0.55 + 0.55 * (1 - d) - lx * 0.3;
          Or = (wind ? 230 : e.col[0]) * k; Og = e.col[1] * k; Ob = e.col[2] * k; Oc = GI[d > 0.75 ? '%' : '#'];
          return true;
        }
        if (ly > -0.12 && Math.abs(ax - 0.25) < 0.09) { Or = 90; Og = 50; Ob = 35; Oc = GI['#']; return true; }
        return false;
      };
      const ec = wind ? [255, 40, 40] : [255, 150, 60];
      EYES.push({ x: e.x - 0.16, y: e.y - 0.85, c: ec }, { x: e.x + 0.16, y: e.y - 0.85, c: ec });
      break;
    }
    case 'boss': {
      h = 2.7; w = 2.6;
      fn = (lx, ly) => {
        const ax = Math.abs(lx);
        if (ly < -2.25 && ly > -2.6 && ax < 0.42) {
          if (ly > -2.4 || Math.floor((lx + 0.42) * TX) % 2 === 0) { Or = 235; Og = 190; Ob = 80; Oc = GI[ly < -2.4 ? '^' : '=']; return true; }
          return false;
        }
        const hd = (lx / 0.38) ** 2 + ((ly + 1.95) / 0.35) ** 2;
        if (hd < 1) {
          if (hd > 0.7) { Or = 110; Og = 70; Ob = 140; Oc = GI[lx > 0 ? ')' : '(']; }
          else { Or = 20; Og = 10; Ob = 30; Oc = GI['#']; }
          return true;
        }
        if (ly > -1.65 && ly < 0) {
          const half = 0.35 + ((ly + 1.65) / 1.65) * 0.75 + Math.sin(ly * 9 + t * 3) * 0.04;
          if (ax < half) {
            if (Math.abs(ly + 1.2) < 0.08) { Or = 200; Og = 160; Ob = 70; Oc = GI['=']; return true; }
            const e2 = ax / half, k = 0.55 + 0.5 * (1 - e2) - (lx / half) * 0.2;
            Or = e.col[0] * k; Og = e.col[1] * k; Ob = e.col[2] * k;
            Oc = GI[e2 > 0.85 ? (lx < 0 ? '/' : '\\') : Math.floor(lx * TX) % 3 === 0 ? '|' : '%'];
            return true;
          }
        }
        return false;
      };
      EYES.push({ x: e.x - 0.15, y: e.y - 1.95, c: [255, 40, 60] }, { x: e.x + 0.15, y: e.y - 1.95, c: [255, 40, 60] });
      break;
    }
  }
  const f = white ? (lx, ly) => (fn(lx, ly) ? ((Or = Og = Ob = 255), true) : false) : fn;
  spr(e.x, e.y, w, h, f, true);
}

function drawChest(c) {
  spr(c.x, c.y, 0.8, 0.6, (lx, ly) => {
    const ax = Math.abs(lx);
    if (ax > 0.33 || ly < -0.5 || ly > 0) return false;
    if (c.open && ly < -0.32) { Or = 30; Og = 20; Ob = 10; Oc = GI['_']; return true; }
    if (Math.abs(ax - 0.2) < 0.04 || Math.abs(ly + 0.32) < 0.04) { Or = 220; Og = 175; Ob = 60; Oc = GI['=']; return true; }
    Or = 125; Og = 78; Ob = 40; Oc = GI['#']; return true;
  }, true);
}
function drawTorch(f) {
  spr(f.x, f.y, 0.2, 0.9, (lx, ly) => (Math.abs(lx) < 0.06 && ly > -0.8 ? ((Or = 80), (Og = 60), (Ob = 40), (Oc = GI['|']), true) : false), true);
}

function render() {
  const w = S.w, t = S.t, p = S.p;
  const shx = S.shake > 0 ? (Math.random() - 0.5) * S.shake * 1.2 : 0, shy = S.shake > 0 ? (Math.random() - 0.5) * S.shake : 0;
  camX = Math.round((S.cam.x + shx) * TX) / TX; camY = Math.round((S.cam.y + shy) * TY) / TY;
  EYES = [];
  groundPass();

  const vx0 = camX - 3, vx1 = camX + cols / TX + 3, vy0 = camY - 1, vy1 = camY + rows / TY + 4;
  const inView = (o, m = 0) => o.x > vx0 - m && o.x < vx1 + m && o.y > vy0 - m && o.y < vy1 + m;
  const trees = w.trees.filter(o => inView(o));
  const alive = mode !== 'dead';
  for (const tr of trees) shadow(tr.x + 0.35, tr.y + 0.1, tr.r * 0.95, tr.r * 0.45, 0.5);
  for (const e of S.en) if (inView(e)) shadow(e.x, e.y, e.r * 1.05, e.r * 0.42, e.fly ? 0.7 : 0.55);
  if (alive) shadow(p.x, p.y, 0.38, 0.16, 0.5);

  const D = [];
  for (const tr of trees) D.push({ y: tr.y, f: () => drawTree(tr) });
  for (const e of S.en) if (inView(e)) D.push({ y: e.y, f: () => drawEnemy(e) });
  for (const c of S.chests) if (inView(c)) D.push({ y: c.y, f: () => drawChest(c) });
  for (const f of w.fires) if (f.kind === 'torch' && inView(f)) D.push({ y: f.y, f: () => drawTorch(f) });
  if (alive && !(p.inv > 0 && p.dash <= 0 && Math.floor(t * 14) % 2)) D.push({ y: p.y, f: drawPlayer });
  D.sort((a, b) => a.y - b.y);
  for (const d of D) d.f();

  // lighting: cool moonlit ambient + warm lantern, fires and glowing projectiles
  LR.fill(0.2); LG.fill(0.26); LB.fill(0.42);
  const fl = 0.88 + 0.12 * Math.sin(t * 9) * Math.sin(t * 5.3);
  if (alive) light(p.x, p.y - 0.5, 8.5, 1.0 * fl, 0.82 * fl, 0.6 * fl);
  for (const f of w.fires)
    if (inView(f, 8)) {
      const k = (0.8 + 0.3 * noise(t * 5, f.x)) * (f.kind === 'fire' ? 1.2 : 0.75);
      light(f.x, f.y - 0.3, f.kind === 'fire' ? 7 : 5, k, 0.52 * k, 0.24 * k);
    }
  for (const b of S.bul) light(b.x, b.y - 0.5, 2.2, 0.25, 0.55, 0.9);
  for (const b of S.eb) if (b.kind === 'orb') light(b.x, b.y - 0.5, 1.6, 0.7, 0.15, 0.6); else light(b.x, b.y - 0.5, 1.2, 0.5, 0.3, 0.1);
  for (const f of S.flashes) { const k = f.life / f.max; light(f.x, f.y, f.r, f.c[0] * k, f.c[1] * k, f.c[2] * k); }
  for (let i = 0; i < p.wisps; i++) { const q = wispPos(i); light(q.x, q.y, 2.6, 0.35, 0.7, 0.9); }
  if (S.boss && S.boss.awake && !S.boss.dead) light(S.boss.x, S.boss.y - 1.2, 6, 0.6, 0.1, 0.35);
  for (let i = 0; i < N; i++) { R[i] *= LR[i]; G[i] *= LG[i]; B[i] *= LB[i]; }

  emissive();
  compose();
  overlay();
}

function emissive() {
  const t = S.t, p = S.p, w = S.w;
  // moon + stars reflected in the ponds (screen-fixed, so they slide over the water as you move)
  const mxp = cols * 0.78, myp = rows * 0.28, MR = 60;
  for (let sy = 0, i = 0; sy < rows; sy++) {
    const wob = Math.sin(sy * 1.7 + t * 2) * 3;
    for (let sx = 0; sx < cols; sx++, i++) {
      if (!WA[i]) continue;
      const dx = (sx - mxp) * CW + wob, dy = (sy - myp) * CH, d = Math.hypot(dx, dy) / MR;
      if (d < 1) {
        const cr = noise(sx * 0.25, sy * 0.4), k = (cr > 0.62 ? 0.65 : 1) * (1 - d * 0.2);
        R[i] = 205 * k; G[i] = 215 * k; B[i] = 235 * k; GL[i] = GI[d > 0.9 ? (dx < 0 ? '(' : ')') : cr > 0.62 ? '%' : '@'];
      } else if (d < 1.7) {
        const k = (1.7 - d) / 0.7; R[i] += 25 * k; G[i] += 35 * k; B[i] += 60 * k; if (!GL[i]) GL[i] = GI['.'];
      } else if (hash(sx + 911, sy * 3) < 0.006) {
        const k = 0.5 + 0.5 * Math.sin(t * 3 + sx); R[i] += 150 * k; G[i] += 160 * k; B[i] += 200 * k; GL[i] = GI[k > 0.8 ? '+' : '.'];
      }
    }
  }
  for (const f of w.fires) {
    const big = f.kind === 'fire', fx = f.x, fy = big ? f.y - 0.3 : f.y - 0.95, rx = big ? 0.3 : 0.12, ry = big ? 0.5 : 0.22;
    emitFn(fx, fy, rx, ry, (dx, dy, d) => {
      const n = noise(dx * 3 + t * 6 + fx, dy * 3 + t * 9);
      if (Math.abs(dx) > (dy + 1) / 2 + (n - 0.5) * 0.5) return false;
      if (d < 0.25) { Or = 255; Og = 240; Ob = 170; Oc = GI['@']; }
      else { Or = 255; Og = 140 + n * 70; Ob = 40; Oc = GI[n > 0.5 ? '^' : '*']; }
      return true;
    });
  }
  for (const g of S.gems) { const k = 0.7 + 0.3 * Math.sin(g.ph * 6); pt(g.x, g.y - 0.3 - Math.sin(g.ph * 3) * 0.08, 110 * k, 255 * k, 170 * k, k > 0.85 ? '*' : '+'); }
  for (const q of S.pots) { pt(q.x, q.y - 0.3, 255, 90, 110, '!'); pt(q.x, q.y - 0.55, 200, 170, 150, 'o'); }
  for (const c of S.chests) if (!c.open && Math.sin(t * 3 + c.x) > 0.7) pt(c.x + 0.12, c.y - 0.5, 255, 235, 150, '*');
  for (const b of S.bul) {
    const l = Math.hypot(b.vx, b.vy) || 1, ux = b.vx / l, uy = b.vy / l;
    for (let k = 3; k >= 1; k--) pt(b.x - ux * k * 0.18, b.y - 0.5 - uy * k * 0.18, 80 / k + 40, 170 / k + 60, 255, k === 1 ? '+' : '.');
    pt(b.x, b.y - 0.5, 220, 245, 255, '@');
  }
  for (const b of S.eb) {
    if (b.kind === 'orb') {
      emitFn(b.x, b.y - 0.5, 0.22, 0.22, (dx, dy, d) => { if (d < 0.35) { Or = 255; Og = 140; Ob = 235; Oc = GI['@']; } else { Or = 200; Og = 60; Ob = 180; Oc = GI['o']; } return true; });
    } else {
      const ax = Math.abs(b.vx), ay = Math.abs(b.vy);
      const g = ax > 2 * ay ? '-' : ay > 2 * ax ? '|' : b.vx * b.vy > 0 ? '\\' : '/';
      pt(b.x, b.y - 0.5, 255, 175, 95, g);
    }
  }
  for (let i = 0; i < p.wisps; i++) {
    const q = wispPos(i);
    emitFn(q.x, q.y, 0.17, 0.17, () => { Or = 180; Og = 240; Ob = 255; Oc = GI['@']; return true; });
  }
  for (const q of S.parts) { const k = q.life / q.max; pt(q.x, q.y, q.col[0] * k + 20, q.col[1] * k + 20, q.col[2] * k + 20, GLYPHS[q.g]); }
  for (const q of S.ff) { const k = Math.sin(t * 2.5 + q.ph * 7); if (k > 0.2) pt(q.x, q.y, 170 * k, 255 * k, 110 * k, k > 0.8 ? '*' : '.'); }
  for (const e of EYES) pt(e.x, e.y, e.c[0], e.c[1], e.c[2], '.');
  if (mode !== 'dead') {
    const hx = p.x + p.ax * 0.42, hy = p.y - 0.55 + p.ay * 0.3, k = p.fireCd > p.rate - 0.06 ? 1 : 0.7;
    pt(hx, hy, 160 * k, 230 * k, 255 * k, '@');
  }
}

function compose() {
  const d = img.data;
  glyphCtx.globalCompositeOperation = 'source-over';
  glyphCtx.clearRect(0, 0, glyphCv.width, glyphCv.height);
  for (let sy = 0, i = 0, k = 0; sy < rows; sy++) {
    const py = sy * ah;
    for (let sx = 0; sx < cols; sx++, i++, k += 4) {
      const r = R[i] * 1.15, g = G[i] * 1.15, b = B[i] * 1.15, gl = GL[i];
      const m = r > g ? (r > b ? r : b) : g > b ? g : b;
      if (gl === 0 || m < 12) { d[k + 3] = 0; continue; }
      d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = 255;
      glyphCtx.drawImage(atlas, gl * aw, 0, aw, ah, sx * aw, py, aw, ah);
    }
  }
  colorCtx.putImageData(img, 0, 0);
  // tint the white glyphs with each cell's colour
  glyphCtx.globalCompositeOperation = 'source-in';
  glyphCtx.imageSmoothingEnabled = false;
  glyphCtx.drawImage(colorCv, 0, 0, glyphCv.width, glyphCv.height);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  ctx.fillStyle = '#04050a'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.drawImage(glyphCv, 0, 0);
  // cheap bloom: downscale and add back blurred
  bloomCtx.clearRect(0, 0, bloomCv.width, bloomCv.height);
  bloomCtx.drawImage(glyphCv, 0, 0, bloomCv.width, bloomCv.height);
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55; ctx.imageSmoothingEnabled = true;
  ctx.drawImage(bloomCv, 0, 0, cv.width, cv.height);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
}

function overlay() {
  const p = S.p, sxp = x => (x - camX) * PXU * dpr, syp = y => (y - camY) * PYU * dpr;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(10 * dpr)}px Menlo, Monaco, monospace`;
  if (mode !== 'dead') { ctx.fillStyle = 'rgba(200,215,240,.75)'; ctx.fillText('wanderer', sxp(p.x), syp(p.y - 1.55)); }
  ctx.font = `bold ${Math.round(12 * dpr)}px Menlo, Monaco, monospace`;
  for (const q of S.texts) { ctx.globalAlpha = Math.min(1, q.life * 2); ctx.fillStyle = q.c; ctx.fillText(q.s, sxp(q.x), syp(q.y)); }
  ctx.globalAlpha = 1;
  if (S.hurtT > 0) { ctx.fillStyle = `rgba(255,30,50,${S.hurtT * 0.45})`; ctx.fillRect(0, 0, cv.width, cv.height); }
  if (mode === 'play' && p.hp <= 2) {
    const a = 0.25 + 0.15 * Math.sin(S.t * 6), gr = ctx.createRadialGradient(cv.width / 2, cv.height / 2, cv.height * 0.3, cv.width / 2, cv.height / 2, cv.width * 0.7);
    gr.addColorStop(0, 'rgba(255,0,30,0)'); gr.addColorStop(1, `rgba(255,0,30,${a})`);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, cv.width, cv.height);
  }
}

// ---------- HUD, minimap, menus ----------
const ARROWS = '→↘↓↙←↖↑↗';
function hud() {
  const p = S.p, seg = 12, f = Math.min(seg, Math.round((p.xp / p.need) * seg));
  const a = Math.round(Math.atan2(S.w.gate.y + 0.5 - p.y, S.w.gate.x + 0.5 - p.x) / (Math.PI / 4));
  const s = `<span class="hp">${'♥'.repeat(p.hp)}<span class="dim">${'♡'.repeat(Math.max(0, p.max - p.hp))}</span></span>\n` +
    `LV ${p.lvl} <span class="xp">[${'■'.repeat(f)}${'·'.repeat(seg - f)}]</span>\n` +
    `DASH ${p.dashCd <= 0 ? '<span class="xp">ready</span>' : '<span class="dim">' + p.dashCd.toFixed(1) + 's</span>'}   KILLS ${S.kills}\n` +
    `<span class="dim">camps ${S.campsCleared}/${S.w.camps.length} · ruins ${ARROWS[(a + 8) % 8]}</span>`;
  if (s !== lastHud) { hudEl.innerHTML = s; lastHud = s; }
  const b = S.boss;
  if (b && b.awake && !b.dead) { bossEl.style.display = 'block'; bossFill.style.width = (100 * Math.max(0, b.hp)) / b.maxhp + '%'; }
  else bossEl.style.display = 'none';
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
  const p = S.p, pool = UPG.filter(u => !u.max || (p.upg[u.id] || 0) < u.max), ch = [];
  while (ch.length < 3 && pool.length) ch.push(pool.splice((Math.random() * pool.length) | 0, 1)[0]);
  S.choices = ch; mode = 'choice'; mouse.down = false;
  menu.innerHTML = `<div class="box"><div class="big">${title}</div><p>Choose a boon · press 1, 2 or 3</p><div class="cards">${ch
    .map((u, i) => `<button class="card" data-i="${i}"><b>[${i + 1}] ${u.n}</b>${u.d}${p.upg[u.id] ? ` <span class="dim">(have ${p.upg[u.id]})</span>` : ''}</button>`)
    .join('')}</div></div>`;
  menu.classList.remove('hidden');
}
function pickChoice(i) {
  const u = S.choices && S.choices[i];
  if (!u) return;
  u.f(S.p); S.p.upg[u.id] = (S.p.upg[u.id] || 0) + 1; S.choices = null; toast(u.n.toUpperCase());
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
    <p>Press <span class="key">R</span> or click for a new run on a new map</p></div>`;
  setTimeout(() => menu.classList.remove('hidden'), won ? 0 : 700);
}
function clearInput() { for (const k in keys) delete keys[k]; mouse.down = false; }
function startRun() {
  if (S.used) newRun();
  S.used = true; mode = 'play'; clearInput(); menu.classList.add('hidden');
  toast('Follow the dirt path to the ruins.\nSlay the Hollow King.');
}
function restart() { newRun(); startRun(); }
function pause() { mode = 'paused'; clearInput(); menu.innerHTML = '<div class="box"><div class="big">PAUSED</div><p>Press <span class="key">ESC</span> or click to resume</p></div>'; menu.classList.remove('hidden'); }
function resume() { mode = 'play'; menu.classList.add('hidden'); }

addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (mode === 'title' && (e.code === 'Enter' || e.code === 'Space')) startRun();
  else if (mode === 'choice' && /^Digit[123]$/.test(e.code)) pickChoice(+e.code[5] - 1);
  else if ((mode === 'dead' || mode === 'win') && e.code === 'KeyR') restart();
  else if (e.code === 'Escape') { if (mode === 'play') pause(); else if (mode === 'paused') resume(); }
});
addEventListener('keyup', e => { delete keys[e.code]; });
addEventListener('blur', () => { if (mode === 'play') pause(); else clearInput(); });
cv.addEventListener('mousemove', e => { mouse.x = e.offsetX; mouse.y = e.offsetY; });
cv.addEventListener('mousedown', e => { if (e.button === 0) mouse.down = true; });
addEventListener('mouseup', () => { mouse.down = false; });
cv.addEventListener('contextmenu', e => e.preventDefault());
menu.addEventListener('click', e => {
  const c = e.target.closest('.card');
  if (c) return pickChoice(+c.dataset.i);
  if (mode === 'title') startRun();
  else if (mode === 'dead' || mode === 'win') restart();
  else if (mode === 'paused') resume();
});

// ---------- main loop ----------
newRun();
if (params.has('autostart')) startRun();
if (params.has('debug')) window.__dbg = { S: () => S, mode: () => mode, update, render }; // headless combat test only
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (mode === 'play') update(dt);
  else {
    S.t += dt;
    if (mode === 'title') {
      const vw = cols / TX, vh = rows / TY;
      S.cam.x = clamp(S.w.start.x - vw / 2 + Math.sin(S.t * 0.07) * 14, 0, Math.max(0, S.w.MW - vw));
      S.cam.y = clamp(S.w.start.y - vh / 2 - (1 - Math.cos(S.t * 0.05)) * 10, 0, Math.max(0, S.w.MH - vh));
    }
  }
  ambient(dt);
  render();
  hud();
  drawMini();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
})();
