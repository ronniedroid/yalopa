import { describe, expect, it } from 'vitest';
import { COME_BACK_AFTER, buildDeck, finished, mark, startStudy, tricky, type Card } from '../src/lib/cards';
import { ALL } from '../src/lib/game';
import type { Question } from '../src/lib/schema';

const q = (over: Partial<Question> = {}): Question => ({ q: 'Q', options: ['a', 'b', 'c'], answer: 1, explain: 'E', ...over });
const quiz = {
  questions: [
    q({ topic: 'one', q: 'Q1', code: 'x = 1' }),
    q({ topic: 'two', q: 'Q2' }),
    q({ q: 'Mixed' }),
    q({ topic: 'one', q: 'Which is NOT…', card: false as const }),
  ],
  cards: [
    { topic: 'one', front: 'F1', back: 'B1' },
    { front: 'F2', back: 'B2', code: 'ls -l' },
  ],
};
const cards = (n: number): Card[] => Array.from({ length: n }, (_, i) => ({ front: `F${i}`, back: `B${i}` }));
const noShuffle = () => 0.999999; // shuffle() leaves the order alone with this

describe('buildDeck', () => {
  it('turns questions into cards: question on the front, right answer and explanation on the back', () => {
    expect(buildDeck(quiz, ALL, 'questions')[0]).toEqual({ front: 'Q1', back: 'b', explain: 'E', code: 'x = 1' });
  });
  it('leaves out questions marked "card": false', () => {
    expect(buildDeck(quiz, ALL).map((c) => c.front)).not.toContain('Which is NOT…');
  });
  it('puts the review\'s own cards first, and filters by topic and source', () => {
    expect(buildDeck(quiz, ALL).map((c) => c.front)).toEqual(['F1', 'F2', 'Q1', 'Q2', 'Mixed']);
    expect(buildDeck(quiz, 'one').map((c) => c.front)).toEqual(['F1', 'Q1']);
    expect(buildDeck(quiz, ALL, 'cards').map((c) => c.front)).toEqual(['F1', 'F2']);
    expect(buildDeck(quiz, 'two', 'cards')).toEqual([]);
  });
  it('works for reviews without their own cards', () => {
    expect(buildDeck({ questions: quiz.questions }, ALL)).toHaveLength(3);
  });
});

describe('studying', () => {
  it('"I knew it" retires a card; the round ends when all are known', () => {
    let s = startStudy(cards(2), noShuffle);
    s = mark(s, true);
    expect(s.known).toBe(1);
    expect(finished(s)).toBe(false);
    s = mark(s, true);
    expect(finished(s)).toBe(true);
    expect(tricky(s)).toEqual([]);
  });
  it(`"Not yet" brings the card back after ${COME_BACK_AFTER} others`, () => {
    let s = startStudy(cards(6), noShuffle);
    const first = s.queue[0];
    s = mark(s, false);
    expect(s.queue.indexOf(first!)).toBe(COME_BACK_AFTER);
    expect(s.queue).toHaveLength(6);
  });
  it('in a short deck, a missed card goes to the end (or repeats if it is the last one)', () => {
    let s = startStudy(cards(2), noShuffle);
    s = mark(s, false);
    expect(s.queue).toEqual([1, 0]);
    s = mark(mark(s, true), false);
    expect(s.queue).toEqual([0]);
  });
  it('does not change the study it was given', () => {
    const s = startStudy(cards(3), noShuffle);
    const copy = structuredClone(s);
    mark(s, false);
    expect(s).toEqual(copy);
  });
  it('lists tricky cards, most missed first', () => {
    let s = startStudy(cards(3), noShuffle);
    s = mark(s, false); // card 0 missed once
    s = mark(s, false); // card 1 missed once
    s = mark(s, true); // card 2
    s = mark(s, false); // card 0 again
    while (!finished(s)) s = mark(s, true);
    expect(tricky(s).map((t) => [t.card.front, t.misses])).toEqual([['F0', 2], ['F1', 1]]);
  });
});
