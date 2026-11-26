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

const lookup = /\b(?:check|look up|find|status|track)\b.{0,45}\b(?:case|ticket)\b/;
const schedule = /^(?:please )?(?:(?:can|could|would) you )?(?:schedule|set up|book)(?: me)? (?:a |the )?follow[- ]?up(?: please)?$/;
const createTicket = /^(?:please |(?:can|could|would) (?:you|i|we) |i (?:want|need|would like) to |i(?:'d|’d) like to |so you (?:kinda |can )?)*(?:help me (?:to )?)?(?:create|open|file|raise|submit) (?:a |an |the |my )?(?:support )?(?:case|ticket)(?: for me| please)*$/;
// Mandarin requests for opening a ticket, including optional "one" and "support".
const createTicketZh = /^(?:\u8bf7|\u5e2e\u6211|\u6211\u60f3|\u6211\u8981|\u80fd\u4e0d\u80fd|\u53ef\u4ee5)*(?:\u521b\u5efa|\u63d0\u4ea4|\u5f00|\u5efa)(?:\u4e00?\u4e2a)?(?:\u6280\u672f\u652f\u6301|\u6280\u672f|\u5ba2\u670d|\u652f\u6301)?\u5de5\u5355(?:\u5417|\u5427)?$/;
const presenceCheck = /^(?:(?:hello|hey)[, ]+)?(?:(?:are you )?(?:still )?(?:there|here)|can you hear me|you seem to (?:get|be) lost|\u4f60\u8fd8\u5728\u5417|\u8fd8\u5728\u5417|\u5728\u5417)$/;

function requestsFollowUp(text: string) {
  return schedule.test(text) || createTicket.test(text) || createTicketZh.test(text);
}
const reschedule = /^(?:please )?(?:(?:can|could) (?:we|you) )?(?:reschedule(?: (?:it|my follow[- ]?up|the follow[- ]?up))?|(?:give me |try )?another (?:time|slot)|(?:choose|pick) (?:a )?different (?:time|slot))(?: please)?$/;
const confirm = /^(?:\u786e\u8ba4(?:\u4fdd\u5b58)?|\u597d\u7684?|\u53ef\u4ee5|confirm(?: it| please)?|yes(?: please|,? confirm|,? please confirm|,? go ahead)?|go ahead(?: and (?:save|submit)(?: it)?)?)$/;
const cancel = /^(?:\u53d6\u6d88|\u4e0d\u7528|\u4e0d\u8981\u4fdd\u5b58|cancel(?: it| that)?|no(?: thanks)?|never mind|stop|wait|do not save|don't save)$/;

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
      draft = undefined;
      options.error('The assistant could not speak the update. You can ask again.');
    }
  };

  const propose = async (next: CaseDraft) => {
    draft = next;
    heardProposal = false;
    const action = next.previous
      ? 'Change case ' + sayId(next.id) + ' to '
      : 'Save a simulated case for ' + (next.context ? describeCaseContext(next.context) : next.issue) + '. '
        + (!next.context && next.steps.length ? 'Additional details you shared: ' + next.steps.join('. ') + '. ' : '')
        + 'The demo follow-up would be ';
    await speak(action + describeWindow(next.startsAt) + '. Say confirm to save, or say another time.', true);
  };

  const remember = (text: string) => {
    const clean = text.trim();
    if (
      clean.length < (/\p{Script=Han}/u.test(clean) ? 4 : 8) || /\b(?:password|passcode|verification code|social security|credit card|cvv)\b/i.test(clean)
      || /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(clean)
      || /(?:\d[\s-]?){7,}/.test(clean)
    ) return;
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
    if (presenceCheck.test(text)) {
      await options.speak('I’m here.').catch(() => options.error('The assistant could not speak the update. You can ask again.'));
      return;
    }
    if (busy) return;
    const id = spokenCaseId(transcript);
    busy = true;
    try {
      if (id || lookup.test(text)) {
        draft = undefined;
        awaitingIssue = false;
        selected = id ? readSupportCases(options.storage()).find(record => record.id === id) : undefined;
        if (!selected) {
          await speak(id
            ? 'I could not find that case in this browser. Check the number and say all six digits.'
            : 'Say your case number beginning with C S, followed by all six digits.');
          return;
        }
        options.saved(selected);
        const status = followUpStatus(selected, now().getTime());
        const offer = status === 'Follow-up window passed'
          ? ' Say reschedule to pick a new window.' : '';
        await speak('Case ' + sayId(selected.id) + '. You reported: ' + (selected.context ? describeCaseContext(selected.context) : selected.issue) + '. '
          + status + '. The simulated window is ' + describeWindow(selected.startsAt) + '.' + offer);
        return;
      }
      if (cancel.test(text) && (draft || awaitingIssue)) {
        draft = undefined;
        awaitingIssue = false;
        await speak('Okay. I left your saved cases as they were.');
        return;
      }
      if (confirm.test(text) && draft) {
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
        if (draft) await propose(draft);
        else await start();
        return;
      }
      if (confirm.test(text) || cancel.test(text)) return;
      remember(transcript);
      if (awaitingIssue && issue) {
        awaitingIssue = false;
        await start();
      } else if (draft && !draft.previous) {
        await propose({ ...draft, issue: context?.symptom ?? issue, steps, context });
      } else if (draft) {
        draft = undefined;
        await speak('I paused the change. Say reschedule when you are ready to choose another demo window.');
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
      return Boolean(presenceCheck.test(text) || spokenCaseId(transcript) || lookup.test(text) || requestsFollowUp(text) || reschedule.test(text)
        || awaitingIssue || (draft && (confirm.test(text) || cancel.test(text))));
    },
    async offerFollowUp(queries: string[], caseDetails?: string) {
      if (!active || busy || draft) return;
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
