// ===== ゲームデータ定義（武器13種・オプション7種・部隊プリセット・難易度） =====

export const RULES = {
  matchTime: 300,      // 5分（初期値）
  matchTimes: [180, 300, 480],   // 3分／5分／8分から選択
  killPoint: 1,        // 撃破1点
  survivalBonus: 2,    // 全滅させたら生存点+2
  countdown: 3,
};

export const BODY = {
  hp: 180,
  trion: 100,
  trionRegen: 2.2,     // /s
  walk: 4.0,
  run: 8.4,
  crouchMul: 0.52,     // しゃがみ移動倍率
  sprintMul: 1.12,     // スプリント倍率
  accelGround: 16,     // 地上の加速の強さ（1/s）
  accelAir: 3.2,
  brakeGround: 22,     // 入力なし時の減速
  dashSpeed: 21,
  dashTime: 0.2,
  dashCost: 3,
  dashCooldown: 0.55,
  jump: 8.6,
  gravity: 22,
  radius: 0.38,
  height: 1.8,
  headY: 1.45,         // 頭への命中判定の高さ（足元から）
  shieldHP: 70,
  shieldRegen: 18,
  shieldDrain: 1.4,    // トリオン/s
  shieldCostRatio: 0.25,
  respawnDelay: 6,     // 練習モードの復帰秒数
};

