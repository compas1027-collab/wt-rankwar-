// ===== 人間型モデル（骨格・顔・髪・指・LOD・二人骨IK） =====
// 外部アセットは使わず、すべて手続き生成。
// アニメ調（ワールドトリガーのアニメゲーム風）に見えるよう、
// トゥーン（セル）シェーディング＋反転ハル輪郭線＋リムライト＋肌影の赤みで構成する。
import * as THREE from 'three';
import { DEFAULT_LOOK } from './config.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- トゥーン用グラデーションマップ（多段ステップ） ----------
export function animeGradientMap(stops) {
  const n = stops.length;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const c = Math.round(clamp(stops[i], 0, 1) * 255);
    data[i * 4] = c; data[i * 4 + 1] = c; data[i * 4 + 2] = c; data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter; tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
}
// くっきりした4段セル（暗部を少し持ち上げ、アニメの影色を残す）
export const TOON_GRAD_CLOTH = animeGradientMap([0.34, 0.56, 0.80, 1.0]);
export const TOON_GRAD_SKIN = animeGradientMap([0.50, 0.68, 0.87, 1.0]);
export const TOON_GRAD_HAIR = animeGradientMap([0.40, 0.62, 0.84, 1.0]);

// MeshToonMaterial に「影の色味（肌は赤み・服は青み）」「リムライト」「トリオン発光の増幅」を足す
export function animeToonPatch(mat, { key = 'a', rim = 0.45, rimColor = 0xbfe2ff, shadowTint = [0.82, 0.87, 1.08], shadow = 0.5 } = {}) {
  const u = {
    uRimColor: { value: new THREE.Color(rimColor) },
    uRimStrength: { value: rim },
    uShadowTint: { value: new THREE.Color(shadowTint[0], shadowTint[1], shadowTint[2]) },
    uShadowStrength: { value: shadow },
  };
  mat.userData.animeU = u;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = shader.fragmentShader
      .replace('#define TOON', '#define TOON\nuniform vec3 uRimColor; uniform float uRimStrength; uniform vec3 uShadowTint; uniform float uShadowStrength;')
      .replace('#include <opaque_fragment>', `
        {
          vec3 aN = normalize(vNormal);
          vec3 aL = normalize(directionalLights[0].direction);
          float aNdl = dot(aN, aL);
          float aLit = smoothstep(-0.10, 0.22, aNdl);
          // 影側の色味（肌は赤みを残す／服は青紫の影）
          outgoingLight *= mix(vec3(1.0), mix(uShadowTint, vec3(1.0), aLit), uShadowStrength);
          // 輪郭のリムライト（アニメのエッジ光）
          vec3 aV = normalize(vViewPosition);
          float aRim = pow(1.0 - clamp(dot(aN, aV), 0.0, 1.0), 3.0);
          aRim *= mix(0.25, 1.0, aLit);
          outgoingLight += uRimColor * (aRim * uRimStrength);
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'anime-toon-' + key;
  return mat;
}

export function createAnimeToonMaterial(opt = {}) {
  const m = new THREE.MeshToonMaterial({
    color: opt.color !== undefined ? opt.color : 0xffffff,
    vertexColors: !!opt.vertexColors,
    gradientMap: opt.gradientMap || TOON_GRAD_CLOTH,
  });
  return animeToonPatch(m, opt);
}

// ---------- 共有マテリアル（全キャラ共通・頂点カラーで色分け） ----------
// 顔はアニメ調のまま、体型・服の質感・光の当たり方は背景と同じ PBR（物理ベース）の陰影にする。
const MAT = {
  cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.55 }),
  leather: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.06, envMapIntensity: 0.7 }),
  // 顔（肌）はアニメ調の明るいセル陰影のまま。服・装備は PBR で背景の光になじませる
  skin: animeToonPatch(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: TOON_GRAD_SKIN }), {
    key: 'skin', rim: 0.24, rimColor: 0xffe4cc, shadowTint: [1.00, 0.76, 0.70], shadow: 0.72,
  }),
  hair: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.05, envMapIntensity: 0.7 }),
  // 目は陰影を付けずくっきり見せる（アニメ顔）
  eye: new THREE.MeshBasicMaterial({ vertexColors: true }),
};
MAT.cloth.userData.outline = 'cloth';
MAT.leather.userData.outline = 'cloth';
MAT.skin.userData.outline = 'skin';
MAT.hair.userData.outline = 'hair';

// 反転ハル輪郭線（キャラの色に合わせた濃色）
const OUTLINE = {
  cloth: new THREE.MeshBasicMaterial({ color: 0x232733, side: THREE.BackSide }),
  skin: new THREE.MeshBasicMaterial({ color: 0x7a4a3a, side: THREE.BackSide }),
  hair: new THREE.MeshBasicMaterial({ color: 0x1a1411, side: THREE.BackSide }),
};

// 頂点を滑らかな法線方向へ膨らませた輪郭用ジオメトリ（重複頂点は法線を平均して割れを防ぐ）
function inflateGeometry(src, thickness) {
  const g = src.clone();
  const pos = g.attributes.position, nor = g.attributes.normal;
  const weld = new Map();
  const keys = new Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 2000)},${Math.round(pos.getY(i) * 2000)},${Math.round(pos.getZ(i) * 2000)}`;
    keys[i] = k;
    let n = weld.get(k);
    if (!n) { n = new THREE.Vector3(); weld.set(k, n); }
    n.x += nor.getX(i); n.y += nor.getY(i); n.z += nor.getZ(i);
  }
  for (const n of weld.values()) { if (n.lengthSq() < 1e-10) n.set(0, 1, 0); else n.normalize(); }
  for (let i = 0; i < pos.count; i++) {
    const n = weld.get(keys[i]);
    pos.setXYZ(i, pos.getX(i) + n.x * thickness, pos.getY(i) + n.y * thickness, pos.getZ(i) + n.z * thickness);
  }
  pos.needsUpdate = true;
  g.computeBoundingSphere();
  return g;
}

// ---------- ジオメトリ合成（頂点カラー付き） ----------
class GeoBuilder {
  constructor() { this.p = []; this.n = []; this.c = []; }
  add(geo, m4, color) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const pos = g.attributes.position, nor = g.attributes.normal;
    const nm = new THREE.Matrix3().getNormalMatrix(m4);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m4); this.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(nor, i).applyMatrix3(nm); v.normalize(); this.n.push(v.x, v.y, v.z);
      this.c.push(color.r, color.g, color.b);
    }
    if (g !== geo) g.dispose();
    return this;
  }
  get empty() { return this.p.length === 0; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

const TMP_Q = new THREE.Quaternion(), TMP_E = new THREE.Euler();

// ---------- 毎フレーム使う作業用（GCを出さないため共有） ----------
const _hv1 = new THREE.Vector3(), _hv2 = new THREE.Vector3(), _hv3 = new THREE.Vector3();
const _hv4 = new THREE.Vector3(), _hv5 = new THREE.Vector3(), _hvG = new THREE.Vector3(), _hvG2 = new THREE.Vector3();
const _hq1 = new THREE.Quaternion(), _hq2 = new THREE.Quaternion(), _hq3 = new THREE.Quaternion();
const _hq4 = new THREE.Quaternion(), _hqHand = new THREE.Quaternion(), _hqW = new THREE.Quaternion();
const _hqBailL = new THREE.Quaternion(), _hqBailR = new THREE.Quaternion();
const _hmB = new THREE.Matrix4(), _hmC = new THREE.Matrix4();
const _he1 = new THREE.Euler();
const DOWN_AXIS = new THREE.Vector3(0, -1, 0);
const POLE_R = new THREE.Vector3(-0.45, -1, -0.18).normalize();
const POLE_L = new THREE.Vector3(0.45, -1, -0.15).normalize();
const POLE_L_GUARD = new THREE.Vector3(0.4, -1, -0.2).normalize();
const HAND_BASIS_M = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, -1, 0));
const HAND_BASIS = new THREE.Quaternion().setFromRotationMatrix(HAND_BASIS_M);
// 武器の持ち位置（エイム無し＝腰だめ／エイム＝頬付け）
const CARRY = { x: -0.115, y: 1.02, z: 0.20, pitch: -0.62, yaw: 0.34, roll: 0.1 };
const AIM_P = { x: -0.035, y: 1.30, z: 0.30, pitch: 0, yaw: 0.0, roll: 0.0 };
// ベイルアウト時の腕の投げ出し
_hqBailL.setFromEuler(new THREE.Euler(0.15, 0.0, 2.05));
_hqBailR.setFromEuler(new THREE.Euler(0.15, 0.0, -2.05));

