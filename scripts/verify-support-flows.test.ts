import assert from 'node:assert/strict';
import test from 'node:test';
import { POST as execute } from '../app/api/support/execute/route';
import { createSupportClient, SAMPLE_IDENTITY } from '../lib/support-client';
import { readSupportCases, SUPPORT_STORAGE_KEY } from '../lib/support-cases';
import { signSupport } from '../lib/support-dispatch';
import { waitForReceipt } from '../lib/support-receipt';
import { seedCustomers, seedHistory, type ToolCall } from '../lib/support-tools';

process.env.NEXT_AGORA_APP_CERTIFICATE = 'a'.repeat(32);

function hostedSession(initialRecords: string) {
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
    storage, ...session, identity: () => SAMPLE_IDENTITY, active: () => true,
    display() {}, acknowledge: async () => {},
    async request(path, init) {
      if (path === '/api/support/execute') return execute(new Request('http://localhost' + path, init));
      assert.equal(path, '/api/support/dispatch');
      acknowledgment = JSON.parse(String(init?.body));
      return Response.json({ acknowledged: true });
    },
  });
  async function invoke(call: ToolCall, operation: string = crypto.randomUUID()) {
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
    const { invoke, writes } = hostedSession('[]');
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
    const result = await invoke({ name: 'search_documentation', arguments: { mode: 'correct', query: 'RTC live captions' } });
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