// kind: melee / shooter / sniper
// model: 手元に出す武器モデル
export const WEAPONS = {
  kogetsu: {
    key: 'kogetsu', name: '弧月', short: '弧月', kind: 'melee', model: 'kogetsu',
    color: 0x9fe4ff, moveMul: 1.0,
    dmg: [32, 32, 50], interval: 0.33, comboWindow: 0.75, range: 3.1, arc: 160,
    wallDmg: 75, lunge: 9.5, cost: 0, aiRange: [0, 4], mag: 0, reload: 0, bladeLen: 1.05,
    desc: '青白く光る刀。広い斬撃アークを振る。3段目は光と音が大きく重くなる。ガラスや遮蔽物を斬り壊す。',
  },
  scorpion: {
    key: 'scorpion', name: 'スコーピオン', short: 'スコピ', kind: 'melee', model: 'scorpion',
    color: 0xfff1a0, moveMul: 1.2,
    dmg: [14, 14, 22], interval: 0.13, comboWindow: 0.45, range: 2.5, arc: 120,
    wallDmg: 22, lunge: 9.5, cost: 0, aiRange: [0, 3.5], mag: 0, reload: 0, bladeLen: 0.62,
    desc: '小型軽量ブレード。移動速度アップと超高速連撃。3段目だけ動きを止める重い一撃。',
  },
  raygust: {
    key: 'raygust', name: 'レイガスト', short: 'レイガ', kind: 'melee', model: 'raygust',
    color: 0xd8ffd0, moveMul: 0.86,
    dmg: [42, 42, 64], interval: 0.62, comboWindow: 1.0, range: 2.9, arc: 140,
    wallDmg: 150, lunge: 6.5, cost: 0, guard: 0.25, shieldGuard: 0.82, aiRange: [0, 4], mag: 0, reload: 0, bladeLen: 1.0,
    desc: '大型の剣盾。一撃が重く、シールド中は被ダメ大幅軽減（受け止めると盾が光る）。',
  },
  asteroid: {
    key: 'asteroid', name: 'アステロイド', short: 'アステ', kind: 'shooter', model: 'cube',
    color: 0x3ff2ff, moveMul: 1.0,
    dmg: 9, rate: 8.5, speed: 95, range: 80, spread: 0.012, size: 0.13,
    wallDmg: 7, cost: 0.8, sound: 'asteroid', aiRange: [5, 45], mag: 30, reload: 1.35, gun: 'rifle',
    desc: 'シアンの直線弾。安定した連射。',
  },
  meteora: {
    key: 'meteora', name: 'メテオラ', short: 'メテオ', kind: 'shooter', model: 'cube',
    color: 0xff8a2a, moveMul: 0.95,
    dmg: 40, rate: 1.5, speed: 40, gravity: 5, range: 85, spread: 0.01, size: 0.3,
    explosive: true, radius: 6, wallDmg: 260, cost: 6, sound: 'meteora', explosionSound: 'explosionMeteora', aiRange: [8, 45], mag: 5, reload: 2.0, gun: 'launcher',
    desc: 'オレンジの炸裂弾。山なりに飛んで狙った所で大爆発（半径6m）し、外壁や遮蔽物に穴を開ける。',
  },
  hound: {
    key: 'hound', name: 'ハウンド', short: 'ハウン', kind: 'shooter', model: 'cube',
    color: 0x9dff5a, moveMul: 1.0,
    dmg: 7.5, rate: 5, speed: 46, range: 85, spread: 0.08, size: 0.14,
    homing: true, turn: 3.4, wallDmg: 6, cost: 1.1, sound: 'hound', impactSound: 'impactHound', aiRange: [6, 50], mag: 12, reload: 1.7, gun: 'cube',
    desc: '誘導弾。近い敵ほど低い弧で真っすぐ当て、障害物を回り込んで追尾する。',
  },
  viper: {
    key: 'viper', name: 'バイパー', short: 'バイパ', kind: 'shooter', model: 'cube',
    color: 0xd77bff, moveMul: 1.0,
    dmg: 12, rate: 7, speed: 110, range: 85, spread: 0.01, size: 0.13,
    curve: true, curveOff: 0.18, wallDmg: 6, cost: 1.1, sound: 'viper', impactSound: 'impactViper', aiRange: [6, 45], mag: 15, reload: 1.6, gun: 'cube',
    desc: '高速で曲がる変則弾道。ロック中は動く敵の先を狙って曲がり、遮蔽物の陰にも届く。',
  },
  eaglet: {
    key: 'eaglet', name: 'イーグレット', short: 'イーグ', kind: 'sniper', model: 'rifle',
    color: 0x8fd8ff, moveMul: 0.9,
    dmg: 58, rate: 0.9, range: 220, spread: 0.0, hitscan: true, headMul: 2.2, shieldPierce: 0.6,
    wallDmg: 45, cost: 6, sound: 'eaglet', impactSound: 'impactEaglet', aiRange: [20, 200], mag: 5, reload: 2.3, gun: 'sniper',
    tracerWidth: 0.035, tracerDur: 0.2,
    desc: '長射程・高貫通の狙撃銃。細い弾道の線が0.2秒残る。シールドを貫きやすく、頭に当てると2.2倍。',
  },
  lightning: {
    key: 'lightning', name: 'ライトニング', short: 'ライト', kind: 'sniper', model: 'rifleS',
    color: 0xfff27a, moveMul: 0.95,
    dmg: 17, rate: 3.8, speed: 340, range: 200, spread: 0.002, size: 0.08, shieldPierce: 0.15,
    wallDmg: 10, cost: 1.8, sound: 'lightning', impactSound: 'impactLightning', aiRange: [10, 160], mag: 20, reload: 1.5, gun: 'sniperS',
    tracerWidth: 0.04, tracerDur: 0.09, tracerLen: 14,
    desc: '超高速弾速で連射が効くスナイプ。短く光る弾道。頭に当てると2倍。',
  },
  ibis: {
    key: 'ibis', name: 'アイビス', short: 'アイビ', kind: 'sniper', model: 'cannon',
    color: 0xff5040, moveMul: 0.82,
    dmg: 70, rate: 0.42, range: 220, spread: 0.0, beam: true, beamRadius: 0.5, headMul: 2.6, shieldPierce: 0.8, pierceWalls: 3,
    wallDmg: 450, cost: 14, sound: 'ibis', impactSound: 'impactIbis', aiRange: [15, 200], mag: 3, reload: 2.9, gun: 'cannon',
    desc: '太い貫通ビーム。壁を3枚まで貫いて破壊し、シールドを大きく貫通する。頭に当てると2.6倍。',
  },
  // ---- 新トリガー ----
  senku: {
    key: 'senku', name: '旋空弧月', short: '旋空', kind: 'melee', model: 'kogetsu',
    color: 0x8ff4ff, moveMul: 0.96,
    dmg: [36, 36, 58], interval: 0.5, comboWindow: 0.95, range: 3.6, arc: 165,
    wallDmg: 110, lunge: 9.5, cost: 0, aiRange: [0, 24], mag: 0, reload: 0, bladeLen: 1.38,
    wave: true, waveSpeed: 78, waveRange: 46, waveDmg: 33, waveWallDmg: 130, waveSize: 0.34, waveCost: 4, wavePierce: 0.35,
    sound: 'senku',
    desc: '弧月の長刀。広い斬撃に加え、前方46mへ高速の斬撃波を飛ばす（飛ぶ範囲は光の線と終点の輪で表示）。中距離にも届く。',
  },
  tomahawk: {
    key: 'tomahawk', name: 'トマホーク', short: 'トマホ', kind: 'shooter', model: 'launcher',
    color: 0xffa23c, moveMul: 0.95,
    dmg: 44, rate: 1.5, speed: 80, range: 80, spread: 0.008, size: 0.28,
    curve: true, curveOff: 0.2, explosive: true, radius: 5.2, wallDmg: 210, cost: 5.5, sound: 'tomahawk', explosionSound: 'explosionTomahawk',
    aiRange: [8, 48], mag: 6, reload: 2.0, gun: 'launcher',
    desc: 'バイパー＋メテオラの合成弾。ロック中は動く敵の先へ弧を描いて曲がり、着弾で大爆発（半径5.2m）。',
  },
  salamander: {
    key: 'salamander', name: 'サラマンダー', short: 'サラマ', kind: 'shooter', model: 'launcher',
    color: 0xff6a3a, moveMul: 0.9,
    dmg: 27, rate: 1.1, speed: 36, range: 78, spread: 0.01, size: 0.32,
    homing: true, turn: 2.6, explosive: true, radius: 4.5, wallDmg: 230, cost: 7, sound: 'salamander', explosionSound: 'explosionSalamander',
    aiRange: [8, 52], mag: 4, reload: 2.3, gun: 'launcher',
    desc: '誘導＋炸裂の重砲弾。近い敵には低い弧で迫り、着弾で爆発（半径4.5m）。',
  },
};
export const WEAPON_ORDER = ['kogetsu', 'scorpion', 'raygust', 'senku', 'asteroid', 'meteora', 'hound', 'viper', 'tomahawk', 'salamander', 'eaglet', 'lightning', 'ibis'];

