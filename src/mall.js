// ===== 新ステージ「市街地D（ショッピングモール）」 =====
// layout: 'mall' / 全体約140m四方（±70）。中央に3階建ての大型モール（80m×50m）。
// ・中央は3階までの吹き抜け（x±10, z±7）。各階を通路（幅8m）が囲み、渡り廊下を2本（2F=東西、3F=南北）。
// ・店は各階8（計24）。すべてに入口が2つ。店の壁とガラスは壊せる（タイル）。柱・床・外壁は壊れない（静的コライダー）。
// ・階段4か所（1F→2F×2、2F→3F×2）、止まっていて歩けるエスカレーター2か所（1F→2F、2F→3F）、屋上階段2か所（3F→屋上）。
// ・出入口は4方向（N/E/S/W）。
// ・AI用ナビ（全階・屋上・屋外）と、見えない階/店の描画カリングをここで構築する。
import * as THREE from 'three';

export const MALL = {
  halfX: 40, halfZ: 25, ix: 39.4, iz: 24.4, wallT: 0.6,
  floors: 3, floorH: 4, roofY: 12,
  atrium: { x0: -10, x1: 10, z0: -7, z1: 7 },
  sx: 18, sz: 15,
  entHalf: 3.2, entH: 3.7,
};

// 架空の店名（実在の店舗・原作の名前は使わない）
export const STORE_NAMES = [
  ['ミライマート', 'ハルカ書房', 'スカイ靴店', 'こもれび雑貨', 'アオゾラ電機', 'みなと薬局', 'ナナイロ化粧品', '森のパン工房'],
  ['モールシア', 'カザミヤ洋品', 'ツキノワスポーツ', 'ペンとインク', 'ゆめみせ玩具', 'カフェ ルミエール', 'スマートデジタル', 'きらめき雑貨'],
  ['フードコート ひだまり', 'レストラン星の灯', '本の森', 'アートギャラリー', 'ゲームパーク', 'くらしの雑貨つばめ', 'サロン 花', 'おもちゃ広場'],
];
const SIGN_CELLS = [...STORE_NAMES[0], ...STORE_NAMES[1], ...STORE_NAMES[2], 'グランベルモール', 'GRANBELL MALL'];

// 30. 低い外観ビル（道路・駐車場の外側）
const OUTER_BUILDINGS = [
  { key: 'N-A', x0: -62, z0: 42, x1: -32, z1: 58, h: 7.2, tint: [0.80, 0.78, 0.74], floors: 2 },
  { key: 'N-B', x0: 24, z0: 42, x1: 60, z1: 58, h: 8.4, tint: [0.70, 0.76, 0.82], floors: 2 },
  { key: 'S-A', x0: -60, z0: -58, x1: -28, z1: -42, h: 7.6, tint: [0.78, 0.72, 0.66], floors: 2 },
  { key: 'S-B', x0: 22, z0: -58, x1: 58, z1: -42, h: 9.0, tint: [0.74, 0.78, 0.76], floors: 2 },
  { key: 'E-A', x0: 56, z0: -30, x1: 68, z1: -6, h: 7.0, tint: [0.80, 0.76, 0.70], floors: 2 },
  { key: 'E-B', x0: 56, z0: 6, x1: 68, z1: 30, h: 8.2, tint: [0.72, 0.74, 0.80], floors: 2 },
  { key: 'W-A', x0: -68, z0: -30, x1: -56, z1: -6, h: 8.0, tint: [0.74, 0.78, 0.82], floors: 2 },
  { key: 'W-B', x0: -68, z0: 6, x1: -56, z1: 30, h: 7.2, tint: [0.80, 0.74, 0.68], floors: 2 },
];

function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

// ---- 店名・モール名の看板アトラス（1枚のテクスチャにまとめて1ドローコール） ----
function mallSignAtlas() {
  const cols = 2, rows = 16, cw = 512, ch = 64;
  const cv = makeCanvas(1024, 1024), g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 1024);
  const bgs = [['#12324f', '#1d5a86'], ['#4a1d2e', '#8a2f4a'], ['#1f3d23', '#2f6b3a'], ['#3a2a12', '#7a5320'], ['#2a1d4a', '#51358a'], ['#103a3a', '#1f6e6a']];
  const cols2 = ['#ffe9a8', '#ffffff', '#ffd7c2', '#d8f4ff', '#ffe1f0', '#e9ffd8'];
  for (let i = 0; i < SIGN_CELLS.length; i++) {
    const col = i % cols, row = (i / cols) | 0;
    const x = col * cw, y = row * ch;
    const bg = bgs[i % bgs.length];
    const gr = g.createLinearGradient(x, y, x + cw, y + ch);
    gr.addColorStop(0, bg[0]); gr.addColorStop(1, bg[1]);
    g.fillStyle = gr; g.fillRect(x, y, cw, ch);
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2; g.strokeRect(x + 3, y + 3, cw - 6, ch - 6);
    const name = SIGN_CELLS[i];
    let fs = 42; g.font = `bold ${fs}px "Hiragino Sans","Noto Sans JP",sans-serif`;
    while (g.measureText(name).width > cw - 44 && fs > 18) { fs -= 2; g.font = `bold ${fs}px "Hiragino Sans","Noto Sans JP",sans-serif`; }
    g.fillStyle = cols2[i % cols2.length]; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(name, x + cw / 2, y + ch / 2 + 2);
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  tex.userData = { shared: false };
  return {
    tex,
    uv: (i) => { const col = i % cols, row = (i / cols) | 0; return { u0: col * 0.5 + 0.004, u1: col * 0.5 + 0.496, v1: 1 - row / rows - 0.006, v0: 1 - (row + 1) / rows + 0.006 }; },
  };
}

// ---- 床タイル・天井パネルのテクスチャ（グレースケール：頂点カラーで色を付ける） ----
function mallFloorTileTexture() {
  const S = 256, n = 2, s = S / n, c = makeCanvas(S, S), g = c.getContext('2d');
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = ((i + j) % 2 === 0) ? 234 : 216;
    g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * s, j * s, s, s);
    const gr = g.createLinearGradient(i * s, j * s, i * s + s, j * s + s);
    gr.addColorStop(0, 'rgba(255,255,255,0.14)'); gr.addColorStop(1, 'rgba(0,0,0,0.08)');
    g.fillStyle = gr; g.fillRect(i * s, j * s, s, s);
  }
  g.strokeStyle = 'rgb(128,128,128)'; g.lineWidth = 7;
  for (let k = 0; k <= n; k++) {
    g.beginPath(); g.moveTo(k * s, 0); g.lineTo(k * s, S); g.stroke();
    g.beginPath(); g.moveTo(0, k * s); g.lineTo(S, k * s); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  t.userData = { shared: false };
  return t;
}
function mallCeilTexture() {
  const S = 256, c = makeCanvas(S, S), g = c.getContext('2d');
  g.fillStyle = 'rgb(232,232,232)'; g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgb(150,150,150)'; g.lineWidth = 6;
  g.strokeRect(3, 3, S - 6, S - 6);
  g.beginPath(); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.stroke();
  g.beginPath(); g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.stroke();
  g.fillStyle = 'rgba(0,0,0,0.05)'; g.fillRect(8, 8, S / 2 - 16, S / 2 - 16); g.fillRect(S / 2 + 8, S / 2 + 8, S / 2 - 16, S / 2 - 16);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  t.userData = { shared: false };
  return t;
}

// ---- 店ごとの壁・床の色（24店ぶん。隣り合う店がはっきり違って見えるよう彩度を上げたパステル） ----
const STORE_WALLS = [
  [0.96, 0.62, 0.50], [0.97, 0.85, 0.45], [0.48, 0.82, 0.56], [0.45, 0.70, 0.96],
  [0.68, 0.56, 0.96], [0.96, 0.55, 0.74], [0.42, 0.86, 0.82], [0.88, 0.70, 0.45],
  [0.96, 0.54, 0.54], [0.96, 0.80, 0.40], [0.42, 0.80, 0.46], [0.40, 0.66, 0.96],
  [0.72, 0.50, 0.96], [0.96, 0.50, 0.68], [0.36, 0.84, 0.78], [0.86, 0.66, 0.42],
  [0.98, 0.58, 0.44], [0.96, 0.78, 0.38], [0.44, 0.78, 0.42], [0.38, 0.62, 0.94],
  [0.64, 0.50, 0.94], [0.94, 0.52, 0.66], [0.40, 0.82, 0.76], [0.86, 0.62, 0.40],
];
const STORE_FLOORS = STORE_WALLS.map(c => [c[0] * 0.78 + 0.12, c[1] * 0.78 + 0.12, c[2] * 0.78 + 0.12]);

