// Server-only v3 session actions for the browser-orchestrated support loop.
//
// The browser parses each structured assistant decision, runs the documentation
// or business tool, then needs the agent to (a) consider the result and (b) say
// the verified reply. On v3 those are the REST session actions
// `POST /sessions/{id}:inject` and `POST /sessions/{id}:speak`, exposed by
// agora-agents 3 as `client.sessions.inject` and `client.sessions.speak`.
// The routes in app/api/agent-inject and app/api/agent-speak call them with
// server-only credentials. A per-session action proof, issued by
// /api/invite-agent, binds the browser to the one session it started.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { AgoraClient, V3Error } from 'agora-agents';
import { ConvoAITokenBuilder } from 'agora-token';
import { TOKEN_LIFETIME_SECONDS } from './agora';

export type AgentActionSession = { agentSessionId: string; channel: string; uid: string; exp: number };
export type SpeakBusyPolicy = 'interrupt' | 'queue' | 'drop';
export type InjectBusyPolicy = { listening: SpeakBusyPolicy | 'merge'; thinking: SpeakBusyPolicy; speaking: SpeakBusyPolicy };

/** `:speak` accepts at most 512 UTF-8 bytes per request. */
export const SPEAK_MAX_BYTES = 512;
/** Upper bound for one browser speak request (split into `:speak` lines). */
export const SPEAK_TEXT_MAX_BYTES = 4096;
/** Upper bound for one injected application result. */
export const INJECT_CONTENT_MAX_BYTES = 64 * 1024;
/**
 * Mirrors the earlier toolkit think options: append to caller speech in
 * progress, and replace a pending or silent JSON decision while thinking or
 * speaking. The v3 default drops an injection while speaking.
 */
export const INJECT_BUSY_POLICY: InjectBusyPolicy = { listening: 'merge', thinking: 'interrupt', speaking: 'interrupt' };

const DOMAIN = 'agent-action-v1.';
const SPEAK_BUSY: readonly SpeakBusyPolicy[] = ['interrupt', 'queue', 'drop'];
const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/;

const certificate = () => {
  const key = process.env.NEXT_AGORA_APP_CERTIFICATE;
  if (!key) throw new Error('Agent actions are unavailable.');
  return key;
};
const utf8Length = (text: string) => Buffer.byteLength(text, 'utf8');

export class AgentActionError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Sign the action proof returned with a started session. */
export function signAgentAction(session: AgentActionSession) {
  const data = Buffer.from(JSON.stringify(session)).toString('base64url');
  return data + '.' + createHmac('sha256', certificate()).update(DOMAIN + data).digest('base64url');
}

/** Verify that the proof is current and belongs to the requested session. */
export function openAgentAction(proof: unknown, agentSessionId: unknown): AgentActionSession | undefined {
  if (typeof proof !== 'string' || proof.length > 4096 || typeof agentSessionId !== 'string') return;
  const [data, signature, extra] = proof.split('.');
  if (!data || !signature || extra !== undefined) return;
  const expected = createHmac('sha256', certificate()).update(DOMAIN + data).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return;
  try {
    const session = JSON.parse(Buffer.from(data, 'base64url').toString()) as Partial<AgentActionSession>;
    if (session.agentSessionId === agentSessionId && typeof session.channel === 'string'
      && typeof session.uid === 'string' && Number(session.exp) > Date.now()) return session as AgentActionSession;
  } catch { /* Invalid proof payload. */ }
}

/**
 * Split text into `:speak` lines of at most 512 UTF-8 bytes, preferring
 * sentence ends, then word gaps.
 */
export function splitSpeech(text: string, maxBytes = SPEAK_MAX_BYTES): string[] {
  const lines: string[] = [];
  let rest = text.replace(/\s+/g, ' ').trim();
  while (rest) {
    if (utf8Length(rest) <= maxBytes) {
      lines.push(rest);
      break;
    }
    let fit = 0;
    let bytes = 0;
    for (const char of rest) {
      bytes += utf8Length(char);
      if (bytes > maxBytes) break;
      fit += char.length;
    }
    const head = rest.slice(0, fit);
    const sentence = Math.max(head.lastIndexOf('. '), head.lastIndexOf('? '), head.lastIndexOf('! '));
    const space = head.lastIndexOf(' ');
    const cut = sentence > 0 ? sentence + 1 : space > 0 ? space : fit;
    lines.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return lines;
}

export type SpeakInput = { session: AgentActionSession; lines: string[]; ifBusy: SpeakBusyPolicy; interruption: 'inherit' | 'off' };
export type InjectInput = { session: AgentActionSession; content: string };

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get('sec-fetch-site') === 'cross-site') throw new AgentActionError(403, 'Cross-site agent actions are unavailable.');
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AgentActionError(400, 'A JSON object body is required.');
  return body as Record<string, unknown>;
}

