'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import AgoraRTC, {
  useRTCClient,
  useLocalMicrophoneTrack,
  useRemoteUsers,
  useClientEvent,
  useJoin,
  usePublish,
  RemoteUser,
  UID,
} from 'agora-rtc-react';
import {
  AgoraVoiceAI,
  AgoraVoiceAIEvents,
  AgentState,
  ChatMessagePriority,
  ThinkThinkingAction,
  ThinkSpeakingAction,
  ThinkListeningAction,
  TurnStatus,
  MessageType,
  MessageSalStatus,
  TranscriptHelperMode,
} from 'agora-agent-client-toolkit';
import { VoiceDock } from './agent-ui/voice-dock';
import type { VoiceState } from './status';
import {
  getCurrentInProgressMessage,
  getMessageList,
  type SupportTranscriptItem,
  normalizeTimestampMs,
  normalizeTranscript,
} from '@/lib/conversation';
import { MicrophoneSelector } from './MicrophoneSelector';
import {
  getConversationIssueSeverity,
  type ConnectionIssue,
} from './ConversationErrorCard';
import { ConnectionStatusPanel } from './ConnectionStatusPanel';
import { QuickstartConversationLayout } from './QuickstartConversationLayout';
import { mapSignalState, type MicrophoneState } from '@/lib/agent-signal';
import { createTranscriptCitations } from '@/lib/transcript-citations';
import { lookupDocumentationIssue } from '@/lib/documentation-issue';
import type { DocumentState } from '@/lib/support-tools';
import { createSupportClient, BUSINESS_RESULT } from '@/lib/support-client';
import { documentationFallback, supportResultForModel } from '@/lib/support-model-result';
import { readLocalCall } from '@/lib/support-tools';
import {
  documentationKey, documentationSourceContext, documentedCallSummary, findDocumentedCall, findProductOverview, DOC_RESULT_PREFIX, readSupportDecision,
  resolveGroundedSources, speakableDocumentationText, type DocumentationResult,
  type DocumentationSearch, type SupportDocument,
} from '@/lib/support-documentation';
import {
  appendInspectionEvent,
  normalizeSdkTurn,
  parseRawTurn,
  upsertTurn,
  validModuleMetric,
  type InspectionEvent,
  type ModuleMetric,
  type TurnMeasurement,
} from '@/lib/inspection';
import { QuickstartTranscriptPanel } from './QuickstartTranscriptPanel';
import type { ConversationComponentProps } from '@/types/conversation';

// Cap the displayed issues list to avoid overwhelming the UI during a cascade of errors.
const MAX_CONNECTION_ISSUES = 6;

type AgoraRtcWithParameters = typeof AgoraRTC & {
  setParameter?: (key: string, value: unknown) => void;
};

// Payload shape for signaling-level errors forwarded by the agent over RTM.
// The `module` field identifies which backend subsystem (LLM / ASR / TTS) raised the error.
type RtmMessageErrorPayload = {
  object: 'message.error';
  module?: string;
  code?: number;
  message?: string;
  send_ts?: number;
};

// Payload shape for SAL (Session Abstraction Layer) registration status messages.
// VP_REGISTER_FAIL and VP_REGISTER_DUPLICATE indicate RTM channel subscription problems.
type RtmSalStatusPayload = {
  object: 'message.sal_status';
  status?: string;
  timestamp?: number;
};

// Type guard for RTM signaling-level error payloads (object: 'message.error').
function isRtmMessageErrorPayload(
  value: unknown,
): value is RtmMessageErrorPayload {
  return (
    !!value &&
    typeof value === 'object' &&
    (value as { object?: unknown }).object === 'message.error'
  );
}

// Type guard for RTM SAL status payloads (object: 'message.sal_status').
function isRtmSalStatusPayload(value: unknown): value is RtmSalStatusPayload {
  return (
    !!value &&
    typeof value === 'object' &&
    (value as { object?: unknown }).object === 'message.sal_status'
  );
}

