import assert from 'node:assert/strict';
import test from 'node:test';
import { POST as execute } from '../app/api/support/execute/route';
import { createSupportClient, SAMPLE_IDENTITY, type Activity } from '../lib/support-client';
import { availableWindows, readSupportCases, SUPPORT_STORAGE_KEY } from '../lib/support-cases';
import { signSupport } from '../lib/support-dispatch';
import { documentationFallback, supportResultForModel } from '../lib/support-model-result';
import { waitForReceipt } from '../lib/support-receipt';
import { executeSupportTool, seedCustomers, seedHistory, type ToolCall, type ToolResult } from '../lib/support-tools';

process.env.NEXT_AGORA_APP_CERTIFICATE = 'a'.repeat(32);

test('documentation misses produce an immediate explicit fallback', () => {
  assert.match(documentationFallback('no_match'), /could not find.*official documentation/i);
  assert.match(documentationFallback('unavailable'), /could not reach.*official documentation/i);
  assert.doesNotMatch(documentationFallback('no_match'), /https?:\/\//);
  assert.doesNotMatch(documentationFallback('unavailable'), /https?:\/\//);
});

function hostedSession(initialRecords: string, callerTurn?: () => string, callerText?: () => string,
  acknowledge: (entry: Activity, turn?: string) => Promise<void> = async () => {}) {
  const values = new Map([[SUPPORT_STORAGE_KEY, initialRecords]]);
  let writes = 0;
  const storage: Storage = {
    get length() { return values.size; },
    key: index => [...values.keys()][index] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem(key, value) { writes++; values.set(key, value); },
    removeItem: key => { values.delete(key); },
    clear: () => values.clear(),
  };
  const session = { channel: 'support-regression', uid: '1001', exp: Date.now() + 60000 };
  let acknowledgment: { sealed: string; failed: boolean } | undefined;
  const receive = createSupportClient({
    storage, ...session, callerTurn, callerText, identity: () => SAMPLE_IDENTITY, active: () => true,
    display() {}, acknowledge,
    async request(path, init) {
      if (path === '/api/support/execute') return execute(new Request('http://localhost' + path, init));
      assert.equal(path, '/api/support/dispatch');
      acknowledgment = JSON.parse(String(init?.body));
      return Response.json({ acknowledged: true });
    },
  });
  async function invoke(call: ToolCall, operation: string = crypto.randomUUID()): Promise<Omit<ToolResult, 'status' | 'ticket' | 'history'> & {
    ticket?: Partial<NonNullable<ToolResult['ticket']>>;
    status: string; saved?: boolean; draftId?: string; issue?: string; ticketId?: string; proposedWindow?: { startsAt: string; label: string };
    offeredWindows?: { id: string; label: string }[];
    onSelection?: { tool: string; arguments: Record<string, unknown> };
    onConfirmation?: { tool: string; arguments: Record<string, unknown> };
  }> {
    const deadline = Date.now() + 10000;
    const request = signSupport({ ...session, operation, call, deadline });
    acknowledgment = undefined;
    await receive(operation, request, undefined, deadline);
    assert.ok(acknowledgment);
    return waitForReceipt(request, deadline, call, async () => acknowledgment);
  }
  return { invoke, storage, writes: () => writes };
}

const escalate = (ticketId: string): ToolCall => ({
  name: 'escalate_ticket',
  arguments: { ticketId, queue: 'Technical Support', summary: 'Microphone is silent.', reason: 'Caller requested help.' },
});

test('a fresh session escalates the named existing ticket', async () => {
  const ticket = { ...seedHistory(seedCustomers[0]), id: 'CS-114615', notes: ['Checked permissions.'] };
  const sameCustomerTicket = seedHistory(seedCustomers[0]);
  const otherCustomerTicket = seedHistory(seedCustomers[1]);
  const { invoke, storage, writes } = hostedSession(JSON.stringify([sameCustomerTicket, ticket, otherCustomerTicket]));
  assert.equal((await invoke(escalate(ticket.id))).status, 'saved');
  const records = readSupportCases(storage);
  assert.equal(records.length, 3);
  const updated = records.find(t => t.id === ticket.id);
  assert.deepEqual(updated?.notes, ticket.notes);
  assert.deepEqual(updated?.notices?.map(n => n.kind), ['handoff']);
  assert.deepEqual(records.find(t => t.id === sameCustomerTicket.id), sameCustomerTicket);
  assert.deepEqual(records.find(t => t.id === otherCustomerTicket.id), otherCustomerTicket);
  assert.equal((await invoke(escalate(otherCustomerTicket.id))).status, 'error');
  assert.equal((await invoke(escalate('CS-999999'))).status, 'error');
  assert.equal(writes(), 1);
  assert.equal((await invoke(escalate(''))).status, 'saved');
  assert.equal(readSupportCases(storage).length, 4);
});

test('resolving a handed-off ticket confirms the saved status', async t => {
  const { invoke, storage } = hostedSession('[]');
  const handoff = await invoke(escalate(''));
  assert.equal(handoff.status, 'saved');
  assert.match(handoff.message, /No human agent was contacted/);
  assert.match(handoff.message, /simulated Technical Support queue.*Microphone is silent/);
  const [before] = readSupportCases(storage);
  const resolved = await invoke({ name: 'update_ticket', arguments: { ticketId: before.id, status: 'resolved' } });
  assert.equal(resolved.status, 'saved');
  assert.ok(resolved.message.includes(before.id));
  assert.match(resolved.message, /resolved/);
  assert.doesNotMatch(resolved.message, /Technical Support|Microphone is silent/);
  const [after] = readSupportCases(storage);
  assert.equal(after.status, 'resolved');
  assert.deepEqual(after.handoff, before.handoff);
  assert.deepEqual(after.notices, before.notices);

  t.mock.method(storage, 'setItem', () => { throw new Error('Storage unavailable'); });
  const reopen: ToolCall = { name: 'update_ticket', arguments: { ticketId: before.id, status: 'open' } };
  for (const call of [reopen, escalate(before.id)]) {
    const failed = await invoke(call);
    assert.equal(failed.status, 'error');
    assert.match(failed.message, /could not save/i);
  }
  assert.deepEqual(readSupportCases(storage), [after]);
});

test('replaying an earlier handoff does not announce the later queue or write again', async () => {
  const { invoke, storage, writes } = hostedSession('[]');
  const first = escalate('');
  await invoke(first, 'original-handoff');
  const [ticket] = readSupportCases(storage);
  const next = escalate(ticket.id);
  next.arguments.queue = 'Account Support';
  await invoke(next);
  const replay = await invoke(first, 'original-handoff');
  assert.equal(replay.status, 'saved');
  assert.match(replay.message, /already recorded.*No human agent was contacted/);
  assert.doesNotMatch(replay.message, /Account Support/);
  assert.equal(readSupportCases(storage)[0].handoff?.queue, 'Account Support');
  assert.equal(writes(), 2);
});

test('hosted search and citation work with corrupt ticket storage', async t => {
  const corrupted = '[invalid JSON';
  const { invoke, storage, writes } = hostedSession(corrupted);
  const quote = 'Select Manage credentials.';
  const hit = { title: 'Setup', url: 'https://docs.agora.io/en/introduction/setup', content: quote };
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    result: { content: [{ type: 'text', text: JSON.stringify({ hits: [hit] }) }] },
  }));
  assert.equal((await invoke({ name: 'search_documentation', arguments: { mode: 'new', query: 'Manage credentials' } })).status, 'evidence');
  const cited = await invoke({ name: 'cite_documentation', arguments: { reference: '1', quote, answer: quote } });
  assert.equal(cited.status, 'cited');
  assert.equal(cited.message, quote);
  const rejected = await invoke(escalate(''));
  assert.equal(rejected.status, 'error');
  assert.match(rejected.message, /read.*saved tickets/i);
  assert.equal(writes(), 0);
  assert.equal(storage.getItem(SUPPORT_STORAGE_KEY), corrupted);
});

