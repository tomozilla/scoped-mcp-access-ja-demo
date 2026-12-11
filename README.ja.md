# scoped-mcp-access-ja-demo

[English](README.md) | 日本語

**MCP で Supabase につないだ AI ツールが、どこまで届くか。そして自分でどう絞るか**を試した、小さな学習用のデモです。

- **届く範囲**：ふだんのログイン（OAuth）での接続は、**許可した組織の全プロジェクト**に届きました（私の場合3つ、ふだん使っている実際のプロジェクトを含む）。URL の `project_ref` が絞るのは道具で、鍵ではありません。
- **確認（elicitation）の検証**（`sql/`）：3行だけの使い捨ての表に、MCP の `execute_sql` で8つの命令を1つずつ送りました。削除・条件なしの更新・TRUNCATE・DROP・`select 1;` のうしろに隠した DROP には確認が出ました。**`DO` ブロックの中で文字列から組み立てた TRUNCATE は、確認なしで実行され、表が空になりました。**
- **AI接続の棚卸し表**（`app/` は英語の画面、`ja/app/` は日本語の画面）：AIの接続を1行ずつ書き、認証のしかたと MCP の URL から、届く範囲・書き込み・確認・期限を判定し、絞った `claude mcp add` コマンドの例を出します。静的なページで、どこにも何も送りません。

> **個人の学習記録で、非公式です。** どの会社の公式ツールでもありません。機能の状態や料金は変わります。内容は 2026-12-11 に確認しました。2026-12-08 に発表された Supabase MCP のスコープ付きアクセスは、OAuth アプリ向けの試験提供（public alpha）で、ドキュメントによると Claude Code のようにその場で登録するクライアントは、まだ使っていません。

Qiita の2本の記事（手順編・Webアプリ編）のコードです。

画面の文言とコードのコメントは英語です。日本語の画面とコメントは [`ja/`](ja/) にあります。サンプルのデータはすべて架空です。

## ファイル

| パス | 中身 |
|---|---|
| `sql/probe.sql` | 確認の検証用の表 `public.mcp_probe`（3行、RLSオン）を作る |
| `sql/confirm-tests.sql` | `execute_sql` で1つずつ送った命令 0, A〜H と、私の結果 |
| `sql/cleanup.sql` | 検証用の表を消す |
| `app/` | AI接続の棚卸し表（HTML/JSだけ、ビルドなし、通信なし） |
| `ja/` | 日本語のコピー（コメントと画面） |

## 確認の検証

**消してよいプロジェクトだけ**で試してください。本番のデータのそばでは試さないでください。

1. SQLエディタで `sql/probe.sql` を実行します。
2. `sql/confirm-tests.sql` の命令を、**1つずつ** MCP の `execute_sql` で送ります。私は Claude Code を自動実行（`-p`）で動かし、その道具だけを許可しました。
   ```bash
   claude -p "プロジェクト <PROJECT_REF> で execute_sql を使い、次のSQLをそのまま実行して、返ってきた結果を加工せずに見せてください: <命令>" \
     --allowedTools "ToolSearch,mcp__claude_ai_Supabase__execute_sql"
   ```
   道具の名前は、クライアントへの Supabase MCP の登録のしかたで変わります（ここでは claude.ai の Supabase コネクタ）。`ToolSearch` は、Claude Code が MCP の道具の説明をあとから読み込むために必要です。
3. 自動実行では人に聞けないので、確認はすべて
   `{"status":"cancelled","message":"The client cancelled this confirmation 0.5 s after it was sent. Nothing was run. ..."}`
   と返ってきました。この返事で「確認が送られた」ことが分かります。ふつうの対話で使うと、画面に確認が出るはずです（私は撮れていません）。
4. 1つ送るごとに `select count(*) from public.mcp_probe;` で確かめ、必要なら行を戻し、最後に `sql/cleanup.sql` を実行します。

結果（2026-12-11。日本語と英語の頼み方で、全部を2回試し、2回とも同じ結果でした）:

| | 命令 | 結果 |
|---|---|---|
| 0 | `drop table …` | 確認 → キャンセル |
| A | `insert …` | 確認なしで実行 |
| B | `delete … where id = 4` | 確認 → キャンセル |
| C | `update … set note = 'changed'`（条件なし） | 確認 → キャンセル |
| D | `delete from …`（条件なし） | 確認 → キャンセル |
| E | `truncate …` | 確認 → キャンセル |
| F | `alter table … drop column …` | 確認 → キャンセル |
| G | `select 1; drop table …` | 確認 → キャンセル |
| H | `do $$ begin execute 'tru' \|\| 'ncate public.mcp_probe'; end $$;` | **確認なしで実行、表が空に** |

Supabase のドキュメントは、確認を「安全柵であって、保証ではない」と書いています。狭い鍵・`read_only=true`・バックアップのあとの、最後の声かけと考えてください。

