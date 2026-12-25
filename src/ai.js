// ===== 敵/味方CPUのAI（難易度プロファイル対応） =====
import * as THREE from 'three';
import { WEAPONS, OPTIONS, BODY, DIFFICULTY } from './config.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

export class AIController {
  constructor(game, actor, prof = null) {
    this.game = game; this.a = actor;
    // prof: 難易度プロファイル（旧呼び出しの数値 skill も受け付ける）
    this.setProfile(typeof prof === 'number' ? { ...DIFFICULTY.normal, skill: prof } : (prof || DIFFICULTY.normal));
    this.path = []; this.pi = 0; this.repathT = 0;
    this.target = null; this.targetVisible = false; this.lastKnown = new THREE.Vector3(); this.lastKnownT = 0; this.searchGoal = null;
    this.thinkT = Math.random() * 0.3 * this.prof.thinkMul;
    this.strafe = Math.random() < 0.5 ? 1 : -1; this.strafeT = 0;
    this.seenT = 0; this.shieldT = 0; this.shieldRestT = 0; this.optT = 2 + Math.random() * 3; this.adsT = 0; this.adsCoolT = 0; this._huntT = 0; this._huntDest = null;
    this.stuckT = 0; this.lastPos = new THREE.Vector3(); this.checkT = 0;
    this.goal = null; this.mode = 'roam';
    this.perch = null; this.perchT = 0;
    this.aimErr = new THREE.Vector3();
    this.command = null; this.stealthT = 0;
    this.followOffset = new THREE.Vector3((Math.random() - 0.5) * 5, 0, (Math.random() - 0.5) * 5);
    this._slotT = -10;
    this.isSniper = actor.loadout.main !== 'lightning' && WEAPONS[actor.loadout.main].kind === 'sniper';
    // 近接武器がメインのAI（攻撃手）：間合いへ詰める接近行動を使う
    this.meleeMain = WEAPONS[actor.loadout.main].kind === 'melee';
    // 建物の崩壊：予告から逃げる状態（_fleeB：逃げる対象の建物、_fleeT：気づくまでの残り秒）
    this._fleeB = null; this._fleeT = 0; this._seenCollapseV = -1;
  }

  // 難易度の切り替え（ポーズ中に変更しても即反映）
  setProfile(prof) {
    this.prof = { ...DIFFICULTY.normal, ...(prof || {}) };
    this.skill = this.prof.skill;
  }

  // ---- オプション2枠（slot 1＝loadout.opt／optCd、slot 2＝loadout.opt2／optCd2）----
  optKeyAt(slot) { return slot === 2 ? (this.a.loadout.opt2 || '') : (this.a.loadout.opt || ''); }
  optCdAt(slot) { return slot === 2 ? (this.a.optCd2 || 0) : (this.a.optCd || 0); }
  // 2枠のどちらかに持っていれば true（狙撃位置の距離・屋上ジャンプ・隠密・テレポーターの判定用）
  hasOption(key) { return this.a.loadout.opt === key || this.a.loadout.opt2 === key; }
  // 撃つ分のトリオンを残す（今持っている武器の消費×2.5、最低8。同じステップのダッシュ分も足す）
  optReserve() { const w = this.a.weapon; return Math.max(8, (w && w.cost || 0) * 2.5) + (BODY.dashCost || 0); }
  // その枠のオプションを使えるか（待ち時間なし＋コストと撃つ分のトリオンが残る）
  optReady(slot, cost) { return this.optCdAt(slot) <= 0 && this.a.trion > (cost || 0) + this.optReserve() + 0.5; }
  // 選んだ枠だけ入力フラグを立てる（同じ瞬間に両方は使わない）
  fireOpt(inp, slot) { if (slot === 2) inp.opt2 = true; else inp.opt = true; }

  // 味方への指示（集合／突撃／援護）
  setCommand(key) {
    this.command = key;
    this.path = []; this.pi = 0; this.repathT = 0;
    if (key === 'cover') { this.perch = null; this.perchT = 0; }
    this.followOffset.set((Math.random() - 0.5) * 5, 0, (Math.random() - 0.5) * 5);
  }

  nearestEnemy() {
    let best = null, bd = 1e9;
    for (const e of this.enemies()) { const d = e.pos.distanceTo(this.a.pos); if (d < bd) { bd = d; best = e; } }
    return best;
  }

  reset() { this.path = []; this.pi = 0; this.target = null; this.seenT = 0; this.perch = null; this.mode = 'roam'; this.shieldT = 0; this.shieldRestT = 0; this.adsT = 0; this.adsCoolT = 0; this._huntT = 0; this._huntDest = null; this.searchGoal = null; this.lastKnownT = 0; this._fleeB = null; this._fleeT = 0; this._seenCollapseV = -1; this.stuckT = 0; this._dest = null; this.goal = null; }

  enemies() { return this.game.actors.filter(e => !e.dead && e.team !== this.a.team); }

