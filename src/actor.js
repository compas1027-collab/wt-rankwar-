// ===== 人型キャラクター（Human骨格・アニメーション・状態） =====
import * as THREE from 'three';
import { BODY, WEAPONS, resolveOpt2 } from './config.js';
import { Human } from './human.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const emblemCache = new Map();
function emblemTexture(primary, secondary, type) {
  const key = primary + secondary + type;
  if (emblemCache.has(key)) return emblemCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = secondary;
  g.beginPath(); g.moveTo(64, 6); g.lineTo(118, 22); g.lineTo(110, 80); g.lineTo(64, 122); g.lineTo(18, 80); g.lineTo(10, 22); g.closePath(); g.fill();
  g.strokeStyle = primary; g.lineWidth = 6; g.stroke();
  g.fillStyle = primary;
  if (type === 'hawk') {
    g.beginPath(); g.moveTo(64, 40); g.quadraticCurveTo(30, 30, 18, 52); g.quadraticCurveTo(40, 50, 50, 62);
    g.quadraticCurveTo(36, 66, 30, 80); g.quadraticCurveTo(52, 72, 64, 92);
    g.quadraticCurveTo(76, 72, 98, 80); g.quadraticCurveTo(92, 66, 78, 62); g.quadraticCurveTo(88, 50, 110, 52); g.quadraticCurveTo(98, 30, 64, 40); g.fill();
    g.beginPath(); g.arc(64, 38, 8, 0, 7); g.fill();
  } else {
    g.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 14 : 34; g.lineTo(64 + Math.cos(a) * r, 62 + Math.sin(a) * r); }
    g.closePath(); g.fill();
    g.fillRect(24, 96, 80, 5);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  emblemCache.set(key, t); return t;
}

let markerTex = null;
function markerTexture() {
  if (markerTex) return markerTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(8, 10); g.lineTo(56, 10); g.lineTo(32, 50); g.closePath(); g.fill();
  markerTex = new THREE.CanvasTexture(c); return markerTex;
}

const glow = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, blending: opacity < 1 ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: opacity >= 1 });
const stdMetal = new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.42, metalness: 0.75 });
const stdBody = new THREE.MeshStandardMaterial({ color: 0xd8dde6, roughness: 0.35, metalness: 0.55 });

// 同一マテリアルのメッシュを1つに結合（描画コール削減）
function mergeByMaterial(g) {
  const groups = new Map();
  for (const child of [...g.children]) {
    if (!child.isMesh || child.name) continue;  // 名前付き（回転アニメ対象）は結合しない
    child.updateMatrix();
    const key = child.material.uuid;
    if (!groups.has(key)) groups.set(key, { mat: child.material, geos: [], cast: child.castShadow });
    const geo = (child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone());
    geo.applyMatrix4(child.matrix);
    groups.get(key).geos.push(geo);
    g.remove(child);
  }
  for (const { mat, geos, cast } of groups.values()) {
    let total = 0;
    for (const x of geos) total += x.attributes.position.count;
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);
    let off = 0;
    for (const x of geos) {
      pos.set(x.attributes.position.array, off * 3);
      nor.set(x.attributes.normal.array, off * 3);
      off += x.attributes.position.count;
      x.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = !!cast;
    g.add(m);
  }
  return g;
}

