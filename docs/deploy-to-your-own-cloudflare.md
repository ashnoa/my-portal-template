# このリポジトリを自分の Cloudflare にデプロイする

このリポジトリを clone / fork した人が、**自分の Cloudflare アカウント**へ同じ構成（Cloudflare Access + Worker の JWT 検証による多層防御）でデプロイするための手順。

Access アプリや AUD がまだ存在しない状態からのセットアップを扱う。既にアプリがある状態での値の取得・登録だけを見たい場合は [cloudflare-access-setup.md](./cloudflare-access-setup.md) を参照。

---

## 前提（初回のみ・アカウント単位）

- Cloudflare アカウント（Workers 無料枠で可）。
- **Zero Trust が有効化**され、チーム名（team name）が設定済みであること。未設定なら Cloudflare ダッシュボード → **Zero Trust** から初回セットアップでチーム名を決める。これが `TEAM_DOMAIN`（`https://<team-name>.cloudflareaccess.com`）になる。
- Zero Trust に**ログイン方法（IdP）**が 1 つ以上設定されていること。何もなければ既定の **One-time PIN（メールに届くコード）**が使える。
- Node.js と npm。Node.js は 2026-12-09 のセキュリティリリースの修正版以降が要る: 22.x は 22.24.0 以上、24.x は 24.24.0 以上、26.x 以降は 26.15.0 以上。20.x 以前・23.x・25.x はサポート終了で修正版が出ないため使わない。推奨版は `.node-version` に書いてある（`n auto` などで切り替えられる）。

---

## 手順

### 1. clone して依存をインストール

```bash
git clone <this-repo-url>
cd my-portal-template
npm install
```

### 2. Cloudflare にログイン

```bash
npx wrangler login
```

### 3. （任意）Worker 名を変更

`wrangler.jsonc` の `name`（既定 `my-portal`）は workers.dev の URL に使われる。変更する場合はここを編集する。workers.dev のサブドメインはアカウントごとに固有なので、`my-portal` のままでも他人と衝突はしない。

### 4. まず一度デプロイして URL を確定させる

Access アプリは「保護対象の URL」を指定して作るため、先に Worker をデプロイして URL を発行する。

```bash
npx wrangler deploy
```

- 発行される URL: `https://<name>.<あなたのサブドメイン>.workers.dev`
- この時点では Secret 未設定のため、Worker は全リクエストに **403** を返す（JWT 検証が fail-closed で働いている正常な状態）。次のステップで Access と Secret を設定すると使えるようになる。

### 5. Cloudflare Access を有効化する

本サイトは **本番 URL** と **Preview URL** をそれぞれ Access で保護し、各々の AUD を Worker で許可する構成（`src/index.ts` の `audience: [POLICY_AUD_PROD, POLICY_AUD_PREVIEW]`）。

**推奨: ワンクリック有効化**
1. Cloudflare ダッシュボード → **Workers & Pages** → 対象の Worker を選択。
2. **Settings → Domains & Routes** を開く。
3. **workers.dev** の行で **Enable Cloudflare Access** をクリック（本番 URL 用の Access アプリが自動作成される）。
4. **Preview URLs** の行でも **Enable Cloudflare Access** をクリック（アカウント共通の「Cloudflare Workers Preview URLs」ポリシーが使われる）。
5. **Manage Cloudflare Access** から、アクセスを許可するメールアドレスを設定する。

> Preview URL の保護を省くと、Preview URL には JWT が付かず Worker が 403 を返して使えなくなる（安全側だが不便）。Preview を使うなら 4 も実施する。

**代替: 手動で Self-hosted アプリを作成**
ワンクリックを使わない場合は、Zero Trust → **Access controls → Applications → Create new application → Self-hosted and private → Add public hostname** で、本番 URL と Preview URL（ワイルドカード可）それぞれにアプリを作り、**Allow ポリシー**で自分のメールを許可する。詳細は公式手順を参照（下記リンク）。

### 6. 設定値を取得する

| 変数 | 値 | 取得場所 |
| --- | --- | --- |
| `TEAM_DOMAIN` | `https://<team-name>.cloudflareaccess.com` | Zero Trust ダッシュボードのチーム名（`https://` を必ず付ける） |
| `POLICY_AUD_PROD` | 64 桁 hex | Zero Trust → Access → Applications → **本番 URL のアプリ** → Configure → Additional settings → **Application Audience (AUD) Tag** |
| `POLICY_AUD_PREVIEW` | 64 桁 hex | 同上で **Preview URLs のアプリ**の AUD Tag |

> 本番のみ Access を有効化して Preview を使わない場合は、`POLICY_AUD_PREVIEW` に本番と同じ AUD を入れてよい（`audience` 配列に重複があっても問題ない）。

### 7. Secret を登録する

`.dev.vars` と本番 Secret の両方に同じ値を設定する。

ローカル（`wrangler dev` 用、`.gitignore` 済み）:
```bash
cp .dev.vars.example .dev.vars
# .dev.vars を開いて実値を記入
```

本番 Secret:
```bash
echo "https://<team-name>.cloudflareaccess.com" | npx wrangler secret put TEAM_DOMAIN
echo "<production-aud-tag>"                     | npx wrangler secret put POLICY_AUD_PROD
echo "<preview-aud-tag>"                        | npx wrangler secret put POLICY_AUD_PREVIEW
```

### 8. 再デプロイ

```bash
npx wrangler deploy
```

### 9. 動作確認

- 本番 URL にブラウザでアクセス → Access のログインを経て表示されること。
- 未認証の直リクエストが遮断されること:
  ```bash
  curl -sSI "https://<name>.<あなたのサブドメイン>.workers.dev/" | grep -iE "^HTTP/|^location:"
  # 期待: HTTP/2 302 と location: https://<team-name>.cloudflareaccess.com/cdn-cgi/access/login/...
  ```
- 詳細な検証手順（第 1 層 302 / 第 2 層 403 / `wrangler tail`）は [cloudflare-access-setup.md](./cloudflare-access-setup.md#動作確認) を参照。

---

## つまずきやすい点

- **Zero Trust 未有効化**: 手順の前提。チーム名を決めるまで `TEAM_DOMAIN` が存在しない。
- **デプロイ前に Access アプリは作れない**: 保護対象 URL が必要なので「デプロイ → Access 有効化 → Secret → 再デプロイ」の順で行う。
- **Secret 未登録でデプロイ**: `audience`/`issuer` が空になり全リクエスト 403。必ず Secret 登録後に本番利用する。
- **AUD はアプリごとに異なる**: 本番と Preview で別アプリなら別 AUD。取り違えると検証に失敗する。

---

## 参考（公式ドキュメント）

- One-click Access for Workers（有効化の導線）: https://developers.cloudflare.com/changelog/post/2025-10-03-one-click-access-for-workers/
- Preview URL 用の共通 Access ポリシー: https://developers.cloudflare.com/changelog/post/2025-12-03-reusable-access-policies/
- Self-hosted Access アプリの作成: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/
- Access JWT の検証（Workers 例・AUD/Team domain の場所）: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/#cloudflare-workers-example
- Worker を静的アセットより先に実行する: https://developers.cloudflare.com/workers/static-assets/binding/
