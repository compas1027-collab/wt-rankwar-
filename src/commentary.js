// ===== 実況テキスト（#topbar の下に1行・約3秒表示） =====
// 場面は8種類。場面ごとに3種類以上の文を持ち、同じ文を続けて出さない。
// 重なったときは重要度（priority）の高い方を優先し、表示中の方が重要なら新しい方は見送る。
// 敵の位置は書かない・文は25文字以内・原作のセリフは使わない。
export const COMMENTARY_SHOW_SEC = 3.0;
export const COMMENTARY_MAX_CHARS = 25;

export const COMMENTARY_SCENES = {
  match_start: {
    priority: 20, label: '試合開始',
    lines: [
      '両チームが位置につきました。試合開始！',
      'B級ランク戦、開幕です！',
      '運命の一戦が始まります！',
      'さあ、試合開始！注目の一戦です',
    ],
  },
  // 3〜4チーム戦用の開始・接敵（{n} はチーム数。25文字以内）
  match_start_multi: {
    priority: 20, label: '試合開始（多チーム）',
    lines: [
      '{n}チームが位置につきました。試合開始！',
      'B級ランク戦、{n}チームで開幕！',
      '{n}チームによる乱戦が始まります！',
      'さあ、{n}チームでの試合開始！',
    ],
  },
  first_contact: {
    priority: 40, label: '最初の接敵',
    lines: [
      '最初の接敵です！両チームが動きました',
      '敵影を確認！ここからが勝負です',
      '接触！緊張の立ち上がりです',
      '先手を取るのはどちらか！',
    ],
  },
  first_contact_multi: {
    priority: 40, label: '最初の接敵（多チーム）',
    lines: [
      '最初の接敵！各チームが動きました',
      '敵影を確認！乱戦の幕開けです',
      '接触！{n}チームが入り乱れます',
      '先手を取るのはどのチームか！',
    ],
  },
  first_kill: {
    priority: 50, label: '最初の撃破',
    lines: [
      '{name}、先制の撃破！',
      '最初の撃破は{name}！',
      '{name}が先にベイルアウトを奪う！',
      '先手必勝、{name}の一撃！',
    ],
  },
  second_kill: {
    priority: 60, label: '同じ人の2人目の撃破',
    lines: [
      '{name}、これで2人目！',
      '{name}が連続撃破！勢いに乗る',
      '止まらない！{name}が2人目の撃破',
      '{name}、二つ目の撃破を奪う！',
    ],
  },
  last_one: {
    priority: 70, label: '残り1人',
    lines: [
      '{team}、残り1人となりました！',
      '{team}、あと1人！追い込まれる',
      '{team}は残り1人、正念場です！',
      'ここからだ！{team}は残り1人',
    ],
  },
  comeback: {
    priority: 80, label: '逆転',
    lines: [
      '{team}が逆転！流れが変わる',
      '逆転！{team}が前に出た！',
      '{team}、逆転に成功しました！',
      '形勢逆転！{team}のペースです',
    ],
  },
  thirty_left: {
    priority: 30, label: '残り30秒',
    lines: [
      '残り30秒！決着はまだか',
      '残り30秒、最後の攻防へ',
      'あと30秒！全員が動きます',
      '残り30秒を切りました！',
    ],
  },
  // 建物の崩壊（市街地の1〜2階建て）。名前は倒された人（{name}）
  collapse: {
    priority: 45, label: '建物の崩壊',
    lines: [
      '建物が崩壊！砂煙が上がる',
      '激しい音を立てて建物が崩れた！',
      '建物が崩れ落ちた！',
      '崩壊！瓦礫の山と化した',
    ],
  },
  collapse_kill: {
    priority: 65, label: '崩壊によるベイルアウト',
    lines: [
      '{name}、崩壊に巻き込まれた！',
      '建物の崩壊で{name}がベイルアウト！',
      '{name}、瓦礫の下敷きに！',
      '崩壊が{name}を飲み込んだ！',
    ],
  },
  match_end: {
    priority: 100, label: '試合終了',
    lines: [
      '{winner}！試合終了',
      '試合終了！{winner}！',
      '決着！{winner}です！',
      'ここまで！{winner}、見事です',
    ],
  },
};

function fmt(line, vars) {
  return line.replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? String(vars[k]) : ''));
}

export class Commentary {
  constructor() {
    this.el = null; this.textEl = null;
    this.t = 0;              // 残り表示時間（秒）
    this.cur = null;         // 表示中の場面キー
    this.curPriority = 0;
    this.lastText = {};      // 場面ごとの直近の文
    this.shownCount = 0;
    this.history = [];       // 検証用（直近の表示履歴）
  }

  bind(el, textEl) { this.el = el; this.textEl = textEl; }

  hide() { if (this.el) this.el.classList.remove('show'); }

  reset() {
    this.t = 0; this.cur = null; this.curPriority = 0;
    if (this.textEl) this.textEl.textContent = '';
    if (this.el) { this.el.classList.remove('show'); delete this.el.dataset.scene; }
  }

  clear() { this.reset(); }

  // 1行表示する。表示中の方が重要なら見送り（false）。
  say(sceneKey, vars = null) {
    const sc = COMMENTARY_SCENES[sceneKey];
    if (!sc) return false;
    if (this.t > 0 && sc.priority < this.curPriority) return false;
    // 同じ文を続けて出さない（場面ごとの直近の文を除外）
    const all = sc.lines.map(l => fmt(l, vars));
    let pool = all.filter(s => s !== this.lastText[sceneKey]);
    if (!pool.length) pool = all;
    let line = pool[Math.floor(Math.random() * pool.length)];
    if (line.length > COMMENTARY_MAX_CHARS) {
      // 25文字を超える文は出さない（テンプレートが短いので通常は起きない）
      line = all.find(s => s.length <= COMMENTARY_MAX_CHARS);
      if (!line) return false;
    }
    this.lastText[sceneKey] = line;
    this.cur = sceneKey; this.curPriority = sc.priority; this.t = COMMENTARY_SHOW_SEC;
    this.shownCount++; this.history.push({ scene: sceneKey, text: line, len: line.length, priority: sc.priority });
    if (this.history.length > 60) this.history.shift();
    if (this.textEl) this.textEl.textContent = line;
    if (this.el) { this.el.classList.add('show'); this.el.dataset.scene = sceneKey; }
    return true;
  }

  // dt は描画フレームの経過秒。ポーズ中は呼ばれないのでタイマーも止まる。
  update(dt) {
    if (this.t > 0) {
      this.t -= dt;
      if (this.t <= 0) { this.t = 0; this.cur = null; this.curPriority = 0; this.hide(); }
    }
  }
}
