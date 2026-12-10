# Customer support consultation acceptance

Run these scenarios against a running demo with working Agora credentials. Each case starts a fresh Chrome context and sends synthesized caller speech through a real RTC audio track. A run uses the model and speech providers configured by the target.

On macOS with Node 24, Google Chrome and the Samantha system voice, install Playwright in a temporary folder and run from the repository root.

```sh
qa_tools=$(mktemp -d)
npm install --prefix "$qa_tools" playwright@1.60.0
NODE_PATH="$qa_tools/node_modules" SUPPORT_QA_URL=http://localhost:3000 node tests/voice/consultations.mjs
```

Set `SUPPORT_QA_URL` to the deployed origin to exercise hosted tool calls. Pass case names after the filename to run a subset. The full suite runs sequentially.

| Case | Caller journey | What to check in the recorded conversation |
| --- | --- | --- |
| console | Find the project App ID | The navigation steps match the linked Console guide. |
| capability | Ask about real-time transcription languages, then Spanish | The follow-up stays on transcription. The cited excerpt supports the answer about Spanish. |
| integration | Ask for captions, then identify an existing Web RTC app | Clarification is focused. The next answer gives an actionable step for the existing app. |
| troubleshooting | Report silent remote audio, confirm subscription, then report success | The next check advances the diagnosis. The final response ends troubleshooting. |
| correction | Reject the recording guide and ask about live captions | The reply addresses the correction and cites a different relevant source. |
| ticket | Ask how to file a ticket, then request and confirm one | The informational turn creates no draft. Explicit confirmation saves exactly one case. |
| empty / timeout (loopback only) | Correct a previously cited answer while the lookup returns zero hits or times out | The assistant explains the gap or asks for clarification. The new reply has zero links to the rejected source. |
| accept / decline | Exhaust troubleshooting and accept or decline the offer | Acceptance saves one simulated handoff. Declining produces a recap and zero writes. |

The runner prints an evidence directory and exits nonzero for a failed case or cleanup. Each JSON contains the recognized caller text, assistant replies, source links, observed tools and local case writes. Review semantic accuracy against the saved excerpts. A failed prerequisite ends that case and later independent cases still run.

`pnpm run verify:support` also exercises corrected searches with fixed empty results and an upstream timeout. Both outcomes must clear the previous evidence, reject a stale citation and leave case storage untouched.
