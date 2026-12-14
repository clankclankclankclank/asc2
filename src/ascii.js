// Deferred ASCII renderer.
// The 3D scene is drawn into sceneRT; every material writes a flag into alpha:
//   1.0 = fine ASCII (characters, fx: half-size glyphs), 0.75 = ASCII object, 0.5 = water (ASCII + navy bg), 0.0 = raw pixels.
// Pass 1 (one fragment per cell) averages the cell, picks a glyph code and a tint.
// Pass 2 (per pixel) stamps the glyph from a font atlas, or shows the raw pixel.
import * as THREE from 'three';

export const FLAG_FINE = 1.0, FLAG_ASCII = 0.75, FLAG_WATER = 0.5, FLAG_RAW = 0.0;

const RAMP_CANDIDATES = ".'`,:;-~=+*!?ilrcvxznuoaesmwqpdbkhgyOQ0Z8%&#$@MNWB";
export const SPECIALS = "-|/\\()_~*o.+";

const QUAD_VS = /* glsl */`void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COMMON = /* glsl */`
  vec3 toS(vec3 c){ return pow(max(c, 0.0), vec3(1.0/2.2)); }
  float lum(vec3 s){ return dot(s, vec3(0.299, 0.587, 0.114)); }
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;

const CELL_FS = /* glsl */`
  uniform sampler2D tScene; uniform vec2 res; uniform vec2 cell; uniform float rampN; uniform float time;
  ${COMMON}
  // which samples this pass owns: FINE pass = fine flag only; coarse pass = ascii + water (fine excluded)
  float own(float a){
  #ifdef FINE
    return step(0.9, a);
  #else
    return step(0.3, a) - step(0.9, a);
  #endif
  }
  float cl(vec2 cid){
    vec4 s = texture2D(tScene, (cid + 0.5) * cell / res);
    return own(s.a) > 0.5 ? lum(toS(s.rgb)) : 0.0;
  }
  float ownAt(vec2 cid){ return own(texture2D(tScene, (cid + 0.5) * cell / res).a); }
  void main(){
    vec2 cid = floor(gl_FragCoord.xy);
    vec3 acc = vec3(0.0); float nA = 0.0, nW = 0.0;
    for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) {
      vec4 s = texture2D(tScene, (cid * cell + cell * (vec2(float(i), float(j)) + 0.5) / 3.0) / res);
    #ifdef FINE
      float a = step(0.9, s.a), w = 0.0;
    #else
      float a = step(0.62, s.a) - step(0.9, s.a), w = step(0.3, s.a) - step(0.62, s.a);
    #endif
      nA += a; nW += w; acc += s.rgb * (a + w);
    }
    float n = nA + nW;
    if (n < 4.0) { gl_FragColor = vec4(0.0); return; }           // mostly raw: show raw pixels
    vec3 s = toS(acc / n); float l = lum(s);
    vec3 tint = s / max(max(s.r, max(s.g, s.b)), 1e-3) * mix(0.45, 1.0, clamp(l * 2.6, 0.0, 1.0));
    float code = 0.0;
  #ifdef FINE
    // silhouette cells get one step brighter (Astra's trick): figures read as crisp outlined shapes
    float edge = 1.0 - min(min(ownAt(cid + vec2(1, 0)), ownAt(cid - vec2(1, 0))), min(ownAt(cid + vec2(0, 1)), ownAt(cid - vec2(0, 1))));
    l += edge * 0.12; tint *= 1.0 + edge * 0.35;
  #endif

    // thin bright lines become directional glyphs: - | / \\ ( )
    float lU = cl(cid + vec2(0, 1)), lD = cl(cid + vec2(0, -1)), lL = cl(cid + vec2(-1, 0)), lR = cl(cid + vec2(1, 0));
    float lUL = cl(cid + vec2(-1, 1)), lUR = cl(cid + vec2(1, 1)), lDL = cl(cid + vec2(-1, -1)), lDR = cl(cid + vec2(1, -1));
    float sV = min(lU, lD) - max(lL, lR), sH = min(lL, lR) - max(lU, lD);
    float sB = min(lUL, lDR) - max(lUR, lDL), sF = min(lUR, lDL) - max(lUL, lDR);
    float best = max(max(sV, sH), max(sB, sF));
    #ifdef FINE
    float lineT = 0.16;
  #else
    float lineT = 0.05;
  #endif
    if (best > lineT && l > 0.1) {
      if (best == sV) { float cv = (lUR + lDR) - (lUL + lDL); code = cv > 0.08 ? 104.0 : cv < -0.08 ? 105.0 : 101.0; }
      else if (best == sH) code = 100.0;
      else if (best == sB) code = 103.0;
      else code = 102.0;
    } else if (nW > nA && l < 0.07) {
      // empty water: faint drifting dash rows
      float dir = mod(cid.y, 4.0) < 2.0 ? 1.0 : -1.0;
      float hh = hash(vec2(floor(cid.x / 2.0 + time * 0.6 * dir), cid.y));
      if (mod(cid.y, 2.0) < 1.0 && hh < 0.78) {
        code = hh < 0.12 ? 107.0 : 100.0; tint = vec3(0.16, 0.2, 0.36) * (0.7 + 0.5 * hash(cid + 3.1));
      }
    } else if (l > 0.025) {
      #ifdef FINE
      float idx = floor(clamp(pow(l * 1.15, 0.9), 0.0, 0.999) * rampN);   // full ramp: shading reads as density
    #else
      float idx = floor(mix(0.35, 0.999, clamp(1.0 - exp(-l * 3.2), 0.0, 1.0)) * rampN + (hash(cid) - 0.5) * 1.5);
    #endif
      code = 1.0 + clamp(idx, 0.0, rampN - 1.0);
    }
    gl_FragColor = vec4(tint, code / 255.0);
  }
`;

