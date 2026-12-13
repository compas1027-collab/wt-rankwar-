// ===== 起動・メインループ・テスト用API =====
import * as THREE from 'three';
import { UI } from './ui.js';
import { Game } from './game.js';
import { WEAPONS, PRESETS } from './config.js';
import { audio } from './audio.js';

function boot() {
  const loading = document.getElementById('loading');
  try {
    const ui = new UI();
    const game = new Game(document.getElementById('game'), ui);
    ui.init(game);
    window.__game = game;
    exposeTestAPI(game, ui);
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      game.update(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    loading.classList.add('done');
    setTimeout(() => loading.remove(), 600);
  } catch (err) {
    console.error(err);
    loading.querySelector('p').textContent = '起動に失敗しました: ' + err.message;
  }
}

function exposeTestAPI(game, ui) {
  const v = (p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2) });
  const actorInfo = (a, i) => ({ i, name: a.name, team: a.team, isPlayer: a.isPlayer, hp: +a.hp.toFixed(1), trion: +a.trion.toFixed(1), dead: a.dead,
    pos: v(a.pos), weapon: a.weaponKey, slot: a.slot, loadout: { ...a.loadout }, bagworm: a.bagworm, shield: a.shieldOn, slowT: +Math.max(0, a.slowT).toFixed(2), weightT: +Math.max(0, a.weightT).toFixed(2), stats: { ...a.stats } });
  window.__wt = {
    get state() {
      const p = game.player;
      return {
        phase: game.phase, time: +game.matchTime.toFixed(2), score: [...game.score],
        teams: game.teams ? game.teams.map(t => t.name) : [],
        player: p ? actorInfo(p, 0) : null,
        camYaw: +game.camYaw.toFixed(3), lock: p && p.lockTarget ? p.lockTarget.name : null,
        actors: game.actors.map(actorInfo),
        enemies: game.actors.filter(a => a.team === 1).map(actorInfo),
        projectiles: game.weapons.projs.length,
        brokenTiles: game.city.stats.broken,
        tiles: game.city.tiles.length, buildings: game.city.buildings.length,
        fps: +game.fps.toFixed(1), result: game.result,
      };
    },
    startMatch(preset = 'hakuyo') {
      const key = PRESETS[preset] ? preset : (Object.keys(PRESETS).find(k => PRESETS[k].name === preset) || 'hakuyo');
      ui.setup = game.defaultSetup(key);
      game.startMatch(ui.setup, { skipCountdown: true });
      ui.showScreen(null);
      return this.state;
    },
    teleport(x, z, y) {
      const p = game.player; if (!p) return null;
      const yy = y !== undefined ? y : game.city.groundHeight(x, z, 0.2, 0.6);
      p.pos.set(x, yy, z); p.vel.set(0, 0, 0); p.onGround = false;
      return v(p.pos);
    },
    setYaw(a) { game.camYaw = a; if (game.player) { game.player.yaw = game.player.aimYaw = a; } return a; },
    setPitch(a) { game.camPitch = a; return a; },
    fire() {
      const p = game.player; if (!p) return false;
      game._updateCamera(0); game._playerControl(0);
      p.cooldown = 0; p.meleeCd = 0;
      return game.weapons.tryAttack(p, true);
    },
    melee() {
      const p = game.player; if (!p) return false;
      const w = p.weapon.kind === 'melee' ? p.weapon : WEAPONS.kogetsu;
      p.meleeCd = 0;
      return game.weapons.melee(p, w, true);
    },
    breakNearestWall() {
      const p = game.player; if (!p) return null;
      const t = game.city.nearestWallTile(p.pos);
      if (!t) return null;
      const c = t.center.clone();
      const before = { alive: t.alive, colliders: t.colliders.filter(c => c.active).length };
      game.city.breakTile(t, c);
      // 穴を通れるか（タイル中心を通るレイが通過するか）
      const o = new THREE.Vector3(c.x, Math.min(c.y, t.min.y + 1.2), c.z);
      const passable = t.colliders.every(col => !col.active);
      return { id: t.id, type: t.type, center: v(c), before, after: { alive: t.alive, colliders: t.colliders.filter(c => c.active).length }, passable, probe: v(o) };
    },
    damageEnemy(i, n) {
      const e = game.actors.filter(a => a.team === 1)[i];
      if (!e) return null;
      game.weapons.hitActor(e, n, game.player, null, { ignoreShield: true });
      return { name: e.name, hp: e.hp, dead: e.dead, score: [...game.score] };
    },
    setTime(s) { game.matchTime = s; return s; },
    selectWeapon(key) {
      const p = game.player; if (!p || !WEAPONS[key]) return false;
      if (p.loadout.main === key) p.slot = 'main';
      else if (p.loadout.sub === key) p.slot = 'sub';
      else p.setLoadout(p.slot, key);
      return p.weaponKey;
    },
    setOption(key) { const p = game.player; if (p) p.loadout.opt = key; return key; },
    useOption() { const p = game.player; if (!p) return false; game._updateCamera(0); game._playerControl(0); p.optCd = 0; return game.weapons.useOption(p); },
    lock() { game.toggleLock(); return game.player && game.player.lockTarget ? game.player.lockTarget.name : null; },
    doors() {
      return game.city.doors.map((d, i) => ({ i, x: +d.x.toFixed(2), z: +d.z.toFixed(2), side: d.side, type: d.type, bx: +d.b.cx.toFixed(2), bz: +d.b.cz.toFixed(2), floors: d.b.floors }));
    },
    // テスト用：描画なしで高速に時間を進める
    step(sec = 1, dt = 1 / 30) { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) game.update(dt, false); return this.state; },
    freezeAI(on = true) { game._freezeAI = on; return on; },
    audio,
  };
}

boot();
