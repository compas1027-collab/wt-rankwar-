// ===== オンライン（テスト）: 部屋コードで2台をつなぎ、丸の同期・往復の遅れ・ロスを確かめる =====
// ・タイトルの「オンライン（テスト）」を押した時だけ動的 import される
// ・PeerJS（vendor/peerjs.min.js）も、オンラインを開いた時だけ読み込む
// ・試合・AI・武器・マップ・保存済み設定には触れない
import { ONLINE_CONFIG, makePeerOptions } from './config.js';
import {
  generateCode, normalizeCode, isValidCode, cleanName,
  encodeMessage, parseMessage, buildBurstPacket, BURST_TOTAL, PROTOCOL_VERSION,
} from './protocol.js';

const $ = (id) => document.getElementById(id);

// 通信ライブラリ（PeerJS）を必要になった時だけ読み込む（外部CDNではなく vendor/ から）
const PEER_LIB_URL = new URL('../../vendor/peerjs.min.js', import.meta.url).href;
let peerLibPromise = null;
function loadPeerLib() {
  if (typeof window.Peer === 'function') return Promise.resolve(window.Peer);
  if (peerLibPromise) return peerLibPromise;
  peerLibPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PEER_LIB_URL;
    s.async = true;
    s.dataset.wtOnline = '1';
    const finish = (ok) => {
      s.onload = s.onerror = null;
      if (ok && typeof window.Peer === 'function') { resolve(window.Peer); return; }
      peerLibPromise = null;
      try { s.remove(); } catch { /* ignore */ }
      reject(new Error('peerjs-load-failed'));
    };
    s.onload = () => finish(true);
    s.onerror = () => finish(false);
    document.head.appendChild(s);
  });
  return peerLibPromise;
}

// ブラウザで使えない時などの日本語の説明
function guestErrorText(code) {
  switch (code) {
    case 'full': return '満員です。この部屋は2人までです。別の部屋を作るか、コードを確かめてください。';
    case 'timeout': return '20秒以内につながりませんでした。相手が部屋を開いているか、電波の良い場所か確認して、もう一度試してください。';
    case 'unavailable': return 'そのコードの部屋は見つかりませんでした。コードをもう一度確かめてください。';
    case 'network': return '通信サーバーに接続できませんでした。通信環境を確認して、もう一度試してください。';
    case 'closed': return '接続が切れました。もう一度試してください。';
    case 'incompatible': return 'このブラウザはこの通信機能に対応していません。別のブラウザでお試しください。';
    case 'webrtc': return '通信の確立に失敗しました。電波の良い場所でもう一度試してください。';
    default: return '接続でエラーが発生しました。もう一度試してください。';
  }
}
function hostErrorText(code) {
  switch (code) {
    case 'unavailable-id': return '部屋の準備に失敗しました。もう一度「部屋を作る」を押してください。';
    case 'network': return '通信サーバーに接続できませんでした。通信環境を確認して、もう一度「部屋を作る」を押してください。';
    case 'incompatible': return 'このブラウザはこの通信機能に対応していません。別のブラウザでお試しください。';
    case 'webrtc': return '通信の確立に失敗しました。電波の良い場所でもう一度「部屋を作る」を押してください。';
    default: return '部屋の作成でエラーが発生しました。もう一度「部屋を作る」を押してください。';
  }
}
function peerErrorType(err) { return (err && typeof err.type === 'string' && err.type) || 'unknown'; }

// クリップボードへコピー（非対応環境は選択コピーで代用）
async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallthrough */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select(); ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return !!ok;
  } catch { return false; }
}

// モジュール内のタイマーを全部管理する（部屋を閉じたら必ず全部止める）
class TimerBag {
  constructor() { this.kinds = new Map(); }
  setInterval(fn, ms) {
    const id = setInterval(fn, ms);
    this.kinds.set(id, 'i');
    return id;
  }
  setTimeout(fn, ms) {
    let id = 0;
    id = setTimeout(() => { this.kinds.delete(id); fn(); }, ms);
    this.kinds.set(id, 't');
    return id;
  }
  clearInterval(id) { if (id == null) return; try { clearInterval(id); } catch { /* ignore */ } this.kinds.delete(id); }
  clearTimeout(id) { if (id == null) return; try { clearTimeout(id); } catch { /* ignore */ } this.kinds.delete(id); }
  clearAll() {
    for (const [id, kind] of this.kinds) {
      try { if (kind === 'i') clearInterval(id); else clearTimeout(id); } catch { /* ignore */ }
    }
    this.kinds.clear();
  }
  get size() { return this.kinds.size; }
}

export class OnlineController {
  constructor({ toast, onClose } = {}) {
    this.toast = typeof toast === 'function' ? toast : null;
    this.onClose = typeof onClose === 'function' ? onClose : null;
    this.el = {
      screen: $('online'), entry: $('onlineEntry'), room: $('onlineRoom'), test: $('onlineTest'),
      nameInput: $('onlineName'), createBtn: $('onlineCreate'), joinOpenBtn: $('onlineJoinOpen'),
      joinBox: $('onlineJoinBox'), codeInput: $('onlineCodeInput'), joinGoBtn: $('onlineJoinGo'),
      entryMsg: $('onlineEntryMsg'),
      code: $('onlineCode'), role: $('onlineRole'), status: $('onlineStatus'), roomMsg: $('onlineRoomMsg'),
      copyBtn: $('onlineCopy'), shareBtn: $('onlineShare'), retryBtn: $('onlineRetry'), cancelBtn: $('onlineCancel'), closeBtn: $('onlineClose'),
      otRole: $('otRole'), otCode: $('otCode'), otConnType: $('otConnType'),
      otBurstBtn: $('otBurstBtn'), otCopyResult: $('otCopyResult'), otLeave: $('otLeave'),
      otStage: $('otStage'), otSelf: $('otSelf'), otPeer: $('otPeer'), otSelfLabel: $('otSelfLabel'), otPeerLabel: $('otPeerLabel'),
      otRtt: $('otRtt'), otLoss: $('otLoss'), otLossSub: $('otLossSub'), otBurst: $('otBurst'), otBurstSub: $('otBurstSub'),
      otResultText: $('otResultText'),
    };
    this.bag = new TimerBag();
    this.gen = 0;
    this.screenOpen = false;
    this.pane = 'entry';
    this.phase = 'idle';
    this.role = null;
    this.code = '';
    this.roomId = '';
    this.name = '';
    this.peerName = '';
    this.peer = null;
    this.myPeerId = '';
    this.conns = { ctl: null, fast: null };
    this.pending = null;
    this.guest = null;
    this.connected = false;
    this.helloSent = false;
    this.welcomeName = null;
    this.connType = 'unknown';
    this.connTimerIds = [];
    this.connectWatch = { timeoutId: null, countdownId: null, deadline: 0 };
    this.rtt = { n: 0, sum: 0, max: 0 };
    this.pingSeq = 0;
    this.pingPending = new Map();
    this.peerStat = null;
    this.stats = { dropped: 0, lastDrop: null, dropReasons: {} };
    this.circles = { self: { x: 0.25, y: 0.5 }, peer: { x: 0.75, y: 0.5, has: false }, moves: 0, lastMoveSent: 0 };
    this.test = this._newTestState();
    this.drag = { active: false, pointerId: null };
    this.lastCopy = null;
    this.lastShare = null;
    this.lastAction = null;
    this.connectedAt = 0;
    this._destroyedPeers = 0;
    this._bound = false;
    this._bind();
    this._installDebug();
  }