// ---- フロアガイド（案内板）のアトラス：1F/2F/3F/屋上の4面（2×2） ----
function mallGuideAtlas() {
  const cw = 512, ch = 512, cv = makeCanvas(1024, 1024), g = cv.getContext('2d');
  const titles = ['1F フロアガイド', '2F フロアガイド', '3F フロアガイド', '屋上 スカイテラス'];
  const heads = ['#1d5a86', '#8a2f4a', '#2f6b3a', '#7a5320'];
  const lists = [
    ['ミライマート', 'ハルカ書房', 'スカイ靴店', 'こもれび雑貨', 'アオゾラ電機', 'みなと薬局', 'ナナイロ化粧品', '森のパン工房'],
    ['モールシア', 'カザミヤ洋品', 'ツキノワスポーツ', 'ペンとインク', 'ゆめみせ玩具', 'カフェ ルミエール', 'スマートデジタル', 'きらめき雑貨'],
    ['フードコート ひだまり', 'レストラン星の灯', '本の森', 'アートギャラリー', 'ゲームパーク', 'くらしの雑貨つばめ', 'サロン 花', 'おもちゃ広場'],
  ];
  for (let i = 0; i < 4; i++) {
    const col = i % 2, row = (i / 2) | 0, x = col * cw, y = row * ch;
    const gr = g.createLinearGradient(x, y, x, y + ch);
    gr.addColorStop(0, '#16283c'); gr.addColorStop(1, '#0d1826');
    g.fillStyle = gr; g.fillRect(x, y, cw, ch);
    g.fillStyle = heads[i]; g.fillRect(x, y, cw, 96);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 46px "Hiragino Sans","Noto Sans JP",sans-serif';
    g.fillText(titles[i], x + cw / 2, y + 50);
    if (i < 3) {
      const names = lists[i];
      g.textAlign = 'left';
      for (let k = 0; k < 8; k++) {
        const cx2 = x + 24 + (k % 2) * 250, cy2 = y + 150 + ((k / 2) | 0) * 78;
        g.fillStyle = ['#ffd36a', '#8fd3ff', '#9be8a8', '#ffa8c4'][k % 4];
        g.fillRect(cx2, cy2 + 20, 15, 15);
        let fs = 24; g.font = `bold ${fs}px "Hiragino Sans","Noto Sans JP",sans-serif`;
        while (g.measureText(names[k]).width > 206 && fs > 13) { fs -= 2; g.font = `bold ${fs}px "Hiragino Sans","Noto Sans JP",sans-serif`; }
        g.fillStyle = '#eef6ff'; g.fillText(names[k], cx2 + 23, cy2 + 30);
      }
      g.textAlign = 'center'; g.fillStyle = '#a9c6e0'; g.font = 'bold 22px "Hiragino Sans","Noto Sans JP",sans-serif';
      g.fillText(i === 0 ? '階段・エスカレーターで 2F へ' : (i === 1 ? 'エスカレーターで 3F へ' : '屋上階段から スカイテラスへ'), x + cw / 2, y + ch - 44);
    } else {
      g.textAlign = 'center'; g.fillStyle = '#eef6ff'; g.font = 'bold 34px "Hiragino Sans","Noto Sans JP",sans-serif';
      g.fillText('屋上広場 スカイテラス', x + cw / 2, y + 210);
      g.fillStyle = '#bcd6ee'; g.font = 'bold 24px "Hiragino Sans","Noto Sans JP",sans-serif';
      g.fillText('3F から屋上階段で上がれます', x + cw / 2, y + 280);
      g.fillText('見晴らしスポット', x + cw / 2, y + 336);
    }
    g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 4; g.strokeRect(x + 6, y + 6, cw - 12, ch - 12);
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  tex.userData = { shared: false };
  return {
    tex,
    uv: (i) => { const col = i % 2, row = (i / 2) | 0; return { u0: col * 0.5 + 0.008, u1: col * 0.5 + 0.492, v1: 1 - row * 0.5 - 0.008, v0: 1 - (row + 1) * 0.5 + 0.008 }; },
  };
}

// ---- 地面（アスファルト・歩道・リング道路・駐車場・横断歩道） ----
function drawMallGround(cv) {
  const S = cv.width, half = MALL.halfX + 30; // 70m
  const sc = S / (half * 2);
  const P = (v) => (v + half) * sc;
  const g = cv.getContext('2d');
  g.fillStyle = '#3a3e44'; g.fillRect(0, 0, S, S);
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  // アスファルトの粒・汚れ
  for (let i = 0; i < 2600; i++) {
    const x = P(-70 + rnd() * 140), y = P(-70 + rnd() * 140), r = (0.3 + rnd() * 1.6) * sc;
    g.fillStyle = rnd() < 0.5 ? 'rgba(20,22,26,0.20)' : 'rgba(140,144,150,0.10)';
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  // モール周りの歩道・広場（x±44, z±29）
  g.fillStyle = '#8b8e93'; g.fillRect(P(-44), P(-29), 88 * sc, 58 * sc);
  g.strokeStyle = 'rgba(60,62,66,0.35)'; g.lineWidth = Math.max(1, 0.12 * sc);
  for (let x = -44; x <= 44; x += 4) { g.beginPath(); g.moveTo(P(x), P(-29)); g.lineTo(P(x), P(29)); g.stroke(); }
  for (let z = -29; z <= 29; z += 4) { g.beginPath(); g.moveTo(P(-44), P(z)); g.lineTo(P(44), P(z)); g.stroke(); }
  // 歩道と道路の縁石
  g.strokeStyle = '#c9ccd0'; g.lineWidth = 0.35 * sc; g.strokeRect(P(-44), P(-29), 88 * sc, 58 * sc);
  // リング道路（N/S: z 29..37 & -37..-29、E/W: x 44..52 & -52..-44）
  const road = '#2c3036';
  g.fillStyle = road; g.fillRect(P(-70), P(29), 140 * sc, 8 * sc); g.fillRect(P(-70), P(-37), 140 * sc, 8 * sc);
  g.fillRect(P(44), P(-70), 8 * sc, 140 * sc); g.fillRect(P(-52), P(-70), 8 * sc, 140 * sc);
  // 車線（中央の破線）と外側線
  g.fillStyle = 'rgba(230,230,225,0.85)';
  for (const z of [33, -33]) for (let x = -68; x < 68; x += 4) g.fillRect(P(x), P(z - 0.15), 2.2 * sc, 0.3 * sc);
  for (const x of [48, -48]) for (let z = -68; z < 68; z += 4) g.fillRect(P(x - 0.15), P(z), 0.3 * sc, 2.2 * sc);
  g.strokeStyle = 'rgba(230,230,225,0.6)'; g.lineWidth = 0.18 * sc;
  for (const z of [29.4, 36.6, -36.6, -29.4]) { g.beginPath(); g.moveTo(P(-70), P(z)); g.lineTo(P(70), P(z)); g.stroke(); }
  for (const x of [44.4, 51.6, -51.6, -44.4]) { g.beginPath(); g.moveTo(P(x), P(-70)); g.lineTo(P(x), P(70)); g.stroke(); }
  // 横断歩道（4方向の出入口前）
  g.fillStyle = 'rgba(238,238,232,0.92)';
  for (let i = 0; i < 8; i++) {
    g.fillRect(P(-2.6 + i * 0.7), P(29.6), 0.38 * sc, 6.8 * sc);
    g.fillRect(P(-2.6 + i * 0.7), P(-36.4), 0.38 * sc, 6.8 * sc);
    g.fillRect(P(44.6), P(-2.6 + i * 0.7), 6.8 * sc, 0.38 * sc);
    g.fillRect(P(-51.4), P(-2.6 + i * 0.7), 6.8 * sc, 0.38 * sc);
  }
  // 駐車場（N: x -28..20 z 40..62 / S: x -24..18 z -62..-40）
  const lot = (x0, z0, x1, z1) => {
    g.fillStyle = '#54585e'; g.fillRect(P(x0), P(z0), (x1 - x0) * sc, (z1 - z0) * sc);
    g.strokeStyle = 'rgba(240,240,235,0.85)'; g.lineWidth = 0.14 * sc;
    for (let x = x0 + 1.5; x <= x1 - 1.5; x += 2.9) {
      g.beginPath(); g.moveTo(P(x), P(z0 + 1.5)); g.lineTo(P(x), P(z0 + 6.4)); g.stroke();
      g.beginPath(); g.moveTo(P(x), P(z1 - 6.4)); g.lineTo(P(x), P(z1 - 1.5)); g.stroke();
    }
  };
  lot(-28, 40, 20, 62); lot(-24, -62, 18, -40);
  // 建物際の緑（植え込み）
  g.fillStyle = '#4d6b3c';
  for (const b of OUTER_BUILDINGS) {
    g.fillRect(P(b.x0 - 1.2), P(b.z0 - 1.2), (b.x1 - b.x0 + 2.4) * sc, 1.2 * sc);
    g.fillRect(P(b.x0 - 1.2), P(b.z1), (b.x1 - b.x0 + 2.4) * sc, 1.2 * sc);
  }
}

// ---- _tilePart / breakTile と互換の最小インスタンスプール ----
class MallPool {
  constructor(scene, boxGeo, mat, cap, { cast = false, receive = true } = {}) {
    this.cap = cap;
    this.mesh = new THREE.InstancedMesh(boxGeo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const z = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let k = 0; k < cap; k++) { this.mesh.setMatrixAt(k, z); this.mesh.setColorAt(k, new THREE.Color(1, 1, 1)); }
    this.mesh.frustumCulled = false; this.mesh.castShadow = cast; this.mesh.receiveShadow = receive;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.meshes = [this.mesh];
    this.used = new Set(); this.slot = new Array(cap).fill(null); this.free = [];
    for (let k = cap - 1; k >= 0; k--) this.free.push(k);
    this.dirty = false; this.overflow = 0;
  }
  add(m, color) {
    if (!this.free.length) { this.overflow++; return null; }
    const idx = this.free.pop();
    this.mesh.setMatrixAt(idx, m);
    if (color) this.mesh.setColorAt(idx, color);
    const h = { idx, m, c: color };
    this.slot[idx] = h; this.used.add(idx); this.dirty = true; return h;
  }
  remove(h) {
    if (!h || h.idx < 0) return;
    let last = -1; for (const i of this.used) if (i > last) last = i;
    if (last !== h.idx && last >= 0) {
      const mh = this.slot[last];
      this.mesh.setMatrixAt(h.idx, mh.m); if (mh.c) this.mesh.setColorAt(h.idx, mh.c);
      this.slot[h.idx] = mh; mh.idx = h.idx;
      this.slot[last] = null; this.used.delete(last);
      this.mesh.setMatrixAt(last, new THREE.Matrix4().makeScale(0, 0, 0));
    } else { this.slot[last] = null; this.used.delete(last); }
    this.free.push(last); this.dirty = true; h.idx = -1;
  }
  flush() {
    if (this.dirty) { this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true; this.dirty = false; }
    if (this.mesh.count !== this.used.size) this.mesh.count = this.used.size;
  }
}

const _m = new THREE.Matrix4();
const _c = new THREE.Color();

// 矩形から穴を引いた残りを矩形群に分割（スラブの吹き抜け・階段穴用）
function subtractRects(x0, z0, x1, z1, holes) {
  const xs = new Set([x0, x1]), zs = new Set([z0, z1]);
  for (const h of holes) { for (const v of [h[0], h[2]]) if (v > x0 && v < x1) xs.add(v); for (const v of [h[1], h[3]]) if (v > z0 && v < z1) zs.add(v); }
  const X = [...xs].sort((a, b) => a - b), Z = [...zs].sort((a, b) => a - b);
  const inside = (cx, cz) => holes.some(h => cx > h[0] && cx < h[2] && cz > h[1] && cz < h[3]);
  const out = [];
  for (let j = 0; j + 1 < Z.length; j++) {
    const cz = (Z[j] + Z[j + 1]) / 2;
    let run = null;
    for (let i = 0; i + 1 < X.length; i++) {
      const cx = (X[i] + X[i + 1]) / 2;
      if (!inside(cx, cz)) { if (!run) run = { x0: X[i], x1: X[i + 1], z0: Z[j], z1: Z[j + 1] }; else run.x1 = X[i + 1]; }
      else if (run) { out.push([run.x0, run.z0, run.x1, run.z1]); run = null; }
    }
    if (run) out.push([run.x0, run.z0, run.x1, run.z1]);
  }
  return out;
}

// 店の矩形（f: 0..2）。front は店の入口がある壁の側（'W'=x0の壁が通路側 など）
function storeRects(f) {
  const { ix: X, iz: Z, sx: SX, sz: SZ, entHalf: E } = MALL;
  const xIn = f === 0 ? E : 0;
  const zIn = f === 0 ? E : 0;
  const nm = STORE_NAMES[f];
  return [
    { key: 'E_a', floor: f, name: nm[0], x0: SX, z0: zIn, x1: X, z1: Z, front: 'W', a0: zIn, a1: SZ },
    { key: 'E_b', floor: f, name: nm[1], x0: SX, z0: -Z, x1: X, z1: -zIn, front: 'W', a0: -SZ, a1: -zIn },
    { key: 'W_a', floor: f, name: nm[2], x0: -X, z0: zIn, x1: -SX, z1: Z, front: 'E', a0: zIn, a1: SZ },
    { key: 'W_b', floor: f, name: nm[3], x0: -X, z0: -Z, x1: -SX, z1: -zIn, front: 'E', a0: -SZ, a1: -zIn },
    { key: 'N_a', floor: f, name: nm[4], x0: xIn, z0: SZ, x1: SX, z1: Z, front: 'S', a0: xIn, a1: SX },
    { key: 'N_b', floor: f, name: nm[5], x0: -SX, z0: SZ, x1: -xIn, z1: Z, front: 'S', a0: -SX, a1: -xIn },
    { key: 'S_a', floor: f, name: nm[6], x0: xIn, z0: -Z, x1: SX, z1: -SZ, front: 'N', a0: xIn, a1: SX },
    { key: 'S_b', floor: f, name: nm[7], x0: -SX, z0: -Z, x1: -xIn, z1: -SZ, front: 'N', a0: -SX, a1: -xIn },
  ];
}

// 2D 禁止帯（入口前・店のドア前など、物を置かない場所）
function entranceForbid(f) {
  if (f !== 0) return [];
  const E = MALL.entHalf;
  return [
    [-E - 0.6, MALL.sz, E + 0.6, 25.2],        // 北入口の通路
    [-E - 0.6, -25.2, E + 0.6, -MALL.sz],      // 南入口の通路
    [MALL.sx, -E - 0.6, 40.2, E + 0.6],        // 東入口の通路
    [-40.2, -E - 0.6, -MALL.sx, E + 0.6],      // 西入口の通路
    [-4.2, 11.6, 4.2, 15.2],                   // 北入口前（エスカレーターと反対側の踊り場）
    [-4.2, -15.2, 4.2, -11.6],                 // 南入口前
    [14.6, -3.8, 18.2, 3.8],                   // 東入口前
    [-18.2, -3.8, -14.6, 3.8],                 // 西入口前
  ];
}

function storeDoorForbid(store) {
  // ドア中心（a0+2.6 / a1-2.6）から奥へ 4.5m の帯
  const half = 1.6, out = [];
  const mk = (u0, u1, d0, d1) => {
    let x0, z0, x1, z1;
    const s = store;
    if (s.front === 'W') { x0 = s.x0 + d0; x1 = s.x0 + d1; z0 = u0; z1 = u1; }
    else if (s.front === 'E') { x0 = s.x1 - d1; x1 = s.x1 - d0; z0 = u0; z1 = u1; }
    else if (s.front === 'S') { z0 = s.z0 + d0; z1 = s.z0 + d1; x0 = u0; x1 = u1; }
    else { z0 = s.z1 - d1; z1 = s.z1 - d0; x0 = u0; x1 = u1; }
    out.push([Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)]);
  };
  for (const dc of [store.a0 + 2.6, store.a1 - 2.6]) {
    mk(dc - half, dc + half, -0.5, 4.6);
    mk(dc - half, dc + half, -2.2, 0.5);  // 店の外（通路）側も少し空ける
  }
  return out;
}

export function buildMall(c) {
  const s = c.scene;
  const M = MALL;
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  c.boxGeo = boxGeo;
  c.worldHalf = 70; c.groundHalf = 70; c.worldSize = 140; c.groundSize = 140;

  // ---- モールの建物オブジェクト（AIの建物判定・ミニマップ・間隔計算に使う） ----
  const bldg = {
    id: 0, mall: true, x0: -M.halfX, z0: -M.halfZ, x1: M.halfX, z1: M.halfZ,
    w: M.halfX * 2, d: M.halfZ * 2, cx: 0, cz: 0, floors: 3, height: 12,
    style: 'mall', nodes: [],
    door: { side: 'S', a: 0 }, doorPos: new THREE.Vector3(0, 0, 25.6),
  };
  c.buildings.push(bldg);
  c.mallBuilding = bldg;

  // ---- マテリアル ----
  const concreteMat = new THREE.MeshStandardMaterial({ map: c.texConcrete[0], roughness: 0.86, metalness: 0.04, envMapIntensity: 0.55, emissive: new THREE.Color(0.10, 0.095, 0.085), emissiveIntensity: 1.0 });
  const concreteDMat = new THREE.MeshStandardMaterial({ map: c.texConcrete[0], roughness: 0.88, metalness: 0.03, envMapIntensity: 0.45, color: new THREE.Color(0.82, 0.83, 0.86) });
  const interiorMat = new THREE.MeshStandardMaterial({ map: c.texConcrete[0], roughness: 0.84, metalness: 0.03, envMapIntensity: 0.4, emissive: new THREE.Color(0.13, 0.122, 0.108), emissiveIntensity: 1.0 });
  const tileMat = new THREE.MeshStandardMaterial({ map: c.texConcrete[0], roughness: 0.86, metalness: 0.03, envMapIntensity: 0.35, emissive: new THREE.Color(0.05, 0.048, 0.045), emissiveIntensity: 1.0 });
  const propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.18, envMapIntensity: 0.55, emissive: new THREE.Color(0.08, 0.08, 0.08), emissiveIntensity: 1.0 });
  const propExtMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2, envMapIntensity: 0.6 });
  const glassMat = new THREE.MeshStandardMaterial({ map: c.texGlass[0], roughness: 0.06, metalness: 0.5, transparent: true, opacity: 0.72, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6, color: new THREE.Color(0.86, 0.95, 1.0) });
  const facadeGlassMat = new THREE.MeshStandardMaterial({ color: 0x7fb6d9, roughness: 0.12, metalness: 0.65, envMapIntensity: 1.5, emissive: 0x1d3a52, emissiveIntensity: 0.55 });
  const skylightMat = new THREE.MeshStandardMaterial({ color: 0xa9cfe4, roughness: 0.25, metalness: 0.3, envMapIntensity: 1.1, emissive: 0x6c96b4, emissiveIntensity: 0.5 });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const atlas = mallSignAtlas();
  const signMat = new THREE.MeshBasicMaterial({ map: atlas.tex, transparent: true, alphaTest: 0.05, toneMapped: false, side: THREE.DoubleSide });
  // 床タイルと天井パネル（グレースケールのテクスチャ×頂点カラーで、階・店ごとに色を変える）
  const floorTileTex = mallFloorTileTexture(), ceilTex = mallCeilTexture();
  const floorTileMat = new THREE.MeshStandardMaterial({ map: floorTileTex, vertexColors: true, roughness: 0.5, metalness: 0.05, envMapIntensity: 0.6, emissive: new THREE.Color(0.12, 0.12, 0.12), emissiveIntensity: 1.0 });
  const ceilPanelMat = new THREE.MeshStandardMaterial({ map: ceilTex, vertexColors: true, roughness: 0.82, metalness: 0.02, envMapIntensity: 0.3, emissive: new THREE.Color(0.07, 0.07, 0.08), emissiveIntensity: 1.0 });
  const guideAtlas = mallGuideAtlas();
  const guideMat = new THREE.MeshBasicMaterial({ map: guideAtlas.tex, toneMapped: false, side: THREE.DoubleSide });

  // ---- バッチ ----
  const shellB = new c.BoxBatch(false);     // 外壁・屋上スラブ（外から見える構造）
  const innerB = new c.BoxBatch(false);     // 2F/3Fスラブ・ブリッジ・階段・エスカレーター（室内の構造）
  const floorB = [new c.BoxBatch(false), new c.BoxBatch(false), new c.BoxBatch(false)];     // 階ごとの構造物（柱など）
  const floorP = [new c.BoxBatch(true), new c.BoxBatch(true), new c.BoxBatch(true)];        // 階ごとの小物
  const floorTileB = [new c.BoxBatch(true), new c.BoxBatch(true), new c.BoxBatch(true)];    // 階ごとの床タイル（通路・店・ブリッジ）
  const ceilB = [new c.BoxBatch(true), new c.BoxBatch(true), new c.BoxBatch(true)];         // 階ごとの天井パネル
  const lightB = [new c.BoxBatch(true), new c.BoxBatch(true), new c.BoxBatch(true)];        // 天井の照明（発光）
  const storeB = [];                                                                         // 店ごとの家具
  const signB = [new c.QuadBatch(), new c.QuadBatch(), new c.QuadBatch()];
  const guideB = [new c.QuadBatch(), new c.QuadBatch(), new c.QuadBatch()];
  const extSignB = new c.QuadBatch();
  const roofB = new c.BoxBatch(true);
  const extB = new c.BoxBatch(false);       // 外の低いビル
  const extP = new c.BoxBatch(true);        // 外の車・植え込み・街灯
  const facadeGlassB = new c.BoxBatch(false);
  const skylightB = new c.BoxBatch(false);

  const tilePools = [0, 1, 2].map(() => new MallPool(s, boxGeo, tileMat, 320, { cast: false, receive: true }));
  const glassPools = [0, 1, 2].map(() => new MallPool(s, boxGeo, glassMat, 96, { cast: false, receive: false }));

  const addCol = (x0, y0, z0, x1, y1, z1, tile = null, kind = 'static') => c._addCollider(x0, y0, z0, x1, y1, z1, tile, kind);
  const sBox = (b, x0, y0, z0, x1, y1, z1, uv = 0.25) => {
    if (x0 > x1) [x0, x1] = [x1, x0]; if (y0 > y1) [y0, y1] = [y1, y0]; if (z0 > z1) [z0, z1] = [z1, z0];
    b.box(x0, y0, z0, x1, y1, z1, uv);
  };
  const sBoxC = (b, x0, y0, z0, x1, y1, z1, col, uv = 0.5) => {
    if (x0 > x1) [x0, x1] = [x1, x0]; if (y0 > y1) [y0, y1] = [y1, y0]; if (z0 > z1) [z0, z1] = [z1, z0];
    b.boxC(x0, y0, z0, x1, y1, z1, col, uv);
  };
  // kind: 'static' は床スラブ・階段など（ビームは貫通）、'staticWall' は壁・柱・家具など（ビームを止める）
  const stat = (b, x0, y0, z0, x1, y1, z1, uv = 0.25, kind = 'static') => { sBox(b, x0, y0, z0, x1, y1, z1, uv); addCol(x0, y0, z0, x1, y1, z1, null, kind); };

  // ============================================================
  // 1. 地面
  // ============================================================
  {
    const cv = makeCanvas(1400, 1400);
    drawMallGround(cv);
    const gtex = new THREE.CanvasTexture(cv); gtex.colorSpace = THREE.SRGBColorSpace; gtex.anisotropy = 16;
    c.groundMat = new THREE.MeshStandardMaterial({ map: gtex, roughness: 0.9, metalness: 0.02, envMapIntensity: 0.3, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 3 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(140, 140).rotateX(-Math.PI / 2), c.groundMat);
    ground.receiveShadow = true; s.add(ground); c.ground = ground;
    // 遠くの地面：市街地（昼）と同じ色にして、遠景ビル・スカイライン（_buildMallFarScenery）へつなげる
    const far = new THREE.Mesh(new THREE.PlaneGeometry(1100, 1100).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x3c3a3a, roughness: 0.95, metalness: 0, envMapIntensity: 0.3, polygonOffset: true, polygonOffsetFactor: 6, polygonOffsetUnits: 6 }));
    far.position.y = -0.12; s.add(far); c.farGround = far;
    // 市街地・昼と同じような遠景ビル群・ランドマーク・山並み・高架環状線を遠くに見せる
    c._buildMallFarScenery();
  }

  // ============================================================
  // 2. 外壁・スラブ・屋上パラペット・ブリッジ（壊れない静的構造）
  // ============================================================
  const { ix: IX, iz: IZ, entHalf: EH, entH: ENH, roofY: RY } = M;
  // 外壁（4方向の入口を開ける）
  {
    const T = M.wallT;
    // N壁 (z 24.4..25)
    stat(shellB, -40, 0, IZ, -EH, RY, 25, 0.25, 'staticWall'); stat(shellB, EH, 0, IZ, 40, RY, 25, 0.25, 'staticWall'); stat(shellB, -EH, ENH, IZ, EH, RY, 25, 0.25, 'staticWall');
    // S壁
    stat(shellB, -40, 0, -25, -EH, RY, -IZ, 0.25, 'staticWall'); stat(shellB, EH, 0, -25, 40, RY, -IZ, 0.25, 'staticWall'); stat(shellB, -EH, ENH, -25, EH, RY, -IZ, 0.25, 'staticWall');
    // E壁 (x 39.4..40)
    stat(shellB, IX, 0, -25, 40, RY, -EH, 0.25, 'staticWall'); stat(shellB, IX, 0, EH, 40, RY, 25, 0.25, 'staticWall'); stat(shellB, IX, ENH, -EH, 40, RY, EH, 0.25, 'staticWall');
    // W壁
    stat(shellB, -40, 0, -25, -IX, RY, -EH, 0.25, 'staticWall'); stat(shellB, -40, 0, EH, -IX, RY, 25, 0.25, 'staticWall'); stat(shellB, -40, ENH, -EH, -IX, RY, EH, 0.25, 'staticWall');
    // 屋上パラペット（高さ1.1）
    stat(shellB, -40.2, RY, -25.2, 40.2, RY + 1.1, -24.6, 0.25, 'staticWall'); stat(shellB, -40.2, RY, 24.6, 40.2, RY + 1.1, 25.2, 0.25, 'staticWall');
    stat(shellB, -40.2, RY, -24.6, -39.6, RY + 1.1, 24.6, 0.25, 'staticWall'); stat(shellB, 39.6, RY, -24.6, 40.2, RY + 1.1, 24.6, 0.25, 'staticWall');
  }
  // スラブ：2F / 3F / 屋上（穴：吹き抜け・階段・エスカレーター）
  const holes2F = [
    [M.atrium.x0, M.atrium.z0, M.atrium.x1, M.atrium.z1],
    [-12.8, -11.8, -10.4, -3.8],   // S1 階段（吹き抜け側。店の正面はふさがない）
    [10.4, -11.8, 12.8, -3.8],     // S2 階段
    [-6.0, 9.6, 6.0, 11.8],        // Esc1 エスカレーター
  ];
  const holes3F = [
    [M.atrium.x0, M.atrium.z0, M.atrium.x1, M.atrium.z1],
    [-17.8, 3.7, -15.4, 11.7],     // S3 階段
    [15.4, 3.7, 17.8, 11.7],       // S4 階段
    [-6.0, -11.8, 6.0, -9.6],      // Esc2 エスカレーター
  ];
  const holesRoof = [
    [-16.0, -12.5, -8.0, -10.1],   // R1 屋上階段
    [8.0, -12.5, 16.0, -10.1],     // R2 屋上階段
  ];
  for (const [hx0, hz0, hx1, hz1] of subtractRects(-IX, -IZ, IX, IZ, holes2F)) stat(innerB, hx0, 3.7, hz0, hx1, 4.0, hz1);
  for (const [hx0, hz0, hx1, hz1] of subtractRects(-IX, -IZ, IX, IZ, holes3F)) stat(innerB, hx0, 7.7, hz0, hx1, 8.0, hz1);
  for (const [hx0, hz0, hx1, hz1] of subtractRects(-IX, -IZ, IX, IZ, holesRoof)) stat(shellB, hx0, RY - 0.3, hz0, hx1, RY, hz1);
  // 屋上の床テクスチャ領域（見た目：屋上スラブの上に薄い防水面）
  sBox(shellB, -39.4, RY, -24.4, 39.4, RY + 0.02, 24.4, 0.2);
  // ブリッジA（2F・東西：z±1.5 / x -10..10）
  stat(innerB, -10, 3.7, -1.5, 10, 4.0, 1.5);
  stat(innerB, -10, 4.0, 1.36, 10, 5.05, 1.5, 0.25, 'staticWall'); stat(innerB, -10, 4.0, -1.5, 10, 5.05, -1.36, 0.25, 'staticWall');
  // ブリッジB（3F・南北：x±1.5 / z -7..7）
  stat(innerB, -1.5, 7.7, -7, 1.5, 8.0, 7);
  stat(innerB, 1.36, 8.0, -7, 1.5, 9.05, 7, 0.25, 'staticWall'); stat(innerB, -1.5, 8.0, -7, -1.36, 9.05, 7, 0.25, 'staticWall');

  // 外壁ファサードの装飾（見た目のみ：コーニス・柱型・ガラス窓・入口庇）
  {
    const dk = new THREE.Color(0.52, 0.54, 0.58), lt = new THREE.Color(0.86, 0.85, 0.82);
    const band = (y0, y1) => {
      sBoxC(extP, -40.25, y0, 25, 40.25, y1, 25.28, lt, 0.4); sBoxC(extP, -40.25, y0, -25.28, 40.25, y1, -25, lt, 0.4);
      sBoxC(extP, 40, y0, -25.25, 40.28, y1, 25.25, lt, 0.4); sBoxC(extP, -40.28, y0, -25.25, -40, y1, 25.25, lt, 0.4);
    };
    band(3.86, 4.34); band(7.86, 8.34); band(11.86, 12.3);
    // 縦の柱型（8mごと・入口は避ける）
    for (let a = -36; a <= 36; a += 8) {
      if (Math.abs(a) < 4.5) continue;
      sBoxC(extP, a - 0.3, 0, 25, a + 0.3, 12.3, 25.22, lt, 0.4); sBoxC(extP, a - 0.3, 0, -25.22, a + 0.3, 12.3, -25, lt, 0.4);
    }
    for (let a = -20; a <= 20; a += 8) {
      if (Math.abs(a) < 4.5) continue;
      sBoxC(extP, 40, 0, a - 0.3, 40.22, 12.3, a + 0.3, lt, 0.4); sBoxC(extP, -40.22, 0, a - 0.3, -40, 12.3, a + 0.3, lt, 0.4);
    }
    // 2F・3Fの大きな窓（外壁の外側に薄く張り付くガラス）
    const win = (x0, y0, z0, x1, y1, z1) => facadeGlassB.box(x0, y0, z0, x1, y1, z1, 0.25);
    for (let a = -34; a <= 34; a += 8) {
      if (Math.abs(a) < 5) continue;
      for (const y of [4.9, 8.9]) { win(a - 2.6, y, 25, a + 2.6, y + 2.3, 25.06); win(a - 2.6, y, -25.06, a + 2.6, y + 2.3, -25); }
    }
    for (let a = -22; a <= 22; a += 8) {
      if (Math.abs(a) < 5) continue;
      for (const y of [4.9, 8.9]) { win(40, y, a - 2.6, 40.06, y + 2.3, a + 2.6); win(-40.06, y, a - 2.6, -40, y + 2.3, a + 2.6); }
    }
    // 入口の庇（4方向）＋支柱
    const can = (x0, z0, x1, z1) => {
      stat(extP, x0, 4.0, z0, x1, 4.32, z1, 0.25, 'staticWall');
    };
    can(-4.6, 25, 4.6, 28.0); can(-4.6, -28.0, 4.6, -25); can(40, -4.6, 43.0, 4.6); can(-43.0, -4.6, -40, 4.6);
    sBoxC(extP, -4.3, 0, 27.3, -3.9, 4.0, 27.7, dk, 0.5); sBoxC(extP, 3.9, 0, 27.3, 4.3, 4.0, 27.7, dk, 0.5);
    sBoxC(extP, -4.3, 0, -27.7, -3.9, 4.0, -27.3, dk, 0.5); sBoxC(extP, 3.9, 0, -27.7, 4.3, 4.0, -27.3, dk, 0.5);
    sBoxC(extP, 42.3, 0, -4.3, 42.7, 4.0, -3.9, dk, 0.5); sBoxC(extP, 42.3, 0, 3.9, 42.7, 4.0, 4.3, dk, 0.5);
    sBoxC(extP, -42.7, 0, -4.3, -42.3, 4.0, -3.9, dk, 0.5); sBoxC(extP, -42.7, 0, 3.9, -42.3, 4.0, 4.3, dk, 0.5);
  }
  // 外壁の大きなモール看板（4方向）
  {
    const U = atlas.uv(24);
    const UU = [[U.u0, U.v0], [U.u1, U.v0], [U.u1, U.v1], [U.u0, U.v1]];
    // 向きは既存の _addWallQuad と同じ（u=0 が向かって左）
    extSignB.quad([-4.9, 4.55, 25.12], [4.9, 4.55, 25.12], [4.9, 6.15, 25.12], [-4.9, 6.15, 25.12], [0, 0, 1], UU);
    extSignB.quad([4.9, 4.55, -25.12], [-4.9, 4.55, -25.12], [-4.9, 6.15, -25.12], [4.9, 6.15, -25.12], [0, 0, -1], UU);
    extSignB.quad([40.12, 4.55, 4.9], [40.12, 4.55, -4.9], [40.12, 6.15, -4.9], [40.12, 6.15, 4.9], [1, 0, 0], UU);
    extSignB.quad([-40.12, 4.55, -4.9], [-40.12, 4.55, 4.9], [-40.12, 6.15, 4.9], [-40.12, 6.15, -4.9], [-1, 0, 0], UU);
  }

  // ============================================================
  // 3. 店の壁・ガラス（壊せるタイル）と店の仕切り
  // ============================================================
  const stores = [0, 1, 2].map(f => storeRects(f));
  c.mallStores = stores;
  // 店ごとの壁の色（STORE_WALLS の24色から、店 idx・階 f で選ぶ。ACESの白飛びを避けるため 0.62 倍に抑える）
  const storeWallCol = (f, storeIdx) => { const w = STORE_WALLS[(f * 8 + (storeIdx % 8)) % 24]; return new THREE.Color(w[0] * 0.62, w[1] * 0.62, w[2] * 0.62); };
  const glassColor = new THREE.Color(0.82, 0.94, 1.0);

  // 壁の連なりをタイルで作る。axis='z' は x=fixed に沿って z=a0..a1
  function wallRun(f, axis, fixed, a0, a1, kind, storeIdx, style) {
    const y0 = f * 4, H = 4, th = 0.3, halfT = th / 2;
    const poolW = tilePools[f], poolG = glassPools[f];
    const wallColor = storeWallCol(f, storeIdx);
    const segs = [];
    if (kind === 'front') {
      const L = a1 - a0, hw = 1.3;
      const d1 = a0 + 2.6, d2 = a1 - 2.6;
      segs.push({ a: a0, b: d1 - hw, t: 'panel', si: 0 });
      segs.push({ a: d1 - hw, b: d1 + hw, t: 'door' });
      segs.push({ a: d1 + hw, b: d2 - hw, t: 'panel', si: 1 });
      segs.push({ a: d2 - hw, b: d2 + hw, t: 'door' });
      segs.push({ a: d2 + hw, b: a1, t: 'panel', si: 2 });
    } else segs.push({ a: a0, b: a1, t: 'panel', si: 0 });
    const putStatic = (p0, p1, yb, yt) => { // ヘッダー（壊れない）
      if (axis === 'z') stat(floorB[f], fixed - halfT, yb, p0, fixed + halfT, yt, p1, 0.4, 'staticWall');
      else stat(floorB[f], p0, yb, fixed - halfT, p1, yt, fixed + halfT, 0.4, 'staticWall');
    };
    for (const sg of segs) {
      if (sg.b - sg.a < 0.05) continue;
      if (sg.t === 'door') { putStatic(sg.a, sg.b, y0 + 3.58, y0 + H); continue; }
      const len = sg.b - sg.a;
      const n = Math.max(1, Math.round(len / 2.0)), pw = len / n;
      for (let i = 0; i < n; i++) {
        const p0 = sg.a + i * pw, p1 = p0 + pw;
        let glass = false;
        if (kind === 'front') glass = sg.si !== 1 ? true : (((storeIdx + i + (style || 0)) % 2) === 0);
        if (glass) {
          const t = c._newTile('glass', bldg);
          if (axis === 'z') c._tilePart(t, poolG, fixed - 0.07, y0 + 0.05, p0 + 0.02, fixed + 0.07, y0 + 3.58, p1 - 0.02, glassColor);
          else c._tilePart(t, poolG, p0 + 0.02, y0 + 0.05, fixed - 0.07, p1 - 0.02, y0 + 3.58, fixed + 0.07, glassColor);
          putStatic(p0, p1, y0 + 3.58, y0 + H);
        } else {
          const t = c._newTile('wall', bldg);
          if (axis === 'z') c._tilePart(t, poolW, fixed - halfT, y0, p0, fixed + halfT, y0 + H, p1, wallColor);
          else c._tilePart(t, poolW, p0, y0, fixed - halfT, p1, y0 + H, fixed + halfT, wallColor);
        }
      }
    }
  }

  for (let f = 0; f < 3; f++) {
    const rs = stores[f];
    rs.forEach((st, idx) => {
      const style = idx % 2;
      // 正面（入口2つ＋ガラス）: 正面の壁は店の外側（通路側）の境界線
      if (st.front === 'W') wallRun(f, 'z', st.x0, st.a0, st.a1, 'front', idx, style);
      else if (st.front === 'E') wallRun(f, 'z', st.x1, st.a0, st.a1, 'front', idx, style);
      else if (st.front === 'S') wallRun(f, 'x', st.z0, st.a0, st.a1, 'front', idx, style);
      else wallRun(f, 'x', st.z1, st.a0, st.a1, 'front', idx, style);
    });
    if (f === 0) {
      // 1F：入口ホールの壁・角の仕切り
      wallRun(f, 'z', -3.2, 15, 24.4, 'solid', 0); wallRun(f, 'z', 3.2, 15, 24.4, 'solid', 1);
      wallRun(f, 'z', -3.2, -24.4, -15, 'solid', 2); wallRun(f, 'z', 3.2, -24.4, -15, 'solid', 3);
      wallRun(f, 'x', 3.2, 18, 39.4, 'solid', 4); wallRun(f, 'x', -3.2, 18, 39.4, 'solid', 5);
      wallRun(f, 'x', 3.2, -39.4, -18, 'solid', 6); wallRun(f, 'x', -3.2, -39.4, -18, 'solid', 7);
      wallRun(f, 'z', 18, 15, 24.4, 'solid', 0); wallRun(f, 'z', -18, 15, 24.4, 'solid', 1);
      wallRun(f, 'z', 18, -24.4, -15, 'solid', 2); wallRun(f, 'z', -18, -24.4, -15, 'solid', 3);
    } else {
      // 2F/3F：隣り合う店の仕切り・角の仕切り
      wallRun(f, 'x', 0, 18, 39.4, 'solid', 0); wallRun(f, 'x', 0, -39.4, -18, 'solid', 1);
      wallRun(f, 'z', 0, 15, 24.4, 'solid', 2); wallRun(f, 'z', 0, -24.4, -15, 'solid', 3);
      wallRun(f, 'z', 18, 15, 24.4, 'solid', 4); wallRun(f, 'z', -18, 15, 24.4, 'solid', 5);
      wallRun(f, 'z', 18, -24.4, -15, 'solid', 6); wallRun(f, 'z', -18, -24.4, -15, 'solid', 7);
    }
  }

  // ============================================================
  // 4. 階段・エスカレーター（歩ける静的ステップ）
  // ============================================================
  // axis:'z' → z方向に登る / axis:'x' → x方向に登る。dir=+1で座標増加方向へ登る
  function buildStairs(o) {
    const { axis, fixed, a0, dir, y0, steps, rise, tread, width, hw } = o;
    // 昇り方向の座標 a（a0 から dir 方向へ）
    for (let i = 0; i < steps; i++) {
      const t0 = a0 + dir * i * tread, t1 = a0 + dir * (i + 1) * tread;
      const top = y0 + (i + 1) * rise;
      const lo = Math.min(t0, t1), hi = Math.max(t0, t1);
      if (axis === 'z') stat(innerB, fixed - width / 2, y0, lo, fixed + width / 2, top, hi, 0.4);
      else stat(innerB, lo, y0, fixed - width / 2, hi, top, fixed + width / 2, 0.4);
    }
    void hw;
  }
  // --- 階段 S1 / S2（1F→2F、西・東）: 吹き抜け側の通路に置き、z -11.8 → -3.8 へ登る（16段・蹴上0.25・踏面0.5）
  for (const cx of [-11.6, 11.6]) {
    buildStairs({ axis: 'z', fixed: cx, a0: -11.8, dir: 1, y0: 0, steps: 16, rise: 0.25, tread: 0.5, width: 2.4 });
    // 手すり（見た目・当たり判定なし）
    for (const sx of [-1.2, 1.2]) {
      sBoxC(floorP[0], cx + sx - 0.04, 0.95, -11.8, cx + sx + 0.04, 1.05, -3.8, new THREE.Color(0.7, 0.74, 0.78), 0.5);
    }
  }
  // --- 階段 S3 / S4（2F→3F、西・東）: z 3.7 → 11.7
  for (const cx of [-16.6, 16.6]) {
    buildStairs({ axis: 'z', fixed: cx, a0: 3.7, dir: 1, y0: 4, steps: 16, rise: 0.25, tread: 0.5, width: 2.4 });
    for (const sx of [-1.2, 1.2]) {
      sBoxC(floorP[1], cx + sx - 0.04, 4.95, 3.7, cx + sx + 0.04, 5.05, 11.7, new THREE.Color(0.7, 0.74, 0.78), 0.5);
    }
  }
  // --- 屋上階段 R1 / R2（3F→屋上、南バンド）: R1 は x -16→-8 へ登る / R2 は x 16→8 へ登る
  buildStairs({ axis: 'x', fixed: -11.3, a0: -16.0, dir: 1, y0: 8, steps: 16, rise: 0.25, tread: 0.5, width: 2.4 });
  buildStairs({ axis: 'x', fixed: -11.3, a0: 16.0, dir: -1, y0: 8, steps: 16, rise: 0.25, tread: 0.5, width: 2.4 });
  // 屋上階段の開口周りの手すり（屋上側：落ちないように。登り口 x=-8 / x=8 は開ける）
  {
    const railC = new THREE.Color(0.62, 0.66, 0.72);
    const rail = (x0, z0, x1, z1) => { stat(roofB, x0, 12, z0, x1, 13.05, z1, 0.5, 'staticWall'); };
    // R1 開口: x -16..-8, z -12.5..-10.1
    rail(-16.1, -12.6, -8.0, -12.4); rail(-16.1, -10.2, -8.0, -10.0); rail(-16.1, -12.5, -15.9, -10.1);
    // R2 開口: x 8..16, z -12.5..-10.1
    rail(8.0, -12.6, 16.1, -12.4); rail(8.0, -10.2, 16.1, -10.0); rail(15.9, -12.5, 16.1, -10.1);
    void railC;
  }
  // --- エスカレーター Esc1（1F→2F、北バンド z 9.6..11.8、x -6→6 へ登る・20段 蹴上0.2 踏面0.6）
  buildStairs({ axis: 'x', fixed: 10.7, a0: -6.0, dir: 1, y0: 0, steps: 20, rise: 0.2, tread: 0.6, width: 2.2 });
  // エスカレーターの側板（見た目・低いので当たり判定なし）
  for (const sz of [-1.14, 1.14]) {
    sBoxC(floorP[0], -6.0, 0, 10.7 + sz - 0.05, 6.0, 0.62, 10.7 + sz + 0.05, new THREE.Color(0.25, 0.28, 0.34), 0.5);
  }
  // --- エスカレーター Esc2（2F→3F、南バンド z -11.8..-9.6、x 6→-6 へ登る）
  buildStairs({ axis: 'x', fixed: -10.7, a0: 6.0, dir: -1, y0: 4, steps: 20, rise: 0.2, tread: 0.6, width: 2.2 });
  for (const sz of [-1.14, 1.14]) {
    sBoxC(floorP[1], -6.0, 4, -10.7 + sz - 0.05, 6.0, 4.62, -10.7 + sz + 0.05, new THREE.Color(0.25, 0.28, 0.34), 0.5);
  }

  // ============================================================
  // 5. 店の中の家具（棚・カウンター・柱）— 店ごとに1メッシュ（フラスタムカリング）
  // ============================================================
  function clearSpot(x0, y0, z0, x1, y1, z1, margin, forbid) {
    if (forbid) for (const r of forbid) {
      if (x1 > r[0] - margin && x0 < r[2] + margin && z1 > r[1] - margin && z0 < r[3] + margin) return false;
    }
    let hit = false;
    c._query(x0 - margin, z0 - margin, x1 + margin, z1 + margin, (col) => {
      if (!col.active || col.kind === 'bound') return;
      if (col.maxY <= y0 + 0.05 || col.minY >= y1 - 0.05) return;
      if (x1 + margin > col.minX && x0 - margin < col.maxX && z1 + margin > col.minZ && z0 - margin < col.maxZ) hit = true;
    });
    return !hit;
  }
  const palettes = [
    [0.30, 0.55, 0.85], [0.82, 0.42, 0.36], [0.34, 0.66, 0.46], [0.86, 0.64, 0.30],
    [0.56, 0.42, 0.80], [0.90, 0.52, 0.68], [0.42, 0.72, 0.78], [0.72, 0.58, 0.42],
  ];
  for (let f = 0; f < 3; f++) {
    const y0 = f * 4;
    stores[f].forEach((st, idx) => {
      const batch = new c.BoxBatch(true);
      storeB.push({ floor: f, batch, store: st });
      const pal = palettes[(idx + f * 3) % palettes.length];
      const colShelf = new THREE.Color(0.80 * pal[0] + 0.1, 0.80 * pal[1] + 0.1, 0.80 * pal[2] + 0.1);
      const colTop = new THREE.Color(pal[0] * 0.8, pal[1] * 0.8, pal[2] * 0.8);
      const colCounter = new THREE.Color(0.62, 0.47, 0.34);
      const colCol = new THREE.Color(0.90, 0.89, 0.86);
      // 店ローカル座標 (u=正面に沿う, d=正面から奥へ) → ワールド矩形
      const mk = (u0, u1, d0, d1) => {
        let x0, z0, x1, z1;
        if (st.front === 'W') { x0 = st.x0 + d0; x1 = st.x0 + d1; z0 = u0; z1 = u1; }
        else if (st.front === 'E') { x0 = st.x1 - d1; x1 = st.x1 - d0; z0 = u0; z1 = u1; }
        else if (st.front === 'S') { z0 = st.z0 + d0; z1 = st.z0 + d1; x0 = u0; x1 = u1; }
        else { z0 = st.z1 - d1; z1 = st.z1 - d0; x0 = u0; x1 = u1; }
        return [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)];
      };
      // u の範囲・奥行きの範囲（壁から 0.8m 内側）
      let uMin, uMax, dMax;
      if (st.front === 'W' || st.front === 'E') { uMin = st.z0 + 0.8; uMax = st.z1 - 0.8; dMax = (st.x1 - st.x0) - 0.8; }
      else { uMin = st.x0 + 0.8; uMax = st.x1 - 0.8; dMax = (st.z1 - st.z0) - 0.8; }
      const forbid = storeDoorForbid(st);
      const tryProp = (r, yb, yt, color, batchTarget = batch, uv = 0.5) => {
        if (!clearSpot(r[0], yb, r[1], r[2], yt, r[3], 0.28, forbid)) return false;
        batchTarget.boxC(r[0], yb, r[1], r[2], yt, r[3], color, uv);
        addCol(r[0], yb, r[1], r[2], yt, r[3], null, 'staticWall');
        return true;
      };
      const uC = (uMin + uMax) / 2;
      const width = uMax - uMin;
      const halfSpan = Math.min(4.0, width * 0.24); // 棚の長さの半分
      const shelfLen = Math.max(2.2, halfSpan - 0.35);
      // 棚の列（奥行き位置）：d=6.0, 9.6, 13.2（店の奥行きが足りる時だけ）
      const rows = [6.0, 9.6, 13.2].filter(d => d + 1.4 < dMax);
      rows.forEach((d, ri) => {
        const gap = ri === 1 ? 1.9 : 0.9;  // 列ごとに中央の通路幅を変える
        const offs = [[-halfSpan, -gap], [gap, halfSpan]];
        for (const [uo0, uo1] of offs) {
          const l0 = uC + (uo0 + gap / 2), l1 = uC + (uo1 - gap / 2);
          if (l1 - l0 < 1.2) continue;
          const r = mk(l0, l1, d, d + 0.95);
          // 棚：本体1.9m＋色帯
          if (tryProp(r, y0, y0 + 1.55, colShelf)) {
            sBoxC(batch, r[0], y0 + 1.55, r[1], r[2], y0 + 1.9, r[3], colTop, 0.5);
            // 当たり判定は棚全体の高さ1.9に合わせる（上で1.55で置いたので上乗せ）
            c._addCollider(r[0], y0 + 1.55, r[1], r[2], y0 + 1.9, r[3], null, 'staticWall');
          }
        }
      });
      // カウンター（正面中央・入口から2.4m奥）
      if (uC - 1.2 > uMin && uC + 1.2 < uMax) {
        const r = mk(uC - 1.2, uC + 1.2, 2.5, 3.4);
        tryProp(r, y0, y0 + 1.05, colCounter);
      }
      // 店の中の柱（0.6角・壊れない）
      const cols = [[uMin + 1.2, 4.6], [uMax - 1.2, 4.6], [uMin + 1.2, 9.0], [uMax - 1.2, 9.0], [uMin + 1.2, 13.4], [uMax - 1.2, 13.4]];
      let placedCols = 0;
      for (const [u, d] of cols) {
        if (placedCols >= 3) break;
        if (d + 1.0 > dMax) continue;
        const r = mk(u - 0.3, u + 0.3, d - 0.3, d + 0.3);
        if (tryProp(r, y0, y0 + 4.0, colCol, floorB[f])) placedCols++;
      }
      // 店名の看板：入口のガラス（壁の中心から±0.07）や壁の板（±0.15）より手前に看板ボードを突き出し、
      // その前面（0.26）に文字を置く。ガラス越しにならず、店名が全部はっきり読める
      {
        const L = st.a1 - st.a0, w = Math.min(6.0, L - 3.6), h = 0.72, aC = (st.a0 + st.a1) / 2, yC = y0 + 3.27;
        const U0 = atlas.uv(f * 8 + idx);
        const UU = [[U0.u0, U0.v0], [U0.u1, U0.v0], [U0.u1, U0.v1], [U0.u0, U0.v1]];
        const sb = signB[f], boardCol = new THREE.Color(0.10, 0.14, 0.22);
        const bw = w / 2 + 0.16, bh = h / 2 + 0.07, bx = 0.26;
        if (st.front === 'W') {
          sBoxC(floorP[f], st.x0 - 0.25, yC - bh, aC - bw, st.x0 - 0.15, yC + bh, aC + bw, boardCol, 0.5);
          sb.quad([st.x0 - bx, yC - h / 2, aC - w / 2], [st.x0 - bx, yC - h / 2, aC + w / 2], [st.x0 - bx, yC + h / 2, aC + w / 2], [st.x0 - bx, yC + h / 2, aC - w / 2], [-1, 0, 0], UU);
        } else if (st.front === 'E') {
          sBoxC(floorP[f], st.x1 + 0.15, yC - bh, aC - bw, st.x1 + 0.25, yC + bh, aC + bw, boardCol, 0.5);
          sb.quad([st.x1 + bx, yC - h / 2, aC + w / 2], [st.x1 + bx, yC - h / 2, aC - w / 2], [st.x1 + bx, yC + h / 2, aC - w / 2], [st.x1 + bx, yC + h / 2, aC + w / 2], [1, 0, 0], UU);
        } else if (st.front === 'S') {
          sBoxC(floorP[f], aC - bw, yC - bh, st.z0 - 0.25, aC + bw, yC + bh, st.z0 - 0.15, boardCol, 0.5);
          sb.quad([aC + w / 2, yC - h / 2, st.z0 - bx], [aC - w / 2, yC - h / 2, st.z0 - bx], [aC - w / 2, yC + h / 2, st.z0 - bx], [aC + w / 2, yC + h / 2, st.z0 - bx], [0, 0, -1], UU);
        } else {
          sBoxC(floorP[f], aC - bw, yC - bh, st.z1 + 0.15, aC + bw, yC + bh, st.z1 + 0.25, boardCol, 0.5);
          sb.quad([aC - w / 2, yC - h / 2, st.z1 + bx], [aC + w / 2, yC - h / 2, st.z1 + bx], [aC + w / 2, yC + h / 2, st.z1 + bx], [aC - w / 2, yC + h / 2, st.z1 + bx], [0, 0, 1], UU);
        }
      }
    });
  }

  // ============================================================
  // 6. 通路の柱・天井の照明・1Fの床
  // ============================================================
  // 通路の柱（壊れない静的コラム）：キャビティを避け、余白を確認して置く
  {
    const colCand = [];
    for (let f = 0; f < 3; f++) {
      const y0 = f * 4;
      for (const [x, z] of [
        [-13.6, 10.9], [13.6, 10.9], [-13.6, -10.9], [13.6, -10.9],
        [-12.2, 12.6], [12.2, 12.6], [-12.2, -12.6], [12.2, -12.6],
        [-9.2, 13.2], [9.2, 13.2], [-9.2, -13.2], [9.2, -13.2],
        [-13.8, 3.2], [13.8, -3.2], [-13.8, -3.2], [13.8, 3.2],
      ]) colCand.push([x, z, y0, f]);
    }
    const forbidAll = entranceForbid(0);
    const colCol = new THREE.Color(0.92, 0.9, 0.86);
    for (const [x, z, y0, f] of colCand) {
      const r = [x - 0.35, z - 0.35, x + 0.35, z + 0.35];
      if (!clearSpot(r[0], y0, r[1], r[2], y0 + 4.0, r[3], 1.15, forbidAll)) continue;
      // 柱の間も空けすぎない（近くに別の柱を置かない）
      let near = false;
      c._query(r[0] - 3.5, r[1] - 3.5, r[2] + 3.5, r[3] + 3.5, (col) => {
        if (col.active && (col.kind === 'static' || col.kind === 'staticWall') && col.maxY - col.minY > 3.5 && col.minY >= y0 - 0.1 && col.maxY <= y0 + 4.1) {
          if (col.minX > r[0] - 3.0 && col.maxX < r[2] + 3.0 && col.minZ > r[1] - 3.0 && col.maxZ < r[3] + 3.0) near = true;
        }
      });
      if (near) continue;
      sBox(floorB[f], r[0], y0, r[1], r[2], y0 + 4.0, r[3], 0.4);
      addCol(r[0], y0, r[1], r[2], y0 + 4.0, r[3], null, 'staticWall');
      sBoxC(floorP[f], r[0] - 0.06, y0, r[1] - 0.06, r[2] + 0.06, y0 + 0.3, r[3] + 0.06, colCol, 0.5);
    }
  }
  // 天井の照明（各階の天井＝上のスラブの下面）
  {
    const lc = new THREE.Color(1.55, 1.46, 1.2);
    // 天井パネル（下 3.66〜3.70 など）の下に付くよう、少し下げる
    const put = (f, x0, z0, x1, z1) => { const y = (f + 1) * 4 - 0.41; lightB[f].boxC(x0, y, z0, x1, y + 0.04, z1, lc, 0.5); };
    for (let f = 0; f < 3; f++) {
      for (const x of [-15, -9, -3, 3, 9, 15]) {
        if (f === 0 && Math.abs(x) < 6.5) { put(f, x - 0.6, 8.1, x + 0.6, 8.4); put(f, x - 0.6, 13.0, x + 0.6, 13.3); }
        else { put(f, x - 0.9, 8.1, x + 0.9, 8.4); put(f, x - 0.9, 13.0, x + 0.9, 13.3); }
        put(f, x - 0.6, -8.1, x + 0.6, -8.4); put(f, x - 0.6, -13.0, x + 0.6, -13.3);
      }
      for (const z of [-5, 0, 5]) { put(f, -15.0, z - 0.3, -14.6, z + 0.3); put(f, 14.6, z - 0.3, 15.0, z + 0.3); }
      // 吹き抜け1Fの照明（上にスラブがないので吊り下げ）
      put(f, -4, -3, -2.5, -2.7); put(f, 2.5, 2.7, 4, 3);
    }
    // 1F吹き抜けの吊り照明（見た目）
    for (const [x, z] of [[-5, 0], [5, 0], [0, 5], [0, -5]]) sBoxC(lightB[0], x - 0.8, 6.6, z - 0.25, x + 0.8, 6.9, z + 0.25, lc, 0.5);
  }
  // 1F 吹き抜けの中央装飾（インフォメーション＋プランター）
  {
    const r = [ -1.7, -1.7, 1.7, 1.7 ];
    if (clearSpot(r[0], 0, r[1], r[2], 1.15, r[3], 0.3, null)) {
      sBoxC(floorP[0], r[0], 0, r[1], r[2], 1.05, r[3], new THREE.Color(0.72, 0.58, 0.42), 0.5);
      sBoxC(floorP[0], r[0] - 0.15, 1.05, r[1] - 0.15, r[2] + 0.15, 1.15, r[3] + 0.15, new THREE.Color(0.86, 0.84, 0.8), 0.5);
      addCol(r[0], 0, r[1], r[2], 1.15, r[3], null, 'staticWall');
    }
  }

  // ============================================================
  // 6b. 床タイル（通路・店ごとの色）と天井パネル（見た目のみ・当たり判定なし）
  // ============================================================
  {
    const corCol = new THREE.Color(0.98, 0.95, 0.88);       // 通路：明るいベージュのタイル
    const bridgeCol = new THREE.Color(0.88, 0.92, 0.97);    // 渡り廊下：明るいグレー
    const ceilTint = [new THREE.Color(0.46, 0.50, 0.60), new THREE.Color(0.50, 0.47, 0.58), new THREE.Color(0.44, 0.50, 0.60)];
    const floorHoles = [[], holes2F, holes3F];
    const ceilHoles = [holes2F, holes3F, holesRoof];
    for (let f = 0; f < 3; f++) {
      const yB = f === 0 ? 0.0 : f * 4, th = f === 0 ? 0.03 : 0.02;
      const storeRectsXY = stores[f].map(st => [st.x0, st.z0, st.x1, st.z1]);
      // 通路の床タイル（店内・吹き抜け・階段穴を除く）
      for (const r of subtractRects(-IX, -IZ, IX, IZ, [...storeRectsXY, ...floorHoles[f]])) {
        floorTileB[f].boxC(r[0], yB, r[1], r[2], yB + th, r[3], corCol, 0.5);
      }
      // 店の中の床タイル（店ごとに色を変える）
      stores[f].forEach((st, idx) => {
        floorTileB[f].boxC(st.x0 + 0.02, yB, st.z0 + 0.02, st.x1 - 0.02, yB + th + 0.002, st.z1 - 0.02, new THREE.Color(...STORE_FLOORS[f * 8 + idx]), 0.5);
      });
      // 渡り廊下の床
      if (f === 1) floorTileB[1].boxC(-10, yB, -1.5, 10, yB + th, 1.5, bridgeCol, 0.5);
      if (f === 2) floorTileB[2].boxC(-1.5, yB, -7, 1.5, yB + th, 7, bridgeCol, 0.5);
      // 天井パネル（上のスラブの下面に貼る。開口は開けたまま）
      const cy1 = f === 2 ? RY - 0.31 : (f + 1) * 4 - 0.305, cy0 = cy1 - 0.035;
      for (const r of subtractRects(-IX, -IZ, IX, IZ, ceilHoles[f])) {
        ceilB[f].boxC(r[0], cy0, r[1], r[2], cy1, r[3], ceilTint[f], 0.5);
      }
      if (f === 0) ceilB[0].boxC(-10, cy0, -1.5, 10, cy1, 1.5, ceilTint[0], 0.5);  // 2F渡り廊下の下面
      if (f === 1) ceilB[1].boxC(-1.5, cy0, -7, 1.5, cy1, 7, ceilTint[1], 0.5);  // 3F渡り廊下の下面
    }
  }

  // ============================================================
  // 6c. 観葉植物・ベンチ・案内板（見た目のメリハリ。当たり判定あり）
  //     入口・店の入口・階段・エスカレーター・屋上階段・吹き抜けは禁止帯で空ける
  // ============================================================
  {
    const forbidFor = (f) => {
      const a = [];
      if (f === 0) a.push(...entranceForbid(0));
      for (const st of stores[f]) a.push(...storeDoorForbid(st));
      if (f === 0) a.push([-13.4, -12.8, -9.8, -2.4], [9.8, -12.8, 13.4, -2.4], [-7.2, 9.0, 7.2, 12.4]);
      if (f === 1) a.push([-13.4, -12.8, -9.8, -2.4], [9.8, -12.8, 13.4, -2.4], [-18.4, 3.0, -14.8, 12.4], [14.8, 3.0, 18.4, 12.4], [-7.2, 9.0, 7.2, 12.4], [-7.2, -12.4, 7.2, -9.0]);
      if (f === 2) a.push([-18.4, 3.0, -14.8, 12.4], [14.8, 3.0, 18.4, 12.4], [-7.2, -12.4, 7.2, -9.0], [-17.4, -13.4, -7.0, -9.2], [7.0, -13.4, 17.4, -9.2]);
      return a;
    };
    const hitsForbid = (x0, z0, x1, z1, forb, m) => forb.some(r => x1 + m > r[0] && x0 - m < r[2] && z1 + m > r[1] && z0 - m < r[3]);
    const leaC = [new THREE.Color(0.10, 0.42, 0.16), new THREE.Color(0.18, 0.55, 0.20), new THREE.Color(0.06, 0.34, 0.14)];
    const potC = new THREE.Color(0.50, 0.30, 0.18), potRimC = new THREE.Color(0.68, 0.48, 0.32);
    const woodC = new THREE.Color(0.56, 0.36, 0.20), woodD = new THREE.Color(0.36, 0.24, 0.14), metalC = new THREE.Color(0.22, 0.25, 0.30);
    const boardC = new THREE.Color(0.12, 0.18, 0.28), boardEdgeC = new THREE.Color(0.86, 0.88, 0.94);
    const occupied = [];
    const freeRect = (r, forb) => {
      if (hitsForbid(r[0], r[1], r[2], r[3], forb, 0.25)) return false;
      for (const o of occupied) if (r[2] > o[0] && r[0] < o[2] && r[3] > o[1] && r[1] < o[3]) return false;
      return true;
    };
    const placePlant = (f, x, z, forb) => {
      const y0 = f * 4, r = [x - 0.36, z - 0.36, x + 0.36, z + 0.36];
      if (!freeRect(r, forb) || !clearSpot(r[0], y0, r[1], r[2], y0 + 1.9, r[3], 0.3, null)) return false;
      const b = floorP[f];
      b.boxC(x - 0.30, y0, z - 0.30, x + 0.30, y0 + 0.50, z + 0.30, potC, 0.5);
      b.boxC(x - 0.35, y0 + 0.46, z - 0.35, x + 0.35, y0 + 0.58, z + 0.35, potRimC, 0.5);
      b.boxC(x - 0.07, y0 + 0.58, z - 0.07, x + 0.07, y0 + 1.10, z + 0.07, woodD, 0.5);
      b.boxC(x - 0.40, y0 + 1.02, z - 0.40, x + 0.40, y0 + 1.46, z + 0.40, leaC[0], 0.5);
      b.boxC(x - 0.30, y0 + 1.46, z - 0.30, x + 0.30, y0 + 1.84, z + 0.30, leaC[1], 0.5);
      b.boxC(x - 0.46, y0 + 1.34, z - 0.46, x - 0.14, y0 + 1.58, z + 0.14, leaC[2], 0.5);
      b.boxC(x + 0.12, y0 + 1.22, z - 0.46, x + 0.42, y0 + 1.48, z - 0.10, leaC[2], 0.5);
      addCol(r[0], y0, r[1], r[2], y0 + 1.5, r[3], null, 'staticWall');
      occupied.push(r); return true;
    };
    const propBox = (b, cx, cz, n, u0, u1, d0, d1, ya, yb, col) => {
      const rx = n[1], rz = -n[0];
      const xs = [cx + rx * u0 + n[0] * d0, cx + rx * u1 + n[0] * d0, cx + rx * u0 + n[0] * d1, cx + rx * u1 + n[0] * d1];
      const zs = [cz + rz * u0 + n[1] * d0, cz + rz * u1 + n[1] * d0, cz + rz * u0 + n[1] * d1, cz + rz * u1 + n[1] * d1];
      b.boxC(Math.min(...xs), ya, Math.min(...zs), Math.max(...xs), yb, Math.max(...zs), col, 0.5);
    };
    const placeBench = (f, x, z, n, forb) => {
      // n は壁から通路側へ向く単位ベクトル（軸に平行）
      const y0 = f * 4;
      const rx = n[1], rz = -n[0];
      const xs = [x - Math.abs(rx) * 0.88 - Math.abs(n[0]) * 0.30, x + Math.abs(rx) * 0.88 + Math.abs(n[0]) * 0.30];
      const zs = [z - Math.abs(rz) * 0.88 - Math.abs(n[1]) * 0.30, z + Math.abs(rz) * 0.88 + Math.abs(n[1]) * 0.30];
      const r = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
      if (!freeRect(r, forb) || !clearSpot(r[0], y0, r[1], r[2], y0 + 1.05, r[3], 0.3, null)) return false;
      const b = floorP[f];
      propBox(b, x, z, n, -0.85, 0.85, -0.28, 0.28, y0 + 0.40, y0 + 0.50, woodC);     // 座面
      propBox(b, x, z, n, -0.85, 0.85, -0.30, -0.20, y0 + 0.50, y0 + 1.02, woodC);    // 背もたれ
      propBox(b, x, z, n, -0.85, 0.85, -0.26, 0.26, y0 + 0.98, y0 + 1.05, woodD);     // 背もたれ上端
      propBox(b, x, z, n, -0.74, -0.60, -0.24, 0.22, y0, y0 + 0.40, metalC);          // 脚
      propBox(b, x, z, n, 0.60, 0.74, -0.24, 0.22, y0, y0 + 0.40, metalC);
      addCol(r[0], y0, r[1], r[2], y0 + 1.05, r[3], null, 'staticWall');
      occupied.push(r); return true;
    };
    const quadGuide = (f, cx, yb, yt, cz, n, cell, w = 1.0) => {
      const U = guideAtlas.uv(cell), rx = n[1], rz = -n[0], hw = w / 2;
      const lx = cx - rx * hw, lz = cz - rz * hw, rx2 = cx + rx * hw, rz2 = cz + rz * hw;
      guideB[f].quad([lx, yb, lz], [rx2, yb, rz2], [rx2, yt, rz2], [lx, yt, lz], [n[0], 0, n[1]], [[U.u0, U.v0], [U.u1, U.v0], [U.u1, U.v1], [U.u0, U.v1]]);
    };
    const placeGuide = (f, x, z, n, cell, forb) => {
      const y0 = f * 4;
      const rx = n[1], rz = -n[0];
      const xs = [x - Math.abs(rx) * 0.52 - Math.abs(n[0]) * 0.26, x + Math.abs(rx) * 0.52 + Math.abs(n[0]) * 0.26];
      const zs = [z - Math.abs(rz) * 0.52 - Math.abs(n[1]) * 0.26, z + Math.abs(rz) * 0.52 + Math.abs(n[1]) * 0.26];
      const r = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
      if (!freeRect(r, forb) || !clearSpot(r[0], y0, r[1], r[2], y0 + 2.0, r[3], 0.3, null)) return false;
      const b = floorP[f];
      propBox(b, x, z, n, -0.52, 0.52, -0.26, 0.26, y0, y0 + 0.09, metalC);           // 台座
      propBox(b, x, z, n, -0.08, 0.08, -0.07, 0.07, y0, y0 + 1.05, metalC);            // 支柱
      propBox(b, x, z, n, -0.54, 0.54, -0.05, 0.05, y0 + 1.02, y0 + 2.12, boardC);     // パネル
      propBox(b, x, z, n, -0.54, 0.54, -0.06, -0.04, y0 + 2.08, y0 + 2.14, boardEdgeC); // 上縁
      quadGuide(f, x + n[0] * 0.056, y0 + 1.08, y0 + 2.06, z + n[1] * 0.056, n, cell);
      addCol(r[0], y0, r[1], r[2], y0 + 2.0, r[3], null, 'staticWall');
      occupied.push(r); return true;
    };
    // 1F 入口ホールの壁に取り付ける案内板（壁面に貼るだけ・当たり判定なし）
    const wallGuide = (x, z, n, cell, yBase) => {
      propBox(floorP[0], x, z, n, -0.58, 0.58, -0.03, 0.03, yBase - 0.54, yBase + 0.54, boardC);
      quadGuide(0, x + n[0] * 0.036, yBase - 0.5, yBase + 0.5, z + n[1] * 0.036, n, cell, 1.08);
    };
    wallGuide(-3.02, 19.5, [1, 0], 0, 1.75);    // 北入口ホール（西側の壁）
    wallGuide(-3.02, -19.5, [1, 0], 0, 1.75);   // 南入口ホール
    wallGuide(28, -3.02, [0, 1], 0, 1.75);      // 東入口ホール（南側の壁）
    wallGuide(-28, -3.02, [0, 1], 0, 1.75);     // 西入口ホール

    for (let f = 0; f < 3; f++) {
      const forb = forbidFor(f);
      // 2F/3F の通路に置く案内板
      if (f === 1) { placeGuide(f, -12.0, 14.0, [0, -1], 1, forb); placeGuide(f, 12.0, -14.0, [0, 1], 1, forb); }
      if (f === 2) { placeGuide(f, 12.0, 14.0, [0, -1], 2, forb); placeGuide(f, -12.0, -14.0, [0, 1], 2, forb); }
      // 店の正面沿い：中央にベンチ、両脇に観葉植物
      stores[f].forEach((st) => {
        const L = st.a1 - st.a0, d1 = st.a0 + 2.6, d2 = st.a1 - 2.6, mid = (st.a0 + st.a1) / 2;
        const n = st.front === 'W' ? [-1, 0] : st.front === 'E' ? [1, 0] : st.front === 'S' ? [0, -1] : [0, 1];
        const off = 0.82;
        const toXZ = (u) => {
          if (st.front === 'W') return [st.x0 + n[0] * off, u];
          if (st.front === 'E') return [st.x1 + n[0] * off, u];
          if (st.front === 'S') return [u, st.z0 + n[1] * off];
          return [u, st.z1 + n[1] * off];
        };
        const tries = L >= 17 ? [[d1 + 4.2, 'plant'], [mid, 'bench'], [d2 - 4.2, 'plant']] : [[mid, 'bench']];
        for (const [u, kind] of tries) {
          if (Math.abs(u - d1) < 3.4 || Math.abs(u - d2) < 3.4) continue;
          const [x, z] = toXZ(u);
          if (kind === 'bench') placeBench(f, x, z, n, forb); else placePlant(f, x, z, forb);
        }
      });
      if (f === 0) {
        // 1F 吹き抜けの四隅に大きな鉢植え
        for (const [x, z] of [[-8.6, 5.6], [8.6, 5.6], [-8.6, -5.6], [8.6, -5.6]]) placePlant(0, x, z, forb);
        // 入口ホール（4方向）の壁際にベンチと植栽
        placeBench(0, 2.38, 22.6, [-1, 0], forb); placePlant(0, -2.6, 17.0, forb);
        placeBench(0, 2.38, -22.6, [-1, 0], forb); placePlant(0, -2.6, -17.0, forb);
        placeBench(0, 31.5, -2.38, [0, 1], forb); placePlant(0, 21.0, -2.6, forb);
        placeBench(0, -31.5, -2.38, [0, 1], forb); placePlant(0, -21.0, -2.6, forb);
      }
    }
  }

  // ============================================================
  // 7. 屋上（スカイライト・空調室外機・給水タンクの遮蔽）
  // ============================================================
  {
    // スカイライト（吹き抜けの上の天窓）：縁を0.6m立ち上げ、乳白色ガラスを張る
    const ax0 = M.atrium.x0, ax1 = M.atrium.x1, az0 = M.atrium.z0, az1 = M.atrium.z1;
    const fr = new THREE.Color(0.82, 0.84, 0.88);
    for (const [x0, z0, x1, z1] of [[ax0 - 0.5, az0 - 0.5, ax1 + 0.5, az0], [ax0 - 0.5, az1, ax1 + 0.5, az1 + 0.5], [ax0 - 0.5, az0, ax0, az1], [ax1, az0, ax1 + 0.5, az1]]) {
      sBoxC(roofB, x0, RY, z0, x1, RY + 0.6, z1, fr, 0.5); addCol(x0, RY, z0, x1, RY + 0.6, z1, null, 'staticWall');
    }
    skylightB.box(ax0, RY + 0.12, az0, ax1, RY + 0.22, az1, 0.25);
    addCol(ax0, RY + 0.1, az0, ax1, RY + 0.6, az1, null, 'staticWall');
    // 空調室外機・給水タンク（屋上の遮蔽物・壊れない静的）
    const acC = new THREE.Color(0.82, 0.85, 0.88), acD = new THREE.Color(0.22, 0.25, 0.3), tkC = new THREE.Color(0.76, 0.79, 0.83);
    const props = [
      [-28, 18, 4.4, 2.6, 2.2], [28, 18, 4.4, 2.6, 2.2], [-28, -18, 4.4, 2.6, 2.2], [28, -18, 4.4, 2.6, 2.2],
      [-18, 20.5, 3.0, 2.2, 1.8], [18, 20.5, 3.0, 2.2, 1.8], [-18, -20.5, 3.0, 2.2, 1.8], [18, -20.5, 3.0, 2.2, 1.8],
    ];
    for (const [x, z, w, d, h] of props) {
      const r = [x - w / 2, z - d / 2, x + w / 2, z + d / 2];
      if (!clearSpot(r[0], RY, r[1], r[2], RY + h, r[3], 1.2, null)) continue;
      sBoxC(roofB, r[0], RY, r[1], r[2], RY + h, r[3], acC, 0.5);
      sBoxC(roofB, r[0] + 0.3, RY + h, r[1] + 0.3, r[2] - 0.3, RY + h + 0.05, r[3] - 0.3, acD, 0.5);
      addCol(r[0], RY, r[1], r[2], RY + h, r[3], null, 'staticWall');
    }
    for (const [x, z] of [[-34, 20], [34, 20], [-34, -18], [34, -18]]) {
      const r = [x - 1.5, z - 1.5, x + 1.5, z + 1.5];
      if (!clearSpot(r[0], RY, r[1], r[2], RY + 3.2, r[3], 1.6, null)) continue;
      sBoxC(roofB, r[0], RY + 0.5, r[1], r[2], RY + 3.2, r[3], tkC, 0.5);
      for (const [ox, oz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) sBoxC(roofB, x + ox - 0.08, RY, z + oz - 0.08, x + ox + 0.08, RY + 0.5, z + oz + 0.08, acD, 0.5);
      addCol(r[0], RY + 0.5, r[1], r[2], RY + 3.2, r[3], null, 'staticWall');
    }
    // 屋上の避難口の目印（小さな発光）
    const lc = new THREE.Color(1.4, 1.3, 1.05);
    for (const x of [-6.5, 6.5]) sBoxC(roofB, x - 0.6, RY, -12.3, x + 0.6, RY + 0.08, -11.7, lc, 0.5);
  }

  // ============================================================
  // 8. 外の低いビル・駐車場の車・街灯・植え込み
  // ============================================================
  for (const ob of OUTER_BUILDINGS) {
    const w = ob.x1 - ob.x0, d = ob.z1 - ob.z0;
    sBox(extB, ob.x0, 0, ob.z0, ob.x1, ob.h, ob.z1, 0.25);
    addCol(ob.x0, 0, ob.z0, ob.x1, ob.h, ob.z1, null, 'staticWall');
    // 屋上の縁
    sBoxC(extP, ob.x0 - 0.15, ob.h, ob.z0 - 0.15, ob.x1 + 0.15, ob.h + 0.45, ob.z0 + 0.25, new THREE.Color(ob.tint[0] * 0.8, ob.tint[1] * 0.8, ob.tint[2] * 0.8), 0.4);
    sBoxC(extP, ob.x0 - 0.15, ob.h, ob.z1 - 0.25, ob.x1 + 0.15, ob.h + 0.45, ob.z1 + 0.15, new THREE.Color(ob.tint[0] * 0.8, ob.tint[1] * 0.8, ob.tint[2] * 0.8), 0.4);
    // 窓（外側に薄く張り付くガラス帯）
    const wy0 = 3.2, wy1 = 5.6;
    facadeGlassB.box(ob.x0 + 1.5, wy0, ob.z1 + 0.01, ob.x1 - 1.5, wy1, ob.z1 + 0.07, 0.25);
    facadeGlassB.box(ob.x0 + 1.5, wy0, ob.z0 - 0.07, ob.x1 - 1.5, wy1, ob.z0 - 0.01, 0.25);
    facadeGlassB.box(ob.x0 - 0.07, wy0, ob.z0 + 1.5, ob.x0 - 0.01, wy1, ob.z1 - 1.5, 0.25);
    facadeGlassB.box(ob.x1 + 0.01, wy0, ob.z0 + 1.5, ob.x1 + 0.07, wy1, ob.z1 - 1.5, 0.25);
    // 建物オブジェクト（ミニマップ用）
    c.buildings.push({
      id: c.buildings.length, x0: ob.x0, z0: ob.z0, x1: ob.x1, z1: ob.z1, w, d, cx: (ob.x0 + ob.x1) / 2, cz: (ob.z0 + ob.z1) / 2,
      floors: ob.floors, height: ob.h, style: 'concrete', nodes: [], doorPos: new THREE.Vector3((ob.x0 + ob.x1) / 2, 0, (ob.z0 + ob.z1) / 2),
    });
  }
  // 駐車場の車
  {
    const carCols = [[0.85, 0.86, 0.9], [0.25, 0.28, 0.34], [0.72, 0.22, 0.2], [0.2, 0.42, 0.68], [0.85, 0.78, 0.6], [0.32, 0.5, 0.36]];
    const addCar = (cx, cz, alongZ, ci) => {
      const hl = 2.2, hw = 0.95;
      const x0 = alongZ ? cx - hw : cx - hl, x1 = alongZ ? cx + hw : cx + hl;
      const z0 = alongZ ? cz - hl : cz - hw, z1 = alongZ ? cz + hl : cz + hw;
      const r = [x0, z0, x1, z1];
      if (!clearSpot(r[0], 0.3, r[1], r[2], 1.6, r[3], 0.35, null)) return;
      const col = new THREE.Color(...carCols[ci % carCols.length]);
      sBoxC(extP, r[0], 0.32, r[1], r[2], 1.1, r[3], col, 0.5);
      if (alongZ) sBoxC(extP, cx - 0.82, 1.1, cz - 1.05, cx + 0.82, 1.62, cz + 1.05, new THREE.Color(0.3, 0.38, 0.5), 0.5);
      else sBoxC(extP, cx - 1.05, 1.1, cz - 0.82, cx + 1.05, 1.62, cz + 0.82, new THREE.Color(0.3, 0.38, 0.5), 0.5);
      addCol(r[0], 0, r[1], r[2], 1.62, r[3], null, 'staticWall');
    };
    let ci = 0;
    for (let x = -25.6; x <= 17; x += 2.9) { if ((ci * 7 + 3) % 5 < 3) addCar(x, 46.0, true, ci); ci++; }
    for (let x = -25.6; x <= 17; x += 2.9) { if ((ci * 5 + 1) % 4 < 2) addCar(x, 56.2, true, ci); ci++; }
    for (let x = -21.6; x <= 15; x += 2.9) { if ((ci * 3 + 2) % 5 < 3) addCar(x, -46.0, true, ci); ci++; }
    for (let x = -21.6; x <= 15; x += 2.9) { if ((ci * 7 + 4) % 4 < 2) addCar(x, -56.2, true, ci); ci++; }
  }
  // 街灯（見た目のみ）と植え込み（見た目のみ）
  {
    const poleC = new THREE.Color(0.42, 0.46, 0.52), lampC = new THREE.Color(1.5, 1.4, 1.15), leafC = new THREE.Color(0.24, 0.44, 0.24), potC = new THREE.Color(0.6, 0.6, 0.62);
    for (let x = -40; x <= 40; x += 16) for (const z of [27.6, -27.6]) {
      if (Math.abs(x) < 5) continue;
      sBoxC(extP, x - 0.08, 0, z - 0.08, x + 0.08, 4.4, z + 0.08, poleC, 0.5);
      sBoxC(lightB[0], x - 0.3, 4.4, z - 0.3, x + 0.3, 4.52, z + 0.3, lampC, 0.5);
    }
    for (let z = -20; z <= 20; z += 16) for (const x of [42.4, -42.4]) {
      if (Math.abs(z) < 5) continue;
      sBoxC(extP, x - 0.08, 0, z - 0.08, x + 0.08, 4.4, z + 0.08, poleC, 0.5);
      sBoxC(lightB[0], x - 0.3, 4.4, z - 0.3, x + 0.3, 4.52, z + 0.3, lampC, 0.5);
    }
    for (const [x, z] of [[-36, 28.4], [36, 28.4], [-36, -28.4], [36, -28.4], [43.2, -14], [43.2, 14], [-43.2, -14], [-43.2, 14]]) {
      sBoxC(extP, x - 0.8, 0, z - 0.8, x + 0.8, 0.55, z + 0.8, potC, 0.5);
      sBoxC(extP, x - 0.65, 0.55, z - 0.65, x + 0.65, 1.05, z + 0.65, leafC, 0.5);
    }
  }

  // ============================================================
  // 9. メッシュ化と描画グループ（見えない階・店のカリング用）
  // ============================================================
  const mkMesh = (batch, mat, { cast = false, receive = true, cull = true } = {}) => {
    const m = new THREE.Mesh(batch.build(), mat);
    m.castShadow = cast; m.receiveShadow = receive; m.frustumCulled = cull;
    s.add(m); return m;
  };
  // モールの構造物は影を落とさない（建物の影で室内が真っ暗にならないように＆影パスの三角形を削減。キャラの影はそのまま）
  const shellMesh = mkMesh(shellB, concreteMat, { cast: false, receive: true, cull: false });
  const innerMesh = mkMesh(innerB, interiorMat, { cast: false, receive: true, cull: false });
  const extMesh = mkMesh(extB, concreteDMat, { cast: false, receive: true, cull: true });
  const floorStructMeshes = floorB.map(b => mkMesh(b, interiorMat, { cast: false, receive: true, cull: true }));
  const floorPropMeshes = floorP.map(b => mkMesh(b, propMat, { cast: false, receive: true, cull: true }));
  const lightMeshes = lightB.map(b => mkMesh(b, glowMat, { cast: false, receive: false, cull: true }));
  const roofMesh = mkMesh(roofB, propExtMat, { cast: false, receive: true, cull: true });
  const extPropMesh = mkMesh(extP, propExtMat, { cast: false, receive: true, cull: true });
  const facadeGlassMesh = mkMesh(facadeGlassB, facadeGlassMat, { cast: false, receive: false, cull: true });
  const skylightMesh = mkMesh(skylightB, skylightMat, { cast: false, receive: false, cull: true });
  const storeMeshes = storeB.map((e, i) => {
    const m = new THREE.Mesh(e.batch.build(), propMat);
    m.castShadow = false; m.receiveShadow = true; m.frustumCulled = true;
    s.add(m);
    return { mesh: m, floor: e.floor, store: e.store };
  });
  const signMeshes = signB.map(b => { if (!b.pos.length) return null; const m = mkMesh(b, signMat, { cast: false, receive: false, cull: false }); m.renderOrder = 3; return m; });
  const extSignMesh = extSignB.pos.length ? mkMesh(extSignB, signMat, { cast: false, receive: false, cull: false }) : null;
  const floorTileMeshes = floorTileB.map(b => mkMesh(b, floorTileMat, { cast: false, receive: true, cull: true }));
  const ceilMeshes = ceilB.map(b => mkMesh(b, ceilPanelMat, { cast: false, receive: true, cull: true }));
  const guideMeshes = guideB.map(b => b.pos.length ? mkMesh(b, guideMat, { cast: false, receive: false, cull: true }) : null);

  // 影を落とすのは外壁・屋上だけ（内部のスラブ・家具は影パスに載せない＝軽い）
  c.mall = {
    M, bldg, stores,
    pools: { tile: tilePools, glass: glassPools },
    groups: {
      shellMesh, innerMesh, floorStructMeshes, floorPropMeshes, lightMeshes, roofMesh, storeMeshes, signMeshes, extSignMesh,
      floorTileMeshes, ceilMeshes, guideMeshes,
      tilePools, glassPools,
    },
    vis: { floors: [true, true, true], roof: true, lastCam: null, checks: 0 },
    counts: { tiles: c.tiles.length },
  };
  // flush 用に追加プールを City に登録
  c._extraPools = [...tilePools, ...glassPools];
  // ---- ナビゲーション（全階・屋上・屋外） ----
  buildMallNav(c);
  // ---- 破片・エスクード・ライト位置 ----
  c._initDebris();
  c._initEscudoPool();
  for (let f = 0; f < 3; f++) {
    c.lightSpots.push({ x: 0, y: f * 4 + 3.0, z: 8, b: bldg, f }, { x: 0, y: f * 4 + 3.0, z: -8, b: bldg, f },
      { x: 14, y: f * 4 + 3.0, z: 0, b: bldg, f }, { x: -14, y: f * 4 + 3.0, z: 0, b: bldg, f },
      { x: 28, y: f * 4 + 3.0, z: 12, b: bldg, f }, { x: -28, y: f * 4 + 3.0, z: -12, b: bldg, f },
      { x: 28, y: f * 4 + 3.0, z: -12, b: bldg, f }, { x: -28, y: f * 4 + 3.0, z: 12, b: bldg, f });
  }
  c.lightSpots.push({ x: 0, y: 13.2, z: 0, b: bldg, f: 3 });
  // 看板のテクスチャは City の dispose で破棄されるようマテリアルに紐づく
  c.mallSignMat = signMat;
  c.flush();
  // 最初のカリング（メニュー画面のカメラ位置に合わせる）
  updateMallCull(c, new THREE.Vector3(-60, 45, -60));
}

