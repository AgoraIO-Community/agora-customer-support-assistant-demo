import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Agent } from 'agora-agents';
import { NextRequest } from 'next/server';
import { getScenarioConfig, getScenarioPrompt, getHostedSupportPrompt } from '../lib/agent-config';
import { getScenarioPresentation } from '../lib/presentation';
import { supportResponseFormat } from '../lib/support-documentation';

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
  const originalOrigin = process.env.TOP_TEN_SCENARIO_TOOL_BASE_URL;
  let captured: Agent | null = null;
  let sessionOptions: unknown;
  let starts = 0;
  let facetReads = 0;
  globalThis.fetch = async (_input, options) => {
    const call = JSON.parse(String(options?.body));
    assert.equal(call.params.name, 'algolia_search_for_facet_values');
    assert.equal(call.params.arguments.facetName, 'product');
    facetReads++;
    return Response.json({ result: { content: [{
      type: 'text',
      text: JSON.stringify({ facetHits: [{ value: 'new-index-facet' }] }),
    }] } });
  };
  Agent.prototype.createSession = (function (this: Agent, options: unknown) {
    captured = this;
    sessionOptions = options;
    return { start: async () => { starts += 1; return 'conversation-only-agent'; } };
  }) as unknown as typeof Agent.prototype.createSession;
  try {
    for (const origin of [undefined, 'https://legacy-tools.example.test']) {
      if (origin) process.env.TOP_TEN_SCENARIO_TOOL_BASE_URL = origin;
      else delete process.env.TOP_TEN_SCENARIO_TOOL_BASE_URL;
      const response = await POST(new NextRequest(origin ? 'https://support.example.test/api/invite-agent' : 'http://localhost/api/invite-agent', {
        method: 'POST',
        body: JSON.stringify({ requester_id: 'voice-user', channel_name: 'voice-only-channel' }),
      }));
      const result = await response.json();
      assert.equal(response.status, 200, 'A voice conversation must start without a business session: ' + JSON.stringify(result));
      assert.equal(result.agent_id, 'conversation-only-agent');
      const actual = captured as unknown as Agent;
      assert.equal(actual.advancedFeatures?.enable_rtm, true);
      if (origin) {
        assert.equal(actual.advancedFeatures?.enable_tools, true);
        const tools = actual.llm?.tools ?? [];
        const tool = (name: string) => {
          const found = tools.find(t => t.function.name === name);
          assert.ok(found, name);
          return found;
        };
        for (const [publicName, operation, fields] of [
          ['prepare_new_ticket', 'prepare_ticket', ['summary', 'note', 'priority', 'followUpMode', 'followUp']],
          ['prepare_reschedule', 'prepare_reschedule', ['ticketId', 'followUpMode', 'followUp']],
          ['select_follow_up_window', 'select_follow_up_window', ['windowId']],
          ['update_ticket', 'update_ticket', ['ticketId', 'status', 'priority', 'note']],
          ['confirm_reschedule', 'update_ticket', ['ticketId', 'draftId', 'confirmed']],
          ['record_simulated_handoff', 'escalate_ticket', ['ticketId', 'summary', 'reason', 'queue']],
        ] as const) {
          const definition = tool(publicName);
          assert.equal(definition.server.body?.name, operation);
          assert.deepEqual(definition.function.parameters?.required, fields);
          assert.deepEqual(definition.server.body?.arguments, Object.fromEntries(fields.map(f => [f, '{{args.' + f + '}}'])));
        }
        for (const [name, modes] of [
          ['prepare_new_ticket', ['none', 'next_available', 'selected']],
          ['prepare_reschedule', ['next_available', 'selected']],
        ] as const) {
          assert.partialDeepStrictEqual(tool(name).function.parameters?.properties?.followUpMode, { enum: modes });
        }
        const search = tool('search_documentation');
        assert.deepEqual(search.function.parameters?.required, ['search']);
        const schema = search.function.parameters?.properties?.search as { required: string[]; properties: Record<string, unknown> };
        assert.deepEqual(schema.required, ['query']);
        assert.partialDeepStrictEqual(schema.properties.quickstart, { type: 'boolean' });
        assert.equal(search.server.body?.arguments, '{{args.search}}');
        assert.equal(tools.length, 13);
        assert.ok(actual.llm?.tools?.every(t => t.server.url === 'https://support.example.test/api/support/dispatch'));
      } else {
        assert.equal(actual.llm?.tools, undefined);
        assert.ok(result.supportProof);
      }
      assert.equal(actual.llm?.max_history, 50);
      assert.deepEqual(actual.llm?.params?.response_format, origin ? undefined : supportResponseFormat(['new-index-facet'], true));
      if (origin) {
        assert.equal(actual.llm?.params?.parallel_tool_calls, false);
        assert.ok(actual.llm?.tools?.some(t => t.function.name === 'search_documentation'));
        assert.ok(actual.llm?.tools?.some(t => t.function.name === 'cite_documentation'));
      }
      assert.deepEqual(actual.tts?.skip_patterns, [5]);
      assert.deepEqual((sessionOptions as { remoteUids: string[] }).remoteUids, ['voice-user']);
      assert.ok(actual.instructions?.startsWith(origin ? getHostedSupportPrompt(['new-index-facet']) : getScenarioPrompt(config.id)));
    }
    assert.equal(starts, 2);
    assert.equal(facetReads, 1);
  } finally {
    Agent.prototype.createSession = originalCreate;
    globalThis.fetch = originalFetch;
    if (originalOrigin === undefined) delete process.env.TOP_TEN_SCENARIO_TOOL_BASE_URL;
    else process.env.TOP_TEN_SCENARIO_TOOL_BASE_URL = originalOrigin;
  }
  console.log('Voice startup with read-only Agora Docs MCP passed: ' + config.id);
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
