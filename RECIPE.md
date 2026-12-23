# Agora Customer Support Assistant Demo

## 1. Overview

Use a voice AI customer support assistant to ask what Agora products support, get integration guidance, or troubleshoot an SDK or API error. The assistant asks for details such as the platform or error message when they affect the answer, searches official Agora Docs, verifies supporting excerpts, and shows the source links in the transcript.

If an issue needs follow-up, you can save a simulated support case in the same browser. Use sample details and leave out credentials and private project data. The demo has no live help desk, customer record, order, payment, email, or SMS connection.

## 2. Try the Demo

Open the [live demo](https://agora-customer-support-assistant-de.vercel.app/) or follow the [local setup](README.md#run-it). Choose `Start customer support`, allow microphone access, and try:

- What languages does Agora's real-time speech-to-text support?
- I already use Agora RTC in a web app. How do I add real-time captions?
- My Agora Web SDK app joins a channel, but remote audio is silent. What should I check first?

Select a sample profile, then ask to open a demo ticket. You can add a note, update priority or status, and ask for a simulated handoff to a specialist. The demo outbox shows receipts without sending email or SMS. A follow-up is optional. For a simulated follow-up, ask for the earliest window or a specific time. If it is unavailable, choose one of the offered dates. Confirm the proposal on the next turn to save. Open **My demo tickets** during a conversation to review cases saved in this browser. To change a follow-up window, say “check case” followed by all six digits, then say “reschedule.” A scheduled follow-up includes a calendar link for a reminder.

## 3. Architecture & Tech Stack

The model invokes named support tools. The server validates them, and the browser saves confirmed changes and displays receipts and simulated notifications. Documentation answers follow a search, citation, and source-link flow so unsupported details are called out instead of presented as verified facts.

Next.js 16, React 19, TypeScript, agora-agents, Agora RTC/RTM and the adopted agent-ui components provide the existing voice lifecycle.

## 4. Prerequisites & Configuration

Use Node.js 24, pnpm 9.15.9 and an Agora project with RTC, Signaling and Conversational AI. Configure `env.local.example` in `.env.local`.

| Variable | Required | Exposure |
| --- | --- | --- |
| `NEXT_PUBLIC_AGORA_APP_ID` | Yes | Public; build and runtime |
| `NEXT_AGORA_APP_CERTIFICATE` | Yes | Server runtime only |

The default managed pipeline needs no vendor key. Cases, follow-ups and handoffs are simulated and saved in this browser.

## 5. Quick Start

~~~bash
pnpm install --frozen-lockfile
pnpm run doctor
pnpm run dev
~~~

Create .env.local from env.local.example only when absent, fill the two required values, and open http://localhost:3000. Keep existing credentials when reusing a checkout.

## 6. How It Works

The start action requests a combined RTC/RTM token and starts the managed Agent. The assistant follows `lib/agent-config.ts`. The application uses Agora Docs MCP to look up official Agora documentation for product-specific questions and displays links to the sources used in the answer.

See [current capabilities](README.md#how-it-works) for the conversation boundary and [verification guidance](AGENTS.md#verification-and-maintenance) for checks.

Each session ends automatically after 10 minutes; choose Start again to continue.

## 7. Customize for Your Business

Edit lib/agent-config.ts for the role, workflow, greeting and static public reference material. Edit lib/presentation.ts for the scenario entry and visible identity. Keep lib/runtime-profile.ts aligned with the invite route. Replace the business operations in lib/support-tools.ts to connect your own support services.

## 8. Deployment & Validation

Follow [deployment instructions](README.md#deploy-to-vercel). Run pnpm run verify; run pnpm run verify:docker separately when checking the container. Supply the public App ID at build and runtime and keep the App Certificate server-only.

Mocked startup and build checks do not establish real speech quality or hosted connectivity. Verify actual two-way speech, transcript, interruptions, error handling and clean stop with real project credentials.

## Usage FAQ

Choose FAQ in the header to read scenario-specific usage answers in a right-side drawer. It is available before starting a conversation and does not start a session.

## Start with Agora CLI

With Node.js 24, pnpm 9.15.9 and the authenticated Agora CLI, choose an existing project with RTC, Signaling and Conversational AI enabled. Replace `PROJECT_NAME` with its name.

```sh
agora init my-app --recipe agora-customer-support-assistant-demo --project "PROJECT_NAME"
cd my-app
pnpm install --frozen-lockfile
```

Keep the CLI-generated `.env.local`. For local voice tools set `SUPPORT_TOOL_ORIGIN` to a public HTTPS origin forwarding to this app, then restart. The hosted agent cannot reach localhost. When the callback resolves to localhost the invite omits the support tools. Public deployments default to the incoming origin. Run `pnpm run dev` and open http://localhost:3000.

For an embedded preview, append `?embed=true` and delegate microphone access with `allow="microphone"` on an HTTPS iframe. Start voice explicitly. End the session before leaving. If microphone permissions or storage are blocked, open the demo in a new tab.
