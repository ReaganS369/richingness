import { describe, it, expect } from 'vitest';
import { parsePaise } from './currency.js';

describe('parsePaise', () => {
  it('accepts integer strings, safe integers and bigints', () => {
    expect(parsePaise('125000')).toBe(125000n);
    expect(parsePaise(' -1250 ')).toBe(-1250n);
    expect(parsePaise(0)).toBe(0n);
    expect(parsePaise(42n)).toBe(42n);
  });

  it('rejects anything that is not a whole number of paise', () => {
    for (const bad of ['12.5', '', 'abc', '1e3', 12.5, NaN, Infinity, null, undefined, {}, [], '9'.repeat(25)]) {
      expect(parsePaise(bad)).toBeNull();
    }
  });
});
