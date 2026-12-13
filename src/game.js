// ===== 試合進行・ルール・スコア・カメラ・プレイヤー操作 =====
import * as THREE from 'three';
import { RULES, BODY, WEAPONS, OPTIONS, PRESETS, clonePreset } from './config.js';
import { audio } from './audio.js';
import { City, FLOOR_H } from './city.js';
import { Actor } from './actor.js';
import { WeaponSystem } from './weapons.js';
import { AIController } from './ai.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();

export class Game {
  constructor(canvas, ui) {
    this.ui = ui;
    this.quality = ui.settings.quality;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    const fogColor = new THREE.Color(0x3a3350);
    this.scene.fog = new THREE.Fog(fogColor, 70, 300);
    this.scene.background = fogColor;
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 480);
    this.camera.rotation.order = 'YXZ';
    this._setupLights();
    this._setupSky();
    this.city = new City(this.scene);
    this.city.build();
    this.city.onTileBreak = (tile, p) => this._onTileBreak(tile, p);
    this.weapons = new WeaponSystem(this);
    this.actors = []; this.ais = [];
    this.player = null;
    this.phase = 'menu';
    this.time = 0; this.matchTime = RULES.matchTime;
    this.score = [0, 0];
    this.camYaw = Math.PI; this.camPitch = -0.12; this.camDist = 3.8; this.camDistCur = 3.8;
    this.lookVel = { x: 0, y: 0 };
    this.shakeAmt = 0;
    this.lockLostT = 0;
    this.spectate = null;
    this.paused = false;
    this.fps = 60; this._fpsAcc = 0; this._fpsN = 0;
    this.applyQuality(this.quality);
    // 待機画面用のアイドルカメラ
    this.camera.position.set(-30, 35, -60); this.camera.lookAt(0, 5, 0);
  }

  applyQuality(q) {
    this.quality = q;
    const pr = Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'mid' ? 1.5 : 1);
    this.renderer.setPixelRatio(pr);
    const size = q === 'high' ? 2048 : q === 'mid' ? 1024 : 512;
    this.sun.castShadow = q !== 'off';
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.weapons) this.weapons.particles.mat.uniforms.uScale.value = h * this.renderer.getPixelRatio() * 0.6;
  }

  _setupLights() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0x7f86c8, 0x2a2230, 0.75); s.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0x404058, 0.35); s.add(this.ambient);
    const sun = this.sun = new THREE.DirectionalLight(0xffa86a, 2.1);
    this.sunDir = new THREE.Vector3(-0.75, 0.38, -0.45).normalize();
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera; sc.left = -50; sc.right = 50; sc.top = 50; sc.bottom = -50; sc.near = 1; sc.far = 200;
    sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04;
    s.add(sun); s.add(sun.target);
    // 室内照明（近いビルに割り当て）
    this.roomLights = [];
    for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xffe2b0, 0, 15, 1.4); s.add(l); this.roomLights.push(l); }
    this._lightT = 0;
  }

  _setupSky() {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { sunDir: { value: this.sunDir } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; }`,
      fragmentShader: `varying vec3 vDir; uniform vec3 sunDir;
        float hash(vec3 p){ p=fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        void main(){
          float h = vDir.y;
          vec3 zenith = vec3(0.05,0.06,0.16);
          vec3 mid = vec3(0.22,0.17,0.38);
          vec3 horizon = vec3(0.95,0.48,0.32);
          vec3 col = mix(horizon, mid, smoothstep(0.0, 0.25, h));
          col = mix(col, zenith, smoothstep(0.2, 0.75, h));
          float sd = max(0.0, dot(normalize(vDir), normalize(sunDir)));
          col += vec3(1.0,0.55,0.25) * pow(sd, 8.0) * 0.6 + vec3(1.0,0.8,0.5) * pow(sd, 300.0) * 2.0;
          if (h < 0.0) col = mix(horizon*0.6, vec3(0.1,0.08,0.12), smoothstep(0.0,-0.2,h));
          float st = step(0.9975, hash(floor(vDir*420.0)));
          col += vec3(st) * smoothstep(0.25, 0.6, h) * 0.9;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(440, 32, 16), mat);
    this.sky.renderOrder = -1;
    this.scene.add(this.sky);
  }

  // ---------- 試合開始 ----------
  defaultSetup(allyKey = 'hakuyo') {
    const enemyKey = allyKey === 'hakuyo' ? 'ninomiya' : 'hakuyo';
    return { ally: clonePreset(allyKey), enemy: clonePreset(enemyKey) };
  }

  startMatch(setup, { skipCountdown = false } = {}) {
    for (const a of this.actors) this.scene.remove(a.model);
    this.actors = []; this.ais = [];
    this.city.reset();
    this.weapons.reset();
    this.setup = setup;
    this.teams = [setup.ally, setup.enemy];
    const spawn = [[[-20, -99], [-17, -103], [-23, -103]], [[20, 99], [17, 103], [23, 103]]];
    for (let team = 0; team < 2; team++) {
      const T = this.teams[team];
      T.members.forEach((m, i) => {
        const a = new Actor(this, { ...m, team, teamInfo: T, isPlayer: team === 0 && i === 0 });
        const [x, z] = spawn[team][i];
        a.pos.set(x, 0, z);
        a.yaw = a.aimYaw = team === 0 ? Math.PI : 0;
        a.aimPoint.set(x, 1.4, team === 0 ? z + 20 : z - 20);
        this.scene.add(a.model);
        this.actors.push(a);
        if (a.isPlayer) this.player = a;
        else this.ais.push(new AIController(this, a, team === 0 ? 0.9 : 0.85));
        a.marker.material.color.set(team === 0 ? 0x4fa8ff : 0xff4a4a);
        a.marker.visible = !a.isPlayer;
      });
    }
    this.score = [0, 0];
    this.matchTime = RULES.matchTime;
    this.camYaw = Math.PI; this.camPitch = -0.1;
    this.spectate = null;
    this.killLog = [];
    this.result = null;
    this.ui.onMatchStart(this);
    if (skipCountdown) { this.phase = 'playing'; this.countdown = 0; }
    else { this.phase = 'countdown'; this.countdown = RULES.countdown + 0.99; this._lastCount = -1; }
  }

  // ---------- 判定コールバック ----------
  onDamage(t, dmg, attacker, blocked) {
    if (attacker && attacker.isPlayer && t !== attacker) {
      this.ui.hitMarker(blocked, t.hp <= 0);
      audio.play(blocked ? 'shieldHit' : 'hit', null, 0.8);
    }
    if (t.isPlayer && dmg > 0) {
      this.ui.damageFlash(t.lastHitDir, this.camYaw);
      this.shake(Math.min(0.5, 0.1 + dmg / 80));
      audio.play('hurt');
    }
  }

  bailout(victim, killer) {
    if (victim.dead) return;
    victim.dead = true; victim.stats.deaths++;
    victim.shieldOn = false; victim.bagworm = false;
    if (!killer && victim.lastAttacker && this.time - victim.lastHitT < 8) killer = victim.lastAttacker;
    if (killer && killer.team !== victim.team) { killer.stats.kills++; this.score[killer.team] += RULES.killPoint; }
    else this.score[1 - victim.team] += RULES.killPoint;
    if (killer && killer.lockTarget === victim) killer.lockTarget = null;
    for (const a of this.actors) if (a.lockTarget === victim) a.lockTarget = null;
    this.weapons.bailoutFx(victim);
    audio.play('bailout', victim.pos);
    const kname = killer ? killer.name : '—';
    this.ui.killFeed(kname, victim.name, killer ? killer.team : 1 - victim.team, victim.team);
    if (victim.isPlayer) this.ui.bigMessage('緊急脱出', 'ベイルアウト', 2.5);
    else if (killer && killer.isPlayer) this.ui.bigMessage('撃破', victim.name, 1.4);
    this._checkWipe();
  }

  toggleBagworm(a, on) {
    if (a.bagworm === on) return;
    a.bagworm = on;
    audio.play('cloak', a.pos);
  }

  shake(amount, pos = null) {
    if (pos && this.player) amount *= Math.max(0, 1 - this.camera.position.distanceTo(pos) / 40);
    this.shakeAmt = Math.min(0.8, this.shakeAmt + amount);
  }

  _onTileBreak(tile, p) {
    const glass = tile.type === 'glass' || tile.type === 'door';
    audio.play(glass ? 'glass' : 'crumble', p);
    const P = this.weapons.particles;
    if (!glass) P.burst(tile.center, 10, new THREE.Color(0.55, 0.52, 0.48), 3, 1.4, 1.2, -0.3);
    if (tile.type === 'car') {
      this.weapons.explode(tile.center.clone(), { radius: 4.5, dmg: 25, wallDmg: 90 }, null);
    }
  }

  _checkWipe() {
    const alive = [0, 0];
    for (const a of this.actors) if (!a.dead) alive[a.team]++;
    if (this.phase !== 'playing') return;
    if (alive[0] === 0 || alive[1] === 0) {
      const survivor = alive[0] > 0 ? 0 : alive[1] > 0 ? 1 : -1;
      if (survivor >= 0) this.score[survivor] += RULES.survivalBonus;
      this.endMatch(survivor >= 0 ? '全滅' : '相打ち', survivor);
    }
  }

  endMatch(reason, survivor = -1) {
    if (this.phase === 'result') return;
    this.phase = 'result';
    audio.play('end');
    const winner = this.score[0] > this.score[1] ? 0 : this.score[1] > this.score[0] ? 1 : -1;
    this.result = { reason, winner, survivor, score: [...this.score],
      rows: this.actors.map(a => ({ name: a.name, team: a.team, kills: a.stats.kills, deaths: a.stats.deaths, dmg: Math.round(a.stats.dmg), alive: !a.dead, isPlayer: a.isPlayer })) };
    setTimeout(() => this.ui.showResult(this.result, this.teams), 1400);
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
      if (dot < 0.55) continue;
      if (!this.city.lineOfSight(eye, c)) continue;
      const s = (1 - dot) * 80 + dist * 0.3;
      if (s < bs) { bs = s; best = e; }
    }
    return best;
  }

  // ---------- プレイヤー入力 ----------
  _playerControl(dt) {
    const p = this.player, I = this.ui.input, S = this.ui.settings;
    // 視点（慣性つき）
    const sens = 0.0042 * S.sensitivity;
    const dx = I.lookDX, dy = I.lookDY * (S.invertY ? -1 : 1);
    I.lookDX = 0; I.lookDY = 0;
    if (I.looking) {
      // 指を離した時の慣性用に角速度を平滑化して記録
      const vx = dt > 0 ? dx * sens / dt : 0, vy = dt > 0 ? dy * sens / dt : 0;
      const k = dx !== 0 || dy !== 0 ? 0.5 : 0.12;
      this.lookVel.x += (vx - this.lookVel.x) * k; this.lookVel.y += (vy - this.lookVel.y) * k;
      this.camYaw -= dx * sens; this.camPitch -= dy * sens;
    } else {
      this.camYaw -= this.lookVel.x * dt; this.camPitch -= this.lookVel.y * dt;
      const k = Math.exp(-dt * 7); this.lookVel.x *= k; this.lookVel.y *= k;
      this.camYaw -= dx * sens; this.camPitch -= dy * sens;
    }
    if (I.lockPressed) { I.lockPressed = false; this.toggleLock(); }
    const lt = p.lockTarget;
    if (lt) {
      if (lt.dead) { p.lockTarget = null; }
      else {
        const c = lt.center(_v);
        const eye = p.eye(_v2);
        const tyaw = Math.atan2(-(c.x - eye.x), -(c.z - eye.z));
        let dy2 = tyaw - this.camYaw; dy2 = Math.atan2(Math.sin(dy2), Math.cos(dy2));
        const k = 1 - Math.exp(-dt * 7);
        this.camYaw += dy2 * k;
        const tp = Math.atan2(c.y - eye.y, Math.hypot(c.x - eye.x, c.z - eye.z)) - 0.05;
        this.camPitch += (tp - this.camPitch) * k;
        if (!this.city.lineOfSight(eye, c)) this.lockLostT += dt; else this.lockLostT = 0;
        if (this.lockLostT > 2.5 || eye.distanceTo(c) > 140) { p.lockTarget = null; audio.play('unlock'); }
      }
    }
    this.camPitch = Math.max(-1.2, Math.min(1.0, this.camPitch));
    // 移動
    const fx = -Math.sin(this.camYaw), fz = -Math.cos(this.camYaw);
    const rx = Math.cos(this.camYaw), rz = -Math.sin(this.camYaw);
    const mx = I.moveX, my = I.moveY;
    let wx = rx * mx + fx * my, wz = rz * mx + fz * my;
    const mag = Math.min(1, Math.hypot(mx, my));
    const l = Math.hypot(wx, wz);
    if (l > 1e-4) { wx /= l; wz /= l; }
    const inp = p.input;
    inp.mx = mag > 0 ? wx : 0; inp.mz = mag > 0 ? wz : 0;
    inp.speed = mag <= 0 ? 0 : mag < 0.65 ? BODY.walk * (0.35 + 0.65 * mag / 0.65) : BODY.walk + (BODY.run - BODY.walk) * Math.min(1, (mag - 0.65) / 0.35);
    if (I.walk) inp.speed = Math.min(inp.speed, BODY.walk);
    inp.attack = I.attack;
    inp.shield = I.shield;
    inp.jump = I.jumpPressed; I.jumpPressed = false;
    inp.dash = I.dashPressed; I.dashPressed = false;
    inp.opt = I.optPressed; I.optPressed = false;
    inp.swap = I.swapPressed; I.swapPressed = false;
    // 照準
    p.aimYaw = this.camYaw; p.aimPitch = this.camPitch;
    if (lt && !lt.dead) {
      const c = lt.center(new THREE.Vector3());
      const w = p.weapon;
      if (w.speed && !w.homing && !w.curve) c.addScaledVector(lt.vel, p.pos.distanceTo(lt.pos) / w.speed * 0.9);
      p.aimPoint.copy(c);
    } else {
      const cam = this.camera;
      const dir = _v.set(0, 0, -1).applyQuaternion(cam.quaternion);
      const o = _v2.copy(cam.position).addScaledVector(dir, this.camDistCur * 0.95);
      const range = 240;
      const wh = this.city.raycast(o, dir, range);
      const ah = this.weapons.rayActors(o, dir, wh ? wh.t : range, p, 0.5);
      const t = ah ? ah.t : wh ? wh.t : range;
      p.aimPoint.copy(o).addScaledVector(dir, Math.max(2, t));
    }
    if (inp.attack || inp.shield || lt) p.anim.aimT = Math.max(p.anim.aimT, 0.6);
  }

  // ---------- キャラ共通の更新 ----------
  updateActor(a, dt) {
    if (a.dead) return;
    const inp = a.input;
    a.cooldown -= dt; a.meleeCd -= dt; a.dashCd -= dt; a.optCd -= dt;
    a.slowT -= dt; a.weightT -= dt; a.ghT -= dt; a.lungeT -= dt; a.dashT -= dt;
    // トリオン
    if (!a.shieldOn) a.trion = Math.min(BODY.trion, a.trion + BODY.trionRegen * dt);
    if (a.bagworm) { a.trion -= OPTIONS.bagworm.drain * dt; if (a.trion <= 0) this.toggleBagworm(a, false); }
    // スワップ
    if (inp.swap) { a.slot = a.slot === 'main' ? 'sub' : 'main'; inp.swap = false; if (a.isPlayer) audio.play('swap'); }
    // シールド
    const want = inp.shield && a.trion > 1 && a.shieldOffT >= 0 && (a.shieldOn || a.shieldHP > 8);
    if (want && !a.shieldOn) audio.play('shieldOn', a.pos);
    a.shieldOn = want;
    if (a.shieldOn) { a.trion -= BODY.shieldDrain * dt; a.shieldOffT = 0; if (a.bagworm) this.toggleBagworm(a, false); }
    else { a.shieldOffT += dt; if (a.shieldOffT > 0.8) a.shieldHP = Math.min(BODY.shieldHP, a.shieldHP + BODY.shieldRegen * dt); }
    // 移動
    const spMul = a.speedMul() * (a.shieldOn ? 0.6 : 1);
    const tx = inp.mx * inp.speed * spMul, tz = inp.mz * inp.speed * spMul;
    if (inp.dash && a.dashCd <= 0 && a.trion >= BODY.dashCost) {
      a.trion -= BODY.dashCost; a.dashCd = BODY.dashCooldown; a.dashT = BODY.dashTime;
      if (Math.hypot(inp.mx, inp.mz) > 0.1) a.dashDir.set(inp.mx, 0, inp.mz).normalize(); else a.aimForward(a.dashDir);
      audio.play('dash', a.pos);
      this.weapons.particles.burst(a.center(_v), 10, new THREE.Color(0.6, 1.4, 2), 3, 0.3, 0.2);
    }
    if (a.dashT > 0) { const m = BODY.dashSpeed * (a.weightT > 0 ? 0.5 : 1); a.vel.x = a.dashDir.x * m; a.vel.z = a.dashDir.z * m; }
    else if (a.lungeT > 0) { a.vel.x = a.lungeDir.x; a.vel.z = a.lungeDir.z; }
    else {
      const acc = a.onGround ? 14 : (a.ghT > 0 ? 1.0 : 3.5);
      const k = 1 - Math.exp(-dt * acc);
      if (a.onGround || Math.hypot(tx, tz) > 0.1) { a.vel.x += (tx - a.vel.x) * k; a.vel.z += (tz - a.vel.z) * k; }
    }
    if (inp.jump && a.onGround) {
      a.vel.y = BODY.jump * (a.weightT > 0 ? 0.6 : 1); a.onGround = false; audio.play('jump', a.pos);
    }
    inp.jump = false;
    if (inp.opt) { this.weapons.useOption(a); inp.opt = false; }
    if (inp.attack && !(a.shieldOn && a.weapon.kind !== 'melee') && !(a.shieldOn && a.weapon.key === 'raygust')) this.weapons.tryAttack(a);
    a.landed = 0;
    this.city.moveBody(a, dt, BODY.gravity);
    if (a.landed > 6) { audio.play('land', a.pos); if (a.landed > 14) this.weapons.particles.burst(a.pos, 8, new THREE.Color(0.5, 0.5, 0.5), 2, 0.5, 0.5); }
    // 足音
    const sp = Math.hypot(a.vel.x, a.vel.z);
    if (a.onGround && sp > 1) { a.stepAcc += sp * dt; if (a.stepAcc > 2.3) { a.stepAcc = 0; audio.play('step', a.pos, a.isPlayer ? 1 : 0.7); } }
    // 向き
    let targetYaw = null;
    if (a.anim.aimT > 0 || a.shieldOn || a.lockTarget || a.anim.slashT > 0) targetYaw = a.aimYaw;
    else if (sp > 0.6) targetYaw = Math.atan2(-a.vel.x, -a.vel.z);
    if (targetYaw !== null && a.anim.slashT <= 0) {
      let d = targetYaw - a.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      a.yaw += d * (1 - Math.exp(-dt * 14));
    }
  }

  // ---------- カメラ ----------
  _updateCamera(dt) {
    const cam = this.camera;
    let focus = this.player;
    if (!focus || focus.dead) {
      if (!this.spectate || this.spectate.dead) this.spectate = this.actors.find(a => !a.dead && a.team === 0) || this.actors.find(a => !a.dead) || null;
      focus = this.spectate;
      if (focus && this.player && this.player.dead) this.camYaw += dt * 0.15;
    }
    if (!focus) return;
    const yaw = this.camYaw, pitch = this.camPitch;
    const head = _v.set(focus.pos.x, focus.pos.y + 1.55, focus.pos.z);
    const right = _v2.set(Math.cos(yaw), 0, -Math.sin(yaw));
    // 肩位置（壁際では寄せる）
    let sh = 0.78;
    const hs = this.city.raycast(head, right, sh + 0.25);
    if (hs) sh = Math.max(0, hs.t - 0.25);
    const pivot = head.clone().addScaledVector(right, sh);
    const fwd = _v3.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const back = fwd.clone().negate();
    let dist = this.camDist;
    const h = this.city.raycast(pivot, back, dist + 0.3);
    if (h) dist = Math.max(0.35, h.t - 0.3);
    // 距離の補間（急に縮めて、ゆっくり戻す）
    if (this.camDistCur === undefined) this.camDistCur = dist;
    this.camDistCur = dist < this.camDistCur ? dist : this.camDistCur + (dist - this.camDistCur) * (1 - Math.exp(-dt * 5));
    cam.position.copy(pivot).addScaledVector(back, this.camDistCur);
    cam.position.y += 0.15;
    if (this.shakeAmt > 0.001) {
      const s = this.shakeAmt * 0.35;
      cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; cam.position.z += (Math.random() - 0.5) * s;
      this.shakeAmt *= Math.exp(-dt * 7);
    }
    cam.rotation.set(pitch, yaw, 0);
    // 近すぎる場合はモデルを隠す
    if (this.player && !this.player.dead) this.player.model.visible = this.camDistCur > 0.8;
    // スナイパーはズーム
    const w = this.player && !this.player.dead ? this.player.weapon : null;
    const fov = w && w.kind === 'sniper' && (this.ui.input.attack || this.player.lockTarget) ? 46 : 62;
    if (Math.abs(cam.fov - fov) > 0.1) { cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 8)); cam.updateProjectionMatrix(); }
    audio.setListener(cam.position.x, cam.position.y, cam.position.z);
  }

  _updateLights(dt) {
    const c = this.camera.position;
    // 影カメラをプレイヤー周辺に追従（テクセルスナップ）
    const f = this.player && !this.player.dead ? this.player.pos : (this.spectate ? this.spectate.pos : c);
    const snap = 100 / this.sun.shadow.mapSize.x;
    const tx = Math.round(f.x / snap) * snap, tz = Math.round(f.z / snap) * snap;
    this.sun.target.position.set(tx, 0, tz);
    this.sun.position.set(tx + this.sunDir.x * 90, this.sunDir.y * 90, tz + this.sunDir.z * 90);
    this.sky.position.copy(c);
    this._lightT -= dt;
    if (this._lightT <= 0) {
      this._lightT = 0.4;
      const spots = this.city.lightSpots.map(s => ({ s, d: (s.x - c.x) ** 2 + (s.y - c.y) ** 2 * 4 + (s.z - c.z) ** 2 })).sort((a, b) => a.d - b.d);
      for (let i = 0; i < this.roomLights.length; i++) {
        const sp = spots[i];
        const l = this.roomLights[i];
        if (sp && sp.d < 60 * 60) { l.position.set(sp.s.x, sp.s.y, sp.s.z); l.intensity = 9; }
        else l.intensity = 0;
      }
    }
  }

  _updateMarkers() {
    const p = this.player;
    const cam = this.camera.position;
    for (const a of this.actors) {
      if (a.dead) continue;
      const d = a.pos.distanceTo(cam);
      a.model.visible = d < 170 && (a !== p || this.camDistCur > 0.8);
      if (a.isPlayer) { a.marker.visible = false; continue; }
      if (a.team === 0) { a.marker.visible = true; continue; }
      a._losT = (a._losT || 0) - 1;
      if (a._losT <= 0) { a._losT = 12; a._camLos = this.city.lineOfSight(cam, a.eye(_v)); }
      a.marker.visible = (a._camLos && d < 130 && !a.bagworm) || (p && p.lockTarget === a);
      a.marker.material.color.set(p && p.lockTarget === a ? 0xffdd33 : 0xff4a4a);
    }
  }

  // ---------- メインループ ----------
  update(dt, render = true) {
    this._fpsAcc += dt; this._fpsN++;
    if (this._fpsAcc > 0.5) { this.fps = this._fpsN / this._fpsAcc; this._fpsAcc = 0; this._fpsN = 0; }
    if (this.paused) { this.renderer.render(this.scene, this.camera); return; }
    this.time += dt;
    if (this.phase === 'menu') {
      const t = this.time * 0.05;
      this.camera.position.set(Math.cos(t) * 70, 32, Math.sin(t) * 70);
      this.camera.lookAt(0, 6, 0);
      this.city.update(dt, []);
      this.weapons.update(dt);
      this._updateLights(dt);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      const n = Math.floor(this.countdown);
      if (n !== this._lastCount) {
        this._lastCount = n;
        if (n > 0) { this.ui.bigMessage(String(n), '試合開始まで', 0.9); audio.play('countdown'); }
        else { this.ui.bigMessage('START', 'B級ランク戦 開始', 1.0); audio.play('start'); }
      }
      if (this.countdown <= 0) this.phase = 'playing';
    }
    const active = this.phase === 'playing';
    if (this.player && !this.player.dead && this.phase !== 'result') this._playerControl(dt);
    else { const I = this.ui.input; this.camYaw -= I.lookDX * 0.004; I.lookDX = 0; I.lookDY = 0; }
    if (this.player && (!active || this.player.dead)) { const inp = this.player.input; inp.attack = false; inp.shield = false; inp.mx = inp.mz = 0; inp.jump = inp.dash = inp.opt = false; if (this.phase === 'countdown') { this.player.input.speed = 0; } }
    if (!this._freezeAI) for (const ai of this.ais) ai.update(dt);
    else for (const ai of this.ais) { const i = ai.a.input; i.attack = i.shield = i.jump = i.dash = i.opt = false; i.mx = i.mz = i.speed = 0; }
    for (const a of this.actors) this.updateActor(a, dt);
    for (const a of this.actors) a.animate(dt, this.time);
    this.weapons.update(dt);
    this.city.update(dt, this.actors);
    this._updateCamera(dt);
    this._updateLights(dt);
    this._updateMarkers();
    if (active) {
      this.matchTime -= dt;
      if (this.matchTime <= 0) { this.matchTime = 0; this.endMatch('時間切れ'); }
    }
    this.ui.updateHUD(this, dt);
    if (render) this.renderer.render(this.scene, this.camera);
  }
}
