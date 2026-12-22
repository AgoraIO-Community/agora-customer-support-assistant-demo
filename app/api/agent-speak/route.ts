import { agentActionFailure, readSpeakRequest, speakLines } from '@/lib/agent-actions';

// Speaks a verified browser reply through the v3 session action
// POST /sessions/{agent_session_id}:speak (client.sessions.speak).
export async function POST(request: Request) {
  try {
    return Response.json(await speakLines(await readSpeakRequest(request)));
  } catch (error) {
    return agentActionFailure(error, 'speak');
  }
}
