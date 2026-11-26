'use client';

import type { ReactNode } from 'react';
import { ConversationPanel } from './agent-ui/conversation-panel';
import type { VoiceState } from './status';
import { getScenarioPresentation } from '@/lib/presentation';

type TranscriptMessage = {
  turn_id?: string | number;
  uid: number;
  text?: string;
  createdAt?: number;
};
type Props = {
  messageList: TranscriptMessage[];
  currentInProgressMessage: TranscriptMessage | null;
  agentUID: string;
  state?: VoiceState;
  hidden?: boolean;
  receipt?: ReactNode;
  receiptAfterMessageId?: string;
};

export function QuickstartTranscriptPanel({
  messageList,
  currentInProgressMessage,
  agentUID,
  state = 'ready',
  hidden,
  receipt,
  receiptAfterMessageId,
}: Props) {
  const messages = currentInProgressMessage
    ? [...messageList, currentInProgressMessage]
    : messageList;
  const transcript = messages.map((message) => ({
    id: `${message.uid}-${message.turn_id ?? message.createdAt ?? 'current'}`,
    role: String(message.uid) === agentUID ? 'agent' as const : 'user' as const,
    text: message.text?.trim() || '…',
    createdAt: message.createdAt,
    streaming: message === currentInProgressMessage,
  }));
  return (
    <ConversationPanel
      id="scenario-transcript"
      name={getScenarioPresentation().name}
      pending={!!currentInProgressMessage}
      voiceState={state}
      hidden={hidden}
      className="demo-conversation"
      messages={transcript}
      agentRun={receipt ? {
        afterMessageId: receiptAfterMessageId ?? transcript.find((message) => message.role === 'agent')?.id ?? '',
        content: receipt,
      } : undefined}
    />
  );
}