function readSession(body: Record<string, unknown>) {
  const agentId = body.agent_id;
  if (typeof agentId !== 'string' || !SESSION_ID.test(agentId)) throw new AgentActionError(400, 'agent_id is required.');
  const session = openAgentAction(body.proof, agentId);
  if (!session) throw new AgentActionError(403, 'Invalid or expired agent action proof.');
  return session;
}

export async function readSpeakRequest(request: Request): Promise<SpeakInput> {
  const body = await readBody(request);
  const session = readSession(body);
  const { text, if_busy: ifBusy = 'interrupt', interruptable = true } = body;
  if (typeof text !== 'string' || !/\S/.test(text)) throw new AgentActionError(400, 'text must be a non-empty string.');
  if (utf8Length(text) > SPEAK_TEXT_MAX_BYTES) throw new AgentActionError(400, `text must be at most ${SPEAK_TEXT_MAX_BYTES} UTF-8 bytes.`);
  if (!SPEAK_BUSY.includes(ifBusy as SpeakBusyPolicy)) throw new AgentActionError(400, 'if_busy must be interrupt, queue or drop.');
  if (typeof interruptable !== 'boolean') throw new AgentActionError(400, 'interruptable must be a boolean.');
  return { session, lines: splitSpeech(text), ifBusy: ifBusy as SpeakBusyPolicy, interruption: interruptable ? 'inherit' : 'off' };
}

export async function readInjectRequest(request: Request): Promise<InjectInput> {
  const body = await readBody(request);
  const session = readSession(body);
  const { content } = body;
  if (typeof content !== 'string' || !/\S/.test(content)) throw new AgentActionError(400, 'content must be a non-empty string.');
  if (utf8Length(content) > INJECT_CONTENT_MAX_BYTES) throw new AgentActionError(400, `content must be at most ${INJECT_CONTENT_MAX_BYTES} UTF-8 bytes.`);
  return { session, content };
}

function sessionClient(session: AgentActionSession) {
  const appId = process.env.NEXT_PUBLIC_AGORA_APP_ID;
  const appCertificate = process.env.NEXT_AGORA_APP_CERTIFICATE;
  if (!appId || !appCertificate) throw new AgentActionError(500, 'Agent actions are not configured.');
  return new AgoraClient({
    appId,
    appCertificate,
    authToken: ConvoAITokenBuilder.buildToken(
      appId, appCertificate, session.channel, '0',
      TOKEN_LIFETIME_SECONDS, TOKEN_LIFETIME_SECONDS,
    ),
  });
}

/** Speak each line through `client.sessions.speak`; later lines queue behind the first. */
export async function speakLines({ session, lines, ifBusy, interruption }: SpeakInput) {
  const client = sessionClient(session);
  for (const [index, text] of lines.entries()) {
    await client.sessions.speak({
      agentSessionId: session.agentSessionId,
      text,
      if_busy: index === 0 ? ifBusy : 'queue',
      interruption,
    });
  }
  return { success: true, lines: lines.length };
}

/** Submit one application result as a user message through `client.sessions.inject`. */
export async function injectContent({ session, content }: InjectInput) {
  await sessionClient(session).sessions.inject({
    agentSessionId: session.agentSessionId,
    messages: [{ role: 'user', content }],
    if_busy: INJECT_BUSY_POLICY,
  });
  return { success: true };
}

/** Map failures to a short JSON error without upstream bodies or credentials. */
export function agentActionFailure(error: unknown, action: 'speak' | 'inject') {
  if (error instanceof AgentActionError) return Response.json({ error: error.message }, { status: error.status });
  if (error instanceof V3Error && (error.statusCode === 404 || error.statusCode === 409)) {
    return Response.json({ error: 'The agent session is not running.' }, { status: 409 });
  }
  if (error instanceof V3Error && error.statusCode === 429) {
    return Response.json({ error: 'The agent is busy. Please try again.' }, { status: 429 });
  }
  console.error(`Agent ${action} failed:`, error instanceof V3Error ? `${error.statusCode} ${error.reason ?? ''}`.trim() : error instanceof Error ? error.name : 'unknown error');
  return Response.json({ error: `The agent could not ${action} right now.` }, { status: 500 });
}
