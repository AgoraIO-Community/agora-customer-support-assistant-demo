# Agora Customer Support Assistant Demo

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

A voice AI customer support demo built with Agora and Next.js. Ask about Agora products, integration steps, or SDK and API troubleshooting. When a question needs documentation, the assistant searches official Agora Docs and shows the verified source links in the transcript.

**[Try the live demo →](https://agora-customer-support-assistant-de.vercel.app/?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_live_demo_v1)**

**[View this demo on Agora Recipes →](https://recipes.agora.io/recipes/agora-customer-support-assistant-demo?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_recipe_v1)**

[![Agora](https://img.shields.io/badge/Voice_AI-Agora-099DFD)](https://www.agora.io/en/products/conversational-ai-engine/)
[![Next.js](https://img.shields.io/badge/Next.js-black?logo=nextdotjs&logoColor=white)](https://nextjs.org/docs)
[![MIT License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[Features](#features) · [Tech stack](#tech-stack) · [Run locally](#run-locally) · [Deploy to Vercel](#deploy-to-vercel) · [How it works](#how-it-works) · [Customize](#customize) · [FAQ](#faq) · [More](#more)

<a id="what-you-can-do"></a>

## Features

- **Agora developer support** Ask about product capabilities, integration steps, or SDK and API errors.
- **Documentation-grounded answers** Search official Agora Docs, verify supporting excerpts, and show source links in the transcript.
- **Step-by-step troubleshooting** Describe the symptom and completed checks, then work through one safe next step at a time.
- **Simulated support cases** Save a demo case in this browser, add notes, change its status or priority, schedule a simulated follow-up, or record a simulated handoff.
- **Voice and transcript** Speak naturally and follow the conversation in text.
- **Feedback and session evidence** Share feedback after a call and export the current or latest session as JSON from Inspector.

This demo does not connect to a live help desk, customer records, orders, payments, or notification services. Support cases stay in this browser, follow-up times are simulated, and no person is contacted.

## Tech Stack

- **Frontend:** Next.js, React, TypeScript.
- **Voice AI:** Agora Conversational AI, Agents SDK, RTC and RTM.
- **Models:** Deepgram STT, OpenAI LLM, MiniMax TTS.

<a id="quick-start"></a>
<a id="run-it"></a>
<a id="try-it"></a>
<a id="conversation"></a>

## Getting Started

### Create with npm

Use Node.js 24 to create a complete editable project:

```bash
npx agora-customer-support-assistant-demo@latest my-app
cd my-app
```

Then follow the installation and configuration steps below. The destination must be new or empty; the creator does not install dependencies or configure credentials. `@latest` uses the latest published version, which may differ from this repository. Maintainers: see [npm releases and Vercel automation](https://github.com/AgoraIO-Community/agora-customer-support-assistant-demo/blob/main/docs/npm-release.md).

### Run Locally

You need Node.js 24, pnpm 9.15.9, and an [Agora project](https://console.agora.io/) with Conversational AI enabled.

**1. Install and configure**

Clone or download this repository, then open a terminal in its directory.

```bash
pnpm install --frozen-lockfile

if [ ! -f .env.local ]; then
  cp env.local.example .env.local
fi
```

The first local install records its start time in `.agora-demo-install-time`. pnpm writes it before dependency resolution. With `npm install`, the install script reads the npm process start time when available. Reinstalling preserves the original value.

Create or select a project in [Agora Console](https://console.agora.io/). Open **Manage credentials** and copy its **App ID** and **Primary certificate** into `.env.local` ([instructions](https://docs.agora.io/en/introduction/console-setup)):

```dotenv
NEXT_PUBLIC_AGORA_APP_ID=your_agora_app_id
NEXT_AGORA_APP_CERTIFICATE=your_agora_app_certificate
```

You don’t need separate API keys for the default speech and language models. Put the App Certificate in `.env.local` and never expose it in browser code.

See [env.local.example](env.local.example) for the configuration template.

**2. Start the app**

```bash
pnpm run doctor
pnpm run dev
```

Open [http://localhost:3000](http://localhost:3000), choose **Start customer support**, and allow microphone access. Ask the assistant to summarize the conversation if needed, then click the hang-up button (**End session**).

Each session ends automatically after 10 minutes; choose Start again to continue.

<a id="deployment"></a>

### Deploy to Vercel

[![Import into Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FAgoraIO-Community%2Fagora-customer-support-assistant-demo&env=NEXT_PUBLIC_AGORA_APP_ID%2CNEXT_AGORA_APP_CERTIFICATE&envDescription=Agora%20App%20ID%20and%20App%20Certificate%20from%20Agora%20Console.%20Enable%20Conversational%20AI%20for%20the%20project.&envLink=https%3A%2F%2Fdocs.agora.io%2Fen%2Fintroduction%2Fconsole-setup&project-name=agora-customer-support-assistant-demo&repository-name=agora-customer-support-assistant-demo)

1. Click the button to clone this repository into your Git account and import it into Vercel.
2. Select **Next.js** and Node.js 24.
3. Add `NEXT_PUBLIC_AGORA_APP_ID` and `NEXT_AGORA_APP_CERTIFICATE` under **Environment Variables**, then deploy.

The maintained Community demo uses GitHub Actions for production deployment after verification. README/documentation-only updates do not deploy; application, asset, dependency and build configuration changes on `main` do. See [maintainer deployment setup](https://github.com/AgoraIO-Community/agora-customer-support-assistant-demo/blob/main/docs/npm-release.md#production-website-deployment-with-github-actions) for credentials, path filters and manual deployment. The production workflow runs only in the Community repository.

## How It Works

1. **Start a conversation:** Choose **Start customer support** and allow microphone access.
2. **Describe the issue:** Explain the Agora product, integration problem, or SDK and API error, along with what you have already tried.
3. **Work through it:** Discuss one useful check or next step at a time. The assistant asks a focused question first when a missing detail would change the answer. When the request needs an official source, it searches Agora Docs, verifies supporting excerpts, and links to the sources used in the transcript. If the available sources cannot verify a requested step, it says so.
4. **Save a demo case:** Ask to open a demo ticket. A follow-up is optional. For a simulated follow-up, ask for the earliest window or a specific time. If it is unavailable, choose one of the offered dates. Confirm the proposal on the next turn to save. Open **My demo tickets** during a conversation to review cases saved in this browser. To change a follow-up window, say “check case” followed by all six digits, then say “reschedule.” Scheduled follow-ups have an **Add to Google Calendar** link.

Open **Sample profile** to choose fictional details. Ask the agent to look up your history, add a ticket note, change priority or status, or request a person. The simulated handoff records a queue, reason and summary. The outbox shows local confirmations and handoffs. No email or SMS is sent.

### Architecture

```mermaid
flowchart TB
  Browser[Browser voice workspace] <-->|Audio over RTC| Agent[Agora voice AI Agent]
  Agent -->|Transcript and events over RTM| Browser
  Browser -->|Start and stop requests| Server[Next.js server]
  Server -->|RTC and RTM tokens| Browser
  Server -->|Start and stop| Agent
  Reference[Bundled scenario reference] -->|Prompt context| Server
```

Next.js issues browser tokens and supplies the scenario instructions when starting the Agora Agent. Conversation behavior is prompt-driven; no live business system is connected. See [ARCHITECTURE.md](ARCHITECTURE.md) for details.

<a id="faq-and-limitations"></a>

## FAQ

### Do I need to connect a help desk to try this demo?

No. You can try the demo with your Agora project and the bundled support guidance. The demo has no live help desk connection. Cases and confirmations are stored in this browser for the demonstration.

### What should I tell the assistant?

Name the Agora product or platform, describe the problem, and mention what you have already tried. For an integration question, include the relevant SDK, platform, error message, or code behavior without sharing credentials. Try “I already use Agora RTC in a web app. How do I add real-time captions?”

### Can it answer every integration question?

The assistant uses official Agora Docs when the request needs product-specific evidence. If the available documentation does not verify a detail or the answer depends on your project state, it explains the boundary and identifies what still needs checking.

### Why can’t I start a voice session?

Check browser microphone permission, the selected input device, and your Agora App ID, App Certificate, and Conversational AI access. Use localhost or HTTPS. Run `pnpm run doctor` for local configuration checks, then use the page’s error message to guide a retry.

### Can I save a copy of the conversation?

Yes. Open Inspector and select **Export session evidence** to download the current or latest call as JSON. Export it before starting another call or refreshing the page.

<a id="customize"></a>

### How do I make this demo more realistic?

Connect your own knowledge base and business services using [RAG](https://docs.agora.io/en/ai/build/custom-model-integration/custom-llm), [tool calling](https://docs.agora.io/en/ai/build/tools/custom-tools), or [MCP](https://docs.agora.io/en/ai/build/tools/mcp-tools).

### How do I adapt this demo to my own use case?

Customize the agent’s prompt, business tools, and interface for your scenario.

## License and Attribution

Licensed under the [MIT License](LICENSE). Retain the [third-party notices](THIRD_PARTY_NOTICES.md).

## More

- **[Customer Support on Recipes](https://recipes.agora.io/recipes/agora-customer-support-assistant-demo):** Read the implementation guide and open the demo.
- **[Popular Use Cases on Recipes](https://recipes.agora.io/topics/popular-use-cases#recipes):** Explore more voice AI demos.
- **[Docs](https://docs.agora.io/en/ai):** Learn how to build and extend voice agents.
- **[Console](https://console.agora.io/):** Create projects and manage credentials and usage.

## Start with Agora CLI

With Node.js 24, pnpm 9.15.9 and the authenticated Agora CLI, choose an existing project with RTC, Signaling and Conversational AI enabled. Replace `PROJECT_NAME` with its name.

```sh
agora init my-app --recipe agora-customer-support-assistant-demo --project "PROJECT_NAME"
cd my-app
pnpm install --frozen-lockfile
```

Keep the CLI-generated `.env.local`. For local voice tools set `SUPPORT_TOOL_ORIGIN` to a public HTTPS origin forwarding to this app, then restart. The hosted agent cannot reach localhost. When the callback resolves to localhost the invite omits the support tools. Public deployments default to the incoming origin. Run `pnpm run dev` and open http://localhost:3000.

For an embedded preview, append `?embed=true` and delegate microphone access with `allow="microphone"` on an HTTPS iframe. Start voice explicitly. End the session before leaving. If microphone permissions or storage are blocked, open the demo in a new tab.
