// World generation. Pure (no DOM) so node can run testWorld().
(function () {
  'use strict';
  const MW = 96, MH = 64;
  // g grass, d dirt path, w water, b bridge, m mud bank, T tree, W wall, c cobble, f campfire
  const SOLID = new Set(['T', 'W', 'f', 'w']);
  const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function genWorld(seed) {
    const R = rng(seed), ri = (a, b) => a + Math.floor(R() * (b - a + 1));
    const t = [];
    for (let y = 0; y < MH; y++) t.push(new Array(MW).fill('g'));
    const inb = (x, y) => x >= 0 && y >= 0 && x < MW && y < MH;
    const get = (x, y) => (inb(x, y) ? t[y][x] : 'T');
    const set = (x, y, c) => { if (inb(x, y)) t[y][x] = c; };

    const flip = R() < 0.5;
    const start = { x: flip ? MW - 9 : 8, y: MH - 9 };
    const cw = 22, ch = 15;
    const castle = { x: flip ? 4 : MW - 4 - cw, y: 4, w: cw, h: ch };
    const inCastle = (x, y) => x >= castle.x && x < castle.x + cw && y >= castle.y && y < castle.y + ch;
    const nearCastle = (x, y, m) => x >= castle.x - m && x < castle.x + cw + m && y >= castle.y - m && y < castle.y + ch + m;
    const nearStart = (x, y, d) => Math.hypot(x - start.x, y - start.y) < d;

    // ponds
    const ponds = [], np = ri(4, 6);
    for (let tries = 0; tries < 80 && ponds.length < np; tries++) {
      const r = ri(3, 6), px = ri(8 + r, MW - 9 - r), py = ri(8 + r, MH - 9 - r);
      if (nearStart(px, py, r + 7) || nearCastle(px, py, r + 4)) continue;
      if (ponds.some(q => Math.hypot(q.x - px, q.y - py) < q.r + r + 4)) continue;
      ponds.push({ x: px, y: py, r });
      for (let y = py - r - 2; y <= py + r + 2; y++)
        for (let x = px - r - 3; x <= px + r + 3; x++) {
          const d = Math.hypot((x - px) / 1.35, y - py) + (R() - 0.5) * 1.1;
          if (d < r) set(x, y, 'w');
        }
    }

    // forest: solid border, clusters, scattered trees
    const clusters = [];
    for (let i = 0; i < 16; i++) clusters.push({ x: ri(0, MW), y: ri(0, MH), r: ri(2, 5) });
    for (let y = 0; y < MH; y++)
      for (let x = 0; x < MW; x++) {
        if (t[y][x] !== 'g') continue;
        const edge = Math.min(x, y, MW - 1 - x, MH - 1 - y);
        let p = edge < 2 ? 1 : edge < 4 ? 0.45 : 0.05;
        if (clusters.some(c => Math.hypot(c.x - x, c.y - y) < c.r)) p = Math.max(p, 0.5);
        if (edge >= 2 && (nearStart(x, y, 6) || nearCastle(x, y, 3))) continue;
        if (R() < p) set(x, y, 'T');
      }

    // ruined wall fragments
    for (let i = 0; i < 7; i++) {
      const x = ri(6, MW - 12), y = ri(6, MH - 12), L = ri(3, 7), horiz = R() < 0.5;
      if (nearStart(x, y, 9) || nearCastle(x, y, 5)) continue;
      const put = (X, Y) => { if (get(X, Y) === 'g' || get(X, Y) === 'T') set(X, Y, 'W'); };
      for (let k = 0; k < L; k++) if (R() < 0.85) put(horiz ? x + k : x, horiz ? y : y + k);
      const leg = ri(2, 4);
      for (let k = 0; k < leg; k++) put(horiz ? x : x + k, horiz ? y + k : y);
    }

    // castle courtyard
    for (let y = castle.y; y < castle.y + ch; y++)
      for (let x = castle.x; x < castle.x + cw; x++) {
        const border = y === castle.y || y === castle.y + ch - 1 || x === castle.x || x === castle.x + cw - 1;
        set(x, y, border ? 'W' : 'c');
      }
    const gate = { x: castle.x + (cw >> 1), y: castle.y + ch - 1 };
    for (let dx = -1; dx <= 1; dx++) set(gate.x + dx, gate.y, 'c');
    const pillars = [[4, 4], [cw - 5, 4], [4, ch - 5], [cw - 5, ch - 5]];
    for (const [a, b] of pillars) set(castle.x + a, castle.y + b, 'W');
    const fires = [
      { x: gate.x - 2 + 0.5, y: gate.y + 1.5, kind: 'torch' },
      { x: gate.x + 2 + 0.5, y: gate.y + 1.5, kind: 'torch' },
      ...pillars.map(([a, b]) => ({ x: castle.x + a + 0.5, y: castle.y + b + 0.9, kind: 'torch' })),
    ];

    // dirt path from start to the gate (bridges where it crosses water)
    const tgt = { x: gate.x, y: gate.y + 2 };
    let px = start.x, py = start.y, guard = 0;
    const path = [[px, py]];
    while ((px !== tgt.x || py !== tgt.y) && guard++ < 4000) {
      if (R() < 0.72) {
        if ((R() < 0.5 && px !== tgt.x) || py === tgt.y) px += Math.sign(tgt.x - px);
        else py += Math.sign(tgt.y - py);
      } else {
        px = Math.max(3, Math.min(MW - 5, px + ri(-1, 1)));
        py = Math.max(3, Math.min(MH - 5, py + ri(-1, 1)));
      }
      path.push([px, py]);
    }
    while (px !== tgt.x) { px += Math.sign(tgt.x - px); path.push([px, py]); }
    while (py !== tgt.y) { py += Math.sign(tgt.y - py); path.push([px, py]); }
    path.push([gate.x, gate.y + 1]);
    for (const [x, y] of path)
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const X = x + dx, Y = y + dy;
        if (inCastle(X, Y)) continue;
        set(X, Y, get(X, Y) === 'w' ? 'b' : 'd');
      }

    // clear the start, then muddy banks around water
    for (let y = start.y - 3; y <= start.y + 3; y++)
      for (let x = start.x - 3; x <= start.x + 3; x++) if (get(x, y) === 'T' || get(x, y) === 'W') set(x, y, 'g');
    for (let y = 0; y < MH; y++)
      for (let x = 0; x < MW; x++)
        if (t[y][x] === 'g' && D4.some(([dx, dy]) => get(x + dx, y + dy) === 'w')) t[y][x] = 'm';

    const reach = () => {
      const d = new Int32Array(MW * MH).fill(-1), q = [start.y * MW + start.x];
      d[q[0]] = 0;
      for (let h = 0; h < q.length; h++) {
        const k = q[h], x = k % MW, y = (k / MW) | 0;
        for (const [dx, dy] of D4) {
          const nx = x + dx, ny = y + dy;
          if (!inb(nx, ny) || SOLID.has(t[ny][nx])) continue;
          const nk = ny * MW + nx;
          if (d[nk] < 0) { d[nk] = d[k] + 1; q.push(nk); }
        }
      }
      return d;
    };
    let dist = reach();
    const open3 = (x, y) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (SOLID.has(get(x + dx, y + dy))) return false;
      return true;
    };
    const pickSpot = cond => {
      for (let i = 0; i < 600; i++) {
        const x = ri(3, MW - 4), y = ri(3, MH - 4);
        if (dist[y * MW + x] >= 0 && cond(x, y)) return { x, y };
      }
      return null;
    };

    // enemy camps around campfires, easiest closest to start.
    // open3 keeps the solid campfire inside open ground so it can't cut off a corridor.
    const camps = [];
    for (let i = 0; i < 40 && camps.length < 5; i++) {
      const s = pickSpot((x, y) => t[y][x] === 'g' && open3(x, y) && !nearStart(x, y, 15) && !nearCastle(x, y, 4) &&
        camps.every(c => Math.hypot(c.x - x, c.y - y) > 14));
      if (s) camps.push(s);
    }
    camps.sort((a, b) => Math.hypot(a.x - start.x, a.y - start.y) - Math.hypot(b.x - start.x, b.y - start.y));
    for (const c of camps) { set(c.x, c.y, 'f'); fires.push({ x: c.x + 0.5, y: c.y + 0.5, kind: 'fire' }); }
    dist = reach();

    const near = (cx, cy, rad) => {
      for (let i = 0; i < 200; i++) {
        const x = cx + ri(-rad, rad), y = cy + ri(-rad, rad);
        if (inb(x, y) && dist[y * MW + x] >= 0 && !(x === cx && y === cy)) return { x, y };
      }
      return null;
    };
    const COMP = [
      ['slime', 'slime', 'slime', 'slime'],
      ['slime', 'slime', 'bat', 'bat', 'bat'],
      ['skel', 'skel', 'slime', 'slime'],
      ['brute', 'bat', 'bat', 'slime'],
      ['skel', 'skel', 'brute', 'bat'],
    ];
    const spawns = [];
    camps.forEach((c, ci) => {
      for (const type of COMP[ci]) { const s = near(c.x, c.y, 3); if (s) spawns.push({ type, x: s.x, y: s.y, camp: ci }); }
    });
    for (let i = 0; i < 10; i++) {
      const s = pickSpot((x, y) => !nearStart(x, y, 12) && !inCastle(x, y));
      if (s) spawns.push({ type: R() < 0.6 ? 'slime' : 'bat', x: s.x, y: s.y, camp: -1 });
    }
    const bossPos = { x: castle.x + (cw >> 1), y: castle.y + (ch >> 1) - 1 };
    spawns.push({ type: 'boss', x: bossPos.x, y: bossPos.y, camp: -2 });
    for (const [a, b] of [[3, 2], [cw - 4, 2]]) spawns.push({ type: 'skel', x: castle.x + a, y: castle.y + b, camp: -2 });
    const guard2 = near(gate.x, gate.y + 3, 1);
    if (guard2) spawns.push({ type: 'brute', x: guard2.x, y: guard2.y, camp: -1 });

    const chests = [];
    for (const ci of [1, 3]) if (camps[ci]) { const s = near(camps[ci].x, camps[ci].y, 2); if (s) chests.push(s); }
    const lone = pickSpot((x, y) => !nearStart(x, y, 10) && !inCastle(x, y) && t[y][x] !== 'b');
    if (lone) chests.push(lone);

    const trees = [];
    for (let y = 0; y < MH; y++)
      for (let x = 0; x < MW; x++)
        if (t[y][x] === 'T') trees.push({ x: x + 0.5, y: y + 0.6, r: 1.0 + R() * 0.6, hue: R() });

    return { MW, MH, t, trees, fires, spawns, chests, start, castle, gate, bossPos, camps, seed };
  }

  // Self-check: everything the player needs must be reachable on foot.
  function testWorld(seed) {
    const w = genWorld(seed), probs = [];
    const d = new Int32Array(MW * MH).fill(-1), q = [w.start.y * MW + w.start.x];
    d[q[0]] = 0;
    for (let h = 0; h < q.length; h++) {
      const k = q[h], x = k % MW, y = (k / MW) | 0;
      for (const [dx, dy] of D4) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= MW || ny >= MH || SOLID.has(w.t[ny][nx])) continue;
        const nk = ny * MW + nx;
        if (d[nk] < 0) { d[nk] = 1; q.push(nk); }
      }
    }
    const ok = (x, y) => d[y * MW + x] >= 0;
    if (!ok(w.gate.x, w.gate.y + 1)) probs.push('gate unreachable');
    if (!ok(w.bossPos.x, w.bossPos.y)) probs.push('boss unreachable');
    w.chests.forEach((c, i) => { if (!ok(c.x, c.y)) probs.push('chest ' + i + ' unreachable'); });
    w.spawns.forEach(s => { if (SOLID.has(w.t[s.y][s.x])) probs.push(s.type + ' spawned in solid'); });
    if (w.camps.length < 3) probs.push('only ' + w.camps.length + ' camps');
    return probs;
  }

  const api = { genWorld, testWorld, SOLID, MW, MH };
  globalThis.World = api;   // always: bundlers that wrap this as CJS also define `module`
  if (typeof module !== 'undefined') module.exports = api;
})();
