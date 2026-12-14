// ===== 人間型モデル（骨格・顔・髪・指・LOD・二人骨IK） =====
// 外部アセットは使わず、すべて手続き生成。頂点カラーで質感差を1マテリアルにまとめ、
// 描画コールを抑えつつ「人間らしいシルエット」を目指す。
import * as THREE from 'three';
import { DEFAULT_LOOK } from './config.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- 共有マテリアル（全キャラ共通・頂点カラーで色分け） ----------
const MAT = {
  cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.06, envMapIntensity: 0.7 }),
  metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.72, envMapIntensity: 1.0 }),
  skin: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56, metalness: 0.0, emissive: 0x4a2414, emissiveIntensity: 0.2, envMapIntensity: 0.55 }),
  hair: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.66, metalness: 0.08, envMapIntensity: 0.6 }),
  eye: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.09, metalness: 0.0, envMapIntensity: 1.4 }),
};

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
  sphHi: new THREE.SphereGeometry(1, 24, 18),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14, 1),
};

function cylGeo(rTop, rBot, h, seg = 14, folds = 0) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1);
  g.translate(0, -h / 2, 0);
  if (folds) fold(g, folds, 3, 9);
  return g;
}

function addLimb(gb, col, len, rTop, rBot, zScale = 1, folds = 0) {
  const g = cylGeo(rTop, rBot, len, 12, folds);
  gb.add(g, M(0, 0, 0, 1, 1, zScale), col);
  g.dispose();
  // 関節の玉
  gb.add(GEO.sph, M(0, 0, 0, rTop * 1.02, rTop * 0.98, rTop * 1.02 * zScale), col);
}

// ---------- 頭部（顎の細り・鼻・眉弓・耳） ----------
function headGeo(skinCol) {
  const gb = new GeoBuilder();
  const g = new THREE.SphereGeometry(0.1, 22, 16);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y < 0) {
      const t = Math.min(1, -y / 0.1);
      const narrow = 1 - 0.46 * Math.pow(t, 1.5);       // 顎に向けて細く
      x *= narrow;
      z = z * (0.55 + 0.45 * narrow) + t * t * 0.012;    // 顎先を前へ
    } else if (z < 0) z *= 1.06;                          // 後頭部
    if (y > 0.045) x *= 1 - (y - 0.045) * 1.2;            // 頭頂を丸く
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  gb.add(g, M(0, 0.086, 0, 1.0, 1.16, 1.04), skinCol);
  g.dispose();
  // 鼻
  const nose = new THREE.ConeGeometry(0.019, 0.052, 5);
  nose.rotateX(Math.PI / 2);
  gb.add(nose, M(0, 0.070, 0.104, 1, 1, 0.8), skinCol);
  nose.dispose();
  // 眉弓
  gb.add(GEO.box, M(0, 0.113, 0.083, 0.088, 0.012, 0.024), skinCol);
  // 頬骨
  for (const sx of [-1, 1]) gb.add(GEO.sph, M(sx * 0.052, 0.072, 0.062, 0.026, 0.018, 0.022), skinCol);
  // 耳
  for (const sx of [-1, 1]) {
    gb.add(GEO.sph, M(sx * 0.093, 0.086, -0.004, 0.012, 0.03, 0.021), skinCol);
  }
  return gb;
}

function faceGeo(look) {
  const gb = new GeoBuilder();
  const white = new THREE.Color(0.92, 0.92, 0.94);
  const iris = new THREE.Color().setHex(0x2c4a63).lerp(new THREE.Color(look.hair), 0.25);
  const dark = new THREE.Color(0.05, 0.045, 0.05);
  const lip = new THREE.Color(0.42, 0.2, 0.19);
  for (const sx of [-1, 1]) {
    gb.add(GEO.sphHi, M(sx * 0.032, 0.097, 0.0805, 0.019, 0.0142, 0.012), white);
    gb.add(GEO.sphHi, M(sx * 0.032, 0.0965, 0.0905, 0.0095, 0.0095, 0.005), iris);
    gb.add(GEO.sphHi, M(sx * 0.032, 0.0965, 0.0945, 0.0042, 0.0042, 0.003), dark);
    // 上まぶたのライン
    gb.add(GEO.box, M(sx * 0.032, 0.1095, 0.084, 0.038, 0.0035, 0.008, -0.2, 0, sx * 0.1), dark);
  }
  // 口
  gb.add(GEO.box, M(0, 0.030, 0.093, 0.036, 0.0055, 0.008), lip);
  return gb;
}

