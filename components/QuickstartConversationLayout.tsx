'use client';
import type { ReactNode } from 'react';

export function QuickstartConversationLayout({
  statusPanel,
  headingAction,
  transcriptPanel,
  controls,
  audio,
  feedback,
  supportPanel,
  activity,
}: {
  statusPanel: ReactNode;
  headingAction?: ReactNode;
  transcriptPanel: ReactNode;
  controls: ReactNode;
  audio: ReactNode;
  feedback?: ReactNode;
  supportPanel?: ReactNode;
  activity?: ReactNode;
}) {
  return (
    <section className="demo-session" aria-label="Voice conversation">
      <div className={headingAction ? 'demo-session-heading demo-session-heading-with-action' : 'demo-session-heading'}>
        <div>
          <h2>Conversation</h2>
        </div>
        {statusPanel}
      </div>
      {headingAction && <div className="demo-session-heading-action">{headingAction}</div>}
      <div className="demo-session-feedback">{feedback}</div>
      <div className="support-live">
        <div className="demo-transcript-host">{transcriptPanel}</div>
        {supportPanel}
      </div>
      <div className="demo-dock-host">{activity}{controls}</div>
      {audio}
    </section>
  );
}
