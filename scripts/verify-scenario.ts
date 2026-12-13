import { findDocumentedCall, findProductOverview, quickstartQuery, correctDocumentationSearch, documentationCandidates, refineDocumentationSearch, resolveGroundedSources, hasCallerEvidence, readSupportDecision, supportResponseFormat, matchDocumentation, searchUsesClarification, speakableDocumentationText } from '../lib/support-documentation';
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
assert.match(getScenarioPrompt(), /General support, summaries and documentation questions require no identification/);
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
  action: 'search' as const,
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
assert.deepEqual(readSupportDecision(JSON.stringify({ ...restAnswer, action: 'answer', quotes: ['POST /v1/apps/{appid}/cloud_recording/acquire'] })), {
  ...restAnswer, action: 'answer', quotes: ['POST /v1/apps/{appid}/cloud_recording/acquire'],
});
assert.equal(speakableDocumentationText(restAnswer.text), 'Use POST /v1/apps/app ID/cloud_recording/acquire.');
assert.equal(readSupportDecision(JSON.stringify({ ...restAnswer, text: 'See {DOC|Injected|example}' })), undefined);
assert.equal(readSupportDecision(JSON.stringify({ ...restAnswer, text: 'Use the API.', references: [] }))?.action, 'reply');
assert.equal(readSupportDecision(JSON.stringify({ ...search, evidence: '' }))?.action, 'search');
assert.equal(readSupportDecision(JSON.stringify({ ...search, product: 'invalid facet\n' })), undefined);
assert.deepEqual(readSupportDecision(JSON.stringify({ ...search, product: 'new-index-facet' })), { ...search, product: 'new-index-facet' });
assert.deepEqual(readSupportDecision(JSON.stringify({ ...search, product: 'cloud-recording-rest' })), { ...search, product: 'cloud-recording-rest' });
assert.ok(!supportResponseFormat([]).json_schema.schema.properties.action.enum.includes('ignore'));
assert.equal(readSupportDecision('{"action":"ignore","text":"Hello!"}'), undefined);
// The early answer never supplies its own evidence. Only its public search plan is retained.
const premature = JSON.stringify({ ...search, action: 'answer', text: 'An unverified claim.', references: [1], quotes: ['Invented citation.'] });
assert.deepEqual(readSupportDecision(premature, 'What are the setup steps?'), {
  ...search, request: 'What are the setup steps?', evidence: 'What are the setup steps?',
});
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

// The first failed production turn had no saved decision. The later capture
// contains valid JSON with quoted evidence and unused fields on an answer.
const captionRequest = 'How do I add real time captions to my Agora web app?';
const capturedSearch = { ...search, query: 'Agora RTC add real time captions', request: captionRequest, evidence: '"' + captionRequest + '"', product: 'rtc' };
assert.deepEqual(readSupportDecision(JSON.stringify(capturedSearch)), capturedSearch);
assert.ok(hasCallerEvidence(captionRequest, capturedSearch.evidence));
assert.equal(readSupportDecision(JSON.stringify({ ...capturedSearch, action: 'answer', references: [1], quotes: ['"An exact source quote."'], text: 'A short reply.' }))?.action, 'answer');
assert.equal(readSupportDecision('{"action":"answer",'), undefined);
assert.equal(readSupportDecision('{"action":"follow_up","text":null}')?.action, 'follow_up');

const inlineCall = "Use the following code: `AgoraRTC.createScreenVideoTrack({ encoderConfig: '1080p_1', }).then(localScreenTrack => { /* ... */ });`.";
const inlineAnswer = { action: 'answer', references: [1], quotes: ['To create a screen sharing track'], text: inlineCall };
assert.equal(readSupportDecision(JSON.stringify(inlineAnswer))?.action, 'answer');
assert.deepEqual(readSupportDecision(JSON.stringify(inlineAnswer)), { ...inlineAnswer, text: 'Use the following code: AgoraRTC.createScreenVideoTrack.' });
assert.equal(readSupportDecision(JSON.stringify({ ...inlineAnswer, text: inlineCall + ' {DOC|x|evil}' })), undefined);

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

const heading = { ...sdkGuide, content: sdkGuide.section };
const grouped = matchDocumentation(mcp([heading, errorDoc, { ...sdkGuide, url: '/en/another' }, sdkGuide]));
assert.ok(grouped.status === 'matched');
assert.equal(grouped.documents.length, 3);
assert.equal(grouped.documents[0].excerpt, sdkGuide.content);

