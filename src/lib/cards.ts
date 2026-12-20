/**
 * Qree: flash cards. Pure logic, unit-tested; the screens are in src/scripts/qree.ts.
 *
 * A deck is made from a review's questions (front: the question, back: the right answer and the
 * explanation) and from its own `cards`, if it has any. A card the student doesn't know yet comes
 * back a few cards later, until every card has been marked "I knew it".
 */
import { ALL, shuffle, type Rand } from './game';
import type { Quiz } from './schema';

export interface Card {
  front: string;
  code?: string;
  back: string;
  /** The question's explanation, shown under the answer. */
  explain?: string;
}

/** Which cards to study: everything, only the review's own cards, or only its questions. */
export type Source = 'all' | 'cards' | 'questions';

/** After "Not yet", the card comes back after this many other cards (or at the end of a short deck). */
export const COME_BACK_AFTER = 3;

type DeckQuiz = Pick<Quiz, 'questions'> & { cards?: Quiz['cards'] };

/** Cards for a topic ('all' = every card, including ones without a topic). Questions with `"card": false` are left out. */
export function buildDeck(quiz: DeckQuiz, topic: string, source: Source = 'all'): Card[] {
  const inTopic = (t?: string) => topic === ALL || t === topic;
  const own: Card[] =
    source === 'questions'
      ? []
      : (quiz.cards ?? []).filter((c) => inTopic(c.topic)).map((c) => ({ front: c.front, back: c.back, ...(c.code ? { code: c.code } : {}) }));
  const fromQuestions: Card[] =
    source === 'cards'
      ? []
      : quiz.questions
          .filter((q) => q.card !== false && inTopic(q.topic))
          .map((q) => ({ front: q.q, back: q.options[q.answer]!, explain: q.explain, ...(q.code ? { code: q.code } : {}) }));
  return [...own, ...fromQuestions];
}

/** How many cards each topic has, for the topic menu. */
export function deckSize(quiz: DeckQuiz, topic: string, source: Source = 'all'): number {
  return buildDeck(quiz, topic, source).length;
}

export interface Study {
  cards: Card[];
  /** Indexes into `cards` still to learn; the first is on screen. */
  queue: number[];
  /** Times each card was marked "Not yet". */
  misses: number[];
  /** Cards marked "I knew it". */
  known: number;
}

export function startStudy(cards: Card[], rand: Rand = Math.random): Study {
  const shuffled = shuffle(cards, rand);
  return { cards: shuffled, queue: shuffled.map((_, i) => i), misses: shuffled.map(() => 0), known: 0 };
}

/** Mark the card on screen. Returns a new Study; the old one is not changed. */
export function mark(s: Study, knew: boolean): Study {
  const [current, ...rest] = s.queue;
  if (current === undefined) return s;
  if (knew) return { ...s, queue: rest, known: s.known + 1 };
  const at = Math.min(COME_BACK_AFTER, rest.length);
  const misses = [...s.misses];
  misses[current]!++;
  return { ...s, queue: [...rest.slice(0, at), current, ...rest.slice(at)], misses };
}

export const finished = (s: Study) => s.queue.length === 0;

/** Cards that needed more than one go, most missed first. */
export function tricky(s: Study): { card: Card; misses: number }[] {
  return s.cards
    .map((card, i) => ({ card, misses: s.misses[i]! }))
    .filter((x) => x.misses > 0)
    .sort((a, b) => b.misses - a.misses);
}
