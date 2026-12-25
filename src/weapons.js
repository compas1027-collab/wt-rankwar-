// ===== 武器挙動・弾・爆発・斬撃・破壊判定・オプション =====
import * as THREE from 'three';
import { WEAPONS, OPTIONS, BODY } from './config.js';
import { audio } from './audio.js';

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const _c = new THREE.Color();
const _front = new THREE.Vector3(0, 0, 1);
// 近接4種の振る音・当たった音（3段目は Heavy を鳴らして重くする）
const MELEE_SND = {
  kogetsu: { swing: 'slashKogetsu', hit: 'slashHitKogetsu' },
  scorpion: { swing: 'slashScorpion', hit: 'slashHitScorpion' },
  raygust: { swing: 'slashRaygust', hit: 'slashHitRaygust' },
  senku: { swing: 'slashSenku', hit: 'slashHitSenku' },
};

function markRange(attr, count) {
  if (attr.clearUpdateRanges) attr.clearUpdateRanges();
  if (attr.addUpdateRange) attr.addUpdateRange(0, count);
  attr.needsUpdate = true;
}

// ---------- パーティクル（Points + シェーダー） ----------
class Particles {
  constructor(scene, cap = 2500) {
    this.cap = cap; this.n = 0;
    this.pos = new Float32Array(cap * 3); this.col = new Float32Array(cap * 3);
    this.size = new Float32Array(cap); this.alpha = new Float32Array(cap);
    this.vel = new Float32Array(cap * 3); this.life = new Float32Array(cap); this.max = new Float32Array(cap);
    this.grav = new Float32Array(cap); this.drag = new Float32Array(cap); this.s0 = new Float32Array(cap); this.grow = new Float32Array(cap);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('pcolor', this.aCol); g.setAttribute('size', this.aSize); g.setAttribute('alpha', this.aAlpha);
    g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 } },
      vertexShader: `attribute float size; attribute vec3 pcolor; attribute float alpha; varying vec3 vC; varying float vA; uniform float uScale;
        void main(){ vC=pcolor; vA=alpha; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=min(256.0, size*uScale/max(0.1,-mv.z)); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ vec2 d=gl_PointCoord-0.5; float r=dot(d,d)*4.0; if(r>1.0) discard; gl_FragColor=vec4(vC*(1.2-r*0.7), vA*(1.0-r)); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false; this.points.renderOrder = 5;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, color, life, size, grav = 0, drag = 0, grow = 0) {
    let i = this.n;
    if (i >= this.cap) i = (Math.random() * this.cap) | 0; else this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
    this.life[i] = life; this.max[i] = life; this.s0[i] = size; this.size[i] = size; this.alpha[i] = 1;
    this.grav[i] = grav; this.drag[i] = drag; this.grow[i] = grow;
  }
  burst(p, n, color, speed, life, size, grav = 0, up = 0) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1), sp = speed * (0.3 + Math.random() * 0.7);
      this.emit(p.x, p.y, p.z, Math.sin(b) * Math.cos(a) * sp, Math.cos(b) * sp + up, Math.sin(b) * Math.sin(a) * sp, color, life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.8), grav, 1.5);
    }
  }
  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const j = --this.n;
        if (i !== j) {
          for (let k = 0; k < 3; k++) { this.pos[i * 3 + k] = this.pos[j * 3 + k]; this.vel[i * 3 + k] = this.vel[j * 3 + k]; this.col[i * 3 + k] = this.col[j * 3 + k]; }
          this.life[i] = this.life[j]; this.max[i] = this.max[j]; this.s0[i] = this.s0[j]; this.grav[i] = this.grav[j]; this.drag[i] = this.drag[j]; this.grow[i] = this.grow[j];
        }
        continue;
      }
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i * 3] *= dr; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * dr - this.grav[i] * dt; this.vel[i * 3 + 2] *= dr;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const t = this.life[i] / this.max[i];
      this.alpha[i] = Math.min(1, t * 1.5);
      this.size[i] = this.s0[i] * (1 + (1 - t) * this.grow[i]);
      i++;
    }
    this.points.geometry.setDrawRange(0, this.n);
    // 使っている範囲だけGPUへ送る（使っていないときはアップロードしない）
    this.points.visible = this.n > 0;
    if (this.n > 0) {
      markRange(this.aPos, this.n * 3);
      markRange(this.aCol, this.n * 3);
      markRange(this.aSize, this.n);
      markRange(this.aAlpha, this.n);
    }
  }
}

export class WeaponSystem {
  constructor(game) {
    this.game = game;
    const scene = game.scene;
    this.scene = scene;
    this.particles = new Particles(scene);
    this.pending = [];
    // 弾
    this.projCap = 320;
    this.projs = [];
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.coreMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), coreMat, this.projCap);
    const trailMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.trailMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.05, 1, 6).translate(0, 0.5, 0), trailMat, this.projCap);
    for (const m of [this.coreMesh, this.trailMesh]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0;
      m.setColorAt(0, _c.set(1, 1, 1));
      scene.add(m);
    }
    this.trailMesh.renderOrder = 4;
    // ビーム
    this.beams = [];
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).translate(0, 0.5, 0),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 4; scene.add(mesh);
      this.beams.push({ mesh, t: 0, dur: 0.3, w: 0.05 });
    }
    // 斬撃
    this.slashGeos = {};
    this.slashes = [];
    for (let i = 0; i < 10; i++) {
      const mesh = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      mesh.rotation.order = 'YXZ'; mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 4; scene.add(mesh);
      this.slashes.push({ mesh, t: 0, dur: 0.22 });
    }
    // 爆発
    this.blasts = [];
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.0, 0.3), transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      mesh.visible = false; scene.add(mesh);
      this.blasts.push({ mesh, t: 0, dur: 0.45, r: 5 });
    }
    this.flashes = [];
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xffa040, 0, 26, 1.5); scene.add(l); this.flashes.push({ l, t: 0 }); }
    // 炸裂弾3種（メテオラ・トマホーク・サラマンダー）の爆発範囲を光の輪で0.3秒見せる
    // （単位半径の輪をプールし、scaleで実際の爆発半径へ合わせる。パーティクルは増やさない）
    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.9, 1.0, 48).rotateX(-Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 4; scene.add(mesh);
      this.rings.push({ mesh, t: 0, dur: 0.3, r: 5 });
    }
    // 旋空弧月：斬撃波が飛ぶ範囲（射程46m）を、光の線と終点の輪で見せる（メッシュのプールのみ、パーティクルは増やさない）
    this.waveGuides = [];
    const wgLineGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0);
    const wgRingGeo = new THREE.RingGeometry(0.78, 1.0, 28);
    for (let i = 0; i < 3; i++) {
      const line = new THREE.Mesh(wgLineGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      const ring = new THREE.Mesh(wgRingGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      for (const m of [line, ring]) { m.visible = false; m.frustumCulled = false; m.renderOrder = 4; scene.add(m); }
      this.waveGuides.push({ line, ring, t: 0, dur: 0.6, w: 0.16, r: 1.6, lineOp: 0.6, ringOp: 0.95 });
    }
    // グラスホッパー踏み台
    this.pads = [];
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.06, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.8, 0.5), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.04, 4, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.5, 0.8) }));
      ring.rotation.x = Math.PI / 2;
      g.add(plate, ring); g.visible = false; scene.add(g);
      this.pads.push({ g, t: 0 });
    }
    // スパイダーのワイヤー
    this.wireCap = 240;
    this.wires = [];
    this.wirePos = new Float32Array(this.wireCap * 6);
    const wg = new THREE.BufferGeometry();
    this.wireAttr = new THREE.BufferAttribute(this.wirePos, 3).setUsage(THREE.DynamicDrawUsage);
    wg.setAttribute('position', this.wireAttr); wg.setDrawRange(0, 0);
    this.wireLines = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: new THREE.Color(1.6, 1.8, 2.0), transparent: true, opacity: 0.9 }));
    this.wireLines.frustumCulled = false; scene.add(this.wireLines);
  }

  get actors() { return this.game.actors; }
  get city() { return this.game.city; }

  reset() {
    this.projs.length = 0; this.pending.length = 0; this.wires.length = 0;
    this.beams.forEach(b => { b.t = 0; b.mesh.visible = false; });
    this.slashes.forEach(s => { s.t = 0; s.mesh.visible = false; });
    this.blasts.forEach(b => { b.t = 0; b.mesh.visible = false; });
    this.rings.forEach(g => { g.t = 0; g.mesh.visible = false; });
    this.waveGuides.forEach(g => { g.t = 0; g.line.visible = false; g.ring.visible = false; });
    this.pads.forEach(p => { p.t = 0; p.g.visible = false; });
    this.particles.n = 0;
  }

  // ---------- 攻撃 ----------
  muzzle(a, out = new THREE.Vector3()) {
    // FPS視点のプレイヤー：カメラ（目）の位置から発射し、クロスヘア中心へ正確に飛ばす
    if (a.isPlayer && this.game.viewMode === 'fps' && !this.game.freeCam) {
      const cam = this.game.camera;
      const f = a.aimForward(_v3);
      out.copy(cam.position).addScaledVector(f, 0.35);
    } else if (!a.isPlayer && !a.model.visible || this.game.fastForward) {
      // 画面に出ていない隊員は姿勢の更新が省かれ、武器の表示位置が古いまま残る。早送り中も同じ。
      // その位置から撃つと弾が別の場所から出て当たらないので、いまの立ち位置から計算する
      const f = a.aimForward(_v3);
      out.set(a.pos.x + f.x * 0.75, a.pos.y + (a.crouch ? 0.95 : 1.3), a.pos.z + f.z * 0.75);
    } else {
      // 実際の武器位置から出す（見た目とトレーサーのズレを防ぐ）
      a.J.weapon.getWorldPosition(out);
      const f = a.aimForward(_v3);
      out.set(out.x + f.x * 0.55, out.y + 0.02, out.z + f.z * 0.55);
    }
    // 壁際の貫通対策：胸（しゃがみ中は低く）からマズルまでの間にコライダーがあれば、
    // 遮蔽物の手前（h.t - 0.05）へクランプして、壁越しに弾が発生するのを防ぐ
    const hs = (a.human && a.human.heightScale) || 1;
    _v1.set(a.pos.x, a.pos.y + (a.crouch ? 0.95 : 1.3) * hs, a.pos.z);
    _v2.subVectors(out, _v1);
    const md = _v2.length();
    if (md > 0.05) {
      _v2.divideScalar(md);
      const h = this.city.raycast(_v1, _v2, md);
      if (h) out.copy(_v1).addScaledVector(_v2, Math.max(0, h.t - 0.05));
    }
    return out;
  }

  startReload(a) {
    const w = a.weapon;
    if (!w.mag || a.reloadT > 0 || a.dead) return false;
    if ((a.mag[a.weaponKey] || 0) >= w.mag) return false;
    a.reloadT = a.reloadDur = w.reload;
    audio.play('reload', a.pos, a.isPlayer ? 1 : 0.7);
    if (a.isPlayer) this.game.ui.flash('リロード');
    return true;
  }

  tryAttack(a, force = false) {
    if (a.dead) return false;
    const w = a.weapon;
    // バッグワームは狙撃銃なら着たまま撃てる。それ以外の武器の攻撃では解除する
    if (a.bagworm && w.kind !== 'sniper') { this.game.toggleBagworm(a, false); }
    if (a.chameleon) { this.game.toggleChameleon(a, false); }
    if (w.kind !== 'melee' && a.reloadT > 0) return false;
    const ok = w.kind === 'melee' ? this.melee(a, w, force) : this.shoot(a, w, force);
    // 復活直後の無敵は自分が攻撃したら解除
    if (ok && a.invulnT > 0) a.invulnT = 0;
    return ok;
  }

  shoot(a, w, force = false) {
    if (!force && a.cooldown > 0) return false;
    if (a.reloadT > 0) return false;
    const key = a.weaponKey;
    if (w.mag && !force) {
      if ((a.mag[key] || 0) <= 0) { this.startReload(a); return false; }
    }
    if (a.trion < w.cost) { if (a.isPlayer) this.game.ui.flash('トリオン不足'); a.cooldown = 0.3; return false; }
    a.cooldown = 1 / w.rate;
    a.trion -= w.cost;
    if (w.mag && !force) a.mag[key] = Math.max(0, (a.mag[key] || 0) - 1);
    a.anim.shootT = w.kind === 'sniper' ? 0.25 : 0.1; a.anim.aimT = 1.2;
    a.anim.recoil = Math.min(1.2, (a.anim.recoil || 0) + (w.kind === 'sniper' ? 0.95 : w.model === 'cannon' ? 1.1 : 0.5));
    if (a.isPlayer) {
      this.game.camKick = Math.min(1.6, this.game.camKick + (w.kind === 'sniper' ? 1.1 : 0.32));
      this.game.camKickP = Math.min(1.2, this.game.camKickP + (w.kind === 'sniper' ? 0.9 : 0.22));
    }
    const o = this.muzzle(a, new THREE.Vector3());
    const dir = new THREE.Vector3().subVectors(a.aimPoint, o);
    if (dir.lengthSq() < 0.01) a.aimForward(dir);
    dir.normalize();
    // 拡散：エイム中は精度向上、移動・空中では悪化
    let spread = w.spread || 0;
    if (spread) {
      const moving = Math.hypot(a.vel.x, a.vel.z) > 1.8;
      spread *= (a.ads ? 0.32 : 1) * (moving ? 1.7 : 1) * (a.onGround ? 1 : 1.8) * (a.crouch ? 0.72 : 1);
      dir.x += (Math.random() - 0.5) * spread * 2; dir.y += (Math.random() - 0.5) * spread * 2; dir.z += (Math.random() - 0.5) * spread * 2;
      dir.normalize();
    }
    audio.play(w.sound, o);
    this.particles.burst(o, 4, _c.set(w.color).multiplyScalar(1.5), 2, 0.12, 0.25);
    if (w.beam) this._beamShot(a, w, o, dir);
    else if (w.hitscan) this._hitscan(a, w, o, dir);
    else {
      this._spawnProj(a, w, o, dir);
      if (w.tracerDur) this._tracerFlash(o, dir, w);
    }
    if (w.mag && !force && (a.mag[key] || 0) <= 0) this.startReload(a);
    return true;
  }

  _spawnProj(a, w, o, dir, lead = false) {
    if (this.projs.length >= this.projCap) this.projs.shift();
    const p = {
      w, owner: a, pos: o.clone(), vel: dir.clone().multiplyScalar(lead ? 55 : w.speed), life: lead ? 2.5 : w.range / w.speed, age: 0,
      color: lead ? new THREE.Color(0.05, 0.05, 0.05) : new THREE.Color(w.color).multiplyScalar(1.8), size: lead ? 0.2 : w.size, lead,
      target: null, curve: null, gravity: lead ? 4 : (w.gravity || 0),
    };
    if (!lead && w.gravity && !w.homing) {
      // 落ちる分だけ少し上へ撃ち、狙った所に届くようにする（遠いと手前の地面に落ちていた）
      const tf = Math.min(o.distanceTo(a.aimPoint), w.range) / w.speed;
      p.vel.y += 0.5 * w.gravity * tf;
    }
    if (!lead && w.homing) {
      p.target = a.lockTarget && !a.lockTarget.dead ? a.lockTarget : this._coneTarget(a, dir, 0.75, 95);
      // 打ち上げて弧を描く
      // 近い相手には弧を小さくする（曲がりきれずに飛び越えるのを防ぐ）。25m以上は従来通り
      const near = p.target ? Math.min(1, Math.max(0.08, o.distanceTo(p.target.pos) / 25)) : 1;
      p.arc = near;
      p.vel.addScaledVector(UP, w.speed * (0.25 + Math.random() * 0.25) * near);
      const r = _v1.crossVectors(dir, UP).normalize();
      p.vel.addScaledVector(r, (Math.random() - 0.5) * w.speed * 0.7 * near);
      p.vel.setLength(w.speed);
    }
    if (!lead && w.curve) {
      // 二次ベジェ。遮蔽物の陰に回り込む側を選ぶ
      const tgt = a.lockTarget && !a.lockTarget.dead ? a.lockTarget.center(new THREE.Vector3()) : a.aimPoint.clone();
      let dist = o.distanceTo(tgt);
      const lk = a.lockTarget && !a.lockTarget.dead ? a.lockTarget : null;
      if (lk) {
        // 着弾までに動く分だけ先を狙う（AIは難易度の偏差精度に従う）
        const off0 = Math.min(14, Math.max(3.5, dist * (w.curveOff || 0.38)));
        const lead0 = a.isPlayer ? 0.9 : 0.9 * (a.ai && a.ai.prof ? a.ai.prof.leadMul : 0.7);
        const tf = Math.min(1.2, (dist * 1.25 + off0 * 0.5) / w.speed);
        tgt.x += lk.vel.x * tf * lead0; tgt.z += lk.vel.z * tf * lead0;
        dist = o.distanceTo(tgt);
      }
      const mid = new THREE.Vector3().addVectors(o, tgt).multiplyScalar(0.5);
      const side = new THREE.Vector3().crossVectors(dir, UP).normalize();
      const off = Math.min(14, Math.max(3.5, dist * (w.curveOff || 0.38)));
      a._viperSide = -(a._viperSide || 1);
      let chosen = null;
      for (const sgn of [a._viperSide, -a._viperSide]) {
        const c = mid.clone().addScaledVector(side, off * sgn); c.y += 1.5;
        if (this.city.lineOfSight(o, c) && this.city.lineOfSight(c, tgt)) { chosen = c; break; }
      }
      if (!chosen) { chosen = mid.clone().addScaledVector(side, off * a._viperSide); chosen.y += 1.5; }
      const len = dist * 1.25 + off * 0.5;
      p.curve = { s: o.clone(), c: chosen, e: tgt, t: 0, dt: w.speed / Math.max(1, len) };
      // 曲がり切るまでに寿命が尽きないようにする
      p.life = Math.max(p.life, 1.15 / p.curve.dt + 0.5);
    }
    this.projs.push(p);
  }

  _coneTarget(a, dir, cosMin, maxD) {
    let best = null, bs = -1;
    for (const e of this.actors) {
      if (e.dead || e.team === a.team) continue;
      e.center(_v1).sub(a.pos); _v1.y -= 1.0;
      const d = _v1.length(); if (d > maxD) continue;
      const dot = _v1.dot(dir) / d;
      if (dot > cosMin && dot > bs) { bs = dot; best = e; }
    }
    return best;
  }

  // レイ vs キャラ（縦カプセル近似）skip: 貫通弾が命中済みのキャラを集合でスキップ
  rayActors(o, d, maxT, owner, rad = 0.45, skip = null) {
    let best = null, bt = maxT;
    for (const a of this.actors) {
      if (a.dead || a === owner || (owner && a.team === owner.team)) continue;
      if (skip && skip.has(a)) continue;
      const t = this._rayOne(o, d, bt, a, rad);
      if (t !== null && t < bt) { bt = t; best = a; }
    }
    return best ? { actor: best, t: bt } : null;
  }

  // 1体との交差距離（なければ null）
  _rayOne(o, d, maxT, a, rad) {
    // しゃがみ・身長差を見た目に合わせる（しゃがみ中の頭は約1.4m、立ちは1.8m×身長倍率）
    const hs = (a.human && a.human.heightScale) || 1;
    const px = a.pos.x, pz = a.pos.z, y0 = a.pos.y + 0.1, y1 = a.pos.y + (a.crouch ? 1.45 : 1.8) * hs;
    const wx = o.x - px, wz = o.z - pz;
    const dd = d.x * d.x + d.z * d.z;
    let res = null;
    const test = (t) => {
      t = Math.max(0, Math.min(maxT, t));
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (y > y1) return; // 頭上は空振り（y1 が実際の頭の上端。球面の膨らみで上に伸ばさない）
      const cy = Math.max(y0, y);
      const dist2 = (x - px) ** 2 + (y - cy) ** 2 + (z - pz) ** 2;
      if (dist2 < rad * rad) {
        const th = Math.max(0, t - Math.sqrt(Math.max(0, rad * rad - dist2)));
        if (res === null || th < res) res = th;
      }
    };
    test(dd > 1e-8 ? -(wx * d.x + wz * d.z) / dd : 0);
    if (Math.abs(d.y) > 1e-6) { test((y0 - o.y) / d.y); test((y1 - o.y) / d.y); }
    return res;
  }

  _headshotMul(w, hitY, target) {
    // 頭への命中は狙撃銃（kind === 'sniper'）だけ倍率がかかる（武器ごとに headMul で指定。なければ2倍）
    return (w && w.kind === 'sniper' && hitY >= target.pos.y + BODY.headY) ? (w.headMul || 2) : 1;
  }

  _hitscan(a, w, o, dir) {
    let origin = o.clone(), remain = w.range, end = null;
    for (let iter = 0; iter < 4 && remain > 0; iter++) {
      const wh = this.city.raycast(origin, dir, remain);
      const ah = this.rayActors(origin, dir, wh ? wh.t : remain, a);
      if (ah) {
        end = origin.clone().addScaledVector(dir, ah.t);
        const hm = this._headshotMul(w, end.y, ah.actor);
        audio.play(w.impactSound || 'impact', end);
        this.hitActor(ah.actor, w.dmg * hm, a, dir, { pierce: w.shieldPierce || 0, point: end, head: hm > 1 });
        break;
      }
      if (!wh) { end = origin.clone().addScaledVector(dir, remain); break; }
      end = wh.point;
      this._impactFx(wh.point, w.color, dir, 6, w.impactSound);
      if (wh.tile) {
        const broke = this.city.damageTile(wh.tile, w.wallDmg, wh.point, a);
        // ガラスや軽い物は貫通して進む
        if (broke && (wh.tile.type === 'glass' || wh.tile.type === 'door' || wh.tile.type === 'partition' || wh.tile.type === 'lamp')) {
          remain -= wh.t + 0.05; origin = wh.point.clone().addScaledVector(dir, 0.05); continue;
        }
      }
      break;
    }
    // イーグレット：細い弾道の線を0.2秒残す（tracerWidth/tracerDur）
    this._beamFx(o, end, w.color, w.tracerWidth || 0.035, w.tracerDur || 0.2);
  }

  // ライトニング：短く光る弾道（発射方向へ短い直線を一瞬だけ出す。連射しても重ならないよう短命）
  _tracerFlash(o, dir, w) {
    const len = w.tracerLen || 14;
    const hit = this.city.raycast(o, dir, len);
    const end = o.clone().addScaledVector(dir, hit ? hit.t : len);
    this._beamFx(o, end, w.color, w.tracerWidth || 0.04, w.tracerDur || 0.09);
  }

  _beamShot(a, w, o, dir) {
    const hits = this.city.raycastAll(o, dir, w.range);
    let pierced = 0, endT = w.range;
    for (const h of hits) {
      if (h.ground || (h.col && h.col.kind === 'bound')) { endT = h.t; break; }
      if (!h.tile) {
        // モールの外壁・柱・家具（staticWall）はビームを止める。
        // 市街地の床スラブ・階段など（static）は従来通り貫通させる
        if (h.col && h.col.kind === 'staticWall') {
          endT = h.t;
          this._impactFx(o.clone().addScaledVector(dir, h.t), w.color, dir, 10, w.impactSound);
          break;
        }
        continue;
      }
      if (!h.tile.alive) continue;
      const pt = o.clone().addScaledVector(dir, h.t);
      this.city.damageTile(h.tile, w.wallDmg, pt, a);
      this._impactFx(pt, w.color, dir, 10, w.impactSound);
      pierced++;
      if (pierced >= w.pierceWalls) { endT = h.t; break; }
    }
    // 経路上のキャラすべてを貫通
    for (const e of this.actors) {
      if (e.dead || e.team === a.team) continue;
      const h = this._rayOne(o, dir, endT, e, w.beamRadius || 0.7);
      if (h === null) continue;
      const pt = o.clone().addScaledVector(dir, h);
      const hm = this._headshotMul(w, pt.y, e);
      audio.play(w.impactSound || 'impact', pt);
      this.hitActor(e, w.dmg * hm, a, dir, { pierce: w.shieldPierce, point: pt, head: hm > 1 });
    }
    const end = o.clone().addScaledVector(dir, endT);
    // 見た目の太さを新しい当たり判定（beamRadius）に合わせる
    const bw = w.beamRadius || 0.32;
    // 一人称の自分だけ、光の筒を少し先から描く（目の位置が筒の中に入り、画面全体が光で埋まるのを防ぐ）
    const selfFps = a.isPlayer && this.game.viewMode === 'fps' && !this.game.freeCam;
    const vo = selfFps ? o.clone().addScaledVector(dir, Math.min(a.ads ? 16 : 4, endT * 0.5)) : o;
    this._beamFx(vo, end, w.color, bw, 0.55);
    this._beamFx(vo, end, 0xffffff, bw * 0.32, 0.4);
    for (let k = 0; k < 30; k++) {
      const t = Math.random();
      _v1.lerpVectors(o, end, t);
      this.particles.emit(_v1.x, _v1.y, _v1.z, (Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2, _c.setRGB(2, 0.6, 0.4), 0.6, 0.35, -1, 1);
    }
    this.game.shake(0.25, o);
  }

  melee(a, w, force = false) {
    if (!force && a.meleeCd > 0) return false;
    const now = this.game.time;
    a.combo = (now - a.lastMeleeT < w.comboWindow) ? (a.combo + 1) % 3 : 0;
    a.lastMeleeT = now;
    a.meleeCd = w.interval;
    const step = a.combo;
    a.anim.slashT = a.anim.slashDur = Math.min(0.3, w.interval * 0.9 + 0.04);
    a.anim.slashStep = step;
    // 踏み込み
    const tgt = (a.lockTarget && !a.lockTarget.dead) ? a.lockTarget : this._coneTarget(a, a.aimForward(_v2), 0.5, w.lunge);
    if (tgt) {
      const d = _v1.subVectors(tgt.pos, a.pos); d.y = 0;
      const dist = d.length();
      if (dist < w.lunge && dist > w.range * 0.6) {
        a.lungeT = 0.16; a.lungeDir.copy(d.normalize()).multiplyScalar(Math.min(26, (dist - w.range * 0.5) / 0.16));
      }
      a.yaw = a.aimYaw = Math.atan2(-(tgt.pos.x - a.pos.x), -(tgt.pos.z - a.pos.z));
    }
    const ms = MELEE_SND[w.key];
    audio.play(ms ? ms.swing + (step === 2 ? 'Heavy' : '') : (step === 2 || w.key === 'raygust' ? 'slashHeavy' : 'slash'), a.pos);
    this.pending.push({ t: 0.08, fn: () => this._meleeHit(a, w, step) });
    // 旋空弧月：斬撃波を前方へ飛ばす（トリオン消費）
    // 斬撃（0.08秒後）の解決後に飛ばし、近距離で同じ相手に斬撃と斬撃波が二重に当たらないようにする
    if (w.wave) {
      const wc = w.waveCost || 0;
      if (a.trion >= wc) {
        a.trion -= wc;
        this.pending.push({ t: 0.1, fn: () => this._spawnWave(a, w) });
      } else if (a.isPlayer) this.game.ui.flash('トリオン不足（斬撃波）');
    }
    return true;
  }

  _spawnWave(a, w) {
    if (a.dead) return;
    const ww = this._waveWeapon || (this._waveWeapon = {
      key: 'senkuWave', name: w.name, kind: 'shooter', model: 'wave', color: w.color,
      dmg: w.waveDmg, speed: w.waveSpeed, range: w.waveRange, wallDmg: w.waveWallDmg, size: w.waveSize,
      shieldPierce: w.wavePierce || 0.3, explosive: false, homing: false, curve: false, gravity: 0,
      impactSound: MELEE_SND[w.key] ? MELEE_SND[w.key].hit : null,
    });
    const cp = Math.cos(a.aimPitch || 0);
    const dir = new THREE.Vector3(-Math.sin(a.aimYaw) * cp, Math.sin(a.aimPitch || 0), -Math.cos(a.aimYaw) * cp).normalize();
    const fpsSelf = a.isPlayer && this.game.viewMode === 'fps' && !this.game.freeCam;
    const o = a.center(new THREE.Vector3()); o.y += 0.25; o.addScaledVector(dir, fpsSelf ? 1.7 : 0.7);
    // 斬撃波が飛ぶ範囲（射程の終点まで）を光の線と終点の輪で示す
    this._waveGuideFx(o, dir, w);
    if (this.projs.length >= this.projCap) this.projs.shift();
    // 直前の斬撃で当てた相手には斬撃波を当てない（近距離での二重ヒット防止）
    const preHit = (a._lastSlashHits && this.game.time - a._lastSlashT < 0.25) ? a._lastSlashHits : null;
    const p = {
      w: ww, owner: a, pos: o, vel: dir.multiplyScalar(ww.speed), life: ww.range / ww.speed, age: 0,
      color: new THREE.Color(w.color).multiplyScalar(1.35), size: ww.size, lead: false,
      target: null, curve: null, gravity: 0, wave: true, hitSet: new Set(preHit || []),
    };
    this.projs.push(p);
    audio.play('senkuWave', o);
    this.particles.burst(o, 6, _c.set(w.color).multiplyScalar(1.2), 2.5, 0.2, 0.14, 0, 1);
  }

  _meleeHit(a, w, step) {
    if (a.dead) return;
    const o = a.center(new THREE.Vector3()); o.y += 0.2;
    const f = new THREE.Vector3(-Math.sin(a.yaw), 0, -Math.cos(a.yaw));
    const cosHalf = Math.cos(THREE.MathUtils.degToRad(w.arc / 2));
    const dmg = w.dmg[step];
    let hit = false, hitOpen = false, hitPt = null;
    const hitSet = new Set();
    for (const e of this.actors) {
      if (e.dead || e.team === a.team) continue;
      _v1.subVectors(e.pos, a.pos); const dy = _v1.y; _v1.y = 0;
      const d = _v1.length();
      if (d > w.range + 0.5 || Math.abs(dy) > 2.2) continue;
      if (d > 0.5 && _v1.dot(f) / d < cosHalf) continue;
      const pt = e.center(new THREE.Vector3());
      if (!this.city.lineOfSight(o, pt)) continue;
      const blocked = this.hitActor(e, dmg, a, _v1.normalize(), { melee: true, point: pt });
      if (!blocked) hitOpen = true;
      if (!hitPt) hitPt = pt;
      hitSet.add(e);
      hit = true;
    }
    if (w.wave) { a._lastSlashHits = hitSet; a._lastSlashT = this.game.time; }
    const broke = this.city.damageArc(o, f, w.range + 0.4, cosHalf, w.wallDmg * (step === 2 ? 1.6 : 1), a);
    this._slashFx(a, w, step);
    if (hit) {
      // 当たった音：武器ごとに別の音色、3段目は Heavy
      const ms = MELEE_SND[w.key];
      if (ms) audio.play(ms.hit + (step === 2 ? 'Heavy' : ''), hitPt || a.pos);
      // 自分の刀が敵に当たった時だけ 0.04秒の hitstop（スコーピオンは3段目のみ）。
      // 既存の onDamage 側の hitstop は近接の命中では止めているので二重にならない（時計も足さず max で重ねる）
      if (hitOpen && a.isPlayer && (w.key !== 'scorpion' || step === 2)) {
        this.game.hitstop = Math.max(this.game.hitstop, 0.04);
      }
    }
    if (hit || broke) this.game.shake(0.12, a.pos);
  }

  // 旋空弧月の斬撃波：飛ぶ範囲（射程）を光の線＋終点の輪で示す
  _waveGuideFx(o, dir, w) {
    const gd = this.waveGuides.find(x => x.t <= 0) || this.waveGuides[0];
    const range = w.waveRange || 46;
    gd.t = gd.dur = Math.max(0.3, range / (w.waveSpeed || 78) + 0.12);
    _v1.copy(dir).normalize();
    gd.line.position.copy(o);
    gd.line.quaternion.setFromUnitVectors(UP, _v1);
    gd.line.scale.set(gd.w, range, gd.w);
    gd.line.material.color.set(w.color).multiplyScalar(1.6);
    gd.line.material.opacity = gd.lineOp;
    gd.line.visible = true;
    gd.ring.position.copy(o).addScaledVector(_v1, range);
    gd.ring.quaternion.setFromUnitVectors(_front, _v1);
    gd.ring.scale.setScalar(gd.r);
    gd.ring.material.color.set(w.color).multiplyScalar(2.0);
    gd.ring.material.opacity = gd.ringOp;
    gd.ring.visible = true;
  }

  // ---------- ダメージ ----------
  hitActor(t, dmg, attacker, dir, opts = {}) {
    if (!t || t.dead) return false;
    const game = this.game;
    let blocked = false, absorbedAmt = 0;
    const point = opts.point || t.center(new THREE.Vector3());
    // 復活直後の無敵時間中はダメージを受けない（自分が攻撃すると解除される）
    if (t.invulnT > 0) {
      this.particles.burst(point, 4, _c.setRGB(0.6, 1.4, 2.0), 2.4, 0.2, 0.18);
      return false;
    }
    if (!opts.ignoreShield && t.shieldOn && dir) {
      const f = t.aimForward(_v3);
      const facing = -(f.x * dir.x + f.z * dir.z) / Math.max(1e-6, Math.hypot(dir.x, dir.z));
      if (facing > 0.25) {
        const pierce = opts.pierce || 0;
        const rg = t.weapon.key === 'raygust';
        const absorbed = dmg * (1 - pierce);
        const shieldDmg = absorbed * (rg ? 0.45 : 1) * (opts.melee ? 1.3 : 1);
        t.shieldHP -= shieldDmg;
        t.trion = Math.max(0, t.trion - shieldDmg * BODY.shieldCostRatio);
        absorbedAmt = shieldDmg;
        dmg = dmg * pierce;
        if (rg) { dmg *= (1 - t.weapon.shieldGuard); t.shieldFlashT = 0.28; }
        blocked = true;
        audio.play('shieldHit', point);
        this.particles.burst(point, 8, _c.setRGB(0.6, 1.4, 2.0), 4, 0.25, 0.2);
        if (t.shieldHP <= 0) {
          t.shieldHP = 0; t.shieldOn = false; t.shieldOffT = -1.5; // 破壊後クールダウン
          audio.play('shieldBreak', point);
          this.particles.burst(point, 30, _c.setRGB(0.6, 1.4, 2.0), 7, 0.5, 0.25);
        }
      }
    }
    if (t.weapon.key === 'raygust' && !blocked) dmg *= (1 - t.weapon.guard);
    if (opts.weight) { t.weightT = 6; }
    if (dmg <= 0.01) { game.onDamage(t, 0, attacker, true, !!opts.head, point, absorbedAmt, !!opts.melee); return blocked; }
    t.hp -= dmg;
    // 攻撃者がいる時だけ撃破の記録を更新する（車の爆発・自爆など攻撃者なしのダメージで上書きしない）
    if (attacker) { t.lastHitT = game.time; t.lastAttacker = attacker; }
    if (dir) t.lastHitDir.copy(dir);
    t.anim.hitT = Math.min(0.3, 0.1 + dmg / 200);
    if (attacker) attacker.stats.dmg += Math.min(dmg, dmg + t.hp);
    // トリオン漏出
    this.particles.burst(point, Math.min(20, 4 + dmg / 4 | 0), _c.setRGB(0.5, 1.6, 2.2), 3.5, 0.5, 0.18, 1);
    game.onDamage(t, dmg, attacker, blocked, !!opts.head, point, absorbedAmt, !!opts.melee);
    if (t.hp <= 0) { t.hp = 0; game.bailout(t, attacker); }
    return blocked;
  }

  explode(p, w, owner) {
    const radius = w.radius;
    const broke = this.city.explode(p, radius, w.wallDmg, owner);
    for (const e of this.actors) {
      if (e.dead || (owner && e.team === owner.team && e !== owner)) continue;
      const c = e.center(_v1);
      const d = c.distanceTo(p);
      if (d > radius) continue;
      let dmg = w.dmg * (1 - 0.65 * d / radius);
      if (e === owner) dmg *= 0.25;
      if (!this.city.lineOfSight(p, c)) dmg *= 0.35;
      const dir = new THREE.Vector3().subVectors(c, p).normalize();
      this.hitActor(e, dmg, e === owner ? null : owner, dir, { point: c.clone() });
      e.vel.addScaledVector(dir, 6 * (1 - d / radius)); e.vel.y += 3 * (1 - d / radius);
    }
    this._blastFx(p, radius);
    this._blastRingFx(p, w);
    audio.play(w.explosionSound || 'explosion', p);
    // 画面の揺れは、自分が起こした爆発が近い時だけ軽く（遠い爆発・他人の爆発では揺らさない）
    const pl = this.game.player;
    if (owner && owner === pl && !pl.dead) {
      const pd = this.game.camera.position.distanceTo(p);
      if (pd < 18) this.game.shake(0.22 * (1 - pd / 18));
    }
    return broke;
  }

  // ---------- オプション ----------
  // slot: 1＝1枠目（loadout.opt・optCd）、2＝2枠目（loadout.opt2・optCd2）
  // トリオンは共通で、待ち時間（失敗時の短い待ち時間も）は使った枠だけに入る
  useOption(a, slot = 1) {
    if (a.dead) return false;
    const s = slot === 2 ? 2 : 1;
    const o = OPTIONS[s === 2 ? a.loadout.opt2 : a.loadout.opt];
    if (!o) return false;
    const cdKey = s === 2 ? 'optCd2' : 'optCd';
    if (a[cdKey] > 0) return false;
    if (o.key === 'bagworm') { this.game.toggleBagworm(a, !a.bagworm); a[cdKey] = o.cooldown; return true; }
    if (o.key === 'chameleon') {
      if (!a.chameleon) {
        if (a.trion < o.cost) { if (a.isPlayer) this.game.ui.flash('トリオン不足'); return false; }
        a.trion -= o.cost;
      }
      this.game.toggleChameleon(a, !a.chameleon); a[cdKey] = o.cooldown; return true;
    }
    if (o.key === 'teleporter') {
      if (a.trion < o.cost) { if (a.isPlayer) this.game.ui.flash('トリオン不足'); return false; }
      if (!this._teleport(a, o, s)) return false;
      a.trion -= o.cost; a[cdKey] = o.cooldown; return true;
    }
    if (o.key === 'escudo') {
      if (a.trion < o.cost) { if (a.isPlayer) this.game.ui.flash('トリオン不足'); return false; }
      if (!this._escudo(a, o, s)) return false;
      a.trion -= o.cost; a[cdKey] = o.cooldown; return true;
    }
    if (a.trion < o.cost) { if (a.isPlayer) this.game.ui.flash('トリオン不足'); return false; }
    a.trion -= o.cost; a[cdKey] = o.cooldown;
    if (o.key === 'grasshopper') {
      const pad = this.pads.find(p => p.t <= 0) || this.pads[0];
      pad.t = 1.4; pad.g.visible = true;
      pad.g.position.set(a.pos.x, a.pos.y + 0.03, a.pos.z);
      pad.g.rotation.set(0, a.yaw, 0);
      let dx = a.input.mx, dz = a.input.mz;
      const len = Math.hypot(dx, dz);
      if (len < 0.1) { const f = a.aimForward(_v1); dx = f.x; dz = f.z; } else { dx /= len; dz /= len; }
      a.vel.y = 19;
      a.vel.x = dx * 11; a.vel.z = dz * 11;
      a.ghT = 0.9; a.onGround = false;
      audio.play('jumpPad', a.pos);
      this.particles.burst(pad.g.position, 18, _c.setRGB(0.4, 2.0, 0.6), 5, 0.4, 0.25, 0, 2);
      return true;
    }
    if (o.key === 'spider') { this._placeWeb(a); return true; }
    if (o.key === 'lead') {
      const m = this.muzzle(a, new THREE.Vector3());
      const dir = new THREE.Vector3().subVectors(a.aimPoint, m).normalize();
      this._spawnProj(a, WEAPONS.asteroid, m, dir, true);
      a.anim.shootT = 0.2; a.anim.aimT = 1;
      audio.play('lead', m);
      return true;
    }
    return false;
  }

  // テレポーター：視線方向へ最大 range の短距離ワープ
  _teleport(a, o, slot = 1) {
    const game = this.game;
    const eye = a.eye(new THREE.Vector3());
    let yaw = a.aimYaw, pitch = a.aimPitch || 0;
    if (a.isPlayer && !game.freeCam) { yaw = game.camYaw; pitch = game.camPitch; }
    const cp = Math.cos(pitch);
    const dir = new THREE.Vector3(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp).normalize();
    const hit = this.city.raycast(eye, dir, o.range);
    const dist = Math.min(o.range, hit ? hit.t - 0.7 : o.range);
    if (dist < 2.5) { if (a.isPlayer) game.ui.flash('テレポート先がふさがれている'); a[slot === 2 ? 'optCd2' : 'optCd'] = 0.4; return false; }
    const dest = eye.clone().addScaledVector(dir, dist);
    // 戦場の端（playHalf）の外へはワープできない。端の手前で止める
    const H = this.city.playHalf != null ? this.city.playHalf : this.city.worldHalf;
    const L = Math.max(0, H - 0.6);
    dest.x = Math.max(-L, Math.min(L, dest.x)); dest.z = Math.max(-L, Math.min(L, dest.z));
    let ny = dest.y - 1.62;
    const gy = this.city.groundHeight(dest.x, dest.z, 0.25, ny + 0.6);
    if (ny < gy) ny = gy;
    const start = a.center(new THREE.Vector3());
    a.pos.set(dest.x, ny, dest.z); a.prevPos.copy(a.pos);
    a.vel.set(0, 0, 0); a.onGround = false;
    a.anim.shootT = 0.15;
    audio.play('teleport', a.pos);
    this.particles.burst(start, 26, _c.setRGB(1.1, 0.7, 2.0), 6, 0.45, 0.3);
    this.particles.burst(a.center(_v1), 22, _c.setRGB(1.2, 0.8, 2.2), 5, 0.4, 0.28);
    this._beamFx(start, a.center(new THREE.Vector3()), 0xb28cff, 0.1, 0.25);
    if (a.isPlayer) game.ui.flash('テレポーター！');
    return true;
  }

  // エスクード：前方に破壊可能な物理シールド壁を展開
  _escudo(a, o, slot = 1) {
    const f = a.aimForward(new THREE.Vector3());
    const cx = a.pos.x + f.x * 2.1, cz = a.pos.z + f.z * 2.1;
    const alongX = Math.abs(f.z) >= Math.abs(f.x); // 主にZ方向を向くなら壁はX方向に広がる
    const tile = this.city.spawnEscudo(a, cx, a.pos.y, cz, alongX, o);
    if (!tile) { if (a.isPlayer) this.game.ui.flash('エスクードを展開できない'); a[slot === 2 ? 'optCd2' : 'optCd'] = 0.5; return false; }
    audio.play('escudo', tile.center);
    const c = tile.center;
    for (let i = 0; i < 18; i++) {
      const t = Math.random() * 2 - 1;
      this.particles.emit(c.x + (alongX ? t * o.width * 0.5 : 0), a.pos.y + 0.1 + Math.random() * o.height, c.z + (alongX ? 0 : t * o.width * 0.5), 0, 0.8 + Math.random(), 0, _c.setRGB(0.5, 1.5, 2.0), 0.5, 0.25, 0, 1);
    }
    if (a.isPlayer) this.game.ui.flash('エスクード展開');
    return true;
  }

  _placeWeb(a) {
    const f = a.aimForward(new THREE.Vector3());
    const c = new THREE.Vector3(a.pos.x + f.x * 1.6, a.pos.y + 0.5, a.pos.z + f.z * 1.6);
    const anchors = [];
    for (let i = 0; i < 8; i++) {
      const ang = a.aimYaw + i / 8 * Math.PI * 2;
      const d = new THREE.Vector3(-Math.sin(ang), (i % 2 ? 0.08 : -0.02), -Math.cos(ang)).normalize();
      for (const hy of [0.35, 1.25]) {
        const o = c.clone(); o.y = a.pos.y + hy;
        const h = this.city.raycast(o, d, 9);
        anchors.push(h ? h.point : o.clone().addScaledVector(d, 6 + Math.random() * 3));
      }
    }
    const segs = [];
    // 中心から放射状に張る
    const c1 = c.clone(); c1.y = a.pos.y + 0.35; const c2 = c.clone(); c2.y = a.pos.y + 1.2;
    anchors.forEach((p, i) => segs.push([i % 2 ? c2 : c1, p]));
    for (let i = 0; i < anchors.length; i++) {
      const j = (i + 2) % anchors.length, k = (i + 5) % anchors.length;
      segs.push([anchors[i], anchors[j]]);
      if (i % 4 === 0) segs.push([anchors[i], anchors[k]]);
    }
    for (const [p, q] of segs) {
      if (this.wires.length >= this.wireCap) this.wires.shift();
      this.wires.push({ a: p, b: q, team: a.team, life: 30, owner: a });
    }
    audio.play('wire', c);
  }

  // ---------- 演出 ----------
  _impactFx(p, color, dir, n = 6, snd = 'impact') {
    _c.set(color).multiplyScalar(1.6);
    for (let k = 0; k < n; k++) {
      this.particles.emit(p.x, p.y, p.z, -dir.x * 3 + (Math.random() - 0.5) * 5, Math.random() * 4, -dir.z * 3 + (Math.random() - 0.5) * 5, _c, 0.3 + Math.random() * 0.2, 0.15, 9, 1);
    }
    this.particles.emit(p.x, p.y, p.z, 0, 0.5, 0, _c.setRGB(0.5, 0.5, 0.55), 0.6, 0.6, -0.5, 1, 2);
    audio.play(snd || 'impact', p);
  }

  _beamFx(a, b, color, width, dur) {
    const bm = this.beams.find(x => x.t <= 0) || this.beams[0];
    bm.t = dur; bm.dur = dur; bm.w = width;
    const len = a.distanceTo(b);
    bm.mesh.position.copy(a);
    _v1.subVectors(b, a).normalize();
    bm.mesh.quaternion.setFromUnitVectors(UP, _v1);
    bm.mesh.scale.set(width, len, width);
    bm.mesh.material.color.set(color).multiplyScalar(2);
    bm.mesh.material.opacity = 1;
    bm.mesh.visible = true;
  }

  _slashFx(a, w, step) {
    const s = this.slashes.find(x => x.t <= 0) || this.slashes[0];
    s.mesh.geometry = this._slashGeo(w);
    const big = step === 2; // 3段目は斬撃の光を少し大きく・少し長めに
    s.t = s.dur = w.key === 'scorpion' ? (big ? 0.17 : 0.14) : (big ? 0.27 : 0.24);
    const fpsSelf = a.isPlayer && this.game.viewMode === 'fps' && !this.game.freeCam;
    if (fpsSelf) {
      // FPS：カメラの目の前、画面中央より下に小さな斬撃アークを出す（体を囲む大きなリングは出さない）。
      // アークの上端が照準（画面中央）に届かない高さ・大きさに抑えて、視界を隠さない。
      const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw);
      const ey = (a.crouch ? 1.08 : 1.62) * ((a.human && a.human.heightScale) || 1);
      s.mesh.position.set(a.pos.x + fx * 1.4, a.pos.y + ey - 0.7, a.pos.z + fz * 1.4);
      s.mesh.rotation.set(Math.PI / 2, a.yaw, step === 1 ? 0.7 : step === 2 ? 0 : -0.7);
      s.baseScale = big ? 0.135 : 0.115;
    } else {
      s.mesh.position.set(a.pos.x, a.pos.y + 1.15, a.pos.z);
      s.mesh.rotation.set(0, a.yaw, step === 2 ? 1.35 : step === 0 ? 0.25 : -0.25);
      s.baseScale = big ? 1.28 : 1;
    }
    s.mesh.scale.setScalar(s.baseScale);
    s.mesh.material.color.set(w.color).multiplyScalar((w.key === 'kogetsu' || w.key === 'senku' ? (fpsSelf ? 1.2 : 2.0) : 1.6) * (big ? 1.15 : 1));
    s.mesh.visible = true;
    // 刀身の残光
    const f = a.forward(_v1);
    if (!fpsSelf) {
      for (let k = 0; k < (w.key === 'kogetsu' || w.key === 'senku' ? 14 : 8); k++) {
        const ang = a.yaw + (Math.random() - 0.5) * THREE.MathUtils.degToRad(w.arc);
        const r = w.range * (0.6 + Math.random() * 0.4);
        this.particles.emit(a.pos.x - Math.sin(ang) * r, a.pos.y + 1.0 + Math.random() * 0.4, a.pos.z - Math.cos(ang) * r, f.x, 0.5, f.z, _c.set(w.color).multiplyScalar(1.5), 0.3, 0.2, 0, 2);
      }
    }
  }

  _slashGeo(w) {
    let g = this.slashGeos[w.key];
    if (!g) {
      const arc = THREE.MathUtils.degToRad(w.arc);
      g = this.slashGeos[w.key] = new THREE.RingGeometry(w.range * 0.35, w.range + 0.2, 28, 1, Math.PI / 2 - arc / 2, arc).rotateX(-Math.PI / 2);
    }
    return g;
  }

  // 初回の斬撃・爆発・ビームで起きるジオメトリ生成／コンパイルの引っかかりを先につぶす
  prewarm() {
    for (const k in WEAPONS) if (WEAPONS[k].kind === 'melee') this._slashGeo(WEAPONS[k]);
    // パーティクル・弾・ビーム・爆発のバッファは生成済み。一度だけ描画しておく
    if (this.particles.n === 0) {
      _c.setRGB(1, 1, 1);
      this.particles.emit(0, -50, 0, 0, 0, 0, _c, 0.01, 0.01, 0, 0, 0);
      this.particles.update(0.02);
    }
  }

  _blastFx(p, radius) {
    const b = this.blasts.find(x => x.t <= 0) || this.blasts[0];
    b.t = b.dur; b.r = radius; b.mesh.position.copy(p); b.mesh.visible = true;
    const fl = this.flashes.find(f => f.t <= 0) || this.flashes[0];
    fl.t = 0.4; fl.l.position.copy(p); fl.l.position.y += 1; fl.l.intensity = 60;
    this.particles.burst(p, 50, _c.setRGB(2.4, 1.0, 0.3), 14, 0.7, 0.4, 6);
    this.particles.burst(p, 25, _c.setRGB(1.4, 1.2, 1.0), 6, 1.2, 0.8, -1);
  }

  // 炸裂弾3種の爆発範囲（w.radius）を光の輪で示す。輪は0.3秒で消える
  _blastRingFx(p, w) {
    if (w.key !== 'meteora' && w.key !== 'tomahawk' && w.key !== 'salamander') return;
    const g = this.rings.find(x => x.t <= 0) || this.rings[0];
    g.t = g.dur = 0.3; g.r = w.radius;
    // 地面が近ければ地面に、浮いた爆発なら爆発点の高さに輪を置く（地面にめり込んだ爆発でも見えるように）
    const gy = this.city.groundHeight(p.x, p.z, 0.15, p.y + 1.0);
    const ry = (p.y - gy <= 2.5) ? gy + 0.06 : p.y + 0.06;
    g.mesh.position.set(p.x, ry, p.z);
    g.mesh.material.color.set(w.color).multiplyScalar(2.0);
    g.mesh.material.opacity = 0.95;
    g.mesh.scale.setScalar(w.radius * 0.72);
    g.mesh.visible = true;
  }

  bailoutFx(a) {
    const p = a.center(new THREE.Vector3());
    for (let k = 0; k < 120; k++) {
      const ang = Math.random() * Math.PI * 2, r = Math.random() * 0.5;
      this.particles.emit(p.x + Math.cos(ang) * r, a.pos.y + Math.random() * 1.8, p.z + Math.sin(ang) * r,
        Math.cos(ang) * 1.5, 2 + Math.random() * 8, Math.sin(ang) * 1.5, _c.setRGB(0.8, 1.6, 2.4), 1.2 + Math.random(), 0.25, -2, 0.5);
    }
    this._beamFx(new THREE.Vector3(a.pos.x, a.pos.y, a.pos.z), new THREE.Vector3(a.pos.x, a.pos.y + 60, a.pos.z), 0x9fd8ff, 0.5, 1.2);
  }

  // ---------- 毎フレーム ----------
  update(dt) {
    // 遅延処理
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]; p.t -= dt;
      if (p.t <= 0) { this.pending.splice(i, 1); p.fn(); }
    }
    this._updateProjs(dt);
    for (const b of this.beams) if (b.t > 0) {
      b.t -= dt;
      // 浮動小数の端数を切り上げて、指定時間（イーグレットは0.2秒=12ステップ）で消す
      if (b.t <= 1e-4) { b.t = 0; b.mesh.material.opacity = 0; b.mesh.visible = false; continue; }
      const k = Math.max(0, b.t / b.dur);
      b.mesh.material.opacity = k; b.mesh.scale.x = b.mesh.scale.z = b.w * (0.4 + 0.6 * k);
    }
    for (const s of this.slashes) if (s.t > 0) {
      s.t -= dt; const k = Math.max(0, s.t / s.dur);
      s.mesh.material.opacity = k; s.mesh.scale.setScalar((s.baseScale || 1) * (0.85 + (1 - k) * 0.25));
      if (s.t <= 0) s.mesh.visible = false;
    }
    for (const b of this.blasts) if (b.t > 0) {
      b.t -= dt; const k = 1 - Math.max(0, b.t / b.dur);
      b.mesh.scale.setScalar(0.3 + b.r * Math.sqrt(k)); b.mesh.material.opacity = (1 - k) * 0.9;
      if (b.t <= 0) b.mesh.visible = false;
    }
    for (const g of this.rings) if (g.t > 0) {
      g.t -= dt;
      // 浮動小数の端数を切り上げて、0.3秒（18ステップ）ちょうどで消す
      if (g.t <= 1e-4) { g.t = 0; g.mesh.visible = false; continue; }
      const k = 1 - g.t / g.dur;
      // 最初の約0.05秒で実半径まで広げ、0.15秒まで光らせてから0.3秒で消す
      g.mesh.scale.setScalar(g.r * (0.72 + 0.28 * Math.min(1, k * 6)));
      g.mesh.material.opacity = 0.95 * (k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5);
    }
    for (const gd of this.waveGuides) if (gd.t > 0) {
      gd.t -= dt;
      if (gd.t <= 1e-4) { gd.t = 0; gd.line.visible = false; gd.ring.visible = false; continue; }
      const k = gd.t / gd.dur;
      gd.line.material.opacity = gd.lineOp * k;
      gd.ring.material.opacity = gd.ringOp * k;
      gd.ring.scale.setScalar(gd.r * (1 + (1 - k) * 0.15));
    }
    for (const f of this.flashes) if (f.t > 0) { f.t -= dt; f.l.intensity = Math.max(0, f.t / 0.4) * 60; }
    for (const p of this.pads) if (p.t > 0) {
      p.t -= dt; p.g.children[0].material.opacity = Math.max(0, p.t / 1.4) * 0.7; p.g.rotation.y += dt * 2;
      if (p.t <= 0) p.g.visible = false;
    }
    // ワイヤー
    let wi = 0;
    for (let i = this.wires.length - 1; i >= 0; i--) { this.wires[i].life -= dt; if (this.wires[i].life <= 0) this.wires.splice(i, 1); }
    for (const w of this.wires) {
      this.wirePos[wi++] = w.a.x; this.wirePos[wi++] = w.a.y; this.wirePos[wi++] = w.a.z;
      this.wirePos[wi++] = w.b.x; this.wirePos[wi++] = w.b.y; this.wirePos[wi++] = w.b.z;
      // 判定用の簡易AABB（全ワイヤーと全キャラの総当たりを避ける）
      w.minX = Math.min(w.a.x, w.b.x) - 0.8; w.maxX = Math.max(w.a.x, w.b.x) + 0.8;
      w.minY = Math.min(w.a.y, w.b.y) - 1.4; w.maxY = Math.max(w.a.y, w.b.y) + 2.2;
      w.minZ = Math.min(w.a.z, w.b.z) - 0.8; w.maxZ = Math.max(w.a.z, w.b.z) + 0.8;
    }
    this.wireLines.geometry.setDrawRange(0, this.wires.length * 2);
    this.wireLines.visible = this.wires.length > 0;
    if (this.wires.length) markRange(this.wireAttr, this.wires.length * 6);
    // ワイヤーに掛かった敵を減速
    if (this.wires.length) for (const a of this.actors) {
      if (a.dead) continue;
      for (const w of this.wires) {
        if (w.team === a.team) continue;
        const p = a.pos;
        if (p.x < w.minX || p.x > w.maxX || p.z < w.minZ || p.z > w.maxZ || p.y < w.minY || p.y > w.maxY) continue;
        if (segDist(p, w.a, w.b) < 0.55) {
          if (a.slowT <= 0) { audio.play('wire', a.pos, 0.6); this.particles.burst(a.center(_v1), 8, _c.setRGB(1.5, 1.7, 2), 2, 0.4, 0.15); }
          a.slowT = 2.2; break;
        }
      }
    }
    this.particles.update(dt);
  }

  _updateProjs(dt) {
    const city = this.city;
    let n = 0;
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const p = this.projs[i];
      p.age += dt; p.life -= dt;
      const prev = _v2.copy(p.pos);
      if (p.curve) {
        const cv = p.curve;
        if (cv.t < 1) {
          cv.t = Math.min(1, cv.t + cv.dt * dt);
          const t = cv.t, it = 1 - t;
          p.pos.set(it * it * cv.s.x + 2 * it * t * cv.c.x + t * t * cv.e.x, it * it * cv.s.y + 2 * it * t * cv.c.y + t * t * cv.e.y, it * it * cv.s.z + 2 * it * t * cv.c.z + t * t * cv.e.z);
          // 接線
          p.vel.set(2 * it * (cv.c.x - cv.s.x) + 2 * t * (cv.e.x - cv.c.x), 2 * it * (cv.c.y - cv.s.y) + 2 * t * (cv.e.y - cv.c.y), 2 * it * (cv.c.z - cv.s.z) + 2 * t * (cv.e.z - cv.c.z)).setLength(p.w.speed);
        } else p.pos.addScaledVector(p.vel, dt);
      } else {
        if (p.target && !p.target.dead && p.age > 0.1 * (p.arc || 1)) {
          const desired = p.target.center(_v1).sub(p.pos).normalize();
          const cur = _v3.copy(p.vel).normalize();
          const ang = cur.angleTo(desired);
          const maxA = p.w.turn * dt * (p.age > 0.5 ? 1.4 : 1);
          if (ang > 1e-4) { const k = Math.min(1, maxA / ang); cur.lerp(desired, k).normalize(); }
          p.vel.copy(cur).multiplyScalar(p.w.speed);
        }
        if (p.gravity) p.vel.y -= p.gravity * dt;
        p.pos.addScaledVector(p.vel, dt);
      }
      const seg = _v1.subVectors(p.pos, prev);
      const segLen = seg.length();
      let removed = false;
      if (segLen > 1e-5) {
        const dir = _v4.copy(seg).divideScalar(segLen);
        const wh = city.raycast(prev, dir, segLen);
        const ah = this.rayActors(prev, dir, wh ? wh.t : segLen, p.owner, 0.42 + p.size, p.hitSet || null);
        if (ah) {
          const pt = prev.clone().addScaledVector(dir, ah.t);
          if (p.wave) {
            // 斬撃波は敵を貫通する（同じ相手には1回だけ）
            p.hitSet.add(ah.actor);
            this.hitActor(ah.actor, p.w.dmg, p.owner, dir, { pierce: p.w.shieldPierce || 0, point: pt });
            this._impactFx(pt, p.w.color, dir, 8, p.w.impactSound || null);
          } else {
            if (p.w.explosive && !p.lead) this.explode(pt, p.w, p.owner);
            else if (p.lead) { this.hitActor(ah.actor, 3, p.owner, dir, { ignoreShield: true, weight: true, point: pt }); this.particles.burst(pt, 14, _c.setRGB(0.15, 0.15, 0.15), 3, 0.6, 0.3); }
            else { const hm = this._headshotMul(p.w, pt.y, ah.actor); this.hitActor(ah.actor, p.w.dmg * hm, p.owner, dir, { pierce: p.w.shieldPierce || 0, point: pt, head: hm > 1 }); this._impactFx(pt, p.w.color, dir, 4, p.w.impactSound); }
            removed = true;
          }
        } else if (wh) {
          const pt = wh.point;
          if (p.w.explosive && !p.lead) { this.explode(pt.addScaledVector(dir, -0.2), p.w, p.owner); removed = true; }
          else {
            this._impactFx(pt, p.lead ? 0x333333 : p.w.color, dir, 5, p.w.impactSound);
            const broke = wh.tile ? city.damageTile(wh.tile, p.lead ? 4 : p.w.wallDmg, pt, p.owner) : false;
            if (broke && wh.tile && (wh.tile.type === 'glass' || wh.tile.type === 'door')) {
              p.pos.copy(pt).addScaledVector(dir, 0.1); // ガラスを割って貫通
            } else if (p.wave && broke && wh.tile && (wh.tile.type === 'cover' || wh.tile.type === 'partition' || wh.tile.type === 'escudo')) {
              p.pos.copy(pt).addScaledVector(dir, 0.15); // 壊した遮蔽物は抜けて進む
            } else removed = true;
          }
        }
      }
      if (!removed && p.life <= 0) {
        if (p.w.explosive && !p.lead) this.explode(p.pos.clone(), p.w, p.owner);
        removed = true;
      }
      if (removed) { this.projs.splice(i, 1); continue; }
      // 斬撃波の残光
      if (p.wave) {
        this.particles.emit(p.pos.x + (Math.random() - 0.5) * 0.4, p.pos.y + (Math.random() - 0.5) * 1.0, p.pos.z + (Math.random() - 0.5) * 0.4, 0, 0, 0, p.color, 0.2, 0.3, 0, 0, 1.0);
      }
      // ハウンドの軌跡
      if (p.w.homing && Math.random() < 0.6) this.particles.emit(p.pos.x, p.pos.y, p.pos.z, 0, 0, 0, p.color, 0.35, 0.18, 0, 0, 1);
      if (p.w.explosive && !p.lead) this.particles.emit(p.pos.x, p.pos.y, p.pos.z, (Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5), _c.setRGB(2, 0.8, 0.2), 0.3, 0.35, 0, 0, 1.5);
      if (n < this.projCap) {
        _m.makeScale(p.size, p.size, p.size).setPosition(p.pos);
        this.coreMesh.setMatrixAt(n, _m); this.coreMesh.setColorAt(n, p.color);
        const sp = p.vel.length();
        // ライトニングだけ短く光る弾道（トレイルを短く・少し太く）
        const lightTracer = p.w.key === 'lightning';
        const tl = Math.min(p.wave ? 1.5 : (p.lead ? 1 : (lightTracer ? 2.2 : 6)), sp * 0.035) + 0.2;
        _v3.copy(p.vel).negate().normalize();
        _q.setFromUnitVectors(UP, _v3);
        const tw = p.size * (lightTracer ? 2.4 : 1.6);
        _m.compose(p.pos, _q, _s.set(tw, tl, tw));
        this.trailMesh.setMatrixAt(n, _m); this.trailMesh.setColorAt(n, p.color);
        n++;
      }
    }
    this.coreMesh.count = n; this.trailMesh.count = n;
    if (n) {
      this.coreMesh.instanceMatrix.needsUpdate = true; this.trailMesh.instanceMatrix.needsUpdate = true;
      this.coreMesh.instanceColor.needsUpdate = true; this.trailMesh.instanceColor.needsUpdate = true;
    }
  }
}

function segDist(p, a, b) {
  // キャラ（足元〜胸）と線分の距離
  let best = 1e9;
  for (const hy of [0.3, 1.0]) {
    const px = p.x, py = p.y + hy, pz = p.z;
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((px - a.x) * abx + (py - a.y) * aby + (pz - a.z) * abz) / (abx * abx + aby * aby + abz * abz || 1)));
    const dx = a.x + abx * t - px, dy = a.y + aby * t - py, dz = a.z + abz * t - pz;
    best = Math.min(best, Math.sqrt(dx * dx + dy * dy + dz * dz));
  }
  return best;
}
