import { addsTicketDetail, availableWindows, createReceipt, describeWindow, hasScheduledFollowUp, isSupportCase, type SupportCase } from './support-cases';

export const seedCustomers = [
  { id: 'sample-alex', name: 'Alex Morgan', email: 'alex@example.com', plan: 'Developer', historyId: 'CS-104201' },
  { id: 'sample-jordan', name: 'Jordan Lee', email: 'jordan@example.com', plan: 'Business', historyId: 'CS-104202' },
] as const;
export type Customer = typeof seedCustomers[number];
export type Identity = { name: string; email: string };
export function findSampleCustomer(identity?: Identity) {
  if (typeof identity?.name !== 'string' || typeof identity.email !== 'string') return;
  const name = identity.name.trim().toLowerCase();
  const email = identity.email.trim().toLowerCase();
  return seedCustomers.find(customer => customer.name.toLowerCase() === name && customer.email === email);
}

export type Draft = { id: string; customerId: string; issue: string; note: string; startsAt: string; priority: Priority; followUpScheduled: boolean; previousVersion?: string };
type Priority = NonNullable<SupportCase['priority']>;
export const queues = ['Technical Support', 'Account Support', 'Customer Care'] as const;
export const toolFields = {
  lookup_customer: [],
  prepare_ticket: ['summary', 'note', 'priority', 'followUp'],
  review_ticket: [],
  cancel_draft: [],
  create_ticket: ['draftId', 'confirmed'],
  get_ticket: ['ticketId'],
  update_ticket: ['ticketId', 'note', 'priority', 'status', 'draftId', 'confirmed'],
  prepare_reschedule: ['ticketId', 'followUp'],
  escalate_ticket: ['ticketId', 'summary', 'reason', 'queue'],
} as const;
export const descriptions: Record<ToolName, string> = {
  lookup_customer: 'Load the fictional name/email selected on the page, profile and history. No identity arguments.',
  prepare_ticket: 'Prepare or edit a ticket draft. Read back the result and wait for explicit confirmation.',
  review_ticket: 'Show the pending draft and follow-up time without changing or confirming it.',
  cancel_draft: 'Cancel a pending draft without changing any saved ticket.',
  create_ticket: 'Save the exact reviewed draft only after explicit confirmation.',
  get_ticket: 'Look up the specified six-digit CS ticket and its calendar window.',
  prepare_reschedule: 'Prepare a new follow-up window on an existing ticket. Get caller confirmation.',
  update_ticket: 'Update notes, priority, or open/resolved status. To commit a reviewed reschedule supply draftId and confirmed.',
  escalate_ticket: 'Send directly to a simulated human queue when a person is requested or an offered escalation is accepted. Empty ticketId opens a ticket.',
};
export const help: Record<string, string> = {
  ticketId: 'CS- followed by six digits. For escalation only, empty if there is no current ticket.',
  draftId: 'ID from the latest reviewed draft. Empty for a direct note, priority or status update.',
  followUp: 'Empty for an ordinary ticket. For an explicitly requested follow-up use next or an offered ISO start timestamp.',
  note: 'Only include a new observation, attempted check or result that adds information to the issue. Leave empty for a restatement of the request.', summary: 'Short issue or conversation summary including checks and findings.',
  reason: 'Why the caller needs human help.', confirmed: 'True only after caller confirmed the readback.',
};
const argumentNames = [...new Set(Object.values(toolFields).flat())];
export const localArgumentSchema = {
  type: ['object', 'null'], additionalProperties: false, required: argumentNames,
  properties: Object.fromEntries(argumentNames.map(key => [key, {
    type: [key === 'confirmed' ? 'boolean' : 'string', 'null'],
    description: help[key],
    ...(key === 'queue' ? { enum: [...queues, null] } : {}),
    ...(key === 'priority' ? { enum: ['low', 'normal', 'high', '', null] } : {}),
    ...(key === 'status' ? { enum: ['open', 'resolved', '', null] } : {}),
  }])),
};
export function readLocalCall(command: { action?: unknown; arguments?: unknown }): ToolCall | undefined {
  if (typeof command.action !== 'string' || !Object.hasOwn(toolFields, command.action)) return;
  const args = command.arguments;
  if (args !== null && (typeof args !== 'object' || Array.isArray(args))) return;
  // The local response schema has the union of all argument fields. Only pass
  // fields declared by the selected function to the same server validator.
  const fields: readonly string[] = toolFields[command.action as ToolName];
  const call = { name: command.action, arguments: Object.fromEntries(
    Object.entries(args ?? {}).filter(([key, value]) => fields.includes(key) && value !== null),
  ) };
  if (validCall(call)) return call;
}
export type ToolName = keyof typeof toolFields;
export type ToolCall = { name: ToolName; arguments: Record<string, unknown> };
export type ToolResult = {
  status: 'profile' | 'review' | 'cancelled' | 'found' | 'ready_to_save' | 'saved' | 'identity_needed' | 'error';
  message: string; customer?: Customer; history?: SupportCase[]; ticket?: SupportCase; draft?: Draft | null;
};
export interface ToolContext {
  identity: Identity; customerId?: string; selectedTicketId?: string; tickets: SupportCase[]; draft?: Draft;
}
export function seedHistory(customer: Customer): SupportCase {
  const at = '2026-01-05T19:00:00.000Z';
  return { id: customer.historyId, customerId: customer.id, issue: customer.id === 'sample-alex' ? 'Web microphone setup' : 'Account setup guidance',
    steps: [], followUpScheduled: false, status: 'resolved', priority: 'normal', createdAt: at, updatedAt: at, startsAt: at, endsAt: '2026-01-05T21:00:00.000Z' };
}
export const toolError = (message: string): ToolResult => ({ status: 'error', message });

