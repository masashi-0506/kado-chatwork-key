# このフォルダで作業する Claude への指示

- 返事・コミットメッセージは日本語。利用者（まさしさん）は技術に詳しくないので、やさしい日本語で書く。
- これは「稼働人数管理」のスプレッドシートの Apps Script（プロジェクト「v1.4.2」）の、Chatwork の鍵（AI業務通知）の置き場所を直すための控えと試験。サーバーのアプリではないので、自動の入れ替え（GitHub の main → サーバー）の対象ではない。
- 決まったこと（2026-10-14 まさしさん・案2）：鍵を、予約の持ち主 ma44468008 のユーザー プロパティ `WKM_CHATWORK_TOKEN` へ移し、設定の画面（スクリプト プロパティ）の `CHATWORK_TOKEN`・`WKM_CHATWORK_TOKEN` を消す。そのあと静かな時間に AI業務通知の鍵を作り直し、使っているアプリすべてに入れ直す。
- `orig/`：直す前の Apps Script のコード（コード.gs・WKM_TaskAssist.gs）。`src/`：直したもの。`tools/apply_key_fix.py`：元のコードが変わったとき、同じ直しを当て直す道具（`tools/key_section.gs` が終わりに足す節）。
- 試験：`node --test tests/*.test.js`（Node.js 24。追加の部品なし）。
- 入れ方：Claude の打ち込みは Apps Script の画面で効かないので、`osascript -e 'set the clipboard to (read (POSIX file "…") as «class utf8»)'` で「コピー」に入れて（pbcopy は日本語が化けることがある。確かめは `LANG=ja_JP.UTF-8 LC_ALL=ja_JP.UTF-8 pbpaste`）、まさしさんに ⌘A → ⌘V → 保存してもらう。貼る前に、画面のコードの指紋（SHA-256）が `orig/` と同じか確かめる（別の会話も同じファイルを直すことがある）。
- 鍵の関数（コード.gs の終わり）：`WKM_keyStatus`（確認・読むだけ）、`WKM_keyStore`（しまう。`WKM_NEW_CHATWORK_TOKEN` があればそれを使い、必ず消す）、`WKM_keyRemoveShared`（共有の鍵を消す）。しまう・消すは、予約の持ち主 ma44468008 のアカウントでしか動かない。AI業務通知（account_id 11687305）の鍵でなければ、しまわない・消さない。
- 「退職者の入力リマインド」（TRM_ で始まるファイル）には触らない。その鍵は m44468008 のユーザー プロパティ `TRM_AI_TOKEN`（作り直しのときは入れ直しが要る）。
- 鍵・パスワード・社員やスタッフの本当の名前は置かない。置く前に `python3 ~/クロードコード/auto-deploy/tools/scan_secrets.py .` が0件であること。
- 進み具合：2026-10-14 11:43 に前半が済んだ（本番のコード.gs 1124行・SHA-256 の頭 bd1b682ddc789a74、WKM_TaskAssist.gs 302行・6c737dd50f764def。鍵は ma44468008 のユーザー プロパティにあり、設定の画面には無い）。後半（AI業務通知の鍵の作り直し）は日にち待ち。
- 貼り付けの注意：Mac の「コピー」はほかの会話に上書きされることがある。貼ったらすぐ画面の中身の指紋を確かめる。小さな直しは、編集の画面の model に直接1行差し替えて保存するほうが安全。