// ============================================================
// ナビゲーション（ノード生成・自動リンク）
// ============================================================
export function buildMallNav(c) {
  const M = MALL, bldg = c.mallBuilding;
  const R = 0.42;
  const freeAt = (x, y, z) => {
    let hit = false;
    c._query(x - R, z - R, x + R, z + R, (col) => {
      if (!col.active || col.kind === 'bound') return;
      if (col.maxY <= y + 0.5 || col.minY >= y + 1.78) return;
      if (x + R > col.minX && x - R < col.maxX && z + R > col.minZ && z - R < col.maxZ) hit = true;
    });
    if (hit) return false;
    const g = c.groundHeight(x, z, R * 0.6, y + 0.45);
    return Math.abs(g - y) < 0.1;
  };
  const nodes = [];
  const addNode = (x, y, z, kind, b) => c._node(x, y, z, kind, b);

  // --- 通路の線（各階）---
  const linePts = [];
  const pushLine = (f, kind, pts) => { const y = f * 4; for (const [x, z] of pts) { if (freeAt(x, y, z)) linePts.push([x, y, z, kind, bldg]); } };
  for (let f = 0; f < 3; f++) {
    const xs = []; for (let k = 0; k < 11; k++) xs.push(+(-17.2 + k * 3.44).toFixed(2));
    const zs = []; for (let k = 0; k < 9; k++) zs.push(+(-14.2 + k * 3.55).toFixed(2));
    // 北・南バンド（z=±8.2 は吹き抜け側／±13.8 は店舗側）
    for (const z of [8.3, 13.7]) pushLine(f, 'center', xs.map(x => [x, z]));
    for (const z of [-8.3, -13.7]) pushLine(f, 'center', xs.map(x => [x, z]));
    // 東・西バンド（x=±11.2 は吹き抜け側／±14.6 は階段より外の側）
    for (const x of [11.4, 14.4]) pushLine(f, 'center', zs.map(z => [x, z]));
    for (const x of [-11.4, -14.4]) pushLine(f, 'center', zs.map(z => [x, z]));
    for (const p of linePts) if (!nodes.includes(p)) nodes.push(p); linePts.length = 0;
  }
  // 吹き抜けに面した2F/3Fの監視ポイント（狙撃手の高所・スポーン候補）※通路ノードと重複しない位置だけ
  {
    const have = new Set(nodes.map(p => (p._pre || p).slice(0, 3).map(v => (+v).toFixed(2)).join('_')));
    const tryWin = (x, y, z) => {
      const xx = +x.toFixed(2), zz = +z.toFixed(2);
      const k2 = [xx.toFixed(2), y.toFixed(2), zz.toFixed(2)].join('_');
      if (have.has(k2)) return;
      if (freeAt(xx, y, zz)) { nodes.push({ _pre: [xx, y, zz, 'window', bldg] }); have.add(k2); }
    };
    for (const f of [1, 2]) {
      for (let x = -15.5; x <= 15.5; x += 5.2) for (const z of [8.3, -8.3]) tryWin(x, f * 4, z);
      for (let z = -12.5; z <= 12.5; z += 5.0) for (const x of [11.4, -11.4]) tryWin(x, f * 4, z);
    }
  }
  // 吹き抜け1F（中心ホール）
  for (let x = -9; x <= 9; x += 3.0) for (let z = -6; z <= 6; z += 3.0) {
    const xx = +(x + 0.0).toFixed(2), zz = +(z + 0.0).toFixed(2);
    if (freeAt(xx, 0, zz)) nodes.push({ _pre: [xx, 0, zz, 'center', bldg] });
  }
  // 入口ホール（1F）：内側の通路
  {
    for (let z = 16.4; z <= 24.0; z += 2.5) for (const x of [-1.8, 0, 1.8]) { if (freeAt(x, 0, +z.toFixed(2))) nodes.push({ _pre: [x, 0, +z.toFixed(2), 'center', bldg] }); }
    for (let z = -24.0; z <= -16.4; z += 2.5) for (const x of [-1.8, 0, 1.8]) { if (freeAt(x, 0, +z.toFixed(2))) nodes.push({ _pre: [x, 0, +z.toFixed(2), 'center', bldg] }); }
    for (let x = 19.4; x <= 38.4; x += 2.5) for (const z of [-1.8, 0, 1.8]) { if (freeAt(+x.toFixed(2), 0, z)) nodes.push({ _pre: [+x.toFixed(2), 0, z, 'center', bldg] }); }
    for (let x = -38.4; x <= -19.4; x += 2.5) for (const z of [-1.8, 0, 1.8]) { if (freeAt(+x.toFixed(2), 0, z)) nodes.push({ _pre: [+x.toFixed(2), 0, z, 'center', bldg] }); }
    //  Entrance のしきい（内側= bldg / 外側= null）
    nodes.push({ _pre: [0, 0, 23.9, 'mallEntry', bldg] }); nodes.push({ _pre: [0, 0, 26.3, 'street', null] });
    nodes.push({ _pre: [0, 0, -23.9, 'mallEntry', bldg] }); nodes.push({ _pre: [0, 0, -26.3, 'street', null] });
    nodes.push({ _pre: [38.7, 0, 0, 'mallEntry', bldg] }); nodes.push({ _pre: [41.3, 0, 0, 'street', null] });
    nodes.push({ _pre: [-38.7, 0, 0, 'mallEntry', bldg] }); nodes.push({ _pre: [-41.3, 0, 0, 'street', null] });
  }
  // 店の中（3m格子）
  for (let f = 0; f < 3; f++) {
    for (const st of c.mallStores[f]) {
      const x0 = st.x0 + 1.1, x1 = st.x1 - 1.1, z0 = st.z0 + 1.1, z1 = st.z1 - 1.1;
      const nx = Math.max(2, Math.floor((x1 - x0) / 3.0) + 1), nz = Math.max(2, Math.floor((z1 - z0) / 3.0) + 1);
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const x = +(x0 + (x1 - x0) * (nx === 1 ? 0.5 : i / (nx - 1))).toFixed(2);
        const z = +(z0 + (z1 - z0) * (nz === 1 ? 0.5 : j / (nz - 1))).toFixed(2);
        if (freeAt(x, f * 4, z)) nodes.push({ _pre: [x, f * 4, z, 'store', bldg] });
      }
    }
  }
  // 屋上（4m格子＋縁は roofEdge）
  {
    const y = 12;
    for (let x = -37; x <= 37; x += 4.1) for (let z = -22; z <= 22; z += 4.0) {
      const xx = +x.toFixed(2), zz = +z.toFixed(2);
      if (!freeAt(xx, y, zz)) continue;
      const edge = Math.abs(xx) > 35.5 || Math.abs(zz) > 21.2;
      nodes.push({ _pre: [xx, y, zz, edge ? 'roofEdge' : 'roof', bldg] });
    }
    // 屋上階段の上がり口
    for (const [x, z] of [[-6.6, -11.3], [6.6, -11.3]]) if (freeAt(x, y, z)) nodes.push({ _pre: [x, y, z, 'roof', bldg] });
  }
  // 屋外（4.5m格子）＋歩道の線
  {
    const blocked = (x, z) => {
      if (Math.abs(x) < 41.3 && Math.abs(z) < 26.3) return true;
      return !freeAt(x, 0, z);
    };
    for (let x = -66; x <= 66; x += 4.5) for (let z = -66; z <= 66; z += 4.5) {
      const xx = +x.toFixed(2), zz = +z.toFixed(2);
      if (blocked(xx, zz)) continue;
      nodes.push({ _pre: [xx, 0, zz, 'street', null] });
    }
    // モール周りの歩道
    for (let x = -42; x <= 42; x += 5.25) for (const z of [27.6, -27.6]) { if (!blocked(x, z)) nodes.push({ _pre: [+x.toFixed(2), 0, z, 'street', null] }); }
    for (let z = -25.2; z <= 25.2; z += 5.04) for (const x of [42.6, -42.6]) { if (!blocked(x, z)) nodes.push({ _pre: [x, 0, +z.toFixed(2), 'street', null] }); }
  }

  // _pre を実ノード化（重複位置を除く）
  const seen = new Map();
  const key = (x, y, z) => `${Math.round(x * 3)}_${Math.round(y * 3)}_${Math.round(z * 3)}`;
  const all = [];
  for (const p of nodes) {
    let [x, y, z, kind, b] = p._pre || p;
    const k = key(x, y, z);
    if (seen.has(k)) { continue; }
    const n = addNode(x, y, z, kind, b); seen.set(k, n); all.push(n);
  }

  // --- 階段・エスカレーターの鎖（明示リンク） ---
  const chain = (pts, b) => {
    let prev = null;
    for (const [x, y, z] of pts) {
      const n = addNode(x, y, z, 'stair', b); all.push(n);
      if (prev) c._link(prev, n);
      prev = n;
    }
  };
  // 階段（16段・蹴上0.25・踏面0.5）。ステップiの中心と上面高さで中間ノードを作る
  const stairChain = (axis, fixed, aStart, dir, y0) => {
    const at = (a) => (axis === 'z' ? [fixed, a] : [a, fixed]);
    const pts = [];
    // 下の踊り場（下端から dir と逆に 0.9m）
    { const a = aStart - dir * 0.9; const [x, z] = at(a); pts.push([x, y0, z]); }
    for (const i of [3, 7, 11]) {
      const a = aStart + dir * (i + 0.5) * 0.5;
      const [x, z] = at(a); pts.push([x, y0 + (i + 1) * 0.25, z]);
    }
    { const a = aStart + dir * (16 * 0.5 + 0.9); const [x, z] = at(a); pts.push([x, y0 + 4, z]); }
    return pts;
  };
  chain(stairChain('z', -11.6, -11.8, 1, 0), bldg);   // S1 1F→2F 西
  chain(stairChain('z', 11.6, -11.8, 1, 0), bldg);    // S2 1F→2F 東
  chain(stairChain('z', -16.6, 3.7, 1, 4), bldg);     // S3 2F→3F 西
  chain(stairChain('z', 16.6, 3.7, 1, 4), bldg);      // S4 2F→3F 東
  chain(stairChain('x', -11.3, -16.0, 1, 8), bldg);   // R1 3F→屋上 西
  chain(stairChain('x', -11.3, 16.0, -1, 8), bldg);   // R2 3F→屋上 東
  // エスカレーター（20段・蹴上0.2・踏面0.6）
  const escChain = (fixedZ, xStart, dir, y0) => {
    const pts = [];
    pts.push([xStart - dir * 1.0, y0, fixedZ]);
    for (const i of [5, 10, 15]) pts.push([xStart + dir * (i + 0.5) * 0.6, y0 + (i + 1) * 0.2, fixedZ]);
    pts.push([xStart + dir * (20 * 0.6 + 1.0), y0 + 4, fixedZ]);
    return pts;
  };
  chain(escChain(10.7, -6.0, 1, 0), bldg);   // Esc1 1F→2F
  chain(escChain(-10.7, 6.0, -1, 4), bldg);  // Esc2 2F→3F

  // --- 自動リンク：近距離・同じ高さ・間に壁/遮蔽物がない組にリンクを張る ---
  const segClear = (a, b) => {
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len < 0.01) return true;
    const ux = dx / len, uz = dz / len;
    const o = _tmpV, d = _tmpV2;
    for (const hy of [0.58, 1.5]) {
      o.set(a.x, a.y + hy, a.z); d.set(ux, 0, uz);
      const h = c.raycast(o, d, len - 0.12);
      if (h && !h.ground) return false;
    }
    return true;
  };
  const RLINK = 4.75;
  const buckets = new Map();
  const bk = (x, y, z) => `${Math.round(y / 3)}_${Math.floor(x / 5)}_${Math.floor(z / 5)}`;
  for (const n of all) { const k = bk(n.x, n.y, n.z); if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(n); }
  let links = 0;
  for (const a of all) {
    if (a.kind === 'stair') continue;   // 階段の中間ノードは鎖のみ
    const cy = Math.round(a.y / 3), cx = Math.floor(a.x / 5), cz = Math.floor(a.z / 5);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const arr = buckets.get(`${cy}_${cx + dx}_${cz + dz}`);
      if (!arr) continue;
      for (const b of arr) {
        if (b === a || b.kind === 'stair') continue;
        if (Math.abs(b.y - a.y) > 0.55) continue;
        const d = Math.hypot(b.x - a.x, b.z - a.z);
        if (d > RLINK || d < 0.3) continue;
        if (a.links.includes(b)) continue;
        if (a.kind === 'mallEntry' && b.kind !== 'mallEntry' && Math.abs(b.y - a.y) > 0.55) continue;
        if (!segClear(a, b)) continue;
        c._link(a, b); links++;
      }
    }
  }
  // 階段の鎖の端（踊り場）は自動リンク対象外（kind==='stair'）なので、最寄りの同階ノードへ明示リンク
  for (const n of all) {
    if (n.kind !== 'stair') continue;
    // 鎖の端かどうか：上下に dy≈4 の相手がいる鎖の端だけ、床ノードとつなぐ
    const atFloor = Math.abs(n.y / 4 - Math.round(n.y / 4)) < 0.01;
    if (!atFloor) continue;
    let cnt = 0;
    for (const b of all) {
      if (b === n || b.kind === 'stair') continue;
      if (Math.abs(b.y - n.y) > 0.55) continue;
      const d = Math.hypot(b.x - n.x, b.z - n.z);
      if (d > RLINK || d < 0.25) continue;
      if (n.links.includes(b)) continue;
      if (segClear(n, b)) { c._link(n, b); cnt++; if (cnt >= 4) break; }
    }
  }
  // 屋上・屋外など孤立しやすいノードの点検用
  c.mall.nav = { total: all.length, links };
  c.streetNodes = all.filter(n => ['center', 'window', 'store', 'roof', 'roofEdge', 'street'].includes(n.kind));
}

