/** Shapes of the class quiz API, shared by the Worker and the pages that call it. */

export type SessionStatus = 'open' | 'ended';

/** What a student sees before joining. */
export interface PublicSession {
  code: string;
  title: string;
  subtitle?: string;
  questions: number;
  timer: number;
  topic: string;
  status: SessionStatus;
}

export interface MissedQuestion {
  q: string;
  code?: string;
  options: string[];
  answer: number;
  /** Option index the student chose; -1 = time ran out; null = not answered before the quiz ended. */
  picked: number | null;
  explain: string;
}

export interface PlayResult {
  name: string;
  correct: number;
  answered: number;
  questions: number;
  score: number;
  missed: MissedQuestion[];
}

export type PlayState =
  | {
      phase: 'question';
      /** Position in this student's round, from 0. */
      i: number;
      questions: number;
      q: string;
      code?: string;
      options: string[];
      /** Seconds per question; 0 = no timer. */
      timer: number;
      /** Time left on this question, or null with no timer. */
      remainingMs: number | null;
    }
  | { phase: 'done'; ended: boolean; result: PlayResult };

export interface DashboardPlayer {
  id: number;
  name: string;
  /** Questions answered so far. */
  answered: number;
  questions: number;
  correct: number;
  timeouts: number;
  finished: boolean;
  allowRejoin: boolean;
}

export interface DashboardQuestion {
  key: string;
  q: string;
  answered: number;
  correct: number;
  timeouts: number;
}

export interface SessionInfo {
  code: string;
  quizId: string;
  title: string;
  topic: string;
  count: number;
  timer: number;
  status: SessionStatus;
  createdAt: number;
  endedAt: number | null;
}

export interface Dashboard {
  session: SessionInfo;
  players: DashboardPlayer[];
  questions: DashboardQuestion[];
}

export interface SessionSummary {
  code: string;
  title: string;
  status: SessionStatus;
  createdAt: number;
  players: number;
}

export interface ApiError {
  error: string;
}