// ---------- 武器モデル（銃口は -Z、上は +Y。マウント側で +Z 前向きに回す） ----------
export function makeWeaponModel(key) {
  const w = WEAPONS[key];
  const g = new THREE.Group();
  const col = new THREE.Color(w.color);
  const bright = col.clone().multiplyScalar(2.4);
  const glowBright = glow(bright);
  const glowSoft = glow(col, 0.32);
  const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = true; g.add(m); return m;
  };
  const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
  const cyl = (r1, r2, h, s = 10) => new THREE.CylinderGeometry(r1, r2, h, s).rotateX(Math.PI / 2);
  switch (w.model) {
    case 'kogetsu': {
      const bl = w.bladeLen || 1.05;
      const k = bl / 1.05;   // 旋空弧月は長刀
      add(box(0.035, 0.035, 0.24), stdMetal, 0, 0, 0.02);           // 柄
      add(box(0.11, 0.03, 0.03), stdMetal, 0, 0, -0.1);             // 鍔
      const blade = add(box(0.012, 0.048, 1.02 * k), glowBright, 0, 0.01, -(0.11 + 0.51 * k));
      blade.castShadow = false;
      add(box(0.035, 0.115, 1.05 * k), glowSoft, 0, 0.01, -(0.11 + 0.51 * k)).castShadow = false;
      if (w.wave) add(box(0.02, 0.14, 0.08), glowBright, 0, 0.01, -(0.11 + 1.02 * k)).castShadow = false;
      break;
    }
    case 'scorpion': {
      add(box(0.03, 0.03, 0.1), stdMetal, 0, 0, 0);
      const b = add(new THREE.ConeGeometry(0.042, 0.62, 4).rotateX(-Math.PI / 2), glowBright, 0, 0, -0.38);
      b.castShadow = false; b.scale.set(1, 1, 0.45);
      add(new THREE.ConeGeometry(0.075, 0.68, 4).rotateX(-Math.PI / 2), glowSoft, 0, 0, -0.38).castShadow = false;
      break;
    }
    case 'raygust': {
      add(box(0.04, 0.04, 0.2), stdMetal, 0, 0, 0);
      const blade = add(box(0.05, 0.3, 0.98), new THREE.MeshStandardMaterial({ color: 0xe8fff0, emissive: col, emissiveIntensity: 0.7, roughness: 0.25, metalness: 0.5 }), 0, 0.02, -0.6);
      add(box(0.065, 0.035, 1.0), glow(bright), 0, 0.16, -0.6).castShadow = false;
      void blade;
      break;
    }
    case 'cube': {
      const cube = add(box(0.085, 0.085, 0.085), glowBright, 0, 0.075, -0.075);
      cube.name = 'cube'; cube.castShadow = false;
      const shell = add(box(0.13, 0.13, 0.13), glowSoft, 0, 0.075, -0.075);
      shell.name = 'cubeShell'; shell.castShadow = false;
      // トリガー（手の甲から出る発光リング）
      add(new THREE.TorusGeometry(0.05, 0.008, 4, 10), glowBright, 0, 0, 0.02, 0, Math.PI / 2, 0).castShadow = false;
      break;
    }
    case 'rifle': case 'rifleS': case 'cannon': {
      const s = w.model === 'cannon' ? 1.55 : w.model === 'rifleS' ? 0.85 : 1.0;
      // レシーバー
      add(box(0.07 * s, 0.1 * s, 0.34 * s), stdBody, 0, 0.015, -0.13 * s);
      // バレル
      add(cyl(0.014 * s, 0.016 * s, 0.42 * s), stdMetal, 0, 0.01, -0.44 * s);
      // マガジン
      add(box(0.05 * s, 0.13 * s, 0.07 * s), stdMetal, 0, -0.075 * s, -0.14 * s, 0.18);
      // ストック
      add(box(0.055 * s, 0.085 * s, 0.2 * s), stdBody, 0, 0.0, 0.09 * s);
      // グリップ
      add(box(0.045 * s, 0.11 * s, 0.05 * s), stdMetal, 0, -0.06 * s, 0.03, -0.2);
      // スコープ
      add(cyl(0.026 * s, 0.026 * s, 0.16 * s), stdMetal, 0, 0.085 * s, -0.1 * s);
      // 発光ライン
      add(box(0.012, 0.02 * s, 0.3 * s), glowBright, 0.037 * s, 0.03, -0.15 * s).castShadow = false;
      add(box(0.012, 0.02 * s, 0.3 * s), glowBright, -0.037 * s, 0.03, -0.15 * s).castShadow = false;
      if (w.model === 'cannon') add(cyl(0.06, 0.045, 0.16), glowBright, 0, 0.01, -0.6).castShadow = false;
      break;
    }
    case 'launcher': {
      // 重砲ランチャー（トマホーク／サラマンダー）：短く太い砲身と発光コア
      add(box(0.11, 0.13, 0.38), stdBody, 0, 0.02, -0.12);
      add(cyl(0.062, 0.075, 0.44, 12), stdMetal, 0, 0.03, -0.48);
      add(cyl(0.075, 0.085, 0.09, 12), glowBright, 0, 0.03, -0.71).castShadow = false;
      add(box(0.06, 0.15, 0.08), stdMetal, 0, -0.09, -0.02, 0.2);
      add(box(0.07, 0.1, 0.16), stdBody, 0, 0.0, 0.12);
      const core = add(box(0.09, 0.09, 0.16), glowSoft, 0, 0.13, -0.2);
      core.name = 'cube';
      add(new THREE.TorusGeometry(0.055, 0.01, 5, 12), glowBright, 0, 0, 0.02, 0, Math.PI / 2, 0).castShadow = false;
      break;
    }
  }
    return mergeByMaterial(g);
}

