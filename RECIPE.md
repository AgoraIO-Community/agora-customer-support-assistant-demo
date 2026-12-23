# Agora Customer Support Assistant Demo

## 1. Overview

Use a voice AI customer support assistant to ask what Agora products support, get integration guidance, or troubleshoot an SDK or API error. The assistant asks for details such as the platform or error message when they affect the answer, searches official Agora Docs, verifies supporting excerpts, and shows the source links in the transcript.

If an issue needs follow-up, you can save a simulated support case in the same browser. Use sample details and leave out credentials and private project data. The demo has no live help desk, customer record, order, payment, email, or SMS connection.

## 2. Try the Demo

Open the [live demo](https://agora-customer-support-assistant-de.vercel.app/) or follow the [local setup](README.md#run-locally). Choose `Start customer support`, allow microphone access, and try:

- What languages does Agora's real-time speech-to-text support?
- I already use Agora RTC in a web app. How do I add real-time captions?
- My Agora Web SDK app joins a channel, but remote audio is silent. What should I check first?

Ask to open a demo ticket. A follow-up is optional. For a simulated follow-up, ask for the earliest window or a specific time. If it is unavailable, choose one of the offered dates. Confirm the proposal on the next turn to save. Open **My demo tickets** during a conversation to review cases saved in this browser. To change a follow-up window, say “check case” followed by all six digits, then say “reschedule.” A scheduled follow-up includes a calendar link for a reminder.

## 3. Architecture & Tech Stack

The model invokes named support tools. The server validates them, and the browser saves confirmed changes and displays receipts and simulated notifications. Documentation answers follow a search, citation, and source-link flow so unsupported details are called out instead of presented as verified facts.

Next.js 16, React 19, TypeScript, agora-agents, Agora RTC/RTM and the adopted agent-ui components provide the existing voice lifecycle.

## 4. Prerequisites & Configuration

Use Node.js 24, pnpm 9.15.9 and an Agora project with RTC, Signaling and Conversational AI. Configure `env.local.example` in `.env.local`.

| Variable | Required | Exposure |
| --- | --- | --- |
| `NEXT_PUBLIC_AGORA_APP_ID` | Yes | Public; build and runtime |
| `NEXT_AGORA_APP_CERTIFICATE` | Yes | Server runtime only |

The default managed pipeline needs no vendor key. Business-tool origins and business-storage variables are not used.

## 5. Quick Start

~~~bash
pnpm install --frozen-lockfile
pnpm run doctor
pnpm run dev
~~~

Create .env.local from env.local.example only when absent, fill the two required values, and open http://localhost:3000. Keep existing credentials when reusing a checkout.

## 6. How It Works

The start action requests a combined RTC/RTM token and starts the managed Agent. The assistant follows `lib/agent-config.ts`. The application looks up official Agora documentation for product-specific questions and displays links to the sources used in the answer.

See [current capabilities](README.md#how-it-works) for the conversation boundary and [verification guidance](AGENTS.md#verification-and-maintenance) for checks.

Each session ends automatically after 10 minutes; choose Start again to continue.

## 7. Customize for Your Business

Edit lib/agent-config.ts for the role, workflow, greeting and static public reference material. Edit lib/presentation.ts for the scenario entry and visible identity. Keep lib/runtime-profile.ts aligned with the invite route. Replace the business operations in lib/support-tools.ts to connect your own support services.

## 8. Deployment & Validation

Follow [deployment instructions](README.md#deploy-to-vercel). Run pnpm run verify; run pnpm run verify:docker separately when checking the container. Supply the public App ID at build and runtime and keep the App Certificate server-only.

Mocked startup and build checks do not establish real speech quality or hosted connectivity. Verify actual two-way speech, transcript, interruptions, error handling and clean stop with real project credentials.

## Usage FAQ

Choose FAQ in the header to read scenario-specific usage answers in a right-side drawer. It is available before starting a conversation and does not start a session.
