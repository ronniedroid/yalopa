import { describe, expect, it } from 'vitest';
import {
  CODE_ALPHABET, CODE_LENGTH, cleanJoinCode, newJoinCode, newPlayerToken, readCookie, safeEqual, sha256, signTeacherSession, teacherCookie, verifyTeacherSession,
} from '../../src/server/security';

const PW = 'a-long-enough-password';

describe('teacher session cookie', () => {
  it('verifies a cookie it signed', async () => {
    const v = await signTeacherSession(PW, 2_000_000_000_000);
    expect(await verifyTeacherSession(PW, v, 1_900_000_000_000)).toBe(true);
  });
  it('rejects an expired cookie', async () => {
    const v = await signTeacherSession(PW, 1_000_000_000_000);
    expect(await verifyTeacherSession(PW, v, 1_000_000_000_001)).toBe(false);
  });
  it('rejects a changed expiry or signature', async () => {
    const v = await signTeacherSession(PW, 2_000_000_000_000);
    const [, sig] = v.split('.');
    expect(await verifyTeacherSession(PW, `2999999999999.${sig}`, 1)).toBe(false);
    expect(await verifyTeacherSession(PW, `${v.slice(0, -1)}${v.endsWith('A') ? 'B' : 'A'}`, 1)).toBe(false);
  });
  it('stops working when the password changes', async () => {
    const v = await signTeacherSession(PW, 2_000_000_000_000);
    expect(await verifyTeacherSession('another-long-password', v, 1)).toBe(false);
  });
  it('rejects junk and missing values', async () => {
    for (const v of [undefined, '', 'abc', '123.abc', '1999999999999.', 'x.y.z']) expect(await verifyTeacherSession(PW, v, 1)).toBe(false);
    expect(await verifyTeacherSession('', await signTeacherSession('', 2_000_000_000_000), 1)).toBe(false);
  });
  it('sets HttpOnly, SameSite=Strict and, over https, Secure', () => {
    expect(teacherCookie('v', 60, true)).toBe('rg_teacher=v; Path=/; HttpOnly; SameSite=Strict; Max-Age=60; Secure');
    expect(teacherCookie('v', 60, false)).not.toContain('Secure');
  });
});

describe('helpers', () => {
  it('safeEqual compares exactly', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual('', '')).toBe(true);
  });
  it('reads a cookie by name', () => {
    expect(readCookie('a=1; rg_teacher=xyz; b=2', 'rg_teacher')).toBe('xyz');
    expect(readCookie('xrg_teacher=1', 'rg_teacher')).toBeUndefined();
    expect(readCookie(null, 'rg_teacher')).toBeUndefined();
  });
  it('hashes with SHA-256', async () => {
    expect(await sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('join codes and tokens', () => {
  it('makes codes from the unambiguous alphabet', () => {
    for (let i = 0; i < 500; i++) {
      const c = newJoinCode();
      expect(c).toHaveLength(CODE_LENGTH);
      expect([...c].every((ch) => CODE_ALPHABET.includes(ch))).toBe(true);
    }
    expect(CODE_ALPHABET).not.toMatch(/[01OIL]/);
  });
  it('cleans typed codes', () => {
    expect(cleanJoinCode(' k7qf ')).toBe('K7QF');
    expect(cleanJoinCode('K7 QF')).toBe('K7QF');
    expect(cleanJoinCode('K0QF')).toBeNull(); // zero is not used
    expect(cleanJoinCode('K7Q')).toBeNull();
    expect(cleanJoinCode('K7QFX')).toBeNull();
  });
  it('makes long, unique player tokens', () => {
    const tokens = new Set(Array.from({ length: 200 }, newPlayerToken));
    expect(tokens.size).toBe(200);
    for (const t of tokens) expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});
