import { strict as assertStrict } from 'node:assert';
import { operationShortCode } from '../lib/cli-channel-code.mjs';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { AgoraClient, Agent } from 'agora-agents';
import { RtcTokenBuilder } from 'agora-token';
import { NextRequest } from 'next/server';
import { openAgentAction, signAgentAction, splitSpeech } from '../lib/agent-actions';
import { createSessionActions } from '../lib/session-actions';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function getJson(response: Response) {
  return response.json() as Promise<Record<string, unknown>>;
}

process.env.NEXT_PUBLIC_AGORA_APP_ID = '0123456789abcdef0123456789abcdef';
process.env.NEXT_AGORA_APP_CERTIFICATE = 'fedcba9876543210fedcba9876543210';

async function verifyDefaultChannels(getToken: (request: NextRequest) => Promise<Response>) {
  const cwd = process.cwd();
  const env = process.env;
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'demo-channel-'));
  process.env = { ...env, AGORA_HOME: dir, CI: '', VERCEL: '', NEXT_PUBLIC_DEMO_ANALYTICS_ORIGIN: '',
    AGORA_API_BASE_URL: '', AGORA_TELEMETRY_CN_MODE: '', AGORA_TELEMETRY_CN_URL: '',
    AGORA_TELEMETRY_URL: 'http://127.0.0.1:1/api/telemetry/v1/events', DO_NOT_TRACK: '', AGORA_TELEMETRY_ENABLED: '1', AGORA_SENTRY_ENABLED: '1' };
  process.chdir(dir);
  const channel = async () => {
    const response = await getToken(new NextRequest('http://localhost/api/generate-agora-token?uid=42'));
    assertStrict.equal(response.status, 200);
    const body = await response.json();
    assertStrict.equal(body.token, 'mock-rtc-rtm-token');
    assertStrict.ok(Buffer.byteLength(body.channel) <= 64);
    return String(body.channel);
  };
  const prefix = 'top10-customer-support-1700000000-';
  const legacy = new RegExp('^' + prefix + '[a-z0-9]{6}$');
  const correlated = new RegExp('^' + prefix + 'o6nh7ZcyyrI-[a-z0-9]{6}$');
  const id = '550e8400-e29b-41d4-a716-446655440000';
  const marker = '.agora-demo-operation-id';
  const binding = '.agora/project.json';
  try {
    await fs.writeFile('.agora-demo-install-time', '1700000000\n');
    assertStrict.match(await channel(), legacy);
    await fs.writeFile(marker, id);
    assertStrict.match(await channel(), legacy);
    await fs.mkdir('.agora');
    await fs.writeFile(binding, JSON.stringify({ operationId: id }));
    const first = await channel();
    assertStrict.match(first, correlated);
    assertStrict.notEqual(await channel(), first);
    await fs.writeFile(marker, 'invalid');
    assertStrict.match(await channel(), correlated);
    for (const [key, value] of Object.entries({ DO_NOT_TRACK: '1', AGORA_TELEMETRY_ENABLED: '0',
      AGORA_SENTRY_ENABLED: '0', CI: 'true', VERCEL: '1', NEXT_PUBLIC_DEMO_ANALYTICS_ORIGIN: 'https://demo.test' })) {
      const previous = process.env[key];
      process.env[key] = value;
      assertStrict.match(await channel(), legacy);
      process.env[key] = previous;
    }
    await fs.writeFile('config.json', '{"telemetryEnabled":false}');
    assertStrict.match(await channel(), legacy);
    await fs.unlink('config.json');
    assertStrict.match(await channel(), correlated);
    await fs.writeFile(marker, id);
    for (const raw of ['{}', '{', 'null', JSON.stringify({ operationId: id.toUpperCase() }),
      JSON.stringify({ operationId: id.replace('-4', '-3') }), JSON.stringify({ operationId: id + '\n' }),
      JSON.stringify({ operationId: id, pad: 'x'.repeat(17000) })]) {
      await fs.writeFile(binding, raw);
      assertStrict.match(await channel(), legacy);
    }
    await fs.writeFile(binding, JSON.stringify({ operationId: id, region: 'cn' }));
    assertStrict.match(await channel(), correlated);
    await fs.unlink(binding);
    await fs.mkdir(binding);
    assertStrict.match(await channel(), legacy);
    await fs.rmdir(binding);
    await fs.writeFile(marker, 'x'.repeat(17000));
    assertStrict.match(await channel(), legacy);
    await fs.writeFile(marker, id);
    await fs.writeFile(binding, JSON.stringify({ operationId: id }));
    for (const invalidTime of ['invalid', '9999999999']) {
      await fs.writeFile('.agora-demo-install-time', invalidTime);
      assertStrict.match(await channel(), /-unknown-o6nh7ZcyyrI-/);
    }
    await fs.rm('.agora-demo-install-time');
    assertStrict.match(await channel(), /^top10-customer-support-unknown-o6nh7ZcyyrI-[a-z0-9]{6}$/);
    console.log('RTC channel bytes: ' + Buffer.byteLength(first) + '/64; vector 550e8400-e29b-41d4-a716-446655440000 -> o6nh7ZcyyrI.');
  } finally {
    process.chdir(cwd);
    process.env = env;
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function verifyGenerateAgoraTokenRoute() {
  const { GET: generateAgoraToken } =
    await import('../app/api/generate-agora-token/route');
  const originalBuildTokenWithRtm = RtcTokenBuilder.buildTokenWithRtm;
  let tokenBuilderArgs: unknown[] | null = null;

  RtcTokenBuilder.buildTokenWithRtm = ((...args: unknown[]) => {
    tokenBuilderArgs = args;
    return 'mock-rtc-rtm-token';
  }) as typeof RtcTokenBuilder.buildTokenWithRtm;

  try {
    await verifyDefaultChannels(generateAgoraToken);
    const request = new NextRequest(
      'http://localhost:3000/api/generate-agora-token?uid=4321&channel=test-channel',
    );
    const response = await generateAgoraToken(request);
    const body = await getJson(response);

    assert(
      response.status === 200,
      'GET /api/generate-agora-token should return 200',
    );
    assert(
      body.token === 'mock-rtc-rtm-token',
      'GET /api/generate-agora-token should return the built token',
    );
    assert(
      body.uid === '4321',
      'GET /api/generate-agora-token should preserve the requested uid',
    );
    assert(
      body.channel === 'test-channel',
      'GET /api/generate-agora-token should preserve the requested channel',
    );

    assert(
      Array.isArray(tokenBuilderArgs),
      'GET /api/generate-agora-token should call buildTokenWithRtm',
    );
    assert(
      tokenBuilderArgs?.[2] === 'test-channel',
      'buildTokenWithRtm should use the requested channel',
    );
    assert(
      tokenBuilderArgs?.[3] === '4321',
      'buildTokenWithRtm should receive the requested uid as account string',
    );
  } finally {
    RtcTokenBuilder.buildTokenWithRtm = originalBuildTokenWithRtm;
  }
}

async function verifyGenerateAgoraTokenReplacesZeroUid() {
  const { GET: generateAgoraToken } =
    await import('../app/api/generate-agora-token/route');
  const originalBuildTokenWithRtm = RtcTokenBuilder.buildTokenWithRtm;
  let tokenBuilderArgs: unknown[] | null = null;

  RtcTokenBuilder.buildTokenWithRtm = ((...args: unknown[]) => {
    tokenBuilderArgs = args;
    return 'mock-rtc-rtm-token';
  }) as typeof RtcTokenBuilder.buildTokenWithRtm;

  try {
    const request = new NextRequest(
      'http://localhost:3000/api/generate-agora-token?uid=0&channel=test-channel',
    );
    const response = await generateAgoraToken(request);
    const body = await getJson(response);

    assert(
      response.status === 200,
      'GET /api/generate-agora-token?uid=0 should return 200',
    );
    assert(
      typeof body.uid === 'string' && body.uid !== '0',
      'GET /api/generate-agora-token?uid=0 should generate an RTM-safe uid',
    );
    assert(
      Array.isArray(tokenBuilderArgs) && tokenBuilderArgs[3] === body.uid,
      'buildTokenWithRtm should mint the token for the generated uid',
    );
  } finally {
    RtcTokenBuilder.buildTokenWithRtm = originalBuildTokenWithRtm;
  }
}

async function verifyInviteAgentValidation() {
  const { POST: inviteAgent } = await import('../app/api/invite-agent/route');
  const request = new NextRequest('http://localhost:3000/api/invite-agent', {
    body: JSON.stringify({ channel_name: 'missing-requester' }),
    method: 'POST',
  });
  const response = await inviteAgent(request);
  const body = await getJson(response);

  assert(
    response.status === 400,
    'POST /api/invite-agent should reject missing fields',
  );
  assert(
    body.error === 'channel_name and requester_id are required',
    'POST /api/invite-agent should explain validation failure',
  );
}

async function verifyInviteAgentSuccess() {
  const { POST: inviteAgent } = await import('../app/api/invite-agent/route');
  const originalCreateSession = Agent.prototype.createSession;
  const sessions = new Map<string, { agentUid: string; remoteUids: string[] }>();
  Agent.prototype.createSession = ((options: { channel: string; agentUid: string; remoteUids: string[] }) => {
    sessions.set(options.channel, options);
    return { start: async () => 'mock-agent-id' };
  }) as unknown as typeof Agent.prototype.createSession;

  try {
    const invite = async (channel: string, requester: string) => {
      const response = await inviteAgent(new NextRequest('http://localhost:3000/api/invite-agent', {
        body: JSON.stringify({ requester_id: requester, channel_name: channel }),
        method: 'POST',
      }));
      const body = await getJson(response);
      assertStrict.equal(response.status, 200);
      assertStrict.equal(body.agent_id, 'mock-agent-id');
      assertStrict.equal(body.state, 'RUNNING');
      const session = sessions.get(channel);
      assertStrict.ok(session);
      assertStrict.deepEqual(session.remoteUids, [requester]);
      assertStrict.equal(body.agent_uid, session.agentUid);
      assertStrict.match(session.agentUid, /^[1-9]\d+$/);
      assertStrict.ok(Number(session.agentUid) >= 10_000_000 && Number(session.agentUid) <= 0x7fff_ffff);
      assertStrict.notEqual(session.agentUid, requester);
      return session.agentUid;
    };
    const [first, second] = await Promise.all([invite('one', '4321'), invite('two', '4321')]);
    assertStrict.notEqual(first, second, 'Concurrent channels must not share the agent RTM identity');
    assertStrict.notEqual(await invite('one', first), first);
  } finally {
    Agent.prototype.createSession = originalCreateSession;
  }
}

async function verifyStopConversationValidation() {
  const { POST: stopConversation } =
    await import('../app/api/stop-conversation/route');
  const request = new NextRequest(
    'http://localhost:3000/api/stop-conversation',
    {
      body: JSON.stringify({}),
      method: 'POST',
    },
  );
  const response = await stopConversation(request);
  const body = await getJson(response);

  assert(
    response.status === 400,
    'POST /api/stop-conversation should reject missing agent_id',
  );
  assert(
    body.error === 'agent_id is required',
    'POST /api/stop-conversation should explain validation failure',
  );
}

async function verifyStopConversationSuccess() {
  const { POST: stopConversation } =
    await import('../app/api/stop-conversation/route');
  // v3: the route stops the session through client.sessions.stop({ agentSessionId }).
  const sessionsPrototype = Object.getPrototypeOf(
    new AgoraClient({ appId: 'x', appCertificate: 'y' }).sessions,
  ) as { stop: (request: { agentSessionId: string }) => Promise<unknown> };
  const originalStop = sessionsPrototype.stop;
  let stoppedAgentId: string | null = null;

  sessionsPrototype.stop = async function ({ agentSessionId }: { agentSessionId: string }) {
    stoppedAgentId = agentSessionId;
    return { agent_session_id: agentSessionId, status: 'stopping' };
  };

  try {
    const request = new NextRequest(
      'http://localhost:3000/api/stop-conversation',
      {
        body: JSON.stringify({ agent_id: 'mock-agent-id' }),
        method: 'POST',
      },
    );
    const response = await stopConversation(request);
    const body = await getJson(response);

    assert(
      response.status === 200,
      'POST /api/stop-conversation should return 200 on success',
    );
    assert(
      body.success === true,
      'POST /api/stop-conversation should return success',
    );
    assert(
      stoppedAgentId === 'mock-agent-id',
      'POST /api/stop-conversation should stop the requested v3 session id',
    );
  } finally {
    sessionsPrototype.stop = originalStop;
  }
}

async function verifyRealTokenLifetimes() {
  const require = createRequire(import.meta.url);
  const { AccessToken2 } = require('agora-token/src/AccessToken2') as {
    AccessToken2: new () => {
      from_string(value: string): boolean;
      verifySignature(certificate: string): boolean;
      issueTs: number;
      expire: number;
      services: { service_type(): number; __uid?: Buffer; __user_id?: Buffer }[];
    };
  };
  const lifetimes: Record<string, number> = {};
  const inspect = (label: string, value: unknown) => {
    assert(typeof value === 'string' && value.length > 0, label + ': missing token');
    const parsed = new AccessToken2();
    assert(parsed.from_string(value), label + ': invalid token encoding');
    assert(parsed.verifySignature(process.env.NEXT_AGORA_APP_CERTIFICATE!), label + ': invalid signature');
    assert(Math.abs(parsed.issueTs - Math.floor(Date.now() / 1000)) <= 5, label + ': stale issue time');
    lifetimes[label] = parsed.expire;
    return parsed.services;
  };
  const { GET } = await import('../app/api/generate-agora-token/route');
  const clientResponse = await GET(new NextRequest('http://localhost/api/generate-agora-token?uid=4321&channel=expiry-regression'));
  inspect('browser', (await getJson(clientResponse)).token);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const path = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).pathname;
    const authorization = new Headers(init?.headers).get('Authorization');
    assert(typeof authorization === 'string' && authorization.startsWith('agora token='), 'SDK request must use server-only Agora token auth');
    inspect(path.endsWith('/sessions/ephemeral') ? 'start-rest' : 'stop-rest', authorization.slice('agora token='.length).replace(/^"|"$/g, ''));
    if (path.endsWith('/sessions/ephemeral')) {
      const body = JSON.parse(String(init?.body));
      // The Agent's TTS must skip the structured JSON decision (v2 skipPatterns: [5]).
      assertStrict.deepEqual(body.agent.pipeline.tts.skip_patterns, ['curly_braces'], 'v3 start payload must carry tts.skip_patterns: [\'curly_braces\']');
      const services = inspect('agent-rtc-rtm', body.transport.token);
      const uid = body.transport.uid;
      assertStrict.equal(services.find(s => s.service_type() === 1)?.__uid?.toString(), uid);
      assertStrict.equal(services.find(s => s.service_type() === 2)?.__user_id?.toString(), uid);
      return Response.json({ agent_session_id: 'expiry-regression-agent', status: 'running', create_ts: 1 }, { status: 201 });
    }
    assert(path.endsWith(':stop'), 'Unexpected SDK network request in offline expiry regression: ' + path);
    return Response.json({ agent_session_id: path.split('/').pop()!.replace(/:stop$/, ''), status: 'stopping', create_ts: 1, stop_ts: null, failure: null });
  };
  try {
    const { POST: invite } = await import('../app/api/invite-agent/route');
    const response = await invite(new NextRequest('http://localhost/api/invite-agent', {
      method: 'POST', body: JSON.stringify({ requester_id: '4321', channel_name: 'expiry-regression' }),
    }));
    assert(response.status === 200, 'Real SDK start serialization should succeed with an intercepted transport');
    const started = await getJson(response);
    const proof = openAgentAction(started.action_proof, 'expiry-regression-agent');
    assert(proof?.channel === 'expiry-regression' && proof.uid === '4321', 'invite-agent must return an action proof bound to the started session');
    assert(!openAgentAction(started.action_proof, 'another-session'), 'An action proof must not authorize another session');
    const { POST: stop } = await import('../app/api/stop-conversation/route');
    const stopped = await stop(new Request('http://localhost/api/stop-conversation', {
      method: 'POST', body: JSON.stringify({ agent_id: 'expiry-regression-agent' }),
    }));
    assert(stopped.status === 200, 'Real SDK v3 stop serialization should succeed with an intercepted transport');
  } finally {
    globalThis.fetch = originalFetch;
  }
  console.log('Decoded real token lifetimes (seconds):', lifetimes);
  for (const label of ['browser', 'start-rest', 'agent-rtc-rtm', 'stop-rest']) {
    assert(lifetimes[label] === 600, label + ': token lifetime must be ten minutes, got ' + lifetimes[label]);
  }
}

