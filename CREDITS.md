# CREDITS — 外部素材とライセンス

このプロジェクトは外部の素材（テクスチャ・樹木メッシュ）を同梱しています。
いずれも改変・再配布・Web公開が許可されたライセンスのものです。
素材が読み込めない場合（オフライン等）は、従来の手続き生成のテクスチャ・形状でそのまま遊べます。

## PBR テクスチャ（ambientCG — CC0 1.0）

配布元: ambientCG — https://ambientcg.com/ ／ ライセンス: CC0 1.0 Universal (Public Domain)
https://docs.ambientcg.com/license/

1K-JPG 版を 1024px 以下の JPEG に再圧縮して `assets/tex/` に同梱（色・法線は NormalGL・粗さ）。

| ファイル | 素材名 | 作者 | 出典 URL | ライセンス | 使い方 |
|---|---|---|---|---|---|
| `assets/tex/asphalt_color.jpg` / `asphalt_normal.jpg` / `asphalt_rough.jpg` | Asphalt 024 A | ambientCG (Lennart Demes) | https://ambientcg.com/view?id=Asphalt024A | CC0 1.0 | 道路のアスファルト |
| `assets/tex/concrete_color.jpg` / `concrete_normal.jpg` / `concrete_rough.jpg` | Concrete 034 | ambientCG (Lennart Demes) | https://ambientcg.com/view?id=Concrete034 | CC0 1.0 | コンクリート外壁・屋上 |
| `assets/tex/brick_color.jpg` / `brick_normal.jpg` / `brick_rough.jpg` | Bricks 026 | ambientCG (Lennart Demes) | https://ambientcg.com/view?id=Bricks026 | CC0 1.0 | 店舗系ビルの外壁 |
| `assets/tex/paving_color.jpg` / `paving_normal.jpg` / `paving_rough.jpg` | Paving Stones 128 | ambientCG (Lennart Demes) | https://ambientcg.com/view?id=PavingStones128 | CC0 1.0 | 歩道の舗装 |
| `assets/tex/bark_color.jpg` / `bark_normal.jpg` / `bark_rough.jpg` | Bark 002 | ambientCG (Lennart Demes) | https://ambientcg.com/view?id=Bark002 | CC0 1.0 | 街路樹の幹・枝 |
| `assets/tex/leaf.png` | Leaf 001 | ambientCG (Lennart Demes) | https://ambientcg.com/view?id=Leaf001 | CC0 1.0 | 街路樹の葉（Color と Opacity を合成して 1 枚の透過 PNG に加工） |
| `assets/tex/leaf_cluster.png` | Leaf 001（加工） | ambientCG (Lennart Demes) | https://ambientcg.com/view?id=Leaf001 | CC0 1.0 | 街路樹の枝葉クラスター透過テクスチャ（`leaf.png` の単葉を縮小・回転・色調変更して枝に多数並べ、1枚に合成した二次加工物。近景・中景の葉カードに貼り、葉を密に見せる） |
| `assets/tex/grass_color.jpg` / `grass_normal.jpg` / `grass_rough.jpg` | Grass 004 | ambientCG (Lennart Demes) | https://ambientcg.com/view?id=Grass004 | CC0 1.0 | 河川敷の芝生・土手の法面 |

## 樹木メッシュ・遠景スプライト（@dgreenheck/ez-tree — MIT）

- 素材名: **ez-tree**（Preset: Oak Small, seed 30895 を葉の量のみ調整）
- 作者: Daniel Greenheck (@dgreenheck)
- URL: https://github.com/dgreenheck/ez-tree
- ライセンス: MIT License

ez-tree のジェネレータで生成した樹木の枝・葉のメッシュを、LOD 用に間引いて
`assets/trees/tree_oak.json` に静的データとして書き出して同梱しています
（近景 約3,400三角形 / 中景 約980三角形 / 遠景は 2枚の直交ビルボード=4三角形）。
遠景用の `assets/trees/tree_far.png` は、同じ樹木を 2 方向から正射影で描画して焼いたものです。

```
MIT License

Copyright (c) 2024 Daniel Greenheck

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## その他のコード

- Three.js r160 — MIT License（`vendor/three.module.js` に同梱済み・変更なし）

## 通信ライブラリ（PeerJS 1.5.5 — MIT）

- 配布元: PeerJS — https://peerjs.com/ ／ npm: https://www.npmjs.com/package/peerjs
- 作者: Michelle Bu, Eric Zhang
- URL: https://github.com/peers/peerjs
- ライセンス: MIT License

オンライン（テスト）の部屋コード接続に、配布ファイル `dist/peerjs.min.js`（1.5.5）を
`vendor/peerjs.min.js` として同梱しています（末尾のソースマップ行だけ削除、それ以外は変更なし）。
タイトルの「オンライン（テスト）」を押した時だけ読み込みます。

```
Copyright (c) 2015 Michelle Bu and Eric Zhang, http://peerjs.com

(The MIT License)

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```
