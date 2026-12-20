# TOWER OPS 3D — 羽田空港 リアル3D航空管制ゲーム

羽田空港（RJTT：A滑走路 `34L/16R` ・ C滑走路 `34R/16L` ・ 第1/第2ターミナル ・ 新管制塔）をモチーフにした、**3D管制塔ビュー × リアル英語航空無線**の航空管制（ATC）ゲームです。
ゲート出発（プッシュバック）から離着陸・スポット到着までの一連の空港運用を、落ち着いたペースで楽しめます。

## 主な特徴

- **羽田モチーフの 3D 空港シーン（Three.js）**
  - 西側 **A滑走路 (`34L/16R`)** と東側 **C滑走路 (`34R/16L`)** の2本平行滑走路。
  - 中央に **第1ターミナル（T1・JAL側）・第2ターミナル（T2・ANA側）・新管制塔** を配置。
  - 各スポット（Gate 11〜13 / 51〜53）に**ボーディングブリッジ（搭乗橋）・タラップ車・トーイングカー・スポット番号ペイント・エプロン照明**を設置。
  - 時間帯切替（**夕暮れ / 夜間 / 昼間**）とカメラ切替（**俯瞰 / タワー視点 / 機体追従**）。
- **リアル航空無線（Web Speech API + Web Audio API）**
  - グラウンド管制（プッシュバック・スポットイン）からタワー管制（離着陸・ゴーアラウンド）まで、英語ATCフレーズをフォネティック読み上げで再生。
  - 発話前後の PTT クリック音・VHF スケルチノイズ・緊急アラームを Web Audio API で合成。
  - 日本語訳 ON/OFF 切替付きの無線通信ログを搭載。
- **ゲート出発〜離着陸〜ゲート到着のフルサイクル**
  - **出発機**: ゲート駐機 → `PUSHBACK` でバック＆誘導路タキシング → 滑走路待機 → `LINE UP & WAIT` / `CLEARED FOR TAKEOFF`。
  - **着陸機**: ゆったり進入 → `CLEARED TO LAND` → 滑走路離脱 → `TAXI TO GATE` で空きスポットへ到着。
  - **後方乱気流（Wake Turbulence）・風向き変化＆ランウェイチェンジ・MAYDAY 緊急着陸** にも対応。

## 操作方法

1. 3D画面上の機体タグ、または右側の「FLIGHT STRIPS」から機体を選択。
2. 右上の「ATC COMMAND」ボタン（またはキーボードの `1` / `2` / `3`）で管制指示を送信。
3. 3D画面はドラッグでカメラ回転、マウスホイールでズーム可能（俯瞰モード時）。

## GitHub Pages での公開手順

ビルド不要の静的構成（ES Modules + CDN）のため、そのまま GitHub Pages で公開できます。

1. GitHub で新しいリポジトリを作成（例：`tower-ops-3d`）。
2. このフォルダの中身をリポジトリにプッシュ：
   ```bash
   git init
   git add .
   git commit -m "Initial commit: TOWER OPS 3D"
   git branch -M main
   git remote add origin https://github.com/<ユーザー名>/tower-ops-3d.git
   git push -u origin main
   ```
3. GitHub リポジトリの **Settings → Pages → Build and deployment** で、Source を `Deploy from a branch`、Branch を `main` / `/ (root)` に設定して保存。
4. 数十秒後に `https://<ユーザー名>.github.io/tower-ops-3d/` でプレイ可能になります。
