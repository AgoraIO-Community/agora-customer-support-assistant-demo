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
  async function invoke(call: ToolCall) {
    const operation = crypto.randomUUID();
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
  const other = seedHistory(seedCustomers[1]);
  const { invoke, storage, writes } = hostedSession(JSON.stringify([ticket, other]));
  assert.equal((await invoke(escalate(ticket.id))).status, 'saved');
  const records = readSupportCases(storage);
  assert.deepEqual(records.map(t => t.id), [ticket.id, other.id]);
  assert.deepEqual(records[0].notes, ticket.notes);
  assert.deepEqual(records[0].notices?.map(n => n.kind), ['handoff']);
  assert.equal((await invoke(escalate(other.id))).status, 'error');
  assert.equal((await invoke(escalate('CS-999999'))).status, 'error');
  assert.equal(writes(), 1);
  assert.equal((await invoke(escalate(''))).status, 'saved');
  assert.equal(readSupportCases(storage).length, 3);
});

test('resolving a handed-off ticket confirms the saved status', async t => {
  const { invoke, storage } = hostedSession('[]');
  const handoff = await invoke(escalate(''));
  assert.equal(handoff.status, 'saved');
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