export function validCall(value: unknown): value is ToolCall {
  if (!value || typeof value !== 'object') return false;
  const { name, arguments: args } = value as ToolCall;
  if (typeof name !== 'string' || !Object.hasOwn(toolFields, name) || !args || typeof args !== 'object' || Array.isArray(args)) return false;
  const allowed: readonly string[] = toolFields[name];
  return Object.keys(args).every(k => allowed.includes(k) && (k === 'confirmed' ? typeof args[k] === 'boolean'
    : typeof args[k] === 'string' && args[k].length <= 320));
}

function validDraft(d: Draft | undefined, customer: Customer): d is Draft {
  return !!d && d.customerId === customer.id && /^CS-\d{6}$/.test(d.id) && typeof d.issue === 'string'
    && d.issue.trim().length > 0 && d.issue.length <= 320 && typeof d.note === 'string' && d.note.length <= 160
    && ['low','normal','high'].includes(d.priority) && typeof d.startsAt === 'string';
}

export function executeSupportTool(call: ToolCall, ctx: ToolContext, operation: string, now = new Date()): ToolResult {
  if (!validCall(call) || !/^[\w:.-]{1,160}$/.test(operation) || !ctx || !Array.isArray(ctx.tickets)
    || !ctx.tickets.every(isSupportCase)) return toolError('Invalid support request or saved record.');
  const { name, arguments: a } = call;
  const str = (key: string) => typeof a[key] === 'string' ? (a[key] as string).trim() : '';
  const customer = findSampleCustomer(ctx.identity);
  const legacy = ctx.tickets.find(t => t.id === str('ticketId') && !t.customerId);
  if (!customer || (name !== 'lookup_customer' && customer.id !== ctx.customerId)) {
    if (name === 'get_ticket' && legacy) return { status: 'found', message: 'Previously saved in this browser.', ticket: legacy };
    return { status: 'identity_needed', message: 'Choose fictional details in Customer profile, then call lookup_customer.' };
  }
  const history = ctx.tickets.filter(t => t.customerId === customer.id);
  if (!history.some(t => t.id === customer.historyId)) history.push(seedHistory(customer));
  if (name === 'lookup_customer') return { status: 'profile', message: 'Fictional profile found.', customer, history };
  const draft = validDraft(ctx.draft, customer) ? ctx.draft : undefined;
  const targetId = str('ticketId');
  const ticket = history.find(t => t.id === targetId) ?? legacy;
  const replay = history.find(t => t.operations?.includes(operation));
  if (replay) return { status: 'saved', message: 'This operation was already saved.', ticket: replay };
  const fail = toolError;
  if (name === 'cancel_draft') return { status: 'cancelled', draft: null, message: 'Draft cancelled.' };
  if (name === 'review_ticket') return draft ? { status: 'review', draft, message: draft.followUpScheduled ? describeWindow(draft.startsAt) : 'Pending ticket draft.' } : fail('No pending draft.');
  if (name === 'get_ticket') return ticket ? { status: 'found', ticket, message: hasScheduledFollowUp(ticket) ? describeWindow(ticket.startsAt) : 'Ticket found.' } : fail('Ticket not found.');
  const priority = str('priority');
  if (priority && !['low','normal','high'].includes(priority)) return fail('Unknown priority.');
  const status = str('status');
  if (status && status !== 'open' && status !== 'resolved') return fail('Unknown ticket status.');
  const windows = availableWindows(now);
  const makeId = () => {
    let id: string;
    do { id = 'CS-' + Math.floor(100000 + Math.random() * 900000); }
    while (ctx.tickets.some(t => t.id === id) || seedCustomers.some(p => p.historyId === id));
    return id;
  };
  const issue = str('summary');
  const note = str('note');
  if (name === 'prepare_ticket' || name === 'prepare_reschedule') {
    if (name === 'prepare_reschedule' && !ticket) return fail('Look up the ticket before rescheduling.');
    const previous = name === 'prepare_reschedule' ? ticket : undefined;
    const current = previous ? (draft?.id === previous.id ? draft : undefined) : (draft?.previousVersion ? undefined : draft);
    const requested = str('followUp');
    const start = requested === 'next' ? windows.find(w => w > (current?.startsAt ?? previous?.startsAt ?? ''))
      : requested || current?.startsAt || windows.find(w => w !== previous?.startsAt);
    if (!start || !windows.includes(start) || start === previous?.startsAt) return fail('Choose another available follow-up window.');
    const description = previous?.issue ?? (issue || current?.issue || '');
    const detail = note || current?.note || '';
    const next = { id: previous?.id ?? current?.id ?? makeId(), customerId: customer.id, issue: description,
      note: addsTicketDetail(description, detail) ? detail : '', priority: (priority || current?.priority || previous?.priority || 'normal') as Priority,
      startsAt: start, followUpScheduled: Boolean(previous || requested || current?.followUpScheduled), previousVersion: previous?.updatedAt };
    if (!validDraft(next, customer)) return fail('Provide a short issue description and note.');
    return { status: 'review', draft: next, message: next.followUpScheduled ? 'Confirm the draft and ' + describeWindow(start) : 'Read back the ticket draft for confirmation.' };
  }
  const at = now.toISOString();
  let record: SupportCase;
  if (name === 'create_ticket' || (name === 'update_ticket' && str('draftId'))) {
    if (!draft || str('draftId') !== draft.id || a.confirmed !== true) return fail('A reviewed draft and caller confirmation are required.');
    const prev = draft.previousVersion ? ticket : undefined;
    if (name === 'update_ticket' ? (!prev || prev.id !== draft.id || prev.updatedAt !== draft.previousVersion)
      : (draft.previousVersion || ctx.tickets.some(t => t.id === draft.id))) return fail('Ticket changed. Review it again.');
    const receipt = createReceipt({ id: draft.id, issue: draft.issue, steps: prev?.steps ?? (draft.note ? [draft.note] : []),
      context: prev?.context, startsAt: draft.startsAt, previous: prev }, now);
    if (!receipt) return fail('Review the follow-up window again.');
    record = { ...prev, ...receipt, followUpScheduled: draft.followUpScheduled, customerId: customer.id, priority: draft.priority, status: prev?.status ?? 'open' };
  } else if (name === 'update_ticket') {
    if (!ticket || (!status && !note && !priority)) return fail('Choose a ticket and at least one change.');
    record = { ...ticket, customerId: customer.id, updatedAt: at, priority: (priority || ticket.priority || 'normal') as Priority,
      status: (status || ticket.status || 'open') as SupportCase['status'], notes: note ? [...(ticket.notes ?? []), note] : ticket.notes };
  } else {
    const queue = queues.find(q => q === str('queue'));
    if (!queue || !issue || !str('reason') || (targetId && !ticket)) return fail('Provide a valid queue, reason, summary and optional existing ticket.');
    // History lookup alone does not select an old ticket for a new incident.
    const currentTicket = ticket?.id === ctx.selectedTicketId ? ticket : undefined;
    const receipt = currentTicket ?? createReceipt({ id: makeId(), issue, steps: [], startsAt: windows[0] }, now);
    if (!receipt) return fail('Could not prepare the handoff.');
    record = { ...receipt, followUpScheduled: !!currentTicket && hasScheduledFollowUp(currentTicket), customerId: customer.id, priority: receipt.priority ?? 'normal', status: 'open', updatedAt: at,
      handoff: { queue, reason: str('reason'), summary: issue } };
  }
  record.operations = [...(record.operations ?? []), operation];
  if (name === 'create_ticket' || name === 'escalate_ticket') {
    record.notices = [...(record.notices ?? []), { kind: name === 'create_ticket' ? 'confirmation' : 'handoff', at,
      text: name === 'create_ticket' ? record.id + ' opened: ' + record.issue : record.id + ' assigned to ' + record.handoff!.queue + ': ' + issue }];
  }
  return { status: 'ready_to_save', message: 'Receipt validated. Browser storage confirmation required.', ticket: record,
    ...(draft?.id === record.id ? { draft: null } : {}) };
}