function lp(o, p, v, k) { o[p] += (v - o[p]) * k; }
function M(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  TMP_E.set(rx, ry, rz); TMP_Q.setFromEuler(TMP_E);
  return new THREE.Matrix4().compose(V3(x, y, z), TMP_Q, V3(sx, sy, sz));
}

// 布のシワ：円柱を角度・高さでうねらせる
function fold(geo, amt = 0.035, freq = 3, vfreq = 11) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(x, z);
    const s = 1 + Math.sin(a * freq + y * vfreq) * amt + Math.sin(a * 2.0 - y * 4.0) * amt * 0.6;
    p.setXYZ(i, x * s, y, z * s);
  }
  geo.computeVertexNormals();
  return geo;
}

const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  sph: new THREE.SphereGeometry(1, 16, 12),
  sphHi: new THREE.SphereGeometry(1, 22, 16),
  eyeSph: new THREE.SphereGeometry(1, 10, 8),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14, 1),
  cone4: new THREE.ConeGeometry(1, 1, 4),
};

function cylGeo(rTop, rBot, h, seg = 14, folds = 0) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1);
  g.translate(0, -h / 2, 0);
  if (folds) fold(g, folds, 3, 9);
  return g;
}

// 丸い関節キャップ付きのカプセル状の手足（円柱＋玉の継ぎ目をなくす）
function limbGeo(rTop, rBot, len, seg = 16, folds = 0) {
  const pts = [];
  const cap = 4, shaft = 8;
  for (let i = 0; i <= cap; i++) {
    const a = (i / cap) * Math.PI / 2;
    pts.push(new THREE.Vector2(Math.max(0.0008, Math.sin(a) * rBot), -len - Math.cos(a) * rBot));
  }
  for (let i = 0; i <= shaft; i++) {
    const t = i / shaft;
    let r = rBot + (rTop - rBot) * t;
    if (folds) r *= 1 + Math.sin(t * Math.PI * 5.0 + 0.4) * folds * 0.45 + Math.sin(t * 11.0) * folds * 0.25;
    pts.push(new THREE.Vector2(Math.max(0.002, r), -len + len * t));
  }
  for (let i = 1; i <= cap; i++) {
    const a = (i / cap) * Math.PI / 2;
    pts.push(new THREE.Vector2(Math.max(0.0006, Math.cos(a) * rTop), Math.sin(a) * rTop));
  }
  const g = new THREE.LatheGeometry(pts, seg);
  g.computeVertexNormals();
  return g;
}
function addLimb(gb, col, len, rTop, rBot, zScale = 1, folds = 0) {
  const g = limbGeo(rTop, rBot, len, 16, folds);
  gb.add(g, M(0, 0, 0, 1, 1, zScale), col);
  g.dispose();
}

// ---------- 頭部（顎の細り・鼻・顎先・耳） ----------
function headGeo(skinCol) {
  const gb = new GeoBuilder();
  const g = new THREE.SphereGeometry(0.1, 26, 20);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y < 0) {
      const t = Math.min(1, -y / 0.1);
      const narrow = 1 - 0.48 * Math.pow(t, 1.45);       // 顎に向けて細く
      x *= narrow;
      z = z * (0.52 + 0.48 * narrow) + t * t * 0.018;     // 顎先を前へ
      if (y < -0.082) y = -0.082 - (y + 0.082) * 0.6;     // 顎下を少し短く
    } else if (z < 0) z *= 1.06;                          // 後頭部
    if (y > 0.05) x *= 1 - (y - 0.05) * 1.05;             // 頭頂を丸く
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  gb.add(g, M(0, 0.088, 0, 1.0, 1.15, 1.03), skinCol);
  g.dispose();
  // 顎先の丸み
  gb.add(GEO.sph, M(0, 0.047, 0.078, 0.032, 0.024, 0.024), skinCol);
  // 耳
  for (const sx of [-1, 1]) gb.add(GEO.sph, M(sx * 0.094, 0.086, -0.006, 0.012, 0.03, 0.02), skinCol);
  return gb;
}

// ---------- 顔（大きな瞳・虹彩グラデ・ハイライト・まつ毛・眉・口） ----------
function faceGeo(look) {
  const gb = new GeoBuilder();
  const hairC = new THREE.Color().setHex(look.hair);
  const white = new THREE.Color(0.95, 0.96, 0.99);
  const irisBase = new THREE.Color(0x2e5580).lerp(hairC, 0.30);
  const irisBright = irisBase.clone().lerp(new THREE.Color(0x9fe8ff), 0.50);
  const pupil = new THREE.Color(0.05, 0.055, 0.08);
  const lash = new THREE.Color(0.07, 0.055, 0.06);
  const brow = hairC.clone().multiplyScalar(0.55).lerp(new THREE.Color(0x2a2420), 0.4);
  const lip = new THREE.Color(0.50, 0.25, 0.25);

  for (const sx of [-1, 1]) {
    // 顔の曲面に沿うよう、目を少し外側へ向ける
    const eyeM = M(sx * 0.034, 0.0945, 0.0945, 1, 1, 1, 0, sx * 0.22, sx * -0.05);
    const add = (geo, color, lx, ly, lz, sx1, sy1, sz1, rx = 0, ry = 0, rz = 0) => {
      gb.add(geo, new THREE.Matrix4().multiplyMatrices(eyeM, M(lx, ly, lz, sx1, sy1, sz1, rx, ry, rz)), color);
    };
    // 白目
    add(GEO.eyeSph, white, 0, 0, 0, 0.0240, 0.0186, 0.0058);
    // 虹彩（外側）→ 下側の明るいグラデーション → 瞳孔
    add(GEO.eyeSph, irisBase, 0, -0.0005, 0.0042, 0.0128, 0.0140, 0.0032);
    add(GEO.eyeSph, irisBright, 0, -0.0052, 0.0060, 0.0084, 0.0074, 0.0022);
    add(GEO.eyeSph, pupil, 0, -0.0004, 0.0072, 0.0048, 0.0060, 0.0018);
    // ハイライト（左上の大きな光＋右下の小さな光）
    add(GEO.eyeSph, white, -0.0046, 0.0058, 0.0084, 0.0042, 0.0046, 0.0013);
    add(GEO.eyeSph, white, 0.0044, -0.0054, 0.0078, 0.0021, 0.0023, 0.0011);
    // 上まつ毛（太いアイライン＋目尻のはね）
    add(GEO.box, lash, 0, 0.0164, 0.0044, 0.039, 0.0054, 0.0075, -0.22, 0, sx * 0.10);
    add(GEO.box, lash, sx * 0.0222, 0.0180, 0.0024, 0.015, 0.0042, 0.0060, -0.15, 0, sx * 0.55);
    // 下まつ毛
    add(GEO.box, lash, 0, -0.0168, 0.0030, 0.022, 0.0022, 0.0050, 0, 0, sx * 0.04);
    // 眉
    add(GEO.box, brow, 0, 0.0345, 0.0032, 0.040, 0.0060, 0.0080, -0.10, 0, sx * 0.14);
  }
  // 鼻（影色の小さなマークだけ。輪郭線で鳥のくちばしに見えないように）
  gb.add(GEO.box, M(0, 0.072, 0.0995, 0.0060, 0.013, 0.0035, 0.2, 0, 0.30), new THREE.Color(0.26, 0.14, 0.11));
  // 口（やわらかな笑み）
  gb.add(GEO.box, M(0, 0.034, 0.0945, 0.022, 0.0040, 0.0065), lip);
  gb.add(GEO.box, M(-0.0145, 0.0358, 0.0925, 0.0085, 0.0030, 0.0058, 0, 0, -0.24), lip);
  gb.add(GEO.box, M(0.0145, 0.0358, 0.0925, 0.0085, 0.0030, 0.0058, 0, 0, 0.24), lip);
  return gb;
}

