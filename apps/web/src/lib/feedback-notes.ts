import type { FeedbackNote } from './types';

/** The API stores notes as JSON. Older notes do not always have an author or a timestamp. */
export function feedbackNotes(raw: unknown): FeedbackNote[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((note): FeedbackNote[] => {
    if (typeof note === 'string') return [{ author: '', body: note, at: '' }];
    if (!note || typeof note !== 'object') return [];
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    const at = text(note.at);
    return [
      {
        author: text(note.author).trim(),
        body: text(note.body) || text(note.note) || text(note.text),
        at: Number.isFinite(Date.parse(at)) ? at : '',
      },
    ];
  });
}
