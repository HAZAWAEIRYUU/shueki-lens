# 収益レンズ (shueki-lens)

note販売者向けの売上・読者データ自動記録&分析Chrome拡張(レンズシリーズ4本目)。

noteのダッシュボードやプロフィールを開くだけで、フォロワー数・記事別ビュー/コメント/スキを日次スナップショットとしてローカル(chrome.storage.local)に記録する。外部送信はしない。

事業計画: `C:\Users\hazaw\shueki-lens-plan.md`

## 開発状況

- [x] Phase 1: 雛形 + 収集PoC(collector.js) + 簡易UI(popup)
  - [x] note実画面でのセレクタ検証(2026-07-09、ログイン状態で実施)
    - ダッシュボード集計タイル(全体ビュー/コメント/スキ+期間タブ) ✓
    - フォロワー数+所有者判定(自分/他人/学習済み不一致の3ケース) ✓
    - 記事別テーブルはヘッダ構造のみ確認。**データ行は記事0件のため未検証** → 初記事投稿後に要確認
- [x] Phase 2(開発分): SVG推移グラフ(フォロワー・全体ビュー) / 7日トライアル→ペイウォールの課金配線
  - [ ] ExtensionPayでの拡張登録(extensionpay.com、要オーナー作業)→ `lib/pro.js` の `EXT_ID` 差し替え
  - [ ] 売上収集: 売上管理は `/dashboard/salesmanage`(**パスワード再確認ガード付き**)。実売上発生後に、ユーザーが解錠した状態でDOM検証してから実装する
- [ ] Phase 3: ストア公開
- [ ] Phase 4: 週次運営サイクル

## 構成

| ファイル | 役割 | 出自 |
|---|---|---|
| `collector.js` | note.comでのデータ収集(content script)。見出しテキスト/URL構造ベースの検出でクラス名変更に耐える設計 | 新規 |
| `popup.html/js/css` | 記録一覧・CSVダウンロード(PoC版UI) | 新規(CSV部は抽出レンズ由来) |
| `background.js` | Pro判定・決済ページ起動 | 抽出レンズから移植 |
| `lib/pro.js` | ExtensionPay連携(EXT_IDはPhase 2で登録・差し替え) | 抽出レンズから移植 |
| `lib/ExtPay.js` `lib/ExtPay.esm.js` | ExtensionPay SDK | 抽出レンズから移植 |
| `lib/shared.js` | メッセージ定数 | 抽出レンズから移植 |

## 動作確認

1. `chrome://extensions` → デベロッパーモード → 「パッケージ化されていない拡張機能を読み込む」でこのフォルダを指定
2. note.com にログインしてダッシュボード(アクセス状況)を開く
3. 右下に「本日のデータを記録しました」トーストが出て、コンソールに `[収益レンズ] スナップショット保存:` が出ればOK
4. 拡張アイコンのポップアップで記録一覧とCSVダウンロードを確認

Pro扱いテスト: DevToolsで `chrome.storage.local.set({devPro:true})`

## 制約(変更禁止)

- データ取得は「ログイン中のユーザー自身が画面上で見られる情報」のローカル保存のみ。外部送信・他人のデータ取得・自動操作は実装しない
- 権限は最小限(storage + note.com content script + extensionpay.com)
