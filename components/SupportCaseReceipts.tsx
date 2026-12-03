'use client';

import { useEffect, useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import { Button } from './ui/button';
import { calendarUrl, describeWindow, followUpStatus, type SupportCase } from '@/lib/support-cases';

export function SupportCaseReceipts({ records, error, inline = false, showHeading = true }: {
  records: SupportCase[];
  error: string | null;
  inline?: boolean;
  showHeading?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!records.length) return;
    const update = () => setNow(Date.now());
    const interval = window.setInterval(update, 15_000);
    window.addEventListener('focus', update);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', update);
    };
  }, [records.length]);

  if (!records.length && !error) return null;

  const title = inline ? 'Demo case receipt' : 'Saved demo cases';
  return (
    <section className="support-receipts" aria-label={showHeading ? title : undefined}>
      {error && <p role="alert" className="demo-note">{error}</p>}
      {showHeading && records.length > 0 && <h2>{title}</h2>}
      {records.map(record => (
        <article className="support-receipt" key={record.id}>
          <header>
            <h3>{record.id}</h3>
            <span>{followUpStatus(record, now)}</span>
          </header>
          {record.context ? <dl>
            {record.context.productPlatform && <><dt>Product and platform</dt><dd>{record.context.productPlatform}</dd></>}
            <dt>Reported symptom</dt><dd>{record.context.symptom}</dd>
            {record.context.checks && <><dt>Checks and results</dt><dd>{record.context.checks}</dd></>}
            {record.context.pendingEvidence && <><dt>Evidence still needed</dt><dd>{record.context.pendingEvidence}</dd></>}
          </dl> : <p>{record.issue}</p>}
          {record.steps.length > 0 && <dl>
            <dt>Additional details</dt>
            <dd>{record.steps.join(' · ')}</dd>
          </dl>}
          <dl>
            <dt>Simulated follow-up</dt>
            <dd>{describeWindow(record.startsAt)}</dd>
          </dl>
          <Button asChild variant="outline">
            <a href={calendarUrl(record)} target="_blank" rel="noopener noreferrer">
              <CalendarPlus size={16} aria-hidden="true" />
              Add to Google Calendar
            </a>
          </Button>
        </article>
      ))}
    </section>
  );
}
