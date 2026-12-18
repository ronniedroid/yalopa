import { describe, expect, it } from 'vitest';
import { cleanName, csv, csvCell, nameKey, questionKey } from '../../src/server/text';

describe('names', () => {
  it('tidies spaces and control characters', () => {
    expect(cleanName('  Sara   Ali ')).toBe('Sara Ali');
    expect(cleanName('Sa\u0000ra\n')).toBe('Sara');
  });
  it('rejects empty, too long or non-text names', () => {
    expect(cleanName('   ')).toBeNull();
    expect(cleanName('x'.repeat(41))).toBeNull();
    expect(cleanName('x'.repeat(40))).toBe('x'.repeat(40));
    expect(cleanName(42)).toBeNull();
    expect(cleanName(undefined)).toBeNull();
  });
  it('treats names that differ only in case as the same', () => {
    expect(nameKey('Sara')).toBe(nameKey('SARA'));
  });
});

describe('questionKey', () => {
  it('is stable, and differs by text or code', () => {
    expect(questionKey('What is x?')).toBe(questionKey('What is x?'));
    expect(questionKey('What is x?')).not.toBe(questionKey('What is y?'));
    expect(questionKey('Output?', 'cout << 1;')).not.toBe(questionKey('Output?', 'cout << 2;'));
    expect(questionKey('Q')).toMatch(/^[0-9a-z]+$/);
  });
});

describe('CSV', () => {
  it('quotes commas, quotes and new lines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(5)).toBe('5');
    expect(csvCell(null)).toBe('');
  });
  it('defuses spreadsheet formulas in names', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('@sum')).toBe("'@sum");
  });
  it('joins rows with CRLF', () => {
    expect(csv([['a', 1], ['b', 2]])).toBe('a,1\r\nb,2\r\n');
  });
});
