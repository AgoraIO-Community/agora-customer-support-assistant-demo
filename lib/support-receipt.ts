import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { unstable_cache } from 'next/cache';
import { draftReviewForModel, type ToolCall, type ToolResult } from './support-tools';

// Only ciphertext is shared between callback instances. Ticket storage remains in the browser.
const receiptKey = (request: string) => createHmac('sha256', process.env.NEXT_AGORA_APP_CERTIFICATE!)
  .update('support-receipt:' + request).digest();
export function sealResult(request: string, result: ToolResult): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', receiptKey(request), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(result)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url');
}
export function readResult(request: string, sealed: string): ToolResult {
  const bytes = Buffer.from(sealed, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', receiptKey(request), bytes.subarray(0,12));
  decipher.setAuthTag(bytes.subarray(12,28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
}

type Confirmation = { sealed: string; failed: boolean };
const notConfirmed = new Error('No browser acknowledgment yet.');
export async function receiptCache(request: string, acknowledgment?: Confirmation): Promise<Confirmation | undefined> {
  // Immutable, unique per dispatch. Misses throw so the Data Cache never caches a negative lookup.
  const key = createHash('sha256').update(request).digest('hex');
  const entry = unstable_cache(async () => {
    if (!acknowledgment) throw notConfirmed;
    return acknowledgment;
  }, ['support-confirmation-v1', key], { revalidate: 30 });
  try { return await entry(); } catch (error) {
    if (error !== notConfirmed) throw error;
  }
}

export async function waitForReceipt(request: string, deadline: number, call: ToolCall, read = receiptCache) {
  const unconfirmed = { status: 'save_unconfirmed', message: 'Browser confirmation did not arrive. Check the saved ticket before trying again.' };
  if (Date.now() >= deadline) return unconfirmed;
  const timeout = AbortSignal.timeout(deadline - Date.now());
  const expired = new Promise<undefined>(resolve => timeout.addEventListener('abort', () => resolve(undefined), {once:true}));
  while (!timeout.aborted) {
    const receipt = await Promise.race([read(request), expired]);
    if (timeout.aborted || Date.now() >= deadline) break;
    if (receipt) {
      if (receipt.failed) return { status: 'error', message: 'The browser could not save the ticket. Check storage and retry.' };
      const result = readResult(request, receipt.sealed);
      if (result.status === 'choose_window' && result.pendingWindow) {
        const { previousVersion, id, issue, priority, note, offeredWindows } = result.pendingWindow;
        const tool = previousVersion ? 'prepare_reschedule' : 'prepare_new_ticket';
        return { status: 'choose_window', offeredWindows: offeredWindows.map(({ id, label }) => ({ id, label })),
          message: 'No window selected yet. Offer two dated options from offeredWindows and wait for the caller to choose.',
          onSelection: { tool, arguments: { ...(previousVersion ? { ticketId: id } : { summary: issue, priority, note }),
            followUpMode: 'selected', followUp: 'Copy the chosen id from offeredWindows.' } },
          instruction: 'When the caller names an offered day or time, immediately invoke ' + tool
            + ' with the matching id in followUp. If the caller has already chosen, do this now. Wait for the review response before asking to save.' };
      }
      const review = draftReviewForModel(result, 'hosted');
      if (review) return review;
      const ticket = result.ticket;
      if ((result.status === 'ready_to_save' || result.status === 'saved') && call.name === 'escalate_ticket' && ticket?.handoff) {
        return { status: 'saved', ticketId: ticket.id, simulated: true, humanContacted: false,
          // A later operation may have changed the queue or summary before this replay.
          message: result.status === 'saved' ? 'The simulated handoff for demo ticket ' + ticket.id + ' was already recorded. No human agent was contacted.'
            : 'Demo ticket ' + ticket.id + ' was recorded in the simulated ' + ticket.handoff.queue
            + ' queue. No human agent was contacted. Summary: ' + ticket.handoff.summary,
          instruction: 'Read the message to the caller and finish.' };
      }
      if (result.status !== 'ready_to_save') return result;
      if (call.name === 'update_ticket' && !call.arguments.draftId && call.arguments.status && ticket?.status) {
        return { ...result, status: 'saved', message: 'Demo ticket ' + ticket.id + ' is now ' + ticket.status + '.' };
      }
      return { ...result, status: 'saved', message: 'Saved in this browser.' };
    }
    await Promise.race([delay(250), expired]);
  }
  return unconfirmed;
}