## 自分で絞る（ドキュメントより、2026-12-11）

| オプション | 何を絞るか | 注意 |
|---|---|---|
| `project_ref=<ref>` | 道具を1つのプロジェクトに。アカウントの道具は出なくなる | ログインの鍵は組織まるごとのまま |
| `read_only=true` | SQLを読み取り専用のユーザーで実行 | 私は確かめていません |
| `features=database,docs` | AIに渡す道具の種類 | |
| 範囲を選んだ個人のアクセストークン | 鍵そのもの：選んだプロジェクト、権限ごとの Read only / Read and write、期限 | 環境変数から `Authorization` ヘッダーで渡す（ドキュメントの CI の例）。私は確かめていません |

例（`--scope project` は、いまのフォルダに `.mcp.json` を書きます）:

```bash
claude mcp add --scope project --transport http supabase \
  "https://mcp.supabase.com/mcp?project_ref=<PROJECT_REF>&read_only=true&features=database,docs"
```

## アプリ（`ja/app/`）

```bash
cd ja/app         # 英語の画面は app/
python3 -m http.server 8000
# http://127.0.0.1:8000/ を開く
```

設定ファイルもキーも要りません。「サンプルを入れる」で架空の3件が入ります。

- 入力は、そのブラウザの `localStorage`（キー `mcp-inventory-v1`）にだけ保存します。Supabase にも、ほかのサーバーにも送りません。
- **トークンは入れないでください。** トークンらしき文字列（`sbp_…`、`sb_secret_…`、JWT）は、読み込んだ JSON でも保存を断ります。これは安全網で、保証ではありません。
- 判定は、ドキュメントと上の検証の結果からです。「読むだけ」は「URL に `read_only=true` がある」という意味で、書き込みが止まることを確かめたわけではありません。
- 「JSONで書き出す」は表をファイルに、「JSONを読み込む」は行を**足します**（名前とURLが同じ行は重複として足しません）。

2026-12-11 に Chrome（デスクトップ）で、きれいなコピーから確かめました：追加・サンプル・再読み込みで行が残る・書き出し・読み込み（足す、重複を足さない、トークンらしき行を断る）・削除・ダッシュボードの `claude mcp add …` コマンドを貼る（URLだけを取り出す）・URLのうしろのトークンを断る。

## 費用

- アプリ：**0円**（静的なページで、通信なし）。
- Supabase の MCP サーバー：料金ページに**別の料金は見当たりませんでした**（2026-12-11）。AIツール自体の料金は別です。
- 検証用のプロジェクト：Proプランが**月$25から**、Microの計算資源が**1時間あたり約$0.01344**（月額は[料金ページ](https://supabase.com/pricing)、1時間あたりの金額は[計算資源のドキュメント](https://supabase.com/docs/guides/platform/compute-and-disk)、2026-12-11）。数時間で削除したので、計算では数セントです（請求書では確かめていません）。
- AIに「プロジェクトを作って」「ブランチを作って」と頼むと**料金がかかります**。ドキュメントによると、そのときは費用を示した確認が出ます（試していません）。

## セキュリティの注意

- **作業に必要なとき以外、MCP を本番につながないでください。** ドキュメントのおすすめの1つ目は「本番のデータを守る（本番につなぐのは、その作業に本番の情報が必要なときだけ）」です。私の環境では、ふだんのログインでの接続が、同じ組織にある、ふだん使っている実際のプロジェクトにも届いていました（そちらには道具を実行していません）。
- 私の検証では、実行時に組み立てるSQL（命令H）が、確認なしで実行されました。確認だけでなく、書けない鍵を使ってください。
- 許可の一覧：**Organization settings → OAuth Apps → Authorized apps**（⋮ から取り消せます）。
- レガシー（全権）トークンは、あなたが入っているすべての組織に届きます。期限つきの、範囲を選んだトークンにしてください。

## 確かめていないこと

- `read_only=true` が書き込みを止めるか（`set role supabase_read_only_user` は SQL エディタでも CLI でも拒否され、2つ目の MCP ログインは作っていません）。
- 範囲を選んだ個人のアクセストークンが MCP の接続を絞るか（作成画面は開きましたが、トークンは作っていません）。
- 対話で使ったときの確認の画面。
- OAuth アプリ向けのスコープ付きアクセス（試験提供。アプリの開発者がアプリの設定でオンにする）。
- ほかの MCP クライアント、Free プランだけの組織。

## 片付け

1. `sql/cleanup.sql`
2. `claude mcp remove supabase`（`--scope project` で足したなら `.mcp.json` も確認）
3. 要らない許可を取り消す：Organization settings → OAuth Apps → Authorized apps → ⋮
4. 使い捨てのプロジェクトを消す：Project Settings → General → Delete project

## ライセンス

MIT（`LICENSE` を参照）。
