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
// 肌は影の段をやわらかく（日陰でも黒くならないように）
export const TOON_GRAD_SKIN = animeGradientMap([0.66, 0.80, 0.93, 1.0]);
export const TOON_GRAD_HAIR = animeGradientMap([0.40, 0.62, 0.84, 1.0]);

// MeshToonMaterial に「影の色味（肌は赤み・服は青み）」「リムライト」「最低照度（日陰でも暗くしすぎない）」を足す
export function animeToonPatch(mat, { key = 'a', rim = 0.45, rimColor = 0xbfe2ff, shadowTint = [0.82, 0.87, 1.08], shadow = 0.5, minLit = 0, minLitColor = [1, 1, 1] } = {}) {
  const u = {
    uRimColor: { value: new THREE.Color(rimColor) },
    uRimStrength: { value: rim },
    uShadowTint: { value: new THREE.Color(shadowTint[0], shadowTint[1], shadowTint[2]) },
    uShadowStrength: { value: shadow },
    uMinLit: { value: minLit },
    uMinLitColor: { value: new THREE.Color(minLitColor[0], minLitColor[1], minLitColor[2]) },
  };
  mat.userData.animeU = u;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = shader.fragmentShader
      .replace('#define TOON', '#define TOON\nuniform vec3 uRimColor; uniform float uRimStrength; uniform vec3 uShadowTint; uniform float uShadowStrength; uniform float uMinLit; uniform vec3 uMinLitColor;')
      .replace('#include <opaque_fragment>', `
        {
          vec3 aN = normalize(vNormal);
          vec3 aL = normalize(directionalLights[0].direction);
          float aNdl = dot(aN, aL);
          float aLit = smoothstep(-0.10, 0.22, aNdl);
          // 影側の色味（肌は赤みを残す／服は青紫の影）
          outgoingLight *= mix(vec3(1.0), mix(uShadowTint, vec3(1.0), aLit), uShadowStrength);
          // 最低照度：日陰（環境光だけ）でも暗くしすぎない。肌が黒くならない
          outgoingLight = max(outgoingLight, diffuseColor.rgb * uMinLitColor * uMinLit);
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
  cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.45 }),
  leather: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.04, envMapIntensity: 0.5 }),
  // 顔（肌）はアニメ調の明るいセル陰影のまま。最低照度を入れて日陰でも肌が黒くならないように
  skin: animeToonPatch(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: TOON_GRAD_SKIN }), {
    key: 'skin', rim: 0.2, rimColor: 0xffe8d6, shadowTint: [1.0, 0.86, 0.80], shadow: 0.42, minLit: 0.68, minLitColor: [1.0, 0.93, 0.86],
  }),
  // 髪はつやを抑えたマットな質感（ツヤベタの帯は束の頂点カラーで表現）
  hair: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.0, envMapIntensity: 0.2 }),
  // 目は発光させない（emissive なしのリット材質）。影では自然に沈む
  eye: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.0, envMapIntensity: 0.3 }),
};
MAT.cloth.userData.outline = 'cloth';
MAT.leather.userData.outline = 'cloth';
MAT.skin.userData.outline = 'skin';
MAT.hair.userData.outline = 'hair';

// 影専用の簡易メッシュ用マテリアル（色も深さも書かない。影パスにだけ描かれる）
const SHADOW_ONLY_MAT = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false });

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
  // geo の color 属性（グラデーション係数）に tint を掛けて追加する（髪の束用）
  addColored(geo, m4, tint) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const pos = g.attributes.position, nor = g.attributes.normal, col = g.attributes.color;
    const nm = new THREE.Matrix3().getNormalMatrix(m4);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m4); this.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(nor, i).applyMatrix3(nm); v.normalize(); this.n.push(v.x, v.y, v.z);
      this.c.push(col.getX(i) * tint.r, col.getY(i) * tint.g, col.getZ(i) * tint.b);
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
const POLE_R_IDLE = new THREE.Vector3(-0.45, -1, -0.15).normalize();   // 近接待機：左腕(POLE_L)と鏡像の向きで、ひじを体の脇へ自然に下ろす
const _hvPole = new THREE.Vector3();
const POLE_L = new THREE.Vector3(0.45, -1, -0.15).normalize();
const POLE_L_GUARD = new THREE.Vector3(0.4, -1, -0.2).normalize();
const HAND_BASIS_M = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, -1, 0));
const HAND_BASIS = new THREE.Quaternion().setFromRotationMatrix(HAND_BASIS_M);
// 武器の持ち位置（エイム無し＝腰だめ／エイム＝頬付け）
const CARRY = { x: -0.115, y: 1.02, z: 0.20, pitch: -0.62, yaw: 0.34, roll: 0.1 };
const AIM_P = { x: -0.035, y: 1.30, z: 0.30, pitch: 0, yaw: 0.0, roll: 0.0 };
// 近接武器の待機姿勢：両腕を自然に下ろし、刀を右下に下げる（切先が地面・脚に触れない角度）。
// x,y,z は武器の位置、pitch/yaw/roll は向き（rx=-0.74 で下向き約42°、yaw で右外側へ）。
const MELEE_IDLE = {
  kogetsu:  { x: -0.230, y: 0.857, z: 0.080, pitch: -0.680, yaw: -0.450, roll: -1.250 },
  senku:    { x: -0.250, y: 0.885, z: 0.055, pitch: -0.420, yaw: -1.220, roll: -1.250 },
  scorpion: { x: -0.228, y: 0.835, z: 0.065, pitch: -0.850, yaw: -0.400, roll: -1.200 },
  raygust:  { x: -0.230, y: 0.857, z: 0.080, pitch: -0.700, yaw: -0.480, roll: -1.250 },
};
const RELAX_WRIST_L = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, -0.10, 0.10));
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
  sphMid: new THREE.SphereGeometry(1, 12, 10),
  sphLo: new THREE.SphereGeometry(1, 10, 8),
  sphHi: new THREE.SphereGeometry(1, 22, 16),
  eyeSph: new THREE.SphereGeometry(1, 12, 10),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14, 1),
  cone4: new THREE.ConeGeometry(1, 1, 4),
};
// 遠景（LOD2）の簡略ボディ専用の低ポリ形状（16人固まっても軽いよう、詳細モデルとは別に持つ）
const GEO_FAR = {
  sph: new THREE.SphereGeometry(1, 8, 6),
  sphLo: new THREE.SphereGeometry(1, 6, 4),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 6, 1),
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

// ---------- 髪の束：根元から毛先へ細くなるレンズ断面（ひし形4頂点）のストランド ----------
// 色属性には明るさのグラデーション（根元は暗め・中ほどに控えめなツヤ帯・毛先はやや暗め）を入れておき、
// addColored で髪色を掛ける。
function strandGeometry(len, w0, w1, thick, bendFwd = 0.02, bendSide = 0, segs = 5) {
  const pos = [], col = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const tt = Math.pow(t, 1.15);
    const y = -len * t;
    const zc = bendFwd * tt * tt;
    const xc = bendSide * tt * tt;
    const w = Math.max(0.0015, w0 + (w1 - w0) * Math.pow(t, 0.85));
    const th = Math.max(0.0012, thick * (1 - 0.72 * t));
    pos.push(xc + w, y, zc, xc, y, zc + th, xc - w, y, zc, xc, y, zc - th);
    const shade = 0.68 + 0.36 * Math.sin(Math.min(1, t * 1.2) * Math.PI * 0.5);
    const hi = Math.exp(-Math.pow((t - 0.52) / 0.14, 2)) * 0.16;
    for (let k = 0; k < 4; k++) col.push(shade + hi, shade + hi, shade + hi);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 4, b = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      idx.push(a + k, a + k2, b + k2, a + k, b + k2, b + k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const _hsDir = new THREE.Vector3(), _hsScale = new THREE.Vector3(1, 1, 1);
const _hsQ = new THREE.Quaternion(), _hsQr = new THREE.Quaternion(), _hsM = new THREE.Matrix4();
const _hsAxis = new THREE.Vector3(0, -1, 0);
function addHairStrand(gb, baseCol, root, flow, len, w0, w1, thick, bendFwd = 0.02, bendSide = 0, roll = 0, segs = 5) {
  const g = strandGeometry(len, w0, w1, thick, bendFwd, bendSide, segs);
  _hsDir.copy(flow).normalize();
  _hsQ.setFromUnitVectors(_hsAxis, _hsDir);
  if (roll) { _hsQr.setFromAxisAngle(_hsAxis, roll); _hsQ.multiply(_hsQr); }
  _hsM.compose(root, _hsQ, _hsScale);
  gb.addColored(g, _hsM, baseCol);
  g.dispose();
}

function hairRng(seed) {
  let a = (seed | 0) || 1;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// ---------- 頭部（顎の細り・頬・鼻・頬先・耳） ----------
function headGeo(skinCol) {
  const gb = new GeoBuilder();
  const g = new THREE.SphereGeometry(0.1, 28, 22);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y < 0) {
      const t = Math.min(1, -y / 0.1);
      const narrow = 1 - 0.50 * Math.pow(t, 1.5);       // 顎に向けて細く
      x *= narrow;
      z = z * (0.55 + 0.45 * narrow) + t * t * 0.020;     // 顎先を前へ
      if (y < -0.084) y = -0.084 - (y + 0.084) * 0.55;    // 顎下を少し短く
    } else {
      if (z < 0) z *= 1.07;                               // 後頭部
      if (y > 0.055) x *= 1 - (y - 0.055) * 0.95;          // 頭頂を丸く
    }
    // 頬のふくらみ（目の下あたりを少し前に）
    if (y > -0.05 && y < 0.04 && z > 0) {
      const k = Math.exp(-Math.pow((y + 0.012) / 0.035, 2));
      z += k * 0.006 * Math.max(0, 1 - Math.abs(x) / 0.08);
    }
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  gb.add(g, M(0, 0.088, 0, 0.97, 1.16, 1.02), skinCol);
  g.dispose();
  // 顎先の丸み
  gb.add(GEO.sphMid, M(0, 0.045, 0.076, 0.030, 0.023, 0.022), skinCol);
  // 鼻（小さな立体。アニメ顔らしく控えめに）
  gb.add(GEO.sphLo, M(0, 0.070, 0.0975, 0.0085, 0.0155, 0.0100, 0.30, 0, 0), skinCol.clone().multiplyScalar(0.96));
  // 耳
  for (const sx of [-1, 1]) {
    gb.add(GEO.sphLo, M(sx * 0.092, 0.086, -0.004, 0.0115, 0.0285, 0.0195, 0, 0, sx * 0.12), skinCol);
    gb.add(GEO.sphLo, M(sx * 0.0945, 0.086, 0.0005, 0.006, 0.017, 0.010, 0, 0, sx * 0.12), skinCol.clone().multiplyScalar(0.90));
  }
  return gb;
}

// ---------- 顔（大きな瞳・虹彩グラデ・ハイライト・まつ毛・眉・口） ----------
function faceGeo(look) {
  const gb = new GeoBuilder();
  const hairC = new THREE.Color().setHex(look.hair);
  const white = new THREE.Color(0.86, 0.88, 0.92);
  const irisBase = new THREE.Color(0x24486e).lerp(hairC, 0.35);
  const irisMid = irisBase.clone().lerp(new THREE.Color(0x6fc6f2), 0.45);
  const irisBright = irisBase.clone().lerp(new THREE.Color(0xa8ecff), 0.68);
  const pupil = new THREE.Color(0.045, 0.05, 0.075);
  const lash = new THREE.Color(0.06, 0.05, 0.055);
  const brow = hairC.clone().multiplyScalar(0.72).lerp(new THREE.Color(0x241f1b), 0.35);
  const lip = new THREE.Color(0x9a5a52);
  const noseShade = new THREE.Color(0.72, 0.55, 0.47);

  for (const sx of [-1, 1]) {
    // 顔の曲面に沿うよう、目を少し外側へ向ける
    const eyeM = M(sx * 0.0355, 0.096, 0.0955, 1, 1, 1, 0, sx * 0.20, sx * -0.05);
    const add = (geo, color, lx, ly, lz, sx1, sy1, sz1, rx = 0, ry = 0, rz = 0) => {
      gb.add(geo, new THREE.Matrix4().multiplyMatrices(eyeM, M(lx, ly, lz, sx1, sy1, sz1, rx, ry, rz)), color);
    };
    // 白目（縦長のアーモンド形）
    add(GEO.eyeSph, white, 0, 0, 0, 0.0235, 0.0198, 0.0055);
    // 虹彩：外輪（濃い）→ 中（明るめ）→ 下側の差し色 → 瞳孔
    add(GEO.eyeSph, irisBase, 0, -0.0004, 0.0040, 0.0130, 0.0152, 0.0032);
    add(GEO.eyeSph, irisMid, 0, -0.0018, 0.0053, 0.0108, 0.0126, 0.0026);
    add(GEO.eyeSph, irisBright, 0, -0.0062, 0.0064, 0.0078, 0.0062, 0.0020);
    add(GEO.eyeSph, pupil, 0, -0.0002, 0.0074, 0.0046, 0.0062, 0.0016);
    // 瞳のハイライト（左上の大きい光＋右下の小さい光）
    add(GEO.eyeSph, white, -0.0050, 0.0060, 0.0086, 0.0044, 0.0048, 0.0012);
    add(GEO.eyeSph, white, 0.0046, -0.0058, 0.0080, 0.0022, 0.0024, 0.0010);
    // 上まつ毛（太いアイライン＋目尻のはね）
    add(GEO.box, lash, 0, 0.0172, 0.0040, 0.041, 0.0052, 0.0078, -0.24, 0, sx * 0.09);
    add(GEO.box, lash, sx * 0.0236, 0.0190, 0.0018, 0.016, 0.0040, 0.0062, -0.16, 0, sx * 0.58);
    // 下まつ毛（細め）
    add(GEO.box, lash, 0, -0.0182, 0.0026, 0.022, 0.0019, 0.0050, 0, 0, sx * 0.03);
    // 眉（やわらかな弓なり）
    add(GEO.box, brow, 0, 0.0360, 0.0028, 0.040, 0.0054, 0.0076, -0.12, 0, sx * 0.15);
  }
  // 鼻の影（小さなマーク。鼻の立体は headGeo 側）
  gb.add(GEO.box, M(0.0035, 0.066, 0.1005, 0.0042, 0.0105, 0.0030, 0.2, 0, 0.35), noseShade);
  // 口（やわらかな笑み）
  gb.add(GEO.box, M(0, 0.0360, 0.0950, 0.020, 0.0036, 0.0062), lip);
  gb.add(GEO.box, M(-0.0130, 0.0378, 0.0930, 0.0078, 0.0028, 0.0056, 0, 0, -0.28), lip);
  gb.add(GEO.box, M(0.0130, 0.0378, 0.0930, 0.0078, 0.0028, 0.0056, 0, 0, 0.28), lip);
  return gb;
}

// ---------- 髪の土台（インナーキャップ） ----------
// 頭頂から前髪の生え際・耳の後ろ・うなじ（襟足）までを一枚で覆う下地。
// 頭部（headGeo）と同じ変形を少し外側へ膨らませて作るので、後頭部や横・斜め後ろの
// どこから見ても地肌が透けたり穴が空いたりしない。端の縁は頭皮側へ巻き込んで閉じる。
const HAIR_SHELL_SEG = 20, HAIR_SHELL_RINGS = 8;
function hairShellPoint(az, th, scale = 1) {
  // 頭部と同じ歪み（headGeo 参照）を、少し大きいスケールで適用する
  const kx = 0.97 * 1.055, ky = 1.16 * 1.05, kz = 1.02 * 1.06;
  const st = Math.sin(th), ct = Math.cos(th);
  let x = 0.1 * st * Math.sin(az), y = 0.1 * ct, z = 0.1 * st * Math.cos(az);
  if (y < 0) {
    const t = Math.min(1, -y / 0.1);
    const narrow = 1 - 0.50 * Math.pow(t, 1.5);
    x *= narrow;
    z = z * (0.55 + 0.45 * narrow) + t * t * 0.020;
    if (y < -0.084) y = -0.084 - (y + 0.084) * 0.55;
  } else {
    if (z < 0) z *= 1.07;
    if (y > 0.055) x *= 1 - (y - 0.055) * 0.95;
  }
  return V3(x * kx * scale, 0.088 + y * ky * scale, z * kz * scale);
}
// 方位 az（0=正面, π=後ろ）ごとの、土台を下ろす角度。正面は眉の上の生え際、後ろは襟足まで
function hairShellThetaMax(az) {
  const TH_F = Math.PI * 0.33, TH_B = Math.PI * 0.80;
  const backness = (1 - Math.cos(az)) * 0.5;
  const s = backness * backness * (3 - 2 * backness);
  return TH_F + (TH_B - TH_F) * s;
}
function hairShellGeo() {
  const SEG = HAIR_SHELL_SEG, RINGS = HAIR_SHELL_RINGS;
  const pos = [], idx = [];
  for (let r = 0; r <= RINGS; r++) {
    for (let a = 0; a < SEG; a++) {
      const az = (a / SEG) * Math.PI * 2;
      const th = (r / RINGS) * hairShellThetaMax(az);
      const p = hairShellPoint(az, th, 1);
      pos.push(p.x, p.y, p.z);
    }
  }
  const rim = (RINGS + 1) * SEG;
  for (let a = 0; a < SEG; a++) {
    const az = (a / SEG) * Math.PI * 2;
    const p = hairShellPoint(az, hairShellThetaMax(az), 0.995);
    pos.push(p.x, p.y, p.z);
  }
  for (let r = 0; r < RINGS; r++) {
    for (let a = 0; a < SEG; a++) {
      const a2 = (a + 1) % SEG;
      const i0 = r * SEG + a, i1 = r * SEG + a2, i2 = (r + 1) * SEG + a, i3 = (r + 1) * SEG + a2;
      idx.push(i0, i2, i1, i1, i2, i3);
    }
  }
  for (let a = 0; a < SEG; a++) {
    const a2 = (a + 1) % SEG;
    const i0 = RINGS * SEG + a, i1 = RINGS * SEG + a2, i2 = rim + a, i3 = rim + a2;
    idx.push(i0, i2, i1, i1, i2, i3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------- 髪（束・重なり・毛先。1枚のヘルメット状の形は使わない） ----------
function hairGeo(look) {
  const gb = new GeoBuilder();
  const base = new THREE.Color().setHex(look.hair);
  const style = look.hairStyle | 0;
  const rnd = hairRng((look.hair | 0) * 7 + style * 131 + 17);
  // 下地のキャップ（毛の色を暗めにした地。頭頂〜襟足まで完全に覆う）
  const capC = base.clone().multiplyScalar(0.62);
  const shell = hairShellGeo();
  gb.add(shell, new THREE.Matrix4(), capC);
  shell.dispose();

  // 頭皮上の根元位置（方向ベクトル→頭の楕円面上の点）
  const rootOn = (nx, ny, nz) => {
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    return V3(nx * 0.101, 0.088 + ny * 0.116, nz * 0.100 - 0.002);
  };

  // --- 頭頂〜頭皮を覆う束（頭皮の各位置から生えて、表面に沿って流れ落ちる） ---
  const crownN = style === 1 ? 18 : 16;
  for (let i = 0; i < crownN; i++) {
    const a = (i / crownN) * Math.PI * 2 + rnd() * 0.5;
    const ring = 0.20 + rnd() * 0.85;          // 上から側面まで散らす
    const nx = Math.sin(a) * Math.sin(ring), nz = Math.cos(a) * Math.sin(ring), ny = Math.cos(ring);
    const root = rootOn(nx, ny, nz);
    const flow = V3(nx * 1.0, -0.90 - rnd() * 0.5, nz * 1.0 + 0.05);
    const len = (style === 2 ? 0.095 : 0.080) + rnd() * 0.030 + ring * 0.012;
    addHairStrand(gb, base, root, flow, len, 0.020 + rnd() * 0.008, 0.008, 0.013, 0.014 + rnd() * 0.008, (rnd() - 0.5) * 0.04, (rnd() - 0.5) * 0.6, 5);
  }
  // つむじ中心の束（伏せる短めを3本）
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + 0.4;
    const root = rootOn(Math.sin(a) * 0.10, 1.0, Math.cos(a) * 0.10);
    const flow = V3(Math.sin(a) * 0.9, -0.55, Math.cos(a) * 0.9);
    addHairStrand(gb, base, root, flow, 0.070 + rnd() * 0.012, 0.022, 0.010, 0.013, 0.014, 0, (rnd() - 0.5) * 0.4, 5);
  }
  // --- 前髪（細い束を不揃いに重ねる。毛先の高さ・向きを揃えない） ---
  const nBang = style === 2 ? 13 : style === 1 ? 12 : 11;
  for (let i = 0; i < nBang; i++) {
    const f = i / (nBang - 1) - 0.5;
    const x = f * 1.30 + (rnd() - 0.5) * 0.08;
    const nz = Math.sqrt(Math.max(0.05, 1 - Math.min(1, x * x) * 0.88));
    const root = rootOn(x * 0.62, 0.74 + rnd() * 0.06, nz * 0.70);
    const len = (style === 2 ? 0.048 : 0.038) + rnd() * 0.030 - Math.abs(f) * 0.008;
    const flow = V3(f * 0.95 + (rnd() - 0.5) * 0.45, -1.0, 0.34 + rnd() * 0.14);
    addHairStrand(gb, base, root, flow, len, 0.011 + rnd() * 0.005, 0.004, 0.009, 0.016 + rnd() * 0.006, f * 0.02 + (rnd() - 0.5) * 0.03, (rnd() - 0.5) * 0.9, 4);
  }
  for (let i = 0; i < 5; i++) {
    const f = (i / 4 - 0.5) * 0.9;
    const root = rootOn(f * 0.50, 0.86, 0.50);
    addHairStrand(gb, base, root, V3(f * 0.7, -1.0, 0.44), 0.028 + rnd() * 0.014, 0.012, 0.005, 0.009, 0.010, f * 0.03, (rnd() - 0.5) * 0.6, 4);
  }
  // --- もみあげ・サイド ---
  for (const s of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      const root = rootOn(s * 0.92, 0.42 - k * 0.14, 0.28 - k * 0.18);
      const len = (style === 2 ? 0.15 : 0.085) + k * 0.012 + rnd() * 0.015;
      addHairStrand(gb, base, root, V3(s * 0.16, -1.0, 0.18), len, 0.016, 0.006, 0.011, 0.012, s * 0.012, s * 0.3, 5);
    }
  }
  // --- 後ろ髪 ---
  const nBack = style === 2 ? 12 : 9;
  for (let i = 0; i < nBack; i++) {
    const f = (i / (nBack - 1)) - 0.5;
    const az = Math.PI + f * 2.1;
    const nx = Math.sin(az), nz = Math.cos(az);
    const ring = 0.62 + rnd() * 0.35;
    const root = rootOn(nx * Math.sin(ring), Math.cos(ring), nz * Math.sin(ring));
    const len = (style === 2 ? 0.24 : 0.10) + rnd() * (style === 2 ? 0.05 : 0.025);
    const flow = V3(nx * 0.25, -1.0, nz * 0.35 - 0.05);
    addHairStrand(gb, base, root, flow, len, 0.022 + rnd() * 0.007, 0.008, 0.013, 0.016, (rnd() - 0.5) * 0.02, (rnd() - 0.5) * 0.4, 5);
  }
  if (style === 1) {
    // 逆立つ束（頭頂の後ろ寄りから後方へ跳ねる。輪のように立てない）
    for (let i = 0; i < 6; i++) {
      const a = -0.55 + (i / 5) * 1.1 + (rnd() - 0.5) * 0.25;
      const nx = Math.sin(a), nz = -Math.cos(a) * 0.85 - 0.1;
      const root = rootOn(nx * 0.55, 0.72, nz * 0.55);
      const flow = V3(nx * 0.32, 0.34 + rnd() * 0.28, nz * 0.55 - 0.55);
      addHairStrand(gb, base, root, flow, 0.055 + rnd() * 0.028, 0.018, 0.006, 0.011, -0.010, (rnd() - 0.5) * 0.02, (rnd() - 0.5) * 0.5, 5);
    }
    // 前髪の跳ね上げを2本
    for (const s of [-1, 1]) {
      const root = rootOn(s * 0.34, 0.74, 0.58);
      addHairStrand(gb, base, root, V3(s * 0.55, 0.38, 0.55), 0.044, 0.012, 0.005, 0.009, -0.008, 0.005, s * 0.2, 4);
    }
  } else if (style === 2) {
    // 長い後ろ髪の重ね（毛先）
    for (let i = 0; i < 5; i++) {
      const f = (i / 4 - 0.5) * 1.1;
      const root = rootOn(f * 0.55, 0.05, -0.92);
      addHairStrand(gb, base.clone().multiplyScalar(0.92), root, V3(f * 0.16, -1.0, -0.12), 0.20 + rnd() * 0.06, 0.024, 0.010, 0.014, 0.012, f * 0.015, 0, 5);
    }
  } else {
    // アホ毛（細い1束）
    const root = rootOn(0.06, 0.97, 0.12);
    addHairStrand(gb, base, root, V3(-0.35, 0.85, 0.25), 0.075, 0.011, 0.004, 0.007, -0.012, 0.01, 0.3, 4);
  }
  return gb;
}

// ---------- 手（丸みのある指・手のひら・甲のガード） ----------
function handGeo(col, gloveCol, grip = true, accent = null) {
  const gb = new GeoBuilder();
  // 手のひら（薄い楕円体）と手首
  gb.add(GEO.sphMid, M(0, -0.047, 0.000, 0.034, 0.046, 0.018), gloveCol);
  gb.add(GEO.sphLo, M(0, -0.006, 0.000, 0.028, 0.029, 0.019), gloveCol);
  // 甲のガード
  if (accent) gb.add(GEO.box, M(0, -0.034, 0.0165, 0.056, 0.038, 0.009), accent);
  // 指4本：2関節のカプセル
  const fingers = [[-0.0260, 0.080, 0.0092], [-0.0088, 0.090, 0.0098], [0.0090, 0.086, 0.0095], [0.0258, 0.074, 0.0088]];
  for (let i = 0; i < 4; i++) {
    const [fx, len, rad] = fingers[i];
    const curl = grip ? 1 : 0.30;
    const a1 = curl * -1.05, a2 = curl * -1.30;
    const l1 = len * 0.54, l2 = len * 0.46;
    const c1 = new THREE.CapsuleGeometry(rad, l1, 2, 6); c1.translate(0, -l1 / 2 - rad * 0.4, 0);
    gb.add(c1, M(fx, -0.089, 0.005, 1, 1, 1, a1, 0, 0), gloveCol); c1.dispose();
    const y2 = -0.089 - Math.cos(a1) * (l1 * 0.96), z2 = 0.005 + Math.sin(-a1) * (l1 * 0.96);
    const c2 = new THREE.CapsuleGeometry(rad * 0.9, l2, 2, 6); c2.translate(0, -l2 / 2 - rad * 0.3, 0);
    gb.add(c2, M(fx, y2, z2, 1, 1, 1, a1 + a2, 0, 0), gloveCol); c2.dispose();
  }
  // 親指
  const th = new THREE.CapsuleGeometry(0.0115, 0.030, 2, 6); th.translate(0, -0.015, 0);
  gb.add(th, M(-0.041, -0.048, 0.014, 1, 1, 1, grip ? -0.9 : -0.3, 0, grip ? 0.7 : 0.35), gloveCol); th.dispose();
  if (grip) {
    const th2 = new THREE.CapsuleGeometry(0.0105, 0.020, 2, 6); th2.translate(0, -0.010, 0);
    gb.add(th2, M(-0.030, -0.080, 0.034, 1, 1, 1, -1.5, 0, 0.9), gloveCol); th2.dispose();
  }
  return gb;
}

function mittenGeo(gloveCol) {
  const gb = new GeoBuilder();
  gb.add(GEO.box, M(0, -0.055, 0.004, 0.074, 0.1, 0.042), gloveCol);
  gb.add(GEO.sphLo, M(0, -0.1, 0.012, 0.036, 0.03, 0.024), gloveCol);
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
    this.castMaxLod = 1;   // 影を落とす最大LOD（画質設定で上書き。mobile は 0）
    this._gait = Math.random() * 6.28;
    this.aimW = 0;
    this.crouchW = 0;
    this.combatW = 0;      // 近接の構え（斬撃・ガード・斬撃後約1.5秒）への重み
    this.meleeHoldT = 0;   // 斬撃後に構えを保つ残り時間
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
    const suitShade = suit.clone().multiplyScalar(0.86);
    const suitDark = prim.clone().multiplyScalar(0.42).lerp(new THREE.Color(0x0d0f14), 0.5);
    const accent = sec.clone();
    const glow = sec.clone().lerp(new THREE.Color(0xffffff), 0.18).multiplyScalar(2.6);
    const pants = prim.clone().multiplyScalar(0.28).lerp(new THREE.Color(0x101318), 0.55);
    const pantsShade = pants.clone().multiplyScalar(0.82);
    const dark = new THREE.Color(0x14161c);
    const boot = new THREE.Color(0x0e1015);
    const glove = new THREE.Color(0x1b1e25).lerp(prim, 0.18);
    const pad = sec.clone().multiplyScalar(0.62).lerp(new THREE.Color(0x16181e), 0.28);
    const skin = new THREE.Color().setHex(L.skin);
    const build = L.build || 1;
    const scl = L.height || 1;
    const tw = build * 0.87;   // 胴・肩まわりを1〜2割細く（腕も合わせて細くする）

    const root = this.root;
    root.scale.setScalar(scl);  // 身長差はルートの等倍スケールで（足元基準）
    const J = this.J;

    // ---- 骨盤（丸みのある腰まわり＋ベルト・ポーチ） ----
    J.hips = this._joint(root, 0, 0.94, 0);
    const gbHip = new GeoBuilder();
    {
      const prof = [[0.118, 0.115], [0.140, 0.085], [0.148, 0.03], [0.146, -0.02], [0.138, -0.065], [0.115, -0.095]];
      const hipG = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r * tw, y)), 18);
      hipG.scale(1, 1, 0.74); hipG.computeVertexNormals();
      gbHip.add(hipG, M(0, 0.015, 0), pants); hipG.dispose();
    }
    // ベルト（厚みのある帯）とバックル
    gbHip.add(GEO.cyl, M(0, -0.028, 0, 0.148 * tw, 0.040, 0.112 * tw), dark);
    gbHip.add(GEO.box, M(0, -0.028, 0.108 * tw, 0.050, 0.038, 0.020), accent);
    gbHip.add(GEO.box, M(0, -0.028, 0.119 * tw, 0.024, 0.018, 0.010), glow);
    // 腰ポーチ
    for (const s of [-1, 1]) {
      gbHip.add(GEO.box, M(s * 0.152 * tw, -0.02, 0.012, 0.038, 0.080, 0.072, 0, 0, s * 0.12), dark);
      gbHip.add(GEO.box, M(s * 0.171 * tw, -0.02, 0.012, 0.010, 0.052, 0.046, 0, 0, s * 0.12), accent);
    }
    // 腰の装甲（薄く丸みのあるパネル。服になじませる）
    for (const s of [-1, 1]) gbHip.add(GEO.sphLo, M(s * 0.130 * tw, 0.006, 0.010, 0.036, 0.082, 0.090, 0, 0, s * 0.20), suitShade);
    // 後ろの短いコートテール（厚み付け）
    gbHip.add(GEO.box, M(0, -0.060, -0.098 * tw, 0.205 * tw, 0.145, 0.030, 0.16, 0, 0), suitDark);
    gbHip.add(GEO.box, M(0, -0.131, -0.114 * tw, 0.176 * tw, 0.012, 0.034, 0.16, 0, 0), accent);
    this._mesh(gbHip, MAT.cloth, J.hips, -1, false, 0.012);

    // ---- 脊椎（インナー） ----
    J.spine = this._joint(J.hips, 0, 0.085, 0);
    const gbSpine = new GeoBuilder();
    gbSpine.add(GEO.cyl, M(0, 0.075, 0, 0.126 * tw, 0.15, 0.094 * tw), suitDark);
    gbSpine.add(GEO.box, M(0, 0.08, 0.084 * tw, 0.014, 0.1, 0.008), suit);
    this._mesh(gbSpine, MAT.cloth, J.spine, -1, false, 0.011);

    // ---- 胸（ラテで作った立体的な胴。シワ・厚み・なじむ胸パネル） ----
    J.chest = this._joint(J.spine, 0, 0.14, 0);
    const gbChest = new GeoBuilder();
    const chestR = 0.148 * tw;
    {
      const prof = [
        [chestR * 0.80, 0.00], [chestR * 0.86, 0.04], [chestR * 0.95, 0.10],
        [chestR * 1.05, 0.17], [chestR * 1.08, 0.22], [chestR * 1.03, 0.265],
        [chestR * 0.86, 0.295], [chestR * 0.55, 0.305],
      ];
      const tg = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 20);
      tg.scale(1, 1, 0.70);
      // 服のシワ：高さ・角度でうねらせる（前面は少し強め）
      const p = tg.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const a = Math.atan2(x, z), r = Math.hypot(x, z) || 1e-6;
        const w = 1 + Math.sin(a * 5 + y * 34) * 0.016 + Math.sin(y * 52 + a * 2) * 0.012 + Math.sin(a * 2.0 + y * 9) * 0.03 * Math.max(0, z / r);
        p.setXYZ(i, x * w, y, z * w);
      }
      tg.computeVertexNormals();
      gbChest.add(tg, M(0, 0, 0), suit);
      tg.dispose();
      // 胸の切り替えパネル：同じ服色の薄い重ね（厚みは縁取りで出す。板っぽく浮かせない）
      const panel = new THREE.CylinderGeometry(chestR * 1.085, chestR * 0.875, 0.17, 20, 2, true, -0.78, 1.56);
      panel.translate(0, 0.185, 0);
      const pp = panel.attributes.position;
      for (let i = 0; i < pp.count; i++) {
        const x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i);
        pp.setXYZ(i, x, y, z + Math.sin(y * 40) * 0.0035);
      }
      panel.computeVertexNormals();
      gbChest.add(panel, M(0, 0, 0, 1, 1, 0.71), suitShade);
      panel.dispose();
      // パネルの縁取り（細いアクセントライン）
      gbChest.add(GEO.box, M(0, 0.102, chestR * 0.70 + 0.006, 0.165, 0.008, 0.012), accent);
    }
    // 襟のVライン
    for (const s of [-1, 1]) gbChest.add(GEO.box, M(s * 0.045, 0.292, 0.078, 0.012, 0.11, 0.012, 0, 0, s * 0.42), accent);
    // 肩まわりの三角筋（suit色で腕の肩と滑らかにつながる）
    for (const s of [-1, 1]) gbChest.add(GEO.sph, M(s * 0.126 * tw, 0.270, 0, 0.054, 0.052, 0.052), suit);
    // 肩章（薄く小さめに）
    for (const s of [-1, 1]) {
      gbChest.add(GEO.box, M(s * 0.130 * tw, 0.325, 0, 0.082, 0.018, 0.076, 0, 0, s * -0.18), accent);
      gbChest.add(GEO.box, M(s * 0.130 * tw, 0.337, 0.011, 0.044, 0.007, 0.028), glow);
    }
    // 首もと（インナー）と立ち襟（厚み付け）
    gbChest.add(GEO.cyl, M(0, 0.305, 0, 0.060 * build, 0.05, 0.054 * build), suitDark);
    {
      const collar = new THREE.CylinderGeometry(0.076 * tw, 0.070 * tw, 0.062, 18, 1, true);
      gbChest.add(collar, M(0, 0.326, 0, 1, 1, 0.86), suit);
      const collarIn = new THREE.CylinderGeometry(0.069 * tw, 0.064 * tw, 0.062, 18, 1, true);
      gbChest.add(collarIn, M(0, 0.326, 0, 1, 1, 0.86), suitDark);
      collar.dispose(); collarIn.dispose();
      gbChest.add(GEO.cyl, M(0, 0.354, 0, 0.079 * tw, 0.012, 0.069 * tw), accent);
    }
    // 胸のトリオン発光ライン
    gbChest.add(GEO.box, M(0, 0.19, 0.113 * tw, 0.010, 0.13, 0.006), glow);
    for (const s of [-1, 1]) {
      gbChest.add(GEO.box, M(s * 0.056, 0.235, 0.108 * tw, 0.005, 0.09, 0.006, 0, 0, s * 0.24), glow);
      gbChest.add(GEO.box, M(s * 0.062, 0.14, 0.099 * tw, 0.026, 0.085, 0.008, 0, 0, s * 0.46), suitShade);
    }
    // 胸バッジ
    gbChest.add(GEO.box, M(0.062 * tw, 0.262, 0.107 * tw, 0.048, 0.028, 0.007), accent);
    gbChest.add(GEO.box, M(0.062 * tw, 0.262, 0.112 * tw, 0.027, 0.011, 0.005), glow);
    // 背中の発光ライン
    gbChest.add(GEO.box, M(0, 0.125, -0.112 * tw, 0.12, 0.007, 0.006), glow);
    gbChest.add(GEO.box, M(0, 0.095, -0.110 * tw, 0.007, 0.06, 0.006), glow);
    this._mesh(gbChest, MAT.cloth, J.chest, -1, false, 0.012);

    // ---- 首 ----
    J.neck = this._joint(J.chest, 0, 0.30, 0);
    const gbNeck = new GeoBuilder();
    gbNeck.add(GEO.cyl, M(0, 0.075, 0.002, 0.050 * build, 0.092, 0.046 * build), skin);
    this._mesh(gbNeck, MAT.skin, J.neck, -1, false, 0.006);

    // ---- 頭・顔・髪 ----
    J.head = this._joint(J.neck, 0, 0.085, 0);
    // 頭は影の自己陰影（鼻の影など）で顔が汚れないよう castShadow を切る
    this._mesh(headGeo(skin), MAT.skin, J.head, -1, true, 0.0075);
    this._mesh(faceGeo(L), MAT.eye, J.head, 1);
    this._mesh(hairGeo(L), MAT.hair, J.head, -1, false, 0.0085);

    // ---- 腕（肩・肘を滑らかにつなぐ。1〜2割細く、関節の段差とひじ当ての膨らみをなくす） ----
    const armLen = 0.285, foreLen = 0.26;
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? 1 : -1;
      J['clav' + side] = this._joint(J.chest, s * 0.088 * tw, 0.255, 0);
      J['arm' + side] = this._joint(J['clav' + side], s * 0.075 * tw, 0, 0);
      const gbA = new GeoBuilder();
      // 肩の関節（suit色で三角筋とつながる丸み。上腕と段差が出ない大きさ）
      gbA.add(GEO.sph, M(0, 0.006, 0, 0.047, 0.047, 0.047), suit);
      addLimb(gbA, suit, armLen, 0.046 * build, 0.036 * build, 0.95, 0.04);
      // 上腕のバンド・発光ライン
      gbA.add(GEO.box, M(s * 0.044 * build, -0.115, 0.0, 0.007, 0.08, 0.017), glow);
      gbA.add(GEO.cyl, M(0, -0.145, 0, 0.042 * build, 0.026, 0.040 * build), accent);
      gbA.add(GEO.cyl, M(0, -0.170, 0, 0.040 * build, 0.020, 0.038 * build), suitShade);
      // 袖のたるみ（小さなシワ）
      gbA.add(GEO.sphLo, M(0, -0.235, 0.026, 0.025, 0.018, 0.014), suitShade);
      this._mesh(gbA, MAT.cloth, J['arm' + side], -1, false, 0.011);

      J['elbow' + side] = this._joint(J['arm' + side], 0, -armLen, 0);
      const gbE = new GeoBuilder();
      // 肘の関節（上腕・前腕の間を丸く埋める。段差なし）
      gbE.add(GEO.sphMid, M(0, 0.002, 0, 0.0365, 0.038, 0.0365), suit);
      addLimb(gbE, suit, foreLen, 0.036 * build, 0.028 * build, 0.95, 0.04);
      // 肘パッド（小さめ・控えめなふくらみ）
      gbE.add(GEO.sphLo, M(0, 0.004, -0.024, 0.025, 0.030, 0.014), suitShade);
      gbE.add(GEO.box, M(0, 0.006, 0.038, 0.018, 0.007, 0.008), glow);
      // 前腕：トリガー発光ブレスレットと袖口
      gbE.add(GEO.cyl, M(0, -foreLen + 0.088, 0, 0.0325 * build, 0.022, 0.0325 * build), dark);
      gbE.add(GEO.cyl, M(0, -foreLen + 0.080, 0, 0.0335 * build, 0.006, 0.0335 * build), glow);
      gbE.add(GEO.cyl, M(0, -foreLen + 0.030, 0, 0.0305 * build, 0.070, 0.0305 * build), glove);
      this._mesh(gbE, MAT.cloth, J['elbow' + side], -1, false, 0.01);

      J['wrist' + side] = this._joint(J['elbow' + side], 0, -foreLen, 0);
      const gh = handGeo(glove, glove, true, accent);
      this._mesh(gh, MAT.leather, J['wrist' + side], 0, true, 0.007);
      const gm = mittenGeo(glove);
      const mitt = this._mesh(gm, MAT.leather, J['wrist' + side], 1, true, 0);
      if (mitt) mitt.userData.mitt = true;
    }

    // ---- 脚（膝を滑らかにつなぐ） ----
    const thighLen = 0.42, shinLen = 0.40;
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? 1 : -1;
      J['thigh' + side] = this._joint(J.hips, s * 0.088 * build, -0.045, 0);
      const gbT = new GeoBuilder();
      addLimb(gbT, pants, thighLen, 0.082 * build, 0.065 * build, 1.0, 0.035);
      // 腿のポーチとバンド
      gbT.add(GEO.box, M(s * 0.070 * build, -0.26, 0.012, 0.044, 0.095, 0.074, 0, 0, s * 0.1), dark);
      gbT.add(GEO.box, M(s * 0.070 * build, -0.235, 0.051, 0.040, 0.013, 0.007), accent);
      gbT.add(GEO.box, M(s * 0.086 * build, -0.13, 0.0, 0.007, 0.115, 0.017), glow);
      gbT.add(GEO.cyl, M(0, -0.375, 0, 0.067 * build, 0.025, 0.063 * build), accent);
      // 腿の布のシワ（内もも側）
      gbT.add(GEO.sphLo, M(-s * 0.040 * build, -0.20, 0.030, 0.022, 0.055, 0.020, 0.1, 0, s * 0.2), pantsShade);
      this._mesh(gbT, MAT.cloth, J['thigh' + side], -1, false, 0.012);

      J['shin' + side] = this._joint(J['thigh' + side], 0, -thighLen, 0);
      const gbS = new GeoBuilder();
      // 膝の関節（pants色で大腿・下腿の間を丸く埋める）
      gbS.add(GEO.sphMid, M(0, 0.002, 0, 0.066 * build, 0.068, 0.064 * build), pants);
      addLimb(gbS, pants, shinLen, 0.064 * build, 0.042 * build, 1.0, 0.04);
      // 膝パッド
      gbS.add(GEO.sphLo, M(0, 0.004, 0.030, 0.050, 0.056, 0.038), suitShade);
      gbS.add(GEO.box, M(0, 0.006, 0.062, 0.028, 0.009, 0.008), glow);
      // すね当て
      gbS.add(GEO.box, M(0, -0.16, 0.044, 0.056, 0.185, 0.020, 0.05, 0, 0), accent);
      gbS.add(GEO.box, M(0, -0.16, 0.056, 0.011, 0.145, 0.007, 0.05, 0, 0), glow);
      this._mesh(gbS, MAT.cloth, J['shin' + side], -1, false, 0.012);
      // ブーツの筒（革の質感）とトップの縁
      const gbBS = new GeoBuilder();
      const bootH = 0.19;
      const bg = limbGeo(0.049 * build, 0.044 * build, bootH, 16, 0.02);
      gbBS.add(bg, M(0, -shinLen + 0.01 + bootH, 0, 1, 1, 1.06), boot); bg.dispose();
      gbBS.add(GEO.cyl, M(0, -shinLen + 0.19, 0, 0.050 * build, 0.028, 0.053 * build), accent);
      this._mesh(gbBS, MAT.leather, J['shin' + side], -1, false, 0.009);

      J['ankle' + side] = this._joint(J['shin' + side], 0, -shinLen, 0);
      const gbF = new GeoBuilder();
      gbF.add(GEO.sphMid, M(0, -0.045, 0.0, 0.050, 0.050, 0.055), boot);
      gbF.add(GEO.sphMid, M(0, -0.052, 0.05, 0.050, 0.042, 0.105), boot);
      gbF.add(GEO.sphLo, M(0, -0.055, 0.135, 0.046, 0.038, 0.050), boot);
      gbF.add(GEO.box, M(0, -0.086, 0.05, 0.086, 0.020, 0.198), new THREE.Color(0x0a0b0e));
      gbF.add(GEO.box, M(0, -0.032, 0.10, 0.060, 0.011, 0.058), accent);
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
    gb.add(GEO_FAR.cyl, M(0, 0.94, 0, 0.17, 0.5, 0.13), prim);
    gb.add(GEO_FAR.sph, M(0, 1.19, 0, 0.19, 0.22, 0.14), prim);
    gb.add(GEO_FAR.sph, M(0, 1.66, 0, 0.1, 0.115, 0.105), skin);
    // 遠景（LOD2）も頭頂〜後頭部の下（襟足）まで髪で覆う（後ろから地肌が見えないように）
    gb.add(GEO_FAR.sph, M(0, 1.705, -0.006, 0.108, 0.108, 0.115), hairC);
    gb.add(GEO_FAR.sphLo, M(0, 1.64, -0.036, 0.104, 0.098, 0.083), hairC);
    for (const s of [-1, 1]) {
      gb.add(GEO_FAR.cyl, M(s * 0.19, 1.3, 0, 0.05, 0.56, 0.045), prim);
      gb.add(GEO_FAR.cyl, M(s * 0.09, 0.48, 0, 0.07, 0.94, 0.07), pants);
    }
    const m = new THREE.Mesh(gb.build(), MAT.cloth);
    m.castShadow = true; m.receiveShadow = true;
    m.visible = false;
    this.root.add(m);
    this.farMesh = m;
    // 影プロキシ：遠景モデルと同じ形の影専用メッシュ（mobile 等で詳細メッシュの影を落とさない代わりに使う）
    const sp = new THREE.Mesh(m.geometry, SHADOW_ONLY_MAT);
    sp.castShadow = false; sp.receiveShadow = false;
    sp.renderOrder = -10;
    sp.visible = false;
    this.root.add(sp);
    this.shadowProxy = sp;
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

  // 影を落とすメッシュを現在のLODに応じて切り替える（遠いキャラの影は切って軽くする）
  _applyCast() {
    const on = this.lod <= this.castMaxLod;
    for (const m of this.meshes) m.castShadow = on && !m.userData.noCast;
  }

  setLOD(level) {
    if (this.lod === level) { this._applyCast(); return; }
    this.lod = level;
    const far = level >= 2;
    if (this.farMesh) this.farMesh.visible = far;
    for (const m of this.meshes) {
      if (far) { m.visible = false; continue; }
      const l0 = this.lod0.includes(m), l1 = this.lod1.includes(m);
      m.visible = l0 ? level === 0 : l1 ? level <= 1 : true;
    }
    this._applyCast();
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
    // 近接武器の構え：斬撃・ガード中は速やかに構えへ移り、斬撃後は約1.5秒そのまま保つ。
    // それ以外は両腕を自然に下ろした待機（走りは腕を振る）。銃は従来どおり。
    if (st.melee) {
      if (st.slashT > 0) this.meleeHoldT = 1.5;
      else this.meleeHoldT = Math.max(0, this.meleeHoldT - dt);
      const wantCombat = (st.slashT > 0 || st.guard || this.meleeHoldT > 0) ? 1 : 0;
      const ck = 1 - Math.exp(-dt * (wantCombat > this.combatW ? 22 : 9));
      this.combatW += (wantCombat - this.combatW) * ck;
    } else {
      this.meleeHoldT = 0;
      this.combatW += (0 - this.combatW) * (1 - Math.exp(-dt * 16));
    }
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
      // 刀：右手の延長。斬撃中は振り抜く（＝構えの姿勢。combatW=1 で従来どおり）
      const sw = st.slashT > 0 ? 1 - st.slashT / Math.max(0.001, st.slashDur) : 0;
      const e = sw < 0.5 ? 2 * sw * sw : 1 - ((-2 * sw + 2) ** 2) / 2;
      let sy = 0.75, sp2 = -0.25, sr = 0.5;
      if (st.slashT > 0) {
        if (st.slashStep === 0) { sy = 1.2 - 2.3 * e; sp2 = -0.52 + 0.34 * e; sr = 0.95 - 1.5 * e; }
        else if (st.slashStep === 1) { sy = -1.1 + 2.3 * e; sp2 = -0.46 + 0.28 * e; sr = -0.55 + 1.35 * e; }
        else { sy = 0.12; sp2 = -1.45 + 1.95 * e; sr = 0.18; }
      } else if (st.guard) { sy = 0.2; sp2 = -0.1; sr = 0.15; }
      const cpx = -0.215 + sway * 0.4, cpy = 0.99 + bob * 0.7, cpz = 0.215;
      const cpitch = sp2 + (st.pitch || 0) * 0.4;
      // 待機：両腕を下ろし、刀を右下に下げる（走りでは歩幅に合わせて腕を振る）
      const ID = MELEE_IDLE[st.weaponKey] || MELEE_IDLE.kogetsu;
      const runK2 = clamp((st.speed || 0) / 5.5, 0, 1);
      // 走り：右手（刀）は歩幅に合わせて前後に大きく振る（従来の約3倍）。振り切っても切先が地面に届かないよう、
      // 振り幅に応じて手を少し持ち上げ、刀の向きも少し起こす。
      const swing = Math.sin(this._gait) * 0.22 * runK2;
      const ix = ID.x + sway * 0.5;
      const iy = ID.y + bob * 0.7 + Math.abs(swing) * 0.14;
      const iz = ID.z + swing;
      const ipitch = ID.pitch + Math.abs(swing) * 0.25 + (st.pitch || 0) * 0.12;
      const iyaw = ID.yaw - swing * 0.6;
      // 右手首が無理なく握れるよう、握りのロールを前腕の向きに合わせる
      //（+X(roll) = A cos r + B sin r が肩→手の方向に最も近くなる r を選ぶ）
      const bd = this.look.build || 1;
      const gx0 = ix - 0.08 * Math.cos(ipitch) * Math.sin(iyaw), gy0 = iy + 0.08 * Math.sin(ipitch), gz0 = iz - 0.08 * Math.cos(ipitch) * Math.cos(iyaw);
      let fx = gx0 + 0.162 * bd * 0.87, fy = gy0 - 1.42, fz = gz0;
      const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
      const Ax = -Math.cos(iyaw), Az = Math.sin(iyaw);
      const Bx = -Math.sin(ipitch) * Math.sin(iyaw), By = Math.cos(ipitch), Bz = -Math.sin(ipitch) * Math.cos(iyaw);
      const iroll = Math.atan2(fx * Bx + fy * By + fz * Bz, fx * Ax + fz * Az);
      const w = this.combatW;
      px = lerp(ix, cpx, w); py = lerp(iy, cpy, w); pz = lerp(iz, cpz, w);
      pitch = lerp(ipitch, cpitch, w); yaw = lerp(iyaw, sy, w); roll = lerp(iroll, sr, w);
    } else {
      px = lerp(CARRY.x, AIM_P.x, aim) + sway * 0.5;
      py = lerp(CARRY.y, AIM_P.y, aim) - cw * 0.06 + bob * (0.8 - aim * 0.5);
      pz = lerp(CARRY.z, AIM_P.z, aim) - dashK * 0.045;
      pitch = lerp(CARRY.pitch, AIM_P.pitch, aim) - (st.recoil || 0) * 0.5;
      yaw = lerp(CARRY.yaw, 0, aim);
      roll = lerp(CARRY.roll, 0, aim) + (st.reloadT > 0 ? Math.sin(st.reloadT * 9) * 0.12 * (st.reloadK || 0) : 0) + sway * 0.6;
    }
    const kk = 1 - Math.exp(-dt * (melee ? 20 : (aim > 0.5 ? 18 : 12)));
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
    const cw = melee ? this.combatW : 1;
    // 右：銃把／柄（ワールド→clavローカル）
    const gR = J.weapon.localToWorld(melee ? _hvG.set(0, -0.01, 0.08) : _hvG.set(0, -0.058, 0.085));
    gR.applyMatrix4(_hmB.copy(J.clavR.matrixWorld).invert());
    if (melee && cw < 0.999) {
      _hvPole.copy(POLE_R).multiplyScalar(cw).addScaledVector(POLE_R_IDLE, 1 - cw);
      this._ik('R', gR, _hvPole, dt, 1);
    } else {
      this._ik('R', gR, POLE_R, dt, 1);
    }
    // 左：フォアグリップ（刀は構えの時だけ添え、待機・走りでは脱力して体の脇に下ろす）
    if (melee) {
      const tw = (this.look.build || 1) * 0.87;
      // 走り：左腕も右腕（刀）と逆位相で前後に大きく振る。構え(cw)へ移るにつれて振りは止まる。
      const runK2 = clamp((st.speed || 0) / 5.5, 0, 1);
      const lsw = -Math.sin(this._gait) * 0.20 * runK2 * (1 - cw);
      const ix = 0.075 * tw + 0.05, iy = -0.515 + Math.abs(lsw) * 0.10, iz = 0.035 + lsw;
      _hvG2.set(
        lerp(ix, 0.06, cw),
        lerp(iy, -0.33, cw),
        lerp(iz, 0.13, cw),
      );
      this._ik('L', _hvG2, cw > 0.5 ? POLE_L_GUARD : POLE_L, dt, 1);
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
    if (melee && cw < 0.999) _hq4.slerp(RELAX_WRIST_L, 1 - cw);   // 左手は武器の向きに合わせず脱力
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
