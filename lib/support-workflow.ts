import {
  availableWindows, describeWindow, followUpStatus, isSupportCase, readSupportCases,
  SUPPORT_CONFIRMATION_CUE, SUPPORT_STORAGE_KEY, describeCaseContext, getCaseContext, type CaseContext, type CaseDraft, type SupportCase,
} from './support-cases';

const digits: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};

export function spokenCaseId(text: string) {
  const match = text.toLowerCase().match(/\b(?:c\s*[.-]?\s*s|case(?:\s+number)?|ticket(?:\s+number)?)\b[\s:.-]*((?:\d+|zero|oh|one|two|three|four|five|six|seven|eight|nine)(?:[\s,.-]*(?:\d+|zero|oh|one|two|three|four|five|six|seven|eight|nine)\b)*)/);
  const number = match?.[1].match(/\d+|[a-z]+/g)?.map(part => digits[part] ?? part).join('');
  return number?.length === 6 ? 'CS-' + number : undefined;
}

function sayId(id: string) {
  return 'C S ' + id.slice(3).split('').join(' ');
}

function cleanSpeech(text: string) {
  return text.trim().replace(/[.!?,\u3002\uff01\uff1f\uff0c]+$/g, '').toLowerCase();
}

const requestPrefix = /^(?:please )?(?:(?:can|could|would) you )?/i;
const lookup = /^(?:(?:check|look up|find|track|show me) (?:the |my )?(?:status (?:of|for) (?:the |my )?)?(?:support )?(?:case|ticket)|(?:case|ticket) status)(?: number)?(?: please)?$/;
const caseNumber = /(?:c\s*[.-]?\s*s[ :.-]*|(?:number[ :.-]+)?)(?:\d+|zero|oh|one|two|three|four|five|six|seven|eight|nine)(?:[ ,.-]+(?:\d+|zero|oh|one|two|three|four|five|six|seven|eight|nine))*$/;
const showTicket = /^(?:(?:show me|let me (?:see|view)) (?:the |my |current )?(?:ticket|case|ticket draft|case draft|ticket details|case details|reported issue|recorded issue)|(?:\u8bf7|\u5e2e\u6211)?(?:\u8ba9\u6211\u770b\u5230|\u7ed9\u6211\u770b|\u67e5\u770b)(?:\u4e00\u4e0b)?\s*(?:ticket|\u5de5\u5355)(?:\u8349\u7a3f)?)(?: please)?$/;
const showCalendar = /^(?:(?:show me|let me (?:see|view)) (?:the |my |current )?(?:calendar|follow[- ]?up (?:time|window))|(?:\u8bf7|\u5e2e\u6211)?(?:\u8ba9\u6211\u770b\u5230|\u7ed9\u6211\u770b|\u67e5\u770b)(?:\u4e00\u4e0b)?\s*(?:calendar|\u65e5\u5386|\u8ddf\u8fdb\u65f6\u95f4))(?: please)?$/;

function caseLookup(text: string) {
  const command = text.replace(requestPrefix, '').replace(/ please$/, '');
  if (lookup.test(command)) return {};
  const number = command.match(caseNumber);
  if (!number || number.index === undefined) return;
  const prefix = command.slice(0, number.index).trimEnd();
  if (prefix && !lookup.test(prefix)) return;
  const id = spokenCaseId('case ' + number[0]) ?? spokenCaseId(number[0]);
  if (id) return { id };
}

const appendToCase = /^add (.+) to (?:the |my |this )?(?:case|ticket)(?: draft)?[.!]?$/i;
const caseEdit = /^(?:(?:add to|update|edit|change|correct) (?:the |my |this )?(?:case|ticket)(?: draft)?(?: (?:issue|description))?|(?:add|include) (?:it|that|this|the last detail|what i just said) (?:to|in) (?:the |my |this )?(?:case|ticket))$/;
const issueEdit = /^(?:update|edit|change|correct) (?:the |my |this )?(?:case|ticket)(?: draft)? (?:issue|description)$/;
const caseChange = /^(?:change|correct|update) (?:the |my |this )?(?:case|ticket)(?: draft)? (?:issue|description) to (.+)$/i;
const addDetail = /^(?:add to (?:the |my |this )?(?:case|ticket)(?: draft)?[:,]?\s+)(.+)$/i;
const unclearDetail = /^(?:it|that|this|that too|the last detail|what i just said)[.!]?$/i;
const informationQuestion = /[?\uff1f]\s*$|^(?:who|what|where|when|why|how|which|can|could|would|should|is|are|do|does|did|will)\b/i;
const detailReply = /^(?:i|we|my|our|the|it)\b/i;
const pause = /^(?:wait(?: a (?:second|minute|moment))?|hold on|give me a (?:second|minute|moment)|(?:let me|i need time to) think)$/;

