// Browser client for the v3 session action routes.
//
// The structured support loop sends each tool or documentation result to the
// model with /api/agent-inject (v3 :inject) and speaks each verified reply with
// /api/agent-speak (v3 :speak). Both routes keep Agora credentials on the server.
export interface SessionActionTarget {
  agentId?: string;
  actionProof?: string;
}

export interface SessionActions {
  /** Speak verified text. Interrupts current output; `interruptable: false` blocks caller barge-in. */
  speak(text: string, options?: { interruptable?: boolean }): Promise<void>;
  /** Submit one application result as a user message; the model replies with its next decision. */
  inject(content: string): Promise<void>;
}

type Fetch = typeof globalThis.fetch;

export function createSessionActions(target: SessionActionTarget, send: Fetch = (input, init) => globalThis.fetch(input, init)): SessionActions {
  async function post(path: string, body: Record<string, unknown>) {
    if (!target.agentId || !target.actionProof) throw new Error('The agent session is not ready.');
    const response = await send(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent_id: target.agentId, proof: target.actionProof, ...body }),
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => null) as { error?: unknown } | null;
      throw new Error(typeof detail?.error === 'string' ? detail.error : `Agent action failed (${response.status}).`);
    }
  }
  return {
    speak: (text, { interruptable = true } = {}) => post('/api/agent-speak', { text, if_busy: 'interrupt', interruptable }),
    inject: content => post('/api/agent-inject', { content }),
  };
}