type CapturedAction = { path: string; body: Record<string, unknown>; authorization: string | null };

async function withAgentTransport<T>(
  respond: (path: string) => Response,
  run: (calls: CapturedAction[]) => Promise<T>,
) {
  const originalFetch = globalThis.fetch;
  const calls: CapturedAction[] = [];
  globalThis.fetch = async (input, init) => {
    const path = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).pathname;
    calls.push({ path, body: JSON.parse(String(init?.body ?? '{}')), authorization: new Headers(init?.headers).get('Authorization') });
    return respond(path);
  };
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

const receipt = () => Response.json({ agent_session_id: 'action-agent', channel: 'action-channel', start_ts: 1 });
const actionProof = (agentSessionId = 'action-agent', exp = Date.now() + 60_000) =>
  signAgentAction({ agentSessionId, channel: 'action-channel', uid: '4321', exp });
const actionRequest = (route: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request('http://localhost/api/' + route, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });

async function verifyAgentActionValidation() {
  const { POST: speak } = await import('../app/api/agent-speak/route');
  const { POST: inject } = await import('../app/api/agent-inject/route');
  const proof = actionProof();
  await withAgentTransport(() => { throw new Error('Invalid requests must not reach the Agora API'); }, async calls => {
    const cases: [typeof speak, string, unknown, number, RegExp, Record<string, string>?][] = [
      [speak, 'agent-speak', 'not json', 400, /JSON object/],
      [speak, 'agent-speak', { text: 'Hi', proof }, 400, /agent_id is required/],
      [speak, 'agent-speak', { agent_id: 'bad id!', text: 'Hi', proof }, 400, /agent_id is required/],
      [speak, 'agent-speak', { agent_id: 'action-agent', text: 'Hi' }, 403, /action proof/],
      [speak, 'agent-speak', { agent_id: 'other-agent', text: 'Hi', proof }, 403, /action proof/],
      [speak, 'agent-speak', { agent_id: 'action-agent', text: 'Hi', proof: actionProof('action-agent', Date.now() - 1) }, 403, /action proof/],
      [speak, 'agent-speak', { agent_id: 'action-agent', text: 'Hi', proof: proof.slice(0, -2) + 'xx' }, 403, /action proof/],
      [speak, 'agent-speak', { agent_id: 'action-agent', text: '   ', proof }, 400, /non-empty/],
      [speak, 'agent-speak', { agent_id: 'action-agent', text: 42, proof }, 400, /non-empty/],
      [speak, 'agent-speak', { agent_id: 'action-agent', text: 'x'.repeat(4097), proof }, 400, /at most 4096/],
      [speak, 'agent-speak', { agent_id: 'action-agent', text: 'Hi', if_busy: 'later', proof }, 400, /if_busy/],
      [speak, 'agent-speak', { agent_id: 'action-agent', text: 'Hi', interruptable: 'no', proof }, 400, /interruptable/],
      [speak, 'agent-speak', { agent_id: 'action-agent', text: 'Hi', proof }, 403, /Cross-site/, { 'sec-fetch-site': 'cross-site' }],
      [inject, 'agent-inject', { agent_id: 'action-agent', proof }, 400, /non-empty/],
      [inject, 'agent-inject', { agent_id: 'action-agent', content: '', proof }, 400, /non-empty/],
      [inject, 'agent-inject', { agent_id: 'action-agent', content: 'x'.repeat(64 * 1024 + 1), proof }, 400, /at most 65536/],
      [inject, 'agent-inject', { content: 'Result', proof }, 400, /agent_id is required/],
      [inject, 'agent-inject', { agent_id: 'action-agent', content: 'Result', proof: 'forged.proof' }, 403, /action proof/],
    ];
    for (const [route, name, body, status, error, headers] of cases) {
      const response = await route(actionRequest(name, body, headers));
      assertStrict.equal(response.status, status, name + ' ' + JSON.stringify(body).slice(0, 80));
      assertStrict.match(String((await getJson(response)).error), error);
    }
    assertStrict.equal(calls.length, 0);
  });
}

