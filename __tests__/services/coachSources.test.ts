import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { defaultLoaders } from '@/services/ask';
import { loadBookIndex, sourcesFor } from '@/services/coachSources';

// A fictional vault in a temp dir (the real one is private): one book page and two wiki
// pages, one with an inline citation and one without (MZY-667).
let root: string;
const OLD = process.env.AGON_VAULT_PATH;

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'zz-vault-'));
  mkdirSync(path.join(root, 'wiki/entities/books'), { recursive: true });
  mkdirSync(path.join(root, 'wiki/topics'), { recursive: true });
  writeFileSync(
    path.join(root, 'wiki/entities/books/zz-book.md'),
    [
      '---',
      'title: "The Zz Book of Pacing (Zz & Yy 2001)"',
      '---',
      '**Source file:** `../../../raw-input/books/zz-book/zz-book.pdf`',
      'The Zz Book covers pacing zebras in detail for every reader.',
    ].join('\n'),
  );
  writeFileSync(
    path.join(root, 'wiki/topics/pacing.md'),
    [
      'Zebra pacing rests on a cited rule of thumb ([Zz & Yy 2001](../../raw-input/books/zz-book/zz-book.pdf#page=41), pp. 12-14).',
      'Zebra pacing is also something the athlete once wrote down without a source.',
    ].join('\n'),
  );
  writeFileSync(
    path.join(root, 'wiki/topics/llama-care.md'),
    [
      'Llama care rests on a claim that has no inline citation of its own.',
      '## Sources',
      '([Zz & Yy 2001](../../raw-input/books/zz-book/zz-book.pdf#page=9), pp. 3-4)',
      '**Source entities:** [[zz-book]]',
    ].join('\n'),
  );
  process.env.AGON_VAULT_PATH = root;
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  if (OLD === undefined) delete process.env.AGON_VAULT_PATH;
  else process.env.AGON_VAULT_PATH = OLD;
});

describe('loadBookIndex and sourcesFor', () => {
  it('names an inline citation by the book title from its metadata page', async () => {
    const index = await loadBookIndex();
    const line = (await defaultLoaders.vault(['rule of thumb']))[0]!;
    expect(line.sources).toEqual([
      {
        work: 'zz-book',
        authors: 'Zz & Yy',
        year: 2001,
        title: 'The Zz Book of Pacing',
        edition: null,
        pages: ['12-14'],
      },
    ]);
    expect(index.byWork.get('zz-book')?.title).toBe('The Zz Book of Pacing');
  });

  it('gives a line on a book page that book, and a plain line nothing', async () => {
    const index = await loadBookIndex();
    expect(
      sourcesFor(
        'wiki/entities/books/zz-book.md',
        'The Zz Book covers pacing zebras.',
        index,
      ),
    ).toMatchObject([{ work: 'zz-book', pages: [] }]);
    expect(
      sourcesFor('wiki/topics/pacing.md', 'No citation here.', index),
    ).toEqual([]);
  });
});

describe('a line with no inline citation', () => {
  it("falls back to the works of its page's Sources section, without pages", async () => {
    const got = await defaultLoaders.vault(['llama care'], {
      requireSource: true,
    });
    expect(got).toHaveLength(1);
    expect(got[0]!.sources).toEqual([
      {
        work: 'zz-book',
        authors: 'Zz & Yy',
        year: 2001,
        title: 'The Zz Book of Pacing',
        edition: null,
        pages: [],
      },
    ]);
  });
});

describe('the vault loader with requireSource', () => {
  it('returns every matching line by default, with an empty source list on the plain one', async () => {
    const all = await defaultLoaders.vault(['zebra pacing']);
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect(all.some((e) => (e.sources ?? []).length === 0)).toBe(true);
  });

  it('skips a line with no recorded source (strict), so it cannot use up a slot', async () => {
    const got = await defaultLoaders.vault(['zebra pacing'], {
      requireSource: true,
    });
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((e) => (e.sources ?? []).length > 0)).toBe(true);
    expect(got.map((e) => e.text).join(' ')).not.toContain('once wrote');
  });
});
