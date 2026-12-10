import assert from 'node:assert/strict';
import test from 'node:test';
import { availableWindows, calendarUrl, createReceipt, followUpStatus } from '../lib/support-cases';

test('weekday follow-ups keep their Eastern time across both daylight saving transitions', () => {
  assert.equal(availableWindows(new Date('2026-03-06T21:00:00Z'))[0], '2026-03-09T18:00:00.000Z');
  assert.equal(availableWindows(new Date('2026-11-01T15:00:00Z'))[0], '2026-11-02T19:00:00.000Z');
});

test('rescheduling preserves the ticket and exports only its reminder to the calendar', () => {
  const created = new Date('2026-03-06T21:00:00Z');
  const draft = {
    id: 'CS-123456',
    issue: 'Speakers disconnect during calls',
    steps: ['Tried another cable'],
    startsAt: '2026-03-09T18:00:00.000Z',
  };
  const original = createReceipt(draft, created);
  assert.ok(original);
  assert.equal(createReceipt({ ...draft, previous: original }, created), null);

  const updated = createReceipt({
    ...draft, previous: original, startsAt: '2026-03-10T18:00:00.000Z',
  }, new Date('2026-03-09T20:01:00Z'));
  assert.ok(updated);
  assert.equal(updated.id, original.id);
  assert.equal(updated.createdAt, original.createdAt);
  assert.equal(followUpStatus(updated, Date.parse(updated.startsAt)), 'Follow-up window in progress');
  assert.equal(followUpStatus(updated, Date.parse(updated.endsAt)), 'Follow-up window passed');

  const link = new URL(calendarUrl(updated));
  assert.equal(link.searchParams.get('dates'), '20260310T180000Z/20260310T200000Z');
  assert.equal(link.searchParams.get('ctz'), 'America/New_York');
  assert.ok(link.searchParams.get('text')?.includes(updated.id));
  for (const detail of [draft.issue, ...draft.steps]) {
    assert.ok(!decodeURIComponent(link.search.replaceAll('+', ' ')).includes(detail));
  }
});
