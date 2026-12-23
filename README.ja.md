# Agora カスタマーサポートアシスタント デモ

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

この文書のみを日本語に翻訳しています。アプリの画面と音声会話は英語です。以下の発話例は英語で話してください。日本語訳は意味を確認するためのものです。

Agora と Next.js で構築した音声 AI 開発者サポートのデモです。Agora の製品、連携手順、SDK や API のトラブルシューティングについて質問できます。資料が必要な質問では、公式 Agora Docs を検索し、確認済みの出典リンクを文字起こしに表示します。

**[デモを試す →](https://agora-customer-support-assistant-de.vercel.app/?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_live_demo_v1)**

**[Agora Recipes でこのデモを見る →](https://recipes.agora.io/recipes/agora-customer-support-assistant-demo?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_recipe_v1)**

[![Agora](https://img.shields.io/badge/Voice_AI-Agora-099DFD)](https://www.agora.io/en/products/conversational-ai-engine/)
[![Next.js](https://img.shields.io/badge/Next.js-black?logo=nextdotjs&logoColor=white)](https://nextjs.org/docs)
[![MIT License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[機能](#features) · [技術構成](#tech-stack) · [ローカル実行](#run-locally) · [Vercel へのデプロイ](#deploy-to-vercel) · [使い方](#how-it-works) · [カスタマイズ](#customize) · [よくある質問](#faq) · [関連リンク](#more)

<a id="what-you-can-do"></a>

<a id="features"></a>

## 機能

- **Agora 開発者サポート** 製品の機能、連携手順、SDK や API のエラーについて質問できます。
- **資料に基づく回答** 公式 Agora Docs を検索し、根拠となる抜粋を確認して出典リンクを文字起こしに表示します。
- **段階的な切り分け** 症状と実施済みの確認を伝え、安全な次の手順を一つずつ相談できます。
- **模擬サポートケース** このブラウザーにケースを保存し、メモ、ステータス、優先度、模擬フォローアップ、模擬引き継ぎを試せます。
- **音声と文字起こし** 自然に話しながら会話をテキストでも確認できます。
- **フィードバックとセッション証拠** 通話後にフィードバックを送り、Inspector から現在または直前のセッションを JSON でエクスポートできます。

このデモは実際のヘルプデスク、顧客情報、注文、支払い、通知サービスには接続していません。サポートケースはこのブラウザーに保存され、フォローアップの時間は模擬値です。担当者に連絡することもありません。

<a id="tech-stack"></a>

## 技術構成

- **フロントエンド：**  Next.js、React、TypeScript。
- **音声 AI：**  Agora Conversational AI、Agents SDK、RTC、RTM。
- **モデル：**  Deepgram STT、OpenAI LLM、MiniMax TTS。

<a id="quick-start"></a>

<a id="run-it"></a>

<a id="try-it"></a>

<a id="conversation"></a>

## はじめに

<a id="run-locally"></a>

### npm でプロジェクトを作成

Node.js 24 で編集可能なプロジェクト全体を作成します。

```bash
npx agora-customer-support-assistant-demo@latest my-app
cd my-app
```

続いて、以下の手順で依存関係と認証情報を設定してください。作成先は存在しないか、空のディレクトリである必要があります。生成ツールは依存関係のインストールや認証情報の設定を行いません。`@latest` は npm の最新公開版を使用するため、リポジトリと異なる場合があります。メンテナー向けの説明は [npm リリースと Vercel 自動化（英語）](https://github.com/AgoraIO-Community/agora-customer-support-assistant-demo/blob/main/docs/npm-release.md) を参照してください。

### ローカル実行

Node.js 24、pnpm 9.15.9、Conversational AI を有効にした [Agora プロジェクト](https://console.agora.io/)が必要です。

**1. インストールと設定**

このリポジトリをクローンまたはダウンロードし、そのディレクトリでターミナルを開きます。

```bash
pnpm install --frozen-lockfile

if [ ! -f .env.local ]; then
  cp env.local.example .env.local
fi
```

[Agora Console](https://console.agora.io/) でプロジェクトを作成または選択します。**Manage credentials** を開き、**App ID** と **Primary certificate** を `.env.local` にコピーします（[手順](https://docs.agora.io/en/introduction/console-setup)）。

```dotenv
NEXT_PUBLIC_AGORA_APP_ID=your_agora_app_id
NEXT_AGORA_APP_CERTIFICATE=your_agora_app_certificate
```

デフォルトの音声・言語モデルには別途 API キーは不要です。App Certificate はサーバー専用です。`.env.local` に保存し、ブラウザーのコードに公開しないでください。設定例は [env.local.example](env.local.example) を参照してください。

**2. アプリを起動**

```bash
pnpm run doctor
pnpm run dev
```

[http://localhost:3000](http://localhost:3000) を開き、**Start customer support** を選んでマイクの使用を許可します。必要に応じて要約を依頼し、終了ボタン（**End session**）で通話を終えます。

各セッションは10分後に自動終了します。続けるには Start again を選択してください。

<a id="deployment"></a>

<a id="deploy-to-vercel"></a>

### Vercel へのデプロイ

[![Vercel にデプロイ](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FAgoraIO-Community%2Fagora-customer-support-assistant-demo&env=NEXT_PUBLIC_AGORA_APP_ID%2CNEXT_AGORA_APP_CERTIFICATE&envDescription=Agora%20App%20ID%20and%20App%20Certificate%20from%20Agora%20Console.%20Enable%20Conversational%20AI%20for%20the%20project.&envLink=https%3A%2F%2Fdocs.agora.io%2Fen%2Fintroduction%2Fconsole-setup&project-name=agora-customer-support-assistant-demo&repository-name=agora-customer-support-assistant-demo)

1. ボタンからリポジトリを自分の Git アカウントにクローンし、Vercel に取り込みます。
2. **Next.js** と Node.js 24 を選びます。
3. **Environment Variables** で `NEXT_PUBLIC_AGORA_APP_ID` と `NEXT_AGORA_APP_CERTIFICATE` を設定してデプロイします。

Community の公式デモは、GitHub Actions で検証に成功した後に本番へデプロイします。README やドキュメントのみの変更ではデプロイせず、`main` のアプリ、静的アセット、依存関係、ビルド設定の変更で実行します。認証情報、パスフィルター、手動デプロイは[メンテナー向けデプロイ設定（英語）](https://github.com/AgoraIO-Community/agora-customer-support-assistant-demo/blob/main/docs/npm-release.md#production-website-deployment-with-github-actions)を参照してください。本番デプロイの workflow は Community リポジトリでのみ実行します。

<a id="how-it-works"></a>

## 使い方

1. **会話を開始：**  **Start customer support** を選び、マイクの使用を許可します。
2. **問題を説明：** Agora の製品、連携の問題、SDK や API のエラーと、試した対処を伝えます。
3. **順番に確認：** 有用な確認事項や次の手順を一つずつ相談します。回答が変わるほど重要な情報が不足している場合、アシスタントは先に一つ質問します。公式の情報が必要な場合は Agora Docs を検索し、根拠となる抜粋を確認して文字起こしに出典リンクを提示します。資料で確認できない手順は、そのことを明示します。
4. **デモケースを保存：** “schedule a follow-up” と話し、読み上げを確認してから “confirm” と話します。会話中に **Customer profile & support activity → Support history** を開くと、このブラウザーに保存されたケースを確認できます。時間帯を変更するには、“check case” に続けて6桁の番号を伝え、検索後に “reschedule” と話します。控えには **Add to Google Calendar** が表示されます。

**Customer profile & support activity** で架空の氏名とメールを選べます。これは模擬的な識別で、本人認証ではありません。履歴の照会、メモの追加、優先度とステータスの更新、担当者への引き継ぎを依頼できます。引き継ぎ先、理由、要約を記録し、送信トレイに模擬通知を表示します。実際のメールや SMS は送信しません。

### アーキテクチャ

```mermaid
flowchart TB
  Browser[ブラウザーの音声画面] <-->|RTC 音声| Agent[Agora 音声 AI Agent]
  Agent -->|RTM 文字起こしとイベント| Browser
  Browser -->|開始と停止のリクエスト| Server[Next.js サーバー]
  Server -->|RTC と RTM のトークン| Browser
  Server -->|開始と停止| Agent
  Reference[同梱のシナリオ資料] -->|プロンプトのコンテキスト| Server
```

Next.js がブラウザー用トークンを発行し、Agora Agent の起動時にシナリオの指示を渡します。会話はプロンプトに基づき、実際の業務システムには接続していません。詳細は [ARCHITECTURE.md](ARCHITECTURE.md) を参照してください。

<a id="faq-and-limitations"></a>

<a id="faq"></a>

## よくある質問

### 試すにはヘルプデスクとの接続が必要ですか？

いいえ。Agora プロジェクトと同梱のサポートガイドで試せます。実際のヘルプデスクには接続せず、ケースと確認結果はこのブラウザーに保存します。

### アシスタントには何を伝えればよいですか？

Agora の製品やプラットフォーム、問題、試した対処を伝えてください。連携については SDK、プラットフォーム、エラーメッセージ、現象を共有できますが、認証情報は入力しないでください。例：「I already use Agora RTC in a web app. How do I add real-time captions?」（訳：「Web アプリで Agora RTC を使っています。リアルタイム字幕を追加するにはどうすればよいですか？」）

### すべての連携に答えられますか？

製品固有の根拠が必要な場合は公式 Agora Docs を使います。資料で確認できない内容や、プロジェクトの状態に依存する内容については、限界を説明し、追加で確認すべき点を示します。

### 音声セッションを開始できないのはなぜですか？

ブラウザーのマイク権限、入力機器、Agora App ID、App Certificate、Conversational AI の利用権限を確認します。localhost または HTTPS を使ってください。`pnpm run doctor` でローカル設定を確認し、画面のエラーに従って再試行します。

### 会話のコピーを保存できますか？

はい。Inspector で **Export session evidence** を選び、現在または直前の通話を JSON でダウンロードできます。次の通話やページ更新の前にエクスポートしてください。

<a id="customize"></a>

### 実際の業務に近づけるにはどうしますか？

[RAG](https://docs.agora.io/en/ai/build/custom-model-integration/custom-llm)、[ツール呼び出し](https://docs.agora.io/en/ai/build/tools/custom-tools)、[MCP](https://docs.agora.io/en/ai/build/tools/mcp-tools) で独自のナレッジベースや業務サービスに接続します。

### 自分の用途に合わせるにはどうしますか？

用途に合わせて Agent のプロンプト、業務ツール、インターフェースを変更します。

## ライセンスと出典

[MIT License](LICENSE) の下で公開しています。[第三者の権利表記](THIRD_PARTY_NOTICES.md)を保持してください。

<a id="more"></a>

## 関連リンク

- **[Recipes の Customer Support](https://recipes.agora.io/recipes/agora-customer-support-assistant-demo)：** 実装ガイドを読み、デモを開けます。
- **[Recipes の Popular Use Cases](https://recipes.agora.io/topics/popular-use-cases#recipes)：** 音声 AI のデモを探せます。
- **[Docs](https://docs.agora.io/en/ai)：** 音声 Agent の構築と拡張を学べます。
- **[Console](https://console.agora.io/)：** プロジェクト、認証情報、使用量を管理します。
