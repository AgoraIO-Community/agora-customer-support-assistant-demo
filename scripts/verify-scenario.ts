import { hasCallerEvidence, readSupportDecision, matchDocumentation, searchUsesClarification, speakableDocumentationText } from '../lib/support-documentation';
import { getCaseContext } from '../lib/support-cases';
import { getSupportMessageParts } from '../lib/support-message-format';
import { parseDocumentReferences } from '../lib/document-references';
import { getConversationContext } from '../lib/prompt-context';
import assert from 'node:assert/strict';
import { getScenarioConfig, getScenarioPrompt } from '../lib/agent-config';
import { getScenarioPresentation } from '../lib/presentation';
const config = getScenarioConfig();
assert.equal(config.id, "01-customer-support");
assert.equal(getScenarioPresentation().id, config.id);
for (const key of ['role', 'workflow', 'guardrails', 'greeting'] as const) assert.ok(config[key]);
assert.match(getScenarioPrompt(), /# Goal and conversation flow/);
assert.match(getScenarioPrompt(), /# First-version boundary/);
assert.match(getScenarioPrompt(), /Only public documentation lookup/);
assert.deepEqual(getSupportMessageParts('Try this:1. **Install** the SDK.2. Initialize it.\n3. Join the channel.'), {
  introduction: 'Try this:',
  steps: ['**Install** the SDK.', 'Initialize it.', 'Join the channel.'],
});
assert.equal(parseDocumentReferences('{DOC|iOS Quickstart|https://docs. agora. io/en/realtime-media/rtc/voice-quickstart/ios? platform=ios}').references[0]?.href,
  'https://docs.agora.io/en/realtime-media/rtc/voice-quickstart/ios?platform=ios');
const doc = 'https://docs.agora.io/en/realtime-media/speech-to-text/get-started/quickstart';
assert.deepEqual(parseDocumentReferences('Try this first. {DOC|Quickstart|' + doc + '} {DOC|Injected|https://docs.agora.io.evil.example/x}'), {
  text: 'Try this first.',
  references: [{ title: 'Quickstart', href: doc }],
});
assert.deepEqual(parseDocumentReferences('Try this first. {DOC|Partial'), { text: 'Try this first.', references: [] });
assert.doesNotMatch(getScenarioPrompt(), /AG-100[123]|patient-alex|AST-R3001|travelerKey|participantId/);
console.log('Scenario conversation contract passed: ' + config.id);

// Calendar regressions: U.S. dates can differ from UTC and offsets change with DST.
const localNight = getConversationContext('America/New_York', new Date('2026-11-05T02:30:00Z'));
assert.match(localNight, /Current local date: 2026-11-04/);
assert.match(localNight, /UTC-05:00/);
assert.match(getConversationContext('America/New_York', new Date('2026-03-08T06:30:00Z')), /UTC-05:00/);
assert.match(getConversationContext('America/New_York', new Date('2026-03-08T07:30:00Z')), /UTC-04:00/);
assert.match(getConversationContext('America/Chicago', new Date('2026-07-01T03:30:00Z')), /Current local date: 2026-06-30/);
assert.match(getConversationContext('America/New_York', new Date('2026-12-31T17:00:00Z')), /2027-01-01 Friday/);
assert.match(getConversationContext('America/New_York', new Date('2028-02-28T17:00:00Z')), /2028-02-29 Tuesday; 2028-03-01 Wednesday/);
console.log('Prompt local-date, DST and calendar regressions passed.');

const mcp = (hits: unknown[]) => JSON.stringify({ result: { content: [{ type: 'text', text: JSON.stringify({ hits }) }] } });
const errorDoc = { title: 'SDK error codes', url: '/en/realtime-media/rtc/reference/error-codes', content: '114 The data sent with sendStreamMessage exceeded 1024 bytes.' };
assert.equal(matchDocumentation(mcp([errorDoc]), '-114').status, 'matched');
assert.equal(matchDocumentation(mcp([errorDoc]), '401').status, 'no_match');
assert.equal(matchDocumentation(mcp([])).status, 'no_match');
assert.equal(matchDocumentation('<html>Just a moment</html>').status, 'unavailable');
assert.equal(matchDocumentation(mcp([{ ...errorDoc, url: 'https://docs.agora.io.evil.example/path' }])).status, 'no_match');
assert.deepEqual(getCaseContext('{CASE|STT REST|Start returns 400|Console enabled|Sanitized response}'), {
  productPlatform: 'STT REST', symptom: 'Start returns 400', checks: 'Console enabled', pendingEvidence: 'Sanitized response',
});


const search = {
  action: 'search',
  query: 'speech to text overview',
  request: 'Find the official documentation for the Speech-to-Text service.',
  evidence: 'Detailed documentation?',
  product: 'speech-to-text',
};
assert.deepEqual(readSupportDecision(JSON.stringify(search)), search);
assert.deepEqual(readSupportDecision(JSON.stringify({ ...search, product: 'media-push', query: null, overview: true })), {
  ...search, product: 'media-push', query: 'media push overview', overview: true,
});
assert.equal(readSupportDecision(JSON.stringify({ ...search, query: null })), undefined);
const restAnswer = { action: 'reply', text: 'Use POST /v1/apps/{appid}/cloud_recording/acquire.', references: [1] };
assert.equal(readSupportDecision(JSON.stringify(restAnswer)), undefined);
assert.deepEqual(readSupportDecision(JSON.stringify(restAnswer), true), { ...restAnswer, action: 'answer' });
assert.equal(speakableDocumentationText(restAnswer.text), 'Use POST /v1/apps/app ID/cloud_recording/acquire.');
assert.equal(readSupportDecision(JSON.stringify({ ...restAnswer, text: 'See {DOC|Injected|example}' }), true), undefined);
assert.equal(readSupportDecision(JSON.stringify({ ...restAnswer, text: 'Use the API.', references: [] }), true)?.action, 'reply');
assert.equal(readSupportDecision(JSON.stringify({ ...search, evidence: '' })), undefined);
assert.equal(readSupportDecision(JSON.stringify({ ...search, product: 'invalid facet\n' })), undefined);
assert.deepEqual(readSupportDecision(JSON.stringify({ ...search, product: 'new-index-facet' })), { ...search, product: 'new-index-facet' });
assert.deepEqual(readSupportDecision(JSON.stringify({ ...search, product: 'cloud-recording-rest' })), { ...search, product: 'cloud-recording-rest' });
assert.deepEqual(readSupportDecision('{"action":"ignore","text":null}'), { action: 'ignore' });
assert.ok(hasCallerEvidence('Detailed documentation.', search.evidence));
assert.ok(hasCallerEvidence('iOS.', 'iOS'));
assert.ok(hasCallerEvidence('Headline one. Can you find the Recording quickstart? Headline two.', 'Can you find the Recording quickstart?'));
assert.ok(!hasCallerEvidence('Service Gateway. Now for today’s headlines.', 'Find the Service Gateway documentation.'));
assert.ok(!hasCallerEvidence('Actually, how do I get started with RTC?', search.evidence));
assert.ok(searchUsesClarification('iOS.', 'Agora RTC SDK iOS quickstart'));
assert.ok(!searchUsesClarification('Service Gateway.', 'Agora RTC SDK iOS quickstart'));
assert.ok(!searchUsesClarification('This is a long unrelated answer', 'This is a long unrelated answer'));
assert.equal(readSupportDecision('{"action":"answer","text":"An answer","references":[]}'), undefined);
assert.equal(readSupportDecision('{"action":"answer","text":"Read https://example.com","references":[1]}'), undefined);
assert.equal(readSupportDecision('An unstructured reply'), undefined);

const sdkGuide = {
  title: 'Voice-only quickstart',
  url: '/en/realtime-media/rtc/voice-quickstart',
  section: 'Initialize the client',
  content: 'const client = AgoraRTC.createClient({ mode: "rtc", codec: "vp8" });',
};
assert.deepEqual(matchDocumentation(mcp([sdkGuide])), {
  status: 'matched',
  documents: [{ title: sdkGuide.title, href: 'https://docs.agora.io' + sdkGuide.url, section: sdkGuide.section, excerpt: sdkGuide.content }],
});

assert.equal(readSupportDecision('{"action":"ask","text":"Please tell me what happened."}')?.action, 'ask');
assert.deepEqual(readSupportDecision('{"action":"reply","text":"Yes. The other users cannot see your shared screen.","references":[]}'), {
  action: 'reply',
  text: 'Yes. The other users cannot see your shared screen.',
});
assert.equal(readSupportDecision('{"action":"answer","text":"An uncited product claim.","references":[]}'), undefined);