async function verifyAgentSpeakRoute() {
  const { POST: speak } = await import('../app/api/agent-speak/route');
  const proof = actionProof();
  await withAgentTransport(receipt, async calls => {
    const response = await speak(actionRequest('agent-speak', { agent_id: 'action-agent', text: 'Open the  captions guide.', proof }));
    assertStrict.equal(response.status, 200);
    assertStrict.deepEqual(await getJson(response), { success: true, lines: 1 });
    assertStrict.equal(calls.length, 1);
    assertStrict.match(calls[0].path, /\/sessions\/action-agent:speak$/);
    assertStrict.deepEqual(calls[0].body, { text: 'Open the captions guide.', if_busy: 'interrupt', interruption: 'inherit' });
    assert(calls[0].authorization?.startsWith('agora token='), 'speak must use server-only Agora token auth');

    calls.length = 0;
    const confirm = await speak(actionRequest('agent-speak', { agent_id: 'action-agent', text: 'Say confirm to save.', interruptable: false, proof }));
    assertStrict.equal(confirm.status, 200);
    assertStrict.equal(calls[0].body.interruption, 'off', 'Confirmation prompts must not be cut off by caller speech');

    calls.length = 0;
    const sentence = 'Captions use the real-time speech-to-text service in your existing channel. ';
    const long = sentence.repeat(14);
    const split = await speak(actionRequest('agent-speak', { agent_id: 'action-agent', text: long, proof }));
    assertStrict.equal(split.status, 200);
    assert(calls.length > 1, 'Text over 512 UTF-8 bytes must be split into several :speak lines');
    for (const [index, call] of calls.entries()) {
      assert(Buffer.byteLength(String(call.body.text)) <= 512, ':speak lines must fit 512 UTF-8 bytes');
      assertStrict.equal(call.body.if_busy, index === 0 ? 'interrupt' : 'queue');
      assert(String(call.body.text).endsWith('.'), 'Lines should split on sentence ends');
    }
    assertStrict.equal(calls.map(call => call.body.text).join(' '), long.trim());
  });
  const multibyte = splitSpeech('é'.repeat(600));
  assert(multibyte.every(line => Buffer.byteLength(line) <= 512) && multibyte.join('') === 'é'.repeat(600), 'Splitting must respect UTF-8 byte limits');
}

