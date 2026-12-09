'use client';

import { useState } from 'react';
import { TicketDetails } from './TicketDetails';
import type { Activity } from '@/lib/support-client';
import { findSampleCustomer, seedCustomers, type Identity } from '@/lib/support-tools';
import { describeWindow, type SupportCase } from '@/lib/support-cases';

export function CustomerDesk({ identity, change, events, records, error }: {
  identity: Identity; change: (next: Identity) => void; events: Activity[]; records: SupportCase[]; error: string | null;
}) {
  const [expanded, setExpanded] = useState<boolean | null>(null);
  const open = expanded ?? events.length > 0;
  const profile = events.find(e => e.result.customer)?.result.customer;
  const history = events.find(e => e.result.customer)?.result.history ?? [];
  const selected = findSampleCustomer(identity);
  const tickets = records.filter(t => selected && t.customerId === selected.id);
  const recentTicket = events.find(e => e.result.ticket)?.result.ticket;
  const current = recentTicket && (records.find(record => record.id === recentTicket.id) ?? recentTicket);
  const previous = [...tickets, ...history.filter(t => !tickets.some(saved => saved.id === t.id)), ...records.filter(t => !t.customerId)]
    .filter(t => t.id !== current?.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const notices = tickets.flatMap(t => t.notices ?? []).sort((a,b) => b.at.localeCompare(a.at));
  const activeDraft = events.find(e => 'draft' in e.result)?.result.draft;
  return <section className="support-desk" aria-label="Customer workspace">
    <button type="button" onClick={() => setExpanded(!open)} aria-expanded={open}>Customer profile &amp; support activity {open ? '−' : '+'}</button>
    {error && <p role="alert">{error}</p>}
    {open && <div className="support-desk-body">
      {activeDraft && <div><h3>Draft for review</h3><p>{activeDraft.issue}</p>
        {activeDraft.followUpScheduled && <p>{describeWindow(activeDraft.startsAt)}</p>}</div>}
      {current && <section aria-label="Current ticket"><h3>Current ticket · {current.id}</h3>
        <TicketDetails ticket={current} /></section>}
      <details key={profile?.id ?? 'form'} open={!profile}><summary>Customer profile{profile && ' · ' + profile.name}</summary>
      <h3>Simulated identification</h3><p>Use fictional details. This lookup does not authenticate anyone.</p>
      <label>Sample customer <select value={selected?.id ?? ''} onChange={e => {
        const c = seedCustomers.find(p => p.id === e.target.value); if (c) change({ name: c.name, email: c.email });
      }}><option value="" disabled>Custom details</option>{seedCustomers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <div className="support-fields"><label>Name <input value={identity.name} autoComplete="off" onChange={e => change({ ...identity, name: e.target.value })}/></label>
      <label>Email <input type="email" value={identity.email} autoComplete="off" onChange={e => change({ ...identity, email: e.target.value })}/></label></div>
      {profile && <p>{profile.name} · {profile.plan}</p>}
      </details>
      <details><summary>Support history ({previous.length})</summary>
        {previous.length ? previous.map(ticket => <details key={ticket.id}>
          <summary>{ticket.id} · {ticket.status ?? 'open'}</summary><TicketDetails ticket={ticket} />
        </details>) : <p>No other tickets to show.</p>}
      </details>
      <details><summary>Simulated outbox ({notices.length})</summary><p>No actual email or SMS was sent.</p>
        {notices.length ? notices.map((n,i) => <p key={n.at + i}>{n.kind === 'confirmation' ? 'Ticket confirmation' : 'Human handoff'} · {n.text}</p>) : <p>No messages yet.</p>}
      </details>
      {events.length > 0 && <details><summary>Tool activity ({events.length})</summary>{events.map(e => <details key={e.operation}><summary>{e.call.name} · {e.result.status}</summary><pre>{JSON.stringify(e, null, 2)}</pre></details>)}</details>}
    </div>}
  </section>;
}
