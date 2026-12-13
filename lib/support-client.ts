import { isSupportCase, readSupportCases, SUPPORT_STORAGE_KEY, type SupportCase } from './support-cases';
import { seedCustomers, toolError, type Draft, type PendingWindow, type DocumentState, type ToolCall, type ToolResult, type Identity } from './support-tools';

export type Activity = { operation: string; call: ToolCall; result: ToolResult };
export const BUSINESS_RESULT = 'Application support tool result: ';
export const SAMPLE_IDENTITY: Identity = { name: seedCustomers[0].name, email: seedCustomers[0].email };
export function createSupportClient(options: {
  storage: Storage; channel: string; uid: string; identity: () => Identity;
  display: (entry: Activity) => void; acknowledge: (entry: Activity, callerTurn?: string) => Promise<void>;
  active: () => boolean; callerTurn?: () => string; callerText?: () => string; request?: typeof fetch;
}) {
  let draft: Draft | undefined;
  let pendingWindow: PendingWindow | undefined;
  let customerId: string | undefined;
  let identityKey = '';
  let reviewedTurn: string | undefined;
  let documentation: DocumentState | undefined;
  const completed = new Map<string, Activity>();
  let queue = Promise.resolve();
  async function execute(operation: string, request: string, expiresAt: number, callerTurn?: string, callerText?: string, call?: ToolCall) {
    if (!options.active()) return;
    const identity = options.identity();
    const key = JSON.stringify(identity);
    if (identityKey !== key) {
      draft = undefined;
      pendingWindow = undefined;
      reviewedTurn = undefined;
      customerId = undefined;
      completed.clear();
      identityKey = key;
    }
    const existing = completed.get(operation);
    if (existing && call) { await options.acknowledge(existing); return; }
    let tickets: SupportCase[] | undefined;
    try {
      tickets = readSupportCases(options.storage);
    } catch {
      // Hosted documentation calls can execute without the browser's ticket snapshot.
    }
    const context = { tickets, identity, customerId, draft, pendingWindow, callerTurn, callerText, reviewedTurn, documentation };
    const response = await (options.request ?? fetch)('/api/support/execute', {
      method: 'POST', signal: AbortSignal.timeout(Math.max(1, expiresAt - Date.now())), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation, request, channel: options.channel, uid: options.uid, call, context }),
    });
    if (!response.ok) throw new Error('The server could not verify the tool request.');
    const { sealed, deadline, ...entry } = await response.json() as Activity & { sealed?: string; deadline?: number };
    if (Date.now() >= Math.min(deadline ?? expiresAt, expiresAt)) throw new Error('The support operation expired.');
    if (entry.operation !== operation || !entry.call || !entry.result) throw new Error('Mismatched tool response.');
    if (!options.active() || JSON.stringify(options.identity()) !== key) return;
    const result = entry.result;
    if (result.status === 'ready_to_save') {
      const ticket = result.ticket;
      if (!isSupportCase(ticket)) throw new Error('Invalid ticket receipt.');
      try {
        if (!tickets) throw new Error('Could not read saved tickets in this browser.');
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
      if (result.documentation) documentation = result.documentation;
      if ((result.status === 'choose_window' && (entry.call.name !== 'review_ticket' || !pendingWindow)) || (result.status === 'review' && ['prepare_ticket','prepare_reschedule'].includes(entry.call.name))) {
        reviewedTurn = callerTurn;
      }
      if (result.customer) customerId = result.customer.id;
      if ('draft' in result) {
        draft = result.draft ?? undefined;
        pendingWindow = result.pendingWindow;
      }
    }
    completed.set(operation, entry);
    options.display(entry);
    await options.acknowledge(entry, callerTurn);
    if (!call) {
      if (!sealed) throw new Error('Missing signed tool result.');
      const receipt = await (options.request ?? fetch)('/api/support/dispatch', {
        method: 'POST', signal: AbortSignal.timeout(Math.max(1, expiresAt - Date.now())),
        headers: { Authorization: 'SupportReceipt ' + request, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sealed, failed: result.status === 'ready_to_save' && entry.result.status !== 'saved' }),
      });
      if (!receipt.ok) throw new Error('Browser acknowledgment was not received.');
    }
  }
  return function receive(operation: string, request: string, call?: ToolCall, expiresAt = Date.now() + 12000) {
    const callerTurn = options.callerTurn?.();
    const callerText = options.callerText?.();
    const run = async () => {
      if (Date.now() >= expiresAt) throw new Error('The support operation expired.');
      if (typeof navigator !== 'undefined' && navigator.locks) {
        await navigator.locks.request(SUPPORT_STORAGE_KEY, { signal: AbortSignal.timeout(Math.max(1, expiresAt - Date.now())) }, () => execute(operation, request, expiresAt, callerTurn, callerText, call));
      } else {
        await execute(operation, request, expiresAt, callerTurn, callerText, call);
      }
    };
    const next = queue.then(run).catch(async error => {
      if (!call || !options.active()) throw error;
      const entry: Activity = { operation, call, result: { status: 'save_unconfirmed',
        message: 'Could not confirm this operation. Check the saved ticket before retrying.' } };
      options.display(entry);
      await options.acknowledge(entry);
    });
    queue = next.catch(() => {});
    return next;
  };
}