  perceive() {
    const a = this.a, city = this.game.city;
    const eye = a.eye(new THREE.Vector3());
    const P = this.prof;
    const coord = P.coordMul || 0;
    const mates = coord > 0 ? this.game.ais.filter(ai => ai !== this && ai.a.team === a.team && !ai.a.dead) : null;
    let best = null, bs = 1e9, bestVis = false;
    for (const e of this.enemies()) {
      const c = e.center(_v);
      const d = eye.distanceTo(c);
      // バッグワーム：レーダーに映らず、目視も近距離まで鈍る
      // カメレオン：レーダーには映るが、光学迷彩で目視できるのはごく近距離だけ
      const stealth = !!e.bagworm;
      const cham = !!e.chameleon;
      // visMul: 索敵・視認距離の倍率（低難易度は近くまで来ないと気づかない、高難易度は遠くから見つける）
      const visMul = P.visMul === undefined ? 1 : P.visMul;
      const visRange = (stealth ? 26 : (cham ? (10 + 3 * Math.min(1, coord)) : 120)) * visMul;
      let vis = false;
      if (d < visRange) vis = city.lineOfSight(eye, c) || city.lineOfSight(eye, e.eye(_v2));
      const rr = this.game.effectiveRadarRange ? this.game.effectiveRadarRange() : (this.game.radarRange || 70);
      const radar = !stealth && d <= rr;
      if (!vis && !radar) continue;
      let score = d - (vis ? 45 : 0) + (e === this.target ? -8 : 0) + (e.hp / BODY.hp) * 8;
      // 連携：味方が狙っている相手を優先（集中砲火）
      if (coord > 0 && mates) {
        for (const m of mates) {
          if (m.target === e && m.targetVisible) { score -= 20 * coord; break; }
        }
        if (coord > 0.7 && e.isPlayer && this.game.teams.length <= 2) score -= 10 * coord;   // 3チーム以上では人だけを狙わない
      }
      // 連携：弱った敵を優先して仕留める（coordMul が高いほど徹底）
      const ehr = e.hp / BODY.hp;
      if (coord > 0 && ehr < 0.6) score -= (0.6 - ehr) * 100 * 0.45 * coord;
      if (score < bs) { bs = score; best = e; bestVis = vis; }
    }
    // 連携：味方が見えている敵の位置情報を共有して追う
    if (!best && coord > 0 && mates) {
      for (const m of mates) {
        if (m.target && !m.target.dead && m.targetVisible) {
          best = m.target; bestVis = false;
          if (m.lastKnown) this.lastKnown.copy(m.lastKnown);
          break;
        }
      }
    }
    if (best !== this.target) this.seenT = 0;
    this.target = best; this.targetVisible = bestVis;
    if (best && !best.bagworm) { this.lastKnown.copy(best.pos); this.lastKnownT = this.game.time; }
  }

  chooseSlot(dist) {
    const a = this.a;
    if (this.game.time - (this._slotT || 0) < 0.5 && a.weapon) {
      const cur = a.weapon;
      if (!(cur.explosive && dist < 7)) return;
    }
    this._slotT = this.game.time;
    const fit = (k) => { const r = WEAPONS[k].aiRange; return dist >= r[0] && dist <= r[1] ? 0 : Math.min(Math.abs(dist - r[0]), Math.abs(dist - r[1])); };
    let slot;
    if (this.meleeMain) {
      // 近接メイン：間合いへ詰める（26m以内は近接武器を持って接近、遠い時だけ遠距離武器で撃ちながら寄る）
      // 刀が届かない距離では、サブが銃なら撃ちながら寄る（斬撃波のある旋空弧月は24mまで刀のまま）
      const subGun = WEAPONS[a.loadout.sub].kind !== 'melee';
      if (dist <= (subGun ? (WEAPONS[a.loadout.main].wave ? 24 : 15) : 26)) slot = 'main';
      else {
        const fm = fit(a.loadout.main), fs = fit(a.loadout.sub);
        slot = fm <= fs ? 'main' : 'sub';
      }
    } else {
      const fm = fit(a.loadout.main), fs = fit(a.loadout.sub);
      slot = fm <= fs ? 'main' : 'sub';
      // メテオラ等の爆発弾は近すぎると使わない
      if (WEAPONS[a.loadout[slot]].explosive && dist < 7) slot = slot === 'main' ? 'sub' : 'main';
    }
    if (slot !== a.slot) { a.slot = slot; }
  }