export default function ConversationComponent({
  agoraData,
  rtmClient,
  onTokenWillExpire,
  onEndConversation,
  onBuild,
  getIdentity,
  onToolActivity,
  onSupportError,
  ending = false,
  sessionTimeRemaining = 600,
  startupError,
  feedback,
  supportPanel,
  activity,
  onActivityChange,
  onInspectionChange,
}: ConversationComponentProps) {
  const client = useRTCClient();
  const remoteUsers = useRemoteUsers();
  const [isEnabled, setIsEnabled] = useState(true);
  const [conversationOpen, setConversationOpen] = useState(true);
  const [micPending, setMicPending] = useState(false);
  const [isAgentConnected, setIsAgentConnected] = useState(false);
  const [isConnectionDetailsOpen, setIsConnectionDetailsOpen] = useState(false);

  // Tracks granular RTC connection state for the status dot.
  // Agora states: DISCONNECTED | CONNECTING | CONNECTED | DISCONNECTING | RECONNECTING
  const [connectionState, setConnectionState] = useState<string>('CONNECTING');
  const agentUID = agoraData.agentUid ?? '';
  const [joinedUID, setJoinedUID] = useState<UID>(0);

  // Transcript + agent state — managed with AgoraVoiceAI (see effect below).
  const [rawTranscript, setRawTranscript] = useState<
    SupportTranscriptItem[]
  >([]);
  const [agentState, setAgentState] = useState<AgentState | null>(null);
  const [agentMetrics, setAgentMetrics] = useState<ModuleMetric[]>([]);
  const [turns, setTurns] = useState<TurnMeasurement[]>([]);
  const [events, setEvents] = useState<InspectionEvent[]>([]);
  const [interruptions, setInterruptions] = useState(0);
  const seenInterruptions = useRef(new Set<string>());
  const pushEvent = useCallback(
    (
      kind: InspectionEvent['kind'],
      label: string,
      detail?: string,
      id?: string,
    ) => {
      const time = Date.now();
      setEvents((previous) =>
        appendInspectionEvent(previous, {
          id: id ?? `${kind}-${time}-${label}`,
          time,
          kind,
          label,
          detail,
        }),
      );
    },
    [],
  );
  const recordTurn = useCallback(
    (turn: TurnMeasurement) => {
      setTurns((previous) => upsertTurn(previous, turn));
      pushEvent(
        'turn',
        `Turn ${turn.turnId} finished`,
        'Completed-turn metrics received.',
        `turn-${turn.agentId}-${turn.turnId}`,
      );
    },
    [pushEvent],
  );
  const [connectionIssues, setConnectionIssues] = useState<ConnectionIssue[]>(
    [],
  );
  const addConnectionIssue = useCallback((issue: ConnectionIssue) => {
    setConnectionIssues((prev) => {
      const isDuplicate = prev.some(
        (x) =>
          x.agentUserId === issue.agentUserId &&
          x.code === issue.code &&
          x.message === issue.message &&
          Math.abs(x.timestamp - issue.timestamp) < 1500,
      );
      if (isDuplicate) return prev;
      return [issue, ...prev].slice(0, MAX_CONNECTION_ISSUES);
    });
  }, []);

  useEffect(() => {
    if (!startupError) return;
    addConnectionIssue({
      id: 'agent-start-failed',
      source: 'rtm-signaling',
      agentUserId: agentUID,
      code: 'AGENT_START_FAILED',
      message: startupError,
      timestamp: Date.now(),
    });
  }, [startupError, agentUID, addConnectionIssue]);

  // Auto-open details panel as soon as a new issue is recorded.
  useEffect(() => {
    if (connectionIssues.length > 0) {
      setIsConnectionDetailsOpen(true);
    }
  }, [connectionIssues.length]);

  // StrictMode guard: delay `useJoin`'s ready flag until after the fake-unmount
  // cycle completes. React StrictMode fires cleanup synchronously before any
  // setTimeout callback, so the first (fake) mount's timeout is always cancelled.
  // Only the real second mount's timeout fires, meaning useJoin joins exactly once.
  const [isReady, setIsReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const id = setTimeout(() => {
      if (!cancelled) setIsReady(true);
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(id);
      setIsReady(false);
    };
  }, []);

  const { isConnected: joinSuccess } = useJoin(
    {
      appid: process.env.NEXT_PUBLIC_AGORA_APP_ID!,
      channel: agoraData.channel,
      token: agoraData.token,
      uid: parseInt(agoraData.uid, 10),
    },
    isReady,
  );

  // Create mic track only after the StrictMode fake-unmount cycle completes (isReady).
  // Passing `true` here creates two tracks in StrictMode — the first publishes, then
  // StrictMode cleanup closes it and the second takes over, causing a ~3s audio gap.
  // isReady uses the same setTimeout(fn,0) pattern as useJoin: StrictMode cleanup fires
  // synchronously before the timeout, so only the real second mount's timer fires.
  // Do NOT pass `isEnabled` — that ties track lifetime to mute state and breaks the Web Audio
  // track lifecycle. Mute uses track.setEnabled() only.
  const { localMicrophoneTrack, error: microphoneError } =
    useLocalMicrophoneTrack(isReady);
  const microphoneState: MicrophoneState = microphoneError
    ? 'unavailable'
    : !localMicrophoneTrack
      ? 'waiting'
      : isEnabled
        ? 'on'
        : 'muted';
  useEffect(() => {
    if (!microphoneError) return;
    addConnectionIssue({
      id: `microphone-${Date.now()}`,
      source: 'rtc',
      agentUserId: agentUID,
      code: 'MICROPHONE_UNAVAILABLE',
      message:
        'Microphone unavailable. Allow microphone access in your browser, then end this session and start again.',
      timestamp: Date.now(),
    });
  }, [microphoneError, addConnectionIssue, agentUID]);

  // ENABLE_AUDIO_PTS is a module-level SDK parameter (not on the client instance).
  // It must be set before publishing audio for transcript timing to be accurate.
  useEffect(() => {
    if (!client) return;
    try {
      (AgoraRTC as AgoraRtcWithParameters).setParameter?.(
        'ENABLE_AUDIO_PTS',
        true,
      );
    } catch (error) {
      console.warn('Could not set ENABLE_AUDIO_PTS:', error);
    }
  }, [client]);

  // Track the auto-assigned RTC UID for token renewal and agent invite.
  useEffect(() => {
    if (joinSuccess && client) {
      const uid = client.uid;
      if (uid !== null && uid !== undefined) {
        setJoinedUID(uid);
      }
    }
  }, [joinSuccess, client]);

  // Initialize AgoraVoiceAI once the channel is joined.
  //
  // Gating on `isReady && joinSuccess` is critical for StrictMode safety:
  //   - `isReady` ensures we are past the initial fake-unmount cycle, so this
  //     effect only runs on the real mount (not the discarded fake one).
  //   - Once `isReady` is true, React does NOT double-invoke this effect for
  //     subsequent state changes (`joinSuccess` becoming true). That means
  //     AgoraVoiceAI.init() is called exactly once.
  useEffect(() => {
    if (!isReady || !joinSuccess) return;

    let cancelled = false;
    let detachSupport: (() => void) | undefined;
    let lookupController: AbortController | undefined;

    (async () => {
      try {
        const ai = await AgoraVoiceAI.init({
          rtcEngine: client,
          rtmEngine: rtmClient,
          renderMode: TranscriptHelperMode.TEXT,
          enableLog: true,
        });

        if (cancelled) {
          try {
            if (AgoraVoiceAI.getInstance() === ai) {
              // Tear down only the instance created by this effect run.
              ai.unsubscribe();
              ai.destroy();
            }
          } catch {}
          return;
        }

        const completedTurns = new Set<string>();
        let round: {
          callerText: string;
          documents: Map<number, SupportDocument>;
          rejectedAnswer?: boolean;
          retriedSearchDecision?: boolean;
          search?: DocumentationSearch;
          status?: DocumentationResult['status'];
          refined?: boolean;
          done?: boolean;
        } | undefined;
        let lastCitation: {
          search: DocumentationSearch;
          sources: ReadonlyMap<number, SupportDocument>;
        } | undefined;
        let issue: DocumentState | undefined;
        let callerText = '';
        let unsuccessfulQueries: string[] = [];
        let nextReference = 1;
        const citations = createTranscriptCitations(Boolean(agoraData.supportProof));
        let latestTranscript: SupportTranscriptItem[] = [];
        let localCitation = 0;
        const speak = async (text: string, confirmation = false) => {
          try {
            await ai.speak(agentUID, {
              text,
              priority: ChatMessagePriority.INTERRUPTED,
              interruptable: !confirmation,
            });
          } catch (error) {
            if (!cancelled) onSupportError('The assistant could not speak the reply. Please try again.');
            throw error;
          }
        };
        const finishRound = () => {
          if (round) round.done = true;
        };
        const speakWithSources = (text: string, sources: SupportDocument[], snippet?: string) => {
          const spoken = speakableDocumentationText(text);
          const operation = 'local:' + ++localCitation;
          citations.record(operation, { caller: callerTurn, spoken, snippet, references: sources });
          void speak(spoken).catch(() => { citations.discard(operation); renderTranscript(); });
        };
        const speakUnverifiedDocumentation = (activeRound: NonNullable<typeof round>, message: string) => {
          const source = [...activeRound.documents.values()][0];
          if (!source) {
            void speak(message).catch(() => {});
            return;
          }
          const spoken = `I found the official ${source.title} guide, but I could not safely verify the exact detail. The link is in the transcript.`;
          const operation = 'local:fallback:' + ++localCitation;
          citations.record(operation, { caller: callerTurn, spoken, references: [source] });
          renderTranscript();
          void speak(spoken).catch(() => { citations.discard(operation); renderTranscript(); });
        };
        const think = (message: object) => ai.think(agentUID, {
          text: DOC_RESULT_PREFIX + JSON.stringify(message),
          onListeningAction: ThinkListeningAction.APPEND,
          onThinkingAction: ThinkThinkingAction.INTERRUPT,
          onSpeakingAction: ThinkSpeakingAction.INTERRUPT,
        });
        function requestCurrentSearch() {
          const activeRound = round;
          if (!activeRound || activeRound.retriedSearchDecision) return false;
          activeRound.retriedSearchDecision = true;
          void think({
            callerText: activeRound.callerText,
            previousRequest: lastCitation?.search.request,
            instruction: 'No lookup has run for this caller turn. Return a fresh search decision. Resolve a follow-up using the prior product and topic, and use the current topic if it changed. Copy callerText verbatim into evidence.',
          }).catch(() => {
            if (round !== activeRound || activeRound.done || cancelled) return;
            finishRound();
            void speak('What would you like me to look up?').catch(() => {});
          });
          return true;
        }
        function retryDocumentationDecision() {
          const activeRound = round;
          if (!activeRound?.status || !activeRound.search || activeRound.rejectedAnswer) return false;
          activeRound.rejectedAnswer = true;
          void think({
            ...activeRound.search,
            status: activeRound.status,
            sources: [...activeRound.documents].map(([reference, source]) => documentationSourceContext(reference, source)),
            canRefine: !activeRound.refined,
            instruction: 'Return one valid support decision. For answer, supply short plain text, current reference numbers and exact supporting quotes. For requested examples copy source code into snippet, never into text. Only follow a named linked guide if canRefine is true. Otherwise explain the gap. Ask only for information the caller must provide.',
          }).catch(() => {
            if (round !== activeRound || activeRound.done || cancelled) return;
            finishRound();
            speakUnverifiedDocumentation(activeRound, 'I could not verify the answer in the official documentation.');
          });
          return true;
        }
        async function lookUpDocumentation(search: DocumentationSearch, followLead = false) {
          const currentRound = round;
          if (!currentRound || currentRound.done) return;
          const { query, code, product, request, evidence, overview, quickstart } = search;
          currentRound.search = search;
          currentRound.status = undefined;
          const controller = new AbortController();
          lookupController = controller;
          const rejected = search.rejectedReferences?.flatMap(reference => {
            const source = lastCitation?.sources.get(reference);
            return source ? [documentationKey(source.href)] : [];
          });
          const next = await lookupDocumentationIssue({
            ...search, ...(search.exampleMethod ? { query: search.exampleMethod, alternate: search.query } : {}),
            rejected, mode: followLead ? 'refine' : search.action === 'correct' ? 'correct' : search.newIssue ? 'new' : 'continue',
          }, issue, callerTurn, currentRound.callerText, async input => {
            try {
              const response = await fetch('/api/support/documentation', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
                body: JSON.stringify(input),
              });
              if (response.ok) return await response.json() as DocumentationResult;
            } catch { /* The current question records the failed lookup. */ }
            return { status: 'unavailable' };
          });
          if (lookupController === controller) lookupController = undefined;
          if (cancelled || controller.signal.aborted || round !== currentRound) return;
          if (next.request !== issue?.request || search.action === 'correct') lastCitation = undefined;
          if (next.request !== issue?.request) unsuccessfulQueries = [];
          issue = next;
          currentRound.documents.clear();
          const candidates = next.documents;
          currentRound.status = candidates.length ? 'matched' : next.outcome === 'unavailable' ? 'unavailable' : 'no_match';
          currentRound.refined = followLead || next.searches >= 2 || !candidates.some(doc => doc.leads?.length);
          if (!candidates.length) {
            finishRound();
            await speak(currentRound.status === 'unavailable' ? 'The documentation service was unavailable, so I could not verify that answer.'
              : 'I could not verify that in the available official documentation.').catch(() => {});
            return;
          }
          const sources = candidates.map(document => {
            const reference = nextReference++;
            currentRound.documents.set(reference, document);
            return documentationSourceContext(reference, document);
          });
          const example = findDocumentedCall(search, candidates);
          const overviewSource = example?.source ?? findProductOverview(search, candidates);
          if (overviewSource) {
            const selected = [...currentRound.documents].filter(([, source]) => source === overviewSource);
            finishRound();
            unsuccessfulQueries = [];
            issue.cited = [documentationKey(overviewSource.href)];
            lastCitation = { search, sources: new Map(selected) };
            const summary = example && search.exampleMethod ? documentedCallSummary(overviewSource.title, search.exampleMethod) : 'The official overview is titled ' + overviewSource.title + '.';
            speakWithSources(summary, [overviewSource], example?.snippet);
            return;
          }
          try {
            await think({
              request, evidence, query, code, product: search.integration && !currentRound.refined ? null : product, platform: search.platform, overview, quickstart, status: currentRound.status,
              sources, canRefine: !currentRound.refined,
              instruction: 'Answer briefly from a current excerpt covering the requested product, edition and task. Copy an exact supporting quote. For a requested code example, copy applicable source code from the current excerpts into snippet, without fences. Keep text short and speakable. On conflicting or irrelevant evidence, state the gap. If a specific linked guide could resolve it and canRefine is true, choose search with that exact title in lead. Otherwise stop.',
            });
          } catch {
            if (!cancelled && round === currentRound && !currentRound.done) {
              finishRound();
              await speak('I could not complete the documentation lookup. Please try again.').catch(() => {});
            }
          }
        }
        let callerTurn = '';
        let pendingBusinessReply = false;
        let savedReceipt: string | undefined;
        let pendingHandoff: { summary: string; reason: string } | undefined;
        const affirmative = (text: string) => /\b(?:yes|yeah|yep|sure|okay|ok|go ahead|do it|please do)\b/i.test(text);
        const negative = (text: string) => /\b(?:no|nope|not now|skip|don't|do not)\b/i.test(text);
        const receive = createSupportClient({
          storage: window.localStorage, identity: getIdentity, uid: agoraData.uid, channel: agoraData.channel,
          active: () => !cancelled, callerTurn: () => callerTurn, callerText: () => callerText, display: onToolActivity,
          async acknowledge(entry, requestTurn) {
            const currentTurn = Boolean(requestTurn && requestTurn === callerTurn);
            if (entry.call.name === 'search_documentation'
              && (entry.result.status === 'no_match' || entry.result.status === 'unavailable')) {
              if (currentTurn) {
                finishRound();
                void speak(documentationFallback(entry.result.status)).catch(() => {});
              }
              return;
            }
            if (entry.call.name === 'cite_documentation' && entry.result.status === 'cited' && entry.result.sources?.length) {
              if (requestTurn) {
                citations.record(entry.operation, { caller: requestTurn, spoken: entry.result.message, references: entry.result.sources, snippet: entry.result.snippet });
                renderTranscript();
              }
              if (currentTurn) {
                finishRound();
                void speak(entry.result.message).catch(() => {});
              }
              return;
            }
            if (!agoraData.supportProof) {
              if (requestTurn && entry.result.status === 'cited' && entry.result.sources?.length) {
                citations.record(entry.operation, { caller: requestTurn, spoken: entry.result.message, references: entry.result.sources, snippet: entry.result.snippet });
                renderTranscript();
              }
              return;
            }
            const result = supportResultForModel(entry.call, entry.result, 'local');
            pendingBusinessReply = true;
            savedReceipt = result.status === 'saved' ? result.message : undefined;
            // Expose the durable outcome to the model only after local persistence.
            await ai.think(agentUID, {
              text: BUSINESS_RESULT + JSON.stringify({ operation: entry.operation, tool: entry.call.name,
                callerRequest: round?.callerText,
                instruction: result.status === 'profile'
                  ? 'Customer identified. Continue the caller request now. For a person, call escalate_ticket with the reason and summary. An unrelated historical ticket is not the current issue.'
                  : 'Answer the caller with this result. Do not repeat a completed tool call.',
                ...result }),
              onListeningAction: ThinkListeningAction.APPEND, onThinkingAction: ThinkThinkingAction.INTERRUPT,
              onSpeakingAction: ThinkSpeakingAction.INTERRUPT,
            });
          },
        });
        const toolFailure = () => {
          if (cancelled) return;
          onSupportError('The tool result could not be confirmed. Check your saved ticket before retrying.');
          if (agoraData.supportProof) void speak('I could not confirm the tool result. Please check the saved ticket.').catch(() => {});
        };
        const onRequest = (event: { publisher: string; message: string | Uint8Array }) => {
          if (event.publisher !== 'support-desk' || cancelled) return;
          try {
            const data = JSON.parse(typeof event.message === 'string' ? event.message : new TextDecoder().decode(event.message));
            if (data.object === 'support.tool' && data.channel === agoraData.channel && typeof data.operation === 'string' && typeof data.request === 'string') {
              void receive(data.operation, data.request, undefined, data.deadline).catch(toolFailure);
            }
          } catch { /* Unrelated RTM message. */ }
        };
        rtmClient.addEventListener('message', onRequest);
        detachSupport = () => rtmClient.removeEventListener('message', onRequest);
        function renderTranscript() {
          if (cancelled) return;
          setRawTranscript(citations.render(latestTranscript, agentUID));
        }
        ai.on(AgoraVoiceAIEvents.TRANSCRIPT_UPDATED, (transcript) => {
          latestTranscript = transcript;
          renderTranscript();
          if (cancelled) return;
          for (const item of transcript) {
            if (typeof item.text !== 'string') continue;
            const metadata = item.metadata;
            const user = metadata?.object === MessageType.USER_TRANSCRIPTION;
            const agent = metadata?.object === MessageType.AGENT_TRANSCRIPTION && item.uid === agentUID;
            // Text mode marks intermediate ASR chunks END too. Use the source payload.
            if (user) {
              if (metadata.final !== true || (item.text.startsWith(DOC_RESULT_PREFIX) || item.text.startsWith(BUSINESS_RESULT))) continue;
            } else {
              if (!agent || metadata.turn_status !== TurnStatus.END) continue;
            }
            const key = item.uid + ':' + item.stream_id + ':' + item.turn_id;
            if (completedTurns.has(key)) continue;
            completedTurns.add(key);
            if (user) { callerTurn = key; callerText = item.text; }
            if (user && pendingHandoff && affirmative(item.text)) {
              const handoff = pendingHandoff;
              pendingHandoff = undefined;
              void receive(agoraData.channel + ':' + key, agoraData.supportProof!, {
                name: 'escalate_ticket',
                arguments: { ticketId: '', summary: handoff.summary, reason: handoff.reason, queue: 'Technical Support' },
              }).catch(toolFailure);
              continue;
            }
            if (user && pendingHandoff && negative(item.text)) pendingHandoff = undefined;
            // Native TTS owns the reply. Parsing or replaying native agent speech here
            // can flush an in-flight function call from the very same completion.
            if (!agoraData.supportProof) continue;
            if (user) {
              lookupController?.abort();
              lookupController = undefined;
              pendingBusinessReply = false;
              savedReceipt = undefined;
              round = { callerText: item.text, documents: new Map() };
            } else {
              if (item.text.trimStart().startsWith('{')) {
                try {
                  const command = JSON.parse(item.text);
                  if (command.action === 'wait') continue;
                  const toolCall = agoraData.supportProof && readLocalCall(command);
                  if (agoraData.supportProof && toolCall) {
                    void receive(agoraData.channel + ':' + key, agoraData.supportProof, toolCall).catch(toolFailure);
                    continue;
                  }
                } catch { /* A partial or ordinary reply cannot invoke tools. */ }
              }
              const decision = readSupportDecision(item.text, round && !round.search ? round.callerText : undefined);
              if (!decision) {
                if (round && !round.done && item.text.trimStart().startsWith('{')) {
                  if (!round.search && requestCurrentSearch()) continue;
                  if (retryDocumentationDecision()) continue;
                  finishRound();
                  lookupController?.abort();
                  lookupController = undefined;
                  void speak('I could not prepare a reply to that. Could you try again?').catch(() => {});
                }
                continue;
              }
              if (pendingBusinessReply && (decision.action === 'reply' || decision.action === 'ask')) {
                pendingBusinessReply = false;
                finishRound();
                const reply = savedReceipt ?? decision.text;
                savedReceipt = undefined;
                if (reply) void speak(reply).catch(() => {});
                continue;
              }
              if (!round || round.done) continue;
              if (!round.status) {
                if (round.search) continue;
                if (decision.action === 'ask' && decision.handoffOffer) {
                  pendingHandoff = {
                    summary: round.callerText,
                    reason: 'The caller accepted a simulated handoff after troubleshooting was exhausted.',
                  };
                  finishRound();
                  void speak(decision.text).catch(() => {});
                  continue;
                }
                if (decision.action === 'search' || decision.action === 'correct') {
                  void lookUpDocumentation({ ...decision, evidence: round.callerText });
                } else {
                  if (decision.action === 'answer') {
                    // A new caller turn must derive a fresh query. Reusing the
                    // previous query can answer a follow-up such as "What about
                    // Spanish?" from stale or irrelevant evidence.
                    const lookup = readSupportDecision(item.text, round.callerText);
                    if (lookup?.action === 'search') {
                      void lookUpDocumentation(lookup);
                      continue;
                    }
                    if (requestCurrentSearch()) continue;
                  }
                  finishRound();
                  void speak(decision.action === 'answer'
                    ? 'Could you clarify what you would like me to check?'
                    : decision.text).catch(() => {});
                }
                continue;
              }
              const previousSearch = round.search;
              if (decision.action === 'search' && !round.refined && previousSearch) {
                if (decision.lead && round.documents.size && [...round.documents.values()].some(doc => doc.leads?.some(link => link.title === decision.lead))) {
                  void lookUpDocumentation({ ...previousSearch, lead: decision.lead }, true);
                  continue;
                }
              }
              if (decision.action === 'answer' && previousSearch) {
                const sources = resolveGroundedSources(decision, round.documents, previousSearch.overview);
                if (sources) {
                  if (issue) issue.cited = sources.map(doc => documentationKey(doc.href));
                  finishRound();
                  unsuccessfulQueries = [];
                  lastCitation = {
                    search: previousSearch,
                    sources: new Map(sources.map((source, index) => [decision.references[index], source])),
                  };
                  speakWithSources(decision.text, sources, decision.snippet);
                  continue;
                }
                if (retryDocumentationDecision()) continue;
              }
              finishRound();
              if (previousSearch) unsuccessfulQueries.push(previousSearch.query);
              const queries = unsuccessfulQueries;
              if (queries.length >= 3) unsuccessfulQueries = [];
              if (queries.length >= 3) {
                void speak('I could not verify a solution. Would you like me to hand this to a simulated human support queue?').catch(() => {});
              } else {
                if (decision.action === 'ask') void speak(decision.text).catch(() => {});
                else speakUnverifiedDocumentation(round, 'I could not verify the answer in the official documentation.');
              }
            }
          }
        });
        // Agent state drives the visualizer, independent of RTC audio presence.
        ai.on(AgoraVoiceAIEvents.AGENT_STATE_CHANGED, (_, event) => {
          setAgentState(event.state);
          pushEvent(
            'state',
            `Agent ${event.state}`,
            event.reason,
            `state-${event.turnID}-${event.state}-${event.timestamp}`,
          );
        });
        ai.on(AgoraVoiceAIEvents.AGENT_METRICS, (_, metrics) => {
          const metric = validModuleMetric(metrics);
          if (metric) setAgentMetrics((prev) => [...prev, metric].slice(-200));
        });
        ai.on(AgoraVoiceAIEvents.AGENT_TURN_FINISHED, (_, turn) =>
          recordTurn(normalizeSdkTurn(turn)),
        );
        ai.on(AgoraVoiceAIEvents.AGENT_INTERRUPTED, (agentUserId, event) => {
          const id = `interrupt-${agentUserId}-${event.turnID}-${event.timestamp}`;
          if (seenInterruptions.current.has(id)) return;
          seenInterruptions.current.add(id);
          setInterruptions((previous) => previous + 1);
          pushEvent(
            'interruption',
            `Turn ${event.turnID} interrupted`,
            undefined,
            id,
          );
        });
        ai.on(AgoraVoiceAIEvents.MESSAGE_ERROR, (agentUserId, error) => {
          addConnectionIssue({
            id: `${Date.now()}-${agentUserId}-message-error-${error.code}`,
            source: 'rtm',
            agentUserId,
            code: error.code,
            message: error.message,
            timestamp: normalizeTimestampMs(error.timestamp),
          });
        });
        // SAL status: capture raw RTM messages so message.sal_status surfaces even if higher-level events don't.
        ai.on(
          AgoraVoiceAIEvents.MESSAGE_SAL_STATUS,
          (agentUserId, salStatus) => {
            if (
              salStatus.status === MessageSalStatus.VP_REGISTER_FAIL ||
              salStatus.status === MessageSalStatus.VP_REGISTER_DUPLICATE
            ) {
              addConnectionIssue({
                id: `${Date.now()}-${agentUserId}-sal-${salStatus.status}`,
                source: 'rtm',
                agentUserId,
                code: salStatus.status,
                message: `SAL status: ${salStatus.status}`,
                timestamp: normalizeTimestampMs(salStatus.timestamp),
              });
            }
          },
        );
        // Agent error: capture raw RTM messages so message.error surfaces even if higher-level events don't.
        ai.on(AgoraVoiceAIEvents.AGENT_ERROR, (agentUserId, error) => {
          addConnectionIssue({
            id: `${Date.now()}-${agentUserId}-agent-error-${error.code}`,
            source: 'agent',
            agentUserId,
            code: error.code,
            message: `${error.type}: ${error.message}`,
            timestamp: normalizeTimestampMs(error.timestamp),
          });
        });
        // subscribeMessage binds the toolkit to both RTC stream messages and RTM payloads.
        ai.subscribeMessage(agoraData.channel);
      } catch (error) {
        if (!cancelled) {
          console.error('[AgoraVoiceAI] init failed:', error);
          addConnectionIssue({
            id: 'toolkit-initialization',
            source: 'agent',
            agentUserId: agentUID,
            code: 'TOOLKIT_INIT_FAILED',
            message:
              'Could not initialize session events. End this session and try again.',
            timestamp: Date.now(),
          });
        }
      }
    })();

    return () => {
      cancelled = true;
      lookupController?.abort();
      detachSupport?.();
      try {
        const ai = AgoraVoiceAI.getInstance();
        if (ai) {
          ai.unsubscribe();
          ai.destroy();
        }
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, joinSuccess]);

  // Raw RTM parsing is kept as a fallback for signaling-level errors and SAL status.
  useEffect(() => {
    const handleRtmMessage = (event: {
      message: string | Uint8Array;
      publisher: string;
    }) => {
      const payloadText =
        typeof event.message === 'string'
          ? event.message
          : new TextDecoder().decode(event.message);

      let parsed: unknown;
      try {
        parsed = JSON.parse(payloadText);
      } catch {
        return;
      }

      const turn = parseRawTurn(parsed);
      if (turn) {
        recordTurn(turn);
        return;
      }

      if (isRtmMessageErrorPayload(parsed)) {
        const p = parsed;
        addConnectionIssue({
          id: `${Date.now()}-${event.publisher}-rtm-msg-error-${p.code ?? 'unknown'}`,
          source: 'rtm-signaling',
          agentUserId: event.publisher,
          code: p.code ?? 'unknown',
          message: `${p.module ?? 'unknown'}: ${p.message ?? 'Unknown signaling error'}`,
          timestamp: normalizeTimestampMs(p.send_ts ?? Date.now()),
        });
        return;
      }

      if (isRtmSalStatusPayload(parsed)) {
        const p = parsed;
        if (
          p.status === 'VP_REGISTER_FAIL' ||
          p.status === 'VP_REGISTER_DUPLICATE'
        ) {
          addConnectionIssue({
            id: `${Date.now()}-${event.publisher}-rtm-sal-${p.status}`,
            source: 'rtm-signaling',
            agentUserId: event.publisher,
            code: p.status,
            message: `SAL status: ${p.status}`,
            timestamp: normalizeTimestampMs(p.timestamp ?? Date.now()),
          });
        }
      }
    };

    rtmClient.addEventListener('message', handleRtmMessage);
    return () => {
      rtmClient.removeEventListener('message', handleRtmMessage);
    };
  }, [rtmClient, addConnectionIssue, recordTurn]);

  // The toolkit uses uid="0" for local user speech — remap to actual RTC UID
  // so the transcript panel renders user messages on the correct side.
  // Also normalize punctuation spacing for display when upstream text arrives compacted.
  const transcript = useMemo(() => {
    return normalizeTranscript(rawTranscript, String(client.uid));
  }, [rawTranscript, client.uid]);

  // Completed (END + INTERRUPTED) messages shown as history.
  // INTERRUPTED must be included — if the agent's first turn is cut off,
  // messageList stays empty and the first interrupted turn is never shown.
  const messageList = useMemo(() => getMessageList(transcript), [transcript]);

  const currentInProgressMessage = useMemo(() => {
    // The live partial turn renders separately from the completed history list.
    return getCurrentInProgressMessage(transcript);
  }, [transcript]);

  // Publish local mic once the track exists; usePublish waits for RTC connection.
  usePublish([localMicrophoneTrack]);

  useClientEvent(client, 'user-joined', (user) => {
    if (user.uid.toString() === agentUID) setIsAgentConnected(true);
  });

  useClientEvent(client, 'user-left', (user) => {
    if (user.uid.toString() === agentUID) setIsAgentConnected(false);
  });

  // Sync isAgentConnected with remoteUsers (covers cases where user-joined/left are missed)
  useEffect(() => {
    const isAgentInRemoteUsers = remoteUsers.some(
      (user) => user.uid.toString() === agentUID,
    );
    setIsAgentConnected(isAgentInRemoteUsers);
  }, [remoteUsers, agentUID]);

  useClientEvent(client, 'connection-state-change', (curState) => {
    setConnectionState(curState);
    pushEvent('transport', `RTC ${curState.toLowerCase()}`);
  });

  const connectionSeverity = useMemo<'normal' | 'warning' | 'error'>(() => {
    // RTC transport problems take precedence; otherwise derive severity from captured issues.
    if (
      connectionState === 'DISCONNECTED' ||
      connectionState === 'DISCONNECTING'
    ) {
      return 'error';
    }
    if (
      connectionState === 'CONNECTING' ||
      connectionState === 'RECONNECTING'
    ) {
      return 'warning';
    }
    if (connectionIssues.length === 0) {
      return 'normal';
    }
    return connectionIssues.some(
      (issue) => getConversationIssueSeverity(issue) === 'error',
    )
      ? 'error'
      : 'warning';
  }, [connectionState, connectionIssues]);

  const voiceState: VoiceState =
    connectionSeverity === 'error'
      ? 'error'
      : microphoneError
        ? 'error'
        : !joinSuccess || !isAgentConnected
          ? 'connecting'
          : agentState === 'thinking'
            ? 'thinking'
            : agentState === 'speaking'
              ? 'speaking'
              : !isEnabled
                ? 'muted'
                : agentState === 'listening'
                  ? 'listening'
                  : 'ready';

  const signalState = mapSignalState(
    agentState,
    isAgentConnected,
    connectionState,
    connectionSeverity === 'error' || !!microphoneError,
  );
  const agentAudioTrack = remoteUsers.find(
    (user) => String(user.uid) === agentUID,
  )?.audioTrack;
  useEffect(() => {
    onActivityChange?.({
      state: signalState,
      micEnabled: microphoneState === 'on',
      levelSource:
        signalState === 'speaking'
          ? agentAudioTrack
          : signalState === 'listening' && microphoneState === 'on'
            ? localMicrophoneTrack
            : null,
    });
  }, [
    signalState,
    microphoneState,
    agentAudioTrack,
    localMicrophoneTrack,
    onActivityChange,
  ]);

  useEffect(() => {
    const errorEvents: InspectionEvent[] = connectionIssues.map((issue) => ({
      id: `issue-${issue.id}`,
      time: issue.timestamp,
      kind: 'error',
      label: `${issue.source}: ${issue.code}`,
      detail: issue.message,
    }));
    onInspectionChange?.({
      lifecycle: 'live',
      startedAt: agoraData.startedAt ?? null,
      endedAt: null,
      transport: connectionState,
      agentState: signalState,
      microphoneState,
      metrics: agentMetrics,
      turns,
      events: [...events, ...errorEvents]
        .sort((a, b) => a.time - b.time)
        .slice(-100),
      messages: (currentInProgressMessage
        ? [...messageList, currentInProgressMessage]
        : messageList
      ).map((message) => ({
        id: `${message.uid}-${message.turn_id ?? message.createdAt ?? 'current'}`,
        role: String(message.uid) === agentUID ? 'agent' : 'user',
        text: message.text?.trim() || '…',
        createdAt: message.createdAt,
        references: message.references,
        streaming: message === currentInProgressMessage,
      })),
      interruptions,
    });
  }, [
    onInspectionChange,
    agoraData.startedAt,
    connectionState,
    signalState,
    microphoneState,
    agentMetrics,
    turns,
    events,
    connectionIssues,
    messageList,
    currentInProgressMessage,
    agentUID,
    interruptions,
  ]);

  /**
   * Mute/unmute via track.setEnabled() only — usePublish owns publish state.
   * If we also unpublish in the toggle, usePublish and the button fight each other
   * and break microphone ownership.
   */
  const handleMicToggle = useCallback(async () => {
    if (micPending || !localMicrophoneTrack) return;
    setMicPending(true);
    const next = !isEnabled;
    const track = localMicrophoneTrack;
    try {
      await track.setEnabled(next);
      setIsEnabled(next);
    } catch (error) {
      console.error('Failed to toggle microphone:', error);
      addConnectionIssue({
        id: `mic-${Date.now()}`,
        source: 'rtc',
        agentUserId: agentUID,
        code: 'MIC_TOGGLE_FAILED',
        message: 'Could not change microphone state. Please try again.',
        timestamp: Date.now(),
      });
    } finally {
      setMicPending(false);
    }
  }, [
    isEnabled,
    localMicrophoneTrack,
    micPending,
    addConnectionIssue,
    agentUID,
  ]);

  const handleTokenWillExpire = useCallback(async () => {
    if (!onTokenWillExpire || !joinedUID) return;
    try {
      // RTC and RTM renew independently, but the quickstart fetches both in one request.
      const { rtcToken, rtmToken } = await onTokenWillExpire(
        joinedUID.toString(),
      );
      await client?.renewToken(rtcToken);
      await rtmClient.renewToken(rtmToken);
    } catch (error) {
      console.error('Failed to renew Agora token:', error);
    }
  }, [client, onTokenWillExpire, joinedUID, rtmClient]);

  useClientEvent(client, 'token-privilege-will-expire', handleTokenWillExpire);

  const handleEndConversation = useCallback(async () => {
    await onEndConversation();
  }, [onEndConversation]);

  return (
    <QuickstartConversationLayout
      feedback={feedback}
      supportPanel={supportPanel}
      activity={activity}
      statusPanel={
        <div className="demo-session-meta">
          <span
            className="demo-session-timer"
            data-urgent={sessionTimeRemaining <= 60}
            role="timer"
            aria-label="Demo ends in"
            aria-live="off"
            title="This session ends automatically after 10 minutes."
          >
            Demo ends in {Math.floor(sessionTimeRemaining / 60).toString().padStart(2, '0')}:
            {(sessionTimeRemaining % 60).toString().padStart(2, '0')}
          </span>
          {sessionTimeRemaining <= 60 && (
            <span className="sr-only" role="status">
              {sessionTimeRemaining === 0
                ? 'Time limit reached. This session is ending.'
                : 'Session ending soon. It will stop automatically at 00:00.'}
            </span>
          )}
          <ConnectionStatusPanel
            connectionState={connectionState}
            connectionSeverity={connectionSeverity}
            connectionIssues={connectionIssues}
            isOpen={isConnectionDetailsOpen}
            onToggle={() => setIsConnectionDetailsOpen((open) => !open)}
          />
        </div>
      }
      transcriptPanel={
        <>
          <QuickstartTranscriptPanel
            messageList={messageList}
            currentInProgressMessage={currentInProgressMessage}
            agentUID={agentUID}
            state={voiceState}
            hidden={!conversationOpen}
          />
          {!conversationOpen ? (
            <div className="demo-hidden-transcript">
              <p>Transcript is hidden.</p>
              <button type="button" onClick={() => setConversationOpen(true)}>
                Show conversation
              </button>
            </div>
          ) : null}
        </>
      }
      audio={
        <div className="hidden">
          {remoteUsers.map((user) => (
            <RemoteUser key={user.uid} user={user} />
          ))}
        </div>
      }
      controls={
        <VoiceDock
          state={voiceState}
          microphoneState={microphoneState}
          ending={ending}
          micPending={micPending}
          conversationOpen={conversationOpen}
          conversationId="scenario-transcript"
          onToggleVoice={handleMicToggle}
          onEnd={handleEndConversation}
          onBuild={onBuild}
          onToggleConversation={() => setConversationOpen((open) => !open)}
          devices={
            <MicrophoneSelector localMicrophoneTrack={localMicrophoneTrack} />
          }
        />
      }
    />
  );
}