// ---------- 髪（束感のある前髪・サイド・後ろ髪・アホ毛・ツヤ） ----------
function hairGeo(look) {
  const gb = new GeoBuilder();
  const base = new THREE.Color().setHex(look.hair);
  const hi = base.clone().lerp(new THREE.Color(0xbfd4f2), 0.10);
  const dark = base.clone().multiplyScalar(0.62);
  const style = look.hairStyle | 0;
  // 頭頂のクラウン
  const crown = new THREE.SphereGeometry(0.107, 26, 12, 0, Math.PI * 2, 0, Math.PI * 0.36);
  gb.add(crown, M(0, 0.088, -0.004, 1.06, 1.17, 1.06), base);
  crown.dispose();
  // 側面・後頭部（顔の正面は空ける）
  const back = new THREE.SphereGeometry(0.108, 26, 16, Math.PI / 2 + 0.9, Math.PI * 2 - 1.8, 0, Math.PI * 0.72);
  gb.add(back, M(0, 0.088, -0.004, 1.06, 1.19, 1.08), base);
  back.dispose();
  // 後ろ髪のボリューム
  gb.add(GEO.sph, M(0, 0.056, -0.055, 0.092, 0.088, 0.058), base);
  // 後頭部の束（首元へ向かう毛束）
  for (let i = 0; i < 5; i++) {
    const f = (i / 4 - 0.5);
    gb.add(GEO.cone4, M(f * 0.13, 0.01, -0.072 + Math.abs(f) * 0.012, 0.034, 0.078, 0.03, Math.PI - 0.12, 0, f * 0.22), i % 2 ? dark : base);
  }
  // もみあげ（頬の横へ）
  for (const sx of [-1, 1]) {
    gb.add(GEO.box, M(sx * 0.091, 0.088, 0.002, 0.015, 0.064, 0.038, 0, 0, sx * 0.06), base);
    gb.add(GEO.cone4, M(sx * 0.089, 0.052, 0.03, 0.024, 0.092, 0.022, Math.PI - 0.06, 0, sx * 0.10), base);
  }
  // 前髪（額に沿って束を重ねる）
  const nBang = style === 2 ? 7 : 5;
  for (let i = 0; i < nBang; i++) {
    const f = (i / (nBang - 1)) - 0.5;
    const len = style === 2 ? 0.062 : (style === 1 ? 0.042 : 0.048);
    const w = style === 2 ? 0.03 : 0.036;
    const y = 0.170 - Math.abs(f) * 0.018 - (i % 2) * 0.005;
    const z = 0.095 - Math.abs(f) * 0.025;
    gb.add(GEO.cone4, M(f * 0.135, y - len * 0.38, z, w, len, 0.026, Math.PI - 0.26, 0, f * 1.0), i % 2 ? hi : base);
  }
  // 額の生え際の被さり（前髪の根元。前髪の後ろに控えめに）
  gb.add(GEO.sph, M(0, 0.170, 0.046, 0.097, 0.027, 0.04), base);
  if (style === 1) {
    // 逆立てた束（後ろへ流す）
    for (let i = 0; i < 7; i++) {
      const f = (i / 6) - 0.5;
      gb.add(GEO.cone4, M(f * 0.13, 0.196 - Math.abs(f) * 0.012, -0.004 - Math.abs(f) * 0.02, 0.032, 0.058 + (i % 2) * 0.018, 0.03, -0.5 + f * 0.4, 0, f * 0.75), i % 2 ? hi : base);
    }
  } else if (style === 2) {
    // 長め（後ろに流す）
    gb.add(GEO.sph, M(0, 0.018, -0.085, 0.088, 0.14, 0.048), base);
    for (const sx of [-1, 1]) {
      gb.add(GEO.cone4, M(sx * 0.083, 0.012, -0.058, 0.042, 0.24, 0.04, Math.PI - 0.06, 0, sx * 0.06), base);
      gb.add(GEO.cone4, M(sx * 0.04, -0.01, -0.092, 0.04, 0.2, 0.038, Math.PI - 0.02, 0, sx * 0.03), dark);
      gb.add(GEO.cone4, M(sx * 0.095, 0.045, 0.018, 0.028, 0.13, 0.026, Math.PI - 0.03, 0, sx * 0.10), base);
    }
  } else {
    // アホ毛
    gb.add(GEO.cone4, M(0.012, 0.224, 0.008, 0.015, 0.064, 0.013, 0.28, 0, -0.5), base);
  }
  // ハイライトの帯（ツヤベタ）
  gb.add(GEO.sph, M(-0.038, 0.158, 0.068, 0.03, 0.012, 0.015, 0, 0, 0.28), hi);
  gb.add(GEO.sph, M(0.04, 0.16, 0.062, 0.028, 0.011, 0.014, 0, 0, -0.28), hi);
  return gb;
}

// ---------- 手（指あり／ミトン） ----------
function handGeo(col, gloveCol, grip = true, accent = null) {
  const gb = new GeoBuilder();
  // 手のひら
  gb.add(GEO.box, M(0, -0.045, 0, 0.072, 0.085, 0.036), gloveCol);
  gb.add(GEO.sph, M(0, -0.006, 0, 0.036, 0.03, 0.019), gloveCol);
  // 甲のガード
  if (accent) gb.add(GEO.box, M(0, -0.032, 0.02, 0.062, 0.034, 0.012), accent);
  // 指4本（2関節）
  const fingers = [[-0.027, 0.088], [-0.009, 0.095], [0.009, 0.092], [0.026, 0.078]];
  for (let i = 0; i < 4; i++) {
    const [fx, len] = fingers[i];
    const curl = grip ? 1 : 0;
    const a1 = curl * -1.15, a2 = curl * -1.3;
    const p1 = M(fx, -0.086, 0.006, 0.017, len * 0.55, 0.017, a1, 0, 0);
    gb.add(GEO.box, p1, gloveCol);
    // 2節目
    const y2 = -0.086 - Math.cos(a1) * len * 0.55, z2 = 0.006 + Math.sin(-a1) * len * 0.55;
    gb.add(GEO.box, M(fx, y2, z2, 0.015, len * 0.45, 0.015, a1 + a2, 0, 0), gloveCol);
  }
  // 親指
  gb.add(GEO.box, M(-0.042, -0.05, 0.018, 0.02, 0.052, 0.02, grip ? -0.9 : -0.3, 0, grip ? 0.7 : 0.35), gloveCol);
  if (grip) gb.add(GEO.box, M(-0.03, -0.078, 0.033, 0.018, 0.03, 0.018, -1.5, 0, 0.9), gloveCol);
  return gb;
}

function mittenGeo(gloveCol) {
  const gb = new GeoBuilder();
  gb.add(GEO.box, M(0, -0.055, 0.004, 0.074, 0.1, 0.042), gloveCol);
  gb.add(GEO.sph, M(0, -0.1, 0.012, 0.036, 0.03, 0.024), gloveCol);
  return gb;
}

