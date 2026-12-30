// HTTP Range parsing for the tile route (MZY-629). One range only: the PMTiles
// reader never asks for more, and a multipart answer would be code with no caller.

export type ByteRange = { start: number; end: number };

/**
 * `null` when the request has no Range header (serve the whole file);
 * 'unsatisfiable' when it has one we cannot or will not honour (answer 416);
 * otherwise the inclusive byte range, clamped to the file.
 *
 *   bytes=0-99     the first 100 bytes
 *   bytes=500-     from byte 500 to the end
 *   bytes=-100     the last 100 bytes
 */
export function parseByteRange(
  header: string | null,
  size: number,
): ByteRange | 'unsatisfiable' | null {
  if (header === null || header === '') return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || size <= 0) return 'unsatisfiable';
  const [, first = '', last = ''] = m;
  if (first === '' && last === '') return 'unsatisfiable';
  return first === ''
    ? suffixRange(Number(last), size)
    : boundedRange(Number(first), last, size);
}

/** `bytes=-n`: the last n bytes. */
function suffixRange(n: number, size: number): ByteRange | 'unsatisfiable' {
  if (n === 0) return 'unsatisfiable';
  return { start: Math.max(size - n, 0), end: size - 1 };
}

/** `bytes=a-b` or `bytes=a-`: from a to b (clamped to the file) or to the end. */
function boundedRange(
  start: number,
  last: string,
  size: number,
): ByteRange | 'unsatisfiable' {
  if (start >= size) return 'unsatisfiable';
  const end = last === '' ? size - 1 : Math.min(Number(last), size - 1);
  return end < start ? 'unsatisfiable' : { start, end };
}