for (const outcome of ['no_match', 'unavailable'] as const) {
  test(`a corrected consultation with ${outcome} cannot cite the previous guide or write a ticket`, async t => {
    let caller = 'cloud recording';
    const { invoke, writes } = hostedSession('[]', () => caller, () => caller);
    const hit = { title: 'Recording guide', url: 'https://docs.agora.io/en/cloud-recording/overview',
      content: 'Record the channel to cloud storage.' };
    let corrected = false;
    const upstream = t.mock.method(globalThis, 'fetch', async () => {
      if (corrected && outcome === 'unavailable') throw new DOMException('Timed out', 'TimeoutError');
      const hits = corrected ? [] : [hit];
      return Response.json({ result: { content: [{ type: 'text', text: JSON.stringify({ hits }) }] } });
    });
    const cite = { name: 'cite_documentation', arguments: { reference: '1', quote: hit.content, answer: hit.content } } as const;
    assert.equal((await invoke({ name: 'search_documentation', arguments: { mode: 'new', query: 'cloud recording' } })).status, 'evidence');
    assert.equal((await invoke(cite)).status, 'cited');
    corrected = true;
    caller = 'RTC live captions';
    const result = await invoke({ name: 'search_documentation', arguments: { mode: 'correct', query: caller, changedDetail: caller } });
    assert.equal(result.status, outcome);
    assert.ok('evidence' in result);
    assert.deepEqual(result.evidence, []);
    assert.match(result.message, /no supporting source/i);
    const stale = await invoke(cite);
    assert.equal(stale.status, 'error');
    assert.ok(!('sources' in stale));
    assert.equal(upstream.mock.callCount(), 2);
    assert.equal(writes(), 0);
  });
}

