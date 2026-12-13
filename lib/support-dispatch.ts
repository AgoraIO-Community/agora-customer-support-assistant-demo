import { createHmac, timingSafeEqual } from 'node:crypto';
import type { LlmTool } from 'agora-agents';
import { RtmTokenBuilder } from 'agora-token';
import { descriptions, followUpModes, help, queues, hostedToolFields, type ToolName } from './support-tools';

type Session = { local?: boolean; channel: string; uid: string; exp: number };
const secret = () => {
  const key = process.env.NEXT_AGORA_APP_CERTIFICATE;
  if (!key) throw new Error('Support session signing is unavailable.');
  return key;
};
export function signSupport(value: unknown) {
  const data = Buffer.from(JSON.stringify(value)).toString('base64url');
  return data + '.' + createHmac('sha256', secret()).update('support-v1.' + data).digest('base64url');
}
export function openSupport(token: unknown): unknown {
  if (typeof token !== 'string' || token.length > 12000) return;
  const [data, sig, extra] = token.split('.');
  if (!data || !sig || extra !== undefined) return;
  const expected = createHmac('sha256', secret()).update('support-v1.' + data).digest();
  const actual = Buffer.from(sig, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return;
  try { return JSON.parse(Buffer.from(data, 'base64url').toString()); } catch { return; }
}
export function supportSession(token: unknown): Session | undefined {
  const s = openSupport(token) as Session | undefined;
  if (s && !('call' in s) && !s.local && typeof s.channel === 'string' && typeof s.uid === 'string' && s.exp > Date.now()) return s;
}
export const SUPPORT_SENDER = 'support-desk';
export function supportDefinitions(origin: string, session: string): LlmTool[] {
  const publicNames: Partial<Record<ToolName, string>> = {
    prepare_ticket: 'prepare_new_ticket',
    escalate_ticket: 'record_simulated_handoff',
  };
  const tools = (Object.keys(hostedToolFields) as ToolName[]).map(name => {
    const fields = name === 'update_ticket' ? ['ticketId', 'status', 'priority', 'note'] : hostedToolFields[name];
    return defineTool(publicNames[name] ?? name, name, fields, descriptions[name]);
  });
  tools.push(defineTool('confirm_reschedule', 'update_ticket', ['ticketId', 'draftId', 'confirmed'],
    'Save a reviewed change to a follow-up time after the caller confirms it on a later turn.'));
  return tools;

  function defineTool(functionName: string, name: ToolName, fields: readonly string[], description: string): LlmTool {
    const properties = Object.fromEntries(fields.map(k => [k, { type: ['confirmed','quickstart','overview','integration'].includes(k) ? 'boolean' : 'string',
      ...(k === 'followUpMode' ? { enum: name === 'prepare_reschedule' ? followUpModes.slice(1) : followUpModes, description: help[k] }
        : k === 'mode' ? { enum: ['new','continue','refine','correct'] } : k === 'queue' ? { enum: queues } : k === 'status' ? { enum: ['', 'open', 'resolved'] }
        : k === 'priority' ? { enum: ['', 'low', 'normal', 'high'] } : { description: help[k] }) }]));
    const search = name === 'search_documentation';
    // A missing placeholder prevents the hosted executor from sending the POST.
    // Pass the search object intact so optional filters can be absent.
    const parameters: LlmTool['function']['parameters'] = search
      ? { type: 'object', required: ['search'], additionalProperties: false, properties: {
        search: { type: 'object', properties, required: ['query'], additionalProperties: false },
      } }
      : { type: 'object', properties, required: [...fields], additionalProperties: false };
    const args = search ? '{{args.search}}' : Object.fromEntries(fields.map(k => [k, '{{args.' + k + '}}']));
    return { type: 'function', function: { name: functionName, description, parameters },
      server: { method: 'POST', timeout_ms: 18000, url: new URL('/api/support/dispatch', origin).href,
        headers: { Authorization: 'Bearer ' + session }, body: { name, operation: '{{tool_call_id}}',
          arguments: args } } };
  }
}
export async function sendToolRequest(uid: string, payload: object) {
  const app = process.env.NEXT_PUBLIC_AGORA_APP_ID!;
  const token = RtmTokenBuilder.buildToken(app, secret(), SUPPORT_SENDER, 60);
  const response = await fetch('https://api.agora.io/dev/v2/project/' + app + '/rtm/users/' + SUPPORT_SENDER + '/peer_messages?wait_for_ack=true', {
    method: 'POST', signal: AbortSignal.timeout(7000),
    headers: { 'Content-Type': 'application/json', Authorization: 'agora token=' + token },
    body: JSON.stringify({ destination: uid, enable_offline_messaging: false, payload: JSON.stringify(payload) }),
  });
  const result = await response.json();
  if (!response.ok || result.result !== 'success' || result.code !== 'message_delivered') throw new Error('Tool request delivery was not confirmed.');
}