// ============================================================
export class Human {
  constructor(look, team) {
    this.look = { ...DEFAULT_LOOK, ...(look || {}) };
    this.team = team;
    this.root = new THREE.Group();
    this.J = {};
    this.meshes = [];
    this.lod0 = [];   // 近距離のみ（顔パーツ・指）
    this.lod1 = [];   // 中距離まで
    this.outlines = [];
    this.outlineEnabled = Human.outlineDefault;
    this.lod = 0;
    this._gait = Math.random() * 6.28;
    this.aimW = 0;
    this.crouchW = 0;
    this._wpos = V3(0, 1.1, 0.2);
    this._wrot = new THREE.Euler(-0.5, 0, 0, 'YXZ');
    this._tmp = new THREE.Vector3();
    this._q1 = new THREE.Quaternion();
    this._build();
    this._buildFar();
    this.lod = -1;
    this.setLOD(0);
  }

  _mesh(gb, mat, parent, lod = -1, noShadow = false, outline = 0) {
    if (gb.empty) return null;
    const geo = gb.build();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = mat !== MAT.eye && !noShadow;
    m.receiveShadow = mat !== MAT.eye;
    m.userData.noCast = noShadow || mat === MAT.eye;
    parent.add(m);
    this.meshes.push(m);
    if (lod === 0) this.lod0.push(m);
    if (lod === 1) this.lod1.push(m);
    const olMat = outline > 0 ? OUTLINE[mat.userData.outline] : null;
    if (olMat) {
      const og = inflateGeometry(geo, outline * 0.4);   // 輪郭線は細く
      const om = new THREE.Mesh(og, olMat);
      om.castShadow = false; om.receiveShadow = false;
      om.userData.isOutline = true;
      om.visible = this.outlineEnabled;
      parent.add(om);
      this.outlines.push({ mesh: om, lod });
    }
    return m;
  }

