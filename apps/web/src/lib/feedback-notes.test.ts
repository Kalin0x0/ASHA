import { expect, it } from 'vitest';
import { feedbackNotes } from './feedback-notes';

it('keeps older messages readable without calling string or time methods on missing values', () => {
  const valid = { author: 'agent:triage', body: 'Reproduced', at: '2026-01-02T03:04:05.000Z' };
  expect(
    feedbackNotes([null, { body: 'A' }, { author: 7, note: 'B', at: 'unknown' }, 'C', valid]),
  ).toEqual([
    { author: '', body: 'A', at: '' },
    { author: '', body: 'B', at: '' },
    { author: '', body: 'C', at: '' },
    valid,
  ]);
  expect(feedbackNotes(null)).toEqual([]);
});
