import {
  type AgentTranscription,
  TurnStatus,
  type TranscriptHelperItem,
  type UserTranscription,
} from 'agora-agent-client-toolkit';
import { normalizeProseSpacing } from './support-message-format';
import type { DocumentReference } from './document-references';
import type { IMessageListItem } from 'agora-agent-uikit';

export type SupportTranscriptItem = TranscriptHelperItem<Partial<UserTranscription | AgentTranscription>> & {
  references?: DocumentReference[];
};

// Agora timestamps vary by source: some RTM payloads use Unix-seconds while
// RTC events use milliseconds. Values already above 1e12 are milliseconds; others need scaling.
export function normalizeTimestampMs(timestamp: number): number {
  return timestamp > 1e12 ? timestamp : timestamp * 1000;
}

// Adapts a toolkit TranscriptHelperItem to the shape expected by agora-agent-uikit.
// `status` is cast via `unknown` because the two packages define structurally
// equivalent TurnStatus enums that TypeScript won't narrow across package boundaries.
// `_time` may arrive in seconds or milliseconds depending on the event source.
export function toMessageListItem(
  item: SupportTranscriptItem,
): IMessageListItem & { references?: DocumentReference[] } {
  return {
    turn_id: item.turn_id,
    references: item.references,
    uid: Number(item.uid) || 0,
    text: typeof item.text === 'string' ? item.text : '',
    status: item.status as unknown as IMessageListItem['status'],
    createdAt:
      typeof item._time === 'number'
        ? normalizeTimestampMs(item._time)
        : undefined,
  };
}

// uid="0" is the toolkit's sentinel for local-user speech. Without remapping it to
// the actual RTC UID, the transcript panel renders the user's speech on the agent's side.
// Preserve raw text until the renderer can distinguish prose from code.
export function normalizeTranscript(
  transcript: SupportTranscriptItem[],
  localUID: string,
) {
  return transcript.map((item) => {
    const remappedUID = item.uid === '0' ? localUID : item.uid;
    const text = remappedUID === localUID && typeof item.text === 'string' ? normalizeProseSpacing(item.text) : item.text;
    return { ...item, uid: remappedUID, text };
  });
}

// Returns completed and interrupted turns for the message history list.
// IN_PROGRESS turns are intentionally excluded — they are rendered separately
// as a streaming partial bubble via getCurrentInProgressMessage.
// INTERRUPTED turns must be included: if the agent's first turn is cut off and
// omitted, messageList stays empty and the first interrupted turn is never shown.
export function getMessageList(
  transcript: SupportTranscriptItem[],
) {
  return transcript
    .filter((item) => item.status !== TurnStatus.IN_PROGRESS)
    .map(toMessageListItem);
}

// Returns the single active in-progress turn, or null when none exists.
// At most one turn is in-progress at a time. The transcript panel renders this
// as a live streaming bubble, distinct from the static message history.
export function getCurrentInProgressMessage(
  transcript: SupportTranscriptItem[],
) {
  const item = transcript.find((entry) => entry.status === TurnStatus.IN_PROGRESS);
  return item ? toMessageListItem(item) : null;
}