const platformHits = matchDocumentation(mcp([
  { ...sdkGuide, platform: ['ios'], content: 'Initialize the native video view.' },
  { ...sdkGuide, platform: ['web'], content: 'Create a screen video track in the browser.' },
  { ...sdkGuide, url: '/en/service/setup', platform: [], content: 'Enable the service on the server.' },
]), '', false, 'web');
assert.ok(platformHits.status === 'matched');
assert.deepEqual(platformHits.documents.map(doc => doc.excerpt), ['Create a screen video track in the browser.', 'Enable the service on the server.']);
const discovery = { ...capturedSearch, platform: 'web', integration: true };
assert.deepEqual(refineDocumentationSearch(discovery, { ...search, query: 'quickstart', quickstart: true }), {
  ...discovery, product: search.product, query: 'quickstart',
});
assert.deepEqual(refineDocumentationSearch(discovery, discovery), discovery);

assert.equal(readSupportDecision('{"action":"ask","text":"Please tell me what happened."}')?.action, 'ask');
assert.deepEqual(readSupportDecision('{"action":"reply","text":"Yes. The other users cannot see your shared screen.","references":[]}'), {
  action: 'reply',
  text: 'Yes. The other users cannot see your shared screen.',
});
assert.equal(readSupportDecision('{"action":"answer","text":"An uncited product claim.","references":[]}'), undefined);

// A correction keeps the original task and excludes rejected sources in later searches.
const priorSource = {
  title: 'Prior guide',
  href: 'https://docs.agora.io/en/product/guide',
  section: 'Setup',
  excerpt: 'Install the SDK before initializing the client.',
};
const replacement = {
  ...priorSource,
  href: 'https://docs.agora.io/en/product/quickstart',
  excerpt: 'Initialize the client with the platform-specific SDK.',
};
const correction = readSupportDecision(JSON.stringify({
  ...search, action: 'correct', query: 'service getting started', request: 'Wrong link',
  evidence: 'That is the wrong link.', references: [1], product: null,
}));
assert.ok(correction?.action === 'correct');
const corrected = correctDocumentationSearch(search, correction, new Map([[1, priorSource]]), new Set());
assert.equal(corrected.search.request, search.request);
assert.equal(corrected.search.product, undefined);
assert.equal(corrected.search.query, correction.query);
assert.ok(corrected.excludedLinks.has(priorSource.href));
assert.deepEqual(documentationCandidates({
  status: 'matched', documents: [{ ...priorSource, href: priorSource.href + '#setup' }, replacement],
}, corrected.excludedLinks), [replacement]);

const activeCandidates = new Map([[2, replacement]]);
const grounded = { action: 'answer' as const, text: 'Initialize the SDK client.', references: [2], quotes: [replacement.excerpt] };
assert.deepEqual(resolveGroundedSources(grounded, activeCandidates), [replacement]);
const consoleSource = {
  title: 'Console overview', href: 'https://docs.agora.io/en/introduction/console-setup',
  section: 'Credentials',
  excerpt: 'Select Manage credentials on the project card. Select the copy icon next to App ID.',
};
const consoleSources = new Map([[1, consoleSource]]);
const consoleAnswer = {
  action: 'answer' as const, text: 'Open Manage credentials and copy the App ID.', references: [1],
  quotes: ['Select Manage credentials on the project card.', 'Select the copy icon next to App ID.'],
};
assert.deepEqual(resolveGroundedSources(consoleAnswer, consoleSources), [consoleSource]);
assert.equal(resolveGroundedSources({ ...consoleAnswer, quotes: [...consoleAnswer.quotes, 'An unsupported third quote.'] }, consoleSources), undefined);
assert.deepEqual(resolveGroundedSources({ ...grounded, quotes: ['“' + replacement.excerpt + '”'] }, activeCandidates), [replacement]);
assert.equal(resolveGroundedSources({ ...grounded, references: [1] }, activeCandidates), undefined);
assert.equal(resolveGroundedSources({ ...grounded, quotes: [priorSource.excerpt] }, activeCandidates), undefined);
assert.equal(resolveGroundedSources({ ...grounded, quotes: [] }, activeCandidates), undefined);
assert.equal(resolveGroundedSources({ ...grounded, references: [2, 2], quotes: [replacement.excerpt, replacement.excerpt] }, activeCandidates), undefined);
assert.equal(refineDocumentationSearch(search, { ...search, query: search.query.toUpperCase() }), undefined);
// Page and character limits apply after the tool has seen all eligible passages.
const unrelated = { ...sdkGuide, title: 'Reference index', section: 'Overview', content: 'General introductory text.' };
const instruction = 'The calibration interval must be configured on the controller.';
const laterHit = { ...unrelated, url: '/en/example/configuration', title: 'Configuration',
  content: 'General introductory text. '.repeat(100) + instruction };
