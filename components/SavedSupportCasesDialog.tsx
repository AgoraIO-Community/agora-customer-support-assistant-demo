'use client';

import { ChevronRight, FileText } from 'lucide-react';
import type { SupportCase } from '@/lib/support-cases';
import { SupportCaseReceipts } from './SupportCaseReceipts';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from './ui/dialog';

export function SavedSupportCasesDialog({ records }: { records: SupportCase[] }) {
  const recentCases = [...records].sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <FileText size={16} aria-hidden="true" />
          Saved demo cases ({records.length})
          <ChevronRight size={14} aria-hidden="true" />
        </Button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="support-history-dialog flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden p-4 sm:max-w-[588px] sm:p-6"
      >
        <DialogTitle className="shrink-0 pr-8">Saved demo cases</DialogTitle>
        <div className="min-h-0 overflow-y-auto">
          <SupportCaseReceipts records={recentCases} error={null} showHeading={false} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
