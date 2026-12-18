/** Class quiz results are kept for 30 days. */
export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** Delete sessions older than 30 days, with their players and answers. Returns how many sessions were deleted. */
export async function deleteOldSessions(db: D1Database, now: number): Promise<number> {
  const cutoff = now - RETENTION_MS;
  const old = 'SELECT id FROM sessions WHERE created_at < ?1';
  const results = await db.batch([
    db.prepare(`DELETE FROM answers WHERE player_id IN (SELECT id FROM players WHERE session_id IN (${old}))`).bind(cutoff),
    db.prepare(`DELETE FROM players WHERE session_id IN (${old})`).bind(cutoff),
    db.prepare('DELETE FROM sessions WHERE created_at < ?1').bind(cutoff),
  ]);
  return results[2]?.meta.changes ?? 0;
}
