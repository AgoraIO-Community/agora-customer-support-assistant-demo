import type { ScenarioPresentation } from '@/types/presentation';
export type { ScenarioPresentation } from '@/types/presentation';

export const presentation: ScenarioPresentation = {
  "id": "01-customer-support",
  "name": "Customer Support Assistant",
  "purpose": "Agora developer support",
  summary: 'Talk through an Agora SDK issue or plan an integration. Get answers with links to the official docs.',
  examples: [
    {
      icon: 'audio',
      title: 'Troubleshooting',
      question: 'I joined a web call but can’t hear anyone. What should I check?',
    },
    {
      icon: 'code',
      title: 'Integration',
      question: 'How do I add live captions to my web app using Agora RTC?',
    },
    {
      icon: 'languages',
      title: 'Product capabilities',
      question: 'Which languages can Agora transcribe in real time?',
    },
  ],
  "startLabel": "Start customer support",
  "boundaryShort": "Tickets stay in this browser. Follow-ups are simulated.",
  "outcomes": [
    {
      "id": "helpful",
      "label": "The conversation helped"
    },
    {
      "id": "needs-guidance",
      "label": "I need more guidance"
    }
  ],
  "developer": {
    "sourceUrl": "https://github.com/AgoraIO-Community/agora-customer-support-assistant-demo",
    "runCommand": "pnpm install --frozen-lockfile\npnpm run doctor\npnpm run dev",
    "createCommand": "npx agora-customer-support-assistant-demo@latest my-support-app\ncd my-support-app",
    "testRequest": "How can I add real-time captions to an existing Web RTC app?",
    "assistantPrompt": "Help me create and run the Customer Support Assistant using Agora CLI.\n\nCheck that Agora CLI is installed and ready. If installation or an upgrade is needed, ask before proceeding. Guide me through browser login when required.\n\nGet the recipe details:\nagora recipes show agora-customer-support-assistant-demo --json\n\nRead its implementation guide:\nhttps://raw.githubusercontent.com/AgoraIO-Community/agora-customer-support-assistant-demo/main/RECIPE.md\n\nReference source:\nhttps://github.com/AgoraIO-Community/agora-customer-support-assistant-demo\n\nBefore initialization, confirm which Agora project to use. Ask before creating a new Agora project.\n\nInitialize the app in a new or empty directory. Replace <confirmed-project-id> with the actual ID of the project confirmed above before running:\nagora init my-support-app --recipe agora-customer-support-assistant-demo --project <confirmed-project-id> --json\n\nLet the CLI configure the credentials. Never print the App Certificate in chat or expose it in browser code.\n\nFollow the returned nextSteps to install dependencies and start the app. Help diagnose and resolve any errors.\n\nProvide the local URL and guide me through microphone access. Help me test this request:\n\"My headphones will not connect. Can you help me troubleshoot?\"\n\nReport what was verified and what still needs testing. Follow the capabilities and limits in the implementation guide; do not claim external actions were completed without verification.",
    "docsUrl": "https://docs.agora.io/en/ai/build/build-server-client",
    "sdkUrl": "https://github.com/AgoraIO/agora-agents-ts",
    "consoleUrl": "https://console.agora.io/",
    "cliUrl": "https://github.com/AgoraIO/cli",
    "extensionPoints": [
      {
        "title": "Change the conversation",
        "path": "lib/agent-config.ts"
      },
      {
        "title": "Choose models and voice",
        "path": "lib/runtime-profile.ts"
      },
      {
        "title": "Adapt scenario UI copy",
        "path": "lib/presentation.ts"
      }
    ]
  }
};

export function getScenarioPresentation(): ScenarioPresentation { return presentation; }
