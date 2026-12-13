// ===== HUD・タッチ操作・画面遷移・設定 =====
import * as THREE from 'three';
import { WEAPONS, WEAPON_ORDER, OPTIONS, OPTION_ORDER, PRESETS, PRESET_ORDER, BODY, clonePreset } from './config.js';
import { audio } from './audio.js';
import { WORLD_HALF, FLOOR_H } from './city.js';

const $ = (id) => document.getElementById(id);
const SETTINGS_KEY = 'wt3on3_settings_v1';

export class UI {
  constructor() {
    const def = { sensitivity: 1.0, quality: 'mid', muted: false, invertY: false, showFps: false };
    try { this.settings = { ...def, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; } catch { this.settings = def; }
    if (!localStorage.getItem(SETTINGS_KEY)) {
      // 初期画質：モバイルは中、PCは高
      this.settings.quality = matchMedia('(pointer:coarse)').matches ? 'mid' : 'high';
    }
    this.input = { moveX: 0, moveY: 0, lookDX: 0, lookDY: 0, looking: false, attack: false, shield: false, walk: false,
      jumpPressed: false, dashPressed: false, lockPressed: false, swapPressed: false, optPressed: false };
    this.keys = new Set();
    this.isTouch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;
    document.body.classList.toggle('touch', this.isTouch);
    this._msgT = 0; this._flashT = 0; this._hitT = 0; this._dmgT = 0;
    this._cache = {};
    this.setup = null;
  }

  saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* ignore */ } }

  init(game) {
    this.game = game;
    this.setup = game.defaultSetup('hakuyo');
    this._bindScreens();
    this._bindTouch();
    this._bindKeyboard();
    this._bindGlobal();
    this._buildMinimapBase();
    audio.setMuted(this.settings.muted);
    this._syncMute();
    this.checkOrientation();
    this.showScreen('title');
  }

  // ---------- 画面 ----------
  showScreen(name) {
    for (const id of ['title', 'formation', 'result']) $(id).classList.toggle('show', id === name);
    document.body.classList.toggle('in-menu', name !== null);
    $('hud').classList.toggle('show', name === null);
  }

  _requestFullscreen() {
    const el = document.documentElement;
    try {
      const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen ? el.webkitRequestFullscreen() : null;
      if (p && p.catch) p.catch(() => {});
    } catch { /* iOS Safari等は非対応 */ }
    try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch { /* ignore */ }
  }

  _bindScreens() {
    const click = (id, fn) => $(id).addEventListener('click', (e) => { e.preventDefault(); audio.unlock(); audio.play('ui'); fn(); });
    click('btnToFormation', () => { this._requestFullscreen(); this.buildFormation(); this.showScreen('formation'); });
    click('btnQuick', () => { this._requestFullscreen(); this.setup = this.game.defaultSetup('hakuyo'); this.startGame(); });
    click('btnBackTitle', () => this.showScreen('title'));
    click('btnStart', () => { this._requestFullscreen(); this.startGame(); });
    click('btnAgain', () => this.startGame());
    click('btnToForm', () => { this.buildFormation(); this.showScreen('formation'); });
    click('bSettings', () => this.openSettings());
    click('btnCloseSettings', () => this.closeSettings());
    click('btnQuit', () => { this.closeSettings(); this.game.phase = 'menu'; for (const a of this.game.actors) a.model.visible = false; this.showScreen('title'); });
    click('bMute', () => { this.settings.muted = !this.settings.muted; audio.setMuted(this.settings.muted); this._syncMute(); this.saveSettings(); });
    const sens = $('sSens');
    sens.addEventListener('input', () => { this.settings.sensitivity = parseFloat(sens.value); $('sSensVal').textContent = sens.value; this.saveSettings(); });
    $('sQuality').addEventListener('change', (e) => { this.settings.quality = e.target.value; this.game.applyQuality(e.target.value); this.saveSettings(); });
    $('sInvert').addEventListener('change', (e) => { this.settings.invertY = e.target.checked; this.saveSettings(); });
    $('sFps').addEventListener('change', (e) => { this.settings.showFps = e.target.checked; $('fps').style.display = e.target.checked ? 'block' : 'none'; this.saveSettings(); });
    $('fps').style.display = this.settings.showFps ? 'block' : 'none';
  }

  _syncMute() { $('bMute').textContent = this.settings.muted ? '🔇' : '🔊'; $('bMute').classList.toggle('off', this.settings.muted); }

  openSettings() {
    $('sSens').value = this.settings.sensitivity; $('sSensVal').textContent = this.settings.sensitivity;
    $('sQuality').value = this.settings.quality; $('sInvert').checked = this.settings.invertY; $('sFps').checked = this.settings.showFps;
    $('settings').classList.add('show');
    this._settingsPaused = true; this.game.paused = true;
    if (document.pointerLockElement) document.exitPointerLock();
  }
  closeSettings() {
    $('settings').classList.remove('show');
    this._settingsPaused = false; this.checkOrientation();
  }

  startGame() {
    this.game.startMatch(this.setup);
    this.showScreen(null);
  }

  onMatchStart(game) {
    this.resetInput();
    $('teamNameA').textContent = game.teams[0].name; $('teamNameB').textContent = game.teams[1].name;
    $('teamNameA').style.color = game.teams[0].secondary; $('teamNameB').style.color = game.teams[1].secondary;
    $('killfeed').innerHTML = '';
    this._cache = {};
    this._buildTeamList(game);
  }

  resetInput() {
    Object.assign(this.input, { moveX: 0, moveY: 0, lookDX: 0, lookDY: 0, looking: false, attack: false, shield: false, jumpPressed: false, dashPressed: false, lockPressed: false, swapPressed: false, optPressed: false });
    this.keys.clear();
  }

  // ---------- 編成画面 ----------
  buildFormation() {
    const mk = (side, team, isAlly) => {
      const root = $(side); root.innerHTML = '';
      const head = document.createElement('div'); head.className = 'form-head';
      head.innerHTML = `<span class="form-label">${isAlly ? '自軍' : '敵軍'}</span>`;
      const sel = document.createElement('select'); sel.className = 'preset-sel';
      for (const k of PRESET_ORDER) sel.add(new Option(PRESETS[k].name + (k === 'ninomiya' ? '風' : ''), k));
      sel.add(new Option('カスタム', 'custom'));
      sel.value = team.custom ? 'custom' : team.key;
      sel.addEventListener('change', () => {
        audio.play('ui');
        if (sel.value === 'custom') { team.custom = true; return; }
        const np = clonePreset(sel.value);
        if (isAlly) this.setup.ally = np; else this.setup.enemy = np;
        this.buildFormation();
      });
      head.appendChild(sel);
      const sw = document.createElement('span'); sw.className = 'swatch'; sw.style.background = `linear-gradient(90deg, ${team.primary} 50%, ${team.secondary} 50%)`;
      head.appendChild(sw);
      root.appendChild(head);
      team.members.forEach((m, i) => {
        const row = document.createElement('div'); row.className = 'member';
        const nm = document.createElement('div'); nm.className = 'mname';
        nm.innerHTML = `<b>${m.name}</b><small>${isAlly && i === 0 ? 'あなた' : 'CPU'}・${m.role || ''}</small>`;
        row.appendChild(nm);
        const mkSel = (label, list, dict, key) => {
          const wrap = document.createElement('label'); wrap.className = 'msel';
          wrap.innerHTML = `<span>${label}</span>`;
          const s = document.createElement('select');
          for (const k of list) s.add(new Option(dict[k].name, k));
          s.value = m[key];
          s.addEventListener('change', () => { m[key] = s.value; team.custom = true; sel.value = 'custom'; audio.play('ui'); desc.textContent = this._memberDesc(m); });
          wrap.appendChild(s); row.appendChild(wrap);
        };
        mkSel('メイン', WEAPON_ORDER, WEAPONS, 'main');
        mkSel('サブ', WEAPON_ORDER, WEAPONS, 'sub');
        mkSel('OPT', OPTION_ORDER, OPTIONS, 'opt');
        const desc = document.createElement('div'); desc.className = 'mdesc'; desc.textContent = this._memberDesc(m);
        row.appendChild(desc);
        root.appendChild(row);
      });
    };
    mk('formAlly', this.setup.ally, true);
    mk('formEnemy', this.setup.enemy, false);
  }
  _memberDesc(m) { return `${WEAPONS[m.main].desc} / ${OPTIONS[m.opt].desc}`; }

  // ---------- 結果画面 ----------
  showResult(res, teams) {
    const t = $('resTitle');
    t.textContent = res.winner === 0 ? '勝利' : res.winner === 1 ? '敗北' : '引き分け';
    t.className = res.winner === 0 ? 'win' : res.winner === 1 ? 'lose' : 'draw';
    $('resReason').textContent = `${res.reason}${res.survivor >= 0 ? `（${teams[res.survivor].name} 生存点+2）` : res.reason === '時間切れ' ? '（生存点なし）' : ''}`;
    $('resScore').innerHTML = `<span style="color:${teams[0].secondary}">${teams[0].name}</span> <b>${res.score[0]}</b> - <b>${res.score[1]}</b> <span style="color:${teams[1].secondary}">${teams[1].name}</span>`;
    let html = '<tr><th>隊</th><th>名前</th><th>撃破</th><th>被撃破</th><th>与ダメージ</th><th>状態</th></tr>';
    for (const r of res.rows) {
      html += `<tr class="${r.team === 0 ? 'ally' : 'enemy'}${r.isPlayer ? ' me' : ''}"><td>${teams[r.team].name}</td><td>${r.name}${r.isPlayer ? '（あなた）' : ''}</td><td>${r.kills}</td><td>${r.deaths}</td><td>${r.dmg}</td><td>${r.alive ? '生存' : '緊急脱出'}</td></tr>`;
    }
    $('resTable').innerHTML = html;
    if (document.pointerLockElement) document.exitPointerLock();
    this.showScreen('result');
  }

  // ---------- タッチ操作 ----------
  _bindTouch() {
    const I = this.input;
    const stickZone = $('stickZone'), base = $('stickBase'), knob = $('stickKnob');
    let stickId = null, ox = 0, oy = 0;
    const R = 62;
    stickZone.addEventListener('pointerdown', (e) => {
      if (stickId !== null || e.pointerType === 'mouse') return;
      e.preventDefault(); audio.unlock();
      stickId = e.pointerId; ox = e.clientX; oy = e.clientY;
      stickZone.setPointerCapture(e.pointerId);
      base.style.left = ox + 'px'; base.style.top = oy + 'px'; base.classList.add('on');
      knob.style.transform = 'translate(-50%,-50%)';
    });
    stickZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== stickId) return;
      e.preventDefault();
      let dx = e.clientX - ox, dy = e.clientY - oy;
      const len = Math.hypot(dx, dy);
      if (len > R) { dx = dx / len * R; dy = dy / len * R; }
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      const n = Math.min(1, len / R);
      const dead = 0.12;
      const mag = n < dead ? 0 : (n - dead) / (1 - dead);
      const ang = Math.atan2(dy, dx);
      I.moveX = Math.cos(ang) * mag; I.moveY = -Math.sin(ang) * mag;
      base.classList.toggle('run', mag > 0.65);
    });
    const stickEnd = (e) => {
      if (e.pointerId !== stickId) return;
      stickId = null; I.moveX = 0; I.moveY = 0;
      base.classList.remove('on', 'run');
    };
    stickZone.addEventListener('pointerup', stickEnd); stickZone.addEventListener('pointercancel', stickEnd);

    // 視点
    const look = $('lookZone');
    let lookId = null, lx = 0, ly = 0;
    look.addEventListener('pointerdown', (e) => {
      if (lookId !== null || e.pointerType === 'mouse') return;
      e.preventDefault(); audio.unlock();
      lookId = e.pointerId; lx = e.clientX; ly = e.clientY; I.looking = true;
      look.setPointerCapture(e.pointerId);
    });
    look.addEventListener('pointermove', (e) => {
      if (e.pointerId !== lookId) return;
      I.lookDX += e.clientX - lx; I.lookDY += e.clientY - ly; lx = e.clientX; ly = e.clientY;
    });
    const lookEnd = (e) => { if (e.pointerId === lookId) { lookId = null; I.looking = false; } };
    look.addEventListener('pointerup', lookEnd); look.addEventListener('pointercancel', lookEnd);

    // ボタン
    const hold = (id, key, dragLook = false) => {
      const el = $(id);
      let pid = null, px = 0, py = 0;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation(); audio.unlock();
        pid = e.pointerId; px = e.clientX; py = e.clientY;
        el.setPointerCapture(e.pointerId); I[key] = true; el.classList.add('down');
        if (dragLook) I.looking = true;
      });
      el.addEventListener('pointermove', (e) => {
        if (!dragLook || e.pointerId !== pid) return;
        I.lookDX += e.clientX - px; I.lookDY += e.clientY - py; px = e.clientX; py = e.clientY;
      });
      const end = (e) => { if (e.pointerId !== pid) return; pid = null; I[key] = false; el.classList.remove('down'); if (dragLook && lookId === null) I.looking = false; };
      el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    };
    const press = (id, key) => {
      const el = $(id);
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation(); audio.unlock();
        I[key] = true; el.classList.add('down');
        setTimeout(() => el.classList.remove('down'), 120);
      });
    };
    hold('bAttack', 'attack', true);
    hold('bShield', 'shield', true);
    press('bJump', 'jumpPressed');
    press('bLock', 'lockPressed');
    press('bSwap', 'swapPressed');
    press('bOpt', 'optPressed');
    press('bDash', 'dashPressed');
  }

  // ---------- キーボード・マウス ----------
  _bindKeyboard() {
    const I = this.input;
    const updateMove = () => {
      const k = this.keys;
      const x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      const y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
      const l = Math.hypot(x, y) || 1;
      I.moveX = x / l; I.moveY = y / l;
      I.walk = k.has('KeyC') || k.has('ControlLeft');
    };
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      audio.unlock();
      if (e.repeat) return;
      this.keys.add(e.code);
      switch (e.code) {
        case 'Space': I.jumpPressed = true; e.preventDefault(); break;
        case 'ShiftLeft': case 'ShiftRight': I.dashPressed = true; break;
        case 'KeyQ': I.swapPressed = true; break;
        case 'KeyE': I.optPressed = true; break;
        case 'KeyR': case 'Tab': I.lockPressed = true; e.preventDefault(); break;
        case 'KeyF': I.shield = true; break;
        case 'KeyM': $('bMute').click(); break;
        case 'Escape': if (this.game.phase === 'playing' || this.game.phase === 'countdown') { if ($('settings').classList.contains('show')) this.closeSettings(); else this.openSettings(); } break;
      }
      updateMove();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyF') I.shield = false;
      updateMove();
    });
    const canvas = this.game.renderer.domElement;
    const look = $('lookZone');
    const onDown = (e) => {
      if (e.pointerType !== 'mouse') return;
      audio.unlock();
      if (this.game.phase === 'playing' || this.game.phase === 'countdown') {
        if (!document.pointerLockElement && canvas.requestPointerLock) { try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* ignore */ } }
        if (e.button === 0) I.attack = true;
        if (e.button === 2) I.shield = true;
        if (e.button === 1) I.lockPressed = true;
      }
    };
    look.addEventListener('mousedown', (e) => onDown({ pointerType: 'mouse', button: e.button }));
    stickZoneMouse(this, onDown);
    window.addEventListener('mouseup', (e) => { if (e.button === 0) I.attack = false; if (e.button === 2) I.shield = false; });
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement) { I.lookDX += e.movementX * 0.6; I.lookDY += e.movementY * 0.6; }
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _bindGlobal() {
    window.addEventListener('resize', () => { this.game.resize(); this.checkOrientation(); });
    window.addEventListener('orientationchange', () => setTimeout(() => { this.game.resize(); this.checkOrientation(); }, 250));
    // スクロール・ピンチ・長押し抑止
    document.addEventListener('touchmove', (e) => { if (!e.target.closest || !e.target.closest('.scrollable')) e.preventDefault(); }, { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('dblclick', (e) => e.preventDefault());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.resetInput(); });
    window.addEventListener('blur', () => this.resetInput());
  }

  checkOrientation() {
    const portrait = window.innerHeight > window.innerWidth && this.isTouch;
    $('rotate').classList.toggle('show', portrait);
    if (this.game) this.game.paused = portrait || !!this._settingsPaused;
    if (portrait) this.resetInput();
  }

  // ---------- 演出 ----------
  bigMessage(main, sub = '', dur = 1.5) {
    $('bigMain').textContent = main; $('bigSub').textContent = sub;
    const el = $('bigMsg'); el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    this._msgT = dur;
  }
  flash(text) { const el = $('flash'); el.textContent = text; el.classList.add('show'); this._flashT = 1.0; }
  hitMarker(blocked, kill) {
    const el = $('hitmarker');
    el.className = kill ? 'kill show' : blocked ? 'blocked show' : 'show';
    this._hitT = kill ? 0.4 : 0.15;
  }
  damageFlash(dir, camYaw) {
    this._dmgT = 0.5;
    if (dir) {
      // 攻撃が来た方向
      const ang = Math.atan2(-dir.x, -dir.z); // ワールドでの来た方向
      const rel = ang - camYaw;
      const deg = -rel * 180 / Math.PI + 180;
      $('dmgArrow').style.transform = `translate(-50%,-50%) rotate(${deg}deg)`;
      $('dmgArrow').style.opacity = 1;
    }
  }
  killFeed(killer, victim, kTeam, vTeam) {
    const el = document.createElement('div');
    el.className = 'kf';
    const tc = (t) => t === 0 ? 'ally' : 'enemy';
    el.innerHTML = `<span class="${tc(kTeam)}">${killer}</span> <i>▶</i> <span class="${tc(vTeam)}">${victim}</span> <small>緊急脱出</small>`;
    const kf = $('killfeed'); kf.prepend(el);
    while (kf.children.length > 5) kf.lastChild.remove();
    setTimeout(() => el.classList.add('fade'), 5000);
    setTimeout(() => el.remove(), 6000);
  }

  _buildTeamList(game) {
    const tl = $('teamList'); tl.innerHTML = '';
    this._teamRows = game.actors.map(a => {
      const row = document.createElement('div');
      row.className = 'tl ' + (a.team === 0 ? 'ally' : 'enemy') + (a.isPlayer ? ' me' : '');
      row.innerHTML = `<span class="tn">${a.name}</span><span class="tw">${WEAPONS[a.loadout.main].short}</span><span class="tb"><i></i></span>`;
      tl.appendChild(row);
      return { a, row, bar: row.querySelector('i'), last: -1 };
    });
  }

  // ---------- ミニマップ ----------
  _buildMinimapBase() {
    const S = 1024, city = this.game.city, W = 260;
    const c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d');
    const P = (v) => (v + W / 2) / W * S;
    g.fillStyle = '#10141c'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#1e2532';
    for (const cx of [-80, -40, 0, 40, 80]) for (const cz of [-80, -40, 0, 40, 80]) g.fillRect(P(cx - 15), P(cz - 15), 30 / W * S, 30 / W * S);
    g.strokeStyle = '#3b4658'; g.lineWidth = 2;
    g.strokeRect(P(-WORLD_HALF), P(-WORLD_HALF), WORLD_HALF * 2 / W * S, WORLD_HALF * 2 / W * S);
    for (const b of city.buildings) {
      g.fillStyle = '#3a4456'; g.fillRect(P(b.x0), P(b.z0), b.w / W * S, b.d / W * S);
      g.fillStyle = '#4b5870'; g.fillRect(P(b.x0) + 3, P(b.z0) + 3, b.w / W * S - 6, b.d / W * S - 6);
      g.strokeStyle = '#9fb3d4'; g.lineWidth = 2.5; g.strokeRect(P(b.x0), P(b.z0), b.w / W * S, b.d / W * S);
      // 入口
      g.fillStyle = '#7dffb0';
      g.beginPath(); g.arc(P(b.doorPos.x), P(b.doorPos.z), 4, 0, 7); g.fill();
      // 階数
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
    const p = game.player && !game.player.dead ? game.player : (game.spectate || game.player);
    if (!p) return;
    const range = 75; // 半径m
    const k = (W / 2) / range;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 1, 0, 7); ctx.clip();
    ctx.fillStyle = '#0b0e14'; ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    ctx.rotate(game.camYaw);
    ctx.scale(k / this.mmScale, k / this.mmScale);
    ctx.translate(-(p.pos.x + 130) * this.mmScale, -(p.pos.z + 130) * this.mmScale);
    ctx.drawImage(this.mmBase, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // ワールド→ミニマップ
    const cy = Math.cos(game.camYaw), sy = Math.sin(game.camYaw);
    const toMM = (x, z) => { const dx = (x - p.pos.x) * k, dz = (z - p.pos.z) * k; return [W / 2 + dx * cy - dz * sy, H / 2 + dx * sy + dz * cy]; };
    // プレイヤーがいる建物を強調
    const pb = game.city.buildingAt(p.pos.x, p.pos.y, p.pos.z);
    if (pb) {
      ctx.strokeStyle = '#ffd36a'; ctx.lineWidth = 2 * (W / 150);
      ctx.beginPath();
      [[pb.x0, pb.z0], [pb.x1, pb.z0], [pb.x1, pb.z1], [pb.x0, pb.z1]].forEach(([x, z], i) => { const [sx, sz] = toMM(x, z); i ? ctx.lineTo(sx, sz) : ctx.moveTo(sx, sz); });
      ctx.closePath(); ctx.stroke();
    }
    const u = W / 150;
    // 視界コーン
    ctx.fillStyle = 'rgba(120,200,255,0.18)';
    ctx.beginPath(); ctx.moveTo(W / 2, H / 2); ctx.arc(W / 2, H / 2, 40 * u, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); ctx.closePath(); ctx.fill();
    for (const a of game.actors) {
      if (a.dead) continue;
      const enemy = a.team !== 0;
      const visible = !enemy || !a.bagworm;
      if (!visible) continue;
      const [x, z] = toMM(a.pos.x, a.pos.z);
      const indoor = !!game.city.buildingAt(a.pos.x, a.pos.y, a.pos.z);
      ctx.fillStyle = a.isPlayer ? '#ffffff' : enemy ? '#ff4d4d' : '#4fb0ff';
      if (a.isPlayer) {
        ctx.beginPath(); ctx.moveTo(x, z - 7 * u); ctx.lineTo(x + 5 * u, z + 5 * u); ctx.lineTo(x, z + 2.5 * u); ctx.lineTo(x - 5 * u, z + 5 * u); ctx.closePath(); ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(x, z, 4 * u, 0, 7); ctx.fill();
        // 向き
        const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw);
        const [x2, z2] = toMM(a.pos.x + fx * 6, a.pos.z + fz * 6);
        ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1.5 * u; ctx.beginPath(); ctx.moveTo(x, z); ctx.lineTo(x2, z2); ctx.stroke();
      }
      if (indoor) {
        ctx.strokeStyle = '#ffd36a'; ctx.lineWidth = 1.2 * u; ctx.beginPath(); ctx.arc(x, z, 6.5 * u, 0, 7); ctx.stroke();
        const bb = game.city.buildingAt(a.pos.x, a.pos.y, a.pos.z);
        const fl = Math.floor((a.pos.y + 0.5) / FLOOR_H);
        ctx.fillStyle = '#ffd36a'; ctx.font = `bold ${8 * u}px sans-serif`; ctx.fillText(fl >= bb.floors ? 'R' : (fl + 1) + 'F', x + 6 * u, z - 5 * u);
      }
      if (game.player && game.player.lockTarget === a) { ctx.strokeStyle = '#ffdd33'; ctx.lineWidth = 2 * u; ctx.strokeRect(x - 7 * u, z - 7 * u, 14 * u, 14 * u); }
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(160,200,255,0.6)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 1, 0, 7); ctx.stroke();
    // 方位
    const nx = W / 2 + Math.sin(-game.camYaw) * (W / 2 - 9 * u), nz = H / 2 - Math.cos(-game.camYaw) * (W / 2 - 9 * u);
    ctx.fillStyle = '#ffcf5a'; ctx.font = `bold ${9 * u}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('N', nx, nz);
  }

  // ---------- HUD 更新 ----------
  _set(id, prop, val) {
    const key = id + prop;
    if (this._cache[key] === val) return;
    this._cache[key] = val;
    const el = $(id);
    if (prop === 'text') el.textContent = val; else if (prop === 'html') el.innerHTML = val; else if (prop === 'width') el.style.width = val; else if (prop === 'class') el.className = val;
  }

  updateHUD(game, dt) {
    const p = game.player;
    const t = Math.ceil(game.matchTime);
    this._set('timer', 'text', `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
    this._set('timer', 'class', t <= 30 ? 'warn' : '');
    this._set('scoreA', 'text', String(game.score[0])); this._set('scoreB', 'text', String(game.score[1]));
    if (p) {
      this._set('hpBar', 'width', Math.max(0, p.hp / BODY.hp * 100).toFixed(1) + '%');
      this._set('hpText', 'text', String(Math.ceil(p.hp)));
      this._set('trionBar', 'width', Math.max(0, p.trion / BODY.trion * 100).toFixed(1) + '%');
      this._set('trionText', 'text', String(Math.floor(p.trion)));
      this._set('shieldBar', 'width', Math.max(0, p.shieldHP / BODY.shieldHP * 100).toFixed(1) + '%');
      const wm = WEAPONS[p.loadout.main], ws = WEAPONS[p.loadout.sub], op = OPTIONS[p.loadout.opt];
      this._set('wMain', 'html', `<small>MAIN</small>${wm.name}`); this._set('wSub', 'html', `<small>SUB</small>${ws.name}`);
      this._set('wMain', 'class', 'wslot' + (p.slot === 'main' ? ' active' : ''));
      this._set('wSub', 'class', 'wslot' + (p.slot === 'sub' ? ' active' : ''));
      const optState = op.key === 'bagworm' ? (p.bagworm ? ' ON' : '') : p.optCd > 0 ? ` ${p.optCd.toFixed(1)}` : '';
      this._set('wOpt', 'html', `<small>OPT</small>${op.name}${optState}`);
      this._set('wOpt', 'class', 'wslot opt' + (p.bagworm ? ' active' : '') + (p.optCd > 0 && op.key !== 'bagworm' ? ' cd' : ''));
      this._set('bSwapLabel', 'text', p.slot === 'main' ? ws.short : wm.short);
      this._set('bOptLabel', 'text', op.short);
      this._set('bAttackLabel', 'text', p.weapon.kind === 'melee' ? '斬撃' : p.weapon.kind === 'sniper' ? '狙撃' : '射撃');
      this._set('bOpt', 'class', 'btn' + (p.optCd > 0 && op.key !== 'bagworm' ? ' cd' : '') + (p.bagworm ? ' on' : ''));
      this._set('bLock', 'class', 'btn' + (p.lockTarget ? ' on' : ''));
      this._set('crosshair', 'class', p.weapon.kind === 'melee' ? 'melee' : p.weapon.kind === 'sniper' ? 'sniper' : '');
      const status = [];
      if (p.slowT > 0) status.push('ワイヤー減速');
      if (p.weightT > 0) status.push('鉛弾 重量');
      if (p.bagworm) status.push('バッグワーム');
      if (p.shieldOn) status.push('シールド');
      const b = game.city.buildingAt(p.pos.x, p.pos.y, p.pos.z);
      if (b) { const fl = Math.floor((p.pos.y + 0.5) / FLOOR_H); status.push(fl >= b.floors ? '屋上' : `屋内 ${fl + 1}F`); }
      this._set('statusTags', 'text', status.join('　'));
    }
    // チームリスト
    if (this._teamRows) for (const r of this._teamRows) {
      const hp = r.a.dead ? 0 : Math.ceil(r.a.hp);
      if (hp !== r.last) {
        r.last = hp;
        r.bar.style.width = hp + '%';
        r.row.classList.toggle('dead', r.a.dead);
      }
    }
    // ロックオン
    const lb = $('lockBox');
    if (p && p.lockTarget && !p.lockTarget.dead) {
      game.camera.updateMatrixWorld();
      const v = p.lockTarget.center(new THREE.Vector3()).project(game.camera);
      if (v.z < 1) {
        lb.style.display = 'block';
        lb.style.left = ((v.x + 1) / 2 * window.innerWidth) + 'px';
        lb.style.top = ((1 - v.y) / 2 * window.innerHeight) + 'px';
        const d = p.pos.distanceTo(p.lockTarget.pos);
        $('lockDist').textContent = d.toFixed(0) + 'm';
      } else lb.style.display = 'none';
    } else lb.style.display = 'none';
    // タイマー類
    if (this._hitT > 0) { this._hitT -= dt; if (this._hitT <= 0) $('hitmarker').classList.remove('show'); }
    if (this._flashT > 0) { this._flashT -= dt; if (this._flashT <= 0) $('flash').classList.remove('show'); }
    if (this._msgT > 0) { this._msgT -= dt; if (this._msgT <= 0) $('bigMsg').classList.remove('show'); }
    if (this._dmgT > 0) { this._dmgT -= dt; const o = Math.max(0, this._dmgT * 1.6); $('dmgVignette').style.opacity = o.toFixed(2); $('dmgArrow').style.opacity = Math.min(1, o).toFixed(2); }
    if (this.settings.showFps) this._set('fps', 'text', `${game.fps.toFixed(0)} fps`);
    this._mmT = (this._mmT || 0) - dt;
    if (this._mmT <= 0) { this._mmT = 1 / 30; this._drawMinimap(game); }
  }
}

function stickZoneMouse(ui, onDown) {
  $('stickZone').addEventListener('mousedown', (e) => { if (!ui.isTouch) onDown({ pointerType: 'mouse', button: e.button }); });
}
