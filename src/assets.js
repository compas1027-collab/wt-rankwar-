// ===== 外部素材（CC0 / MIT）の読み込み =====
// 素材: ambientCG (CC0) の PBR テクスチャ、@dgreenheck/ez-tree (MIT) から書き出した樹木メッシュ。
// 読み込めない場合（オフライン・ファイル欠損など）は null のまま返し、
// 呼び出し側は従来の手続き生成テクスチャ・形状でそのまま遊べるようにする。
import * as THREE from 'three';

const BASE = './assets/';

const state = {
  began: false,
  done: false,
  tex: {},          // name -> { color, normal, rough } | null
  tree: null,       // { data, farTex } | null
  subs: [],
  maxAniso: 4,
};

function loadTex(url, srgb) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (t) => { if (settled) return; settled = true; resolve(t); };
    try {
      new THREE.TextureLoader().load(
        url,
        (t) => {
          if (srgb) t.colorSpace = THREE.SRGBColorSpace;
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = state.maxAniso;
          t.needsUpdate = true;
          t.userData.shared = true;
          finish(t);
        },
        undefined,
        () => finish(null),
      );
    } catch (e) { finish(null); }
    setTimeout(() => finish(null), 20000);
  });
}

async function loadSet(name) {
  const [color, normal, rough] = await Promise.all([
    loadTex(`${BASE}tex/${name}_color.jpg`, true),
    loadTex(`${BASE}tex/${name}_normal.jpg`, false),
    loadTex(`${BASE}tex/${name}_rough.jpg`, false),
  ]);
  if (!color) return null;   // 色マップが無ければフォールバック（手続き生成のまま）
  return { color, normal, rough };
}

function loadJSON(url) {
  return fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
}

export function setAssetsAnisotropy(n) {
  state.maxAniso = Math.max(1, Math.min(8, n | 0));
}

// 全素材を1回だけ読み込む（何度呼んでも同じ Promise を返す）
export function loadAllAssets() {
  if (state.began) return state.promise;
  state.began = true;
  const sets = ['asphalt', 'concrete', 'brick', 'paving', 'bark', 'grass'];
  const texP = Promise.all(sets.map((n) => loadSet(n).then((s) => { state.tex[n] = s; }).catch(() => { state.tex[n] = null; })));
  const leafP = loadTex(`${BASE}tex/leaf.png`, true);
  const leafClusterP = loadTex(`${BASE}tex/leaf_cluster.png`, true);
  const treeP = Promise.all([loadJSON(`${BASE}trees/tree_oak.json`), loadTex(`${BASE}trees/tree_far.png`, true)])
    .then(([data, farTex]) => {
      if (data && farTex) {
        farTex.wrapS = farTex.wrapT = THREE.ClampToEdgeWrapping;
        farTex.repeat.set(1, 1);
        state.tree = { data, farTex };
      }
    }).catch(() => {});
  state.promise = Promise.all([texP, leafP.then((t) => { state.tex.leaf = t; }), leafClusterP.then((t) => { state.tex.leafCluster = t; }), treeP]).then(() => {
    state.done = true;
    const subs = state.subs.splice(0);
    for (const cb of subs) { try { cb(state); } catch (e) { console.warn('asset subscriber failed', e); } }
    return state;
  });
  return state.promise;
}

export function onAssetsReady(cb) {
  if (state.done) { try { cb(state); } catch (e) { console.warn(e); } return; }
  state.subs.push(cb);
}

export function assetsDone() { return state.done; }
export function getTexSet(name) { return state.tex[name] || null; }
export function getLeafTex() { return state.tex.leaf || null; }
export function getLeafClusterTex() { return state.tex.leafCluster || state.tex.leaf || null; }
export function getTreeAsset() { return state.tree; }

// 素材の色画像を Canvas の repeating pattern として使う補助（読込前は null）
export function texPattern(ctx, name, scale = 1, rotation = 0) {
  const set = state.tex[name];
  const img = set && set.color && set.color.image;
  if (!img) return null;
  try {
    const pat = ctx.createPattern(img, 'repeat');
    if (!pat) return null;
    if (pat.setTransform) {
      const m = new DOMMatrix();
      m.a = scale; m.d = scale;
      if (rotation) m.rotateSelf(rotation);
      pat.setTransform(m);
    }
    return pat;
  } catch (e) { return null; }
}
