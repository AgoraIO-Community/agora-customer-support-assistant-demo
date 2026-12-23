'use client';

import { BookOpen, ChevronDown, ShieldCheck, Ticket, UserRound } from 'lucide-react';
import { TicketDetails } from './TicketDetails';
import { SessionTicket, TicketDraft } from './SessionTicket';
import { DocumentLinks } from './SupportAnswer';
import { getScenarioPresentation } from '@/lib/presentation';
import type { Activity } from '@/lib/support-client';
import { findSampleCustomer, seedCustomers, type Identity } from '@/lib/support-tools';
import type { SupportCase } from '@/lib/support-cases';
import type { InspectionMessage } from '@/lib/inspection';
import { officialDocumentUrl } from '@/lib/document-references';

export function ReferenceCard({ messages, ended = false }: {
  messages: InspectionMessage[];
  ended?: boolean;
}) {
  const references = ended
    ? messages.slice().reverse().flatMap(message => message.references ?? [])
    : messages.at(-1)?.references;
  if (!references?.some(reference => officialDocumentUrl(reference.href))) return null;
  return (
    <section className="support-card support-sources">
      <h3><BookOpen /> Agora Docs</h3>
      <DocumentLinks references={references} />
    </section>
  );
}

export function CustomerDesk({ identity, change, events, records, error, messages, current }: {
  identity: Identity;
  change: (next: Identity) => void;
  events: Activity[];
  records: SupportCase[];
  error: string | null;
  messages?: InspectionMessage[];
  current?: SupportCase;
}) {
  const profileResult = events.find(event => event.result.customer)?.result;
  const selected = findSampleCustomer(identity);
  const tickets = records.filter(ticket => selected && ticket.customerId === selected.id);
  const history = (profileResult?.history ?? []).filter(ticket => !tickets.some(saved => saved.id === ticket.id));
  const previous = [...tickets, ...history, ...records.filter(ticket => !ticket.customerId)]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const notices = tickets.flatMap(ticket => ticket.notices ?? []).sort((a, b) => b.at.localeCompare(a.at));
  const review = events.find(event => 'draft' in event.result)?.result;
  const draft = review?.draft ?? review?.pendingWindow;

  return (
    <section className="support-desk" aria-label="Customer workspace">
      {error && <p role="alert">{error}</p>}
      {messages && (
        <div className="support-context">
          {draft && <TicketDraft draft={draft} />}
          {current && (!draft || current.id !== draft.id) && <SessionTicket ticket={current} />}
          <ReferenceCard messages={messages} />
          {!draft && !current && (
            <div className="support-card support-hint">
              <h3><Ticket /> Demo ticket</h3>
              <p>Need a follow-up? Say “Open a ticket” to review a draft before saving it in this browser.</p>
            </div>
          )}
        </div>
      )}
      <div className="support-tools">
        <details>
          <summary><Ticket /> My demo tickets <ChevronDown /></summary>
          <div className="support-desk-body">
            {previous.length ? previous.map(ticket => (
              <details key={ticket.id}>
                <summary>{ticket.id} · {ticket.status ?? 'open'}</summary>
                <TicketDetails ticket={ticket} />
              </details>
            )) : <p>No tickets saved in this browser. Ask the assistant to open a demo ticket during a call.</p>}
            <details>
              <summary>Simulated outbox ({notices.length})</summary>
              <p>No actual email or SMS was sent.</p>
              {notices.map((notice, index) => <p key={notice.at + index}>{notice.text}</p>)}
            </details>
          </div>
        </details>
        <details>
          <summary><UserRound /> Sample profile <ChevronDown /></summary>
          <div className="support-desk-body">
            <p>Use fictional details. This lookup does not authenticate anyone.</p>
            <label>Sample customer
              <select value={selected?.id ?? ''} onChange={event => {
                const customer = seedCustomers.find(entry => entry.id === event.target.value);
                if (customer) change({ name: customer.name, email: customer.email });
              }}>
                <option value="" disabled>Custom details</option>
                {seedCustomers.map(customer => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
              </select>
            </label>
            <div className="support-fields">
              <label>Name <input value={identity.name} autoComplete="off" onChange={event => change({ ...identity, name: event.target.value })} /></label>
              <label>Email <input type="email" value={identity.email} autoComplete="off" onChange={event => change({ ...identity, email: event.target.value })} /></label>
            </div>
            {profileResult?.customer && <p>{profileResult.customer.name} · {profileResult.customer.plan}</p>}
          </div>
        </details>
        {events.length > 0 && (
          <details>
            <summary>Tool activity ({events.length}) <ChevronDown /></summary>
            <div className="support-desk-body">
              {events.map(event => (
                <details key={event.operation}>
                  <summary>{event.call.name} · {event.result.status}</summary>
                  <pre>{JSON.stringify(event, null, 2)}</pre>
                </details>
              ))}
            </div>
          </details>
        )}
        <p className="support-boundary"><ShieldCheck />{getScenarioPresentation().boundaryShort}</p>
      </div>
    </section>
  );
}