test('a new caller turn refreshes an empty documentation lookup', async t => {
  let turn = 'first';
  let words = 'Find the setup guide';
  const { invoke } = hostedSession('[]', () => turn, () => words);
  const upstream = t.mock.method(globalThis, 'fetch', async () => Response.json({
    result: { content: [{ type: 'text', text: JSON.stringify({ hits: [] }) }] },
  }));
  const search = (query: string, changedDetail = '') =>
    invoke({ name: 'search_documentation', arguments: { mode: 'new', query, changedDetail } });
  assert.equal((await search('setup')).status, 'no_match');
  assert.match((await search('different wording')).message, /stop searching/i);
  turn = 'second';
  words = 'Can you check the same thing again?';
  assert.equal((await search('setup again', 'not in caller speech')).status, 'no_match');
  assert.equal(upstream.mock.callCount(), 2);
  turn = 'third';
  words = 'I actually use another platform';
  await search('other platform setup', 'another platform');
  assert.equal(upstream.mock.callCount(), 3);
});

test('both scopes are searched together while only a returned guide can spend the second lookup', async t => {
  const { invoke } = hostedSession('[]', () => 'turn', () => 'Where is the setup?');
  let lookups = 0;
  t.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, init?: RequestInit) => {
    const { params } = JSON.parse(String(init?.body));
    if (params.name === 'algolia_search_for_facet_values') {
      return Response.json({ result: { content: [{ type: 'text', text: JSON.stringify({ facetHits: [{ value: 'sample' }] }) }] } });
    }
    lookups++;
    const { queries } = params.arguments;
    const following = queries.some((q: { query: string }) => q.query.includes('Specific steps'));
    if (!following) assert.deepEqual(queries, [{ query: 'Sample edition setup' }, { query: 'setup', facet_product: ['sample'] }]);
    const hit = following
      ? { title: 'Specific steps', url: '/en/sample/steps', content: 'Choose the configuration.' }
      : { title: 'Setup', url: '/en/sample/setup', content: 'See [Specific steps](steps) for the configuration.' };
    return Response.json({ result: { content: [{ type: 'text', text: JSON.stringify({ hits: [hit] }) }] } });
  });
  const search = (mode: string, lead = '') => invoke({ name: 'search_documentation', arguments: {
    query: 'setup', productName: 'Sample edition', product: 'sample', mode, lead,
  } });
  await search('new');
  await search('continue');
  await search('refine', 'A guessed title');
  assert.equal(lookups, 1);
  const result = await search('refine', 'Specific steps');
  assert.equal(result.status, 'evidence');
  assert.ok('evidence' in result && Array.isArray(result.evidence) && result.evidence.some(doc => doc.title === 'Specific steps'));
  await search('refine', 'Specific steps');
  assert.equal(lookups, 2);
});