export const OPTIONS = {
  grasshopper: { key: 'grasshopper', name: 'グラスホッパー', short: 'GH', cost: 4, cooldown: 0.9, color: 0x5dff7a,
    desc: '緑の踏み台で大跳躍。2階・屋上へ一気に。' },
  bagworm: { key: 'bagworm', name: 'バッグワーム', short: 'BW', cost: 0, drain: 0.7, cooldown: 0.4, color: 0x222222,
    desc: '黒いマント。敵レーダーから完全消失。狙撃銃は着たまま撃てる（他の武器の攻撃・シールドで解除）。' },
  spider: { key: 'spider', name: 'スパイダー', short: 'SP', cost: 6, cooldown: 3.5, color: 0xeaf6ff,
    desc: 'ワイヤー網で敵を大幅減速。' },
  lead: { key: 'lead', name: '鉛弾', short: '鉛', cost: 8, cooldown: 3.2, color: 0x111111,
    desc: '黒く重い弾。命中で相手を大幅鈍足化（シールド無視）。' },
  // ---- 新オプション ----
  escudo: { key: 'escudo', name: 'エスクード', short: 'エスク', cost: 8, cooldown: 4.5, color: 0x6fe8ff,
    duration: 12, hp: 260, width: 4.2, height: 2.7, thick: 0.32,
    desc: '前方に破壊可能な物理シールド壁を展開。射線を遮り、遮蔽物として使える。' },
  teleporter: { key: 'teleporter', name: 'テレポーター', short: 'テレポ', cost: 5, cooldown: 3.0, color: 0xb28cff, range: 15,
    desc: '視線方向へ最大15m、高速に短距離ワープ。壁は抜けられない。' },
  chameleon: { key: 'chameleon', name: 'カメレオン', short: 'カメレ', cost: 5, drain: 0.9, cooldown: 0.5, color: 0x8affd0,
    desc: '光学迷彩。姿を半透明にして敵の目視を欺く。攻撃・シールドで解除。' },
};
export const OPTION_ORDER = ['grasshopper', 'bagworm', 'spider', 'lead', 'escudo', 'teleporter', 'chameleon'];

