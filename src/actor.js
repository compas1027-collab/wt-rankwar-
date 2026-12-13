// ===== 人型キャラクター（階層関節モデル・アニメーション・状態） =====
import * as THREE from 'three';
import { BODY, WEAPONS } from './config.js';

const emblemCache = new Map();
function emblemTexture(primary, secondary, type) {
  const key = primary + secondary + type;
  if (emblemCache.has(key)) return emblemCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  // 盾形
  g.fillStyle = secondary;
  g.beginPath(); g.moveTo(64, 6); g.lineTo(118, 22); g.lineTo(110, 80); g.lineTo(64, 122); g.lineTo(18, 80); g.lineTo(10, 22); g.closePath(); g.fill();
  g.strokeStyle = primary; g.lineWidth = 6; g.stroke();
  g.fillStyle = primary;
  if (type === 'hawk') {
    // 鷹の翼
    g.beginPath(); g.moveTo(64, 40); g.quadraticCurveTo(30, 30, 18, 52); g.quadraticCurveTo(40, 50, 50, 62);
    g.quadraticCurveTo(36, 66, 30, 80); g.quadraticCurveTo(52, 72, 64, 92);
    g.quadraticCurveTo(76, 72, 98, 80); g.quadraticCurveTo(92, 66, 78, 62); g.quadraticCurveTo(88, 50, 110, 52); g.quadraticCurveTo(98, 30, 64, 40); g.fill();
    g.beginPath(); g.arc(64, 38, 8, 0, 7); g.fill();
  } else {
    // 星＋ライン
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

export function makeWeaponModel(key) {
  const w = WEAPONS[key];
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.5, metalness: 0.6 });
  const col = new THREE.Color(w.color);
  const bright = col.clone().multiplyScalar(2.2);
  switch (w.model) {
    case 'kogetsu': {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.28), dark); handle.position.z = 0.02; g.add(handle);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.03), dark); guard.position.z = 0.17; g.add(guard);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.09, 1.05), glow(new THREE.Color(0.75, 0.95, 1.6))); blade.position.z = 0.7; g.add(blade);
      const aura = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 1.12), glow(new THREE.Color(0.2, 0.55, 1.4), 0.45)); aura.position.z = 0.7; g.add(aura);
      break;
    }
    case 'scorpion': {
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.6, 4), glow(bright)); blade.rotation.x = Math.PI / 2; blade.position.z = 0.35; blade.scale.set(1, 1, 0.4); g.add(blade);
      const aura = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.66, 4), glow(col, 0.35)); aura.rotation.x = Math.PI / 2; aura.position.z = 0.35; g.add(aura);
      break;
    }
    case 'raygust': {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.25), dark); g.add(handle);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 1.0), new THREE.MeshStandardMaterial({ color: 0xe8fff0, emissive: col, emissiveIntensity: 0.6, roughness: 0.3, metalness: 0.4 }));
      blade.position.z = 0.62; g.add(blade);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 1.02), glow(bright)); edge.position.set(0, 0.17, 0.62); g.add(edge);
      break;
    }
    case 'cube': {
      const cube = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.15), glow(bright));
      cube.position.y = -0.18; cube.name = 'cube'; g.add(cube);
      const shell = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), glow(col, 0.3)); shell.position.y = -0.18; shell.name = 'cubeShell'; g.add(shell);
      break;
    }
    case 'rifle': case 'rifleS': case 'cannon': {
      const s = w.model === 'cannon' ? 1.7 : w.model === 'rifleS' ? 0.8 : 1.0;
      const len = w.model === 'cannon' ? 1.1 : w.model === 'rifleS' ? 0.9 : 1.35;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.08 * s, 0.4, 0.12 * s), new THREE.MeshStandardMaterial({ color: 0xdfe3ea, roughness: 0.4, metalness: 0.5 }));
      body.position.y = -0.1; g.add(body);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.03 * s, 0.035 * s, len, 8), dark);
      barrel.position.y = -0.1 - len / 2; g.add(barrel);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.09 * s, len * 0.6, 0.02), glow(bright)); strip.position.set(0, -0.2 - len * 0.3, 0.07 * s); g.add(strip);
      const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 8), dark); scope.position.set(0, -0.15, 0.1 * s); g.add(scope);
      if (w.model === 'cannon') { const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.18, 10), glow(bright)); muzzle.position.y = -0.1 - len; g.add(muzzle); }
      break;
    }
  }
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
    this.loadout = { main: opts.main, sub: opts.sub, opt: opts.opt };
    this.isPlayer = !!opts.isPlayer;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.radius = BODY.radius; this.height = BODY.height;
    this.onGround = false; this.landed = 0;
    this.yaw = 0; this.aimYaw = 0; this.aimPitch = 0;
    this.aimPoint = new THREE.Vector3();
    this.reset();
    this.input = { mx: 0, mz: 0, speed: 0, jump: false, dash: false, attack: false, shield: false, opt: false, swap: false };
    this._buildModel();
  }

  reset() {
    this.hp = BODY.hp; this.trion = BODY.trion; this.shieldHP = BODY.shieldHP;
    this.slot = 'main';
    this.cooldown = 0; this.meleeCd = 0; this.combo = 0; this.lastMeleeT = -9;
    this.dashT = 0; this.dashCd = 0; this.dashDir = new THREE.Vector3();
    this.lungeT = 0; this.lungeDir = new THREE.Vector3();
    this.optCd = 0; this.bagworm = false;
    this.slowT = 0; this.weightT = 0; this.ghT = 0;
    this.shieldOn = false; this.shieldOffT = 9;
    this.dead = false; this.bailT = 0;
    this.lockTarget = null;
    this.lastHitT = -9; this.lastHitDir = new THREE.Vector3();
    this.lastAttacker = null;
    this.stats = { kills: 0, deaths: 0, dmg: 0 };
    this.anim = { phase: 0, slashT: 0, slashDur: 0.25, slashStep: 0, shootT: 0, hitT: 0, aimT: 0 };
    this.stepAcc = 0;
  }

  get weaponKey() { return this.loadout[this.slot]; }
  get weapon() { return WEAPONS[this.weaponKey]; }
  get alive() { return !this.dead; }

  center(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + 1.0, this.pos.z); }
  eye(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + 1.6, this.pos.z); }
  forward(out = new THREE.Vector3()) { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  aimForward(out = new THREE.Vector3()) { return out.set(-Math.sin(this.aimYaw), 0, -Math.cos(this.aimYaw)); }

  speedMul() {
    let m = this.weapon.moveMul;
    if (this.slowT > 0) m *= 0.4;
    if (this.weightT > 0) m *= 0.35;
    return m;
  }

  // ---------- モデル ----------
  _buildModel() {
    const ti = this.teamInfo;
    const prim = new THREE.Color(ti.primary), sec = new THREE.Color(ti.secondary);
    const suit = new THREE.MeshStandardMaterial({ color: prim, roughness: 0.55, metalness: 0.15 });
    const accent = new THREE.MeshStandardMaterial({ color: sec, roughness: 0.4, metalness: 0.3, emissive: sec, emissiveIntensity: 0.25 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1c1e24, roughness: 0.7 });
    const pantsCol = sec.clone().lerp(new THREE.Color(0x12141a), 0.55);
    const pants = new THREE.MeshStandardMaterial({ color: pantsCol, roughness: 0.6, metalness: 0.1 });
    const jacket = new THREE.MeshStandardMaterial({ color: prim.clone().lerp(sec, 0.12), roughness: 0.45, metalness: 0.2 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xf0c9a8, roughness: 0.7 });
    const hair = new THREE.MeshStandardMaterial({ color: [0x1a1410, 0x3a2a1c, 0x6b6f78, 0x101018][this.id % 4], roughness: 0.8 });
    this.mats = [suit, accent, dark, skin, hair];

    const root = new THREE.Group();
    const J = {};
    const mk = (geo, mat, parent, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
    const joint = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

    J.hips = joint(root, 0, 0.95, 0);
    mk(new THREE.BoxGeometry(0.34, 0.18, 0.2), pants, J.hips, 0, 0, 0);
    J.torso = joint(J.hips, 0, 0.08, 0);
    mk(new THREE.BoxGeometry(0.4, 0.5, 0.24), jacket, J.torso, 0, 0.3, 0);
    mk(new THREE.BoxGeometry(0.44, 0.2, 0.27), jacket, J.torso, 0, 0.47, 0); // 肩まわり
    const collar = mk(new THREE.BoxGeometry(0.26, 0.06, 0.26), accent, J.torso, 0, 0.58, 0); void collar;
    mk(new THREE.BoxGeometry(0.42, 0.08, 0.26), accent, J.torso, 0, 0.12, 0); // ベルトライン
    mk(new THREE.BoxGeometry(0.06, 0.4, 0.25), accent, J.torso, 0, 0.32, 0.005); // 胸ライン
    // 隊章（背中）
    const em = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), new THREE.MeshBasicMaterial({ map: emblemTexture(ti.primary, ti.secondary, ti.emblem), transparent: true }));
    em.position.set(0, 0.34, -0.125); em.rotation.y = Math.PI; J.torso.add(em);
    J.neck = joint(J.torso, 0, 0.58, 0);
    mk(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 8), skin, J.neck, 0, 0.03, 0);
    J.head = joint(J.neck, 0, 0.1, 0);
    mk(new THREE.SphereGeometry(0.13, 14, 10), skin, J.head, 0, 0.1, 0);
    const hairM = mk(new THREE.SphereGeometry(0.142, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), hair, J.head, 0, 0.12, -0.01);
    hairM.scale.set(1, 1, 1.05);
    mk(new THREE.BoxGeometry(0.2, 0.035, 0.02), accent, J.head, 0, 0.1, 0.125); // バイザー
    // 腕
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 0.25 : -0.25;
      const sh = J['shoulder' + side] = joint(J.torso, sx, 0.5, 0);
      mk(new THREE.SphereGeometry(0.075, 8, 6), accent, sh, 0, 0, 0);
      mk(new THREE.CapsuleGeometry(0.058, 0.2, 4, 8), suit, sh, 0, -0.15, 0);
      const el = J['elbow' + side] = joint(sh, 0, -0.3, 0);
      mk(new THREE.CapsuleGeometry(0.05, 0.2, 4, 8), suit, el, 0, -0.13, 0);
      mk(new THREE.BoxGeometry(0.11, 0.06, 0.11), accent, el, 0, -0.2, 0);
      const hd = J['hand' + side] = joint(el, 0, -0.29, 0);
      mk(new THREE.BoxGeometry(0.08, 0.1, 0.06), dark, hd, 0, -0.04, 0);
    }
    // 脚
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 0.1 : -0.1;
      const th = J['thigh' + side] = joint(J.hips, sx, -0.05, 0);
      mk(new THREE.CapsuleGeometry(0.078, 0.28, 4, 8), pants, th, 0, -0.2, 0);
      const kn = J['knee' + side] = joint(th, 0, -0.42, 0);
      mk(new THREE.CapsuleGeometry(0.064, 0.28, 4, 8), pants, kn, 0, -0.2, 0);
      mk(new THREE.CylinderGeometry(0.075, 0.07, 0.16, 8), dark, kn, 0, -0.34, 0); // ブーツ
      mk(new THREE.BoxGeometry(0.13, 0.1, 0.06), accent, kn, 0, -0.02, 0.05);
      const an = J['ankle' + side] = joint(kn, 0, -0.42, 0);
      mk(new THREE.BoxGeometry(0.12, 0.08, 0.24), dark, an, 0, -0.04, 0.05);
    }
    // 武器ソケット
    J.weaponSocket = joint(J.handR, 0, -0.06, 0);
    // シールド
    const shGeo = new THREE.CircleGeometry(0.85, 6);
    this.shieldMesh = new THREE.Mesh(shGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 0.9, 1.4), transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.shieldMesh.position.set(0, 1.15, 0.7); this.shieldMesh.visible = false;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.86, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 1.4, 2), side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }));
    this.shieldMesh.add(ring);
    root.add(this.shieldMesh);
    // バッグワーム（マント）
    const cloakMat = new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.95, side: THREE.DoubleSide });
    this.cloak = new THREE.Group();
    const cape = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.55, 1.25, 12, 1, true), cloakMat); cape.position.y = -0.1; cape.castShadow = true;
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), cloakMat); hood.position.set(0, 0.64, -0.02);
    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.015, 4, 16), new THREE.MeshBasicMaterial({ color: 0x3aff8a })); trim.rotation.x = Math.PI / 2; trim.position.y = 0.52;
    this.cloak.add(cape, hood, trim);
    this.cloak.position.y = 0.0; this.cloak.visible = false;
    J.torso.add(this.cloak);
    // 鉛弾の重し
    const wm = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.3, metalness: 0.9 });
    for (const [p, x, y, z] of [[J.thighL, 0.08, -0.15, 0.06], [J.thighR, -0.08, -0.2, 0.06], [J.torso, 0.15, 0.25, 0.13], [J.elbowL, 0, -0.1, 0.06]]) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), wm); c.position.set(x, y, z); c.visible = false; p.add(c);
      (this._weightCubes || (this._weightCubes = [])).push(c);
    }
    // マーカー
    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: markerTexture(), color: 0xffffff, depthTest: false, transparent: true }));
    this.marker.scale.set(0.45, 0.45, 1); this.marker.position.y = 2.25; this.marker.renderOrder = 10;
    root.add(this.marker);

    this.model = root;
    this.J = J;
    this.weaponModels = {};
    this._equipVisual();
  }

  _equipVisual() {
    const key = this.weaponKey;
    if (this._shownWeapon === key) return;
    this._shownWeapon = key;
    for (const k in this.weaponModels) this.weaponModels[k].visible = false;
    if (!this.weaponModels[key]) {
      const m = makeWeaponModel(key);
      this.J.weaponSocket.add(m);
      this.weaponModels[key] = m;
    }
    this.weaponModels[key].visible = true;
    const w = WEAPONS[key];
    // シールドの見た目（レイガストは大型）
    if (w.key === 'raygust') { this.shieldMesh.scale.set(1.3, 1.5, 1); this.shieldMesh.material.color.setRGB(0.7, 1.4, 0.9); }
    else { this.shieldMesh.scale.set(1, 1, 1); this.shieldMesh.material.color.setRGB(0.4, 0.9, 1.4); }
  }

  setLoadout(slot, key) { this.loadout[slot] = key; this._shownWeapon = null; this._equipVisual(); }

  // ---------- アニメーション ----------
  animate(dt, time) {
    if (this.dead) { this.model.visible = false; return; }
    this.model.visible = true;
    this._equipVisual();
    const J = this.J, A = this.anim;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    const w = this.weapon;
    const melee = w.kind === 'melee';
    A.slashT = Math.max(0, A.slashT - dt);
    A.shootT = Math.max(0, A.shootT - dt);
    A.hitT = Math.max(0, A.hitT - dt);
    A.aimT = Math.max(0, A.aimT - dt);
    if (sp > 0.3 && this.onGround) A.phase += dt * (3.2 + sp * 0.75);
    const runAmt = Math.min(1, Math.max(0, (sp - 3.5) / 5));
    const amp = Math.min(1, sp / 3.5) * (0.55 + 0.45 * runAmt);
    const s = Math.sin(A.phase), c = Math.cos(A.phase);

    // 目標ポーズ
    const P = {
      hipsY: 0.95 + (this.onGround ? Math.abs(s) * 0.05 * amp - runAmt * 0.04 : 0),
      torsoX: runAmt * 0.28, torsoY: 0, torsoZ: 0,
      thighL: -s * 0.8 * amp, thighR: s * 0.8 * amp,
      kneeL: (0.15 + Math.max(0, c) * 1.1) * amp, kneeR: (0.15 + Math.max(0, -c) * 1.1) * amp,
      shLX: s * 0.7 * amp, shRX: -s * 0.7 * amp, shLZ: 0.12, shRZ: -0.12, shRY: 0,
      elL: -(0.25 + runAmt * 1.0), elR: -(0.25 + runAmt * 1.0),
      handR: 0.7, headX: 0,
    };
    if (!this.onGround) {
      const up = this.vel.y > 0;
      P.thighL = up ? -0.9 : -0.4; P.thighR = up ? -0.2 : 0.2;
      P.kneeL = up ? 1.3 : 0.5; P.kneeR = up ? 0.4 : 0.6;
      P.shLX = -0.4; P.shRX = -0.4; P.shLZ = 0.6; P.shRZ = -0.6; P.torsoX = 0.15;
    }
    if (this.dashT > 0) { P.torsoX = 0.5; P.shLX = 0.9; P.shRX = 0.9; P.elL = -0.3; P.elR = -0.3; }
    // 射撃の構え
    const pitch = this.aimPitch;
    if (!melee && (A.aimT > 0 || A.shootT > 0)) {
      const rec = A.shootT > 0 ? A.shootT * (w.kind === 'sniper' ? 4 : 2.2) : 0;
      if (w.model === 'cube') {
        P.shRX = -Math.PI / 2 - pitch - rec * 0.5; P.elR = -0.15; P.handR = 0; P.shRZ = 0.05;
        P.shLX = -0.6; P.elL = -0.9;
      } else {
        P.shRX = -Math.PI / 2 - pitch - rec * 0.4; P.elR = -0.05; P.handR = 0; P.shRZ = 0.12;
        P.shLX = -Math.PI / 2 - pitch + 0.1; P.shLZ = -0.55; P.elL = -0.7;
      }
      P.torsoY = 0.15; P.torsoX = Math.max(0, P.torsoX * 0.4) - rec * 0.15; P.headX = pitch * 0.6;
    }
    // 斬撃
    if (melee && A.slashT > 0) {
      const p = 1 - A.slashT / A.slashDur;
      const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
      P.handR = Math.PI / 2;
      if (A.slashStep === 0) { P.shRX = -1.45; P.torsoY = 1.0 - 2.1 * e; P.shRZ = -0.5 + 0.9 * e; }
      else if (A.slashStep === 1) { P.shRX = -1.3; P.torsoY = -1.0 + 2.1 * e; P.shRZ = 0.3 - 0.8 * e; }
      else { P.shRX = -3.0 + 2.6 * e; P.torsoY = 0; P.torsoX = -0.2 + 0.7 * e; P.shRZ = -0.1; }
      P.elR = -0.1; P.shLX = -0.3; P.shLZ = 0.5;
    } else if (melee && !this.shieldOn) {
      // 待機中は刀を下段に構える
      P.handR = 1.0; P.shRX = Math.min(P.shRX, -0.25) ; P.elR = -0.6;
    }
    // シールド
    this.shieldMesh.visible = this.shieldOn;
    if (this.shieldOn) {
      if (w.key === 'raygust') { P.shRX = -1.3; P.elR = -0.6; P.handR = 0.2; P.shRZ = 0.3; }
      else { P.shLX = -1.45; P.elL = -0.5; P.shLZ = -0.2; }
      const pulse = 0.95 + Math.sin(time * 10) * 0.05;
      this.shieldMesh.scale.multiplyScalar(1).setScalar(pulse * (w.key === 'raygust' ? 1.35 : 1));
      this.shieldMesh.position.y = 1.15 - pitch * 0.4;
      this.shieldMesh.material.opacity = 0.25 + Math.max(0, this.shieldHP / BODY.shieldHP) * 0.25;
    }
    // 被弾
    if (A.hitT > 0) { P.torsoX -= A.hitT * 1.2; P.headX -= A.hitT * 0.8; }

    const k = 1 - Math.exp(-dt * 18);
    const L = (o, prop, v) => { o[prop] += (v - o[prop]) * k; };
    L(J.hips.position, 'y', P.hipsY);
    L(J.torso.rotation, 'x', P.torsoX); L(J.torso.rotation, 'y', P.torsoY); L(J.torso.rotation, 'z', P.torsoZ);
    L(J.thighL.rotation, 'x', P.thighL); L(J.thighR.rotation, 'x', P.thighR);
    L(J.kneeL.rotation, 'x', P.kneeL); L(J.kneeR.rotation, 'x', P.kneeR);
    L(J.shoulderL.rotation, 'x', P.shLX); L(J.shoulderR.rotation, 'x', P.shRX);
    L(J.shoulderL.rotation, 'z', P.shLZ); L(J.shoulderR.rotation, 'z', P.shRZ);
    L(J.elbowL.rotation, 'x', P.elL); L(J.elbowR.rotation, 'x', P.elR);
    L(J.handR.rotation, 'x', P.handR);
    L(J.head.rotation, 'x', P.headX);
    // 足首を水平に
    J.ankleL.rotation.x = -(J.thighL.rotation.x + J.kneeL.rotation.x) * 0.6;
    J.ankleR.rotation.x = -(J.thighR.rotation.x + J.kneeR.rotation.x) * 0.6;

    // シューターのキューブ回転
    const wm = this.weaponModels[this.weaponKey];
    if (wm) {
      const cube = wm.getObjectByName('cube');
      if (cube) { cube.rotation.x += dt * 2; cube.rotation.y += dt * 3; const sh = wm.getObjectByName('cubeShell'); sh.rotation.copy(cube.rotation); const sc = 1 + A.shootT * 3; sh.scale.setScalar(sc); }
    }
    this.cloak.visible = this.bagworm;
    if (this.bagworm) this.cloak.children[0].rotation.y = Math.sin(time * 2) * 0.05;
    for (const cb of this._weightCubes) cb.visible = this.weightT > 0;

    this.model.position.copy(this.pos);
    this.model.rotation.y = this.yaw + Math.PI;
  }
}