// カメレオン（光学迷彩）：共有マテリアルを半透明のゴースト版に差し替える
const ghostCache = new Map();
function ghostMaterial(base) {
  let g = ghostCache.get(base.uuid);
  if (g) return g;
  g = base.clone();
  g.transparent = true; g.opacity = 0.2; g.depthWrite = false;
  if (g.emissive) g.emissiveIntensity = 0.0;
  if (g.color) g.color.lerp(new THREE.Color(0x8affd0), 0.35);
  g.userData.ghost = true;
  ghostCache.set(base.uuid, g);
  return g;
}

let actorSerial = 0;

export class Actor {
  constructor(game, opts) {
    this.game = game;
    this.id = actorSerial++;
    this.name = opts.name;
    this.role = opts.role || '';
    this.team = opts.team;
    this.teamInfo = opts.teamInfo;
    // オプションは2枠（opt＝1枠目、opt2＝2枠目）。opt2 は「なし」('') も可。1枠目と同じものは選ばない
    this.loadout = { main: opts.main, sub: opts.sub, opt: opts.opt, opt2: resolveOpt2({ main: opts.main, opt: opts.opt, opt2: opts.opt2, role: opts.role }) };
    this.isPlayer = !!opts.isPlayer;
    this.look = opts.look || null;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.radius = BODY.radius; this.height = BODY.height;
    this.onGround = false; this.landed = 0;
    this.yaw = 0; this.aimYaw = 0; this.aimPitch = 0;
    this.aimPoint = new THREE.Vector3();
    this.reset();
    this.input = { mx: 0, mz: 0, speed: 0, jump: false, dash: false, attack: false, shield: false, opt: false, opt2: false, swap: false };
    this._buildModel();
  }

  reset() {
    this.hp = BODY.hp; this.trion = BODY.trion; this.shieldHP = BODY.shieldHP;
    this.slot = 'main';
    this.cooldown = 0; this.meleeCd = 0; this.combo = 0; this.lastMeleeT = -9;
    this.dashT = 0; this.dashCd = 0; this.dashDir = new THREE.Vector3();
    this.lungeT = 0; this.lungeDir = new THREE.Vector3();
    this.optCd = 0; this.optCd2 = 0; this.bagworm = false;   // 待ち時間は枠ごと（optCd＝1枠目、optCd2＝2枠目）
    this.slowT = 0; this.weightT = 0; this.ghT = 0;
    this.shieldOn = false; this.shieldOffT = 9;
    this.shieldFlashT = 0;       // レイガストの盾で受け止めた瞬間の光（秒）
    this.dead = false; this.bailT = 0; this.bailDur = 0.55; this.respawnT = 0;
    this.invulnT = 0;            // 復活直後の無敵時間（自分が攻撃すると解除）
    this.lastDeathPos = null;    // 直前のベイルアウト位置（復活場所が同じにならないよう避ける）
    this.leaking = false;        // HP半分以下で傷口からトリオンが漏れている
    this._woundT = 0;
    this.chameleon = false;
    this.lockTarget = null;
    this.lastHitT = -9; this.lastHitDir = new THREE.Vector3();
    this.lastAttacker = null;
    this.crouch = false; this.ads = false;
    this.mag = {}; this.reloadT = 0; this.reloadDur = 0;
    this.mag[this.loadout.main] = WEAPONS[this.loadout.main].mag || 0;
    this.mag[this.loadout.sub] = WEAPONS[this.loadout.sub].mag || 0;
    this.stats = { kills: 0, deaths: 0, dmg: 0 };
    this.anim = { phase: 0, slashT: 0, slashDur: 0.25, slashStep: 0, shootT: 0, hitT: 0, aimT: 0, recoil: 0, landK: 0 };
    this.stepAcc = 0;
  }

