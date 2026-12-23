export const SUPPORT_TIME_ZONE = 'America/New_York';
export const SUPPORT_STORAGE_KEY = 'agora-support-cases-v1';
export const SUPPORT_CONFIRMATION_CUE = 'say confirm to save';

export interface CaseContext {
  productPlatform: string;
  symptom: string;
  checks: string;
  pendingEvidence: string;
}

export interface SupportCase {
  id: string;
  customerId?: string;
  followUpScheduled?: boolean;
  priority?: 'low' | 'normal' | 'high';
  status?: 'open' | 'resolved';
  notes?: string[];
  handoff?: { queue: string; reason: string; summary: string };
  notices?: { kind: 'confirmation' | 'handoff'; text: string; at: string }[];
  operations?: string[];
  issue: string;
  steps: string[];
  context?: CaseContext;
  createdAt: string;
  updatedAt: string;
  startsAt?: string;
  endsAt?: string;
}

type ScheduledCase = SupportCase & { startsAt: string; endsAt: string };

export type CaseDraft = Pick<SupportCase, 'id' | 'issue' | 'steps' | 'context'> & {
  startsAt: string;
  previous?: SupportCase;
};

const localDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: SUPPORT_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});
const localHour = new Intl.DateTimeFormat('en-US', {
  timeZone: SUPPORT_TIME_ZONE, hour: 'numeric', hourCycle: 'h23',
});
const dateLabel = new Intl.DateTimeFormat('en-US', {
  timeZone: SUPPORT_TIME_ZONE, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
});

export function availableWindows(now: Date) {
  const day = new Date(localDate.format(now) + 'T00:00:00Z');
  const windows: string[] = [];
  for (let offset = 0; offset <= 14; offset++) {
    const date = new Date(day);
    date.setUTCDate(day.getUTCDate() + offset);
    if (date.getUTCDay() === 0 || date.getUTCDay() === 6) continue;
    date.setUTCHours(14);
    date.setUTCHours(28 - Number(localHour.format(date)));
    if (date > now) windows.push(date.toISOString());
  }
  return windows;
}

export function requestedWindow(windows: string[], requested: string) {
  return windows.find(start => {
    const date = new Date(start);
    const day = localDate.format(date);
    return requested === day || requested === day + 'T' + localHour.format(date) + ':00';
  });
}

function endOfWindow(startsAt: string) {
  return new Date(Date.parse(startsAt) + 2 * 60 * 60 * 1000).toISOString();
}

export function describeWindow(startsAt: string) {
  return dateLabel.format(new Date(startsAt)) + ', 2:00–4:00 PM Eastern time';
}