const FINAL_FS = /* glsl */`
  uniform sampler2D tScene, tCells, tAtlas, tFCells, tFAtlas; uniform vec2 res, cell, cells, atlasGrid, fcell, fcells, fatlasGrid;
  ${COMMON}
  void main(){
    vec2 f = gl_FragCoord.xy;
    vec4 sc = texture2D(tScene, f / res);
    vec3 bg = (sc.a > 0.3 && sc.a < 0.62) ? vec3(0.03, 0.035, 0.07) : vec3(0.0);
    // fine layer first: characters, enemies, projectiles
    vec2 fid = floor(f / fcell), floc = fract(f / fcell);
    vec4 fc = texture2D(tFCells, (fid + 0.5) / fcells);
    float fcode = floor(fc.a * 255.0 + 0.5);
    if (fcode > 0.5) {
      float row = fcode >= 100.0 ? 1.0 : 0.0, col = fcode >= 100.0 ? fcode - 100.0 : fcode - 1.0;
      float m = texture2D(tFAtlas, vec2((col + floc.x) / fatlasGrid.x, 1.0 - (row + 1.0 - floc.y) / fatlasGrid.y)).r;
      gl_FragColor = vec4(mix(bg, fc.rgb, m), 1.0); return;
    }
    if (sc.a > 0.9) { gl_FragColor = vec4(bg, 1.0); return; }
    vec2 cid = floor(f / cell), loc = fract(f / cell);
    vec4 c = texture2D(tCells, (cid + 0.5) / cells);
    float code = floor(c.a * 255.0 + 0.5);
    if (code < 0.5) { gl_FragColor = vec4(sc.a < 0.3 ? toS(sc.rgb) : bg, 1.0); return; }
    float row = code >= 100.0 ? 1.0 : 0.0, col = code >= 100.0 ? code - 100.0 : code - 1.0;
    vec2 uv = vec2((col + loc.x) / atlasGrid.x, 1.0 - (row + 1.0 - loc.y) / atlasGrid.y);
    float m = texture2D(tAtlas, uv).r;
    gl_FragColor = vec4(mix(bg, c.rgb, m), 1.0);
  }
`;

// the fine layer (characters) uses a short classic ramp so bodies read as = - : rows with # @ highlights, like the reference
const FINE_RAMP = ".:-=+*#%@";
function buildAtlas(cw, ch, chars = RAMP_CANDIDATES) {
  const font = `${Math.round(ch * 0.74)}px Menlo, "DejaVu Sans Mono", Consolas, monospace`;
  const m = document.createElement('canvas'); m.width = cw; m.height = ch;
  const mc = m.getContext('2d', { willReadFrequently: true });
  mc.font = font; mc.textAlign = 'center'; mc.textBaseline = 'middle'; mc.fillStyle = '#fff';
  const cov = [...chars].map(c => {
    mc.clearRect(0, 0, cw, ch); mc.fillText(c, cw / 2, ch / 2);
    const d = mc.getImageData(0, 0, cw, ch).data; let s = 0;
    for (let i = 3; i < d.length; i += 4) s += d[i];
    return { c, s };
  });
  const ramp = cov.sort((a, b) => a.s - b.s).map(o => o.c);
  const cols = Math.max(ramp.length, SPECIALS.length);
  const cv = document.createElement('canvas'); cv.width = cols * cw; cv.height = ch * 2;
  const g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height);
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
  ramp.forEach((c, i) => g.fillText(c, i * cw + cw / 2, ch / 2));
  [...SPECIALS].forEach((c, i) => g.fillText(c, i * cw + cw / 2, ch + ch / 2));
  const tex = new THREE.CanvasTexture(cv);
  tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false;
  return { tex, rampN: ramp.length, cols, ramp };
}

