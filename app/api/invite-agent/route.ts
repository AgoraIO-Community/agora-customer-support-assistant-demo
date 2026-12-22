import { randomInt } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  AgoraClient,
  Agent,
  DeepgramSTT,
  MiniMaxTTS,
  OpenAI,
} from 'agora-agents';
import { ConvoAITokenBuilder } from 'agora-token';
import { ClientStartRequest, AgentResponse } from '@/types/conversation';
import { TOKEN_LIFETIME_SECONDS } from '@/lib/agora';
import { RUNTIME_PROFILE } from '@/lib/runtime-profile';
import { getScenarioConfig, getScenarioPrompt } from '@/lib/agent-config';
import { supportResponseFormat } from '@/lib/support-documentation';
import { signSupport } from '@/lib/support-dispatch';
import { signAgentAction } from '@/lib/agent-actions';
import { withTtsSkipPatterns } from '@/lib/tts-skip-patterns';
import { getDocumentationFacets } from '@/lib/agent-tools';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export async function POST(request: NextRequest) {
  try {
    // --- 1. Parse request ---

    const body: ClientStartRequest = await request.json();
    const { requester_id, channel_name } = body;

    // Validate required env vars on first request so misconfiguration surfaces
    // with a clear error message rather than a silent failure.
    const appId = requireEnv('NEXT_PUBLIC_AGORA_APP_ID');
    const appCertificate = requireEnv('NEXT_AGORA_APP_CERTIFICATE');

    if (!channel_name || !requester_id) {
      return NextResponse.json(
        { error: 'channel_name and requester_id are required' },
        { status: 400 },
      );
    }

    // --- 2. Build and start the agent ---

    // AgoraClient authenticates API calls to the Agora Conversational AI v3 API
    // (https://agents.api.agora.io by default).
    // Documentation and business tools are browser-owned. The browser already
    // owns the transcript, citation state and demo-ticket storage, so every
    // environment must use the structured decision path. Keeping production on
    // native REST tools lets the model speak an uncited answer before the
    // browser can enforce the search/citation contract.
    const browserOrchestrated = true;
    const sessionProof = signSupport({ local: browserOrchestrated, uid: requester_id, channel: channel_name, exp: Date.now() + TOKEN_LIFETIME_SECONDS * 1000 });
    // RTM logins share the app across RTC channels. Keep agents outside the browser UID range.
    let agentUid: string;
    do {
      agentUid = String(randomInt(10_000_000, 0x8000_0000));
    } while (Number(agentUid) === Number(requester_id));

    const scenario = getScenarioConfig();
    const documentationFacets = await getDocumentationFacets();
    // The explicit builder avoids the SDK 2.14 / agora-token 2.0.7
    // positional-argument mismatch that otherwise creates a one-second token.
    const token = ConvoAITokenBuilder.buildToken(
      appId, appCertificate, channel_name, agentUid,
      TOKEN_LIFETIME_SECONDS, TOKEN_LIFETIME_SECONDS,
    );
    const client = new AgoraClient({
      appId,
      appCertificate,
      authToken: token,
      // Adds tts.skip_patterns: ['curly_braces'] to the v3 start request so the
      // Agent's TTS does not read the structured JSON decision aloud.
      fetch: withTtsSkipPatterns(),
    });

    // Pipeline: Deepgram (reseller) STT → OpenAI (reseller) LLM → MiniMax (reseller) TTS.
    // Omit vendor API keys for supported models — AgentKit infers reseller presets on start (see Agora Console / billing).
    const agent = new Agent({
      client,
      instructions: getScenarioPrompt(scenario.id) + '\nFor business operations choose the exact function name as action and put inputs in arguments. Set irrelevant arguments to null. For speaking and documentation decisions use arguments null.',
      greeting: scenario.greeting,
      // VAD controls how the agent detects the start and end of a user's turn.
      turnDetection: {
        speechThreshold: 0.5,
        // interruptDurationMs: ms of speech before interruption triggers
        // prefixPaddingMs: audio captured before speech is detected
        startOfSpeech: { type: 'vad', interruptDurationMs: 160, prefixPaddingMs: 300 },
        // silenceDurationMs: ms of silence before the turn ends
        endOfSpeech: { type: 'vad', silenceDurationMs: 480 },
      },
      // v3 sessions always deliver transcripts, state, metrics and errors over RTM,
      // and enable tools whenever the LLM defines them.
    })
      .withStt(
        new DeepgramSTT({
          model: RUNTIME_PROFILE.recognition.model,
          language: RUNTIME_PROFILE.recognition.language,
        }),
        // BYOK: uncomment the following block and set NEXT_DEEPGRAM_API_KEY
        // new DeepgramSTT({
        //   apiKey: requireEnv('NEXT_DEEPGRAM_API_KEY'),
        //   model: 'nova-3',
        //   language: 'en',
        // }),
      )
      .withLlm(
        new OpenAI({
          model: RUNTIME_PROFILE.reasoning.model,
          failureMessage: 'Please wait a moment.',
          maxHistory: 50,
          params: {
            max_tokens: 650,
            response_format: supportResponseFormat(documentationFacets, true),
            temperature: 0.2,
          },
        }),
        // BYOK: uncomment the following block and set NEXT_LLM_API_KEY and NEXT_LLM_URL
        // new OpenAI({
        //   apiKey: requireEnv('NEXT_LLM_API_KEY'),
        //   url: requireEnv('NEXT_LLM_URL'),
        //   model: 'gpt-4o-mini',
        //   failureMessage: 'Please wait a moment.',
        //   maxHistory: 15,
        //   maxTokens: 1024,
        //   temperature: 0.7,
        //   topP: 0.9,
        // }),
      )
      .withTts(
        new MiniMaxTTS({
          model: RUNTIME_PROFILE.synthesis.model,
          voiceId: RUNTIME_PROFILE.synthesis.voice,
          // tts.skip_patterns: ['curly_braces'] (v2 skipPatterns: [5]) keeps the JSON decision
          // silent. agora-agents 3.0.0 rejects it on the builder, so the client's fetch wrapper
          // (lib/tts-skip-patterns.ts) adds it to the start request.
        }),
        // BYOK — ElevenLabs (set NEXT_ELEVENLABS_API_KEY; optional NEXT_ELEVENLABS_VOICE_ID)
        // new (await import('agora-agents')).ElevenLabsTTS({
        //   key: requireEnv('NEXT_ELEVENLABS_API_KEY'),
        //   modelId: 'eleven_flash_v2_5',
        //   voiceId: process.env.NEXT_ELEVENLABS_VOICE_ID ?? 'pNInz6obpgDQGcFmaJgB',
        //   sampleRate: 24000,
        // }),
      );

    // remoteUids restricts the agent to only process audio from this user
    const session = agent.createSession({
      channel: channel_name,
      token,
      agentUid,
      remoteUids: [requester_id],
      idleTimeout: 30,
      // Hard stop that matches the agent token lifetime (seconds).
      maxDuration: TOKEN_LIFETIME_SECONDS,
      audioScenario: 'chorus', // web client → ultra-low-latency chorus profile
      debug: false, // enable debug to show restful API calls in the console
    });

    // start() returns the v3 session ID, which the stop route needs.
    const agentId = await session.start();

    // The browser hands tool results to the model and speaks verified replies
    // through /api/agent-inject and /api/agent-speak (v3 session :inject and
    // :speak). This proof limits those routes to the session started here.
    const actionProof = signAgentAction({
      agentSessionId: agentId,
      channel: channel_name,
      uid: requester_id,
      exp: Date.now() + TOKEN_LIFETIME_SECONDS * 1000,
    });

    return NextResponse.json({
      agent_id: agentId,
      agent_uid: agentUid,
      action_proof: actionProof,
      ...(browserOrchestrated ? { supportProof: sessionProof } : {}),
      create_ts: Math.floor(Date.now() / 1000),
      state: 'RUNNING',
    } satisfies AgentResponse);
  } catch (error) {
    console.error('Error starting conversation:', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Failed to start conversation',
      },
      { status: 500 },
    );
  }
}
