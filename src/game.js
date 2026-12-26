// ===== 試合進行・ルール・スコア・カメラ・プレイヤー操作 =====
import * as THREE from 'three';
import { RULES, BODY, WEAPONS, OPTIONS, PRESETS, PRESET_ORDER, clonePreset, STAGES, COMMANDS, DIFFICULTY, ALLY_AI, VIEW_MODES,
  TEAM_COLORS, teamColorAt, MIN_TEAMS, MAX_TEAMS, MIN_MEMBERS, MAX_MEMBERS, DEFAULT_MEMBERS,
  MAP_SIZES, MAP_SIZE_ORDER, defaultMapSize, narrowestValidMapSize, resolveOpt2 } from './config.js';
import { audio } from './audio.js';
import { City, FLOOR_H, WORLD_HALF, CITY_WORLD_HALF, COLLAPSE } from './city.js';
import { Actor, makeWeaponModel } from './actor.js';
import { WeaponSystem } from './weapons.js';
import { AIController } from './ai.js';
import { PostFX } from './postfx.js';
import { makeViewForearm, makeViewHand } from './human.js';
import { loadAllAssets, setAssetsAnisotropy } from './assets.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _pivot = new THREE.Vector3(), _back = new THREE.Vector3();
const _ccA = new THREE.Vector3(), _ccB = new THREE.Vector3();
const _trionC = new THREE.Color(0.45, 1.5, 2.2);

// 雪粒の丸いテクスチャ（外部画像なし）
let _snowTex = null;
function snowDotTexture() {
  if (_snowTex) return _snowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.85)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  _snowTex = new THREE.CanvasTexture(c);
  _snowTex.colorSpace = THREE.SRGBColorSpace;
  return _snowTex;
}

