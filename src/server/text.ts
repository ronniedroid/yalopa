/** Text helpers shared by the server and its tests. */

export const MAX_NAME_LENGTH = 40;

/** Tidy a typed name: trim, collapse spaces, drop control characters. Returns null if it is empty or too long. */
export function cleanName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const name = input.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (!name || [...name].length > MAX_NAME_LENGTH) return null;
  return name;
}

/** Key used to stop two players in one session having the same name ("Sara" and "sara "). */
export function nameKey(name: string): string {
  return name.normalize('NFKC').toLocaleLowerCase();
}

/**
 * A short, stable key for a question (its text and code), so answers from
 * different players to the same question can be counted together.
 * FNV-1a, 64-bit. Not for security.
 */
export function questionKey(q: string, code?: string): string {
  let h = 0xcbf29ce484222325n;
  for (const ch of `${q}\n${code ?? ''}`) {
    h ^= BigInt(ch.codePointAt(0)!);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(36);
}

/** One CSV cell. Quotes when needed, and defuses spreadsheet formulas (=, +, -, @ at the start). */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
