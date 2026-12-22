import { agentActionFailure, injectContent, readInjectRequest } from '@/lib/agent-actions';

// Hands a browser-owned tool or documentation result to the model through the
// v3 session action POST /sessions/{agent_session_id}:inject (client.sessions.inject).
export async function POST(request: Request) {
  try {
    return Response.json(await injectContent(await readInjectRequest(request)));
  } catch (error) {
    return agentActionFailure(error, 'inject');
  }
}
