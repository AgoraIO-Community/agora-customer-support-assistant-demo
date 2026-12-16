'use client';

import { useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { AgentSignal } from './AgentSignal';
import { Button } from './ui/button';
import { SIGNAL_COPY, type AgentSignalSnapshot } from '@/lib/agent-signal';

export function AgentActivity({ activity, muted }: { activity: AgentSignalSnapshot; muted: boolean }) {
  const [paused, setPaused] = useState(false);
  const description = muted
    ? activity.state === 'speaking'
      ? 'Unmute to interrupt or reply.'
      : 'Unmute when you’re ready to speak.'
    : activity.state === 'error'
      ? 'Open Inspector for details.'
      : '';
  return (
    <div className="demo-agent">
      <Button variant="ghost" size="icon-sm" aria-pressed={paused}
        aria-label={paused ? 'Resume Agent animation' : 'Pause Agent animation'}
        onClick={() => setPaused(value => !value)}>
        {paused ? <Play /> : <Pause />}
      </Button>
      <AgentSignal activity={activity} paused={paused} />
      <div role="status">
        {SIGNAL_COPY[activity.state].title}
        {description && <p>{description}</p>}
      </div>
    </div>
  );
}
