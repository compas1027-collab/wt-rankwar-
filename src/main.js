// ===== 起動・メインループ・テスト用API =====
import * as THREE from 'three';
import { UI } from './ui.js';
import { Game, getSpawnSets } from './game.js';
import { WEAPONS, OPTIONS, PRESETS, WEAPON_ORDER, clonePreset, MAP_SIZES, defaultMapSize } from './config.js';
import { audio } from './audio.js';
const HAS_OPTION = (k) => !!OPTIONS[k];

function boot() {
  const loading = document.getElementById('loading');
  try {
    const ui = new UI();
    const game = new Game(document.getElementById('game'), ui);
    ui.init(game);
    window.__game = game;
    exposeTestAPI(game, ui);

    // コンテキストロスト対策（タブ復帰やGPUリセット時に落とさない）
    const canvas = game.renderer.domElement;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      console.warn('WebGL context lost');
      game.paused = true;
      ui.toast('描画が一時停止しました。復帰を待っています…', 4);
    }, false);
    canvas.addEventListener('webglcontextrestored', () => {
      console.info('WebGL context restored');
      try { game.applyQuality(game.quality); } catch (e) { console.warn(e); }
      game.paused = false;
      game.resize();
      ui.toast('描画が復帰しました', 2.5);
    }, false);

    let last = performance.now();
    const frameLog = [];
    // 120Hz などの高リフレッシュ画面では1枚飛ばして約60fpsに合わせる
    // （見た目の滑らかさはそのままに、GPU負荷と発熱を半分にする。90Hz以下はそのまま）
    const MIN_RENDER_GAP = 10; // ms
    const loop = (now) => {
      requestAnimationFrame(loop);
      const elapsed = now - last;
      if (elapsed < MIN_RENDER_GAP) return;
      last = now;
      const dt = Math.min(0.1, Math.max(0, elapsed / 1000));
      frameLog.push(dt * 1000);
      if (frameLog.length > 600) frameLog.shift();
      window.__frameCount = (window.__frameCount || 0) + 1;
      game.update(dt);
    };
    requestAnimationFrame(loop);
    loading.classList.add('done');
    setTimeout(() => loading.remove(), 600);
    window.__frames = frameLog;
  } catch (err) {
    console.error(err);
    loading.querySelector('p').textContent = '起動に失敗しました: ' + err.message;
  }
}

