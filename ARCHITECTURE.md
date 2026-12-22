# Customer Support Assistant Architecture

## Components

RTC carries audio. RTM carries agent decisions and acknowledgments. Only explicit named model calls can change a case. Next.js validates and executes each operation; the browser persists the returned record with its simulated notifications before acknowledging success. The customer workspace shows the current ticket, previous cases, simulated notifications and tool activity.

The entry page provides spoken examples, My demo tickets and Sample profile. During a call, CustomerDesk shows the current citation, draft, offered times and retrieved or saved ticket beside the transcript or below it on small screens. SessionTicket uses the receipt from the browser. The ended screen keeps the transcript, references and the most recent saved or retrieved ticket available until restart.

### Business tool execution

On a hosted origin the Agent uses native REST functions for both documentation and business operations, and speaks its final natural-language reply itself. Search returns numbered official excerpts; citeDocumentation verifies a supporting quote and returns its source to the browser. The browser binds the verified source to the original caller turn even if another question arrives while the tool is running. It reconciles receipts and subtitles in either order. The source appears with the corresponding answer, or with the original question while the answer is ambiguous. The conversation body always comes from the received transcript. A verified example is rendered in a separate figure with its source, including when the spoken answer asks a follow-up question. Direct edits to a saved ticket use updateTicket. Only a new ticket draft or a rescheduled follow-up needs review and confirmation on separate caller turns. The hosted recordSimulatedHandoff function records a browser-only assignment. Its confirmed receipt explicitly says that no human agent was contacted. The signed callback at `/api/support/dispatch` sends a request to the session participant through RTM; the callback waits up to 12 seconds for the browser acknowledgment. The execute route seals its result for that operation. After local persistence the browser posts the sealed receipt, and the callback returns the confirmed result directly to the model. Callback instances exchange only the encrypted receipt and a failure flag in the Next.js Data Cache. A missing receipt returns an unconfirmed result and directs the caller to check the ticket before retrying. On localhost the model uses a named structured action over the existing Agent channel because cloud callbacks cannot reach the loopback address. Both paths call `/api/support/execute` and share one validator, customer lookup, ticket workflow and save acknowledgment. Only the signed session or operation is accepted. `SUPPORT_TOOL_ORIGIN` can point at an HTTPS origin serving the same app and certificate for callback testing.

The browser keeps one pending draft across lookups. Switching tickets requires an explicit discard. The model supplies the issue separately from a requested Eastern date or start time. The server checks the weekday calendar. When it offers alternatives, `selectFollowUpWindow` takes only a window ID and keeps the draft details. A later caller turn confirms the proposal.

New unscheduled tickets omit window timestamps. Both voice transports use `lib/support-model-result.ts` to hide legacy placeholders and format the saved ticket number after browser acknowledgment. The model interprets caller intent. The application validates structured calls, draft state and receipts.

`lib/support-tools.ts` owns the fictional profiles, permitted changes and receipt generation. `lib/support-client.ts` owns browser persistence and acknowledges each operation over RTM. Swap these business and persistence functions to integrate a CRM. No external CRM, mail or SMS service is required.

## Session time limit

LandingPage enforces a ten-minute browser session deadline from successful startup. It reuses the manual stop flow, checks wall time every second and on focus/visibility changes, and retries failed stops every five seconds. Successful stop retains the transcript and shows a timeout notice; starting again resets the deadline. Effect cleanup removes the timer/listeners. This is not a server-side usage cap: closed pages, suspended devices and network failures can delay Agent shutdown.

The conversation header shows a small, muted countdown (10:00 left) immediately before the connection status. The last minute is highlighted, with an automatic-stop notice for screen readers. At the deadline the timer stays at 00:00 until stopping succeeds. Screen readers do not announce every tick.

## Start and stop

The page requests an RTC/RTM token and starts the managed Agent using requester_id and channel_name. Each invitation assigns a random numeric Agent UID separate from the caller. The Agent uses this UID for RTC and RTM. The browser uses the returned `agent_uid` for events and messages, and `agent_id` to stop the session. RTM is ready before the RTC conversation component mounts. End conversation stops the Agent, logs out RTM and unmounts hook-owned media. No customer, shopping, follow-up or event session participates in startup.

## State

