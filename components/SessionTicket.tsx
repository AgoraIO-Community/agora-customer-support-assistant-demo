'use client';

import { Dialog, DialogContent, DialogTitle, DialogTrigger } from './ui/dialog';
import { TicketDetails } from './TicketDetails';
import type { SupportCase } from '@/lib/support-cases';
import { seedCustomers } from '@/lib/support-tools';

export function SessionTicket({ ticket }: { ticket: SupportCase }) {
  const customer = seedCustomers.find(entry => entry.id === ticket.customerId);
  return <div className="session-ticket-row">
    <span>Demo ticket <strong>{ticket.id}</strong> · {ticket.status === 'resolved' ? 'Resolved' : 'Open'}</span>
    <Dialog>
      <DialogTrigger asChild><button type="button">View ticket <span aria-hidden="true">→</span></button></DialogTrigger>
      <DialogContent className="session-ticket-sheet translate-x-0 translate-y-0 data-[state=open]:animate-none data-[state=closed]:animate-none" aria-describedby={undefined}>
        <DialogTitle>{ticket.id}</DialogTitle>
        {customer && <p>Customer · {customer.name}</p>}
        <TicketDetails ticket={ticket}/>
        <details><summary>Simulated outbox ({ticket.notices?.length ?? 0})</summary>
          <p>No actual email or SMS was sent.</p>
          {ticket.notices?.map((notice, index) => <p key={index}>{notice.text}</p>)}
        </details>
      </DialogContent>
    </Dialog>
  </div>;
}
