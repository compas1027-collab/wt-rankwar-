// ===== HUD・操作（キーボード/マウス/タッチ）・画面遷移・設定 =====
import * as THREE from 'three';
import { WEAPONS, WEAPON_ORDER, OPTIONS, OPTION_ORDER, PRESETS, PRESET_ORDER, BODY, clonePreset, STAGES, STAGE_ORDER, COMMANDS, COMMAND_ORDER, LOADOUT_PRESETS, DIFFICULTY, DIFFICULTY_ORDER, TEAM_COLORS, MIN_TEAMS, MAX_TEAMS, MIN_MEMBERS, MAX_MEMBERS, MAP_SIZES, MAP_SIZE_ORDER, defaultMapSize, narrowestValidMapSize, resolveOpt2 } from './config.js';
import { audio } from './audio.js';
import { WORLD_HALF, FLOOR_H, ROADS, MIDS } from './city.js';
import { Commentary } from './commentary.js';

const $ = (id) => document.getElementById(id);
const SETTINGS_KEY = 'wt3on3_settings_v2';
const GUIDE_KEY = 'wt3on3_guide_seen_v1';
const LAYOUT_KEY = 'wt3on3_layout_v1';
// 位置・大きさ・濃さを変えられるタッチ操作ボタン（cmdPad は集合・突撃・援護の3つで1組）
const LAYOUT_ITEMS = [
  { id: 'bAttack', name: '射撃' },
  { id: 'bAim', name: 'AIM' },
  { id: 'bShield', name: 'シールド' },
  { id: 'bJump', name: 'ジャンプ' },
  { id: 'bLock', name: 'LOCK' },
  { id: 'bSwap', name: 'MAIN/SUB' },
  { id: 'bOpt', name: 'OPT' },
  { id: 'bOpt2', name: 'OPT2' },
  { id: 'bCrouch', name: 'CROUCH' },
  { id: 'bReload', name: 'RELOAD' },
  { id: 'bViewTouch', name: 'VIEW' },
  { id: 'bDash', name: 'ダッシュ' },
  { id: 'cmdPad', name: '指示（集合・突撃・援護）' },
];
const LAYOUT_IDS = new Set(LAYOUT_ITEMS.map(i => i.id));
const LAYOUT_NAME = Object.fromEntries(LAYOUT_ITEMS.map(i => [i.id, i.name]));
const LAYOUT_FIXED = ['topbar', 'topBtns', 'minimap'];
// 後から増えたボタン。保存済み配置に無ければ初期位置に出し、他のボタンと重なる時だけ空いている所へずらす
const LAYOUT_NEW = ['bOpt2'];
// ずらす時の避け先（重なり警告には使わないが、配置の邪魔になる位置）
const LAYOUT_AVOID_FIXED = ['status'];
const LAYOUT_SCALE_MIN = 0.7, LAYOUT_SCALE_MAX = 1.5;
const LAYOUT_OP_MIN = 0.3, LAYOUT_OP_MAX = 1;
const _fxV = new THREE.Vector3(), _fxDir = new THREE.Vector3();
// ダメージ数字の色優先度（合算時に強い表示を残す）
const DN_RANK = { normal: 0, blocked: 1, head: 2, kill: 3 };
const fmtDamage = (v) => String(v >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
const DMG_NUM_COUNT = 12, ENEMY_HP_COUNT = 3;
// 保存形式の版。v3 で「重いとき自動で画質を下げる」を初期OFFにした
const SETTINGS_VERSION = 4;

const DEFAULTS = {
  sensitivity: 1.0, adsSensitivity: 0.6, invertY: false, fov: 66, cameraShake: 1.0, lockAssist: true,
  // 画質は勝手に下げない。下げるのは設定で本人が選んだときだけ
  quality: 'high', renderScale: 1.0, autoQuality: false, showFps: false,
  volume: 0.7, exposure: 1.0, muted: false, touchScale: 1.0,
  view: 'tps', difficulty: 'normal',
  commentary: true,
  damageNumbers: true, enemyHpBars: true,
  randomSpawn: true,
  mapSize: null, mapSizeManual: false,   // 市街地の広さ（狭い／ふつう／広い）。null＝チーム数に合わせる
  buildingCollapse: true,                // 建物の崩壊（市街地の1〜2階建て）：あり／なし（初期値あり・保存する）
  _v: SETTINGS_VERSION,
};

export class UI {
  constructor() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}; } catch { saved = {}; }
    // 旧版の保存値で意図せず画質が落ちないよう、移行時に自動画質低下を切る
    const savedV = +saved._v || 0;
    let migrated = false;
    if (savedV < SETTINGS_VERSION) { saved.autoQuality = false; saved._v = SETTINGS_VERSION; }
    this.isTouch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;
    // スマホに残っている古い「高」を一度だけモバイル軽量へ（その後に本人が選び直したものは維持）
    if (savedV < 4 && this.isTouch && saved.quality === 'high') { saved.quality = 'mobile'; migrated = true; }
    this.settings = { ...DEFAULTS, ...saved, _v: SETTINGS_VERSION };
    // 旧バージョンや不明な難易度キーが残っていても標準へ寄せて壊れないようにする（beginner/normal/hard はそのまま有効）
    if (!DIFFICULTY[this.settings.difficulty]) this.settings.difficulty = 'normal';
    // タッチ端末は初回からモバイル軽量を既定に（60fps維持を優先）
    if (this.isTouch && !saved.quality) this.settings.quality = 'mobile';
    this.input = {
      moveX: 0, moveY: 0, lookDX: 0, lookDY: 0, looking: false,
      attack: false, aim: false, aimToggle: false, shield: false, walk: false, crouch: false,
      // attackLatch: 連打・コマ落ち時でも1発は必ず出るように押下を保持する
      attackLatch: false, aimLatch: false,
      jumpPressed: false, dashPressed: false, lockPressed: false, swapPressed: false, optPressed: false, opt2Pressed: false,
      reloadPressed: false, weaponPressed: null, commandPressed: null, viewPressed: false,
    };
    this.keys = new Set();
    document.body.classList.toggle('touch', this.isTouch);
    this._msgT = 0; this._flashT = 0; this._hitT = 0; this._dmgT = 0; this._arrowT = 0;
    this._dmgPool = null; this._ehpPool = null; this._enemyHp = [];
    this._cache = {};
    this.setup = null;
    this.pausedByUser = false;
    this.commentary = new Commentary();
    // ボタン配置編集（localStorage の wt3on3_layout_v1・スマホ/タブレット別）
    this.layoutEditing = false;
    this._layoutSaved = null;
    this._layoutWork = {};
    this._layoutSel = null;
    this._layoutDrag = null;
    this._layoutPanelDrag = null;
    this._layoutHasOverlap = false;
    this._layoutWasDead = false;
    if (migrated) this.saveSettings();
  }

  saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* ignore */ } }

  init(game) {
    this.game = game;
    this.setup = game.defaultSetup('hakuyo');
    this.setup.stage = 'city_day';
    this.setup.rule = 'none';   // 復活ルールの初期値は復活なし（原作ルール）
    this.setup.matchTime = 300; // 試合時間の初期値は5分
    // 前回選んだ市街地の広さを復元（自分で選んでいなければチーム数の初期値）
    if (this.settings.mapSizeManual && MAP_SIZES[this.settings.mapSize]) {
      this.setup.mapSize = this.settings.mapSize; this.setup.mapSizeManual = true;
      if (MAP_SIZES[this.setup.mapSize].maxTeams < this.setup.teams.length) this.setup.mapSize = narrowestValidMapSize(this.setup.teams.length);
    } else { this.setup.mapSize = defaultMapSize(this.setup.teams.length); this.setup.mapSizeManual = false; }
    this.commentary.bind($('commentary'), $('commentaryText'));
    this._bindScreens();
    this._bindSettings();
    this._bindDifficulty();
    this._bindTouch();
    this._bindCommands();
    this._bindKeyboard();
    this._bindMouse();
    this._bindGlobal();
    this._initCombatFx();
    this._buildMinimapBase();
    audio.setMuted(this.settings.muted);
    audio.setVolume(this.settings.volume);
    this._applyTouchScale();
    this._initLayout();
    this._syncMute();
    this._syncFullscreenBtn();
    this.syncViewUI();
    this.syncDifficultyUI();
    this.checkOrientation();
    this.showScreen('title');
  }

  // ---------- 難易度・視点 ----------
  _bindDifficulty() {
    for (const el of document.querySelectorAll('#titleDiff .dbtn')) {
      el.addEventListener('click', (e) => {
        e.preventDefault(); audio.unlock(); audio.play('ui');
        this.setDifficulty(el.dataset.diff);
      });
    }
  }
  setDifficulty(key) {
    if (!DIFFICULTY[key]) return;
    this.settings.difficulty = key;
    this.saveSettings();
    if (this.game) this.game.setDifficulty(key);
    this.syncDifficultyUI();
  }
  syncDifficultyUI() {
    const key = DIFFICULTY[this.settings.difficulty] ? this.settings.difficulty : 'normal';
    const D = DIFFICULTY[key];
    for (const el of document.querySelectorAll('#titleDiff .dbtn')) el.classList.toggle('on', el.dataset.diff === key);
    if ($('titleDiffDesc')) $('titleDiffDesc').textContent = D.desc;
    if ($('sDifficulty')) $('sDifficulty').value = key;
    const sel = $('diffSel');
    if (sel) { sel.value = key; if ($('diffDesc')) $('diffDesc').textContent = D.desc; }
    // チーム別難易度の「全体と同じ」の表示を今の全体難易度に追従させる
    for (const ds of document.querySelectorAll('.diff-sel')) {
      const opt = ds.querySelector('option[value="same"]');
      if (opt) opt.textContent = ds.dataset.ally === '1' ? '全体と同じ（味方AI）' : `全体と同じ（${D.name}）`;
    }
  }
  onViewModeChanged(mode) { this.syncViewUI(mode); }
  syncViewUI(mode) {
    const m = mode || (this.game ? this.game.viewMode : (this.settings.view || 'tps'));
    const b = $('bView');
    if (b) { b.textContent = m === 'fps' ? '視点 FPS' : '視点 TPS'; b.classList.toggle('fps', m === 'fps'); }
    const bt = $('bViewTouch');
    if (bt) { bt.classList.toggle('on', m === 'fps'); const lb = $('bViewTouchLabel'); if (lb) lb.textContent = m === 'fps' ? 'FPS' : 'TPS'; }
    if ($('sView')) $('sView').value = m;
  }

  _applyTouchScale() {
    const s = Math.min(1.4, Math.max(0.8, +this.settings.touchScale || 1));
    document.documentElement.style.setProperty('--btn-scale', String(s));
  }

  // ---------- ボタン配置の変更 ----------
  _layoutBreakpoint() {
    // スマホ用とタブレット用（画面の短い辺が600px以上）で別々に保存
    return Math.min(window.innerWidth, window.innerHeight) >= 600 ? 'tablet' : 'phone';
  }
  _layoutSafeRect() {
    let sl = 0, sr = 0, st = 0, sb = 0;
    const p = $('safeProbe');
    if (p) {
      const cs = getComputedStyle(p);
      sl = parseFloat(cs.paddingLeft) || 0; sr = parseFloat(cs.paddingRight) || 0;
      st = parseFloat(cs.paddingTop) || 0; sb = parseFloat(cs.paddingBottom) || 0;
    }
    const W = Math.max(1, window.innerWidth - sl - sr), H = Math.max(1, window.innerHeight - st - sb);
    return { sl, sr, st, sb, W, H };
  }
  _readLayoutStore() {
    let obj = null;
    try { obj = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null'); } catch { obj = null; }
    const out = { phone: {}, tablet: {} };
    if (!obj || typeof obj !== 'object') return out;
    for (const bp of ['phone', 'tablet']) {
      const src = obj[bp];
      if (!src || typeof src !== 'object') continue;
      for (const id of Object.keys(src)) {
        if (!LAYOUT_IDS.has(id)) continue;            // 知らないボタン名は無視
        const e = this._sanitizeLayoutEntry(src[id]);
        if (e) out[bp][id] = e;                        // 壊れた値はそのボタンだけ初期配置
      }
    }
    return out;
  }
  _sanitizeLayoutEntry(e) {
    if (!e || typeof e !== 'object') return null;
    const { x, y } = e;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    const s = e.s;
    const o = e.o;
    if (typeof s !== 'number' || !Number.isFinite(s) || s < LAYOUT_SCALE_MIN || s > LAYOUT_SCALE_MAX) return null;
    if (typeof o !== 'number' || !Number.isFinite(o) || o < LAYOUT_OP_MIN || o > LAYOUT_OP_MAX) return null;
    return { x, y, s, o };
  }
  _initLayout() {
    this._layoutSaved = this._readLayoutStore();
    this._bindLayoutEdit();
    this._applyLayout();
  }
  _applyLayout() {
    if (this.layoutEditing) return;
    const saved = (this._layoutSaved && this._layoutSaved[this._layoutBreakpoint()]) || {};
    const sr = this._layoutSafeRect();
    for (const { id } of LAYOUT_ITEMS) {
      const el = $(id); if (!el) continue;
      const e = saved[id];
      if (e) this._applyLayoutEntry(el, e, sr);
      else this._clearLayoutEntry(el);
    }
    // 保存済み配置に無いボタン（新しく増えた bOpt2 など）は初期位置に出し、保存したボタンと重なる時は空いている所へずらす
    this._layoutShiftUnsaved(saved, sr);
  }
  _rectsOverlap(a, b) { return Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0.5 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0.5; }
  _layoutFixedRects(extra = false) {
    const fixed = [];
    const list = extra ? [...LAYOUT_FIXED, ...LAYOUT_AVOID_FIXED] : LAYOUT_FIXED;
    for (const id of list) {
      const el = $(id); if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      // status はHUDの中身（タグ等）で高さが少し変わるので、上に余白を足して避ける
      const pad = extra && LAYOUT_AVOID_FIXED.includes(id) ? 14 : 0;
      fixed.push({ id, l: r.left - pad, t: r.top - pad, r: r.right + pad, b: r.bottom + pad });
    }
    return fixed;
  }
  // exceptId 以外の表示中のボタン＋固定要素（topbar/topBtns/minimap）の矩形
  _layoutOccupiedRects(exceptId) {
    const out = [];
    for (const { id } of LAYOUT_ITEMS) {
      if (id === exceptId) continue;
      const el = $(id); if (!el) continue;
      const cs = getComputedStyle(el);
      let hidden = cs.display === 'none' || cs.visibility === 'hidden';
      // 条件付きで隠れているボタン（近接武器中の AIM など）は、表示された時の場所も占有として扱う
      if (hidden && el.classList.contains('hide')) {
        el.classList.remove('hide');
        const r2 = el.getBoundingClientRect();
        el.classList.add('hide');
        if (r2.width >= 1 && r2.height >= 1) out.push({ id, l: r2.left, t: r2.top, r: r2.right, b: r2.bottom });
        continue;
      }
      if (hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      out.push({ id, l: r.left, t: r.top, r: r.right, b: r.bottom });
    }
    for (const f of this._layoutFixedRects(true)) out.push(f);
    return out;
  }
  // 安全領域の中で、occupied のどれとも重ならない中心座標を、理想の中心に近い順に探す
  _layoutFindFreeSpot(w, h, idealCx, idealCy, sr, occupied) {
    const hw = Math.min(sr.W / 2, w / 2), hh = Math.min(sr.H / 2, h / 2);
    const minX = sr.sl + hw, maxX = sr.sl + sr.W - hw, minY = sr.st + hh, maxY = sr.st + sr.H - hh;
    if (maxX < minX || maxY < minY) return null;
    const fits = (cx, cy) => {
      const r = { l: cx - w / 2, t: cy - h / 2, r: cx + w / 2, b: cy + h / 2 };
      for (const o of occupied) if (this._rectsOverlap(r, o)) return false;
      return true;
    };
    const x0 = Math.min(maxX, Math.max(minX, idealCx)), y0 = Math.min(maxY, Math.max(minY, idealCy));
    if (fits(x0, y0)) return { cx: x0, cy: y0 };
    let best = null, bd = 1e9;
    const step = 8;
    for (let y = minY; y <= maxY + 0.01; y += step) {
      for (let x = minX; x <= maxX + 0.01; x += step) {
        const d = Math.hypot(x - idealCx, y - idealCy);
        if (d >= bd) continue;
        if (fits(x, y)) { bd = d; best = { cx: x, cy: y }; }
      }
    }
    return best;
  }
  _layoutShiftUnsaved(saved, sr) {
    for (const id of LAYOUT_NEW) {
      if (saved && saved[id]) continue;
      const el = $(id); if (!el) continue;
      if (getComputedStyle(el).display === 'none') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const own = { l: r.left, t: r.top, r: r.right, b: r.bottom };
      const occ = this._layoutOccupiedRects(id);
      const inside = own.l >= sr.sl - 0.5 && own.t >= sr.st - 0.5 && own.r <= sr.sl + sr.W + 0.5 && own.b <= sr.st + sr.H + 0.5;
      let hit = !inside;
      if (!hit) for (const o of occ) if (this._rectsOverlap(own, o)) { hit = true; break; }
      if (!hit) continue;
      const spot = this._layoutFindFreeSpot(r.width, r.height, r.left + r.width / 2, r.top + r.height / 2, sr, occ);
      if (!spot) continue;
      el.classList.add('lay');
      el.style.setProperty('--ui-s', '1');
      el.style.setProperty('--ui-o', '1');
      el.style.right = 'auto'; el.style.bottom = 'auto';
      el.style.left = spot.cx.toFixed(2) + 'px';
      el.style.top = spot.cy.toFixed(2) + 'px';
    }
  }
  _applyLayoutEntry(el, e, sr) {
    el.classList.add('lay');
    el.style.setProperty('--ui-s', String(e.s));
    el.style.setProperty('--ui-o', String(e.o));
    el.style.right = 'auto'; el.style.bottom = 'auto';
    el.style.left = '0px'; el.style.top = '0px';
    // スケール後の実寸からはみ出さない範囲で中心をクランプ
    const r = el.getBoundingClientRect();
    const hw = Math.min(sr.W / 2, r.width / 2), hh = Math.min(sr.H / 2, r.height / 2);
    let cx = sr.sl + e.x * sr.W, cy = sr.st + e.y * sr.H;
    cx = Math.min(sr.sl + sr.W - hw, Math.max(sr.sl + hw, cx));
    cy = Math.min(sr.st + sr.H - hh, Math.max(sr.st + hh, cy));
    el.style.left = cx.toFixed(2) + 'px';
    el.style.top = cy.toFixed(2) + 'px';
  }
  _clearLayoutEntry(el) {
    el.classList.remove('lay', 'sel', 'ov');
    el.style.removeProperty('--ui-s');
    el.style.removeProperty('--ui-o');
    el.style.left = ''; el.style.top = ''; el.style.right = ''; el.style.bottom = '';
  }
  _bindLayoutEdit() {
    const click = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', (e) => { e.preventDefault(); audio.play('ui'); fn(); }); };
    click('btnOpenLayout', () => this.openLayoutEdit());
    click('layoutSave', () => this.saveLayoutEdit());
    click('layoutCancel', () => this.cancelLayoutEdit());
    click('layoutResetOne', () => this._layoutResetOne());
    click('layoutResetAll', () => { if (this.layoutEditing) $('layoutConfirm').classList.add('show'); });
    click('layoutConfirmNo', () => $('layoutConfirm').classList.remove('show'));
    click('layoutConfirmYes', () => { $('layoutConfirm').classList.remove('show'); this._layoutResetAll(); });

    for (const { id } of LAYOUT_ITEMS) { const el = $(id); if (el) el.dataset.layItem = id; }

    const size = $('layoutSize'), op = $('layoutOpacity');
    if (size) size.addEventListener('input', () => {
      if (!this.layoutEditing || !this._layoutSel) return;
      const st = this._layoutWork[this._layoutSel]; if (!st) return;
      st.s = Math.min(LAYOUT_SCALE_MAX, Math.max(LAYOUT_SCALE_MIN, (+size.value) / 100));
      st.modified = true;
      const el = $(this._layoutSel); if (el) el.style.setProperty('--ui-s', String(st.s));
      $('layoutSizeVal').textContent = Math.round(st.s * 100) + '%';
      this._layoutClampWork(this._layoutSel);
      this._layoutCheckOverlap();
    });
    if (op) op.addEventListener('input', () => {
      if (!this.layoutEditing || !this._layoutSel) return;
      const st = this._layoutWork[this._layoutSel]; if (!st) return;
      st.o = Math.min(LAYOUT_OP_MAX, Math.max(LAYOUT_OP_MIN, (+op.value) / 100));
      st.modified = true;
      const el = $(this._layoutSel); if (el) el.style.setProperty('--ui-o', String(st.o));
      $('layoutOpacityVal').textContent = Math.round(st.o * 100) + '%';
    });

    // 操作パネルはドラッグで動かせる（入力欄・ボタン以外の部分をつかむ）
    const panel = $('layoutPanel');
    if (panel) {
      panel.addEventListener('pointerdown', (e) => {
        if (!this.layoutEditing) return;
        if (e.target.closest && e.target.closest('input, button')) return;
        e.preventDefault(); e.stopPropagation();
        const r = panel.getBoundingClientRect();
        this._layoutPanelDrag = { pid: e.pointerId, ox: e.clientX - r.left, oy: e.clientY - r.top };
        panel.style.transform = 'none';
        panel.style.left = r.left + 'px'; panel.style.top = r.top + 'px';
        try { panel.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        audio.unlock();
      });
    }

    // 編集中はゲーム側の入力に一切届かないよう、document の capture で受け止める
    document.addEventListener('pointerdown', (e) => {
      if (!this.layoutEditing) return;
      if (e.target.closest && e.target.closest('#layoutEdit')) return;   // パネル・確認はそのまま
      e.preventDefault(); e.stopPropagation();
      const itemEl = e.target.closest && e.target.closest('[data-lay-item]');
      if (!itemEl) return;
      const id = itemEl.dataset.layItem;
      this._layoutSelect(id);
      const r = itemEl.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      this._layoutDrag = { id, pid: e.pointerId, ox: e.clientX - cx, oy: e.clientY - cy };
      try { itemEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      audio.unlock();
    }, true);

    const onMove = (e) => {
      if (!this.layoutEditing) return;
      if (this._layoutPanelDrag && e.pointerId === this._layoutPanelDrag.pid) {
        if (e.cancelable) e.preventDefault();
        const pd = this._layoutPanelDrag, p = $('layoutPanel'); if (!p) return;
        const r = p.getBoundingClientRect();
        const x = Math.min(Math.max(4, e.clientX - pd.ox), Math.max(4, window.innerWidth - r.width - 4));
        const y = Math.min(Math.max(4, e.clientY - pd.oy), Math.max(4, window.innerHeight - r.height - 4));
        p.style.left = x.toFixed(1) + 'px'; p.style.top = y.toFixed(1) + 'px';
        return;
      }
      if (this._layoutDrag && e.pointerId === this._layoutDrag.pid) {
        if (e.cancelable) e.preventDefault();
        this._layoutDragMove(e);
      }
    };
    const onEnd = (e) => {
      if (!this.layoutEditing) return;
      if (this._layoutDrag && e.pointerId === this._layoutDrag.pid) this._layoutDrag = null;
      if (this._layoutPanelDrag && e.pointerId === this._layoutPanelDrag.pid) this._layoutPanelDrag = null;
    };
    window.addEventListener('pointermove', onMove, { capture: true, passive: false });
    window.addEventListener('pointerup', onEnd, true);
    window.addEventListener('pointercancel', onEnd, true);
  }
  openLayoutEdit() {
    if (this.layoutEditing) return;
    if (this._resetTouch) this._resetTouch();
    this.resetInput();
    this.layoutEditing = true;
    this._layoutSel = null; this._layoutDrag = null; this._layoutPanelDrag = null;
    const hud = $('hud');
    this._layoutWasDead = hud.classList.contains('dead');
    hud.classList.remove('dead');
    document.body.classList.add('layout-editing');
    const le = $('layoutEdit'); if (le) le.setAttribute('aria-hidden', 'false');
    $('layoutConfirm').classList.remove('show');
    const panel = $('layoutPanel');
    panel.style.left = ''; panel.style.top = ''; panel.style.transform = '';
    this._syncOpt2Btn();   // 編集中も opt2 がある時だけ bOpt2 を出す
    const saved = (this._layoutSaved && this._layoutSaved[this._layoutBreakpoint()]) || {};
    this._layoutBuildWork(saved);
    this._layoutSelect(null);
    this._layoutCheckOverlap();
  }
  _exitLayoutEdit() {
    if (!this.layoutEditing) return;
    this.layoutEditing = false;
    this._layoutDrag = null; this._layoutPanelDrag = null; this._layoutSel = null;
    $('layoutConfirm').classList.remove('show');
    document.body.classList.remove('layout-editing');
    const le = $('layoutEdit'); if (le) le.setAttribute('aria-hidden', 'true');
    const panel = $('layoutPanel'); panel.style.left = ''; panel.style.top = ''; panel.style.transform = '';
    const hud = $('hud');
    if (this._layoutWasDead) hud.classList.add('dead');
    this._layoutWasDead = false;
    for (const { id } of LAYOUT_ITEMS) { const el = $(id); if (el) el.classList.remove('sel', 'ov'); }
    $('layoutWarn').classList.remove('show'); $('layoutWarn').textContent = '';
    this._layoutHasOverlap = false;
    if (this._resetTouch) this._resetTouch();
    this.resetInput();
    if (this._resetTouch) this._resetTouch();
  }
  saveLayoutEdit() {
    if (!this.layoutEditing) return;
    const bp = this._layoutBreakpoint();
    const out = { phone: {}, tablet: {} };
    if (this._layoutSaved) for (const b of ['phone', 'tablet']) if (this._layoutSaved[b]) out[b] = { ...this._layoutSaved[b] };
    const cur = {};
    for (const { id } of LAYOUT_ITEMS) {
      const st = this._layoutWork[id]; if (!st || !st.modified) continue;
      cur[id] = { x: +st.x.toFixed(4), y: +st.y.toFixed(4), s: +st.s.toFixed(2), o: +st.o.toFixed(2) };
    }
    out[bp] = cur;
    this._layoutSaved = out;
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify({ v: 1, phone: out.phone, tablet: out.tablet })); } catch { /* ignore */ }
    const hadOverlap = this._layoutHasOverlap;
    this._exitLayoutEdit();
    this._applyLayout();
    if (hadOverlap) this.toast('重なっているボタンがあります（このまま保存しました）', 3.2);
    else this.toast('ボタン配置を保存しました', 2.2);
  }
  cancelLayoutEdit() {
    if (!this.layoutEditing) return;
    this._exitLayoutEdit();
    this._applyLayout();
  }
  _layoutReadDefaults() {
    for (const { id } of LAYOUT_ITEMS) { const el = $(id); if (el) this._clearLayoutEntry(el); }
    void document.body.offsetWidth;
    const sr = this._layoutSafeRect();
    const out = {};
    for (const { id } of LAYOUT_ITEMS) {
      const el = $(id); if (!el) continue;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      out[id] = { x: Math.min(1, Math.max(0, (cx - sr.sl) / sr.W)), y: Math.min(1, Math.max(0, (cy - sr.st) / sr.H)) };
    }
    // 初期位置のまま他のボタンと重なるボタン（新しく増えた bOpt2）は、空いている所を初期位置にする
    for (const id of LAYOUT_NEW) {
      if (!out[id]) continue;
      const el = $(id);
      if (getComputedStyle(el).display === 'none') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const own = { l: r.left, t: r.top, r: r.right, b: r.bottom };
      const occ = this._layoutOccupiedRects(id);
      let hit = false;
      for (const o of occ) if (this._rectsOverlap(own, o)) { hit = true; break; }
      if (!hit) continue;
      const spot = this._layoutFindFreeSpot(r.width, r.height, r.left + r.width / 2, r.top + r.height / 2, sr, occ);
      if (!spot) continue;
      out[id] = { x: Math.min(1, Math.max(0, (spot.cx - sr.sl) / sr.W)), y: Math.min(1, Math.max(0, (spot.cy - sr.st) / sr.H)) };
      el.classList.add('lay'); el.style.right = 'auto'; el.style.bottom = 'auto';
      el.style.left = spot.cx.toFixed(2) + 'px'; el.style.top = spot.cy.toFixed(2) + 'px';
    }
    return out;
  }
  _layoutBuildWork(saved) {
    const defs = this._layoutReadDefaults();
    const work = {};
    for (const { id } of LAYOUT_ITEMS) {
      const e = saved && saved[id];
      if (e) work[id] = { x: e.x, y: e.y, s: e.s, o: e.o, modified: true };
      else { const d = defs[id] || { x: 0.5, y: 0.5 }; work[id] = { x: d.x, y: d.y, s: 1, o: 1, modified: false }; }
    }
    this._layoutWork = work;
    for (const { id } of LAYOUT_ITEMS) { this._layoutPlaceWork(id); this._layoutClampWork(id); }
    // 保存済み配置に無い新ボタンが、保存した配置のボタンと重なるなら空いている所へずらす（modified=false のまま＝保存しない）
    for (const id of LAYOUT_NEW) {
      if (saved && saved[id]) continue;
      const el = $(id); if (!el) continue;
      if (getComputedStyle(el).display === 'none') continue;
      const sr = this._layoutSafeRect();
      const occ = this._layoutOccupiedRects(id);
      const r = el.getBoundingClientRect(); if (r.width < 1) continue;
      const own = { l: r.left, t: r.top, r: r.right, b: r.bottom };
      let hit = false; for (const o of occ) if (this._rectsOverlap(own, o)) { hit = true; break; }
      if (!hit) continue;
      const spot = this._layoutFindFreeSpot(r.width, r.height, r.left + r.width / 2, r.top + r.height / 2, sr, occ);
      if (!spot) continue;
      work[id].x = (spot.cx - sr.sl) / sr.W; work[id].y = (spot.cy - sr.st) / sr.H;
      this._layoutPlaceWork(id); this._layoutClampWork(id);
    }
  }
  _layoutPlaceWork(id) {
    const el = $(id), st = this._layoutWork && this._layoutWork[id]; if (!el || !st) return;
    const sr = this._layoutSafeRect();
    el.classList.add('lay');
    el.classList.toggle('sel', id === this._layoutSel);
    el.style.setProperty('--ui-s', String(st.s));
    el.style.setProperty('--ui-o', String(st.o));
    el.style.right = 'auto'; el.style.bottom = 'auto';
    el.style.left = (sr.sl + st.x * sr.W).toFixed(2) + 'px';
    el.style.top = (sr.st + st.y * sr.H).toFixed(2) + 'px';
  }
  _layoutClampWork(id) {
    const el = $(id), st = this._layoutWork[id]; if (!el || !st) return;
    const sr = this._layoutSafeRect();
    const r = el.getBoundingClientRect();
    const hw = Math.min(sr.W / 2, r.width / 2), hh = Math.min(sr.H / 2, r.height / 2);
    let cx = sr.sl + st.x * sr.W, cy = sr.st + st.y * sr.H;
    cx = Math.min(sr.sl + sr.W - hw, Math.max(sr.sl + hw, cx));
    cy = Math.min(sr.st + sr.H - hh, Math.max(sr.st + hh, cy));
    st.x = (cx - sr.sl) / sr.W; st.y = (cy - sr.st) / sr.H;
    el.style.left = cx.toFixed(2) + 'px'; el.style.top = cy.toFixed(2) + 'px';
  }
  _layoutSelect(id) {
    this._layoutSel = id || null;
    for (const { id: iid } of LAYOUT_ITEMS) { const el = $(iid); if (el) el.classList.toggle('sel', iid === this._layoutSel); }
    this._layoutSyncPanel();
  }
  _layoutSyncPanel() {
    const st = this._layoutSel ? this._layoutWork[this._layoutSel] : null;
    const nm = LAYOUT_NAME[this._layoutSel];
    if ($('layoutSelName')) $('layoutSelName').textContent = nm || 'ボタンを選択';
    const size = $('layoutSize'), op = $('layoutOpacity');
    const sPct = st ? Math.round(st.s * 100) : 100, oPct = st ? Math.round(st.o * 100) : 100;
    if (size) { size.value = String(sPct); size.disabled = !st; }
    if (op) { op.value = String(oPct); op.disabled = !st; }
    if ($('layoutSizeVal')) $('layoutSizeVal').textContent = sPct + '%';
    if ($('layoutOpacityVal')) $('layoutOpacityVal').textContent = oPct + '%';
    if ($('layoutResetOne')) $('layoutResetOne').disabled = !st;
    if (size) size.closest('.lp-row').classList.toggle('off', !st);
    if (op) op.closest('.lp-row').classList.toggle('off', !st);
  }
  _layoutDragMove(e) {
    const d = this._layoutDrag; if (!d) return;
    const el = $(d.id), st = this._layoutWork[d.id]; if (!el || !st) return;
    const sr = this._layoutSafeRect();
    const r = el.getBoundingClientRect();
    const hw = Math.min(sr.W / 2, r.width / 2), hh = Math.min(sr.H / 2, r.height / 2);
    let cx = e.clientX - d.ox, cy = e.clientY - d.oy;
    cx = Math.min(sr.sl + sr.W - hw, Math.max(sr.sl + hw, cx));
    cy = Math.min(sr.st + sr.H - hh, Math.max(sr.st + hh, cy));
    st.x = (cx - sr.sl) / sr.W; st.y = (cy - sr.st) / sr.H; st.modified = true;
    el.style.left = cx.toFixed(2) + 'px'; el.style.top = cy.toFixed(2) + 'px';
    this._layoutCheckOverlap();
  }
  _layoutResetOne() {
    if (!this.layoutEditing) return;
    const id = this._layoutSel;
    if (!id) { this.toast('先に戻したいボタンを選んでください', 2.2); return; }
    const el = $(id); this._clearLayoutEntry(el);
    void document.body.offsetWidth;
    const r = el.getBoundingClientRect(); const sr = this._layoutSafeRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const st = this._layoutWork[id];
    st.x = Math.min(1, Math.max(0, (cx - sr.sl) / sr.W)); st.y = Math.min(1, Math.max(0, (cy - sr.st) / sr.H));
    st.s = 1; st.o = 1; st.modified = false;
    this._layoutPlaceWork(id); this._layoutClampWork(id);
    // 初期位置に戻した結果ほかのボタンと重なるなら（bOpt2 など）、空いている所へずらす
    if (getComputedStyle(el).display !== 'none') {
      const occ = this._layoutOccupiedRects(id);
      const r = el.getBoundingClientRect();
      if (r.width >= 1) {
        const own = { l: r.left, t: r.top, r: r.right, b: r.bottom };
        let hit = false; for (const o of occ) if (this._rectsOverlap(own, o)) { hit = true; break; }
        if (hit) {
          const spot = this._layoutFindFreeSpot(r.width, r.height, r.left + r.width / 2, r.top + r.height / 2, sr, occ);
          if (spot) { st.x = (spot.cx - sr.sl) / sr.W; st.y = (spot.cy - sr.st) / sr.H; this._layoutPlaceWork(id); this._layoutClampWork(id); }
        }
      }
    }
    this._layoutSyncPanel(); this._layoutCheckOverlap();
  }
  _layoutResetAll() {
    if (!this.layoutEditing) return;
    const defs = this._layoutReadDefaults();
    for (const { id } of LAYOUT_ITEMS) {
      const st = this._layoutWork[id]; if (!st) continue;
      st.x = defs[id].x; st.y = defs[id].y; st.s = 1; st.o = 1; st.modified = false;
    }
    for (const { id } of LAYOUT_ITEMS) { this._layoutPlaceWork(id); this._layoutClampWork(id); }
    this._layoutSyncPanel(); this._layoutCheckOverlap();
  }
  _layoutCheckOverlap() {
    const rects = new Map();
    for (const { id } of LAYOUT_ITEMS) {
      const el = $(id); if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      rects.set(id, { l: r.left, t: r.top, r: r.right, b: r.bottom });
    }
    const fixed = [];
    for (const id of LAYOUT_FIXED) {
      const el = $(id); if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      fixed.push({ id, l: r.left, t: r.top, r: r.right, b: r.bottom });
    }
    const inter = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0.5 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0.5;
    const ov = new Set();
    const ids = [...rects.keys()];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      if (inter(rects.get(ids[i]), rects.get(ids[j]))) { ov.add(ids[i]); ov.add(ids[j]); }
    }
    for (const id of ids) for (const f of fixed) if (inter(rects.get(id), f)) ov.add(id);
    for (const { id } of LAYOUT_ITEMS) { const el = $(id); if (el) el.classList.toggle('ov', ov.has(id)); }
    this._layoutHasOverlap = ov.size > 0;
    const warn = $('layoutWarn');
    if (warn) {
      warn.textContent = ov.size ? `重なっています（赤く表示）：${[...ov].map(id => LAYOUT_NAME[id]).join('・')}。このままでも保存できますが、押しにくくなります。` : '';
      warn.classList.toggle('show', ov.size > 0);
    }
    return ov;
  }
  _onLayoutResize() {
    if (this.layoutEditing) {
      for (const { id } of LAYOUT_ITEMS) { this._layoutPlaceWork(id); this._layoutClampWork(id); }
      this._layoutCheckOverlap();
    } else {
      this._applyLayout();
    }
  }

  // ---------- 画面 ----------
  showScreen(name) {
    for (const id of ['title', 'formation', 'result', 'online']) $(id).classList.toggle('show', id === name);
    document.body.classList.toggle('in-menu', name !== null);
    $('hud').classList.toggle('show', name === null);
    if (name === null) this._applyLayout();   // HUD表示後にサイズを測って保存位置を画面内に収める
    if (name !== null) this._exitLock();
  }

  // オンライン（テスト）: 押した時だけ通信モジュール（と PeerJS）を動的 import する
  async openOnline() {
    this.showScreen('online');
    if (this._onlineOpening) return;
    this._onlineOpening = true;
    try {
      if (!this._onlineMod) this._onlineMod = await import('./online/online.js');
      if (!this._online) {
        this._online = this._onlineMod.createOnline({
          toast: (text, dur) => this.toast(text, dur),
          onClose: () => this.showScreen('title'),
        });
        this._online.setUiSound(() => audio.play('ui'));
        audio.unlock();
      }
      await this._online.open();
    } catch (err) {
      console.warn('online load failed:', err);
      const msg = $('onlineEntryMsg');
      if (msg) {
        msg.textContent = '通信機能を読み込めませんでした。通信環境を確認して、もう一度お試しください。';
        msg.classList.add('show');
      }
    } finally {
      this._onlineOpening = false;
    }
  }

  _requestFullscreen() {
    // タッチ端末だけ自動で全画面にする（PCはボタンで切替）
    if (!this.isTouch) return;
    if (document.fullscreenElement || document.webkitFullscreenElement) return;
    const el = document.documentElement;
    try {
      const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen ? el.webkitRequestFullscreen() : null;
      if (p && p.catch) p.catch(() => {});
    } catch { /* iOS Safari等は非対応 */ }
    try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch { /* ignore */ }
  }

  // ワンタップの全画面切替（非対応端末はいったん案内を出す）
  toggleFullscreen() {
    const d = document;
    const cur = d.fullscreenElement || d.webkitFullscreenElement;
    if (cur) {
      try { (d.exitFullscreen || d.webkitExitFullscreen).call(d); } catch { /* ignore */ }
      return false;
    }
    const el = d.documentElement;
    const fn = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
    if (fn) {
      try {
        const p = fn.call(el, { navigationUI: 'hide' });
        if (p && p.catch) p.catch(() => this.toast('全画面にできません。端末の設定をご確認ください。'));
        try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch { /* ignore */ }
      } catch { this.toast('全画面にできません。端末の設定をご確認ください。'); }
      return true;
    }
    this.toast('このブラウザは全画面非対応です。Safariなら「共有」→「ホーム画面に追加」でアプリのように全画面起動できます。', 5);
    return false;
  }

  _syncFullscreenBtn() {
    const b = $('bFull');
    if (!b) return;
    const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    b.textContent = on ? '⤡' : '⛶';
    b.classList.toggle('on', on);
    b.title = on ? '全画面を終了' : '全画面にする';
  }

  toast(text, dur = 3.2) {
    const el = $('toast');
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => el.classList.remove('show'), dur * 1000);
  }

  _exitLock() { if (document.pointerLockElement) document.exitPointerLock(); }

  _bindScreens() {
    const click = (id, fn) => $(id).addEventListener('click', (e) => { e.preventDefault(); audio.unlock(); audio.play('ui'); fn(); });
    click('btnToFormation', () => { this._requestFullscreen(); this.buildFormation(); this.showScreen('formation'); });
    click('btnQuick', () => { this._requestFullscreen(); this.setup = this.game.defaultSetup('hakuyo'); this.setup.stage = this.setup.stage || 'city_day'; this.setup.rule = 'none'; this.setup.matchTime = 300; this.setup.mapSize = 'narrow'; this.setup.mapSizeManual = false; this._startOrGuide(); });
    click('btnOnline', () => { this.openOnline(); });
    click('bView', () => { if (this.game) this.game.toggleView(); });
    click('btnBackTitle', () => this.showScreen('title'));
    click('btnStart', () => { this._requestFullscreen(); this._startOrGuide(); });    click('btnAgain', () => this.startGame());
    click('btnSpectate', () => { if (this.game) this.game.chooseWipe('spectate'); });
    click('btnFastForward', () => { if (this.game) { this.game.chooseWipe('fast'); if (this.game.fastForward) this.toast('結果まで早送りしています…', 1.8); } });
    click('btnToForm', () => { this.buildFormation(); this.showScreen('formation'); });
    click('bSettings', () => this.openSettings(true));
    click('btnCloseSettings', () => this.closeSettings());
    click('btnSelfBailout', () => {
      const g = this.game;
      if (this.pausedByUser && g.selfBailout()) { this.closeSettings(); return; }
      this._updateSelfBailoutUI(true);
    });
    click('btnQuit', () => { this.closeSettings(); this.game.clearResultTimer(); this.game.phase = 'menu'; this.commentary.clear(); for (const a of this.game.actors) a.model.visible = false; this.showScreen('title'); });
    click('btnSettingsTitle', () => this.openSettings(false));
    click('btnGuide', () => this.openGuide(false));
    click('btnGuideClose', () => { this.closeGuide(); });
    click('bMute', () => { this.settings.muted = !this.settings.muted; audio.setMuted(this.settings.muted); this._syncMute(); this.saveSettings(); });
    click('bFull', () => this.toggleFullscreen());
    click('btnFullTitle', () => this.toggleFullscreen());
    $('sNoGuide').addEventListener('change', (e) => { try { localStorage.setItem(GUIDE_KEY, e.target.checked ? '1' : '0'); } catch { /* ignore */ } });
    document.addEventListener('fullscreenchange', () => this._syncFullscreenBtn());
    document.addEventListener('webkitfullscreenchange', () => this._syncFullscreenBtn());
    // タブ
    for (const tab of document.querySelectorAll('#pause .tab')) {
      tab.addEventListener('click', () => {
        audio.play('ui');
        for (const t of document.querySelectorAll('#pause .tab')) t.classList.toggle('on', t === tab);
        for (const p of document.querySelectorAll('#pause .tabpane')) p.classList.toggle('on', p.dataset.pane === tab.dataset.tab);
      });
    }
  }

  // ---------- 設定 ----------
  _bindSettings() {
    const S = this.settings;
    const sync = () => {
      $('sSens').value = S.sensitivity; $('sSensVal').textContent = (+S.sensitivity).toFixed(2);
      $('sAdsSens').value = S.adsSensitivity; $('sAdsSensVal').textContent = (+S.adsSensitivity).toFixed(2);
      $('sInvert').checked = S.invertY;
      $('sFov').value = S.fov; $('sFovVal').textContent = S.fov;
      $('sShake').value = S.cameraShake; $('sShakeVal').textContent = (+S.cameraShake).toFixed(2);
      $('sLockAssist').checked = S.lockAssist;
      $('sQuality').value = S.quality;
      $('sRenderScale').value = S.renderScale; $('sRenderScaleVal').textContent = (+S.renderScale).toFixed(2);
      $('sAutoQ').checked = S.autoQuality;
      $('sFps').checked = S.showFps;
      $('sVol').value = S.volume; $('sVolVal').textContent = (+S.volume).toFixed(2);
      $('sExp').value = S.exposure; $('sExpVal').textContent = (+S.exposure).toFixed(2);
      if ($('sCommentary')) $('sCommentary').checked = S.commentary !== false;
      if ($('sDmgNum')) $('sDmgNum').checked = S.damageNumbers !== false;
      if ($('sEnemyHp')) $('sEnemyHp').checked = S.enemyHpBars !== false;
      if ($('sRandomSpawn')) $('sRandomSpawn').checked = S.randomSpawn !== false;
      if ($('sView')) $('sView').value = this.game ? this.game.viewMode : (S.view || 'tps');
      if ($('sDifficulty')) $('sDifficulty').value = DIFFICULTY[S.difficulty] ? S.difficulty : 'normal';
      if ($('sTouch')) { $('sTouch').value = S.touchScale; $('sTouchVal').textContent = (+S.touchScale).toFixed(2); }
      if ($('sTouchScaleRow')) $('sTouchScaleRow').style.display = (this.isTouch || true) ? '' : 'none';
      $('fps').style.display = S.showFps ? 'block' : 'none';
      $('perf').style.display = S.showFps ? 'block' : 'none';
      const Q = this.game ? this.game.qcfg : null;
      const auto = S.autoQuality ? 'オン' : 'オフ（画質を維持）';
      $('vidInfo').textContent = this.game ? `現在: ${this.game.quality} / 描画倍率 ${this.game.pixelRatio.toFixed(2)}x / 影 ${Q.shadow || 'なし'}px / 自動低下: ${auto}` : '';
    };
    this._syncSettings = sync;
    const on = (id, key, fn, after) => {
      const el = $(id);
      el.addEventListener('input', () => { this.settings[key] = fn(el); if (after) after(); this.saveSettings(); sync(); });
      el.addEventListener('change', () => { this.settings[key] = fn(el); if (after) after(); this.saveSettings(); sync(); });
    };
    on('sSens', 'sensitivity', e => +e.value);
    on('sAdsSens', 'adsSensitivity', e => +e.value);
    on('sInvert', 'invertY', e => e.checked);
    on('sFov', 'fov', e => +e.value, () => { this.game.camera.fov = this.settings.fov; this.game.camera.updateProjectionMatrix(); });
    on('sShake', 'cameraShake', e => +e.value);
    on('sLockAssist', 'lockAssist', e => e.checked);
    on('sQuality', 'quality', e => e.value, () => this.game.applyQuality(this.settings.quality));
    on('sRenderScale', 'renderScale', e => +e.value, () => this.game.applyQuality(this.settings.quality));
    on('sAutoQ', 'autoQuality', e => e.checked);
    on('sFps', 'showFps', e => e.checked);
    on('sVol', 'volume', e => +e.value, () => audio.setVolume(this.settings.volume));
    on('sExp', 'exposure', e => +e.value, () => this.game.applyQuality(this.settings.quality));
    on('sCommentary', 'commentary', e => e.checked, () => { if (!this.settings.commentary) this.commentary.reset(); });
    on('sDmgNum', 'damageNumbers', e => e.checked, () => { if (!this.settings.damageNumbers) this._hideDamageNumbers(); });
    on('sEnemyHp', 'enemyHpBars', e => e.checked, () => { if (!this.settings.enemyHpBars) this._hideEnemyHpBars(); });
    on('sRandomSpawn', 'randomSpawn', e => e.checked);
    on('sTouch', 'touchScale', e => +e.value, () => this._applyTouchScale());
    on('sView', 'view', e => e.value, () => { this.game.setViewMode(this.settings.view); this.syncViewUI(); });
    on('sDifficulty', 'difficulty', e => e.value, () => { this.game.setDifficulty(this.settings.difficulty); this.syncDifficultyUI(); });
  }

  openSettings(pause = true) {
    this._syncSettings && this._syncSettings();
    $('pauseTitle').textContent = pause ? 'ポーズ' : '設定';
    $('pause').classList.add('show');
    if (pause) { this.pausedByUser = true; this.game.paused = true; this._exitLock(); this.resetInput(); }
    this._updateSelfBailoutUI(pause);
  }
  // 一時停止メニューの「自発的ベイルアウト」：敵が60m以内にいない時だけ押せる
  _updateSelfBailoutUI(pause) {
    const row = $('selfBailRow');
    if (!row) return;
    const g = this.game, p = g && g.player;
    const inMatch = !!pause && !!g && (g.phase === 'playing' || g.phase === 'countdown') && !!p;
    row.style.display = inMatch ? '' : 'none';
    if (!inMatch) return;
    const btn = $('btnSelfBailout'), note = $('selfBailNote');
    let ok = false, text = '';
    if (p.dead) text = 'ベイルアウト中のため使えません';
    else if (g.phase !== 'playing') text = '試合開始後に使えます';
    else if (g.ruleOptions.respawn) text = '復活ありの試合では使えません';
    else if (g.canSelfBailout()) { ok = true; text = '敵が60m以内にいません（押すと自分がベイルアウト。相手に撃破点は入りません）'; }
    else text = '敵が60m以内にいるため使えません';
    btn.disabled = !ok;
    note.textContent = text;
    note.className = 'stage-desc' + (ok ? '' : ' deny');
  }
  closeSettings() {
    $('pause').classList.remove('show');
    this.pausedByUser = false;
    this.game.paused = false;
    this.checkOrientation();
    if (this.game.phase === 'playing' || this.game.phase === 'countdown') this._requestLock();
  }

  openGuide(startAfter = true) {
    this._guideStarts = startAfter;
    $('guide').classList.add('show');
    $('sNoGuide').checked = localStorage.getItem(GUIDE_KEY) === '1';
    this.game.paused = true;
    this._exitLock();
  }
  closeGuide() {
    $('guide').classList.remove('show');
    this.game.paused = false;
    if (this._guideStarts) this.startGame();
  }

  _startOrGuide() {
    const hide = localStorage.getItem(GUIDE_KEY) === '1';
    if (hide) this.startGame(); else this.openGuide(true);
  }

  _syncMute() { $('bMute').textContent = this.settings.muted ? '🔇' : '🔊'; $('bMute').classList.toggle('off', this.settings.muted); }

  startGame() {
    if (!MAP_SIZES[this.setup.mapSize]) this.setup.mapSize = defaultMapSize(this.setup.teams.length);
    this._syncMapSizeForTeams(false);
    this.game.ruleOptions.respawn = this.setup.rule === 'respawn';
    const mt = [180, 300, 480].includes(+this.setup.matchTime) ? +this.setup.matchTime : 300;
    this.game.matchDuration = mt;
    this.game.startMatch(this.setup, { stage: this.setup.stage || 'city_day' });
    this.showScreen(null);
    this._requestLock();
  }

  _requestLock() {
    if (this.isTouch) return;
    const canvas = this.game.renderer.domElement;
    if (document.pointerLockElement || !canvas.requestPointerLock || this._lockPending) return;
    this._lockPending = true;
    const release = () => { this._lockPending = false; };
    const fail = () => {
      release();
      // Pointer Lock が使えない環境ではマウス移動で視点を動かすフォールバックへ
      this.lockFailed = true;
      document.body.classList.add('nolock');
    };
    try {
      const p = canvas.requestPointerLock({ unadjustedMovement: true });
      if (p && p.then) p.then(release, fail);
      else release();
    } catch { fail(); }
  }

  onMatchStart(game) {
    this.resetInput();
    const nT = game.teams.length;
    const topbar = $('topbar');
    if (topbar) topbar.classList.toggle('multi', nT >= 3);
    const tc = (t) => (game.teams[t] && (game.teams[t].color || game.teams[t].secondary)) || '#fff';
    $('teamNameA').textContent = game.teams[0].name; $('teamNameB').textContent = game.teams[1] ? game.teams[1].name : '';
    $('teamNameA').style.color = tc(0); $('teamNameB').style.color = tc(1);
    // 3〜4チーム戦：短い名前と得点を横に並べたチップ
    const ms = $('scoreMulti');
    this._scoreChips = [];
    if (ms) {
      ms.innerHTML = '';
      if (nT >= 3) {
        game.teams.forEach((T, t) => {
          const el = document.createElement('div');
          el.className = 'sc' + (t === 0 ? ' me' : '');
          el.style.setProperty('--tc', T.color);
          el.innerHTML = `<em>${T.short || T.name}</em><b>0</b>`;
          ms.appendChild(el);
          this._scoreChips.push(el.querySelector('b'));
        });
      }
    }
    $('killfeed').innerHTML = '';
    if ($('bailoutFeed')) $('bailoutFeed').innerHTML = '';
    $('bigMsg').classList.remove('show'); this._msgT = 0;
    $('flash').classList.remove('show'); this._flashT = 0;
    $('hitmarker').classList.remove('show'); this._hitT = 0;
    this._resetCombatFx();
    this.commentary.reset();
    this._cache = {};
    this._buildTeamList(game);
    this._updateCommandUI(game);
    this.syncViewUI(game.viewMode);
    this._syncOpt2Btn();
    if ($('stageTag')) $('stageTag').textContent = game.stage ? game.stage.short : '';
  }

  // ---------- 味方への指示 ----------
  _bindCommands() {
    for (const el of document.querySelectorAll('[data-cmd]')) {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation(); audio.unlock();
        if (this.layoutEditing) return;
        if (this.game) this.game.issueCommand(el.dataset.cmd);
        el.classList.add('down');
        setTimeout(() => el.classList.remove('down'), 120);
      });
    }
  }

  commandIssued(key) {
    this._updateCommandUI(this.game);
    const c = COMMANDS[key];
    if (c) this.flash(`味方へ「${c.name}」`, 1.4);
  }

  _updateCommandUI(game) {
    const cur = game ? game.allyCommand : null;
    for (const el of document.querySelectorAll('[data-cmd]')) {
      el.classList.toggle('on', !!cur && el.dataset.cmd === cur);
    }
    const label = $('cmdState');
    if (label) label.textContent = cur ? `指示：${COMMANDS[cur].name}` : '指示：なし';
  }

  bailoutNotice(victim, killer, voluntary = false, cause = null) {
    const feed = $('bailoutFeed');
    if (!feed) return;
    const el = document.createElement('div');
    el.className = 'bnote ' + (victim.team === 0 ? 'ally' : 'enemy');
    const teams = this.game && this.game.teams;
    const vc = teams && teams[victim.team] ? teams[victim.team].color : null;
    const kc = killer && teams && teams[killer.team] ? teams[killer.team].color : null;
    if (vc) el.style.borderLeftColor = vc;
    const who = victim.isPlayer ? 'あなた' : `${victim.name}隊員`;
    el.innerHTML = voluntary ? `<b>${who}</b> 自発的ベイルアウト！<small>／ 得点なし</small>`
      : cause === 'collapse'
        ? `<b>${who}</b> 崩壊に巻き込まれた！${killer ? `<small>／ <span style="color:${kc || '#9fc0e0'}">${killer.name}</span> の破壊工作</small>` : '<small>／ 得点なし</small>'}`
        : `<b>${who}</b> ベイルアウト！${killer ? `<small>／ <span style="color:${kc || '#9fc0e0'}">${killer.name}</span> の攻撃</small>` : ''}`;
    feed.prepend(el);
    while (feed.children.length > 4) feed.lastChild.remove();
    setTimeout(() => el.classList.add('out'), 4200);
    setTimeout(() => el.remove(), 5200);
  }

  resetInput() {
    Object.assign(this.input, {
      moveX: 0, moveY: 0, lookDX: 0, lookDY: 0, looking: false, attack: false, aim: false, aimToggle: false, shield: false,
      walk: false, crouch: false, attackLatch: false, aimLatch: false,
      jumpPressed: false, dashPressed: false, lockPressed: false,
      swapPressed: false, optPressed: false, opt2Pressed: false, reloadPressed: false, weaponPressed: null, commandPressed: null, viewPressed: false,
    });
    this.keys.clear();
    if (this.game && this.game.player) this.game.player.ads = false;
    // タッチの保持状態（スティックの指・押しっぱなしの指）も必ず解放する。
    // ここを残すとポーズや画面遷移のあと「スティックが二度と効かない」固着になる。
    if (this._resetTouch) this._resetTouch();
  }

  // ---------- 編成画面 ----------
  _normalizeSetupTeams() {
    if (!Array.isArray(this.setup.teams)) {
      const arr = [this.setup.ally, this.setup.enemy].filter(Boolean)
        .map(T => ({ ...T, members: (T.members || []).map(m => ({ ...m, look: m.look ? { ...m.look } : m.look })), count: T.count || 3 }));
      this.setup.teams = arr.length ? arr : this.game.defaultSetup('hakuyo').teams;
      delete this.setup.ally; delete this.setup.enemy;
    }
    this.setup.teams = this.setup.teams.slice(0, MAX_TEAMS);
    while (this.setup.teams.length < MIN_TEAMS) {
      const used = new Set(this.setup.teams.map(T => T.key));
      const key = PRESET_ORDER.find(k => !used.has(k)) || 'ninomiya';
      const T = clonePreset(key); T.count = 3; this.setup.teams.push(T);
    }
    this.setup.teams.forEach((T, i) => {
      T.color = TEAM_COLORS[i % TEAM_COLORS.length];
      T.count = Math.max(MIN_MEMBERS, Math.min(MAX_MEMBERS, T.count || 3));
      if (!T.members || !T.members.length) T.members = clonePreset(T.key || 'hakuyo').members;
      T.members.forEach(m => { m.opt2 = resolveOpt2(m); });   // 2枠目（未設定なら役割の初期値・1枠目と同じなら「なし」）
      if (!T.short) T.short = T.name ? T.name.replace(/隊$/, '') : '';
      // チームごとのCPU難易度（'same'＝全体と同じ、それ以外は DIFFICULTY のキー）
      if (T.diff !== 'same' && !DIFFICULTY[T.diff]) T.diff = 'same';
    });
  }

  buildFormation(keepScroll = true) {
    if (!this.setup.stage) this.setup.stage = 'city_day';
    this._normalizeSetupTeams();
    if (!MAP_SIZES[this.setup.mapSize]) {
      this.setup.mapSize = this.settings.mapSizeManual && MAP_SIZES[this.settings.mapSize] ? this.settings.mapSize : defaultMapSize(this.setup.teams.length);
      this.setup.mapSizeManual = !!this.settings.mapSizeManual;
    }
    this._syncMapSizeForTeams(false);
    const sc = keepScroll && $('formScroll') ? $('formScroll').scrollTop : 0;
    this._buildDiffRow();
    this._buildStageRow();
    this._buildMapSizeRow();
    this._buildCollapseRow();
    this._buildRuleRow();
    this._buildTimeRow();
    this._buildTeamCountRow();
    this._buildAutoRow();
    this._buildLoadoutRow();
    this._buildTeamsList();
    if ($('formScroll')) $('formScroll').scrollTop = sc;
  }

  _buildTeamCountRow() {
    const row = $('formTeamCount');
    if (!row) return;
    row.innerHTML = '';
    const label = document.createElement('span'); label.className = 'form-label'; label.textContent = 'チーム数';
    row.appendChild(label);
    const wrap = document.createElement('div'); wrap.className = 'seg-btns';
    for (let n = MIN_TEAMS; n <= MAX_TEAMS; n++) {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.count = String(n);
      b.className = 'seg' + (this.setup.teams.length === n ? ' on' : '');
      b.textContent = `${n}チーム`;
      b.addEventListener('click', () => { audio.play('ui'); this._setTeamCount(n); });
      wrap.appendChild(b);
    }
    row.appendChild(wrap);
    const desc = document.createElement('span'); desc.id = 'teamCountDesc'; desc.className = 'stage-desc';
    const total = this.setup.teams.reduce((a, T) => a + T.count, 0);
    desc.textContent = `いま ${this.setup.teams.length}チーム・合計${total}人（最大4チーム・1チーム1〜4人）`;
    row.appendChild(desc);
  }

  _setTeamCount(n) {
    n = Math.max(MIN_TEAMS, Math.min(MAX_TEAMS, n | 0));
    const teams = this.setup.teams;
    if (n < teams.length) teams.length = n;
    while (teams.length < n) {
      const used = new Set(teams.map(T => T.key));
      const key = PRESET_ORDER.find(k => !used.has(k)) || PRESET_ORDER[teams.length % PRESET_ORDER.length];
      const T = clonePreset(key); T.count = 3; T.custom = false;
      teams.push(T);
    }
    // 広さ：自分で選んでいれば維持。使えない広さになったら使える一番狭い広さに直して知らせる
    this._syncMapSizeForTeams(true);
    this.buildFormation();
  }

  // ---------- 市街地の広さ（狭い／ふつう／広い） ----------
  // ステージが市街地（昼・夜・霧雪）のときだけ表示。河川敷・モールでは隠す
  _buildMapSizeRow() {
    const row = $('formMapSize');
    if (!row) return;
    const stage = STAGES[this.setup.stage || 'city_day'];
    if (!stage || stage.layout !== 'city') { row.style.display = 'none'; row.innerHTML = ''; return; }
    row.style.display = '';
    row.innerHTML = '';
    const nT = this.setup.teams.length;
    const label = document.createElement('span'); label.className = 'form-label'; label.textContent = '広さ';
    row.appendChild(label);
    const wrap = document.createElement('div'); wrap.className = 'seg-btns'; wrap.id = 'mapSizeBtns';
    for (const k of MAP_SIZE_ORDER) {
      const m = MAP_SIZES[k];
      const ok = m.maxTeams >= nT;
      const b = document.createElement('button'); b.type = 'button';
      b.dataset.mapSize = k; b.id = 'mapSize_' + k;
      b.className = 'seg' + (this.setup.mapSize === k ? ' on' : '');
      b.textContent = m.name;
      b.title = `${m.block}（中心から±${m.half}m）・${m.maxTeams}チームまで` + (ok ? '' : `（${nT}チームでは使えません）`);
      if (!ok) { b.disabled = true; b.classList.add('off'); b.style.opacity = '0.35'; b.style.cursor = 'not-allowed'; }
      b.addEventListener('click', () => { if (!ok) return; audio.play('ui'); this._setMapSize(k); });
      wrap.appendChild(b);
    }
    row.appendChild(wrap);
    const cur = MAP_SIZES[this.setup.mapSize] || MAP_SIZES[defaultMapSize(nT)];
    const desc = document.createElement('span'); desc.id = 'mapSizeDesc'; desc.className = 'stage-desc';
    desc.textContent = cur.desc;
    row.appendChild(desc);
  }

  _setMapSize(key) {
    if (!MAP_SIZES[key]) return;
    if (MAP_SIZES[key].maxTeams < this.setup.teams.length) return;
    this.setup.mapSize = key; this.setup.mapSizeManual = true;
    this.settings.mapSize = key; this.settings.mapSizeManual = true;
    this.saveSettings();
    this._buildMapSizeRow();
  }

  _syncMapSizeForTeams(notify = true) {
    const n = this.setup.teams.length;
    const cur = this.setup.mapSize;
    if (!this.setup.mapSizeManual) {
      this.setup.mapSize = defaultMapSize(n);
    } else if (!MAP_SIZES[cur] || MAP_SIZES[cur].maxTeams < n) {
      const fix = narrowestValidMapSize(n);
      this.setup.mapSize = fix;
      if (notify) {
        const curName = MAP_SIZES[cur] ? MAP_SIZES[cur].name : cur;
        this.toast(`${n}チームでは「${curName}」は使えないため、広さを「${MAP_SIZES[fix].name}」に変更しました`, 2.8);
      }
    }
    this.settings.mapSize = this.setup.mapSize;
    this.settings.mapSizeManual = !!this.setup.mapSizeManual;
    this.saveSettings();
  }

  // ---------- 建物の崩壊（あり／なし） ----------
  // ステージが市街地（昼・夜・霧雪）のときだけ表示。河川敷・モールでは隠す。初期値あり・保存する
  _buildCollapseRow() {
    const row = $('formCollapse');
    if (!row) return;
    const stage = STAGES[this.setup.stage || 'city_day'];
    if (!stage || stage.layout !== 'city') { row.style.display = 'none'; row.innerHTML = ''; return; }
    row.style.display = '';
    row.innerHTML = '';
    const on = this.settings.buildingCollapse !== false;
    const label = document.createElement('span'); label.className = 'form-label'; label.textContent = '建物の崩壊';
    row.appendChild(label);
    const wrap = document.createElement('div'); wrap.className = 'seg-btns'; wrap.id = 'collapseBtns';
    for (const [val, name] of [[true, 'あり'], [false, 'なし']]) {
      const b = document.createElement('button'); b.type = 'button';
      b.dataset.collapse = val ? 'on' : 'off'; b.id = 'collapse_' + (val ? 'on' : 'off');
      b.className = 'seg' + (on === val ? ' on' : ''); b.textContent = name;
      b.addEventListener('click', () => { if (on === val) return; audio.play('ui'); this._setBuildingCollapse(val); });
      wrap.appendChild(b);
    }
    row.appendChild(wrap);
    const desc = document.createElement('span'); desc.id = 'collapseDesc'; desc.className = 'stage-desc';
    desc.textContent = on
      ? '市街地の1〜2階建ての建物は、1階の壁・柱が半分以上（または柱4本のうち3本）壊れると、予告のあと崩れ落ちる。'
      : '建物は崩れない（今までどおり）。';
    row.appendChild(desc);
  }

  _setBuildingCollapse(on) {
    this.settings.buildingCollapse = !!on;
    this.saveSettings();
    if (this.game && this.game.city && this.game.city.setCollapseEnabled) this.game.city.setCollapseEnabled(!!on);
    this._buildCollapseRow();
  }

  _buildAutoRow() {
    const row = $('formAuto');
    if (!row) return;
    row.innerHTML = '';
    const label = document.createElement('span'); label.className = 'form-label'; label.textContent = 'おまかせ';
    row.appendChild(label);
    const b = document.createElement('button'); b.type = 'button'; b.id = 'btnAuto4'; b.className = 'mbtn auto4'; b.textContent = 'おまかせ4チーム戦';
    b.addEventListener('click', () => { audio.play('ui'); this._setAuto4(); });
    row.appendChild(b);
    const desc = document.createElement('span'); desc.className = 'stage-desc'; desc.textContent = '4部隊を4チーム×4人（最大16人）で自動設定します。';
    row.appendChild(desc);
  }

  _setAuto4() {
    // 自分が選んでいる部隊はそのまま自軍に置く（チームごとのCPU難易度は枠ごとに引き継ぐ）
    const prev = this.setup.teams;
    const mine = PRESETS[this.setup.teams[0].key] ? this.setup.teams[0].key : PRESET_ORDER[0];
    this.setup.teams = [mine, ...PRESET_ORDER.filter(k => k !== mine)].map((k, i) => {
      const T = clonePreset(k); T.count = MAX_MEMBERS; T.custom = false; T.color = TEAM_COLORS[i];
      T.diff = (prev[i] && prev[i].diff) || 'same'; return T;
    });
    const before = this.setup.mapSize, beforeName = MAP_SIZES[before] ? MAP_SIZES[before].name : before;
    this._syncMapSizeForTeams(false);
    this.buildFormation(false);
    if (MAP_SIZES[before] && MAP_SIZES[this.setup.mapSize] && before !== this.setup.mapSize && this.setup.mapSizeManual) {
      this.toast(`おまかせ4チーム戦（4チーム×4人）をセット。「${beforeName}」は4チームで使えないため、広さを「${MAP_SIZES[this.setup.mapSize].name}」に変更しました`, 2.8);
    } else {
      this.toast('おまかせ4チーム戦（4チーム×4人）をセットしました', 2.0);
    }
  }

  _buildTeamsList() {
    const root = $('formTeamsList');
    if (!root) return;
    root.innerHTML = '';
    const teams = this.setup.teams;
    teams.forEach((team, ti) => {
      const card = document.createElement('div');
      card.className = 'team-card' + (ti === 0 ? ' ally' : ' enemy');
      card.dataset.team = String(ti);
      card.style.borderTopColor = team.color;
      const head = document.createElement('div'); head.className = 'team-head';
      const role = document.createElement('span'); role.className = 'team-role'; role.textContent = ti === 0 ? '自軍' : `敵${ti}`; role.style.color = team.color;
      head.appendChild(role);
      const sel = document.createElement('select'); sel.className = 'preset-sel';
      const usedByOther = new Set(teams.filter((_, i) => i !== ti).map(T => T.key));
      for (const k of PRESET_ORDER) {
        const o = new Option(PRESETS[k].name + (usedByOther.has(k) ? '（入れ替え）' : ''), k);
        sel.add(o);
      }
      if (team.custom) sel.add(new Option('カスタム', 'custom'));
      sel.value = team.custom ? 'custom' : (PRESETS[team.key] ? team.key : 'custom');
      sel.addEventListener('change', () => {
        audio.play('ui');
        if (sel.value === 'custom') { team.custom = true; return; }
        // 他のチームが使っている部隊を選んだら、その部隊と入れ替える（4チーム戦でも自分の部隊を選べるように。人数は席ごとに維持）
        const j = teams.findIndex((T, i) => i !== ti && T.key === sel.value);
        if (j >= 0) {
          const other = teams[j], c0 = team.count, c1 = other.count;
          teams[ti] = other; teams[j] = team; other.count = c0; team.count = c1;
          other.color = TEAM_COLORS[ti]; team.color = TEAM_COLORS[j];
          this.buildFormation();
          return;
        }
        const np = clonePreset(sel.value); np.count = team.count; np.color = TEAM_COLORS[ti]; np.custom = false;
        np.diff = team.diff || 'same';
        teams[ti] = np;
        this.buildFormation();
      });
      head.appendChild(sel);
      const sw = document.createElement('span'); sw.className = 'swatch'; sw.style.background = `linear-gradient(90deg, ${team.primary} 50%, ${team.color} 50%)`; sw.style.borderColor = team.color;
      head.appendChild(sw);
      const cntWrap = document.createElement('label'); cntWrap.className = 'tcount';
      const cntLabel = document.createElement('span'); cntLabel.textContent = '人数'; cntWrap.appendChild(cntLabel);
      const cs = document.createElement('select'); cs.className = 'count-sel';
      for (let n = MIN_MEMBERS; n <= MAX_MEMBERS; n++) cs.add(new Option(`${n}人`, String(n)));
      cs.value = String(team.count);
      cs.addEventListener('change', () => { audio.play('ui'); team.count = +cs.value; this.buildFormation(); });
      cntWrap.appendChild(cs); head.appendChild(cntWrap);
      // チームごとのCPU難易度（「全体と同じ」または5段階から選択）
      const dw = document.createElement('label'); dw.className = 'tdiff';
      dw.title = ti === 0
        ? '自軍の味方CPUの強さ。「全体と同じ」は従来の味方AI（標準相当）、選ぶとその難易度で動きます'
        : 'このチームのCPU難易度。「全体と同じ」は上の全体難易度に追従します';
      const dl = document.createElement('span'); dl.textContent = 'CPU難易度'; dw.appendChild(dl);
      const ds = document.createElement('select'); ds.className = 'diff-sel';
      ds.dataset.team = String(ti); ds.dataset.ally = ti === 0 ? '1' : '0';
      const curDiff = team.diff === 'same' || DIFFICULTY[team.diff] ? team.diff : 'same';
      const overallName = (DIFFICULTY[this.settings.difficulty] || DIFFICULTY.normal).name;
      ds.add(new Option(ti === 0 ? '全体と同じ（味方AI）' : `全体と同じ（${overallName}）`, 'same'));
      for (const k of DIFFICULTY_ORDER) ds.add(new Option(DIFFICULTY[k].name, k));
      ds.value = curDiff;
      ds.addEventListener('change', () => {
        audio.play('ui');
        team.diff = ds.value === 'same' || DIFFICULTY[ds.value] ? ds.value : 'same';
      });
      dw.appendChild(ds); head.appendChild(dw);
      card.appendChild(head);
      team.members.slice(0, team.count).forEach((m, i) => {
        const row = document.createElement('div'); row.className = 'member' + (ti === 0 && i === 0 ? ' me' : '');
        const nm = document.createElement('div'); nm.className = 'mname';
        nm.innerHTML = `<b>${m.name}</b><small>${ti === 0 && i === 0 ? 'あなた' : 'CPU'}・${m.role || ''}</small>`;
        row.appendChild(nm);
        const mkSel = (label, list, dict, key) => {
          const wrap = document.createElement('label'); wrap.className = 'msel';
          wrap.innerHTML = `<span>${label}</span>`;
          const s = document.createElement('select');
          for (const k of list) s.add(new Option(dict[k].name, k));
          s.value = m[key];
          s.addEventListener('change', () => {
            m[key] = s.value; team.custom = true; audio.play('ui');
            if (!sel.querySelector('option[value="custom"]')) sel.add(new Option('カスタム', 'custom'));
            sel.value = 'custom';
            desc.textContent = this._memberDesc(m);
          });
          wrap.appendChild(s); row.appendChild(wrap);
        };
        mkSel('メイン', WEAPON_ORDER, WEAPONS, 'main');
        mkSel('サブ', WEAPON_ORDER, WEAPONS, 'sub');
        // OPT（1枠目）と OPT2（2枠目）。2枠目は「なし」も選べ、もう片方で選んだものは選べない（disabled）
        m.opt2 = resolveOpt2(m);
        const buildOptSel = (label, isSecond) => {
          const wrap = document.createElement('label'); wrap.className = 'msel opt' + (isSecond ? ' opt2' : '');
          wrap.innerHTML = `<span>${label}</span>`;
          const s = document.createElement('select');
          s.dataset.slot = isSecond ? 'opt2' : 'opt';
          if (isSecond) s.add(new Option('なし', ''));
          for (const k of OPTION_ORDER) {
            const op = new Option(OPTIONS[k].name, k);
            if (isSecond ? (k === m.opt) : (!!m.opt2 && k === m.opt2)) op.disabled = true;
            s.add(op);
          }
          s.value = isSecond ? (m.opt2 || '') : m.opt;
          s.addEventListener('change', () => {
            audio.play('ui');
            if (isSecond) m.opt2 = s.value || '';
            else {
              m.opt = s.value;
              if (m.opt2 === m.opt) m.opt2 = '';   // 1枠目と同じになったら2枠目は「なし」へ
            }
            team.custom = true;
            if (!sel.querySelector('option[value="custom"]')) sel.add(new Option('カスタム', 'custom'));
            sel.value = 'custom';
            // もう片方の選択肢を更新（重なるものは disabled、2枠目の値も「なし」へ追従）
            if (opt1Sel && opt2Sel) {
              opt2Sel.value = m.opt2 || '';
              for (const o of opt1Sel.options) o.disabled = !!m.opt2 && o.value === m.opt2;
              for (const o of opt2Sel.options) o.disabled = o.value !== '' && o.value === m.opt;
            }
            desc.textContent = this._memberDesc(m);
          });
          wrap.appendChild(s); row.appendChild(wrap);
          return s;
        };
        const opt1Sel = buildOptSel('OPT', false);
        const opt2Sel = buildOptSel('OPT2', true);
        const desc = document.createElement('div'); desc.className = 'mdesc'; desc.textContent = this._memberDesc(m);
        row.appendChild(desc);
        card.appendChild(row);
      });
      root.appendChild(card);
    });
    const hint = document.createElement('div');
    hint.className = 'teams-hint';
    hint.textContent = 'CPU難易度：「全体と同じ」の敵チームは上の全体難易度に追従します。自軍の味方は「全体と同じ」で従来の味方AI（標準相当）を維持し、選ぶとその難易度で動きます。';
    root.appendChild(hint);
  }

  _buildDiffRow() {
    const row = $('formDiff');
    if (!row) return;
    row.innerHTML = '';
    const label = document.createElement('span'); label.className = 'form-label'; label.textContent = '難易度';
    row.appendChild(label);
    const sel = document.createElement('select');
    sel.id = 'diffSel'; sel.className = 'preset-sel';
    for (const k of DIFFICULTY_ORDER) sel.add(new Option(DIFFICULTY[k].name, k));
    sel.value = DIFFICULTY[this.settings.difficulty] ? this.settings.difficulty : 'normal';
    sel.addEventListener('change', () => { this.setDifficulty(sel.value); audio.play('ui'); });
    row.appendChild(sel);
    const desc = document.createElement('span'); desc.id = 'diffDesc'; desc.className = 'stage-desc';
    desc.textContent = DIFFICULTY[sel.value].desc;
    row.appendChild(desc);
  }

  _buildStageRow() {
    const row = $('formStage');
    if (!row) return;
    row.innerHTML = '';
    const label = document.createElement('span'); label.className = 'form-label'; label.textContent = 'ステージ';
    row.appendChild(label);
    const sel = document.createElement('select');
    sel.id = 'stageSel'; sel.className = 'preset-sel';
    for (const k of STAGE_ORDER) sel.add(new Option(STAGES[k].name, k));
    sel.value = this.setup.stage || 'city_day';
    sel.addEventListener('change', () => { this.setup.stage = sel.value; this._syncStageDesc(); this._buildMapSizeRow(); this._buildCollapseRow(); audio.play('ui'); });
    row.appendChild(sel);
    const desc = document.createElement('span'); desc.id = 'stageDesc'; desc.className = 'stage-desc';
    desc.textContent = STAGES[sel.value].desc;
    row.appendChild(desc);
  }

  _syncStageDesc() {
    const d = $('stageDesc');
    if (d) d.textContent = STAGES[this.setup.stage || 'city_day'].desc;
  }

  // 復活ルール（編成画面）：初期値は復活なし（原作ルール）
  _buildRuleRow() {
    const row = $('formRule');
    if (!row) return;
    if (!this.setup.rule) this.setup.rule = 'none';
    row.innerHTML = '';
    const label = document.createElement('span'); label.className = 'form-label'; label.textContent = '復活ルール';
    row.appendChild(label);
    const sel = document.createElement('select'); sel.id = 'ruleSel'; sel.className = 'preset-sel';
    sel.add(new Option('復活なし（原作ルール）', 'none'));
    sel.add(new Option('復活あり（倒されて6秒後に復活）', 'respawn'));
    sel.value = this.setup.rule;
    const desc = document.createElement('span'); desc.id = 'ruleDesc'; desc.className = 'stage-desc';
    const syncDesc = () => {
      desc.textContent = sel.value === 'respawn'
        ? '倒されても6秒後に復活（復活後2秒は無敵）。全滅終了・生存点はなく、時間切れの得点で決めます。'
        : '倒されたら試合終了まで復帰しません。全滅させると生存点+2。';
    };
    sel.addEventListener('change', () => { this.setup.rule = sel.value; audio.play('ui'); syncDesc(); });
    syncDesc();
    row.appendChild(sel); row.appendChild(desc);
  }

  // 試合時間（編成画面）：3分／5分／8分、初期値は5分
  _buildTimeRow() {
    const row = $('formTime');
    if (!row) return;
    if (![180, 300, 480].includes(+this.setup.matchTime)) this.setup.matchTime = 300;
    row.innerHTML = '';
    const label = document.createElement('span'); label.className = 'form-label'; label.textContent = '試合時間';
    row.appendChild(label);
    const sel = document.createElement('select'); sel.id = 'timeSel'; sel.className = 'preset-sel';
    sel.add(new Option('3分', '180'));
    sel.add(new Option('5分', '300'));
    sel.add(new Option('8分', '480'));
    sel.value = String(this.setup.matchTime);
    const desc = document.createElement('span'); desc.id = 'timeDesc'; desc.className = 'stage-desc';
    desc.textContent = '時間切れの時点の得点で勝敗を決めます（初期値5分）。';
    sel.addEventListener('change', () => { this.setup.matchTime = +sel.value; audio.play('ui'); });
    row.appendChild(sel); row.appendChild(desc);
  }

  // 自分のトリガー構成（おすすめプリセット＋自由編成）
  _buildLoadoutRow() {
    const row = $('myLoadout');
    if (!row) return;
    row.innerHTML = '';
    const me = this.setup.teams[0].members[0];
    const label = document.createElement('span'); label.className = 'form-label'; label.textContent = '自分のトリガー';
    row.appendChild(label);
    const sel = document.createElement('select'); sel.id = 'loadoutPreset'; sel.className = 'preset-sel';
    sel.add(new Option('自由編成（下で選択）', ''));
    for (const p of LOADOUT_PRESETS) sel.add(new Option(p.name, p.key));
    sel.addEventListener('change', () => {
      const p = LOADOUT_PRESETS.find(x => x.key === sel.value);
      if (!p) return;
      me.main = p.main; me.sub = p.sub; me.opt = p.opt; me.opt2 = p.opt2 || '';
      this.setup.teams[0].custom = true;
      audio.play('ui');
      this.buildFormation();
    });
    row.appendChild(sel);
    const now = document.createElement('span'); now.className = 'stage-desc';
    const meO2 = me.opt2 && OPTIONS[me.opt2] ? OPTIONS[me.opt2].name : 'なし';
    now.textContent = `${WEAPONS[me.main].name} ／ ${WEAPONS[me.sub].name} ／ ${OPTIONS[me.opt].name} ／ OPT2：${meO2}`;
    row.appendChild(now);
  }
  _memberDesc(m) {
    const o2 = m.opt2 && OPTIONS[m.opt2] ? m.opt2 : '';
    return `${WEAPONS[m.main].desc} / ${OPTIONS[m.opt].desc}` + (o2 ? ` / OPT2: ${OPTIONS[o2].desc}` : '');
  }

  // 自軍全滅後の選択パネル（観戦／結果まで早送り）
  showWipeChoice() {
    const el = $('wipeChoice');
    if (el) el.classList.add('show');
    this.resetInput();
    this._exitLock();
  }
  hideWipeChoice() {
    const el = $('wipeChoice');
    if (el) el.classList.remove('show');
  }

  // ---------- 結果画面 ----------
  showResult(res, teams) {
    const t = $('resTitle');
    const ranking = res.ranking || null;
    const myRank = ranking ? ranking.find(r => r.team === 0).rank : (res.winner === 0 ? 1 : res.winner === 1 ? 2 : 1);
    const topCount = ranking ? ranking.filter(r => r.rank === 1).length : (res.winner === -1 ? 2 : 1);
    const win = myRank === 1 && topCount === 1;
    const draw = myRank === 1 && topCount > 1;
    t.textContent = win ? '勝利' : draw ? '引き分け' : '敗北';
    t.className = win ? 'win' : draw ? 'draw' : 'lose';
    $('resReason').textContent = `${res.reason}${res.bonus ? `（${teams[res.survivor].name} 生存点+${res.bonus}）` : ''}`;
    const tc = (i) => (teams[i] && (teams[i].color || teams[i].secondary)) || '#fff';
    if (teams.length <= 2) {
      $('resScore').innerHTML = `<span style="color:${tc(0)}">${teams[0].name}</span> <b>${res.score[0]}</b> - <b>${res.score[1]}</b> <span style="color:${tc(1)}">${teams[1].name}</span>`;
    } else {
      const mine = ranking ? ranking.find(r => r.team === 0) : null;
      $('resScore').innerHTML = mine
        ? `<span style="color:${tc(0)}">${teams[0].name}</span> は <b>${mine.rank}位</b>（合計 ${mine.total}点）`
        : `<b>${res.score[0]}</b>`;
    }
    const mvp = res.rows.slice().sort((a, b) => (b.kills * 100 + b.dmg) - (a.kills * 100 + a.dmg))[0];
    $('resMvp').textContent = mvp ? `MVP：${mvp.name}（撃破 ${mvp.kills} ／ 与ダメ ${mvp.dmg}）` : '';
    // 順位表（撃破点・生存点・合計。同点は同順位）
    const rankTable = $('resRank');
    if (rankTable) {
      if (ranking) {
        let rh = '<tr><th>順位</th><th>チーム</th><th>撃破点</th><th>生存点</th><th>合計</th></tr>';
        for (const r of ranking) {
          rh += `<tr class="rk${r.team === 0 ? ' me' : ''}"><td>${r.rank}位</td><td style="color:${r.color}">${r.name}${r.team === 0 ? '（あなた）' : ''}</td><td>${r.kills}</td><td>${r.survival}</td><td><b>${r.total}</b></td></tr>`;
        }
        rankTable.innerHTML = rh;
        rankTable.style.display = '';
      } else { rankTable.innerHTML = ''; rankTable.style.display = 'none'; }
    }
    // 個人成績（順位の良いチーム順 → 撃破 → 与ダメ）
    const rowRank = (r) => (res.ranks ? res.ranks[r.team] : (r.team === 0 ? 1 : 2));
    const rows = res.rows.slice().sort((a, b) => rowRank(a) - rowRank(b) || b.kills - a.kills || b.dmg - a.dmg || a.team - b.team);
    let html = '<tr><th>チーム</th><th>名前</th><th>撃破</th><th>被撃破</th><th>与ダメージ</th><th>状態</th></tr>';
    for (const r of rows) {
      const name = teams[r.team].short || teams[r.team].name;
      html += `<tr class="${r.team === 0 ? 'ally' : 'enemy'}${r.isPlayer ? ' me' : ''}"><td style="color:${r.color || tc(r.team)}">${name}</td><td>${r.name}${r.isPlayer ? '（あなた）' : ''}</td><td>${r.kills}</td><td>${r.deaths}</td><td>${r.dmg}</td><td>${r.alive ? '生存' : '緊急脱出'}</td></tr>`;
    }
    $('resTable').innerHTML = html;
    this._exitLock();
    this.resetInput();
    this.showScreen('result');
  }

  // ---------- タッチ操作 ----------
  // すべての操作は pointerdown で即座に受ける。
  // ・押下フラグは「次の1ステップで必ず1回使われる」まで保持（コマ落ち中でもタップを取りこぼさない）
  // ・指ごとに pointerId を持つので、マルチタッチでも他の指の離しで止まらない
  // ・move / up / cancel は要素ではなく window で受ける。iOS Safari は指が要素の外へ出たときや
  //   画面下端（ホームバー）付近でジェスチャーに奪われたときに setPointerCapture が効かず、
  //   要素へ pointerup が届かないことがある。要素に頼らず window で拾えばそこで必ず解放できる。
  // ・それでも解放イベント自体が来なかった場合に備え、新しい指がスティックに触れたら古い指を
  //   捨てて必ず受け付ける（＝永久に固着しない）。指が全部離れたときも総解放する。
  _bindTouch() {
    const I = this.input;
    const live = () => (this.game && this.game.phase === 'playing') || (this.game && this.game.phase === 'countdown');
    const stickZone = $('stickZone'), base = $('stickBase'), knob = $('stickKnob');
    const look = $('lookZone');
    const R = 62;        // スティックの可動半径（＝表示リングの半径 62px）
    const EDGE = 6;      // 画面端からの余白
    const isTouchPointer = (e) => !(e.pointerType === 'mouse' && !this.isTouch);
    const kick = () => { try { audio.unlock(); } catch { /* ignore */ } };

    // 指の状態はすべてこの関数の中に集約し、resetTouch() 一発で必ず解放できるようにする
    let stickId = null;            // スティックを操作している指
    let sox = 0, soy = 0;          // その指の原点（clientX / clientY）
    const lookPts = new Map();     // 視点ドラッグ中の指: pointerId -> {x,y,x0,y0,t0,tw}
    const holds = [];              // 押している間だけ有効なボタン
    let dragLookId = null;         // 射撃/シールドボタンで視点も動かしている指
    this._lookIds = lookPts;

    const stickVisualOff = () => {
      base.classList.remove('on', 'run');
      knob.style.transform = 'translate(-50%,-50%)';
    };
    const updateLooking = () => { I.looking = lookPts.size > 0 || dragLookId !== null; };

    // すべてのタッチ入力を強制解放（ポーズ・画面遷移・blur・visibilitychange・全指離脱）
    const resetTouch = () => {
      stickId = null;
      I.moveX = 0; I.moveY = 0;
      stickVisualOff();
      lookPts.clear();
      dragLookId = null;
      for (const h of holds) { h.ids.clear(); h.dragId = null; h.el.classList.remove('down'); I[h.key] = false; }
      updateLooking();
    };
    this._resetTouch = resetTouch;

    // リングの表示位置：clientX/Y を stickZone のローカル座標へ直し、画面外へはみ出さないよう寄せる
    const placeStick = (cx, cy) => {
      const zr = stickZone.getBoundingClientRect();
      const x = Math.min(Math.max(cx, R + EDGE), window.innerWidth - R - EDGE);
      const y = Math.min(Math.max(cy, R + EDGE), window.innerHeight - R - EDGE);
      base.style.left = (x - zr.left) + 'px';
      base.style.top = (y - zr.top) + 'px';
    };
    const stickDown = (e) => {
      if (this.layoutEditing) return;
      if (!isTouchPointer(e)) return;
      e.preventDefault();
      // 前の指の pointerup を取りこぼしていても、ここで必ず乗り換えて操作を受け付ける
      stickId = e.pointerId; sox = e.clientX; soy = e.clientY;
      I.moveX = 0; I.moveY = 0;
      placeStick(sox, soy);
      base.classList.add('on'); base.classList.remove('run');
      knob.style.transform = 'translate(-50%,-50%)';
      try { stickZone.setPointerCapture(e.pointerId); } catch { /* iOS で失敗しても window 側で拾う */ }
      kick();
    };
    const stickMove = (e) => {
      if (e.pointerId !== stickId) return;
      if (e.cancelable) e.preventDefault();
      let dx = e.clientX - sox, dy = e.clientY - soy;
      const len = Math.hypot(dx, dy);
      if (len > R) { dx = dx / len * R; dy = dy / len * R; }
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      const n = Math.min(1, len / R);
      const dead = 0.12;
      const mag = n < dead ? 0 : (n - dead) / (1 - dead);
      const ang = Math.atan2(dy, dx);
      I.moveX = Math.cos(ang) * mag; I.moveY = -Math.sin(ang) * mag;
      base.classList.toggle('run', mag > 0.65);
    };
    const stickEnd = (e) => {
      if (e.pointerId !== stickId) return;
      stickId = null; I.moveX = 0; I.moveY = 0;
      stickVisualOff();
    };
    stickZone.addEventListener('pointerdown', stickDown);

    // 視点（スワイプ）＋タップでの射撃（指ごとに原点を持つので2本指で触れても暴れない）
    const lookDown = (e) => {
      if (this.layoutEditing) return;
      if (!isTouchPointer(e)) return;
      if (lookPts.has(e.pointerId)) return;
      e.preventDefault();
      lookPts.set(e.pointerId, {
        x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY,
        // 押していた時間はゲーム内の時計で測る（描画が詰まっても実際に触れていた長さで判定できる）
        t0: this.game ? this.game.time : 0, tw: e.timeStamp,
      });
      updateLooking();
      try { look.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      kick();
    };
    const lookMove = (e) => {
      const p = lookPts.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (this.game) this.game.applyLook(dx * 2.2, dy * 2.2);
    };
    const lookEnd = (e) => {
      const p = lookPts.get(e.pointerId);
      if (!p) return;
      lookPts.delete(e.pointerId);
      updateLooking();
      // ほぼ動かさずにタップ → 射撃（画面のどこを叩いても反応させる）
      const moved = Math.hypot(e.clientX - p.x0, e.clientY - p.y0);
      const held = this.game ? (this.game.time - p.t0) : (e.timeStamp - p.tw) / 1000;
      if (moved < 18 && held < 0.6 && live()) this._tapFire();
    };
    look.addEventListener('pointerdown', lookDown);

    // 押している間だけ有効なボタン（射撃・シールド・しゃがみ）
    const hold = (id, key, dragLook = false) => {
      const el = $(id);
      if (!el) return;
      const h = { el, key, ids: new Set(), dragId: null, dx: 0, dy: 0 };
      holds.push(h);
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (this.layoutEditing) return;
        // 古い指の解放を取りこぼしていても、押し直しで必ず戻せるようにする
        if (h.ids.size && !h.ids.has(e.pointerId)) h.ids.clear();
        h.ids.add(e.pointerId);
        I[key] = true;
        if (key === 'attack') I.attackLatch = true;   // 一瞬のタップでも必ず1発出る
        if (key === 'attack' || key === 'shield') I.aimLatch = true;
        el.classList.add('down');
        try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        if (dragLook && dragLookId === null) {
          dragLookId = h.dragId = e.pointerId; h.dx = e.clientX; h.dy = e.clientY; updateLooking();
        }
        kick();
      });
    };
    const holdMove = (e) => {
      for (const h of holds) {
        if (h.dragId !== e.pointerId) continue;
        const mx = e.clientX - h.dx, my = e.clientY - h.dy; h.dx = e.clientX; h.dy = e.clientY;
        if (this.game) this.game.applyLook(mx * 1.6, my * 1.6);
      }
    };
    const holdEnd = (e) => {
      for (const h of holds) {
        if (!h.ids.delete(e.pointerId)) continue;
        if (!h.ids.size) { I[h.key] = false; h.el.classList.remove('down'); }
        if (h.dragId === e.pointerId) { h.dragId = null; if (dragLookId === e.pointerId) dragLookId = null; updateLooking(); }
      }
    };
    // 1回押すだけのボタン（次のステップで必ず消費される）
    const press = (id, key) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation(); audio.unlock();
        if (this.layoutEditing) return;
        I[key] = true; el.classList.add('down');
        clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('down'), 130);
      });
    };
    hold('bAttack', 'attack', true);
    hold('bShield', 'shield', true);
    hold('bCrouch', 'crouch');
    press('bJump', 'jumpPressed');
    press('bLock', 'lockPressed');
    press('bSwap', 'swapPressed');
    press('bOpt', 'optPressed');
    press('bOpt2', 'opt2Pressed');
    press('bReload', 'reloadPressed');
    press('bDash', 'dashPressed');
    press('bViewTouch', 'viewPressed');
    // エイム（ADS）はタップで ON/OFF。近接武器では無効（updateHUD で非表示）
    const aimBtn = $('bAim');
    if (aimBtn) aimBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); audio.unlock();
      if (this.layoutEditing) return;
      const p = this.game ? this.game.player : null;
      if (p && p.weapon.kind === 'melee') { I.aimToggle = false; return; }
      I.aimToggle = !I.aimToggle;
      aimBtn.classList.toggle('on', I.aimToggle);
      aimBtn.classList.add('down');
      clearTimeout(aimBtn._t); aimBtn._t = setTimeout(() => aimBtn.classList.remove('down'), 130);
    });

    // ---- 要素に届かなかった move / up / cancel を window 側で拾う ----
    // （内部では pointerId を照合するので、要素側と二重に適用されることはない）
    const onAnyMove = (e) => { if (this.layoutEditing) return; if (!isTouchPointer(e)) return; stickMove(e); lookMove(e); holdMove(e); };
    const onAnyEnd = (e) => { if (this.layoutEditing) return; if (!isTouchPointer(e)) return; stickEnd(e); lookEnd(e); holdEnd(e); };
    window.addEventListener('pointermove', onAnyMove, { passive: false });
    window.addEventListener('pointerup', onAnyEnd, true);
    window.addEventListener('pointercancel', onAnyEnd, true);
    window.addEventListener('lostpointercapture', onAnyEnd, true);
    // 指が全部離れたときは、解放イベントをどこかで取りこぼしていてもスティックとボタンを必ず戻す
    const onTouchAllUp = (e) => {
      if (!e.touches || e.touches.length) return;
      if (stickId !== null) { stickId = null; I.moveX = 0; I.moveY = 0; stickVisualOff(); }
      for (const h of holds) {
        if (!h.ids.size) continue;
        h.ids.clear(); h.dragId = null; h.el.classList.remove('down'); I[h.key] = false;
      }
      if (dragLookId !== null) { dragLookId = null; updateLooking(); }
    };
    window.addEventListener('touchend', onTouchAllUp, { passive: true });
    window.addEventListener('touchcancel', onTouchAllUp, { passive: true });
  }

  // タップ射撃：押下を保持して、必ず1回は攻撃として消費されるようにする
  _tapFire() {
    const I = this.input;
    I.attackLatch = true;
    I.aimLatch = true;
  }

  // ---------- キーボード ----------
  _bindKeyboard() {
    const I = this.input;
    const updateMove = () => {
      const k = this.keys;
      const x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      const y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
      const l = Math.hypot(x, y) || 1;
      I.moveX = x / l; I.moveY = y / l;
      I.walk = k.has('AltLeft');
    };
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      audio.unlock();
      if (this.layoutEditing) {
        if (e.code === 'Escape') { e.preventDefault(); this.cancelLayoutEdit(); }
        return;
      }
      this.keys.add(e.code);
      if (!e.repeat) {
        switch (e.code) {
          case 'Space': I.jumpPressed = true; e.preventDefault(); break;
          case 'ShiftLeft': case 'ShiftRight': I.dashPressed = true; break;
          case 'KeyC': I.crouch = !I.crouch; break;
          case 'KeyR': I.reloadPressed = true; break;
          case 'KeyQ': I.swapPressed = true; break;
          case 'KeyE': I.optPressed = true; break;
          case 'KeyG': I.opt2Pressed = true; break;   // オプション2枠目（空いているGキー）
          case 'Tab': I.lockPressed = true; e.preventDefault(); break;
          case 'KeyZ': I.commandPressed = 'gather'; break;
          case 'KeyX': I.commandPressed = 'attack'; break;
          case 'KeyV': I.commandPressed = 'cover'; break;
          case 'KeyT': this.game.toggleView(); break;
          case 'BracketLeft': this.game.cycleWeapon(-1); break;
          case 'BracketRight': this.game.cycleWeapon(1); break;
          case 'KeyF': I.shield = true; break;
          case 'Escape':
            if ($('pause').classList.contains('show')) this.closeSettings();
            else if ($('guide').classList.contains('show')) this.closeGuide();
            else this.openSettings(true);
            break;
          case 'KeyM': $('bMute').click(); break;
          case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5':
          case 'Digit6': case 'Digit7': case 'Digit8': case 'Digit9': case 'Digit0': {
            const idx = (+e.code.slice(5) + 9) % 10; // 1→0 ... 0→9
            I.weaponPressed = WEAPON_ORDER[idx];
            break;
          }
        }
      }
      updateMove();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyF') I.shield = false;
      updateMove();
    });
  }

  // ---------- マウス ----------
  _bindMouse() {
    const canvas = this.game.renderer.domElement;
    const isUI = (el) => !!(el && el.closest && el.closest('button, .screen, #pause, #guide, .mbtn, select, input, .scrollable'));
    document.addEventListener('mousedown', (e) => {
      if (this.layoutEditing) return;
      if (isUI(e.target)) return;
      // タッチから合成されたマウスイベントは無視（タップ射撃と二重になるため）
      if (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents) return;
      audio.unlock();
      const ph = this.game.phase;
      if (ph !== 'playing' && ph !== 'countdown' && ph !== 'result') return;
      if (!document.pointerLockElement && !this.isTouch && !this.lockFailed) {
        // ロック取得のクリックは射撃しない（誤射防止）。ロック不可の環境では通常操作にフォールバック
        this._requestLock();
        return;
      }
      if (e.button === 0) this.input.attack = true;
      else if (e.button === 2) this.input.aim = true;
      else if (e.button === 1) { this.input.lockPressed = true; e.preventDefault(); }
      else if (e.button === 3 || e.button === 4) this.input.shield = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.input.attack = false;
      if (e.button === 2) this.input.aim = false;
      if (e.button === 3 || e.button === 4) this.input.shield = false;
    });
    // 生の移動量（Pointer Lock）
    const raw = 'onpointerrawupdate' in window;
    const onMove = (e) => {
      if (!document.pointerLockElement && !this.lockFailed) return;
      const mx = e.movementX || 0, my = e.movementY || 0;
      if (mx || my) this.game.applyLook(mx, my);
    };
    if (raw) document.addEventListener('pointerrawupdate', onMove, { passive: true });
    else window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      const locked = !!document.pointerLockElement;
      document.body.classList.toggle('locked', locked);
      if (!locked && !this.pausedByUser && !this.game.paused && (this.game.phase === 'playing' || this.game.phase === 'countdown')) {
        // ロック解除（Esc等）はポーズ扱い
        if (!document.pointerLockElement && !this.isTouch) this.openSettings(true);
      }
    });
    document.addEventListener('pointerlockerror', () => { this.lockFailed = true; document.body.classList.add('nolock'); });
  }

  _bindGlobal() {
    window.addEventListener('resize', () => { this.game.resize(); this.checkOrientation(); this._onLayoutResize(); });
    window.addEventListener('orientationchange', () => setTimeout(() => { this.game.resize(); this.checkOrientation(); this._onLayoutResize(); }, 250));
    // スクロール防止はCSS（touch-action）で行う。touchmove の preventDefault は
    // スクロール中に cancelable=false で失敗し、コンソールに警告が出るので使わない
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('dblclick', (e) => e.preventDefault());
    // 画面が隠れた・別アプリへ移った・電話が来た等でタッチの解放が届かなくなるので、入力は総解放する
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.resetInput(); });
    window.addEventListener('blur', () => this.resetInput());
    window.addEventListener('pagehide', () => this.resetInput());
  }

  checkOrientation() {
    const portrait = window.innerHeight > window.innerWidth && this.isTouch;
    $('rotate').classList.toggle('show', portrait);
    if (this.game) this.game.paused = portrait || this.pausedByUser;
    if (portrait) this.resetInput();
  }

  // ---------- 演出 ----------
  bigMessage(main, sub = '', dur = 1.5) {
    $('bigMain').textContent = main; $('bigSub').textContent = sub;
    const el = $('bigMsg'); el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    this._msgT = dur;
  }
  flash(text, dur = 1.0) { const el = $('flash'); el.textContent = text; el.classList.add('show'); this._flashT = dur; }
  hitMarker(blocked, kill, head = false) {
    const el = $('hitmarker');
    // 撃破（赤）＞ シールド（水色）＞ 頭（黄）＞ 通常（白）
    el.className = kill ? 'kill show' : blocked ? 'blocked show' : head ? 'head show' : 'show';
    this._hitT = kill ? 0.5 : 0.25;
  }
  damageFlash(dir, camYaw) {
    this._dmgT = 0.5;
    this._arrowT = 1.0;
    if (dir) {
      const ang = Math.atan2(-dir.x, -dir.z);
      const rel = ang - camYaw;
      const deg = -rel * 180 / Math.PI + 180;
      $('dmgArrow').style.transform = `translate(-50%,-50%) rotate(${deg}deg)`;
      $('dmgArrow').style.opacity = 1;
    }
  }

  // ---------- ダメージ数字・敵HPバー（DOMは使い回し） ----------
  _initCombatFx() {
    const dnRoot = $('dmgNums');
    if (dnRoot && !this._dmgPool) {
      this._dmgPool = [];
      for (let i = 0; i < DMG_NUM_COUNT; i++) {
        const el = document.createElement('div');
        el.className = 'dn';
        el.style.display = 'none';
        dnRoot.appendChild(el);
        this._dmgPool.push({ el, active: false, t: 0, amount: 0, kind: 'normal', target: null, popT: 0, world: new THREE.Vector3() });
      }
    }
    const ehpRoot = $('enemyHpBars');
    if (ehpRoot && !this._ehpPool) {
      this._ehpPool = [];
      for (let i = 0; i < ENEMY_HP_COUNT; i++) {
        const el = document.createElement('div');
        el.className = 'ehp';
        el.style.display = 'none';
        el.innerHTML = '<div class="ehp-top"><span class="ehp-name"></span><span class="ehp-val"></span></div><div class="ehp-bar"><i></i></div>';
        ehpRoot.appendChild(el);
        const bar = el.querySelector('.ehp-bar i');
        this._ehpPool.push({ el, name: el.querySelector('.ehp-name'), val: el.querySelector('.ehp-val'), bar, lastPct: -1 });
      }
    }
    if (!this._enemyHp) this._enemyHp = [];
  }
  _combatFxActive(game) {
    const p = game && game.player;
    return !!(p && !p.dead && game.phase === 'playing' && !game.fastForward && !game.wipeMenuOpen);
  }
  _hideDamageNumbers() {
    if (!this._dmgPool) return;
    for (const e of this._dmgPool) { e.active = false; e.el.style.display = 'none'; }
  }
  _hideEnemyHpBars() {
    this._enemyHp = [];
    if (!this._ehpPool) return;
    for (const p of this._ehpPool) { p.el.style.display = 'none'; p.lastPct = -1; }
  }
  _resetCombatFx() {
    this._hideDamageNumbers();
    this._hideEnemyHpBars();
    this._arrowT = 0;
    const ar = $('dmgArrow'); if (ar) ar.style.opacity = 0;
    const vg = $('dmgVignette'); if (vg) vg.style.opacity = 0;
  }
  // 自分が敵に当てた時のダメージ数字。同じ敵の0.25秒以内は1つに合算する
  damageNumber(target, dmg, blocked, head, point, absorbed = 0) {
    if (this.settings.damageNumbers === false) return;
    const game = this.game;
    if (!this._combatFxActive(game)) return;
    let amt = dmg;
    if (blocked && dmg <= 0.01 && absorbed > 0) amt = absorbed;
    if (!(amt > 0.01)) return;
    let kind = 'normal';
    if (blocked && dmg <= 0.01) kind = 'blocked';
    else if (head) kind = 'head';
    else if (blocked) kind = 'blocked';
    if (target.hp <= 0) kind = 'kill';
    if (!this._dmgPool) this._initCombatFx();
    const pool = this._dmgPool;
    if (!pool || !pool.length) return;
    const mergeMinT = 0.7 - 0.25;
    let e = null;
    for (const it of pool) if (it.active && it.target === target && it.t >= mergeMinT) e = it;
    if (e) {
      e.amount += amt;
      if (DN_RANK[kind] > DN_RANK[e.kind]) e.kind = kind;
      e.t = 0.7;
    } else {
      for (const it of pool) if (!it.active) { e = it; break; }
      if (!e) { let min = 1e9; for (const it of pool) if (it.t < min) { min = it.t; e = it; } }
      e.active = true; e.t = 0.7; e.amount = amt; e.kind = kind; e.target = target;
    }
    e.popT = 0.12;
    if (point) e.world.copy(point); else target.center(e.world);
    e.el.className = 'dn dn-' + e.kind;
    e.el.textContent = fmtDamage(e.amount);
    e.el.style.display = 'block';
  }
  // 自分が当てた敵のHPバーを2.5秒表示（同時に最大3人）
  enemyHpHit(a) {
    if (this.settings.enemyHpBars === false) return;
    const game = this.game;
    if (!this._combatFxActive(game)) return;
    if (!this._ehpPool) this._initCombatFx();
    if (!this._enemyHp) this._enemyHp = [];
    const list = this._enemyHp;
    const i = list.findIndex(x => x.actor === a);
    if (i >= 0) list.splice(i, 1);
    list.push({ actor: a, t: 2.5 });
    while (list.length > ENEMY_HP_COUNT) list.shift();
  }
  _updateCombatFx(game, dt) {
    if (!this._dmgPool) this._initCombatFx();
    const active = this._combatFxActive(game);
    const cam = game.camera;
    const W = window.innerWidth, H = window.innerHeight;

    // ---- ダメージ数字 ----
    const showDn = active && this.settings.damageNumbers !== false;
    if (!showDn) { this._hideDamageNumbers(); }
    else if (this._dmgPool && this._dmgPool.some(e => e.active)) {
      cam.updateMatrixWorld();
      cam.getWorldDirection(_fxDir);
      const cp = cam.position;
      for (const e of this._dmgPool) {
        if (!e.active) continue;
        e.t -= dt;
        if (e.t <= 0) { e.active = false; e.el.style.display = 'none'; continue; }
        const w = e.world;
        if ((w.x - cp.x) * _fxDir.x + (w.y - cp.y) * _fxDir.y + (w.z - cp.z) * _fxDir.z <= 0.05) { e.el.style.display = 'none'; continue; }
        _fxV.set(w.x, w.y + 0.18, w.z).project(cam);
        if (_fxV.z > 1 || _fxV.z < -1 || Math.abs(_fxV.x) > 1.08 || Math.abs(_fxV.y) > 1.08) { e.el.style.display = 'none'; continue; }
        // 真上に出すと照準と敵が隠れるので、ヒットマーカーと敵HPバーの右側へずらす
        const sx = (_fxV.x + 1) / 2 * W + 44, sy = (1 - _fxV.y) / 2 * H;
        const age = 0.7 - e.t;
        const rise = 34 * (age / 0.7);
        const fade = e.t < 0.25 ? Math.max(0, e.t / 0.25) : 1;
        if (e.popT > 0) e.popT -= dt;
        const pop = e.popT > 0 ? 1 + 0.35 * (e.popT / 0.12) : 1;
        e.el.style.display = 'block';
        e.el.style.opacity = fade.toFixed(2);
        e.el.style.transform = `translate3d(${sx.toFixed(1)}px,${(sy - rise).toFixed(1)}px,0) translate(0,-50%) scale(${pop.toFixed(2)})`;
      }
    }

    // ---- 敵HPバー ----
    const list = this._enemyHp || [];
    const showHp = active && this.settings.enemyHpBars !== false;
    if (!showHp) { if (!active) this._enemyHp = []; this._hideEnemyHpBars(); return; }
    if (!this._ehpPool) return;
    for (let i = list.length - 1; i >= 0; i--) {
      const x = list[i];
      x.t -= dt;
      if (x.t <= 0 || x.actor.dead) list.splice(i, 1);
    }
    if (list.length) { cam.updateMatrixWorld(); cam.getWorldDirection(_fxDir); }
    const cp = cam.position;
    for (let i = 0; i < this._ehpPool.length; i++) {
      const el = this._ehpPool[i], ent = list[i];
      if (!ent) { el.el.style.display = 'none'; continue; }
      const a = ent.actor;
      // 壁の向こうの敵には出さない（カメラからの視線で遮蔽を確認）
      _fxV.set(a.pos.x, a.pos.y + 1.2, a.pos.z);
      const dot = (_fxV.x - cp.x) * _fxDir.x + (_fxV.y - cp.y) * _fxDir.y + (_fxV.z - cp.z) * _fxDir.z;
      const los = dot > 0.2 && game.city.lineOfSight(cp, _fxV);
      if (!los) { el.el.style.display = 'none'; continue; }
      _fxV.set(a.pos.x, a.pos.y + 2.12, a.pos.z).project(cam);
      if (_fxV.z > 1 || _fxV.z < -1 || Math.abs(_fxV.x) > 1.05 || Math.abs(_fxV.y) > 1.05) { el.el.style.display = 'none'; continue; }
      const sx = (_fxV.x + 1) / 2 * W, sy = (1 - _fxV.y) / 2 * H;
      el.el.style.display = 'block';
      el.el.style.transform = `translate3d(${sx.toFixed(1)}px,${sy.toFixed(1)}px,0) translate(-50%,-100%)`;
      const nm = String(a.name || '').split(' ')[0];
      if (el.name.textContent !== nm) el.name.textContent = nm;
      const hpV = String(Math.ceil(Math.max(0, a.hp)));
      if (el.val.textContent !== hpV) el.val.textContent = hpV;
      const pct = Math.round(Math.max(0, Math.min(100, a.hp / BODY.hp * 100)));
      if (el.lastPct !== pct) { el.lastPct = pct; el.bar.style.width = pct + '%'; }
    }
  }
  killFeed(killer, victim, kTeam, vTeam, note = '緊急脱出') {
    const el = document.createElement('div');
    el.className = 'kf';
    const teams = this.game && this.game.teams;
    const col = (t) => (t >= 0 && teams && teams[t] ? teams[t].color : '#cfd8e6');
    el.innerHTML = `<span style="color:${col(kTeam)}">${killer}</span> <i>▶</i> <span style="color:${col(vTeam)}">${victim}</span> <small>${note}</small>`;
    const kf = $('killfeed'); kf.prepend(el);
    while (kf.children.length > 5) kf.lastChild.remove();
    setTimeout(() => el.classList.add('fade'), 5000);
    setTimeout(() => el.remove(), 6000);
  }

  // 左の一覧：自軍は1人ずつHP、敵はチームごとに1行にまとめ残り人数を点で出す
  _buildTeamList(game) {
    const tl = $('teamList'); tl.innerHTML = '';
    this._allyRows = []; this._enemyRows = [];
    const allyColor = game.teams[0] ? game.teams[0].color : '#4fb0ff';
    for (const a of game.actors) {
      if (a.team !== 0) continue;
      const row = document.createElement('div');
      row.className = 'tl ally' + (a.isPlayer ? ' me' : '');
      row.style.borderLeftColor = allyColor;
      row.innerHTML = `<span class="tn">${a.isPlayer ? 'あなた' : a.name}</span><span class="tw">${WEAPONS[a.loadout.main].short}</span><span class="tb"><i></i></span>`;
      const bar = row.querySelector('.tb i');
      if (bar) bar.style.background = allyColor;
      tl.appendChild(row);
      this._allyRows.push({ a, row, bar: row.querySelector('.tb i'), last: -1 });
    }
    for (let t = 1; t < game.teams.length; t++) {
      const T = game.teams[t];
      const mem = game.actors.filter(a => a.team === t);
      const row = document.createElement('div');
      row.className = 'tl enemy team';
      row.dataset.team = String(t);
      row.style.borderLeftColor = T.color;
      row.innerHTML = `<span class="tn" style="color:${T.color}">${T.short || T.name}</span><span class="tdots">${mem.map(() => '<i class="dot"></i>').join('')}</span>`;
      tl.appendChild(row);
      this._enemyRows.push({ team: t, row, dots: [...row.querySelectorAll('.dot')], actors: mem, last: '' });
    }
  }

  // ---------- ミニマップ ----------
  _buildMinimapBase() {
    const S = 1024, city = this.game.city;
    const WH = city.worldHalf || WORLD_HALF;
    const W = WH === WORLD_HALF ? 260 : WH * 2 + 8; // 市街地は 296m+余白、河川敷は従来の260m幅
    this.mmHalf = W / 2;
    const c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d');
    const P = (v) => (v + W / 2) / W * S;
    g.fillStyle = '#10141c'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#1e2532';
    const midsList = city.layout === 'river' ? [-80, -40, 0, 40, 80] : MIDS;
    for (const cx of midsList) for (const cz of midsList) g.fillRect(P(cx - 15), P(cz - 15), 30 / W * S, 30 / W * S);
    // 外周区画の用途を色分け（公園=緑、立体駐車場=青灰、学校=黄土、住宅地=茶、路地=紫）
    if (city.zones && city.zones.length) {
      const zc = { park: 'rgba(64,128,72,0.55)', parking: 'rgba(84,104,130,0.55)', school: 'rgba(168,142,84,0.5)', residential: 'rgba(132,102,78,0.45)', alley: 'rgba(112,84,132,0.45)' };
      for (const z of city.zones) {
        g.fillStyle = zc[z.type] || 'rgba(80,90,110,0.4)';
        g.fillRect(P(z.cx - 15), P(z.cz - 15), 30 / W * S, 30 / W * S);
      }
    }
    g.strokeStyle = '#3b4658'; g.lineWidth = 2;
    g.strokeRect(P(-WH), P(-WH), WH * 2 / W * S, WH * 2 / W * S);
    if (city.layout === 'mall') {
      // 市街地D（モール）：リング道路・モール外形・吹き抜け・外の低いビル
      g.fillStyle = '#262b32';
      g.fillRect(P(-70), P(29), 140 / W * S, 8 / W * S); g.fillRect(P(-70), P(-37), 140 / W * S, 8 / W * S);
      g.fillRect(P(44), P(-70), 8 / W * S, 140 / W * S); g.fillRect(P(-52), P(-70), 8 / W * S, 140 / W * S);
      for (const b of city.buildings) {
        if (b.mall) continue;
        g.fillStyle = '#3a4456'; g.fillRect(P(b.x0), P(b.z0), b.w / W * S, b.d / W * S);
        g.strokeStyle = '#6d7f9c'; g.lineWidth = 1.5; g.strokeRect(P(b.x0), P(b.z0), b.w / W * S, b.d / W * S);
      }
      // モール本体（店ブロック）
      g.fillStyle = '#3d4a5e'; g.fillRect(P(-40), P(-25), 80 / W * S, 50 / W * S);
      g.fillStyle = '#556277';
      for (const r of [[18, -24.4, 39.4, 24.4], [-39.4, -24.4, -18, 24.4], [-18, 15, 18, 24.4], [-18, -24.4, 18, -15]]) {
        g.fillRect(P(r[0]), P(r[1]), (r[2] - r[0]) / W * S, (r[3] - r[1]) / W * S);
      }
      g.strokeStyle = '#9fb3d4'; g.lineWidth = 2.5; g.strokeRect(P(-40), P(-25), 80 / W * S, 50 / W * S);
      // 吹き抜け
      g.fillStyle = '#16202c'; g.fillRect(P(-10), P(-7), 20 / W * S, 14 / W * S);
      g.strokeStyle = '#5c718f'; g.lineWidth = 1.5; g.strokeRect(P(-10), P(-7), 20 / W * S, 14 / W * S);
      g.fillStyle = '#c8d4ea'; g.font = 'bold 20px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('MALL', P(0), P(0));
      // 出入口（4方向）
      g.fillStyle = '#7dffb0';
      for (const [ex, ez, ew, eh] of [[-3.2, 24.4, 6.4, 1.4], [-3.2, -25.8, 6.4, 1.4], [39.4, -3.2, 1.4, 6.4], [-40.8, -3.2, 1.4, 6.4]]) g.fillRect(P(ex), P(ez), ew / W * S, eh / W * S);
      this.mmBase = c; this.mmScale = S / W;
      const mm = $('minimap');
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      mm.width = mm.clientWidth * dpr || 300; mm.height = mm.clientHeight * dpr || 300;
      this.mmCtx = mm.getContext('2d');
      return;
    }
    for (const b of city.buildings) {
      g.fillStyle = '#3a4456'; g.fillRect(P(b.x0), P(b.z0), b.w / W * S, b.d / W * S);
      g.fillStyle = '#4b5870'; g.fillRect(P(b.x0) + 3, P(b.z0) + 3, b.w / W * S - 6, b.d / W * S - 6);
      g.strokeStyle = '#9fb3d4'; g.lineWidth = 2.5; g.strokeRect(P(b.x0), P(b.z0), b.w / W * S, b.d / W * S);
      g.fillStyle = '#7dffb0';
      g.beginPath(); g.arc(P(b.doorPos.x), P(b.doorPos.z), 4, 0, 7); g.fill();
      g.fillStyle = '#c8d4ea'; g.font = 'bold 18px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(b.floors + 'F', P(b.cx), P(b.cz));
    }
    g.strokeStyle = '#5e6b80'; g.beginPath(); g.arc(P(0), P(0), 11 / W * S, 0, 7); g.stroke();
    this.mmBase = c; this.mmScale = S / W;
    const mm = $('minimap');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    mm.width = mm.clientWidth * dpr || 300; mm.height = mm.clientHeight * dpr || 300;
    this.mmCtx = mm.getContext('2d');
  }

  _drawMinimap(game) {
    const ctx = this.mmCtx, mm = ctx.canvas, W = mm.width, H = mm.height;
    if (!this._mmA) { this._mmA = new THREE.Vector3(); this._mmB = new THREE.Vector3(); }
    const p = game.player && !game.player.dead ? game.player : (game.spectate || game.player);
    if (!p) return;
    const city = game.city;
    const playH = city.playHalf != null ? city.playHalf : city.worldHalf;
    const limited = city.layout === 'city' && city.worldHalf && playH < city.worldHalf - 0.01;
    // 狭い・ふつう：戦場の範囲がミニマップに収まるように拡大／縮小して表示する（広いは今までどおり75m）
    const range = limited ? Math.max(20, playH * 1.06) : 75;
    const k = (W / 2) / range;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 1, 0, 7); ctx.clip();
    ctx.fillStyle = '#0b0e14'; ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    ctx.rotate(game.camYaw);
    ctx.scale(k / this.mmScale, k / this.mmScale);
    const mh = this.mmHalf != null ? this.mmHalf : 130;
    ctx.translate(-(p.pos.x + mh) * this.mmScale, -(p.pos.z + mh) * this.mmScale);
    ctx.drawImage(this.mmBase, 0, 0);
    // 崩れ落ちた建物は、ミニマップの印を「がれき」に変える（建物の四角と階数を上書き）
    if (city.collapseBuildings && city.collapseBuildings.length) {
      const ms = this.mmScale;
      for (const b of city.collapseBuildings) {
        if (b.collapse.state !== 'rubble') continue;
        const px0 = (b.x0 + mh) * ms, pz0 = (b.z0 + mh) * ms, pw = (b.x1 - b.x0) * ms, pd = (b.z1 - b.z0) * ms;
        ctx.fillStyle = '#262c36';
        ctx.fillRect(px0 - 3, pz0 - 3, pw + 6, pd + 6);
        // がれきの山（不規則な影＋山の盛り上がり）
        const cxr = px0 + pw / 2, czr = pz0 + pd / 2, R = Math.max(8, Math.min(pw, pd) * 0.48);
        ctx.fillStyle = '#8a7862'; ctx.strokeStyle = '#e0d0ae'; ctx.lineWidth = Math.max(1.5, R * 0.09);
        ctx.beginPath();
        const n = 9;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const rad = R * (0.72 + 0.34 * Math.abs(Math.sin(i * 2.3 + b.id * 1.7)));
          const x = cxr + Math.cos(a) * rad * 1.08, z = czr + Math.sin(a) * rad * 0.92;
          i ? ctx.lineTo(x, z) : ctx.moveTo(x, z);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#b8a688';
        ctx.beginPath(); ctx.moveTo(cxr, czr - R * 0.62); ctx.lineTo(cxr + R * 0.52, czr + R * 0.38); ctx.lineTo(cxr - R * 0.52, czr + R * 0.38); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#5d5142';
        for (let i = 0; i < 4; i++) { const a = i * 1.7 + b.id; const x = cxr + Math.cos(a) * R * 0.5, z = czr + Math.sin(a) * R * 0.42; ctx.fillRect(x - R * 0.12, z - R * 0.1, R * 0.24, R * 0.2); }
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const cy = Math.cos(game.camYaw), sy = Math.sin(game.camYaw);
    const toMM = (x, z) => { const dx = (x - p.pos.x) * k, dz = (z - p.pos.z) * k; return [W / 2 + dx * cy - dz * sy, H / 2 + dx * sy + dz * cy]; };
    const pb = game.city.buildingAt(p.pos.x, p.pos.y, p.pos.z);
    if (pb) {
      ctx.strokeStyle = '#ffd36a'; ctx.lineWidth = 2 * (W / 150);
      ctx.beginPath();
      [[pb.x0, pb.z0], [pb.x1, pb.z0], [pb.x1, pb.z1], [pb.x0, pb.z1]].forEach(([x, z], i) => { const [sx, sz] = toMM(x, z); i ? ctx.lineTo(sx, sz) : ctx.moveTo(sx, sz); });
      ctx.closePath(); ctx.stroke();
    }
    const u = W / 150;
    // 狭い・ふつう：戦場の境界線を引く（広いは今までどおり世界の外枠だけ）
    if (limited) {
      ctx.save();
      ctx.strokeStyle = 'rgba(120,210,255,0.95)'; ctx.lineWidth = 2.8 * u;
      ctx.setLineDash([7 * u, 4 * u]);
      ctx.beginPath();
      [[-playH, -playH], [playH, -playH], [playH, playH], [-playH, playH]].forEach(([bx, bz], i) => { const [sx, sz] = toMM(bx, bz); i ? ctx.lineTo(sx, sz) : ctx.moveTo(sx, sz); });
      ctx.closePath(); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    // レーダー捕捉範囲（残り90秒からは広域化：effectiveRadarRange）
    const radar = game.effectiveRadarRange ? game.effectiveRadarRange() : (game.radarRange || 70);
    if (radar * k < W / 2 - 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(120,200,255,0.28)'; ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 5]);
      ctx.beginPath(); ctx.arc(W / 2, H / 2, radar * k, 0, 7); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(120,200,255,0.18)';
    ctx.beginPath(); ctx.moveTo(W / 2, H / 2); ctx.arc(W / 2, H / 2, 40 * u, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); ctx.closePath(); ctx.fill();
    // 味方を先に把握できるよう、敵→味方の順に描く（味方が埋もれない）
    const order = game.actors.slice().sort((a, b) => (a.team === 0 ? 1 : 0) - (b.team === 0 ? 1 : 0));
    const sinceTransfer = game.time - (game._transferDoneTime === undefined ? -99 : game._transferDoneTime);
    const teamCol = (t) => (game.teams && game.teams[t] && game.teams[t].color) || (t === 0 ? '#4fb0ff' : '#ff5a5a');
    for (const a of order) {
      if (a.dead) continue;
      const enemy = a.team !== 0;
      const dist = Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z);
      // 敵はレーダー捕捉範囲内のみ表示。バッグワーム中は映らない。味方は常に表示
      const onRadar = !enemy || (!a.bagworm && dist <= radar);
      if (!onRadar) continue;
      const spotted = enemy ? game.city.lineOfSight(p.eye(this._mmA), a.center(this._mmB)) : true;
      ctx.globalAlpha = enemy && !spotted ? 0.55 : 1;
      const [x, z] = toMM(a.pos.x, a.pos.z);
      const indoor = !!game.city.buildingAt(a.pos.x, a.pos.y, a.pos.z);
      if (a.isPlayer) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.moveTo(x, z - 7 * u); ctx.lineTo(x + 5 * u, z + 5 * u); ctx.lineTo(x, z + 2.5 * u); ctx.lineTo(x - 5 * u, z + 5 * u); ctx.closePath(); ctx.fill();
      } else if (enemy) {
        // 敵チームはチーム色で描く（4色で見分け）
        ctx.fillStyle = teamCol(a.team);
        ctx.beginPath(); ctx.arc(x, z, 4.2 * u, 0, 7); ctx.fill();
        const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw);
        const [x2, z2] = toMM(a.pos.x + fx * 6, a.pos.z + fz * 6);
        ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1.5 * u; ctx.beginPath(); ctx.moveTo(x, z); ctx.lineTo(x2, z2); ctx.stroke();
      } else {
        // 味方（自軍＝青）：チーム色＋白縁取り＋大きめで一目で分かる。転送完了直後は波紋を出す
        ctx.fillStyle = teamCol(0);
        ctx.beginPath(); ctx.arc(x, z, 5.2 * u, 0, 7); ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6 * u; ctx.stroke();
        const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw);
        const [x2, z2] = toMM(a.pos.x + fx * 7, a.pos.z + fz * 7);
        ctx.strokeStyle = teamCol(0); ctx.lineWidth = 1.8 * u; ctx.beginPath(); ctx.moveTo(x, z); ctx.lineTo(x2, z2); ctx.stroke();
        if (sinceTransfer >= 0 && sinceTransfer < 5) {
          const kk = (sinceTransfer % 1.2) / 1.2;
          ctx.strokeStyle = `rgba(120,220,255,${((1 - kk) * 0.9).toFixed(3)})`;
          ctx.lineWidth = 1.5 * u;
          ctx.beginPath(); ctx.arc(x, z, (6 + kk * 12) * u, 0, 7); ctx.stroke();
        }
      }
      if (indoor) {
        ctx.strokeStyle = '#ffd36a'; ctx.lineWidth = 1.2 * u; ctx.beginPath(); ctx.arc(x, z, 6.5 * u, 0, 7); ctx.stroke();
        const bb = game.city.buildingAt(a.pos.x, a.pos.y, a.pos.z);
        const fl = Math.floor((a.pos.y + 0.5) / FLOOR_H);
        ctx.fillStyle = '#ffd36a'; ctx.font = `bold ${8 * u}px sans-serif`; ctx.fillText(bb.mall ? (fl >= 3 ? 'R' : (fl + 1) + 'F') : (fl >= bb.floors ? 'R' : (fl + 1) + 'F'), x + 6 * u, z - 5 * u);
      }
      // モール：自分と階が違う相手にはレーダーで上▲・下▼を出す
      if (game.city.layout === 'mall' && !a.isPlayer) {
        const dy = a.pos.y - p.pos.y;
        if (dy > 1.6 || dy < -1.6) {
          const up = dy > 0; const ty = z + (up ? -11 : 11) * u;
          ctx.fillStyle = a.team === 0 ? teamCol(0) : teamCol(a.team);
          ctx.strokeStyle = '#0b0e14'; ctx.lineWidth = 1.4 * u;
          ctx.beginPath();
          if (up) { ctx.moveTo(x, ty - 4.5 * u); ctx.lineTo(x + 4.5 * u, ty + 3.5 * u); ctx.lineTo(x - 4.5 * u, ty + 3.5 * u); }
          else { ctx.moveTo(x, ty + 4.5 * u); ctx.lineTo(x + 4.5 * u, ty - 3.5 * u); ctx.lineTo(x - 4.5 * u, ty - 3.5 * u); }
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      }
      if (game.player && game.player.lockTarget === a) { ctx.strokeStyle = '#ffdd33'; ctx.lineWidth = 2 * u; ctx.strokeRect(x - 7 * u, z - 7 * u, 14 * u, 14 * u); }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(160,200,255,0.6)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 1, 0, 7); ctx.stroke();
    const nx = W / 2 + Math.sin(-game.camYaw) * (W / 2 - 9 * u), nz = H / 2 - Math.cos(-game.camYaw) * (W / 2 - 9 * u);
    ctx.fillStyle = '#ffcf5a'; ctx.font = `bold ${9 * u}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('N', nx, nz);
  }

  // ---------- HUD 更新 ----------
  _set(id, prop, val) {
    const key = id + prop;
    if (this._cache[key] === val) return;
    this._cache[key] = val;
    const el = $(id);
    if (prop === 'text') el.textContent = val; else if (prop === 'html') el.innerHTML = val; else if (prop === 'width') el.style.width = val;
    else if (prop === 'class') {
      // 保存した配置（lay）と編集中の印（sel・ov）は残す。消えると、保存した位置からボタン半分ほどずれる
      const keep = ['lay', 'sel', 'ov'].filter(c => el.classList.contains(c));
      el.className = keep.length ? val + ' ' + keep.join(' ') : val;
    } else if (prop === 'opacity') el.style.opacity = val;
  }

  // OPT2（2枠目）を出してよいか：試合中はプレイヤーの編成、試合前は編成画面の自分の枠（1人目）
  _opt2Visible() {
    const p = this.game && this.game.player;
    if (p && !p.dead) return !!p.loadout.opt2;
    const me = this.setup && this.setup.teams && this.setup.teams[0] && this.setup.teams[0].members && this.setup.teams[0].members[0];
    return !!(me && me.opt2);
  }
  _syncOpt2Btn() {
    const show = this._opt2Visible();
    const b = $('bOpt2');
    const appeared = !!b && show && b.classList.contains('hide');
    if (b) b.classList.toggle('hide', !show);
    const w = $('wOpt2'); if (w) w.classList.toggle('hide', !show);
    document.body.classList.toggle('has-opt2', show);   // 2枠目がある時だけ、狭い画面でもOPT/OPT2表示を出す
    if (this._cache) { delete this._cache['bOpt2class']; delete this._cache['wOpt2class']; }
    // 表示された時に、保存した配置のボタンと重ならない所へずらす（隠れている間は大きさが測れないため）
    if (appeared && !this.layoutEditing) this._applyLayout();
  }

  updateHUD(game, dt) {
    const p = game.player;
    const hud = $('hud');
    const fpsOn = game.viewMode === 'fps' && p && !p.dead;
    const scopeOn = fpsOn && p.ads && p.weapon.kind === 'sniper' && !p.shieldOn;
    hud.classList.toggle('fps', !!fpsOn);
    hud.classList.toggle('fps-scope', !!scopeOn);
    hud.classList.toggle('fps-shield', !!(fpsOn && p.shieldOn));
    // レイガストの盾：軽減中は緑に光り、受け止めた瞬間は強く白緑に光る
    const rgShield = !!(fpsOn && p.shieldOn && p.weapon.key === 'raygust');
    hud.classList.toggle('fps-shield-raygust', rgShield);
    hud.classList.toggle('fps-shield-glow', !!(rgShield && (p.shieldFlashT || 0) > 0));
    // ベイルアウト後：自分のHP・弾数・操作ボタンは隠す（観戦中・復活待機中含む。復活またはリザルトで自動的に戻る）
    const deadNow = !!(p && p.dead);
    hud.classList.toggle('dead', deadNow);
    const sa = deadNow ? game.spectate : null;
    // 「ベイルアウト」などの大きな文字が出ている間は、重なるので出さない
    const showSpec = !!(sa && !sa.dead && game.phase === 'playing' && !game.fastForward && !game.wipeMenuOpen && !(this._msgT > 0));
    this._set('spectateBar', 'class', showSpec ? 'show' : '');
    if (showSpec) {
      this._set('spectateName', 'text', `観戦中：${sa.name}隊員`);
      let sub = '';
      if (game.ruleOptions && game.ruleOptions.respawn) sub = p.respawnT > 0 ? `復活まで ${Math.ceil(p.respawnT)}秒` : '';
      else { const tm = game.teams && game.teams[sa.team]; sub = tm ? `${tm.name}` : ''; }
      this._set('spectateSub', 'text', sub);
    }
    const t = Math.ceil(game.matchTime);
    this._set('timer', 'text', `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
    this._set('timer', 'class', t <= 30 ? 'warn' : '');
    this._set('scoreA', 'text', String(game.score[0])); this._set('scoreB', 'text', String(game.score[1]));
    if (this._scoreChips) for (let t = 0; t < this._scoreChips.length; t++) {
      const v = String(game.score[t] != null ? game.score[t] : 0);
      if (this._scoreChips[t].textContent !== v) this._scoreChips[t].textContent = v;
    }
    if (p) {
      this._set('hpBar', 'width', Math.max(0, p.hp / BODY.hp * 100).toFixed(1) + '%');
      this._set('hpText', 'text', String(Math.ceil(p.hp)));
      this._set('trionBar', 'width', Math.max(0, p.trion / BODY.trion * 100).toFixed(1) + '%');
      this._set('trionText', 'text', String(Math.floor(p.trion)));
      this._set('shieldBar', 'width', Math.max(0, p.shieldHP / BODY.shieldHP * 100).toFixed(1) + '%');
      const wm = WEAPONS[p.loadout.main], ws = WEAPONS[p.loadout.sub], op = OPTIONS[p.loadout.opt];
      const op2 = p.loadout.opt2 && OPTIONS[p.loadout.opt2] ? OPTIONS[p.loadout.opt2] : null;
      this._set('wMain', 'html', `<small>MAIN</small>${wm.name}`); this._set('wSub', 'html', `<small>SUB</small>${ws.name}`);
      this._set('wMain', 'class', 'wslot' + (p.slot === 'main' ? ' active' : ''));
      this._set('wSub', 'class', 'wslot' + (p.slot === 'sub' ? ' active' : ''));
      const optOn = (o) => !!o && ((o.key === 'bagworm' && p.bagworm) || (o.key === 'chameleon' && p.chameleon));
      const optCdShown = (o, cd) => !!o && cd > 0 && o.key !== 'bagworm' && o.key !== 'chameleon';
      const optStateOf = (o, cd) => o.key === 'bagworm' ? (p.bagworm ? ' ON' : '') : o.key === 'chameleon' ? (p.chameleon ? ' ON' : '') : cd > 0 ? ` ${cd.toFixed(1)}` : '';
      const optState = optStateOf(op, p.optCd);
      const optActive = optOn(op);
      this._set('wOpt', 'html', `<small>OPT</small>${op.name}${optState}`);
      this._set('wOpt', 'class', 'wslot opt' + (optActive ? ' active' : '') + (optCdShown(op, p.optCd) ? ' cd' : ''));
      this._set('bSwapLabel', 'text', p.slot === 'main' ? ws.short : wm.short);
      this._set('bOptLabel', 'text', op.short);
      this._set('bAttackLabel', 'text', p.weapon.kind === 'melee' ? (p.weapon.wave ? '旋空斬' : '斬撃') : p.weapon.kind === 'sniper' ? '狙撃' : '射撃');
      this._set('bOpt', 'class', 'btn' + (optCdShown(op, p.optCd) ? ' cd' : '') + (optActive ? ' on' : ''));
      // 2枠目（OPT2）：opt2 が「なし」の時は出さない
      const hasOpt2 = !!op2;
      if (hasOpt2) {
        this._set('wOpt2', 'html', `<small>OPT2</small>${op2.name}${optStateOf(op2, p.optCd2)}`);
        this._set('bOpt2Label', 'text', op2.short);
      }
      this._set('wOpt2', 'class', 'wslot opt' + (hasOpt2 ? '' : ' hide') + (hasOpt2 && optOn(op2) ? ' active' : '') + (hasOpt2 && optCdShown(op2, p.optCd2) ? ' cd' : ''));
      this._set('bOpt2', 'class', 'btn' + (hasOpt2 ? '' : ' hide') + (hasOpt2 && optCdShown(op2, p.optCd2) ? ' cd' : '') + (hasOpt2 && optOn(op2) ? ' on' : ''));
      if (document.body.classList.contains('has-opt2') !== hasOpt2) { document.body.classList.toggle('has-opt2', hasOpt2); if (hasOpt2 && !this.layoutEditing) this._applyLayout(); }
      this._set('bLock', 'class', 'btn' + (p.lockTarget ? ' on' : ''));
      this._set('bCrouch', 'class', 'btn' + (p.crouch ? ' on' : ''));
      // エイムボタン：近接武器では隠す。タップでON/OFF
      const meleeNow = p.weapon.kind === 'melee';
      if (meleeNow && this.input.aimToggle) this.input.aimToggle = false;
      this._set('bAim', 'class', 'btn' + (this.input.aimToggle || this.input.aim ? ' on' : '') + (meleeNow ? ' hide' : ''));
      this._set('bAimLabel', 'text', (this.input.aimToggle || this.input.aim) ? 'ON' : 'OFF');
      this._set('crosshair', 'class', (p.weapon.kind === 'melee' ? 'melee' : p.weapon.kind === 'sniper' ? 'sniper' : '') + (p.ads ? ' ads' : ''));
      // 弾薬
      const w = p.weapon;
      if (w.mag) {
        const now = p.mag[p.weaponKey] !== undefined ? p.mag[p.weaponKey] : w.mag;
        this._set('ammoBox', 'class', now <= Math.ceil(w.mag * 0.25) ? 'low' : '');
        this._set('ammoNow', 'text', String(now));
        this._set('ammoMax', 'text', String(w.mag));
      } else {
        this._set('ammoNow', 'text', '∞');
        this._set('ammoMax', 'text', '');
        this._set('ammoBox', 'class', 'melee');
      }
      const rb = $('reloadBar');
      if (p.reloadT > 0) {
        rb.classList.add('on');
        rb.firstElementChild.style.width = ((1 - p.reloadT / p.reloadDur) * 100).toFixed(0) + '%';
      } else rb.classList.remove('on');
      const status = [];
      if (p.invulnT > 0) status.push(`無敵 ${p.invulnT.toFixed(1)}s`);
      if (p.leaking) status.push('トリオン漏れ');
      if (p.slowT > 0) status.push('ワイヤー減速');
      if (p.weightT > 0) status.push('鉛弾 重量');
      if (p.bagworm) status.push('バッグワーム');
      if (p.chameleon) status.push('カメレオン');
      if (p.shieldOn) status.push('シールド');
      if (p.crouch) status.push('しゃがみ');
      if (p.ads) status.push('エイム');
      if (game.viewMode === 'fps') status.push('FPS');
      const b = game.city.buildingAt(p.pos.x, p.pos.y, p.pos.z);
      if (b) { const fl = Math.floor((p.pos.y + 0.5) / FLOOR_H); status.push(fl >= b.floors ? '屋上' : `屋内 ${fl + 1}F`); }
      this._set('statusTags', 'text', status.join('　'));
    }
    if (this._allyRows) for (const r of this._allyRows) {
      // HPバーは最大HPに対する割合（HPの上限が変わっても崩れない）
      const hp = r.a.dead ? 0 : Math.max(0, Math.min(100, Math.ceil(r.a.hp / BODY.hp * 100)));
      if (hp !== r.last) {
        r.last = hp;
        r.bar.style.width = hp + '%';
        r.row.classList.toggle('dead', r.a.dead);
      }
    }
    // 敵チーム行：生存メンバーを点で表示（倒されたら消灯）
    if (this._enemyRows) for (const r of this._enemyRows) {
      let sig = '';
      for (const a of r.actors) sig += a.dead ? '0' : '1';
      if (sig !== r.last) {
        r.last = sig;
        const col = (game.teams[r.team] && game.teams[r.team].color) || '#ff5a5a';
        r.dots.forEach((d, i) => {
          const on = !r.actors[i].dead;
          d.classList.toggle('on', on);
          d.style.background = on ? col : 'transparent';
          d.style.borderColor = col;
          d.style.color = col;
          d.style.opacity = on ? '1' : '0.45';
        });
        r.row.classList.toggle('all-dead', r.actors.every(a => a.dead));
      }
    }
    const lb = $('lockBox');
    if (p && p.lockTarget && !p.lockTarget.dead) {
      game.camera.updateMatrixWorld();
      if (!this._hv) this._hv = new THREE.Vector3();
      const v = p.lockTarget.center(this._hv).project(game.camera);
      if (v.z < 1) {
        lb.style.display = 'block';
        lb.style.left = ((v.x + 1) / 2 * window.innerWidth) + 'px';
        lb.style.top = ((1 - v.y) / 2 * window.innerHeight) + 'px';
        const d = p.pos.distanceTo(p.lockTarget.pos);
        $('lockDist').textContent = d.toFixed(0) + 'm';
      } else lb.style.display = 'none';
    } else lb.style.display = 'none';
    if (this._hitT > 0) { this._hitT -= dt; if (this._hitT <= 0) $('hitmarker').classList.remove('show'); }
    // 実況テキスト：設定ONのときだけ進める（ポーズ中は呼ばれないのでタイマーも止まる）
    if (this.settings.commentary === false) { if (this.commentary.t > 0) this.commentary.reset(); }
    else this.commentary.update(dt);
    if (this._flashT > 0) { this._flashT -= dt; if (this._flashT <= 0) $('flash').classList.remove('show'); }
    if (this._msgT > 0) { this._msgT -= dt; if (this._msgT <= 0) $('bigMsg').classList.remove('show'); }
    if (this._dmgT > 0) { this._dmgT -= dt; const o = Math.max(0, this._dmgT * 1.6); $('dmgVignette').style.opacity = o.toFixed(2); }
    // 被弾方向の矢印：1秒残す（0.8秒はフル表示、最後の0.2秒でフェード）
    if (this._arrowT > 0) { this._arrowT -= dt; $('dmgArrow').style.opacity = Math.min(1, Math.max(0, this._arrowT * 5)).toFixed(2); }
    this._updateCombatFx(game, dt);
    if (this.settings.showFps) {
      this._set('fps', 'text', `${game.fps.toFixed(0)} fps`);
      this._set('perf', 'text', `更新 ${game._lastUpd ? game._lastUpd.toFixed(1) : '-'}ms / 描画 ${game._lastRen ? game._lastRen.toFixed(1) : '-'}ms / ${game.quality}`);
    }
    this._mmT = (this._mmT || 0) - dt;
    if (this._mmT <= 0) { this._mmT = 1 / 30; this._drawMinimap(game); }
    if (this._lastCmd !== game.allyCommand) { this._lastCmd = game.allyCommand; this._updateCommandUI(game); }
  }
}
