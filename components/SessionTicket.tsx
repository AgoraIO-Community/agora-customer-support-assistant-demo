import { Mic, Ticket } from 'lucide-react';
import { TicketDetails } from './TicketDetails';
import { describeWindow, type SupportCase } from '@/lib/support-cases';
import { seedCustomers, type Draft, type PendingWindow } from '@/lib/support-tools';

export function TicketDraft({ draft }: { draft: Draft | PendingWindow }) {
  const choosing = !('followUpScheduled' in draft);
  const customer = seedCustomers.find(entry => entry.id === draft.customerId);
  return (
    <section className="support-card" aria-label="Draft for review">
      <h3><Ticket /> Demo ticket <span className="ticket-status draft">Draft</span></h3>
      <p className="ticket-issue">{draft.issue}</p>
      {choosing ? (
        <div>
          <h4>Choose a simulated follow-up by voice</h4>
          <ul>{draft.offeredWindows.map(window => <li key={window.id}>{window.label}</li>)}</ul>
        </div>
      ) : draft.followUpScheduled && (
        <div><h4>Simulated follow-up</h4>{describeWindow(draft.startsAt)}</div>
      )}
      {!choosing && <p className="ticket-confirm"><Mic /> Say “confirm” to save</p>}
      <details>
        <summary>Ticket details</summary>
        {customer && <p>Sample customer · {customer.name}</p>}
        <p>Priority · {draft.priority}</p>
        {draft.note && draft.note !== draft.issue && <p>{draft.note}</p>}
      </details>
    </section>
  );
}

export function SessionTicket({ ticket }: { ticket: SupportCase }) {
  const customer = seedCustomers.find(entry => entry.id === ticket.customerId);
  return (
    <section className="support-card" aria-label="Current ticket">
      <h3><Ticket /> Demo ticket · {ticket.id}
        <span className="ticket-status">{ticket.status === 'resolved' ? 'Resolved' : 'Open'}</span>
      </h3>
      <TicketDetails ticket={ticket} showStatus={false} />
      {customer && <div><h4>Sample customer</h4>{customer.name}</div>}
      <details>
        <summary>Simulated outbox ({ticket.notices?.length ?? 0})</summary>
        <p>No actual email or SMS was sent.</p>
        {ticket.notices?.map((notice, index) => <p key={index}>{notice.text}</p>)}
      </details>
    </section>
  );
}