Scenario instructions and general support guidance are bundled with the app. No brand or product is preselected; the caller supplies the product, service and issue. The reference does not define company policies or individual eligibility. Current-call transcript, activity and Inspector state live in browser memory. There is no business Map, writable result file, business API or application database.

## Ownership and invariants

LandingPage owns bootstrap and RTM. ConversationComponent owns RTC/toolkit subscriptions and uses the StrictMode guard. Preserve local-user UID normalization and interrupted turns. Token, invite and stop routes own privileged operations.

The assistant uses the latest caller turn and relevant history to answer, clarify, redirect or look up public documentation. The browser supplies the actual utterance. Documentation queries send only public product names, editions and task terms to the index. One MCP request searches by product name and task across the index and adds a facet-scoped query if a facet is available.

Both transports retain the active question, initial query, search outcome, excerpts, citations and rejected links for the session. Follow-ups reuse that evidence. Only an explicitly changed caller task or material detail, grounded in the current utterance, starts another lookup. One refinement may follow an official guide explicitly linked from a current excerpt. A paraphrase, guessed title, empty result or expired service cannot replenish the budget. A sourced answer requires an exact supporting quote. If the excerpts conflict or cannot establish the requested fact, explain the gap.

In loopback sessions a premature generated answer can supply public search terms. The browser discards its proposed facts and citations. For a requested SDK example, the browser can display a complete method invocation copied from a matching official guide. Other display-only snippets require a match in a cited excerpt. Direct speech uses the short explanation.

Hosted documentation search passes one object through the Agora REST body template. The query is required and the filters are optional. A missing mode starts a new lookup or continues the active one. When a requested SDK method matches a complete invocation in a retrieved guide, search returns that exact line and its citation together. Other documentation answers use citeDocumentation to verify the selected quote.

The live and ended conversation panels render assistant text as CommonMark. Fenced and inline code preserve the received characters. Prose-only repairs handle compact numbered steps and spoken punctuation. Verified document references travel separately from speech and Markdown. Older transcripts can still supply inline document markers or official URLs. On the immediately following caller turn, an exact repeated line in a displayed code block can link to its previously verified source. The link labels that line. For an unterminated JavaScript fence, the renderer can recover trailing prose after a complete top-level statement. Ambiguous text stays in the block. The caller's transcript is plain text.

## Deployment

RTC carries audio. RTM carries agent decisions and acknowledgments. Only explicit named model calls can change a case. Next.js validates and executes each operation; the browser persists the returned record with its simulated notifications before acknowledging success.

Supply NEXT_PUBLIC_AGORA_APP_ID at build and runtime and keep NEXT_AGORA_APP_CERTIFICATE server-only. No persistent volume is required. Synthetic verification does not prove real speech or hosted reachability.

## Usage FAQ ownership

`components/ScenarioFaq.tsx` owns static usage answers; `styles/faq.css` owns disclosure styling, scrolling and transitions. Its header trigger and content share a Radix Dialog root in `LandingPage`. Dialog handles focus trapping, Escape/backdrop dismissal and returning focus to the trigger. FAQ has no session or business API calls.

## Conversation behavior

### What the assistant helps with

Help with product or service use, troubleshooting, missing or damaged items, returns, refunds, warranty, delivery, billing and account questions. Follow the caller's actual goal and ask for the product or service only when needed to give useful guidance.

For a fault, use the reported symptom and checks already completed. Offer one safe, reversible check at a time and ask about its result before moving on. Keep observations separate from diagnoses and avoid invented product-specific instructions. If a safety concern is reported, stop powered checks, advise stopping use and disconnecting only if safe, and explain the need for qualified inspection.

For missing or damaged items, compare the caller's expected and received contents without inventing a complete package list. Help explain the discrepancy to the seller rather than starting unrelated troubleshooting.

For returns, refunds, warranty and compatibility, explain general steps and interpret policies or specifications as caller-reported information. Identify the actual policy or documentation needed for an exact answer; do not invent eligibility, windows, fees or timing.

For order, delivery, billing and account concerns, help interpret the status or message the caller reports and explain the relevant official next step. Do not claim a lookup or collect identifiers for one.

Honor a request for human support and offer a verbal recap of the issue, relevant details, checks and results, unresolved question and next step. On request or acceptance, escalate to a simulated queue with the reason and conversation summary. For a live transfer or real submission, direct the caller to the provider.