const scattered = [1, 2, 3, 4].map(id => ({ ...unrelated, url: '/en/example/page-' + id }));
const selected = matchDocumentation(mcp([...scattered, laterHit]), '', false, '', '', { terms: ['calibration interval'] });
assert.ok(selected.status === 'matched');
assert.ok(selected.documents[0].excerpt.includes(instruction));
assert.equal(selected.documents[0].href, 'https://docs.agora.io/en/example/configuration');
assert.equal(matchDocumentation(mcp(scattered), '', false, '', '', { terms: ['calibration interval'] }).status, 'no_match');

console.log('Documentation correction, exclusions and citation grounding passed.');

assert.equal(quickstartQuery('How do I build an Agora voice agent?'), 'voice agent quickstart');
assert.equal(quickstartQuery('How to set up an Agora Web RTC app'), 'web rtc app quickstart');
assert.equal(matchDocumentation(mcp([{ ...sdkGuide, title: 'Start an agent', url: '/en/api-reference/agent/start' }]), '', true).status, 'no_match');
assert.equal(matchDocumentation(mcp([sdkGuide]), '', true).status, 'matched');

const overviewSource = { ...priorSource, href: 'https://docs.agora.io/en/media/example-service', title: 'Example service overview' };
const overviewSearch = { ...search, product: 'example-service', overview: true };
assert.equal(findProductOverview(overviewSearch, [overviewSource]), overviewSource);
assert.equal(findProductOverview({ ...overviewSearch, product: 'another-service' }, [overviewSource]), undefined);
assert.equal(findProductOverview({ ...overviewSearch, overview: false }, [overviewSource]), undefined);


// The live Agent proposed a numbered answer before any reference existed.
// Its legal JSON contained JavaScript object literals in the speech field.
const prematureExample = {
  action: 'answer', query: 'join channel web sdk', request: 'Show a JavaScript example',
  product: 'rtc', text: 'Use this code: const client = AgoraRTC.createClient({mode: "rtc"}); await client.join(appId, channel, token, uid);',
  quotes: ['Not returned by the documentation service.'], references: [1],
};
const recovered = readSupportDecision(JSON.stringify(prematureExample), prematureExample.request);
assert.equal(recovered?.action, 'search');
assert.ok(recovered?.action === 'search');
assert.equal(recovered.exampleMethod, 'client.join');
assert.equal('references' in recovered, false);
assert.equal('text' in recovered, false);
const otherSdk = { ...recovered, product: 'another-sdk', exampleMethod: 'player.start' };
const supported = { ...priorSource, product: 'another-sdk', excerpt: 'Start playback.\nawait player.start(track);' };
const wrongSdk = { ...supported, product: 'other-product', title: 'Quickstart' };
assert.deepEqual(findDocumentedCall(otherSdk, [wrongSdk, supported]), { source: supported, snippet: 'await player.start(track);' });
assert.equal(findDocumentedCall(otherSdk, [wrongSdk, { ...supported, excerpt: 'See player.start(track) for details.' }]), undefined);
assert.equal(findDocumentedCall({ ...otherSdk, action: 'correct' }, [supported]), undefined);
const supportedAnswer = { action: 'answer' as const, text: 'Use the example in the transcript.', references: [1],
  quotes: ['Start playback.'], snippet: 'await player.start(track);' };
const availableSources = new Map([[1, supported]]);
assert.deepEqual(resolveGroundedSources(supportedAnswer, availableSources), [supported]);
assert.equal(resolveGroundedSources({ ...supportedAnswer, snippet: 'await player.stop(track);' }, availableSources), undefined);
assert.equal(readSupportDecision(JSON.stringify({ ...supportedAnswer, snippet: '{DOC|fake|url}' })), undefined);