// 自分のトリガー構成：おすすめプリセット（自由編成のたたき台）
export const LOADOUT_PRESETS = [
  { key: 'balanced', name: 'バランス：弧月＋アステロイド＋GH', main: 'kogetsu', sub: 'asteroid', opt: 'grasshopper', opt2: 'spider' },
  { key: 'sniper', name: '狙撃：イーグレット＋弧月＋バッグワーム', main: 'eaglet', sub: 'kogetsu', opt: 'bagworm', opt2: 'grasshopper' },
  { key: 'brawler', name: '近接：スコーピオン＋バイパー＋鉛弾', main: 'scorpion', sub: 'viper', opt: 'lead', opt2: 'grasshopper' },
  { key: 'gunner', name: '射手：アステロイド＋ハウンド＋スパイダー', main: 'asteroid', sub: 'hound', opt: 'spider', opt2: 'escudo' },
  { key: 'heavy', name: '重火力：アイビス＋メテオラ＋バッグワーム', main: 'ibis', sub: 'meteora', opt: 'bagworm', opt2: 'escudo' },
  { key: 'senku', name: '旋空：旋空弧月＋アステロイド＋テレポーター', main: 'senku', sub: 'asteroid', opt: 'teleporter', opt2: 'grasshopper' },
  { key: 'composite', name: '変則：トマホーク＋サラマンダー＋エスクード', main: 'tomahawk', sub: 'salamander', opt: 'escudo', opt2: 'lead' },
  { key: 'shadow', name: '隠密：スコーピオン＋ハウンド＋カメレオン', main: 'scorpion', sub: 'hound', opt: 'chameleon', opt2: 'spider' },
];
// ---- オプション2枠目 ----
// 2枠目は「なし」('') も選べる。1枠目と同じオプションは選べない（同じなら2枠目は「なし」にする）
export const NO_OPTION = '';
export function isSameOptionPair(opt, opt2) { return !!opt2 && opt2 === opt; }
// 役割ごとの初期の2枠目（1枠目と重なる時は右の候補にする）
export const OPT2_DEFAULTS = {
  attacker: ['teleporter', 'grasshopper'],
  shooter: ['escudo', 'grasshopper'],
  sniper: ['bagworm', 'escudo'],
  heavy: ['escudo', 'lead'],
};
export function optRoleCategory(role = '', main = '') {
  const r = String(role || '');
  if (/攻撃/.test(r)) return 'attacker';
  if (/狙撃/.test(r)) return 'sniper';
  if (/射手|銃/.test(r)) return 'shooter';
  if (/重砲|重装|爆破|迫撃/.test(r)) return 'heavy';
  const w = WEAPONS[main];
  if (w) return w.kind === 'melee' ? 'attacker' : w.kind === 'sniper' ? 'sniper' : 'shooter';
  return 'shooter';
}
export function defaultOpt2(role = '', opt = '', main = '') {
  const list = OPT2_DEFAULTS[optRoleCategory(role, main)] || OPT2_DEFAULTS.shooter;
  return list.find(k => k !== opt) || NO_OPTION;
}
// メンバーの2枠目を安全に決める：未指定なら役割の初期値、1枠目と同じ・不明なら「なし」か次の候補
export function resolveOpt2(m) {
  if (!m) return NO_OPTION;
  let k = m.opt2;
  if (k === undefined || k === null) k = defaultOpt2(m.role, m.opt, m.main);
  if (k && (!OPTIONS[k] || k === m.opt)) {
    k = defaultOpt2(m.role, m.opt, m.main);
    if (k === m.opt || (k && !OPTIONS[k])) k = NO_OPTION;
  }
  return k || NO_OPTION;
}