  _joint(parent, x, y, z) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }

  _build() {
    const L = this.look;
    const P = this.team;
    const prim = new THREE.Color(P.primary);
    const sec = new THREE.Color(P.secondary);
    const suit = prim.clone().lerp(new THREE.Color(0xffffff), 0.05);
    const suitDark = prim.clone().multiplyScalar(0.42).lerp(new THREE.Color(0x0d0f14), 0.5);
    const accent = sec.clone();
    const glow = sec.clone().lerp(new THREE.Color(0xffffff), 0.18).multiplyScalar(3.4);
    const pants = prim.clone().multiplyScalar(0.28).lerp(new THREE.Color(0x101318), 0.55);
    const dark = new THREE.Color(0x14161c);
    const boot = new THREE.Color(0x0e1015);
    const glove = new THREE.Color(0x1b1e25).lerp(prim, 0.18);
    const pad = sec.clone().multiplyScalar(0.62).lerp(new THREE.Color(0x16181e), 0.28);
    const skin = new THREE.Color().setHex(L.skin);
    const build = L.build || 1;
    const scl = L.height || 1;

    const root = this.root;
    root.scale.setScalar(scl);  // 身長差はルートの等倍スケールで（足元基準）
    const J = this.J;

    // ---- 骨盤 ----
    J.hips = this._joint(root, 0, 0.94, 0);
    const gbHip = new GeoBuilder();
    gbHip.add(GEO.cyl, M(0, 0.09 * build, 0, 0.132 * build, 0.19, 0.135 * build), pants);
    gbHip.add(GEO.sph, M(0, 0.085, 0, 0.138 * build, 0.11, 0.104 * build), pants);
    // ベルト
    gbHip.add(GEO.cyl, M(0, -0.03, 0, 0.143 * build, 0.055, 0.143 * build), dark);
    gbHip.add(GEO.box, M(0, -0.03, 0.1 * build, 0.055, 0.045, 0.022), accent);
    gbHip.add(GEO.box, M(0, -0.03, 0.113 * build, 0.026, 0.02, 0.01), glow);
    // 腰ポーチ
    for (const s of [-1, 1]) {
      gbHip.add(GEO.box, M(s * 0.148 * build, -0.02, 0.015, 0.04, 0.085, 0.078, 0, 0, s * 0.12), dark);
      gbHip.add(GEO.box, M(s * 0.168 * build, -0.02, 0.015, 0.01, 0.058, 0.052, 0, 0, s * 0.12), accent);
    }
    // 腰の装甲
    for (const s of [-1, 1]) gbHip.add(GEO.box, M(s * 0.128 * build, 0.012, 0.012, 0.048, 0.1, 0.135, 0, 0, s * 0.18), pad);
    // 後ろの短いコートテール
    gbHip.add(GEO.box, M(0, -0.055, -0.1 * build, 0.21 * build, 0.15, 0.028, 0.16, 0, 0), suitDark);
    gbHip.add(GEO.box, M(0, -0.126, -0.116 * build, 0.18 * build, 0.012, 0.032, 0.16, 0, 0), accent);
    this._mesh(gbHip, MAT.cloth, J.hips, -1, false, 0.012);

    // ---- 脊椎 ----
    J.spine = this._joint(J.hips, 0, 0.085, 0);
    const gbSpine = new GeoBuilder();
    // 腰のくびれを埋めるインナー（上半身とズボンの境目に隙間が見えないよう太めに重ねる）
    gbSpine.add(GEO.cyl, M(0, 0.075, 0, 0.128 * build, 0.15, 0.101 * build), suitDark);
    gbSpine.add(GEO.box, M(0, 0.08, 0.086 * build, 0.016, 0.1, 0.008), suit);
    this._mesh(gbSpine, MAT.cloth, J.spine, -1, false, 0.011);

    // ---- 胸 ----
    J.chest = this._joint(J.spine, 0, 0.14, 0);
    const gbChest = new GeoBuilder();
    const chestR = 0.148 * build;
    const cg = new THREE.CylinderGeometry(chestR * 1.1, chestR * 0.86, 0.30, 18, 2);
    cg.translate(0, 0.15, 0);
    fold(cg, 0.022, 3, 8);
    gbChest.add(cg, M(0, 0, 0, 1, 1, 0.72), suit);
    cg.dispose();
    // 胸板（切り替えしパネル）
    const panel = new THREE.CylinderGeometry(chestR * 1.15, chestR * 0.93, 0.2, 18, 1, true, -0.62, 1.24);
    panel.translate(0, 0.195, 0);
    gbChest.add(panel, M(0, 0, 0, 1, 1, 0.75), pad);
    panel.dispose();
    // 襟のVライン
    for (const s of [-1, 1]) gbChest.add(GEO.box, M(s * 0.045, 0.292, 0.086, 0.012, 0.11, 0.012, 0, 0, s * 0.42), accent);
    // 肩まわりの三角筋部
    for (const s of [-1, 1]) gbChest.add(GEO.sph, M(s * 0.147 * build, 0.275, 0, 0.074, 0.064, 0.064), suit);
    // 肩章（エポレット）
    for (const s of [-1, 1]) {
      gbChest.add(GEO.box, M(s * 0.152 * build, 0.327, 0, 0.1, 0.026, 0.09, 0, 0, s * -0.16), accent);
      gbChest.add(GEO.box, M(s * 0.152 * build, 0.342, 0.012, 0.056, 0.008, 0.032), glow);
    }
    // 首もと
    gbChest.add(GEO.cyl, M(0, 0.31, 0, 0.066 * build, 0.05, 0.06 * build), suitDark);
    // 立ち襟
    const collar = new THREE.CylinderGeometry(0.082 * build, 0.074 * build, 0.062, 16, 1, true);
    gbChest.add(collar, M(0, 0.328, 0, 1, 1, 0.86), suit);
    collar.dispose();
    gbChest.add(GEO.cyl, M(0, 0.356, 0, 0.083 * build, 0.013, 0.072 * build), accent);
    // 胸のトリオン発光ライン
    gbChest.add(GEO.box, M(0, 0.19, 0.112 * build, 0.011, 0.14, 0.007), glow);
    for (const s of [-1, 1]) {
      gbChest.add(GEO.box, M(s * 0.056, 0.235, 0.107 * build, 0.006, 0.1, 0.007, 0, 0, s * 0.24), glow);
      gbChest.add(GEO.box, M(s * 0.06, 0.14, 0.1 * build, 0.032, 0.11, 0.012, 0, 0, s * 0.48), accent);
    }
    // 胸バッジ（隊章の小さなプレート）
    gbChest.add(GEO.box, M(0.064 * build, 0.262, 0.106 * build, 0.052, 0.03, 0.008), accent);
    gbChest.add(GEO.box, M(0.064 * build, 0.262, 0.111 * build, 0.03, 0.012, 0.006), glow);
    // 背中の発光ライン
    gbChest.add(GEO.box, M(0, 0.125, -0.11 * build, 0.12, 0.008, 0.006), glow);
    gbChest.add(GEO.box, M(0, 0.095, -0.108 * build, 0.008, 0.06, 0.006), glow);
    this._mesh(gbChest, MAT.cloth, J.chest, -1, false, 0.012);

    // ---- 首 ----
    J.neck = this._joint(J.chest, 0, 0.30, 0);
    const gbNeck = new GeoBuilder();
    gbNeck.add(GEO.cyl, M(0, 0.075, 0.002, 0.052 * build, 0.09, 0.048 * build), skin);
    this._mesh(gbNeck, MAT.skin, J.neck, -1, false, 0.006);

    // ---- 頭 ----
    J.head = this._joint(J.neck, 0, 0.085, 0);
    // 頭は影の自己陰影（鼻の影など）で顔が汚れないよう castShadow を切る
    this._mesh(headGeo(skin), MAT.skin, J.head, -1, true, 0.0075);
    this._mesh(faceGeo(L), MAT.eye, J.head, 1);
    this._mesh(hairGeo(L), MAT.hair, J.head, -1, false, 0.0085);

    // ---- 腕 ----
    const armLen = 0.285, foreLen = 0.26;
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? 1 : -1;
      J['clav' + side] = this._joint(J.chest, s * 0.10 * build, 0.255, 0);
      J['arm' + side] = this._joint(J['clav' + side], s * 0.085 * build, 0, 0);
      const gbA = new GeoBuilder();
      // 肩の装甲
      gbA.add(GEO.sph, M(0, 0.012, 0, 0.064, 0.057, 0.062), pad);
      addLimb(gbA, suit, armLen, 0.055 * build, 0.042 * build, 0.95, 0.03);
      // 上腕のバンド・発光ライン
      gbA.add(GEO.box, M(s * 0.052 * build, -0.11, 0.0, 0.008, 0.085, 0.02), glow);
      gbA.add(GEO.cyl, M(0, -0.145, 0, 0.051 * build, 0.028, 0.049 * build), accent);
      gbA.add(GEO.cyl, M(0, -0.17, 0, 0.049 * build, 0.02, 0.047 * build), suitDark);
      this._mesh(gbA, MAT.cloth, J['arm' + side], -1, false, 0.011);

      J['elbow' + side] = this._joint(J['arm' + side], 0, -armLen, 0);
      const gbE = new GeoBuilder();
      addLimb(gbE, suit, foreLen, 0.042 * build, 0.033 * build, 0.95, 0.03);
      // 肘パッド
      gbE.add(GEO.sph, M(0, 0.002, 0, 0.047, 0.046, 0.047), pad);
      gbE.add(GEO.box, M(0, 0.006, 0.046, 0.022, 0.008, 0.008), glow);
      // 前腕：トリガー発光ブレスレット
      gbE.add(GEO.cyl, M(0, -foreLen + 0.088, 0, 0.039 * build, 0.022, 0.039 * build), dark);
      gbE.add(GEO.cyl, M(0, -foreLen + 0.08, 0, 0.0405 * build, 0.008, 0.0405 * build), glow);
      // 手首のグローブ
      gbE.add(GEO.cyl, M(0, -foreLen + 0.03, 0, 0.036 * build, 0.075, 0.036 * build), glove);
      this._mesh(gbE, MAT.cloth, J['elbow' + side], -1, false, 0.01);

      J['wrist' + side] = this._joint(J['elbow' + side], 0, -foreLen, 0);
      const gh = handGeo(glove, glove, true, accent);
      this._mesh(gh, MAT.leather, J['wrist' + side], 0, true, 0.007);
      const gm = mittenGeo(glove);
      const mitt = this._mesh(gm, MAT.leather, J['wrist' + side], 1, true, 0);
      if (mitt) mitt.userData.mitt = true;
    }

    // ---- 脚 ----
    const thighLen = 0.42, shinLen = 0.40;
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? 1 : -1;
      J['thigh' + side] = this._joint(J.hips, s * 0.088 * build, -0.045, 0);
      const gbT = new GeoBuilder();
      addLimb(gbT, pants, thighLen, 0.082 * build, 0.064 * build, 1.0, 0.025);
      // 腿のポーチ
      gbT.add(GEO.box, M(s * 0.07 * build, -0.26, 0.012, 0.046, 0.1, 0.078, 0, 0, s * 0.1), dark);
      gbT.add(GEO.box, M(s * 0.07 * build, -0.235, 0.052, 0.042, 0.014, 0.007), accent);
      // 外ももの発光ライン・腿バンド
      gbT.add(GEO.box, M(s * 0.086 * build, -0.13, 0.0, 0.008, 0.12, 0.018), glow);
      gbT.add(GEO.cyl, M(0, -0.375, 0, 0.068 * build, 0.026, 0.064 * build), accent);
      this._mesh(gbT, MAT.cloth, J['thigh' + side], -1, false, 0.012);

      J['shin' + side] = this._joint(J['thigh' + side], 0, -thighLen, 0);
      const gbS = new GeoBuilder();
      addLimb(gbS, pants, shinLen, 0.064 * build, 0.042 * build, 1.0, 0.03);
      // 膝パッド
      gbS.add(GEO.sph, M(0, 0.006, 0.014, 0.053, 0.056, 0.05), pad);
      gbS.add(GEO.box, M(0, 0.006, 0.058, 0.03, 0.01, 0.01), glow);
      // すね当て
      gbS.add(GEO.box, M(0, -0.16, 0.046, 0.062, 0.19, 0.025, 0.05, 0, 0), accent);
      gbS.add(GEO.box, M(0, -0.16, 0.06, 0.012, 0.15, 0.008, 0.05, 0, 0), glow);
      this._mesh(gbS, MAT.cloth, J['shin' + side], -1, false, 0.012);
      // ブーツの筒（革の質感）とトップの縁
      const gbBS = new GeoBuilder();
      const bootH = 0.19;
      const bg = limbGeo(0.049 * build, 0.044 * build, bootH, 14, 0.02);
      gbBS.add(bg, M(0, -shinLen + 0.01 + bootH, 0, 1, 1, 1.06), boot); bg.dispose();
      gbBS.add(GEO.cyl, M(0, -shinLen + 0.19, 0, 0.05 * build, 0.03, 0.053 * build), accent);
      this._mesh(gbBS, MAT.leather, J['shin' + side], -1, false, 0.009);

      J['ankle' + side] = this._joint(J['shin' + side], 0, -shinLen, 0);
      const gbF = new GeoBuilder();
      gbF.add(GEO.sph, M(0, -0.045, 0.0, 0.05, 0.05, 0.055), boot);
      gbF.add(GEO.sph, M(0, -0.052, 0.05, 0.05, 0.042, 0.105), boot);
      gbF.add(GEO.sph, M(0, -0.055, 0.135, 0.046, 0.038, 0.05), boot);
      gbF.add(GEO.box, M(0, -0.086, 0.05, 0.088, 0.022, 0.2), new THREE.Color(0x0a0b0e));
      gbF.add(GEO.box, M(0, -0.032, 0.1, 0.064, 0.012, 0.06), accent);
      this._mesh(gbF, MAT.leather, J['ankle' + side], -1, true, 0.009);
    }

    // ---- 武器マウント（モデル空間。両手はIKでここへ寄せる） ----
    J.weapon = new THREE.Group();
    J.weapon.position.copy(this._wpos);
    J.weapon.rotation.copy(this._wrot);
    root.add(J.weapon);
    // 左手のグリップ位置（武器ローカル：銃身方向 -Z の前方）
    J.foreGrip = new THREE.Object3D();
    J.foreGrip.position.set(0, -0.012, -0.28);
    J.weapon.add(J.foreGrip);
    J.weaponSocket = J.weapon;   // 旧API互換

    this.heightScale = scl;
  }

  // 遠距離用：1メッシュの簡易ボディ
  _buildFar() {
    const L = this.look;
    const P = this.team;
    const prim = new THREE.Color(P.primary);
    const pants = prim.clone().multiplyScalar(0.28).lerp(new THREE.Color(0x101318), 0.55);
    const skin = new THREE.Color().setHex(L.skin);
    const hairC = new THREE.Color().setHex(L.hair);
    const gb = new GeoBuilder();
    gb.add(GEO.cyl, M(0, 0.94, 0, 0.17, 0.5, 0.13), prim);
    gb.add(GEO.sph, M(0, 1.19, 0, 0.19, 0.22, 0.14), prim);
    gb.add(GEO.sph, M(0, 1.66, 0, 0.1, 0.115, 0.105), skin);
    gb.add(GEO.sph, M(0, 1.71, -0.01, 0.108, 0.1, 0.11), hairC);
    for (const s of [-1, 1]) {
      gb.add(GEO.cyl, M(s * 0.19, 1.3, 0, 0.05, 0.56, 0.045), prim);
      gb.add(GEO.cyl, M(s * 0.09, 0.48, 0, 0.07, 0.94, 0.07), pants);
    }
    const m = new THREE.Mesh(gb.build(), MAT.cloth);
    m.castShadow = true; m.receiveShadow = true;
    m.visible = false;
    this.root.add(m);
    this.farMesh = m;
  }

  _applyOutlineVis() {
    const far = this.lod >= 2;
    for (const o of this.outlines) {
      const l = o.lod;
      const base = l === 0 ? this.lod === 0 : l === 1 ? this.lod <= 1 : true;
      o.mesh.visible = this.outlineEnabled && !far && base;
    }
  }

  setOutlineEnabled(on) {
    this.outlineEnabled = !!on;
    this._applyOutlineVis();
  }

  setLOD(level) {
    if (this.lod === level) return;
    this.lod = level;
    const far = level >= 2;
    if (this.farMesh) this.farMesh.visible = far;
    for (const m of this.meshes) {
      if (far) { m.visible = false; continue; }
      const l0 = this.lod0.includes(m), l1 = this.lod1.includes(m);
      m.visible = l0 ? level === 0 : l1 ? level <= 1 : true;
      m.castShadow = level <= 1 && !m.userData.noCast;
    }
    this._applyOutlineVis();
    // 遠距離は本体を隠す（武器も）
    this.J.weapon.visible = !far;
    for (const k of ['head', 'neck', 'chest', 'spine', 'hips']) if (this.J[k]) this.J[k].visible = !far;
    for (const side of ['L', 'R']) {
      for (const k of ['clav', 'arm', 'elbow', 'wrist', 'thigh', 'shin', 'ankle']) if (this.J[k + side]) this.J[k + side].visible = !far;
    }
  }

  // ---------- ポーズ ----------
  updatePose(dt, st) {
    const J = this.J;
    const sp = st.speed || 0;
    const runK = clamp((sp - 3.8) / 4.6, 0, 1);
    const moveK = clamp(sp / 3.6, 0, 1);
    const amp = moveK * (0.55 + 0.45 * runK);
    const t = st.time || 0;
    // 1周期あたりの歩幅から角速度を決め、接地中の足が地面とずれにくくする（足滑り低減）
    if (st.onGround && sp > 0.3) {
      const thighAmpEst = Math.max(0.22, 0.9 * amp * (1 - clamp(st.crouch || 0, 0, 1) * 0.55));
      const stride = 4 * 0.82 * Math.sin(thighAmpEst) + 0.35 * runK;
      const cadence = clamp((Math.PI * 2 * sp) / Math.max(0.85, stride), 3.0, 18.5);
      this._gait += dt * cadence;
    }
    const s1 = Math.sin(this._gait), c1 = Math.cos(this._gait), s2 = Math.sin(this._gait * 2);
    this.aimW += (clamp(st.aim || 0, 0, 1) - this.aimW) * (1 - Math.exp(-dt * 13));
    const cr = clamp(st.crouch || 0, 0, 1);
    this.crouchW += (cr - this.crouchW) * (1 - Math.exp(-dt * 10));
    const cw = this.crouchW;
    const aim = this.aimW;
    const dashK = st.dashT > 0 ? clamp(st.dashT / 0.2, 0, 1) : 0;
    const k = 1 - Math.exp(-dt * (st.slashT > 0 ? 26 : 16));
    const idle = 1 - moveK;
    // 呼吸・待機の揺らぎ
    const breath = Math.sin(t * 1.55);
    const idleSway = Math.sin(t * 0.7) * 0.55 + Math.sin(t * 1.1 + 1.3) * 0.45;
    // 斬撃の進み具合（踏み込み〜フォロースルー）
    let slashK = 0, slashDir = 1;
    if (st.slashT > 0) {
      const prog = 1 - st.slashT / Math.max(0.001, st.slashDur);
      slashK = Math.sin(prog * Math.PI);
      slashDir = st.slashStep === 1 ? -1 : 1;
    }

    // --- 脚 ---
    const thighAmp = 0.84 * amp * (1 - cw * 0.55) * (1 - dashK * 0.4);
    let thL = -s1 * thighAmp, thR = s1 * thighAmp;
    let knL = (0.12 + Math.max(0, -c1) * 1.28) * amp;
    let knR = (0.12 + Math.max(0, c1) * 1.28) * amp;
    let ftL = -s1 * 0.26 * amp, ftR = s1 * 0.26 * amp;
    let hipsY = 0.94 + Math.abs(s1) * 0.042 * amp + s2 * 0.008 * amp - runK * 0.028 + idle * breath * 0.006;
    let hipsRoll = s1 * 0.052 * amp;
    let hipsYaw = -s1 * 0.105 * amp * (0.45 + 0.55 * runK);
    let hipsPitch = 0;

    if (st.onGround) {
      // しゃがみ
      hipsY -= cw * 0.30;
      thL += cw * -1.08; thR += cw * -0.96;
      knL += cw * 1.9; knR += cw * 1.78;
      ftL += cw * -0.78; ftR += cw * -0.78;
    } else {
      const up = st.velY > 0.5;
      const fallK = clamp(-st.velY / 12, 0, 1);
      thL = up ? -0.85 : -0.35 - fallK * 0.22;
      thR = up ? -0.25 : 0.24 + fallK * 0.14;
      knL = up ? 1.35 : 0.55 + fallK * 0.25;
      knR = up ? 0.45 : 0.68;
      ftL = -0.2; ftR = -0.28;
      hipsY += up ? 0.02 : -0.015;
    }
    if (dashK > 0) {
      // ダッシュ：鋭い前傾＋脚を大きく前後に
      hipsY -= 0.09 * dashK;
      hipsPitch = 0.1 * dashK;
      thL = -0.95 * dashK - 0.08; thR = 0.55 * dashK + 0.08;
      knL = 0.95 * dashK + 0.08; knR = 1.05 * dashK + 0.12;
      ftL = -0.3 * dashK; ftR = -0.4 * dashK;
    }
    if (st.landK > 0) {
      hipsY -= st.landK * 0.16;
      knL += st.landK * 0.72; knR += st.landK * 0.72;
      thL += st.landK * -0.26; thR += st.landK * -0.26;
    }
    if (slashK > 0) {
      // 斬撃の踏み込み（前脚に体重を乗せる）
      thL += slashK * -0.28; knL += slashK * 0.3; thR += slashK * 0.22; knR += slashK * 0.18;
      hipsY -= slashK * 0.05;
    }

    lp(J.hips.position, 'y', hipsY, k);
    lp(J.hips.rotation, 'z', hipsRoll, k);
    lp(J.hips.rotation, 'y', hipsYaw, k);
    lp(J.hips.rotation, 'x', hipsPitch, k);
    lp(J.thighL.rotation, 'x', thL + cw * -0.05, k);
    lp(J.thighR.rotation, 'x', thR + cw * -0.05, k);
    lp(J.thighL.rotation, 'z', 0.03, k);
    lp(J.thighR.rotation, 'z', -0.03, k);
    lp(J.shinL.rotation, 'x', knL, k);
    lp(J.shinR.rotation, 'x', knR, k);
    lp(J.ankleL.rotation, 'x', ftL, k);
    lp(J.ankleR.rotation, 'x', ftR, k);

    // --- 体幹 ---
    let torsoX = runK * 0.20 + amp * 0.06 + cw * 0.24;
    if (dashK > 0) torsoX += 0.34 * dashK;
    if (slashK > 0) torsoX += 0.2 * slashK;
    let torsoY = s1 * 0.07 * amp;
    let torsoZ = -s1 * 0.018 * amp;
    if (st.hitT > 0) {
      torsoX -= st.hitT * 1.45;
      torsoZ += Math.sin(t * 42) * st.hitT * 0.22;
    }
    const rec = st.recoil || 0;
    lp(J.spine.rotation, 'x', torsoX * 0.45, k);
    lp(J.spine.rotation, 'y', torsoY * 0.4 + slashK * 0.3 * slashDir, k);
    lp(J.spine.rotation, 'z', torsoZ * 0.55, k);
    lp(J.chest.rotation, 'x', torsoX * 0.55 + aim * 0.06 - rec * 0.26, k);
    lp(J.chest.rotation, 'y', torsoY * 0.6 + slashK * 0.5 * slashDir, k);
    lp(J.chest.rotation, 'z', -hipsRoll * 0.5 + idleSway * 0.012 * idle, k);
    // 呼吸
    const br = breath * 0.014 + idle * 0.008;
    J.chest.scale.setScalar(1 + br * 0.5 + cw * 0.02);

    // --- 頭 ---
    const idleLook = idle * (Math.sin(t * 0.45 + 1.1) * 0.13 + Math.sin(t * 0.9) * 0.04);
    const headPitch = clamp((st.pitch || 0) * 0.55 - torsoX * 0.6, -0.6, 0.5)
      + (st.hitT > 0 ? -st.hitT * 1.25 : 0) - slashK * 0.12;
    lp(J.head.rotation, 'x', headPitch, k);
    lp(J.head.rotation, 'y', -torsoY * 1.3 - slashK * 0.25 * slashDir + idleLook, k);
    lp(J.head.rotation, 'z', st.hitT > 0 ? st.hitT * 0.35 : 0, k);
    lp(J.neck.rotation, 'x', headPitch * 0.35, k);

    // --- 武器のポジション（モデル空間） ---
    this._poseWeapon(dt, st, aim, cw, runK, dashK);

    // --- 腕IK ---
    this._solveArms(dt, st, aim);
  }

  _poseWeapon(dt, st, aim, cw, runK, dashK = 0) {
    const J = this.J;
    // 目標：非エイム＝腰だめ、エイム＝頬付け
    AIM_P.pitch = st.pitch || 0;
    const melee = st.melee;
    const moveK = clamp((st.speed || 0) / 8, 0, 1);
    const bob = Math.sin(this._gait * 2) * 0.011 * moveK * (1 - aim);
    const sway = Math.sin(this._gait) * 0.009 * moveK * (1 - aim);
    let px, py, pz, pitch, yaw, roll;
    if (melee) {
      // 刀：右手の延長。斬撃中は振り抜く
      const sw = st.slashT > 0 ? 1 - st.slashT / Math.max(0.001, st.slashDur) : 0;
      const e = sw < 0.5 ? 2 * sw * sw : 1 - ((-2 * sw + 2) ** 2) / 2;
      let sy = 0.75, sp2 = -0.25, sr = 0.5;
      if (st.slashT > 0) {
        if (st.slashStep === 0) { sy = 1.2 - 2.3 * e; sp2 = -0.52 + 0.34 * e; sr = 0.95 - 1.5 * e; }
        else if (st.slashStep === 1) { sy = -1.1 + 2.3 * e; sp2 = -0.46 + 0.28 * e; sr = -0.55 + 1.35 * e; }
        else { sy = 0.12; sp2 = -1.45 + 1.95 * e; sr = 0.18; }
      } else if (st.guard) { sy = 0.2; sp2 = -0.1; sr = 0.15; }
      px = -0.215 + sway * 0.4; py = 0.99 + bob * 0.7; pz = 0.215;
      pitch = sp2 + (st.pitch || 0) * 0.4; yaw = sy; roll = sr;
    } else {
      px = lerp(CARRY.x, AIM_P.x, aim) + sway * 0.5;
      py = lerp(CARRY.y, AIM_P.y, aim) - cw * 0.06 + bob * (0.8 - aim * 0.5);
      pz = lerp(CARRY.z, AIM_P.z, aim) - dashK * 0.045;
      pitch = lerp(CARRY.pitch, AIM_P.pitch, aim) - (st.recoil || 0) * 0.5;
      yaw = lerp(CARRY.yaw, 0, aim);
      roll = lerp(CARRY.roll, 0, aim) + (st.reloadT > 0 ? Math.sin(st.reloadT * 9) * 0.12 * (st.reloadK || 0) : 0) + sway * 0.6;
    }
    const kk = 1 - Math.exp(-dt * (aim > 0.5 ? 18 : 12));
    this._wpos.x += (px - this._wpos.x) * kk;
    this._wpos.y += (py - this._wpos.y) * kk;
    this._wpos.z += (pz - this._wpos.z) * kk;
    if (st.reloadT > 0) {
      // リロード中は銃を傾けて落とす
      const rk = Math.sin(clamp(st.reloadT, 0, 1) * Math.PI);
      this._wpos.y -= rk * 0.16; this._wpos.z -= rk * 0.06; roll += rk * 0.5;
    }
    this._wrot.x += (pitch - this._wrot.x) * kk;
    this._wrot.y += (yaw - this._wrot.y) * kk;
    this._wrot.z += (roll - this._wrot.z) * kk;
    J.weapon.position.copy(this._wpos);
    J.weapon.rotation.set(this._wrot.x, Math.PI + this._wrot.y, this._wrot.z, 'YXZ');
  }

  // 二人骨IK：肩→肘→手首（毎フレーム呼ぶので作業用オブジェクトは共有）
  _ik(side, targetLocal, pole, dt = 1 / 60, bendSign = 1) {
    const J = this.J;
    const arm = J['arm' + side], elbow = J['elbow' + side];
    const L1 = 0.285, L2 = 0.26;
    const S = arm.position; // 肩関節位置（clavローカル）
    const dir = _hv1.subVectors(targetLocal, S);
    let d = dir.length();
    if (d < 1e-4) return;
    d = clamp(d, Math.abs(L1 - L2) + 0.02, L1 + L2 - 0.004);
    dir.normalize();
    // 肩の角度
    const ca = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
    const alpha = Math.acos(ca);
    const n = _hv2.crossVectors(dir, pole);
    if (n.lengthSq() < 1e-6) n.set(1, 0, 0);
    n.normalize();
    const upper = _hv3.copy(dir).applyAxisAngle(n, alpha);
    // 腕の向き→クォータニオン（レストは -Y）
    const q = _hq1.setFromUnitVectors(DOWN_AXIS, upper);
    // 肘のヒンジを n に合わせるロール
    const xAfter = _hv4.set(1, 0, 0).applyQuaternion(q);
    xAfter.addScaledVector(upper, -xAfter.dot(upper));
    if (xAfter.lengthSq() > 1e-6) {
      xAfter.normalize();
      const nPerp = _hv2.addScaledVector(upper, -n.dot(upper)).normalize();
      const ang = Math.atan2(_hv5.crossVectors(xAfter, nPerp).dot(upper), xAfter.dot(nPerp));
      q.premultiply(_hq2.setFromAxisAngle(upper, ang));
    }
    const sk = 1 - Math.exp(-dt * 26);
    arm.quaternion.slerp(q, sk);
    const cb = clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1);
    const beta = Math.acos(cb);
    const eb = -(Math.PI - beta) * bendSign;
    elbow.rotation.x += (eb - elbow.rotation.x) * sk;
  }

  _solveArms(dt, st, aim) {
    const J = this.J;
    this.root.updateMatrixWorld(true);
    // 手の向き：武器ローカル(-Zが銃口, +Yが上) → 手(-Yが指先, +Zが手の甲)
    const wq = J.weapon.getWorldQuaternion(_hqW);
    const handQ = _hqHand.copy(wq).multiply(HAND_BASIS);
    const melee = !!st.melee;
    // 右：銃把／柄（ワールド→clavローカル）
    const gR = J.weapon.localToWorld(melee ? _hvG.set(0, -0.01, 0.08) : _hvG.set(0, -0.058, 0.085));
    gR.applyMatrix4(_hmB.copy(J.clavR.matrixWorld).invert());
    this._ik('R', gR, POLE_R, dt, 1);
    // 左：フォアグリップ（刀は左手を添えない）
    if (melee) {
      this._ik('L', _hvG2.set(0.06, -0.33, 0.13), POLE_L_GUARD, dt, 1);
    } else {
      // 常にフォアグリップを握る（両手保持）
      const gL = J.weapon.localToWorld(_hvG.set(0.035, -0.075, -0.235));
      gL.applyMatrix4(_hmC.copy(J.clavL.matrixWorld).invert());
      this._ik('L', gL, POLE_L, dt, 1);
    }
    // 手首の向きを武器に合わせる（肘のワールド回転は親の回転から直接求める：全階層の再計算を省く）
    const sk = 1 - Math.exp(-dt * 22);
    J.clavR.getWorldQuaternion(_hq1);
    _hq2.copy(_hq1).multiply(J.armR.quaternion);
    _hq3.setFromEuler(_he1.set(J.elbowR.rotation.x, 0, 0));
    _hq4.copy(_hq2).multiply(_hq3).invert().multiply(handQ);
    J.wristR.quaternion.slerp(_hq4, sk);
    J.clavL.getWorldQuaternion(_hq1);
    _hq2.copy(_hq1).multiply(J.armL.quaternion);
    _hq3.setFromEuler(_he1.set(J.elbowL.rotation.x, 0, 0));
    _hq4.copy(_hq2).multiply(_hq3).invert().multiply(handQ);
    J.wristL.quaternion.slerp(_hq4, sk);
    void aim;
  }

  // ---------- ベイルアウト（トリオン体の崩壊） ----------
  // k: 0（撃破直後）→ 1（消滅）
  updateBailout(dt, k) {
    const J = this.J;
    const e = Math.min(1, k * 1.5);
    const ease = e * e * (3 - 2 * e);
    const kk = 1 - Math.exp(-dt * 22);
    // のけぞる上半身、崩れる膝
    lp(J.spine.rotation, 'x', -0.32 * ease, kk);
    lp(J.chest.rotation, 'x', -0.28 * ease, kk);
    lp(J.chest.rotation, 'y', 0, kk);
    lp(J.chest.rotation, 'z', 0, kk);
    lp(J.head.rotation, 'x', -0.5 * ease, kk);
    lp(J.head.rotation, 'y', 0, kk);
    lp(J.neck.rotation, 'x', -0.2 * ease, kk);
    lp(J.hips.position, 'y', 0.94 - 0.12 * ease, kk);
    lp(J.thighL.rotation, 'x', -0.22 * ease, kk);
    lp(J.thighR.rotation, 'x', 0.12 * ease, kk);
    lp(J.shinL.rotation, 'x', 0.45 * ease, kk);
    lp(J.shinR.rotation, 'x', 0.3 * ease, kk);
    lp(J.thighL.rotation, 'z', 0.16 * ease, kk);
    lp(J.thighR.rotation, 'z', -0.16 * ease, kk);
    // 腕を左右へ投げ出す
    J.armL.quaternion.slerp(_hqBailL, kk);
    J.armR.quaternion.slerp(_hqBailR, kk);
    lp(J.elbowL.rotation, 'x', -0.2, kk);
    lp(J.elbowR.rotation, 'x', -0.2, kk);
    // 武器は消す
    J.weapon.visible = false;
  }
}

