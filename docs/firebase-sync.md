# Googleログインによる教材同期の公開設定

本番用プロジェクトは `flashcard-maker-ccd82`。既定の Cloud Firestore は東京（`asia-northeast1`）にある。公開サイトのドメインは `manabitane.jp`。

1. 運用者のFirebaseプロジェクトでウェブアプリを登録する。Google Analyticsは教材同期に不要。
2. Firebase Authenticationのログイン方法でGoogleを有効にする。承認済みドメインに `manabitane.jp` を追加する。
3. Cloud Firestoreの既定データベースを作成する。プロジェクトの保存地域は運用者が決める。
4. このリポジトリの `firestore.rules` を公開する。専用プロジェクトなら、このディレクトリで `firebase deploy --only firestore:rules --project <project-id>` を実行できる。共用プロジェクトの場合は既存ルールを確認し、教材用のルールを統合する。
5. `firebase-config.js` の `null` をウェブアプリのFirebase設定オブジェクトに置き換える。Firebaseコンソールに表示されるウェブ向け設定だけを使う。サービスアカウント鍵やOAuthクライアントシークレットはコミットしない。
6. GitHub Pagesの公開先でGoogleログインを試し、同じアカウントの別ブラウザーに保存・更新・削除が反映されることを確認する。別アカウントから教材が見えないこと、ログイン直後に端末内の教材が送られず、確認後だけ追加されることも確認する。

設定オブジェクトが空の間は同期の操作を表示せず、ブラウザー保存とファイル移行を利用できる。