// ===== 難易度（敵AIの反応・精度・回避・連携を変える） =====
// skill: 基礎技量 / reactMul: 反応時間の倍率(小さいほど速い) / thinkMul: 思考間隔の倍率
// aimErrMul: 照準ブレ / leadMul: 偏差射撃の強さ / dodgeMul: 回避ダッシュ / shieldMul: シールド判断
// optMul: オプション活用 / bagMul: バッグワーム・カメレオン活用 / coordMul: 味方との連携（集中砲火・情報共有）
// adsMul: 照準（ADS）を使って弾のばらつきを抑える頻度
// visMul: 索敵・視認距離の倍率 / moveMul: AIの移動速度倍率 / aimDistMul: 距離による照準ブレの増え方の倍率
export const DIFFICULTY = {
  novice: {
    key: 'novice', name: '入門', short: '入門', color: '#6ee7d8',
    desc: '敵の反応がとても遅く狙いも大きくブレる。回避・シールド・連携はほとんどせず、移動も遅く索敵も狭い。操作に慣れるための練習向け。',
    skill: 0.2, reactMul: 3.6, thinkMul: 2.0, aimErrMul: 3.8, leadMul: 0.0,
    dodgeMul: 0.02, shieldMul: 0.1, optMul: 0.2, bagMul: 0.1, coordMul: 0.0, adsMul: 0.0,
    visMul: 0.35, moveMul: 0.72, aimDistMul: 1.3,
  },
  beginner: {
    key: 'beginner', name: '初級', short: '初級', color: '#7dff9a',
    desc: '敵の反応が遅く狙いも甘い。回避や連携も控えめで、移動もやや遅く索敵も狭め。はじめてでも遊びやすい。',
    skill: 0.45, reactMul: 2.6, thinkMul: 1.7, aimErrMul: 2.6, leadMul: 0.15,
    dodgeMul: 0.08, shieldMul: 0.25, optMul: 0.35, bagMul: 0.25, coordMul: 0.05, adsMul: 0.0,
    visMul: 0.65, moveMul: 0.88, aimDistMul: 1.15,
  },
  normal: {
    key: 'normal', name: '標準', short: '標準', color: '#8fe0ff',
    desc: 'やや易しめの標準AI。反応・照準・回避・シールドをバランスよく使い、操作に慣れてきたらちょうどよい。',
    skill: 0.68, reactMul: 1.8, thinkMul: 1.35, aimErrMul: 1.8, leadMul: 0.42,
    dodgeMul: 0.39, shieldMul: 0.62, optMul: 0.68, bagMul: 0.62, coordMul: 0.28, adsMul: 0.17,
    visMul: 0.82, moveMul: 0.94, aimDistMul: 1.07,
  },
  hard: {
    key: 'hard', name: '上級', short: '上級', color: '#ff8a5a',
    desc: '反応が速く、偏差射撃・回避ダッシュ・シールド・連携を駆使する。索敵も広く足も速い。油断できない。',
    skill: 1.46, reactMul: 0.69, thinkMul: 0.82, aimErrMul: 0.88, leadMul: 0.83,
    dodgeMul: 1.17, shieldMul: 0.96, optMul: 0.9, bagMul: 1.1, coordMul: 1.06, adsMul: 0.68,
    visMul: 1.05, moveMul: 1.02, aimDistMul: 1.02,
  },
  expert: {
    key: 'expert', name: '特級', short: '特級', color: '#ff6b8a',
    desc: '反応はほぼ即時で狙いも正確。立ち止まっての照準にも頼らず、回避ダッシュ・遮蔽・集中砲火の連携まで徹底する最上位AI。',
    skill: 2.3, reactMul: 0.1, thinkMul: 0.45, aimErrMul: 0.28, leadMul: 1.0,
    dodgeMul: 2.4, shieldMul: 1.1, optMul: 1.0, bagMul: 1.3, coordMul: 1.8, adsMul: 0.5,
    visMul: 1.15, moveMul: 1.06, aimDistMul: 1.0,
  },
};
export const DIFFICULTY_ORDER = ['novice', 'beginner', 'normal', 'hard', 'expert'];
// 味方AIは難易度に関わらず一定（標準ベースの支援役）。
// 全体難易度の normal を易しくしても味方が弱くならないよう、変更前の normal 相当の値を直接書いて維持する。
export const ALLY_AI = {
  key: 'ally', name: '味方AI', short: '味方AI', color: '#8fe0ff',
  skill: 0.92, reactMul: 1.0, thinkMul: 1.0, aimErrMul: 1.0, leadMul: 0.7,
  dodgeMul: 0.7, shieldMul: 1.0, optMul: 1.0, bagMul: 1.0, coordMul: 0.55, adsMul: 0.35,
  visMul: 1.0, moveMul: 1.0, aimDistMul: 1.0,
};
export const VIEW_MODES = ['tps', 'fps'];