test('a queued hosted citation retains the caller who requested it', async t => {
  let turn = 'first-question';
  const receipts: [string, string | undefined][] = [];
  const { invoke } = hostedSession('[]', () => turn, () => turn, async (entry, requestTurn) => {
    receipts.push([entry.result.status, requestTurn]);
  });
  const quote = 'Join the channel with the Web SDK.';
  const hit = { title: 'Web guide', url: 'https://docs.agora.io/en/web/join', content: quote };
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    result: { content: [{ type: 'text', text: JSON.stringify({ hits: [hit] }) }] },
  }));
  await invoke({ name: 'search_documentation', arguments: { mode: 'new', query: 'web join' } });
  const citation = invoke({ name: 'cite_documentation', arguments: { reference: '1', quote, answer: quote } });
  turn = 'different-question';
  assert.equal((await citation).status, 'cited');
  assert.deepEqual(receipts, [['evidence', 'first-question'], ['cited', 'first-question']]);
});

test('hosted search accepts a query alone and cites the requested SDK call from an official source', async t => {
  const { invoke } = hostedSession('[]');
  const snippet = 'await player.start(track);';
  const hit = { title: 'Playback quickstart', url: '/en/playback/quickstart', content: snippet };
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    result: { content: [{ type: 'text', text: JSON.stringify({ hits: [hit] }) }] },
  }));
  const minimal = await hostedSession('[]').invoke({ name: 'search_documentation', arguments: { query: 'start playback' } });
  assert.equal(minimal.status, 'evidence');
  const search = await invoke({ name: 'search_documentation', arguments: { query: 'start playback', exampleMethod: 'player.start' } });
  assert.equal(search.status, 'cited');
  assert.partialDeepStrictEqual(search, { snippet, sources: [{ href: 'https://docs.agora.io/en/playback/quickstart' }] });
  const args = { reference: '1', quote: snippet, answer: 'Start playback with the player.' };
  const cited = await invoke({ name: 'cite_documentation', arguments: args });
  assert.equal(cited.status, 'cited');
  assert.partialDeepStrictEqual(cited, { sources: [{ href: 'https://docs.agora.io/en/playback/quickstart' }] });
  const unsupported = await invoke({ name: 'cite_documentation', arguments: { ...args, quote: 'An unrelated and unsupported phrase.' } });
  assert.equal(unsupported.status, 'error');
  assert.equal('snippet' in unsupported, false);
});

