// ===== オンライン（テスト）接続設定（ここ1か所にまとめる） =====
// 通信の仲介（シグナリング）と ICE サーバー（経路の探査・中継）の設定は、すべてこのファイル。
// あとで中継（TURN）を足すときは TURN_SERVERS / ONLINE_CONFIG.iceServers に追記するだけでよい。
// 注意: パスワード・APIキー・固定のIPアドレスなどはここにもリポジトリにも書かない。

export const ONLINE_CONFIG = {
  // --- 仲介（PeerJS の無料クラウドサーバー）---
  // PeerJS 公式クラウドの既定値。自前の PeerServer に替えるときは host / port / path / key を差し替える。
  peerServer: {
    host: '0.peerjs.com',
    port: 443,
    path: '/',
    secure: true,
    key: 'peerjs',
    debug: 0,
  },

  // --- 中継（TURN）: まだ使わない ---
  // PeerJS の無料クラウドでつながらない回線（携帯キャリアの NAT 越えなど）向けに、
  // あとで TURN を足せるように配列にしておく。追加するときは下に { urls, username, credential } を入れる。
  // 例: { urls: 'turn:turn.example.net:3478', username: '<利用者ごとの名前>', credential: '<利用者ごとの値>' }
  // ※ 認証情報はこのファイルに書かず、実行時に window.__WT_ONLINE_TURN などから渡す（下の buildIceServers を参照）。
  turnServers: [],

  // --- 経路の探査（STUN）---
  stunServers: [
    { urls: 'stun:stun.l.google.com:19302' },
  ],

  // --- 部屋 ---
  roomPrefix: 'wtrw1',                 // 部屋ID = roomPrefix + 6文字コード（英数字のみ）
  codeLength: 6,
  // まぎらわしい文字（0/O・1/I・L）を除いた32文字。コード生成も入力チェックもこの文字だけを使う
  codeAlphabet: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
  maxPlayers: 2,                       // 今回はホスト＋ゲスト1人まで（3人目は「満員」）

  // --- 待ち時間 ---
  connectTimeoutMs: 20000,             // コード入力から20秒つながらなければ理由を出してやり直し
  hostHelloTimeoutMs: 20000,           // ホスト側: 接続だけ来て挨拶が来ない相手は20秒で切る
  pingIntervalMs: 500,                 // 往復遅れ（ping/pong）を測る間隔
  connTypeIntervalMs: 2000,            // 直接接続か中継かの判定を更新する間隔

  // --- 試合を想定した通信テスト ---
  burst: {
    intervalMs: 50,                    // 毎秒20回
    durationMs: 60000,                 // 60秒
    packetBytes: 1024,                 // 1回1KB（JSON文字列の長さをちょうど1024バイトにする）
    totalPackets: 1200,                // 20回/秒 × 60秒
  },

  // --- 受け取るデータの上限（これを超えたら捨てる）---
  maxMessageLength: {
    ctl: 2048,                         // 確実に届ける用（制御・ping など）
    fast: 1024,                        // 遅れたら捨ててよい用（丸の位置・1KBパケット・その返事）
  },
};

// 実行時に外から足せる TURN（リポジトリに認証情報を書かないため）。
// 例: window.__WT_ONLINE_TURN = [{ urls: 'turn:...', username: '...', credential: '...' }]
function runtimeTurnServers() {
  try {
    const extra = globalThis.__WT_ONLINE_TURN;
    if (!Array.isArray(extra)) return [];
    return extra.filter((s) => s && typeof s.urls === 'string' && /^turns?:/.test(s.urls));
  } catch { return []; }
}

export function buildIceServers() {
  return [
    ...ONLINE_CONFIG.stunServers,
    ...ONLINE_CONFIG.turnServers,
    ...runtimeTurnServers(),
  ];
}

// PeerJS の Peer コンストラクタに渡すオプション（1か所で組み立てる）
export function makePeerOptions() {
  const ps = ONLINE_CONFIG.peerServer;
  return {
    host: ps.host,
    port: ps.port,
    path: ps.path,
    secure: ps.secure,
    key: ps.key,
    debug: ps.debug,
    referrerPolicy: 'no-referrer',
    config: { iceServers: buildIceServers() },
  };
}
