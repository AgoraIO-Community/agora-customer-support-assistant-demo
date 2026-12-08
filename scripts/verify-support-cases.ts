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
function startCall(overrides: Partial<Parameters<typeof createSupportWorkflow>[0]> = {}) {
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
    ...overrides,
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
  for (const [phrase, reply] of [
    ['Show me the ticket.', /draft.*headphones/i],
    ['Show me the calendar.', /proposed follow-up.*March 9/i],
    ['\u8ba9\u6211\u770b\u5230 ticket', /draft.*headphones/i],
    ['\u8ba9\u6211\u770b\u5230 Calendar', /proposed follow-up.*March 9/i],
  ] as const) {
    const call = startCall();
    await call.userTurn('My headphones will not charge.');
    await call.userTurn('Create a ticket');
    const proposal = speech.at(-1)!;
    call.agentTurn(proposal);
    assert.equal(call.handlesCommand(phrase), true, phrase);
    await call.userTurn(phrase);
    assert.match(speech.at(-1)!, reply);
    assert.equal(writes, 0);
    await call.userTurn('confirm');
    assert.equal(writes, 1);
    assert.deepEqual(readSupportCases(storage)[0].steps, []);
    call.stop();
    storage.clear();
    writes = 0;
  }
  const pendingReceipt = Promise.withResolvers<void>();
  const reviewEvents: Array<string | undefined> = [];
  const interruptible = startCall({
    draftChanged: draft => reviewEvents.push(draft?.issue),
    commit: async draft => {
      await pendingReceipt.promise;
      return createReceipt(draft, now)!;
    },
  });
  await interruptible.userTurn('My headphones will not charge.');
  await interruptible.userTurn('create a ticket');
  interruptible.agentTurn(speech.at(-1)!);
  const saving = interruptible.userTurn('confirm');
  await interruptible.userTurn('cancel');
  pendingReceipt.resolve();
  await saving;
  assert.deepEqual(reviewEvents, ['My headphones will not charge.', undefined]);
  assert.equal(readSupportCases(storage).length, 0);
  interruptible.stop();

  const withoutTicket = startCall();
  for (const phrase of ['Show me the ticket', 'Show me the calendar']) {
    assert.equal(withoutTicket.handlesCommand(phrase), true);
    await withoutTicket.userTurn(phrase);
    assert.match(speech.at(-1)!, /six-digit case number/i);
  }
  assert.equal(writes, 0);
  withoutTicket.stop();

  const draftChanges = startCall();
  await draftChanges.userTurn('My speakers keep disconnecting.');
  await draftChanges.userTurn('Create a ticket');
  await draftChanges.userTurn('Add that to the ticket');
  await draftChanges.userTurn('Skip that');
  assert.match(speech.at(-1)!, /draft is ready for your review/i);
  const beforeEscalation = speech.at(-1);
  await draftChanges.offerFollowUp(
    ['RTC timeout', 'RTC reconnect', 'RTC state'],
    '{CASE|RTC|A separate issue||}',
  );
  assert.equal(speech.at(-1), beforeEscalation);
  await draftChanges.userTurn('Change the follow-up time');
  assert.match(speech.at(-1)!, /March 10.*say confirm to save/i);
  draftChanges.agentTurn(speech.at(-1)!);
  await draftChanges.userTurn('Show me the calendar');
  assert.match(speech.at(-1)!, /proposed follow-up.*March 10/i);
  await draftChanges.userTurn('Show me the recorded issue');
  assert.match(speech.at(-1)!, /draft.*speakers/i);
  assert.equal(writes, 0);
  await draftChanges.userTurn('confirm');
  assert.equal(writes, 1);
  const [changedDraft] = readSupportCases(storage);
  assert.equal(changedDraft.issue, 'My speakers keep disconnecting.');
  assert.deepEqual(changedDraft.steps, []);
  assert.equal(changedDraft.startsAt, availableWindows(now)[1]);
  draftChanges.stop();
  storage.clear();
  writes = 0;

  const presence = startCall();
  assert.equal(presence.handlesCommand('How do I create a ticket?'), false);
  assert.equal(presence.handlesCommand('I do not want to create a ticket.'), false);
  assert.equal(presence.handlesCommand('Still here?'), true);
  await presence.userTurn('Still here?');
  assert.equal(speech.at(-1), 'I’m here.');
  const greeting = 'Hello. Can you hear me? Please say hello.';
  assert.equal(presence.handlesCommand(greeting), true);
  await presence.userTurn(greeting);
  assert.equal(speech.at(-1), 'I’m here. I can hear you.');
  assert.equal(presence.handlesCommand('Hi.'), true);
  await presence.userTurn('Hi.');
  assert.equal(speech.at(-1), 'Hi! How can I help?');
  const productQuestion = 'Can you hear me? How do I find my Agora App ID?';
  assert.equal(presence.handlesCommand(productQuestion), false);
  const previousSpeechCount = speech.length;
  await presence.userTurn(productQuestion);
  assert.equal(speech.length, previousSpeechCount);
  presence.stop();
  const first = startCall();
  await first.userTurn('My headphones will not charge.');
  await first.userTurn('I tried a different cable and outlet.');
  await first.userTurn('Schedule a follow-up');
  assert.match(speech.at(-1)!, /headphones will not charge.*different cable and outlet.*March 9/i);
  await first.userTurn('yes');
  assert.equal(writes, 0);
  first.agentTurn(speech.at(-1)!);
  await first.userTurn('Change the ticket issue to the charging port is loose.');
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
  const multitask = startCall();
  await multitask.userTurn('My speakers keep disconnecting.');
  await multitask.userTurn('Create a ticket');
  multitask.agentTurn(speech.at(-1)!);
  const previousReply = speech.at(-1);
  for (const phrase of [
    'I swapped the cable while troubleshooting.',
    'Who receives this ticket?',
    'Why does the endpoint on ticket ' + original.id + ' return HTTP 400?',
    'Wait.',
    'Wait a second.',
  ]) {
    assert.equal(multitask.handlesCommand(phrase), false, phrase);
    await multitask.userTurn(phrase);
    assert.equal(speech.at(-1), previousReply);
  }
  const missingId = original.id === 'CS-000000' ? 'CS-999999' : 'CS-000000';
  await multitask.userTurn('Check ticket ' + missingId);
  assert.match(speech.at(-1)!, /could not find that case/i);
  await multitask.userTurn('Check ticket ' + original.id);
  assert.match(speech.at(-1)!, /charging port is loose/i);
  await multitask.userTurn('Show me the ticket');
  assert.match(speech.at(-1)!, /draft.*speakers/i);
  await multitask.userTurn('Change the ticket issue');
  assert.match(speech.at(-1)!, /what should the ticket say the issue is/i);
  await multitask.userTurn('The speakers disconnect during calls.');
  assert.match(speech.at(-1)!, /speakers disconnect during calls.*say confirm to save/i);
  await multitask.userTurn('Could you add that to the ticket?');
  assert.match(speech.at(-1)!, /what should i add/i);
  await multitask.userTurn('confirm');
  assert.equal(writes, 1);
  await multitask.userTurn('I tried a different cable.');
  assert.match(speech.at(-1)!, /different cable.*say confirm to save/i);
  assert.equal(writes, 1);
  multitask.agentTurn(speech.at(-1)!);
  await multitask.userTurn('confirm');
  assert.equal(writes, 2);
  assert.deepEqual(readSupportCases(storage)[0].steps, ['I tried a different cable.']);
  assert.equal(readSupportCases(storage)[0].issue, 'The speakers disconnect during calls.');
  multitask.stop();
  values.set(SUPPORT_STORAGE_KEY, JSON.stringify([original]));
  writes = 1;
  const cancelled = startCall();
  await cancelled.userTurn('My speaker is distorted.');
  await cancelled.userTurn('Create a ticket');
  cancelled.agentTurn(speech.at(-1)!);
  await cancelled.userTurn('Cancel the ticket');
  await cancelled.userTurn('confirm');
  assert.equal(writes, 1);
  cancelled.stop();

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
  const savedMessageIds: string[] = [];
  const saveReady = Promise.withResolvers<void>();
  const later = startCall({
    saved: (_, messageId) => { savedMessageIds.push(messageId); },
    commit: async draft => {
      writes++;
      await saveReady.promise;
      const receipt = createReceipt(draft, now);
      assert.ok(receipt);
      return receipt;
    },
  });
  await later.userTurn('Check case ' + original.id, 'lookup-message');
  assert.match(speech.at(-1)!, /charging port is loose.*window passed.*reschedule/i);
  await later.userTurn('Show me the calendar', 'calendar-message');
  assert.match(speech.at(-1)!, /saved follow-up.*Add to Google Calendar/i);
  assert.equal(writes, 1);
  await later.userTurn('reschedule');
  later.agentTurn(speech.at(-1)!);
  const pendingSave = later.userTurn('confirm', 'confirm-message');
  assert.equal(writes, 2);
  await later.userTurn('I have another question.', 'later-message');
  saveReady.resolve();
  await pendingSave;
  assert.deepEqual(savedMessageIds, ['lookup-message', 'calendar-message', 'confirm-message']);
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
