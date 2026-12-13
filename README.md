# B級ランク戦 3on3 — Three.js TPS

『ワールドトリガー』のB級ランク戦（3on3）を題材にした、Three.js 製の本格3D TPS です。
ビルド不要の静的サイトなので、フォルダをそのままサーブすれば動きます。

## 起動

ローカルで動かす（推奨）:

    python3 -m http.server 8000
    # http://localhost:8000/ を開く

`file://` では ES Module が読めないため、必ず HTTP 経由で開いてください。

## 操作（横画面）

- 左スティック: 移動（深く倒すと走り）／ダッシュボタン
- 右側ドラッグ: 視点（慣性あり、設定で感度変更）
- 攻撃: 射撃は長押しで連射、近接は3段コンボ
- シールド長押し / LOCK / MAIN・SUB切替 / OPT / ジャンプ
- PC: WASD・マウス・左クリック・Shift・Space・Q・E・R・C・M

## 構成

- `index.html` … 画面UI・importmap（Three.js の参照はここ1か所）
- `css/style.css`
- `src/config.js` … 武器10種・オプション4種・部隊プリセット・ルール
- `src/city.js` … 市街地28棟・ビル内部・階段・破壊システム
- `src/actor.js` … 人型モデル・アニメーション
- `src/weapons.js` … 弾・爆発・斬撃・破壊判定
- `src/ai.js` … 敵CPU
- `src/game.js` … 試合進行・スコア・カメラ
- `src/ui.js` … HUD・タッチ操作・設定
- `src/audio.js` … Web Audio 合成音
- `src/main.js` … 起動・テスト用 `window.__wt`
- `vendor/three.module.js` … three.js r160（同梱）

## ルール

3on3・3分・撃破1点・全滅で生存点+2・時間切れは生存点なし。
