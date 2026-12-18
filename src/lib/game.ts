import type { Question, Quiz } from './schema';

/** Points for a correct answer in solo play. */
export const SOLO_POINTS = 100;
/** Points for a team that answers correctly on its own turn. */
export const TEAM_POINTS = 100;
/** Points for a team that answers correctly on a steal. */
export const STEAL_POINTS = 50;

export const TIMER_CHOICES = [0, 10, 15, 20, 30, 45, 60] as const;
export const COUNT_CHOICES = [10, 15, 20] as const;
export const ALL = 'all';

export interface Settings {
  /** 'all' or a topic key. */
  topic: string;
  /** Number of questions; 0 means all questions in the pool. */
  count: number;
  /** Seconds per question; 0 means no timer. */
  timer: number;
}

/** A question as it is played: options already shuffled, `answer` points into the shuffled list. */
export interface RoundQuestion {
  q: string;
  code?: string;
  options: string[];
  answer: number;
  explain: string;
}

export type Rand = () => number;

export function shuffle<T>(items: readonly T[], rand: Rand = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Questions that match a topic filter. Questions without a topic only appear under 'all'. */
export function pool(quiz: Pick<Quiz, 'questions'>, topic: string): Question[] {
  return topic === ALL ? quiz.questions : quiz.questions.filter((q) => q.topic === topic);
}

/** Question-count choices that make sense for a pool of this size. 0 = "All". */
export function countChoices(poolSize: number): number[] {
  return [...COUNT_CHOICES.filter((n) => n < poolSize), 0];
}

/** Shuffle a question's options, except two-option (True/False) questions, which keep their order. */
export function shuffleOptions(q: Question, rand: Rand = Math.random): RoundQuestion {
  const base = { q: q.q, explain: q.explain, ...(q.code ? { code: q.code } : {}) };
  if (q.options.length <= 2) return { ...base, options: [...q.options], answer: q.answer };
  const order = shuffle(q.options.map((_, i) => i), rand);
  return { ...base, options: order.map((i) => q.options[i]!), answer: order.indexOf(q.answer) };
}

/** Pick and shuffle the questions for one game. */
export function buildRound(quiz: Pick<Quiz, 'questions'>, s: Pick<Settings, 'topic' | 'count'>, rand: Rand = Math.random): RoundQuestion[] {
  const p = pool(quiz, s.topic);
  const n = s.count > 0 ? Math.min(s.count, p.length) : p.length;
  return shuffle(p, rand).slice(0, n).map((q) => shuffleOptions(q, rand));
}

/** Class-quiz settings travel in the QR code's URL: ?class=1&topic=…&n=…&t=… */
export function encodeClassQuiz(s: Settings): string {
  const p = new URLSearchParams({ class: '1', topic: s.topic, n: String(s.count), t: String(s.timer) });
  return p.toString();
}

/** Read class-quiz settings from a URL query. Returns null when the URL is not a class quiz or is invalid for this quiz. */
export function decodeClassQuiz(search: string, quiz: Pick<Quiz, 'topics'>): Settings | null {
  const p = new URLSearchParams(search);
  if (p.get('class') !== '1') return null;
  const topic = p.get('topic') ?? ALL;
  const count = Number(p.get('n') ?? 0);
  const timer = Number(p.get('t') ?? 0);
  if (topic !== ALL && !(topic in quiz.topics)) return null;
  if (!Number.isInteger(count) || count < 0 || count > 500) return null;
  if (!Number.isInteger(timer) || timer < 0 || timer > 600) return null;
  return { topic, count, timer };
}

export interface SoloLogEntry {
  /** Index of the chosen option, or -1 when time ran out. */
  picked: number;
  ok: boolean;
}

export function soloScore(log: readonly SoloLogEntry[]): number {
  return log.filter((x) => x.ok).length * SOLO_POINTS;
}