function requestedEdit(transcript: string) {
  const request = transcript.trim().replace(requestPrefix, '').replace(/[?？]$/, '');
  const correction = request.match(caseChange)?.[1];
  if (correction) return { kind: 'issue' as const, detail: correction };
  const detail = request.match(appendToCase)?.[1] ?? request.match(addDetail)?.[1];
  if (detail && !unclearDetail.test(detail)) return { kind: 'detail' as const, detail };
  const normalized = cleanSpeech(request);
  if (issueEdit.test(normalized)) return { kind: 'clarify' as const, field: 'issue' as const };
  if (detail || caseEdit.test(normalized)) return { kind: 'clarify' as const, field: 'detail' as const };
}

const schedule = /^(?:please )?(?:(?:can|could|would) you )?(?:schedule|set up|book)(?: me)? (?:a |the )?follow[- ]?up(?: please)?$/;
const createTicket = /^(?:please |(?:can|could|would) (?:you|i|we) |i (?:want|need|would like) to |i(?:'d|’d) like to |so you (?:kinda |can )?)*(?:help me (?:to )?)?(?:create|open|file|raise|submit) (?:a |an |the |my )?(?:support )?(?:case|ticket)(?: for me| please)*$/;
// Mandarin requests for opening a ticket, including optional "one" and "support".
const createTicketZh = /^(?:\u8bf7|\u5e2e\u6211|\u6211\u60f3|\u6211\u8981|\u80fd\u4e0d\u80fd|\u53ef\u4ee5)*(?:\u521b\u5efa|\u63d0\u4ea4|\u5f00|\u5efa)(?:\u4e00?\u4e2a)?(?:\u6280\u672f\u652f\u6301|\u6280\u672f|\u5ba2\u670d|\u652f\u6301)?\u5de5\u5355(?:\u5417|\u5427)?$/;
const greeting = /^(?:(?:hello|hi|hey)(?: there)?|(?:please )?say (?:hello|hi)(?: please)?)$/;
const presenceCheck = /^(?:(?:hello|hi|hey)[\s,.!?]+)?(?:(?:are you )?(?:still )?(?:there|here)|((?:can|could) you (?:still )?hear me)|you seem to (?:get|be) lost|\u4f60\u8fd8\u5728\u5417|\u8fd8\u5728\u5417|\u5728\u5417)(?:[\s,.!?]+(?:please )?say (?:hello|hi)(?: please)?)?$/;

function sessionCheckReply(text: string) {
  if (greeting.test(text)) return 'Hi! How can I help?';
  const presence = presenceCheck.exec(text);
  if (presence) return presence[1] ? 'I’m here. I can hear you.' : 'I’m here.';
}

function requestsFollowUp(text: string) {
  return schedule.test(text) || createTicket.test(text) || createTicketZh.test(text);
}
const reschedule = /^(?:please )?(?:(?:can|could) (?:we|you) )?(?:change (?:the |my )?follow[- ]?up (?:time|window)|reschedule(?: (?:it|my follow[- ]?up|the follow[- ]?up))?|(?:give me |try )?another (?:time|slot)|(?:choose|pick) (?:a )?different (?:time|slot))(?: please)?$/;
const confirm = /^(?:\u786e\u8ba4(?:\u4fdd\u5b58)?|\u597d\u7684?|\u53ef\u4ee5|confirm(?: it| please| and save| (?:my |the )?(?:ticket|case))?|yes(?:,? please|,? confirm|,? please confirm|,? go ahead)?|go ahead(?: and (?:save|submit)(?: it)?)?|(?:save|submit) (?:the |my |this )?(?:ticket|case))$/;
const saveRequest = /^(?:confirm|save|submit) (?:the |my |this )?(?:support )?(?:ticket|case)(?: please)?$/;
const confirmsSave = (text: string) => confirm.test(text) || saveRequest.test(text.replace(requestPrefix, ''));
const abandonEdit = /^(?:no(?:,? thanks)?|never mind|skip (?:it|that)|do not add it|don't add it)$/;
const cancel = /^(?:\u53d6\u6d88|\u4e0d\u7528|\u4e0d\u8981\u4fdd\u5b58|cancel(?: it| that| (?:the |my |this )?(?:ticket|case))?|no(?:,? thanks)?|never mind|stop|do not save|don't save)$/;

export function createSupportWorkflow(options: {
  storage: () => Storage;
  speak: (text: string, confirmation?: boolean) => Promise<void>;
  saved: (record: SupportCase) => void;
  error: (message: string) => void;
  now?: () => Date;
  commit?: (draft: CaseDraft) => Promise<SupportCase>;
}) {
  const now = options.now ?? (() => new Date());
  const commit = options.commit ?? (async (draft: CaseDraft) => {
    const response = await fetch('/api/support/cases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft),
    });
    const data = await response.json() as { record?: unknown };
    if (!response.ok || !isSupportCase(data.record) || data.record.id !== draft.id
      || data.record.startsAt !== draft.startsAt) throw new Error('Invalid receipt');
    return data.record;
  });

  let selected: SupportCase | undefined;
  let draft: CaseDraft | undefined;
  let awaitingIssue = false;
  let offeredTicket: CaseContext | undefined;
  const offeredIssues = new Set<string>();
  let awaitingEditDetail: 'issue' | 'detail' | undefined;
  let heardProposal = false;
  let busy = false;
  let active = true;
  let issue = '';
  let steps: string[] = [];
  let context: CaseContext | undefined;

  const speak = async (message: string, confirmation = false) => {
    if (!active) return;
    try {
      await options.speak(message, confirmation);
    } catch {
      options.error('The assistant could not speak the update. You can ask again.');
    }
  };

  const propose = async (next: CaseDraft) => {
    draft = next;
    heardProposal = false;
    const action = next.previous
      ? 'Change case ' + sayId(next.id) + ' to '
      : 'Save a simulated case for ' + (next.context ? describeCaseContext(next.context) : next.issue) + '. '
        + (next.steps.length ? 'Additional details you shared: ' + next.steps.join('. ') + '. ' : '')
        + 'The demo follow-up would be ';
    await speak(action + describeWindow(next.startsAt) + '. You can ask for another time. Would you like me to save this ticket?', true);
  };

  const safeCaseDetail = (clean: string) => !(
    clean.length < (/\p{Script=Han}/u.test(clean) ? 4 : 8) || /\b(?:password|passcode|verification code|social security|credit card|cvv)\b/i.test(clean)
    || /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(clean)
    || /(?:\d[\s-]?){7,}/.test(clean)
  );

  const remember = (text: string) => {
    const clean = text.trim();
    if (!safeCaseDetail(clean)) return;
    const corrected = clean.match(/^(?:actually|correction|i meant)[,:\s]+(.+)/i);
    if (!issue || corrected) {
      context = undefined;
      issue = (corrected?.[1] ?? clean).slice(0, 320);
      steps = [];
    } else if (!steps.includes(clean.slice(0, 160))) {
      steps = [...steps.slice(-1), clean.slice(0, 160)];
    }
  };

  const start = async (lookupSummary?: string) => {
    if (!issue && !context) {
      awaitingIssue = true;
      await speak('Briefly describe the issue you want to save. Use sample details and leave out personal information.');
      return;
    }
    const existing = readSupportCases(options.storage());
    const id = Array.from({ length: 5 }, () => {
      const random = crypto.getRandomValues(new Uint32Array(1))[0];
      return 'CS-' + String(random % 1_000_000).padStart(6, '0');
    }).find(candidate => !existing.some(record => record.id === candidate));
    if (!id) throw new Error('Unable to allocate a case ID');
    selected = undefined;
    const [startsAt] = availableWindows(now());
    const caseSteps = context ? [] : steps;
    await propose({
      id, issue: context?.symptom ?? issue, startsAt, context,
      steps: lookupSummary ? [...caseSteps.slice(-1), lookupSummary] : caseSteps,
    });
  };

  async function userTurn(transcript: string) {
    if (!active) return;
    const text = cleanSpeech(transcript);
    const checkReply = sessionCheckReply(text);
    if (checkReply) {
      await options.speak(checkReply).catch(() => options.error('The assistant could not speak the update. You can ask again.'));
      return;
    }
    if (busy || pause.test(text)) return;
    const command = text.replace(requestPrefix, '');
    const lookupRequest = caseLookup(text);
    const edit = draft ? requestedEdit(transcript) : undefined;
    const answersEdit = awaitingEditDetail && detailReply.test(text) && !informationQuestion.test(transcript);
    busy = true;
    try {
      if (offeredTicket) {
        const offer = offeredTicket;
        offeredTicket = undefined;
        if (requestsFollowUp(text) || confirmsSave(text)) {
          context = offer;
          await start();
          return;
        }
        if (cancel.test(text)) {
          await speak('Okay. I’ll leave it there.');
          return;
        }
      }
      if (!lookupRequest?.id && (showTicket.test(command) || showCalendar.test(command))) {
        const record = draft ?? selected;
        if (!record) {
          await speak('Say check case followed by your six-digit case number first.');
        } else if (showCalendar.test(command)) {
          if (!draft && selected) options.saved(selected);
          await speak((draft ? 'Proposed follow-up: ' : 'Saved follow-up: ') + describeWindow(record.startsAt) + '.'
            + (draft ? '' : ' Use Add to Google Calendar on the case card to set a reminder.'));
        } else {
          if (!draft && selected) options.saved(selected);
          const details = record.context ? describeCaseContext(record.context) : record.issue;
          await speak((draft ? 'Ticket draft: ' : 'Saved ticket: ') + details
            + (record.steps.length ? '. Additional details: ' + record.steps.join('. ') : '')
            + '. Follow-up: ' + describeWindow(record.startsAt) + '.');
        }
        return;
      }
      if (lookupRequest) {
        const { id } = lookupRequest;
        const found = id ? readSupportCases(options.storage()).find(record => record.id === id) : undefined;
        if (!draft && !awaitingIssue) selected = found;
        if (!found) {
          await speak(id
            ? 'I could not find that case in this browser. Check the number and say all six digits.'
            : 'Say your case number beginning with C S, followed by all six digits.');
          return;
        }
        options.saved(found);
        const status = followUpStatus(found, now().getTime());
        const offer = !draft && status === 'Follow-up window passed'
          ? ' Say reschedule to pick a new window.' : '';
        await speak('Case ' + sayId(found.id) + '. You reported: ' + (found.context ? describeCaseContext(found.context) : found.issue) + '. '
          + status + '. The simulated window is ' + describeWindow(found.startsAt) + '.' + offer);
        return;
      }
      if (awaitingEditDetail && abandonEdit.test(text)) {
        awaitingEditDetail = undefined;
        await speak('Okay. The draft is ready for your review.');
        return;
      }
      if (cancel.test(text) && (draft || awaitingIssue)) {
        draft = undefined;
        awaitingIssue = false;
        awaitingEditDetail = undefined;
        await speak('Okay. I left your saved cases as they were.');
        return;
      }
      if (confirmsSave(text) && draft) {
        if (awaitingEditDetail) {
          await speak('Tell me the change you want, or say skip that to return to the draft.');
          return;
        }
        if (!heardProposal) {
          await propose(draft);
          return;
        }
        const current = draft;
        const storage = options.storage();
        const records = readSupportCases(storage);
        const existing = records.find(record => record.id === current.id);
        if (current.previous && existing?.updatedAt !== current.previous.updatedAt) {
          draft = undefined;
          await speak('That case changed in this browser. Look up the case again before rescheduling.');
          return;
        }
        const record = existing && !current.previous ? existing : await commit(current);
        if (!active) return;
        const latest = readSupportCases(storage);
        const latestRecord = latest.find(item => item.id === current.id);
        if (current.previous && latestRecord?.updatedAt !== current.previous.updatedAt) {
          draft = undefined;
          await speak('That case changed in this browser. Look up the case again before rescheduling.');
          return;
        }
        selected = latestRecord && !current.previous ? latestRecord : record;
        storage.setItem(SUPPORT_STORAGE_KEY, JSON.stringify([
          selected, ...latest.filter(item => item.id !== selected?.id),
        ]));
        draft = undefined;
        options.saved(selected);
        await speak('Demo case ' + sayId(selected.id) + ' was saved in this browser. '
          + 'The simulated follow-up window is ' + describeWindow(selected.startsAt) + '.');
        return;
      }
      if (reschedule.test(text)) {
        awaitingEditDetail = undefined;
        const candidate = draft ?? (selected && { ...selected, previous: selected });
        if (!candidate) {
          await speak('Say the case number you want to reschedule first.');
          return;
        }
        const windows = availableWindows(now());
        const startsAt = (draft && windows.find(window => window > draft!.startsAt))
          || windows.find(window => window !== candidate.startsAt && window !== candidate.previous?.startsAt);
        if (startsAt) await propose({ ...candidate, startsAt });
        else await speak('There is no other demo window in the next two weeks.');
        return;
      }
      if (requestsFollowUp(text)) {
        if (draft) {
          awaitingEditDetail = undefined;
          await propose(draft);
        }
        else await start();
        return;
      }
      if (confirmsSave(text) || cancel.test(text)) return;
      if (draft) {
        if (draft.previous) {
          if (edit) await speak('For this saved case you can change the follow-up time. Say reschedule to choose another window.');
          return;
        }
        if (edit?.kind === 'clarify') {
          awaitingEditDetail = edit.field;
          await speak(edit.field === 'issue'
            ? 'What should the ticket say the issue is? Say the corrected description, or say skip that.'
            : 'What should I add to the ticket? Say the detail, or say skip that.');
          return;
        }
        if (!edit && !answersEdit) {
          awaitingEditDetail = undefined;
          return;
        }
        const detail = (edit?.detail ?? transcript).trim();
        if (!safeCaseDetail(detail)) {
          await speak('Please give a short issue detail without personal or sensitive information.');
          return;
        }
        const field = edit?.kind ?? awaitingEditDetail;
        awaitingEditDetail = undefined;
        if (field === 'issue') {
          await propose({ ...draft, issue: detail.slice(0, 320), context: undefined });
        } else {
          const step = detail.slice(0, 160);
          const nextSteps = draft.steps.includes(step) ? draft.steps : [...draft.steps.slice(-1), step];
          await propose({ ...draft, steps: nextSteps });
        }
        return;
      }
      if (awaitingIssue && informationQuestion.test(transcript)) return;
      remember(transcript);
      if (awaitingIssue && issue) {
        awaitingIssue = false;
        await start();
      }
    } catch {
      heardProposal = false;
      options.error('The demo could not access or save this case. Check storage access and try again.');
      await speak('I could not finish that request. Ask again to retry.');
    } finally {
      busy = false;
    }
  }

  return {
    userTurn,
    handlesCommand(transcript: string) {
      const text = cleanSpeech(transcript);
      const command = text.replace(requestPrefix, '');
      return Boolean(sessionCheckReply(text) || showTicket.test(command) || showCalendar.test(command)
        || caseLookup(text) || requestsFollowUp(text) || reschedule.test(text)
        || (awaitingIssue && !informationQuestion.test(transcript))
        || ((draft || offeredTicket) && (confirmsSave(text) || cancel.test(text)))
        || (draft && requestedEdit(transcript))
        || (awaitingEditDetail && (abandonEdit.test(text) || (detailReply.test(text) && !informationQuestion.test(transcript)))));
    },
    hasPendingCase() { return Boolean(draft || awaitingIssue || offeredTicket); },
    async offerTicket(caseDetails: string) {
      if (!active || busy || draft || awaitingIssue || offeredTicket) return false;
      const summary = getCaseContext(caseDetails);
      if (!summary?.productPlatform) return false;
      const key = cleanSpeech(summary.productPlatform) + ':' + cleanSpeech(summary.symptom);
      if (offeredIssues.has(key)) return false;
      offeredIssues.add(key);
      offeredTicket = summary;
      await speak('Would you like me to draft a simulated support ticket for this issue?');
      return true;
    },
    async offerFollowUp(queries: string[], caseDetails?: string) {
      if (!active || busy || draft || awaitingIssue || offeredTicket) return;
      const summary = caseDetails && getCaseContext(caseDetails);
      if (summary) context = summary;
      const lookupSummary = ('Documentation searched: ' + queries.join(', ')).slice(0, 160);
      busy = true;
      try {
        await start(lookupSummary);
      } catch {
        options.error('The demo could not prepare this case. Ask to schedule a follow-up to retry.');
        await speak('I could not prepare the simulated case. Say schedule a follow-up to try again.');
      } finally {
        busy = false;
      }
    },
    agentTurn(text: string) {
      const incoming = getCaseContext(text);
      if (!draft && incoming) context = incoming;
      if (draft && cleanSpeech(text).includes(SUPPORT_CONFIRMATION_CUE)) heardProposal = true;
    },
    stop() { active = false; },
  };
}
