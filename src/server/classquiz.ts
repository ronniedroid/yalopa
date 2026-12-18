/**
 * Class quizzes: sessions, players and answers in D1.
 *
 * The correct answers stay on the server. A student's phone gets one question
 * at a time, without the answer, and the server marks each answer. With a
 * timer, the clock starts when the server first sends the question.
 */
import type { Dashboard, DashboardPlayer, DashboardQuestion, MissedQuestion, PlayResult, PlayState, PublicSession, SessionInfo, SessionStatus, SessionSummary } from '../lib/api';
import { ALL, SOLO_POINTS, TIMER_CHOICES, buildRound, pool, type RoundQuestion } from '../lib/game';
import type { Quiz } from '../lib/schema';
import { RETENTION_MS } from './cleanup';
import { newJoinCode, newPlayerToken, sha256 } from './security';
import { cleanName, nameKey, questionKey } from './text';

/** Extra time allowed for a slow connection after a question's timer runs out. */
export const GRACE_MS = 2000;
/** Most players one session accepts (stops a prank from filling it). */
export const MAX_PLAYERS = 300;

export interface SessionRow {
  id: number;
  code: string;
  quiz_id: string;
  quiz_title: string;
  topic: string;
  count: number;
  timer: number;
  status: SessionStatus;
  created_at: number;
  ended_at: number | null;
}

interface PlayerRow {
  id: number;
  session_id: number;
  name: string;
  progress: number;
  served_at: number | null;
  finished_at: number | null;
  round: string;
}

/** A question as stored for one player: shuffled, with its answer and a key shared across players. */
type StoredQuestion = RoundQuestion & { k: string };

export class ApiFailure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const isUniqueError = (e: unknown) => /UNIQUE constraint failed|SQLITE_CONSTRAINT/i.test(String((e as Error)?.message ?? e));

export function topicLabel(quiz: Pick<Quiz, 'topics'> | null, topic: string): string {
  return topic === ALL ? 'All topics' : quiz?.topics[topic] ?? topic;
}

function sessionInfo(s: SessionRow, quiz: Quiz | null): SessionInfo {
  return {
    code: s.code,
    quizId: s.quiz_id,
    title: s.quiz_title,
    topic: topicLabel(quiz, s.topic),
    count: s.count,
    timer: s.timer,
    status: s.status,
    createdAt: s.created_at,
    endedAt: s.ended_at,
  };
}

// ---------------------------------------------------------------- teacher

export interface NewSession {
  quizId: string;
  topic: string;
  count: number;
  timer: number;
}

export function validateNewSession(body: unknown, quiz: Quiz | null): NewSession {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!quiz) throw new ApiFailure(404, 'There is no review with that name.');
  const topic = typeof b.topic === 'string' ? b.topic : ALL;
  if (topic !== ALL && !(topic in quiz.topics)) throw new ApiFailure(400, 'Unknown topic.');
  const count = Number(b.count ?? 0);
  if (!Number.isInteger(count) || count < 0 || count > 500) throw new ApiFailure(400, 'The number of questions is not valid.');
  const timer = Number(b.timer ?? 0);
  if (!(TIMER_CHOICES as readonly number[]).includes(timer)) throw new ApiFailure(400, 'The timer is not valid.');
  if (pool(quiz, topic).length === 0) throw new ApiFailure(400, 'That topic has no questions.');
  return { quizId: String(b.quizId), topic, count, timer };
}

export async function createSession(db: D1Database, s: NewSession, quiz: Quiz, now: number): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = newJoinCode();
    try {
      await db
        .prepare('INSERT INTO sessions (code, quiz_id, quiz_title, topic, count, timer, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
        .bind(code, s.quizId, quiz.title, s.topic, s.count, s.timer, now)
        .run();
      return code;
    } catch (e) {
      if (!isUniqueError(e)) throw e;
    }
  }
  throw new ApiFailure(503, 'Could not find a free join code. Try again.');
}

export async function getSession(db: D1Database, code: string): Promise<SessionRow | null> {
  return db.prepare('SELECT * FROM sessions WHERE code = ?1').bind(code).first<SessionRow>();
}

export async function requireSession(db: D1Database, code: string, now: number): Promise<SessionRow> {
  const s = await getSession(db, code);
  // Sessions past the 30 days are treated as gone even before the daily clean-up runs.
  if (!s || s.created_at < now - RETENTION_MS) throw new ApiFailure(404, 'There is no quiz with that code.');
  return s;
}