test('an unavailable selection keeps new-ticket intake until a reviewed window is confirmed', async () => {
  let turn = 'request';
  const { invoke, storage, writes } = hostedSession('[]', () => turn);
  const summary = 'The project credentials are missing.';
  const prepare = (followUpMode: string, followUp = '', issue = '') =>
    invoke({ name: 'prepare_ticket', arguments: { summary: issue, followUpMode, followUp } });
  const choice = await prepare('selected', 'not an offered slot', summary);
  assert.equal(choice.status, 'choose_window');
  assert.equal(choice.onSelection?.tool, 'select_follow_up_window');
  assert.deepEqual(Object.keys(choice.onSelection.arguments), ['windowId']);
  assert.equal(choice.draft, undefined);
  const { offeredWindows } = choice;
  assert.ok(offeredWindows);
  const chosen = offeredWindows[1].id;
  assert.equal((await prepare('selected', chosen)).status, 'choose_window');
  turn = 'clarify';
  const wrongTool = await invoke({ name: 'prepare_reschedule', arguments: {
    ticketId: seedCustomers[0].historyId, followUpMode: 'next_available', followUp: '',
  } });
  assert.equal(wrongTool.status, 'draft_in_progress');
  assert.match(wrongTool.message, /unsaved/i);
  const confirm = (draftId: string) => invoke({ name: 'create_ticket', arguments: { draftId, confirmed: true } }, 'confirmation');
  assert.equal((await confirm('')).status, 'error');
  assert.equal((await invoke({ name: 'review_ticket', arguments: {} })).onSelection?.tool, 'select_follow_up_window');
  const review = await prepare('selected', chosen);
  assert.ok(review.draftId && review.proposedWindow);
  const id = review.draftId;
  assert.deepEqual(review.onConfirmation, { tool: 'create_ticket', arguments: { draftId: id, confirmed: true } });
  assert.equal(review.issue, summary);
  assert.equal('window-' + review.proposedWindow.startsAt.slice(0, 10), chosen);
  assert.equal(review.saved, false);
  assert.match(review.message, /^Your follow-up is not booked yet\. Would you like me to book/);
  assert.ok(review.message.includes(review.proposedWindow.label));
  assert.equal(review.draft, undefined);
  const premature = await confirm(id);
  assert.equal(premature.status, 'awaiting_confirmation');
  assert.equal(premature.draft, undefined);
  assert.deepEqual(premature.proposedWindow, review.proposedWindow);
  assert.equal(writes(), 0);
  turn = 'change selection';
  const changed = (await prepare('selected', offeredWindows[2].id)).proposedWindow?.startsAt;
  assert.ok(changed);
  assert.equal('window-' + changed.slice(0, 10), offeredWindows[2].id);
  turn = 'confirm';
  assert.equal((await confirm(id)).status, 'saved');
  assert.equal((await confirm(id)).status, 'saved');
  assert.equal(writes(), 1);
  assert.equal(readSupportCases(storage)[0].startsAt, changed);
  const found = await invoke({ name: 'get_ticket', arguments: { ticketId: id } });
  assert.equal(found.ticket?.startsAt, changed);
});

test('expired windows reopen intake and require review of a fresh selection', () => {
  const before = new Date('2026-12-14T18:59:00Z');
  const [first, second] = availableWindows(before);
  const context = { identity: SAMPLE_IDENTITY, customerId: seedCustomers[0].id, tickets: [] };
  const prepare: ToolCall = { name: 'prepare_ticket', arguments: { summary: 'Silent microphone', followUpMode: 'next_available' } };
  const { draft } = executeSupportTool(prepare, context, 'start', before);
  assert.ok(draft);
  assert.equal(draft.startsAt, first);
  const confirm: ToolCall = { name: 'create_ticket', arguments: { draftId: draft.id, confirmed: true } };
  const expired = new Date(first);
  const choice = executeSupportTool(confirm, { ...context, draft }, 'save', expired);
  assert.equal(choice.status, 'choose_window');
  assert.equal(choice.ticket, undefined);
  assert.equal(choice.draft, null);
  const pendingWindow = choice.pendingWindow;
  assert.ok(pendingWindow);
  assert.equal(pendingWindow.offeredWindows[0].startsAt, second);
  const retry = (start: string) => executeSupportTool({ name: 'prepare_ticket', arguments: { followUpMode: 'selected', followUp: start } },
    { ...context, pendingWindow }, 'retry', expired);
  assert.equal(retry(first).status, 'choose_window');
  const revised = retry(second).draft;
  assert.ok(revised);
  assert.equal(revised.id, draft.id);
  assert.equal(revised.issue, draft.issue);
  assert.equal(revised.startsAt, second);
  assert.equal(executeSupportTool(confirm, { ...context, draft: revised }, 'confirmed-again', expired).ticket?.startsAt, second);
});

