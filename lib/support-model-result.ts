import { describeWindow, hasScheduledFollowUp, type SupportCase } from './support-cases';
import type { ToolCall, ToolResult } from './support-tools';

export function documentationFallback(status: 'no_match' | 'unavailable') {
  return status === 'unavailable'
    ? 'I could not reach the official documentation right now, so I could not verify that answer.'
    : 'I could not find a matching official documentation page for that question.';
}

// Only the browser retains the working draft. Both voice transports receive this readback.
function draftReviewForModel(result: ToolResult, transport: 'hosted' | 'local') {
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

// The browser retains the full record, including timestamps on older unscheduled tickets.
function ticketDetails(ticket: SupportCase) {
  const { id, issue, priority, status, notes, steps, context, handoff } = ticket;
  const scheduled = hasScheduledFollowUp(ticket);
  return { id, issue, priority, status, notes, steps, context, handoff, followUpScheduled: scheduled,
    ...(scheduled ? { startsAt: ticket.startsAt, window: describeWindow(ticket.startsAt) } : {}) };
}

export function supportResultForModel(call: ToolCall, result: ToolResult, transport: 'hosted' | 'local') {
  const { status, ticket, pendingWindow } = result;
  if (call.name === 'search_documentation' || call.name === 'cite_documentation') return result;

  const review = draftReviewForModel(result, transport);
  if (review) return review;
  if (status === 'choose_window' && pendingWindow) {
    const offeredWindows = pendingWindow.offeredWindows.map(({ id, label }) => ({ id, label }));
    return { status, saved: false, offeredWindows,
      message: result.message + ' No changes have been saved. Would you prefer '
        + offeredWindows.slice(0, 2).map(w => w.label).join(' or ') + '?',
      onSelection: { tool: 'select_follow_up_window', arguments: { windowId: 'Copy the chosen id from offeredWindows.' } },
      instruction: 'Offer only available options. Wait for the caller to choose and use onSelection. Ask to save only after review.' };
  }
  if (status === 'profile') {
    return { status, message: result.message, customer: result.customer,
      history: result.history?.slice(0, transport === 'local' ? 12 : undefined).map(({ id, issue, status }) => ({ id, issue, status })) };
  }
  if (status === 'found' && ticket) {
    const details = ticketDetails(ticket);
    return { status, ticket: details, message: details.window ?? 'No follow-up is scheduled.' };
  }
  if (status === 'saved' && ticket) {
    const { id, handoff } = ticket;
    let message = 'Demo ticket ' + id + ' was saved in this browser.';
    if (result.replayed) {
      message = call.name === 'escalate_ticket' ? 'The simulated handoff for demo ticket ' + id + ' was already recorded. No human agent was contacted.'
        : 'The change to demo ticket ' + id + ' was already saved.';
    } else if (call.name === 'escalate_ticket' && handoff) {
      message = 'Demo ticket ' + id + ' was recorded in the simulated ' + handoff.queue
        + ' queue. No human agent was contacted. Summary: ' + handoff.summary;
    } else if (call.name === 'update_ticket' && !call.arguments.draftId) {
      if (call.arguments.status) message = 'Demo ticket ' + id + ' is now ' + ticket.status + '.';
      if (call.arguments.priority) message += ' Priority is ' + ticket.priority + '.';
      if (call.arguments.note) message += ' The note was added.';
    } else if (hasScheduledFollowUp(ticket)) {
      message += ' The simulated follow-up is scheduled for ' + describeWindow(ticket.startsAt) + '.';
    }
    return { status, ticketId: id, message, instruction: 'Read the message starting with the ticket number. Do not repeat the action.' };
  }
  return { status, message: result.message };
}
