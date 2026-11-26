import assert from 'node:assert/strict';
import {
  availableWindows, calendarUrl, createReceipt, followUpStatus, readSupportCases, SUPPORT_STORAGE_KEY,
} from '../lib/support-cases';
import { createSupportWorkflow, spokenCaseId } from '../lib/support-workflow';

const values = new Map<string, string>();
const storage: Storage = {
  get length() { return values.size; },
  clear: () => values.clear(),
  getItem: key => values.get(key) ?? null,
  key: index => [...values.keys()][index] ?? null,
  removeItem: key => { values.delete(key); },
  setItem: (key, value) => { values.set(key, value); },
};
let now = new Date('2026-03-06T21:00:00.000Z');
const speech: string[] = [];
let writes = 0;
function startCall() {
  return createSupportWorkflow({
    storage: () => storage,
    speak: async message => { speech.push(message); },
    saved: () => {},
    error: message => assert.fail(message),
    now: () => now,
    commit: async draft => {
      writes++;
      const receipt = createReceipt(draft, now);
      assert.ok(receipt);
      return receipt;
    },
  });
}

async function verify() {
  assert.equal(availableWindows(now)[0], '2026-03-09T18:00:00.000Z');
  assert.equal(availableWindows(new Date('2026-11-01T15:00:00Z'))[0], '2026-11-02T19:00:00.000Z');
  assert.equal(spokenCaseId('check case C.S. one two three, four five six'), 'CS-123456');
  for (const phrase of [
    'I want to create a ticket.',
    'Could you open a support case for me?',
    'Can you help me file a ticket?',
    'So you kinda help me to create a ticket.',
    '\u6211\u60f3\u5efa\u4e2a\u5de5\u5355',
    '\u53ef\u4ee5\u5e2e\u6211\u63d0\u4ea4\u4e00\u4e2a\u6280\u672f\u652f\u6301\u5de5\u5355\u5417\uff1f',
  ]) {
    const naturalRequest = startCall();
    assert.equal(naturalRequest.handlesCommand(phrase), true, phrase);
    await naturalRequest.userTurn(phrase);
    assert.match(speech.at(-1)!, /Briefly describe the issue/);
    assert.equal(writes, 0);
    naturalRequest.stop();
  }
  const presence = startCall();
  assert.equal(presence.handlesCommand('How do I create a ticket?'), false);
  assert.equal(presence.handlesCommand('I do not want to create a ticket.'), false);
  assert.equal(presence.handlesCommand('Still here?'), true);
  await presence.userTurn('Still here?');
  assert.equal(speech.at(-1), 'I’m here.');
  presence.stop();
  const first = startCall();
  await first.userTurn('My headphones will not charge.');
  await first.userTurn('I tried a different cable and outlet.');
  await first.userTurn('Schedule a follow-up');
  assert.match(speech.at(-1)!, /headphones will not charge.*different cable and outlet.*March 9/i);
  await first.userTurn('yes');
  assert.equal(writes, 0);
  first.agentTurn(speech.at(-1)!);
  await first.userTurn('Actually the charging port is loose.');
  await first.userTurn('confirm');
  assert.equal(writes, 0);
  first.agentTurn(speech.at(-1)!);
  await first.userTurn('yes, please confirm');
  await first.userTurn('confirm');
  assert.equal(writes, 1);
  const [original] = readSupportCases(storage);
  assert.equal(original.issue, 'the charging port is loose.');
  assert.equal(followUpStatus(original, Date.parse(original.startsAt)), 'Follow-up window in progress');
  assert.equal(followUpStatus(original, Date.parse(original.endsAt)), 'Follow-up window passed');
  const escalation = startCall();
  await escalation.userTurn('The Agora Web SDK reports an error.');
  await escalation.offerFollowUp(
    ['Agora Web SDK error', 'RTC data stream error', 'RTC error code'],
    '{CASE|Agora RTC Web SDK|The SDK reports an error||Failing operation}',
  );
  assert.match(speech.at(-1)!, /The SDK reports an error.*Say confirm to save/i);
  assert.equal(writes, 1);
  escalation.agentTurn(speech.at(-1)!);
  await escalation.userTurn('confirm');
  assert.equal(writes, 2);
  assert.match(readSupportCases(storage)[0].steps.join(' '), /Documentation searched: Agora Web SDK error/);
  values.set(SUPPORT_STORAGE_KEY, JSON.stringify([original]));
  writes = 1;
  escalation.stop();
  first.stop();

  now = new Date('2026-03-09T20:01:00Z');
  const later = startCall();
  await later.userTurn('Check case ' + original.id);
  assert.match(speech.at(-1)!, /charging port is loose.*window passed.*reschedule/i);
  await later.userTurn('reschedule');
  later.agentTurn(speech.at(-1)!);
  await later.userTurn('confirm');
  assert.equal(writes, 2);
  const records = readSupportCases(storage);
  assert.equal(records.length, 1);
  const [updated] = records;
  assert.equal(updated.id, original.id);
  assert.equal(updated.createdAt, original.createdAt);
  assert.equal(updated.startsAt, '2026-03-10T18:00:00.000Z');
  const link = new URL(calendarUrl(updated));
  assert.equal(link.searchParams.get('dates'), '20260310T180000Z/20260310T200000Z');
  assert.equal(link.searchParams.get('ctz'), 'America/New_York');
  assert.ok(!link.toString().includes('charging'));
  assert.equal(createReceipt({ ...updated, startsAt: original.startsAt }, now), null);
  await later.userTurn('reschedule');
  later.agentTurn(speech.at(-1)!);
  await later.userTurn('no');
  assert.equal(writes, 2);
  assert.equal(JSON.parse(storage.getItem(SUPPORT_STORAGE_KEY)!).length, 1);
  later.stop();

  const structured = startCall();
  await structured.userTurn('My STT start request returns HTTP 400.');
  structured.agentTurn('{CASE|Real-Time STT REST|Start returns HTTP 400|STT is enabled in Console|Sanitized response}');
  await structured.userTurn('Schedule a follow-up');
  assert.match(speech.at(-1)!, /STT REST.*Start returns HTTP 400.*enabled in Console.*Sanitized response/i);
  structured.agentTurn(speech.at(-1)!);
  await structured.userTurn('confirm');
  const [record] = readSupportCases(storage);
  assert.deepEqual(record.context, {
    productPlatform: 'Real-Time STT REST',
    symptom: 'Start returns HTTP 400',
    checks: 'STT is enabled in Console',
    pendingEvidence: 'Sanitized response',
  });
  structured.stop();

  const reopened = startCall();
  await reopened.userTurn('Check case ' + record.id);
  assert.match(speech.at(-1)!, /STT REST.*HTTP 400.*enabled in Console.*Sanitized response/i);
  reopened.stop();
}

verify().then(() => console.log('Support voice confirmation, lookup, reschedule and calendar passed.'))
  .catch(error => { console.error(error); process.exitCode = 1; });