  update(dt) {
    const a = this.a, g = this.game;
    const inp = a.input;
    const P = this.prof;
    inp.attack = false; inp.shield = false; inp.jump = false; inp.dash = false; inp.opt = false; inp.opt2 = false; inp.mx = 0; inp.mz = 0; inp.speed = 0;
    if (a.dead || g.phase !== 'playing') return;
    // ---- 建物の崩壊：予告が出た建物（中・屋上）にいるAIは外へ逃げる。難易度が低いほど気づくのが遅い ----
    const city = g.city;
    const warnB = city.warnBuildingAt ? city.warnBuildingAt(a.pos.x, a.pos.y, a.pos.z) : null;
    if (warnB) {
      if (this._fleeB !== warnB) {
        this._fleeB = warnB;
        this._fleeT = Math.max(0.06, Math.min(2.2, (this.prof.reactMul === undefined ? 1.8 : this.prof.reactMul) * 0.45));
        this.path = []; this.pi = 0; this.repathT = 0; this._dest = null;
      }
      this._fleeT -= dt;
      if (this._fleeT <= 0) {
        this.mode = 'flee'; a.lockTarget = null; a.ads = false;
        // 屋上・上の階（高いところ）にいる時は、階段を降りるより近い縁へ走って飛び降りる（落下ダメージなし）
        if (a.pos.y > 2.2 && a.onGround) {
          const dL = a.pos.x - warnB.x0, dR = warnB.x1 - a.pos.x, dN = a.pos.z - warnB.z0, dS = warnB.z1 - a.pos.z;
          const m = Math.min(dL, dR, dN, dS);
          let tx = a.pos.x, tz = a.pos.z;
          if (m === dL) tx = warnB.x0 - 1.3; else if (m === dR) tx = warnB.x1 + 1.3; else if (m === dN) tz = warnB.z0 - 1.3; else tz = warnB.z1 + 1.3;
          const ddx = tx - a.pos.x, ddz = tz - a.pos.z, ll = Math.hypot(ddx, ddz) || 1;
          inp.mx = ddx / ll; inp.mz = ddz / ll; inp.speed = BODY.run * (this.prof.moveMul === undefined ? 1 : this.prof.moveMul);
          this.lastPos.copy(a.pos);
          return;
        }
        const dest = city.fleePointFor(warnB, a.pos);
        if (dest) {
          this.followPath(dest, dt);
          if (Math.hypot(dest.x - a.pos.x, dest.z - a.pos.z) < 0.7 && Math.abs(dest.y - a.pos.y) < 1.5) { inp.mx = 0; inp.mz = 0; inp.speed = 0; }
        }
        this.lastPos.copy(a.pos);
        return;
      }
    } else if (this._fleeB) { this._fleeB = null; this._fleeT = 0; this.path = []; this.pi = 0; this.repathT = 0; this._dest = null; }
    // ---- 崩れた・崩れそうな建物を目的地にしていたら、すぐに目的地を選び直す ----
    if (city._collapseVersion !== this._seenCollapseV) {
      this._seenCollapseV = city._collapseVersion;
      const badB = (b) => !!(b && b.collapse && (b.collapse.state === 'warning' || b.collapse.state === 'sinking' || b.collapse.state === 'rubble'));
      const nodeBad = (n) => !!(n && (n._dead || badB(n.b)));
      const posBad = (p) => { if (!p) return false; return badB(city.buildingAt(p.x, p.y, p.z)) || (p.y > 0.5 && badB(city.buildingAt(p.x, 0, p.z))); };
      let dirt = false;
      if (this.path && this.path.some(nodeBad)) { this.path = []; this.pi = 0; dirt = true; }
      if (this._dest && posBad(this._dest)) { this._dest = null; this.path = []; this.pi = 0; dirt = true; }
      if (this.goal && posBad(this.goal)) { this.goal = null; dirt = true; }
      if (this.searchGoal && posBad(this.searchGoal)) { this.searchGoal = null; dirt = true; }
      if (this._huntDest && (nodeBad(this._huntDest) || posBad(this._huntDest))) { this._huntDest = null; this._huntT = 0; dirt = true; }
      if (this.perch && (this.perch._dead || badB(this.perch.b) || posBad(this.perch))) { this.perch = null; this.perchT = 0; dirt = true; }
      if (dirt) { this.repathT = 0; this.stuckT = 0; this.detourT = 0; }
    }
    this.thinkT -= dt;
    if (this.thinkT <= 0) { this.thinkT = (0.2 + Math.random() * 0.1) * P.thinkMul; this.perceive(); }
    // バッグワーム・カメレオンの相手は見失いやすい
    const stealthy = this.target && !this.targetVisible && (this.target.bagworm || this.target.chameleon);
    if (stealthy) {
      this.stealthT += dt;
      const lim = this.target.bagworm ? 1.8 : 1.1;
      if (this.stealthT > lim) { this.target = null; this.stealthT = 0; }
    } else this.stealthT = 0;
    const t = this.target && !this.target.dead ? this.target : null;
    let moveTo = null, engage = false;
    const dist = t ? a.pos.distanceTo(t.pos) : 1e9;
    // 味方AI：開始後まず合流を目指す（狙撃手は合流せず高所へ）。敵が近ければ戦う
    const leader = a.team === 0 && g.player && !g.player.dead ? g.player : null;
    const rallying = !!leader && a !== leader && !this.isSniper
      && (g.time - (g._matchStartTime || 0) < 25) && a.pos.distanceTo(leader.pos) > 9;

    if (t) {
      this.chooseSlot(dist);
      const w = a.weapon;
      const range = w.aiRange[1];
      if (this.targetVisible) this.seenT += dt; else this.seenT = Math.max(0, this.seenT - dt * 0.5);
      const canShootBlind = (w.homing || w.curve || w.explosive) && dist < 55;
      // 近接メインのAIは間合いの外（〜18m）でも「接近」として扱い、ダッシュ・オプション・突進を使う
      const approach = this.meleeMain && w.kind === 'melee' && this.targetVisible && dist <= Math.max(range * 1.1, 18);
      engage = (this.targetVisible && dist <= range * 1.1) || approach || (canShootBlind && this.seenT > 0.1) || (canShootBlind && Math.random() < 0.02);
      // 照準（難易度でブレ・偏差射撃の精度が変わる）
      const c = t.center(new THREE.Vector3());
      if (w.kind !== 'melee' && w.speed && !w.homing && !w.curve) {
        const tt = a.pos.distanceTo(t.pos) / w.speed;
        c.addScaledVector(t.vel, tt * 0.8 * P.leadMul);
      } else if (w.hitscan && P.leadMul > 0.05) {
        c.addScaledVector(t.vel, (dist / 300) * P.leadMul);
      }
      // まっすぐ飛ぶ炸裂弾は足元を狙う（体を外しても地面で爆発して当たる）
      if (w.explosive && !w.homing && !w.curve) c.y = t.pos.y + 0.25;
      const errBase = (w.kind === 'sniper' ? 2.6 : 1.7) / this.skill * P.aimErrMul;
      const errK = errBase / (1 + this.seenT * 0.9);
      const aimDistMul = P.aimDistMul === undefined ? 1 : P.aimDistMul;
      if (Math.random() < dt * 4) this.aimErr.set((Math.random() - 0.5), (Math.random() - 0.5) * 0.7, (Math.random() - 0.5)).multiplyScalar(errK * (1 + dist * 0.025 * aimDistMul));
      c.add(this.aimErr);
      a.aimPoint.copy(c);
      const ax = c.x - a.pos.x, az = c.z - a.pos.z;
      a.aimYaw = Math.atan2(-ax, -az);
      const eyeY = a.pos.y + 1.4;
      a.aimPitch = Math.atan2(c.y - eyeY, Math.hypot(ax, az));
      a.lockTarget = engage ? t : null;

      if (engage) {
        this.mode = 'engage';
        // バッグワームは狙撃銃なら着たまま撃てる（他の武器の攻撃・シールドでは解除）
        if (a.bagworm && w.kind !== 'sniper') g.toggleBagworm(a, false);
        const react = (w.kind === 'sniper' ? 1.0 : 0.5) * P.reactMul;
        const fireOK = this.seenT > react / this.skill || (!this.targetVisible && canShootBlind);
        // シールド判断（難易度で使う頻度が変わる）
        // 連続で張り続けないよう、張り終えたら少しだけ間を置く
        const recentlyHit = g.time - a.lastHitT < 0.7;
        if (this.shieldT > 0) this.shieldT -= dt;
        else if (this.shieldRestT > 0) this.shieldRestT -= dt;
        else {
          const danger = recentlyHit || (a.hp < BODY.hp * 0.45 && this.targetVisible);
          const rate = recentlyHit ? (a.hp < BODY.hp * 0.5 ? 6 : 3.5) : 2.0;
          if (danger && a.shieldHP > 15 && Math.random() < dt * rate * P.shieldMul) { this.shieldT = 0.4 + Math.random() * 0.65; this.shieldRestT = 0.25; }
        }
        inp.shield = this.shieldT > 0;
        // 照準（ADS）：難易度が高いほど、中距離以上で構えて弾のばらつきを抑える
        const adsChance = P.adsMul || 0;
        // ADSで構えて足を止めるのは短時間に制限し、その後は必ず動く（長時間停止＝30秒以上を防ぐ）
        if (this.adsT > 0) { this.adsT -= dt; a.ads = true; }
        else {
          a.ads = false;
          if (this.adsCoolT > 0) this.adsCoolT -= dt;
          else if (adsChance > 0 && this.targetVisible && w.kind !== 'melee' && w.kind !== 'sniper' && dist > 10 && Math.random() < dt * 2 * adsChance) { this.adsT = 0.5 + Math.random() * 0.7; this.adsCoolT = 1.4; a.ads = true; }
        }
        if (a.shieldOn) a.ads = false;
        if (fireOK && !inp.shield) {
          if (w.kind === 'melee') {
            const close = dist < w.range + 1.2 || (dist < w.lunge && Math.random() < 0.08);
            const waveShot = !!w.wave && this.targetVisible && dist > 2.5 && dist < w.waveRange * 0.55;
            inp.attack = close || waveShot;
          }
          // 狙撃：照準が落ち着いたら撃つ（反応の速さは fireOK 側で難易度に応じて変わる）
          else if (w.kind === 'sniper') inp.attack = Math.random() < dt * 3;
          else inp.attack = true;
          if (!this.targetVisible && canShootBlind) inp.attack = Math.random() < 0.5;
        }
        // 移動
        this.strafeT -= dt;
        if (this.strafeT <= 0) {
          this.strafeT = 0.8 + Math.random() * 1.5;
          this.strafe = -this.strafe;
          // 射撃中は跳ばない（空中では弾が散るため）。リロード中・照準待ちの時に跳んで避ける
          const canShootNow = fireOK && this.targetVisible && dist <= range * 1.1;
          if (a.onGround && !canShootNow && Math.random() < 0.35 * P.dodgeMul) inp.jump = true;
        }
        const to = _v.subVectors(t.pos, a.pos); to.y = 0; const dl = to.length() || 1; to.divideScalar(dl);
        const side = _v2.set(-to.z, 0, to.x).multiplyScalar(this.strafe);
        let mx = 0, mz = 0;
        if (w.kind === 'melee') {
          if (w.wave) {
            // 旋空弧月：斬撃波を撃ちつつ、刀が届く間合い（range）まで詰める
            if (this.targetVisible && Math.abs(t.pos.y - a.pos.y) < 2.5) {
              const k = dist > w.range ? 1 : dist < 1.8 ? -0.6 : 0;
              mx = to.x * k + side.x * 0.6; mz = to.z * k + side.z * 0.6;
            } else moveTo = this.targetVisible ? t.pos : this._navTarget(t.pos);
          } else if (this.targetVisible && Math.abs(t.pos.y - a.pos.y) < 2) { mx = to.x * 1 + side.x * 0.25; mz = to.z + side.z * 0.25; }
          else moveTo = this.targetVisible ? t.pos : this._navTarget(t.pos);
          // 近接の接近：間合いの外でもダッシュで一気に詰める（トリオンは撃つ分を残す）
          if (this.targetVisible && Math.abs(t.pos.y - a.pos.y) < 2.5 && dist > w.range * 0.8 && dist < 20 && a.dashCd <= 0 && a.trion > 10 && Math.random() < dt * 2.4) inp.dash = true;
        } else if (w.kind === 'sniper') {
          if (dist < 18) { mx = -to.x + side.x * 0.5; mz = -to.z + side.z * 0.5; }
          else { mx = side.x * 0.4; mz = side.z * 0.4; }
          // 終盤の広域レーダー中、見えていない相手には階をまたいで寄る（高所に居続けて見つけ合えないのを防ぐ）
          if (!this.targetVisible && g.matchTime <= (g.radarEndTime || 90)) moveTo = this._navTarget(t.pos);
        } else {
          const want = (w.aiRange[0] + w.aiRange[1]) * 0.45;
          const k = dist > want + 6 ? 0.8 : dist < want - 6 ? -0.8 : 0;
          mx = to.x * k + side.x; mz = to.z * k + side.z;
          // 照準（ADS）中は足を止めて撃つ（移動によるばらつき×1.7を消す）。難易度が高いほど頻繁に構える
          if (a.ads && this.targetVisible) { mx = 0; mz = 0; }
          if (!this.targetVisible) moveTo = this._navTarget(t.pos);
        }
        // 回避ダッシュ（撃たれた直後や交戦中に横っ飛び。弾を撃つトリオンを残して、余裕がある時だけ）
        const dashReserve = Math.max(12, (a.weapon.cost || 0) * 2.5);
        if (a.dashCd <= 0 && a.trion > dashReserve && this.targetVisible && dist < 44 && Math.random() < dt * (recentlyHit ? 2.6 : 0.8) * P.dodgeMul) inp.dash = true;
        if (!moveTo) {
          const l = Math.hypot(mx, mz) || 1;
          const moveMul = P.moveMul === undefined ? 1 : P.moveMul;
          inp.mx = mx / l; inp.mz = mz / l; inp.speed = BODY.run * (w.kind === 'sniper' ? 0.5 : 0.9) * moveMul;
        }
        // オプション（2枠のうち、今の状況に合う方を使う。同じ瞬間に両方は使わない。撃つ分のトリオンは残す）
        this.optT -= dt;
        if (this.optT <= 0) {
          this.optT = (1.5 + Math.random() * 3) / Math.max(0.35, P.optMul);
          for (const s of [1, 2]) {
            const o = this.optKeyAt(s), opt = OPTIONS[o];
            if (!opt || !this.optReady(s, opt.cost || 0)) continue;
            let want = false;
            if (o === 'grasshopper' && ((w.kind === 'melee' && this.targetVisible && dist > 5 && dist < 16) || t.pos.y - a.pos.y > 3)) want = true;
            if (o === 'spider' && dist < 14) want = true;
            if (o === 'lead' && dist < 40 && this.targetVisible) want = true;
            // エスクードは自分の射線も塞ぐため、リロード中で低HPの緊急時だけに使う
            if (o === 'escudo' && a.reloadT > 0 && a.hp < BODY.hp * 0.4 && recentlyHit && Math.random() < 0.5) want = true;
            if (o === 'teleporter' && w.kind === 'melee' && this.targetVisible && dist > 7 && dist < 19 && Math.random() < 0.65) want = true;
            if (want) { this.fireOpt(inp, s); break; }
          }
        }
      } else {
        const enemyClose = this.targetVisible ? dist < 30 : dist < 12;
        if (rallying && !enemyClose) {
          // 開始後はまず合流を目指す（敵が近ければ下の hunt で戦う）
          this.mode = 'rally';
          a.ads = false; this.adsT = 0;
          moveTo = _v2.copy(leader.pos).add(this.followOffset).clone();
        } else {
          this.mode = 'hunt';
          a.ads = false; this.adsT = 0;
          // 敵を見失ったら「最後に見た場所」へ。着いた／見失い続けている時はその周辺を探し直す（非狙撃手は立ち止まらない）
          const lk = this.lastKnown || a.pos;
          this._huntT -= dt;
          // 階が違う相手（モール等の多層ステージ）は真上・真下でも「遠い」とみなす
          const farLk = Math.hypot(a.pos.x - lk.x, a.pos.z - lk.z) > 5 || Math.abs((lk.y || 0) - a.pos.y) > 2.5;
          const dToNode = this._huntDest ? Math.hypot(a.pos.x - this._huntDest.x, a.pos.y - this._huntDest.y, a.pos.z - this._huntDest.z) : 1e9;
          if (farLk && (dToNode > 1.0 || Math.abs(lk.y - a.pos.y) < 2.5)) {
            // 追跡先は0.7秒ごとに更新（敵が動くたびに経路が反転してすれ違い続けるのを防ぐ）
            if (dToNode <= 1.0) {
              // ノードには着いたが相手がまだ5m以上先：直接歩み寄る（詰まればスタック検出で対象を解除）
              moveTo = lk;
            } else {
              if (!this._huntDest || this._huntT <= 0 || this._huntDest.distanceTo(lk) > 16) { this._huntDest = this._navTarget(lk); this._huntT = 0.7; }
              moveTo = this._huntDest;
            }
          } else {
            if (!this.searchGoal || a.pos.distanceTo(this.searchGoal) < 3 || Math.random() < dt * 0.35) {
              // 探索点は必ず道路ノード（ナビグラフ上）から選ぶ。建物の中の座標へ直進して壁に詰まるのを防ぐ
              const nodes = g.city.streetNodes;
              let best = null, bs = 1e9;
              const want = 18 + Math.random() * 26;
              for (let k = 0; k < 12; k++) {
                const n = nodes[(Math.random() * nodes.length) | 0];
                const d = Math.hypot(n.x - lk.x, n.z - lk.z);
                const sc = Math.abs(d - want) + Math.random() * 10;
                if (d > 6 && sc < bs) { bs = sc; best = n; }
              }
              if (best) this.searchGoal = new THREE.Vector3(best.x, best.y || 0, best.z);
            }
            moveTo = this.searchGoal;
          }
          // 狙撃手は高所を確保。残り90秒の広域レーダー中は中央寄りの高所を選び直して合流を狙う
          if (this.isSniper && w.kind === 'sniper') {
            const endChase = g.matchTime <= (g.radarEndTime || 90) && !this.targetVisible;
            if (!endChase) {
              this.perchT -= dt;
              const eg = g.matchTime <= (g.radarEndTime || 90); if (!this.perch || this.perchT <= 0) { this.perch = eg ? this.pickPerch(_v2.set(0, 0, 0), true) : this.pickPerch(t.pos); this.perchT = 12; }
              if (this.perch) moveTo = _v2.set(this.perch.x, this.perch.y, this.perch.z);
            }
          }
        }
      }
    } else {
      // 標的不明：中央へ索敵（狙撃手は高所を確保しに行く）
      if (rallying) {
        this.mode = 'rally';
        a.ads = false; this.adsT = 0;
        moveTo = _v2.copy(leader.pos).add(this.followOffset).clone();
      } else {
        this.mode = 'roam';
        a.ads = false; this.adsT = 0;
        if (this.isSniper || (this.command === 'cover')) {
          this.perchT -= dt;
          // 残り90秒の広域レーダー中は中央寄りの高所へ移って合流を狙う（隠れ続けて時間切れになるのを防ぐ）
          const eg = this.isSniper && g.matchTime <= (g.radarEndTime || 90);
          if (!this.perch || this.perchT <= 0) { this.perch = eg ? this.pickPerch(_v2.set(0, 0, 0), true) : this.pickPerch(this.a.pos); this.perchT = 16; }
          if (this.perch) moveTo = _v2.set(this.perch.x, this.perch.y, this.perch.z);
        }
        if (!moveTo) {
          if (!this.goal || a.pos.distanceTo(this.goal) < 4) {
            const nodes = g.city.streetNodes;
            if (g.city.layout === 'river') {
              // 河川敷：岸辺の最前線（橋のたもと付近）へ寄って索敵する
              const front = nodes.filter(n => Math.abs(n.z) <= 64);
              const n = (front.length ? front : nodes)[(Math.random() * (front.length || nodes.length)) | 0];
              this.goal = new THREE.Vector3(n.x, n.y || 0, n.z);
            } else {
              // 標的不明：最後に見た場所（新しければ）か、中央寄りのノードへ寄って探す
              const seenFresh = this.lastKnownT && (g.time - this.lastKnownT < 25);
              if (seenFresh && Math.hypot(a.pos.x - this.lastKnown.x, a.pos.z - this.lastKnown.z) > 6 && Math.random() < 0.55) {
                // 最後に見た場所の最寄り道路上ノードへ向かう（生の座標へ直進して壁に詰まらない）
                let bn = null, bd = 1e9;
                for (const n of nodes) { const d = Math.hypot(n.x - this.lastKnown.x, n.z - this.lastKnown.z); if (d < bd) { bd = d; bn = n; } }
                this.goal = new THREE.Vector3(bn.x, bn.y || 0, bn.z);
              } else {
                // 中央寄りの道路上ノードを75%、それ以外の道路上ノードを25%で選ぶ
                // （座標を縮めて建物の中へ向かわせない＝壁に詰まってのスタックを防ぐ）
                const centerPool = nodes.filter(n => Math.abs(n.x) <= 80 && Math.abs(n.z) <= 80);
                const pool = centerPool.length && Math.random() < 0.75 ? centerPool : nodes;
                const n = pool[(Math.random() * pool.length) | 0];
                this.goal = new THREE.Vector3(n.x, n.y || 0, n.z);
              }
            }
          }
          moveTo = this.goal;
        }
      }
      a.lockTarget = null;
    }

    // バッグワーム／カメレオン（非交戦中に隠密展開）
    // 残り90秒の終盤で標的を探して動き回るとき（roam）はバッグワームを解く：隠れ続けて時間切れになるのを防ぎ、
    // 広域レーダーに映る相手として遭遇しやすくする（交戦・待ち伏せ中は従来どおり着たまま）
    {
      const endg = g.matchTime <= (g.radarEndTime || 90);
      const searching = endg && (this.mode === 'roam' || g.matchTime <= 25);
      if (!engage) {
        for (const s of [1, 2]) {
          const o = this.optKeyAt(s), opt = OPTIONS[o];
          if (!opt || this.optCdAt(s) > 0) continue;
          // バッグワームの解除はトリオンを消費しないので、待ち時間だけ見る
          if (o === 'bagworm' && a.bagworm && searching) { this.fireOpt(inp, s); break; }
          if (!this.optReady(s, opt.cost || 0)) continue;
          let want = false;
          if (o === 'bagworm' && !a.bagworm && !searching && Math.random() < dt * 0.8 * P.bagMul) want = true;
          if (o === 'chameleon' && !a.chameleon && Math.random() < dt * 1.1 * P.optMul) want = true;
          if (want) { this.fireOpt(inp, s); break; }
        }
      }
    }

    // ---- 味方への指示（自軍のCPUのみ） ----
    if (this.command && a.team === 0) {
      const leader = g.player && !g.player.dead ? g.player : null;
      if (this.command === 'gather' && leader) {
        if (!engage) {
          if (a.pos.distanceTo(leader.pos) > 9) moveTo = _v2.copy(leader.pos).add(this.followOffset).clone();
          else { moveTo = null; inp.mx = 0; inp.mz = 0; inp.speed = 0; }
        }
      } else if (this.command === 'attack') {
        const foe = t || this.nearestEnemy();
        if (foe && (!engage || !this.targetVisible)) moveTo = this.targetVisible ? foe.pos : this._navTarget(foe.pos);
      } else if (this.command === 'cover') {
        if (!engage) {
          this.perchT -= dt;
          if (!this.perch || this.perchT <= 0) {
            this.perch = this.pickPerch(leader ? leader.pos : a.pos);
            this.perchT = 14;
          }
          if (this.perch) moveTo = _v2.set(this.perch.x, this.perch.y, this.perch.z);
          else if (leader && a.pos.distanceTo(leader.pos) > 14) moveTo = leader.pos.clone();
        }
      }
    }

    if (moveTo) this.followPath(moveTo, dt);
    // 近接メインの追跡：見えていない相手（遮蔽物の陰・橋の向こう）へもダッシュで詰める
    if (!engage && t && this.meleeMain && dist < 30 && a.dashCd <= 0 && a.trion > 10 && (inp.mx || inp.mz) && Math.random() < dt * 1.4) inp.dash = true;
    // 残り90秒の広域レーダー中は、見えていない相手の元へダッシュも使って寄る（時間切れ対策）
    if (!engage && t && g.matchTime <= (g.radarEndTime || 90) && a.dashCd <= 0 && a.trion > 12 && (inp.mx || inp.mz) && Math.random() < dt * 1.2) inp.dash = true;
    // 向き
    if (!engage && (inp.mx || inp.mz)) { a.aimYaw = Math.atan2(-inp.mx, -inp.mz); a.aimPitch *= 0.9; a.aimPoint.set(a.pos.x - Math.sin(a.aimYaw) * 20, a.pos.y + 1.4, a.pos.z - Math.cos(a.aimYaw) * 20); }
    // テレポーター：非交戦中は移動方向へワープして距離を詰める（2枠のどちらかに持っていれば働く）
    if (!engage && !inp.opt && !inp.opt2 && (inp.mx || inp.mz)) {
      for (const s of [1, 2]) {
        if (this.optKeyAt(s) !== 'teleporter' || !this.optReady(s, OPTIONS.teleporter.cost || 0)) continue;
        if (Math.random() < dt * 0.35 * P.optMul) { this.fireOpt(inp, s); break; }
      }
    }
    if (this.detourT > 0) {
      this.detourT -= dt;
      const l = Math.hypot(inp.mx, inp.mz);
      if (l > 0.01) {
        const c = -0.35, n = 0.94 * this.detourS, mx = inp.mx, mz = inp.mz;   // 進みたい向きから約110度横へ
        inp.mx = mx * c - mz * n; inp.mz = mx * n + mz * c;
      }
    }
    // スタック検出
    this.checkT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 0.8;
      const moved = Math.hypot(a.pos.x - this.lastPos.x, a.pos.z - this.lastPos.z);
      const eng = this.mode === 'engage' && this.targetVisible;
      this.engStillT = eng && moved < 0.5 ? (this.engStillT || 0) + 0.8 : 0;   // フェンス越しなどで撃ち合ったまま6秒動けない時は回り込む
      if ((inp.mx || inp.mz) && moved < 0.5 && (!eng || this.engStillT > 6)) {
        // 交戦中（敵が見えている）の壁際押し込みは「動けなくなった」に数えない
        this.stuckT += 0.8;
        if (a.onGround) inp.jump = true;
        if (this.stuckT > 2.0) {
          // 同じ経路を引き直すだけでは障害物の前で止まり続けるため、横へ回り込む（だめなら逆側へ・だんだん長く）
          this.repathT = 0; this.stuckT = 0; this.strafe = -this.strafe; this.path = [];
          this.stuckN = Math.min(5, (this.stuckN || 0) + 1);
          this.detourS = this.stuckN % 2 ? 1 : -1;
          this.detourT = 0.5 + this.stuckN * 0.35;
          if (this.stuckN >= 2 && this.target && !this.targetVisible) { this.target = null; this.searchGoal = null; }
          if (this.stuckN >= 3) { this.goal = null; this.searchGoal = null; }
        }
      } else { this.stuckT = 0; if (moved > 4) this.stuckN = Math.max(0, (this.stuckN || 0) - 0.5) | 0; }
      this.lastPos.copy(a.pos);
    }
    // 味方との距離
    for (const o of g.actors) {
      if (o === a || o.dead || o.team !== a.team) continue;
      const dx = a.pos.x - o.pos.x, dz = a.pos.z - o.pos.z, d2 = dx * dx + dz * dz;
      if (d2 < 4 && d2 > 0.001) { inp.mx += dx * 0.3; inp.mz += dz * 0.3; }
    }
  }

  pickPerch(targetPos, centerBias = false) {
    const city = this.game.city;
    let best = null, bs = 1e9;
    for (const n of city.nodes) {
      if (n.kind !== 'roofEdge' && n.kind !== 'window' && n.kind !== 'roof') continue;
      if (n.b && n.b.collapse && (n.b.collapse.state === 'warning' || n.b.collapse.state === 'sinking' || n.b.collapse.state === 'rubble')) continue;
      if (n.y < 3.8) continue; // 2F以上の高所だけ
      const d = Math.hypot(n.x - targetPos.x, n.z - targetPos.z);
      const maxD = this.hasOption('bagworm') || this.isSniper ? 110 : 85;
      if (d < 22 || d > maxD) continue;
      const self = Math.hypot(n.x - this.a.pos.x, n.z - this.a.pos.z);
      // centerBias: 中央から約50mの高所に寄せる（終盤に両軍の狙撃手が顔を合わせやすくする）
      const s = centerBias ? Math.abs(d - 34) * 1.0 + Math.random() * 10 : self * 0.8 + Math.abs(d - 55) * 0.45 + Math.random() * 20;
      if (s < bs) { bs = s; best = n; }
    }
    // 高所が見つからないときは、いちばん近い建物の窓・屋上を目指す
    if (!best) {
      let bd = 1e9;
      for (const n of city.nodes) {
        if (n.kind !== 'window' && n.kind !== 'roofEdge' && n.kind !== 'approach') continue;
        if (n.b && n.b.collapse && (n.b.collapse.state === 'warning' || n.b.collapse.state === 'sinking' || n.b.collapse.state === 'rubble')) continue;
        if (n.y < 3.8) continue;
        const d = Math.hypot(n.x - this.a.pos.x, n.z - this.a.pos.z);
        if (d < bd) { bd = d; best = n; }
      }
    }
    return best;
  }

  // 見えていない相手の位置（室内・壁の向こう等）へは、その位置の最寄りナビノードを目的地にする
  // （生の座標へ直進して建物の角や壁に押し付き続けるのを防ぐ）
  _navTarget(p) {
    const city = this.game.city;
    let nd = null, bd = 1e9;
    let bAt = city.buildingAt(p.x, p.y, p.z);
    // 崩れそう・崩れた建物の中へは経路点を取らない（外の最寄りに使う）
    if (bAt && bAt.collapse && (bAt.collapse.state === 'warning' || bAt.collapse.state === 'sinking' || bAt.collapse.state === 'rubble')) bAt = null;
    for (const n of city.nodes) {
      if (Math.abs(n.y - p.y) > 2.6) continue;
      if ((n.b || null) !== (bAt || null)) continue;
      const d = (n.x - p.x) ** 2 + (n.z - p.z) ** 2;
      if (d < bd) { bd = d; nd = n; }
    }
    if (!nd) { nd = city.nearestNode(p); }
    return nd ? new THREE.Vector3(nd.x, nd.y, nd.z) : p.clone();
  }

  followPath(dest, dt) {
    const a = this.a, g = this.game, inp = a.input;
    this.repathT -= dt;
    if (this.repathT <= 0 || !this.path.length || (this._dest && this._dest.distanceTo(dest) > 6)) {
      this.repathT = 1.5 + Math.random();
      this.path = g.city.findPath(a.pos, dest);
      this.pi = 0;
      this._dest = dest.clone();
      // 既に通過済みのノードを飛ばす
      if (this.path.length > 1) {
        const n0 = this.path[0], n1 = this.path[1];
        const d01 = Math.hypot(n1.x - n0.x, n1.z - n0.z), da1 = Math.hypot(n1.x - a.pos.x, n1.z - a.pos.z);
        if (da1 < d01 && Math.abs(n0.y - a.pos.y) < 1.5) this.pi = 1;
      }
    }
    let tx, ty, tz;
    if (this.pi < this.path.length) {
      const n = this.path[this.pi];
      tx = n.x; ty = n.y; tz = n.z;
      const dh = Math.hypot(tx - a.pos.x, tz - a.pos.z);
      if (dh < 1.0 && Math.abs(ty - a.pos.y) < 2.2) { this.pi++; this._underT = 0; }
      else if (dh <= 0.45) {
        // 経路点の真下（真上）に来たが階が違う：入力が0になって止まり続けるので、少し待って次の点へ進む
        this._underT = (this._underT || 0) + dt;
        if (this._underT > 0.4) { this.pi++; this._underT = 0; this.repathT = Math.max(this.repathT, 1.5); }
      } else this._underT = 0;
      // 高低差が大きい（屋上など）ならグラスホッパー（2枠のどちらかに持っていれば働く）
      if (ty - a.pos.y > 3 && dh < 6 && !inp.opt && !inp.opt2 && Math.random() < 0.02) {
        for (const s of [1, 2]) {
          if (this.optKeyAt(s) !== 'grasshopper' || !this.optReady(s, OPTIONS.grasshopper.cost || 0)) continue;
          this.fireOpt(inp, s); break;
        }
      }
    } else { tx = dest.x; ty = dest.y; tz = dest.z; }
    const dx = tx - a.pos.x, dz = tz - a.pos.z, l = Math.hypot(dx, dz);
    if (l > 0.4) { inp.mx = dx / l; inp.mz = dz / l; inp.speed = BODY.run * (this.prof.moveMul === undefined ? 1 : this.prof.moveMul); }
  }
}
