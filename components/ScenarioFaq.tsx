'use client';

import { ChevronDown } from 'lucide-react';
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

const questions = [
  {
    question: 'How long does a session last?',
    answer: 'Each session ends automatically after 10 minutes; choose Start again to continue.',
  },
  {
    "question": "How do I start a conversation?",
    "answer": "Choose Start customer support and allow microphone access when your browser asks. Speak in English and describe what you need. You can mute the microphone or end the conversation with the voice controls."
  },
  {
    "question": "What should I say?",
    "answer": "For example: “How do I add real-time captions to my existing Web RTC app?” Mention your platform and what you have already set up."
  },
  {
    "question": "What can the assistant help with?",
    "answer": "Ask what Agora supports, how to integrate a feature, or how to investigate an SDK or API error. The assistant can look up official docs and share links in the conversation."
  },
  {
    "question": "Can it inspect my project or logs?",
    "answer": "Share the operation, version and error code with sensitive values removed. The assistant can suggest a check and help you save your findings in this browser."
  },
  {
    "question": "Can I change what I said?",
    "answer": "Yes. Correct any detail by voice. To try follow-up, say “schedule a follow-up,” then “confirm” after the readback. Later, in the same browser, say “check case” and the six-digit number. Say “reschedule” after finding it."
  },
  {
    "question": "What if my microphone does not work?",
    "answer": "Check that microphone access is allowed for this page and that the correct input device is selected in your browser or system settings. Make sure the microphone is not muted, then try Start customer support again."
  }
];

export function ScenarioFaq() {
  return (
    <DialogContent className="demo-inspector demo-faq-drawer">
      <DialogHeader className="demo-faq-heading">
        <DialogTitle>Frequently asked questions</DialogTitle>
        <DialogDescription>How to get started, what to ask, and what to expect.</DialogDescription>
      </DialogHeader>
      <div className="demo-faq-list">
        {questions.map(({ question, answer }) => (
          <details className="demo-faq-item" key={question}>
            <summary>
              <span>{question}</span>
              <ChevronDown className="demo-faq-chevron" size={16} aria-hidden="true" />
            </summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
    </DialogContent>
  );
}
