// ===== 市街地・ビル内部・物理・破壊システム =====
import * as THREE from 'three';
import { setAssetsAnisotropy, loadAllAssets, onAssetsReady, assetsDone, getTexSet, getLeafTex, getLeafClusterTex, getTreeAsset, texPattern } from './assets.js';

export const FLOOR_H = 4;
const WALL_T = 0.3;
const SLAB_T = 0.3;
const STEP_UP = 0.5;
export const WORLD_HALF = 108;
const ROADS = [-100, -60, -20, 20, 60, 100];
const MIDS = [-80, -40, 0, 40, 80];

// 決定的な乱数
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// ---------- 手続きテクスチャ ----------
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function noiseFill(ctx, w, h, base, amp, rnd) {
  const img = ctx.createImageData(w, h); const d = img.data;
  for (let i = 0; i < w * h; i++) {
    const n = (rnd() - 0.5) * amp;
    d[i * 4] = base[0] + n; d[i * 4 + 1] = base[1] + n; d[i * 4 + 2] = base[2] + n; d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

// 粒径の感じられる粗いノイズ（アスファルト・舗装用：2x2単位で塗る）
function grainFill(ctx, w, h, base, amp, rnd, cell = 2) {
  const img = ctx.createImageData(w, h); const d = img.data;
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  const g = new Float32Array(gw * gh);
  for (let i = 0; i < g.length; i++) g[i] = (rnd() - 0.5) * amp;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gi = ((y / cell) | 0) * gw + ((x / cell) | 0);
    const n = g[gi] + (rnd() - 0.5) * amp * 0.45;
    const k = (y * w + x) * 4;
    d[k] = base[0] + n; d[k + 1] = base[1] + n; d[k + 2] = base[2] + n; d[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function drawCracks(ctx, w, h, count, rnd, width = 1.5, color = 'rgba(20,18,16,0.85)') {
  ctx.strokeStyle = color; ctx.lineCap = 'round';
  for (let c = 0; c < count; c++) {
    let x = rnd() * w, y = rnd() * h;
    let ang = rnd() * Math.PI * 2;
    ctx.lineWidth = width * (0.6 + rnd());
    ctx.beginPath(); ctx.moveTo(x, y);
    const segs = 6 + (rnd() * 10 | 0);
    for (let s = 0; s < segs; s++) {
      ang += (rnd() - 0.5) * 1.3;
      x += Math.cos(ang) * (8 + rnd() * 18); y += Math.sin(ang) * (8 + rnd() * 18);
      ctx.lineTo(x, y);
      if (rnd() < 0.2) { // 枝分かれ
        ctx.moveTo(x, y);
        const a2 = ang + (rnd() - 0.5) * 2.5;
        ctx.lineTo(x + Math.cos(a2) * 15, y + Math.sin(a2) * 15); ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }
}

function concreteTextures() {
  const out = [];
  for (let stage = 0; stage < 3; stage++) {
    const rnd = mulberry32(77);
    const c = makeCanvas(256, 512), g = c.getContext('2d');
    grainFill(g, 256, 512, [202, 200, 194], 26, rnd, 2);
    // 打ち放しの風合い（ムラ・汚れ）
    for (let i = 0; i < 26; i++) {
      const x = rnd() * 256, y = rnd() * 512, r = 20 + rnd() * 70;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const dark = rnd() < 0.55;
      gr.addColorStop(0, dark ? 'rgba(105,100,92,0.16)' : 'rgba(235,232,224,0.13)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // 上ほど明るい縦グラデーション（環境遮蔽の表現）
    const vg = g.createLinearGradient(0, 0, 0, 512);
    vg.addColorStop(0, 'rgba(255,255,255,0.10)'); vg.addColorStop(0.55, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(20,18,16,0.18)');
    g.fillStyle = vg; g.fillRect(0, 0, 256, 512);
    // パネル目地・型枠の継ぎ目
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.fillRect(0, 0, 256, 4); g.fillRect(0, 508, 256, 4); g.fillRect(0, 0, 4, 512); g.fillRect(252, 0, 4, 512);
    g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(0, 254, 256, 3);
    g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(4, 4, 248, 2); g.fillRect(4, 4, 2, 504);
    // 雨だれ・水垢
    for (let i = 0; i < 22; i++) {
      const x = rnd() * 256; const grd = g.createLinearGradient(0, 0, 0, 512);
      grd.addColorStop(0, 'rgba(58,54,48,0.22)'); grd.addColorStop(0.7, 'rgba(58,54,48,0.06)'); grd.addColorStop(1, 'rgba(58,54,48,0)');
      g.fillStyle = grd; g.fillRect(x, 0, 1 + rnd() * 5, 180 + rnd() * 330);
    }
    // ボルト穴（型枠タイコンの跡）
    g.fillStyle = 'rgba(40,40,40,0.55)';
    [[40, 40], [216, 40], [40, 470], [216, 470], [128, 40], [128, 470]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fill(); });
    if (stage >= 1) drawCracks(g, 256, 512, 8, mulberry32(5), 1.6);
    if (stage >= 2) {
      drawCracks(g, 256, 512, 24, mulberry32(9), 2.4, 'rgba(10,8,6,0.9)');
      // 欠け（鉄筋露出）
      for (let i = 0; i < 9; i++) {
        const r2 = mulberry32(100 + i);
        g.fillStyle = 'rgba(70,64,58,0.92)';
        g.beginPath(); const cx = r2() * 256, cy = r2() * 512;
        for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28, rr = 8 + r2() * 18; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
        g.fill();
        g.fillStyle = 'rgba(130,76,42,0.75)'; g.fillRect(cx - 1.5, cy - 14, 3, 28); // 鉄筋
      }
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    out.push(t);
  }
  return out;
}

// オフィスビルのカーテンウォール（フラットな灰寄りのガラス＋細いアルミ枠）
function officeTextures() {
  const out = [];
  for (let stage = 0; stage < 3; stage++) {
    const rnd = mulberry32(310 + stage * 7);
    const c = makeCanvas(256, 256), g = c.getContext('2d');
    // 枠（細いアルミフレーム）
    g.fillStyle = '#8d949b'; g.fillRect(0, 0, 256, 256);
    // 2×2のガラスパネル：平らなガラス。膨らんだ凹凸や強い映り込みの楔形は描かない
    for (let py = 0; py < 2; py++) for (let px = 0; px < 2; px++) {
      const x0 = px * 128 + 4, y0 = py * 128 + 5, w = 120, h = 118;
      const tone = 0.95 + rnd() * 0.10;
      const gr = g.createLinearGradient(0, y0, 0, y0 + h);
      gr.addColorStop(0, `rgb(${212 * tone | 0},${208 * tone | 0},${200 * tone | 0})`);
      gr.addColorStop(0.5, `rgb(${172 * tone | 0},${170 * tone | 0},${166 * tone | 0})`);
      gr.addColorStop(1, `rgb(${142 * tone | 0},${141 * tone | 0},${140 * tone | 0})`);
      g.fillStyle = gr; g.fillRect(x0, y0, w, h);
      // 空の映り込みはごく淡い斜めの帯を1本だけ
      g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip();
      g.fillStyle = 'rgba(235,236,234,0.10)';
      g.beginPath(); g.moveTo(x0 + 8, y0); g.lineTo(x0 + 40, y0); g.lineTo(x0 + 2, y0 + h); g.lineTo(x0 - 30, y0 + h); g.fill();
      // 室内のブラインド（弱め）
      if (rnd() < 0.32) {
        g.fillStyle = 'rgba(225,230,236,0.09)';
        const bh = 12 + rnd() * 30; g.fillRect(x0, y0, w, bh);
        g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1;
        for (let ly = y0 + 3; ly < y0 + bh; ly += 4) { g.beginPath(); g.moveTo(x0, ly); g.lineTo(x0 + w, ly); g.stroke(); }
      }
      // 下枠の影（細く）
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x0, y0 + h - 2, w, 2);
      // 破損段階（ひび・穴）は従来どおり
      if (stage >= 1 && rnd() < 0.7) {
        g.strokeStyle = 'rgba(235,240,244,0.7)'; g.lineWidth = 1.1;
        const cx = x0 + 20 + rnd() * 74, cy = y0 + 20 + rnd() * 74;
        for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + rnd() * 0.3; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * (16 + rnd() * 44), cy + Math.sin(a) * (16 + rnd() * 44)); g.stroke(); }
      }
      if (stage >= 2 && rnd() < 0.7) {
        g.fillStyle = 'rgba(40,46,52,0.85)';
        g.beginPath(); const cx = x0 + 30 + rnd() * 54, cy = y0 + 30 + rnd() * 54; g.moveTo(cx, cy);
        for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283; const rr = 14 + rnd() * 28; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
        g.fill();
      }
      g.restore();
    }
    // 細い中桟（縦横）と外枠のハイライト
    g.strokeStyle = 'rgba(178,186,194,0.85)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 256); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke();
    g.strokeStyle = 'rgba(220,226,232,0.35)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(126, 0); g.lineTo(126, 256); g.moveTo(0, 126); g.lineTo(256, 126); g.stroke();
    g.strokeStyle = 'rgba(176,183,190,0.9)'; g.lineWidth = 5;
    g.strokeRect(2.5, 2.5, 251, 251);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    // 粗さ(G)・金属度(B)マップ：ガラス面はなめらかなガラス（強すぎない金属度）、フレームは粗い
    const rc = makeCanvas(256, 256), gr = rc.getContext('2d');
    gr.fillStyle = 'rgb(0,170,64)'; gr.fillRect(0, 0, 256, 256);
    const rr = mulberry32(900 + stage);
    for (let py = 0; py < 2; py++) for (let px = 0; px < 2; px++) {
      const x0 = px * 128 + 4, y0 = py * 128 + 5, w = 120, h = 118;
      const rg = gr.createLinearGradient(x0, y0, x0 + w * 0.6, y0 + h);
      rg.addColorStop(0, 'rgb(0,112,8)'); rg.addColorStop(0.6, 'rgb(0,116,8)'); rg.addColorStop(1, 'rgb(0,124,6)');
      gr.fillStyle = rg; gr.fillRect(x0, y0, w, h);
      for (let i = 0; i < 2; i++) { gr.fillStyle = `rgba(0,${66 + rr() * 30 | 0},136,0.20)`; gr.fillRect(x0 + rr() * w, y0, 2 + rr() * 4, h); }
    }
    const rm = new THREE.CanvasTexture(rc); rm.colorSpace = THREE.NoColorSpace; rm.anisotropy = 4;
    // 夜に灯る窓（エミッシブ）マップ：一部の窓だけ暖色で光る
    const ec = makeCanvas(256, 256), eg = ec.getContext('2d');
    eg.fillStyle = '#000000'; eg.fillRect(0, 0, 256, 256);
    const ernd = mulberry32(700 + stage * 13);
    for (let py = 0; py < 6; py++) for (let px = 0; px < 6; px++) {
      const x0 = px * 42 + 7, y0 = py * 42 + 7, w = 28, h = 30;
      if (ernd() < 0.14) {
        const warm = ernd() < 0.82;
        const cc = warm ? `rgba(${205 + ernd() * 36 | 0},${150 + ernd() * 30 | 0},${84 + ernd() * 36 | 0},` : `rgba(${140 + ernd() * 30 | 0},${172 + ernd() * 20 | 0},${205 + ernd() * 26 | 0},`;
        const a = 0.4 + ernd() * 0.4;
        eg.fillStyle = cc + a + ')'; eg.fillRect(x0, y0, w, h);
        if (ernd() < 0.55) { eg.fillStyle = 'rgba(0,0,0,0.35)'; for (let ly = y0 + 4; ly < y0 + h * 0.5; ly += 4) eg.fillRect(x0, ly, w, 1.6); }
      }
    }
    const em = new THREE.CanvasTexture(ec); em.colorSpace = THREE.SRGBColorSpace; em.anisotropy = 4;
    out.push({ map: t, rm, em });
  }
  return out;
}

// タイル・レンガ系の店舗ファサード
function brickTextures() {
  const out = [];
  for (let stage = 0; stage < 3; stage++) {
    const rnd = mulberry32(520 + stage * 3);
    const c = makeCanvas(256, 256), g = c.getContext('2d');
    g.fillStyle = '#3c3631'; g.fillRect(0, 0, 256, 256);
    const rows = 8, cols = 4;
    for (let ry = 0; ry < rows; ry++) for (let cx = 0; cx < cols; cx++) {
      const x = cx * 64 + 2, y = ry * 32 + 2, w = 60, h = 28;
      const v = 0.82 + rnd() * 0.32;
      const warm = rnd();
      g.fillStyle = warm < 0.5 ? `rgb(${168 * v | 0},${150 * v | 0},${126 * v | 0})` : `rgb(${150 * v | 0},${118 * v | 0},${94 * v | 0})`;
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x, y, w, 2);
      g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(x, y + h - 2, w, 2);
    }
    // 雨だれ・汚れ
    for (let i = 0; i < 12; i++) {
      const x = rnd() * 256; const grd = g.createLinearGradient(0, 0, 0, 256);
      grd.addColorStop(0, 'rgba(40,32,26,0.22)'); grd.addColorStop(1, 'rgba(40,32,26,0)');
      g.fillStyle = grd; g.fillRect(x, 0, 2 + rnd() * 5, 100 + rnd() * 150);
    }
    const vg = g.createLinearGradient(0, 0, 0, 256);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(15,10,8,0.22)'); g.fillStyle = vg; g.fillRect(0, 0, 256, 256);
    if (stage >= 1) drawCracks(g, 256, 256, 5, mulberry32(11), 1.5);
    if (stage >= 2) { drawCracks(g, 256, 256, 14, mulberry32(13), 2.2, 'rgba(8,6,4,0.9)'); g.fillStyle = 'rgba(55,48,42,0.85)'; for (let i = 0; i < 5; i++) g.fillRect(rnd() * 220, rnd() * 220, 16 + rnd() * 22, 10 + rnd() * 14); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    out.push(t);
  }
  return out;
}

// 屋上の防水シート（継ぎ目・排水・汚れ）
function roofTexture() {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  const rnd = mulberry32(63);
  grainFill(g, 256, 256, [128, 130, 130], 18, rnd, 2);
  for (let i = 0; i < 18; i++) {
    const x = rnd() * 256, y = rnd() * 256, r = 12 + rnd() * 46;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, rnd() < 0.6 ? 'rgba(70,72,72,0.18)' : 'rgba(190,192,190,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // シートの継ぎ目
  g.strokeStyle = 'rgba(40,42,44,0.35)'; g.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
  g.strokeStyle = 'rgba(210,212,210,0.18)'; g.lineWidth = 1;
  for (let i = 1; i <= 256; i += 64) { g.beginPath(); g.moveTo(i + 2, 0); g.lineTo(i + 2, 256); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function glassTextures() {
  const out = [];
  for (let stage = 0; stage < 2; stage++) {
    const c = makeCanvas(128, 256), g = c.getContext('2d');
    // ガラス（空の映り込み＋室内の気配）
    const grd = g.createLinearGradient(0, 0, 128, 256);
    grd.addColorStop(0, '#9fc2e0'); grd.addColorStop(0.35, '#5d7c98'); grd.addColorStop(0.72, '#3a556e'); grd.addColorStop(1, '#6b8aa4');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 256);
    // 室内のブラインド・天井灯
    g.fillStyle = 'rgba(235,240,245,0.16)'; g.fillRect(8, 60, 112, 28);
    g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 1; for (let y = 63; y < 88; y += 4) { g.beginPath(); g.moveTo(8, y); g.lineTo(120, y); g.stroke(); }
    g.fillStyle = 'rgba(255,236,190,0.30)'; g.fillRect(24, 12, 34, 3); g.fillRect(74, 12, 30, 3);
    g.fillStyle = 'rgba(20,26,34,0.25)'; g.fillRect(8, 180, 112, 68);
    // 空の映り込みの斜めハイライト
    g.fillStyle = 'rgba(235,245,255,0.30)';
    g.beginPath(); g.moveTo(16, 0); g.lineTo(58, 0); g.lineTo(0, 118); g.lineTo(0, 56); g.fill();
    g.fillStyle = 'rgba(235,245,255,0.14)';
    g.beginPath(); g.moveTo(92, 0); g.lineTo(106, 0); g.lineTo(30, 256); g.lineTo(16, 256); g.fill();
    // アルミサッシ枠（影とハイライト付き）
    g.fillStyle = '#262b31'; g.fillRect(0, 0, 128, 8); g.fillRect(0, 248, 128, 8); g.fillRect(0, 0, 8, 256); g.fillRect(120, 0, 8, 256);
    g.fillRect(60, 0, 8, 256);
    g.fillStyle = 'rgba(190,205,220,0.55)'; g.fillRect(2, 2, 124, 2); g.fillRect(2, 2, 2, 252); g.fillRect(62, 0, 2, 256);
    if (stage >= 1) {
      const rnd = mulberry32(31);
      g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 1.4;
      for (let k = 0; k < 3; k++) {
        const cx = 20 + rnd() * 90, cy = 40 + rnd() * 180;
        for (let i = 0; i < 12; i++) {
          const a = i / 12 * 6.28 + rnd() * 0.3; g.beginPath(); g.moveTo(cx, cy);
          g.lineTo(cx + Math.cos(a) * (30 + rnd() * 70), cy + Math.sin(a) * (30 + rnd() * 70)); g.stroke();
        }
        for (let r = 10; r < 60; r += 14) { g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke(); }
      }
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    out.push(t);
  }
  return out;
}

function floorTexture() {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  grainFill(g, 256, 256, [170, 168, 162], 14, mulberry32(3), 2);
  // カーペットタイルの市松模様
  for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
    if ((tx + ty) % 2 === 0) { g.fillStyle = 'rgba(40,44,52,0.10)'; g.fillRect(tx * 64, ty * 64, 64, 64); }
    if ((tx * 7 + ty * 13) % 5 === 0) { g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(tx * 64, ty * 64, 64, 64); }
  }
  g.strokeStyle = 'rgba(50,52,56,0.30)'; g.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// 遠景ビル用：空を映すガラス窓の外壁マップ＋夜に光る窓のエミッシブマップ（512px）
function skylineTextures() {
  const S = 512;
  const c = makeCanvas(S, S), g = c.getContext('2d');
  const e = makeCanvas(S, S), ge = e.getContext('2d');
  const rnd = mulberry32(11);
  const grad = g.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0, '#9aa4ae'); grad.addColorStop(1, '#78828d');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  ge.fillStyle = '#000000'; ge.fillRect(0, 0, S, S);
  const cols = 8, rows = 8, cw = S / cols, rh = S / rows;
  for (let ry = 0; ry < rows; ry++) {
    g.fillStyle = 'rgba(48,56,66,0.42)'; g.fillRect(0, ry * rh, S, 4);
    g.fillStyle = 'rgba(225,232,240,0.25)'; g.fillRect(0, ry * rh + 4, S, 2);
    for (let cx = 0; cx < cols; cx++) {
      const x = cx * cw + 5, y = ry * rh + 10, w = cw - 10, h = rh - 18;
      const v = 0.85 + rnd() * 0.32;
      const gl = g.createLinearGradient(0, y, 0, y + h);
      gl.addColorStop(0, `rgb(${120 * v | 0},${132 * v | 0},${146 * v | 0})`);
      gl.addColorStop(0.55, `rgb(${86 * v | 0},${98 * v | 0},${112 * v | 0})`);
      gl.addColorStop(1, `rgb(${62 * v | 0},${72 * v | 0},${84 * v | 0})`);
      g.fillStyle = gl; g.fillRect(x, y, w, h);
      // 空の映り込み（斜めのハイライト）
      g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
      g.fillStyle = 'rgba(214,228,244,0.14)';
      g.beginPath(); g.moveTo(x + w * 0.12, y); g.lineTo(x + w * 0.44, y); g.lineTo(x + w * 0.06, y + h); g.lineTo(x - w * 0.26, y + h); g.fill();
      g.restore();
      g.fillStyle = 'rgba(54,62,72,0.55)'; g.fillRect(cx * cw, ry * rh, 3.5, rh);
      // 夜の明かり（一部の窓だけ灯る）：書き込むのはエミッシブマップだけ。昼の map には焼き込まない
      if (rnd() < 0.24) {
        const warm = rnd() < 0.72; const k = 0.55 + rnd() * 0.45;
        const col = warm ? `rgb(${255 * k | 0},${212 * k | 0},${140 * k | 0})` : `rgb(${200 * k | 0},${230 * k | 0},${255 * k | 0})`;
        ge.fillStyle = col; ge.fillRect(x + 3, y + 3, w - 6, h - 6);
      }
    }
  }
  const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const emissive = new THREE.CanvasTexture(e); emissive.wrapS = emissive.wrapT = THREE.RepeatWrapping; emissive.colorSpace = THREE.SRGBColorSpace;
  return { map, emissive };
}

// 店舗看板・シャッターのアトラス（256×1024：上8段が看板、下2段がシャッター）
function shopAtlasTexture() {
  const W = 256, H = 1024;
  const c = makeCanvas(W, H), g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  const signs = [
    { bg: '#1f8a5a', fg: '#ffffff', border: '#0d4a2e', text: '三門マート' },
    { bg: '#33241a', fg: '#ffe9c4', border: '#a8763e', text: '喫茶 ルミエール' },
    { bg: '#b3261e', fg: '#fff6e0', border: '#60100c', text: 'ラーメン 玄' },
    { bg: '#1d4f8f', fg: '#ffffff', border: '#0e2748', text: '三門書店' },
    { bg: '#f2c230', fg: '#1c1c1c', border: '#8a6a10', text: 'ドラッグ三門' },
    { bg: '#2a1a1a', fg: '#ff6a4a', border: '#ff9a6a', text: '焼肉 東雲' },
    { bg: '#e8a04a', fg: '#3a2410', border: '#8a5a20', text: 'パン工房 こむぎ' },
    { bg: '#f2f5f7', fg: '#1b7a4a', border: '#1b7a4a', text: '三門クリニック' },
  ];
  signs.forEach((s, i) => {
    const y = i * 64;
    g.fillStyle = s.bg; g.fillRect(0, y, W, 64);
    g.strokeStyle = s.border; g.lineWidth = 5; g.strokeRect(3, y + 3, W - 6, 58);
    const gr = g.createLinearGradient(0, y, 0, y + 64);
    gr.addColorStop(0, 'rgba(255,255,255,0.24)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.03)'); gr.addColorStop(1, 'rgba(0,0,0,0.2)');
    g.fillStyle = gr; g.fillRect(4, y + 4, W - 8, 56);
    g.fillStyle = s.fg; g.font = 'bold 32px "Hiragino Sans", "Yu Gothic", "Noto Sans JP", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(s.text, W / 2, y + 34, W - 26);
  });
  // シャッター（cell8: 明るめ / cell9: 古びた汚れ）
  const slat = (y0, age) => {
    const rnd = mulberry32(age ? 71 : 41);
    g.fillStyle = age ? '#6f747b' : '#a2a9b1'; g.fillRect(0, y0, W, 256);
    for (let y = 0; y < 256; y += 12) {
      g.fillStyle = age ? '#878d95' : '#b9c0c8'; g.fillRect(0, y0 + y, W, 7);
      g.fillStyle = age ? '#4d5259' : '#6b727a'; g.fillRect(0, y0 + y + 7, W, 4);
      g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, y0 + y + 1, W, 1);
    }
    g.fillStyle = '#2c3036'; g.fillRect(W / 2 - 16, y0 + 234, 32, 10);
    if (age) {
      for (let i = 0; i < 24; i++) {
        const x = rnd() * W, h = 30 + rnd() * 130;
        const gr2 = g.createLinearGradient(0, y0, 0, y0 + 256);
        gr2.addColorStop(0, 'rgba(80,48,28,0.4)'); gr2.addColorStop(1, 'rgba(80,48,28,0)');
        g.fillStyle = gr2; g.fillRect(x, y0, 3 + rnd() * 6, h);
      }
    }
  };
  slat(512, 0); slat(768, 1);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function shutterTexture() {
  const c = makeCanvas(64, 128), g = c.getContext('2d');
  for (let y = 0; y < 128; y += 8) { g.fillStyle = '#8d939a'; g.fillRect(0, y, 64, 6); g.fillStyle = '#5b6066'; g.fillRect(0, y + 6, 64, 2); }
  g.fillStyle = 'rgba(200,60,40,0.7)'; g.font = 'bold 14px sans-serif'; g.fillText('営業中', 8, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// 路面の重ね描き（歩道・白線・横断歩道・側溝・点字ブロック・広場・汚れ）。
// 透明背景のオーバーレイとして描き、アスファルト本体は PBR テクスチャ（assets/tex/asphalt_*）に重ねる。
// 素材が読めないときは、この上に手続き生成のアスファルトを敷いた1枚絵をフォールバックとして使う。
function drawGroundOverlay(g, S, withPaving) {
  const scale = S / 260; // 260m を S px
  const P = (v) => (v + 130) * scale;
  const rnd = mulberry32(42);
  const pat = withPaving ? texPattern(g, 'paving', (3.2 * scale) / 1024) : null;
  // 道路の汚れ・タイヤ跡（半透明でアスファルトに重ねる）
  for (const r of ROADS) {
    for (const horiz of [true, false]) {
      for (let k = 0; k < 22; k++) {
        const along = -110 + k * 10 + rnd() * 4;
        const off = (rnd() - 0.5) * 7;
        const x = horiz ? along : r + off, z = horiz ? r + off : along;
        const gr = g.createRadialGradient(P(x), P(z), 0, P(x), P(z), (2 + rnd() * 4) * scale);
        gr.addColorStop(0, rnd() < 0.5 ? 'rgba(20,21,24,0.16)' : 'rgba(120,124,130,0.08)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(P(x - 6), P(z - 6), 12 * scale, 12 * scale);
      }
    }
  }
  // 歩道（舗装＋縁石）
  for (const cx of MIDS) for (const cz of MIDS) {
    const bx = P(cx - 15), bz = P(cz - 15), bw = 30 * scale;
    if (pat) {
      g.save(); g.beginPath(); g.rect(bx, bz, bw, bw); g.clip();
      g.fillStyle = '#95938c'; g.fillRect(bx, bz, bw, bw);
      g.fillStyle = pat; g.fillRect(bx, bz, bw, bw);
      g.restore();
    } else {
      g.fillStyle = '#8b8984'; g.fillRect(bx, bz, bw, bw);
      // ブロックの目地（互い違い）
      g.strokeStyle = 'rgba(40,38,36,0.34)'; g.lineWidth = 1;
      for (let row = 0; row <= 20; row++) {
        const z = cz - 15 + row * 1.5;
        g.beginPath(); g.moveTo(P(cx - 15), P(z)); g.lineTo(P(cx + 15), P(z)); g.stroke();
        const off = (row % 2) * 0.75;
        for (let k = 0; k <= 20; k++) {
          const x = cx - 15 + k * 1.5 + off;
          if (x > cx + 15) continue;
          g.beginPath(); g.moveTo(P(x), P(z)); g.lineTo(P(x), P(z + 1.5)); g.stroke();
        }
      }
    }
    // 舗装の色ムラ
    for (let k = 0; k < 26; k++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,250,0.05)' : 'rgba(30,28,25,0.07)';
      g.fillRect(P(cx - 15 + rnd() * 28), P(cz - 15 + rnd() * 28), (1 + rnd() * 2) * scale, (1 + rnd() * 2) * scale);
    }
    // 縁石（明るい石＋影）
    g.fillStyle = '#b9b6ae';
    g.fillRect(P(cx - 15), P(cz - 15), 30 * scale, 0.3 * scale); g.fillRect(P(cx - 15), P(cz + 14.7), 30 * scale, 0.3 * scale);
    g.fillRect(P(cx - 15), P(cz - 15), 0.3 * scale, 30 * scale); g.fillRect(P(cx + 14.7), P(cz - 15), 0.3 * scale, 30 * scale);
    g.fillStyle = 'rgba(15,15,15,0.5)';
    g.fillRect(P(cx - 15), P(cz - 15) + 0.3 * scale, 30 * scale, 0.18 * scale);
    g.fillRect(P(cx - 15) + 0.3 * scale, P(cz - 15), 0.18 * scale, 30 * scale);
  }
  // 車線・横断歩道・停止線・側溝・グレーチング・マンホールは drawGroundOverlay から外し、
  // 路面のすぐ上に置く結合メッシュ（roadMarkingsGeometry：1ドローコール）で描く（_buildRoadMarkings）。
  // 点字ブロック（歩道の縁に黄色い誘導帯）
  for (const r of ROADS) {
    for (const sgn of [-1, 1]) {
      const off = r + sgn * 5.42;
      for (let a = -106; a < 106; a += 0.9) {
        if (ROADS.some(rr => Math.abs(a + 0.3 - rr) < 8.5)) continue;
        g.fillStyle = 'rgba(232,188,52,0.92)';
        g.fillRect(P(a), P(off) - 0.14 * scale, 0.6 * scale, 0.28 * scale);
        g.fillRect(P(off) - 0.14 * scale, P(a), 0.28 * scale, 0.6 * scale);
      }
    }
  }
  // 車道上のマンホールは結合メッシュ側（_buildRoadMarkings）で高解像度に描く
  // 広場（石編み＋噴水の同心円）
  g.fillStyle = '#918b80'; g.beginPath(); g.arc(P(0), P(0), 11 * scale, 0, 7); g.fill();
  g.strokeStyle = 'rgba(55,48,40,0.5)'; g.lineWidth = 3;
  for (let r = 3; r < 11; r += 2) { g.beginPath(); g.arc(P(0), P(0), r * scale, 0, 7); g.stroke(); }
  for (let r = 0; r < 18; r++) { const a = r / 18 * 6.283; g.beginPath(); g.moveTo(P(Math.cos(a) * 1.5), P(Math.sin(a) * 1.5)); g.lineTo(P(Math.cos(a) * 11), P(Math.sin(a) * 11)); g.stroke(); }
  // 汚れ・オイル染み・湿った跡
  for (let i = 0; i < 420; i++) {
    const x = rnd() * S, y = rnd() * S, r = rnd() * 26;
    g.fillStyle = rnd() < 0.75 ? `rgba(18,18,20,${rnd() * 0.14})` : `rgba(140,145,150,${rnd() * 0.08})`;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
}

// 手続き生成のアスファルト（フォールバック用の1枚絵：従来の見た目）
function groundFallbackCanvas(overlayCanvas, S) {
  const c = makeCanvas(S, S), g = c.getContext('2d');
  const rnd = mulberry32(43);
  grainFill(g, S, S, [74, 76, 82], 20, rnd, 2);
  g.save();
  g.strokeStyle = 'rgba(16,16,18,0.4)'; g.lineWidth = 1;
  for (let i = 0; i < 90; i++) {
    let x = rnd() * S, y = rnd() * S, a = rnd() * 6.28;
    g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 6; s++) { a += (rnd() - 0.5) * 1.1; x += Math.cos(a) * (6 + rnd() * 14); y += Math.sin(a) * (6 + rnd() * 14); g.lineTo(x, y); }
    g.stroke();
  }
  g.restore();
  g.drawImage(overlayCanvas, 0, 0);
  return c;
}

// ===== 路面標示の結合メッシュ（車線・外側線・横断歩道・停止線・側溝・グレーチング・マンホール） =====
// 2048pxの1枚絵ではぼやけていた白線類を、路面すぐ上のジオメトリ（1ドローコール）で描く。
// アトラス1枚（白塗料・コンクリート・グレーチング・高解像度マンホール）を UV で使い分ける。
const ROAD_MARK_HALF = 108;
function roadMarkingAtlas() {
  const S = 1024, c = makeCanvas(S, S), g = c.getContext('2d');
  const rnd = mulberry32(77);
  g.clearRect(0, 0, S, S);   // 未使用領域は透明（alphaTest で描かない）
  // 白塗料（0..512, 0..512）：わずかな摩耗ムラ
  g.fillStyle = '#f4f4ef'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(120,120,115,0.10)' : 'rgba(255,255,255,0.12)';
    g.fillRect(rnd() * 512, rnd() * 512, 2 + rnd() * 10, 2 + rnd() * 6);
  }
  // コンクリート（520..760, 8..248）
  g.fillStyle = '#cfcbc0'; g.fillRect(520, 8, 240, 240);
  for (let i = 0; i < 500; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(90,88,80,0.10)' : 'rgba(255,255,250,0.14)';
    g.fillRect(520 + rnd() * 240, 8 + rnd() * 240, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  g.fillStyle = 'rgba(70,68,62,0.30)';
  for (let y = 8; y < 248; y += 48) g.fillRect(520, y, 240, 2);
  // グレーチング（776..1016, 8..248）
  g.fillStyle = '#3a3d42'; g.fillRect(776, 8, 240, 240);
  g.fillStyle = '#8c9199';
  for (let x = 776 + 14; x < 1016; x += 26) g.fillRect(x, 8, 10, 240);
  g.fillRect(776, 8, 240, 14); g.fillRect(776, 234, 240, 14);
  g.fillRect(776, 8, 10, 240); g.fillRect(1006, 8, 10, 240);
  // マンホール（520..1016, 264..760）512px：鋳鉄の縁・格子模様
  {
    g.fillStyle = '#3c3f44'; g.fillRect(520, 264, 496, 496);
    const cx = 768, cy = 512, r = 248;
    g.save();
    g.beginPath(); g.arc(cx, cy, r, 0, 7); g.clip();
    g.fillStyle = '#565a60'; g.fillRect(520, 264, 496, 496);
    g.strokeStyle = '#2e3136'; g.lineWidth = 26; g.beginPath(); g.arc(cx, cy, r - 16, 0, 7); g.stroke();
    g.strokeStyle = '#7b8088'; g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, r - 38, 0, 7); g.stroke();
    g.strokeStyle = 'rgba(32,35,40,0.85)'; g.lineWidth = 9;
    for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283; g.beginPath(); g.moveTo(cx + Math.cos(a) * 70, cy + Math.sin(a) * 70); g.lineTo(cx + Math.cos(a) * (r - 44), cy + Math.sin(a) * (r - 44)); g.stroke(); }
    for (const rr of [70, 120, 170, 205]) {
      g.strokeStyle = 'rgba(36,39,44,0.9)'; g.lineWidth = 8; g.beginPath(); g.arc(cx, cy, rr, 0, 7); g.stroke();
      g.strokeStyle = 'rgba(120,126,134,0.5)'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, rr + 7, 0, 7); g.stroke();
    }
    g.fillStyle = '#6e737b'; g.beginPath(); g.arc(cx, cy, 52, 0, 7); g.fill();
    g.strokeStyle = '#292c31'; g.lineWidth = 8; g.beginPath(); g.arc(cx, cy, 52, 0, 7); g.stroke();
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 48, cy + Math.sin(a) * 48); g.stroke(); }
    g.restore();
    g.strokeStyle = '#3c3f44'; g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, r - 2, 0, 7); g.stroke();
  }
  // 横断歩道の縞（0..512, 520..648）：8.5m 幅に 0.5m 縞×9本。縞の間は透明（1枚の四角形で描く）
  g.fillStyle = '#f2f2ec';
  for (let k = 0; k < 9; k++) {
    const x0 = Math.round((k + 0.0) / 9 * 512) + 2, x1 = Math.round((k + 0.5) / 9 * 512) - 2;
    g.fillRect(x0, 520, x1 - x0, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  return t;
}

function roadMarkingsGeometry() {
  const pos = [], nor = [], uvs = [], col = [], idx = [];
  const manholes = [];   // マンホール中心の一覧（重なり距離の計測用）
  // アトラスの UV 領域（u0, v0, u1, v1）。v0 が下（キャンバスの下側）
  const V = (px, py) => [px / 1024, 1 - py / 1024];
  const R = {
    paint: [8 / 1024, 1 - 504 / 1024, 504 / 1024, 1 - 8 / 1024],
    concrete: [520 / 1024, 1 - 248 / 1024, 760 / 1024, 1 - 8 / 1024],
    grate: [776 / 1024, 1 - 248 / 1024, 1016 / 1024, 1 - 8 / 1024],
    manhole: [520 / 1024, 1 - 760 / 1024, 1016 / 1024, 1 - 264 / 1024],
    xwalk: [V(4, 520)[0], 1 - 648 / 1024, V(508, 520)[0], 1 - 520 / 1024],     // 縞の並びが u 方向、縞の長さが v 方向
  };
  const Y = 0.022;
  const rnd = mulberry32(4242);
  // swap=false: パターンの u は x 方向・v は z 方向。swap=true: u は z 方向・v は x 方向
  const addQuad = (x0, z0, x1, z1, reg, c = 1, swap = false) => {
    if (x1 < x0) { const t = x0; x0 = x1; x1 = t; }
    if (z1 < z0) { const t = z0; z0 = z1; z1 = t; }
    const b = pos.length / 3;
    pos.push(x0, Y, z1, x1, Y, z1, x1, Y, z0, x0, Y, z0);
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    if (!swap) uvs.push(reg[0], reg[1], reg[2], reg[1], reg[2], reg[3], reg[0], reg[3]);
    else uvs.push(reg[0], reg[1], reg[0], reg[3], reg[2], reg[3], reg[2], reg[1]);
    col.push(c, c, c, c, c, c, c, c, c, c, c, c);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  const addDisc = (cx, cz, r, reg, seg = 10, c = 1, kind = 'marking') => {
    if (reg === R.manhole) manholes.push({ x: +cx.toFixed(3), z: +cz.toFixed(3), r, kind });
    const b = pos.length / 3;
    const cu = (reg[0] + reg[2]) / 2, cv = (reg[1] + reg[3]) / 2, ru = (reg[2] - reg[0]) / 2, rv = (reg[3] - reg[1]) / 2;
    pos.push(cx, Y, cz); nor.push(0, 1, 0); uvs.push(cu, cv); col.push(c, c, c);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, dx = Math.cos(a), dz = -Math.sin(a);
      pos.push(cx + dx * r, Y, cz + dz * r); nor.push(0, 1, 0);
      uvs.push(cu + dx * ru, cv + dz * rv); col.push(c, c, c);
    }
    for (let i = 0; i < seg; i++) idx.push(b, b + 1 + i, b + 2 + i);
  };
  // 交差点（ROADS の交差部）を中心に半径 m を空けた区間
  const spans = (m) => {
    const out = []; let prev = -ROAD_MARK_HALF;
    for (const rr of ROADS) {
      if (rr - m > prev + 0.4) out.push([prev, rr - m]);
      prev = Math.max(prev, rr + m);
    }
    if (ROAD_MARK_HALF > prev + 0.4) out.push([prev, ROAD_MARK_HALF]);
    return out;
  };
  const lineSpans = spans(8.5), gutterSpans = spans(7.9);
  const RH = 4.35;      // 外側線の中心
  const GW = 0.13;      // 側溝の半幅（細い明るいコンクリート）
  const GH = 4.75;      // 側溝の中心
  for (const r of ROADS) {
    // ===== 横の道（z = r） =====
    for (const [a, b] of lineSpans) {
      // 中央の破線（3m塗り・3m空き）
      for (let s = a + 0.6; s + 3 <= b - 0.2; s += 6) addQuad(s, r - 0.08, s + 3, r + 0.08, R.paint, 0.86 + rnd() * 0.08);
      // 外側線（車道の両端）
      addQuad(a, r - RH - 0.075, b, r - RH + 0.075, R.paint, 0.9);
      addQuad(a, r + RH - 0.075, b, r + RH + 0.075, R.paint, 0.9);
    }
    for (const [a, b] of gutterSpans) {
      for (const sgn of [-1, 1]) {
        const zc = r + sgn * GH;
        addQuad(a, zc - GW, b, zc + GW, R.concrete, 1);
        // 排水桝のグレーチング（区間ごとに1つ）
        const gm = (a + b) / 2;
        addQuad(gm - 0.45, zc - 0.11, gm + 0.45, zc + 0.11, R.grate, 1);
      }
    }
    // ===== 縦の道（x = r） =====
    for (const [a, b] of lineSpans) {
      for (let s = a + 0.6; s + 3 <= b - 0.2; s += 6) addQuad(r - 0.08, s, r + 0.08, s + 3, R.paint, 0.86 + rnd() * 0.08);
      addQuad(r - RH - 0.075, a, r - RH + 0.075, b, R.paint, 0.9);
      addQuad(r + RH - 0.075, a, r + RH + 0.075, b, R.paint, 0.9);
    }
    for (const [a, b] of gutterSpans) {
      for (const sgn of [-1, 1]) {
        const xc = r + sgn * GH;
        addQuad(xc - GW, a, xc + GW, b, R.concrete, 1);
        const gm = (a + b) / 2;
        addQuad(xc - 0.11, gm - 0.45, xc + 0.11, gm + 0.45, R.grate, 1);
      }
    }
  }
  // ===== 交差点ごと：横断歩道・停止線（左側通行の進行方向車線側のみ）・マンホール =====
  for (const rx of ROADS) for (const rz of ROADS) {
    // 横断歩道：1枚の縞テクスチャを貼った四角形（北・南は縞が x 方向に並ぶ／西・東は z 方向に並ぶ）
    addQuad(rx - 4.25, rz - 7.5, rx + 4.25, rz - 5.5, R.xwalk, 0.96, false);   // 北側（縦の道を横断）
    addQuad(rx - 4.25, rz + 5.5, rx + 4.25, rz + 7.5, R.xwalk, 0.96, false);   // 南側
    addQuad(rx - 7.5, rz - 4.25, rx - 5.5, rz + 4.25, R.xwalk, 0.96, true);    // 西側（横の道を横断）
    addQuad(rx + 5.5, rz - 4.25, rx + 7.5, rz + 4.25, R.xwalk, 0.96, true);    // 東側
    // 縦の道 x=rx：北向き（-z）は西側車線 x<rx、南から進入
    addQuad(rx - 4.3, rz + 7.9, rx - 0.25, rz + 8.3, R.paint, 0.92);
    // 縦の道：南向き（+z）は東側車線 x>rx、北から進入
    addQuad(rx + 0.25, rz - 8.3, rx + 4.3, rz - 7.9, R.paint, 0.92);
    // 横の道 z=rz：東向き（+x）は北側車線 z<rz、西から進入
    addQuad(rx - 8.3, rz - 4.3, rx - 7.9, rz - 0.25, R.paint, 0.92);
    // 横の道：西向き（-x）は南側車線 z>rz、東から進入
    addQuad(rx + 7.9, rz + 0.25, rx + 8.3, rz + 4.3, R.paint, 0.92);
    // マンホール（交差点内）：2個の中心間距離が1.8m以上になるよう配置する（重ならないように）
    {
      const m1x = rx + (rnd() - 0.5) * 5, m1z = rz + (rnd() - 0.5) * 5;
      let m2x = rx + (rnd() - 0.5) * 5, m2z = rz + (rnd() - 0.5) * 5;
      if (Math.hypot(m2x - m1x, m2z - m1z) < 1.8) {
        const ax = m1x - rx, az = m1z - rz, al = Math.hypot(ax, az);
        if (al < 0.2) { m2x = rx + 2.0; m2z = rz; }        // 1個目がほぼ中心：2個目を軸上へ
        else { const k = Math.max(1, 1.8 / al - 1); m2x = rx - ax * k; m2z = rz - az * k; }   // 中心の反対側へ写して距離1.8m以上を保証
      }
      addDisc(m1x, m1z, 0.40, R.manhole, 10, 1, 'intersection');
      addDisc(m2x, m2z, 0.40, R.manhole, 10, 1, 'intersection');
    }
  }
  // 車道上のマンホール（区間ごと）
  for (const r of ROADS) {
    for (let a = -92; a <= 92; a += 23) {
      if (ROADS.some(rr => Math.abs(a - rr) < 10)) continue;
      for (const horiz of [true, false]) {
        if (rnd() < 0.35) continue;
        const mx = horiz ? a + (rnd() - 0.5) * 4 : r + (rnd() < 0.5 ? -2.3 : 2.3);
        const mz = horiz ? r + (rnd() < 0.5 ? -2.3 : 2.3) : a + (rnd() - 0.5) * 4;
        addDisc(mx, mz, 0.38, R.manhole, 8, 1, 'section');
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.userData.manholes = manholes;
  return g;
}

// 河川敷の草地（土と芝のまだら）
function grassTexture() {
  const S = 1024, c = makeCanvas(S, S), g = c.getContext('2d');
  const rnd = mulberry32(91);
  noiseFill(g, S, S, [86, 96, 62], 26, rnd);
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * S, y = rnd() * S, r = 6 + rnd() * 34;
    const t = rnd();
    g.fillStyle = t < 0.45 ? `rgba(112,124,72,${0.15 + rnd() * 0.3})` : t < 0.75 ? `rgba(64,74,48,${0.15 + rnd() * 0.3})` : `rgba(132,120,88,${0.1 + rnd() * 0.25})`;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  // 土の小径
  g.strokeStyle = 'rgba(150,132,98,0.5)'; g.lineWidth = 26; g.lineCap = 'round';
  g.beginPath(); g.moveTo(0, S * 0.5); g.bezierCurveTo(S * 0.3, S * 0.42, S * 0.7, S * 0.6, S, S * 0.5); g.stroke();
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function waterTexture() {
  const S = 512, c = makeCanvas(S, S), g = c.getContext('2d');
  const rnd = mulberry32(17);
  noiseFill(g, S, S, [36, 86, 118], 14, rnd);
  for (let i = 0; i < 420; i++) {
    const y = rnd() * S, x = rnd() * S, w = 20 + rnd() * 90;
    g.strokeStyle = `rgba(170,220,240,${0.05 + rnd() * 0.10})`; g.lineWidth = 1 + rnd() * 2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y + (rnd() - 0.5) * 4); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 2);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function signTexture(text, color, vertical) {
  const w = vertical ? 64 : 256, h = vertical ? 256 : 64;
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = 'rgba(10,10,20,0.85)'; g.fillRect(0, 0, w, h);
  g.strokeStyle = color; g.lineWidth = 4; g.strokeRect(4, 4, w - 8, h - 8);
  g.fillStyle = color; g.shadowColor = color; g.shadowBlur = 12;
  g.font = 'bold 40px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (vertical) { [...text].forEach((ch, i, arr) => g.fillText(ch, w / 2, h / 2 + (i - (arr.length - 1) / 2) * 46)); }
  else g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}


// ---------- 段階3: 車・信号・ガードレール・街灯のジオメトリ ----------
function mergeGeos(parts) {   // parts: [{ geo, color|null }]
  const pos = [], nor = [], uv = [], col = [], idx = [];
  let hasCol = parts.some(p => p.color);
  for (const { geo, color } of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    const base = pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      if (u) uv.push(u.getX(i), u.getY(i));
      if (hasCol) { const c = color || [1, 1, 1]; col.push(c[0], c[1], c[2]); }
    }
    for (let i = 0; i < p.count; i++) idx.push(base + i);
    if (g !== geo) g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (uv.length) out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (hasCol) out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setIndex(idx); out.computeBoundingSphere();
  return out;
}

// 車体：側面シルエットを押し出した丸みのあるボディ（長さ4.3m・幅1.78m・高さ1.5m）
function makeCarBodyGeo() {
  const pts = [
    [-2.15, 0.30], [-2.17, 0.56], [-2.12, 0.86], [-1.98, 0.98], [-1.18, 1.04],
    [-0.98, 1.44], [0.12, 1.52], [0.62, 1.46], [1.22, 1.02], [1.74, 0.96], [2.10, 0.86], [2.16, 0.58], [2.14, 0.32],
  ];
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const bevel = 0.06, depth = 1.78 - bevel * 2;
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, steps: 1 });
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  return geo;
}

// 車の窓（フロントガラス・リアガラス・サイドガラス）
function makeCarGlassGeo() {
  const quad = (a, b, c, d, n) => ({ a, b, c, d, n });
  const quads = [
    // フロントガラス（ルーフ前 → カウル）※車体の外側に少し浮かせて重なりを防止
    quad([0.70, 1.482, -0.72], [0.70, 1.482, 0.72], [1.235, 1.085, 0.68], [1.235, 1.085, -0.68], [0.45, 0.85, 0]),
    // リアガラス
    quad([-0.955, 1.472, 0.69], [-0.955, 1.472, -0.69], [-1.175, 1.095, -0.64], [-1.175, 1.095, 0.64], [-0.5, 0.8, 0]),
    // サイドガラス（左右）
    quad([-1.00, 1.085, 0.902], [-0.9, 1.40, 0.898], [0.46, 1.445, 0.898], [0.97, 1.075, 0.902], [0, 0, 1]),
    quad([-1.00, 1.085, -0.902], [0.97, 1.075, -0.902], [0.46, 1.445, -0.898], [-0.9, 1.40, -0.898], [0, 0, -1]),
  ];
  const pos = [], nor = [], idx = [];
  for (const q of quads) {
    const base = pos.length / 3;
    const nn = new THREE.Vector3(q.n[0], q.n[1], q.n[2]).normalize();
    for (const p of [q.a, q.b, q.c, q.d]) { pos.push(p[0], p[1], p[2]); nor.push(nn.x, nn.y, nn.z); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx); g.computeBoundingSphere();
  return g;
}

// 車輪：タイヤ＋ホイール（頂点カラー）
function makeWheelGeo() {
  const tire = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12, 1).rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(0.19, 0.19, 0.25, 8, 1).rotateZ(Math.PI / 2);
  const g = mergeGeos([{ geo: tire, color: [0.06, 0.06, 0.07] }, { geo: hub, color: [0.62, 0.64, 0.67] }]);
  tire.dispose(); hub.dispose();
  return g;
}

// 街灯のアーチ状の腕＋LED灯体（ローカル +X へ伸びる、支柱てっぺんが原点）
function makeLampArmGeo() {
  const R = 0.85;
  const arc = new THREE.TorusGeometry(R, 0.045, 6, 8, Math.PI / 2);
  arc.rotateZ(Math.PI / 2); arc.translate(R, 0, 0);
  const head = new THREE.BoxGeometry(0.62, 0.085, 0.24); head.translate(R + 0.22, R - 0.02, 0);
  const g = mergeGeos([{ geo: arc, color: null }, { geo: head, color: null }]);
  arc.dispose(); head.dispose();
  return g;
}

// ガードレールの波板ビーム（X方向に長さ1の単位で作る）
function makeRailBeamGeo() {
  const front = [[0.50, 0.0], [0.56, 0.045], [0.62, 0.015], [0.68, 0.05], [0.74, 0.015], [0.80, 0.045], [0.86, 0.0]];
  const shape = new THREE.Shape();
  shape.moveTo(front[0][1], front[0][0]);
  for (let i = 1; i < front.length; i++) shape.lineTo(front[i][1], front[i][0]);
  for (let i = front.length - 1; i >= 0; i--) shape.lineTo(front[i][1] - 0.025, front[i][0]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, steps: 1 });
  geo.translate(0, 0, -0.5);
  geo.rotateY(Math.PI / 2);     // 押し出し方向を X に、断面の奥行きを -Z へ
  geo.computeVertexNormals();
  return geo;
}

// 水面の法線マップ（タイル可能な有機的なうねり。格子状の波を重ねる方式は使わない）
// 向き・大きさの違う値を周期的バリューノイズのfbmで重ね（領域ワープで流れをばらけさせ）、
// シェーダー側で3層に回転・拡大縮小して重ねることでタイルの繰り返しを目立たなくする。
function waterNormalTexture() {
  const S = 256;
  const hash2 = (ix, iy, seed) => {
    let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  // 周期 n のバリューノイズ（格子座標を n で折り返すのでタイル可能）
  const vn = (x, y, n, seed) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const wrap = (a, m) => ((a % m) + m) % m;
    const x0 = wrap(xi, n), x1 = wrap(xi + 1, n), y0 = wrap(yi, n), y1 = wrap(yi + 1, n);
    const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed), c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  };
  const fbm = (u, v, n, oct, seed) => {
    let s = 0, amp = 0.5, tot = 0, f = 1;
    for (let o = 0; o < oct; o++) { s += vn(u * n * f, v * n * f, n * f, seed + o * 17) * amp; tot += amp; f *= 2; amp *= 0.55; }
    return s / tot;
  };
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    // 領域ワープで波の向き・間隔をばらけさせる
    const wx = u + (fbm(u, v, 3, 2, 11) - 0.5) * 0.22;
    const wy = v + (fbm(u, v, 3, 2, 29) - 0.5) * 0.22;
    const big = fbm(wx, wy, 3, 4, 3);
    const mid = fbm(wx + 0.37, wy + 0.61, 7, 3, 47);
    const fine = fbm(wx + 0.13, wy + 0.29, 17, 2, 83);
    h[y * S + x] = big * 0.56 + mid * 0.30 + fine * 0.14;
  }
  // 勾配（中心差分）。傾きのRMSが目標値になるようスケールを決める
  const grad = new Float32Array(S * S * 2);
  let sq = 0;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const hl = h[y * S + ((x - 1 + S) % S)], hr = h[y * S + ((x + 1) % S)];
    const hu = h[((y - 1 + S) % S) * S + x], hd = h[((y + 1) % S) * S + x];
    const gx = (hl - hr), gy = (hu - hd);
    grad[(y * S + x) * 2] = gx; grad[(y * S + x) * 2 + 1] = gy;
    sq += gx * gx + gy * gy;
  }
  const rms = Math.sqrt(sq / (S * S)) || 1e-6;
  const sc = 0.16 / rms;
  const c = makeCanvas(S, S), g = c.getContext('2d');
  const img = g.createImageData(S, S); const d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const gx = grad[(y * S + x) * 2] * sc, gy = grad[(y * S + x) * 2 + 1] * sc;
    const nx = gx, ny = gy, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    const k = (y * S + x) * 4;
    d[k] = (nx / l * 0.5 + 0.5) * 255; d[k + 1] = (ny / l * 0.5 + 0.5) * 255; d[k + 2] = (nz / l * 0.5 + 0.5) * 255; d[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
  return t;
}

// コンテナの波板鋼板テクスチャ（縦のコルゲート＋雨だれ。色はインスタンスカラーで乗算）
function cargoTexture() {
  const W = 256, H = 256, c = makeCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#d6d9db'; g.fillRect(0, 0, W, H);
  const ribs = 14, rw = W / ribs;
  for (let i = 0; i < ribs; i++) {
    const x = i * rw;
    const gr = g.createLinearGradient(x, 0, x + rw, 0);
    gr.addColorStop(0, '#9a9d9f'); gr.addColorStop(0.25, '#f4f6f7'); gr.addColorStop(0.55, '#dde0e1'); gr.addColorStop(0.8, '#8c8f92'); gr.addColorStop(1, '#a7abad');
    g.fillStyle = gr; g.fillRect(x, 0, rw, H);
  }
  g.fillStyle = '#7b7f82'; g.fillRect(0, 0, W, 9); g.fillRect(0, H - 9, W, 9);
  const rnd = mulberry32(88);
  for (let i = 0; i < 26; i++) { const x = rnd() * W, w = 2 + rnd() * 8, y0 = rnd() * H * 0.5; g.fillStyle = `rgba(70,48,32,${0.06 + rnd() * 0.12})`; g.fillRect(x, y0, w, H - y0); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ---------- インスタンスプール（段階テクスチャ切替用） ----------
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0).setPosition(0, -999, 0);
class InstPool {
  constructor(scene, geo, mats, caps, { cast = true, receive = true } = {}) {
    this.caps = caps;
    this.meshes = mats.map((m, i) => {
      const im = new THREE.InstancedMesh(geo, m, caps[i]);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let k = 0; k < caps[i]; k++) im.setMatrixAt(k, ZERO_M);
      im.setColorAt(0, new THREE.Color(1, 1, 1));
      for (let k = 1; k < caps[i]; k++) im.setColorAt(k, new THREE.Color(1, 1, 1));
      im.frustumCulled = false; im.castShadow = cast; im.receiveShadow = receive;
      im.count = 0;   // 使った分だけ描画する（三角形の無駄を省く）
      scene.add(im); return im;
    });
    this.free = caps.map(c => { const a = []; for (let k = c - 1; k >= 0; k--) a.push(k); return a; });
    this.used = caps.map(() => new Set());   // 使用中のインスタンス番号
    this.slotH = caps.map(c => new Array(c).fill(null));   // 番号→ハンドル（削除時に末尾を詰めて更新する）
    this.dirty = new Set();
  }
  add(m, color, stage = 0) {
    let s = Math.min(stage, this.meshes.length - 1);
    while (s >= 0 && !this.free[s].length) s--;
    if (s < 0) return null;
    const idx = this.free[s].pop();
    const mesh = this.meshes[s];
    mesh.setMatrixAt(idx, m); if (color) mesh.setColorAt(idx, color);
    const h = { s, idx, m, c: color };
    this.slotH[s][idx] = h; this.used[s].add(idx);
    this.dirty.add(s);
    return h;
  }
  remove(h) {
    if (!h || h.idx < 0) return;
    const s = h.s, mesh = this.meshes[s];
    // 末尾の使用番号を空き番号へ詰める（使用番号が常に 0..count-1 に並ぶので、count で切っても漏れず、無駄なゼロ行列も増えない）
    let last = -1;
    for (const i of this.used[s]) if (i > last) last = i;
    if (last !== h.idx && last >= 0) {
      const mh = this.slotH[s][last];
      mesh.setMatrixAt(h.idx, mh.m);
      if (mh.c) mesh.setColorAt(h.idx, mh.c);
      this.slotH[s][h.idx] = mh; mh.idx = h.idx;
      mesh.setMatrixAt(last, ZERO_M); this.slotH[s][last] = null;
      this.used[s].delete(last);
    } else {
      this.slotH[s][last] = null;
      this.used[s].delete(last);
    }
    this.free[s].push(last); this.dirty.add(s); h.idx = -1;
  }
  setStage(h, s) {
    if (!h || h.idx < 0) return;
    s = Math.min(s, this.meshes.length - 1);
    if (h.s === s || !this.free[s].length) return;
    // 詰め直しで h の番号は変わるので、新しいハンドルを返す
    const m = h.m, c = h.c;
    this.remove(h);
    const nh = this.add(m, c, s);
    if (nh) { h.s = nh.s; h.idx = nh.idx; this.slotH[nh.s][nh.idx] = h; }
  }
  setColor(h, c) {
    if (!h || h.idx < 0) return; h.c = c; this.meshes[h.s].setColorAt(h.idx, c); this.dirty.add(h.s);
  }
  flush() {
    for (const s of this.dirty) {
      this.meshes[s].instanceMatrix.needsUpdate = true;
      if (this.meshes[s].instanceColor) this.meshes[s].instanceColor.needsUpdate = true;
    }
    this.dirty.clear();
    for (let i = 0; i < this.meshes.length; i++) {
      const c = this.used[i].size;
      if (this.meshes[i].count !== c) this.meshes[i].count = c;
    }
  }
}

// ---------- 静的ジオメトリ（ワールドUVの箱を結合） ----------
class BoxBatch {
  constructor(useColor = false) { this.pos = []; this.nor = []; this.uv = []; this.col = useColor ? [] : null; this.idx = []; }
  quad(a, b, c, d, n, uvs, color = null) {
    const i0 = this.pos.length / 3;
    for (const p of [a, b, c, d]) this.pos.push(p[0], p[1], p[2]);
    for (let k = 0; k < 4; k++) this.nor.push(n[0], n[1], n[2]);
    for (const u of uvs) this.uv.push(u[0], u[1]);
    if (this.col) for (let k = 0; k < 4; k++) this.col.push(color ? color[0] : 1, color ? color[1] : 1, color ? color[2] : 1);
    this.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  }
  box(x0, y0, z0, x1, y1, z1, s = 0.5) {
    // +Y
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [[x0 * s, z1 * s], [x1 * s, z1 * s], [x1 * s, z0 * s], [x0 * s, z0 * s]]);
    // -Y
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [[x0 * s, z0 * s], [x1 * s, z0 * s], [x1 * s, z1 * s], [x0 * s, z1 * s]]);
    // +Z
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [[x0 * s, y0 * s], [x1 * s, y0 * s], [x1 * s, y1 * s], [x0 * s, y1 * s]]);
    // -Z
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [[x1 * s, y0 * s], [x0 * s, y0 * s], [x0 * s, y1 * s], [x1 * s, y1 * s]]);
    // +X
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [[z1 * s, y0 * s], [z0 * s, y0 * s], [z0 * s, y1 * s], [z1 * s, y1 * s]]);
    // -X
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [[z0 * s, y0 * s], [z1 * s, y0 * s], [z1 * s, y1 * s], [z0 * s, y1 * s]]);
  }
  // 頂点カラー付きの箱（プロップ用）
  boxC(x0, y0, z0, x1, y1, z1, color, s = 0.5) {
    if (x0 > x1) [x0, x1] = [x1, x0]; if (y0 > y1) [y0, y1] = [y1, y0]; if (z0 > z1) [z0, z1] = [z1, z0];
    const c = color ? [color.r, color.g, color.b] : null;
    for (const fn of [this._qYp, this._qYn, this._qZp, this._qZn, this._qXp, this._qXn]) fn.call(this, x0, y0, z0, x1, y1, z1, s, c);
  }
  _qYp(x0, y0, z0, x1, y1, z1, s, c) { this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [[x0 * s, z1 * s], [x1 * s, z1 * s], [x1 * s, z0 * s], [x0 * s, z0 * s]], c); }
  _qYn(x0, y0, z0, x1, y1, z1, s, c) { this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [[x0 * s, z0 * s], [x1 * s, z0 * s], [x1 * s, z1 * s], [x0 * s, z1 * s]], c); }
  _qZp(x0, y0, z0, x1, y1, z1, s, c) { this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [[x0 * s, y0 * s], [x1 * s, y0 * s], [x1 * s, y1 * s], [x0 * s, y1 * s]], c); }
  _qZn(x0, y0, z0, x1, y1, z1, s, c) { this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [[x1 * s, y0 * s], [x0 * s, y0 * s], [x0 * s, y1 * s], [x1 * s, y1 * s]], c); }
  _qXp(x0, y0, z0, x1, y1, z1, s, c) { this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [[z1 * s, y0 * s], [z0 * s, y0 * s], [z0 * s, y1 * s], [z1 * s, y1 * s]], c); }
  _qXn(x0, y0, z0, x1, y1, z1, s, c) { this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [[z0 * s, y0 * s], [z1 * s, y0 * s], [z1 * s, y1 * s], [z0 * s, y1 * s]], c); }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx); g.computeBoundingSphere();
    return g;
  }
}

