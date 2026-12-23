import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConversationPanel, type TranscriptMessage } from '../components/agent-ui/conversation-panel';

import { MessageType, TurnStatus } from 'agora-agent-client-toolkit';
import { getMessageList, getCurrentInProgressMessage, normalizeTranscript, type SupportTranscriptItem } from '../lib/conversation';
import { createTranscriptCitations } from '../lib/transcript-citations';
import { QuickstartTranscriptPanel } from '../components/QuickstartTranscriptPanel';
import { DOC_RESULT_PREFIX } from '../lib/support-documentation';

const href = 'https://docs.agora.io/en/realtime-media/rtc/web';
const source = { title: 'Web SDK guide', href };
const fence = '```';
const code = 'const client = AgoraRTC.createClient({});\n  await client.join(appId, channelName, token, uid);';
function render(text: string, options: Partial<TranscriptMessage> = {}) {
  return renderToStaticMarkup(<ConversationPanel id="test" pending={false}
    messages={[{ id: '1', role: 'agent', text, ...options }]} />);
}
test('fenced code retains API names, whitespace and the paragraph after the block', () => {
  const html = render(['Example:', fence + 'javascript', code, fence, '**Next step**'].join('\n'));
  assert.match(html, /<pre><code[^>]*>/);
  assert.ok(html.includes(code));
  assert.match(html, /<strong>Next step<\/strong>/);
});
test('compacted transcript fences and open streaming fences display as code', () => {
  const flat = 'Example:' + fence + 'javascriptconst client = AgoraRTC.createClient({});';
  for (const [text, streaming] of [[flat, true], [flat + fence + 'Next step.', false]] as const) {
    const html = render(text, { streaming });
    assert.match(html, /<pre><code[^>]*>const client = AgoraRTC.createClient/);
    if (!streaming) assert.match(html, /<\/pre>[\s\S]*<p>Next step\.<\/p>/);
  }
});
test('legacy compact lists, emphasis and inline code render together', () => {
  const html = render('Try this:1. **Install** the SDK.2. Call `client.join`.');
  assert.match(html, /<ol[^>]*>[\s\S]*<li><strong>Install<\/strong>/);
  assert.match(html, /<li>Call <code>client\.join<\/code>\.<\/li>/);
});
test('verified references remain visible beside unfinished code', () => {
  const html = render(fence + 'js\n' + code, { references: [source, source] });
  assert.equal(html.split('href="' + href + '"').length, 2);
  assert.match(html, /Web SDK guide<\/a>/);
});
test('code containing a document marker or URL stays literal', () => {
  const marker = '{DOC|Guide|' + href + '}';
  const html = render(['Example:', fence, marker, href, fence, 'Then use `' + href + '`.'].join('\n'));
  assert.ok(html.includes(marker));
  assert.doesNotMatch(html, /href=/);
});
test('legacy references and official Markdown links keep their titles', () => {
  const html = render('Read [setup](' + href + '). {DOC|Guide|' + href + '#join}');
  assert.match(html, /<a[^>]+>setup<\/a>/);
  assert.match(html, /<a[^>]+>Guide<\/a>/);
});
test('explicit links stay within the documentation allowlist and images cannot load', () => {
  const html = render('[outside](https://example.org) ![diagram](https://example.org/image) <script>text</script>');
  assert.doesNotMatch(html, /<img|href=|<script/i);
  assert.match(html, /outside/);
});
test('caller text stays literal and ordinary assistant replies have no sources', () => {
  assert.doesNotMatch(render('**yes**', { role: 'user' }), /<strong>|<a /);
  assert.ok(render('**yes**', { role: 'user' }).includes('**yes**'));
  assert.doesNotMatch(render('Hello.'), /aria-label="Documentation"/);
});
function utterance(role: 'agent' | 'user', turn: number, text: string, status = TurnStatus.END): SupportTranscriptItem {
  return { uid: role === 'agent' ? '42' : '0', stream_id: 9, turn_id: turn, _time: 1711111111, text, status,
    metadata: role === 'agent' ? { object: MessageType.AGENT_TRANSCRIPTION, turn_status: status }
      : { object: MessageType.USER_TRANSCRIPTION, final: status === TurnStatus.END } };
}
const question = utterance('user', 1, 'How do I join?');
const answer = utterance('agent', 2, 'Use `client.join`.');
const receipt = { caller: '0:9:1', spoken: answer.text, references: [source] };
function panel(items: SupportTranscriptItem[]) {
  const transcript = normalizeTranscript(items, '100');
  return renderToStaticMarkup(<QuickstartTranscriptPanel agentUID="42"
    messageList={getMessageList(transcript)} currentInProgressMessage={getCurrentInProgressMessage(transcript)} />);
}
for (const timing of ['receipt first', 'subtitle first']) {
  test('verified link survives ' + timing + ' through the transcript panel', () => {
    const citations = createTranscriptCitations();
    const subtitles = [question, answer];
    citations.render(timing === 'receipt first' ? [question] : subtitles, '42');
    citations.record('cite', receipt);
    citations.record('cite', receipt);
    const rows = citations.render(subtitles, '42');
    assert.deepEqual(rows.map(item => item.references), [undefined, [source]]);
    const html = panel(rows);
    assert.match(html, /<code>client\.join<\/code>/);
    assert.equal(html.split('href="' + href + '"').length, 2);
  });
}
test('a late citation stays on its own question when the prior reply cannot be matched', () => {
  const citations = createTranscriptCitations();
  const items = [question, utterance('agent', 2, 'One moment.'), utterance('user', 3, 'A different problem.'), utterance('agent', 4, answer.text)];
  citations.render(items, '42');
  citations.record('late', receipt);
  const rows = citations.render(items, '42');
  assert.deepEqual(rows.map(item => item.references), [[source], undefined, undefined, undefined]);
  assert.match(panel(rows), /Web SDK guide<\/a>/);
  const paraphrase = [question, utterance('agent', 5, 'Join the channel with the client.')];
  assert.deepEqual(citations.render(paraphrase, '42').map(item => item.references), [undefined, [source]]);
});
test('loopback displays spoken text and attaches the verified snippet separately', () => {
  const citations = createTranscriptCitations(true);
  citations.record('loopback', { ...receipt, snippet: code });
  const transcript = [question, utterance('agent', 8, DOC_RESULT_PREFIX + '{}'), utterance('agent', 7, '{"action":"answer"}'), answer];
  const rows = citations.render(transcript, '42');
  assert.equal(rows.length, 2);
  assert.equal(rows[1].text, answer.text);
  assert.ok(panel(rows).includes(code));
  citations.discard('loopback');
  assert.doesNotMatch(panel(citations.render(transcript, '42')), /aria-label="Documentation"/);
});
test('interrupted and live turns preserve raw code, user identity and source scope', () => {
  const citations = createTranscriptCitations();
  citations.record('cite', receipt);
  const partial = utterance('agent', 2, 'Example:\n' + fence + 'js\n' + code, TurnStatus.IN_PROGRESS);
  for (const state of [TurnStatus.IN_PROGRESS, TurnStatus.INTERRUPTED]) {
    const html = panel(citations.render([question, { ...partial, status: state }], '42'));
    assert.ok(html.includes(code));
    assert.match(html, /Web SDK guide<\/a>/);
    assert.match(html, /You<time/);
    assert.equal(html.includes('>Live<'), state === TurnStatus.IN_PROGRESS);
  }
});
test('standard nested lists, hard breaks and literal numbered code stay intact', () => {
  const html = render('1. First\n   - **Nested**\n2. Second\n\n`1. A.2. B`\n\nLine one  \nLine two');
  assert.match(html, /<ul>[\s\S]*<strong>Nested<\/strong>/);
  assert.match(html, /<code>1\. A\.2\. B<\/code>/);
  assert.match(html, /Line one<br\s*\/?\s*>/);
});