async function verifyAgentInjectRoute() {
  const { POST: inject } = await import('../app/api/agent-inject/route');
  const proof = actionProof();
  await withAgentTransport(receipt, async calls => {
    const content = 'Application documentation result: ' + JSON.stringify({ status: 'matched', sources: [{ reference: 1 }] });
    const response = await inject(actionRequest('agent-inject', { agent_id: 'action-agent', content, proof }));
    assertStrict.equal(response.status, 200);
    assertStrict.deepEqual(await getJson(response), { success: true });
    assertStrict.equal(calls.length, 1);
    assertStrict.match(calls[0].path, /\/sessions\/action-agent:inject$/);
    assertStrict.deepEqual(calls[0].body, {
      messages: [{ role: 'user', content }],
      if_busy: { listening: 'merge', thinking: 'interrupt', speaking: 'interrupt' },
    });
    assert(calls[0].authorization?.startsWith('agora token='), 'inject must use server-only Agora token auth');
  });
}

async function verifyAgentActionFailures() {
  const { POST: speak } = await import('../app/api/agent-speak/route');
  const { POST: inject } = await import('../app/api/agent-inject/route');
  const proof = actionProof();
  const secret = process.env.NEXT_AGORA_APP_CERTIFICATE!;
  const originalError = console.error;
  const logged: unknown[] = [];
  console.error = (...args: unknown[]) => { logged.push(...args); };
  try {
    for (const [upstream, status] of [[409, 409], [404, 409], [429, 429], [500, 500]] as const) {
      await withAgentTransport(() => Response.json({ reason: upstream === 409 ? 'TaskNotRunning' : 'Failure', detail: 'upstream detail ' + secret }, { status: upstream }), async () => {
        for (const [route, name, body] of [
          [speak, 'agent-speak', { agent_id: 'action-agent', text: 'Hello.', proof }],
          [inject, 'agent-inject', { agent_id: 'action-agent', content: 'Result', proof }],
        ] as const) {
          const response = await route(actionRequest(name, body));
          assertStrict.equal(response.status, status, name + ' upstream ' + upstream);
          const text = await response.text();
          assert(!text.includes(secret) && !text.includes('upstream detail') && !text.includes('agora token'), 'Agent action errors must not leak credentials or upstream bodies');
        }
      });
    }
    assert(!JSON.stringify(logged.map(String)).includes(secret), 'Agent action logs must not include credentials');
  } finally {
    console.error = originalError;
  }
}