export async function listSessions(db: D1Database, now: number): Promise<SessionSummary[]> {
  const { results } = await db
    .prepare(
      `SELECT s.code, s.quiz_title, s.status, s.created_at, (SELECT count(*) FROM players p WHERE p.session_id = s.id) AS players
       FROM sessions s WHERE s.created_at >= ?1 ORDER BY s.created_at DESC LIMIT 200`,
    )
    .bind(now - RETENTION_MS)
    .all<{ code: string; quiz_title: string; status: SessionStatus; created_at: number; players: number }>();
  return results.map((r) => ({ code: r.code, title: r.quiz_title, status: r.status, createdAt: r.created_at, players: r.players }));
}

export async function endSession(db: D1Database, s: SessionRow, now: number): Promise<void> {
  await db.prepare("UPDATE sessions SET status = 'ended', ended_at = ?2 WHERE id = ?1 AND status = 'open'").bind(s.id, now).run();
}

export async function deleteSession(db: D1Database, s: SessionRow): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM answers WHERE player_id IN (SELECT id FROM players WHERE session_id = ?1)').bind(s.id),
    db.prepare('DELETE FROM players WHERE session_id = ?1').bind(s.id),
    db.prepare('DELETE FROM sessions WHERE id = ?1').bind(s.id),
  ]);
}

export async function allowRejoin(db: D1Database, s: SessionRow, playerId: number): Promise<void> {
  const r = await db.prepare('UPDATE players SET allow_rejoin = 1 WHERE id = ?1 AND session_id = ?2').bind(playerId, s.id).run();
  if (!r.meta.changes) throw new ApiFailure(404, 'No such player.');
}

export async function removePlayer(db: D1Database, s: SessionRow, playerId: number): Promise<void> {
  const [, r] = await db.batch([
    db.prepare('DELETE FROM answers WHERE player_id = (SELECT id FROM players WHERE id = ?1 AND session_id = ?2)').bind(playerId, s.id),
    db.prepare('DELETE FROM players WHERE id = ?1 AND session_id = ?2').bind(playerId, s.id),
  ]);
  if (!r?.meta.changes) throw new ApiFailure(404, 'No such player.');
}

export async function dashboard(db: D1Database, s: SessionRow, quiz: Quiz | null): Promise<Dashboard> {
  const [players, stats] = await db.batch<any>([
    db
      .prepare(
        `SELECT p.id, p.name, p.progress, p.finished_at, p.allow_rejoin, json_array_length(p.round) AS questions,
                (SELECT count(*) FROM answers a WHERE a.player_id = p.id AND a.correct = 1) AS correct,
                (SELECT count(*) FROM answers a WHERE a.player_id = p.id AND a.picked = -1) AS timeouts
         FROM players p WHERE p.session_id = ?1 ORDER BY p.name COLLATE NOCASE`,
      )
      .bind(s.id),
    db
      .prepare(
        `SELECT a.qkey, count(*) AS answered, sum(a.correct) AS correct, sum(a.picked = -1) AS timeouts
         FROM answers a JOIN players p ON p.id = a.player_id WHERE p.session_id = ?1 GROUP BY a.qkey`,
      )
      .bind(s.id),
  ]);

  // Question text: from the quiz file, or from a stored round if the file has changed since.
  const text = new Map<string, string>();
  for (const q of quiz?.questions ?? []) text.set(questionKey(q.q, q.code), q.q);
  const missing = stats!.results.filter((r: any) => !text.has(r.qkey));
  if (missing.length) {
    const { results } = await db.prepare('SELECT round FROM players WHERE session_id = ?1').bind(s.id).all<{ round: string }>();
    for (const r of results) for (const q of JSON.parse(r.round) as StoredQuestion[]) if (!text.has(q.k)) text.set(q.k, q.q);
  }

  const playerList: DashboardPlayer[] = players!.results.map((p: any) => ({
    id: p.id,
    name: p.name,
    answered: p.progress,
    questions: p.questions,
    correct: p.correct,
    timeouts: p.timeouts,
    finished: p.finished_at !== null,
    allowRejoin: p.allow_rejoin === 1,
  }));
  const questions: DashboardQuestion[] = stats!.results
    .map((r: any) => ({ key: r.qkey, q: text.get(r.qkey) ?? '(question no longer in the quiz file)', answered: r.answered, correct: r.correct, timeouts: r.timeouts }))
    // Hardest first: lowest share correct, then most answered.
    .sort((a: DashboardQuestion, b: DashboardQuestion) => a.correct / a.answered - b.correct / b.answered || b.answered - a.answered);
  return { session: sessionInfo(s, quiz), players: playerList, questions };
}

