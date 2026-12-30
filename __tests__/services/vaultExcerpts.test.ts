import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { loadBookIndex } from '@/services/coachSources';
import {
  MAX_EXCERPTS,
  MAX_PER_PAGE,
  rankExcerpts,
  searchStems,
} from '@/services/vaultExcerpts';

// A fictional vault in a temp dir (the real one is private). Pages a-z are named so the
// alphabetical walk would reach the unsourced and single-term lines first (MZY-667).
let root: string;
const OLD = process.env.AGON_VAULT_PATH;
const cite = (n: number) =>
  `([Zz & Yy 2001](../../raw-input/books/zz-book/zz-book.pdf#page=${n}), p. ${n})`;
const page = (rel: string, lines: string[]) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), lines.join('\n'));
};

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'zz-rank-'));
  mkdirSync(path.join(root, 'wiki/entities/books'), { recursive: true });
  writeFileSync(
    path.join(root, 'wiki/entities/books/zz-book.md'),
    [
      '---',
      'title: "The Zz Book (Zz & Yy 2001)"',
      '---',
      '**PDF:** `zz-book.pdf`',
    ].join('\n'),
  );
  // Early alphabetical pages: many unsourced lines that mention "protein" and a filler word.
  for (const n of ['a1', 'a2', 'a3', 'a4', 'a5'])
    page(`wiki/topics/${n}.md`, [
      'Daily protein notes the athlete wrote down without any source.',
      'Daily habits and protein are mentioned here with no citation either.',
      'Daily protein again, nothing recorded about where it came from.',
    ]);
  // The sourced material lives late in the alphabet.
  page('wiki/topics/zz-protein-weight.md', [
    `Protein intake while losing weight is raised to protect muscle ${cite(4)}.`,
    `Protein alone is a single-term line, but it is cited ${cite(5)}.`,
    `Protein once more as a single-term line with a citation ${cite(6)}.`,
    `Protein a third single-term line with a citation of its own ${cite(7)}.`,
  ]);
  page('wiki/digests/zz-digest.md', [
    `Protein intake while losing weight, digest wording of the same claim ${cite(8)}.`,
  ]);
  // A rare term that only one late page has.
  page('wiki/topics/zz-creatine.md', [
    `Creatine loading is described for athletes in this chapter ${cite(9)}.`,
  ]);
  // A page whose lines have no inline citation but a Sources section.
  page('wiki/topics/zz-sleep.md', [
    'Sleep extension improves recovery for tired athletes, a claim with no inline source.',
    '## Sources',
    cite(12),
    '**Source entities:** [[zz-book]]',
  ]);
  process.env.AGON_VAULT_PATH = root;
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  if (OLD === undefined) delete process.env.AGON_VAULT_PATH;
  else process.env.AGON_VAULT_PATH = OLD;
});

const run = async (terms: string[], strict = true) =>
  rankExcerpts(terms, await loadBookIndex(), strict);

describe('rankExcerpts', () => {
  it('ranks a line with several question terms above lines with one', async () => {
    const got = await run(['protein', 'intake', 'weight']);
    expect(got[0]!.text).toContain('Protein intake while losing weight');
    expect(got[0]!.page).toBe('wiki/topics/zz-protein-weight.md');
  });

  it('prefers a topic page to a digest when the lines match equally', async () => {
    const got = await run(['protein', 'intake', 'weight']);
    const topic = got.findIndex((e) => e.page.startsWith('wiki/topics/'));
    const digest = got.findIndex((e) => e.page.startsWith('wiki/digests/'));
    expect(topic).toBeGreaterThanOrEqual(0);
    expect(digest).toBeGreaterThan(topic);
  });

  it('gives a late, rare term a slot even when an early term has plenty of lines', async () => {
    const got = await run(['protein', 'creatine']);
    expect(got.some((e) => e.text.includes('Creatine loading'))).toBe(true);
  });

  it('in strict mode returns sourced lines even when the first alphabetical matches are unsourced', async () => {
    const got = await run(['protein']);
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((e) => (e.sources ?? []).length > 0)).toBe(true);
    expect(got.some((e) => e.page.startsWith('wiki/topics/a'))).toBe(false);
  });

  it('keeps an unsourced line (with an empty list) when not strict', async () => {
    const got = await run(['protein'], false);
    expect(got.some((e) => (e.sources ?? []).length === 0)).toBe(true);
  });

  it('uses the works of a page Sources section for a line with no citation of its own, without pages', async () => {
    const got = await run(['sleep', 'extension']);
    expect(got).toHaveLength(1);
    expect(got[0]!.sources).toMatchObject([{ work: 'zz-book', pages: [] }]);
  });

  it('takes at most MAX_PER_PAGE lines from one page and MAX_EXCERPTS in all', async () => {
    const got = await run(['protein'], false);
    expect(got.length).toBeLessThanOrEqual(MAX_EXCERPTS);
    const perPage = new Map<string, number>();
    for (const e of got) perPage.set(e.page, (perPage.get(e.page) ?? 0) + 1);
    expect(Math.max(...perPage.values())).toBeLessThanOrEqual(MAX_PER_PAGE);
    expect(
      got.filter((e) => e.page === 'wiki/topics/zz-protein-weight.md'),
    ).toHaveLength(MAX_PER_PAGE);
  });

  it('is deterministic: the same terms give the same excerpts in the same order', async () => {
    const a = await run(['protein', 'weight', 'athletes']);
    const b = await run(['protein', 'weight', 'athletes']);
    expect(b).toEqual(a);
  });

  it('matches the plural of a term and ignores a question with no usable term', async () => {
    expect(
      (await run(['athletes'])).some((e) => e.text.includes('Creatine')),
    ).toBe(true);
    expect(await run([])).toEqual([]);
    expect(await run(['qqzzxx'])).toEqual([]);
  });
});

describe('searchStems', () => {
  it('strips a plural s, keeps double s and short words, and removes duplicates', () => {
    expect(searchStems(['Athletes', 'athlete', 'glass', 'abs'])).toEqual([
      'athlete',
      'glass',
      'abs',
    ]);
  });
});