test('citation matching cannot overwrite received subtitle formatting', () => {
  const citations = createTranscriptCitations();
  const spoken = ['Example:', fence + 'js', code, fence].join('\n');
  citations.record('verified', { ...receipt, spoken });
  const flat = utterance('agent', 2, spoken.replaceAll('\n', ''));
  const rows = citations.render([question, flat], '42');
  assert.equal(rows[1].text, flat.text);
  assert.deepEqual(rows[1].references, [source]);
});

test('a compact numbered list can start at the first character', () => {
  const html = render('1. **Install** the SDK.2. **Join** the channel.\n3. Publish.');
  assert.equal((html.match(/<li>/g) ?? []).length, 3);
  assert.match(html, /<li><strong>Join<\/strong> the channel\.<\/li>/);
});

test('a paraphrased hosted voice answer displays the verified example once', () => {
  const citations = createTranscriptCitations();
  const snippet = 'await player.start(track);';
  citations.record('native-example', { ...receipt, spoken: 'See the playback guide.', snippet });
  const rows = citations.render([question, utterance('agent', 2, 'Here is some code: ' + fence + 'javascriptconst bad = {};')], '42');
  const html = panel(rows);
  assert.equal(html.split(snippet).length, 2);
  assert.match(html, /<pre><code>/);
  assert.doesNotMatch(html, /javascriptconst/);
  assert.match(html, /Web SDK guide<\/a>/);
});

test('hosted subtitles can lose the newline after the language while retaining newlines inside code', () => {
  const html = render('Here is an example:' + fence + 'javascript' + code);
  assert.match(html, /<pre><code class="language-javascript">/);
  assert.ok(html.includes(code));
  assert.doesNotMatch(html, /javascriptconst/);
});

