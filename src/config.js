// ===== ゲームデータ定義（武器10種・オプション4種・部隊プリセット） =====

export const RULES = {
  matchTime: 180,      // 3分
  killPoint: 1,        // 撃破1点
  survivalBonus: 2,    // 全滅させたら生存点+2
  countdown: 3,
};

export const BODY = {
  hp: 100,
  trion: 100,
  trionRegen: 2.2,     // /s
  walk: 4.0,
  run: 8.4,
  dashSpeed: 21,
  dashTime: 0.2,
  dashCost: 3,
  dashCooldown: 0.55,
  jump: 8.6,
  gravity: 22,
  radius: 0.42,
  height: 1.8,
  shieldHP: 70,
  shieldRegen: 18,
  shieldDrain: 1.4,    // トリオン/s
  shieldCostRatio: 0.25,
};

// kind: melee / shooter / sniper
// model: 手元に出す武器モデル
export const WEAPONS = {
  kogetsu: {
    key: 'kogetsu', name: '弧月', short: '弧月', kind: 'melee', model: 'kogetsu',
    color: 0x9fe4ff, moveMul: 1.0,
    dmg: [30, 30, 48], interval: 0.33, comboWindow: 0.75, range: 3.1, arc: 160,
    wallDmg: 75, lunge: 8.5, cost: 0, aiRange: [0, 4],
    desc: '青白く光る刀。広い斬撃アーク。ガラスや遮蔽物を斬り壊す。',
  },
  scorpion: {
    key: 'scorpion', name: 'スコーピオン', short: 'スコピ', kind: 'melee', model: 'scorpion',
    color: 0xfff1a0, moveMul: 1.2,
    dmg: [13, 13, 20], interval: 0.13, comboWindow: 0.45, range: 2.3, arc: 120,
    wallDmg: 22, lunge: 7.5, cost: 0, aiRange: [0, 3.5],
    desc: '小型軽量ブレード。移動速度アップ・超高速連撃。',
  },
  raygust: {
    key: 'raygust', name: 'レイガスト', short: 'レイガ', kind: 'melee', model: 'raygust',
    color: 0xd8ffd0, moveMul: 0.86,
    dmg: [44, 44, 70], interval: 0.62, comboWindow: 1.0, range: 2.9, arc: 140,
    wallDmg: 150, lunge: 6.5, cost: 0, guard: 0.35, shieldGuard: 0.82, aiRange: [0, 4],
    desc: '大型の剣盾。一撃が重く、構え/シールド中は被ダメ大幅軽減。',
  },
  asteroid: {
    key: 'asteroid', name: 'アステロイド', short: 'アステ', kind: 'shooter', model: 'cube',
    color: 0x3ff2ff, moveMul: 1.0,
    dmg: 9, rate: 8.5, speed: 95, range: 80, spread: 0.012, size: 0.13,
    wallDmg: 7, cost: 0.8, sound: 'asteroid', aiRange: [5, 45],
    desc: 'シアンの直線弾。安定した連射。',
  },
  meteora: {
    key: 'meteora', name: 'メテオラ', short: 'メテオ', kind: 'shooter', model: 'cube',
    color: 0xff8a2a, moveMul: 0.95,
    dmg: 40, rate: 1.5, speed: 40, gravity: 5, range: 85, spread: 0.01, size: 0.3,
    explosive: true, radius: 6, wallDmg: 260, cost: 6, sound: 'meteora', aiRange: [8, 45],
    desc: 'オレンジの炸裂弾。大爆発で外壁や遮蔽物に穴を開ける。',
  },
  hound: {
    key: 'hound', name: 'ハウンド', short: 'ハウン', kind: 'shooter', model: 'cube',
    color: 0x9dff5a, moveMul: 1.0,
    dmg: 7.5, rate: 5, speed: 46, range: 85, spread: 0.08, size: 0.14,
    homing: true, turn: 3.4, wallDmg: 6, cost: 1.1, sound: 'hound', aiRange: [6, 50],
    desc: '誘導弾。障害物を回り込む弧を描いて追尾。',
  },
  viper: {
    key: 'viper', name: 'バイパー', short: 'バイパ', kind: 'shooter', model: 'cube',
    color: 0xd77bff, moveMul: 1.0,
    dmg: 8.5, rate: 6, speed: 64, range: 85, spread: 0.01, size: 0.13,
    curve: true, wallDmg: 6, cost: 1.1, sound: 'viper', aiRange: [6, 45],
    desc: '急角度に曲がる変則弾道。遮蔽物の陰を狙える。',
  },
  eaglet: {
    key: 'eaglet', name: 'イーグレット', short: 'イーグ', kind: 'sniper', model: 'rifle',
    color: 0x8fd8ff, moveMul: 0.9,
    dmg: 62, rate: 0.9, range: 220, spread: 0.0, hitscan: true, shieldPierce: 0.6,
    wallDmg: 45, cost: 6, sound: 'eaglet', aiRange: [20, 200],
    desc: '長射程・高貫通。シールドを貫きやすい。',
  },
  lightning: {
    key: 'lightning', name: 'ライトニング', short: 'ライト', kind: 'sniper', model: 'rifleS',
    color: 0xfff27a, moveMul: 0.95,
    dmg: 13, rate: 3.4, speed: 340, range: 200, spread: 0.002, size: 0.08, shieldPierce: 0.15,
    wallDmg: 10, cost: 1.8, sound: 'lightning', aiRange: [10, 160],
    desc: '超高速弾速で連射が効くスナイプ。',
  },
  ibis: {
    key: 'ibis', name: 'アイビス', short: 'アイビ', kind: 'sniper', model: 'cannon',
    color: 0xff5040, moveMul: 0.82,
    dmg: 95, rate: 0.5, range: 220, spread: 0.0, beam: true, shieldPierce: 0.92, pierceWalls: 7,
    wallDmg: 450, cost: 14, sound: 'ibis', aiRange: [15, 200],
    desc: '極太ビーム。壁もシールドも貫通し、貫いた壁を破壊する。',
  },
};
export const WEAPON_ORDER = ['kogetsu', 'scorpion', 'raygust', 'asteroid', 'meteora', 'hound', 'viper', 'eaglet', 'lightning', 'ibis'];