### Reference material and date context

General support guidance, explicitly separate from product manuals, company policies and live business records. No fictional brand or fixed product catalog defines the conversation.

`lib/scenario-knowledge.ts` supplies the public material. `lib/prompt-context.ts` supplies concise conversation rules, the current business-local date, an explicit IANA time zone and date-correct UTC offset, and a 28-day calendar. Dates in that calendar are not availability. Clarify an ambiguous relative date once and preserve corrected details.

### Capability boundary

No order, account, warranty, payment or shipment records are connected. Do not infer eligibility or promise a refund, repair price, warranty period, replacement or delivery. Never recommend unsafe checks, opening powered equipment, bypassing safety features, undocumented resets or deleting account data. Do not collect credentials, verification codes, payment details or unnecessary personal identifiers. Simulated cases stay in the caller’s browser. Real returns, refunds, shipments, account changes, callbacks and live transfers require the provider. Keep general guidance and caller-reported information distinct from confirmed company facts.

## Token lifetime compatibility

Browser RTC/RTM tokens and server-side Agent/REST tokens use the shared ten-minute `TOKEN_LIFETIME_SECONDS` duration. Token builders take durations, not Unix expiry timestamps. Keep the App Certificate and ConvoAI-capable REST tokens on the server.

The Agent start/stop routes use the Conversational AI v3 API through `agora-agents` 3 (default host `https://agents.api.agora.io`). They explicitly mint ten-minute tokens with `ConvoAITokenBuilder.buildToken` and pass them as the SDK `authToken` (REST `Authorization: agora token=`) and session `token` (Agent RTC/RTM), so every credential the routes issue keeps the same 600-second lifetime. `start()` returns the v3 session ID, which the browser sends back as `agent_id`; the stop route ends that session with `sessions.stop`. Sessions carry `lifecycle.max_duration_ms` equal to the token lifetime, the `chorus` audio scenario and flat v3 turn detection (`startOfSpeech` / `endOfSpeech`). v3 always delivers transcripts, state, metrics and errors over RTM and enables tools whenever `llm.tools` is set. Function-tool names must match `^[A-Za-z][A-Za-z0-9]{0,63}$`, so tools use camelCase names. `verify:api` exercises the real SDK serialization with intercepted network transport, decodes and verifies actual signed tokens, and checks a 600-second lifetime for browser, REST start, Agent RTC/RTM and REST stop tokens. Every assistant turn is a structured JSON decision. The browser hands documentation and tool results back to the model with `/api/agent-inject` and speaks the verified reply with `/api/agent-speak`. These same-origin routes call the v3 session actions `client.sessions.inject` (`POST /sessions/{id}:inject`) and `client.sessions.speak` (`POST /sessions/{id}:speak`) with server-only credentials, because v3 agents do not consume the client toolkit's RTM think/speak peer messages. `/api/invite-agent` returns an `action_proof` signed with the App Certificate and bound to the started session, channel and requester; both routes reject other sessions, expired proofs, blank or oversized text and cross-site requests, and return short errors without upstream bodies. Speech longer than the 512-byte `:speak` limit is split at sentence ends and queued, and confirmation prompts use `interruption: "off"`. Because the Agent's own TTS would otherwise read the decision aloud, the start request carries TTS `skip_patterns: ['curly_braces']` (v2 `skipPatterns: [5]`) to keep the Agent's own TTS silent for the JSON object. `agora-agents` 3.0.0 rejects `skip_patterns` on the TTS builder, so `lib/tts-skip-patterns.ts` wraps the `AgoraClient` `fetch` and adds the field to the serialized `/sessions/ephemeral` body; `verify:api` and `verify:conversation` assert it is on the wire.

## Lint dependency security compatibility

The registry audit reports GHSA-g3hv-75wg-m249 in minimatch 10.2.6, including the latest typescript-estree 8.72.2 dependency range. A parent-scoped pnpm override selects minimatch 11.0.1 only for `@typescript-eslint/typescript-estree>minimatch`; it does not replace unrelated consumers. Node.js 24 satisfies its runtime requirement, and the caller uses the retained CommonJS `minimatch` function with `dot: true`. Recheck and remove this compatibility override when the upstream dependency range includes a patched version. Run the complete verification suite and an official-registry audit after lockfile updates.