function exposeTestAPI(game, ui) {
  const v = (p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2) });
  const actorInfo = (a, i) => ({
    i, name: a.name, team: a.team, isPlayer: a.isPlayer, hp: +a.hp.toFixed(1), trion: +a.trion.toFixed(1), dead: a.dead,
    pos: v(a.pos), weapon: a.weaponKey, slot: a.slot, loadout: { ...a.loadout }, ammo: a.mag[a.weaponKey], reloadT: +a.reloadT.toFixed(2),
    bagworm: a.bagworm, chameleon: !!a.chameleon, shield: a.shieldOn, ads: !!a.ads, crouch: !!a.crouch, lod: a.human ? a.human.lod : -1,
    optCd: +(a.optCd || 0).toFixed(2), optCd2: +(a.optCd2 || 0).toFixed(2),
    slowT: +Math.max(0, a.slowT).toFixed(2), weightT: +Math.max(0, a.weightT).toFixed(2), stats: { ...a.stats },
    invulnT: +(a.invulnT || 0).toFixed(2), respawnT: +(a.respawnT || 0).toFixed(2), spawnCat: a.spawnCat || null,
  });
  window.__wt = {
    get game() { return game; },
    get ui() { return ui; },
    get state() {
      const p = game.player;
      return {
        phase: game.phase, time: +game.matchTime.toFixed(2), score: [...game.score],
        survivalPoints: game.survivalPoints ? [...game.survivalPoints] : [],
        teams: game.teams ? game.teams.map(t => t.name) : [],
        teamInfo: game.teams ? game.teams.map(t => ({ name: t.name, short: t.short, color: t.color, count: t.count, key: t.key })) : [],
        wipeMenuOpen: !!game.wipeMenuOpen, fastForward: !!game.fastForward, playerWiped: !!game.playerWiped,
        player: p ? actorInfo(p, 0) : null,
        camYaw: +game.camYaw.toFixed(3), camPitch: +game.camPitch.toFixed(3), lock: p && p.lockTarget ? p.lockTarget.name : null,
        actors: game.actors.map(actorInfo),
        enemies: game.actors.filter(a => a.team !== 0).map(actorInfo),
        projectiles: game.weapons.projs.length,
        brokenTiles: game.city.stats.broken,
        tiles: game.city.tiles.length, buildings: game.city.buildings.length,
        fps: +game.fps.toFixed(1), result: game.result,
        quality: game.quality, pixelRatio: +game.pixelRatio.toFixed(2),
        hitstop: +game.hitstop.toFixed(3),
        stage: game.stage ? game.stage.key : null, layout: game.city.layout, env: game.city.env,
        worldHalf: game.city.worldHalf, worldSize: game.city.worldSize,
        playHalf: game.city.playHalf != null ? game.city.playHalf : game.city.worldHalf,
        mapSize: game.mapSizeKey || null,
        zones: (game.city.zones || []).map(z => ({ type: z.type, i: z.i, j: z.j, cx: z.cx, cz: z.cz, sector: z.sector, label: z.label, buildingIds: z.buildingIds })),
        sectors: game.city.sectors ? Object.keys(game.city.sectors).reduce((o, k) => { const s = game.city.sectors[k]; o[k] = { d: +s.d.toFixed(1), op: +s.op.toFixed(2), visible: s.meshes.length ? s.meshes[0].mesh.visible : false }; return o; }, {}) : null,
        radarEffective: game.effectiveRadarRange ? game.effectiveRadarRange() : game.radarRange,
        fog: +game.scene.fog.density.toFixed(4), snow: !!game.snow, allyCommand: game.allyCommand,
        radarRange: game.radarRange, radarRangeEnd: game.radarRangeEnd, radarEndTime: game.radarEndTime,
        viewMode: game.viewMode, difficulty: game.difficulty,
        respawn: !!game.ruleOptions.respawn, matchDuration: game.matchDuration || null,
        respawnStats: game._respawnStats || null,
        escudos: game.city.escudoPool ? game.city.escudoPool.filter(t => t.alive).length : 0,
        collapse: game.city.collapseInfo ? { enabled: game.city.collapseEnabled, active: game.city._collapseActive ? game.city._collapseActive.id : null, activeState: game.city._collapseActive ? game.city._collapseActive.collapse.state : null, collapsed: (game.city.collapseBuildings || []).filter(b => b.collapse.state === 'rubble').length, warning: (game.city.collapseBuildings || []).filter(b => b.collapse.state === 'warning').length, queued: game.city._collapseQueue.length, stats: game.collapseStats ? { ...game.collapseStats } : null } : null,
        vmVisible: !!(game.vmRoot && game.vmRoot.visible),
        camFov: +game.camera.fov.toFixed(1),
        camPos: { x: +game.camera.position.x.toFixed(2), y: +game.camera.position.y.toFixed(2), z: +game.camera.position.z.toFixed(2) },
      };
    },
    radar() { return game.radarContacts().map(c => ({ name: c.actor.name, team: c.actor.team, dist: +c.dist.toFixed(1), onRadar: c.onRadar, spotted: c.spotted, bagworm: c.bagworm, enemyRadar: c.enemyRadar, nearestFoe: c.nearestFoe })); },
    command(key) { return game.issueCommand(key); },
    allyCommands() { return game.ais.filter(ai => ai.a.team === 0).map(ai => ai.command); },
    stats() {
      const i = game.renderer.info;
      return { calls: i.render.calls, triangles: i.render.triangles, points: i.render.points, lines: i.render.lines,
        programs: i.programs ? i.programs.length : 0, geometries: i.memory.geometries, textures: i.memory.textures,
        lastUpdate: +game._lastUpd.toFixed(2), lastRender: +game._lastRen.toFixed(2) };
    },
    frames() { const f = window.__frames || []; return f.slice(); },
    // フレーム時間の統計（平均・95パーセンタイル・スパイク数）
    perf() {
      const f = (window.__frames || []).slice();
      if (!f.length) return { n: 0 };
      const s = f.slice().sort((a, b) => a - b);
      const avg = f.reduce((x, y) => x + y, 0) / f.length;
      const p = (q) => s[Math.min(s.length - 1, Math.floor(s.length * q))];
      return {
        n: f.length, avg: +avg.toFixed(2), p50: +p(0.5).toFixed(2), p95: +p(0.95).toFixed(2), max: +s[s.length - 1].toFixed(2),
        spikes33: f.filter(x => x > 33).length, spikes50: f.filter(x => x > 50).length, spikes100: f.filter(x => x > 100).length,
        fps: +(1000 / avg).toFixed(1), upd: +game._lastUpd.toFixed(2), ren: +game._lastRen.toFixed(2),
        quality: game.quality, pixelRatio: +game.pixelRatio.toFixed(2),
        calls: game.renderer.info.render.calls, triangles: game.renderer.info.render.triangles,
      };
    },
    prewarm() { game.prewarm(); return true; },
    startMatch(preset = 'hakuyo', stage = 'city_day', enemy = null, opts = {}) {
      const key = PRESETS[preset] ? preset : (Object.keys(PRESETS).find(k => PRESETS[k].name === preset) || 'hakuyo');
      const tc = Math.max(2, Math.min(4, (opts && opts.teamCount) || 2));
      const mc = Math.max(1, Math.min(4, (opts && opts.memberCount) || 3));
      ui.setup = game.defaultSetup(key, tc, mc);
      ui.setup.stage = stage;
      if (enemy) {
        const ek = PRESETS[enemy] ? enemy : Object.keys(PRESETS).find(k => PRESETS[k].name === enemy);
        if (ek && ek !== key) { ui.setup.teams[1] = clonePreset(ek); ui.setup.teams[1].count = mc; }
      }
      if (opts && Array.isArray(opts.counts)) ui.setup.teams.forEach((T, i) => { if (opts.counts[i]) T.count = Math.max(1, Math.min(4, +opts.counts[i])); });
      if (opts && opts.rule) ui.setup.rule = opts.rule;
      if (opts && opts.matchTime) ui.setup.matchTime = +opts.matchTime;
      if (opts && opts.mapSize && MAP_SIZES[opts.mapSize]) { ui.setup.mapSize = opts.mapSize; ui.setup.mapSizeManual = true; }
      else { ui.setup.mapSize = defaultMapSize(ui.setup.teams.length); ui.setup.mapSizeManual = false; }
      game.ruleOptions.respawn = (ui.setup.rule || 'none') === 'respawn';
      if (opts && opts.matchTime) game.matchDuration = +opts.matchTime;
      game.startMatch(ui.setup, { skipCountdown: true, stage });
      ui.showScreen(null);
      return this.state;
    },
    teamPreview(teamCount = 2, memberCount = 3, preset = 'hakuyo') {
      ui.setup = game.defaultSetup(preset, teamCount, memberCount);
      ui.setup.stage = ui.setup.stage || 'city_day';
      return ui.setup.teams.map(t => ({ key: t.key, name: t.name, count: t.count, color: t.color, members: t.members.slice(0, t.count).map(m => m.name) }));
    },
    escapes() {
      return game.city.buildings.filter(b => b.fireEscape).map(b => ({
        id: b.id, side: b.fireEscape.side, floors: b.floors, height: b.height,
        base: { x: +b.escapeBase.x.toFixed(2), y: +b.escapeBase.y.toFixed(2), z: +b.escapeBase.z.toFixed(2) },
        top: { x: +b.escapeTop.x.toFixed(2), y: +b.escapeTop.y.toFixed(2), z: +b.escapeTop.z.toFixed(2) },
        alongX: b.fireEscape.alongX,
      }));
    },
    pathInfo(from, to) {
      const a = new THREE.Vector3(from[0], from[1], from[2]);
      const b = new THREE.Vector3(to[0], to[1], to[2]);
      const path = game.city.findPath(a, b);
      return { len: path.length, kinds: path.map(n => n.kind), y: path.map(n => +n.y.toFixed(1)), x: path.map(n => +n.x.toFixed(1)), z: path.map(n => +n.z.toFixed(1)) };
    },
    groundHeight(x, z, y = 0.6) { return game.city.groundHeight(x, z, 0.2, y); },
    setQuality(q) { ui.settings.quality = q; game._prStep = 0; game._prHist.length = 0; game._prCool = 0; game._prTest = null; game._prLocked = false; game.applyQuality(q); return game.quality; },
    setView(mode) { const m = game.setViewMode(mode); ui.settings.view = m; ui.saveSettings(); return m; },
    toggleView() { return game.toggleView(); },
    setDifficulty(key) { ui.setDifficulty(key); return game.difficulty; },
    enemiesAI() { return game.ais.filter(ai => ai.a.team !== 0).map(ai => ({ name: ai.a.name, team: ai.a.team, skill: +ai.skill.toFixed(2), thinkMul: ai.prof.thinkMul, reactMul: ai.prof.reactMul, aimErrMul: ai.prof.aimErrMul, dodgeMul: ai.prof.dodgeMul, coordMul: ai.prof.coordMul, profile: ai.prof.key || null })); },
    setSetting(k, val) { ui.settings[k] = val; if (k === 'quality') game.applyQuality(val); if (k === 'renderScale' || k === 'exposure') game.applyQuality(ui.settings.quality); if (k === 'volume') audio.setVolume(val); if (k === 'respawn') { ui.setup.rule = val ? 'respawn' : 'none'; game.ruleOptions.respawn = !!val; } if (k === 'touchScale') ui._applyTouchScale(); if (k === 'buildingCollapse' && game.city && game.city.setCollapseEnabled) game.city.setCollapseEnabled(!!val); return ui.settings[k]; },
    setCollapseEnabled(on) { ui.settings.buildingCollapse = !!on; if (game.city && game.city.setCollapseEnabled) game.city.setCollapseEnabled(!!on); return ui.settings.buildingCollapse; },
    collapseInfo() { return game.city.collapseInfo ? game.city.collapseInfo() : null; },
    setRule(rule) { const r = rule === 'respawn' ? 'respawn' : 'none'; ui.setup.rule = r; game.ruleOptions.respawn = r === 'respawn'; return r; },
    setMapSize(key) { const m = MAP_SIZES[key]; if (!m) return null; ui.setup.mapSize = key; ui.setup.mapSizeManual = true; game.mapSizeKey = key; return game.setPlayHalf(m.half); },
    setMatchTime(sec) { const n = [180, 300, 480].includes(+sec) ? +sec : 300; ui.setup.matchTime = n; game.matchDuration = n; return n; },
    lastSpawn() { return game.lastSpawn; },
    spawnSets(layout) { return getSpawnSets(layout || (game.city && game.city.layout === 'river' ? 'river' : 'city')); },
    get settings() { return { ...ui.settings }; },
    teleport(x, z, y) {
      const p = game.player; if (!p) return null;
      const yy = y !== undefined ? y : game.city.groundHeight(x, z, 0.2, 0.6);
      p.pos.set(x, yy, z); p.vel.set(0, 0, 0); p.onGround = false;
      return v(p.pos);
    },
    setYaw(a) { game.camYaw = a; if (game.player) { game.player.yaw = game.player.aimYaw = a; } return a; },
    setPitch(a) { game.camPitch = a; return a; },
    look(dx, dy) { game.applyLook(dx, dy); return { yaw: game.camYaw, pitch: game.camPitch }; },
    // 入力の直接操作（ヘッドレステスト用）
    input(patch) { Object.assign(ui.input, patch); return { ...ui.input }; },
    key(code, down = true) {
      ui.keys[down ? 'add' : 'delete'](code);
      const I = ui.input;
      if (down) {
        if (code === 'ShiftLeft') I.dashPressed = true;
        if (code === 'Space') I.jumpPressed = true;
        if (code === 'KeyC') I.crouch = !I.crouch;
        if (code === 'KeyR') I.reloadPressed = true;
        if (code === 'KeyF') I.shield = true;
        if (code === 'KeyQ') I.swapPressed = true;
        if (code === 'KeyE') I.optPressed = true;
        if (code === 'KeyG') I.opt2Pressed = true;
      } else if (code === 'KeyF') I.shield = false;
      const k = ui.keys;
      const x = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
      const y = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
      const l = Math.hypot(x, y) || 1;
      I.moveX = x / l; I.moveY = y / l;
      return { moveX: I.moveX, moveY: I.moveY };
    },
    fire() {
      const p = game.player; if (!p) return false;
      game._playerControl(0);
      p.cooldown = 0; p.meleeCd = 0;
      return game.weapons.tryAttack(p, true);
    },
    melee() {
      const p = game.player; if (!p) return false;
      const w = p.weapon.kind === 'melee' ? p.weapon : WEAPONS.kogetsu;
      p.meleeCd = 0;
      return game.weapons.melee(p, w, true);
    },
    reload() { const p = game.player; if (!p) return false; p.reloadT = 0; return game.weapons.startReload(p); },
    breakNearestWall() {
      const p = game.player; if (!p) return null;
      const t = game.city.nearestWallTile(p.pos);
      if (!t) return null;
      const c = t.center.clone();
      game.city.breakTile(t, c);
      const passable = t.colliders.every(col => !col.active);
      return { id: t.id, type: t.type, center: v(c), passable };
    },
    damageEnemy(i, n) {
      const e = game.actors.filter(a => a.team !== 0)[i];
      if (!e) return null;
      game.weapons.hitActor(e, n, game.player, null, { ignoreShield: true });
      return { name: e.name, hp: e.hp, dead: e.dead, score: [...game.score] };
    },
    setTime(s) { game.matchTime = s; return s; },
    selectWeapon(key) { game.selectWeapon(key); return game.player.weaponKey; },
    setOption(key) { const p = game.player; if (!p || !OPTIONS[key]) return null; if (p.loadout.opt2 === key) p.loadout.opt2 = ''; p.loadout.opt = key; ui._cache = {}; return key; },
    setOption2(key) { const p = game.player; if (!p) return null; const k = key || ''; p.loadout.opt2 = HAS_OPTION(k) && k !== p.loadout.opt ? k : ''; ui._cache = {}; return p.loadout.opt2; },
    useOption(slot = 1) { const p = game.player; if (!p) return false; game._updateCamera(0); game._playerControl(0); if (slot === 2) p.optCd2 = 0; else p.optCd = 0; return game.weapons.useOption(p, slot); },
    lock() { game.toggleLock(); return game.player && game.player.lockTarget ? game.player.lockTarget.name : null; },
    doors() {
      return game.city.doors.map((d, i) => ({ i, x: +d.x.toFixed(2), z: +d.z.toFixed(2), side: d.side, type: d.type, bx: +d.b.cx.toFixed(2), bz: +d.b.cz.toFixed(2), floors: d.b.floors }));
    },
    // 描画なしで時間を進める（ロジック計測用）
    step(sec = 1, dt = 1 / 60) { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) game.update(dt, false); return this.state; },
    freezeAI(on = true) { game._freezeAI = on; return on; },
    // スクショ用：指定キャラを正面から撮るためのカメラ配置
    freeCam(x, y, z, tx, ty, tz) {
      const c = game.camera; c.position.set(x, y, z); c.lookAt(tx, ty, tz); game.freeCam = true; return { x, y, z };
    },
    autoCam() { game.freeCam = false; return true; },
    faceActor(i = 0, dist = 2.2, height = 1.45, angle = 0) {
      const a = game.actors[i]; if (!a) return null;
      a.model.visible = true;
      a.yaw = a.aimYaw = Math.PI + angle;
      const p = a.pos;
      const tx = p.x, ty = p.y + height, tz = p.z;
      game.freeCam = true;
      game.camera.position.set(tx + Math.sin(angle) * dist, p.y + height + 0.15, tz + Math.cos(angle) * dist);
      game.camera.lookAt(tx, ty, tz);
      return { name: a.name, pos: v(a.pos), lod: a.human.lod };
    },
    setAds(on) { if (game.player) game.player.ads = !!on; return on; },
    armDebug(i = 0) {
      const p = game.actors[i]; if (!p) return null;
      p.human.root.updateMatrixWorld(true);
      const T = THREE;
      const w = (o, x = 0, y = 0, z = 0) => { const v = new T.Vector3(x, y, z); o.localToWorld(v); return { x: +v.x.toFixed(3), y: +v.y.toFixed(3), z: +v.z.toFixed(3) }; };
      const J = p.human.J;
      const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z).toFixed(3);
      const o = {
        shoulderL: w(J.armL), wristL: w(J.wristL), shoulderR: w(J.armR), wristR: w(J.wristR),
        weapon: w(J.weapon), gripR: w(J.weapon, 0, -0.058, 0.085), gripL: w(J.weapon, 0, -0.07, -0.24),
      };
      o.errR = d(o.wristR, o.gripR); o.errL = d(o.wristL, o.gripL);
      o.armRotR = [J.armR.rotation.x, J.armR.rotation.y, J.armR.rotation.z].map(v => +v.toFixed(2));
      o.elbowR = +J.elbowR.rotation.x.toFixed(2); o.elbowL = +J.elbowL.rotation.x.toFixed(2);
      o.modelPos = { x: +p.pos.x.toFixed(2), y: +p.pos.y.toFixed(2), z: +p.pos.z.toFixed(2) };
      return o;
    },
    pose(name) {
      const a = game.player; if (!a) return null;
      if (name === 'aim') { a.anim.aimT = 2; a.ads = true; }
      if (name === 'shoot') { a.anim.shootT = 0.2; a.anim.recoil = 1; a.anim.aimT = 2; }
      if (name === 'slash') { a.anim.slashT = 0.2; a.anim.slashDur = 0.25; a.anim.slashStep = 0; }
      if (name === 'reload') { a.reloadT = a.reloadDur = 1; }
      return name;
    },
    audio,
    THREE,
    WEAPON_ORDER,
  };
}

boot();