const _tmpV = new THREE.Vector3(), _tmpV2 = new THREE.Vector3();

// ============================================================
// 見えない階・店の描画カリング
// ============================================================
// 1点（カメラ or プレイヤー）から見える階・屋上を返す
function mallCullAt(M, x, y, z) {
  const vis = [false, false, false];
  let roof = false;
  const inside = Math.abs(x) < M.ix && Math.abs(z) < M.iz && y < 12.4 && y > -0.5;
  if (!inside) {
    // 外からは外壁で遮られるため室内は描画しない。屋上は外から見えるので描画する。
    // 入口のすぐ前（高さ4.2m未満）だけ1Fを見せる。入口前はTPSカメラの後退（camDist 3.4m）＋余裕まで広げる
    roof = true;
    const nearN = Math.abs(x) < 6.5 && z > 24 && z < 34.5, nearS = Math.abs(x) < 6.5 && z < -24 && z > -34.5;
    const nearE = Math.abs(z) < 6.5 && x > 39 && x < 49.5, nearW = Math.abs(z) < 6.5 && x < -39 && x > -49.5;
    if (y < 4.2 && (nearN || nearS || nearE || nearW)) vis[0] = true;
    return { vis, roof };
  }
  const f = Math.max(0, Math.min(2, Math.floor((y - 0.6) / 4)));
  // 吹き抜け（x±10,z±7）からの水平距離。廊下の対角（約10.7m）までを「吹き抜け周辺」として扱い、
  // 廊下コーナーで上階がポンと消えないように12mへ広げる
  const ax = M.atrium.x0, ax1 = M.atrium.x1, az = M.atrium.z0, az1 = M.atrium.z1;
  const dx = x < ax ? ax - x : x > ax1 ? x - ax1 : 0;
  const dz = z < az ? az - z : z > az1 ? z - az1 : 0;
  const dAt = Math.hypot(dx, dz);
  if (dAt <= 12.0) vis[0] = vis[1] = vis[2] = true;
  else vis[f] = true;
  // 3Fから屋上階段の開口付近なら屋上の小物も見せる
  if (f === 2 && y > 7.5 && ((Math.abs(x + 12) < 5.5 && Math.abs(z + 11.3) < 4) || (Math.abs(x - 12) < 5.5 && Math.abs(z + 11.3) < 4))) roof = true;
  return { vis, roof };
}

