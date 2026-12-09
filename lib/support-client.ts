import { isSupportCase, readSupportCases, SUPPORT_STORAGE_KEY, type SupportCase } from './support-cases';
import { seedCustomers, toolError, type Draft, type ToolCall, type ToolContext, type ToolResult, type Identity } from './support-tools';

export type Activity = { operation: string; call: ToolCall; result: ToolResult };
export const BUSINESS_RESULT = 'Application support tool result: ';
export const SAMPLE_IDENTITY: Identity = { name: seedCustomers[0].name, email: seedCustomers[0].email };
export function createSupportClient(options: {
  storage: Storage; channel: string; uid: string; identity: () => Identity;
  display: (entry: Activity) => void; acknowledge: (entry: Activity) => Promise<void>;
  active: () => boolean; request?: typeof fetch;
}) {
  let draft: Draft | undefined;
  let customerId: string | undefined;
  let selectedTicketId: string | undefined;
  let identityKey = '';
  const completed = new Map<string, Activity>();
  let queue = Promise.resolve();
  async function execute(operation: string, request: string, call?: ToolCall) {
    if (!options.active()) return;
    const identity = options.identity();
    const key = JSON.stringify(identity);
    if (identityKey !== key) {
      draft = undefined;
      customerId = undefined;
      selectedTicketId = undefined;
      completed.clear();
      identityKey = key;
    }
    const existing = completed.get(operation);
    if (existing) { await options.acknowledge(existing); return; }
    const tickets = readSupportCases(options.storage);
    const context: ToolContext = { tickets, identity, customerId, selectedTicketId, draft };
    const response = await (options.request ?? fetch)('/api/support/execute', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation, request, channel: options.channel, uid: options.uid, call, context }),
    });
    if (!response.ok) throw new Error('The server could not verify the tool request.');
    const entry: Activity = await response.json();
    if (entry.operation !== operation || !entry.call || !entry.result) throw new Error('Mismatched tool response.');
    if (!options.active() || JSON.stringify(options.identity()) !== key) return;
    const result = entry.result;
    if (result.status === 'ready_to_save') {
      const ticket = result.ticket;
      if (!isSupportCase(ticket)) throw new Error('Invalid ticket receipt.');
      try {
        const latest = readSupportCases(options.storage);
        const previous = (records: SupportCase[]) => records.find(t => t.id === ticket.id);
        if (JSON.stringify(previous(tickets)) !== JSON.stringify(previous(latest))) {
          throw new Error('This ticket changed. Look it up before retrying.');
        }
        options.storage.setItem(SUPPORT_STORAGE_KEY, JSON.stringify([ticket, ...latest.filter(t => t.id !== ticket.id)]));
        entry.result = { ...result, status: 'saved', message: 'Saved in this browser.' };
      } catch (error) {
        entry.result = toolError(error instanceof Error ? error.message : 'Could not save the ticket.');
      }
    }
    if (entry.result.status !== 'error') {
      if (result.ticket) selectedTicketId = result.ticket.id;
      if (result.customer) customerId = result.customer.id;
      if ('draft' in result) draft = result.draft ?? undefined;
    }
    completed.set(operation, entry);
    options.display(entry);
    await options.acknowledge(entry);
  }
  return function receive(operation: string, request: string, call?: ToolCall) {
    const run = async () => {
      if (typeof navigator !== 'undefined' && navigator.locks) {
        await navigator.locks.request(SUPPORT_STORAGE_KEY, () => execute(operation, request, call));
      } else {
        await execute(operation, request, call);
      }
    };
    const next = queue.then(run);
    queue = next.catch(() => {});
    return next;
  };
}