  get weaponKey() { return this.loadout[this.slot]; }
  get weapon() { return WEAPONS[this.weaponKey]; }
  get alive() { return !this.dead; }

  center(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + 1.0, this.pos.z); }
  eye(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + (this.crouch ? 1.08 : 1.62) * ((this.human && this.human.heightScale) || 1), this.pos.z); }
  forward(out = new THREE.Vector3()) { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  aimForward(out = new THREE.Vector3()) { return out.set(-Math.sin(this.aimYaw), 0, -Math.cos(this.aimYaw)); }

  speedMul() {
    let m = this.weapon.moveMul;
    if (this.slowT > 0) m *= 0.4;
    if (this.weightT > 0) m *= 0.35;
    if (this.crouch) m *= BODY.crouchMul;
    return m;
  }

  // ---------- モデル ----------
  _buildModel() {
    const ti = this.teamInfo;
    this.human = new Human(this.look, ti);
    const root = this.human.root;
    const J = this.J = this.human.J;
    const sec = new THREE.Color(ti.secondary);

    // 隊章（背中）：チームの色（自軍は青）で塗り分ける（名前・レーダー・撃破通知・結果表と同じ色）
    const em = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.17),
      new THREE.MeshBasicMaterial({ map: emblemTexture(ti.primary, ti.color || ti.secondary, ti.emblem), transparent: true, toneMapped: false }));
    em.position.set(0, 0.2, -0.126); em.rotation.y = Math.PI;
    J.chest.add(em);

    // シールド
    const shGeo = new THREE.CircleGeometry(0.85, 18);
    this.shieldMesh = new THREE.Mesh(shGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 0.9, 1.4), transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.shieldMesh.position.set(0, 1.15, 0.7); this.shieldMesh.visible = false;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.86, 18), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 1.4, 2), side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }));
    this.shieldMesh.add(ring);
    root.add(this.shieldMesh);

    // バッグワーム（マント）
    const cloakMat = new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.95, side: THREE.DoubleSide });
    this.cloak = new THREE.Group();
    const cape = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.46, 1.1, 14, 1, true), cloakMat);
    cape.position.y = -0.45; cape.castShadow = true;
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), cloakMat);
    hood.position.set(0, 0.32, -0.01);
    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.012, 4, 18), new THREE.MeshBasicMaterial({ color: 0x3aff8a }));
    trim.rotation.x = Math.PI / 2; trim.position.y = 0.1;
    this.cloak.add(cape, hood, trim);
    this.cloak.visible = false;
    J.chest.add(this.cloak);

    // 鉛弾の重し
    const wm = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.3, metalness: 0.9 });
    this._weightCubes = [];
    for (const [p, x, y, z] of [[J.thighL, 0.08, -0.15, 0.06], [J.thighR, -0.08, -0.2, 0.06], [J.chest, 0.15, 0.25, 0.1], [J.elbowL, 0, -0.1, 0.06]]) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.14), wm); c.position.set(x, y, z); c.visible = false; p.add(c);
      this._weightCubes.push(c);
    }

    // マーカー
    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: markerTexture(), color: 0xffffff, depthTest: false, transparent: true }));
    this.marker.scale.set(0.32, 0.32, 1); this.marker.position.y = 2.15; this.marker.renderOrder = 10;
    root.add(this.marker);

    this.model = root;
    this.weaponModels = {};
    this._shownWeapon = null;
    this._equipVisual();
    void sec;
  }

  _equipVisual() {
    const key = this.weaponKey;
    if (this._shownWeapon === key) return;
    this._shownWeapon = key;
    for (const k in this.weaponModels) this.weaponModels[k].visible = false;
    if (!this.weaponModels[key]) {
      const m = makeWeaponModel(key);
      this.J.weapon.add(m);
      this.weaponModels[key] = m;
    }
    this.weaponModels[key].visible = true;
    const w = WEAPONS[key];
    if (w.key === 'raygust') { this.shieldMesh.scale.set(1.3, 1.5, 1); this.shieldMesh.material.color.setRGB(0.7, 1.4, 0.9); }
    else { this.shieldMesh.scale.set(1, 1, 1); this.shieldMesh.material.color.setRGB(0.4, 0.9, 1.4); }
  }

  setLoadout(slot, key) {
    this.loadout[slot] = key;
    if (this.mag[key] === undefined) this.mag[key] = WEAPONS[key].mag || 0;
    this._shownWeapon = null; this.reloadT = 0;
    this._equipVisual();
  }

  // 武器モデルを事前に作っておく（切替時の生成でフレームが落ちないように）
  preloadWeapons(keys) {
    for (const k of keys) {
      if (!k || this.weaponModels[k]) continue;
      const m = makeWeaponModel(k);
      m.visible = false;
      this.J.weapon.add(m);
      this.weaponModels[k] = m;
    }
  }

  // ---------- アニメーション ----------
  animate(dt, time, alpha = 1) {
    if (this.dead) {
      // ベイルアウト：体がトリオン光へ崩壊しながら立ち昇る
      if (this.bailT > 0) {
        this.bailT = Math.max(0, this.bailT - dt);
        const k = clamp(1 - this.bailT / (this.bailDur || 0.55), 0, 1);
        this.model.visible = true;
        if (alpha < 1 && this.prevPos) this.model.position.lerpVectors(this.prevPos, this.pos, alpha);
        else this.model.position.copy(this.pos);
        this.model.rotation.y = this.yaw + Math.PI;
        const hs = this.human.heightScale || 1;
        const shrink = Math.max(0.04, 1 - Math.pow(k, 1.7) * 1.05);
        this.model.scale.set(hs * shrink, hs * (1 + k * 0.42), hs * shrink);
        this.model.position.y = this.pos.y + k * k * 0.65;
        this.human.updateBailout(dt, k);
        this.J.weapon.visible = false;
        this.shieldMesh.visible = false; this.cloak.visible = false;
        for (const cb of this._weightCubes) cb.visible = false;
      } else if (this.model.visible) {
        this.model.visible = false;
      }
      return;
    }
    this._equipVisual();
    const J = this.J, A = this.anim;
    const w = this.weapon;
    // ベイルアウトから復帰した場合は元の体型・武器表示へ戻す
    const hs0 = this.human.heightScale || 1;
    if (Math.abs(this.model.scale.x - hs0) > 1e-4 || Math.abs(this.model.scale.y - hs0) > 1e-4) this.model.scale.set(hs0, hs0, hs0);
    if (this.human.lod < 2) J.weapon.visible = true;
    A.slashT = Math.max(0, A.slashT - dt);
    A.shootT = Math.max(0, A.shootT - dt);
    A.hitT = Math.max(0, A.hitT - dt);
    A.aimT = Math.max(0, A.aimT - dt);
    A.recoil = Math.max(0, A.recoil - dt * 6);
    if (A.landK > 0) A.landK = Math.max(0, A.landK - dt * 4);
    if (this.shieldFlashT > 0) this.shieldFlashT = Math.max(0, this.shieldFlashT - dt);
    // FPS視点の自分自身：体は描画しない（視界を塞がない）。腕・武器は専用ビューモデルで描く
    if (this.isPlayer && this.game.viewMode === 'fps') { this.model.visible = false; return; }
    // 画面外・遠距離のキャラは姿勢計算（IK）を省く。位置と向きだけ合わせる
    if (!this.isPlayer && !this.model.visible) return;

    // 位置・向き（固定ステップ補間）
    if (alpha < 1 && this.prevPos) {
      this.model.position.lerpVectors(this.prevPos, this.pos, alpha);
      let dy = this.yaw - this.prevYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.model.rotation.y = this.prevYaw + dy * alpha + Math.PI;
    } else {
      this.model.position.copy(this.pos);
      this.model.rotation.y = this.yaw + Math.PI;
    }

    const sp = Math.hypot(this.vel.x, this.vel.z);
    const far = this.human.lod >= 2;
    if (!far) {
      const aimTarget = (A.aimT > 0 ? 1 : 0);
      this.human.updatePose(dt, {
        speed: sp, onGround: this.onGround, velY: this.vel.y,
        crouch: this.crouch ? 1 : 0, aim: Math.max(aimTarget, this.ads ? 1 : 0),
        pitch: this.aimPitch, recoil: A.recoil, hitT: A.hitT,
        reloadT: this.reloadDur > 0 ? (1 - this.reloadT / this.reloadDur) : 0,
        reloadK: this.reloadDur > 0 ? 1 : 0,
        slashT: A.slashT, slashDur: A.slashDur, slashStep: A.slashStep,
        dashT: this.dashT, landK: A.landK, melee: w.kind === 'melee',
        guard: this.shieldOn, time, weaponKey: this.weaponKey,
      });
    }

    // シールド
    this.shieldMesh.visible = this.shieldOn && !far;
    if (this.shieldOn && !far) {
      const pulse = 0.95 + Math.sin(time * 10) * 0.05;
      this.shieldMesh.position.y = 1.15 - this.aimPitch * 0.4;
      if (w.key === 'raygust') {
        // レイガスト：盾で軽減している間は盾がほんのり明るく光り、受け止めた瞬間（0.28秒）は強く白緑に光る
        const fl = Math.max(0, Math.min(1, this.shieldFlashT / 0.28));
        this.shieldMesh.scale.setScalar(pulse * (1.35 + fl * 0.25));
        this.shieldMesh.material.opacity = Math.min(0.95, 0.3 + Math.max(0, this.shieldHP / BODY.shieldHP) * 0.25 + 0.1 + fl * 0.4);
        this.shieldMesh.material.color.setRGB(0.95 + fl * 1.5, 1.85 + fl * 1.0, 1.2 + fl * 1.0);
      } else {
        this.shieldMesh.scale.setScalar(pulse);
        this.shieldMesh.material.opacity = 0.2 + Math.max(0, this.shieldHP / BODY.shieldHP) * 0.25;
        this.shieldMesh.material.color.setRGB(0.4, 0.9, 1.4);
      }
    }
    if (far) return;
    // キューブの回転
    const wm = this.weaponModels[this.weaponKey];
    if (wm) {
      const cube = wm.getObjectByName('cube');
      if (cube) {
        cube.rotation.x += dt * 2; cube.rotation.y += dt * 3;
        const sh = wm.getObjectByName('cubeShell');
        if (sh) { sh.rotation.copy(cube.rotation); sh.scale.setScalar(1 + A.shootT * 3); }
      }
    }
    this.cloak.visible = this.bagworm;
    if (this.bagworm) this.cloak.children[0].rotation.y = Math.sin(time * 2) * 0.05;
    for (const cb of this._weightCubes) cb.visible = this.weightT > 0;
  }

  // LOD（距離でディテールを落とす）
  setLOD(level) { this.human.setLOD(level); }

  // 影の落とし方を画質に合わせる（mobile は詳細メッシュをやめ、簡易プロキシに影を落とさせる）
  applyShadowMode(Q) {
    const useProxy = !!(Q && Q.actorShadowProxy);
    if (this.human.shadowProxy) { this.human.shadowProxy.visible = useProxy; this.human.shadowProxy.castShadow = useProxy; }
    this.human.castMaxLod = useProxy ? -1 : (this.isPlayer ? (Q && Q.playerShadowLod !== undefined ? Q.playerShadowLod : 1) : (Q && Q.actorShadowLod !== undefined ? Q.actorShadowLod : 1));
    this.human._applyCast();
  }

  // カメレオン：モデル全体（体・服・武器）を半透明のゴーストマテリアルへ
  setChameleonVisual(on) {
    const skip = new Set([this.shieldMesh, this.marker]);
    this.model.traverse((o) => {
      if (!o.isMesh || skip.has(o)) return;
      let p = o.parent; while (p) { if (p === this.shieldMesh) return; p = p.parent; }
      if (o.material && o.material.isSpriteMaterial) return;
      if (!o.userData._baseMat) o.userData._baseMat = o.material;
      o.material = on ? ghostMaterial(o.userData._baseMat) : o.userData._baseMat;
      if (on) { o.castShadow = false; } else { o.castShadow = o.userData._baseCast !== undefined ? o.userData._baseCast : o.castShadow; }
      if (!on && o.userData._baseCast === undefined) o.userData._baseCast = o.castShadow;
    });
  }
}
