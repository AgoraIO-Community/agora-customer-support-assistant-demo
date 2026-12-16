import { CalendarPlus } from 'lucide-react';
import { Button } from './ui/button';
import { addsTicketDetail, calendarUrl, describeWindow, hasScheduledFollowUp, type SupportCase } from '@/lib/support-cases';

export function TicketDetails({ ticket, showStatus = true }: { ticket: SupportCase; showStatus?: boolean }) {
  const { handoff, context } = ticket;
  const details = ticket.steps.filter(step => addsTicketDetail(ticket.issue, step));
  return <div className="desk-ticket">
    <p>{showStatus && <>{ticket.status ?? 'open'} · </>}{ticket.priority ?? 'normal'} priority{handoff && <> · Simulated queue: {handoff.queue}</>}</p>
    {handoff && <p><strong>Handoff summary</strong> · {handoff.summary}</p>}
    {!context && ticket.issue !== handoff?.summary && <p className="ticket-issue">{ticket.issue}</p>}
    {context && <dl>
      {context.productPlatform && <><dt>Product and platform</dt><dd>{context.productPlatform}</dd></>}
      <dt>Reported symptom</dt><dd>{context.symptom}</dd>
      {context.checks && <><dt>Checks and results</dt><dd>{context.checks}</dd></>}
      {context.pendingEvidence && <><dt>Evidence still needed</dt><dd>{context.pendingEvidence}</dd></>}
    </dl>}
    {handoff && handoff.reason !== handoff.summary && <p>Escalation reason · {handoff.reason}</p>}
    {details.length > 0 && <p>Additional details · {details.join(' · ')}</p>}
    {ticket.notes?.map((note,i) => <p key={i}>Note · {note}</p>)}
    {hasScheduledFollowUp(ticket) && <>
      <p>Simulated follow-up · {describeWindow(ticket.startsAt)}</p>
      <Button asChild variant="outline"><a href={calendarUrl(ticket)} target="_blank" rel="noopener noreferrer">
        <CalendarPlus size={16} aria-hidden="true" />Add to Google Calendar
      </a></Button>
    </>}
  </div>;
}
