// Builds the 3D world from the tile grid produced by world.js.
// Tile (x, y) maps to world (x + .5, 0, y + .5): grid y -> world z.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { flagged, FLAG_ASCII, FLAG_RAW, FLAG_WATER, SPECIALS } from './ascii.js';
import { lam, glow } from './models.js';

export const GRASS_LAYER = 1;
const WATER_Y = -0.14;

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function canvasTex(w, h, draw, repeat = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  return t;
}
// stone bricks: lots of light/dark variation so the ASCII pass picks varied letters
const stoneTex = () => canvasTex(128, 128, (g, w, h) => {
  // few big courses + dark mortar: the ASCII pass then shows clean brick rows instead of letter soup
  g.fillStyle = '#05060a'; g.fillRect(0, 0, w, h);
  for (let r = 0; r < 5; r++) for (let c = -1; c < 4; c++) {
    const x = c * 44 + (r % 2) * 22 + 3, y = r * 25.6 + 3, v = 125 + Math.random() * 45;
    g.fillStyle = `rgb(${v * 0.86},${v * 0.92},${v})`; g.fillRect(x, y, 38, 20);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x, y, 38, 4);
  }
});
// eslint-disable-next-line no-unused-vars
const cobbleTex = () => canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#101218'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    const v = 60 + Math.random() * 70; g.fillStyle = `rgb(${v},${v},${v * 1.1})`;
    g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 6 + Math.random() * 6, 5 + Math.random() * 4, Math.random() * 3, 0, 7); g.fill();
  }
}, 6);
const woodTex = () => canvasTex(64, 64, (g, w, h) => {
  for (let y = 0; y < h; y += 8) { const v = 120 + Math.random() * 60; g.fillStyle = `rgb(${v},${v * 0.62},${v * 0.35})`; g.fillRect(0, y, w, 7); g.fillStyle = '#2a1a10'; g.fillRect(0, y + 7, w, 1); }
});

