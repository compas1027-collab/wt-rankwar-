// ===== Web Audio 合成音（外部音声ファイル不使用） =====

class AudioSys {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
    this.listener = { x: 0, y: 0, z: 0 };
    this._stepAlt = 0;
    this._last = {};
  }

  // 初回タップで呼ぶ
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : (this.volume === undefined ? 0.7 : this.volume);
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 6;
      this.master.connect(comp); comp.connect(this.ctx.destination);
      // 短い残響（ディレイ）
      this.verb = this.ctx.createDelay(1.0); this.verb.delayTime.value = 0.11;
      const fb = this.ctx.createGain(); fb.gain.value = 0.32;
      const vf = this.ctx.createBiquadFilter(); vf.type = 'lowpass'; vf.frequency.value = 2200;
      this.verbIn = this.ctx.createGain(); this.verbIn.gain.value = 0.35;
      this.verbIn.connect(this.verb); this.verb.connect(vf); vf.connect(fb); fb.connect(this.verb); vf.connect(this.master);
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this._startAmbience();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : (this.volume === undefined ? 0.7 : this.volume), this.ctx.currentTime, 0.05);
  }

  setVolume(v) {
    this.volume = v;
    if (this.master && !this.muted) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  setListener(x, y, z) { this.listener.x = x; this.listener.y = y; this.listener.z = z; }

  _vol(pos, base = 1) {
    if (!pos) return base;
    const dx = pos.x - this.listener.x, dy = pos.y - this.listener.y, dz = pos.z - this.listener.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return base / (1 + d / 14);
  }

  _out(vol, verb = 0) {
    const g = this.ctx.createGain(); g.gain.value = vol;
    g.connect(this.master);
    if (verb > 0) { const v = this.ctx.createGain(); v.gain.value = verb; g.connect(v); v.connect(this.verbIn); }
    return g;
  }

  _osc(type, f0, f1, dur, vol, dest, t0 = 0, curve = 'exp') {
    const c = this.ctx, t = c.currentTime + t0;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (curve === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    else o.frequency.linearRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.02);
    return o;
  }

  _noise(dur, vol, dest, ftype, f0, f1, q = 1, t0 = 0) {
    const c = this.ctx, t = c.currentTime + t0;
    const s = c.createBufferSource(); s.buffer = this.noise;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter(); f.type = ftype; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  }

  // 同一音の過剰連打を抑制
  _throttle(name, ms) {
    const now = performance.now();
    if (this._last[name] && now - this._last[name] < ms) return true;
    this._last[name] = now; return false;
  }

  play(name, pos = null, vol = 1) {
    if (!this.ctx || this.muted) return;
    const v = this._vol(pos, vol);
    if (v < 0.02) return;
    const fn = this['_s_' + name];
    if (fn) fn.call(this, v);
  }

  // ---- 武器ごとの銃声 ----
  _s_asteroid(v) {
    if (this._throttle('ast', 40)) return;
    const o = this._out(v * 0.5, 0.2);
    this._osc('square', 1500, 320, 0.08, 0.35, o);
    this._noise(0.05, 0.4, o, 'highpass', 3000, 1500);
  }
  // ---- 射手5種の銃声（耳で区別できるよう音色を分ける） ----
  // メテオラ：中低音の「ドン」（短く沈む正弦波）
  _s_meteora(v) {
    const o = this._out(v * 0.85, 0.3);
    this._osc('sine', 210, 52, 0.3, 0.9, o);
    this._osc('triangle', 640, 96, 0.16, 0.32, o);
    this._noise(0.26, 0.45, o, 'lowpass', 2200, 220);
  }
  // ハウンド：上昇する細い「ピュイン」（ビブラート付きのチャープ）
  _s_hound(v) {
    if (this._throttle('hnd', 50)) return;
    const o = this._out(v * 0.5, 0.28);
    const os = this._osc('triangle', 620, 1900, 0.22, 0.42, o, 0, 'lin');
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 46;
    const lg = this.ctx.createGain(); lg.gain.value = 280; lfo.connect(lg); lg.connect(os.frequency);
    lfo.start(); lfo.stop(this.ctx.currentTime + 0.26);
    this._osc('sine', 1400, 2700, 0.14, 0.22, o, 0.02, 'lin');
    this._noise(0.08, 0.2, o, 'bandpass', 4400, 2800, 3);
  }
  // バイパー：鋭い「ビュッ」（高い域を上下するだけの短いスイープ）
  _s_viper(v) {
    if (this._throttle('vip', 45)) return;
    const o = this._out(v * 0.5, 0.25);
    this._osc('sawtooth', 520, 2600, 0.045, 0.32, o);
    this._osc('sawtooth', 2600, 430, 0.09, 0.28, o, 0.045);
    this._osc('square', 1900, 3200, 0.03, 0.16, o, 0.012);
    this._noise(0.04, 0.22, o, 'highpass', 5200, 3200);
  }
  _s_eaglet(v) {
    const o = this._out(v * 0.9, 0.7);
    this._noise(0.35, 0.9, o, 'highpass', 6000, 800, 0.7);
    this._osc('sine', 1100, 140, 0.25, 0.5, o);
    this._osc('sawtooth', 300, 60, 0.4, 0.25, o);
  }
  _s_lightning(v) {
    if (this._throttle('lig', 60)) return;
    const o = this._out(v * 0.6, 0.3);
    this._osc('sawtooth', 3200, 700, 0.06, 0.4, o);
    this._noise(0.05, 0.4, o, 'highpass', 7000, 3000);
  }
  _s_ibis(v) {
    const o = this._out(v * 1.0, 0.9);
    this._osc('sawtooth', 90, 30, 0.9, 0.7, o);
    this._osc('square', 220, 40, 0.5, 0.35, o);
    this._noise(0.8, 0.9, o, 'lowpass', 5000, 120, 0.8);
    this._osc('sine', 1800, 300, 0.3, 0.25, o);
  }
  // ---- 狙撃3種の着弾音（発射音と対になる音色。3種で聞き分けられるよう別々） ----
  // イーグレット：鋭く澄んだ「カァンッ」（高く抜ける金属音＋空気の抜け）
  _s_impactEaglet(v) {
    if (this._throttle('impE', 45)) return;
    const o = this._out(v * 0.5, 0.3);
    this._osc('triangle', 2600, 1500, 0.16, 0.5, o);
    this._osc('sine', 3900, 2800, 0.1, 0.28, o, 0.015);
    this._noise(0.07, 0.36, o, 'highpass', 6500, 3000);
  }
  // ライトニング：電気が走る「バチッ」（ごく短い高域のパルスを2つ）
  _s_impactLightning(v) {
    if (this._throttle('impL', 35)) return;
    const o = this._out(v * 0.42, 0.14);
    this._osc('square', 4400, 3200, 0.03, 0.3, o);
    this._osc('sawtooth', 2600, 4100, 0.03, 0.26, o, 0.028);
    this._noise(0.05, 0.36, o, 'highpass', 8200, 4800);
  }
  // アイビス：重く沈む「ドン」（低い胴に響く一撃）
  _s_impactIbis(v) {
    const o = this._out(v * 0.95, 0.55);
    this._osc('sine', 135, 38, 0.42, 0.9, o);
    this._osc('triangle', 300, 72, 0.22, 0.32, o, 0.01);
    this._noise(0.3, 0.55, o, 'lowpass', 1500, 90);
  }
  // 頭に当てた時だけ鳴る専用の短い音（頭部命中を知らせる「キィンッ」）
  _s_headshot(v) {
    if (this._throttle('hs', 30)) return;
    const o = this._out(v * 0.55, 0.12);
    this._osc('sine', 2100, 3150, 0.09, 0.5, o);
    this._osc('triangle', 3150, 4200, 0.06, 0.26, o, 0.02);
    this._noise(0.03, 0.25, o, 'highpass', 7000, 5000);
  }
  _s_lead(v) {
    const o = this._out(v * 0.6, 0.3);
    this._osc('square', 260, 60, 0.2, 0.4, o);
    this._noise(0.15, 0.35, o, 'lowpass', 900, 200);
  }
  // ---- 新トリガー ----
  _s_senku(v) {
    if (this._throttle('snk', 50)) return;
    const o = this._out(v * 0.7, 0.35);
    this._noise(0.2, 0.8, o, 'bandpass', 5200, 800, 2);
    this._osc('sine', 3200, 1600, 0.22, 0.22, o);
  }
  _s_senkuWave(v) {
    if (this._throttle('snw', 60)) return;
    const o = this._out(v * 0.75, 0.4);
    this._osc('sawtooth', 1800, 420, 0.24, 0.28, o);
    this._noise(0.26, 0.75, o, 'bandpass', 3800, 600, 2.5);
    this._osc('sine', 900, 240, 0.2, 0.3, o, 0.03);
  }
  // トマホーク：金属を打つ「カチッ」＋中音の「ヒュルッ」
  _s_tomahawk(v) {
    if (this._throttle('tmh', 50)) return;
    const o = this._out(v * 0.75, 0.35);
    this._noise(0.05, 0.5, o, 'bandpass', 3400, 2400, 4);
    this._osc('square', 1300, 620, 0.06, 0.22, o);
    this._osc('sawtooth', 460, 210, 0.2, 0.32, o, 0.02);
    this._osc('triangle', 880, 320, 0.2, 0.3, o, 0.04);
    this._noise(0.2, 0.4, o, 'bandpass', 2200, 700, 1.8, 0.02);
  }
  // サラマンダー：低く唸る「ゴロロ」（低いうなり付きの重い音）
  _s_salamander(v) {
    if (this._throttle('slm', 60)) return;
    const o = this._out(v * 0.9, 0.45);
    this._osc('sawtooth', 120, 46, 0.36, 0.5, o);
    const os = this._osc('sine', 165, 44, 0.34, 0.85, o);
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 26;
    const lg = this.ctx.createGain(); lg.gain.value = 26; lfo.connect(lg); lg.connect(os.frequency);
    lfo.start(); lfo.stop(this.ctx.currentTime + 0.4);
    this._noise(0.34, 0.55, o, 'lowpass', 1300, 140);
  }
  _s_escudo(v) {
    const o = this._out(v * 0.6, 0.4);
    this._osc('sine', 240, 720, 0.28, 0.45, o);
    this._osc('triangle', 480, 1440, 0.24, 0.28, o);
    this._noise(0.2, 0.35, o, 'bandpass', 1800, 3600, 4);
  }
  _s_teleport(v) {
    const o = this._out(v * 0.65, 0.5);
    this._osc('sine', 220, 2600, 0.2, 0.45, o);
    this._osc('square', 1800, 240, 0.16, 0.15, o, 0.12);
    this._noise(0.2, 0.45, o, 'bandpass', 900, 4200, 2);
  }

  // ---- その他 ----
  _s_explosion(v) {
    const o = this._out(v * 1.0, 0.8);
    this._noise(1.1, 1.0, o, 'lowpass', 2600, 80, 0.7);
    this._osc('sine', 110, 28, 0.9, 1.0, o);
    this._noise(0.4, 0.5, o, 'bandpass', 900, 200, 1.5, 0.08);
  }
  // ---- 射手5種の着弾音（発射音と対になる音色。武器ごとに別々） ----
  // ハウンド：軽い電撃の「ピチッ」
  _s_impactHound(v) {
    if (this._throttle('impH', 45)) return;
    const o = this._out(v * 0.42, 0.12);
    this._osc('triangle', 1500, 500, 0.1, 0.5, o);
    this._osc('sine', 2500, 1700, 0.05, 0.24, o, 0.01);
    this._noise(0.05, 0.32, o, 'bandpass', 3200, 1500, 3);
  }
  // バイパー：硬い金属の「キンッ」
  _s_impactViper(v) {
    if (this._throttle('impV', 45)) return;
    const o = this._out(v * 0.42, 0.22);
    this._osc('square', 2900, 2400, 0.045, 0.24, o);
    this._osc('triangle', 2200, 3500, 0.11, 0.3, o, 0.02);
    this._noise(0.04, 0.34, o, 'highpass', 6000, 3800);
  }
  // メテオラ：深く重い一発「ズドン」
  _s_explosionMeteora(v) {
    const o = this._out(v * 1.05, 0.8);
    this._osc('sine', 150, 32, 0.9, 1.0, o);
    this._osc('triangle', 300, 60, 0.36, 0.35, o, 0.02);
    this._noise(0.95, 0.95, o, 'lowpass', 1900, 70, 0.8);
  }
  // トマホーク：割れる「バキッ」＋中低音の「ドン」＋金属の余韻
  _s_explosionTomahawk(v) {
    const o = this._out(v * 0.95, 0.72);
    this._noise(0.2, 0.85, o, 'bandpass', 2600, 500, 1.2);
    this._osc('square', 340, 68, 0.18, 0.4, o);
    this._osc('sine', 190, 46, 0.5, 0.8, o, 0.03);
    this._osc('sine', 1500, 760, 0.2, 0.12, o, 0.02);
    this._noise(0.5, 0.55, o, 'lowpass', 1500, 120, 0.8, 0.02);
  }
  // サラマンダー：長く沈む地響き「ゴーッ」＋炎の揺らぎ
  _s_explosionSalamander(v) {
    const o = this._out(v * 1.05, 0.9);
    this._osc('sawtooth', 92, 24, 1.3, 0.55, o);
    this._osc('sine', 118, 22, 1.35, 0.95, o);
    this._noise(1.35, 0.85, o, 'lowpass', 1100, 55, 0.9);
    this._noise(0.55, 0.32, o, 'bandpass', 700, 240, 1.5, 0.28);
  }
  _s_slash(v) {
    if (this._throttle('sl', 50)) return;
    const o = this._out(v * 0.6, 0.3);
    this._noise(0.16, 0.7, o, 'bandpass', 5000, 900, 2);
    this._osc('sine', 2600, 1800, 0.18, 0.2, o);
  }
  _s_slashHeavy(v) {
    const o = this._out(v * 0.8, 0.4);
    this._noise(0.25, 0.9, o, 'bandpass', 3000, 400, 1.5);
    this._osc('sawtooth', 300, 80, 0.2, 0.3, o);
  }
  // ---- 近接4種の振る音（武器ごとに別々の音色。3段目は Heavy で低く重く） ----
  // 弧月：澄んだ風切り「シュンッ」
  _s_slashKogetsu(v) {
    if (this._throttle('slk', 45)) return;
    const o = this._out(v * 0.62, 0.3);
    this._noise(0.16, 0.7, o, 'bandpass', 5200, 1100, 2);
    this._osc('sine', 2800, 1900, 0.18, 0.22, o);
  }
  _s_slashKogetsuHeavy(v) {
    const o = this._out(v * 0.88, 0.4);
    this._noise(0.27, 0.85, o, 'bandpass', 4200, 520, 1.4);
    this._osc('sawtooth', 240, 70, 0.24, 0.3, o);
    this._osc('sine', 150, 60, 0.26, 0.4, o);
  }
  // 旋空弧月：長く伸びる風切り「ヒュンッ」
  _s_slashSenku(v) {
    if (this._throttle('sls', 50)) return;
    const o = this._out(v * 0.66, 0.35);
    this._noise(0.25, 0.72, o, 'bandpass', 6600, 750, 2.4);
    this._osc('sine', 3500, 1200, 0.27, 0.24, o);
    this._osc('triangle', 900, 420, 0.2, 0.16, o, 0.04);
  }
  _s_slashSenkuHeavy(v) {
    const o = this._out(v * 0.9, 0.45);
    this._noise(0.34, 0.88, o, 'bandpass', 5200, 420, 1.6);
    this._osc('sawtooth', 420, 90, 0.3, 0.3, o);
    this._osc('sine', 200, 70, 0.32, 0.42, o, 0.02);
    this._osc('triangle', 1300, 500, 0.22, 0.2, o, 0.05);
  }
  // スコーピオン：短く鋭い「シャッ」
  _s_slashScorpion(v) {
    if (this._throttle('slc', 30)) return;
    const o = this._out(v * 0.5, 0.22);
    this._noise(0.09, 0.72, o, 'highpass', 6800, 2600);
    this._osc('square', 3200, 2100, 0.07, 0.16, o);
  }
  _s_slashScorpionHeavy(v) {
    const o = this._out(v * 0.72, 0.34);
    this._noise(0.16, 0.85, o, 'bandpass', 5200, 1500, 1.2);
    this._osc('triangle', 1700, 520, 0.14, 0.32, o);
    this._osc('square', 5200, 3600, 0.05, 0.18, o);
    this._osc('sawtooth', 1800, 700, 0.12, 0.2, o, 0.02);
  }
  // レイガスト：重く低い「ブンッ」
  _s_slashRaygust(v) {
    if (this._throttle('slr', 70)) return;
    const o = this._out(v * 0.85, 0.4);
    this._noise(0.3, 0.85, o, 'bandpass', 2600, 360, 1.4);
    this._osc('sawtooth', 260, 70, 0.26, 0.34, o);
    this._osc('sine', 140, 60, 0.3, 0.4, o);
  }
  _s_slashRaygustHeavy(v) {
    const o = this._out(v * 1.05, 0.5);
    this._noise(0.42, 0.95, o, 'bandpass', 1900, 180, 1.2);
    this._osc('sawtooth', 180, 45, 0.36, 0.38, o);
    this._osc('sine', 95, 38, 0.42, 0.55, o);
    this._osc('triangle', 420, 110, 0.2, 0.26, o);
  }
  // ---- 近接4種の当たった音（武器ごとに別々。3段目は Heavy） ----
  // 弧月：澄んだ「キンッ」
  _s_slashHitKogetsu(v) {
    if (this._throttle('hkg', 25)) return;
    const o = this._out(v * 0.55, 0.25);
    this._osc('triangle', 2400, 1200, 0.12, 0.45, o);
    this._noise(0.08, 0.4, o, 'highpass', 5200, 2400);
    this._osc('sine', 3600, 2600, 0.08, 0.2, o, 0.01);
  }
  _s_slashHitKogetsuHeavy(v) {
    const o = this._out(v * 0.8, 0.38);
    this._osc('triangle', 1900, 700, 0.2, 0.5, o);
    this._osc('sine', 130, 60, 0.22, 0.5, o);
    this._noise(0.18, 0.55, o, 'bandpass', 3600, 900, 2);
    this._osc('square', 900, 320, 0.1, 0.22, o);
  }
  // 旋空弧月：長刀のやや長い「シャァンッ」
  _s_slashHitSenku(v) {
    if (this._throttle('hsn', 30)) return;
    const o = this._out(v * 0.6, 0.3);
    this._noise(0.14, 0.55, o, 'bandpass', 4400, 1200, 2.2);
    this._osc('triangle', 1700, 900, 0.16, 0.35, o);
  }
  _s_slashHitSenkuHeavy(v) {
    const o = this._out(v * 0.85, 0.42);
    this._noise(0.26, 0.6, o, 'bandpass', 3600, 500, 1.8);
    this._osc('sine', 120, 48, 0.28, 0.55, o);
    this._osc('sawtooth', 320, 80, 0.22, 0.3, o);
    this._osc('triangle', 1300, 420, 0.18, 0.3, o, 0.02);
  }
  // スコーピオン：軽く鋭い「チッ」
  _s_slashHitScorpion(v) {
    if (this._throttle('hsc', 22)) return;
    const o = this._out(v * 0.42, 0.16);
    this._osc('square', 3800, 2700, 0.04, 0.26, o);
    this._noise(0.05, 0.46, o, 'highpass', 6200, 3600);
    this._osc('triangle', 2600, 2000, 0.06, 0.22, o);
  }
  _s_slashHitScorpionHeavy(v) {
    const o = this._out(v * 0.68, 0.3);
    this._noise(0.12, 0.55, o, 'bandpass', 4200, 1400, 1.6);
    this._osc('triangle', 2200, 800, 0.14, 0.4, o);
    this._osc('sine', 140, 60, 0.16, 0.45, o);
    this._osc('square', 1600, 900, 0.05, 0.2, o);
  }
  // レイガスト：重い「ガツッ」
  _s_slashHitRaygust(v) {
    if (this._throttle('hrg', 45)) return;
    const o = this._out(v * 0.85, 0.4);
    this._osc('sine', 120, 50, 0.24, 0.8, o);
    this._osc('triangle', 360, 110, 0.16, 0.35, o);
    this._noise(0.2, 0.6, o, 'lowpass', 1500, 240);
  }
  _s_slashHitRaygustHeavy(v) {
    const o = this._out(v * 1.0, 0.5);
    this._osc('sine', 95, 36, 0.34, 0.95, o);
    this._osc('sawtooth', 160, 45, 0.28, 0.4, o);
    this._noise(0.34, 0.75, o, 'lowpass', 1100, 120);
    this._osc('triangle', 260, 80, 0.2, 0.3, o, 0.02);
  }
  _s_shieldOn(v) {
    if (this._throttle('sh', 250)) return;
    const o = this._out(v * 0.35, 0.3);
    this._osc('sine', 500, 1000, 0.18, 0.4, o);
    this._osc('sine', 750, 1500, 0.18, 0.3, o);
  }
  _s_shieldHit(v) {
    if (this._throttle('shh', 45)) return;
    const o = this._out(v * 0.5, 0.4);
    this._noise(0.12, 0.6, o, 'bandpass', 2600, 1800, 6);
    this._osc('triangle', 1700, 1300, 0.15, 0.35, o);
  }
  _s_shieldBreak(v) {
    const o = this._out(v * 0.6, 0.5);
    this._noise(0.4, 0.7, o, 'highpass', 4000, 1500);
    this._osc('square', 900, 200, 0.3, 0.3, o);
  }
  _s_bailout(v) {
    const o = this._out(v * 0.9, 0.9);
    this._osc('sine', 200, 2400, 1.2, 0.5, o);
    this._osc('triangle', 300, 3600, 1.2, 0.3, o);
    this._noise(1.0, 0.5, o, 'highpass', 800, 8000, 0.7);
  }
  _s_step(v) {
    if (this._throttle('st', 90)) return;
    const o = this._out(v * 0.22, 0);
    this._stepAlt ^= 1;
    this._noise(0.06, 0.6, o, 'lowpass', this._stepAlt ? 900 : 700, 200, 1);
  }
  _s_land(v) {
    const o = this._out(v * 0.35, 0);
    this._noise(0.12, 0.7, o, 'lowpass', 600, 100, 1);
  }
  _s_hit(v) {
    if (this._throttle('hit', 40)) return;
    const o = this._out(v * 0.45, 0);
    this._osc('square', 1900, 1500, 0.05, 0.4, o);
  }
  _s_hurt(v) {
    if (this._throttle('hurt', 80)) return;
    const o = this._out(v * 0.5, 0);
    this._osc('sawtooth', 220, 90, 0.15, 0.4, o);
    this._noise(0.1, 0.4, o, 'lowpass', 1500, 300);
  }
  _s_glass(v) {
    if (this._throttle('gl', 60)) return;
    const o = this._out(v * 0.6, 0.5);
    this._noise(0.5, 0.7, o, 'highpass', 5000, 2500, 1);
    for (let i = 0; i < 4; i++) this._osc('sine', 3000 + Math.random() * 3000, 2500, 0.15, 0.12, o, Math.random() * 0.15);
  }
  _s_crumble(v) {
    if (this._throttle('cr', 70)) return;
    const o = this._out(v * 0.7, 0.5);
    this._noise(0.7, 0.8, o, 'lowpass', 1200, 90, 0.8);
    this._osc('sine', 80, 35, 0.4, 0.5, o);
  }
  // 建物の崩撞：予告中のきしむ音（低いうなり＋金属のきしみ）
  _s_creak(v) {
    if (this._throttle('creak', 140)) return;
    const o = this._out(v * 0.6, 0.6);
    this._noise(0.45, 0.55, o, 'bandpass', 420, 170, 7);
    this._osc('sawtooth', 95, 60, 0.5, 0.22, o);
    this._osc('square', 290, 185, 0.28, 0.07, o, 0.12);
  }
  // 崩れ落ちる瞬間の大きな地鳴り
  _s_collapse(v) {
    if (this._throttle('clp', 250)) return;
    const o = this._out(v * 0.95, 0.7);
    this._noise(1.5, 0.95, o, 'lowpass', 900, 45, 0.8);
    this._noise(0.9, 0.5, o, 'bandpass', 700, 160, 1.2, 0.15);
    this._osc('sine', 62, 24, 1.1, 0.55, o);
    this._osc('triangle', 140, 48, 0.8, 0.22, o, 0.05);
  }
  _s_impact(v) {
    if (this._throttle('imp', 35)) return;
    const o = this._out(v * 0.3, 0.1);
    this._noise(0.07, 0.5, o, 'bandpass', 1800, 700, 2);
  }
  _s_jumpPad(v) {
    const o = this._out(v * 0.45, 0.3);
    this._osc('sine', 300, 1400, 0.22, 0.45, o);
    this._osc('square', 600, 2000, 0.12, 0.12, o);
  }
  _s_jump(v) {
    const o = this._out(v * 0.2, 0);
    this._noise(0.08, 0.5, o, 'bandpass', 1200, 600, 1);
  }
  _s_dash(v) {
    const o = this._out(v * 0.35, 0.1);
    this._noise(0.2, 0.6, o, 'bandpass', 600, 3000, 1.5);
  }
  _s_wire(v) {
    const o = this._out(v * 0.4, 0.2);
    this._osc('triangle', 1200, 400, 0.25, 0.3, o);
    this._noise(0.2, 0.3, o, 'highpass', 6000, 3000);
  }
  _s_cloak(v) {
    const o = this._out(v * 0.3, 0.2);
    this._noise(0.3, 0.5, o, 'lowpass', 400, 2000, 1);
  }
  _s_ui(v) {
    const o = this._out(v * 0.3, 0);
    this._osc('sine', 880, 1320, 0.07, 0.4, o);
  }
  _s_uiBack(v) {
    const o = this._out(v * 0.3, 0);
    this._osc('sine', 660, 440, 0.08, 0.4, o);
  }
  _s_lock(v) {
    const o = this._out(v * 0.35, 0);
    this._osc('square', 1200, 1200, 0.05, 0.2, o);
    this._osc('square', 1600, 1600, 0.05, 0.2, o, 0.06);
  }
  _s_unlock(v) {
    const o = this._out(v * 0.3, 0);
    this._osc('square', 1000, 600, 0.08, 0.2, o);
  }
  _s_countdown(v) {
    const o = this._out(v * 0.5, 0.2);
    this._osc('sine', 660, 660, 0.18, 0.5, o);
  }
  _s_start(v) {
    const o = this._out(v * 0.6, 0.4);
    this._osc('sine', 880, 880, 0.5, 0.5, o);
    this._osc('sine', 1320, 1320, 0.5, 0.3, o);
  }
  _s_end(v) {
    const o = this._out(v * 0.6, 0.6);
    [523, 659, 784, 1046].forEach((f, i) => this._osc('triangle', f, f, 0.35, 0.35, o, i * 0.12));
  }
  _s_swap(v) {
    const o = this._out(v * 0.3, 0);
    this._osc('triangle', 500, 900, 0.07, 0.4, o);
  }
  // マガジン排出→装填の2段音
  _s_reload(v) {
    const o = this._out(v * 0.5, 0.1);
    this._noise(0.05, 0.5, o, 'bandpass', 2200, 1200, 3, 0.0);
    this._osc('square', 320, 180, 0.05, 0.22, o, 0.0);
    this._noise(0.06, 0.55, o, 'bandpass', 1500, 900, 3, 0.28);
    this._osc('square', 260, 420, 0.06, 0.25, o, 0.3);
  }
  _s_reloadEnd(v) {
    const o = this._out(v * 0.45, 0.1);
    this._osc('triangle', 700, 1200, 0.08, 0.3, o);
    this._noise(0.05, 0.4, o, 'highpass', 3000, 1500, 2);
  }
  // トリガー発動（武器切替の発光）
  _s_trigger(v) {
    const o = this._out(v * 0.35, 0.2);
    this._osc('sine', 1400, 2200, 0.12, 0.3, o);
    this._osc('triangle', 700, 1100, 0.12, 0.2, o);
  }

  _startAmbience() {
    const c = this.ctx;
    // 風・街の環境音
    const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; f.Q.value = 0.6;
    const g = c.createGain(); g.gain.value = 0.05;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.08;
    const lg = c.createGain(); lg.gain.value = 160; lfo.connect(lg); lg.connect(f.frequency);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(); lfo.start();
    // 低いハム
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = 55;
    const og = c.createGain(); og.gain.value = 0.018;
    o.connect(og); og.connect(this.master); o.start();
    const o2 = c.createOscillator(); o2.type = 'sine'; o2.frequency.value = 82.5;
    const og2 = c.createGain(); og2.gain.value = 0.01;
    o2.connect(og2); og2.connect(this.master); o2.start();
  }
}

export const audio = new AudioSys();