// ---------- FPS（一人称）ビューモデル用の腕：袖のしわ・袖口・手袋の指と甲ガード ----------
// 前腕（袖＋袖口＋前腕ガード）。ローカル z 軸に沿って伸びる（手首が -z 側）。
export function makeViewForearm(mats) {
  const g = new THREE.Group();
  const gbS = new GeoBuilder(), gbA = new GeoBuilder();
  const white = new THREE.Color(1, 1, 1);
  const fore = limbGeo(0.05, 0.038, 0.30, 16, 0.035);
  gbS.add(fore, M(0, 0, -0.16, 1, 1, 0.92, -Math.PI / 2, 0, 0), white);
  fore.dispose();
  // 袖口（アクセント色のリング）と前腕の装甲プレート
  gbA.add(GEO.cyl, M(0, 0, -0.155, 0.052, 0.05, 0.048, -Math.PI / 2, 0, 0), white);
  gbA.add(GEO.box, M(0, 0.048, -0.01, 0.058, 0.018, 0.13, 0.05, 0, 0), white);
  gbS.add(GEO.cyl, M(0, 0, 0.10, 0.055, 0.03, 0.052, -Math.PI / 2, 0, 0), white);
  const mk = (gb, mat) => { if (gb.empty) return; const mesh = new THREE.Mesh(gb.build(), mat); mesh.castShadow = false; mesh.receiveShadow = false; mesh.frustumCulled = false; g.add(mesh); };
  mk(gbS, mats.suit); mk(gbA, mats.accent);
  return g;
}

