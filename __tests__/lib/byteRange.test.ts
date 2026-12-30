import { parseByteRange } from '@/lib/byteRange';

describe('parseByteRange', () => {
  it('is null without a Range header', () => {
    expect(parseByteRange(null, 1000)).toBeNull();
    expect(parseByteRange('', 1000)).toBeNull();
  });

  it('reads the three forms', () => {
    expect(parseByteRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 });
    expect(parseByteRange('bytes=500-', 1000)).toEqual({
      start: 500,
      end: 999,
    });
    expect(parseByteRange('bytes=-100', 1000)).toEqual({
      start: 900,
      end: 999,
    });
  });

  it('clamps the end to the file, and a suffix longer than the file to all of it', () => {
    expect(parseByteRange('bytes=900-5000', 1000)).toEqual({
      start: 900,
      end: 999,
    });
    expect(parseByteRange('bytes=-5000', 1000)).toEqual({ start: 0, end: 999 });
  });

  it('refuses what it cannot honour: past the end, backwards, empty, multi-range, another unit, junk', () => {
    for (const h of [
      'bytes=1000-',
      'bytes=2000-3000',
      'bytes=50-10',
      'bytes=-',
      'bytes=-0',
      'bytes=0-1,5-9',
      'items=0-1',
      'bytes=a-b',
      'bytes=0--1',
    ]) {
      expect(parseByteRange(h, 1000)).toBe('unsatisfiable');
    }
  });

  it('refuses every range of an empty file', () => {
    expect(parseByteRange('bytes=0-0', 0)).toBe('unsatisfiable');
  });
});
