# Cloudflare Access + JWT 検証 セットアップ手順

このサイトは Cloudflare Workers（静的アセット + Worker）で配信し、以下の 2 層で保護している。

> このリポジトリを clone/fork して**自分の Cloudflare にゼロから**デプロイする場合（Access アプリの作成を含む）は [deploy-to-your-own-cloudflare.md](./deploy-to-your-own-cloudflare.md) を参照。本ドキュメントは Access アプリが既にある前提で、値の取得・登録・運用を扱う。

| 層 | 実体 | 役割 |
| --- | --- | --- |
| 第 1 層 | Cloudflare Access（ネットワーク層） | 未認証リクエストを content 到達前に遮断（ログインへリダイレクト） |
| 第 2 層 | Worker の JWT 検証（`src/index.ts`） | Access をすり抜けて Worker に届いたリクエストを、署名付き JWT で検証して弾く（多層防御） |

`assets.run_worker_first: true` により、静的ファイルを含む**全リクエスト**で Worker が先に実行され、JWT 検証を通過したものだけが `env.ASSETS` から配信される。

参考（公式）:
- One-click Access for Workers: https://developers.cloudflare.com/changelog/post/2025-10-03-one-click-access-for-workers/
- Access JWT の検証（Workers 例）: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/#cloudflare-workers-example
- Worker を静的アセットより先に実行する: https://developers.cloudflare.com/workers/static-assets/binding/

---

## 必要な設定値と取得場所

いずれも「機密」ではない（セキュリティは JWT の署名検証で担保される）が、公開リポジトリに環境識別子を載せたくないため **Secrets / `.dev.vars`** で管理し、コミットには含めない。

| 変数名 | 値の形式 | 取得場所 |
| --- | --- | --- |
| `TEAM_DOMAIN` | `https://<team-name>.cloudflareaccess.com` | Zero Trust ダッシュボード → **Settings → Custom Pages**（または左上のチーム名）で `<team-name>` を確認。**必ず `https://` を付ける**（JWT の `iss` 照合と JWKS 取得 URL に使うため） |
| `POLICY_AUD_PROD` | 64 桁の hex 文字列 | Zero Trust → **Access → Applications** → **本番用アプリ**（`my-portal.<team>.workers.dev` を保護しているもの）→ **Configure → Additional settings → Application Audience (AUD) Tag** |
| `POLICY_AUD_PREVIEW` | 64 桁の hex 文字列 | 同上で **プレビュー用アプリ**（`*-my-portal.<team>.workers.dev` 等の Preview URL を保護しているもの）の AUD Tag |

> AUD Tag は Access アプリごとに異なる。本サイトは本番 / プレビューで別アプリ・別 AUD を運用しているため 2 つ登録し、Worker 側は両方を許可する（`src/index.ts` の `audience: [POLICY_AUD_PROD, POLICY_AUD_PREVIEW]`）。
>
> JWKS（公開鍵）は `TEAM_DOMAIN` から `https://<team-name>.cloudflareaccess.com/cdn-cgi/access/certs` を Worker が自動取得するため、手動設定は不要。

---

## ローカル開発（`wrangler dev`）

ローカルには前段の Access が存在しないため、値は `.dev.vars`（`.gitignore` 済み・コミットされない）で供給する。

1. テンプレートを複製する。
   ```bash
   cp .dev.vars.example .dev.vars
   ```
2. `.dev.vars` を開き、上表で取得した実値を記入する（`TEAM_DOMAIN` は `https://` 付き）。
   ```
   TEAM_DOMAIN="https://<team-name>.cloudflareaccess.com"
   POLICY_AUD_PROD="<production-aud-tag>"
   POLICY_AUD_PREVIEW="<preview-aud-tag>"
   ```
3. 起動して動作を確認する。
   ```bash
   npx wrangler dev
   ```
   ローカルでは JWT ヘッダが付かないため、`GET /` は **403（Missing required Cloudflare Access JWT）** を返すのが正常（fail-closed で第 2 層が機能している証拠）。

---

## 本番デプロイ

### 1. Secrets を登録する

`.dev.vars` と同じ値を Cloudflare 側の Secret として登録する（暗号化されリポジトリには残らない）。stdin から流し込む例:

```bash
echo "https://<team-name>.cloudflareaccess.com" | npx wrangler secret put TEAM_DOMAIN
echo "<production-aud-tag>"                     | npx wrangler secret put POLICY_AUD_PROD
echo "<preview-aud-tag>"                        | npx wrangler secret put POLICY_AUD_PREVIEW
```

> `echo ... |` はシェル履歴に残る。気になる場合は行頭に半角スペースを入れる（zsh の `HIST_IGNORE_SPACE` 有効時）か、対話式の `npx wrangler secret put <NAME>` を使ってプロンプトに貼り付ける。

登録確認:

```bash
npx wrangler secret list
# TEAM_DOMAIN / POLICY_AUD_PROD / POLICY_AUD_PREVIEW が並べば OK
```

> Secret 未登録のままデプロイすると `audience` / `issuer` が空になり、**全リクエストが 403** になる。必ずデプロイ前に登録する。

### 2. デプロイする

```bash
npx wrangler deploy
```

---

## 動作確認

### 第 1 層（Access）: 未認証は content に届かない

```bash
curl -sSI "https://my-portal.<team-name>.workers.dev/" | grep -iE "^HTTP/|^location:"
```

期待値: `HTTP/2 302` と `location: https://<team-name>.cloudflareaccess.com/cdn-cgi/access/login/...`。
未認証リクエストが Worker に到達する前に Access のログインへリダイレクトされている。

### 第 2 層（Worker JWT 検証）: バイパス時の 403

Access が両 URL の前段に立っているため、**通常は JWT なしのリクエストが Worker まで到達せず、外部から 403 を直接観測することはできない**（＝多層防御が正しく積み上がっている状態）。第 2 層の確認手段:

- ローカル `wrangler dev` でトークンなし → 403（上記「ローカル開発」参照）。
- 本番のライブログを監視: `npx wrangler tail --format pretty`。正常時は Access を通過した 200 のみ。JWT なしのリクエストが Worker に到達した場合のみ 403 が記録される（バイパス検知になる）。
- どうしても本番で 403 を実証したい場合は、対象 Access アプリに一時的に **Bypass ポリシー**を追加して素通しさせ、`curl` で 403 を確認したうえで**必ず Bypass を削除**する。

---

## 関連ファイル

| ファイル | 役割 | コミット |
| --- | --- | --- |
| `src/index.ts` | JWT 検証を行う Worker エントリポイント | ✅ |
| `wrangler.jsonc` | `main` / `assets.binding` / `run_worker_first` の設定 | ✅（値は含まない） |
| `.dev.vars.example` | ローカル設定のテンプレート | ✅（プレースホルダのみ） |
| `.dev.vars` | ローカル用の実値 | ❌ `.gitignore` で除外 |
| Cloudflare Secrets | 本番用の実値 | ❌ Cloudflare 側に暗号化保存 |