function hairGeo(look) {
  const gb = new GeoBuilder();
  const base = new THREE.Color().setHex(look.hair);
  const hi = base.clone().multiplyScalar(1.45);
  const style = look.hairStyle | 0;
  // 頭頂のクラウン（前髪の生え際より上だけ）
  const crown = new THREE.SphereGeometry(0.106, 22, 10, 0, Math.PI * 2, 0, Math.PI * 0.34);
  gb.add(crown, M(0, 0.088, -0.004, 1.05, 1.18, 1.06), base);
  crown.dispose();
  // 側面・後頭部（顔の正面は空ける）
  const back = new THREE.SphereGeometry(0.107, 22, 14, Math.PI / 2 + 0.95, Math.PI * 2 - 1.9, 0, Math.PI * 0.70);
  gb.add(back, M(0, 0.088, -0.004, 1.05, 1.2, 1.08), base);
  back.dispose();
  // 後ろ髪のボリューム
  gb.add(GEO.sph, M(0, 0.062, -0.052, 0.09, 0.082, 0.055), base);
  // もみあげ
  for (const sx of [-1, 1]) gb.add(GEO.box, M(sx * 0.089, 0.082, 0.012, 0.013, 0.045, 0.026, 0, 0, sx * 0.08), base);
  // 前髪（額に沿って下ろす）
  const nBang = style === 2 ? 5 : 4;
  for (let i = 0; i < nBang; i++) {
    const f = (i / (nBang - 1)) - 0.5;
    const len = style === 2 ? 0.055 : 0.04;
    gb.add(GEO.box, M(f * 0.12, 0.145 - Math.abs(f) * 0.016, 0.072 - Math.abs(f) * 0.016,
      0.032, len, 0.03, 0.3 + Math.abs(f) * 0.15, f * 0.45, f * 0.2), i % 2 ? hi : base);
  }
  if (style === 1) { // 逆立てた束
    for (let i = 0; i < 5; i++) {
      const f = (i / 4) - 0.5;
      gb.add(GEO.box, M(f * 0.1, 0.182, -0.01, 0.028, 0.06, 0.03, -0.45 + f * 0.6, 0, f * 0.5), base);
    }
  } else if (style === 2) { // 長め（後ろに流す）
    gb.add(GEO.sph, M(0, 0.045, -0.078, 0.085, 0.115, 0.045), base);
    for (const sx of [-1, 1]) gb.add(GEO.box, M(sx * 0.078, 0.015, -0.055, 0.032, 0.17, 0.045, 0.08, 0, sx * 0.07), base);
  }
  // 眉（髪と同じマテリアル）
  for (const sx of [-1, 1]) gb.add(GEO.box, M(sx * 0.034, 0.1215, 0.0895, 0.036, 0.008, 0.012, -0.12, 0, sx * 0.16), base);
  return gb;
}

