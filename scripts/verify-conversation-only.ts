import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Agent } from 'agora-agents';
import { NextRequest } from 'next/server';
import { getScenarioConfig, getScenarioPrompt } from '../lib/agent-config';
import { getScenarioPresentation } from '../lib/presentation';
import { supportResponseFormat } from '../lib/support-documentation';
import { openSupport } from '../lib/support-dispatch';

async function main() {
  const config = getScenarioConfig();
  assert.equal(getScenarioPresentation().id, config.id);
  assert.match(getScenarioPrompt(), /Application documentation result/);
  const landing = fs.readFileSync('components/LandingPage.tsx', 'utf8');
  assert.doesNotMatch(landing, /api\/scenarios|shopping_session_id|event_session_id|followUpApi|useShopping|useFollowUps/);

  process.env.NEXT_PUBLIC_AGORA_APP_ID = '0123456789abcdef0123456789abcdef';
  process.env.NEXT_AGORA_APP_CERTIFICATE = 'fedcba9876543210fedcba9876543210';
  const { POST } = await import('../app/api/invite-agent/route');
  const originalCreate = Agent.prototype.createSession;
  const originalFetch = globalThis.fetch;
  let captured: Agent | null = null;
  let sessionOptions: unknown;
  let starts = 0;
  let facetReads = 0;
  const startBodies: { agent: { pipeline: { tts: { skip_patterns?: unknown } } } }[] = [];
  globalThis.fetch = async (input, options) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (new URL(url).pathname.endsWith('/sessions/ephemeral')) {
      startBodies.push(JSON.parse(String(options?.body)));
      return Response.json({ agent_session_id: 'conversation-only-agent', status: 'running', create_ts: 1 }, { status: 201 });
    }
    const call = JSON.parse(String(options?.body));
    assert.equal(call.params.name, 'algolia_search_for_facet_values');
    assert.equal(call.params.arguments.facetName, 'product');
    facetReads++;
    return Response.json({ result: { content: [{
      type: 'text',
      text: JSON.stringify({ facetHits: [{ value: 'new-index-facet' }] }),
    }] } });
  };
  Agent.prototype.createSession = (function (this: Agent, options: Parameters<typeof originalCreate>[0]) {
    captured = this;
    sessionOptions = options;
    // Run the real SDK start so the serialized v3 request reaches the stubbed fetch.
    const session = originalCreate.call(this, options);
    return { start: async () => { starts += 1; return session.start(); } };
  }) as unknown as typeof Agent.prototype.createSession;
  try {
    for (const origin of [undefined, 'https://legacy-tools.example.test']) {
      const response = await POST(new NextRequest(origin ? 'https://support.example.test/api/invite-agent' : 'http://localhost/api/invite-agent', {
        method: 'POST',
        body: JSON.stringify({ requester_id: '4321', channel_name: 'voice-only-channel' }),
      }));
      const result = await response.json();
      assert.equal(response.status, 200, 'A voice conversation must start without a business session: ' + JSON.stringify(result));
      assert.equal(result.agent_id, 'conversation-only-agent');
      assert.equal((openSupport(result.supportProof) as { local?: boolean }).local, true);
      const actual = captured as unknown as Agent;
      assert.equal(actual.turnDetection?.startOfSpeech?.type, 'vad', 'v3 turn detection uses the flat startOfSpeech shape');
      assert.equal(actual.llm?.tools, undefined);
      assert.equal(actual.llm?.max_history, 50);
      assert.deepEqual(actual.llm?.params?.response_format, supportResponseFormat(['new-index-facet'], true));
      assert.equal(actual.llm?.params?.parallel_tool_calls, undefined);
      // The Agent's TTS must skip the structured JSON decision (v2 skipPatterns: [5] = v3 'curly_braces').
      assert.deepEqual(startBodies.at(-1)?.agent.pipeline.tts.skip_patterns, ['curly_braces']);
      assert.deepEqual((sessionOptions as { remoteUids: string[] }).remoteUids, ['4321']);
      assert.ok(actual.instructions?.startsWith(getScenarioPrompt(config.id)));
    }
    assert.equal(starts, 2);
    assert.equal(startBodies.length, 2);
    assert.equal(facetReads, 1);
  } finally {
    Agent.prototype.createSession = originalCreate;
    globalThis.fetch = originalFetch;
  }
  console.log('Voice startup with read-only Agora Docs MCP passed: ' + config.id);
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
