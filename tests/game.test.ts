import { describe, expect, it } from 'vitest';
import {
  ALL, SOLO_POINTS, buildRound, countChoices, decodeClassQuiz, encodeClassQuiz, pool, shuffle, shuffleOptions, soloScore,
} from '../src/lib/game';
import type { Question } from '../src/lib/schema';

/** Deterministic random numbers so shuffles are repeatable. */
function seeded(seed: number) {
  // mulberry32
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const q = (over: Partial<Question> = {}): Question => ({
  q: 'Q', options: ['a', 'b', 'c', 'd'], answer: 2, explain: 'E', ...over,
});

const quiz = {
  topics: { one: 'One', two: 'Two' },
  questions: [
    ...Array.from({ length: 12 }, (_, i) => q({ topic: 'one', q: `one ${i}` })),
    ...Array.from({ length: 5 }, (_, i) => q({ topic: 'two', q: `two ${i}` })),
    q({ q: 'mixed' }),
  ],
};

describe('shuffle', () => {
  it('keeps every item exactly once', () => {
    const items = Array.from({ length: 50 }, (_, i) => i);
    expect(shuffle(items, seeded(1)).sort((a, b) => a - b)).toEqual(items);
  });
  it('does not change its input', () => {
    const items = [1, 2, 3];
    shuffle(items, seeded(2));
    expect(items).toEqual([1, 2, 3]);
  });
});

describe('shuffleOptions', () => {
  it('keeps the correct answer pointing at the same text', () => {
    for (let s = 0; s < 200; s++) {
      const r = shuffleOptions(q({ options: ['w', 'x', 'y', 'z'], answer: 1 }), seeded(s));
      expect(r.options[r.answer]).toBe('x');
      expect([...r.options].sort()).toEqual(['w', 'x', 'y', 'z']);
    }
  });
  it('shuffles three-option questions too', () => {
    const firsts = new Set<string>();
    for (let s = 0; s < 100; s++) firsts.add(shuffleOptions(q({ options: ['a', 'b', 'c'], answer: 0 }), seeded(s)).options[0]!);
    expect(firsts.size).toBe(3);
  });
  it('keeps True/False in order', () => {
    for (let s = 0; s < 20; s++) {
      const r = shuffleOptions(q({ options: ['True', 'False'], answer: 1 }), seeded(s));
      expect(r.options).toEqual(['True', 'False']);
      expect(r.answer).toBe(1);
    }
  });
  it('carries code only when present', () => {
    expect(shuffleOptions(q()).code).toBeUndefined();
    expect(shuffleOptions(q({ code: 'x++' })).code).toBe('x++');
  });
});

describe('pool and buildRound', () => {
  it('includes untagged questions only under all topics', () => {
    expect(pool(quiz, ALL)).toHaveLength(18);
    expect(pool(quiz, 'one')).toHaveLength(12);
    expect(pool(quiz, 'one').some((x) => x.q === 'mixed')).toBe(false);
  });
  it('limits to the requested count with no repeats', () => {
    const r = buildRound(quiz, { topic: ALL, count: 10 }, seeded(3));
    expect(r).toHaveLength(10);
    expect(new Set(r.map((x) => x.q)).size).toBe(10);
  });
  it('uses the whole pool when the count is 0 or too big', () => {
    expect(buildRound(quiz, { topic: 'two', count: 0 })).toHaveLength(5);
    expect(buildRound(quiz, { topic: 'two', count: 20 })).toHaveLength(5);
  });
  it('gives different orders to different players', () => {
    const a = buildRound(quiz, { topic: ALL, count: 0 }, seeded(10)).map((x) => x.q).join();
    const b = buildRound(quiz, { topic: ALL, count: 0 }, seeded(11)).map((x) => x.q).join();
    expect(a).not.toBe(b);
  });
});

describe('countChoices', () => {
  it('only offers counts smaller than the pool, plus All', () => {
    expect(countChoices(5)).toEqual([0]);
    expect(countChoices(12)).toEqual([10, 0]);
    expect(countChoices(20)).toEqual([10, 15, 0]);
    expect(countChoices(51)).toEqual([10, 15, 20, 0]);
  });
});

describe('class quiz URL', () => {
  it('round-trips settings', () => {
    const s = { topic: 'two', count: 15, timer: 20 };
    expect(decodeClassQuiz(`?${encodeClassQuiz(s)}`, quiz)).toEqual(s);
  });
  it('is null for a practice link', () => {
    expect(decodeClassQuiz('', quiz)).toBeNull();
  });
  it('rejects unknown topics and bad numbers', () => {
    expect(decodeClassQuiz('?class=1&topic=nope&n=10&t=0', quiz)).toBeNull();
    expect(decodeClassQuiz('?class=1&topic=all&n=-1&t=0', quiz)).toBeNull();
    expect(decodeClassQuiz('?class=1&topic=all&n=10&t=abc', quiz)).toBeNull();
  });
});

describe('solo scoring', () => {
  it('is a flat 100 points per correct answer, with no streak bonus', () => {
    expect(SOLO_POINTS).toBe(100);
    const allRight = Array.from({ length: 10 }, () => ({ picked: 0, ok: true }));
    expect(soloScore(allRight)).toBe(1000);
    expect(soloScore([{ picked: 0, ok: true }, { picked: 1, ok: false }, { picked: -1, ok: false }, { picked: 2, ok: true }])).toBe(200);
  });
});