export function updateMallCull(c, cam, focus = null) {
  const mall = c.mall;
  if (!mall || !cam) return;
  const M = mall.M, g = mall.groups, v = mall.vis;
  const a = mallCullAt(M, cam.x, cam.y, cam.z);
  const vis = a.vis;
  let roofVis = a.roof;
  // プレイヤー（focus）位置基準も和集合で含める：カメラが壁際・入口の外へ抜けても、
  // プレイヤーのいる階は消さない（廊下コーナー・入口前での階のポン消え対策）
  if (focus) {
    const p = focus.pos || focus;
    const hs = (focus.human && focus.human.heightScale) || 1;
    const fy = p.y + (focus.pos ? (focus.crouch ? 1.08 : 1.62) * hs : 0);
    const b = mallCullAt(M, p.x, fy, p.z);
    for (let i = 0; i < 3; i++) vis[i] = vis[i] || b.vis[i];
    roofVis = roofVis || b.roof;
  }
  let changed = false;
  for (let f = 0; f < 3; f++) {
    if (vis[f] === v.floors[f]) continue;
    v.floors[f] = vis[f]; changed = true;
    g.floorStructMeshes[f].visible = vis[f];
    g.floorPropMeshes[f].visible = vis[f];
    g.lightMeshes[f].visible = vis[f];
    if (g.signMeshes[f]) g.signMeshes[f].visible = vis[f];
    if (g.floorTileMeshes && g.floorTileMeshes[f]) g.floorTileMeshes[f].visible = vis[f];
    if (g.ceilMeshes && g.ceilMeshes[f]) g.ceilMeshes[f].visible = vis[f];
    if (g.guideMeshes && g.guideMeshes[f]) g.guideMeshes[f].visible = vis[f];
    for (const p of g.tilePools[f].meshes) p.visible = vis[f];
    for (const p of g.glassPools[f].meshes) p.visible = vis[f];
  }
  for (const sm of g.storeMeshes) sm.mesh.visible = vis[sm.floor];
  if (roofVis !== v.roof) { v.roof = roofVis; g.roofMesh.visible = roofVis; }
  if (changed) v.checks++;
}

// ============================================================
// City 側の互換ヘルパー（flush などから呼ぶ）
// ============================================================
export function flushMall(c) {
  if (!c._extraPools) return;
  for (const p of c._extraPools) p.flush();
}