// ---------- 手（指あり／ミトン） ----------
function handGeo(col, gloveCol, grip = true) {
  const gb = new GeoBuilder();
  // 手のひら
  gb.add(GEO.box, M(0, -0.045, 0, 0.072, 0.085, 0.036), gloveCol);
  gb.add(GEO.sph, M(0, -0.006, 0, 0.036, 0.03, 0.019), gloveCol);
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
    this._gait = Math.random() * 6.28;
    this.aimW = 0;
    this.crouchW = 0;
    this._wpos = V3(0, 1.1, 0.2);
    this._wrot = new THREE.Euler(-0.5, 0, 0, 'YXZ');
    this._tmp = new THREE.Vector3();
    this._q1 = new THREE.Quaternion();
    this._build();
    this._buildFar();
    this.setLOD(0);
  }

  _mesh(gb, mat, parent, lod = -1, noShadow = false) {
    if (gb.empty) return null;
    const m = new THREE.Mesh(gb.build(), mat);
    m.castShadow = mat !== MAT.eye && !noShadow;
    m.receiveShadow = true;
    parent.add(m);
    this.meshes.push(m);
    if (lod === 0) this.lod0.push(m);
    if (lod === 1) this.lod1.push(m);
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
    const glow = accent.clone().multiplyScalar(2.4);
    const pants = prim.clone().multiplyScalar(0.28).lerp(new THREE.Color(0x101318), 0.55);
    const dark = new THREE.Color(0x14161c);
    const boot = new THREE.Color(0x0e1015);
    const glove = new THREE.Color(0x1b1e25).lerp(prim, 0.18);
    const pad = sec.clone().multiplyScalar(0.55).lerp(new THREE.Color(0x16181e), 0.4);
    const skin = new THREE.Color().setHex(L.skin);
    const build = L.build || 1;
    const scl = L.height || 1;

    const root = this.root;
    root.scale.setScalar(scl);  // 身長差はルートの等倍スケールで（足元基準）
    const J = this.J;

    // ---- 骨盤 ----
    J.hips = this._joint(root, 0, 0.94, 0);
    const gbHip = new GeoBuilder();
    gbHip.add(GEO.cyl, M(0, 0.09 * build, 0, 0.132 * build, 0.19, 0.135 * build, 0, 0, 0, 0, 0, 0), pants);
    gbHip.add(GEO.sph, M(0, 0.085, 0, 0.138 * build, 0.11, 0.104 * build), pants);
    // ベルト
    gbHip.add(GEO.cyl, M(0, -0.03, 0, 0.142 * build, 0.055, 0.142 * build), dark);
    gbHip.add(GEO.box, M(0, -0.03, 0.098 * build, 0.05, 0.04, 0.02), accent);
    // 腰の装甲
    for (const s of [-1, 1]) gbHip.add(GEO.box, M(s * 0.125 * build, 0.01, 0.01, 0.045, 0.1, 0.13, 0, 0, s * 0.16), pad);
    this._mesh(gbHip, MAT.cloth, J.hips);

    // ---- 脊椎 ----
    J.spine = this._joint(J.hips, 0, 0.085, 0);
    const gbSpine = new GeoBuilder();
    gbSpine.add(GEO.cyl, M(0, 0.07, 0, 0.116 * build, 0.1, 0.088 * build), suitDark);
    this._mesh(gbSpine, MAT.cloth, J.spine);

    // ---- 胸 ----
    J.chest = this._joint(J.spine, 0, 0.14, 0);
    const gbChest = new GeoBuilder();
    const chestR = 0.148 * build;
    const cg = new THREE.CylinderGeometry(chestR * 1.1, chestR * 0.86, 0.30, 16, 2);
    cg.translate(0, 0.15, 0);
    fold(cg, 0.022, 3, 8);
    gbChest.add(cg, M(0, 0, 0, 1, 1, 0.72), suit);
    cg.dispose();
    // 胸板（装甲パネル）
    const panel = new THREE.CylinderGeometry(chestR * 1.155, chestR * 0.95, 0.22, 16, 1, true, -0.85, 1.7);
    panel.translate(0, 0.185, 0);
    gbChest.add(panel, M(0, 0, 0, 1, 1, 0.755), pad);
    panel.dispose();
    // 肩まわりの三角筋部
    for (const s of [-1, 1]) gbChest.add(GEO.sph, M(s * 0.145 * build, 0.28, 0, 0.072, 0.062, 0.062), suit);
    // 首もと
    gbChest.add(GEO.cyl, M(0, 0.31, 0, 0.062 * build, 0.04, 0.058 * build), suitDark);
    // トリガー発光ライン
    gbChest.add(GEO.box, M(0, 0.24, 0.104 * build, 0.011, 0.20, 0.006), glow);
    for (const s of [-1, 1]) {
      gbChest.add(GEO.box, M(s * 0.055, 0.2, 0.1 * build, 0.006, 0.11, 0.006, 0, 0, s * 0.12), glow);
      // 肩ベルト
      gbChest.add(GEO.box, M(s * 0.06, 0.13, 0.09 * build, 0.035, 0.12, 0.012, 0, 0, s * 0.5), accent);
    }
    // 背中の発光ライン
    gbChest.add(GEO.box, M(0, 0.2, -0.104 * build, 0.09, 0.008, 0.005), glow);
    this._mesh(gbChest, MAT.cloth, J.chest);

    // ---- 首 ----
    J.neck = this._joint(J.chest, 0, 0.30, 0);
    const gbNeck = new GeoBuilder();
    gbNeck.add(GEO.cyl, M(0, 0.075, 0.002, 0.052 * build, 0.09, 0.048 * build), skin);
    this._mesh(gbNeck, MAT.skin, J.neck);

    // ---- 頭 ----
    J.head = this._joint(J.neck, 0, 0.085, 0);
    this._mesh(headGeo(skin), MAT.skin, J.head);
    this._mesh(faceGeo(L), MAT.eye, J.head, 0);
    const hair = hairGeo(L);
    this._mesh(hair, MAT.hair, J.head);

    // ---- 腕 ----
    const armLen = 0.285, foreLen = 0.26;
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? 1 : -1;
      J['clav' + side] = this._joint(J.chest, s * 0.10 * build, 0.255, 0);
      J['arm' + side] = this._joint(J['clav' + side], s * 0.085 * build, 0, 0);
      const gbA = new GeoBuilder();
      // 肩の装甲
      gbA.add(GEO.sph, M(0, 0.01, 0, 0.062, 0.055, 0.06), pad);
      addLimb(gbA, suit, armLen, 0.055 * build, 0.042 * build, 0.95, 0.03);
      // 袖のシワ
      gbA.add(GEO.cyl, M(0, -0.16, 0, 0.05 * build, 0.025, 0.048 * build), suitDark);
      this._mesh(gbA, MAT.cloth, J['arm' + side]);

      J['elbow' + side] = this._joint(J['arm' + side], 0, -armLen, 0);
      const gbE = new GeoBuilder();
      addLimb(gbE, suit, foreLen, 0.042 * build, 0.033 * build, 0.95, 0.03);
      // 肘パッド
      gbE.add(GEO.sph, M(0, 0.002, 0, 0.046, 0.045, 0.046), pad);
      // 手首のグローブ
      gbE.add(GEO.cyl, M(0, -foreLen + 0.03, 0, 0.036 * build, 0.075, 0.036 * build), glove);
      this._mesh(gbE, MAT.cloth, J['elbow' + side]);

      J['wrist' + side] = this._joint(J['elbow' + side], 0, -foreLen, 0);
      const gh = handGeo(glove, glove, true);
      this._mesh(gh, MAT.cloth, J['wrist' + side], 0, true);
      const gm = mittenGeo(glove);
      const mitt = this._mesh(gm, MAT.cloth, J['wrist' + side], 1, true);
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
      gbT.add(GEO.box, M(s * 0.068 * build, -0.26, 0.012, 0.045, 0.1, 0.075, 0, 0, s * 0.1), dark);
      gbT.add(GEO.box, M(s * 0.068 * build, -0.235, 0.05, 0.04, 0.014, 0.006), accent);
      this._mesh(gbT, MAT.cloth, J['thigh' + side]);

      J['shin' + side] = this._joint(J['thigh' + side], 0, -thighLen, 0);
      const gbS = new GeoBuilder();
      addLimb(gbS, pants, shinLen, 0.064 * build, 0.042 * build, 1.0, 0.03);
      // 膝パッド
      gbS.add(GEO.sph, M(0, 0.005, 0.012, 0.052, 0.055, 0.05), pad);
      // ブーツ上部
      gbS.add(GEO.cyl, M(0, -shinLen + 0.085, 0, 0.046 * build, 0.17, 0.05 * build), boot);
      this._mesh(gbS, MAT.cloth, J['shin' + side]);

      J['ankle' + side] = this._joint(J['shin' + side], 0, -shinLen, 0);
      const gbF = new GeoBuilder();
      gbF.add(GEO.sph, M(0, -0.045, 0.0, 0.05, 0.05, 0.055), boot);
      gbF.add(GEO.box, M(0, -0.055, 0.045, 0.086, 0.07, 0.19), boot);
      gbF.add(GEO.sph, M(0, -0.055, 0.135, 0.042, 0.035, 0.04), boot);
      gbF.add(GEO.box, M(0, -0.088, 0.05, 0.09, 0.016, 0.2), new THREE.Color(0x08090c));
      this._mesh(gbF, MAT.cloth, J['ankle' + side], -1, true);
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
    const gb = new GeoBuilder();
    gb.add(GEO.cyl, M(0, 0.94, 0, 0.17, 0.5, 0.13), prim);
    gb.add(GEO.sph, M(0, 1.19, 0, 0.19, 0.22, 0.14), prim);
    gb.add(GEO.sph, M(0, 1.68, 0, 0.1, 0.115, 0.105), skin);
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

  setLOD(level) {
    if (this.lod === level) return;
    this.lod = level;
    const far = level >= 2;
    if (this.farMesh) this.farMesh.visible = far;
    for (const m of this.meshes) {
      if (far) { m.visible = false; continue; }
      const l0 = this.lod0.includes(m), l1 = this.lod1.includes(m);
      m.visible = l0 ? level === 0 : l1 ? level <= 1 : true;
      if (m.material !== MAT.eye) m.castShadow = level <= 1;
    }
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
    const sp = st.speed;
    const runK = clamp((sp - 3.6) / 4.8, 0, 1);
    const moveK = clamp(sp / 3.6, 0, 1);
    const amp = moveK * (0.55 + 0.45 * runK);
    if (st.onGround && sp > 0.3) this._gait += dt * (2.4 + sp * 1.0);
    const s1 = Math.sin(this._gait), c1 = Math.cos(this._gait);
    this.aimW += (clamp(st.aim || 0, 0, 1) - this.aimW) * (1 - Math.exp(-dt * 11));
    const cr = clamp(st.crouch || 0, 0, 1);
    this.crouchW += (cr - this.crouchW) * (1 - Math.exp(-dt * 10));
    const cw = this.crouchW;
    const aim = this.aimW;
    const k = 1 - Math.exp(-dt * 16);

    // --- 脚 ---
    const thighAmp = 0.78 * amp * (1 - cw * 0.55);
    let thL = -s1 * thighAmp, thR = s1 * thighAmp;
    let knL = (0.1 + Math.max(0, -c1) * 1.15) * amp;
    let knR = (0.1 + Math.max(0, c1) * 1.15) * amp;
    let ftL = 0, ftR = 0;
    let hipsY = 0.94 + Math.abs(s1) * 0.035 * amp - runK * 0.02;
    let hipsRoll = 0, hipsYaw = 0;

    if (st.onGround) {
      // しゃがみ
      hipsY -= cw * 0.30;
      thL += cw * -1.05; thR += cw * -0.95;
      knL += cw * 1.85; knR += cw * 1.75;
      ftL += cw * -0.75; ftR += cw * -0.75;
    } else {
      const up = st.velY > 0.5;
      thL = up ? -0.75 : -0.28; thR = up ? -0.15 : 0.22;
      knL = up ? 1.15 : 0.42; knR = up ? 0.35 : 0.55;
      ftL = -0.15; ftR = -0.25;
    }
    if (st.dashT > 0) { thL = -0.5; thR = 0.35; knL = 0.7; knR = 0.9; }
    if (st.landK > 0) { hipsY -= st.landK * 0.12; knL += st.landK * 0.5; knR += st.landK * 0.5; }
    // 歩行時の腰の揺れ
    hipsRoll = s1 * 0.045 * amp;
    hipsYaw = -s1 * 0.07 * amp;

    lp(J.hips.position, 'y', hipsY, k);
    lp(J.hips.rotation, 'z', hipsRoll, k);
    lp(J.hips.rotation, 'y', hipsYaw, k);
    lp(J.thighL.rotation, 'x', thL + cw * -0.05, k);
    lp(J.thighR.rotation, 'x', thR + cw * -0.05, k);
    lp(J.thighL.rotation, 'z', 0.03, k);
    lp(J.thighR.rotation, 'z', -0.03, k);
    lp(J.shinL.rotation, 'x', knL, k);
    lp(J.shinR.rotation, 'x', knR, k);
    lp(J.ankleL.rotation, 'x', ftL + (this._gait % 1) * 0.02, k);
    lp(J.ankleR.rotation, 'x', ftR, k);

    // --- 体幹 ---
    let torsoX = runK * 0.16 + amp * 0.06 + cw * 0.22;
    if (st.dashT > 0) torsoX += 0.28;
    let torsoY = s1 * 0.05 * amp;
    if (st.hitT > 0) torsoX -= st.hitT * 1.1;
    lp(J.spine.rotation, 'x', torsoX * 0.5, k);
    lp(J.spine.rotation, 'y', torsoY * 0.4, k);
    lp(J.chest.rotation, 'x', torsoX * 0.5 + aim * 0.06 - (st.recoil || 0) * 0.22, k);
    lp(J.chest.rotation, 'y', torsoY * 0.6, k);
    lp(J.chest.rotation, 'z', -hipsRoll * 0.5, k);
    // 呼吸
    const br = Math.sin(st.time * 1.7) * 0.012;
    J.chest.scale.setScalar(1 + br * 0.5 + cw * 0.02);

    // --- 頭 ---
    const headPitch = clamp((st.pitch || 0) * 0.55 - torsoX * 0.7, -0.6, 0.5) + (st.hitT > 0 ? -st.hitT * 0.9 : 0);
    lp(J.head.rotation, 'x', headPitch, k);
    lp(J.head.rotation, 'y', -torsoY * 1.4 + (this._idleLook || 0), k);
    lp(J.neck.rotation, 'x', headPitch * 0.35, k);

    // --- 武器のポジション（モデル空間） ---
    this._poseWeapon(dt, st, aim, cw, runK);

    // --- 腕IK ---
    this._solveArms(dt, st, aim);
  }

  _poseWeapon(dt, st, aim, cw, runK) {
    const J = this.J;
    // 目標：非エイム＝腰だめ、エイム＝頬付け（CARRY / AIM_P は共有の定数）
    AIM_P.pitch = st.pitch || 0;
    const melee = st.melee;
    let px, py, pz, pitch, yaw, roll;
    if (melee) {
      // 刀：右手の延長。斬撃中は振り抜く
      const sw = st.slashT > 0 ? 1 - st.slashT / Math.max(0.001, st.slashDur) : 0;
      const e = sw < 0.5 ? 2 * sw * sw : 1 - ((-2 * sw + 2) ** 2) / 2;
      let sy = 0.75, sp2 = -0.25, sr = 0.5;
      if (st.slashT > 0) {
        if (st.slashStep === 0) { sy = 1.15 - 2.2 * e; sp2 = -0.5 + 0.3 * e; sr = 0.9 - 1.4 * e; }
        else if (st.slashStep === 1) { sy = -1.05 + 2.2 * e; sp2 = -0.45 + 0.25 * e; sr = -0.5 + 1.3 * e; }
        else { sy = 0.1; sp2 = -1.4 + 1.9 * e; sr = 0.15; }
      } else if (st.guard) { sy = 0.2; sp2 = -0.1; sr = 0.15; }
      px = -0.215; py = 0.99; pz = 0.215;
      pitch = sp2 + (st.pitch || 0) * 0.4; yaw = sy; roll = sr;
    } else {
      px = lerp(CARRY.x, AIM_P.x, aim);
      py = lerp(CARRY.y, AIM_P.y, aim) - cw * 0.06;
      pz = lerp(CARRY.z, AIM_P.z, aim);
      pitch = lerp(CARRY.pitch, AIM_P.pitch, aim) - (st.recoil || 0) * 0.5;
      yaw = lerp(CARRY.yaw, 0, aim);
      roll = lerp(CARRY.roll, 0, aim) + (st.reloadT > 0 ? Math.sin(st.reloadT * 9) * 0.12 * (st.reloadK || 0) : 0);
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

  _solveArms(dt, st) {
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
  }
}
