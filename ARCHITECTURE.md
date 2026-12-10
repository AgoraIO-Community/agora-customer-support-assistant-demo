# Customer Support Assistant Architecture

## Components

RTC carries audio. RTM carries agent decisions and acknowledgments. Only explicit named model calls can change a case. Next.js validates and executes each operation; the browser persists the returned record with its simulated notifications before acknowledging success. The customer workspace shows the current ticket, previous cases, simulated notifications and tool activity.

### Business tool execution

On a hosted origin the Agent uses native REST functions for both documentation and business operations, and speaks its final natural-language reply itself. Search returns numbered official excerpts; cite_documentation verifies a supporting quote and associates its source with the next reply in that caller turn. Direct edits to a saved ticket use update_ticket. Only a new ticket draft or a rescheduled follow-up needs review and confirmation on separate caller turns. The hosted record_simulated_handoff function records a browser-only assignment. Its confirmed receipt explicitly says that no human agent was contacted. The signed callback at `/api/support/dispatch` sends a request to the session participant through RTM; the callback waits up to 12 seconds for the browser acknowledgment. The execute route seals its result for that operation. After local persistence the browser posts the sealed receipt, and the callback returns the confirmed result directly to the model. Callback instances exchange only the encrypted receipt and a failure flag in the Next.js Data Cache. A missing receipt returns an unconfirmed result and directs the caller to check the ticket before retrying. On localhost the model uses a named structured action over the existing Agent channel because cloud callbacks cannot reach the loopback address. Both paths call `/api/support/execute` and share one validator, customer lookup, ticket workflow and save acknowledgment. Only the signed session or operation is accepted. `SUPPORT_TOOL_ORIGIN` can point at an HTTPS origin serving the same app and certificate for callback testing.

`lib/support-tools.ts` owns the fictional profiles, permitted changes and receipt generation. `lib/support-client.ts` owns browser persistence and acknowledges each operation over RTM. Swap these business and persistence functions to integrate a CRM. No external CRM, mail or SMS service is required.

## Session time limit

LandingPage enforces a ten-minute browser session deadline from successful startup. It reuses the manual stop flow, checks wall time every second and on focus/visibility changes, and retries failed stops every five seconds. Successful stop retains the transcript and shows a timeout notice; starting again resets the deadline. Effect cleanup removes the timer/listeners. This is not a server-side usage cap: closed pages, suspended devices and network failures can delay Agent shutdown.

The conversation header shows a small, muted countdown (10:00 left) immediately before the connection status. The last minute is highlighted, with an automatic-stop notice for screen readers. At the deadline the timer stays at 00:00 until stopping succeeds. Screen readers do not announce every tick.

## Start and stop

The page requests an RTC/RTM token and starts the managed Agent using requester_id and channel_name. RTM is ready before the RTC conversation component mounts. End conversation stops the Agent, logs out RTM and unmounts hook-owned media. No customer, shopping, follow-up or event session participates in startup.

## State

Scenario instructions and general support guidance are bundled with the app. No brand or product is preselected; the caller supplies the product, service and issue. The reference does not define company policies or individual eligibility. Current-call transcript, activity and Inspector state live in browser memory. There is no business Map, writable result file, business API or application database.

## Ownership and invariants

LandingPage owns bootstrap and RTM. ConversationComponent owns RTC/toolkit subscriptions and uses the StrictMode guard. Preserve local-user UID normalization and interrupted turns. Token, invite and stop routes own privileged operations.

The agent answers standalone greetings and connection checks. The Agent uses the latest caller turn and relevant history to reply, ask one clarifying question, redirect unrelated requests, or search for official documentation. A search includes a resolved request, English search terms, an optional index product facet, and a quote from the latest caller turn. The browser checks the quote before sending search terms and filters to the same-origin documentation route. The server reads the available product facets from Agora Docs MCP, caches them briefly, and uses them in the Agent response schema and lookup validation. An overview can derive search terms from the requested product facet. The route preserves the selected scope and also browses that facet for overview requests. For initial setup, it searches for quickstarts across facets and returns setup guides as candidates. For integrations the resolved request carries the existing app, caller platform, and desired capability. The first integration query discovers candidates across products. If the Agent selects sources from a different service, the browser uses the available refinement to check that service. The refined lookup includes the operation and a scoped setup guide in one request. Explicit platform mismatches are filtered while platform-neutral hits remain eligible. The route reads later hits for the selected pages so the Agent can inspect body text alongside section names. The Agent may change the terms or choose a more applicable facet when refining.

For every documentation request, the Agent receives the resolved request and numbered excerpts, and can refine the query once. An answer must cite active candidates and include a verbatim supporting quote for each cited source. When the answer cites a single source, the browser accepts multiple quotes and checks each one against that source. A malformed decision after lookup shares the single correction attempt used for invalid citations. When the caller rejects a citation, the Agent issues a correction search that preserves the original request and the browser excludes the rejected links. The transcript preserves exact REST path parameters, and speech reads the parameter names. The browser discards pending lookup results when a new caller turn arrives and resolves citations from the active turn. If the results still do not support an answer, the Agent explains what it could not verify or asks a focused question. After three unsuccessful rounds on the same problem, the assistant offers a simulated human handoff. Lookup failures do not consume a round.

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

The Agent start/stop routes explicitly mint tokens with `ConvoAITokenBuilder.buildToken` and pass the supported SDK `authToken` / session `token` options. This avoids the `agora-agents` 2.14.0 / `agora-token` 2.0.7 positional-argument mismatch: the SDK helper otherwise treats publisher role `1` as a one-second token lifetime. Do not patch installed dependencies or add blanket overrides. `verify:api` exercises the real SDK serialization with intercepted network transport, decodes and verifies actual signed tokens, and checks a 600-second lifetime for browser, REST start, Agent RTC/RTM and REST stop tokens. Revisit the explicit-token compatibility path only after an upstream SDK correction passes this regression and live acceptance.

## Lint dependency security compatibility

The registry audit reports GHSA-g3hv-75wg-m249 in minimatch 10.2.6, including the latest typescript-estree 8.72.2 dependency range. A parent-scoped pnpm override selects minimatch 11.0.1 only for `@typescript-eslint/typescript-estree>minimatch`; it does not replace unrelated consumers. Node.js 24 satisfies its runtime requirement, and the caller uses the retained CommonJS `minimatch` function with `dot: true`. Recheck and remove this compatibility override when the upstream dependency range includes a patched version. Run the complete verification suite and an official-registry audit after lockfile updates.