const GRASS_VS = /* glsl */`
  attribute vec3 iOffset; attribute vec4 iData; // x: lean angle, y: height, z: lean amount, w: shade
  uniform float uTime; uniform vec3 uPlayer; uniform vec3 uCamRight;
  varying float vH; varying float vShade; varying float vLamp;
  void main(){
    float h = position.y; vH = h; vShade = iData.w;
    vec3 lean = vec3(cos(iData.x), 0.0, sin(iData.x)) * iData.z;
    float wind = sin(uTime * 1.6 + iOffset.x * 0.35 + iOffset.z * 0.25) * 0.12 + sin(uTime * 3.1 + iOffset.x * 1.7) * 0.03;
    vec3 push = iOffset - uPlayer; push.y = 0.0; float pd = length(push);
    vec3 bend = lean * h + vec3(wind, 0.0, wind * 0.4) * h * h;
    if (pd < 0.55) bend += normalize(push + 1e-4) * (0.55 - pd) * 0.5 * h;
    vec3 p = iOffset + uCamRight * position.x + vec3(0.0, h * iData.y, 0.0) + bend * iData.y;
    vLamp = smoothstep(6.5, 0.0, distance(iOffset.xz, uPlayer.xz));
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;
const GRASS_FS = /* glsl */`
  varying float vH; varying float vShade; varying float vLamp;
  void main(){
    vec3 tip = mix(vec3(0.03, 0.2, 0.04), vec3(0.1, 0.46, 0.09), vShade);   // moonlit meadow green, as in the reference
    vec3 c = tip * mix(0.35, 1.0, smoothstep(0.0, 0.6, vH));
    c += vec3(0.09, 0.07, 0.03) * vLamp * vH;
    gl_FragColor = vec4(c, ${FLAG_RAW.toFixed(1)});
  }`;

const SPARK_VS = /* glsl */`
  attribute float aGlyph; attribute float aPhase; attribute vec3 aColor; attribute float aSize;
  uniform float uTime; uniform float uPx;
  varying float vGlyph; varying vec3 vColor; varying float vA;
  void main(){
    vec3 p = position;
    if (aPhase > 50.0) { float ph = aPhase - 50.0; p += vec3(sin(uTime * 0.5 + ph) * 0.8, sin(uTime * 0.9 + ph * 2.0) * 0.2, cos(uTime * 0.4 + ph * 1.3) * 0.8); }
    vA = aPhase > 99.0 ? 1.0 : 0.35 + 0.65 * max(0.0, sin(uTime * 2.0 + aPhase * 7.0));
    vGlyph = aGlyph; vColor = aColor;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_PointSize = uPx * aSize; gl_Position = projectionMatrix * mv;
  }`;
const SPARK_FS = /* glsl */`
  uniform sampler2D tAtlas; uniform vec2 uGrid; uniform float uAspect;
  varying float vGlyph; varying vec3 vColor; varying float vA;
  void main(){
    vec2 pc = gl_PointCoord; pc.x = (pc.x - 0.5) / uAspect + 0.5;   // keep glyph aspect inside the square point
    if (pc.x < 0.0 || pc.x > 1.0) discard;
    vec2 uv = vec2((vGlyph + pc.x) / uGrid.x, 1.0 - (1.0 + pc.y) / uGrid.y);
    float m = texture2D(tAtlas, uv).r;
    if (m < 0.35 || vA < 0.05) discard;
    gl_FragColor = vec4(vColor * vA, ${FLAG_RAW.toFixed(1)});
  }`;

export function buildWorld(w, scene, ascii, seed) {
  const R = rng(seed ^ 0x9e3779b9);
  const { MW, MH, t } = w;
  const tile = (x, y) => (x < 0 || y < 0 || x >= MW || y >= MH ? 'T' : t[y][x]);
  const out = { dispose: [], fires: [], sparks: null, grass: [], heights: null };
  const add = o => { scene.add(o); out.dispose.push(o); return o; };

  // ---- terrain heightfield: ponds sink below the water plane with soft organic banks
  const RES = 3, GW = MW * RES, GH = MH * RES;
  const heights = new Float32Array((GW + 1) * (GH + 1));
  for (let j = 0; j <= GH; j++) for (let i = 0; i <= GW; i++) {
    const x = i / RES, y = j / RES; let wsum = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const tx = Math.floor(x - 0.5 + dx * 0.6), ty = Math.floor(y - 0.5 + dy * 0.6);
      wsum += tile(tx, ty) === 'w' ? 1 : 0; n++;
    }
    const f = wsum / n + (Math.sin(x * 2.1 + y * 1.3) * Math.cos(y * 1.7 - x) * 0.12);
    heights[j * (GW + 1) + i] = -0.7 * THREE.MathUtils.smoothstep(f, 0.25, 0.75);
  }
  out.heights = heights;
  const groundH = (x, z) => {
    const fi = clampN(x * RES, 0, GW), fj = clampN(z * RES, 0, GH);
    const i = Math.min(GW - 1, Math.floor(fi)), j = Math.min(GH - 1, Math.floor(fj)), u = fi - i, v = fj - j;
    const a = heights[j * (GW + 1) + i], b = heights[j * (GW + 1) + i + 1], c = heights[(j + 1) * (GW + 1) + i], d = heights[(j + 1) * (GW + 1) + i + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  out.groundH = groundH;

  const gg = new THREE.PlaneGeometry(MW, MH, GW, GH); gg.rotateX(-Math.PI / 2); gg.translate(MW / 2, 0, MH / 2);
  const gp = gg.attributes.position, gcol = new Float32Array(gp.count * 3);
  for (let k = 0; k < gp.count; k++) {
    const x = gp.getX(k), z = gp.getZ(k), h = groundH(x, z); gp.setY(k, h);
    const c = tile(Math.floor(x), Math.floor(z));
    const path = c === 'd' ? 1 : 0, meadow = c === 'g' || c === 'm' ? 1 : 0, wet = Math.min(1, Math.max(0, -h * 3));
    gcol[k * 3] = (0.004 + meadow * 0.004 + path * 0.012) * (1 - wet); gcol[k * 3 + 1] = (0.004 + meadow * 0.022 + path * 0.007) * (1 - wet); gcol[k * 3 + 2] = (0.005 + meadow * 0.004 + path * 0.003) * (1 - wet);
  }
  gg.setAttribute('color', new THREE.BufferAttribute(gcol, 3));
  gg.computeVertexNormals();
  add(new THREE.Mesh(gg, flagged(new THREE.MeshBasicMaterial({ vertexColors: true }), FLAG_RAW)));

  // ---- water: a real mirror; its pixels go through the ASCII pass (flag 0.7)
  const WaterShader = {
    name: 'AsciiWater',
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, time: { value: 0 } },
    vertexShader: /* glsl */`
      uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
      void main(){ vUv = textureMatrix * vec4(position, 1.0); vW = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 color; uniform sampler2D tDiffuse; uniform float time; varying vec4 vUv; varying vec3 vW;
      void main(){
        vec2 rip = vec2(sin(vW.z * 3.1 + time * 1.7) + sin(vW.x * 1.3 + vW.z * 2.0 + time), cos(vW.x * 2.7 - time * 1.3)) * 0.01 * vUv.w;
        vec4 r = texture2DProj(tDiffuse, vUv + vec4(rip, 0.0, 0.0));
        gl_FragColor = vec4(color + r.rgb * 0.8, ${FLAG_WATER.toFixed(1)});
      }`,
  };
  const water = new Reflector(new THREE.PlaneGeometry(MW + 40, MH + 40), {
    shader: WaterShader, color: 0x010204,
    textureWidth: Math.round(innerWidth * 0.6), textureHeight: Math.round(innerHeight * 0.6),
  });
  const getRC = water.getReflectionCamera.bind(water);
  water.getReflectionCamera = cam => { const rc = getRC(cam); rc.layers.disable(GRASS_LAYER); return rc; };
  water.rotation.x = -Math.PI / 2; water.position.set(MW / 2, WATER_Y, MH / 2);
  add(water); out.water = water;

  // moon + stars live in the sky; with a camera looking down you only ever see them in the water
  const moonTex = canvasTex(256, 256, (g, W2) => {
    g.fillStyle = '#e8ecf4'; g.beginPath(); g.arc(128, 128, 126, 0, 7); g.fill();
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(90,100,120,${0.2 + Math.random() * 0.4})`; g.beginPath(); g.arc(Math.random() * W2, Math.random() * W2, 6 + Math.random() * 26, 0, 7); g.fill(); }
  });
  const moon = add(new THREE.Mesh(new THREE.CircleGeometry(38, 40), flagged(new THREE.MeshBasicMaterial({ map: moonTex }), FLAG_ASCII)));
  out.moon = moon;
  const starG = new THREE.BufferGeometry(), sp = [];
  for (let i = 0; i < 500; i++) sp.push(MW / 2 + (R() - 0.5) * 900, 260 + R() * 60, MH / 2 + (R() - 0.5) * 900);
  starG.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  add(new THREE.Points(starG, flagged(new THREE.PointsMaterial({ color: 0xc8d4ff, size: 2.2, sizeAttenuation: false }), FLAG_ASCII)));

  // ---- grass: instanced blades in chunks so off-screen chunks get frustum-culled
  const blade = new THREE.BufferGeometry();
  const bw = 0.0105;
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-bw, 0, 0, bw, 0, 0, -bw * 0.7, 0.5, 0, bw * 0.7, 0.5, 0, 0, 1, 0], 3));
  blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  const grassMat = new THREE.ShaderMaterial({
    vertexShader: GRASS_VS, fragmentShader: GRASS_FS, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uPlayer: { value: new THREE.Vector3() }, uCamRight: { value: new THREE.Vector3(1, 0, 0) } },
  });
  out.grassMat = grassMat;
  const DENS = { g: 72, m: 40, d: 14, T: 14, c: 26 }, CH = 12;
  const near = (x, y, c) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (tile(x + dx, y + dy) === c) return true; return false; };
  for (let cy = 0; cy < MH; cy += CH) for (let cx = 0; cx < MW; cx += CH) {
    const off = [], dat = [];
    for (let y = cy; y < Math.min(MH, cy + CH); y++) for (let x = cx; x < Math.min(MW, cx + CH); x++) {
      const c = t[y][x]; let n = DENS[c] || 0;
      if (c === 'g' && near(x, y, 'W')) n *= 0.5;
      for (let k = 0; k < n; k++) {
        const px = x + R(), pz = y + R(), h = groundH(px, pz);
        if (h < WATER_Y + 0.08) continue;
        off.push(px, h, pz);
        dat.push(R() * 6.283, 0.24 + R() * 0.18, 0.04 + R() * 0.22, R());
      }
    }
    if (!off.length) continue;
    const ig = new THREE.InstancedBufferGeometry();
    ig.index = blade.index; ig.setAttribute('position', blade.attributes.position);
    ig.setAttribute('iOffset', new THREE.InstancedBufferAttribute(new Float32Array(off), 3));
    ig.setAttribute('iData', new THREE.InstancedBufferAttribute(new Float32Array(dat), 4));
    ig.instanceCount = off.length / 3;
    ig.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx + CH / 2, 0.3, cy + CH / 2), CH * 0.75);
    const m = new THREE.Mesh(ig, grassMat); m.layers.set(GRASS_LAYER);
    add(m); out.grass.push(m);
  }

  // ---- sparkles over the grass (the white * o . glyphs), some drift like fireflies
  const si = c => SPECIALS.indexOf(c);
  const sPos = [], sGl = [], sPh = [], sCol = [], sSz = [];
  for (let i = 0; i < 3200; i++) {   // small dew dots and rings (fine glyphs), like the reference meadow
    const x = 2 + R() * (MW - 4), z = 2 + R() * (MH - 4), c = tile(Math.floor(x), Math.floor(z));
    if (c !== 'g' && c !== 'm') continue;
    const h = groundH(x, z); if (h < WATER_Y + 0.1) continue;
    const fly = R() < 0.12;
    sPos.push(x, h + 0.35 + R() * 0.3, z);
    const r = R(); sGl.push(si(r < 0.55 ? '.' : r < 0.9 ? 'o' : '*'));
    sPh.push(fly ? 50 + R() * 40 : R() * 40);
    if (fly) sCol.push(0.7, 1.3, 0.6); else { const v = 0.7 + R() * 0.4; sCol.push(v, v, v * 1.02); }
    sSz.push(fly ? 1.3 : 1.0 + R() * 0.3);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
  sg.setAttribute('aGlyph', new THREE.Float32BufferAttribute(sGl, 1));
  sg.setAttribute('aPhase', new THREE.Float32BufferAttribute(sPh, 1));
  sg.setAttribute('aColor', new THREE.Float32BufferAttribute(sCol, 3));
  sg.setAttribute('aSize', new THREE.Float32BufferAttribute(sSz, 1));
  out.sparkMat = new THREE.ShaderMaterial({
    vertexShader: SPARK_VS, fragmentShader: SPARK_FS,
    uniforms: { uTime: { value: 0 }, uPx: { value: 14 }, tAtlas: { value: null }, uGrid: { value: new THREE.Vector2(1, 2) }, uAspect: { value: 0.58 } },
  });
  const sparks = new THREE.Points(sg, out.sparkMat); sparks.layers.set(GRASS_LAYER); sparks.frustumCulled = false;
  add(sparks);

  // ---- trees: trunk + three lumpy canopy blobs, instanced
  const trees = w.trees;
  const trunkM = flagged(new THREE.MeshLambertMaterial({ color: 0x6b4a32 }), FLAG_ASCII);
  const leafM = flagged(new THREE.MeshLambertMaterial({ color: 0xffffff }), FLAG_ASCII, true);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.16, 1.4, 6), trunkM, trees.length);
  const blobGeo = new THREE.IcosahedronGeometry(1, 1);
  { const p = blobGeo.attributes.position; for (let k = 0; k < p.count; k++) { const s = 0.85 + Math.random() * 0.3; p.setXYZ(k, p.getX(k) * s, p.getY(k) * s, p.getZ(k) * s); } blobGeo.computeVertexNormals(); }
  const leaves = new THREE.InstancedMesh(blobGeo, leafM, trees.length * 3);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), col = new THREE.Color();
  trees.forEach((tr, i) => {
    const r = tr.r, h = 1.5 + r * 0.4;
    m4.compose(pos.set(tr.x, 0.7, tr.y), q.identity(), sc.set(1, 1, 1)); trunks.setMatrixAt(i, m4);
    for (let k = 0; k < 3; k++) {
      const a = R() * 6.28, d = k === 0 ? 0 : r * 0.38, s = r * (k === 0 ? 0.62 : 0.42);
      q.setFromEuler(new THREE.Euler(R(), R() * 6, R()));
      m4.compose(pos.set(tr.x + Math.cos(a) * d, h + k * 0.25, tr.y + Math.sin(a) * d), q, sc.set(s, s * 0.85, s));
      leaves.setMatrixAt(i * 3 + k, m4);
      col.setHSL(0.3 + tr.hue * 0.12, 0.45 + R() * 0.2, 0.22 + R() * 0.12); leaves.setColorAt(i * 3 + k, col);
    }
  });
  add(trunks); add(leaves);

  // ---- walls: castle border tall with crenellations, ruins shorter
  const wallSide = flagged(new THREE.MeshLambertMaterial({ map: stoneTex(), color: 0xb8c0d8 }), FLAG_ASCII, true);
  const wallTop = flagged(new THREE.MeshLambertMaterial({ color: 0xc8d0e4, emissive: 0x181c28 }), FLAG_ASCII, true);
  const wallM = [wallSide, wallSide, wallTop, wallSide, wallSide, wallSide];   // box groups: +x -x +y -y +z -z
  const cs = w.castle, wallTiles = [];
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (t[y][x] === 'W') wallTiles.push([x, y]);
  const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), wallM, wallTiles.length * 2);
  let wi = 0;
  for (const [x, y] of wallTiles) {
    const inCastle = x >= cs.x && x < cs.x + cs.w && y >= cs.y && y < cs.y + cs.h;
    const border = inCastle && (x === cs.x || y === cs.y || x === cs.x + cs.w - 1 || y === cs.y + cs.h - 1);
    const h = border ? 2.0 : inCastle ? 2.4 : 0.7 + ((x * 7 + y * 13) % 5) * 0.26;
    m4.compose(pos.set(x + 0.5, h / 2, y + 0.5), q.identity(), sc.set(1, h, 1)); walls.setMatrixAt(wi++, m4);
    if (border && (x + y) % 2 === 0) { m4.compose(pos.set(x + 0.5, h + 0.25, y + 0.5), q, sc.set(0.7, 0.5, 0.7)); walls.setMatrixAt(wi++, m4); }
  }
  walls.count = wi; add(walls);
  // courtyard has no floor mesh: dark ground + grass reads better than a full-screen glyph carpet

  // ---- bridges: plank decks over the water
  const plankM = flagged(new THREE.MeshLambertMaterial({ map: woodTex(), color: 0xc08050 }), FLAG_ASCII);
  const bridgeTiles = []; for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (t[y][x] === 'b') bridgeTiles.push([x, y]);
  if (bridgeTiles.length) {
    const planks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.12, 1), plankM, bridgeTiles.length);
    bridgeTiles.forEach(([x, y], i) => { m4.compose(pos.set(x + 0.5, 0.02, y + 0.5), q.identity(), sc.set(1, 1, 1)); planks.setMatrixAt(i, m4); });
    add(planks);
  }

  // ---- decor: bright bushes, pale boulders, crate stacks (pure visuals, like the video's props)
  const decor = [];
  for (let i = 0; i < 900 && decor.length < 110; i++) {
    const x = 3 + Math.floor(R() * (MW - 6)), y = 3 + Math.floor(R() * (MH - 6));
    if (t[y][x] !== 'g' || near(x, y, 'd') || near(x, y, 'w') || Math.hypot(x - w.start.x, y - w.start.y) < 5) continue;
    decor.push({ x: x + R(), y: y + R(), k: R() < 0.62 ? 'bush' : 'rock', s: 0.5 + R() * 0.7 });
  }
  const bushes = decor.filter(d => d.k === 'bush'), rocks = decor.filter(d => d.k === 'rock');
  const bushM = flagged(new THREE.MeshLambertMaterial({ color: 0xffffff }), FLAG_ASCII, true);
  const bushI = new THREE.InstancedMesh(blobGeo, bushM, bushes.length * 2);
  bushes.forEach((b, i) => {
    for (let k = 0; k < 2; k++) {
      q.setFromEuler(new THREE.Euler(R(), R() * 6, R()));
      m4.compose(pos.set(b.x + (k ? 0.3 : 0), 0.35 * b.s, b.y + (k ? 0.2 : 0)), q, sc.set(b.s * (k ? 0.6 : 0.8), b.s * 0.6, b.s * (k ? 0.6 : 0.8)));
      bushI.setMatrixAt(i * 2 + k, m4);
      col.setHSL(0.33 + R() * 0.05, 0.5, 0.24 + R() * 0.1); bushI.setColorAt(i * 2 + k, col);
    }
  });
  add(bushI);
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockI = new THREE.InstancedMesh(rockGeo, flagged(new THREE.MeshLambertMaterial({ color: 0xffffff }), FLAG_ASCII), rocks.length);
  rocks.forEach((r, i) => {
    q.setFromEuler(new THREE.Euler(R() * 3, R() * 6, R() * 3));
    m4.compose(pos.set(r.x, 0.2 * r.s, r.y), q, sc.set(r.s * 0.8, r.s * 0.55, r.s * 0.7)); rockI.setMatrixAt(i, m4);
    const v = 0.55 + R() * 0.35; rockI.setColorAt(i, col.setRGB(v, v, v * 1.08));
  });
  add(rockI);
  const crateM = flagged(new THREE.MeshLambertMaterial({ map: woodTex(), color: 0xe09050 }), FLAG_ASCII);
  const crateSpots = [...w.camps.map(c => [c.x + 2.2, c.y - 1.4]), [w.gate.x - 3.5, w.gate.y + 2.2], [w.gate.x + 3.8, w.gate.y + 2.4]];
  const crates = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), crateM, crateSpots.length * 3);
  let ci = 0;
  for (const [x, y] of crateSpots) {
    if (tile(Math.floor(x), Math.floor(y)) !== 'g' && tile(Math.floor(x), Math.floor(y)) !== 'd') continue;
    for (const [dx, dy, dh] of [[0, 0, 0.35], [0.75, 0.1, 0.35], [0.35, 0.05, 1.05]]) {
      q.setFromEuler(new THREE.Euler(0, R() * 0.4, 0)); m4.compose(pos.set(x + dx, dh, y + dy), q, sc.set(1, 1, 1)); crates.setMatrixAt(ci++, m4);
    }
  }
  crates.count = ci; add(crates);

  // ---- campfires and torches
  const logM = lam(0x5a3a22), postM = lam(0x4a3626);
  const flameOuter = glow(0xff7a20), flameInner = glow(0xffe28a);
  for (const f of w.fires) {
    const g = new THREE.Group(); g.position.set(f.x, 0, f.y);
    const flame = new THREE.Group();
    if (f.kind === 'fire') {
      for (let k = 0; k < 4; k++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 6), logM); l.rotation.set(Math.PI / 2, 0, (k / 4) * Math.PI); l.position.y = 0.08; g.add(l); }
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.5, 6), flameInner); inner.position.y = -0.08;
      flame.add(new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.8, 7), flameOuter), inner);
      flame.position.y = 0.45;
    } else {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.3, 6), postM); post.position.y = 0.65; g.add(post);
      flame.add(new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.35, 6), flameOuter));
      flame.position.y = 1.45;
      if (tile(Math.floor(f.x), Math.floor(f.y)) === 'W') g.position.y = 3;
    }
    g.add(flame); add(g);
    out.fires.push({ ...f, flame, y3: g.position.y + flame.position.y });
  }
  return out;
}
const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);
