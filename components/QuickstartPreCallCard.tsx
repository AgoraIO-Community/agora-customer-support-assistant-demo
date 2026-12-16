'use client';

import Image from 'next/image';
import { ArrowUpRight, CodeXml, Languages, Loader2, Mic, Volume2 } from 'lucide-react';
import { Button } from './ui/button';
import { Alert, AlertDescription } from './ui/alert';
import { UseCaseRequestLink } from './DemoFeedback';
import type { ScenarioPresentation } from '@/lib/presentation';

const icons = { audio: Volume2, code: CodeXml, languages: Languages };

export function QuickstartPreCallCard({
  scenario,
  isLoading,
  disabled = false,
  error,
  onStart,
  onBuild,
  desk,
  onRequestUseCase,
}: {
  scenario: ScenarioPresentation;
  isLoading: boolean;
  disabled?: boolean;
  error: string | null;
  onStart: () => void;
  desk: React.ReactNode;
  onRequestUseCase: () => void;
  onBuild: React.MouseEventHandler<HTMLButtonElement>;
}) {
  return (
    <section className="demo-welcome">
      <div className="support-hero">
        <h2>{scenario.name}</h2>
        <Image src="/support-headset.webp" width={1280} height={920} alt="" preload />
        <p className="demo-lead">{scenario.summary}</p>
        <div className="demo-welcome-actions">
          <Button size="lg" disabled={isLoading || disabled} aria-busy={isLoading} onClick={onStart}>
            {isLoading ? <Loader2 className="animate-spin" /> : <Mic />}
            {isLoading ? 'Connecting…' : scenario.startLabel}
          </Button>
          <Button size="lg" variant="outline" onClick={onBuild}>
            Build Now <ArrowUpRight />
          </Button>
        </div>
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      </div>
      <section className="support-examples" aria-labelledby="examples-title">
        <h3 id="examples-title">Try asking</h3>
        <ul>
          {scenario.examples.map(({ icon, title, question }) => {
            const Icon = icons[icon];
            return (
              <li key={icon}>
                <h4><Icon aria-hidden="true" />{title}</h4>
                <p>“{question}”</p>
              </li>
            );
          })}
        </ul>
      </section>
      {desk}
      <UseCaseRequestLink onOpen={onRequestUseCase} />
    </section>
  );
}