// 雲の密度マップ（1回だけ手続き生成してテクスチャに焼く。シェーダー内fbmより桁違いに軽い）
let _cloudTex = null;
function cloudTexture() {
  if (_cloudTex) return _cloudTex;
  const W = 512, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H); const d = img.data;
  const hash = (ix, iy) => { let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const vn = (x, y, px) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px;
    const a = hash(x0, yi), b = hash(x1, yi), cc = hash(x0, yi + 1), dd = hash(x1, yi + 1);
    return (a + (b - a) * u) * (1 - v) + (cc + (dd - cc) * u) * v;
  };
  const fbm = (x, y, px, oct) => { let s = 0, amp = 0.5, f = 1, tot = 0; for (let i = 0; i < oct; i++) { s += vn(x * f, y * f, px * f) * amp; tot += amp; f *= 2; amp *= 0.5; } return s / tot; };
  for (let py = 0; py < H; py++) {
    const vy = py / H;
    for (let px = 0; px < W; px++) {
      const u = px / W;
      const n = fbm(u * 8, vy * 4.0, 8, 4) * 0.68 + fbm(u * 16 + 3.1, vy * 8 + 1.7, 16, 3) * 0.32;
      const val = Math.max(0, Math.min(1, (n - 0.42) * 2.7));
      const k = (py * W + px) * 4;
      d[k] = val * 255; d[k + 1] = val * 255; d[k + 2] = val * 255; d[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  _cloudTex = new THREE.CanvasTexture(c);
  _cloudTex.wrapS = _cloudTex.wrapT = THREE.RepeatWrapping;
  _cloudTex.colorSpace = THREE.NoColorSpace;
  return _cloudTex;
}

// 画質プリセット（操作感を落とさない範囲で見た目を落とす）
// outline: キャラのアニメ輪郭線（モバイル・最低画質では省略して軽量化）
export const QUALITY = {
  high: { prCap: 2.0, renderScale: 1.0, shadow: 2048, shadowFov: 46, samples: 2, post: true, bloom: 0.78, bloomThreshold: 0.66, bloomKnee: 0.28, sat: 1.12, contrast: 1.06, vignette: 0.42, grain: 0.010, shadowEvery: 1, lodFar: 60, lodMid: 22, pLight: 6, outline: true, ao: 0.85, sectorNear: 110, sectorFar: 140 },
  mid: { prCap: 1.5, renderScale: 0.9, shadow: 1024, shadowFov: 42, samples: 2, post: true, bloom: 0.62, bloomThreshold: 0.67, bloomKnee: 0.28, sat: 1.11, contrast: 1.05, vignette: 0.4, grain: 0.008, shadowEvery: 2, lodFar: 52, lodMid: 18, pLight: 3, outline: true, ao: 0.72, sectorNear: 95, sectorFar: 120 },
  low: { prCap: 1.0, renderScale: 0.75, shadow: 512, shadowFov: 38, samples: 0, post: true, bloom: 0.3, bloomThreshold: 0.68, bloomKnee: 0.28, sat: 1.11, contrast: 1.05, vignette: 0.34, grain: 0.0, shadowEvery: 3, lodFar: 38, lodMid: 13, pLight: 0, outline: false, ao: 0, sectorNear: 85, sectorFar: 105 },
  // スマホ向け：影を落とし、解像度を下げても操作感は維持（トゥーンはそのまま・輪郭線は省略）
  // renderScale は 1.0 基準（0.7 は粗く見えるため 2026-12 に 1.0 へ変更）
  // treeMidDist/treeFarDist: 木のLOD切替距離（省略時は lodMid/lodFar）。mobile は40万三角形以下に抑えるため近めに切り替える
  // actorShadowLod: 影を落とす最大LOD（0=近距離LOD0のみ、省略時は1）。treeShadow: 'all' | 'near' | 'none'（省略時 all）
  mobile: { prCap: 2.0, renderScale: 1.0, shadow: 512, shadowFov: 34, samples: 2, post: true, bloom: 0.26, bloomThreshold: 0.7, bloomKnee: 0.28, sat: 1.11, contrast: 1.05, vignette: 0.22, grain: 0.0, shadowEvery: 4, lodFar: 34, lodMid: 8, pLight: 0, outline: false, ao: 0, actorFarDist: 14, actorShadowProxy: true, maxDetailActors: 5, treeMidDist: 5, treeFarDist: 22, treeShadow: 'near', propShadow: false, sectorNear: 72, sectorFar: 88 },
  // maxDetailActors: 詳細モデル（LOD0/1）で描く最大人数（近い順）。残りは簡略モデル（LOD2）。影もこの人数だけ。
  off: { prCap: 1.0, renderScale: 0.6, shadow: 0, shadowFov: 36, samples: 0, post: false, bloom: 0.0, bloomThreshold: 0.7, bloomKnee: 0.3, sat: 1.08, contrast: 1.04, vignette: 0.0, grain: 0.0, shadowEvery: 0, lodFar: 30, lodMid: 0, pLight: 0, outline: false, ao: 0, treeFar: true, sectorNear: 60, sectorFar: 75 },
};
export const QUALITY_ORDER = ['high', 'mid', 'low', 'mobile', 'off'];
// モバイルの実効 pixelRatio 上限：fps が 45 を下回る状態が続くと 2 → 1.5 → 1.25 へ自動で下げる（一時的なスパイクでは下げない）
export const MOBILE_PR_STEPS = [2.0, 1.5, 1.25];

// レーダー（ミニマップ）の捕捉範囲
export const RADAR_RANGE = 70;
// 残り90秒からはバッグワーム中でない敵をレーダーに広く映す（ほぼマップ全体を覆う）
export const RADAR_END_TIME = 90;
export const RADAR_RANGE_END = 450;

// ===== 開始位置の組（点対称：チーム1はチーム0の座標を符号反転した位置） =====
// anchor はチーム0の先頭の位置、yaw はチーム0の向き（チーム1は yaw+π）。
// 市街地：道路の端（マップ端の交差点付近）で 8組。河川敷：両岸で 4組。
// いずれも敵チームとは 180m 以上離れる（100m以上の条件を距離で満たす）。
const SPAWN_SETS = {
  city: [
    // 道路の端（4本の道路 x=±20・z=±20 の各両端）で 8組。固定位置（従来）と同程度の道のり（223〜235m）になる組だけを選ぶ
    { anchor: [-20, -101], yaw: Math.PI },
    { anchor: [20, -101], yaw: Math.PI },
    { anchor: [-20, 101], yaw: 0 },
    { anchor: [20, 101], yaw: 0 },
    { anchor: [-101, -20], yaw: -Math.PI / 2 },
    { anchor: [-101, 20], yaw: -Math.PI / 2 },
    { anchor: [101, -20], yaw: Math.PI / 2 },
    { anchor: [101, 20], yaw: Math.PI / 2 },
  ],
  river: [
    { anchor: [-20, -90], yaw: Math.PI },
    { anchor: [20, -90], yaw: Math.PI },
    { anchor: [-64, -90], yaw: Math.PI },
    { anchor: [64, -90], yaw: Math.PI },
  ],
};
const SPAWN_FIXED = [[[[-20, -99], [-17, -103], [-23, -103]], [[20, 99], [17, 103], [23, 103]]], Math.PI];

function spawnSetTrio(set) {
  // 先頭を anchor に、二人目と三人目は後方 3.4m を左右 2.3m に開いて並べる
  const fx = -Math.sin(set.yaw), fz = -Math.cos(set.yaw);
  const rx = Math.cos(set.yaw), rz = -Math.sin(set.yaw);
  const [ax, az] = set.anchor;
  return [
    [ax, az],
    [ax - fx * 3.4 + rx * 2.3, az - fz * 3.4 + rz * 2.3],
    [ax - fx * 3.4 - rx * 2.3, az - fz * 3.4 - rz * 2.3],
  ];
}

export function getSpawnSets(layout) {
  const sets = SPAWN_SETS[layout] || SPAWN_SETS.city;
  return sets.map((s, i) => {
    const trio = spawnSetTrio(s);
    return { index: i, layout, yaw0: s.yaw, team0: trio, team1: trio.map(([x, z]) => [-x, -z]) };
  });
}

// ===== 1人ずつランダムな開始位置（city.nodes から候補を作る） =====
// 候補：市街地＝道路（street / plaza）・室内の各階（center / window）・屋上（roof / roofEdge）。
// 階段・ドア・外階段は使わない。河川敷＝両岸の陸地（bank）。
// チーム数2〜4・1チーム1〜4人（最大16人）に共通の条件：
// ・違うチームの人とは 70m以上（水平・3Dとも）かつ開始時に視線が通らない。置けない時だけ55mまで下げ、回数を記録する。
// ・チームごとに街の外側4方向（四角形の頂点：N/E/S/W）へ分散し（Voronoi担当区域）、1チームだけが囲まれないようにする。
// ・河川敷は両岸を左右2つずつ計4区域に分け、敵が見えない場所を優先（見える組が最も少ない組を選ぶ）。
// ・自チーム同士は 45〜130m（水平45m以上・3Dで130m以内）。高い場所（室内・屋上）はチームごとに1〜2人（人数1なら1人）。
// ・狙撃手は屋上か上の階を優先。
// ・開始位置は先に距離で絞り、視線の計算は選んだ人だけに行う（16人でも1回 50ms 以下）。
export const SPAWN_RULES = {
  enemyMinDist: 70, enemyRelaxMinDist: 55, enemyMaxDist: 130,
  allyMinDist: 45, allyMaxDist: 130,
  elevatedMin: 1, elevatedMax: 2, balanceMaxDiff: 0.15,
  respawnEnemyMinDist: 60, respawnPrevMinDist: 30, invulnTime: 2.0,
  timeBudgetMs: 44,
};
// 市街地D（モール）の開始位置ルール：2〜4チーム・最大16人、半分以上を室内、敵30m以上＆視線なし、味方15m以上
// 復活は敵25m以上＆見えない場所
export const SPAWN_RULES_MALL = {
  enemyMinDist: 30, allyMinDist: 15, indoorRatio: 0.5,
  respawnEnemyMinDist: 25, respawnPrevMinDist: 30, invulnTime: 2.0,
  timeBudgetMs: 64,
};
// 市街地の広さ（playHalf）ごとの開始位置ルール。広い（±148）は今までの値のまま
// ・狭い（±66）：敵45m以上（だめなら35m）・最大100m・味方20m以上・復活は敵から30m以上
// ・狭いの4人チーム：敵40m以上（だめなら30m）・味方15m以上
// ・ふつう（±106）：敵55m以上（だめなら45m）・最大110m・味方30m以上・復活は敵から45m以上
export const SPAWN_RULES_NARROW = {
  ...SPAWN_RULES, enemyMinDist: 45, enemyRelaxMinDist: 35, enemyMaxDist: 100, allyMinDist: 20, respawnEnemyMinDist: 30,
};
export const SPAWN_RULES_NARROW4 = {
  ...SPAWN_RULES_NARROW, enemyMinDist: 40, enemyRelaxMinDist: 30, allyMinDist: 15,
};
export const SPAWN_RULES_MEDIUM = {
  ...SPAWN_RULES, enemyMinDist: 55, enemyRelaxMinDist: 45, enemyMaxDist: 110, allyMinDist: 30, respawnEnemyMinDist: 45,
};
// 市街地のチーム分散アンカー（チームを割り当てる4方向の目安位置。隣同士145m・向かい同士202m）
const SPAWN_ANCHORS4 = [[-20, -101], [101, -20], [20, 101], [-101, 20]];
const SPAWN_CAT = { road: ['street', 'plaza'], indoor: ['center', 'window'], roof: ['roof', 'roofEdge'], river: ['bank'] };
const _spA = new THREE.Vector3(), _spB = new THREE.Vector3(), _spC = new THREE.Vector3(), _spD = new THREE.Vector3();
function _spD3(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
function _spDXZ(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
function _spShuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
  return arr;
}

export class Game {
  constructor(canvas, ui) {
    this.ui = ui;
    this.quality = ui.settings.quality || 'high';
    this.qcfg = QUALITY[this.quality] || QUALITY.high;
    const r = this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, powerPreference: 'high-performance',
      stencil: false, alpha: false, depth: true,
    });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.12;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false;
    r.info.autoReset = false;
    try { setAssetsAnisotropy(r.capabilities.getMaxAnisotropy()); } catch (e) {}
    loadAllAssets();
    try {
      this.post = new PostFX(r);
    } catch (e) {
      console.warn('ポストプロセス初期化に失敗。直接描画に切替', e);
      const rr = r;
      this.post = { enabled: false, params: {}, setSize() {}, setSamples() {}, dispose() {},
        render(sc, cam) { rr.setRenderTarget(null); rr.render(sc, cam); } };
    }
    this.scene = new THREE.Scene();
    const fogColor = new THREE.Color(0x3c3552);
    this.scene.fog = new THREE.FogExp2(fogColor, 0.0042);
    this.scene.background = fogColor;
    this.camera = new THREE.PerspectiveCamera(ui.settings.fov || 66, 16 / 9, 0.05, 1100);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);   // FPSビューモデルをカメラの子として描画するため
    this.viewMode = ui.settings.view === 'fps' ? 'fps' : 'tps';
    this.difficulty = DIFFICULTY[ui.settings.difficulty] ? ui.settings.difficulty : 'normal';
    this._buildViewModel();
    this._setupLights();
    this._setupSky();
    this.stage = STAGES.city_day;
    this._createCity(this.stage);
    this.weapons = new WeaponSystem(this);
    this.actors = []; this.ais = [];
    this.player = null;
    this.phase = 'menu';
    this.allyCommand = null; this.commandTime = 0;
    this.radarRange = RADAR_RANGE;
    this.radarRangeEnd = RADAR_RANGE_END;
    this.radarEndTime = RADAR_END_TIME;
    this.time = 0; this.matchTime = RULES.matchTime; this.matchDuration = RULES.matchTime;
    this._matchStartTime = 0; this._transferDoneTime = -99;
    this.mapSizeKey = 'wide';   // 市街地の広さ（narrow / medium / wide）。河川敷・モールでは null
    this.teams = null;
    this.score = [0, 0];
    this.survivalPoints = [0, 0];
    this.wipeMenuOpen = false; this.fastForward = false; this.playerWiped = false;
    this.camYaw = Math.PI; this.camPitch = -0.08; this.camDist = 3.4; this.camDistCur = 3.4;
    this.camKick = 0; this.camKickP = 0;
    this.shakeAmt = 0;
    this.lockLostT = 0;
    this.spectate = null;
    this.paused = false;
    this.hitstop = 0; this.endSlowT = 0;
    this.ruleOptions = { respawn: false };
    this.commentaryState = null; this._contactT = 0;
    this._lastSpawnIdx = {};      // レイアウトごとの直前の開始位置の組（同じ組を続けて使わない）
    this._forceSpawnIdx = null;   // 検証用：組を固定したいとき（通常は null）
    this.lastSpawn = null;
    this.fps = 60; this._fpsAcc = 0; this._fpsN = 0;
    this._acc = 0; this._shadowTick = 0; this._spread = 0;
    this._lastUpd = 0; this._lastRen = 0;
    this._autoQ = { t: 0, frames: 0, cool: 3 };
    this._prStep = 0;                    // MOBILE_PR_STEPS のインデックス（重いときだけ下がる）
    this._prHist = [];                   // 0.5秒ごとの fps 履歴（平均で判定する）
    this._prCool = 0;                    // 段を下げた直後のクールダウン（秒）
    this._prTest = null;                 // 段下げ後の再計測（改善なしなら戻してロック）
    this._prLocked = false;              // true ならその試合中は二度と解像度を下げない
    this.applyQuality(this.quality, true);
    this.camera.position.set(-30, 35, -60); this.camera.lookAt(0, 5, 0);
  }

  // ---------- 画質 ----------
  applyQuality(q, silent = false) {
    if (!QUALITY[q]) q = 'high';
    // 画質そのものを切り替えたときは、解像度の自動段下げを先頭（2.0）に戻す
    if (q !== this.quality) { this._prStep = 0; this._prHist.length = 0; this._prCool = 0; this._prTest = null; this._prLocked = false; }
    this.quality = q;
    const Q = this.qcfg = QUALITY[q];
    const S = this.ui.settings;
    const prCapEff = Math.min(Q.prCap, MOBILE_PR_STEPS[this._prStep] || MOBILE_PR_STEPS[0]);
    const dpr = Math.min(window.devicePixelRatio || 1, prCapEff);
    this.pixelRatio = Math.max(0.4, dpr * (S.renderScale || 1) * Q.renderScale);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.shadowMap.enabled = Q.shadow > 0;
    this.sun.castShadow = Q.shadow > 0;
    if (Q.shadow > 0) {
      if (this.sun.shadow.mapSize.x !== Q.shadow) {
        this.sun.shadow.mapSize.set(Q.shadow, Q.shadow);
        if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
      }
      const sc = this.sun.shadow.camera;
      const half = Q.shadowFov;
      sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 1; sc.far = 190;
      sc.updateProjectionMatrix();
    }
    this.post.setSamples(Q.samples);
    this.post.enabled = Q.post;
    if (this.post.params) {
      this.post.params.bloom = Q.bloom; this.post.params.vignette = Q.vignette; this.post.params.grain = Q.grain;
      if (Q.bloomThreshold !== undefined) this.post.params.threshold = Q.bloomThreshold;
      if (Q.bloomKnee !== undefined) this.post.params.knee = Q.bloomKnee;
      this.post.params.ao = Q.ao || 0;
      if (Q.sat !== undefined) this.post.params.sat = Q.sat;
      if (Q.contrast !== undefined) this.post.params.contrast = Q.contrast;
      this.post.params.exposure = (S.exposure || 1.0) * (this.envExposure || 1);
    }
    this.renderer.toneMappingExposure = 1.12 * (S.exposure || 1.0) * (this.envExposure || 1);
    for (let i = 0; i < this.roomLights.length; i++) this.roomLights[i].visible = i < (Q.pLight || 0);
    // アウトラインは画質に応じて切替（モバイル・最低画質は省略して軽く）
    if (this.actors) for (const a of this.actors) if (a.human) {
      a.human.setOutlineEnabled(!!Q.outline);
      if (a.applyShadowMode) a.applyShadowMode(Q);
      else { a.human.castMaxLod = Q.actorShadowLod === undefined ? 1 : Q.actorShadowLod; a.human._applyCast(); }
    }
    if (this.city && this.city.setQualityLook) this.city.setQualityLook(Q);
    if (q === 'mobile' && this._crowd) this._applyCrowdShadow(true);
    else if (this._crowd && this.quality !== 'mobile') {
      this._crowd = false;
      if (this.city && this.city.setCrowdMode) this.city.setCrowdMode(false);
    }
    void silent;
    this.resize();
  }

  // 近くに人が多い時（mobile）：街の遠くの部分も軽くする（装飾の間引き・木と外周セクターの距離短縮・影の範囲縮小）
  // しきい値: カメラから22m以内に4人以上（5人が12m付近に集まる場面から作動）
  _updateCrowd() {
    if (this.quality !== 'mobile') { if (this._crowd) this._applyCrowdState(false); return; }
    const cam = this.camera.position;
    let near = 0;
    const r2 = 22 * 22;
    for (const a of this.actors) if (!a.dead && a.pos.distanceToSquared(cam) < r2) near++;
    const want = this._crowd ? near >= 3 : near >= 4;   // 境目で木や影がちらつかないよう、戻す側は1人ぶん余裕を持たせる
    if (want !== this._crowd) this._applyCrowdState(want);
  }
  _applyCrowdState(on) {
    this._crowd = !!on;
    if (this.city && this.city.setCrowdMode) this.city.setCrowdMode(this._crowd);
    this._applyCrowdShadow(this._crowd);
  }
  _applyCrowdShadow(on) {
    const Q = this.qcfg;
    if (!this.sun || !this.sun.shadow || !this.sun.shadow.camera || !(Q.shadow > 0)) return;
    const sc = this.sun.shadow.camera;
    const half = on ? Math.min(Q.shadowFov, 22) : Q.shadowFov;
    if (sc.right !== half) { sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.updateProjectionMatrix(); }
  }
  // 街（木・外周セクター）に渡す画質設定。混雑時は木のLOD切替と外周セクターのフェードを早める
  _cityQcfg() {
    if (!this._crowd) return this.qcfg;
    const Q = this.qcfg;
    const fog = !!(this.stage && this.stage.env === 'fog');
    if (!this._crowdQ || this._crowdQBase !== Q || this._crowdQFog !== fog) {
      this._crowdQBase = Q; this._crowdQFog = fog;
      // 霧雪はもともと霧が濃いので、混雑時は木と外周セクターをさらに手前で切り替える（遠いビルは霧にほぼ隠れる）
      this._crowdQ = fog ? { ...Q, treeMidDist: 1.5, treeFarDist: 4.5, sectorNear: 24, sectorFar: 36 }
                        : { ...Q, treeMidDist: 2.0, treeFarDist: 6, sectorNear: 34, sectorFar: 46 };
    }
    return this._crowdQ;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.post.setSize(w, h, this.pixelRatio);
    if (this.weapons) this.weapons.particles.mat.uniforms.uScale.value = h * this.pixelRatio * 0.6;
    if (this.city && this.city.setDustScale) this.city.setDustScale(h * this.pixelRatio * 0.4);   // 崩壊の砂ぼこりは小さめ（city.js の上限72pxに合わせ軽量化）
  }

  _setupLights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0x9db8ee, 0x33344e, 0.62); s.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0x3f4668, 0.26); s.add(this.ambient);
    // 暖かい太陽（アニメの明るい日差し）
    const sun = this.sun = new THREE.DirectionalLight(0xffd29c, 3.35);
    this.sunDir = new THREE.Vector3(-0.72, 0.44, -0.5).normalize();
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = -46; sc.right = 46; sc.top = 46; sc.bottom = -46; sc.near = 1; sc.far = 190;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035; sun.shadow.radius = 1.6;
    s.add(sun); s.add(sun.target);
    // 逆光のフィル（鮮やかな青の影を作る）
    this.fill = new THREE.DirectionalLight(0x6a8dff, 0.58);
    this.fill.position.set(0.7, 0.5, 0.6); s.add(this.fill);
    // カメラ方向のフィル（顔・手元を見やすくする）
    this.camFill = new THREE.DirectionalLight(0xdfe8ff, 0.52);
    s.add(this.camFill); s.add(this.camFill.target);
    this.roomLights = [];
    for (let i = 0; i < 6; i++) { const l = new THREE.PointLight(0xffd9a8, 0, 24, 1.35); s.add(l); this.roomLights.push(l); }
    this._lightT = 0;
  }

  // ---------- FPS（一人称）ビューモデル：右手前に構える腕＋武器 ----------
  _buildViewModel() {
    const cam = this.camera;
    this.vmRoot = new THREE.Group();
    this.vmRoot.name = 'fps-viewmodel';
    this.vmRoot.visible = false;
    cam.add(this.vmRoot);
    // 一人称の腕もキャラと同じ PBR マテリアル（袖・アクセント・手袋）で、背景と同じ光を受ける
    this.vmSuitMat = new THREE.MeshStandardMaterial({ color: 0xe9eef7, roughness: 0.84, metalness: 0.0, envMapIntensity: 0.55 });
    this.vmAccentMat = new THREE.MeshStandardMaterial({ color: 0x2f6dff, roughness: 0.6, metalness: 0.1, envMapIntensity: 0.6 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x22262f, roughness: 0.5, metalness: 0.08, envMapIntensity: 0.6 });
    this.vmWeapon = new THREE.Group();
    this.vmWeapon.position.set(0.23, -0.215, -0.46);
    this.vmRoot.add(this.vmWeapon);
    const vmMats = { suit: this.vmSuitMat, accent: this.vmAccentMat, glove: gloveMat };
    // 右腕（グリップを握る）と左腕（フォアグリップを添える）。前腕と手袋を別々に配置する。
    this.vmArmR = new THREE.Group(); this.vmArmL = new THREE.Group();
    const place = (obj, p, r) => { obj.position.set(p[0], p[1], p[2]); obj.rotation.set(r[0], r[1], r[2]); return obj; };
    this.vmArmR.add(
      place(makeViewForearm(vmMats), [0.44, -0.475, -0.19], [-0.50, 0.28, 0.38]),
      place(makeViewHand('R', vmMats), [0.25, -0.255, -0.47], [-0.42, 0.2, 0.34]),
    );
    this.vmArmL.add(
      place(makeViewForearm(vmMats), [0.17, -0.52, -0.33], [-0.72, -0.5, -0.38]),
      place(makeViewHand('L', vmMats), [0.155, -0.275, -0.60], [-0.6, -0.32, -0.34]),
    );
    // 手首のトリオン発光リング（視界の邪魔をしない小さな輪）
    this.vmRingMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.4, 2.4), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ringR = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.007, 5, 16), this.vmRingMat);
    ringR.position.set(0.262, -0.27, -0.455); ringR.rotation.set(0.5, 0.3, 0.2);
    this.vmRing = ringR; this.vmArmR.add(ringR);
    this.vmRoot.add(this.vmArmR, this.vmArmL);
    this.vmRoot.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; } });
    this.vmModels = {}; this._vmShown = null; this._vmAds = 0;
  }

  _ensureVMWeapon(key) {
    let m = this.vmModels[key];
    if (!m) {
      m = makeWeaponModel(key);
      m.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.renderOrder = 3; } });
      m.visible = false;
      this.vmWeapon.add(m);
      this.vmModels[key] = m;
    }
    return m;
  }

  _showVMWeapon(key) {
    if (this._vmShown === key) return;
    this._vmShown = key;
    for (const k in this.vmModels) this.vmModels[k].visible = false;
    const m = this._ensureVMWeapon(key);
    m.visible = true;
    const w = WEAPONS[key];
    const melee = w && w.kind === 'melee';
    // モデルごとに手元での大きさを調整（cube系は小さいので控えめ、銃・刀はやや大きめ）
    const sc = w.model === 'cube' ? 0.72 : w.model === 'launcher' ? 0.85 : (w.model === 'rifle' || w.model === 'rifleS' || w.model === 'cannon') ? 0.9 : melee ? 1.1 : 1.0;
    m.scale.setScalar(sc);
    // 近接は左手を添えない
    this.vmArmL.visible = !melee;
  }

  _updateViewModel(dt) {
    if (!this.vmRoot) return;
    const p = this.player;
    const fps = this.viewMode === 'fps' && p && !p.dead && !this.freeCam && (this.phase === 'playing' || this.phase === 'countdown');
    if (!fps) { this.vmRoot.visible = false; return; }
    const w = p.weapon;
    this._showVMWeapon(p.weaponKey);
    const sniperAds = p.ads && w.kind === 'sniper';
    this.vmRoot.visible = !sniperAds;
    if (sniperAds) return;
    const t = this.time;
    const sp = Math.hypot(p.vel.x, p.vel.z);
    const moving = Math.min(1, sp / 7);
    const adsK = p.ads ? 1 : 0;
    this._vmAds += (adsK - this._vmAds) * (1 - Math.exp(-dt * 14));
    const a = this._vmAds;
    const melee = w.kind === 'melee';
    const baseX = melee ? 0.30 : 0.25, baseY = melee ? -0.255 : -0.235, baseZ = melee ? -0.40 : -0.56;
    const adsX = melee ? 0.20 : 0.0, adsY = melee ? -0.20 : -0.155, adsZ = melee ? -0.36 : -0.44;
    const rx = p.anim.recoil || 0;
    const swayX = Math.sin(t * 1.3) * 0.003 + Math.sin(t * (3.5 + sp * 0.8)) * 0.010 * moving * (1 - a * 0.7);
    const swayY = Math.cos(t * 2.1) * 0.002 + Math.abs(Math.sin(t * (3.5 + sp * 0.8))) * 0.012 * moving * (1 - a * 0.7);
    const reloadK = p.reloadDur > 0 && p.reloadT > 0 ? Math.sin(Math.min(1, 1 - p.reloadT / p.reloadDur) * Math.PI) : 0;
    this.vmWeapon.position.set(
      baseX + (adsX - baseX) * a + swayX,
      baseY + (adsY - baseY) * a + swayY - p.anim.landK * 0.05 - reloadK * 0.10,
      baseZ + (adsZ - baseZ) * a + rx * 0.06 + reloadK * 0.03,
    );
    let rotX = (melee ? -0.38 : 0.02) + rx * 0.5 + p.anim.landK * 0.08 - reloadK * 0.55;
    let rotY = (melee ? 0.55 : 0.0) - a * (melee ? 0.32 : 0.06);
    let rotZ = (melee ? 0.35 : 0.0) + reloadK * 0.5;
    if (melee && p.anim.slashT > 0) {
      const k = 1 - p.anim.slashT / Math.max(0.001, p.anim.slashDur);
      const swing = Math.sin(k * Math.PI);
      rotY += swing * (p.anim.slashStep === 1 ? -1.5 : 1.3);
      rotZ += swing * (p.anim.slashStep === 2 ? -0.9 : 0.55);
      rotX += swing * 0.25;
    }
    this.vmWeapon.rotation.set(rotX, rotY, rotZ);
    // 腕を武器の動きに少し追従させる
    this.vmArmR.position.set(swayX * 0.5, swayY * 0.5 - reloadK * 0.05, rx * 0.02);
    this.vmArmL.position.set(swayX * 0.5, swayY * 0.5, 0);
  }

  _setupSky() {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { sunDir: { value: this.sunDir }, night: { value: 0 }, overcast: { value: 0 }, dusk: { value: 0 }, cloudTex: { value: cloudTexture() } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; }`,
      fragmentShader: `varying vec3 vDir; uniform vec3 sunDir; uniform float night; uniform float overcast; uniform float dusk; uniform sampler2D cloudTex;
        void main(){
          vec3 d = normalize(vDir);
          float h = d.y;
          // 環境ごとの空の色（昼→夕方→夜）
          vec3 zen = mix(mix(vec3(0.075,0.25,0.60), vec3(0.15,0.14,0.38), dusk), vec3(0.008,0.012,0.045), night);
          vec3 midc = mix(mix(vec3(0.30,0.53,0.86), vec3(0.62,0.38,0.47), dusk), vec3(0.022,0.035,0.10), night);
          vec3 hor = mix(mix(vec3(0.74,0.84,0.94), vec3(1.00,0.64,0.36), dusk), vec3(0.085,0.115,0.23), night);
          // 曇天（霧雪）は全体を灰色へ
          float ov = overcast;
          zen = mix(zen, vec3(0.42,0.46,0.52), ov);
          midc = mix(midc, vec3(0.60,0.64,0.69), ov);
          hor = mix(hor, vec3(0.80,0.82,0.85), ov);
          vec3 col = mix(hor, midc, smoothstep(0.0, 0.16, h));
          col = mix(col, zen, smoothstep(0.12, 0.68, h));
          vec3 sd3 = normalize(sunDir);
          float sd = max(0.0, dot(d, sd3));
          // 太陽の方向の光の帯（夕方は特に強く）
          float horizBand = exp(-abs(h) * 9.0);
          col += vec3(1.0,0.55,0.28) * pow(sd, 3.0) * horizBand * (0.22 + 0.6 * dusk) * (1.0 - night * 0.6) * (1.0 - ov * 0.8);
          // 雲（焼いた密度マップを2枚重ねてサンプル）
          if (h > 0.0) {
            vec2 cuv = d.xz / (h + 0.16) * 0.085 + vec2(0.13, 0.42);
            float c1 = texture2D(cloudTex, cuv).r;
            float c2 = texture2D(cloudTex, cuv * 2.4 + vec2(0.37, 0.11)).r;
            float cov = c1 * 0.66 + c2 * 0.34;
            float cl = smoothstep(0.44 - ov * 0.22, 0.82 - ov * 0.13, cov);
            float cfade = smoothstep(0.0, 0.14, h) * (1.0 - smoothstep(0.6, 0.98, h) * 0.35);
            vec3 cloudLit = mix(vec3(1.02, 0.96, 0.9), vec3(1.0, 0.62, 0.42), dusk * 0.7);
            cloudLit = mix(cloudLit, vec3(0.88, 0.9, 0.93), ov);
            cloudLit = mix(cloudLit, vec3(0.10, 0.13, 0.22), night);
            float bright = clamp(0.72 + 0.55 * pow(sd, 2.0) + 0.3 * (1.0 - c2), 0.0, 1.4);
            vec3 cloudCol = cloudLit * bright;
            cloudCol = mix(cloudCol, hor * 1.04, (1.0 - smoothstep(0.02, 0.34, h)) * 0.55);
            col = mix(col, cloudCol, clamp(cl * cfade * mix(0.78, 1.0, ov), 0.0, 1.0));
          }
          // 太陽の円盤と光背
          float open = 1.0 - ov * 0.88;
          float sunUp = smoothstep(-0.05, 0.08, sd3.y);
          col += (vec3(1.0,0.85,0.66) * pow(sd, 48.0) * 0.9 + vec3(1.0,0.96,0.86) * smoothstep(0.9992, 0.9998, sd) * 10.0) * open * (1.0 - night) * sunUp;
          // 月と星（夜）
          float md = max(0.0, dot(d, normalize(vec3(0.35,0.55,-0.4))));
          col += vec3(0.85,0.9,1.0) * smoothstep(0.9992, 0.99985, md) * night * 2.2 * open + vec3(0.25,0.35,0.6) * pow(md, 60.0) * night * 0.5 * open;
          if (night > 0.01) {
            vec2 sp = floor(d.xz / (abs(d.y) + 0.3) * 220.0);
            float st = step(0.9984, fract(sin(dot(sp, vec2(12.9898, 78.233))) * 43758.5453));
            col += vec3(0.9, 0.95, 1.0) * st * smoothstep(0.15, 0.5, h) * night * 2.2 * (1.0 - ov);
          }
          if (h < 0.0) col = mix(hor * 0.6, mix(vec3(0.09,0.095,0.10), vec3(0.02,0.025,0.04), night), smoothstep(0.0, -0.25, h));
          // 空気遠近の霞：地平線付近を空の色へ寄せる
          col = mix(col, hor, (1.0 - smoothstep(0.0, 0.22, abs(h))) * (0.22 + 0.5 * ov));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.skyMat = mat;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(820, 32, 16), mat);
    this.sky.renderOrder = -1;
    this.scene.add(this.sky);
    this._pmrem = null; this._envScene = null; this._envSkyMat = null; this._envRT = null;
  }

  // 空の見た目に合わせて環境マップ（PMREM）を作り直す（ガラスや金属の映り込みに使う）
  _updateEnvMap(env) {
    try {
      if (!this._pmrem) this._pmrem = new THREE.PMREMGenerator(this.renderer);
      if (!this._envScene) {
        this._envSkyMat = new THREE.ShaderMaterial({
          side: THREE.BackSide, depthWrite: false, fog: false,
          uniforms: { sunDir: { value: this.sunDir }, night: { value: 0 }, overcast: { value: 0 }, dusk: { value: 0 }, cloudTex: { value: cloudTexture() } },
          vertexShader: this.skyMat.vertexShader, fragmentShader: this.skyMat.fragmentShader,
        });
        this._envScene = new THREE.Scene();
        this._envScene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 12), this._envSkyMat));
        this._envGround = new THREE.Mesh(new THREE.SphereGeometry(19, 16, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
          new THREE.MeshBasicMaterial({ color: 0x14161c, side: THREE.BackSide }));
        this._envScene.add(this._envGround);
      }
      const su = this.skyMat.uniforms, eu = this._envSkyMat.uniforms;
      eu.night.value = su.night.value; eu.overcast.value = su.overcast.value; eu.dusk.value = su.dusk.value;
      eu.sunDir.value.copy(this.sunDir);
      const gc = { day: 0x646a72, dusk: 0x5a463e, night: 0x0a0c14, fog: 0x7e8288 }[env] || 0x646a72;
      this._envGround.material.color.set(gc);
      const rt = this._pmrem.fromScene(this._envScene, 0.035, 0.1, 100);
      const old = this._envRT;
      this.scene.environment = rt.texture;
      this._envRT = rt;
      if (old && old !== rt) old.dispose();
    } catch (e) { console.warn('env map failed', e); }
  }

  // ---------- ステージ・環境 ----------
  _createCity(stage) {
    if (this.city) this.city.dispose();
    this.city = new City(this.scene, { layout: stage.layout, env: stage.env, collapse: this.ui.settings.buildingCollapse !== false });
    this.city.build();
    if (this.city.warmCollapseShaders) this.city.warmCollapseShaders(this.renderer, this.camera);
    if (this.city.setQualityLook) this.city.setQualityLook(this.qcfg);
    if (this._crowd && this.city.setCrowdMode) this.city.setCrowdMode(true);
    this.city.onTileBreak = (tile, p, attacker) => this._onTileBreak(tile, p, attacker);
    // 広さ（playHalf）が変わったら、開始位置の候補と視線キャッシュを必ず作り直す
    this.city.onPlayHalfChange = () => { this._spawnCand = null; this._spawnLos = null; this._spawnZones = null; };
    // 建物の崩壊：予告・崩落（ダメージと退避）・完了（実況と候補の作り直し）
    this.city.onCollapseWarning = (b, reason) => this._onCollapseWarning(b, reason);
    this.city.onCollapseSink = (b) => this._onCollapseSink(b);
    this.city.onCollapseDone = (b) => this._onCollapseDone(b);
    this.city.onCollapseChange = () => { this._spawnCand = null; this._spawnLos = null; this._spawnZones = null; };
    if (this.city.setDustScale) this.city.setDustScale(window.innerHeight * (this.pixelRatio || 1) * 0.4);
    this._applyEnvironment(stage.env);
    if (this.ui && this.ui.mmBase !== undefined) this.ui._buildMinimapBase();
    return this.city;
  }

  setStage(key) {
    const st = STAGES[key] || STAGES.city_day;
    if (this.stage && this.stage.key === st.key && this.city) return this.stage;
    this.stage = st;
    this._createCity(st);
    return st;
  }

  _applyEnvironment(env) {
    const sky = this.skyMat.uniforms;
    sky.night = sky.night || { value: 0 };
    sky.overcast = sky.overcast || { value: 0 };
    sky.dusk = sky.dusk || { value: 0 };
    const setLight = (hemiSky, hemiGround, hemiI, amb, ambI, sunColor, sunI, fillI, fogColor, fogDensity) => {
      this.hemi.color.set(hemiSky); this.hemi.groundColor.set(hemiGround); this.hemi.intensity = hemiI;
      this.ambient.color.set(amb); this.ambient.intensity = ambI;
      this.sun.color.set(sunColor); this.sun.intensity = sunI;
      this.fill.intensity = fillI; this.camFill.intensity = fillI < 0.3 ? 0.25 : 0.5;
      this.scene.fog.color.set(fogColor); this.scene.fog.density = fogDensity;
      this.scene.background = this.scene.fog.color;
    };
    if (env === 'night') {
      sky.night.value = 1; sky.overcast.value = 0; sky.dusk.value = 0;
      // 夜：青い月明かりと街の灯り。路面の質感がかろうじて見える程度に持ち上げる
      setLight(0x33477e, 0x10131f, 0.46, 0x232b50, 0.24, 0xb6c8ff, 0.9, 0.36, 0x0e1526, 0.0044);
      this.sunDir.set(-0.35, 0.72, -0.4).normalize();
      this.roomLights.forEach(l => { l.color.set(0xffd9a8); l.distance = 26; });
      this.envExposure = 1.22;
    } else if (env === 'fog') {
      sky.night.value = 0; sky.overcast.value = 1; sky.dusk.value = 0;
      // 霧雪：冷たい青灰色の曇天。白飛びしすぎないよう少し沈めた霧色
      setLight(0xbcc8dc, 0x54585f, 0.9, 0x74808f, 0.4, 0xdfe7f2, 1.35, 0.5, 0xb9c4d4, 0.021);
      this.sunDir.set(-0.72, 0.5, -0.5).normalize();
      this.roomLights.forEach(l => l.color.set(0xffe8c0));
      this.envExposure = 0.98;
    } else if (env === 'dusk') {
      sky.night.value = 0; sky.overcast.value = 0.16; sky.dusk.value = 1;
      // 夕方：低い茜色の太陽と紫がかった空、長い影
      setLight(0x97a4e6, 0x4a3a44, 0.78, 0x564860, 0.30, 0xff9d62, 3.4, 0.58, 0xbd8d7c, 0.0028);
      // 河川敷は遠景のビル群をフォグで霞ませて奥行きを出す（数を減らした分、強めに）
      if (this.city && this.city.layout === 'river') this.scene.fog.density = 0.0054;
      this.sunDir.set(-0.72, 0.34, -0.5).normalize();
      this.envExposure = 1.05;
    } else {
      // 昼：澄んだ青空と暖かい日差し、遠景が霞む空気遠近
      sky.night.value = 0; sky.overcast.value = 0.0; sky.dusk.value = 0;
      setLight(0xbcd4ff, 0x62625a, 0.80, 0x56648c, 0.26, 0xffe2b4, 3.35, 0.52, 0xc6d6ea, 0.0024);
      this.sunDir.set(-0.52, 0.70, -0.50).normalize();
      this.envExposure = 1.0;
    }
    // 露出を環境に合わせる（applyQuality 側の値と合わせる）
    const st = this.ui.settings;
    this.renderer.toneMappingExposure = 1.12 * (st.exposure || 1.0) * (this.envExposure || 1);
    if (this.post && this.post.params) this.post.params.exposure = (st.exposure || 1.0) * (this.envExposure || 1);
    this.skyMat.needsUpdate = true;
    this._updateEnvMap(env);
    if (this.city && this.city.setEnvLook) this.city.setEnvLook(env);
    // 雪（霧ステージ）
    this._setSnow(env === 'fog' ? 2600 : 0);
  }

  _setSnow(count) {
    if (this.snow) {
      this.scene.remove(this.snow);
      this.snow.geometry.dispose(); this.snow.material.dispose();
      this.snow = null;
    }
    if (!count) return;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const spd = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 130;
      pos[i * 3 + 1] = Math.random() * 40;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 130;
      spd[i] = 1.2 + Math.random() * 2.2;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.17, map: snowDotTexture(), transparent: true, opacity: 0.9, depthWrite: false, sizeAttenuation: true });
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false; pts.renderOrder = 6;
    this.scene.add(pts);
    this.snow = pts; this.snowSpd = spd; this.snowCount = count;
  }

  _updateSnow(dt) {    if (!this.snow) return;
    const arr = this.snow.geometry.attributes.position.array;
    const c = this.camera.position;
    for (let i = 0; i < this.snowCount; i++) {
      let x = arr[i * 3], y = arr[i * 3 + 1], z = arr[i * 3 + 2];
      y -= this.snowSpd[i] * dt * 3.0;
      x += Math.sin(this.time * 0.7 + i) * dt * 0.6;
      // カメラ周辺の箱に包む
      if (y < -2) { y += 42; x = (Math.random() - 0.5) * 130; z = (Math.random() - 0.5) * 130; }
      if (x - (c.x % 130) > 65) x -= 130;
      arr[i * 3] = x; arr[i * 3 + 1] = y; arr[i * 3 + 2] = z;
    }
    this.snow.geometry.attributes.position.needsUpdate = true;
    this.snow.position.set(c.x, 0, c.z);
  }

  // ---------- 市街地の広さ（狭い／ふつう／広い） ----------
  // 戦場の広さを変える。街は作り直さない（city.setPlayHalf が moveBody の端・経路点の範囲・境界の壁を切り替える）。
  // 広さを変えたら開始位置の候補（_spawnCand）と視線キャッシュ（_spawnLos）を必ず作り直す。
  setPlayHalf(half) {
    const city = this.city;
    if (!city) return 0;
    const H = city.layout === 'city' ? city.setPlayHalf(half) : city.worldHalf;
    this._spawnCand = null; this._spawnLos = null; this._spawnZones = null;
    return H;
  }

  _resolveMapSize(setup, sizes) {
    const nT = sizes.length;
    let key = setup && setup.mapSize;
    if (!MAP_SIZES[key]) key = defaultMapSize(nT);
    if (MAP_SIZES[key].maxTeams < nT) key = narrowestValidMapSize(nT);
    return key;
  }

  // レイアウトと playHalf と人数から開始位置ルールを選ぶ（河川敷・モール・広いは今までの SPAWN_RULES のまま）
  _spawnRulesFor(layout, half, sizes) {
    if (layout !== 'city' || half == null) return SPAWN_RULES;
    if (half >= CITY_WORLD_HALF - 0.001) return SPAWN_RULES;
    if (half >= 106 - 0.001) return SPAWN_RULES_MEDIUM;
    const four = Array.isArray(sizes) && sizes.some(n => n >= 4);
    return four ? SPAWN_RULES_NARROW4 : SPAWN_RULES_NARROW;
  }

  _playHalfFor(layout) {
    if (layout === 'city') return this.city.playHalf != null ? this.city.playHalf : CITY_WORLD_HALF;
    return this.city.worldHalf;
  }

  _spawnAnchors(layout) {
    if (layout !== 'city') return SPAWN_ANCHORS4;
    const H = this._playHalfFor('city');
    if (H >= CITY_WORLD_HALF - 0.001) return SPAWN_ANCHORS4;
    // 広さに合わせてアンカーを内側へ縮める（チームごとの区域が範囲内に収まるように）
    const s = H / CITY_WORLD_HALF;
    return SPAWN_ANCHORS4.map(([x, z]) => [+(x * s).toFixed(2), +(z * s).toFixed(2)]);
  }

  // ---------- 開始位置（1人ずつランダム） ----------
  _buildSpawnCandidates() {
    const city = this.city;
    const layout = city.layout === 'river' ? 'river' : city.layout === 'mall' ? 'mall' : 'city';
    const half = this._playHalfFor(layout);
    if (this._spawnCand && this._spawnCand.city === city && this._spawnCand.layout === layout && this._spawnCand.half === half) return this._spawnCand;
    const R = BODY.radius;
    const freeAt = (x, y, z) => {
      let hit = false;
      city._query(x - R - 0.05, z - R - 0.05, x + R + 0.05, z + R + 0.05, (c) => {
        if (!c.active || c.kind === 'bound') return;
        if (c.maxY <= y + 0.5 || c.minY >= y + 1.78) return;
        if (x + R > c.minX && x - R < c.maxX && z + R > c.minZ && z - R < c.maxZ) hit = true;
      });
      if (hit) return false;
      const g = city.groundHeight(x, z, R * 0.6, y + 0.45);
      return Math.abs(g - y) < 0.08;
    };
    const list = [];
    for (const n of city.nodes) {
      let cat = null;
      if (layout === 'river') {
        if (SPAWN_CAT.river.includes(n.kind)) cat = 'road';
      } else if (layout === 'mall') {
        // モール：室内（1F〜3Fの通路・窓際・店内）／屋上／屋外（道路・歩道）
        if (n.b && n.b.mall) {
          if (n.y < 11.5 && (n.kind === 'center' || n.kind === 'window' || n.kind === 'store')) cat = 'indoor';
          else if (n.y >= 11.5 && (n.kind === 'roof' || n.kind === 'roofEdge')) cat = 'roof';
        } else if (!n.b && n.kind === 'street') cat = 'road';
      } else if (SPAWN_CAT.road.includes(n.kind)) cat = 'road';
      else if (n.b && SPAWN_CAT.indoor.includes(n.kind) && n.y < n.b.height - 0.01) cat = 'indoor';
      else if (n.b && SPAWN_CAT.roof.includes(n.kind)) cat = 'roof';
      if (!cat) continue;
      const x = n.x, y = n.y, z = n.z;
      if (Math.abs(x) > half - 1.5 || Math.abs(z) > half - 1.5) continue;
      if (!freeAt(x, y, z)) continue;
      list.push({
        id: n.id, x, y, z, cat, kind: n.kind,
        floor: n.b ? (n.b.mall ? (cat === 'roof' ? 3 : Math.round(n.y / FLOOR_H)) : (cat === 'roof' ? n.b.floors : Math.round(n.y / FLOOR_H))) : 0,
        bId: n.b ? n.b.id : -1, floors: n.b ? n.b.floors : 0,
        bank: layout === 'river' ? Math.sign(z) : 0,
      });
    }
    // 河川敷は4人×4チームでも両岸の左右4区域に分けられるよう、ナビ格子（rows:62,76,90,102）より細かい間隔の平地候補も足す
    // （障害物に当たらない・接地している点だけ。6〜7列の深さ約56mが使える）
    if (layout === 'river') {
      let sid = 90000;
      const zrows = [48, 56, 64, 72, 80, 88, 96, 104];
      for (const s of [-1, 1]) for (const zr of zrows) for (let x = -100; x <= 100; x += 5) {
        const z = s * zr;
        if (Math.abs(x) > half - 1.5 || Math.abs(z) > half - 1.5) continue;
        const gy = city.groundHeight(x, z, R * 0.6, 0.45);
        if (Math.abs(gy) > 0.06) continue;
        if (!freeAt(x, gy, z)) continue;
        let near = false;
        for (const c of list) { if (Math.abs(c.x - x) < 2.2 && Math.abs(c.z - z) < 2.2) { near = true; break; } }
        if (near) continue;
        list.push({ id: sid++, x, y: gy, z, cat: 'road', floor: 0, bId: -1, floors: 0, bank: Math.sign(z) });
      }
    }
    this._spawnCand = { city, layout, half, list };
    return this._spawnCand;
  }

  // 2地点の間に視線が通らないか（目↔胴・目↔目・胴↔胴のどれも遮られる）
  // 実際に置く座標（小数点2桁丸め）で判定する（丸めで壁の隙間が変わるのを防ぐ）
  _spawnNoSight(a, b) {
    const city = this.city;
    const ax = Math.round(a.x * 100) / 100, ay = Math.round(a.y * 100) / 100, az = Math.round(a.z * 100) / 100;
    const bx = Math.round(b.x * 100) / 100, by = Math.round(b.y * 100) / 100, bz = Math.round(b.z * 100) / 100;
    _spA.set(ax, ay + 1.62, az); _spB.set(ax, ay + 1.0, az);
    _spC.set(bx, by + 1.62, bz); _spD.set(bx, by + 1.0, bz);
    if (city.lineOfSight(_spA, _spD)) return false;
    if (city.lineOfSight(_spC, _spB)) return false;
    if (city.lineOfSight(_spA, _spC)) return false;
    if (city.lineOfSight(_spB, _spD)) return false;
    return true;
  }

  // 開けた方向（体の高さ[膝・胸・目]で一番遠くまで抜ける向き。低い家具や遮蔽物も避ける）
  _openYawAt(x, y, z) {
    const city = this.city;
    const o = _spA;
    const d = _spB;
    const N = 24;
    let bestD = -1, best = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      d.set(-Math.sin(a), 0, -Math.cos(a));
      let dist = 60;
      for (const hy of [0.55, 1.15, 1.62]) {
        const h = city.raycast(o.set(x, y + hy, z), d, 60);
        dist = Math.min(dist, h ? h.t : 60);
      }
      if (dist > bestD + 0.05) { bestD = dist; best = [a]; }
      else if (Math.abs(dist - bestD) <= 0.05) best.push(a);
    }
    return best.length ? best[(Math.random() * best.length) | 0] : Math.random() * Math.PI * 2;
  }

  _spawnSniperOf(team) {
    const ms = team.members.slice(0, Math.max(1, Math.min(MAX_MEMBERS, team.count || team.members.length)));
    return ms.findIndex(m => (m.role || '').includes('狙撃') || WEAPONS[m.main].kind === 'sniper');
  }

  // チーム別の担当地域（市街地＝4アンカーへのVoronoi分割、河川敷＝両岸×左右の4区域）
  // 河川敷は同じ岸の左右チーム同士が常に70m以上離れるよう、中央±35mは使わない（両岸のz差は約124mあるので岸をまたぐと自動で70m以上）
  _buildSpawnZones(layout, list) {
    const half = this._playHalfFor(layout);
    if (this._spawnZones && this._spawnZones.list === list && this._spawnZones.layout === layout && this._spawnZones.half === half) return this._spawnZones;
    const pools = [[], [], [], []];
    if (layout === 'river') {
      const M = 35;
      for (const c of list) {
        if (c.x < -M) pools[(c.bank < 0 ? 0 : 2) + 0].push(c);
        else if (c.x > M) pools[(c.bank < 0 ? 0 : 2) + 1].push(c);
      }
    } else {
      const anchors = this._spawnAnchors(layout);
      for (const c of list) {
        let best = 0, bd = 1e18;
        for (let k = 0; k < 4; k++) {
          const a = anchors[k];
          const d = (c.x - a[0]) * (c.x - a[0]) + (c.z - a[1]) * (c.z - a[1]);
          if (d < bd) { bd = d; best = k; }
        }
        pools[best].push(c);
      }
    }
    this._spawnZones = { list, layout, half, pools };
    return this._spawnZones;
  }

  // チームごとの担当区域を決める。市街地は4方向のアンカーから均等に割り当てる（2チーム＝向かい、3チーム＝3方向、4チーム＝4方向）
  _teamZonesFor(layout, nT) {
    if (layout === 'river') {
      if (nT === 2) {
        const bank = Math.random() < 0.5 ? 0 : 1;
        const h0 = Math.random() < 0.5 ? 0 : 1, h1 = Math.random() < 0.5 ? 0 : 1;
        return [bank * 2 + h0, (1 - bank) * 2 + h1];
      }
      const z = [0, 1, 2, 3];
      for (let i = z.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = z[i]; z[i] = z[j]; z[j] = t; }
      return z.slice(0, nT);
    }
    const rot = (Math.random() * 4) | 0, dir = Math.random() < 0.5 ? 1 : -1;
    const idx = (k) => (((rot + dir * k) % 4) + 4) % 4;
    if (nT === 2) return [idx(0), idx(2)];
    if (nT === 3) {
      const skip = (Math.random() * 4) | 0;
      return [0, 1, 2, 3].filter(k => k !== skip).map(idx);
    }
    return [idx(0), idx(1), idx(2), idx(3)];
  }

  // 1チームぶん（size人）の候補を、距離で絞られたプールから選ぶ。
  // 自チーム同士は水平45m以上・3Dで130m以内。狙撃手は高い場所の先頭（屋上優先→上の階）に割り当てる。
  // 4人など人数が多い時も見つけられるよう、判定済み候補をランダム順でたどるバックトラック（上限付き）で探す。
  // hidden(c)：相手チームから見えないかの判定（重いので、実際に置いてみる候補だけに使う）
  _pickTeamNodesFromPools(road, elev, size, sniperIdx, k, hidden = null, R = SPAWN_RULES) {
    // 座標はあとで小数点2桁に丸めるので、境界ぴったりを避ける余白を取る
    const okWith = (c, arr) => {
      if (!c) return false;
      for (const o of arr) {
        if (o.id === c.id) return false;
        if (_spDXZ(c, o) < R.allyMinDist + 0.05 || _spD3(c, o) > R.allyMaxDist - 0.05) return false;
      }
      return true;
    };
    const kk = Math.min(k, size, elev.length);
    const roadNeed = size - kk;
    if (road.length < roadNeed || elev.length < kk) return null;
    const chosen = [];
    let sniperNode = null;
    if (kk > 0 && sniperIdx >= 0) {
      const roof = elev.filter(c => c.cat === 'roof'), up = elev.filter(c => c.cat === 'indoor' && c.floor >= 1);
      let got = null, guard = 0;
      while (guard++ < 60 && !got) {
        const pf = (roof.length && (Math.random() < 0.65 || !up.length)) ? roof : (up.length ? up : elev);
        const c = pf[(Math.random() * pf.length) | 0];
        if (okWith(c, chosen) && (!hidden || hidden(c))) got = c;
      }
      if (!got) return null;
      sniperNode = got; chosen.push(got);
    }
    let visited = 0;
    const LIMIT = 1500;
    const shuffleInPlace = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
    const dfs = (rLeft, eLeft) => {
      if (rLeft <= 0 && eLeft <= 0) return true;
      if (visited++ > LIMIT) return false;
      const needRoad = rLeft > 0;
      const src = needRoad ? road : elev;
      const need = needRoad ? rLeft : eLeft;
      // 今の選択と両立する候補だけを集めてから、ランダム順で試す（見込みのない枝を早く切る）
      const cands = [];
      for (let n = 0; n < src.length; n++) {
        const c = src[n];
        if (c === sniperNode || !okWith(c, chosen)) continue;
        cands.push(c);
      }
      if (cands.length < need) return false;
      shuffleInPlace(cands);
      for (let n = 0; n < cands.length; n++) {
        const c = cands[n];
        if (hidden && !hidden(c)) continue;
        chosen.push(c);
        const ok = needRoad ? dfs(rLeft - 1, eLeft) : dfs(rLeft, eLeft - 1);
        if (ok) return true;
        chosen.pop();
        if (visited > LIMIT) return false;
      }
      return false;
    };
    const eLeft0 = kk - (sniperNode ? 1 : 0);
    if (!dfs(roadNeed, eLeft0)) return null;
    if (sniperNode && sniperIdx >= 0) {
      const out = new Array(size);
      out[sniperIdx] = sniperNode;
      const rest = _spShuffle(chosen.filter(c => c !== sniperNode));
      let j = 0;
      for (let i = 0; i < size; i++) if (i !== sniperIdx) out[i] = rest[j++];
      return out.some(c => !c) ? null : out;
    }
    return _spShuffle(chosen);
  }

  _sampleSpawnPlan(layout, teams) {
    const cand = this._buildSpawnCandidates();
    if (!cand.list.length) return null;
    const list = cand.list;
    const nT = teams.length;
    const sizes = teams.map(T => Math.max(MIN_MEMBERS, Math.min(MAX_MEMBERS, T.count || T.members.length)));
    const half = this._playHalfFor(layout);
    const R = this._spawnRulesFor(layout, half, sizes);
    const wideHalf = layout !== 'city' || half >= CITY_WORLD_HALF - 0.001;
    const total = sizes.reduce((a, b) => a + b, 0);
    if (list.length < total) return null;
    const zones = this._buildSpawnZones(layout, list);
    const teamZones = this._teamZonesFor(layout, nT);
    // 市街地の2チーム戦は区域で分けず、従来どおり「一番近い敵が70〜130m」になる場所を街全体から選ぶ（向かい合う区域だと遠すぎて接敵が遅い）
    const duel = layout !== 'river' && nT === 2;
    // 一番近い敵の上限（最大100m/110m/130m）：2チーム戦は今までどおり。狭い・ふつうの3チーム戦でも守る
    const enforceMax = layout !== 'river' && (duel || (layout === 'city' && !wideHalf));
    const teamPools = duel ? [list, list] : teamZones.map(z => zones.pools[z]);
    if (teamPools.some(p => !p.length)) return null;
    const snipers = teams.map((T, t) => { const s = this._spawnSniperOf(T); return s >= 0 && s < sizes[t] ? s : -1; });
    const kElevs = sizes.map((sz, t) => {
      if (layout === 'river') return 0;
      const hasElev = teamPools[t].some(c => c.cat === 'indoor' || c.cat === 'roof');
      if (!hasElev) return 0;
      // 4人チームは高い場所（室内・屋上）を2人使う方が相手の視線を遮れて見つかりやすい
      if (sz >= 4) return Math.min(sz, R.elevatedMax);
      return Math.min(sz, R.elevatedMin + ((Math.random() * (R.elevatedMax - R.elevatedMin + 1)) | 0));
    });
    const t0 = performance.now();
    const deadline = t0 + R.timeBudgetMs;
    let attempts = 0;

    // 1回分の抽選。まず全チームの候補を距離だけで絞って選び、視線判定は選んだ人同士の組だけに行う。
    // cap: これ以上見える組が増えたら途中で打ち切る（河川敷でより良い組を探すとき用）
    // 市街地は街が変わらないので、2地点の見通しは一度調べたら覚えておく
    const los = this._spawnLos && this._spawnLos.list === list ? this._spawnLos.map : (this._spawnLos = { list, map: new Map() }).map;
    const hiddenPair = (a, b) => {
      const key = a.id < b.id ? a.id * 131072 + b.id : b.id * 131072 + a.id;
      let v = los.get(key);
      if (v === undefined) { v = this._spawnNoSight(a, b); los.set(key, v); }
      return v;
    };
    const makeAttempt = (minDist, strictLOS, cap) => {
      const sel = new Array(nT); const flat = [];
      const order = Array.from({ length: nT }, (_, i) => i);
      for (let i = order.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = order[i]; order[i] = order[j]; order[j] = t; }
      const dMin = minDist + 0.05;
      for (let oi = 0; oi < nT; oi++) {
        const t = order[oi];
        const size = sizes[t], k = kElevs[t];
        const road = [], elev = [];
        for (const c of teamPools[t]) {
          let ok = true, near = 1e9;
          for (let f = 0; f < flat.length; f++) {
            const o = flat[f];
            const d3 = _spD3(c, o); near = Math.min(near, d3);
            if (_spDXZ(c, o) < dMin || d3 < dMin) { ok = false; break; }
          }
          if (!ok || (enforceMax && flat.length && near > R.enemyMaxDist - 0.05)) continue;
          if (layout === 'river' || c.cat === 'road') road.push(c); else elev.push(c);
        }
        if (road.length < size - k || elev.length < k) return null;
        // 1人置くごとに、すでに置いた相手から見えないかを確かめる（全員選んでからまとめて調べると16人ではまず通らない）
        const hidden = strictLOS && flat.length ? (c) => flat.every(o => hiddenPair(c, o)) : null;
        const arr = this._pickTeamNodesFromPools(road, elev, size, snipers[t], k, hidden, R);
        if (!arr) return null;
        // 上限：広い4人チームは今までどおり +40m の余裕。狭い・ふつうは上限を超えない
        if (duel && flat.length && !flat.every(o => arr.some(c => _spD3(c, o) <= R.enemyMaxDist + (wideHalf && size >= 4 ? 40 : 0)))) return null;   // 相手側から見ても遠すぎない
        sel[t] = arr; for (const c of arr) flat.push(c);
      }
      // 3チーム以上（狭い・ふつう）：全員が誰か敵と上限以内にいること
      if (enforceMax && nT > 2) {
        for (let a = 0; a < nT; a++) for (const p of sel[a]) {
          let near = 1e9;
          for (let b = 0; b < nT; b++) if (b !== a) for (const q of sel[b]) { const d = _spD3(p, q); if (d < near) near = d; }
          if (near > R.enemyMaxDist + 0.001) return null;
        }
      }
      let visiblePairs = 0;
      for (let a = 0; a < nT; a++) for (let b = a + 1; b < nT; b++) {
        for (const p of sel[a]) for (const q of sel[b]) {
          if (!hiddenPair(p, q)) {
            if (strictLOS) return null;
            visiblePairs++;
            if (cap !== undefined && cap !== Infinity && visiblePairs >= cap) return null;
          }
        }
      }
      return { sel, visiblePairs, minDist };
    };

    // 市街地：視線なし必須 → 55mへ緩和（同じく視線なし）→ 最終手段として視線条件を外す
    // 河川敷：見えない組が0の組を最優先し、見つからなければ見える組が最も少ない組を採用（capで悪い回を途中打ち切り）
    const runPhase = (minDist, strictLOS, maxAttempts, until) => {
      let bestLocal = null;
      for (let a = 0; a < maxAttempts; a++) {
        if (performance.now() > until) break;
        attempts++;
        const cap = layout === 'river' && bestLocal ? bestLocal.visiblePairs : undefined;
        const r = makeAttempt(minDist, strictLOS, cap);
        if (!r) continue;
        if (r.visiblePairs === 0) { r.attempts = attempts; return r; }
        if (layout === 'river' && (!bestLocal || r.visiblePairs < bestLocal.visiblePairs)) { r.attempts = attempts; bestLocal = r; }
      }
      return bestLocal;
    };

    let res = null, relaxed = 0;
    if (layout === 'river') {
      res = runPhase(R.enemyMinDist, false, 30, Math.min(deadline, t0 + 22));
      if (!res) { relaxed = 1; res = runPhase(R.enemyRelaxMinDist, false, 30, deadline); }
    } else {
      res = runPhase(R.enemyMinDist, true, 400, Math.min(deadline, t0 + 29));
      if (!res) { relaxed = 1; res = runPhase(R.enemyRelaxMinDist, true, 260, Math.min(deadline, t0 + 42)); }
    }
    // 遅い端末で時間切れになっても、固まった固定位置には戻さず、距離だけは守って散らす（視線の計算をしないので軽い）
    if (!res) { relaxed = 2; for (let a = 0; a < 60 && !res; a++) { attempts++; const r = makeAttempt(R.enemyRelaxMinDist, false, 1e9); if (r) res = r; } }
    if (!res) return null;
    const members = [];
    for (let t = 0; t < nT; t++) for (let i = 0; i < sizes[t]; i++) members.push(this._spawnMember(res.sel[t][i], t, i));
    let minCross = Infinity;
    for (let a = 0; a < nT; a++) for (let b = a + 1; b < nT; b++) {
      for (const p of res.sel[a]) for (const q of res.sel[b]) minCross = Math.min(minCross, _spDXZ(p, q), _spD3(p, q));
    }
    const ms = +(performance.now() - t0).toFixed(2);
    return {
      flow: layout === 'river' ? 'river' : 'city', attempts: res.attempts || attempts, relaxed,
      visiblePairs: res.visiblePairs, minCross: +minCross.toFixed(1), ms,
      zones: teamZones, kElev: kElevs, members,
      spawn: teams.map((_, t) => members.filter(m => m.team === t).map(m => [m.x, m.z])),
    };
  }

  // ===== 市街地D（モール）の開始位置：2〜4チーム・最大16人、半分以上を室内に。敵は30m以上＆視線なし、味方は15m以上 =====
  // 先に距離だけで候補を絞り、視線判定は選んだ人（とすでに置いた敵）にだけ行う。計算が間に合わない端末でも固まらせない。
  _sampleSpawnPlanMall(teams) {
    const cand = this._buildSpawnCandidates();
    if (!cand.list.length) return null;
    const list = cand.list;
    const nT = teams.length;
    const sizes = teams.map(T => Math.max(MIN_MEMBERS, Math.min(MAX_MEMBERS, T.count || T.members.length)));
    const total = sizes.reduce((a, b) => a + b, 0);
    if (list.length < total) return null;
    const indoorAll = list.filter(c => c.cat === 'indoor');
    const outAll = list.filter(c => c.cat === 'road' || c.cat === 'roof');
    const quota = Math.ceil(total * SPAWN_RULES_MALL.indoorRatio);   // 半分以上（切り上げ）を室内に
    if (indoorAll.length < quota || outAll.length < total - quota) return null;
    // チームごとの室内人数（合計が quota 以上になるよう振り分け、どちらのプールも使えるようにする）
    const tOrder = Array.from({ length: nT }, (_, i) => i);
    for (let i = tOrder.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [tOrder[i], tOrder[j]] = [tOrder[j], tOrder[i]]; }
    const kIn = sizes.map(s => Math.min(s, Math.floor(quota / nT)));
    let assigned = kIn.reduce((a, b) => a + b, 0);
    let g2 = 0;
    while (assigned < quota && g2++ < 64) { for (const t of tOrder) { if (kIn[t] < sizes[t]) { kIn[t]++; assigned++; if (assigned >= quota) break; } } }
    if (assigned < quota) return null;
    const R = SPAWN_RULES_MALL;
    const snipers = teams.map((T, t) => { const s = this._spawnSniperOf(T); return s >= 0 && s < sizes[t] ? s : -1; });
    // チームごとの担当エリア（モールの4隅）。チーム同士が向かい合う場所に固まらないよう、距離と視線の条件はこの中で満たす
    const anchors4 = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    { const r0 = (Math.random() * 4) | 0; const dir = Math.random() < 0.5 ? 1 : -1; for (let i = 0; i < 4; i++) { const j = (((r0 + dir * i) % 4) + 4) % 4; const tmp = anchors4[i]; anchors4[i] = anchors4[j]; anchors4[j] = tmp; } }
    const teamAnchor = new Array(nT);
    if (nT === 2) { teamAnchor[0] = anchors4[0]; teamAnchor[1] = anchors4[2]; }
    else for (let t = 0; t < nT; t++) teamAnchor[t] = anchors4[t];
    const los = this._spawnLosMall && this._spawnLosMall.list === list ? this._spawnLosMall.map : (this._spawnLosMall = { list, map: new Map() }).map;
    const hiddenPair = (a, b) => {
      const key = a.id < b.id ? a.id * 131072 + b.id : b.id * 131072 + a.id;
      let v = los.get(key);
      if (v === undefined) { v = this._spawnNoSight(a, b); los.set(key, v); }
      return v;
    };
    const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
    const t0 = performance.now();
    const deadline = t0 + R.timeBudgetMs;
    let attempts = 0;

    const pickTeam = (inC, outC, kin, kout, sniperIdx, hidden, hardDeadline, greedy) => {
      const chosen = [];
      const okAlly = (c) => { for (const o of chosen) { if (o.id === c.id) return false; if (_spDXZ(c, o) < R.allyMinDist + 0.05) return false; } return true; };
      if (greedy) {
        const pickN = (src, n) => {
          for (let k = 0; k < n; k++) {
            let got = null;
            for (let i = 0; i < src.length; i++) {
              const c = src[i];
              if (!okAlly(c)) continue;
              if (hidden && !hidden(c)) continue;
              got = c; break;
            }
            if (!got) return false;
            chosen.push(got);
            const idx = src.indexOf(got); src.splice(idx, 1);
          }
          return true;
        };
        if (!pickN(inC, kin) || !pickN(outC, kout)) return null;
      } else {
        let visited = 0; const LIMIT = 1400;
        const dfs = (iL, oL) => {
          if (iL <= 0 && oL <= 0) return true;
          if ((visited & 31) === 0 && performance.now() > hardDeadline) return false;
          if (visited++ > LIMIT) return false;
          const useIn = iL > 0;
          const src = useIn ? inC : outC;
          for (let n = 0; n < src.length; n++) {
            const c = src[n];
            if (!okAlly(c)) continue;
            if (hidden && !hidden(c)) continue;
            chosen.push(c);
            if (dfs(useIn ? iL - 1 : iL, useIn ? oL : oL - 1)) return true;
            chosen.pop();
            if (performance.now() > hardDeadline) return false;
            if (visited > LIMIT) return false;
          }
          return false;
        };
        if (!dfs(kin, kout)) return null;
      }
      const ind = chosen.filter(c => c.cat === 'indoor');
      const outd = chosen.filter(c => c.cat !== 'indoor');
      const arr = [...ind, ...outd];
      if (sniperIdx >= 0) {
        // 狙撃手は高い場所（屋上→2F/3Fの窓際→それ以外の高い場所）に寄せる
        let bi = -1, bs = -1e9;
        for (let i = 0; i < arr.length; i++) { const c = arr[i]; const sc = (c.cat === 'roof' ? 100 : 0) + c.y + (c.cat === 'indoor' && c.floor >= 1 ? 20 : 0); if (sc > bs) { bs = sc; bi = i; } }
        if (bi >= 0 && bi !== sniperIdx) { const tmp = arr[sniperIdx]; arr[sniperIdx] = arr[bi]; arr[bi] = tmp; }
      }
      return arr;
    };

    const makeAttempt = (minDist, strictLOS, hardDeadline, greedy) => {
      const sel = new Array(nT); const flat = [];
      const order = shuffle(Array.from({ length: nT }, (_, i) => i));
      const dMin = minDist + 0.05;
      for (let oi = 0; oi < nT; oi++) {
        const t = order[oi]; const size = sizes[t], kin = kIn[t], kout = size - kin;
        const ax = teamAnchor[t][0], az = teamAnchor[t][1];
        const inC = [], outC = [];
        for (const c of indoorAll) {
          if (c.x * ax < -1 || c.z * az < -1) continue;
          let ok = true;
          for (let f = 0; f < flat.length; f++) { const o = flat[f]; if (_spDXZ(c, o) < dMin || _spD3(c, o) < dMin) { ok = false; break; } }
          if (ok) inC.push(c);
        }
        for (const c of outAll) {
          if (c.x * ax < -1 || c.z * az < -1) continue;
          let ok = true;
          for (let f = 0; f < flat.length; f++) { const o = flat[f]; if (_spDXZ(c, o) < dMin || _spD3(c, o) < dMin) { ok = false; break; } }
          if (ok) outC.push(c);
        }
        if (inC.length < kin || outC.length < kout) return null;
        // 並び順に偏りを持たせる（店内→通路、自分の担当エリアの奥→手前）。先頭の候補から試すので、条件を満たしやすい組に当たりやすい
        for (const c of inC) c._s1 = (c.kind === 'store' ? 0 : c.kind === 'window' ? 1.1 : 2.2) + Math.random() * 1.4;
        inC.sort((a, b) => a._s1 - b._s1);
        for (const c of outC) c._s2 = -(ax * c.x + az * c.z) * 0.05 + (c.cat === 'roof' ? 0.8 : 0) + Math.random() * 2.2;
        outC.sort((a, b) => a._s2 - b._s2);
        const hidden = strictLOS && flat.length ? (c) => flat.every(o => hiddenPair(c, o)) : null;
        const arr = pickTeam(inC, outC, kin, kout, snipers[t], hidden, hardDeadline, greedy);
        if (!arr) return null;
        sel[t] = arr; for (const c of arr) flat.push(c);
      }
      let visiblePairs = 0;
      for (let a = 0; a < nT; a++) for (let b = a + 1; b < nT; b++) for (const p of sel[a]) for (const q of sel[b]) {
        if (!hiddenPair(p, q)) { if (strictLOS) return null; visiblePairs++; }
      }
      return { sel, visiblePairs, minDist };
    };

    // 視線なし必須（30m）→ 30mは守って視線だけ緩和（見える組が最少）→ 距離のみの予備（同じ場所に固まらせない）
    let res = null, relaxed = 0;
    for (let a = 0; a < 80; a++) {
      if (performance.now() > deadline - 5) break;
      attempts++;
      const r = makeAttempt(R.enemyMinDist, true, deadline - 2, false);
      if (r) { res = r; break; }
    }
    if (!res) {
      // 時間切れ間際でも、まずは視線なしのまま「当たりやすい並び」で数回だけ貪欲に試す（遅い端末用。最大＋30ms）
      const late = deadline + 30;
      for (let a = 0; a < 16 && !res; a++) {
        if (performance.now() > late) break;
        attempts++;
        const r = makeAttempt(R.enemyMinDist, true, late, true);
        if (r) { res = r; break; }
      }
    }
    if (!res) {
      relaxed = 1; let best = null;
      const late2 = deadline + 30;
      for (let a = 0; a < 40; a++) {
        if (performance.now() > late2) break;
        attempts++;
        const r = makeAttempt(R.enemyMinDist, false, late2, true);
        if (r) { if (r.visiblePairs === 0) { res = r; relaxed = 0; break; } if (!best || r.visiblePairs < best.visiblePairs) best = r; }
      }
      if (!res && best) res = best;
    }
    if (!res) {
      relaxed = 2;
      for (let a = 0; a < 40 && !res; a++) { attempts++; const r = makeAttempt(R.enemyMinDist, false, Infinity, true); if (r) res = r; }
    }
    if (!res) return null;
    const members = [];
    for (let t = 0; t < nT; t++) for (let i = 0; i < sizes[t]; i++) members.push(this._spawnMember(res.sel[t][i], t, i));
    let minCross = Infinity;
    for (let a = 0; a < nT; a++) for (let b = a + 1; b < nT; b++) for (const p of res.sel[a]) for (const q of res.sel[b]) minCross = Math.min(minCross, _spDXZ(p, q), _spD3(p, q));
    const ms = +(performance.now() - t0).toFixed(2);
    const indoorCount = members.filter(m => m.cat === 'indoor').length;
    return {
      flow: 'mall', attempts, relaxed, visiblePairs: res.visiblePairs, minCross: +minCross.toFixed(1), ms,
      zones: tOrder, kElev: kIn, kIn, indoorCount, quota, members, anchors: teamAnchor,
      spawn: teams.map((_, t) => members.filter(m => m.team === t).map(m => [m.x, m.z])),
    };
  }

  // 抽選がどうしても間に合わなかった時の非常用（固まらせない：4方向・各階に散らす）
  _mallEmergencySpawn(teams) {
    const slots = [
      [0, 0, -21], [0, 0, 21], [34, 0, 0], [-34, 0, 0], [-33, 4, 10], [33, 4, -10], [-33, 8, -10], [33, 8, 10],
      [-20, 0, 19], [20, 0, -19], [20, 0, 19], [-20, 0, -19], [0, 12, -18], [0, 12, 18], [-30, 12, 0], [30, 12, 0],
    ];
    const members = [];
    let k = 0;
    teams.forEach((T, t) => {
      const size = Math.max(MIN_MEMBERS, Math.min(MAX_MEMBERS, T.count || T.members.length));
      for (let i = 0; i < size; i++) {
        const [x, y, z] = slots[k % slots.length]; k++;
        members.push(this._spawnMember({ x, y, z, cat: y > 0 && y < 11 ? 'indoor' : (y >= 11 ? 'roof' : 'road'), floor: Math.round(y / 4), bId: 0, floors: 3, bank: 0 }, t, i));
      }
    });
    return { flow: 'mall', attempts: 0, relaxed: 3, visiblePairs: 0, minCross: 0, ms: 0, zones: [], kElev: teams.map(T => Math.ceil((T.count || 3) / 2)), indoorCount: members.filter(m => m.cat === 'indoor').length, quota: Math.ceil(members.length / 2), members, spawn: teams.map((_, t) => members.filter(m => m.team === t).map(m => [m.x, m.z])), emergency: true };
  }

  // 試合ごとに setup のチーム配列を正規化する（旧 setup.ally/enemy も受け付ける）
  _normalizeTeams(setup) {
    let raw;
    if (setup && Array.isArray(setup.teams) && setup.teams.length) raw = setup.teams;
    else if (setup && (setup.ally || setup.enemy)) raw = [setup.ally, setup.enemy].filter(Boolean);
    else raw = [clonePreset('hakuyo'), clonePreset('ninomiya')];
    raw = raw.slice(0, MAX_TEAMS);
    while (raw.length < MIN_TEAMS) raw.push(clonePreset(PRESET_ORDER[raw.length % PRESET_ORDER.length]));
    return raw.map((T, i) => {
      const srcRaw = Array.isArray(T.members) && T.members.length ? T.members.slice(0, MAX_MEMBERS) : clonePreset(T.key || 'hakuyo').members;
      const src = srcRaw.length ? srcRaw : clonePreset('hakuyo').members.slice(0, 1);
      // オプション2枠目（opt2）：未設定なら役割の初期値、1枠目と同じ・不明なら「なし」に直す
      const members = src.map(m => { const o2 = resolveOpt2(m); return m.opt2 === o2 ? m : { ...m, opt2: o2 }; });
      const count = Math.max(MIN_MEMBERS, Math.min(members.length, T.count || members.length || DEFAULT_MEMBERS));
      const color = teamColorAt(i);
      // diff: チームごとのCPU難易度（'same'＝全体の難易度に追従、'novice'〜'expert'＝そのチームだけ固定）
      const diff = T.diff === 'same' || DIFFICULTY[T.diff] ? T.diff : 'same';
      return { ...T, members, count, color, colorHex: parseInt(color.replace('#', ''), 16), short: T.short || String(T.name || '').replace(/隊$/, ''), diff };
    });
  }

  // チームごとのCPUプロファイル。チーム0（自軍の味方AI）は「全体と同じ」なら従来の ALLY_AI を維持し、
  // 明示的に難易度を選んだ時だけその難易度で動く。敵チームは「全体と同じ」で全体難易度に追従する。
  profileForTeam(teamIdx) {
    const T = this.teams && this.teams[teamIdx];
    const k = T && T.diff !== 'same' && DIFFICULTY[T.diff] ? T.diff : null;
    if (teamIdx === 0) return k ? DIFFICULTY[k] : ALLY_AI;
    return DIFFICULTY[k || this.difficulty] || DIFFICULTY.normal;
  }

  _spawnMember(c, team, i) {
    // 実際に置く座標（小数点2桁丸め）で向きを決める（丸めで向きがずれないように）
    const x = +c.x.toFixed(2), y = +c.y.toFixed(2), z = +c.z.toFixed(2);
    return {
      team, i, x, y, z,
      cat: c.cat, floor: c.floor, bId: c.bId, floors: c.floors, bank: c.bank,
      yaw: this._openYawAt(x, y, z),
    };
  }

  // ---------- 試合開始 ----------
  defaultSetup(allyKey = 'hakuyo', teamCount = MIN_TEAMS, memberCount = DEFAULT_MEMBERS) {
    const order = [allyKey, ...PRESET_ORDER.filter(k => k !== allyKey)];
    const n = Math.max(MIN_TEAMS, Math.min(MAX_TEAMS, teamCount | 0));
    const mc = Math.max(MIN_MEMBERS, Math.min(MAX_MEMBERS, memberCount | 0));
    const teams = order.slice(0, n).map((k, i) => {
      const T = clonePreset(k); T.count = mc; T.color = teamColorAt(i); return T;
    });
    return { teams, mapSize: defaultMapSize(n), mapSizeManual: false };
  }

  startMatch(setup, { skipCountdown = false, stage = null } = {}) {
    this.clearResultTimer();
    if (stage) this.setStage(stage);
    for (const a of this.actors) this.scene.remove(a.model);
    this.actors = []; this.ais = [];
    this.city.reset();
    // 建物の崩壊：設定（編成画面の「あり／なし」）。「なし」の時は今までの動きのまま
    this.city.collapseEnabled = this.ui.settings.buildingCollapse !== false;
    this.collapseStats = { collapsed: 0, kills: 0, damage: 0 };
    this._creakT = 0;
    this.weapons.reset();
    this.setup = setup;
    this.allyCommand = null; this.commandTime = 0;
    this.teams = this._normalizeTeams(setup);
    const nTeams = this.teams.length;
    const teamSizes = this.teams.map(T => T.count);
    // ---- 開始位置を選ぶ（設定ONで1人ずつランダム・OFFは従来どおり） ----
    const S0 = this.ui.settings || {};
    const layoutKey = this.city.layout === 'river' ? 'river' : this.city.layout === 'mall' ? 'mall' : 'city';
    // ---- 市街地の広さ（狭い／ふつう／広い）を反映する（河川敷・モールは対象外＝今のまま） ----
    const mapKey = layoutKey === 'city' ? this._resolveMapSize(setup, teamSizes) : null;
    this.mapSizeKey = mapKey;
    this.setPlayHalf(mapKey ? MAP_SIZES[mapKey].half : this.city.worldHalf);
    let spawn = null, yaw0 = SPAWN_FIXED[1], plan = null;
    this.lastSpawn = null;
    if (S0.randomSpawn !== false) {
      plan = layoutKey === 'mall' ? this._sampleSpawnPlanMall(this.teams) : this._sampleSpawnPlan(layoutKey, this.teams);
      if (plan) {
        this.lastSpawn = {
          random: true, layout: layoutKey, mode: plan.flow, k: plan.k || 0, attempts: plan.attempts,
          nearAvg: plan.nearAvg || null, nearDiff: plan.nearDiff || null, members: plan.members, spawn: plan.spawn,
          yaw0: plan.members[0].yaw, teamCount: nTeams, teamSizes, relaxed: plan.relaxed || 0,
          visiblePairs: plan.visiblePairs || 0, minCross: plan.minCross, ms: plan.ms, zones: plan.zones, kElev: plan.kElev,
          indoorCount: plan.indoorCount, quota: plan.quota,
        };
      }
    }
    if (!plan && layoutKey === 'mall') {
      // 非常用：抽選が返らなくても市街地の固定位置（市外の座標）には戻さない
      plan = this._mallEmergencySpawn(this.teams);
      this._mallEmergencyUsed = (this._mallEmergencyUsed || 0) + 1;
      this.lastSpawn = {
        random: true, layout: layoutKey, mode: 'mall-emergency', k: 0, attempts: 0, members: plan.members, spawn: plan.spawn,
        yaw0: plan.members[0].yaw, teamCount: nTeams, teamSizes, relaxed: 3, visiblePairs: 0, minCross: plan.minCross, ms: 0,
        zones: [], kElev: plan.kElev, indoorCount: plan.indoorCount, quota: plan.quota,
      };
    }
    if (!plan) {
      this.lastSpawn = { random: false, layout: layoutKey, mode: 'legacy', index: -1, total: 0, yaw0, spawn: null, teamCount: nTeams, teamSizes };
    }
    const legacySpawn = layoutKey !== 'mall' && nTeams === 2 && teamSizes[0] === 3 && teamSizes[1] === 3;
    const flatStart = teamSizes.map((_, t) => teamSizes.slice(0, t).reduce((a, b) => a + b, 0));
    let mi = 0;
    for (let team = 0; team < nTeams; team++) {
      const T = this.teams[team];
      T.members.slice(0, T.count).forEach((m, i) => {
        const a = new Actor(this, { ...m, team, teamInfo: T, isPlayer: team === 0 && i === 0 });
        if (a.human) a.human.setOutlineEnabled(!!this.qcfg.outline);
        const pm = plan ? plan.members[mi] : null;
        let x, y = 0, z, yawT;
        if (pm) { x = pm.x; y = pm.y; z = pm.z; yawT = pm.yaw; }
        else if (legacySpawn) {
          [x, z] = SPAWN_FIXED[0][team][i]; yawT = team === 0 ? yaw0 : yaw0 + Math.PI;
        } else {
          // 固定位置OFF・抽選失敗時の予備：チームごとに離れた4地点へ
          const A = [[-20, -99], [99, -20], [20, 99], [-99, 20]][team % 4];
          const off = [[0, 0], [2.4, -3], [-2.4, -3], [0, -6.4]][i % 4];
          x = A[0] + off[0]; z = A[1] + off[1]; yawT = Math.atan2(x, z);
        }
        a.spawnPoint = new THREE.Vector3(x, y, z);
        a.pos.set(x, y, z);
        a.prevPos = a.pos.clone();
        a.onGround = !!pm;
        a.spawnCat = pm ? pm.cat : 'road';
        a.yaw = a.aimYaw = yawT;
        a.prevYaw = a.yaw;
        a.aimPoint.set(x - Math.sin(yawT) * 20, y + 1.4, z - Math.cos(yawT) * 20);
        this.scene.add(a.model);
        this.actors.push(a);
        if (a.isPlayer) {
          this.player = a;
          const teamCol = T.color || T.secondary;
          if (this.vmSuitMat && T.primary) this.vmSuitMat.color.set(T.primary).lerp(new THREE.Color(0xffffff), 0.08);
          if (this.vmAccentMat && teamCol) this.vmAccentMat.color.set(teamCol);
          if (this.vmRingMat && teamCol) this.vmRingMat.color.set(teamCol).multiplyScalar(2.2);
        }
        else {
          // チームごとの難易度設定（'same' は全体難易度に追従。自軍AIの 'same' は従来の支援AI）
          const prof = this.profileForTeam(team);
          a.ai = new AIController(this, a, prof);
          this.ais.push(a.ai);
        }
        a.marker.material.color.set(T.colorHex);
        a.marker.visible = !a.isPlayer;
        mi++;
      });
    }
    void flatStart;
    this.score = new Array(nTeams).fill(0);
    this.survivalPoints = new Array(nTeams).fill(0);
    this.wipeMenuOpen = false; this.fastForward = false; this.playerWiped = false;
    if (this.ui && this.ui.hideWipeChoice) this.ui.hideWipeChoice();
    this._respawnStats = { total: 0, relaxed1: 0, relaxed2: 0 };
    this._matchStartTime = this.time; this._transferDoneTime = -99;
    this.matchTime = this.matchDuration || RULES.matchTime;
    // 前の試合で下げて軽くなった段は、次の試合でも最初から使う（毎試合10秒ほど重い時間が出るのを防ぐ）。
    // 測っている途中だった時や、下げても効果がなくロックした時は、先頭の段から測り直す
    if (this._prTest || this._prLocked) this._prStep = 0;
    this._prHist.length = 0; this._prCool = 0; this._prTest = null; this._prLocked = false;
    if (this.quality === 'mobile') this.applyQuality(this.quality, true);
    this.camYaw = plan ? plan.members[0].yaw : (legacySpawn ? yaw0 : this.actors[0].yaw); this.camPitch = -0.08;
    this.camDist = 3.4; this.camDistCur = 3.4;
    this._vmAds = 0;
    this.spectate = null;
    this.killLog = [];
    this.result = null;
    this.hitstop = 0; this.endSlowT = 0; this._acc = 0;
    this.ui.onMatchStart(this);
    this._resetCommentary();
    if (skipCountdown) {
      this.phase = 'playing'; this.countdown = 0;
      this._transferDoneTime = this.time; this._matchStartTime = this.time;
      this.ui.bigMessage('転送完了', 'B級ランク戦 開始', 1.3);
    } else {
      this.phase = 'countdown'; this.countdown = RULES.countdown + 0.99; this._lastCount = -1;
      this.ui.bigMessage('転送開始', 'トリオン体を転送しています…', RULES.countdown + 1.05);
    }
    // 初回発砲・武器切替・斬撃・シェーダコンパイルで起きる引っかかりを試合前につぶす
    // （カウントダウン中の1フレームで済ませるため、開始処理そのものは止めない）
    if (this._prewarmTimer) clearTimeout(this._prewarmTimer);
    this._prewarmTimer = setTimeout(() => { this._prewarmTimer = 0; this.prewarm(); }, 30);
  }

  // ---------- 実況テキスト ----------
  _resetCommentary() {
    const n = this.teams ? this.teams.length : 2;
    const sizes = this.teams ? this.teams.map(T => T.count) : [3, 3];
    this.commentaryState = {
      firstContact: false, thirty: false, kills: 0, prevAlive: sizes.slice(),
      lastOne: new Array(n).fill(false), lastLeader: -1, trailed: new Array(n).fill(false),
    };
    this._contactT = 0.5;
    if (this.ui && this.ui.commentary) {
      this.ui.commentary.reset();
      if (n >= 3) this._say('match_start_multi', { n }); else this._say('match_start');
    }
  }

  _say(scene, vars = null) {
    const ui = this.ui, C = ui && ui.commentary;
    if (!C) return false;
    if (ui.settings && ui.settings.commentary === false) return false;   // 設定OFF
    return C.say(scene, vars);
  }

  // 場面：最初の接敵（敵と視線が通る、または近接）を最初の1回だけ
  _updateCommentaryContact() {
    const st = this.commentaryState;
    if (!st || st.firstContact) return;
    this._contactT -= 1 / 60;
    if (this._contactT > 0) return;
    this._contactT = 0.2;
    let seen = false;
    for (const a of this.actors) {
      if (a.dead) continue;
      const eye = a.eye(_ccA);
      for (const b of this.actors) {
        if (b.dead || b.team === a.team) continue;
        if (Math.abs(a.pos.x - b.pos.x) > 60 || Math.abs(a.pos.z - b.pos.z) > 60) continue;
        if (this.city.lineOfSight(eye, b.center(_ccB))) { seen = true; break; }
      }
      if (seen) break;
    }
    if (seen) {
      st.firstContact = true;
      if (this.teams.length >= 3) this._say('first_contact_multi', { n: this.teams.length }); else this._say('first_contact');
    }
  }

  // 場面：撃破まわり（最初の撃破・同じ人の2人目の撃破・残り1人・逆転）。重要度の高いものから順に出す
  _commentaryOnBailout(victim, killer, before) {
    const st = this.commentaryState;
    if (!st) return;
    st.kills++;
    const name = killer ? String(killer.name).split(' ')[0] : String(victim.name).split(' ')[0];
    const nT = this.teams.length;
    // 逆転：先にリードを許したチームがリードを奪い返した（同点を挟んでの勝ち越しも含む）
    let top = -1, topTeam = -1, topCount = 0;
    for (let t = 0; t < nT; t++) {
      const s = this.score[t];
      if (s > top) { top = s; topTeam = t; topCount = 1; }
      else if (s === top) topCount++;
    }
    if (topCount === 1) {
      const now = topTeam;
      for (let t = 0; t < nT; t++) if (t !== now) st.trailed[t] = true;
      if (st.lastLeader !== now && st.trailed[now]) {
        st.trailed[now] = false;
        this._say('comeback', { team: this.teams[now].name });
      }
      st.lastLeader = now;
    } else st.lastLeader = -1;
    // 残り1人（練習モードでは出さない）
    if (!this.ruleOptions.respawn) {
      const alive = new Array(nT).fill(0);
      for (const a of this.actors) if (!a.dead) alive[a.team]++;
      for (let t = 0; t < nT; t++) {
        if (alive[t] === 1 && st.prevAlive[t] > 1 && !st.lastOne[t]) {
          st.lastOne[t] = true;
          this._say('last_one', { team: this.teams[t].name });
        }
      }
      st.prevAlive = alive;
    }
    // 同じ人の2人目の撃破
    if (killer && killer.stats.kills === 2) this._say('second_kill', { name });
    // 最初の撃破
    if (st.kills === 1) this._say('first_kill', { name });
  }

  // ---------- 判定コールバック ----------
  // head: 頭に当てた（opts.head）、point: 当たった位置、absorbed: シールドが吸収した量、melee: 近接（刀）の命中
  onDamage(t, dmg, attacker, blocked, head = false, point = null, absorbed = 0, melee = false) {
    if (attacker && attacker.isPlayer && t !== attacker) {
      this.ui.hitMarker(blocked, t.hp <= 0, !!head);
      this.ui.damageNumber(t, dmg, blocked, !!head, point, absorbed);
      this.ui.enemyHpHit(t);
      audio.play(blocked ? 'shieldHit' : (head ? 'headshot' : 'hit'), null, 0.8);
      // 近接は武器側（_meleeHit）で 0.04秒の hitstop を1回だけ入れる。ここで重ねて二重にしない
      if (!(melee && !blocked)) this.hitstop = Math.max(this.hitstop, blocked ? 0.012 : 0.028);
    }
    if (t.isPlayer && dmg > 0) {
      this.ui.damageFlash(t.lastHitDir, this.camYaw);
      this.shake(Math.min(0.5, 0.1 + dmg / 80));
      audio.play('hurt');
      this.trionLeak(t, 5);
    } else if (dmg > 0) {
      this.trionLeak(t, 4);
    }
  }

  bailout(victim, killer, opts = {}) {
    if (victim.dead) return;
    const voluntary = !!opts.voluntary;
    const cause = opts.cause || null;
    const before = this.score.slice();
    if (victim.isPlayer) this.clearAimToggle();
    victim.dead = true; victim.stats.deaths++;
    victim.lastDeathPos = victim.pos.clone();
    victim.invulnT = 0;
    victim.leaking = false;
    victim.shieldOn = false; victim.bagworm = false; victim.ads = false;
    victim.optCd = 0; victim.optCd2 = 0;   // ベイルアウトで2枠とも待ち時間を戻す
    if (victim.chameleon) { victim.chameleon = false; victim.setChameleonVisual(false); }
    if (voluntary) killer = null;
    else {
      if (!killer && victim.lastAttacker && this.time - victim.lastHitT < 8) killer = victim.lastAttacker;
      // 撃破1点は倒した人のチームに入る。攻撃者なし（自爆・事故・自発的ベイルアウト）は誰にも点を入れない
      if (killer && killer.team !== victim.team) { killer.stats.kills++; this.score[killer.team] += RULES.killPoint; }
    }
    if (killer && killer.lockTarget === victim) killer.lockTarget = null;
    for (const a of this.actors) if (a.lockTarget === victim) a.lockTarget = null;
    this.weapons.bailoutFx(victim);
    audio.play('bailout', victim.pos);
    const kname = killer ? killer.name : '—';
    this.ui.killFeed(kname, victim.name, killer ? killer.team : -1, victim.team, voluntary ? '自発的ベイルアウト' : cause === 'collapse' ? '崩壊に巻き込まれた' : '緊急脱出');
    this.ui.bailoutNotice(victim, killer, voluntary, cause);
    // ベイルアウト演出：体がトリオン光へ崩壊して立ち昇る（actor.animate）
    victim.bailT = victim.bailDur || 0.55;
    victim.model.visible = true;
    if (voluntary) this.ui.bigMessage('自発的ベイルアウト', '相手に撃破点は入りません', 2.2);
    else if (cause === 'collapse' && victim.isPlayer) this.ui.bigMessage('ベイルアウト', '建物の崩壊に巻き込まれた', 2.5);
    else if (cause === 'collapse' && killer && killer.isPlayer) this.ui.bigMessage('撃破', `${victim.name}隊員 崩壊でベイルアウト！`, 1.9);
    else if (cause === 'collapse') this.ui.bigMessage('ベイルアウト', `${victim.name}隊員 崩壊に巻き込まれた`, 1.5);
    else if (victim.isPlayer) this.ui.bigMessage('ベイルアウト', '緊急脱出', 2.5);
    else if (killer && killer.isPlayer) this.ui.bigMessage('撃破', `${victim.name}隊員 ベイルアウト！`, 1.8);
    else this.ui.bigMessage('ベイルアウト', `${victim.name}隊員`, 1.2);
    if (this.ruleOptions.respawn) victim.respawnT = BODY.respawnDelay;
    if (!voluntary) this._commentaryOnBailout(victim, killer, before);
    if (cause === 'collapse') this._say('collapse_kill', { name: String(victim.name).split(' ')[0] });
    this._checkWipe(voluntary);
    this._maybeShowWipeChoice();
  }

  // 復活場所：開始位置と同じ候補から、敵と60m以上・敵から見えない・直前の場所から30m以上離す
  _pickRespawnPoint(a) {
    if (this.city.layout === 'mall') return this._pickRespawnPointMall(a);
    const cand = this._buildSpawnCandidates();
    const list = cand.list;
    if (!list.length) return null;
    const layout = this.city.layout === 'river' ? 'river' : 'city';
    const half = this._playHalfFor(layout);
    const R = this._spawnRulesFor(layout, half, this.teams ? this.teams.map(T => T.count) : []);
    const foes = this.actors.filter(e => !e.dead && e.team !== a.team);
    const prev = a.lastDeathPos || a.pos;
    const prevOK = (c) => Math.hypot(c.x - prev.x, c.z - prev.z) >= R.respawnPrevMinDist || Math.abs(c.y - prev.y) > 2.5;
    const distOK = (c, minD) => foes.every(f => Math.hypot(c.x - f.pos.x, c.y - f.pos.y, c.z - f.pos.z) >= minD);
    const hiddenOK = (c) => foes.every(f => {
      _spA.set(f.pos.x, f.pos.y + 1.62, f.pos.z);
      _spB.set(c.x, c.y + 1.0, c.z);
      _spC.set(c.x, c.y + 1.62, c.z);
      return !this.city.lineOfSight(_spA, _spB) && !this.city.lineOfSight(_spA, _spC);
    });
    let pool = list.filter(c => prevOK(c) && distOK(c, R.respawnEnemyMinDist) && hiddenOK(c));
    let relaxed = 0;
    if (!pool.length) { pool = list.filter(c => prevOK(c) && distOK(c, R.respawnEnemyMinDist)); relaxed = 1; }
    if (!pool.length) {
      let best = null, bd = -1;
      for (const c of list) {
        let m = 1e9;
        for (const f of foes) m = Math.min(m, Math.hypot(c.x - f.pos.x, c.y - f.pos.y, c.z - f.pos.z));
        if (!prevOK(c)) m *= 0.5;
        if (m > bd) { bd = m; best = c; }
      }
      pool = best ? [best] : []; relaxed = 2;
    }
    const c = pool[(Math.random() * pool.length) | 0] || null;
    if (c) {
      this._respawnStats = this._respawnStats || { total: 0, relaxed1: 0, relaxed2: 0 };
      this._respawnStats.total++;
      if (relaxed === 1) this._respawnStats.relaxed1++;
      else if (relaxed === 2) this._respawnStats.relaxed2++;
    }
    return c;
  }

  // モールの復活場所：敵から25m以上・敵から見えない・直前の場所から30m以上。距離で絞ってから候補だけ視線を見る
  _pickRespawnPointMall(a) {
    const cand = this._buildSpawnCandidates();
    const list = cand.list;
    if (!list.length) return null;
    const R = SPAWN_RULES_MALL;
    const foes = this.actors.filter(e => !e.dead && e.team !== a.team);
    const prev = a.lastDeathPos || a.pos;
    const prevOK = (c) => Math.hypot(c.x - prev.x, c.z - prev.z) >= R.respawnPrevMinDist || Math.abs(c.y - prev.y) > 2.5;
    const distOK = (c, minD) => foes.every(f => Math.hypot(c.x - f.pos.x, c.y - f.pos.y, c.z - f.pos.z) >= minD);
    const hiddenOK = (c) => foes.every(f => {
      _spA.set(f.pos.x, f.pos.y + 1.62, f.pos.z);
      _spB.set(c.x, c.y + 1.0, c.z);
      _spC.set(c.x, c.y + 1.62, c.z);
      return !this.city.lineOfSight(_spA, _spB) && !this.city.lineOfSight(_spA, _spC);
    });
    const far = list.filter(c => distOK(c, R.respawnEnemyMinDist));
    const near = far.filter(prevOK);
    const shuf = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = arr[i]; arr[i] = arr[j]; arr[j] = t; } return arr; };
    let pool = []; let relaxed = 0;
    for (const c of shuf(near.slice())) { if (pool.length >= 10) break; if (hiddenOK(c)) pool.push(c); }
    if (!pool.length) { relaxed = 1; for (const c of shuf(far.slice())) { if (pool.length >= 10) break; if (hiddenOK(c)) pool.push(c); } }
    if (!pool.length) { relaxed = 2; pool = near.length ? near : far; }
    if (!pool.length) {
      let best = null, bd = -1;
      for (const c of list) {
        let m = 1e9;
        for (const f of foes) m = Math.min(m, Math.hypot(c.x - f.pos.x, c.y - f.pos.y, c.z - f.pos.z));
        if (!prevOK(c)) m *= 0.5;
        if (m > bd) { bd = m; best = c; }
      }
      pool = best ? [best] : []; relaxed = 3;
    }
    const c = pool[(Math.random() * pool.length) | 0] || null;
    if (c) {
      this._respawnStats = this._respawnStats || { total: 0, relaxed1: 0, relaxed2: 0 };
      this._respawnStats.total++;
      if (relaxed >= 1) this._respawnStats.relaxed1++;
      if (relaxed >= 2) this._respawnStats.relaxed2++;
    }
    return c;
  }

  revive(a) {
    a.dead = false; a.hp = BODY.hp; a.trion = BODY.trion; a.shieldHP = BODY.shieldHP;
    a.respawnT = 0; a.vel.set(0, 0, 0);
    const c = this._pickRespawnPoint(a);
    let sp;
    if (c) { sp = new THREE.Vector3(c.x, c.y, c.z); a.spawnCat = c.cat; }
    else {
      sp = a.spawnPoint ? a.spawnPoint.clone() : new THREE.Vector3(0, 0, 0);
      sp.x += (Math.random() - 0.5) * 3; sp.z += (Math.random() - 0.5) * 3;
    }
    a.pos.copy(sp); a.prevPos.copy(sp); a.onGround = true;
    const yaw = c ? this._openYawAt(sp.x, sp.y, sp.z) : a.yaw;
    a.yaw = a.aimYaw = yaw; a.prevYaw = yaw;
    a.aimPoint.set(sp.x - Math.sin(yaw) * 20, sp.y + 1.4, sp.z - Math.cos(yaw) * 20);
    a.spawnPoint.copy(sp);
    a.invulnT = SPAWN_RULES.invulnTime;
    a.slot = 'main';
    a.chameleon = false; a.setChameleonVisual(false);
    a.shieldOn = false; a.bagworm = false; a.ads = false; a.crouch = false;
    a.optCd = 0; a.optCd2 = 0;   // 復活で2枠とも待ち時間を戻す
    a.mag[a.loadout.main] = WEAPONS[a.loadout.main].mag || 0;
    a.mag[a.loadout.sub] = WEAPONS[a.loadout.sub].mag || 0;
    a.reloadT = 0;
    a.bailT = 0;
    a.model.visible = true;
    if (a.ai) a.ai.reset();
    const hs = a.human.heightScale || 1; a.model.scale.set(hs, hs, hs); a.J.weapon.visible = true;
    this.weapons.particles.burst(a.center(_v), 24, new THREE.Color(0.7, 1.5, 2.2), 4, 0.6, 0.3);
    if (a.isPlayer) { this.camYaw = yaw; this.camPitch = -0.08; this.spectate = null; this.ui.bigMessage('再出撃', '2秒間 無敵（攻撃で解除）', 1.6); }
  }

  // 自発的ベイルアウト：敵が60m以内にいない時だけ使える。相手に得点は入らない
  canSelfBailout() {
    const p = this.player;
    if (!p || p.dead || this.phase !== 'playing') return false;
    if (this.ruleOptions.respawn) return false;   // 復活ありでは失点なしの全回復になってしまうため使えない
    for (const a of this.actors) {
      if (a.dead || a.team === p.team) continue;
      if (a.pos.distanceTo(p.pos) <= 60) return false;
    }
    return true;
  }
  selfBailout() {
    if (!this.canSelfBailout()) return false;
    this.bailout(this.player, null, { voluntary: true });
    return true;
  }

  // 難易度の切り替え（ポーズ中でも即反映）
  setDifficulty(key) {
    if (!DIFFICULTY[key]) return this.difficulty;
    this.difficulty = key;
    for (const ai of this.ais) {
      // チーム別に明示指定されたAIはそのまま（'same' のチームだけ全体難易度に追従）
      const T = ai.a.teamInfo;
      const d = T && T.diff;
      if (d && d !== 'same' && DIFFICULTY[d]) continue;
      ai.setProfile(this.profileForTeam(ai.a.team));
    }
    return key;
  }

  // ---------- 視点 TPS / FPS ----------
  setViewMode(mode) {
    mode = mode === 'fps' ? 'fps' : 'tps';
    if (this.viewMode === mode) return mode;
    this.viewMode = mode;
    const p = this.player;
    if (p && mode === 'tps') p.model.visible = true;
    if (this.ui) this.ui.onViewModeChanged && this.ui.onViewModeChanged(mode);
    audio.play('ui');
    if (this.ui && this.ui.flash) this.ui.flash(mode === 'fps' ? '一人称視点（FPS）' : '三人称視点（TPS）', 1.2);
    return mode;
  }

  toggleView() { return this.setViewMode(this.viewMode === 'fps' ? 'tps' : 'fps'); }

  toggleBagworm(a, on) {
    if (a.bagworm === on) return;
    if (on && a.chameleon) this.toggleChameleon(a, false);
    a.bagworm = on;
    audio.play('cloak', a.pos);
    if (a.isPlayer) this.ui.flash(on ? 'バッグワーム展開：敵レーダーから消失' : 'バッグワーム解除', 1.6);
  }

  // カメレオン（光学迷彩）：半透明化。攻撃・シールド展開で解除
  toggleChameleon(a, on) {
    if (a.chameleon === on) return;
    if (on && a.bagworm) this.toggleBagworm(a, false);
    if (on && a.shieldOn) return;
    a.chameleon = on;
    if (a.setChameleonVisual) a.setChameleonVisual(on);
    audio.play('cloak', a.pos);
    if (a.isPlayer) this.ui.flash(on ? 'カメレオン展開：光学迷彩（攻撃で解除）' : 'カメレオン解除', 1.6);
  }

  // 味方2人への指示（タッチUI / Z X V）
  issueCommand(key) {
    const c = COMMANDS[key];
    if (!c) return null;
    if (!this.player || this.player.dead) { this.ui.flash('ベイルアウト中は指示できない'); return null; }
    if (this.phase !== 'playing' && this.phase !== 'countdown') return null;
    this.allyCommand = key; this.commandTime = this.time;
    for (const ai of this.ais) if (ai.a.team === 0) ai.setCommand(key);
    this.ui.commandIssued(key);
    this.ui.bigMessage(`味方へ「${c.name}」`, c.desc, 1.5);
    audio.play('ui');
    return key;
  }

  // 残り90秒（RADAR_END_TIME）からは捕捉範囲を広げる（バッグワーム中は従来どおり映らない）
  effectiveRadarRange() {
    if (this.phase === 'playing' && this.matchTime <= this.radarEndTime) return this.radarRangeEnd;
    return this.radarRange;
  }

  // レーダー（ミニマップ）の捕捉情報
  radarContacts() {
    const p = this.player;
    if (!p) return [];
    const out = [];
    const eye = p.eye(new THREE.Vector3());
    const range = this.effectiveRadarRange();
    for (const a of this.actors) {
      if (a.dead) continue;
      const enemy = a.team !== p.team;
      const dist = Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z);
      const onRadar = !enemy || (!a.bagworm && dist <= range);
      const spottedForUI = enemy && onRadar ? this.city.lineOfSight(eye, a.center(new THREE.Vector3())) : true;
      // 相手チームのレーダーに映るか（バッグワーム中は消える）
      let nearestFoe = Infinity;
      for (const f of this.actors) {
        if (f.dead || f.team === a.team) continue;
        nearestFoe = Math.min(nearestFoe, Math.hypot(a.pos.x - f.pos.x, a.pos.z - f.pos.z));
      }
      out.push({ actor: a, enemy, dist, onRadar, spotted: spottedForUI, bagworm: !!a.bagworm,
        enemyRadar: !a.bagworm && nearestFoe <= range, nearestFoe: +nearestFoe.toFixed(1) });
    }
    return out;
  }

  // トリオンのキューブ漏出
  trionLeak(a, n = 8) {
    const c = a.center(_v);
    c.y += (Math.random() - 0.5) * 0.8;
    this.weapons.particles.burst(c, n, _trionC, 2.4, 0.65, 0.15, 0.8);
  }

  shake(amount, pos = null) {
    if (pos && this.player) amount *= Math.max(0, 1 - this.camera.position.distanceTo(pos) / 40);
    this.shakeAmt = Math.min(0.8, this.shakeAmt + amount);
  }

  _onTileBreak(tile, p, attacker = null) {
    const P = this.weapons.particles;
    if (tile.escudo) {
      // エスクードの破壊：シールド破砕の演出
      audio.play('shieldBreak', p);
      P.burst(p, 36, new THREE.Color(0.6, 1.6, 2.2), 7, 0.5, 0.28);
      return;
    }
    const glass = tile.type === 'glass' || tile.type === 'door';
    audio.play(glass ? 'glass' : 'crumble', p);
    if (!glass) P.burst(tile.center, 10, new THREE.Color(0.55, 0.52, 0.48), 3, 1.4, 1.2, -0.3);
    // 車を壊した人を爆発の攻撃者として扱う
    if (tile.type === 'car') this.weapons.explode(tile.center.clone(), { radius: 4.5, dmg: 25, wallDmg: 90 }, attacker);
  }

  // ---------- 建物の崩壊（人への影響・表示・実況） ----------
  _onCollapseWarning(b, reason = null) {
    if (!this.collapseStats) this.collapseStats = { collapsed: 0, kills: 0, damage: 0 };
    const pos = { x: b.cx, y: 1.6, z: b.cz };
    audio.play('creak', pos);
    this._creakT = 0.55;
    const p = this.player;
    if (!p || p.dead) return;
    const inside = p.pos.x >= b.x0 - 0.4 && p.pos.x <= b.x1 + 0.4 && p.pos.z >= b.z0 - 0.4 && p.pos.z <= b.z1 + 0.4 && p.pos.y >= -0.5 && p.pos.y <= b.height + 2.6;
    const dx = Math.max(b.x0 - p.pos.x, 0, p.pos.x - b.x1), dz = Math.max(b.z0 - p.pos.z, 0, p.pos.z - b.z1);
    const near = Math.hypot(dx, dz) <= COLLAPSE.nearMsgDist;
    if (inside || near) this.ui.bigMessage('崩壊する！', inside ? '今すぐ建物の外へ！' : '建物から離れろ！', COLLAPSE.warningSec);
  }

  // 崩れ始める瞬間：中・屋上にいた人は60ダメージ（シールド中は半分）、生きている人はがれきに埋まらない位置へ出す
  _onCollapseSink(b) {
    if (!this.collapseStats) this.collapseStats = { collapsed: 0, kills: 0, damage: 0 };
    const pos = { x: b.cx, y: 1.6, z: b.cz };
    audio.play('collapse', pos);
    this.shake(0.4, pos);
    if (this.phase === 'playing') this._say('collapse');   // 「崩壊！」の実況は、実際に崩れる瞬間に出す
    const c = b.collapse;
    const inZone = (a) => a.pos.x >= b.x0 - 0.08 && a.pos.x <= b.x1 + 0.08 && a.pos.z >= b.z0 - 0.08 && a.pos.z <= b.z1 + 0.08 && a.pos.y >= -0.5 && a.pos.y <= b.height + 2.5;
    for (const a of this.actors.slice()) {
      if (a.dead) continue;
      if (this.phase !== 'playing') break;
      if (!inZone(a)) continue;
      if (a.invulnT > 0) continue;   // 復活直後の無敵中は被弾しない（通常のダメージと同じ）
      const shielded = !!a.shieldOn;
      const dmg = shielded ? COLLAPSE.damage * COLLAPSE.shieldedMul : COLLAPSE.damage;
      // 倒れた時は「最後に壁を壊した人」の得点。味方・自分の時は得点なし
      let killer = c.lastBreaker && c.lastBreaker.team !== a.team ? c.lastBreaker : null;
      const pt = a.center(_v);
      if (a.isPlayer) { a.lastHitDir.set(b.cx - a.pos.x, 0, b.cz - a.pos.z); if (a.lastHitDir.lengthSq() < 1e-4) a.lastHitDir.set(0, 0, 1); a.lastHitDir.normalize(); }
      a.hp -= dmg;
      if (killer) killer.stats.dmg += dmg;
      this.collapseStats.damage += dmg;
      this.weapons.particles.burst(pt, 12, new THREE.Color(0.6, 1.5, 2.1), 3.2, 0.45, 0.2);
      this.onDamage(a, dmg, killer, shielded, false, pt, 0, false);
      if (a.hp <= 0) {
        a.hp = 0;
        this.collapseStats.kills++;
        if (killer) { a.lastHitT = this.time; a.lastAttacker = killer; }
        else { a.lastHitT = -99; a.lastAttacker = null; }   // 直前に撃った人に点が入らないようにする
        this.bailout(a, killer, { cause: 'collapse' });
      }
    }
    // 崩れた建物の中・屋上・階段・外階段にいる人を、がれきや床に埋まらない位置へ必ず出す
    for (const a of this.actors) {
      if (a.dead) continue;
      const withinX = a.pos.x >= b.x0 - 4.2 && a.pos.x <= b.x1 + 4.2 && a.pos.z >= b.z0 - 4.2 && a.pos.z <= b.z1 + 4.2;
      // がれきの帯（外側1m＋余白）の中にいる人も、埋まらないよう外へ出す
      const insideEdge = a.pos.x >= b.x0 - 1.45 && a.pos.x <= b.x1 + 1.45 && a.pos.z >= b.z0 - 1.45 && a.pos.z <= b.z1 + 1.45;
      const tall = a.pos.y <= b.height + 4.5;
      if (!(tall && (insideEdge || (withinX && a.pos.y > 0.6)))) continue;
      const sp = this.city.findSafeSpotOutside(b, a.pos);
      if (!sp) continue;
      a.pos.set(sp.x, sp.y, sp.z); a.prevPos.copy(a.pos); a.vel.set(0, 0, 0); a.onGround = true;
      a.blocked = false;
      if (a.ai) { a.ai._fleeB = null; a.ai._fleeT = 0; a.ai.path = []; a.ai.pi = 0; a.ai.repathT = 0; a.ai._dest = null; }
    }
  }

  _onCollapseDone(b) {
    if (this.collapseStats) this.collapseStats.collapsed++;
    this._spawnCand = null; this._spawnLos = null; this._spawnZones = null;
  }

  _checkWipe(voluntary = false) {
    // 復活ありでは全滅終了・生存点を無効にする（全チーム共通）
    if (this.ruleOptions.respawn) return;
    if (this.phase !== 'playing') return;
    const n = this.teams.length;
    const alive = new Array(n).fill(0);
    for (const a of this.actors) if (!a.dead) alive[a.team]++;
    const remain = [];
    for (let t = 0; t < n; t++) if (alive[t] > 0) remain.push(t);
    // 最後に1チームだけ残ったら終了し生存点+2。残りが2チーム以上なら試合は続ける
    if (remain.length <= 1) {
      const survivor = remain.length === 1 ? remain[0] : -1;
      const bonus = survivor >= 0 ? RULES.survivalBonus : 0;
      if (bonus) { this.score[survivor] += bonus; this.survivalPoints[survivor] = (this.survivalPoints[survivor] || 0) + bonus; }
      this.endMatch(survivor >= 0 ? '全滅' : '相打ち', survivor, bonus);
    }
    void voluntary;
  }

  // 自軍が全滅しても試合は続ける：観戦か「結果まで早送り」を選んでもらう
  _maybeShowWipeChoice() {
    if (this.phase !== 'playing' || this.ruleOptions.respawn) return;
    const p = this.player;
    if (!p || !p.dead || this.playerWiped || this.wipeMenuOpen) return;
    if (this.actors.some(a => a.team === p.team && !a.dead)) return;
    this.playerWiped = true;
    this.wipeMenuOpen = true;
    if (this.ui && this.ui.showWipeChoice) this.ui.showWipeChoice();
  }

  chooseWipe(mode) {
    this.wipeMenuOpen = false;
    this.fastForward = mode === 'fast';
    if (this.ui && this.ui.hideWipeChoice) this.ui.hideWipeChoice();
    if (this.fastForward && this.player) this.spectate = null;
    return mode;
  }

  endMatch(reason, survivor = -1, bonus = 0) {
    if (this.phase === 'result') return;
    this.phase = 'result';
    this.endSlowT = 1.1;
    audio.play('end');
    const n = this.teams.length;
    const killPoints = new Array(n).fill(0);
    for (const a of this.actors) killPoints[a.team] += a.stats.kills;
    const score = this.score.slice();
    // 順位は合計得点で決める。同点なら同順位（1位・1位・3位…）
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => score[b] - score[a]);
    const ranks = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const t = order[i];
      ranks[t] = (i > 0 && score[t] === score[order[i - 1]]) ? ranks[order[i - 1]] : i + 1;
    }
    const top = Math.max(...score);
    const tops = order.filter(t => score[t] === top);
    const winner = tops.length === 1 ? tops[0] : -1;
    const ranking = this.teams.map((T, t) => ({
      team: t, rank: ranks[t], name: T.name, short: T.short, color: T.color, key: T.key,
      kills: killPoints[t], survival: this.survivalPoints[t] || 0, total: score[t],
    })).sort((a, b) => a.rank - b.rank || b.total - a.total);
    this.result = {
      reason, winner, survivor, bonus, score, killPoints, survivalPoints: this.survivalPoints.slice(), ranks, ranking,
      rows: this.actors.map(a => ({ name: a.name, team: a.team, teamName: this.teams[a.team].name, color: this.teams[a.team].color, kills: a.stats.kills, deaths: a.stats.deaths, dmg: Math.round(a.stats.dmg), alive: !a.dead, isPlayer: a.isPlayer })),
    };
    this.clearResultTimer();
    this._say('match_end', { winner: winner >= 0 ? this.teams[winner].name + 'の勝利' : '同点決着' });
    this._resultTimer = setTimeout(() => { this._resultTimer = 0; this.ui.showResult(this.result, this.teams); }, 1600);
  }

  // 結果画面を出すタイマーを解除する（タイトルへ戻る・新しい試合の開始時）
  clearResultTimer() {
    if (this._resultTimer) { clearTimeout(this._resultTimer); this._resultTimer = 0; }
  }

  // ---------- ロックオン ----------
  toggleLock() {
    const p = this.player;
    if (!p || p.dead) return;
    if (p.lockTarget) { p.lockTarget = null; audio.play('unlock'); return; }
    const t = this.findLockTarget();
    if (t) { p.lockTarget = t; this.lockLostT = 0; audio.play('lock'); }
    else this.ui.flash('ロック対象なし');
  }

  findLockTarget() {
    const p = this.player;
    const f = _v3.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
    const eye = p.eye(new THREE.Vector3());
    let best = null, bs = 1e9;
    for (const e of this.actors) {
      if (e.dead || e.team === p.team) continue;
      const c = e.center(new THREE.Vector3());
      const d = _v.subVectors(c, eye); const dist = d.length();
      if (dist > 130) continue;
      const hd = Math.hypot(d.x, d.z) || 1;
      const dot = (d.x * f.x + d.z * f.z) / hd;
      if (dot < 0.5) continue;
      if (!this.city.lineOfSight(eye, c)) continue;
      const s = (1 - dot) * 80 + dist * 0.3;
      if (s < bs) { bs = s; best = e; }
    }
    return best;
  }

  // ---------- プレイヤー入力 ----------
  // マウス・スワイプ：イベント発生時点で即座に反映（フレーム遅延なし）
  applyLook(dx, dy) {
    const S = this.ui.settings;
    const p = this.player;
    let sens = (S.sensitivity || 1) * 0.0022;
    if (p && p.ads) sens *= (S.adsSensitivity === undefined ? 0.6 : S.adsSensitivity);
    this.camYaw -= dx * sens;
    this.camPitch -= dy * sens * (S.invertY ? -1 : 1);
    this.camPitch = Math.max(-1.25, Math.min(1.02, this.camPitch));
  }

  _playerControl(dt) {
    const p = this.player, I = this.ui.input, S = this.ui.settings;
    I.lookDX = 0; I.lookDY = 0;
    if (I.lockPressed) { I.lockPressed = false; this.toggleLock(); }
    if (I.viewPressed) { I.viewPressed = false; this.toggleView(); }
    if (I.commandPressed) { const k = I.commandPressed; I.commandPressed = null; this.issueCommand(k); }
    // 一人称視点は無し。ロックオン中は緩く追従
    const lt = p.lockTarget;
    if (lt) {
      if (lt.dead) p.lockTarget = null;
      else if (S.lockAssist !== false) {
        const c = lt.center(_v);
        const eye = p.eye(_v2);
        const tyaw = Math.atan2(-(c.x - eye.x), -(c.z - eye.z));
        let dy2 = tyaw - this.camYaw; dy2 = Math.atan2(Math.sin(dy2), Math.cos(dy2));
        const k = 1 - Math.exp(-dt * 8);
        this.camYaw += dy2 * k;
        const tp = Math.atan2(c.y - eye.y, Math.hypot(c.x - eye.x, c.z - eye.z)) - 0.02;
        this.camPitch += (tp - this.camPitch) * k;
        if (!this.city.lineOfSight(eye, c)) this.lockLostT += dt; else this.lockLostT = 0;
        if (this.lockLostT > 2.5 || eye.distanceTo(c) > 140) { p.lockTarget = null; audio.play('unlock'); }
      } else {
        // ロックオン追従OFF：カメラは自動で追わせない（ロック表示・誘導弾の対象指定は残す）
        const c = lt.center(_v);
        const eye = p.eye(_v2);
        if (!this.city.lineOfSight(eye, c)) this.lockLostT += dt; else this.lockLostT = 0;
        if (this.lockLostT > 2.5 || eye.distanceTo(c) > 140) { p.lockTarget = null; audio.play('unlock'); }
      }
    }
    this.camPitch = Math.max(-1.25, Math.min(1.02, this.camPitch));
    // しゃがみ・エイム（タッチのエイムボタン aimToggle も含む。近接武器では無効）
    p.crouch = I.crouch;
    if (p.weapon.kind === 'melee' && I.aimToggle) I.aimToggle = false;
    p.ads = (I.aim || I.aimToggle) && p.weapon.kind !== 'melee' && !p.shieldOn;
    // 移動（加速・減速つき）
    const fx = -Math.sin(this.camYaw), fz = -Math.cos(this.camYaw);
    const rx = Math.cos(this.camYaw), rz = -Math.sin(this.camYaw);
    const mx = I.moveX, my = I.moveY;
    let wx = rx * mx + fx * my, wz = rz * mx + fz * my;
    const mag = Math.min(1, Math.hypot(mx, my));
    const l = Math.hypot(wx, wz);
    if (l > 1e-4) { wx /= l; wz /= l; }
    const inp = p.input;
    inp.mx = mag > 0 ? wx : 0; inp.mz = mag > 0 ? wz : 0;
    inp.speed = mag <= 0 ? 0 : BODY.walk + (BODY.run - BODY.walk) * Math.max(0, (mag - 0.55) / 0.45);
    if (I.walk) inp.speed = Math.min(inp.speed, BODY.walk);
    if (p.crouch) inp.speed *= BODY.crouchMul;
    if (p.ads) inp.speed *= 0.72;
    // タップ（保持されている押下）はこのステップで必ず1回使う
    inp.attack = I.attack || I.attackLatch; I.attackLatch = false;
    inp.shield = I.shield;
    if (I.aimLatch) { I.aimLatch = false; p.anim.aimT = Math.max(p.anim.aimT, 0.35); }
    inp.jump = I.jumpPressed; I.jumpPressed = false;
    inp.dash = I.dashPressed; I.dashPressed = false;
    inp.opt = I.optPressed; I.optPressed = false;
    inp.opt2 = I.opt2Pressed; I.opt2Pressed = false;
    inp.swap = I.swapPressed; I.swapPressed = false;
    if (I.reloadPressed) { I.reloadPressed = false; this.weapons.startReload(p); }
    if (I.weaponPressed) { const k = I.weaponPressed; I.weaponPressed = null; this.selectWeapon(k); }
    // 照準
    p.aimYaw = this.camYaw; p.aimPitch = this.camPitch;
    if (lt && !lt.dead) {
      const c = lt.center(_v4);
      const w = p.weapon;
      if (w.speed && !w.homing && !w.curve) c.addScaledVector(lt.vel, p.pos.distanceTo(lt.pos) / w.speed * 0.9);
      p.aimPoint.copy(c);
    } else if (this.viewMode === 'fps' && !this.freeCam) {
      // FPS：目の位置からクロスヘア（画面中心）方向へレイを飛ばし、その命中点を狙う
      const cp = Math.cos(this.camPitch);
      const dir = _v.set(-Math.sin(this.camYaw) * cp, Math.sin(this.camPitch), -Math.cos(this.camYaw) * cp);
      const eyeY = (p.crouch ? 1.08 : 1.62) * ((p.human && p.human.heightScale) || 1);
      const o = _v2.set(p.pos.x, p.pos.y + eyeY, p.pos.z);
      const range = 240;
      const wh = this.city.raycast(o, dir, range);
      const ah = this.weapons.rayActors(o, dir, wh ? wh.t : range, p, 0.5);
      const t = ah ? ah.t : wh ? wh.t : range;
      p.aimPoint.copy(o).addScaledVector(dir, Math.max(0.3, t));
      this._fixNearAim(p, dir, !!ah);
    } else {
      const cam = this.camera;
      const dir = _v.set(0, 0, -1).applyQuaternion(cam.quaternion);
      const o = _v2.copy(cam.position).addScaledVector(dir, this.camDistCur * 0.95);
      const range = 240;
      const wh = this.city.raycast(o, dir, range);
      const ah = this.weapons.rayActors(o, dir, wh ? wh.t : range, p, 0.5);
      const t = ah ? ah.t : wh ? wh.t : range;
      p.aimPoint.copy(o).addScaledVector(dir, Math.max(0.3, t));
      this._fixNearAim(p, dir, !!ah);
    }
    if (inp.attack || inp.shield || p.ads || lt) p.anim.aimT = Math.max(p.anim.aimT, 0.6);
  }

  // 目の前の壁を狙った時、狙点が銃口の真横や後ろに来て、弾が横や後ろへ飛ぶのを防ぐ。
  // 狙点が銃口から前へ2m未満なら、画面の正面と平行に撃つ（敵を狙っている時は0.3m未満の時だけ）
  _fixNearAim(p, dir, onActor) {
    const m = this.weapons.muzzle(p, this._nearM || (this._nearM = new THREE.Vector3()));
    const fwd = (p.aimPoint.x - m.x) * dir.x + (p.aimPoint.y - m.y) * dir.y + (p.aimPoint.z - m.z) * dir.z;
    if (fwd < (onActor ? 0.3 : 2)) p.aimPoint.copy(m).addScaledVector(dir, 2);
  }

  // タッチのエイム（ADS）トグルを解除する（武器切替・ベイルアウト・ポーズ時）
  clearAimToggle() { const I = this.ui && this.ui.input; if (I && I.aimToggle) I.aimToggle = false; }

  // 武器を初めて持つときだけ満タンにする（2回目以降は残弾を引き継ぐ）
  _takeWeaponAmmo(p, key) {
    if (p.mag[key] === undefined) p.mag[key] = WEAPONS[key].mag || 0;
  }

  selectWeapon(key) {
    const p = this.player;
    if (!p || !WEAPONS[key]) return;
    const owned = p.loadout.main === key || p.loadout.sub === key;
    // 編成したMAIN/SUBのみ切替可能（全武器切替は廃止）
    if (!owned) {
      this.ui.flash('編成したMAIN/SUBのみ切替可能', 1.3);
      return;
    }
    if (p.loadout.main === key) p.slot = 'main';
    else if (p.loadout.sub === key) p.slot = 'sub';
    else if (p.slot === 'main') { p.loadout.sub = key; this._takeWeaponAmmo(p, key); p.slot = 'sub'; }
    else { p.loadout.main = key; this._takeWeaponAmmo(p, key); p.slot = 'main'; }
    this.clearAimToggle();
    p.reloadT = 0;
    audio.play('swap');
    this.ui.flash(`${WEAPONS[key].name}${p.slot === 'main' ? '（MAIN）' : '（SUB）'}`);
  }

  // [ / ] キー：全武器切替は廃止（復活ありの試合にも付けない）
  cycleWeapon(dir) {
    const p = this.player;
    if (!p || p.dead) return;
    this.ui.flash('全武器の切替は廃止（Q で MAIN/SUB）', 1.3);
    void dir;
  }

  // ---------- キャラ共通の更新 ----------
  updateActor(a, dt) {
    if (a.dead) return;
    const inp = a.input;
    if (a.invulnT > 0) a.invulnT = Math.max(0, a.invulnT - dt);
    a.cooldown -= dt; a.meleeCd -= dt; a.dashCd -= dt; a.optCd -= dt; a.optCd2 -= dt;
    a.slowT -= dt; a.weightT -= dt; a.ghT -= dt; a.lungeT -= dt; a.dashT -= dt;
    if (a.reloadT > 0) {
      a.reloadT -= dt;
      if (a.reloadT <= 0) {
        a.reloadT = 0; a.reloadDur = 0;
        a.mag[a.weaponKey] = a.weapon.mag || 0;
        if (a.isPlayer) audio.play('reloadEnd');
      }
    }
    if (!a.shieldOn) {
      // HPが半分以下：傷口からトリオンが漏れ続け、トリオンの回復が半分になる
      const rg = BODY.trionRegen * (a.leaking ? 0.5 : 1);
      a.trion = Math.min(BODY.trion, a.trion + rg * dt);
    }
    a.leaking = a.hp > 0 && a.hp <= BODY.hp * 0.5;
    if (a.leaking) {
      a._woundT = (a._woundT || 0) - dt;
      if (a._woundT <= 0) { a._woundT = 0.2 + Math.random() * 0.12; this.trionLeak(a, a.hp <= BODY.hp * 0.25 ? 3 : 2); }
    }
    // 低トリオン：キューブが漏れ出す
    if (a.trion < 34) {
      a._leakT = (a._leakT || 0) - dt;
      if (a._leakT <= 0) { a._leakT = 0.1 + Math.random() * 0.12; this.trionLeak(a, a.trion < 15 ? 3 : 2); }
    }
    if (a.bagworm) { a.trion -= OPTIONS.bagworm.drain * dt; if (a.trion <= 0) this.toggleBagworm(a, false); }
    if (a.chameleon) { a.trion -= OPTIONS.chameleon.drain * dt; if (a.trion <= 0) this.toggleChameleon(a, false); }
    if (inp.swap) { a.slot = a.slot === 'main' ? 'sub' : 'main'; inp.swap = false; a.reloadT = 0; if (a.isPlayer) { this.clearAimToggle(); audio.play('swap'); } }
    const want = inp.shield && a.trion > 1 && a.shieldOffT >= 0 && (a.shieldOn || a.shieldHP > 8);
    if (want && !a.shieldOn) audio.play('shieldOn', a.pos);
    if (want && a.chameleon) this.toggleChameleon(a, false);   // シールド展開で光学迷彩は解除
    a.shieldOn = want;
    if (a.shieldOn) { a.trion -= BODY.shieldDrain * dt; a.shieldOffT = 0; if (a.bagworm) this.toggleBagworm(a, false); }
    else { a.shieldOffT += dt; if (a.shieldOffT > 0.8) a.shieldHP = Math.min(BODY.shieldHP, a.shieldHP + BODY.shieldRegen * dt); }
    // 移動
    const spMul = a.speedMul() * (a.shieldOn ? 0.62 : 1);
    const tx = inp.mx * inp.speed * spMul, tz = inp.mz * inp.speed * spMul;
    if (inp.dash && a.dashCd <= 0 && a.trion >= BODY.dashCost) {
      a.trion -= BODY.dashCost; a.dashCd = BODY.dashCooldown; a.dashT = BODY.dashTime;
      if (Math.hypot(inp.mx, inp.mz) > 0.1) a.dashDir.set(inp.mx, 0, inp.mz).normalize(); else a.aimForward(a.dashDir);
      audio.play('dash', a.pos);
      // ダッシュのブースト演出（トリオンの光輪＋残像の粒）
      this.trionLeak(a, 10);
      this.weapons.particles.burst(a.center(_v), 16, new THREE.Color(0.55, 1.35, 2.2), 4.4, 0.34, 0.24);
    }
    if (a.dashT > 0) {
      const m = BODY.dashSpeed * (a.weightT > 0 ? 0.5 : 1);
      a.vel.x = a.dashDir.x * m; a.vel.z = a.dashDir.z * m;
    } else if (a.lungeT > 0) { a.vel.x = a.lungeDir.x; a.vel.z = a.lungeDir.z; }
    else {
      const moving = Math.hypot(tx, tz) > 0.05;
      const acc = a.onGround ? (moving ? BODY.accelGround : BODY.brakeGround) : (a.ghT > 0 ? 1.0 : BODY.accelAir);
      const k = 1 - Math.exp(-dt * acc);
      if (a.onGround || moving) { a.vel.x += (tx - a.vel.x) * k; a.vel.z += (tz - a.vel.z) * k; }
    }
    if (inp.jump && a.onGround) { a.vel.y = BODY.jump * (a.weightT > 0 ? 0.6 : 1); a.onGround = false; audio.play('jump', a.pos); }
    inp.jump = false;
    if (inp.opt) { this.weapons.useOption(a, 1); inp.opt = false; }
    if (inp.opt2) { this.weapons.useOption(a, 2); inp.opt2 = false; }
    if (inp.attack && a.reloadT <= 0 && !(a.shieldOn && a.weapon.kind !== 'melee') && !(a.shieldOn && a.weapon.key === 'raygust')) this.weapons.tryAttack(a);
    a.landed = 0;
    this.city.moveBody(a, dt, BODY.gravity);
    if (a.landed > 6) {
      audio.play('land', a.pos);
      a.anim.landK = Math.min(1, a.landed / 16);
      if (a.landed > 14) this.weapons.particles.burst(a.pos, 8, new THREE.Color(0.5, 0.5, 0.5), 2, 0.5, 0.5);
    }
    const sp = Math.hypot(a.vel.x, a.vel.z);
    if (a.onGround && sp > 1) { a.stepAcc += sp * dt; if (a.stepAcc > 2.3) { a.stepAcc = 0; audio.play('step', a.pos, a.isPlayer ? 1 : 0.7); } }
    // 向き
    let targetYaw = null;
    if (a.anim.aimT > 0 || a.shieldOn || a.lockTarget || a.anim.slashT > 0) targetYaw = a.aimYaw;
    else if (sp > 0.6) targetYaw = Math.atan2(-a.vel.x, -a.vel.z);
    if (targetYaw !== null && a.anim.slashT <= 0) {
      let d = targetYaw - a.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      a.yaw += d * (1 - Math.exp(-dt * 16));
    }
  }

  // ---------- カメラ ----------
  _updateCamera(dt) {
    if (this.freeCam) return;
    const cam = this.camera;
    const S = this.ui.settings;
    let focus = this.player;
    const fpsMode = this.viewMode === 'fps' && focus && !focus.dead;
    if (!focus || focus.dead) {
      if (!this.spectate || this.spectate.dead) this.spectate = this.actors.find(a => !a.dead && a.team === 0) || this.actors.find(a => !a.dead) || null;
      focus = this.spectate;
      if (focus && this.player && this.player.dead) this.camYaw += dt * 0.15;
    }
    if (!focus) return;
    const shakeMul = S.cameraShake === undefined ? 1 : S.cameraShake;

    // ---- FPS（一人称）：目の位置にカメラを置き、自分モデルは見せない ----
    if (fpsMode) {
      const yaw = this.camYaw, pitch = this.camPitch;
      const eyeY = (focus.crouch ? 1.08 : 1.62) * ((focus.human && focus.human.heightScale) || 1);
      cam.position.set(focus.pos.x, focus.pos.y + eyeY, focus.pos.z);
      if (this.camKick > 0.0001) {
        cam.position.y += this.camKickP * 0.012;
        this.camKick *= Math.exp(-dt * 12); this.camKickP *= Math.exp(-dt * 12);
      }
      if (this.shakeAmt > 0.001 && shakeMul > 0) {
        const s = this.shakeAmt * 0.16 * shakeMul;
        cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; cam.position.z += (Math.random() - 0.5) * s;
        this.shakeAmt *= Math.exp(-dt * 7);
      }
      cam.rotation.set(pitch + this.camKickP * 0.6, yaw, 0);
      focus.model.visible = false;
      const w = focus.weapon;
      const baseFov = S.fov || 66;
      let fov = baseFov;
      if (focus.ads) fov = w.kind === 'sniper' ? baseFov * 0.3 : baseFov * 0.8;
      else if (w.kind === 'sniper' && focus.lockTarget) fov = baseFov * 0.72;
      if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 14)); cam.updateProjectionMatrix(); }
      audio.setListener(cam.position.x, cam.position.y, cam.position.z);
      return;
    }

    // 観戦中：後ろが壁で味方の頭にめり込む向きなら、一番開けている向きへ回す
    const spectating = focus !== this.player;
    if (spectating) {
      // 実際のカメラと同じ肩越しの位置から、後ろにどれだけ空きがあるか
      const clear = (y) => {
        const o = _v2.set(focus.pos.x, focus.pos.y + 1.58, focus.pos.z), r = _back.set(Math.cos(y), 0, -Math.sin(y));
        const hr = this.city.raycast(o, r, 0.87);
        o.addScaledVector(r, hr ? Math.max(0, hr.t - 0.25) : 0.62);
        const cp = Math.cos(this.camPitch);
        const hh = this.city.raycast(o, _v3.set(Math.sin(y) * cp, -Math.sin(this.camPitch), Math.cos(y) * cp), this.camDist + 0.3);
        return hh ? hh.t : this.camDist + 0.3;
      };
      if (this._specOf !== focus) this.camPitch = -0.12;
      if (this._specOf !== focus || clear(this.camYaw) < 2.0) {
        let by = this.camYaw, bd = clear(by);
        if (bd < 2.0) {
          for (let k = 1; k < 16; k++) { const y = this.camYaw + k * Math.PI / 8, d = clear(y); if (d > bd + 0.2) { bd = d; by = y; } }
          this.camYaw = by;
        }
        if (this._specOf !== focus) { this._specOf = focus; this.camDistCur = undefined; }
      }
    } else this._specOf = null;
    const yaw = this.camYaw, pitch = this.camPitch;

    const head = _v.set(focus.pos.x, focus.pos.y + 1.58, focus.pos.z);
    const right = _v2.set(Math.cos(yaw), 0, -Math.sin(yaw));
    let sh = 0.62;
    const hs = this.city.raycast(head, right, sh + 0.25);
    if (hs) sh = Math.max(0, hs.t - 0.25);
    const pivot = _pivot.copy(head).addScaledVector(right, sh);
    const fwd = _v3.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const back = _back.copy(fwd).negate();
    const ads = !spectating && this.player && this.player.ads;
    const wantDist = !spectating && this.player && this.player.crouch ? this.camDist * 0.82 : ads ? this.camDist * 0.72 : this.camDist;
    let dist = wantDist;
    const h = this.city.raycast(pivot, back, dist + 0.3);
    if (h) {
      // 壁面とカメラのクリアランスを0.10〜0.12m確保し、near(0.05)で壁面がクリップされて透けるのを防ぐ
      const clr = 0.12;
      if (h.t - clr >= 0.06) dist = Math.min(dist, h.t - clr);
      else dist = Math.max(0.03, h.t - 0.04);
    }
    if (this.camDistCur === undefined) this.camDistCur = dist;
    this.camDistCur = dist < this.camDistCur ? dist : this.camDistCur + (dist - this.camDistCur) * (1 - Math.exp(-dt * 6));
    cam.position.copy(pivot).addScaledVector(back, this.camDistCur);
    cam.position.y += 0.12;
    // 射撃の反動・揺れ
    if (this.camKick > 0.0001) {
      cam.position.y += this.camKickP * 0.02;
      this.camKick *= Math.exp(-dt * 12); this.camKickP *= Math.exp(-dt * 12);
    }
    if (this.shakeAmt > 0.001 && shakeMul > 0) {
      const s = this.shakeAmt * 0.32 * shakeMul;
      cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; cam.position.z += (Math.random() - 0.5) * s;
      this.shakeAmt *= Math.exp(-dt * 7);
    }
    // 壁・天井へのめり込み防止（モール。観戦中も同じ）：頭からカメラへの線を遮る壁・床・天井があれば手前へ寄せる
    if (this.city && this.city.layout === 'mall') {
      const toC = _v4.subVectors(cam.position, head); const dc = toC.length();
      if (dc > 0.05) {
        toC.divideScalar(dc);
        const hc = this.city.raycast(head, toC, dc + 0.02);
        if (hc && hc.t < dc) cam.position.copy(head).addScaledVector(toC, Math.max(0.22, hc.t - 0.16));
      }
    }
    cam.rotation.set(this.camPitch + this.camKickP * 0.6, yaw, 0);
    // 近すぎる場合は自分を隠す（ADSは肩越しで残す）
    if (this.player && !this.player.dead) this.player.model.visible = this.camDistCur > 0.75;
    // FOV
    const w = this.player && !this.player.dead ? this.player.weapon : null;
    const baseFov = S.fov || 66;
    let fov = baseFov;
    if (w && ads) fov = w.kind === 'sniper' ? baseFov * 0.42 : baseFov * 0.78;
    else if (w && w.kind === 'sniper' && this.player.lockTarget) fov = baseFov * 0.7;
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 14)); cam.updateProjectionMatrix(); }
    audio.setListener(cam.position.x, cam.position.y, cam.position.z);
  }

  _updateLights(dt) {
    const c = this.camera.position;
    const f = this.player && !this.player.dead ? this.player.pos : (this.spectate ? this.spectate.pos : c);
    const snap = 96 / Math.max(1, this.sun.shadow.mapSize.x);
    const tx = Math.round(f.x / snap) * snap, tz = Math.round(f.z / snap) * snap;
    this.sun.target.position.set(tx, 0, tz);
    this.sun.position.set(tx + this.sunDir.x * 90, this.sunDir.y * 90, tz + this.sunDir.z * 90);
    this.sky.position.copy(c);
    // カメラ側から当てる弱いフィル（キャラの顔・装備を沈ませない）
    this.camFill.position.copy(c);
    this.camFill.target.position.set(c.x - Math.sin(this.camYaw) * 12, c.y + Math.sin(this.camPitch) * 12, c.z - Math.cos(this.camYaw) * 12);
    this.camFill.target.updateMatrixWorld();
    this._lightT -= dt;
    if (this._lightT <= 0) {
      this._lightT = 0.5;
      if (this.roomLights[0] && this.roomLights[0].visible) {
        const spots = this.city.lightSpots, n = spots.length;
        let d = this._spotD;
        if (!d || d.length !== n) d = this._spotD = new Float64Array(n);
        for (let i = 0; i < n; i++) { const s = spots[i]; d[i] = s.off ? -1 : (s.x - c.x) ** 2 + (s.y - c.y) ** 2 * 4 + (s.z - c.z) ** 2; }
        for (let k = 0; k < this.roomLights.length; k++) {
          const l = this.roomLights[k];
          let bi = -1, bd = 60 * 60;
          for (let i = 0; i < n; i++) if (d[i] >= 0 && d[i] < bd) { bd = d[i]; bi = i; }
          if (bi >= 0) { d[bi] = -1; const s = spots[bi]; l.position.set(s.x, s.y, s.z); l.intensity = bd < 400 ? 34 : 20; }
          else l.intensity = 0;
        }
      }
    }
  }

  _updateMarkers() {
    const p = this.player;
    const cam = this.camera.position;
    const fpsSelf = this.viewMode === 'fps' && p && !p.dead;
    const Q = this.qcfg;
    // mobile：細かく描く人（詳細モデル）は近い順に最大 maxDetailActors 人。残りは簡略モデル（LOD2）にする。
    // 影を落とすのもこの近い人だけ（h.shaodowProxy.castShadow）。
    let detailSet = null;
    if (Q.maxDetailActors) {
      const alive = [];
      for (const a of this.actors) if (!a.dead) alive.push(a);
      alive.sort((a, b) => a.pos.distanceToSquared(cam) - b.pos.distanceToSquared(cam));
      detailSet = new Set(alive.slice(0, Q.maxDetailActors));
      this._detailSet = detailSet;
    } else this._detailSet = null;
    const useProxy = !!Q.actorShadowProxy;
    for (const a of this.actors) {
      if (a.dead) continue;
      const d = a.pos.distanceTo(cam);
      const hideSelf = a === p && (fpsSelf || this.camDistCur <= 0.75);
      // 観戦中にカメラが近すぎる味方は隠す（頭の中が映るのを防ぐ）
      const hideSpec = p && p.dead && a === this.spectate && this.camDistCur <= 0.9;
      a.model.visible = d < 200 && !hideSelf && !hideSpec;
      if (a.human && a.human.shadowProxy && useProxy) a.human.shadowProxy.castShadow = !detailSet || detailSet.has(a);
      if (a.model.visible && !a.isPlayer) {
        const farD = Q.actorFarDist || Q.lodFar;
        const lodMidEff = this._crowd ? Math.min(Q.lodMid, 5) : Q.lodMid;
        let lod = d > farD ? 2 : d > lodMidEff ? 1 : 0;
        if (detailSet && !detailSet.has(a)) lod = 2;
        a.setLOD(lod);
        // 近くの味方マーカーが大きく見えすぎないように距離で縮める
        const s = Math.max(0.1, Math.min(0.28, d * 0.02));
        a.marker.scale.set(s, s, 1);
      }
      if (a.isPlayer) { a.marker.visible = false; continue; }
      const tcol = (this.teams[a.team] && this.teams[a.team].colorHex) || 0xffffff;
      if (a.team === 0) { a.marker.visible = true; a.marker.material.color.set(tcol); continue; }
      a._losT = (a._losT || 0) - 1;
      if (a._losT <= 0) { a._losT = 12; a._camLos = this.city.lineOfSight(cam, a.eye(_v)); }
      // カメレオン中は近距離に近づくまでマーカーも消える（ロックオン中は除く）
      const chamHide = a.chameleon && d > 14;
      a.marker.visible = (a._camLos && d < 130 && !a.bagworm && !chamHide) || (p && p.lockTarget === a);
      a.marker.material.color.set(p && p.lockTarget === a ? 0xffdd33 : tcol);
    }
  }

  // ---------- シミュレーション（固定ステップ） ----------
  simulate(h) {
    if (this.phase === 'countdown') {
      this.countdown -= h;
      const n = Math.floor(this.countdown);
      if (n !== this._lastCount) {
        this._lastCount = n;
        if (n > 0) audio.play('countdown');
        else { this.ui.bigMessage('転送完了', 'B級ランク戦 開始', 1.4); audio.play('start'); this._transferDoneTime = this.time; }
      }
      if (this.countdown <= 0) { this.phase = 'playing'; this._matchStartTime = this.time; if (this._transferDoneTime < 0) this._transferDoneTime = this.time; }
    }
    const active = this.phase === 'playing';
    if (this.player && !this.player.dead && this.phase !== 'result') this._playerControl(h);
    else {
      const I = this.ui.input; I.lookDX = 0; I.lookDY = 0;
      I.attackLatch = false; I.aimLatch = false;
      if (this.player) { const inp = this.player.input; inp.attack = false; inp.shield = false; inp.mx = inp.mz = 0; inp.jump = inp.dash = inp.opt = inp.opt2 = false; inp.speed = 0; }
    }
    if (this.player && (!active || this.player.dead)) {
      const inp = this.player.input; inp.attack = false; inp.shield = false; inp.mx = inp.mz = 0; inp.jump = inp.dash = inp.opt = inp.opt2 = false; inp.speed = 0;
    }
    if (!this._freezeAI) for (const ai of this.ais) ai.update(h);
    else for (const ai of this.ais) { const i = ai.a.input; i.attack = i.shield = i.jump = i.dash = i.opt = i.opt2 = false; i.mx = i.mz = i.speed = 0; }
    for (const a of this.actors) { a.prevPos.copy(a.pos); a.prevYaw = a.yaw; }
    for (const a of this.actors) this.updateActor(a, h);
    // 復帰
    if (this.ruleOptions.respawn && active) {
      for (const a of this.actors) if (a.dead && a.respawnT > 0) { a.respawnT -= h; if (a.respawnT <= 0) this.revive(a); }
    }
    this.weapons.update(h);
    this.city.update(h, this.actors, this.camera.position, this._cityQcfg());
    // 崩壊の予告中：きしむ音を繰り返し鳴らし、近くの画面も少し揺らす
    const cb = this.city._collapseActive;
    if (cb && cb.collapse && cb.collapse.state === 'warning') {
      this._creakT = (this._creakT || 0) - h;
      if (this._creakT <= 0) { this._creakT = 0.55; const cp = { x: cb.cx, y: 1.6, z: cb.cz }; audio.play('creak', cp); this.shake(0.05, cp); }
    }
    if (active) {
      if (!this.commentaryState.thirty && this.matchTime > 30 && this.matchTime - h <= 30) {
        this.commentaryState.thirty = true;
        this._say('thirty_left');
      }
      this.matchTime -= h;
      if (this.matchTime <= 0) { this.matchTime = 0; this.endMatch('時間切れ'); }
    }
    if (active) this._updateCommentaryContact();
  }

  renderFrame(dt, alpha, render = true) {
    for (const a of this.actors) a.animate(dt, this.time, alpha);
    this._updateCamera(dt);
    this._updateViewModel(dt);
    this._updateLights(dt);
    this._updateMarkers();
    this.ui.updateHUD(this, dt);
    if (render) {
      // 影は数フレームごとに更新（負荷軽減）
      const every = this.qcfg.shadowEvery;
      this._shadowTick++;
      if (every > 0 && (every === 1 || this._shadowTick % every === 0)) this.renderer.shadowMap.needsUpdate = true;
      this.post.render(this.scene, this.camera, this.time);
    }
  }

  // ---------- メインループ ----------
  update(dt, render = true) {
    dt = Math.min(0.1, Math.max(0, dt));
    this.renderer.info.reset();
    this._fpsAcc += dt; this._fpsN++;
    if (this._fpsAcc > 0.5) {
      this.fps = this._fpsN / this._fpsAcc; this._fpsAcc = 0; this._fpsN = 0;
      this._autoQuality(dt);
      this._autoPixelRatio();
    }
    if (this.paused) { if (render) this.post.render(this.scene, this.camera, this.time); return; }
    this.time += dt;
    this._updateCrowd();
    if (this.phase === 'menu') {
      if (this.vmRoot) this.vmRoot.visible = false;
      const t = this.time * 0.05;
      this.camera.position.set(Math.cos(t) * 70, 32, Math.sin(t) * 70);
      this.camera.lookAt(0, 6, 0);
      this.city.update(dt, [], this.camera.position, this._cityQcfg());
      this.weapons.update(dt);
      this._updateSnow(dt);
      this._updateLights(dt);
      if (render) { this.renderer.shadowMap.needsUpdate = true; this.post.render(this.scene, this.camera, this.time); }
      return;
    }
    // 全滅後の選択待ち：試合は止め、観戦カメラとHUDだけ動かす
    if (this.wipeMenuOpen) {
      this.renderFrame(dt, 1, render);
      return;
    }    // 結果まで早送り：1フレームで最大4秒ぶん進めて描画は省く
    if (this.fastForward) {
      const t0f = performance.now();
      let stepsF = 0;
      while (this.phase === 'playing' && stepsF < 240 && performance.now() - t0f < 12) { this.time += 1 / 60; this.simulate(1 / 60); stepsF++; }   // 時計も進める（武器の持ち替えなど時刻で動くAIが止まらないように）
      if (this.phase !== 'playing') this.fastForward = false;
      this.renderFrame(dt, 1, false);
      return;
    }
    // 時間スケール（ヒットストップ・決着スロー）
    let ts = 1;
    if (this.hitstop > 0) { this.hitstop -= dt; ts *= 0.08; }
    if (this.endSlowT > 0) { this.endSlowT -= dt; ts *= 0.32; }
    const H = 1 / 60;
    this._acc += dt * ts;
    const t0 = performance.now();
    let steps = 0;
    while (this._acc >= H && steps < 5) { this.simulate(H); this._acc -= H; steps++; }
    if (steps >= 5) this._acc = 0;
    const t1 = performance.now();
    this._updateSnow(dt);
    this.renderFrame(dt, this._acc / H, render);
    this._lastUpd = t1 - t0; this._lastRen = performance.now() - t1;
  }

  // 重いときに画質を自動で落とす（設定で明示的にONにしたときだけ動く）
  // 既定はOFF。勝手に見た目・解像度は下がらない
  _autoQuality(dt) {
    const S = this.ui.settings;
    if (S.autoQuality !== true) return;
    const A = this._autoQ;
    A.cool -= 0.5;
    if (A.cool > 0) return;
    if (this.fps < 45 && this.fps > 5) {
      const i = QUALITY_ORDER.indexOf(this.quality);
      if (i >= 0 && i < QUALITY_ORDER.length - 1) {
        const next = QUALITY_ORDER[i + 1];
        this.applyQuality(next);
        this.qualityAuto = next;
        this.ui.flash(`設定どおり画質を「${next === 'high' ? '高' : next === 'mid' ? '中' : next === 'low' ? '低' : '最低'}」に下げました（設定でオフにできます）`, 2.8);
        A.cool = 4;
      }
    }
    void dt;
  }

  // モバイル：fps が 53 を下回る状態が何秒も続いたら、実効 pixelRatio 上限を 2 → 1.5 → 1.25 へ下げる。
  // 0.5秒ごとの fps を 8 区間（4秒）平均し、一時的なスパイク1回では下げない。
  // 1段下げても伸びない時は、まだ下の段（1.25）がある限り続けて試す（2.0→1.5では足りず1.25で60fpsに戻る端末がある）。
  // 一番下の段（1.25）まで試しても改善しない（30Hz固定・iPhone低電力モード等）と判定できた時だけ、
  // 元の段へ戻して、その試合中は二度と下げない（ロック）。改善した場合だけその段を維持する。
  _autoPixelRatio() {
    if (this.quality !== 'mobile') return;
    if (this.phase !== 'playing' || this.paused) return;
    if (this._prLocked) return;
    const H = this._prHist;
    H.push(this.fps); if (H.length > 8) H.shift();
    if (this._prCool > 0) { this._prCool -= 0.5; return; }
    if (H.length < 8) return;
    let sum = 0; for (let i = 0; i < H.length; i++) sum += H[i];
    const avg = sum / H.length;
    if (this._prTest) {
      // 段下げ後の再計測：fps が伸びていれば維持。伸びなくても下の段が残っていれば続けて試す
      // （fromStep は最初に下げる前の段のまま持ち越し、最後に失敗した時は元の段へ戻す）
      const improved = avg >= this._prTest.lowAvg * 1.1 || avg >= 55;
      if (improved) { this._prTest = null; H.length = 0; }
      else if (this._prStep < MOBILE_PR_STEPS.length - 1) {
        this._prStep++;
        H.length = 0; this._prCool = 6;
        this.applyQuality(this.quality, true);
        this.qualityAutoRes = this._prStep;
        // 比べる相手は「最初に下げる前の fps」のまま。1段ごとの伸びが1割未満でも、合わせて1割伸びれば下げた段を使う
        this._prTest = { fromStep: this._prTest.fromStep, lowAvg: this._prTest.lowAvg };
      }
      else {
        this._prStep = this._prTest.fromStep; this._prTest = null;
        this._prLocked = true; H.length = 0;
        this.applyQuality(this.quality, true);
        this.qualityAutoRes = this._prStep;
      }
      return;
    }
    if (avg < 53 && avg > 5 && this._prStep < MOBILE_PR_STEPS.length - 1) {
      const fromStep = this._prStep;
      this._prStep++;
      H.length = 0; this._prCool = 6;
      this.applyQuality(this.quality, true);
      this.qualityAutoRes = this._prStep;
      this._prTest = { fromStep, lowAvg: avg };
    }
  }

  // 試合開始時に、初回発砲・武器切替・斬撃などで起きる生成／シェーダコンパイルのもたつきを先につぶす
  prewarm() {
    const p = this.player;
    if (p) {
      // プレイヤは編成した MAIN/SUB のみ使う
      const keepSlot = p.slot;
      p.slot = 'sub'; p._shownWeapon = null; p._equipVisual();
      p.slot = 'main'; p._shownWeapon = null; p._equipVisual();
      p.slot = keepSlot || 'main'; p._shownWeapon = null; p._equipVisual();
    }
    this.weapons.prewarm();
    // FPSビューモデル：MAIN/SUB のモデルを先に作ってコンパイルしておく（切替時の引っかかり対策）
    if (this.vmRoot && p) { this._ensureVMWeapon(p.loadout.main); this._ensureVMWeapon(p.loadout.sub); this._vmShown = null; }
    // 全マテリアルのプログラムを先にコンパイル（初回描画のカクつき対策）
    // 実際の描画先（ポストプロセスのRT=線形）をセットしてコンパイルする。
    // RT未設定（画面出力=srgb）でコンパイルすると、試合中に使う線形の変種と二重にプログラムが作られる
    try {
      const rtScene = this.post && this.post.enabled ? this.post.rtScene : null;
      if (rtScene) this.renderer.setRenderTarget(rtScene);
      try { this.renderer.compile(this.scene, this.camera); }
      finally { if (rtScene) this.renderer.setRenderTarget(null); }
    } catch (e) { console.warn('prewarm compile skipped', e); }
  }
}