// 見た目のプリセット（未指定のキャラは id から決定的に割り当てる）
export const DEFAULT_LOOK = { skin: 0xe3bb99, hair: 0x22201f, hairStyle: 0, height: 1.0, build: 1.0, gender: 'm' };

// 味方AIへの指示（Z / X / V とタッチボタン）
export const COMMANDS = {
  gather: { key: 'gather', name: '集合', short: '集合', keyLabel: 'Z', color: '#5fd0ff',
    desc: '自分の位置へ呼び寄せ、周囲を警戒させる。' },
  attack: { key: 'attack', name: '突撃', short: '突撃', keyLabel: 'X', color: '#ff8a5a',
    desc: '味方が最寄りの敵へ一斉に攻め込む。' },
  cover: { key: 'cover', name: '援護', short: '援護', keyLabel: 'V', color: '#7dff9a',
    desc: '高所・物陰から狙撃・警戒。自分は前線へ。' },
};
export const COMMAND_ORDER = ['gather', 'attack', 'cover'];

// ステージ（レイアウト＋環境）
export const STAGES = {
  city_day: {
    key: 'city_day', name: '市街地（昼）', layout: 'city', env: 'day', short: '市街地・昼',
    desc: '7×7区画の広い市街地（ビル街＋公園・立体駐車場・学校・住宅地・路地）。1F屋内侵入・屋上狙撃・壁破壊。',
  },
  city_night: {
    key: 'city_night', name: '市街地（夜・ライトアップ）', layout: 'city', env: 'night', short: '市街地・夜',
    desc: '夜の市街地。ネオンと窓明かり。暗さで遠距離の視認が難しい。',
  },
  riverbed: {
    key: 'riverbed', name: '河川敷（橋・遮蔽物）', layout: 'river', env: 'dusk', short: '河川敷',
    desc: '開けた視界の河川敷。橋が要所。土嚢・コンテナの遮蔽物が多い。',
  },
  city_fog: {
    key: 'city_fog', name: '市街地（霧・雪）', layout: 'city', env: 'fog', short: '市街地・霧雪',
    desc: '霧と雪で視界制限。接近戦とレーダーが効く。',
  },
  mall: {
    key: 'mall', name: '市街地D（ショッピングモール）', layout: 'mall', env: 'day', short: 'モール',
    desc: '3階建ての大型モール（吹き抜け・渡り廊下2本・屋上・4方向の出入口）。階段4・エスカレーター2・屋上階段2。店の壁とガラスは壊せる。',
  },
};
export const STAGE_ORDER = ['city_day', 'city_night', 'riverbed', 'city_fog', 'mall'];

// ===== 市街地の広さ（市街地の昼・夜・霧雪だけ。河川敷とモールは対象外） =====
// half: 戦場の中心から端までの距離(m)。街そのもの（worldHalf=±148）は作り直さず、中央だけを戦場にする。
// maxTeams: その広さで選べる最大チーム数。
export const MAP_SIZES = {
  narrow: { key: 'narrow', name: '狭い', short: '狭い', half: 66, maxTeams: 2, block: '中央3×3区画',
    desc: '中央3×3区画（中心から±66m）・2チーム用。戦場の外は背景として残ります。' },
  medium: { key: 'medium', name: 'ふつう', short: 'ふつう', half: 106, maxTeams: 3, block: '中央5×5区画',
    desc: '中央5×5区画（中心から±106m）・3チームまで。戦場の外は背景として残ります。' },
  wide: { key: 'wide', name: '広い', short: '広い', half: 148, maxTeams: 4, block: '7×7区画',
    desc: '7×7区画（中心から±148m）・4チームまで。今までの広さのまま。' },
};
export const MAP_SIZE_ORDER = ['narrow', 'medium', 'wide'];
// チーム数を変えたときの初期値：2チーム＝狭い、3チーム＝ふつう、4チーム＝広い
export function defaultMapSize(teamCount) {
  const n = Math.max(2, Math.min(4, teamCount | 0));
  return n <= 2 ? 'narrow' : n === 3 ? 'medium' : 'wide';
}
// そのチーム数で使える一番狭い広さ
export function narrowestValidMapSize(teamCount) {
  const n = Math.max(2, Math.min(4, teamCount | 0));
  return MAP_SIZE_ORDER.find(k => MAP_SIZES[k].maxTeams >= n) || 'wide';
}