// テクスチャ付き看板・シャッター用の結合クアッド（1ドローコール）
class QuadBatch {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.idx = []; }
  quad(a, b, c, d, n, uvs) {
    const i0 = this.pos.length / 3;
    for (const p of [a, b, c, d]) this.pos.push(p[0], p[1], p[2]);
    for (let k = 0; k < 4; k++) this.nor.push(n[0], n[1], n[2]);
    for (const u of uvs) this.uv.push(u[0], u[1]);
    this.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx); g.computeBoundingSphere();
    return g;
  }
}

const TILE_DEF = {
  wall: { hp: 170, debris: 'concrete' },
  frame: { hp: 170, debris: 'concrete' },
  pillar: { hp: 420, debris: 'concrete' },
  parapet: { hp: 110, debris: 'concrete' },
  cover: { hp: 140, debris: 'concrete' },
  partition: { hp: 70, debris: 'concrete' },
  ac: { hp: 90, debris: 'metal' },
  glass: { hp: 14, debris: 'glass' },
  door: { hp: 30, debris: 'glass' },
  shutter: { hp: 140, debris: 'metal' },
  car: { hp: 230, debris: 'metal' },
  lamp: { hp: 60, debris: 'metal' },
  escudo: { hp: 260, debris: 'metal' },
};