export const OPTIONS = {
  grasshopper: { key: 'grasshopper', name: 'グラスホッパー', short: 'GH', cost: 4, cooldown: 0.9, color: 0x5dff7a,
    desc: '緑の踏み台で大跳躍。2階・屋上へ一気に。' },
  bagworm: { key: 'bagworm', name: 'バッグワーム', short: 'BW', cost: 0, drain: 0.7, cooldown: 0.4, color: 0x222222,
    desc: '黒いマント。敵レーダーから完全消失。' },
  spider: { key: 'spider', name: 'スパイダー', short: 'SP', cost: 6, cooldown: 3.5, color: 0xeaf6ff,
    desc: 'ワイヤー網で敵を大幅減速。' },
  lead: { key: 'lead', name: '鉛弾', short: '鉛', cost: 8, cooldown: 3.2, color: 0x111111,
    desc: '黒く重い弾。命中で相手を大幅鈍足化（シールド無視）。' },
};
export const OPTION_ORDER = ['grasshopper', 'bagworm', 'spider', 'lead'];

export const PRESETS = {
  hakuyo: {
    key: 'hakuyo', name: '白鷹隊', primary: '#eef2f8', secondary: '#2f6dff', emblem: 'hawk',
    members: [
      { name: '白鷹 隼人', role: '攻撃手', main: 'kogetsu', sub: 'asteroid', opt: 'grasshopper' },
      { name: '青羽 澪', role: '射手', main: 'hound', sub: 'meteora', opt: 'spider' },
      { name: '雪村 迅', role: '狙撃手', main: 'eaglet', sub: 'ibis', opt: 'bagworm' },
    ],
  },
  ninomiya: {
    key: 'ninomiya', name: '二宮隊', primary: '#17171d', secondary: '#9a4dff', emblem: 'star',
    members: [
      { name: '黒崎 透真', role: '射手', main: 'asteroid', sub: 'hound', opt: 'bagworm' },
      { name: '紫藤 環', role: '攻撃手', main: 'scorpion', sub: 'viper', opt: 'lead' },
      { name: '夜見 蒼', role: '銃手', main: 'lightning', sub: 'raygust', opt: 'grasshopper' },
    ],
  },
};
export const PRESET_ORDER = ['hakuyo', 'ninomiya'];

export function clonePreset(key) {
  const p = PRESETS[key];
  return { key: p.key, name: p.name, primary: p.primary, secondary: p.secondary, emblem: p.emblem,
    members: p.members.map(m => ({ ...m })) };
}