// ===== チーム（最大4チーム） =====
// チームの色は4色。自軍（チーム0）は青で固定。名前・レーダー・撃破通知・結果表・隊服の印で同じ色を使う。
export const TEAM_COLORS = ['#4fb0ff', '#ff5a5a', '#ffb13d', '#b27cff'];
export const TEAM_COLOR_NAMES = ['青', '赤', '橙', '紫'];
export const MIN_TEAMS = 2, MAX_TEAMS = 4, MIN_MEMBERS = 1, MAX_MEMBERS = 4, DEFAULT_MEMBERS = 3;
export function teamColorAt(i) { return TEAM_COLORS[((i % TEAM_COLORS.length) + TEAM_COLORS.length) % TEAM_COLORS.length]; }

export const PRESETS = {
  hakuyo: {
    key: 'hakuyo', name: '白鷹隊', short: '白鷹', primary: '#eef2f8', secondary: '#2f6dff', emblem: 'hawk',
    members: [
      { name: '白鷹 隼人', role: '攻撃手', main: 'kogetsu', sub: 'asteroid', opt: 'grasshopper', opt2: 'teleporter', look: { skin: 0xdcb18f, hair: 0x2a2521, hairStyle: 1, height: 1.02, build: 1.06, gender: 'm' } },
      { name: '青羽 澪', role: '射手', main: 'hound', sub: 'tomahawk', opt: 'spider', opt2: 'escudo', look: { skin: 0xf0cfb2, hair: 0x2f5fa8, hairStyle: 2, height: 0.985, build: 0.96, gender: 'f' } },
      { name: '雪村 迅', role: '狙撃手', main: 'eaglet', sub: 'ibis', opt: 'teleporter', opt2: 'bagworm', look: { skin: 0xe6c0a1, hair: 0xb9c4d2, hairStyle: 0, height: 1.0, build: 1.0, gender: 'm' } },
      // 4人目（オリジナル）：既存の攻撃手・射手・狙撃手と役割がかぶらない重砲手
      { name: '白瀬 凪', role: '重砲手', main: 'salamander', sub: 'viper', opt: 'escudo', opt2: 'lead', look: { skin: 0xe8c6a4, hair: 0x3a4a6a, hairStyle: 1, height: 1.03, build: 1.05, gender: 'm' } },
    ],
  },
  ninomiya: {
    key: 'ninomiya', name: '二宮隊', short: '二宮', primary: '#17171d', secondary: '#9a4dff', emblem: 'star',
    members: [
      { name: '黒崎 透真', role: '射手', main: 'asteroid', sub: 'hound', opt: 'bagworm', opt2: 'escudo', look: { skin: 0xd9ab86, hair: 0x241f2e, hairStyle: 1, height: 1.015, build: 1.02, gender: 'm' } },
      { name: '紫藤 環', role: '攻撃手', main: 'scorpion', sub: 'viper', opt: 'chameleon', opt2: 'teleporter', look: { skin: 0xeec9ab, hair: 0x6a3a86, hairStyle: 2, height: 0.97, build: 0.93, gender: 'f' } },
      { name: '夜見 蒼', role: '銃手', main: 'lightning', sub: 'raygust', opt: 'escudo', opt2: 'grasshopper', look: { skin: 0xe2b795, hair: 0x34557a, hairStyle: 0, height: 1.03, build: 1.04, gender: 'm' } },
      // 4人目（オリジナル）：爆破・重火力の爆破手
      { name: '久遠 灯', role: '爆破手', main: 'kogetsu', sub: 'meteora', opt: 'grasshopper', opt2: 'escudo', look: { skin: 0xf1d0b4, hair: 0x1d1b26, hairStyle: 2, height: 0.97, build: 0.95, gender: 'f' } },
    ],
  },
  // 近接・旋空弧月＋狙撃軸。接敵したら一気に詰めてくる
  ikoma: {
    key: 'ikoma', name: '生駒隊', short: '生駒', primary: '#f5f3ea', secondary: '#e0642a', emblem: 'star',
    members: [
      { name: '生駒 達人', role: '攻撃手（旋空）', main: 'senku', sub: 'scorpion', opt: 'grasshopper', opt2: 'teleporter', look: { skin: 0xd8a982, hair: 0x9a5a26, hairStyle: 1, height: 1.04, build: 1.05, gender: 'm' } },
      { name: '隠岐 孝二', role: '狙撃手', main: 'eaglet', sub: 'lightning', opt: 'bagworm', opt2: 'escudo', look: { skin: 0xe7c4a3, hair: 0x2e7358, hairStyle: 0, height: 1.0, build: 1.0, gender: 'm' } },
      { name: '水上 敏志', role: '射手', main: 'asteroid', sub: 'hound', opt: 'escudo', opt2: 'grasshopper', look: { skin: 0xe9c6a9, hair: 0xc8a869, hairStyle: 2, height: 0.98, build: 0.94, gender: 'm' } },
      // 4人目（オリジナル）：曲射＋炸裂の迫撃手
      { name: '鷹宮 颯', role: '迫撃手', main: 'raygust', sub: 'tomahawk', opt: 'spider', opt2: 'escudo', look: { skin: 0xdcae87, hair: 0x6b4a2c, hairStyle: 0, height: 1.01, build: 1.02, gender: 'm' } },
    ],
  },
  // 機動力・新トリガー軸。テレポーターに加え、千佳のアイビスが遠距離から撃ち抜く
  tamakoma2: {
    key: 'tamakoma2', name: '玉狛第2', short: '玉狛2', primary: '#f7f9ff', secondary: '#25c46a', emblem: 'hawk',
    members: [
      { name: '空閑 遊真', role: '攻撃手', main: 'kogetsu', sub: 'scorpion', opt: 'teleporter', opt2: 'grasshopper', look: { skin: 0xf3d7bb, hair: 0xe8eef5, hairStyle: 0, height: 0.96, build: 0.92, gender: 'm' } },
      { name: '三雲 修', role: '射手（戦術）', main: 'asteroid', sub: 'tomahawk', opt: 'spider', opt2: 'escudo', look: { skin: 0xe8c3a2, hair: 0x3d4c66, hairStyle: 1, height: 1.0, build: 0.98, gender: 'm' } },
      { name: '雨取 千佳', role: '狙撃手', main: 'ibis', sub: 'meteora', opt: 'bagworm', opt2: 'escudo', look: { skin: 0xf6dcc4, hair: 0x8a4e2e, hairStyle: 2, height: 0.94, build: 0.9, gender: 'f' } },
      // 4人目（オリジナル）：盾剣で前線を支える重装手
      { name: '小鳥遊 蓮', role: '重装手', main: 'hound', sub: 'raygust', opt: 'grasshopper', opt2: 'escudo', look: { skin: 0xf3d5b8, hair: 0x4a3c5a, hairStyle: 1, height: 1.0, build: 1.08, gender: 'f' } },
    ],
  },
};
export const PRESET_ORDER = ['hakuyo', 'ninomiya', 'ikoma', 'tamakoma2'];

export function clonePreset(key) {
  const p = PRESETS[key];
  return { key: p.key, name: p.name, short: p.short || p.name.replace(/隊$/, ''), primary: p.primary, secondary: p.secondary, emblem: p.emblem,
    members: p.members.map(m => ({ ...m, look: m.look ? { ...m.look } : m.look })) };
}