const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _c = new THREE.Color();

export class City {
  constructor(scene, opts = {}) {
    // 街まるごとを1グループに入れて、ステージ切替時にまとめて破棄できるようにする
    this.parentScene = scene;
    this.root = new THREE.Group();
    this.root.name = 'city-root';
    scene.add(this.root);
    this.scene = this.root;
    this.layout = opts.layout || 'city';
    this.env = opts.env || 'day';
    this.rnd = mulberry32(20240607);
    this.cell = 6; this.gmin = -132; this.gn = 44;
    this.grid = new Array(this.gn * this.gn); for (let i = 0; i < this.grid.length; i++) this.grid[i] = [];
    this.colliders = [];
    this.tiles = [];
    this.buildings = [];
    this.doors = [];
    this.nodes = [];
    this.lightSpots = [];
    this.lamps = [];
    this.extras = [];
    this.treeSpots = [];
    this._stamp = 1;
    this.onTileBreak = null; // (tile, point) => {}
    this.stats = { broken: 0 };
    // 看板・シャッターのアトラスUV（cell 0-7: 看板、8-9: シャッター）
    this._uv = [];
    for (let i = 0; i < 8; i++) this._uv.push({ u0: 0, u1: 1, v0: 1 - (i + 1) * 64 / 1024, v1: 1 - i * 64 / 1024 });
    this._uv.push({ u0: 0, u1: 1, v0: 1 - 768 / 1024, v1: 1 - 512 / 1024 });
    this._uv.push({ u0: 0, u1: 1, v0: 0, v1: 1 - 768 / 1024 });
  }