  _newTestState() {
    return {
      running: false, done: false, sent: 0, recv: 0, dup: 0, bytesSent: 0, seq: 0,
      recvMax: -1, recvSet: new Set(), pendingEcho: new Map(),
      startAt: 0, endAt: 0, lastDuration: 0, timerId: null, endTimerId: null,
    };
  }

  // ---------- 画面・イベント ----------
  _bind() {
    if (this._bound) return;
    this._bound = true;
    const el = this.el;
    el.createBtn.addEventListener('click', () => { this._playUi(); this.startHost(); });
    el.joinOpenBtn.addEventListener('click', () => { this._playUi(); this._openJoinBox(true); });
    el.joinGoBtn.addEventListener('click', () => { this._playUi(); this.startGuest(el.codeInput.value); });
    el.codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this._playUi(); this.startGuest(el.codeInput.value); } });
    el.codeInput.addEventListener('input', () => {
      // 英大文字だけ残す（小文字・全角は大文字へ。まぎらわしい文字の説明は「参加する」で出す）
      const v = String(el.codeInput.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ONLINE_CONFIG.codeLength);
      if (el.codeInput.value !== v) el.codeInput.value = v;
    });
    el.copyBtn.addEventListener('click', () => { this._playUi(); this.copyCode(); });
    el.shareBtn.addEventListener('click', () => { this._playUi(); this.shareCode(); });
    el.retryBtn.addEventListener('click', () => { this._playUi(); this._onRetry(); });
    el.cancelBtn.addEventListener('click', () => { this._playUi(); this.close(); });
    el.closeBtn.addEventListener('click', () => { this._playUi(); this.close(); });
    el.otBurstBtn.addEventListener('click', () => { this._playUi(); this.startBurst(); });
    el.otCopyResult.addEventListener('click', () => { this._playUi(); this.copyResult(); });
    el.otLeave.addEventListener('click', () => { this._playUi(); this.leaveToEntry(); });

    // 別のアプリから戻った時は、待たずにすぐつなぎ直す
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || this.role !== 'host' || !this._hostOpened || !this.peer || !this.peer.disconnected) return;
      if (this._sigTimer) { this.bag.clearTimeout(this._sigTimer); this._sigTimer = null; }
      this._sigTries = 0; this._retrySignal(this.peer, this.gen);
    });

    // 丸のドラッグ（マウス・指の両方）
    const stage = el.otStage;
    const fromEvent = (e) => {
      const r = stage.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      const x = Math.min(0.96, Math.max(0.04, (e.clientX - r.left) / r.width));
      const y = Math.min(0.96, Math.max(0.04, (e.clientY - r.top) / r.height));
      return { x: +x.toFixed(4), y: +y.toFixed(4) };
    };
    stage.addEventListener('pointerdown', (e) => {
      if (this.pane !== 'test') return;
      const p = fromEvent(e); if (!p) return;
      e.preventDefault();
      this.drag.active = true; this.drag.pointerId = e.pointerId;
      try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      this._setSelfCircle(p.x, p.y, true);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!this.drag.active || e.pointerId !== this.drag.pointerId) return;
      const p = fromEvent(e); if (!p) return;
      e.preventDefault();
      this._setSelfCircle(p.x, p.y, true);
    });
    const endDrag = (e) => {
      if (!this.drag.active || (e && e.pointerId !== undefined && e.pointerId !== this.drag.pointerId)) return;
      this.drag.active = false; this.drag.pointerId = null;
      try { stage.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      this._setSelfCircle(this.circles.self.x, this.circles.self.y, true);
    };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    stage.addEventListener('lostpointercapture', () => { this.drag.active = false; this.drag.pointerId = null; });
  }

  _playUi() { try { this._uiSound && this._uiSound(); } catch { /* ignore */ } }
  setUiSound(fn) { this._uiSound = fn; }

  _showPane(which) {
    this.pane = which;
    const el = this.el;
    el.entry.classList.toggle('hide', which !== 'entry');
    el.room.classList.toggle('hide', which !== 'room');
    el.test.classList.toggle('hide', which !== 'test');
  }

  showEntry(msg, opts) {
    this._showPane('entry');
    const el = this.el;
    el.entryMsg.textContent = msg || '';
    el.entryMsg.classList.toggle('show', !!msg);
    el.joinBox.classList.toggle('hide', !(opts && opts.joinOpen));
    if (opts && opts.joinOpen && this.code) el.codeInput.value = this.code;
  }

  _openJoinBox(open) {
    this.el.joinBox.classList.toggle('hide', !open);
    if (open) { this.el.codeInput.value = this.code || this.el.codeInput.value; this.el.codeInput.focus(); }
  }

  showRoom() {
    this._showPane('room');
    this._updateRoomUI();
    this.el.roomMsg.textContent = '';
    this.el.roomMsg.classList.remove('show');
    this.el.retryBtn.classList.add('hide');
    if (this.role === 'host') this._setRoomStatus('部屋を準備しています…');
    else this._setRoomStatus('接続中…');
  }

  _updateRoomUI() {
    const el = this.el;
    el.code.textContent = this.code || '';
    el.role.textContent = this.role === 'host' ? 'ホスト' : 'ゲスト';
  }
  _setRoomStatus(text) { this.el.status.textContent = text; }
  _setRoomMsg(text, isError) {
    this.el.roomMsg.textContent = text || '';
    this.el.roomMsg.classList.toggle('show', !!text);
    this.el.roomMsg.classList.toggle('err', !!isError);
  }

  setTestLabels() {
    const el = this.el;
    el.otSelfLabel.textContent = '自分: ' + (this.name || 'プレイヤー');
    el.otPeerLabel.textContent = '相手: ' + (this.peerName || '相手');
    el.otRole.textContent = this.role === 'host' ? 'ホスト' : 'ゲスト';
    el.otCode.textContent = this.code || '';
    el.otLeave.textContent = this.role === 'host' ? '部屋を閉じる' : '退出する';
  }

  showTest() {
    this._showPane('test');
    this.setTestLabels();
    this._renderCircles();
    this._updateStatsUI();
  }

  // ---------- 開く・閉じる ----------
  async open() {
    this.screenOpen = true;
    this.code = '';
    this.el.codeInput.value = '';
    this.setTestLabels();
    this.showEntry('読み込み中…');
    try {
      await loadPeerLib();
    } catch {
      this.showEntry('通信機能を読み込めませんでした。通信環境を確認して、もう一度「部屋を作る」を押してください。');
      return;
    }
    this.showEntry('');
  }

  close() {
    this.screenOpen = false;
    this._cleanupSession();
    this.role = null;
    this.codeInputReset();
    this.showEntry('');
    if (this.onClose) this.onClose();
  }

  codeInputReset() { this.el.codeInput.value = ''; }

  // テスト画面の「退出する／部屋を閉じる」: 通信を全部片付けて入口に戻る
  leaveToEntry() {
    const wasHost = this.role === 'host';
    const msg = wasHost
      ? '部屋を閉じました。もう一度遊ぶときは「部屋を作る」か「コードで入る」を押してください。'
      : '退出しました。もう一度入る時はコードを入力して「参加する」を押してください。';
    const finish = () => {
      this._cleanupSession();
      this.role = null;
      this.showEntry(msg, { joinOpen: !wasHost });
    };
    if (this.connected) {
      this._sendCtl({ v: PROTOCOL_VERSION, t: 'bye' });   // 「退出しました」を相手に伝えてから切る
      this.bag.setTimeout(finish, 80);
    } else {
      finish();
    }
  }

  // ---------- セッションの後片付け（通信・タイマーを残さない） ----------
  _cleanupSession() {
    this.gen++;
    this.bag.clearAll();
    this._hostOpened = false; this._sigTimer = null; this._sigTries = 0;
    this.connTimerIds = [];
    this.connectWatch = { timeoutId: null, countdownId: null, deadline: 0 };
    const conns = [];
    if (this.conns.ctl) conns.push(this.conns.ctl);
    if (this.conns.fast) conns.push(this.conns.fast);
    if (this.guest) { if (this.guest.ctl) conns.push(this.guest.ctl); if (this.guest.fast) conns.push(this.guest.fast); }
    if (this.pending) { if (this.pending.ctl) conns.push(this.pending.ctl); if (this.pending.fast) conns.push(this.pending.fast); }
    for (const c of conns) this._closeConn(c);
    this.conns = { ctl: null, fast: null };
    this.guest = null;
    this.pending = null;
    if (this.peer) {
      const p = this.peer; this.peer = null;
      try { if (p.removeAllListeners) p.removeAllListeners(); } catch { /* ignore */ }
      try { p.destroy(); } catch { /* ignore */ }
      this._destroyedPeers++;
    }
    this.myPeerId = '';
    this.roomId = '';
    this.connected = false;
    this.helloSent = false;
    this.welcomeName = null;
    this.phase = 'idle';
    this.peerName = '';
    this.connType = 'unknown';
    this.peerStat = null;
    this.pingPending.clear();
    this.rtt = { n: 0, sum: 0, max: 0 };
    this.test = this._newTestState();
    this.circles.peer = { x: 0.75, y: 0.5, has: false };
    this.circles.moves = 0;
    this.drag.active = false; this.drag.pointerId = null;
    this.stats = { dropped: 0, lastDrop: null, dropReasons: {} };
    this.connectedAt = 0;
  }

  _closeConn(conn) {
    if (!conn) return;
    try { if (conn.removeAllListeners) conn.removeAllListeners(); } catch { /* ignore */ }
    try { conn.close(); } catch { /* ignore */ }
  }

  // ---------- 部屋を作る（ホスト） ----------
  async startHost() {
    if (this._busy) return;
    this._busy = true;
    try { await loadPeerLib(); }
    catch { this._busy = false; this.showEntry('通信機能を読み込めませんでした。通信環境を確認して、もう一度「部屋を作る」を押してください。'); return; }
    this._busy = false;
    this._cleanupSession();
    this.role = 'host';
    this.name = cleanName(this.el.nameInput.value) || '';
    this.lastPeerError = null;
    this.code = generateCode();
    this.phase = 'room';
    this.showRoom();
    this._createHostPeer(0);
  }

  _createHostPeer(attempt) {
    const gen = this.gen;
    const id = ONLINE_CONFIG.roomPrefix + this.code;
    let peer;
    try { peer = new window.Peer(id, makePeerOptions()); }
    catch { this._failToEntry(hostErrorText('webrtc')); return; }
    this.peer = peer;
    this.roomId = id;
    this._updateRoomUI();
    peer.on('open', () => {
      if (gen !== this.gen) return;
      this.myPeerId = peer.id;
      this._hostOpened = true; this._sigTries = 0;
      this._setRoomStatus('相手の参加を待っています…');
      this.lastAction = { type: 'hostReady', code: this.code };
    });
    peer.on('connection', (conn) => {
      if (gen !== this.gen) return;
      this._onHostConnection(conn);
    });
    peer.on('error', (err) => {
      if (gen !== this.gen) return;
      this._onHostPeerError(err, peer, attempt, gen);
    });
    peer.on('disconnected', () => {
      if (gen !== this.gen || this.peer !== peer) return;
      this._scheduleSignalRetry(peer, gen);
    });
  }

  // 仲介サーバーとの接続だけが切れた時（別のアプリに切り替えた、画面を消した、電波が切れた）：
  // 部屋もコードも相手との通信も残したまま、間をあけてつなぎ直す
  _scheduleSignalRetry(peer, gen) {
    if (this._sigTimer) return;
    const wait = Math.min(5000, 600 * Math.pow(1.6, this._sigTries || 0));
    this._sigTries = (this._sigTries || 0) + 1;
    if (!this.connected) this._setRoomStatus('仲介サーバーにつなぎ直しています…（コードはそのまま使えます）');
    this._sigTimer = this.bag.setTimeout(() => { this._sigTimer = null; this._retrySignal(peer, gen); }, wait);
  }
  _retrySignal(peer, gen) {
    if (gen !== this.gen || this.peer !== peer || peer.destroyed || !peer.disconnected) return;
    try { peer.reconnect(); } catch { this._scheduleSignalRetry(peer, gen); }
  }

  _onHostPeerError(err, peer, attempt, gen) {
    const type = peerErrorType(err);
    // 一度部屋ができたあとは、仲介サーバーのエラーで部屋を閉じない（つなぎ直しは disconnected で行う）
    if (this._hostOpened && type !== 'browser-incompatible' && !peer.destroyed) {
      this.lastPeerError = { where: 'host-peer', type, message: String((err && err.message) || '').slice(0, 200) };
      return;
    }
    if (type === 'unavailable-id' && attempt < 3) {
      // 生成したコードが偶然使われていた → 別のコードで作り直す
      try { if (peer.removeAllListeners) peer.removeAllListeners(); } catch { /* ignore */ }
      try { peer.destroy(); } catch { /* ignore */ }
      if (this.peer === peer) this.peer = null;
      this._destroyedPeers++;
      if (gen !== this.gen) return;
      this.code = generateCode();
      this._createHostPeer(attempt + 1);
      return;
    }
    this.lastAction = { type: 'hostError', error: type };
    this._failToEntry(hostErrorText(type === 'unavailable-id' ? 'unavailable-id' : type));
  }

  _failToEntry(msg) {
    this._cleanupSession();
    this.role = null;
    this.showEntry(msg);
  }

  _onHostConnection(conn) {
    const gen = this.gen;
    const label = conn.label === 'fast' ? 'fast' : 'ctl';
    // 2人（自分＋ゲスト1人）埋まっている、または別の相手と接続中 → 3人目は「満員」
    if (this.guest || (this.pending && this.pending.peerId !== conn.peer)) {
      this.lastAction = { type: 'rejectFull', peer: conn.peer };
      this._rejectFull(conn, gen);
      return;
    }
    if (!this.pending) {
      this.pending = { peerId: conn.peer, ctl: null, fast: null, name: null, helloTimer: null, gen };
    }
    const pg = this.pending;
    if (label === 'fast') { if (pg.fast && pg.fast !== conn) this._closeConn(pg.fast); pg.fast = conn; }
    else { if (pg.ctl && pg.ctl !== conn) this._closeConn(pg.ctl); pg.ctl = conn; }
    if (!pg.helloTimer) {
      // 接続だけ来て「hello」が来ない相手は20秒で切る
      pg.helloTimer = this.bag.setTimeout(() => {
        if (gen !== this.gen || this.pending !== pg) return;
        this.pending = null;
        this._closeConn(pg.ctl); this._closeConn(pg.fast);
      }, ONLINE_CONFIG.hostHelloTimeoutMs);
    }

    conn.on('data', (raw) => { if (gen !== this.gen) return; this._onData(raw, label, conn, gen); });
    conn.on('open', () => { if (gen !== this.gen) return; this._maybePromotePending(); });
    conn.on('close', () => { if (gen !== this.gen) return; this._onConnClose('host', conn, label); });
    conn.on('error', () => { /* close が来るので個別には何もしない */ });
    if (conn.open) this._maybePromotePending();
  }

  _rejectFull(conn, gen) {
    const sendFull = () => {
      try { if (conn.open) conn.send(JSON.stringify({ v: PROTOCOL_VERSION, t: 'full' })); } catch { /* ignore */ }
    };
    if (conn.open) sendFull(); else conn.on('open', sendFull);
    conn.on('error', () => { /* ignore */ });
    this.bag.setTimeout(() => { try { conn.close(); } catch { /* ignore */ } }, 500);
  }

  _maybePromotePending() {
    const pg = this.pending;
    if (!pg || this.guest) return;
    if (!pg.ctl || !pg.fast) return;
    if (!pg.ctl.open || !pg.fast.open) return;
    if (pg.name === null || pg.name === undefined) return; // hello 待ち
    if (pg.helloTimer) { this.bag.clearTimeout(pg.helloTimer); pg.helloTimer = null; }
    this.pending = null;
    this.guest = { peerId: pg.peerId, ctl: pg.ctl, fast: pg.fast, name: pg.name };
    this.conns = { ctl: pg.ctl, fast: pg.fast };
    this.peerName = pg.name || 'ゲスト';
    this.connected = true;
    this._sendCtl({ v: PROTOCOL_VERSION, t: 'welcome', name: cleanName(this.name) });
    this._onConnected();
  }

  _onConnClose(side, conn, label) {
    if (side === 'host') {
      if (this.guest && (conn === this.guest.ctl || conn === this.guest.fast)) { this._hostGuestLeft('close'); return; }
      const pg = this.pending;
      if (pg && (conn === pg.ctl || conn === pg.fast)) {
        this.pending = null;
        if (pg.helloTimer) this.bag.clearTimeout(pg.helloTimer);
        this._closeConn(pg.ctl); this._closeConn(pg.fast);
      }
    } else {
      if (this.connected) { this._guestPeerLeft(); return; }
      if (this.phase === 'connecting' && (conn === this.conns.ctl || conn === this.conns.fast)) this._guestFail('closed');
    }
  }

  _hostGuestLeft(reason) {
    const g = this.guest;
    if (!g) return;
    this.guest = null;
    this._closeConn(g.ctl); this._closeConn(g.fast);
    this.conns = { ctl: null, fast: null };
    this.peerName = '';
    this.connected = false;
    this._stopConnectedTimers();
    this._stopBurstTimers();
    this.test = this._newTestState();
    this.phase = 'room';
    this.connType = 'unknown';
    this.peerStat = null;
    this.pingPending.clear();
    this.lastAction = { type: 'guestLeft', reason: reason || 'close', code: this.code };
    this.showRoom();
    this._setRoomStatus('相手の参加を待っています…');
    this._setRoomMsg(reason === 'bye'
      ? '相手が退出しました。同じコードでもう一度入ってもらってください。'
      : '相手との通信が切れました。同じコードでもう一度入り直してもらってください。', true);
    this.el.retryBtn.classList.remove('hide');
    this.el.retryBtn.textContent = '新しいコードで部屋を作り直す';
  }

  // ---------- コードで入る（ゲスト） ----------
  async startGuest(rawCode) {
    if (this._busy) return;
    const code = normalizeCode(rawCode);
    if (!isValidCode(code)) {
      this.showEntry('コードは6文字の英数字で入力してください（0・O・1・I・Lなど、まぎらわしい文字は使いません）。', { joinOpen: true });
      return;
    }
    this._busy = true;
    try { await loadPeerLib(); }
    catch { this._busy = false; this.showEntry('通信機能を読み込めませんでした。通信環境を確認して、もう一度「参加する」を押してください。', { joinOpen: true }); return; }
    this._busy = false;
    this._cleanupSession();
    this.role = 'guest';
    this.name = cleanName(this.el.nameInput.value) || '';
    this.lastPeerError = null;
    this.code = code;
    this.phase = 'connecting';
    this.showRoom();
    this._startConnectWatch();

    const gen = this.gen;
    let peer;
    try { peer = new window.Peer(makePeerOptions()); }
    catch { this._guestFail('webrtc'); return; }
    this.peer = peer;
    peer.on('open', (id) => {
      if (gen !== this.gen) return;
      this.myPeerId = id;
      this._connectChannels();
    });
    peer.on('error', (err) => {
      if (gen !== this.gen) return;
      const type = peerErrorType(err);
      this.lastPeerError = { where: 'guest-peer', type, message: String((err && err.message) || '').slice(0, 200) };
      if (this.connected) return;   // 相手と直接つながったあとは、仲介サーバーが切れても通信を続ける
      if (type === 'peer-unavailable') this._guestFail('unavailable');
      else if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') this._guestFail('network');
      else if (type === 'browser-incompatible') this._guestFail('incompatible');
      else if (type === 'webrtc' || type === 'negotiation-failed' || type === 'connection-closed') this._guestFail('webrtc');
      else this.lastAction = { type: 'guestError', error: type };
    });
  }

  _startConnectWatch() {
    const gen = this.gen;
    this.connectWatch.deadline = performance.now() + ONLINE_CONFIG.connectTimeoutMs;
    this.connectWatch.countdownId = this.bag.setInterval(() => {
      if (gen !== this.gen || this.connected) return;
      const left = Math.max(0, Math.ceil((this.connectWatch.deadline - performance.now()) / 1000));
      if (this.phase === 'connecting') this._setRoomStatus('接続中… あと ' + left + ' 秒');
    }, 250);
    this.connectWatch.timeoutId = this.bag.setTimeout(() => {
      if (gen !== this.gen || this.connected) return;
      this._guestFail('timeout');
    }, ONLINE_CONFIG.connectTimeoutMs);
    this._setRoomStatus('接続中… あと ' + Math.ceil(ONLINE_CONFIG.connectTimeoutMs / 1000) + ' 秒');
  }

  _clearConnectWatch() {
    if (this.connectWatch.countdownId != null) this.bag.clearInterval(this.connectWatch.countdownId);
    if (this.connectWatch.timeoutId != null) this.bag.clearTimeout(this.connectWatch.timeoutId);
    this.connectWatch = { timeoutId: null, countdownId: null, deadline: 0 };
  }

  _connectChannels() {
    if (!this.peer) return;
    const hostId = ONLINE_CONFIG.roomPrefix + this.code;
    const gen = this.gen;
    // 1本目: 確実に届ける用（順番どおり・再送あり）
    let ctl;
    try { ctl = this.peer.connect(hostId, { reliable: true, serialization: 'raw', label: 'ctl' }); }
    catch (e) { this.lastPeerError = { where: 'connect-ctl', type: 'throw', message: String((e && e.message) || e).slice(0, 200) }; this._guestFail('webrtc'); return; }
    this.conns.ctl = ctl;
    this._attachGuestConn(ctl, 'ctl', gen);
    // 2本目: 遅れたら捨ててよい用（順番なし・再送なし）
    let fast = null;
    try { fast = this._connectUnreliable(hostId); }
    catch (e) { this.lastPeerError = { where: 'connect-fast', type: 'throw', message: String((e && e.message) || e).slice(0, 200) }; }
    if (fast) { this.conns.fast = fast; this._attachGuestConn(fast, 'fast', gen); }
    this._guestMaybeSendHello();
  }

  // PeerJS の connect({reliable:false}) は「順番なし(ordered:false)」だけ設定し、
  // 再送なし(maxRetransmits:0) は指定できない。チャンネル生成の一瞬だけ createDataChannel を
  // 包んで、{ ordered:false, maxRetransmits:0 } を渡す（順番なし・再送なしの unreliable）。
  _connectUnreliable(hostId) {
    const proto = window.RTCPeerConnection && window.RTCPeerConnection.prototype;
    let conn;
    if (!proto || typeof proto.createDataChannel !== 'function') {
      return this.peer.connect(hostId, { reliable: false, serialization: 'raw', label: 'fast' });
    }
    const orig = proto.createDataChannel;
    proto.createDataChannel = function patched(label, opts) {
      const cfg = { ordered: false, maxRetransmits: 0 };
      return orig.call(this, label, cfg);
    };
    try {
      conn = this.peer.connect(hostId, { reliable: false, serialization: 'raw', label: 'fast' });
    } finally {
      proto.createDataChannel = orig;
    }
    return conn;
  }

  _attachGuestConn(conn, label, gen) {
    conn.on('open', () => { if (gen !== this.gen) return; this._guestMaybeSendHello(); this._guestMaybeConnected(); });
    conn.on('data', (raw) => { if (gen !== this.gen) return; this._onData(raw, label, conn, gen); });
    conn.on('close', () => { if (gen !== this.gen) return; this._onConnClose('guest', conn, label); });
    conn.on('error', (err) => {
      if (gen !== this.gen) return;
      this.lastPeerError = { where: 'guest-conn-' + label, type: peerErrorType(err), message: String((err && err.message) || '').slice(0, 200) };
    });
    if (conn.open) this._guestMaybeSendHello();
  }

  _guestMaybeSendHello() {
    if (this.role !== 'guest' || this.phase !== 'connecting' || this.helloSent) return;
    const ctl = this.conns.ctl, fast = this.conns.fast;
    if (!ctl || !fast || !ctl.open || !fast.open) return;
    this.helloSent = true;
    this._sendCtl({ v: PROTOCOL_VERSION, t: 'hello', name: cleanName(this.name) });
  }

  _guestMaybeConnected() {
    if (this.role !== 'guest' || this.connected) return;
    if (this.welcomeName === undefined || this.welcomeName === null) return;
    const ctl = this.conns.ctl, fast = this.conns.fast;
    if (!ctl || !fast || !ctl.open || !fast.open) return;
    this.peerName = this.welcomeName || 'ホスト';
    this.connected = true;
    this._clearConnectWatch();
    this._onConnected();
  }

  _guestFail(code) {
    this.lastAction = { type: 'guestFail', code };
    const msg = guestErrorText(code);
    const keepCode = this.code;
    this._cleanupSession();
    this.role = null;
    this.code = keepCode;
    this.showEntry(msg, { joinOpen: true });
  }

  _guestPeerLeft() {
    this.lastAction = { type: 'hostLeft' };
    const keepCode = this.code;
    this._cleanupSession();
    this.role = null;
    this.code = keepCode;
    this.showEntry('相手が退出しました（部屋が閉じられました）。同じコードでもう一度入るか、新しい部屋を作ってください。', { joinOpen: true });
  }

  _onRetry() {
    if (this.role === 'host') this.startHost();
    else if (this.code) this.startGuest(this.code);
    else this.showEntry('', { joinOpen: true });
  }

  // ---------- 接続後 ----------
  _onConnected() {
    this.phase = 'connected';
    this.connectedAt = performance.now();
    this.helloSent = false;
    this.welcomeName = null;
    this.connType = 'unknown';
    this.rtt = { n: 0, sum: 0, max: 0 };
    this.pingSeq = 0;
    this.pingPending.clear();
    this.peerStat = null;
    this.test = this._newTestState();
    this.circles.self = { x: 0.25, y: 0.5 };
    this.circles.peer = { x: 0.75, y: 0.5, has: false };
    this.circles.moves = 0;
    this.lastAction = { type: 'connected', role: this.role };
    this.showTest();
    this._renderCircles();
    const gen = this.gen;
    this.connTimerIds.push(this.bag.setInterval(() => { if (gen === this.gen) this._sendPing(); }, ONLINE_CONFIG.pingIntervalMs));
    this.connTimerIds.push(this.bag.setInterval(() => { if (gen === this.gen) this._refreshConnType(); }, ONLINE_CONFIG.connTypeIntervalMs));
    this.connTimerIds.push(this.bag.setInterval(() => { if (gen === this.gen) this._updateStatsUI(); }, 100));
    this._sendPing();
    this._refreshConnType();
    if (this.toast) this.toast('つながりました', 1.6);
  }

  _stopConnectedTimers() {
    for (const id of this.connTimerIds) {
      this.bag.clearInterval(id);
      this.bag.clearTimeout(id);
    }
    this.connTimerIds = [];
  }

  _stopBurstTimers() {
    if (this.test.timerId != null) this.bag.clearInterval(this.test.timerId);
    if (this.test.endTimerId != null) this.bag.clearTimeout(this.test.endTimerId);
    this.test.timerId = null; this.test.endTimerId = null;
    this.test.running = false;
  }

  // ---------- データの送受信 ----------
  _sendCtl(obj) {
    const c = this.conns.ctl;
    if (!c || !c.open) return false;
    const s = encodeMessage(obj);
    if (s == null) return false;
    try { c.send(s); return true; } catch { return false; }
  }
  _sendFast(obj) {
    const c = this.conns.fast;
    if (!c || !c.open) return false;
    const s = encodeMessage(obj);
    if (s == null) return false;
    try { c.send(s); return true; } catch { return false; }
  }

  _drop(reason, raw) {
    this.stats.dropped++;
    this.stats.dropReasons[reason] = (this.stats.dropReasons[reason] || 0) + 1;
    this.stats.lastDrop = { reason, len: typeof raw === 'string' ? raw.length : (raw && raw.byteLength) || typeof raw };
  }

  _onData(raw, channel, conn, gen) {
    if (gen !== this.gen) return;
    const parsed = parseMessage(raw, channel);
    if (!parsed.ok) { this._drop(parsed.reason, raw); return; }
    const m = parsed.msg;
    if (this.role === 'host') this._hostOnMessage(m, channel, conn);
    else if (this.role === 'guest') this._guestOnMessage(m, channel, conn);
  }

  _hostOnMessage(m, channel, conn) {
    if (channel === 'fast') { this._onFastMessage(m, conn); return; }
    switch (m.t) {
      case 'hello': {
        const pg = this.pending;
        if (pg && conn.peer === pg.peerId && conn === pg.ctl) {
          pg.name = m.name || '';
          this._maybePromotePending();
        }
        break;
      }
      case 'ping':
        if (this.connected && this.conns.ctl === conn) this._sendCtl({ v: PROTOCOL_VERSION, t: 'pong', id: m.id, t0: m.t0 });
        break;
      case 'pong': if (this.connected) this._onPong(m); break;
      case 'burst': if (this.connected) this._beginBurst(); break;
      case 'stat': if (this.connected) { this.peerStat = { sent: m.sent, recv: m.recv, max: m.max }; } break;
      case 'bye': if (this.connected || this.guest) this._hostGuestLeft('bye'); break;
      default: break; // welcome / full はホストには来ない（parseMessage で弾かれる）
    }
  }

  _guestOnMessage(m, channel, conn) {
    if (channel === 'fast') { this._onFastMessage(m, conn); return; }
    if (conn !== this.conns.ctl) return;
    switch (m.t) {
      case 'welcome':
        if (!this.connected && this.role === 'guest') {
          this.welcomeName = m.name || 'ホスト';
          this._guestMaybeConnected();
        }
        break;
      case 'full': if (!this.connected) this._guestFail('full'); break;
      case 'ping': if (this.connected) this._sendCtl({ v: PROTOCOL_VERSION, t: 'pong', id: m.id, t0: m.t0 }); break;
      case 'pong': if (this.connected) this._onPong(m); break;
      case 'burst': if (this.connected) this._beginBurst(); break;
      case 'stat': if (this.connected) { this.peerStat = { sent: m.sent, recv: m.recv, max: m.max }; } break;
      case 'bye': if (this.connected) this._guestPeerLeft(); break;
      default: break;
    }
  }

  _onFastMessage(m, conn) {
    if (!this.connected) return;
    if (conn !== this.conns.fast) return;
    if (m.t === 'move') {
      this.circles.peer.x = m.x; this.circles.peer.y = m.y; this.circles.peer.has = true;
      this.circles.moves++;
      this._renderCircles();
    } else if (m.t === 'b') {
      this._onBurstPacket(m);
    } else if (m.t === 'e') {
      const ts = this.test.pendingEcho.get(m.s);
      if (ts === undefined) return;
      this.test.pendingEcho.delete(m.s);
      if (Math.abs(ts - m.ts) > 0.001) return;
      const rtt = performance.now() - m.ts;
      if (Number.isFinite(rtt) && rtt >= 0 && rtt < 60000) this._addRtt(rtt);
    }
  }

  // ---------- 往復遅れ（ping / pong） ----------
  _sendPing() {
    if (!this.connected) return;
    const id = ++this.pingSeq;
    const t0 = +performance.now().toFixed(3);
    this.pingPending.set(id, t0);
    if (this.pingPending.size > 50) this.pingPending.delete(this.pingPending.keys().next().value);
    this._sendCtl({ v: PROTOCOL_VERSION, t: 'ping', id, t0 });
  }
  _onPong(m) {
    const t0 = this.pingPending.get(m.id);
    if (t0 === undefined) return;
    this.pingPending.delete(m.id);
    if (Math.abs(t0 - m.t0) > 0.001) return;
    const rtt = performance.now() - t0;
    if (Number.isFinite(rtt) && rtt >= 0 && rtt < 60000) this._addRtt(rtt);
  }
  _addRtt(ms) {
    this.rtt.n++;
    this.rtt.sum += ms;
    if (ms > this.rtt.max) this.rtt.max = ms;
  }
  _rttSummary() {
    const n = this.rtt.n;
    return { n, avg: n ? +(this.rtt.sum / n).toFixed(1) : null, max: n ? +this.rtt.max.toFixed(1) : null };
  }

  // ---------- 直接接続か中継(TURN)かの判定 ----------
  async _refreshConnType() {
    const gen = this.gen;
    const conn = this.conns.ctl;
    const pc = conn && (conn.peerConnection || conn._peerConnection);
    if (!pc || typeof pc.getStats !== 'function') { this._setConnType('unknown'); return; }
    let type = 'unknown';
    try {
      const stats = await pc.getStats();
      let nominated = null, fallback = null;
      stats.forEach((r) => {
        if (!r || r.type !== 'candidate-pair') return;
        if (r.state !== 'succeeded') return;
        if (r.selected || r.nominated) nominated = r;
        if (!fallback && (r.bytesSent > 0 || r.bytesReceived > 0)) fallback = r;
      });
      const pair = nominated || fallback;
      if (pair) {
        const l = stats.get(pair.localCandidateId);
        const rc = stats.get(pair.remoteCandidateId);
        const lt = l && (l.candidateType || l.type);
        const rt = rc && (rc.candidateType || rc.type);
        if (lt === 'relay' || rt === 'relay') type = 'relay';
        else if (lt || rt) type = 'direct';
      }
    } catch { type = 'unknown'; }
    if (gen !== this.gen) return;
    this._setConnType(type);
  }
  _setConnType(t) {
    this.connType = t;
    this.el.otConnType.textContent = connTypeLabel(t);
    this.el.otConnType.classList.toggle('direct', t === 'direct');
    this.el.otConnType.classList.toggle('relay', t === 'relay');
  }

  // ---------- 丸の同期 ----------
  _setSelfCircle(x, y, send) {
    this.circles.self.x = x; this.circles.self.y = y;
    this._renderCircles();
    if (send && this.connected) {
      const now = performance.now();
      if (now - this.circles.lastMoveSent >= 16) {
        this.circles.lastMoveSent = now;
        this._sendFast({ v: PROTOCOL_VERSION, t: 'move', x, y });
      }
    }
  }
  _renderCircles() {
    const el = this.el;
    el.otSelf.style.left = (this.circles.self.x * 100).toFixed(2) + '%';
    el.otSelf.style.top = (this.circles.self.y * 100).toFixed(2) + '%';
    el.otPeer.style.left = (this.circles.peer.x * 100).toFixed(2) + '%';
    el.otPeer.style.top = (this.circles.peer.y * 100).toFixed(2) + '%';
  }

  // ---------- 試合を想定した通信テスト（毎秒20回・1回1KB・60秒・送り合う） ----------
  startBurst() {
    if (!this.connected || this.test.running) return;
    this._sendCtl({ v: PROTOCOL_VERSION, t: 'burst', cmd: 'start' });
    this._beginBurst();
  }

  _beginBurst() {
    if (!this.connected || this.test.running) return;
    this.test = this._newTestState();
    this.test.running = true;
    this.test.startAt = performance.now();
    this.peerStat = null;
    const gen = this.gen;
    this.test.timerId = this.bag.setInterval(() => {
      if (gen !== this.gen || !this.test.running) return;
      this._burstTick();
    }, ONLINE_CONFIG.burst.intervalMs);
    this.test.endTimerId = this.bag.setTimeout(() => {
      if (gen !== this.gen) return;
      this._finishBurst();
    }, ONLINE_CONFIG.burst.durationMs);
    this.lastAction = { type: 'burstStart' };
    this._updateStatsUI();
  }

  _burstTick() {
    const t = this.test;
    if (!t.running) return;
    const now = performance.now();
    const target = Math.min(BURST_TOTAL, Math.floor((now - t.startAt) / ONLINE_CONFIG.burst.intervalMs) + 1);
    while (t.seq < target) {
      const s = t.seq++;
      const ts = +performance.now().toFixed(3);
      let raw;
      try { raw = buildBurstPacket(s, ts); } catch { continue; }
      const c = this.conns.fast;
      if (!c || !c.open) continue;
      try {
        c.send(raw);
        t.sent++;
        t.bytesSent += raw.length;
        t.pendingEcho.set(s, ts);
        if (t.pendingEcho.size > 2000) t.pendingEcho.delete(t.pendingEcho.keys().next().value);
      } catch { /* 送れなかったパケットは「届かなかった」として数が合う */ }
      if (s % 20 === 0) this._sendStat();
    }
  }

  _sendStat() {
    this._sendCtl({ v: PROTOCOL_VERSION, t: 'stat', sent: this.test.sent, recv: this.test.recv, max: this.test.recvMax });
  }

  _onBurstPacket(m) {
    if (!this.test.running && !this.test.done) this._beginBurst(); // 開始合図より先に届いた時は自動で開始
    if (!this.test.running && !this.test.done) return;
    const t = this.test;
    if (!t.recvSet.has(m.s)) {
      t.recvSet.add(m.s);
      t.recv++;
      if (m.s > t.recvMax) t.recvMax = m.s;
    } else {
      t.dup++;
    }
    this._sendFast({ v: PROTOCOL_VERSION, t: 'e', s: m.s, ts: m.ts });
  }

  _finishBurst() {
    const t = this.test;
    if (!t.running) return;
    try { this._burstTick(); } catch { /* ignore */ }
    t.running = false; t.done = true;
    t.endAt = performance.now();
    t.lastDuration = +((t.endAt - t.startAt) / 1000).toFixed(1);
    if (t.timerId != null) this.bag.clearInterval(t.timerId);
    if (t.endTimerId != null) this.bag.clearTimeout(t.endTimerId);
    t.timerId = null; t.endTimerId = null;
    this._sendStat();
    // 終わる瞬間に飛んでいた分が届いたあと、もう一度だけ集計を送る
    { const gen = this.gen; this.bag.setTimeout(() => { if (gen === this.gen && this.connected && this.test === t) this._sendStat(); }, 1000); }
    this.lastAction = { type: 'burstDone', sent: t.sent, recv: t.recv };
    this._updateStatsUI();
    if (this.toast) this.toast('60秒テストが完了しました', 2.4);
  }

  computeLoss() {
    const t = this.test;
    const ps = this.peerStat;
    // 終わったあとは、相手が実際に送った数と比べる（最後に届いた番号までだと、途中で途切れた分が数に入らない）
    const inExp = Math.max(t.recvMax + 1, t.done && ps ? ps.sent : 0);
    const inLost = Math.max(0, inExp - t.recv);
    const outExp = ps ? Math.max(ps.max + 1, t.done ? t.sent : 0) : 0;
    const outLost = ps ? Math.max(0, outExp - ps.recv) : 0;
    const pct = (l, e) => (e > 0 ? +((l / e) * 100).toFixed(1) : null);
    const totE = inExp + outExp;
    const totL = inLost + outLost;
    return {
      inExp, inLost, inPct: pct(inLost, inExp),
      outExp, outLost, outPct: pct(outLost, outExp),
      totalExp: totE, totalLost: totL, totalPct: pct(totL, totE),
    };
  }

  _fmtPct(v) { return v == null ? '—' : v.toFixed(1) + '%'; }

  _updateStatsUI() {
    const el = this.el;
    if (this.pane !== 'test') return;
    const r = this._rttSummary();
    el.otRtt.textContent = r.n ? `平均 ${r.avg.toFixed(1)} ms ／ 最大 ${r.max.toFixed(1)} ms（${r.n} 回）` : '計測中…';
    const l = this.computeLoss();
    el.otLoss.textContent = this._fmtPct(l.totalPct);
    el.otLossSub.textContent = `自分→相手 ${this._fmtPct(l.outPct)} ／ 相手→自分 ${this._fmtPct(l.inPct)}`;
    const t = this.test;
    if (t.running) {
      const el2 = Math.min(60, (performance.now() - t.startAt) / 1000);
      el.otBurst.textContent = `実行中… ${el2.toFixed(1)} / 60 秒`;
      el.otBurstBtn.textContent = 'テスト中…';
      el.otBurstBtn.disabled = true;
    } else if (t.done) {
      el.otBurst.textContent = `完了（${t.lastDuration.toFixed(1)} 秒）`;
      el.otBurstBtn.textContent = 'もう一度テスト（60秒）';
      el.otBurstBtn.disabled = false;
    } else {
      el.otBurst.textContent = '待機中';
      el.otBurstBtn.textContent = '60秒テスト開始';
      el.otBurstBtn.disabled = false;
    }
    el.otBurstSub.textContent = `送信 ${t.sent} 件（${t.bytesSent} バイト） ／ 受信 ${t.recv} 件`;
    el.otConnType.textContent = connTypeLabel(this.connType);
  }

  // ---------- コピー・共有 ----------
  async copyCode() {
    if (!this.code) return false;
    const ok = await copyText(this.code);
    this.lastCopy = { what: 'code', ok, text: this.code };
    if (this.toast) this.toast(ok ? 'コードをコピーしました：' + this.code : 'コピーできませんでした。コードを手で伝えてください。', 2.6);
    return ok;
  }

  async shareCode() {
    if (!this.code) return false;
    const text = `B級ランク戦 オンライン（テスト）の部屋コードです: ${this.code}\n${location.origin}${location.pathname}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'B級ランク戦 オンライン（テスト）', text });
        this.lastShare = { how: 'share', ok: true };
        return true;
      } catch (e) {
        if (e && e.name === 'AbortError') { this.lastShare = { how: 'share', ok: false, aborted: true }; return false; }
      }
    }
    const ok = await copyText(text);
    this.lastShare = { how: 'copy-fallback', ok };
    if (this.toast) this.toast(ok ? 'この端末は共有に対応していないため、コードをコピーしました：' + this.code : 'この端末では共有できません。コードを相手に伝えてください。', 3.2);
    return ok;
  }

  buildResultText() {
    const r = this._rttSummary();
    const l = this.computeLoss();
    const t = this.test;
    const lines = [];
    lines.push('【B級ランク戦 オンライン（テスト）結果】');
    lines.push('日時: ' + new Date().toISOString());
    lines.push(`部屋コード: ${this.code || '-'} / 役割: ${this.role === 'host' ? 'ホスト' : 'ゲスト'} / 相手の名前: ${this.peerName || '-'}`);
    lines.push(`接続方式: ${connTypeLabel(this.connType)}（仲介: PeerJS 無料クラウド）`);
    lines.push(`往復の遅れ: 平均 ${r.n ? r.avg.toFixed(1) : '-'} ms / 最大 ${r.n ? r.max.toFixed(1) : '-'} ms（${r.n} 回）`);
    lines.push(`届かなかった割合: ${l.totalPct == null ? '-' : l.totalPct.toFixed(1) + '%'}（自分→相手 ${l.outPct == null ? '-' : l.outPct.toFixed(1) + '%'} / 相手→自分 ${l.inPct == null ? '-' : l.inPct.toFixed(1) + '%'}）`);
    lines.push(`1KBテスト(20回/秒×60秒): ${t.done ? '完了 ' + t.lastDuration.toFixed(1) + '秒' : t.running ? '実行中' : '未実行'} / 送信 ${t.sent} 件（${t.bytesSent} バイト） / 受信 ${t.recv} 件 / 重複 ${t.dup} 件`);
    lines.push(`破棄した不正データ: ${this.stats.dropped} 件`);
    lines.push(`画面: ${window.innerWidth}x${window.innerHeight} / ブラウザ: ${(navigator.userAgent || '').slice(0, 120)}`);
    return lines.join('\n');
  }

  async copyResult() {
    const text = this.buildResultText();
    this.el.otResultText.textContent = text;
    const ok = await copyText(text);
    this.lastCopy = { what: 'result', ok, text };
    if (this.toast) this.toast(ok ? '結果をコピーしました' : 'コピーできませんでした。結果欄を長押しで選択してコピーしてください。', 3);
    return ok;
  }

  // ---------- テスト・検証用 ----------
  _installDebug() {
    const self = this;
    window.__wtOnline = {
      get controller() { return self; },
      state: () => self.debugState(),
      result: () => self.buildResultText(),
      rawSend: (channel, data) => self.debugRawSend(channel, data),
      setCircle: (x, y) => self._setSelfCircle(+x, +y, true),
      open: () => self.open(),
      close: () => self.close(),
    };
  }

  debugRawSend(channel, data) {
    const c = this.conns[channel];
    if (!c || !c.open) return false;
    try { c.send(data); return true; } catch { return false; }
  }

  debugState() {
    const t = this.test;
    const r = this._rttSummary();
    const l = this.computeLoss();
    const ctl = this.conns.ctl, fast = this.conns.fast;
    return {
      apiVersion: 1,
      pane: this.pane, phase: this.phase, role: this.role, code: this.code, roomId: this.roomId,
      name: this.name, peerName: this.peerName,
      connected: this.connected,
      myPeerId: this.myPeerId,
      peer: this.peer ? { id: this.peer.id, destroyed: !!this.peer.destroyed, disconnected: !!this.peer.disconnected } : null,
      destroyedPeers: this._destroyedPeers,
      conns: {
        ctl: !!(ctl && ctl.open), fast: !!(fast && fast.open),
        ctlReliable: ctl ? !!ctl.reliable : null, fastReliable: fast ? !!fast.reliable : null,
        ctlLabel: ctl ? ctl.label : null, fastLabel: fast ? fast.label : null,
        ctlOrdered: ctl && ctl.dataChannel ? ctl.dataChannel.ordered : null,
        fastOrdered: fast && fast.dataChannel ? fast.dataChannel.ordered : null,
        fastMaxRetransmits: fast && fast.dataChannel ? fast.dataChannel.maxRetransmits : null,
      },
      pending: this.pending ? { peerId: this.pending.peerId, ctl: !!(this.pending.ctl && this.pending.ctl.open), fast: !!(this.pending.fast && this.pending.fast.open), name: this.pending.name == null ? null : this.pending.name } : null,
      guest: this.guest ? { peerId: this.guest.peerId, name: this.guest.name } : null,
      timers: this.bag.size,
      stats: { dropped: this.stats.dropped, lastDrop: this.stats.lastDrop, dropReasons: { ...this.stats.dropReasons }, rtt: r, loss: l, peerStat: this.peerStat ? { ...this.peerStat } : null },
      connType: this.connType,
      test: {
        running: t.running, done: t.done, sent: t.sent, recv: t.recv, maxSeq: t.recvMax, dup: t.dup, seq: t.seq,
        bytesSent: t.bytesSent, lastDuration: t.lastDuration,
        elapsed: t.running ? +((performance.now() - t.startAt) / 1000).toFixed(1) : (t.done ? t.lastDuration : 0),
      },
      circles: { self: { ...this.circles.self }, peer: { ...this.circles.peer }, moves: this.circles.moves },
      lastAction: this.lastAction, lastCopy: this.lastCopy, lastShare: this.lastShare, lastPeerError: this.lastPeerError || null,
      ui: {
        entryMsg: this.el.entryMsg.textContent, roomMsg: this.el.roomMsg.textContent, roomStatus: this.el.status.textContent,
        code: this.el.code.textContent, connType: this.el.otConnType.textContent,
        rtt: this.el.otRtt.textContent, loss: this.el.otLoss.textContent, lossSub: this.el.otLossSub.textContent,
        burst: this.el.otBurst.textContent, burstSub: this.el.otBurstSub.textContent,
      },
    };
  }
}

export function connTypeLabel(t) {
  if (t === 'direct') return '直接接続（P2P）';
  if (t === 'relay') return '中継（TURN）経由';
  return '確認中…';
}

export function createOnline(opts) {
  const controller = new OnlineController(opts);
  window.__wtOnlineController = controller;
  return controller;
}
