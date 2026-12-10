# my-portal-template

Cloudflare Workers で配信する個人ポータルサイトのテンプレート。**Cloudflare Access(ネットワーク層の認証)** と **Worker 内での JWT 検証(アプリ層の検証)** を組み合わせた多層防御をあらかじめ組み込んである。

/ This is a template for a personal portal on Cloudflare Workers, secured with Cloudflare Access plus in-Worker JWT validation as defense in depth.

## 特長

- **静的アセット配信**（`public/` を Cloudflare Workers Static Assets で配信）
- **多層防御の認証**
  - 第 1 層: Cloudflare Access が未認証リクエストをエッジで遮断
  - 第 2 層: Worker が `Cf-Access-Jwt-Assertion` の JWT を `jose` で検証（Access をすり抜けたリクエストを弾く）
- `assets.run_worker_first: true` で**全リクエスト**に検証を適用（静的ファイルもバイパスされない）
- 秘匿値はリポジトリに含めない（Secrets / `.dev.vars` に分離）

## アーキテクチャ

| 層 | 実体 | 役割 |
| --- | --- | --- |
| 第 1 層 | Cloudflare Access | 未認証を content 到達前に遮断 |
| 第 2 層 | Worker JWT 検証（`src/index.ts`） | 署名付き JWT を検証（`iss` / `aud`） |

## クイックスタート

Node.js はセキュリティ修正版が要る（22.x は 22.24.0 以上、24.x は 24.24.0 以上、26.x 以降は 26.15.0 以上。20.x 以前・23.x・25.x はサポート終了で修正版が出ないため使わない）。推奨版は `.node-version` を参照。

このテンプレートを使って**自分の Cloudflare** にデプロイする完全な手順は
[`docs/deploy-to-your-own-cloudflare.md`](./docs/deploy-to-your-own-cloudflare.md) を参照。概略:

```bash
npm install
npx wrangler login
npx wrangler deploy            # まず一度デプロイして workers.dev URL を確定
# → ダッシュボードで Cloudflare Access を有効化し、AUD / team domain を取得
cp .dev.vars.example .dev.vars # ローカル用の値を記入
echo "https://<team-name>.cloudflareaccess.com" | npx wrangler secret put TEAM_DOMAIN
echo "<production-aud-tag>"                     | npx wrangler secret put POLICY_AUD_PROD
echo "<preview-aud-tag>"                        | npx wrangler secret put POLICY_AUD_PREVIEW
npx wrangler deploy            # Secret 登録後に再デプロイ
```

## ディレクトリ構成

```
public/           静的アセット（index.html / 404.html / styles.css / favicon.svg）
src/index.ts      JWT 検証を行う Worker エントリポイント
wrangler.jsonc    Worker + Static Assets の設定（run_worker_first 等）
.dev.vars.example ローカル設定のテンプレート（実値は .dev.vars に記入）
docs/             セットアップ・デプロイ手順
```

## ドキュメント

- [自分の Cloudflare にデプロイする（ゼロから）](./docs/deploy-to-your-own-cloudflare.md)
- [Access + JWT 検証のセットアップ／値の取得・登録・運用](./docs/cloudflare-access-setup.md)

## セキュリティ上の注意

- `TEAM_DOMAIN` / `POLICY_AUD_PROD` / `POLICY_AUD_PREVIEW` は **Secrets と `.dev.vars`** で管理し、リポジトリにコミットしない。
- `.dev.vars` は `.gitignore` 済み。**実値を含む `.dev.vars` は絶対にコミットしないこと。**
- AUD タグ・チーム名自体は機密ではない（セキュリティは JWT 署名検証で担保される）が、環境識別子として公開リポジトリに載せない運用にしている。

## カスタマイズ

- サイト内容は `public/` を編集。`index.html` の `Your Name` などのプレースホルダを差し替える。
- Worker 名は `wrangler.jsonc` の `name` を変更。