test('an ordinary ticket can schedule its first follow-up and later move the confirmed window', async () => {
  let turn = 'ordinary';
  const { invoke, storage, writes } = hostedSession('[]', () => turn);
  const ordinary = await invoke({ name: 'prepare_ticket', arguments: { summary: 'Microphone is silent.', followUpMode: 'none', followUp: '' } });
  assert.ok(ordinary.draftId);
  assert.equal(ordinary.proposedWindow, undefined);
  assert.equal(writes(), 0);
  const ticketId = ordinary.draftId;
  turn = 'confirm ordinary';
  await invoke({ name: 'create_ticket', arguments: { draftId: ticketId, confirmed: true } });
  assert.equal(readSupportCases(storage)[0].followUpScheduled, false);
  turn = 'schedule';
  const first = await invoke({ name: 'prepare_reschedule', arguments: { ticketId, followUpMode: 'next_available', followUp: '' } });
  assert.ok(first.proposedWindow);
  assert.equal(first.proposedWindow.startsAt, availableWindows(new Date())[0]);
  const confirm: ToolCall = { name: 'update_ticket', arguments: { ticketId, draftId: ticketId, confirmed: true } };
  turn = 'confirm first window';
  assert.equal((await invoke(confirm)).status, 'saved');
  turn = 'move';
  const move = (followUp: string) => invoke({ name: 'prepare_reschedule', arguments: { ticketId, followUpMode: 'selected', followUp } });
  const choice = await move(first.proposedWindow.startsAt);
  assert.equal(choice.onSelection?.tool, 'select_follow_up_window');
  assert.deepEqual(Object.keys(choice.onSelection.arguments), ['windowId']);
  const choices = choice.offeredWindows;
  assert.ok(choices);
  assert.ok(choices.every(w => w.id !== 'window-' + first.proposedWindow!.startsAt.slice(0, 10)));
  turn = 'choose';
  const revised = await invoke({ name: 'select_follow_up_window', arguments: { windowId: choices[0].id } });
  assert.equal(revised.ticketId, ticketId);
  const later = revised.proposedWindow?.startsAt;
  assert.ok(later);
  assert.equal('window-' + later.slice(0, 10), choices[0].id);
  assert.equal(readSupportCases(storage)[0].startsAt, first.proposedWindow.startsAt);
  turn = 'confirm change';
  assert.equal((await invoke(confirm)).status, 'saved');
  assert.deepEqual(readSupportCases(storage).map(t => [t.id, t.startsAt, t.followUpScheduled]), [[ticketId, later, true]]);
  assert.equal(writes(), 3);
});

test('a lookup and a request to switch preserve one new draft until the caller discards it', async () => {
  const existing = { ...seedHistory(seedCustomers[0]), id: 'CS-457123' };
  let turn = 'new draft';
  const { invoke, storage, writes } = hostedSession(JSON.stringify([existing]), () => turn);
  const draft = await invoke({ name: 'prepare_ticket', arguments: { summary: 'Microphone silent', followUpMode: 'next_available' } });
  const change: ToolCall = { name: 'prepare_reschedule', arguments: { ticketId: existing.id, followUpMode: 'next_available' } };
  turn = 'look up the existing ticket';
  assert.equal((await invoke({ name: 'get_ticket', arguments: { ticketId: existing.id } })).ticket?.id, existing.id);
  turn = 'switch to the saved ticket';
  const conflict = await invoke(change);
  assert.equal(conflict.status, 'draft_in_progress');
  assert.ok(conflict.message.includes(existing.id));
  turn = 'keep my draft';
  const kept = await invoke({ name: 'review_ticket', arguments: {} });
  assert.equal(kept.draftId, draft.draftId);
  assert.deepEqual(kept.proposedWindow, draft.proposedWindow);
  turn = 'discard my draft and reschedule the saved ticket';
  assert.equal((await invoke({ name: 'cancel_draft', arguments: {} })).status, 'cancelled');
  const review = await invoke(change);
  assert.equal(review.ticketId, existing.id);
  assert.deepEqual(review.onConfirmation, { tool: 'confirm_reschedule', arguments: { ticketId: existing.id, draftId: existing.id, confirmed: true } });
  assert.ok(review.draftId && review.proposedWindow);
  assert.equal(writes(), 0);
  assert.deepEqual(readSupportCases(storage), [existing]);
  turn = 'confirm the new time';
  assert.equal((await invoke({ name: 'update_ticket', arguments: { ticketId: existing.id, draftId: review.draftId, confirmed: true } })).status, 'saved');
  assert.equal(writes(), 1);
  assert.deepEqual(readSupportCases(storage).map(t => [t.id, t.startsAt]), [[existing.id, review.proposedWindow.startsAt]]);
});