export class AsciiRenderer {
  constructor(renderer) {
    this.renderer = renderer;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.qscene = new THREE.Scene(); this.qscene.add(this.quad);
    this.cellCss = { w: 7, h: 12 };
  }
  setSize(w, h, dpr) {
    this.w = w; this.h = h; this.dpr = dpr;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    const cw = Math.max(3, Math.round(this.cellCss.w * dpr)), ch = Math.max(5, Math.round(this.cellCss.h * dpr));
    this.cw = cw; this.ch = ch;
    const cols = Math.ceil(W / cw), rows = Math.ceil(H / ch);
    const fcw = Math.max(3, Math.round(cw * 0.58)), fch = Math.max(5, Math.round(ch * 0.58));
    this.fcw = fcw; this.fch = fch;
    const fcols = Math.ceil(W / fcw), frows = Math.ceil(H / fch);
    this.sceneRT?.dispose(); this.cellRT?.dispose(); this.atlas?.tex.dispose(); this.fcellRT?.dispose(); this.fatlas?.tex.dispose();
    this.cellMat?.dispose(); this.fcellMat?.dispose(); this.finalMat?.dispose();
    this.fcellRT = new THREE.WebGLRenderTarget(fcols, frows, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.fatlas = buildAtlas(fcw, fch, FINE_RAMP);
    this.sceneRT = new THREE.WebGLRenderTarget(W, H, { samples: 4, type: THREE.HalfFloatType });
    this.cellRT = new THREE.WebGLRenderTarget(cols, rows, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.atlas = buildAtlas(cw, ch);
    this.cellMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VS, fragmentShader: CELL_FS, depthTest: false, depthWrite: false,
      uniforms: { tScene: { value: this.sceneRT.texture }, res: { value: new THREE.Vector2(W, H) }, cell: { value: new THREE.Vector2(cw, ch) },
        rampN: { value: this.atlas.rampN }, time: { value: 0 } },
    });
    this.fcellMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VS, fragmentShader: '#define FINE\n' + CELL_FS, depthTest: false, depthWrite: false,
      uniforms: { tScene: { value: this.sceneRT.texture }, res: { value: new THREE.Vector2(W, H) }, cell: { value: new THREE.Vector2(fcw, fch) },
        rampN: { value: this.fatlas.rampN }, time: { value: 0 } },
    });
    this.finalMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VS, fragmentShader: FINAL_FS, depthTest: false, depthWrite: false,
      uniforms: { tScene: { value: this.sceneRT.texture }, tCells: { value: this.cellRT.texture }, tAtlas: { value: this.atlas.tex },
        res: { value: new THREE.Vector2(W, H) }, cell: { value: new THREE.Vector2(cw, ch) }, cells: { value: new THREE.Vector2(cols, rows) },
        atlasGrid: { value: new THREE.Vector2(this.atlas.cols, 2) },
        tFCells: { value: this.fcellRT.texture }, tFAtlas: { value: this.fatlas.tex }, fcell: { value: new THREE.Vector2(fcw, fch) },
        fcells: { value: new THREE.Vector2(fcols, frows) }, fatlasGrid: { value: new THREE.Vector2(this.fatlas.cols, 2) } },
    });
  }
  render(scene, camera, time) {
    const r = this.renderer;
    r.setRenderTarget(this.sceneRT); r.clear(); r.render(scene, camera);
    this.cellMat.uniforms.time.value = time;
    this.quad.material = this.cellMat; r.setRenderTarget(this.cellRT); r.render(this.qscene, this.cam);
    this.quad.material = this.fcellMat; r.setRenderTarget(this.fcellRT); r.render(this.qscene, this.cam);
    this.quad.material = this.finalMat; r.setRenderTarget(null); r.render(this.qscene, this.cam);
  }
}

// Patch a built-in material so it writes the ASCII/water/raw flag into alpha.
// occlude: cut a clean hole (above knee height) through anything between the camera and the player.
export const occluderUniforms = { uCam: { value: new THREE.Vector3() }, uPlayer: { value: new THREE.Vector3() } };
export function flagged(mat, flag, occlude = false) {
  mat.onBeforeCompile = sh => {
    if (occlude) {
      Object.assign(sh.uniforms, occluderUniforms);
      sh.vertexShader = 'varying vec3 vWPos;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wpo = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpo = instanceMatrix * wpo;
        #endif
        vWPos = (modelMatrix * wpo).xyz;`);
      sh.fragmentShader = 'varying vec3 vWPos; uniform vec3 uCam; uniform vec3 uPlayer;\n' + sh.fragmentShader.replace('void main() {', `void main() {
        vec3 seg = uPlayer - uCam; float tt = clamp(dot(vWPos - uCam, seg) / dot(seg, seg), 0.0, 1.0);
        float dd = length(vWPos - (uCam + seg * tt));
        if (tt < 0.94 && dd < 0.78 && vWPos.y > 0.35) discard;`);
    }
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n gl_FragColor.a = ${flag.toFixed(2)};`);
  };
  mat.customProgramCacheKey = () => `flag${flag}${occlude}`;
  return mat;
}