// 手袋の手（手のひら・甲のガード・握り込んだ指・親指）。ローカル -z が指先。
export function makeViewHand(side, mats) {
  const g = new THREE.Group();
  const gbG = new GeoBuilder(), gbA = new GeoBuilder();
  const white = new THREE.Color(1, 1, 1);
  const s = side === 'R' ? -1 : 1;
  gbG.add(GEO.cyl, M(0, 0, 0.048, 0.036, 0.06, 0.035, -Math.PI / 2, 0, 0), white);    // 手袋の袖（細め）
  gbG.add(GEO.sph, M(0, 0.002, 0.0, 0.05, 0.054, 0.062), white);                         // 手のひら
  gbA.add(GEO.box, M(0, 0.05, -0.005, 0.05, 0.014, 0.06, 0.12, 0, 0), white);            // 甲のガード
  const fingers = [-0.032, -0.011, 0.011, 0.032];
  for (let i = 0; i < 4; i++) {
    const fx = fingers[i] * (side === 'R' ? 1 : -1);
    gbG.add(GEO.box, M(fx, 0.004, -0.062, 0.017, 0.021, 0.055, 0.45, 0, 0), white);
    gbG.add(GEO.box, M(fx, -0.04, -0.092, 0.016, 0.02, 0.048, 1.3, 0, 0), white);
  }
  gbG.add(GEO.box, M(s * 0.05, -0.028, -0.02, 0.02, 0.05, 0.024, 0.65, 0, s * -0.55), white);
  const mk = (gb, mat) => { if (gb.empty) return; const mesh = new THREE.Mesh(gb.build(), mat); mesh.castShadow = false; mesh.receiveShadow = false; mesh.frustumCulled = false; g.add(mesh); };
  mk(gbG, mats.glove); mk(gbA, mats.accent);
  return g;
}

Human.outlineDefault = true;