test('ordinary tickets never expose a placeholder window on save, lookup or profile', async () => {
  let turn = 'open';
  const { invoke, storage, writes } = hostedSession('[]', () => turn);
  const review = await invoke({ name: 'prepare_ticket', arguments: { summary: 'Audio drops at 9 AM on Fridays.', followUpMode: 'none' } });
  assert.equal(writes(), 0);
  turn = 'confirm';
  const saved = await invoke({ name: 'create_ticket', arguments: { draftId: review.draftId, confirmed: true } });
  const [record] = readSupportCases(storage);
  assert.equal(record.followUpScheduled, false);
  assert.equal('startsAt' in record || 'endsAt' in record, false);
  const found = await invoke({ name: 'get_ticket', arguments: { ticketId: record.id } });
  const profile = await invoke({ name: 'lookup_customer', arguments: {} });
  for (const response of [review, saved, found, profile]) {
    assert.doesNotMatch(JSON.stringify(response), /startsAt|endsAt|createdAt|updatedAt|notices|operations/);
  }
  assert.match(found.message, /no follow-up/i);
  assert.equal(found.ticket?.issue, 'Audio drops at 9 AM on Fridays.');
  assert.ok(saved.message.split('.')[0].includes(record.id));
  assert.equal(writes(), 1);
});

test('a scheduled save leads with the persisted number and the actual Eastern window', async () => {
  let turn = 'earliest';
  const { invoke, storage } = hostedSession('[]', () => turn);
  const review = await invoke({ name: 'prepare_ticket', arguments: { summary: 'Missing audio', followUpMode: 'next_available' } });
  turn = 'confirm';
  const saved = await invoke({ name: 'create_ticket', arguments: { draftId: review.draftId, confirmed: true } });
  const [record] = readSupportCases(storage);
  assert.ok(saved.message.split('.')[0].includes(record.id));
  assert.ok(saved.message.includes(review.proposedWindow!.label));
});

test('choosing a time cannot overwrite intake fields, even with a legacy selection call', async () => {
  let turn = 'collect';
  const { invoke, storage } = hostedSession('[]', () => turn);
  const summary = 'The microphone cuts out every Saturday at 9 AM.';
  const choice = await invoke({ name: 'prepare_ticket', arguments: {
    summary, note: 'Wired headset tested.', priority: 'high', followUpMode: 'selected', followUp: '',
  } });
  turn = 'select';
  const review = await invoke({ name: 'prepare_ticket', arguments: {
    summary: 'A new summary including the proposed follow-up time.', priority: 'normal', note: 'A different note.',
    followUpMode: 'selected', followUp: choice.offeredWindows![1].id,
  } });
  assert.equal(review.issue, summary);
  turn = 'confirm';
  await invoke({ name: 'create_ticket', arguments: { draftId: review.draftId, confirmed: true } });
  const [saved] = readSupportCases(storage);
  assert.equal(saved.priority, 'high');
  assert.deepEqual(saved.steps, ['Wired headset tested.']);
  assert.equal(saved.issue, summary);
});

