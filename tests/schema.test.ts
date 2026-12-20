import { describe, expect, it } from 'vitest';
import { quizSchema } from '../src/lib/schema';

const base = {
  title: 'T', course: 'C', topics: { a: 'A' },
  questions: [{ topic: 'a', q: 'Q1', options: ['x', 'y'], answer: 1, explain: 'E' }],
};
const errors = (data: unknown) => {
  const r = quizSchema.safeParse(data);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};
const withQuestion = (q: object) => ({ ...base, questions: [{ ...base.questions[0], ...q }] });

describe('quiz schema', () => {
  it('accepts a valid quiz', () => {
    expect(errors(base)).toEqual([]);
  });
  it('rejects an answer index past the options', () => {
    expect(errors(withQuestion({ answer: 2 })).join()).toMatch(/questions\.0\.answer: answer is 2 but there are only 2 options/);
  });
  it('rejects an unknown topic', () => {
    expect(errors(withQuestion({ topic: 'b' })).join()).toMatch(/topic "b" is not one of: a/);
  });
  it('rejects duplicate questions and options', () => {
    expect(errors({ ...base, questions: [base.questions[0], base.questions[0]] }).join()).toMatch(/same question as questions\[0\]/);
    expect(errors(withQuestion({ options: ['x', 'x'] })).join()).toMatch(/two options have the same text/);
  });
  it('rejects topics with no questions', () => {
    expect(errors({ ...base, topics: { a: 'A', b: 'B' } }).join()).toMatch(/topic "b" has no questions or cards/);
  });
  it('rejects unknown fields, such as typos', () => {
    expect(errors(withQuestion({ explanation: 'oops' })).length).toBeGreaterThan(0);
    expect(errors({ ...base, emoji: '📱' }).length).toBeGreaterThan(0);
  });
  it('rejects missing explanations and one-option questions', () => {
    expect(errors(withQuestion({ explain: '' })).length).toBeGreaterThan(0);
    expect(errors(withQuestion({ options: ['x'], answer: 0 })).length).toBeGreaterThan(0);
  });
  it('allows questions without a topic (mixed)', () => {
    expect(errors({ ...base, questions: [...base.questions, { q: 'Q2', options: ['x', 'y'], answer: 0, explain: 'E' }] })).toEqual([]);
  });
  it('accepts flash cards, including topics that only have cards', () => {
    expect(errors({ ...base, topics: { a: 'A', words: 'Words' }, cards: [{ topic: 'words', front: 'F', back: 'B' }, { front: 'G', back: 'C', code: 'x' }] })).toEqual([]);
    expect(errors(withQuestion({ card: false }))).toEqual([]);
  });
  it('rejects bad flash cards', () => {
    expect(errors({ ...base, cards: [{ topic: 'b', front: 'F', back: 'B' }] }).join()).toMatch(/cards\.0\.topic: topic "b" is not one of: a/);
    expect(errors({ ...base, cards: [{ front: 'F', back: 'B' }, { front: 'F', back: 'C' }] }).join()).toMatch(/same card as cards\[0\]/);
    expect(errors({ ...base, cards: [{ front: 'F' }] }).length).toBeGreaterThan(0);
    expect(errors({ ...base, cards: [{ front: 'F', back: 'B', answer: 'typo' }] }).length).toBeGreaterThan(0);
    expect(errors(withQuestion({ card: true })).length).toBeGreaterThan(0);
  });
});