// Compare request wording without discarding technical identifiers, numbers or negation.
function issueText(text: string) {
  return text.trim()
    .replace(/^(?:request(?:ing)? (?:support|help|assistance) (?:for|with)|(?:support|help|assistance) request (?:for|with))\s+/i, '')
    .replace(/\b(?:a|an|the)\s+/gi, '')
    .replace(/[.!?]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function addsTicketDetail(issue: string, detail: string) {
  return Boolean(detail.trim()) && issueText(detail) !== issueText(issue);
}

export function hasScheduledFollowUp(record: SupportCase): record is ScheduledCase {
  if (!record.startsAt || !record.endsAt) return false;
  if (record.followUpScheduled !== undefined) return record.followUpScheduled;
  // Older follow-up cases predate this flag. Direct handoffs also had a
  // placeholder window; their first notification identifies those records.
  return record.notices?.[0]?.kind !== 'handoff';
}

export function followUpStatus(record: SupportCase, now = Date.now()) {
  if (!hasScheduledFollowUp(record)) return 'No follow-up scheduled';
  if (now < Date.parse(record.startsAt)) return 'Before the follow-up window';
  if (now < Date.parse(record.endsAt)) return 'Follow-up window in progress';
  return 'Follow-up window passed';
}

function validTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString() === value;
}

export function getCaseContext(text: string): CaseContext | undefined {
  const match = text.match(/\{CASE\|([^{}|]*)\|([^{}|]*)\|([^{}|]*)\|([^{}|]*)\}/i);
  if (!match) return;
  const [productPlatform, symptom, checks, pendingEvidence] = match.slice(1).map(field => {
    const value = field.trim();
    return /\b(?:password|passcode|certificate|secret|credit card)\b|@|\b[A-Fa-f0-9]{24,}\b/i.test(value) ? '' : value.slice(0, 240);
  });
  if (!symptom) return;
  return { productPlatform, symptom, checks, pendingEvidence };
}

export function describeCaseContext(context: CaseContext) {
  return [
    context.productPlatform && 'Product and platform: ' + context.productPlatform,
    context.symptom && 'Symptom: ' + context.symptom,
    context.checks && 'Checks and results: ' + context.checks,
    context.pendingEvidence && 'Still needed: ' + context.pendingEvidence,
  ].filter(Boolean).join('. ');
}

function validDetails(value: Partial<CaseDraft>) {
  return typeof value.id === 'string' && /^CS-\d{6}$/.test(value.id)
    && typeof value.issue === 'string' && value.issue.trim().length > 0 && value.issue.length <= 320
    && Array.isArray(value.steps) && value.steps.length <= 2
    && value.steps.every(step => typeof step === 'string' && step.length > 0 && step.length <= 160)
    && (value.context === undefined || Boolean(value.context && [
      value.context.productPlatform, value.context.symptom, value.context.checks, value.context.pendingEvidence,
    ].every(field => typeof field === 'string' && field.length <= 240) && value.context.symptom.trim()));
}

export function isSupportCase(value: unknown): value is SupportCase {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<SupportCase>;
  return validDetails(record)
    && (record.followUpScheduled === undefined || typeof record.followUpScheduled === 'boolean')
    && (record.customerId === undefined || typeof record.customerId === 'string')
    && (record.status === undefined || ['open', 'resolved'].includes(record.status))
    && (record.priority === undefined || ['low', 'normal', 'high'].includes(record.priority))
    && (record.notes === undefined || (Array.isArray(record.notes) && record.notes.every(n => typeof n === 'string')))
    && (record.operations === undefined || (Array.isArray(record.operations) && record.operations.every(n => typeof n === 'string')))
    && (record.handoff === undefined || Boolean(record.handoff && [record.handoff.queue, record.handoff.reason, record.handoff.summary].every(n => typeof n === 'string')))
    && (record.notices === undefined || (Array.isArray(record.notices) && record.notices.every(n => n && ['confirmation', 'handoff'].includes(n.kind) && typeof n.text === 'string' && validTimestamp(n.at))))
    && ((record.followUpScheduled === false && record.startsAt === undefined && record.endsAt === undefined)
      || (validTimestamp(record.startsAt) && validTimestamp(record.endsAt) && record.endsAt === endOfWindow(record.startsAt)))
    && validTimestamp(record.createdAt) && validTimestamp(record.updatedAt)
    && record.createdAt <= record.updatedAt;
}

export function createReceipt(value: unknown, now: Date): ScheduledCase | null {
  if (!value || typeof value !== 'object') return null;
  const draft = value as CaseDraft;
  if (!validDetails(draft) || !availableWindows(now).includes(draft.startsAt)) return null;
  if (draft.previous !== undefined && (
    !isSupportCase(draft.previous) || draft.previous.id !== draft.id
    || draft.previous.issue !== draft.issue || (hasScheduledFollowUp(draft.previous) && draft.previous.startsAt === draft.startsAt)
    || draft.previous.updatedAt > now.toISOString()
  )) return null;
  return {
    id: draft.id,
    issue: draft.issue,
    steps: draft.steps,
    ...(draft.context ? { context: draft.context } : {}),
    createdAt: draft.previous?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
    startsAt: draft.startsAt,
    endsAt: endOfWindow(draft.startsAt),
  };
}

export function readSupportCases(storage: Storage): SupportCase[] {
  const stored = storage.getItem(SUPPORT_STORAGE_KEY);
  if (stored === null) return [];
  const parsed: unknown = JSON.parse(stored);
  return Array.isArray(parsed) ? parsed.filter(isSupportCase) : [];
}

export function calendarUrl(record: ScheduledCase) {
  const dates = [record.startsAt, record.endsAt]
    .map(date => date.replace(/[-:]/g, '').replace(/\.\d{3}/, '')).join('/');
  const query = new URLSearchParams({
    action: 'TEMPLATE',
    text: 'Support follow-up reminder (demo) · ' + record.id,
    dates,
    ctz: SUPPORT_TIME_ZONE,
  });
  return 'https://calendar.google.com/calendar/render?' + query;
}