test('pending reschedules survive a lookup and cannot silently switch to a different case or new issue', async () => {
  const first = seedHistory(seedCustomers[0]);
  const other = { ...first, id: 'CS-345678' };
  let turn = 'reschedule';
  const { invoke, writes } = hostedSession(JSON.stringify([first, other]), () => turn);
  const prepare = (ticketId: string) => invoke({ name: 'prepare_reschedule', arguments: { ticketId, followUpMode: 'next_available' } });
  const original = await prepare(first.id);
  turn = 'lookup';
  assert.equal((await invoke({ name: 'get_ticket', arguments: { ticketId: other.id } })).ticket?.id, other.id);
  assert.equal((await prepare(other.id)).status, 'draft_in_progress');
  assert.equal((await invoke({ name: 'prepare_ticket', arguments: { summary: 'New issue' } })).status, 'draft_in_progress');
  const review = await invoke({ name: 'review_ticket', arguments: {} });
  assert.equal(review.ticketId, first.id);
  assert.deepEqual(review.proposedWindow, original.proposedWindow);
  assert.equal(writes(), 0);
});

test('only valid Eastern service times reach review, and selection requires a later confirmation', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-14T12:00:00Z') });
  let turn = 'request';
  const { invoke, storage, writes } = hostedSession('[]', () => turn);
  const prepare = (followUp: string) => invoke({ name: 'prepare_ticket',
    arguments: { summary: 'Calls disconnect', followUpMode: 'selected', followUp } });
  const select = (windowId: string) => invoke({ name: 'select_follow_up_window', arguments: { windowId } });
  assert.equal((await select('window-2026-12-15')).status, 'error');
  const options = await prepare('2026-12-19T09:00');
  assert.equal(options.status, 'choose_window');
  assert.match(options.message, /unavailable/i);
  assert.ok(options.offeredWindows?.length);
  assert.ok(options.offeredWindows.every(w => !/Saturday|Sunday/.test(w.label)));
  for (const window of options.offeredWindows.slice(0, 2)) assert.ok(options.message.includes(window.label));
  assert.equal((await select(options.offeredWindows[1].id)).status, 'choose_window');
  turn = 'invalid choice';
  assert.equal((await select('window-2026-12-19')).status, 'choose_window');
  turn = 'valid choice';
  const review = await select(options.offeredWindows[1].id);
  assert.equal(review.proposedWindow?.startsAt, '2026-12-15T19:00:00.000Z');
  const confirm = () => invoke({ name: 'create_ticket', arguments: { draftId: review.draftId, confirmed: true } });
  assert.equal((await confirm()).status, 'awaiting_confirmation');
  assert.equal(writes(), 0);
  turn = 'save';
  assert.equal((await confirm()).status, 'saved');
  assert.equal(readSupportCases(storage)[0].startsAt, review.proposedWindow.startsAt);
  turn = 'another incident';
  assert.equal((await prepare('2026-12-16T14:00')).proposedWindow?.startsAt, '2026-12-16T19:00:00.000Z');
  turn = 'wrong time';
  assert.equal((await prepare('2026-12-16T09:00')).status, 'choose_window');
  assert.equal(writes(), 1);
});

test('both transports hide legacy placeholders while retaining real appointments', () => {
  const old = seedHistory(seedCustomers[0]);
  const call: ToolCall = { name: 'get_ticket', arguments: { ticketId: old.id } };
  for (const transport of ['hosted', 'local'] as const) {
    for (const followUpScheduled of [false, undefined]) {
      const result = executeSupportTool(call, { identity: SAMPLE_IDENTITY, tickets: [{ ...old, followUpScheduled }] }, 'read');
      const reply = supportResultForModel(call, result, transport);
      if (followUpScheduled === false) {
        assert.doesNotMatch(JSON.stringify(reply), /startsAt|endsAt|Eastern/);
        assert.match(reply.message, /no follow-up/i);
      } else {
        assert.match(reply.message, /Eastern/);
      }
    }
  }
});
