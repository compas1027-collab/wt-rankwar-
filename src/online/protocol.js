// ===== オンライン（テスト）プロトコル: 部屋コード・メッセージの検証 =====
// 相手から届いたデータは、ここで「文字列か・大きさは上限内か・形は正しいか」を確かめてから使う。
// おかしい物は理由を付けて捨てる（例外を出さない）。
import { ONLINE_CONFIG } from './config.js';

export const PROTOCOL_VERSION = 1;
export const NAME_MAX = 16;
export const BURST_BYTES = ONLINE_CONFIG.burst.packetBytes;
export const BURST_TOTAL = ONLINE_CONFIG.burst.totalPackets;

const ALPHABET = ONLINE_CONFIG.codeAlphabet;
const CODE_LEN = ONLINE_CONFIG.codeLength;
const ALPHABET_SET = new Set(ALPHABET.split(''));

// 6文字の部屋コードを作る（まぎらわしい文字は使わない）
export function generateCode(cryptoObj = globalThis.crypto) {
  const out = [];
  const buf = new Uint8Array(CODE_LEN);
  if (cryptoObj && cryptoObj.getRandomValues) cryptoObj.getRandomValues(buf);
  else for (let i = 0; i < CODE_LEN; i++) buf[i] = Math.floor(Math.random() * 256);
  for (let i = 0; i < CODE_LEN; i++) out.push(ALPHABET[buf[i] % ALPHABET.length]);
  return out.join('');
}

// 入力されたコードを整える（前後の空白・ハイフン・小文字を吸収）
export function normalizeCode(input) {
  return String(input == null ? '' : input).toUpperCase().replace(/[\s\-_]/g, '');
}

export function isValidCode(code) {
  if (typeof code !== 'string' || code.length !== CODE_LEN) return false;
  for (const ch of code) if (!ALPHABET_SET.has(ch)) return false;
  return true;
}

// 名前: 制御文字を除いて16文字まで（表示は必ず textContent で行う。HTML としては扱わない）
export function cleanName(raw) {
  return String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, NAME_MAX);
}

export function encodeMessage(obj) {
  try {
    const s = JSON.stringify(obj);
    if (typeof s !== 'string') return null;
    const max = (obj && (obj.t === 'move' || obj.t === 'b' || obj.t === 'e'))
      ? ONLINE_CONFIG.maxMessageLength.fast
      : ONLINE_CONFIG.maxMessageLength.ctl;
    return s.length <= max ? s : null;
  } catch { return null; }
}

// 試合を想定した1KBパケット（JSON文字列の長さをちょうど 1024 バイトにする）
export function buildBurstPacket(seq, ts) {
  const head = '{"v":1,"t":"b","s":' + seq + ',"ts":' + ts + ',"p":"';
  const tail = '"}';
  const padLen = BURST_BYTES - head.length - tail.length;
  if (padLen < 0 || padLen > 1000) throw new Error('burst packet size out of range');
  return head + 'x'.repeat(padLen) + tail;
}

const isInt = (v, min, max) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const isNum = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

// 受け取った生データを検証する。
// channel: 'ctl'（確実に届ける用） | 'fast'（遅れたら捨ててよい用）
// 戻り値: { ok:true, msg } | { ok:false, reason }
export function parseMessage(raw, channel) {
  const max = channel === 'fast' ? ONLINE_CONFIG.maxMessageLength.fast : ONLINE_CONFIG.maxMessageLength.ctl;
  if (typeof raw !== 'string') return { ok: false, reason: 'not-string' };
  if (raw.length === 0) return { ok: false, reason: 'empty' };
  if (raw.length > max) return { ok: false, reason: 'too-large' };
  let m;
  try { m = JSON.parse(raw); } catch { return { ok: false, reason: 'bad-json' }; }
  if (m === null || typeof m !== 'object' || Array.isArray(m)) return { ok: false, reason: 'bad-shape' };
  if (m.v !== PROTOCOL_VERSION) return { ok: false, reason: 'bad-version' };
  const t = m.t;
  if (typeof t !== 'string' || t.length === 0 || t.length > 8) return { ok: false, reason: 'bad-type' };

  if (channel === 'fast') {
    if (t === 'move') {
      if (!isNum(m.x, 0, 1) || !isNum(m.y, 0, 1)) return { ok: false, reason: 'bad-move' };
      return { ok: true, msg: { v: 1, t: 'move', x: m.x, y: m.y } };
    }
    if (t === 'b') {
      // 1KBパケット: 中身の p は使わないが、文字列で上限内であることは確かめる
      if (!isInt(m.s, 0, BURST_TOTAL + 100) || !isNum(m.ts, 0, 1e9)) return { ok: false, reason: 'bad-burst' };
      if (typeof m.p !== 'string' || m.p.length > 1000) return { ok: false, reason: 'bad-burst-pad' };
      return { ok: true, msg: { v: 1, t: 'b', s: m.s, ts: m.ts } };
    }
    if (t === 'e') {
      if (!isInt(m.s, 0, BURST_TOTAL + 100) || !isNum(m.ts, 0, 1e9)) return { ok: false, reason: 'bad-echo' };
      return { ok: true, msg: { v: 1, t: 'e', s: m.s, ts: m.ts } };
    }
    return { ok: false, reason: 'unexpected-type' };
  }

  // channel === 'ctl'
  switch (t) {
    case 'hello':
    case 'welcome':
      if (typeof m.name !== 'string' || m.name.length > 64) return { ok: false, reason: 'bad-name' };
      return { ok: true, msg: { v: 1, t, name: cleanName(m.name) } };
    case 'full':
    case 'bye':
      return { ok: true, msg: { v: 1, t } };
    case 'ping':
    case 'pong':
      if (!isInt(m.id, 0, 1000000) || !isNum(m.t0, 0, 1e9)) return { ok: false, reason: 'bad-ping' };
      return { ok: true, msg: { v: 1, t, id: m.id, t0: m.t0 } };
    case 'burst':
      if (m.cmd !== 'start') return { ok: false, reason: 'bad-burst-cmd' };
      return { ok: true, msg: { v: 1, t: 'burst', cmd: 'start' } };
    case 'stat':
      if (!isInt(m.sent, 0, BURST_TOTAL + 100) || !isInt(m.recv, 0, BURST_TOTAL + 100) || !isInt(m.max, -1, BURST_TOTAL + 100)) {
        return { ok: false, reason: 'bad-stat' };
      }
      return { ok: true, msg: { v: 1, t: 'stat', sent: m.sent, recv: m.recv, max: m.max } };
    default:
      return { ok: false, reason: 'unexpected-type' };
  }
}