export function resultsCsvRows(d: Dashboard): unknown[][] {
  const header = ['Name', 'Correct', 'Answered', 'Questions', 'Score', 'Percent', 'Timed out', 'Finished'];
  const rows = d.players.map((p) => [
    p.name,
    p.correct,
    p.answered,
    p.questions,
    p.correct * SOLO_POINTS,
    p.questions ? Math.round((p.correct / p.questions) * 100) : 0,
    p.timeouts,
    p.finished ? 'yes' : 'no',
  ]);
  return [header, ...rows];
}

// ---------------------------------------------------------------- students

export function publicSession(s: SessionRow, quiz: Quiz | null): PublicSession {
  const size = quiz ? pool(quiz, s.topic).length : s.count;
  return {
    code: s.code,
    title: s.quiz_title,
    ...(quiz?.subtitle ? { subtitle: quiz.subtitle } : {}),
    questions: s.count > 0 ? Math.min(s.count, size) : size,
    timer: s.timer,
    topic: topicLabel(quiz, s.topic),
    status: s.status,
  };
}

/** Join a session. Returns the player's secret token. */
export async function join(db: D1Database, s: SessionRow, quiz: Quiz | null, rawName: unknown, now: number): Promise<string> {
  if (s.status !== 'open') throw new ApiFailure(410, 'This quiz has ended.');
  if (!quiz) throw new ApiFailure(410, 'This quiz is no longer available.');
  const name = cleanName(rawName);
  if (!name) throw new ApiFailure(400, 'Type your name (up to 40 characters).');
  const key = nameKey(name);
  const token = newPlayerToken();
  const tokenHash = await sha256(token);

  const existing = await db
    .prepare('SELECT id, allow_rejoin FROM players WHERE session_id = ?1 AND name_key = ?2')
    .bind(s.id, key)
    .first<{ id: number; allow_rejoin: number }>();
  if (existing) {
    if (!existing.allow_rejoin) {
      throw new ApiFailure(409, 'Someone with that name has already joined. If it is you on another device, ask your teacher to let you rejoin.');
    }
    // Rejoin from a new device: keep the progress, replace the token.
    await db.prepare('UPDATE players SET token_hash = ?2, allow_rejoin = 0 WHERE id = ?1').bind(existing.id, tokenHash).run();
    return token;
  }

  const count = await db.prepare('SELECT count(*) AS n FROM players WHERE session_id = ?1').bind(s.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_PLAYERS) throw new ApiFailure(409, 'This quiz is full.');

  const round: StoredQuestion[] = buildRound(quiz, { topic: s.topic, count: s.count }).map((q) => ({ ...q, k: questionKey(q.q, q.code) }));
  try {
    await db
      .prepare('INSERT INTO players (session_id, name, name_key, token_hash, round, joined_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(s.id, name, key, tokenHash, JSON.stringify(round), now)
      .run();
  } catch (e) {
    if (isUniqueError(e)) throw new ApiFailure(409, 'Someone with that name has already joined. If it is you on another device, ask your teacher to let you rejoin.');
    throw e;
  }
  return token;
}

export async function playerByToken(db: D1Database, s: SessionRow, token: string | null): Promise<PlayerRow> {
  if (!token) throw new ApiFailure(401, 'Join the quiz first.');
  const p = await db
    .prepare('SELECT id, session_id, name, progress, served_at, finished_at, round FROM players WHERE session_id = ?1 AND token_hash = ?2')
    .bind(s.id, await sha256(token))
    .first<PlayerRow>();
  if (!p) throw new ApiFailure(401, 'Join the quiz first.');
  return p;
}

async function reload(db: D1Database, p: PlayerRow): Promise<PlayerRow> {
  const fresh = await db
    .prepare('SELECT id, session_id, name, progress, served_at, finished_at, round FROM players WHERE id = ?1')
    .bind(p.id)
    .first<PlayerRow>();
  if (!fresh) throw new ApiFailure(401, 'You were removed from this quiz.');
  return fresh;
}

const expired = (s: SessionRow, p: PlayerRow, now: number) =>
  s.timer > 0 && p.served_at !== null && now > p.served_at + s.timer * 1000 + GRACE_MS;

/** Save one answer and move the player on. Returns false if that question was already answered. */
async function record(db: D1Database, p: PlayerRow, round: StoredQuestion[], picked: number, now: number): Promise<boolean> {
  const idx = p.progress;
  const q = round[idx]!;
  const last = idx + 1 >= round.length;
  try {
    // One transaction: the primary key on (player_id, idx) rejects a second answer to the same question.
    await db.batch([
      db
        .prepare('INSERT INTO answers (player_id, idx, qkey, picked, correct, answered_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
        .bind(p.id, idx, q.k, picked, picked === q.answer ? 1 : 0, now),
      db
        .prepare('UPDATE players SET progress = progress + 1, served_at = NULL, finished_at = ?3 WHERE id = ?1 AND progress = ?2')
        .bind(p.id, idx, last ? now : null),
    ]);
    return true;
  } catch (e) {
    if (isUniqueError(e)) return false;
    throw e;
  }
}

/** Where the player is now: the next question (starting its timer), or their results. */
export async function playState(db: D1Database, s: SessionRow, player: PlayerRow, now: number): Promise<PlayState> {
  let p = player;
  const round = JSON.parse(p.round) as StoredQuestion[];

  // A question whose time ran out while the phone was away counts as wrong.
  if (s.status === 'open' && p.progress < round.length && expired(s, p, now)) {
    await record(db, p, round, -1, now);
    p = await reload(db, p);
  }

  if (s.status !== 'open' || p.progress >= round.length) {
    return { phase: 'done', ended: s.status !== 'open', result: await result(db, p, round) };
  }

  if (p.served_at === null) {
    await db.prepare('UPDATE players SET served_at = ?2 WHERE id = ?1 AND progress = ?3 AND served_at IS NULL').bind(p.id, now, p.progress).run();
    p = await reload(db, p);
  }

  const q = round[p.progress]!;
  return {
    phase: 'question',
    i: p.progress,
    questions: round.length,
    q: q.q,
    ...(q.code ? { code: q.code } : {}),
    options: q.options,
    timer: s.timer,
    remainingMs: s.timer ? Math.max(0, p.served_at! + s.timer * 1000 - now) : null,
  };
}

export async function answer(db: D1Database, s: SessionRow, player: PlayerRow, body: unknown, now: number): Promise<PlayState> {
  const b = (body ?? {}) as Record<string, unknown>;
  const i = b.i;
  const choice = b.choice;
  if (s.status !== 'open') return playState(db, s, player, now);
  const round = JSON.parse(player.round) as StoredQuestion[];
  if (!Number.isInteger(i) || !Number.isInteger(choice)) throw new ApiFailure(400, 'Bad answer.');
  // Answering a question that isn't the current one (a double tap, or a retry after a lost reply): just resync.
  if (i !== player.progress || player.served_at === null || player.progress >= round.length) return playState(db, s, player, now);
  const q = round[player.progress]!;
  if ((choice as number) < -1 || (choice as number) >= q.options.length) throw new ApiFailure(400, 'Bad answer.');
  const late = expired(s, player, now);
  await record(db, player, round, late ? -1 : (choice as number), now);
  return playState(db, s, await reload(db, player), now);
}

async function result(db: D1Database, p: PlayerRow, round: StoredQuestion[]): Promise<PlayResult> {
  const { results } = await db
    .prepare('SELECT idx, picked, correct FROM answers WHERE player_id = ?1')
    .bind(p.id)
    .all<{ idx: number; picked: number; correct: number }>();
  const byIdx = new Map(results.map((r) => [r.idx, r]));
  const correct = results.filter((r) => r.correct).length;
  const missed: MissedQuestion[] = round
    .map((q, idx) => ({ q, a: byIdx.get(idx) }))
    .filter(({ a }) => !a?.correct)
    .map(({ q, a }) => ({
      q: q.q,
      ...(q.code ? { code: q.code } : {}),
      options: q.options,
      answer: q.answer,
      picked: a ? a.picked : null,
      explain: q.explain,
    }));
  return { name: p.name, correct, answered: results.length, questions: round.length, score: correct * SOLO_POINTS, missed };
}
