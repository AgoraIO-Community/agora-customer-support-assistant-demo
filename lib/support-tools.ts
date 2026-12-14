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

type Intake = { id: string; customerId: string; issue: string; note: string; priority: Priority; previousVersion?: string };
type OfferedWindow = { id: string; startsAt: string; label: string };
export type Draft = Intake & { startsAt: string; followUpScheduled: boolean; offeredWindows?: OfferedWindow[] };
export type PendingWindow = Intake & { offeredWindows: OfferedWindow[] };
export const followUpModes = ['none', 'next_available', 'selected'] as const;
type Priority = NonNullable<SupportCase['priority']>;
export const queues = ['Technical Support', 'Account Support', 'Customer Care'] as const;
export const toolFields = {
  lookup_customer: [],
  prepare_ticket: ['summary', 'note', 'priority', 'followUpMode', 'followUp'],
  review_ticket: [],
  cancel_draft: [],
  create_ticket: ['draftId', 'confirmed'],
  get_ticket: ['ticketId'],
  update_ticket: ['ticketId', 'note', 'priority', 'status', 'draftId', 'confirmed'],
  prepare_reschedule: ['ticketId', 'followUpMode', 'followUp'],
  escalate_ticket: ['ticketId', 'summary', 'reason', 'queue'],
} as const;
export const descriptions: Record<ToolName, string> = {
  search_documentation: 'Search official Agora documentation for product questions, troubleshooting, SDK requirements or how to do something. No customer or ticket is needed.',
  cite_documentation: 'Verify a source number and verbatim excerpt supporting the spoken answer. After verification say the returned answer to the caller.',
  lookup_customer: 'Only for a customer record or ticket operation. Load the fictional name/email selected on the page, profile and history. No identity arguments.',
  prepare_ticket: 'Draft a new ticket, revise it, or apply a time choice to the current new ticket. When the caller answers with an offered day, call this tool with that window id before asking for confirmation. For changes to an existing ticket use update_ticket. The selected fictional profile is loaded automatically. Summarize the support problem in summary. Put the time request in the follow-up fields. Do not ask for an optional field. Read back the review and wait for the next caller turn.',
  review_ticket: 'Show the pending draft and follow-up time without changing or confirming it.',
  cancel_draft: 'Discard the current draft only when the caller explicitly asks to discard it or agrees to the discard question. Looking up or mentioning another ticket keeps the draft.',
  create_ticket: 'Save the exact reviewed draft only after explicit confirmation.',
  get_ticket: 'Look up the specified six-digit CS ticket and its calendar window.',
  prepare_reschedule: 'Change the time of a saved ticket identified by the caller. For a new ticket or any clarification during intake continue preparing the new ticket.',
  update_ticket: 'Apply an explicitly requested change to a saved ticket immediately. Use resolved to close it or open to reopen it. Supply the ticket number and requested changes. Leave unrelated change fields empty.',
  escalate_ticket: 'Record a simulated handoff in this browser when a person is requested or an offered escalation is accepted. No human is contacted. Empty ticketId opens a demo ticket.',
};
export const help: Record<string, string> = {
  alternate: 'A concise alternative English documentation term for the initial request. Empty if none.',
  productName: 'Public product and edition from the caller. Empty if unknown.',
  changedDetail: 'Quote only the new task or material fact in the current caller turn. Empty for repeats and follow-ups.',
  lead: 'Exact title from linkedGuides in returned evidence. Empty unless following that reference.',
  query: 'English search terms including the confirmed product, feature and the current question, including on follow-ups.',
  product: 'Exact product facet or empty for cross-product search.', platform: 'Client operating system or web, if specified. Never put a product name in this field.',
  exampleMethod: 'For a requested code example, the SDK method in sample code, such as client.join. Omit for other questions.',
  quickstart: 'True for general getting-started instructions. False for a specific SDK requirement or operation.',
  overview: 'True only when requesting a product overview page.',
  integration: 'True only when adding a feature to an existing application.',
  code: 'Exact signed error code or empty.', reference: 'Source number from the most recent search, as a string.',
  quote: 'An exact supporting phrase from the excerpt or its quoteOptions.',
  answer: 'One or two short spoken sentences supported by the quote.',
  ticketId: 'CS- followed by six digits. For escalation only, empty if there is no current ticket.',
  draftId: 'ID from the latest reviewed draft. Empty for a direct note, priority or status update.',
  followUpMode: 'Use none for no follow-up, next_available for the earliest available window, or selected for a particular window.',
  followUp: 'For selected, copy the id of the offered window the caller chose. If no window has been offered, leave empty to get choices. Otherwise leave empty.',
  note: 'Only include a new observation, attempted check or result that adds information to the issue. Leave empty for a restatement of the request.', summary: 'Short issue or conversation summary including checks and findings.',
  reason: 'Why the caller needs human help.', confirmed: 'True only after caller confirmed the readback.',
};
const argumentNames = [...new Set(Object.values(toolFields).flat())];
export const localArgumentSchema = {
  type: ['object', 'null'], additionalProperties: false, required: argumentNames,
  properties: Object.fromEntries(argumentNames.map(key => [key, {
    type: [key === 'confirmed' ? 'boolean' : 'string', 'null'],
    description: help[key],
    ...(key === 'followUpMode' ? { enum: [...followUpModes, null] } : {}),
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
  const fields: readonly string[] = toolFields[command.action as keyof typeof toolFields];
  const call = { name: command.action, arguments: Object.fromEntries(
    Object.entries(args ?? {}).filter(([key, value]) => fields.includes(key) && value !== null),
  ) };
  if (validCall(call)) return call;
}
export const hostedToolFields = {
  ...toolFields,
  search_documentation: ['query', 'exampleMethod', 'alternate', 'productName', 'product', 'platform', 'code', 'quickstart', 'overview', 'integration', 'mode', 'changedDetail', 'lead'],
  cite_documentation: ['reference', 'quote', 'answer'],
} as const;
export type ToolName = keyof typeof hostedToolFields;
export type ToolCall = { name: ToolName; arguments: Record<string, unknown> };
export type ToolResult = {
  status: 'profile' | 'review' | 'cancelled' | 'found' | 'ready_to_save' | 'save_unconfirmed' | 'saved' | 'identity_needed' | 'error' | 'evidence' | 'cited' | 'no_match' | 'unavailable' | 'awaiting_confirmation' | 'choose_window' | 'draft_in_progress';
  pendingWindow?: PendingWindow;
  documentation?: DocumentState;
  evidence?: ReturnType<typeof import('./support-documentation').documentationSourceContext>[];
  sources?: import('./support-documentation').SupportDocument[];
  snippet?: string;
  message: string; customer?: Customer; history?: SupportCase[]; ticket?: SupportCase; draft?: Draft | null;
};
// Only the browser retains the working draft. Both voice transports receive this readback.
export function draftReviewForModel(result: ToolResult, transport: 'hosted' | 'local') {
  const { status, draft } = result;
  if (!draft || (status !== 'review' && status !== 'awaiting_confirmation')) return;
  const proposedWindow = draft.followUpScheduled ? describeWindow(draft.startsAt) : undefined;
  const issue = draft.issue.replace(/[.!?]+$/, '');
  let message = `Your draft is about ${issue}. Should I save this ticket?`;
  if (proposedWindow) {
    message = draft.previousVersion
      ? `The change to ticket ${draft.id} is pending. Would you like me to set the follow-up to ${proposedWindow}?`
      : `Your follow-up is not booked yet. Would you like me to book ${proposedWindow} and save the ticket about ${issue}?`;
  }
  return {
    status, saved: false, draftId: draft.id, ...(draft.previousVersion ? { ticketId: draft.id } : {}),
    onConfirmation: draft.previousVersion
      ? { tool: transport === 'hosted' ? 'confirm_reschedule' : 'update_ticket', arguments: { ticketId: draft.id, draftId: draft.id, confirmed: true } }
      : { tool: 'create_ticket', arguments: { draftId: draft.id, confirmed: true } },
    issue: draft.issue, priority: draft.priority, note: draft.note,
    ...(proposedWindow ? { proposedWindow: { startsAt: draft.startsAt, label: proposedWindow } } : {}),
    message,
    instruction: 'Speak the message verbatim and wait. After the caller confirms on a later turn, invoke onConfirmation.tool with its arguments.',
  };
}

export type DocumentState = {
  documents: import('./support-documentation').SupportDocument[];
  excluded: string[];
  cited: string[];
  overview: boolean;
  searches: number;
  callerTurn?: string;
  callerText?: string;
  request?: import('./documentation-issue').LookupRequest;
  outcome?: import('./support-documentation').DocumentationResult['status'];
};
export interface ToolContext {
  callerTurn?: string;
  reviewedTurn?: string;
  pendingWindow?: PendingWindow;
  documentation?: DocumentState;
  identity: Identity; customerId?: string; tickets: SupportCase[]; draft?: Draft;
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
  if (typeof name !== 'string' || !Object.hasOwn(hostedToolFields, name) || !args || typeof args !== 'object' || Array.isArray(args)) return false;
  const allowed: readonly string[] = hostedToolFields[name];
  return Object.keys(args).every(k => allowed.includes(k) && (['confirmed','overview','quickstart','integration'].includes(k) ? typeof args[k] === 'boolean'
    : typeof args[k] === 'string' && args[k].length <= 320));
}

function validIntake(d: Intake | undefined, customer: Customer): d is Intake {
  return !!d && d.customerId === customer.id && /^CS-\d{6}$/.test(d.id) && typeof d.issue === 'string'
    && d.issue.trim().length > 0 && d.issue.length <= 320 && typeof d.note === 'string' && d.note.length <= 160
    && ['low','normal','high'].includes(d.priority);
}

function requestWindow(intake: Intake, windows: string[]): ToolResult {
  const { id, customerId, issue, note, priority, previousVersion } = intake;
  const pendingWindow = { id, customerId, issue, note, priority, previousVersion,
    offeredWindows: windows.map(startsAt => ({
      // The demo offers one two-hour window per business day.
      id: 'window-' + startsAt.slice(0, 10), startsAt, label: describeWindow(startsAt),
    })) };
  const action = previousVersion ? 'prepare_reschedule' : 'prepare_ticket';
  return { status: 'choose_window', draft: null, pendingWindow,
    message: 'No selected window yet. Offer two dated choices, then wait. When the caller chooses, call ' + action + ' with followUpMode selected and the chosen window id in followUp.' };
}

export function executeSupportTool(call: ToolCall, ctx: ToolContext, operation: string, now = new Date()): ToolResult {
  if (ctx && ctx.tickets === undefined) return toolError('Could not read saved tickets in this browser.');
  if (!validCall(call) || !/^[\w:.-]{1,160}$/.test(operation) || !ctx || !Array.isArray(ctx.tickets)
    || !ctx.tickets.every(isSupportCase)) return toolError('Invalid support request or saved record.');
  const { name, arguments: a } = call;
  const str = (key: string) => typeof a[key] === 'string' ? (a[key] as string).trim() : '';
  const customer = findSampleCustomer(ctx.identity);
  const legacy = ctx.tickets.find(t => t.id === str('ticketId') && !t.customerId);
  if (!customer) {
    if (name === 'get_ticket' && legacy) return { status: 'found', message: 'Previously saved in this browser.', ticket: legacy };
    return { status: 'identity_needed', message: 'Select a fictional name and email in Customer profile.' };
  }
  const history = ctx.tickets.filter(t => t.customerId === customer.id);
  if (!history.some(t => t.id === customer.historyId)) history.push(seedHistory(customer));
  if (name === 'lookup_customer') return { status: 'profile', message: 'Fictional profile found.', customer, history };
  // Resolve an already selected fictional identity as part of the requested
  // operation, so a missing prior lookup cannot lose the caller's intent.
  const linked = customer.id === ctx.customerId;
  const result = executeForCustomer(call, linked ? ctx : { ...ctx, draft: undefined, pendingWindow: undefined },
    operation, now, customer, history, legacy);
  return linked ? result : { ...result, customer, history };
}

function executeForCustomer(call: ToolCall, ctx: ToolContext, operation: string, now: Date,
  customer: Customer, history: SupportCase[], legacy?: SupportCase): ToolResult {
  const { name, arguments: a } = call;
  const str = (key: string) => typeof a[key] === 'string' ? (a[key] as string).trim() : '';
  const draft = validIntake(ctx.draft, customer) && typeof ctx.draft.startsAt === 'string' ? ctx.draft : undefined;
  const pending = validIntake(ctx.pendingWindow, customer) && Array.isArray(ctx.pendingWindow.offeredWindows) ? ctx.pendingWindow : undefined;
  const windows = availableWindows(now);
  const choicesFor = (previous?: SupportCase) => previous && hasScheduledFollowUp(previous)
    ? windows.filter(start => start !== previous.startsAt) : windows;
  const intake = pending ?? draft;
  const original = intake?.previousVersion
    ? history.find(t => t.id === intake.id) ?? ctx.tickets.find(t => !t.customerId && t.id === intake.id)
    : undefined;
  if (intake && ctx.callerTurn && ctx.callerTurn === ctx.reviewedTurn &&
      ['prepare_ticket', 'prepare_reschedule', 'create_ticket', 'cancel_draft', 'update_ticket'].includes(name)) {
    if (pending) return requestWindow(pending, choicesFor(original));
    return { status: 'awaiting_confirmation', message: 'The caller has not spoken since the draft was prepared. Read back the existing draft and wait for their next turn.', draft };
  }
  const targetId = str('ticketId');
  const ticket = history.find(t => t.id === targetId) ?? legacy;
  const replay = history.find(t => t.operations?.includes(operation));
  if (replay) return { status: 'saved', message: 'This operation was already saved.', ticket: replay };
  const fail = toolError;
  if (name === 'cancel_draft') return { status: 'cancelled', draft: null, message: 'Draft cancelled.' };
  if (name === 'review_ticket' && pending) return requestWindow(pending, choicesFor(original));
  if (name === 'review_ticket' && draft?.followUpScheduled && !windows.includes(draft.startsAt)) return requestWindow(draft, choicesFor(original));
  if (name === 'review_ticket') return draft ? { status: 'review', draft, message: draft.followUpScheduled ? describeWindow(draft.startsAt) : 'Pending ticket draft.' } : fail('No pending draft.');
  if (name === 'get_ticket') return ticket ? { status: 'found', ticket, message: hasScheduledFollowUp(ticket) ? describeWindow(ticket.startsAt) : 'Ticket found.' } : fail('Ticket not found.');
  const priority = str('priority');
  if (priority && !['low','normal','high'].includes(priority)) return fail('Unknown priority.');
  const status = str('status');
  if (status && status !== 'open' && status !== 'resolved') return fail('Unknown ticket status.');
  const makeId = () => {
    let id: string;
    do { id = 'CS-' + Math.floor(100000 + Math.random() * 900000); }
    while (ctx.tickets.some(t => t.id === id) || seedCustomers.some(p => p.historyId === id));
    return id;
  };
  const issue = str('summary');
  const note = str('note');
  if (name === 'prepare_ticket' || name === 'prepare_reschedule') {
    if (name === 'prepare_reschedule' && !ticket) return fail('Use a saved ticket number for rescheduling. Continue new-ticket intake with the new-ticket tool.');
    if (name === 'prepare_reschedule' && ticket && intake && !intake.previousVersion) {
      return { status: 'draft_in_progress', message: 'There is an unsaved new ticket draft. For a time choice continue preparing that draft. '
        + 'If the caller asked to reschedule ' + ticket.id + ', ask whether to keep the draft or discard it to work on that ticket. Wait for the answer.' };
    }
    const previous = name === 'prepare_reschedule' ? ticket : undefined;
    const current = previous ? (intake?.id === previous.id ? intake : undefined) : (intake?.previousVersion ? undefined : intake);
    const description = previous?.issue ?? (issue || current?.issue || '');
    const detail = note || current?.note || '';
    const details = { id: previous?.id ?? current?.id ?? makeId(), customerId: customer.id, issue: description,
      note: addsTicketDetail(description, detail) ? detail : '', priority: (priority || current?.priority || previous?.priority || 'normal') as Priority,
      previousVersion: previous?.updatedAt };
    if (!validIntake(details, customer)) return fail('Provide a short issue description and note.');
    const choices = choicesFor(previous);
    const requested = str('followUp');
    const mode = str('followUpMode');
    const reviewed = current && 'startsAt' in current ? current : undefined;
    let start: string | undefined;
    let scheduled = true;
    if (!mode) {
      // In-flight older sessions send an empty value, "next", or an ISO timestamp.
      start = requested === 'next' ? choices.find(w => w > (reviewed?.startsAt ?? previous?.startsAt ?? ''))
        : requested || reviewed?.startsAt || choices.find(w => w !== previous?.startsAt);
      scheduled = Boolean(previous || requested || reviewed?.followUpScheduled);
      if (current === pending && pending && !requested) return requestWindow(details, choices);
    } else if (mode === 'none' && !previous) {
      start = windows[0]; // Ordinary receipts retain their legacy timestamp field.
      scheduled = false;
    } else if (mode === 'next_available') {
      start = choices[0];
    } else if (mode === 'selected') {
      const alreadyReviewed = reviewed?.followUpScheduled && requested === reviewed.startsAt;
      const offered = current?.offeredWindows?.find(w => w.id === requested || w.startsAt === requested);
      start = offered?.startsAt ?? (alreadyReviewed ? requested : undefined);
    }
    if (!start || !choices.includes(start)) return requestWindow(details, choices);
    const next: Draft = { ...details, startsAt: start, followUpScheduled: scheduled, offeredWindows: current?.offeredWindows };
    return { status: 'review', draft: next, message: next.followUpScheduled ? 'Read back the issue and proposed window, then ask whether to save: ' + describeWindow(start) : 'Read back the ticket draft for confirmation.' };
  }
  const at = now.toISOString();
  let record: SupportCase;
  if (name === 'create_ticket' || (name === 'update_ticket' && str('draftId'))) {
    if (!draft || str('draftId') !== draft.id || a.confirmed !== true) return fail(pending ? 'There is no reviewed draft. Use the preparation tool from the window choices with the selected window id before requesting confirmation.' : 'A reviewed draft and caller confirmation are required.');
    const prev = draft.previousVersion ? ticket : undefined;
    if (name === 'update_ticket' ? (!prev || prev.id !== draft.id || prev.updatedAt !== draft.previousVersion)
      : (draft.previousVersion || ctx.tickets.some(t => t.id === draft.id))) return fail('Ticket changed. Review it again.');
    if (draft.followUpScheduled && !windows.includes(draft.startsAt)) return requestWindow(draft, choicesFor(prev));
    const receipt = createReceipt({ id: draft.id, issue: draft.issue, steps: prev?.steps ?? (draft.note ? [draft.note] : []),
      context: prev?.context, startsAt: draft.followUpScheduled ? draft.startsAt : windows[0], previous: prev }, now);
    if (!receipt) return fail('Review the follow-up window again.');
    record = { ...prev, ...receipt, followUpScheduled: draft.followUpScheduled, customerId: customer.id, priority: draft.priority, status: prev?.status ?? 'open' };
  } else if (name === 'update_ticket') {
    if (!ticket || (!status && !note && !priority)) return fail('Choose a ticket and at least one change.');
    record = { ...ticket, customerId: customer.id, updatedAt: at, priority: (priority || ticket.priority || 'normal') as Priority,
      status: (status || ticket.status || 'open') as SupportCase['status'], notes: note ? [...(ticket.notes ?? []), note] : ticket.notes };
  } else {
    const queue = queues.find(q => q === str('queue'));
    if (targetId && !ticket) return fail('Ticket not found. Check the ticket number.');
    if (!queue || !issue || !str('reason')) return fail('Provide a valid queue, reason and summary.');
    const receipt = ticket ?? createReceipt({ id: makeId(), issue, steps: [], startsAt: windows[0] }, now);
    if (!receipt) return fail('Could not prepare the handoff.');
    record = { ...receipt, followUpScheduled: !!ticket && hasScheduledFollowUp(ticket), customerId: customer.id, priority: receipt.priority ?? 'normal', status: 'open', updatedAt: at,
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