  // ステージ切替用：この街が作ったオブジェクトをすべて片付ける
  dispose() {
    this._disposed = true;
    this.treeItems = null; this.treePools = null; this.treeFarPool = null; this.treeFarMat = null; this.treeLeafMat = null;
    this.skylineMat = null; this.skylineEmiMap = null;
    if (this.root.parent) this.root.parent.remove(this.root);
    const seen = new Set();
    this.root.traverse((o) => {
      if (o.isInstancedMesh && o.dispose) o.dispose();
      if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose && o.geometry.dispose(); }
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of mats) {
        if (!m || seen.has(m)) continue;
        seen.add(m);
        for (const k in m) { const v = m[k]; if (v && v.isTexture && !seen.has(v)) { seen.add(v); if (!v.userData || !v.userData.shared) v.dispose(); } }
        m.dispose && m.dispose();
      }
    });
    this.colliders.length = 0; this.tiles.length = 0; this.buildings.length = 0;
    this.doors.length = 0; this.nodes.length = 0; this.lightSpots.length = 0;
    this.lamps.length = 0; this.extras.length = 0; this.debris = [];
    this.debrisMesh = null;
  }

  // ====== 構築 ======
  build() {
    const s = this.scene;
    this.texConcrete = concreteTextures();
    this.texGlass = glassTextures();
    this.texOffice = officeTextures();
    this.texBrick = brickTextures();
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.boxGeo = boxGeo;
    // ファサード別のPBRマテリアル（破損段階0/1/2の3段）
    // 壁面の細かい箱は影を落とさない（建物ごとの影プロキシ _buildShadowProxy に任せる＝シャドウパスの三角形を大幅削減）
    const mkPool = (mats, cap) => { const p = new InstPool(s, boxGeo, mats, cap, { cast: false, receive: true }); p.isFacade = true; return p; };
    this.pConcrete = mkPool(this.texConcrete.map(t => new THREE.MeshStandardMaterial({ map: t, roughness: 0.86, metalness: 0.04, envMapIntensity: 0.55 })), [5800, 1700, 1000]);
    this.pOffice = mkPool(this.texOffice.map(t => new THREE.MeshStandardMaterial({ map: t.map, roughnessMap: t.rm, metalnessMap: t.rm, emissiveMap: t.em, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0, roughness: 1.0, metalness: 1.0, envMapIntensity: 0.28 })), [2400, 650, 450]);
    this.pBrick = mkPool(this.texBrick.map(t => new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, metalness: 0.04, envMapIntensity: 0.5 })), [1400, 420, 300]);
    const gMats = this.texGlass.map(t => new THREE.MeshStandardMaterial({ map: t, roughness: 0.06, metalness: 0.5, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.8 }));
    this.pGlass = new InstPool(s, boxGeo, gMats, [2600, 700], { cast: false, receive: false });
    this.pGlass.isFacade = true;
    this.pGlass.meshes.forEach(m => m.renderOrder = 2);
    // 車：押し出し成形のボディ＋窓ガラス＋タイヤ／ホイール（段階3）
    this.pCar = new InstPool(s, makeCarBodyGeo(), [new THREE.MeshStandardMaterial({ roughness: 0.26, metalness: 0.62, envMapIntensity: 1.4 })], [80]);
    this.pCarGlass = new InstPool(s, makeCarGlassGeo(), [new THREE.MeshStandardMaterial({ color: 0x0b1118, roughness: 0.06, metalness: 0.85, envMapIntensity: 1.6, side: THREE.DoubleSide })], [80], { cast: false, receive: false });
    this.pCarTop = null;
    this.pWheel = new InstPool(s, makeWheelGeo(), [new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.25, envMapIntensity: 0.7 })], [320], { cast: false, receive: true });
    this.pLight = new InstPool(s, boxGeo, [new THREE.MeshBasicMaterial({ color: 0xffffff })], [600], { cast: false, receive: false });
    this.pPole = new InstPool(s, new THREE.CylinderGeometry(0.5, 0.5, 1, 10), [new THREE.MeshStandardMaterial({ color: 0x343940, roughness: 0.5, metalness: 0.6, envMapIntensity: 0.9 })], [440]);
    // 信号機の筐体・背板・灯火ディスク・フード、街灯のアーチ、ガードレール（段階3）
    this.pSignalBody = new InstPool(s, boxGeo, [new THREE.MeshStandardMaterial({ color: 0x1c2024, roughness: 0.45, metalness: 0.55, envMapIntensity: 0.9 })], [90], { cast: false, receive: true });
    this.pSignalPlate = new InstPool(s, boxGeo, [new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.6, metalness: 0.3, envMapIntensity: 0.6 })], [90], { cast: false, receive: true });
    this.pLampDisc = new InstPool(s, new THREE.CircleGeometry(1, 10), [new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })], [470], { cast: false, receive: false });
    this.pVisor = new InstPool(s, new THREE.CylinderGeometry(1, 1, 1, 6, 1, true, 0, Math.PI).rotateX(Math.PI / 2), [new THREE.MeshStandardMaterial({ color: 0x1c2024, roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide })], [470], { cast: false, receive: true });
    this.pLampArm = new InstPool(s, makeLampArmGeo(), [new THREE.MeshStandardMaterial({ color: 0x8d959d, roughness: 0.42, metalness: 0.6, envMapIntensity: 0.9 })], [80], { cast: false, receive: true });
    this.pRailBeam = new InstPool(s, makeRailBeamGeo(), [new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.4, metalness: 0.55, envMapIntensity: 0.9 })], [120], { cast: false, receive: true });
    this.pRailPost = new InstPool(s, new THREE.CylinderGeometry(0.5, 0.5, 1, 6), [new THREE.MeshStandardMaterial({ color: 0xd6dae0, roughness: 0.45, metalness: 0.5, envMapIntensity: 0.8 })], [280], { cast: false, receive: true });
    // 河川敷向け（段階4）：橋の舗装・コンテナの波板・砂袋
    this.deckMat = new THREE.MeshStandardMaterial({ color: 0x4d5055, roughness: 0.86, metalness: 0.03, envMapIntensity: 0.3 });
    this.pDeck = new InstPool(s, boxGeo, [this.deckMat], [48], { cast: false, receive: true });
    this.cargoMat = new THREE.MeshStandardMaterial({ map: cargoTexture(), roughness: 0.52, metalness: 0.45, envMapIntensity: 0.9 });
    this.pCargo = new InstPool(s, boxGeo, [this.cargoMat], [14], { cast: true, receive: true });
    this.pSandbag = new InstPool(s, new THREE.CapsuleGeometry(1, 2, 4, 8).rotateZ(Math.PI / 2), [new THREE.MeshStandardMaterial({ color: 0xb7a67e, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.25 })], [60], { cast: false, receive: true });
    // 植栽の幹・葉、屋上の給水タンク、マンホール等の円柱プロップ
    this.pTrunk = new InstPool(s, new THREE.CylinderGeometry(1, 1.15, 1, 7), [new THREE.MeshStandardMaterial({ color: 0x5b4634, roughness: 0.94 })], [160]);
    this.pLeaf = new InstPool(s, new THREE.IcosahedronGeometry(1, 0), [new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.0, flatShading: true })], [420]);
    this.pTank = new InstPool(s, new THREE.CylinderGeometry(1, 1, 1, 14), [new THREE.MeshStandardMaterial({ color: 0xb8bec6, roughness: 0.4, metalness: 0.62, envMapIntensity: 1.0 })], [80]);
    this.pMetalCyl = new InstPool(s, new THREE.CylinderGeometry(1, 1, 1, 12), [new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.62, envMapIntensity: 0.9 })], [320], { cast: false, receive: true });
    const poolTex = (() => { const c = makeCanvas(64, 64), g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,200,120,0.55)'); gr.addColorStop(1, 'rgba(255,180,100,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
    this.pGlow = new InstPool(s, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), [new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })], [120], { cast: false, receive: false });

    this.batch = new BoxBatch();
    this.roofBatch = new BoxBatch();
    this.propBatch = new BoxBatch(true);     // 頂点カラー付きの街プロップ（1ドローコール）
    this.lightBatch = new BoxBatch();
    this.glowBatch = new BoxBatch(true);     // 信号・自販機等の小さな発光体（頂点カラー）
    this.signBatch = new QuadBatch();        // 店舗看板・シャッター（アトラスで1ドローコール）

    // 地面：アスファルト本体（素材が読めれば PBR テクスチャ）＋白線・歩道などのオーバーレイ。
    // 素材が無ければ手続き生成の1枚絵（フォールバック）でそのまま表示する。
    this.groundOverlayCanvas = makeCanvas(2048, 2048);
    drawGroundOverlay(this.groundOverlayCanvas.getContext('2d'), 2048, assetsDone());
    const fallbackCanvas = groundFallbackCanvas(this.groundOverlayCanvas, 2048);
    const groundTex = new THREE.CanvasTexture(fallbackCanvas); groundTex.colorSpace = THREE.SRGBColorSpace; groundTex.anisotropy = 16;
    // 路面標示（y=0.022）との z-fighting は、標示を手前に寄せるのではなく地面側を奥へ押して防ぐ。
    // （標示に負の polygonOffset を付けると、街灯の足元の光だまり pGlow（y=0.04）が標示の深度に負けて
    //   光が標示に届かず、夜・霧雪で光の中の白線だけが暗い青に見えてしまうため）
    this.groundMat = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.9, metalness: 0.02, envMapIntensity: 0.3, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 3 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 260).rotateX(-Math.PI / 2), this.groundMat);
    ground.receiveShadow = true; s.add(ground);
    this.ground = ground;
    this.overlayTex = new THREE.CanvasTexture(this.groundOverlayCanvas); this.overlayTex.colorSpace = THREE.SRGBColorSpace; this.overlayTex.anisotropy = 16;
    this.overlayMat = new THREE.MeshStandardMaterial({ map: this.overlayTex, transparent: true, roughness: 0.82, metalness: 0.02, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, envMapIntensity: 0.35 });
    const overlay = new THREE.Mesh(new THREE.PlaneGeometry(260, 260).rotateX(-Math.PI / 2), this.overlayMat);
    overlay.position.y = 0.015; overlay.receiveShadow = true; overlay.renderOrder = 1; overlay.visible = false;
    s.add(overlay); this.groundOverlay = overlay;
    // 路面標示（車線・外側線・横断歩道・停止線・側溝・マンホール）は結合メッシュ1つで描く（市街地のみ・河川敷は変更しない）
    if (this.layout === 'city') this._buildRoadMarkings();

    if (this.layout === 'river') this._buildRiverLayout();
    else this._buildCityBlocks();
    this._buildShadowProxy();
    this._buildSkyline();
    this._buildDistantScenery();
    // 河川敷は川（水面）の中に街道ノードを作らないよう、岸辺専用のナビを作る
    if (this.layout === 'river') this._buildRiverNodes(); else this._buildStreetNodes();
    for (const b of this.buildings) this._linkBuildingNodes(b);
    this._linkEscapeNodes();

    const floorMat = new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.82, metalness: 0.02, envMapIntensity: 0.35 });
    const stat = new THREE.Mesh(this.batch.build(), floorMat);
    stat.castShadow = false; stat.receiveShadow = true; s.add(stat);
    // 屋上の防水面
    const roofMat = this.roofMat = new THREE.MeshStandardMaterial({ map: roofTexture(), roughness: 0.9, metalness: 0.03, envMapIntensity: 0.4 });
    const roof = new THREE.Mesh(this.roofBatch.build(), roofMat);
    roof.castShadow = false; roof.receiveShadow = true; s.add(roof);
    // 街プロップ（信号機・ガードレール・自販機・屋上手すり等）を結合描画
    const propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.28, envMapIntensity: 0.7 });
    const props = new THREE.Mesh(this.propBatch.build(), propMat);
    props.castShadow = false; props.receiveShadow = true; s.add(props);   // 結合プロップ(約9万三角形)は影を落とさない（影は影プロキシと小物・キャラに限定）
    const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const glows = new THREE.Mesh(this.glowBatch.build(), glowMat);
    s.add(glows);
    const lights = new THREE.Mesh(this.lightBatch.build(), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.5, 1.3) }));
    s.add(lights);
    // 店舗看板・シャッター（アトラス1枚にまとめて描画）
    if (this.signBatch.pos.length) {
      const signTex = shopAtlasTexture();
      this.signMat = new THREE.MeshBasicMaterial({ map: signTex, transparent: true, alphaTest: 0.05, toneMapped: false });
      const signMesh = new THREE.Mesh(this.signBatch.build(), this.signMat);
      signMesh.castShadow = false; signMesh.receiveShadow = false;
      s.add(signMesh);
      this.signMesh = signMesh;
    }

    this._initDebris();
    this._initEscudoPool();
    this.flush();
    this._bindAssets();
  }

  // 路面標示：車線・外側線・横断歩道・停止線・側溝・グレーチング・マンホールを1つの結合メッシュに
  // 影は受けるだけ（castShadow=false / receiveShadow=true）。z-fighting 回避は地面側の polygonOffset で行う
  // （ここに負の polygonOffset を付けると街灯の光だまり pGlow が標示に隠れて白線が暗くなる）
  _buildRoadMarkings() {
    const geo = roadMarkingsGeometry();
    const mat = new THREE.MeshStandardMaterial({
      map: roadMarkingAtlas(), vertexColors: true, roughness: 0.82, metalness: 0.0, envMapIntensity: 0.22,
      alphaTest: 0.35,
    });
    this.roadMarkMat = mat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'road-markings';
    mesh.receiveShadow = true; mesh.castShadow = false;
    mesh.renderOrder = 0;
    this.scene.add(mesh);
    this.roadMarkings = mesh;
    this.roadMarkStats = { triangles: (geo.index ? geo.index.count : 0) / 3, drawCalls: 1 };
    this.manholesMark = (geo.userData.manholes || []).map(m => ({ ...m }));
  }

  // 建物の影を落とすためだけの単純な箱（メイン描画には色も深さも書かない）
  _buildShadowProxy() {
    if (!this.buildings.length) return;
    const bb = new BoxBatch();
    for (const b of this.buildings) bb.box(b.x0 - 0.15, 0, b.z0 - 0.15, b.x1 + 0.15, b.height + 1.1, b.z1 + 0.15, 0.5);
    const mat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false });
    const mesh = new THREE.Mesh(bb.build(), mat);
    mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = false; mesh.renderOrder = -10;
    this.scene.add(mesh);
    this.shadowProxy = mesh;
  }

  // ---- 外部素材（CC0/MIT）の適用。読めなければ何もしない（手続き生成のまま遊べる） ----
  _bindAssets() {
    loadAllAssets();
    if (assetsDone()) this._applyAssets();
    else onAssetsReady(() => { if (!this._disposed) this._applyAssets(); });
  }

  _applyAssets() {
    if (this._assetsApplied || !this.scene) return;
    this._assetsApplied = true;
    const conc = getTexSet('concrete'), brick = getTexSet('brick'), asphalt = getTexSet('asphalt');
    const applyPBRSets = (pool, set, tones, nm) => {
      if (!set) return;
      pool.meshes.forEach((mesh, i) => {
        const m = mesh.material;
        m.map = set.color;
        if (set.normal) { m.normalMap = set.normal; m.normalScale.set(nm, nm); }
        if (set.rough) m.roughnessMap = set.rough;
        m.roughness = 1.0; m.metalness = 0.03; m.envMapIntensity = 0.85;
        m.color.setRGB(...(tones[i] || tones[0]));
        m.needsUpdate = true;
      });
    };
    applyPBRSets(this.pConcrete, conc, [[1, 1, 1], [0.84, 0.82, 0.80], [0.68, 0.65, 0.62]], 0.9);
    applyPBRSets(this.pBrick, brick, [[1, 1, 1], [0.8, 0.76, 0.72], [0.6, 0.56, 0.52]], 0.9);
    if (conc && this.roofMat) {
      const rm = this.roofMat;
      rm.map = conc.color; if (conc.normal) { rm.normalMap = conc.normal; rm.normalScale.set(0.9, 0.9); } if (conc.rough) rm.roughnessMap = conc.rough;
      rm.roughness = 1.0; rm.color.setRGB(0.58, 0.59, 0.62); rm.needsUpdate = true;
    }
    const grass = getTexSet('grass');
    if (grass && this.grassMat) {
      const rep = 260 / 6.5;
      const setT = (t, rp) => { if (!t) return null; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rp, rp); return t; };
      this.grassMat.map = setT(grass.color, rep);
      if (grass.normal) { this.grassMat.normalMap = setT(grass.normal, rep); this.grassMat.normalScale.set(0.42, 0.42); }
      // 芝の粗さマップは暗く（つるつる＝鏡面ギラつきの原因）なっていたため使わない。拡散寄りのつや消しにする
      this.grassMat.roughnessMap = null;
      this.grassMat.roughness = 1.0; this.grassMat.metalness = 0.0; this.grassMat.envMapIntensity = 0.08;
      this.grassMat.color.setRGB(0.92, 0.95, 0.86); this.grassMat.needsUpdate = true;
      if (this.grassSlopeMat) {
        const g2 = grass.color.clone(); g2.wrapS = g2.wrapT = THREE.RepeatWrapping; g2.repeat.set(1, 1); g2.userData.shared = true; g2.needsUpdate = true;
        this.grassSlopeMat.map = g2;
        if (grass.normal) {
          const n2 = grass.normal.clone(); n2.wrapS = n2.wrapT = THREE.RepeatWrapping; n2.repeat.set(1, 1); n2.userData.shared = true; n2.needsUpdate = true;
          this.grassSlopeMat.normalMap = n2; this.grassSlopeMat.normalScale.set(0.42, 0.42);
        }
        this.grassSlopeMat.roughness = 1.0; this.grassSlopeMat.metalness = 0.0; this.grassSlopeMat.envMapIntensity = 0.06;
        this.grassSlopeMat.color.setRGB(0.92, 0.95, 0.86); this.grassSlopeMat.needsUpdate = true;
      }
    }
    if (asphalt && this.layout === 'city') {
      const repT = (t, n) => { if (!t) return null; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(n, n); return t; };
      const R = 260 / 3.1;
      const gm = this.groundMat;
      gm.map = repT(asphalt.color, R);
      if (asphalt.normal) { gm.normalMap = repT(asphalt.normal, R); gm.normalScale.set(0.85, 0.85); }
      if (asphalt.rough) gm.roughnessMap = repT(asphalt.rough, R);
      gm.roughness = 1.0; gm.metalness = 0.02; gm.envMapIntensity = 0.35;
      gm.color.setRGB(0.92, 0.93, 0.96);
      gm.needsUpdate = true;
      // 歩道を舗装テクスチャで描き直してオーバーレイを表示
      const g2 = this.groundOverlayCanvas.getContext('2d');
      g2.clearRect(0, 0, 2048, 2048);
      drawGroundOverlay(g2, 2048, true);
      this.overlayTex.needsUpdate = true;
      this.groundOverlay.visible = true;
    }
    this._applyTrees();
  }

  // ---- 街路樹：ez-tree (MIT) から書き出した Oak Small の3段LODを InstancedMesh で並べる ----
  // 葉は「小さい葉が多数ついた枝葉クラスター」の透過テクスチャを1枚の葉カードに貼る（三角形は増やさない）
  _applyTrees() {
    const ta = getTreeAsset(); const leafCluster = getLeafClusterTex(); const leafSingle = getLeafTex();
    const leafTex = leafCluster || leafSingle;
    if (!ta || !leafTex || !this.treeSpots || !this.treeSpots.length || this.treeItems) return;
    const d = ta.data, s = this.scene;
    // 手続きの仮ツリー（円柱＋二十面体）を外す
    for (const sp of this.treeSpots) {
      if (sp.trunk) this.pTrunk.remove(sp.trunk);
      if (sp.leaves) for (const h of sp.leaves) this.pLeaf.remove(h);
      sp.trunk = null; sp.leaves = null;
    }
    this.pTrunk.flush(); this.pLeaf.flush();
    const buildGeo = (g) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
      geo.setIndex(g.idx); geo.computeBoundingSphere(); return geo;
    };
    const bark = getTexSet('bark');
    const barkMat = new THREE.MeshStandardMaterial({ color: 0xa79a88, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.3 });
    if (bark) {
      barkMat.map = bark.color; barkMat.color.setRGB(1, 1, 1);
      if (bark.normal) { barkMat.normalMap = bark.normal; barkMat.normalScale.set(0.9, 0.9); }
      if (bark.rough) barkMat.roughnessMap = bark.rough; barkMat.roughness = 1.0;
    }
    const leafMat = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.34, side: THREE.DoubleSide, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.25, emissive: new THREE.Color(0.34, 0.40, 0.28), emissiveMap: leafTex, emissiveIntensity: 0.42 });
    // 近景と遠景の葉の明るさ・色味をそろえるため、遠景ビルボードはライト依存をやめて色を環境ごとに調整する
    this.treeLeafMat = leafMat;
    const geoNB = buildGeo(d.near.branches), geoNL = buildGeo(d.near.leaves);
    const geoMB = buildGeo(d.mid.branches), geoML = buildGeo(d.mid.leaves);
    this.treePools = {
      nearB: new InstPool(s, geoNB, [barkMat], [26], { cast: true }),
      nearL: new InstPool(s, geoNL, [leafMat], [26], { cast: true }),
      midB: new InstPool(s, geoMB, [barkMat], [70], { cast: true }),
      midL: new InstPool(s, geoML, [leafMat], [70], { cast: true }),
    };
    // 遠景：2枚の直交ビルボード（4三角形）に、2方向の焼き込みスプライト（512×512 に2面）を貼る
    const H = d.height, R = d.radius;
    const hw = R * 1.02, fh = H * 1.34;
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute([
      -hw, 0, 0, hw, 0, 0, hw, fh, 0, -hw, fh, 0,
      0, 0, -hw, 0, 0, hw, 0, fh, hw, 0, fh, -hw], 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute([
      0, 0, 0.5, 0, 0.5, 1, 0, 1,
      0.5, 0, 1, 0, 1, 1, 0.5, 1], 2));
    fg.setAttribute('normal', new THREE.Float32BufferAttribute([
      0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
      1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0], 3));
    fg.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    fg.computeBoundingSphere();
    const farMat = new THREE.MeshBasicMaterial({ map: ta.farTex, alphaTest: 0.4, side: THREE.DoubleSide, fog: true, color: new THREE.Color(0.62, 0.70, 0.58) });
    this.treeFarMat = farMat;
    this.treeFarPool = new InstPool(s, fg, [farMat], [this.treeSpots.length + 4], { cast: false, receive: false });
    this._applyTreeEnvTint();
    this.treeItems = this.treeSpots.map((sp) => {
      const k = sp.hgt / d.height;   // 目標の木の高さ(約6〜7m)に合わせてスケール
      const mm = new THREE.Matrix4().makeRotationY(sp.rot);
      mm.scale(_v.set(k, k, k)); mm.setPosition(sp.x, 0, sp.z);
      return { sp, m: mm.clone(), stage: -1, hB: null, hL: null, hF: null };
    });
    this.treeLOD = { t: 0, cx: 1e9, cz: 1e9 };
    for (const it of this.treeItems) this._setTreeStage(it, 2);
    if (this.qLook) this._applyTreeShadow(this.qLook);
  }

  // 木の影を落とす範囲を画質に合わせる（mobile: 近景のみ、off: なし）
  _applyTreeShadow(Q) {
    if (!this.treePools) return;
    const mode = (Q && Q.treeShadow) || 'all';
    const near = mode !== 'none';
    const mid = mode === 'all';
    for (const k of ['nearB', 'nearL']) for (const m of this.treePools[k].meshes) m.castShadow = near;
    for (const k of ['midB', 'midL']) for (const m of this.treePools[k].meshes) m.castShadow = mid;
  }

  _setTreeStage(it, stage) {
    if (it.stage === stage) return;
    const P = this.treePools;
    if (it.stage === 0) { P.nearB.remove(it.hB); P.nearL.remove(it.hL); it.hB = it.hL = null; }
    else if (it.stage === 1) { P.midB.remove(it.hB); P.midL.remove(it.hL); it.hB = it.hL = null; }
    else if (it.stage === 2) { this.treeFarPool.remove(it.hF); it.hF = null; }
    const k = it.sp.tint || 1;
    const col = _c.setRGB(k, k, k);
    if (stage === 0) { it.hB = P.nearB.add(it.m, null, 0); it.hL = P.nearL.add(it.m, col, 0); }
    else if (stage === 1) { it.hB = P.midB.add(it.m, null, 0); it.hL = P.midL.add(it.m, col, 0); }
    else { it.hF = this.treeFarPool.add(it.m, col, 0); }
    it.stage = stage;
  }

  // 遠景の木の色味を環境の光に合わせる（近景の葉と同じ明るさ・色に）
  _applyTreeEnvTint() {
    if (!this.treeFarMat) return;
    const env = this.envLook || this.env;
    const tint = env === 'night' ? [0.10, 0.13, 0.20] : env === 'dusk' ? [0.52, 0.40, 0.36] : env === 'fog' ? [0.52, 0.58, 0.62] : [0.62, 0.70, 0.58];
    this.treeFarMat.color.setRGB(tint[0], tint[1], tint[2]);
    this.treeFarMat.needsUpdate = false;
  }

  _updateTrees(dt, camPos, q) {
    if (!this.treeItems) return;
    const L = this.treeLOD;
    L.t -= dt;
    if (camPos && L.t <= 0) {
      const moved = Math.abs(camPos.x - L.cx) + Math.abs(camPos.z - L.cz);
      const mid = (q && q.treeMidDist) || (q && q.lodMid) || 20, far = (q && q.treeFarDist) || (q && q.lodFar) || 55;
      const forceFar = !!(q && q.treeFar);
      const key = mid + '|' + far + '|' + (forceFar ? 1 : 0);
      if (moved > 1.2 || L.key !== key) {
        L.t = 0.18; L.cx = camPos.x; L.cz = camPos.z; L.key = key;
        const m2 = mid * mid, f2 = far * far;
        for (const it of this.treeItems) {
          const dx = it.sp.x - L.cx, dz = it.sp.z - L.cz, d2 = dx * dx + dz * dz;
          this._setTreeStage(it, forceFar ? 2 : d2 < m2 ? 0 : d2 < f2 ? 1 : 2);
        }
      }
    }
  }

  // 市街地の街区（従来のレイアウト）
  _buildCityBlocks() {
    // 先に全棟の敷地を確定させ、外階段を出せる側（空地がある側）を判定できるようにする
    const plan = this._planCityBlocks();
    this._buildPlaza();
    for (const o of plan) this._addBuilding({ ...o, others: plan });
    this._buildStreetProps();
  }

  _planCityBlocks() {
    const split = new Set(['0,1', '4,3', '1,4', '3,0']);
    const entTypes = ['auto', 'glass', 'shutter', 'atrium'];
    const plan = [];
    let bi = 0;
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      const cx = MIDS[i], cz = MIDS[j];
      if (i === 2 && j === 2) continue;
      const r = this.rnd;
      if (split.has(i + ',' + j)) {
        for (let k = 0; k < 2; k++) {
          const w = 12.5, d = 15 + r() * 9;
          const x0 = k === 0 ? cx - 13.5 : cx + 1;
          const z0 = cz - d / 2 + (r() - 0.5) * (27 - d);
          plan.push({ x0, z0, w, d, allowed: k === 0 ? ['S', 'N'] : ['S', 'N', 'E'], ent: entTypes[bi % 4], bi: bi++ });
        }
      } else {
        const w = 16 + r() * 10, d = 14 + r() * 12;
        const x0 = cx - w / 2 + (r() - 0.5) * (27 - w);
        const z0 = cz - d / 2 + (r() - 0.5) * (27 - d);
        plan.push({ x0, z0, w, d, allowed: ['S', 'N', 'E'], ent: entTypes[bi % 4], bi: bi++ });
      }
    }
    return plan;
  }

  // 外階段を出しても隣の建物にめり込まない側を選ぶ
  _clearEscapeSide(b, side, others) {
    const depth = 3.5;
    let x0, x1, z0, z1;
    if (side === 'S') { x0 = b.x0; x1 = b.x1; z0 = b.z0 - depth; z1 = b.z0; }
    else if (side === 'N') { x0 = b.x0; x1 = b.x1; z0 = b.z1; z1 = b.z1 + depth; }
    else if (side === 'E') { x0 = b.x1; x1 = b.x1 + depth; z0 = b.z0; z1 = b.z1; }
    else { x0 = b.x0 - depth; x1 = b.x0; z0 = b.z0; z1 = b.z1; }
    if (x0 < -WORLD_HALF + 1 || x1 > WORLD_HALF - 1 || z0 < -WORLD_HALF + 1 || z1 > WORLD_HALF - 1) return false;
    for (const o of others) {
      if (o.bi === b.id) continue;
      if (Math.abs(o.x0 - b.x0) < 0.01 && Math.abs(o.z0 - b.z0) < 0.01) continue;
      const ox0 = o.x0, ox1 = o.x0 + o.w, oz0 = o.z0, oz1 = o.z0 + o.d;
      // 既に建てた棟とも後から建つ棟とも見る
      if (x1 > ox0 - 0.6 && x0 < ox1 + 0.6 && z1 > oz0 - 0.6 && z0 < oz1 + 0.6) return false;
    }
    return true;
  }

  // ---- 河川敷レイアウト（開けた視界＋橋・遮蔽物） ----
  _buildRiverLayout() {
    const r = this.rnd;
    // 草地（素材があれば PBR の芝生テクスチャに差し替え）
    this.grassMat = new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 0.95, metalness: 0.02, envMapIntensity: 0.25 });
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(260, 260).rotateX(-Math.PI / 2), this.grassMat);
    grass.position.y = 0.02; grass.receiveShadow = true; this.scene.add(grass);
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(244, 84).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x101618, roughness: 1 }));
    bed.position.set(0, 0.03, 0); this.scene.add(bed);
    // 水面：夕方の空を映す PBR の水＋波の法線アニメーション
    // 法線は向き・大きさ・流れの速さの違う3層をシェーダーで重ねる（タイルの繰り返し・格子模様を消す）
    this.waterNormal = waterNormalTexture(); this.waterNormal.repeat.set(26, 9);
    this.waterTex = waterTexture();
    this.waterMat = new THREE.MeshStandardMaterial({
      map: this.waterTex, color: 0x6ab4d4, roughness: 0.5, metalness: 0.04, envMapIntensity: 0.45,
      normalMap: this.waterNormal, normalScale: new THREE.Vector2(0.55, 0.55),
    });
    {
      const waterU = { uWaterTime: { value: 0 } };
      this.waterMat.userData.u = waterU;
      this.waterMat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, waterU);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vWaterUv;')
          .replace('#include <uv_vertex>', '#include <uv_vertex>\n\tvWaterUv = uv;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vWaterUv;\nuniform float uWaterTime;')
          .replace('#include <normal_fragment_maps>', `
            {
              // 向き・大きさ・流れの速さが違う3層の波を重ねる
              vec2 wpos = vec2((vWaterUv.x - 0.5) * 244.0, (vWaterUv.y - 0.5) * 84.0);
              vec2 wA = mat2(0.90, -0.43, 0.43, 0.90) * wpos / 16.0 + vec2(0.30, 0.70) * uWaterTime + vec2(0.13, 0.47);
              vec2 wB = mat2(0.55, 0.83, -0.83, 0.55) * wpos / 5.6 + vec2(-0.62, 0.41) * uWaterTime + vec2(0.57, 0.21);
              vec2 wC = mat2(0.98, 0.20, -0.20, 0.98) * wpos / 39.0 + vec2(0.11, -0.16) * uWaterTime + vec2(0.73, 0.37);
              vec3 nA = texture2D(normalMap, wA).xyz * 2.0 - 1.0;
              vec3 nB = texture2D(normalMap, wB).xyz * 2.0 - 1.0;
              vec3 nC = texture2D(normalMap, wC).xyz * 2.0 - 1.0;
              vec3 mapN = normalize(vec3(nA.xy * 0.80 + nB.xy * 0.85 + nC.xy * 0.70, 1.0));
              mapN.xy *= normalScale;
              normal = normalize( tbn * mapN );
            }
          `);
      };
      this.waterMat.customProgramCacheKey = () => 'river-water-3layer';
    }
    const water = new THREE.Mesh(new THREE.PlaneGeometry(244, 84).rotateX(-Math.PI / 2), this.waterMat);
    water.position.set(0, 0.1, 0); this.scene.add(water);
    this.water = water;
    // 土手の芝斜面（堤防から水際へすべり落ちる法面）
    const slopeGeo = (() => {
      const pos = [], uv = [], idx = [];
      const xs = []; for (let x = -104; x <= 104; x += 4) xs.push(x);
      for (const side of [-1, 1]) {
        const base = pos.length / 3;
        xs.forEach((x, i) => {
          pos.push(x, 0.95, side * 42.9); uv.push(x / 3.2, 1.0);
          pos.push(x, 0.06, side * 40.0); uv.push(x / 3.2, -0.15);
          if (i < xs.length - 1) {
            const k = base + i * 2;
            if (side > 0) idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); else idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
          }
        });
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
      return g;
    })();
    this.grassSlopeMat = new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 0.95, metalness: 0.0, envMapIntensity: 0.25, side: THREE.DoubleSide });
    this.grassSlopeMat.map.repeat.set(1, 1);
    const slope = new THREE.Mesh(slopeGeo, this.grassSlopeMat);
    slope.receiveShadow = true; this.scene.add(slope);
    this.bankSlope = slope;

    const slab = (pool, x0, y0, z0, x1, y1, z1, col) => {
      const m = new THREE.Matrix4().makeScale(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
      m.setPosition((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      pool.add(m, col || null, 0);
      this._addCollider(x0, y0, z0, x1, y1, z1, null, 'static');
    };
    const bankTile = (x0, z0, x1, z1, h, col) => {
      const t = this._newTile('parapet', null);
      this._tilePart(t, this.pConcrete, x0, 0, z0, x1, h, z1, col);
    };
    const bankCol = new THREE.Color(0.52, 0.53, 0.46);

    // 堤防（土手）。橋の所だけ開ける
    const bridges = [-60, 0, 60];
    this.riverBridges = bridges;
    for (const side of [-1, 1]) {
      const zc = side * 42.6;
      for (let x = -104; x < 104; x += 8) {
        const cx = x + 4;
        if (bridges.some(bx => Math.abs(cx - bx) < 8)) continue;
        bankTile(x, zc - 1.1, x + 8, zc + 1.1, 0.95, bankCol);
      }
    }

    // 橋（舗装デッキ＋ランプ＋欄干）
    for (const bx of bridges) {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 5; i++) {
          const z0 = side * (51.5 - i * 0.9), z1 = side * (51.5 - (i + 1) * 0.9);
          const h = 0.13 * (i + 1);
          slab(this.pDeck, bx - 6, 0, Math.min(z0, z1), bx + 6, h, Math.max(z0, z1));
        }
      }
      slab(this.pDeck, bx - 6, 0, -47, bx + 6, 0.65, 47);
      // 欄干（破壊可能）
      for (const sx of [-1, 1]) {
        for (let z = -46; z < 46; z += 7.6) {
          const t = this._newTile('parapet', null);
          this._tilePart(t, this.pConcrete, bx + sx * 5.8 - 0.16, 0.65, z, bx + sx * 5.8 + 0.16, 1.55, z + 7.4, new THREE.Color(0.62, 0.64, 0.68));
        }
      }
      // 橋のたもとの土嚢
      for (const side of [-1, 1]) {
        for (const off of [-9.5, 9.5]) {
          const t = this._newTile('cover', null);
          const z0 = side * 52.5;
          this._sandbagTile(t, bx + off - 2, Math.min(z0, z0 + side * 3), bx + off + 2, Math.max(z0, z0 + side * 3));
        }
      }
    }

    // 土嚢・バリケードの列（岸辺の遮蔽）
    for (const side of [-1, 1]) {
      for (let x = -96; x <= 96; x += 12) {
        if (bridges.some(bx => Math.abs(x - bx) < 10)) continue;
        if (r() < 0.25) continue;
        const t = this._newTile('cover', null);
        const zc = side * (48 + r() * 10);
        this._sandbagTile(t, x - 2.2, zc - 0.55, x + 2.2, zc + 0.55);
      }
    }
    // コンテナ（波板鋼板の質感）
    const containers = [
      [-42, -62], [-14, 66], [34, -70], [70, 62], [-78, 70], [18, 78], [-30, 56], [56, -58],
    ];
    for (const [x, z] of containers) {
      const t = this._newTile('cover', null);
      const col = [0x9a4a35, 0x2f5f8a, 0x6a7a3a, 0x6a3550][(r() * 4) | 0];
      this._tilePart(t, this.pCargo, x - 3, 0, z - 1.4, x + 3, 2.7, z + 1.4, new THREE.Color(col).multiplyScalar(1.25));
    }
    // 見張り台（跳び乗れる高所）
    for (const [x, z] of [[-86, -78], [86, 78], [-52, 84], [52, -84]]) {
      const t = this._newTile('cover', null);
      this._tilePart(t, this.pConcrete, x - 2, 0, z - 2, x + 2, 2.8, z + 2, new THREE.Color(0.6, 0.62, 0.66));
      for (const [ox, oz] of [[-1.1, 2.4], [1.1, 2.4]]) {
        const s = this._newTile('cover', null);
        this._tilePart(s, this.pConcrete, x + ox - 0.7, 0, z + oz - 0.7, x + ox + 0.7, 1.4, z + oz + 0.7, new THREE.Color(0.56, 0.58, 0.6));
      }
    }
    // 河川敷の街灯とベンチ
    for (let x = -90; x <= 90; x += 45) {
      for (const side of [-1, 1]) {
        if (bridges.some(bx => Math.abs(x - bx) < 9)) continue;
        this._addLamp(x, side * 46.5);
      }
    }
    for (let i = 0; i < 14; i++) {
      const side = i % 2 ? 1 : -1;
      const x = -96 + (i * 13.7) % 192;
      if (bridges.some(bx => Math.abs(x - bx) < 9)) continue;
      const t = this._newTile('cover', null);
      const z = side * (56 + r() * 24);
      this._tilePart(t, this.pConcrete, x - 1.3, 0, z - 0.45, x + 1.3, 0.55, z + 0.45, new THREE.Color(0.45, 0.36, 0.28));
    }
    // 橋の進行方向をナビに追加
    this.bridgeNodes = [];
    for (const bx of bridges) {
      const a = this._node(bx, 0, -50, 'bridge');
      const m = this._node(bx, 0, 0, 'bridge');
      const c = this._node(bx, 0, 50, 'bridge');
      this._link(a, m); this._link(m, c);
      this.bridgeNodes.push({ a, c, bx });
    }
  }

  // 砂袋の遮蔽（2段重ねの土嚢）。見た目は丸みのある袋、当たり判定は従来と同じ箱
  _sandbagTile(tile, x0, z0, x1, z1) {
    const lx = Math.abs(x1 - x0), lz = Math.abs(z1 - z0);
    const alongX = lx >= lz;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const long = Math.max(lx, lz), short = Math.min(lx, lz);
    const col = new THREE.Color(0.92, 0.88, 0.72);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, alongX ? 0 : Math.PI / 2, 0));
    const addBag = (y, h, sc, tint) => {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(cx, y, cz), q,
        new THREE.Vector3(long / 4 * sc, h / 2, short / 2 * sc),
      );
      this._pushPart(tile, this.pSandbag, this.pSandbag.add(m, tint, 0));
    };
    addBag(0.25, 0.52, 1.0, col);
    addBag(0.68, 0.44, 0.9, col.clone().multiplyScalar(0.9));
    this._addCollider(x0, 0, z0, x1, 1.0, z1, tile, 'tile');
    tile.min.set(Math.min(x0, x1), 0, Math.min(z0, z1)); tile.max.set(Math.max(x0, x1), 1.0, Math.max(z0, z1));
    tile.center.addVectors(tile.min, tile.max).multiplyScalar(0.5);
    tile.color = col.clone();
  }

  _linkEscapeNodes() {
    for (const n of this.bridgeNodes || []) {
      let bestA = null, bdA = 1e9, bestC = null, bdC = 1e9;
      for (const s of this.streetNodes || []) {
        const da = Math.hypot(s.x - n.a.x, s.z - n.a.z);
        const dc = Math.hypot(s.x - n.c.x, s.z - n.c.z);
        if (da < bdA) { bdA = da; bestA = s; }
        if (dc < bdC) { bdC = dc; bestC = s; }
      }
      if (bestA && bdA < 30) this._link(n.a, bestA);
      if (bestC && bdC < 30) this._link(n.c, bestC);
    }
    for (const b of this.buildings) {
      if (!b.escapeBase) continue;
      let best = null, bd = 1e9;
      for (const n of this.streetNodes) {
        const d = Math.hypot(n.x - b.escapeBase.x, n.z - b.escapeBase.z);
        if (d < bd) { bd = d; best = n; }
      }
      if (best && bd < 30) this._link(b.escapeBase, best);
    }
  }

  // 最低画質(off)では細かい装飾を省いて三角形数を抑える
  setQualityLook(Q) {
    this.qLook = Q;
    const off = !!(Q && Q.treeFar);
    const show = !off;
    const setVis = (pool, v) => { if (pool && pool.meshes) pool.meshes.forEach(m => { m.visible = v; }); };
    setVis(this.pVisor, show); setVis(this.pLampArm, show); setVis(this.pSignalPlate, show); setVis(this.pCarGlass, show);
    this._applyTreeShadow(Q);
    // mobile 等では細いポールや車の影を落とさない（影パスの負荷を抑える）
    const propCast = !(Q && Q.propShadow === false);
    if (this.pPole) for (const m of this.pPole.meshes) m.castShadow = propCast;
    if (this.pCar) for (const m of this.pCar.meshes) m.castShadow = propCast;
  }

  // 環境（昼・夜・夕方・霧雪）ごとの素材の見え方
  setEnvLook(env) {
    this.envLook = env;
    const night = env === 'night', dusk = env === 'dusk', fog = env === 'fog';
    this._applyTreeEnvTint();
    // オフィス窓：夜は室内灯（窓の一部）が暖色で灯る。夕方・霧はほんのり
    const ei = night ? 0.7 : dusk ? 0.26 : fog ? 0.18 : 0.0;
    if (this.pOffice) this.pOffice.meshes.forEach((mesh, i) => {
      const m = mesh.material;
      m.emissiveIntensity = ei * (i === 0 ? 1 : i === 1 ? 0.82 : 0.62);
      m.needsUpdate = false;
    });
    // 窓ガラス：夜は月明かりをうっすら、夕方は茜色の映り込みを強く
    if (this.pGlass) this.pGlass.meshes.forEach((mesh) => {
      const m = mesh.material;
      // 窓ガラス自体は光らせない（灯りのついた窓は昼から暖色が強く、夜の月明かりでも浮かび上がる）
      m.emissiveIntensity = 0.0;
      m.envMapIntensity = night ? 1.0 : dusk ? 2.0 : fog ? 1.0 : 1.8;
    });
    // 街灯の足元の光だまり：夜に強く、昼は控えめ
    if (this.pGlow) {
      const k = night ? 1.7 : dusk ? 0.6 : fog ? 0.45 : 0.3;
      this.pGlow.meshes.forEach((m) => { m.material.color.setScalar(k); });
    }
    // 路面標示（MeshStandardMaterial）：環境光になじませ、夜・霧雪で白線だけ浮かないように色を落とす
    // （fog:true なので霧にも追従する）
    if (this.roadMarkMat) {
      const mc = this.roadMarkMat.color;
      if (night) mc.setRGB(0.46, 0.52, 0.68);
      else if (fog) mc.setRGB(0.76, 0.79, 0.84);
      else if (dusk) mc.setRGB(0.88, 0.84, 0.80);
      else mc.setRGB(0.94, 0.94, 0.93);
    }
  }

  flush() {
    this.pConcrete.flush(); this.pOffice.flush(); this.pBrick.flush(); this.pGlass.flush(); this.pCar.flush(); this.pWheel.flush();
    this.pLight.flush(); this.pPole.flush(); this.pGlow.flush();
    this.pTrunk.flush(); this.pLeaf.flush(); this.pTank.flush(); this.pMetalCyl.flush();
    this.pCarGlass.flush(); this.pSignalBody.flush(); this.pSignalPlate.flush(); this.pLampDisc.flush(); this.pVisor.flush();
    this.pLampArm.flush(); this.pRailBeam.flush(); this.pRailPost.flush();
    this.pDeck.flush(); this.pCargo.flush(); this.pSandbag.flush();
    if (this.treePools) {
      this.treePools.nearB.flush(); this.treePools.nearL.flush(); this.treePools.midB.flush(); this.treePools.midL.flush(); this.treeFarPool.flush();
    }
    if (this.pCarTop) this.pCarTop.flush();
  }

  // ---- コライダー ----
  _addCollider(x0, y0, z0, x1, y1, z1, tile = null, kind = 'static') {
    const c = { minX: Math.min(x0, x1), minY: Math.min(y0, y1), minZ: Math.min(z0, z1), maxX: Math.max(x0, x1), maxY: Math.max(y0, y1), maxZ: Math.max(z0, z1), active: true, tile, kind, _s: 0 };
    this.colliders.push(c);
    const cs = this.cell, g0 = this.gmin;
    const ix0 = Math.max(0, Math.floor((c.minX - g0) / cs)), ix1 = Math.min(this.gn - 1, Math.floor((c.maxX - g0) / cs));
    const iz0 = Math.max(0, Math.floor((c.minZ - g0) / cs)), iz1 = Math.min(this.gn - 1, Math.floor((c.maxZ - g0) / cs));
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) this.grid[ix * this.gn + iz].push(c);
    if (tile) tile.colliders.push(c);
    return c;
  }

  _query(x0, z0, x1, z1, cb) {
    const st = ++this._stamp;
    const cs = this.cell, g0 = this.gmin;
    const ix0 = Math.max(0, Math.floor((x0 - g0) / cs)), ix1 = Math.min(this.gn - 1, Math.floor((x1 - g0) / cs));
    const iz0 = Math.max(0, Math.floor((z0 - g0) / cs)), iz1 = Math.min(this.gn - 1, Math.floor((z1 - g0) / cs));
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
      const arr = this.grid[ix * this.gn + iz];
      for (let k = 0; k < arr.length; k++) {
        const c = arr[k];
        if (c._s === st || !c.active) continue;
        c._s = st; cb(c);
      }
    }
  }

  // ---- タイル ----
  _newTile(type, building = null) {
    const def = TILE_DEF[type];
    const t = { id: this.tiles.length, type, hp: def.hp, maxHp: def.hp, stage: 0, alive: true, parts: [], colliders: [], children: [], building,
      min: new THREE.Vector3(1e9, 1e9, 1e9), max: new THREE.Vector3(-1e9, -1e9, -1e9), center: new THREE.Vector3(), color: null };
    this.tiles.push(t);
    return t;
  }
  _tilePart(tile, pool, x0, y0, z0, x1, y1, z1, color, collide = true) {
    const m = new THREE.Matrix4().makeScale(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    m.setPosition((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    const h = pool.add(m, color ? color.clone() : null, 0);
    this._pushPart(tile, pool, h);
    if (collide) this._addCollider(x0, y0, z0, x1, y1, z1, tile, 'tile');
    tile.min.min(_v.set(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)));
    tile.max.max(_v.set(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)));
    tile.center.addVectors(tile.min, tile.max).multiplyScalar(0.5);
    if (color && !tile.color) tile.color = color.clone();
  }

  _pushPart(tile, pool, h) {
    tile.parts.push({ pool, h, m0: h ? h.m : null, c0: h && h.c ? h.c.clone() : null });
  }

  // 試合ごとに街を元に戻す
  reset() {
    for (const t of this.tiles) {
      if (t.escudo) {
        // エスクードは試合開始時に非表示へ戻す
        t.alive = false; t.hp = t.maxHp; t.life = 0; t.owner = null; t.team = -1;
        for (const c of t.colliders) c.active = false;
        t.colliders.length = 0;
        if (t.escudoMesh) t.escudoMesh.visible = false;
        continue;
      }
      if (t.alive && t.stage === 0 && t.hp === t.maxHp) continue;
      t.alive = true; t.hp = t.maxHp; t.stage = 0;
      for (const c of t.colliders) c.active = true;
      for (const p of t.parts) {
        if (p.pool) {
          if (p.h && p.h.idx >= 0) p.pool.remove(p.h);
          if (p.m0) p.h = p.pool.add(p.m0, p.c0 ? p.c0.clone() : null, 0);
        } else if (p.mesh) {
          p.mesh.visible = true;
          if (p.col0 && p.mesh.material) p.mesh.material.color.copy(p.col0);
        }
      }
    }
    for (const d of this.doors) { d.open = 0; d.broken = false; d._init = false; }
    for (let i = 0; i < this.debris.length; i++) { this.debris[i].on = false; this.debrisMesh.setMatrixAt(i, ZERO_M); }
    this.debrisMesh.count = 0;
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    this.stats.broken = 0;
    this.flush();
  }

  // 外壁の側面に沿った箱を作るヘルパー
  _sideBox(b, side, a0, a1, y0, y1, d0, d1) {
    switch (side) {
      case 'S': return [a0, y0, b.z0 + d0, a1, y1, b.z0 + d1];
      case 'N': return [a0, y0, b.z1 - d1, a1, y1, b.z1 - d0];
      case 'W': return [b.x0 + d0, y0, a0, b.x0 + d1, y1, a1];
      case 'E': return [b.x1 - d1, y0, a0, b.x1 - d0, y1, a1];
    }
  }

  _addBuilding(opt) {
    const r = this.rnd;
    const b = {
      id: this.buildings.length, x0: opt.x0, z0: opt.z0, w: opt.w, d: opt.d,
      x1: opt.x0 + opt.w, z1: opt.z0 + opt.d,
      floors: (() => { const v = r(); return v < 0.5 ? 2 : v < 0.85 ? 3 : 4; })(),
      style: ['office', 'concrete', 'shop'][(r() * 3) | 0],
      entrance: opt.allowed[(r() * opt.allowed.length) | 0],
      entType: opt.ent,
      tint: new THREE.Color([0xbdb8ae, 0xa9b1ba, 0xcfc5b4, 0x9097a0, 0xb9aa98, 0xa2aaa4, 0xc4c8cc][(r() * 7) | 0]),
      nodes: [],
      facade1: { S: [], N: [], W: [], E: [] },
    };
    b.cx = (b.x0 + b.x1) / 2; b.cz = (b.z0 + b.z1) / 2;
    b.height = b.floors * FLOOR_H;
    // 外観スタイルに応じたファサードプールと色味
    b.pool = b.style === 'office' ? this.pOffice : b.style === 'shop' ? this.pBrick : this.pConcrete;
    if (b.style === 'office') {
      b.tint = new THREE.Color(0.88 + r() * 0.08, 0.89 + r() * 0.08, 0.90 + r() * 0.08);
      // 壁タイル用：空の青い環境光で青っぽく転ばないよう、暖色寄りの明るいグレーで補正（乱数は消費しない）
      b.wallTint = new THREE.Color(1.46 + (b.tint.g - 0.89) * 1.0, 1.06 + (b.tint.b - 0.90) * 1.0, 0.78 + (b.tint.r - 0.88) * 1.0);
    }
    else if (b.style === 'shop') b.tint = new THREE.Color(0.92 + r() * 0.1, 0.84 + r() * 0.1, 0.76 + r() * 0.1);
    b.stairX = [[b.x0 + 0.4, b.x0 + 2.2], [b.x0 + 2.4, b.x0 + 4.2]];
    b.stairZ0 = b.z0 + 1.6; b.stairLen = 5.5;
    // 外階段（屋上への屋外ルート）。空地がある側を選ぶ
    if (b.floors >= 2) {
      const cand = [b.entrance, 'S', 'N', 'E', 'W'].filter((s, i, a) => s && a.indexOf(s) === i);
      const side = cand.find(s => this._clearEscapeSide(b, s, opt.others || []));
      const alongX = side === 'S' || side === 'N';
      const wallLen = side ? (alongX ? b.w : b.d) : 0;
      if (side && wallLen >= 11) {
        const outSgn = side === 'S' || side === 'W' ? -1 : 1;
        const wallC = side === 'S' ? b.z0 : side === 'N' ? b.z1 : side === 'E' ? b.x1 : b.x0;
        const start = (alongX ? b.x0 : b.z0) + 1.6;
        const len = Math.min(6.2, wallLen - 4.2);
        b.fireEscape = { side, alongX, wallC, outSgn, start, len, floors: b.floors, nodeOut: 0.85 };
      }
    }
    this.buildings.push(b);
    this._buildShell(b);
    this._buildFacadeDetails(b);
    this._buildFireEscape(b);
    this._buildScaffold(b);
    this._buildInterior(b);
    this._buildBuildingNodes(b);
    return b;
  }

  // 建物の外側に付ける鉄骨階段（屋上への屋外ルート）
  _buildFireEscape(b) {
    const es = b.fireEscape;
    if (!es) return;
    const H = FLOOR_H;
    const stepC = new THREE.Color(0.46, 0.49, 0.54);
    const landC = new THREE.Color(0.54, 0.57, 0.62);
    const railC = new THREE.Color(0.33, 0.36, 0.41);
    const boxA = (a0, a1, o0, o1, y0, y1, color, collide = true) => {
      const A0 = Math.min(a0, a1), A1 = Math.max(a0, a1);
      const O0 = Math.min(o0, o1), O1 = Math.max(o0, o1);
      let x0, x1, z0, z1;
      if (es.alongX) { x0 = A0; x1 = A1; z0 = es.wallC + es.outSgn * O1; z1 = es.wallC + es.outSgn * O0; }
      else { z0 = A0; z1 = A1; x0 = es.wallC + es.outSgn * O1; x1 = es.wallC + es.outSgn * O0; }
      if (!collide) { this.batch.box(x0, y0, z0, x1, y1, z1); return; }
      this.batch.box(x0, y0, z0, x1, y1, z1);
      this._addCollider(x0, y0, z0, x1, y1, z1, null, 'static');
    };
    const n = 10, rise = H / n, run = es.len / n;
    const LANE = 1.62, W = 1.45;
    es.landings = [];
    for (let k = 0; k < es.floors; k++) {
      const sgnA = k % 2 === 0 ? 1 : -1;
      const base = k % 2 === 0 ? es.start : es.start + es.len;
      const lane = (k % 2) * LANE;
      // 踏み板（上階と同じ位置に重ならないよう、奇数階は外側のレーンにずらす）
      for (let i = 0; i < n; i++) {
        const a0 = base + sgnA * i * run, a1 = base + sgnA * (i + 1) * run;
        const topY = k * H + (i + 1) * rise;
        boxA(a0, a1, lane + 0.03, lane + 0.03 + W, topY - 0.16, topY, stepC);
      }
      const landA = base + sgnA * (es.len + 0.75);
      boxA(landA - 0.85, landA + 0.85, 0.02, LANE + W + 0.06, (k + 1) * H - 0.18, (k + 1) * H, landC);
      es.landings.push({ along: landA, y: (k + 1) * H });
      // 手すり・支柱（見た目のみ）
      boxA(Math.min(base, base + sgnA * es.len), Math.max(base, base + sgnA * es.len),
        lane + W + 0.02, lane + W + 0.08, k * H + 0.3, k * H + H + 1.0, railC, false);
      for (const a of [base, base + sgnA * es.len * 0.5, base + sgnA * es.len]) {
        boxA(a - 0.05, a + 0.05, lane + W, lane + W + 0.1, k * H + 0.3, k * H + H + 1.0, railC, false);
      }
      // 最下層の支柱（地面から）
      if (k === 0) boxA(es.start + 0.05, es.start + 0.15, 0.03, 0.13, 0, H * es.floors, railC, false);
    }
    const last = es.landings[es.landings.length - 1];
    es.top = last;
    es.opening = { mid: last.along, half: 1.15 };
  }

  // 跳び乗れる作業足場（グラスホッパー無しでも段々に上がれる）
  _buildScaffold(b) {
    if (!b.fireEscape || b.floors < 2) return;
    const es = b.fireEscape;
    const alongX = es.alongX;
    const a = es.start + es.len + 3.4;
    const wallLen = alongX ? b.x1 - b.x0 : b.z1 - b.z0;
    if ((a - (alongX ? b.x0 : b.z0)) > wallLen - 1.6) return;
    // 入口の前には置かない（9棟で入口がふさがり、人もAIも中に入れなかった）
    if (b.door && b.door.side === es.side && Math.abs(a - b.door.a) < 3.2) return;
    const tiers = [1.35, 2.7, 4.05];
    tiers.forEach((h, i) => {
      const t = this._newTile('cover', b);
      const off = 0.2 + i * 0.45;
      const col = new THREE.Color(0.6, 0.62, 0.66);
      const A0 = a - 1.0, A1 = a + 1.0;
      const O0 = 0.05 + off, O1 = 1.25 + off;
      let x0, x1, z0, z1;
      if (alongX) { x0 = A0; x1 = A1; z0 = es.wallC + es.outSgn * O1; z1 = es.wallC + es.outSgn * O0; }
      else { z0 = A0; z1 = A1; x0 = es.wallC + es.outSgn * O1; x1 = es.wallC + es.outSgn * O0; }
      this._tilePart(t, this.pConcrete, x0, 0, z0, x1, h, z1, col);
    });
    void a;
  }

  _buildShell(b) {
    const r = this.rnd, H = FLOOR_H, T = WALL_T;
    const sides = [
      { key: 'S', from: b.x0 + 0.35, to: b.x1 - 0.35 },
      { key: 'N', from: b.x0 + 0.35, to: b.x1 - 0.35 },
      { key: 'W', from: b.z0 + 0.35, to: b.z1 - 0.35 },
      { key: 'E', from: b.z0 + 0.35, to: b.z1 - 0.35 },
    ];
    const winProb = b.style === 'office' ? 0.5 : b.style === 'shop' ? 0.6 : 0.35;
    const litProb = 0.35 + r() * 0.4;
    const pool = b.pool || this.pConcrete;
    const wallTint = b.wallTint || b.tint;
    const darkGlass = new THREE.Color(0.22, 0.29, 0.4);
    const pillarColor = b.tint.clone().multiplyScalar(0.8);
    for (let f = 0; f < b.floors; f++) {
      const y0 = f * H;
      // 角柱
      for (const [px, pz] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]]) {
        const t = this._newTile('pillar', b);
        this._tilePart(t, this.pConcrete, px - 0.4, y0, pz - 0.4, px + 0.4, y0 + H, pz + 0.4, pillarColor);
      }
      for (const sd of sides) {
        const span = sd.to - sd.from;
        const n = Math.max(1, Math.round(span / 2.2));
        const tw = span / n;
        const mid = Math.floor(n / 2);
        const isEnt = f === 0 && sd.key === b.entrance;
        for (let i = 0; i < n; i++) {
          const a0 = sd.from + i * tw, a1 = a0 + tw;
          if (isEnt && (i === mid || (b.entType === 'atrium' && i === mid - 1 && n > 2))) {
            if (b.entType === 'atrium' && i === mid - 1) continue;
            const eA0 = b.entType === 'atrium' && n > 2 ? sd.from + (mid - 1) * tw : a0;
            this._buildEntrance(b, sd.key, eA0, a1, n > 2);
            if (f === 0) b.facade1[sd.key].push({ a0: eA0, a1, kind: 'door' });
            continue;
          }
          const color = wallTint;
          const isWin = (f === 0 ? r() < winProb * 0.8 : r() < winProb) && !(sd.key === 'W' && f === 0 && i < 3);
          if (isWin) {
            const shop = f === 0 && b.style === 'shop';
            const sill = shop ? 0.35 : 1.0, head = shop ? 3.3 : 3.1;
            const frame = this._newTile('frame', b);
            this._tilePart(frame, pool, ...this._sideBox(b, sd.key, a0, a1, y0, y0 + sill, 0, T), color);
            this._tilePart(frame, pool, ...this._sideBox(b, sd.key, a0, a1, y0 + head, y0 + H, 0, T), color);
            const glass = this._newTile('glass', b);
            const lit = r() < litProb;
            const gc = lit ? new THREE.Color(1.7 + r() * 0.4, 1.3 + r() * 0.3, 0.72 + r() * 0.3) : darkGlass;
            this._tilePart(glass, this.pGlass, ...this._sideBox(b, sd.key, a0 + 0.02, a1 - 0.02, y0 + sill, y0 + head, T * 0.35, T * 0.65), gc);
            frame.children.push(glass);
            if (f === 0) b.facade1[sd.key].push({ a0, a1, kind: 'win' });
          } else {
            const t = this._newTile('wall', b);
            this._tilePart(t, pool, ...this._sideBox(b, sd.key, a0, a1, y0, y0 + H, 0, T), color);
            if (f === 0) b.facade1[sd.key].push({ a0, a1, kind: 'wall' });
          }
        }
      }
    }
    // パラペット
    const roofY = b.height;
    const pc = wallTint.clone().multiplyScalar(0.9);
    const fe = b.fireEscape;
    const feTop = fe ? ((fe.floors - 1) % 2 === 0 ? fe.start + fe.len + 0.75 : fe.start - 0.75) : null;
    for (const sd of sides) {
      const from = sd.key === 'S' || sd.key === 'N' ? b.x0 - 0.4 : b.z0 + T;
      const to = sd.key === 'S' || sd.key === 'N' ? b.x1 + 0.4 : b.z1 - T;
      const n = Math.max(1, Math.round((to - from) / 2.6)), tw = (to - from) / n;
      for (let i = 0; i < n; i++) {
        const pa0 = from + i * tw, pa1 = from + (i + 1) * tw;
        // 外階段の取り付き部分はパラペットを開ける（屋上に出られるように）
        if (fe && sd.key === fe.side && Math.abs((pa0 + pa1) / 2 - feTop) < 1.55) continue;
        const t = this._newTile('parapet', b);
        this._tilePart(t, pool, ...this._sideBox(b, sd.key, pa0, pa1, roofY, roofY + 1.1, 0, T), pc);
      }
    }
    // ネオン看板
    if (b.style !== 'concrete' || r() < 0.3) {
      const words = ['居酒屋', 'BAR', '24H', 'カフェ', '書店', 'HOTEL', 'ゲーム', 'ラーメン', '薬局', 'KARAOKE'];
      const colors = ['#ff3d7f', '#36e0ff', '#ffd23d', '#7dff6a', '#c56bff', '#ff7a2d'];
      const word = words[(r() * words.length) | 0];
      const col = colors[(r() * colors.length) | 0];
      const vertical = r() < 0.6 && b.floors >= 2;
      const tex = signTexture(word, col, vertical);
      const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.6, 1.6, 1.6) });
      const geo = vertical ? new THREE.BoxGeometry(0.25, 4.5, 1.1) : new THREE.BoxGeometry(5, 1.2, 0.2);
      const sign = new THREE.Mesh(geo, mat);
      if (vertical) sign.position.set(b.x1 + 0.6, 6.2, b.z0 + 2 + r() * (b.d - 4));
      else {
        const sx = b.cx, sz = b.entrance === 'N' ? b.z1 + 0.2 : b.z0 - 0.2;
        sign.position.set(b.entrance === 'E' ? b.x1 + 0.2 : sx, 4.6, b.entrance === 'E' ? b.cz : sz);
        if (b.entrance === 'E') sign.rotation.y = Math.PI / 2;
      }
      this.scene.add(sign);
    }
  }

  // 外壁から外へ張り出す箱（o0/o1 は壁面からの距離、正で外向き）
  _outBoxTo(batch, b, side, a0, a1, y0, y1, o0, o1, col) {
    const A0 = Math.min(a0, a1), A1 = Math.max(a0, a1);
    const [x0, yy0, z0, x1, yy1, z1] = this._sideBox(b, side, A0, A1, y0, y1, -o1, -o0);
    batch.boxC(x0, yy0, z0, x1, yy1, z1, col, 0.5);
  }

  // 壁面に張り付く看板・シャッターのクアッド（u=0が向かって左になるよう向きを合わせる）
  _addWallQuad(batch, b, side, aC, yC, w, h, cell, off = 0.03) {
    const uv = this._uv[cell];
    const hw = w / 2, hh = h / 2;
    const U = [[uv.u0, uv.v0], [uv.u1, uv.v0], [uv.u1, uv.v1], [uv.u0, uv.v1]];
    if (side === 'S') {
      const z = b.z0 - off;
      batch.quad([aC + hw, yC - hh, z], [aC - hw, yC - hh, z], [aC - hw, yC + hh, z], [aC + hw, yC + hh, z], [0, 0, -1], U);
    } else if (side === 'N') {
      const z = b.z1 + off;
      batch.quad([aC - hw, yC - hh, z], [aC + hw, yC - hh, z], [aC + hw, yC + hh, z], [aC - hw, yC + hh, z], [0, 0, 1], U);
    } else if (side === 'E') {
      const x = b.x1 + off;
      batch.quad([x, yC - hh, aC + hw], [x, yC - hh, aC - hw], [x, yC + hh, aC - hw], [x, yC + hh, aC + hw], [1, 0, 0], U);
    } else {
      const x = b.x0 - off;
      batch.quad([x, yC - hh, aC - hw], [x, yC - hh, aC + hw], [x, yC + hh, aC + hw], [x, yC + hh, aC - hw], [-1, 0, 0], U);
    }
  }

  // 1階の店舗ファサード・日除け・看板・シャッター・窓枠・庇（見た目専用）
  _buildFacadeDetails(b) {
    const r = this.rnd;
    const palettes = [
      [new THREE.Color(0.80, 0.16, 0.14), new THREE.Color(0.96, 0.94, 0.89)],
      [new THREE.Color(0.12, 0.50, 0.28), new THREE.Color(0.94, 0.93, 0.86)],
      [new THREE.Color(0.14, 0.34, 0.66), new THREE.Color(0.94, 0.95, 0.97)],
      [new THREE.Color(0.88, 0.54, 0.12), new THREE.Color(0.96, 0.94, 0.86)],
      [new THREE.Color(0.36, 0.22, 0.52), new THREE.Color(0.93, 0.90, 0.95)],
    ];
    const frameCol = new THREE.Color(0.76, 0.79, 0.83), frameD = new THREE.Color(0.34, 0.37, 0.42);
    const pipeCol = new THREE.Color(0.32, 0.35, 0.40);
    const pc = b.tint.clone().multiplyScalar(0.86);
    const glowWarm = new THREE.Color(2.2, 1.65, 0.95);

    // 階の切り替えし（コーニス）で立面に奥行きを出す
    for (let f = 1; f < b.floors; f++) {
      const y = f * FLOOR_H - 0.07;
      for (const sd of ['S', 'N', 'W', 'E']) {
        const a0 = sd === 'S' || sd === 'N' ? b.x0 - 0.12 : b.z0 + WALL_T;
        const a1 = sd === 'S' || sd === 'N' ? b.x1 + 0.12 : b.z1 - WALL_T;
        this._outBoxTo(this.propBatch, b, sd, a0, a1, y, y + 0.16, -0.02, 0.14, pc);
      }
    }
    // 1階窓の窓台とアルミ桟（窓に奥行きを出す）
    for (const sd of ['S', 'N', 'W', 'E']) {
      for (const seg of b.facade1[sd]) {
        if (seg.kind !== 'win') continue;
        const shop = b.style === 'shop';
        const sill = shop ? 0.35 : 1.0, head = shop ? 3.3 : 3.1;
        const aC = (seg.a0 + seg.a1) / 2;
        this._outBoxTo(this.propBatch, b, sd, seg.a0 - 0.02, seg.a1 + 0.02, sill - 0.08, sill + 0.02, 0, 0.13, frameCol);
        this._outBoxTo(this.propBatch, b, sd, aC - 0.035, aC + 0.035, sill, head, 0.01, 0.075, frameD);
        this._outBoxTo(this.propBatch, b, sd, seg.a0, seg.a1, head - 0.045, head + 0.02, 0.01, 0.075, frameD);
      }
    }

    // 建物ごとに面ごとへ店舗ファサード
    const order = ['S', 'N', 'E', 'W'];
    for (let si = 0; si < 4; si++) {
      const side = order[(si + b.id) % 4];
      const segs = b.facade1[side];
      if (!segs.length) continue;
      const blocked = (a) => {
        const fe = b.fireEscape;
        if (!fe || fe.side !== side) return false;
        return a > fe.start - 1.2 && a < fe.start + fe.len + 2.4;
      };
      // 1) 連続する1F窓 → 日除け＋看板
      let i = 0;
      while (i < segs.length) {
        if (segs[i].kind !== 'win') { i++; continue; }
        let j = i;
        while (j + 1 < segs.length && segs[j + 1].kind === 'win') j++;
        const runA0 = segs[i].a0, runA1 = segs[j].a1;
        const runLen = runA1 - runA0;
        const aC = (runA0 + runA1) / 2;
        const wantShop = b.style === 'shop' ? r() < 0.85 : r() < 0.32;
        if (wantShop && runLen >= 3.6 && !blocked(aC)) {
          const w = Math.min(runLen - 0.3, 6.8);
          const pal = palettes[(b.id + si * 2 + (r() * 2 | 0)) % palettes.length];
          this._addAwning(b, side, aC, w, pal, 3.0);
          const cell = (b.id * 3 + si * 5) % 8;
          const sw = Math.min(w * 0.78, 3.8), sh = 0.58;
          const yC = 3.64;
          this._outBoxTo(this.propBatch, b, side, aC - sw / 2 - 0.06, aC + sw / 2 + 0.06, yC - sh / 2 - 0.045, yC + sh / 2 + 0.045, 0, 0.08, frameD);
          this._addWallQuad(this.signBatch, b, side, aC, yC, sw, sh, cell, 0.095);
        }
        i = j + 1;
      }
      // 2) 1Fの壁面 → 閉まったシャッター＋小看板
      for (const seg of segs) {
        if (seg.kind !== 'wall') continue;
        const aC = (seg.a0 + seg.a1) / 2, wlen = seg.a1 - seg.a0;
        if (wlen < 1.7 || blocked(aC) || r() > 0.42) continue;
        const w = wlen - 0.4, h = 2.35;
        const cell = r() < 0.55 ? 8 : 9;
        this._outBoxTo(this.propBatch, b, side, aC - w / 2 - 0.06, aC + w / 2 + 0.06, 0.04, h + 0.06, 0, 0.035, frameD);
        this._addWallQuad(this.signBatch, b, side, aC, 0.05 + h / 2, w, h, cell, 0.05);
        const sw = Math.min(w, 2.5), sh = 0.44, yC = 2.78;
        const sCell = (b.id + (r() * 8 | 0)) % 8;
        this._outBoxTo(this.propBatch, b, side, aC - sw / 2 - 0.04, aC + sw / 2 + 0.04, yC - sh / 2 - 0.03, yC + sh / 2 + 0.03, 0, 0.06, frameD);
        this._addWallQuad(this.signBatch, b, side, aC, yC, sw, sh, sCell, 0.075);
        this._outBoxTo(this.glowBatch, b, side, aC - sw / 2, aC + sw / 2, 2.52, 2.545, 0.02, 0.1, glowWarm);
      }
      // 3) 入口の庇と照明
      if (side === b.entrance && b.door && !blocked(b.door.a)) {
        const aC = b.door.a;
        this._outBoxTo(this.propBatch, b, side, aC - 1.7, aC + 1.7, 2.86, 2.98, 0, 1.25, pc);
        this._outBoxTo(this.propBatch, b, side, aC - 1.7, aC + 1.7, 2.78, 2.86, 1.1, 1.25, frameD);
        this._outBoxTo(this.glowBatch, b, side, aC - 1.45, aC + 1.45, 2.815, 2.845, 0.25, 0.95, glowWarm);
      }
    }
    // 落水パイプ（縦の雨どい）
    for (let k = 0; k < 2; k++) {
      if (r() < 0.35 && k === 1) continue;
      const side = order[(b.id + k * 2 + 1) % 4];
      const alongX = side === 'S' || side === 'N';
      const lo = alongX ? b.x0 : b.z0, hi = alongX ? b.x1 : b.z1;
      const a = k === 0 ? lo + 0.35 : hi - 0.45;
      this._outBoxTo(this.propBatch, b, side, a, a + 0.1, 0.1, b.height - 0.25, 0.0, 0.09, pipeCol);
    }
  }

  // 縞模様の日除けオーニング（斜めに張り出す）
  _addAwning(b, side, aC, w, pal, yBase) {
    const stripes = Math.max(4, Math.round(w / 0.62));
    const sw = w / stripes;
    const depth = 1.0;
    for (let i = 0; i < stripes; i++) {
      const a0 = aC - w / 2 + i * sw, a1 = a0 + sw;
      const col = pal[i % 2];
      this._outBoxTo(this.propBatch, b, side, a0 + 0.012, a1 - 0.012, yBase - 0.09, yBase + 0.02, 0, depth * 0.55, col);
      this._outBoxTo(this.propBatch, b, side, a0 + 0.012, a1 - 0.012, yBase - 0.20, yBase - 0.08, depth * 0.52, depth, col);
      this._outBoxTo(this.propBatch, b, side, a0 + 0.012, a1 - 0.012, yBase - 0.44, yBase - 0.2, depth - 0.025, depth + 0.035, pal[(i + 1) % 2]);
    }
    this._outBoxTo(this.propBatch, b, side, aC - w / 2 - 0.04, aC + w / 2 + 0.04, yBase - 0.46, yBase - 0.40, depth - 0.035, depth + 0.05, new THREE.Color(0.3, 0.33, 0.38));
    this._outBoxTo(this.glowBatch, b, side, aC - w / 2 + 0.2, aC + w / 2 - 0.2, yBase - 0.12, yBase - 0.09, depth * 0.66, depth * 0.72, new THREE.Color(1.9, 1.45, 0.85));
  }

  _buildEntrance(b, side, a0, a1, wide) {
    const T = WALL_T, H = FLOOR_H, type = b.entType;
    const color = b.tint;
    const pool = b.pool || this.pConcrete;
    const headY = type === 'atrium' ? 3.3 : type === 'shutter' ? 2.5 : 2.7;
    const frame = this._newTile('frame', b);
    this._tilePart(frame, pool, ...this._sideBox(b, side, a0, a1, headY, H, 0, T), color);
    const am = (a0 + a1) / 2;
    b.door = { side, a: am, type };
    if (type === 'atrium') {
      // 吹き抜け：庇と照明
      const bx = this._sideBox(b, side, a0, a1, 3.3, 3.45, -1.6, 0);
      this.batch.box(...bx);
      return;
    }
    if (type === 'shutter') {
      const t = this._newTile('shutter', b);
      const bx = this._sideBox(b, side, a0 + 0.05, a1 - 0.05, 2.2, 2.5, T * 0.2, T * 0.8);
      this._addCollider(...bx, t, 'tile');
      const mesh = new THREE.Mesh(this.boxGeo, new THREE.MeshStandardMaterial({ map: shutterTexture(), roughness: 0.5, metalness: 0.6 }));
      mesh.scale.set(Math.abs(bx[3] - bx[0]), 0.3, Math.abs(bx[5] - bx[2]));
      mesh.position.set((bx[0] + bx[3]) / 2, 2.35, (bx[2] + bx[5]) / 2);
      mesh.castShadow = true; this.scene.add(mesh);
      t.parts.push({ mesh, col0: mesh.material.color.clone() });
      t.min.set(bx[0], 2.2, bx[2]); t.max.set(bx[3], 2.5, bx[5]); t.center.addVectors(t.min, t.max).multiplyScalar(0.5);
      // 巻き上げボックス
      const box2 = this._sideBox(b, side, a0, a1, 2.5, 2.7, -0.35, 0);
      this.batch.box(...box2);
      return;
    }
    // 自動ドア / ガラス扉
    const door = { b, side, type, open: 0, panels: [], broken: false, tiles: [] };
    const half = (a1 - a0) / 2;
    const glassMat = this._doorGlassMat || (this._doorGlassMat = new THREE.MeshBasicMaterial({ map: this.texGlass[0], color: new THREE.Color(0.7, 0.85, 1.0), transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
    const frameMat = this._doorFrameMat || (this._doorFrameMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.8, roughness: 0.3 }));
    for (let k = 0; k < 2; k++) {
      const p0 = k === 0 ? a0 : am, p1 = k === 0 ? am : a1;
      const bx = this._sideBox(b, side, p0 + 0.02, p1 - 0.02, 0, headY, T * 0.4, T * 0.6);
      const t = this._newTile('door', b);
      const col = this._addCollider(...bx, t, 'door');
      const pivot = new THREE.Group();
      const mesh = new THREE.Mesh(this.boxGeo, glassMat);
      mesh.renderOrder = 2;
      const sx = Math.abs(bx[3] - bx[0]), sz = Math.abs(bx[5] - bx[2]);
      mesh.scale.set(sx, headY, sz);
      const cx = (bx[0] + bx[3]) / 2, cz = (bx[2] + bx[5]) / 2;
      // ヒンジ位置（外側の端）
      const alongX = side === 'S' || side === 'N';
      const hingeA = k === 0 ? p0 : p1;
      if (type === 'glass') {
        if (alongX) { pivot.position.set(hingeA, 0, cz); mesh.position.set(cx - hingeA, headY / 2, 0); }
        else { pivot.position.set(cx, 0, hingeA); mesh.position.set(0, headY / 2, cz - hingeA); }
      } else {
        pivot.position.set(cx, 0, cz); mesh.position.set(0, headY / 2, 0);
      }
      // 金属フレーム
      const frameMesh = new THREE.Mesh(this.boxGeo, frameMat);
      frameMesh.scale.set(alongX ? 0.06 : sz * 1.3, headY, alongX ? sz * 1.3 : 0.06);
      frameMesh.position.copy(mesh.position);
      if (alongX) frameMesh.position.x += (k === 0 ? 1 : -1) * (sx / 2 - 0.03); else frameMesh.position.z += (k === 0 ? 1 : -1) * (sz / 2 - 0.03);
      pivot.add(mesh); pivot.add(frameMesh);
      this.scene.add(pivot);
      t.parts.push({ mesh: pivot });
      t.min.set(bx[0], 0, bx[2]); t.max.set(bx[3], headY, bx[5]); t.center.addVectors(t.min, t.max).multiplyScalar(0.5);
      door.panels.push({ pivot, col, k, base: pivot.position.clone(), alongX, half, tile: t });
      door.tiles.push(t);
      t.door = door;
    }
    const dc = this._sideBox(b, side, am, am, 0, 0, 0, 0);
    door.x = dc[0]; door.z = dc[2];
    this.doors.push(door);
    // 入口上の照明
    const lb = this._sideBox(b, side, am - 0.6, am + 0.6, headY - 0.05, headY, -0.4, -0.05);
    this.lightBatch.box(...lb);
  }

  _buildInterior(b) {
    const H = FLOOR_H, r = this.rnd;
    // 1階床
    this.batch.box(b.x0 + 0.1, -0.05, b.z0 + 0.1, b.x1 - 0.1, 0.02, b.z1 - 0.1);
    // 各階スラブ（階段穴付き）
    for (let k = 1; k <= b.floors; k++) {
      const col = b.stairX[(k - 1) % 2];
      const hole = [col[0] - 0.05, b.stairZ0 - 0.05, col[1] + 0.05, b.stairZ0 + b.stairLen + 0.05];
      const y0 = k * H - SLAB_T, y1 = k * H;
      const rects = [
        [b.x0, b.z0, hole[0], b.z1],
        [hole[2], b.z0, b.x1, b.z1],
        [hole[0], b.z0, hole[2], hole[1]],
        [hole[0], hole[3], hole[2], b.z1],
      ];
      for (const [x0, z0, x1, z1] of rects) {
        if (x1 - x0 < 0.01 || z1 - z0 < 0.01) continue;
        if (k === b.floors) this.roofBatch.box(x0, y0, z0, x1, y1, z1);
        else this.batch.box(x0, y0, z0, x1, y1, z1);
        this._addCollider(x0, y0, z0, x1, y1, z1, null, 'static');
      }
    }
    // 階段
    for (let k = 0; k < b.floors; k++) {
      const col = b.stairX[k % 2];
      const n = 10, run = b.stairLen / n, rise = H / n;
      for (let i = 0; i < n; i++) {
        const z0 = b.stairZ0 + i * run, z1 = z0 + run;
        const y1 = k * H + (i + 1) * rise;
        this.batch.box(col[0], k * H, z0, col[1], y1, z1);
        this._addCollider(col[0], k * H, z0, col[1], y1, z1, null, 'static');
      }
      // 手すり（見た目のみ）
      this.batch.box(col[1], k * H + 0.9, b.stairZ0, col[1] + 0.05, k * H + 1.0 + H * 0.0, b.stairZ0 + b.stairLen);
    }
    // 室内照明
    for (let f = 0; f < b.floors; f++) {
      const y = (f + 1) * H - SLAB_T - 0.04;
      const pts = [[b.cx + b.w * 0.22, b.cz - b.d * 0.22], [b.cx + b.w * 0.22, b.cz + b.d * 0.22], [b.cx - b.w * 0.05, b.cz + b.d * 0.25]];
      for (const [x, z] of pts) this.lightBatch.box(x - 0.7, y - 0.03, z - 0.25, x + 0.7, y + 0.01, z + 0.25);
      this.lightSpots.push({ x: b.cx + b.w * 0.15, y: f * H + 3.0, z: b.cz, b, f });
    }
    // 1階カウンター
    if (b.w >= 14 && b.d >= 14) {
      const t = this._newTile('cover', b);
      const x0 = b.x1 - 4.5, z0 = b.z1 - 3.5;
      this._tilePart(t, this.pConcrete, x0, 0, z0, x0 + 3, 1.1, z0 + 0.8, new THREE.Color(0.55, 0.42, 0.32));
    }
    // 上階の間仕切り・デスク
    for (let f = 1; f < b.floors; f++) {
      const y0 = f * H;
      if (b.w >= 16 && b.d >= 15) {
        const zP = b.z1 - 4;
        const segs = [[b.x0 + 6.5, b.cx - 1.2], [b.cx + 1.2, b.x1 - 0.6]];
        for (const [sa, sb] of segs) {
          const n = Math.max(1, Math.round((sb - sa) / 2));
          const tw = (sb - sa) / n;
          for (let i = 0; i < n; i++) {
            const t = this._newTile('partition', b);
            this._tilePart(t, this.pConcrete, sa + i * tw, y0, zP - 0.08, sa + (i + 1) * tw, y0 + H - SLAB_T, zP + 0.08, new THREE.Color(0.85, 0.86, 0.9));
          }
        }
      }
      // デスク（遮蔽）
      if (r() < 0.8) {
        const t = this._newTile('cover', b);
        const dx = b.cx + 1 + r() * 2, dz = b.cz - 2 + r() * 2;
        this._tilePart(t, this.pConcrete, dx, y0, dz, dx + 2.2, y0 + 0.9, dz + 0.9, new THREE.Color(0.4, 0.42, 0.5));
      }
    }
    // 屋上設備（室外機：ファンとルーバー付き）
    const top = b.height;
    const nAc = 1 + (r() * 3 | 0);
    for (let i = 0; i < nAc; i++) {
      const t = this._newTile('ac', b);
      const x = b.x0 + 6 + r() * Math.max(1, b.w - 9), z = b.z0 + 2 + r() * Math.max(1, b.d - 5);
      this._tilePart(t, this.pConcrete, x, top, z, x + 1.6, top + 1.2, z + 1.2, new THREE.Color(0.84, 0.87, 0.90));
      // 上面のファングリル（見た目・当たり判定なし）
      this._tilePart(t, this.pMetalCyl, x + 0.45, top + 1.2, z + 0.3, x + 1.15, top + 1.25, z + 1.0, new THREE.Color(0.17, 0.19, 0.23), false);
      // 前面のルーバー
      this._tilePart(t, this.pConcrete, x + 0.14, top + 0.22, z + 1.205, x + 1.46, top + 1.0, z + 1.235, new THREE.Color(0.25, 0.28, 0.32), false);
      this._tilePart(t, this.pConcrete, x + 0.14, top + 0.22, z - 0.235, x + 1.46, top + 1.0, z - 0.205, new THREE.Color(0.25, 0.28, 0.32), false);
    }
    this._addRoofDetails(b);
  }

  // 屋上の手すり・給水タンク・換気塔など（見た目のみ・当たり判定なし）
  _addRoofDetails(b) {
    const top = b.height, r = this.rnd;
    const rail = new THREE.Color(0.52, 0.56, 0.6), railD = new THREE.Color(0.36, 0.39, 0.43);
    const pc = b.tint.clone().multiplyScalar(0.72);
    const inset = 0.42, rh = 1.0;
    const x0 = b.x0 + inset, x1 = b.x1 - inset, z0 = b.z0 + inset, z1 = b.z1 - inset;
    // 手すり（上段・中段・支柱）
    const railBox = (ax, az, bx, bz, y0, y1, th, col) => this.propBatch.boxC(Math.min(ax, bx) - th, top + y0, Math.min(az, bz) - th, Math.max(ax, bx) + th, top + y1, Math.max(az, bz) + th, col, 0.5);
    const edges = [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1]];
    for (const [ax, az, bx, bz] of edges) {
      railBox(ax, az, bx, bz, rh - 0.05, rh, 0.025, rail);
      railBox(ax, az, bx, bz, rh * 0.5 - 0.02, rh * 0.5 + 0.01, 0.018, railD);
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 2.2));
      for (let i = 0; i <= n; i++) {
        const t = i / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
        this.propBatch.boxC(px - 0.028, top, pz - 0.028, px + 0.028, top + rh, pz + 0.028, railD, 0.5);
      }
    }
    // 給水タンク（2F以上の広い屋上）
    if (b.floors >= 2 && b.w >= 14 && b.d >= 13 && r() < 0.72) {
      const tx = b.x1 - 4.2, tz = b.z1 - 4.4;
      // 架台
      for (const [ox, oz] of [[-1.0, -1.0], [1.0, -1.0], [-1.0, 1.0], [1.0, 1.0]]) {
        this.propBatch.boxC(tx + ox - 0.12, top, tz + oz - 0.12, tx + ox + 0.12, top + 0.8, tz + oz + 0.12, railD, 0.5);
      }
      this.propBatch.boxC(tx - 1.3, top + 0.78, tz - 1.3, tx + 1.3, top + 0.92, tz + 1.3, pc, 0.5);
      const m = new THREE.Matrix4().makeScale(1.35, 2.0, 1.35).setPosition(tx, top + 1.92, tz);
      this.pTank.add(m, new THREE.Color(0.92, 0.94, 0.97), 0);
      // タンク上部の点検口
      this.propBatch.boxC(tx - 0.35, top + 2.9, tz - 0.35, tx + 0.35, top + 3.1, tz + 0.35, railD, 0.5);
    }
    // 換気塔・配管
    const nVent = 2 + (r() * 2 | 0);
    for (let i = 0; i < nVent; i++) {
      const vx = b.x0 + 2.5 + r() * Math.max(1, b.w - 5), vz = b.z0 + 2.5 + r() * Math.max(1, b.d - 5);
      const hh = 0.55 + r() * 0.5;
      const m = new THREE.Matrix4().makeScale(0.2, hh, 0.2).setPosition(vx, top + hh / 2, vz);
      this.pMetalCyl.add(m, new THREE.Color(0.62, 0.66, 0.7), 0);
      this.propBatch.boxC(vx - 0.28, top + hh, vz - 0.28, vx + 0.28, top + hh + 0.08, vz + 0.28, railD, 0.5);
    }
    // アンテナ（高層のみ・ランダム）
    if (b.floors >= 3 && r() < 0.6) {
      const ax = b.x0 + 2.2, az = b.z0 + 2.2;
      this.propBatch.boxC(ax - 0.04, top, az - 0.04, ax + 0.04, top + 3.2, az + 0.04, railD, 0.5);
      this.propBatch.boxC(ax - 0.7, top + 2.5, az - 0.03, ax + 0.7, top + 2.56, az + 0.03, railD, 0.5);
      this.propBatch.boxC(ax - 0.5, top + 2.9, az - 0.03, ax + 0.5, top + 2.96, az + 0.03, railD, 0.5);
    }
    // 屋上のダクト・配管（低い箱、歩行の邪魔をしない高さ）
    if (b.w >= 12 && b.d >= 11) {
      const nP = 1 + (r() * 2 | 0);
      for (let i = 0; i < nP; i++) {
        const px = b.x0 + 2 + r() * Math.max(1, b.w - 7), pz = b.z0 + 1.4 + (i === 0 ? 0 : b.d - 3.4);
        this.propBatch.boxC(px, top, pz, px + 2.6 + r() * 2, top + 0.28, pz + 0.3, new THREE.Color(0.55, 0.58, 0.63), 0.5);
      }
    }
    // 避雷針と赤い航空障害灯（3F以上）
    if (b.floors >= 3) {
      const lx = b.x1 - 1.5, lz = b.z0 + 1.5;
      this.propBatch.boxC(lx - 0.045, top, lz - 0.045, lx + 0.045, top + 4.0, lz + 0.045, railD, 0.5);
      this.glowBatch.boxC(lx - 0.07, top + 4.0, lz - 0.07, lx + 0.07, top + 4.15, lz + 0.07, new THREE.Color(2.6, 0.3, 0.2), 0.5);
    }
    // 屋上換気フード
    if (r() < 0.55) {
      const hx = b.cx + (r() - 0.5) * Math.max(1, b.w - 7), hz = b.cz + (r() - 0.5) * Math.max(1, b.d - 7);
      this.pMetalCyl.add(new THREE.Matrix4().makeScale(0.28, 0.5, 0.28).setPosition(hx, top + 0.25, hz), new THREE.Color(0.56, 0.6, 0.65), 0);
      this.propBatch.boxC(hx - 0.4, top + 0.5, hz - 0.4, hx + 0.4, top + 0.58, hz + 0.4, railD, 0.5);
    }
  }

  // ---- 屋外 ----
  _buildPlaza() {
    const r = this.rnd;
    // 噴水の縁（遮蔽）
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2;
      const x = Math.cos(a) * 4.5, z = Math.sin(a) * 4.5;
      const t = this._newTile('cover', null);
      this._tilePart(t, this.pConcrete, x - 0.9, 0, z - 0.9, x + 0.9, 0.8, z + 0.9, new THREE.Color(0.8, 0.78, 0.72));
    }
    const t = this._newTile('pillar', null);
    this._tilePart(t, this.pConcrete, -0.7, 0, -0.7, 0.7, 5.5, 0.7, new THREE.Color(0.9, 0.88, 0.85));
    // ベンチ
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + 0.3;
      const x = Math.cos(a) * 10, z = Math.sin(a) * 10;
      const tb = this._newTile('cover', null);
      this._tilePart(tb, this.pConcrete, x - 1, 0, z - 0.4, x + 1, 0.55, z + 0.4, new THREE.Color(0.5, 0.38, 0.28));
    }
    // 広場の大型遮蔽ブロック
    for (const [x, z] of [[-11, -11], [11, -11], [-11, 11], [11, 11]]) {
      const tb = this._newTile('cover', null);
      this._tilePart(tb, this.pConcrete, x - 1.5, 0, z - 0.4, x + 1.5, 1.4, z + 0.4, new THREE.Color(0.7, 0.7, 0.66));
    }
    void r;
  }

  _buildStreetProps() {
    const r = this.rnd;
    const carColors = [0xc0392b, 0x2c3e50, 0xecf0f1, 0x1f6fbf, 0x777777, 0xf1c40f, 0x16a085, 0x222222];
    // 車
    for (const rd of ROADS) for (const m of MIDS) for (const horiz of [true, false]) {
      if (r() > 0.42) continue;
      const along = m + (r() - 0.5) * 16;
      const lane = (r() < 0.5 ? -1 : 1) * 2.6;
      const x = horiz ? along : rd + lane, z = horiz ? rd + lane : along;
      this._addCar(x, z, horiz, new THREE.Color(carColors[(r() * carColors.length) | 0]));
    }
    // 遮蔽ブロック（ジャージーバリア）
    for (const rd of ROADS) for (const m of MIDS) for (const horiz of [true, false]) {
      if (r() > 0.32) continue;
      const along = m + (r() - 0.5) * 18;
      const lane = (r() < 0.5 ? -1 : 1) * (2.2 + r() * 1.2);
      const x = horiz ? along : rd + lane, z = horiz ? rd + lane : along;
      const t = this._newTile('cover', null);
      const hl = 1.3, hw = 0.35;
      if (horiz) this._tilePart(t, this.pConcrete, x - hl, 0, z - hw, x + hl, 1.05, z + hw, new THREE.Color(0.85, 0.82, 0.7));
      else this._tilePart(t, this.pConcrete, x - hw, 0, z - hl, x + hw, 1.05, z + hl, new THREE.Color(0.85, 0.82, 0.7));
    }
    // 街灯
    for (const cx of MIDS) for (const cz of MIDS) {
      const corners = r() < 0.5 ? [[-1, -1], [1, 1]] : [[1, -1], [-1, 1]];
      for (const [sx, sz] of corners) this._addLamp(cx + sx * 14.4, cz + sz * 14.4);
    }
    this._buildStreetDetails();
  }

  // 信号機・ガードレール・街路樹・自販機・ボラード・マンホール等（見た目のみ）
  _buildStreetDetails() {
    const r = this.rnd;
    const sigPole = new THREE.Color(0.3, 0.33, 0.38), sigBody = new THREE.Color(0.1, 0.11, 0.13);
    const cRed = new THREE.Color(2.8, 0.28, 0.16), cRedOff = new THREE.Color(0.28, 0.07, 0.06);
    const cAmbOff = new THREE.Color(0.3, 0.2, 0.04), cAmbOn = new THREE.Color(2.6, 1.5, 0.12);
    const cGrn = new THREE.Color(0.2, 2.4, 0.95), cGrnOff = new THREE.Color(0.05, 0.26, 0.13);

    // ---- 交差点の信号機（支柱・腕は円柱、筐体＋背板、灯火は円形ディスク＋フード） ----
    for (const rx of ROADS) for (const rz of ROADS) {
      const litGreen = r() < 0.5;
      for (const [sx, sz] of [[1, 1], [-1, -1]]) {
        const px = rx + sx * 6.6, pz = rz + sz * 6.6;
        // 支柱
        this.pPole.add(new THREE.Matrix4().makeScale(0.15, 5.6, 0.15).setPosition(px, 2.8, pz), new THREE.Color(0.85, 0.88, 0.92), 0);
        // 腕（交差点中心へ伸ばす）
        const armLen = 3.4;
        const am = new THREE.Matrix4().makeRotationZ(Math.PI / 2); am.scale(_v.set(0.07, armLen, 0.07)); am.setPosition(px - sx * armLen / 2, 5.34, pz);
        this.pPole.add(am, new THREE.Color(0.85, 0.88, 0.92), 0);
        // 横型3灯の筐体＋背板
        const bx0 = sx > 0 ? px - 3.7 : px + 1.2;
        const bcx = bx0 + 1.25;
        this.pSignalBody.add(new THREE.Matrix4().makeScale(2.5, 0.5, 0.34).setPosition(bcx, 5.02, pz), null, 0);
        this.pSignalPlate.add(new THREE.Matrix4().makeScale(2.9, 0.82, 0.05).setPosition(bcx, 5.02, pz), null, 0);
        for (let i = 0; i < 3; i++) {
          const lx = bx0 + 0.45 + i * 0.8;
          const col = i === 0 ? (litGreen ? cRedOff : cRed) : i === 1 ? cAmbOff : (litGreen ? cGrn : cGrnOff);
          for (const face of [1, -1]) {
            const lm = new THREE.Matrix4().makeRotationY(face > 0 ? 0 : Math.PI);
            lm.scale(_v.set(0.27, 0.27, 1)); lm.setPosition(lx, 5.02, pz + face * 0.176);
            this.pLampDisc.add(lm, col, 0);
            const vm = new THREE.Matrix4().makeRotationY(face > 0 ? 0 : Math.PI);
            vm.scale(_v.set(0.31, 0.31, 0.2)); vm.setPosition(lx, 5.02, pz + face * 0.27);
            this.pVisor.add(vm, null, 0);
          }
        }
      }
      // 歩行者用のボラード（交差点角）
      for (const [sx, sz] of [[1, -1], [-1, 1], [1, 1], [-1, -1]]) {
        for (const o of [8.6, 9.6]) {
          const bxp = rx + sx * o, bzp = rz + sz * 8.8;
          this.propBatch.boxC(bxp - 0.08, 0, bzp - 0.08, bxp + 0.08, 0.78, bzp + 0.08, new THREE.Color(0.78, 0.72, 0.3), 0.5);
          this.propBatch.boxC(bxp - 0.09, 0.62, bzp - 0.09, bxp + 0.09, 0.7, bzp + 0.09, new THREE.Color(0.9, 0.9, 0.88), 0.5);
        }
      }
    }

    // ---- マンホール・排水溝（円柱プール） ----
    // 路面標示側のマンホール（manholesMark）や同じプールの他マンホールと中心が近すぎる場合は、
    // 道に沿って少しずつずらし、全ペアの中心間距離が1.6m以上になるようにする。
    this.manholesProp = [];
    const nearManhole = (x, z) => {
      for (const q of this.manholesMark || []) if (Math.hypot(q.x - x, q.z - z) < 1.6) return true;
      for (const q of this.manholesProp) if (Math.hypot(q.x - x, q.z - z) < 1.6) return true;
      return false;
    };
    for (const rd of ROADS) for (const m of MIDS) {
      for (const horiz of [true, false]) {
        let x = horiz ? m + (r() - 0.5) * 9 : rd + (r() - 0.5) * 3.5;
        let z = horiz ? rd + (r() - 0.5) * 3.5 : m + (r() - 0.5) * 9;
        for (let t = 0; t < 6 && nearManhole(x, z); t++) {
          const sgn = t % 2 === 0 ? 1 : -1, step = 1.0 * Math.ceil((t + 1) / 2);
          if (horiz) x += sgn * step; else z += sgn * step;
        }
        const mm = new THREE.Matrix4().makeScale(0.44, 0.035, 0.44).setPosition(x, 0.018, z);
        this.pMetalCyl.add(mm, new THREE.Color(0.3, 0.32, 0.35), 0);
        const ring = new THREE.Matrix4().makeScale(0.52, 0.02, 0.52).setPosition(x, 0.012, z);
        this.pMetalCyl.add(ring, new THREE.Color(0.18, 0.19, 0.21), 0);
        this.manholesProp.push({ x: +x.toFixed(3), z: +z.toFixed(3), r: 0.52, kind: 'prop' });
      }
    }

    // ---- ガードレール・街路樹・自販機・ベンチ ----
    const railC = new THREE.Color(0.82, 0.84, 0.86), railPost = new THREE.Color(0.55, 0.58, 0.62);
    const inEscape = (b, x, z) => {
      const fe = b.fireEscape; if (!fe) return false;
      const o0 = fe.wallC + fe.outSgn * 0.1, o1 = fe.wallC + fe.outSgn * 3.8;
      const a0 = Math.min(fe.start - 1.2, fe.start + fe.len + 2.6), a1 = Math.max(fe.start - 1.2, fe.start + fe.len + 2.6);
      if (fe.alongX) return x > a0 && x < a1 && z > Math.min(o0, o1) && z < Math.max(o0, o1);
      return z > a0 && z < a1 && x > Math.min(o0, o1) && x < Math.max(o0, o1);
    };
    const spotFree = (x, z, pad = 0.6) => {
      if (Math.abs(x) > 104 || Math.abs(z) > 104) return false;
      for (const b of this.buildings) {
        if (x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad) return false;
        if (inEscape(b, x, z)) return false;
        if (b.doorPos && Math.hypot(x - b.doorPos.x, z - b.doorPos.z) < 3.2) return false;
      }
      return true;
    };
    const gMat = (sx, sy, sz, x, y, z, ry = 0) => {
      const mm = new THREE.Matrix4();
      if (ry) mm.makeRotationY(ry);
      mm.scale(_v.set(sx, sy, sz)); mm.setPosition(x, y, z);
      return mm;
    };
    const leafCols = [new THREE.Color(0.2, 0.36, 0.16), new THREE.Color(0.24, 0.42, 0.18), new THREE.Color(0.28, 0.46, 0.2), new THREE.Color(0.18, 0.32, 0.16), new THREE.Color(0.34, 0.44, 0.2)];
    const addTree = (x, z) => {
      const h = 2.3 + r() * 1.1;
      const trunk = this.pTrunk.add(gMat(0.13, h, 0.13, x, h / 2, z), null, 0);
      // 根元の土（植樹枡）
      this.propBatch.boxC(x - 0.55, 0.005, z - 0.55, x + 0.55, 0.03, z + 0.55, new THREE.Color(0.22, 0.18, 0.14), 0.5);
      const n = 3 + (r() * 2 | 0);
      const leaves = [];
      for (let k = 0; k < n; k++) {
        const sc = 0.9 + r() * 0.7;
        const ox = (r() - 0.5) * 1.1, oz = (r() - 0.5) * 1.1, oy = h + 0.45 + r() * 0.75;
        leaves.push(this.pLeaf.add(gMat(sc, sc * 0.86, sc, x + ox, oy, z + oz, r() * 3), leafCols[(r() * leafCols.length) | 0], 0));
      }
      // 樹木LOD（ez-tree由来のリアルな樹）用の配置情報。素材が読めなければ上の手続きの木のまま
      this.treeSpots.push({ x, z, h, trunk, leaves, hgt: 5.6 + r() * 1.6, rot: r() * Math.PI * 2, tint: 0.82 + r() * 0.3 });
    };
    const addRail = (ax, az, bx, bz) => {
      // Wビーム型ガードレール：波板のビーム（1本）＋支柱
      const len = Math.hypot(bx - ax, bz - az);
      const alongX = Math.abs(bx - ax) >= Math.abs(bz - az);
      const cx = (ax + bx) / 2, cz = (az + bz) / 2;
      const rm = new THREE.Matrix4().makeRotationY(alongX ? 0 : Math.PI / 2);
      rm.scale(_v.set(len, 1, 1)); rm.setPosition(cx, 0, cz);
      this.pRailBeam.add(rm, new THREE.Color(0.86 + r() * 0.1, 0.88 + r() * 0.08, 0.9 + r() * 0.06), 0);
      const n = Math.max(1, Math.round(len / 1.9));
      for (let i = 0; i <= n; i++) {
        const t = i / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
        const pm = new THREE.Matrix4().makeScale(0.048, 0.9, 0.048).setPosition(px, 0.45, pz);
        this.pRailPost.add(pm, null, 0);
      }
      void alongX;
    };
    // 歩道の縁に沿って配置（中央分離付近の歩道端）
    for (const cx of MIDS) for (const cz of MIDS) {
      if (cx === 0 && cz === 0) continue;
      const edges = [
        [cx - 14.2, cz, 'z'], [cx + 14.2, cz, 'z'], [cx, cz - 14.2, 'x'], [cx, cz + 14.2, 'x'],
      ];
      for (const [ex, ez, axis] of edges) {
        for (const t of [-10.5, -3.5, 3.5, 10.5]) {
          const x = axis === 'z' ? ex : ex + t;
          const z = axis === 'z' ? ez + t : ez;
          const roll = r();
          if (axis === 'z') {
            // 街路樹は缋まりで植える
            if (roll < 0.34 && spotFree(x, z, 0.85)) addTree(x, z);
            // ガードレールは車道側の一部区間に設置
            else if (roll < 0.52 && spotFree(x, z + 1.2, 0.5)) addRail(x, z - 1.6, x, z + 1.6);
          } else {
            if (roll < 0.34 && spotFree(x, z, 0.85)) addTree(x, z);
            else if (roll < 0.52 && spotFree(x + 1.2, z, 0.5)) addRail(x - 1.6, z, x + 1.6, z);
          }
        }
      }
    }
    // 自販機（店舗ビルの壁際）
    const vendCols = [new THREE.Color(0.72, 0.14, 0.12), new THREE.Color(0.86, 0.87, 0.9), new THREE.Color(0.14, 0.32, 0.62), new THREE.Color(0.14, 0.5, 0.3)];
    for (const b of this.buildings) {
      if (b.style !== 'shop' || !b.door) continue;
      const d = b.door, off = d.a + 4.6;
      let vx, vz, alongX;
      if (d.side === 'S') { vx = off; vz = b.z0 - 0.42; alongX = true; }
      else if (d.side === 'N') { vx = off; vz = b.z1 + 0.42; alongX = true; }
      else { vx = b.x1 + 0.42; vz = off; alongX = false; }
      const within = alongX ? (vx > b.x0 + 1 && vx < b.x1 - 1) : (vz > b.z0 + 1 && vz < b.z1 - 1);
      if (!within) continue;
      const body = vendCols[(r() * vendCols.length) | 0];
      if (alongX) {
        this.propBatch.boxC(vx - 0.52, 0, vz - 0.38, vx + 0.52, 1.86, vz + 0.38, body, 0.5);
        const gz = vz > b.z0 ? vz + 0.38 : vz - 0.38;
        const sf = gz > vz ? 0.02 : -0.02;
        this.glowBatch.boxC(vx - 0.42, 0.95, Math.min(gz, gz + sf) - 0.01, vx + 0.42, 1.7, Math.max(gz, gz + sf) + 0.01, gz > vz ? new THREE.Color(1.3, 1.35, 1.25) : new THREE.Color(1.3, 1.35, 1.25), 0.5);
      } else {
        this.propBatch.boxC(vx - 0.38, 0, vz - 0.52, vx + 0.38, 1.86, vz + 0.52, body, 0.5);
        const gx = vx > b.x1 ? vx + 0.38 : vx - 0.38;
        const sf = gx > vx ? 0.02 : -0.02;
        this.glowBatch.boxC(Math.min(gx, gx + sf) - 0.01, 0.95, vz - 0.42, Math.max(gx, gx + sf) + 0.01, 1.7, vz + 0.42, new THREE.Color(1.3, 1.35, 1.25), 0.5);
      }
    }
    // 広場まわりのベンチ（見た目）
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2 + 0.2;
      const bx = Math.cos(a) * 7.4, bz = Math.sin(a) * 7.4;
      const wood = new THREE.Color(0.42, 0.3, 0.2), leg = new THREE.Color(0.2, 0.21, 0.23);
      this.propBatch.boxC(bx - 0.9, 0.4, bz - 0.24, bx + 0.9, 0.48, bz + 0.24, wood, 0.5);
      this.propBatch.boxC(bx - 0.9, 0.48, bz + 0.17, bx + 0.9, 0.86, bz + 0.23, wood, 0.5);
      for (const sx of [-0.75, 0.75]) this.propBatch.boxC(bx + sx - 0.05, 0, bz - 0.22, bx + sx + 0.05, 0.4, bz + 0.22, leg, 0.5);
    }

    // ---- 電柱と架線（日本の市街地のシルエット） ----
    const poleD = new THREE.Color(0.18, 0.20, 0.24), insCol = new THREE.Color(0.86, 0.88, 0.90);
    const wireVerts = [];
    const poleAt = (x, z, armAlongZ) => {
      this.pPole.add(new THREE.Matrix4().makeScale(0.26, 8.4, 0.26).setPosition(x, 4.2, z), null, 0);
      this._addCollider(x - 0.14, 0, z - 0.14, x + 0.14, 8.4, z + 0.14, null, 'static');
      if (armAlongZ) {
        this.propBatch.boxC(x - 0.055, 7.75, z - 0.9, x + 0.055, 7.87, z + 0.9, poleD, 0.5);
        this.propBatch.boxC(x - 0.05, 7.25, z - 0.68, x + 0.05, 7.35, z + 0.68, poleD, 0.5);
        for (const off of [-0.75, 0, 0.75]) this.propBatch.boxC(x - 0.04, 7.87, z + off - 0.04, x + 0.04, 7.99, z + off + 0.04, insCol, 0.5);
        if (r() < 0.5) this.pMetalCyl.add(new THREE.Matrix4().makeScale(0.22, 0.58, 0.22).setPosition(x + 0.3, 6.55, z + 0.1), new THREE.Color(0.42, 0.46, 0.5), 0);
      } else {
        this.propBatch.boxC(x - 0.9, 7.75, z - 0.055, x + 0.9, 7.87, z + 0.055, poleD, 0.5);
        this.propBatch.boxC(x - 0.68, 7.25, z - 0.05, x + 0.68, 7.35, z + 0.05, poleD, 0.5);
        for (const off of [-0.75, 0, 0.75]) this.propBatch.boxC(x + off - 0.04, 7.87, z - 0.04, x + off + 0.04, 7.99, z + 0.04, insCol, 0.5);
        if (r() < 0.5) this.pMetalCyl.add(new THREE.Matrix4().makeScale(0.22, 0.58, 0.22).setPosition(x + 0.1, 6.55, z + 0.3), new THREE.Color(0.42, 0.46, 0.5), 0);
      }
      return { x, z };
    };
    const runWires = (pts) => {
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], c = pts[i + 1];
        if (Math.hypot(a.x - c.x, a.z - c.z) > 44) continue;
        for (const [h, off] of [[7.96, 0], [7.56, -0.62], [7.56, 0.62]]) {
          const dx = c.x - a.x, dz = c.z - a.z, len = Math.hypot(dx, dz) || 1;
          const nx = -dz / len * off, nz = dx / len * off;
          const ax = a.x + nx, az = a.z + nz, cx = c.x + nx, cz = c.z + nz;
          wireVerts.push(ax, h, az, (ax + cx) / 2, h - 0.36, (az + cz) / 2, (ax + cx) / 2, h - 0.36, (az + cz) / 2, cx, h, cz);
        }
      }
    };
    const poleSpotFree = (x, z) => {
      if (Math.abs(x) > 102 || Math.abs(z) > 102) return false;
      for (const bb of this.buildings) {
        if (x > bb.x0 - 1.0 && x < bb.x1 + 1.0 && z > bb.z0 - 1.0 && z < bb.z1 + 1.0) return false;
        const fe = bb.fireEscape;
        if (fe) {
          const o0 = fe.wallC + fe.outSgn * 0.0, o1 = fe.wallC + fe.outSgn * 3.9;
          const a0 = Math.min(fe.start - 1.0, fe.start + fe.len + 2.6), a1 = Math.max(fe.start - 1.0, fe.start + fe.len + 2.6);
          if (fe.alongX) { if (x > a0 && x < a1 && z > Math.min(o0, o1) && z < Math.max(o0, o1)) return false; }
          else { if (z > a0 && z < a1 && x > Math.min(o0, o1) && x < Math.max(o0, o1)) return false; }
        }
      }
      return true;
    };
    for (const rd of ROADS) {
      for (const horiz of [true, false]) {
        for (const sideSgn of [-1, 1]) {
          const pts = [];
          for (let c = -96; c <= 96; c += 32) {
            if (ROADS.some(rr => Math.abs(c - rr) < 9)) continue;
            const along = c + (r() - 0.5) * 6;
            const off = sideSgn * (5.72 + r() * 0.14);
            const x = horiz ? along : rd + off, z = horiz ? rd + off : along;
            if (!poleSpotFree(x, z)) continue;
            pts.push(poleAt(x, z, horiz));
          }
          runWires(pts);
        }
      }
    }
    if (wireVerts.length) {
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(wireVerts, 3));
      const wl = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x232830, transparent: true, opacity: 0.7 }));
      wl.frustumCulled = false;
      this.scene.add(wl);
    }
  }

  _addCar(x, z, horiz, color) {
    const t = this._newTile('car', null);
    const L = 4.3, W = 1.8;
    const hx = horiz ? L / 2 : W / 2, hz = horiz ? W / 2 : L / 2;
    const ry = horiz ? 0 : Math.PI / 2;
    // 車体（押し出し成形）と窓ガラス
    const m = new THREE.Matrix4().makeRotationY(ry); m.setPosition(x, 0, z);
    this._pushPart(t, this.pCar, this.pCar.add(m, color, 0));
    this._pushPart(t, this.pCarGlass, this.pCarGlass.add(m, null, 0));
    this._addCollider(x - hx, 0, z - hz, x + hx, 1.5, z + hz, t, 'tile');
    // 車輪（タイヤ＋ホイール）
    for (const [ox, oz] of [[1.36, 0.79], [1.36, -0.79], [-1.36, 0.79], [-1.36, -0.79]]) {
      const wx = x + (horiz ? ox : oz), wz = z + (horiz ? oz : -ox);
      const mw = new THREE.Matrix4().makeRotationY(ry); mw.setPosition(wx, 0.33, wz);
      this._pushPart(t, this.pWheel, this.pWheel.add(mw, null, 0));
    }
    // ライト（前照灯・尾灯）
    const hl = new THREE.Color(1.9, 1.8, 1.5), tl = new THREE.Color(1.9, 0.18, 0.12);
    for (const sgn of [-1, 1]) for (const back of [0, 1]) {
      const along = (back ? -1 : 1) * (L / 2 - 0.01), side = sgn * 0.58;
      const lx = horiz ? x + along : x + side, lz = horiz ? z + side : z + along;
      const lm = new THREE.Matrix4().makeScale(horiz ? 0.05 : 0.30, 0.11, horiz ? 0.30 : 0.05).setPosition(lx, back ? 0.84 : 0.78, lz);
      this._pushPart(t, this.pLight, this.pLight.add(lm, back ? tl : hl, 0));
    }
    t.min.set(x - hx, 0, z - hz); t.max.set(x + hx, 1.52, z + hz); t.center.addVectors(t.min, t.max).multiplyScalar(0.5);
    t.color = color ? color.clone() : null;
  }

  _addLamp(x, z) {
    const t = this._newTile('lamp', null);
    const top = 5.6;
    // 支柱＋台座
    this._pushPart(t, this.pPole, this.pPole.add(new THREE.Matrix4().makeScale(0.1, top, 0.1).setPosition(x, top / 2, z), null, 0));
    this._pushPart(t, this.pPole, this.pPole.add(new THREE.Matrix4().makeScale(0.23, 0.32, 0.23).setPosition(x, 0.16, z), null, 0));
    this._addCollider(x - 0.14, 0, z - 0.14, x + 0.14, top, z + 0.14, t, 'tile');
    // 曲がったアーチ腕＋LED灯体（道路側＝近い街区の中心へ向ける）
    let cxm = MIDS[0], czm = MIDS[0];
    for (const m of MIDS) { if (Math.abs(m - x) < Math.abs(cxm - x)) cxm = m; if (Math.abs(m - z) < Math.abs(czm - z)) czm = m; }
    const yaw = Math.atan2(cxm - x, czm - z);
    const am = new THREE.Matrix4().makeRotationY(yaw); am.setPosition(x, top - 0.02, z);
    this._pushPart(t, this.pLampArm, this.pLampArm.add(am, null, 0));
    // 発光面（LEDレンズ）
    const lp = new THREE.Vector3(1.07, 0.85, 0).applyMatrix4(am);
    const lm = new THREE.Matrix4().makeRotationY(yaw); lm.scale(_v.set(0.46, 0.05, 0.17)); lm.setPosition(lp.x, top - 0.02 + 0.80, lp.z);
    this._pushPart(t, this.pLight, this.pLight.add(lm, new THREE.Color(2.2, 1.9, 1.35), 0));
    // 足元の光だまり（夜の演出）
    const m3 = new THREE.Matrix4().makeScale(12, 1, 12).setPosition(lp.x, 0.04, lp.z);
    this._pushPart(t, this.pGlow, this.pGlow.add(m3, new THREE.Color(1, 1, 1), 0));
    t.min.set(x - 0.15, 0, z - 0.15); t.max.set(x + 0.15, top + 0.9, z + 0.15); t.center.set(x, top / 2, z);
    t.color = new THREE.Color(0.25, 0.27, 0.3);
    this.lamps.push({ x, z, tile: t, lit: lp.clone() });
  }

  // 遠景：3層のビル群シルエット＋ランドマークタワー（箱庭感をなくす）
  _buildSkyline() {
    const r = this.rnd;
    const { map, emissive } = skylineTextures();
    // 昼は窓明かり完全にゼロ。夕方・霧は控えめ、夜だけ灯す
    const emiI = this.env === 'night' ? 1.35 : this.env === 'fog' ? 0.5 : this.env === 'dusk' ? 0.42 : 0.0;
    const mat = new THREE.MeshLambertMaterial({ map, emissive: new THREE.Color(1, 1, 1), emissiveMap: emissive, emissiveIntensity: emiI });
    this.skylineMat = mat;
    this.skylineEmiBase = emiI;
    this.skylineEmiMap = emissive;
    const river = this.layout === 'river';
    const nA = river ? 60 : 112, nB = river ? 64 : 124, nC = river ? 42 : 92;
    const roofBatch = new BoxBatch();
    const roofCol = new THREE.Color(0.42, 0.48, 0.58);
    // 近景リング（142〜188m）：窓のある中層ビル
    const bbA = new BoxBatch();
    const antBatch = new BoxBatch(true);
    const addRoofStuff = (x, z, w, d, h) => {
      roofBatch.boxC(x - w / 2 - 0.2, h, z - d / 2 - 0.2, x + w / 2 + 0.2, h + 0.5, z + d / 2 + 0.2, roofCol, 1 / 8);
      if (r() < 0.45) {   // 階段室（ペントハウス）
        const pw = w * (0.25 + r() * 0.25), pd = d * (0.2 + r() * 0.25), ph = 2 + r() * 3.5;
        const ox = (r() - 0.5) * (w - pw) * 0.6, oz = (r() - 0.5) * (d - pd) * 0.6;
        roofBatch.boxC(x + ox - pw / 2, h + 0.5, z + oz - pd / 2, x + ox + pw / 2, h + 0.5 + ph, z + oz + pd / 2, new THREE.Color(0.5, 0.55, 0.63), 1 / 8);
      }
      if (r() < 0.4) {    // アンテナ（細い柱＋横棒）
        const ax = x + (r() - 0.5) * w * 0.5, az = z + (r() - 0.5) * d * 0.5, ah = 4 + r() * 7;
        antBatch.boxC(ax - 0.12, h + 0.5, az - 0.12, ax + 0.12, h + 0.5 + ah, az + 0.12, new THREE.Color(0.36, 0.4, 0.47), 1 / 8);
        antBatch.boxC(ax - 1.4, h + 0.5 + ah * 0.8, az - 0.08, ax + 1.4, h + 0.5 + ah * 0.8 + 0.12, az + 0.08, new THREE.Color(0.36, 0.4, 0.47), 1 / 8);
      }
    };
    for (let i = 0; i < nA; i++) {
      const a = (i / nA) * Math.PI * 2 + (r() - 0.5) * 0.04;
      const dist = 142 + r() * 46;
      const x = Math.cos(a) * dist, z = Math.sin(a) * dist;
      const w = 11 + r() * 18, d = 11 + r() * 18, h = 14 + r() * 34;
      bbA.box(x - w / 2, 0, z - d / 2, x + w / 2, h, z + d / 2, 1 / 16);
      addRoofStuff(x, z, w, d, h);
    }
    const meshA = new THREE.Mesh(bbA.build(), mat); this.scene.add(meshA);
    // 中景リング（194〜282m）：背の高いビル群
    const bbB = new BoxBatch();
    for (let i = 0; i < nB; i++) {
      const a = (i / nB) * Math.PI * 2 + (r() - 0.5) * 0.04;
      const dist = 194 + r() * 88;
      const x = Math.cos(a) * dist, z = Math.sin(a) * dist;
      const w = 14 + r() * 24, d = 14 + r() * 24, h = 22 + r() * 68;
      bbB.box(x - w / 2, 0, z - d / 2, x + w / 2, h, z + d / 2, 1 / 18);
      addRoofStuff(x, z, w, d, h);
    }
    const meshB = new THREE.Mesh(bbB.build(), mat); this.scene.add(meshB);
    const meshRoof = new THREE.Mesh(roofBatch.build(), new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }));
    this.scene.add(meshRoof);
    const meshAnt = new THREE.Mesh(antBatch.build(), new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }));
    this.scene.add(meshAnt);
    // 超遠景リング（300〜410m）：空に溶ける高層シルエット（山の稜線が上に覗く高さ）
    const bbC = new BoxBatch();
    for (let i = 0; i < nC; i++) {
      const a = (i / nC) * Math.PI * 2 + (r() - 0.5) * 0.05;
      const dist = 300 + r() * 110;
      const x = Math.cos(a) * dist, z = Math.sin(a) * dist;
      const w = 18 + r() * 34, d = 18 + r() * 34, h = 26 + r() * 58;
      bbC.box(x - w / 2, 0, z - d / 2, x + w / 2, h, z + d / 2, 1 / 6);
    }
    const meshC = new THREE.Mesh(bbC.build(), new THREE.MeshBasicMaterial({ color: 0x8da3bf, fog: true }));
    this.scene.add(meshC);
    // ランドマークタワー（三門市の象徴。北側の遠景にそびえる）
    const bbT = new BoxBatch();
    const tx = -46, tz = 322;
    bbT.box(tx - 9, 0, tz - 9, tx + 9, 148, tz + 9, 1 / 20);
    bbT.box(tx - 14, 118, tz - 14, tx + 14, 127, tz + 14, 1 / 20);
    bbT.box(tx - 12, 148, tz - 12, tx + 12, 160, tz + 12, 1 / 20);
    bbT.box(tx - 3.2, 160, tz - 3.2, tx + 3.2, 205, tz + 3.2, 1 / 20);
    bbT.box(tx - 0.5, 205, tz - 0.5, tx + 0.5, 230, tz + 0.5, 1 / 20);
    const meshT = new THREE.Mesh(bbT.build(), new THREE.MeshBasicMaterial({ color: 0x8299b8, fog: true }));
    this.scene.add(meshT);
    // 頂上の赤い航空障害灯（夜も光る）
    const beacon = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.7, 1.7), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.32, 0.22), toneMapped: false }));
    beacon.position.set(tx, 232, tz); this.scene.add(beacon);
    // 外周の見えない壁
    const E = WORLD_HALF;
    this._addCollider(-E - 2, 0, -E - 2, E + 2, 60, -E, null, 'bound');
    this._addCollider(-E - 2, 0, E, E + 2, 60, E + 2, null, 'bound');
    this._addCollider(-E - 2, 0, -E, -E, 60, E, null, 'bound');
    this._addCollider(E, 0, -E, E + 2, 60, E, null, 'bound');
  }

  // 遠景の空気感：山並み・高架環状線（モノレール風）
  _buildDistantScenery() {
    // ---- 山並み（2層のシルエット。アニメの背景美術のように空気遠近の色を直接塗る） ----
    const env = this.env;
    const ridgePal = env === 'night'
      ? [[0.030, 0.040, 0.075], [0.020, 0.028, 0.055], [0.060, 0.080, 0.130], [0.045, 0.062, 0.105]]
      : env === 'dusk'
        ? [[0.28, 0.24, 0.36], [0.17, 0.14, 0.25], [0.42, 0.34, 0.44], [0.28, 0.22, 0.34]]
        : env === 'fog'
          ? [[0.56, 0.60, 0.66], [0.46, 0.50, 0.57], [0.66, 0.69, 0.74], [0.56, 0.60, 0.66]]
          : [[0.36, 0.48, 0.66], [0.22, 0.32, 0.48], [0.58, 0.69, 0.84], [0.40, 0.52, 0.68]];
    const ridge = (radius, hBase, hVar, seed, colTop, colBot) => {
      const rnd = mulberry32(seed);
      const seg = 128;
      const pos = [], col = [], idx = [];
      const top = new THREE.Color(colTop), bot = new THREE.Color(colBot);
      for (let i = 0; i <= seg; i++) {
        const a = i / seg * Math.PI * 2;
        const h = hBase + Math.sin(a * 3.0 + seed) * hVar * 0.5 + Math.sin(a * 7.0 + seed * 2) * hVar * 0.28 + (rnd() - 0.5) * hVar * 0.22;
        const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
        // 山頂を明るく、裾を空気の色へなじませる縦グラデーション
        pos.push(x, -3, z); col.push(bot.r, bot.g, bot.b);
        pos.push(x, Math.max(7, h), z); col.push(top.r, top.g, top.b);
        if (i < seg) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
      this.scene.add(m);
    };
    // ビル群のシルエットの上に山の稜線が覗く高さ（アニメの地方都市の遠景）
    ridge(475, 140, 120, 3.1, new THREE.Color(...ridgePal[2]), new THREE.Color(...ridgePal[3]));
    ridge(395, 92, 96, 7.7, new THREE.Color(...ridgePal[0]), new THREE.Color(...ridgePal[1]));

    // ---- 高架環状線（三門市のループライン風） ----
    const R = 126, deckY = 9.4, deckH = 1.1, W = 3.4;
    const conc = new THREE.Color(0.66, 0.70, 0.77), concD = new THREE.Color(0.46, 0.50, 0.58);
    const sideCol = new THREE.Color(0.10, 0.42, 0.88), railD = new THREE.Color(0.16, 0.18, 0.22);
    const pb = this.propBatch;
    const addB = (x0, y0, z0, x1, y1, z1, col) => { if (x0 > x1) [x0, x1] = [x1, x0]; if (y0 > y1) [y0, y1] = [y1, y0]; if (z0 > z1) [z0, z1] = [z1, z0]; pb.boxC(x0, y0, z0, x1, y1, z1, col, 0.5); };
    for (const alongX of [true, false]) {
      for (const c of [-R, R]) {
        for (let a = -R; a < R; a += 4) {
          if (alongX) {
            addB(a, deckY, c - W / 2, a + 4, deckY + deckH, c + W / 2, conc);
            addB(a, deckY + 0.84, c - W / 2 - 0.03, a + 4, deckY + 0.98, c - W / 2 + 0.03, sideCol);
            addB(a, deckY + 0.84, c + W / 2 - 0.03, a + 4, deckY + 0.98, c + W / 2 + 0.03, sideCol);
            addB(a, deckY + deckH, c - 1.12, a + 4, deckY + deckH + 0.09, c - 0.98, railD);
            addB(a, deckY + deckH, c + 0.98, a + 4, deckY + deckH + 0.09, c + 1.12, railD);
          } else {
            addB(c - W / 2, deckY, a, c + W / 2, deckY + deckH, a + 4, conc);
            addB(c - W / 2 - 0.03, deckY + 0.84, a, c - W / 2 + 0.03, deckY + 0.98, a + 4, sideCol);
            addB(c + W / 2 - 0.03, deckY + 0.84, a, c + W / 2 + 0.03, deckY + 0.98, a + 4, sideCol);
            addB(c - 1.12, deckY + deckH, a, c - 0.98, deckY + deckH + 0.09, a + 4, railD);
            addB(c + 0.98, deckY + deckH, a, c + 1.12, deckY + deckH + 0.09, a + 4, railD);
          }
        }
        // 橋脚（24mごと）
        for (let a = -R; a <= R; a += 24) {
          if (alongX) {
            addB(a - 0.7, 0, c - 0.7, a + 0.7, deckY - 0.5, c + 0.7, concD);
            addB(a - 1.3, deckY - 0.55, c - 1.3, a + 1.3, deckY, c + 1.3, conc);
          } else {
            addB(c - 0.7, 0, a - 0.7, c + 0.7, deckY - 0.5, a + 0.7, concD);
            addB(c - 1.3, deckY - 0.55, a - 1.3, c + 1.3, deckY, a + 1.3, conc);
          }
        }
        // 架線柱（32mごと）
        for (let a = -R + 8; a <= R; a += 32) {
          for (const off of [-1.55, 1.55]) {
            if (alongX) {
              addB(a - 0.09, deckY + deckH, c + off - 0.09, a + 0.09, deckY + 5.7, c + off + 0.09, railD);
              addB(a - 0.07, deckY + 5.4, c + off - 0.55, a + 0.07, deckY + 5.52, c + off + 0.55, railD);
            } else {
              addB(c + off - 0.09, deckY + deckH, a - 0.09, c + off + 0.09, deckY + 5.7, a + 0.09, railD);
              addB(c + off - 0.55, deckY + 5.4, a - 0.07, c + off + 0.55, deckY + 5.52, a + 0.07, railD);
            }
          }
        }
      }
    }
    // 列車（5両編成）
    const addTrain = (alongX, line, start, dir, body, stripe) => {
      const carL = 11.5, gap = 0.5, carH = 2.9, carW = 2.7;
      const band = new THREE.Color(0.14, 0.19, 0.27);
      for (let i = 0; i < 5; i++) {
        const a0 = start + dir * i * (carL + gap), a1 = a0 + dir * carL;
        const lo = Math.min(a0, a1), hi = Math.max(a0, a1);
        const y0 = deckY + deckH + 0.55, y1 = y0 + carH;
        if (alongX) {
          addB(lo, y0, line - carW / 2, hi, y1, line + carW / 2, body);
          addB(lo + 0.8, y0 + 1.55, line - carW / 2 - 0.03, hi - 0.8, y0 + 2.15, line - carW / 2 + 0.03, band);
          addB(lo + 0.8, y0 + 1.55, line + carW / 2 - 0.03, hi - 0.8, y0 + 2.15, line + carW / 2 + 0.03, band);
          addB(lo + 0.8, y0 + 0.26, line - carW / 2 - 0.03, hi - 0.8, y0 + 0.56, line - carW / 2 + 0.03, stripe);
          addB(lo + 0.8, y0 + 0.26, line + carW / 2 - 0.03, hi - 0.8, y0 + 0.56, line + carW / 2 + 0.03, stripe);
          addB(lo + 2, y1, line - 0.8, lo + 4.3, y1 + 0.26, line + 0.8, concD);
          addB(lo + 7, y1, line - 0.8, lo + 9.3, y1 + 0.26, line + 0.8, concD);
        } else {
          addB(line - carW / 2, y0, lo, line + carW / 2, y1, hi, body);
          addB(line - carW / 2 - 0.03, y0 + 1.55, lo + 0.8, line - carW / 2 + 0.03, y0 + 2.15, hi - 0.8, band);
          addB(line + carW / 2 - 0.03, y0 + 1.55, lo + 0.8, line + carW / 2 + 0.03, y0 + 2.15, hi - 0.8, band);
          addB(line - carW / 2 - 0.03, y0 + 0.26, lo + 0.8, line - carW / 2 + 0.03, y0 + 0.56, hi - 0.8, stripe);
          addB(line + carW / 2 - 0.03, y0 + 0.26, lo + 0.8, line + carW / 2 + 0.03, y0 + 0.56, hi - 0.8, stripe);
          addB(line - 0.8, y1, lo + 2, line + 0.8, y1 + 0.26, lo + 4.3, concD);
          addB(line - 0.8, y1, lo + 7, line + 0.8, y1 + 0.26, lo + 9.3, concD);
        }
      }
    };
    addTrain(true, R, -18, 1, new THREE.Color(0.92, 0.95, 0.98), new THREE.Color(0.10, 0.62, 0.50));
    addTrain(false, -R, 34, -1, new THREE.Color(0.96, 0.96, 0.94), new THREE.Color(0.86, 0.32, 0.12));
  }

  // ====== ナビゲーション ======
  _node(x, y, z, kind, b = null) {
    const n = { id: this.nodes.length, x, y, z, kind, b, links: [] };
    this.nodes.push(n); if (b) b.nodes.push(n);
    return n;
  }
  _link(a, b) { if (a && b && a !== b && !a.links.includes(b)) { a.links.push(b); b.links.push(a); } }

  _buildBuildingNodes(b) {
    const H = FLOOR_H;
    b.levels = [];
    for (let k = 0; k <= b.floors; k++) {
      const y = k * H;
      const L = {};
      if (k < b.floors) {
        L.center = this._node(b.cx + 1, y, b.cz, 'center', b);
        L.approach = this._node(b.x0 + 6, y, b.z0 + 0.9, 'approach', b);
        const col = b.stairX[k % 2];
        L.stairBottom = this._node((col[0] + col[1]) / 2, y, b.stairZ0 - 0.7, 'stair', b);
        L.spots = [
          this._node(b.cx, y, b.z0 + 1.4, 'window', b),
          this._node(b.cx, y, b.z1 - 1.4, 'window', b),
          this._node(b.x1 - 1.4, y, b.cz, 'window', b),
        ];
        this._link(L.center, L.approach); this._link(L.approach, L.stairBottom);
        L.spots.forEach(s => this._link(s, L.center));
        if (b.d >= 14) { const s = this._node(b.x0 + 1.5, y, b.z1 - 1.5, 'window', b); L.spots.push(s); this._link(s, L.center); }
      } else {
        L.center = this._node(b.cx + 1, y, b.cz, 'roof', b);
        L.spots = [
          this._node(b.cx, y, b.z0 + 1.2, 'roofEdge', b), this._node(b.cx, y, b.z1 - 1.2, 'roofEdge', b),
          this._node(b.x1 - 1.2, y, b.cz, 'roofEdge', b), this._node(b.x0 + 5, y, b.z1 - 1.2, 'roofEdge', b),
        ];
        L.spots.forEach(s => this._link(s, L.center));
      }
      if (k > 0) {
        const col = b.stairX[(k - 1) % 2];
        L.stairTop = this._node((col[0] + col[1]) / 2, y, b.stairZ0 + b.stairLen + 0.8, 'stairTop', b);
        this._link(L.stairTop, L.center);
        this._link(b.levels[k - 1].stairBottom, L.stairTop);
      }
      b.levels.push(L);
    }
    // 入口
    const d = b.door;
    const out = 2.6, inn = 2.6;
    let ox, oz, ix, iz;
    if (d.side === 'S') { ox = d.a; oz = b.z0 - out; ix = d.a; iz = b.z0 + inn; }
    else if (d.side === 'N') { ox = d.a; oz = b.z1 + out; ix = d.a; iz = b.z1 - inn; }
    else { ox = b.x1 + out; oz = d.a; ix = b.x1 - inn; iz = d.a; }
    b.outside = this._node(ox, 0, oz, 'doorOut', b);
    b.inside = this._node(ix, 0, iz, 'doorIn', b);
    b.doorPos = new THREE.Vector3((ox + ix) / 2, 0, (oz + iz) / 2);
    this._link(b.outside, b.inside); this._link(b.inside, b.levels[0].center);
    // 外階段のナビゲーション（地上→各踊り場→屋上）
    const fe = b.fireEscape;
    if (fe) {
      const H = FLOOR_H;
      const LANE = 1.62;
      const at = (along, out, y) => (fe.alongX
        ? this._node(along, y, fe.wallC + fe.outSgn * out, 'escape', b)
        : this._node(fe.wallC + fe.outSgn * out, y, along, 'escape', b));
      const laneOut = (k) => (k % 2) * LANE + 0.85;
      const base = at(fe.start - 1.4, laneOut(0), 0);
      let prev = base;
      for (let k = 0; k < fe.floors; k++) {
        const sgnA = k % 2 === 0 ? 1 : -1;
        const start = k % 2 === 0 ? fe.start : fe.start + fe.len;
        const landA = start + sgnA * (fe.len + 0.75);
        const a = at(start, laneOut(k), k * H);
        const bb = at(landA, laneOut(k), (k + 1) * H);
        this._link(prev, a); this._link(a, bb);
        prev = bb;
        if (k < fe.floors - 1) {
          const cc = at(landA, laneOut(k + 1), (k + 1) * H);
          this._link(bb, cc);
          prev = cc;
        }
      }
      this._link(prev, b.levels[b.floors].center);
      // 屋上に出る入口（パラペットの切れ目）を経由するノード
      if (fe.top) {
        const t = fe.top;
        const inner = fe.alongX
          ? this._node(t.along, b.height, fe.wallC - fe.outSgn * 1.3, 'escapeTop', b)
          : this._node(fe.wallC - fe.outSgn * 1.3, b.height, t.along, 'escapeTop', b);
        this._link(prev, inner);
        this._link(inner, b.levels[b.floors].center);
      }
      this._link(base, b.outside);
      b.escapeBase = base; b.escapeTop = prev;
    }
  }

  _buildStreetNodes() {
    const coords = [...ROADS, ...MIDS].sort((a, b) => a - b);
    this.streetMap = new Map();
    const key = (x, z) => x + ',' + z;
    for (const rd of ROADS) for (const c of coords) {
      for (const [x, z] of [[c, rd], [rd, c]]) {
        if (!this.streetMap.has(key(x, z))) this.streetMap.set(key(x, z), this._node(x, 0, z, 'street'));
      }
    }
    for (const rd of ROADS) {
      for (let i = 0; i + 1 < coords.length; i++) {
        this._link(this.streetMap.get(key(coords[i], rd)), this.streetMap.get(key(coords[i + 1], rd)));
        this._link(this.streetMap.get(key(rd, coords[i])), this.streetMap.get(key(rd, coords[i + 1])));
      }
    }
    // 広場
    const pl = [[0, -9], [9, 0], [0, 9], [-9, 0]].map(([x, z]) => this._node(x, 0, z, 'plaza'));
    for (let i = 0; i < 4; i++) this._link(pl[i], pl[(i + 1) % 4]);
    this._link(pl[0], this.streetMap.get(key(0, -20))); this._link(pl[2], this.streetMap.get(key(0, 20)));
    this._link(pl[3], this.streetMap.get(key(-20, 0))); this._link(pl[1], this.streetMap.get(key(20, 0)));
    this.streetNodes = [...this.streetMap.values()];
  }

  // 河川敷のナビ：川原の中（|z|<43）にはノードを置かず、両岸の陸地（障害物を避けた格子）と橋だけをつなぐ
  _buildRiverNodes() {
    const xs = [];
    for (let x = -100; x <= 100; x += 10) xs.push(x);
    const rows = [62, 76, 90, 102];
    this.streetMap = new Map();
    const key = (x, z) => x + ',' + z;
    // コンテナや見張り台など背の高い障害物の近くはノードにしない
    const blockedAt = (x, z) => {
      let hit = false;
      this._query(x - 1.4, z - 1.4, x + 1.4, z + 1.4, (c) => {
        if (c.kind === 'bound') return;
        if (c.maxY > 1.2 && c.minY < 1.5 && x + 1.4 > c.minX && x - 1.4 < c.maxX && z + 1.4 > c.minZ && z - 1.4 < c.maxZ) hit = true;
      });
      return hit;
    };
    // 2点間を歩いて抜けられるか（高さ0.7/1.5mで障害物に当たらないか）
    const segClear = (a, b) => {
      const d = new THREE.Vector3(b.x - a.x, 0, b.z - a.z); const len = d.length(); if (len < 0.01) return true;
      d.divideScalar(len);
      for (const hy of [0.7, 1.5]) {
        const h = this.raycast(new THREE.Vector3(a.x, hy, a.z), d, len);
        if (h && !h.ground) return false;
      }
      return true;
    };
    for (const s of [-1, 1]) for (const zr of rows) for (const x of xs) {
      const z = s * zr;
      if (blockedAt(x, z)) continue;
      this.streetMap.set(key(x, z), this._node(x, 0, z, 'bank'));
    }
    for (const s of [-1, 1]) {
      for (const zr of rows) {
        for (let i = 0; i + 1 < xs.length; i++) {
          const a = this.streetMap.get(key(xs[i], s * zr)), b = this.streetMap.get(key(xs[i + 1], s * zr));
          if (a && b && segClear(a, b)) this._link(a, b);
        }
      }
      for (let r = 0; r + 1 < rows.length; r++) for (const x of xs) {
        const a = this.streetMap.get(key(x, s * rows[r])), b = this.streetMap.get(key(x, s * rows[r + 1]));
        if (a && b && segClear(a, b)) this._link(a, b);
      }
      // 橋のたもとへ（橋のノードは _buildRiverLayout で作成済み）
      for (const bn of this.bridgeNodes || []) {
        const end = s < 0 ? bn.a : bn.c;
        let best = null, bd = 16;
        for (const n of this.streetMap.values()) {
          if (Math.sign(n.z) !== s) continue;
          const d = Math.hypot(n.x - bn.bx, n.z - end.z);
          if (d < bd && segClear(end, n)) { bd = d; best = n; }
        }
        if (best) this._link(end, best);
      }
    }
    this.streetNodes = [...this.streetMap.values()];
  }

  _linkBuildingNodes(b) {
    const o = b.outside;
    let best = null, bd = 1e9;
    for (const n of this.streetNodes) {
      const d = Math.hypot(n.x - o.x, n.z - o.z);
      // 建物を貫通しない（入口方向の道路）
      if (b.door.side === 'S' && n.z > b.z0) continue;
      if (b.door.side === 'N' && n.z < b.z1) continue;
      if (b.door.side === 'E' && n.x < b.x1) continue;
      if (d < bd) { bd = d; best = n; }
    }
    this._link(o, best);
  }

  nearestNode(p, preferB = undefined) {
    let best = null, bd = 1e9;
    const b = preferB === undefined ? this.buildingAt(p.x, p.y, p.z) : preferB;
    for (const n of this.nodes) {
      const dy = Math.abs(n.y - p.y);
      if (dy > 2.6) continue;
      if ((n.b || null) !== (b || null)) continue;
      const d = (n.x - p.x) ** 2 + (n.z - p.z) ** 2;
      if (d < bd) { bd = d; best = n; }
    }
    if (!best) {
      for (const n of this.nodes) {
        const d = (n.x - p.x) ** 2 + (n.z - p.z) ** 2 + ((n.y - p.y) * 3) ** 2;
        if (d < bd) { bd = d; best = n; }
      }
    }
    return best;
  }

  findPath(from, to) {
    const s = this.nearestNode(from), g = this.nearestNode(to);
    if (!s || !g) return [];
    if (s === g) return [g];
    const open = [s], came = new Map(), gs = new Map([[s, 0]]), fs = new Map();
    const h = (n) => Math.hypot(n.x - g.x, (n.y - g.y) * 2, n.z - g.z);
    fs.set(s, h(s));
    const closed = new Set();
    let iter = 0;
    while (open.length && iter++ < 4000) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (fs.get(open[i]) < fs.get(open[bi])) bi = i;
      const cur = open[bi];
      if (cur === g) {
        const path = [cur]; let c = cur;
        while (came.has(c)) { c = came.get(c); path.unshift(c); }
        return path;
      }
      open.splice(bi, 1); closed.add(cur);
      for (const nb of cur.links) {
        if (closed.has(nb)) continue;
        const tg = gs.get(cur) + Math.hypot(nb.x - cur.x, (nb.y - cur.y) * 1.5, nb.z - cur.z);
        if (!gs.has(nb) || tg < gs.get(nb)) {
          came.set(nb, cur); gs.set(nb, tg); fs.set(nb, tg + h(nb));
          if (!open.includes(nb)) open.push(nb);
        }
      }
    }
    return [g];
  }

  buildingAt(x, y, z) {
    for (const b of this.buildings) {
      if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && y < b.height + 0.5) return b;
    }
    return null;
  }

  // ====== レイキャスト ======
  _rayBox(c, ox, oy, oz, idx, idy, idz) {
    let t1 = (c.minX - ox) * idx, t2 = (c.maxX - ox) * idx;
    let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
    t1 = (c.minY - oy) * idy; t2 = (c.maxY - oy) * idy;
    tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    t1 = (c.minZ - oz) * idz; t2 = (c.maxZ - oz) * idz;
    tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    if (tmax < Math.max(tmin, 0)) return -1;
    return Math.max(tmin, 0);
  }

  _traverse(ox, oz, dx, dz, maxDist, visit) {
    const cs = this.cell, g0 = this.gmin, gn = this.gn;
    let cx = Math.floor((ox - g0) / cs), cz = Math.floor((oz - g0) / cs);
    if (Math.abs(dx) < 1e-9 && Math.abs(dz) < 1e-9) {
      if (cx >= 0 && cz >= 0 && cx < gn && cz < gn) visit(this.grid[cx * gn + cz], Infinity);
      return;
    }
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const tdx = Math.abs(dx) > 1e-9 ? Math.abs(cs / dx) : Infinity;
    const tdz = Math.abs(dz) > 1e-9 ? Math.abs(cs / dz) : Infinity;
    let tmx = Math.abs(dx) > 1e-9 ? (((cx + (dx > 0 ? 1 : 0)) * cs + g0) - ox) / dx : Infinity;
    let tmz = Math.abs(dz) > 1e-9 ? (((cz + (dz > 0 ? 1 : 0)) * cs + g0) - oz) / dz : Infinity;
    let t = 0, guard = 0;
    while (t <= maxDist && guard++ < 200) {
      if (cx >= 0 && cz >= 0 && cx < gn && cz < gn) {
        if (visit(this.grid[cx * gn + cz], Math.min(tmx, tmz))) return;
      } else if ((cx < 0 && stepX < 0) || (cx >= gn && stepX > 0) || (cz < 0 && stepZ < 0) || (cz >= gn && stepZ > 0)) return;
      if (tmx < tmz) { t = tmx; tmx += tdx; cx += stepX; } else { t = tmz; tmz += tdz; cz += stepZ; }
    }
  }

  // 最も近いヒット {t, col, point, tile}
  raycast(o, d, maxDist, filter = null) {
    const st = ++this._stamp;
    const idx = 1 / (d.x || 1e-12), idy = 1 / (d.y || 1e-12), idz = 1 / (d.z || 1e-12);
    let best = maxDist, bc = null;
    this._traverse(o.x, o.z, d.x, d.z, maxDist, (arr, tExit) => {
      for (let k = 0; k < arr.length; k++) {
        const c = arr[k];
        if (c._s === st || !c.active) continue; c._s = st;
        if (filter && !filter(c)) continue;
        const t = this._rayBox(c, o.x, o.y, o.z, idx, idy, idz);
        if (t >= 0 && t < best) { best = t; bc = c; }
      }
      return best <= tExit;
    });
    // 地面
    let ground = false;
    if (d.y < -1e-6) { const tg = -o.y / d.y; if (tg >= 0 && tg < best) { best = tg; bc = null; ground = true; } }
    if (!bc && !ground) return null;
    return { t: best, col: bc, tile: bc ? bc.tile : null, ground, point: new THREE.Vector3(o.x + d.x * best, o.y + d.y * best, o.z + d.z * best) };
  }

  raycastAll(o, d, maxDist) {
    const st = ++this._stamp;
    const idx = 1 / (d.x || 1e-12), idy = 1 / (d.y || 1e-12), idz = 1 / (d.z || 1e-12);
    const hits = [];
    this._traverse(o.x, o.z, d.x, d.z, maxDist, (arr) => {
      for (let k = 0; k < arr.length; k++) {
        const c = arr[k];
        if (c._s === st || !c.active) continue; c._s = st;
        const t = this._rayBox(c, o.x, o.y, o.z, idx, idy, idz);
        if (t >= 0 && t < maxDist) hits.push({ t, col: c, tile: c.tile });
      }
      return false;
    });
    if (d.y < -1e-6) { const tg = -o.y / d.y; if (tg >= 0 && tg < maxDist) hits.push({ t: tg, col: null, tile: null, ground: true }); }
    hits.sort((a, b) => a.t - b.t);
    return hits;
  }

  lineOfSight(a, b) {
    _v.subVectors(b, a); const dist = _v.length(); if (dist < 0.01) return true;
    _v.divideScalar(dist);
    const h = this.raycast(a, _v, dist - 0.05);
    return !h;
  }

  // ====== キャラクター物理 ======
  groundHeight(x, z, r, limitY) {
    let best = 0;
    this._query(x - r, z - r, x + r, z + r, (c) => {
      if (c.kind === 'bound') return;
      if (c.maxY > limitY || c.maxY <= best) return;
      if (x + r < c.minX || x - r > c.maxX || z + r < c.minZ || z - r > c.maxZ) return;
      best = c.maxY;
    });
    return best;
  }

  _pushXZ(b) {
    const p = b.pos, r = b.radius, feet = p.y, head = p.y + b.height;
    for (let pass = 0; pass < 2; pass++) {
      this._query(p.x - r - 0.1, p.z - r - 0.1, p.x + r + 0.1, p.z + r + 0.1, (c) => {
        if (c.maxY <= feet + STEP_UP || c.minY >= head - 0.05) return;
        const px = Math.max(c.minX, Math.min(p.x, c.maxX)), pz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
        const dx = p.x - px, dz = p.z - pz, d2 = dx * dx + dz * dz;
        if (d2 >= r * r) return;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2), push = r - d;
          p.x += dx / d * push; p.z += dz / d * push;
          b.blocked = true;
        } else {
          // 内部：最小侵入軸で押し出し
          const l = p.x - c.minX, rr = c.maxX - p.x, f = p.z - c.minZ, bk = c.maxZ - p.z;
          const m = Math.min(l, rr, f, bk);
          if (m === l) p.x = c.minX - r; else if (m === rr) p.x = c.maxX + r; else if (m === f) p.z = c.minZ - r; else p.z = c.maxZ + r;
          b.blocked = true;
        }
      });
    }
  }

  moveBody(b, dt, gravity) {
    const p = b.pos;
    b.blocked = false;
    const mx = b.vel.x * dt, mz = b.vel.z * dt;
    const n = Math.max(1, Math.ceil(Math.hypot(mx, mz) / 0.25));
    for (let i = 0; i < n; i++) {
      p.x += mx / n; p.z += mz / n;
      this._pushXZ(b);
    }
    const E = WORLD_HALF - 0.5;
    p.x = Math.max(-E, Math.min(E, p.x)); p.z = Math.max(-E, Math.min(E, p.z));
    // 垂直
    b.vel.y -= gravity * dt;
    if (b.vel.y < -40) b.vel.y = -40;
    let ny = p.y + b.vel.y * dt;
    const gr = b.radius * 0.6;
    const ground = this.groundHeight(p.x, p.z, gr, p.y + (b.onGround ? STEP_UP : 0.08));
    const wasGround = b.onGround;
    if (b.vel.y <= 0 && ny <= ground) { ny = ground; if (!wasGround) b.landed = -b.vel.y; b.vel.y = 0; b.onGround = true; }
    else if (wasGround && b.vel.y <= 0 && ny - ground < STEP_UP) { ny = ground; b.vel.y = 0; b.onGround = true; }
    else b.onGround = false;
    // 天井
    if (b.vel.y > 0) {
      const oldHead = p.y + b.height, newHead = ny + b.height;
      let hit = null;
      this._query(p.x - gr, p.z - gr, p.x + gr, p.z + gr, (c) => {
        if (c.minY < oldHead - 0.05 || c.minY > newHead) return;
        if (p.x + gr < c.minX || p.x - gr > c.maxX || p.z + gr < c.minZ || p.z - gr > c.maxZ) return;
        if (!hit || c.minY < hit) hit = c.minY;
      });
      if (hit !== null) { ny = hit - b.height - 0.01; b.vel.y = 0; }
    }
    p.y = ny;
  }

  // ====== エスクード（物理シールド壁）======
  _initEscudoPool() {
    this.escudoPool = [];
    this.escudoMat = new THREE.MeshStandardMaterial({ color: 0x66e0ff, emissive: 0x2a9fd0, emissiveIntensity: 0.9, roughness: 0.18, metalness: 0.35, transparent: true, opacity: 0.66 });
    for (let i = 0; i < 6; i++) {
      const tile = this._newTile('escudo', null);
      tile.escudo = true; tile.owner = null; tile.team = -1; tile.life = 0; tile.alive = false;
      const mesh = new THREE.Mesh(this.boxGeo, this.escudoMat);
      mesh.visible = false; mesh.castShadow = true; mesh.receiveShadow = true;
      this.scene.add(mesh);
      tile.parts.push({ mesh });
      tile.escudoMesh = mesh;
      this.escudoPool.push(tile);
    }
  }

  spawnEscudo(owner, cx, baseY, cz, alongX, o) {
    if (!this.escudoPool) return null;
    const tile = this.escudoPool.find(t => !t.alive);
    if (!tile) return null;
    const w = o.width || 4.2, h = o.height || 2.7, th = o.thick || 0.32;
    let x0, x1, z0, z1;
    if (alongX) { x0 = cx - w / 2; x1 = cx + w / 2; z0 = cz - th / 2; z1 = cz + th / 2; }
    else { x0 = cx - th / 2; x1 = cx + th / 2; z0 = cz - w / 2; z1 = cz + w / 2; }
    const y0 = baseY, y1 = baseY + h;
    tile.alive = true; tile.hp = tile.maxHp = o.hp || 260; tile.stage = 0;
    tile.owner = owner; tile.team = owner ? owner.team : -1;
    tile.life = o.duration || 12;
    tile.min.set(x0, y0, z0); tile.max.set(x1, y1, z1); tile.center.set(cx, (y0 + y1) / 2, cz);
    tile.color = new THREE.Color(0.45, 0.88, 1.0);
    tile.children.length = 0;
    const mesh = tile.escudoMesh;
    mesh.position.set(cx, (y0 + y1) / 2, cz);
    mesh.scale.set(x1 - x0, h, z1 - z0);
    mesh.visible = true;
    // 当たり判定を新しい位置で登録（古い非アクティブのコライダーはクエリで無視される）
    tile.colliders.length = 0;
    this._addCollider(x0, y0, z0, x1, y1, z1, tile, 'escudo');
    return tile;
  }

  // ====== 破壊 ======
  damageTile(tile, dmg, point = null, attacker = null) {
    if (!tile || !tile.alive) return false;
    tile.hp -= dmg;
    if (tile.hp <= 0) { this.breakTile(tile, point, attacker); return true; }
    if (tile.escudo) {
      // 残量に応じて壁を少し透かす
      tile.stage = tile.hp / tile.maxHp < 0.4 ? 2 : 1;
      return false;
    }
    const ratio = tile.hp / tile.maxHp;
    const st = ratio < 0.33 ? 2 : ratio < 0.66 ? 1 : 0;
    if (st > tile.stage) {
      tile.stage = st;
      for (const p of tile.parts) {
        if (p.pool) {
          if (p.pool.isFacade) p.pool.setStage(p.h, st);
          else if (p.pool === this.pCar) p.pool.setColor(p.h, _c.copy(p.h.c).multiplyScalar(st === 1 ? 0.6 : 0.3).clone());
        } else if (p.mesh && p.mesh.material && p.mesh.material.color) p.mesh.material.color.multiplyScalar(0.8);
      }
    }
    return false;
  }

  breakTile(tile, point = null, attacker = null) {
    if (!tile.alive) return;
    tile.alive = false; tile.hp = 0;
    if (!tile.escudo) this.stats.broken++;
    for (const c of tile.colliders) c.active = false;
    for (const p of tile.parts) { if (p.pool) { if (p.h && p.h.idx >= 0 && p.pool.remove) p.pool.remove(p.h); } else if (p.mesh) p.mesh.visible = false; }
    if (tile.escudo) { if (this.onTileBreak) this.onTileBreak(tile, point || tile.center, attacker); return; }
    if (tile.door) tile.door.broken = true;
    // 破片
    const size = _v.subVectors(tile.max, tile.min);
    const vol = Math.max(0.3, size.x * size.y * size.z);
    const def = TILE_DEF[tile.type];
    const at = point || tile.center;
    if (def.debris === 'glass') {
      this.spawnDebris(tile, 16, new THREE.Color(0.75, 0.88, 1.0), 0.12, 0.3, at);
    } else if (def.debris === 'metal') {
      this.spawnDebris(tile, 12, tile.color || new THREE.Color(0.4, 0.4, 0.45), 0.25, 0.5, at);
    } else {
      const n = Math.min(22, 6 + vol * 4 | 0);
      this.spawnDebris(tile, n, tile.color || new THREE.Color(0.7, 0.7, 0.68), 0.25, 0.75, at);
    }
    for (const ch of tile.children) if (ch.alive) this.breakTile(ch, null, attacker);
    // 柱の折損：上の部材にダメージ連鎖
    if (tile.type === 'pillar') {
      const c = tile.center;
      this._query(c.x - 3, c.z - 3, c.x + 3, c.z + 3, (col) => {
        if (col.tile && col.tile !== tile && col.tile.alive && col.minY >= tile.min.y - 0.1 && col.minY <= tile.max.y + 1.5 && col.tile.type !== 'pillar')
          this.damageTile(col.tile, 90, null, attacker);
      });
    }
    if (this.onTileBreak) this.onTileBreak(tile, at, attacker);
  }

  explode(point, radius, dmg, attacker = null) {
    const tiles = new Set();
    this._query(point.x - radius, point.z - radius, point.x + radius, point.z + radius, (c) => {
      if (!c.tile || !c.tile.alive) return;
      const dx = Math.max(c.minX - point.x, 0, point.x - c.maxX);
      const dy = Math.max(c.minY - point.y, 0, point.y - c.maxY);
      const dz = Math.max(c.minZ - point.z, 0, point.z - c.maxZ);
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < radius) { const prev = c.tile._ed; if (!tiles.has(c.tile) || d < prev) { c.tile._ed = d; tiles.add(c.tile); } }
    });
    let broke = 0;
    for (const t of tiles) {
      if (this.damageTile(t, dmg * (1 - 0.7 * t._ed / radius), point, attacker)) broke++;
    }
    return broke;
  }

  damageArc(origin, fwd, range, cosHalf, dmg, attacker = null) {
    const tiles = new Set();
    this._query(origin.x - range, origin.z - range, origin.x + range, origin.z + range, (c) => {
      if (!c.tile || !c.tile.alive) return;
      const px = Math.max(c.minX, Math.min(origin.x, c.maxX));
      const py = Math.max(c.minY, Math.min(origin.y, c.maxY));
      const pz = Math.max(c.minZ, Math.min(origin.z, c.maxZ));
      const dx = px - origin.x, dy = py - origin.y, dz = pz - origin.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d > range || dy < -1.4 || dy > 1.6) return;
      if (d > 0.6 && (dx * fwd.x + dz * fwd.z) / d < cosHalf) return;
      tiles.add(c.tile);
    });
    let broke = 0;
    for (const t of tiles) {
      const mul = (t.type === 'glass' || t.type === 'door') ? 4 : (t.type === 'cover' || t.type === 'partition' || t.type === 'lamp') ? 1.5 : 1;
      if (this.damageTile(t, dmg * mul, t.center, attacker)) broke++;
    }
    return broke;
  }

  // ====== 破片（InstancedMesh + プール） ======
  _initDebris() {
    const cap = 700;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.1 });
    this.debrisMesh = new THREE.InstancedMesh(this.boxGeo, mat, cap);
    this.debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < cap; i++) { this.debrisMesh.setMatrixAt(i, ZERO_M); this.debrisMesh.setColorAt(i, _c.set(1, 1, 1)); }
    this.debrisMesh.count = 0;   // 破片が飛んでいる時だけ描画（普段は三角形0）
    this.debrisMesh.frustumCulled = false; this.debrisMesh.castShadow = true;
    this.scene.add(this.debrisMesh);
    this.debris = [];
    for (let i = 0; i < cap; i++) this.debris.push({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Vector3(), av: new THREE.Vector3(), s: new THREE.Vector3(), life: 0, ground: 0 });
    this.debrisNext = 0;
    this.debrisActive = 0;
  }

  spawnDebris(tile, count, color, minS, maxS, at) {
    const mn = tile.min, mx = tile.max;
    for (let i = 0; i < count; i++) {
      const d = this.debris[this.debrisNext];
      const idx = this.debrisNext;
      this.debrisNext = (this.debrisNext + 1) % this.debris.length;
      d.on = true;
      d.p.set(mn.x + Math.random() * (mx.x - mn.x), mn.y + Math.random() * (mx.y - mn.y), mn.z + Math.random() * (mx.z - mn.z));
      _v.subVectors(d.p, at); _v.y = Math.abs(_v.y) + 0.5; _v.normalize();
      const sp = 3 + Math.random() * 7;
      d.v.set(_v.x * sp + (Math.random() - 0.5) * 3, _v.y * sp * 0.6 + Math.random() * 3, _v.z * sp + (Math.random() - 0.5) * 3);
      d.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      d.av.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
      const s = minS + Math.random() * (maxS - minS);
      d.s.set(s * (0.6 + Math.random() * 0.8), s * (0.4 + Math.random() * 0.6), s * (0.6 + Math.random() * 0.8));
      d.life = 4 + Math.random() * 2.5;
      d.ground = this.groundHeight(d.p.x, d.p.z, 0.05, d.p.y + 0.01);
      _c.copy(color).multiplyScalar(0.75 + Math.random() * 0.4);
      this.debrisMesh.setColorAt(idx, _c);
    }
    this.debrisMesh.instanceColor.needsUpdate = true;
  }

  _updateDebris(dt) {
    let any = false, active = 0;
    for (let i = 0; i < this.debris.length; i++) {
      const d = this.debris[i];
      if (!d.on) continue;
      any = true; active++;
      d.life -= dt;
      if (d.life <= 0) { d.on = false; this.debrisMesh.setMatrixAt(i, ZERO_M); continue; }
      d.v.y -= 20 * dt;
      d.p.addScaledVector(d.v, dt);
      if (d.p.y < d.ground + d.s.y * 0.5) {
        d.p.y = d.ground + d.s.y * 0.5;
        if (d.v.y < -1.5) { d.v.y *= -0.3; d.v.x *= 0.6; d.v.z *= 0.6; d.av.multiplyScalar(0.5); }
        else { d.v.set(d.v.x * 0.9, 0, d.v.z * 0.9); d.av.multiplyScalar(0.9); }
      } else d.r.addScaledVector(d.av, dt);
      const fade = Math.min(1, d.life / 0.8);
      _e.set(d.r.x, d.r.y, d.r.z); _q.setFromEuler(_e);
      _m.compose(d.p, _q, _v.copy(d.s).multiplyScalar(fade));
      this.debrisMesh.setMatrixAt(i, _m);
    }
    this.debrisActive = active;
    this.debrisMesh.count = active > 0 ? this.debris.length : 0;
    if (any) this.debrisMesh.instanceMatrix.needsUpdate = true;
  }

  // ====== 毎フレーム ======
  update(dt, actors, camPos, q) {
    this._updateTrees(dt, camPos, q);
    if (this.waterNormal) {   // 水面の波をゆっくり流す
      this.waterNormal.offset.x += dt * 0.014; this.waterNormal.offset.y += dt * 0.021;
      if (this.waterTex) { this.waterTex.offset.x += dt * 0.004; }
      if (this.waterMat && this.waterMat.userData.u) this.waterMat.userData.u.uWaterTime.value += dt;
    }
    // エスクードの寿命管理
    if (this.escudoPool) for (const t of this.escudoPool) if (t.alive) { t.life -= dt; if (t.life <= 0) this.breakTile(t, t.center); }
    for (const d of this.doors) {
      let near = d.broken;
      if (!near) for (const a of actors) {
        if (a.dead) continue;
        if (Math.abs(a.pos.x - d.x) < 3.4 && Math.abs(a.pos.z - d.z) < 3.4 && a.pos.y < 2) { near = true; break; }
      }
      const target = near ? 1 : 0;
      const prev = d.open;
      d.open += Math.sign(target - d.open) * Math.min(Math.abs(target - d.open), dt * 3.2);
      if (d.open !== prev || d._init !== true) {
        d._init = true;
        for (const p of d.panels) {
          if (!p.tile.alive) continue;
          if (d.type === 'glass') {
            const sgn = p.k === 0 ? 1 : -1;
            const inward = d.side === 'S' ? 1 : d.side === 'N' ? -1 : -1;
            p.pivot.rotation.y = (p.alongX ? sgn * inward * -1 : sgn * inward) * d.open * Math.PI * 0.5;
          } else {
            const slide = (p.k === 0 ? -1 : 1) * p.half * 0.95 * d.open;
            if (p.alongX) p.pivot.position.x = p.base.x + slide; else p.pivot.position.z = p.base.z + slide;
          }
          p.col.active = d.open < 0.55 && p.tile.alive;
        }
      }
    }
    this._updateDebris(dt);
    this.flush();
  }

  // テスト用：最寄りの壁タイルを破壊
  nearestWallTile(p, types = ['wall', 'frame']) {
    let best = null, bd = 1e9;
    for (const t of this.tiles) {
      if (!t.alive || !types.includes(t.type)) continue;
      const d = t.center.distanceToSquared(p);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }
}