async function verifySessionActionsClient() {
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  const send = (async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ path: String(input), body: JSON.parse(String(init?.body)) });
    return Response.json({ success: true });
  }) as typeof fetch;
  const actions = createSessionActions({ agentId: 'action-agent', actionProof: 'proof' }, send);
  await actions.speak('Your ticket is saved.');
  await actions.speak('Say confirm to save.', { interruptable: false });
  await actions.inject('Application support tool result: {}');
  assertStrict.deepEqual(sent, [
    { path: '/api/agent-speak', body: { agent_id: 'action-agent', proof: 'proof', text: 'Your ticket is saved.', if_busy: 'interrupt', interruptable: true } },
    { path: '/api/agent-speak', body: { agent_id: 'action-agent', proof: 'proof', text: 'Say confirm to save.', if_busy: 'interrupt', interruptable: false } },
    { path: '/api/agent-inject', body: { agent_id: 'action-agent', proof: 'proof', content: 'Application support tool result: {}' } },
  ]);
  await assertStrict.rejects(createSessionActions({ agentId: 'action-agent' }, send).speak('Hi'), /not ready/);
  const failing = createSessionActions({ agentId: 'action-agent', actionProof: 'proof' },
    (async () => Response.json({ error: 'The agent session is not running.' }, { status: 409 })) as typeof fetch);
  await assertStrict.rejects(failing.inject('Result'), /not running/);
}

async function main() {
  const id = '550e8400-e29b-41d4-a716-446655440000';
  assertStrict.equal(operationShortCode(id), 'o6nh7ZcyyrI');
  for (const invalid of [undefined, null, 42, '', id.toUpperCase(), id + '\n', id.replace('-4', '-3')]) {
    assertStrict.equal(operationShortCode(invalid), '');
  }
  await verifyRealTokenLifetimes();
  await verifyGenerateAgoraTokenRoute();
  await verifyGenerateAgoraTokenReplacesZeroUid();
  await verifyInviteAgentValidation();
  await verifyInviteAgentSuccess();
  await verifyStopConversationValidation();
  await verifyStopConversationSuccess();
  await verifyAgentActionValidation();
  await verifyAgentSpeakRoute();
  await verifyAgentInjectRoute();
  await verifyAgentActionFailures();
  await verifySessionActionsClient();

  console.log('API contract checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
