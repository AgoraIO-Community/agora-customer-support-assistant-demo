// Every assistant turn is one structured JSON decision that the browser parses
// and speaks through /api/agent-speak (v3 :speak). The Agent's own TTS must stay silent for the JSON
// object, so the v3 start request carries tts.skip_patterns: ['curly_braces']
// (the v3 name of the v2 numeric skip pattern 5).
//
// The v3 API accepts tts.skip_patterns, but the agora-agents 3.0.0 builder
// rejects it client-side. This fetch wrapper adds the field to the serialized
// ephemeral start body only, after the SDK has validated the rest of the request.
export const TTS_SKIP_PATTERNS = ['curly_braces'] as const;

type Fetch = typeof globalThis.fetch;

function requestPath(input: Parameters<Fetch>[0]): string {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  return new URL(url).pathname;
}

export function addTtsSkipPatterns(body: string): string {
  const request = JSON.parse(body) as { agent?: { pipeline?: { tts?: Record<string, unknown> } } };
  const tts = request.agent?.pipeline?.tts;
  if (!tts) throw new Error('v3 start request has no agent.pipeline.tts to carry skip_patterns');
  tts.skip_patterns = [...TTS_SKIP_PATTERNS];
  return JSON.stringify(request);
}

/** Wrap fetch so the v3 ephemeral start request carries tts.skip_patterns. */
export function withTtsSkipPatterns(send: Fetch = (input, init) => globalThis.fetch(input, init)): Fetch {
  return (input, init) => {
    if (
      init?.method === 'POST'
      && typeof init.body === 'string'
      && requestPath(input).endsWith('/sessions/ephemeral')
    ) {
      return send(input, { ...init, body: addTtsSkipPatterns(init.body) });
    }
    return send(input, init);
  };
}