test('a hosted follow-up separates trailing speech and attributes only the repeated verified call', () => {
  const citations = createTranscriptCitations();
  const snippet = 'await client.join(appId, channel, token, uid);';
  citations.record('verified-search', { ...receipt, snippet });
  const followup = utterance('user', 3, 'Yes. Yes.');
  const longer = utterance('agent', 4, 'Example:' + fence + 'javascriptasync function connect(){\n' +
    '  const label = "Keep } in this string.";\n\n  ' + snippet + '\n  await client.publish(track);\n' +
    '}Replace the token with your value. Would you like any other help?');
  const rows = citations.render([question, answer, followup, longer], '42');
  const html = render(rows[3].text, { references: rows[3].references });
  assert.match(html, /await client\.publish\(track\);\n}\n<\/code><\/pre>/);
  assert.match(html, /<p>Replace the token with your value\. Would you like any other help\?<\/p>/);
  assert.match(html, /Source for <code>await client\.join\(appId, channel, token, uid\);<\/code>/);
  assert.match(html, /Web SDK guide<\/a>/);
  for (const text of ['Thanks!', 'Use ' + snippet, longer.text.replace(snippet, 'client.leave();')]) {
    const unrelated = citations.render([question, answer, followup, { ...longer, text }], '42')[3];
    assert.doesNotMatch(render(unrelated.text, { references: unrelated.references }), /Web SDK guide<\/a>/);
  }
});

test('closed fences, incomplete syntax and prose-like JavaScript strings keep their boundaries', () => {
  const invalid = 'const start = 1;\nconst broken = {\nReplace this value.';
  const closed = render([fence + 'javascript', invalid, fence, 'Next step.'].join('\n'));
  assert.ok(closed.includes('Replace this value.\n</code></pre>'));
  for (const text of [invalid, 'const message = "Done. Replace the value.";']) {
    assert.ok(render(fence + 'js\n' + text).includes('</code></pre>'));
    assert.doesNotMatch(render(fence + 'js\n' + text), /<p>Replace/);
  }
});

test('a current citation wins and a line from two caller turns ago is not attached', () => {
  const citations = createTranscriptCitations();
  const snippet = 'await client.join(appId, channel, token, uid);';
  citations.record('original', { ...receipt, snippet });
  const second = utterance('user', 3, 'Yes.');
  const other = utterance('agent', 4, 'Okay.');
  const third = utterance('user', 5, 'Show me that line.');
  const last = utterance('agent', 6, [fence + 'js', snippet, fence].join('\n'));
  const inputs = [question, answer, second, other, third, last];
  assert.equal(citations.render(inputs, '42').at(-1)?.references, undefined);
  citations.record('current', { caller: '0:9:5', spoken: last.text, references: [{title:'Current',href:href+'#current'}] });
  assert.deepEqual(citations.render(inputs, '42').at(-1)?.references, [{ title:'Current',href:href+'#current' }]);
});

test('hosted documentation never replaces actual speech or its follow-up question', () => {
  const citations = createTranscriptCitations();
  const snippet = 'await client.join(appId, channel, token, uid);';
  const raw = 'That joins the channel. Would you like details on obtaining a token?';
  citations.record('example', { ...receipt, spoken: 'See the example in the transcript.', snippet });
  const rows = citations.render([question, utterance('agent', 2, raw)], '42');
  assert.equal(rows[1].text, raw);
  const html = panel(rows);
  assert.match(html, /<p>That joins the channel\. Would you like details on obtaining a token\?<\/p>/);
  assert.ok(html.includes('Official example'));
  assert.ok(html.indexOf('Official example') < html.indexOf(snippet));
  assert.doesNotMatch(html, /See the example in the transcript/);
});

test('a pending example stays with its question and moves without duplicating or altering the answer', () => {
  const citations = createTranscriptCitations();
  const snippet = 'await player.start(track);';
  citations.record('pending', { ...receipt, snippet });
  const pending = citations.render([question], '42');
  assert.equal(pending[0].text, question.text);
  assert.match(panel(pending), /Official example/);
  const raw = utterance('agent', 2, 'Playback is ready. What do you hear?');
  const ready = citations.render([question, raw], '42');
  assert.equal(ready[0].references, undefined);
  assert.equal(ready[1].text, raw.text);
  assert.deepEqual(ready[1].references, [{ ...source, example: snippet }]);
  assert.equal(panel(ready).split('Official example').length, 2);
});

test('only the source containing the snippet gets an example when several documents are cited', () => {
  const citations = createTranscriptCitations();
  const snippet = 'await player.start(track);';
  const context = { title: 'Context', href: href + '#context', excerpt: 'Related explanation.' };
  citations.record('multiple', { ...receipt, snippet, references: [context, { ...source, excerpt: snippet }] });
  const rows = citations.render([question, answer], '42');
  assert.equal(rows[1].text, answer.text);
  assert.deepEqual(rows[1].references, [{ title: context.title, href: context.href }, { ...source, example: snippet }]);
});

test('hosted brace-leading speech is not mistaken for a loopback command', () => {
  const text = '{appId} is a placeholder. Would you like the official guide?';
  assert.equal(createTranscriptCitations().render([utterance('agent', 4, text)], '42')[0].text, text);
});
