import { promises as fs } from 'fs';
import path from 'path';
import type { VaultExcerpt } from '@/lib/ask';
import { parseSourcesSection, type CoachSource } from '@/lib/coachSources';
import { sourcesFor, type BookIndex } from '@/services/coachSources';
import { vaultRoot, walk } from '@/services/mcp/vault';

// Which lines of the wiki go to the model (MZY-667 phone QA). The old search took the first
// N matching lines of each term in file order, so a basic question could be left with one
// sourced line, and an early filler word ate the slots. Now every curated page is scanned
// once per question, every line is scored, and the best few are taken:
//  - a line scores the summed rarity (idf) of the DISTINCT question terms it contains, so
//    two real terms beat one, and a word that is in half the vault ("daily") counts for little;
//  - a topic page beats a digest, and a line that carries its own citation beats one that
//    only inherits its page's Sources, as a tie-break-sized bonus, never over a term;
//  - in strict mode a line with no recorded source is dropped BEFORE anything is capped;
//  - each term then gets its best line first when that line also contains another term (so a
//    filler word cannot buy a slot with a line that says nothing about the topic), the rest go
//    by score; lines that hold one term only are capped per term so no single word takes all
//    the slots; at most MAX_PER_PAGE lines from one page and MAX_EXCERPTS in all.
// Order is fully deterministic (score, then page, then line number).

export const MAX_EXCERPTS = 8;
export const MAX_PER_PAGE = 2;
/** Lines that contain only one term: at most this many for any one term. */
const MAX_SINGLE_TERM = MAX_EXCERPTS - 3;
const MIN_LINE_CHARS = 25;
const TOPIC_BONUS = 0.6;
const INLINE_BONUS = 0.4;
const READ_CONCURRENCY = 16;
/** Memory bound: past this many candidate lines only the best are kept. */
const MAX_CANDIDATES = 4000;
const KEEP_CANDIDATES = 600;

interface Candidate {
  page: string;
  line: number;
  text: string;
  /** Indexes of the terms this line contains. */
  hits: number[];
  sources: CoachSource[];
  inline: boolean;
  score: number;
}

/** "athletes" -> "athlete", so the plural of a term still matches; lowercase, distinct. */
export function searchStems(terms: string[]): string[] {
  const stems = terms.map((t) => {
    const w = t.toLowerCase();
    return w.length > 4 && w.endsWith('s') && !w.endsWith('ss')
      ? w.slice(0, -1)
      : w;
  });
  return [...new Set(stems)];
}

const pageBonus = (page: string): number =>
  page.startsWith('wiki/topics/') ? TOPIC_BONUS : 0;

const byRank = (a: Candidate, b: Candidate): number =>
  b.score - a.score ||
  (a.page < b.page ? -1 : a.page > b.page ? 1 : 0) ||
  a.line - b.line;

/** Pure: pick up to MAX_EXCERPTS from scored candidates: each term's best line first, then by score. */
export function selectBest(
  cands: Candidate[],
  termOrder: number[],
): Candidate[] {
  const sorted = [...cands].sort(byRank);
  const taken: Candidate[] = [];
  const perPage = new Map<string, number>();
  const take = (c: Candidate): void => {
    taken.push(c);
    perPage.set(c.page, (perPage.get(c.page) ?? 0) + 1);
  };
  const singles = (t: number): number =>
    taken.filter((c) => c.hits.length === 1 && c.hits[0] === t).length;
  const free = (c: Candidate): boolean =>
    !taken.includes(c) &&
    (perPage.get(c.page) ?? 0) < MAX_PER_PAGE &&
    (c.hits.length > 1 || singles(c.hits[0]!) < MAX_SINGLE_TERM);
  for (const t of termOrder) {
    if (taken.length >= MAX_EXCERPTS) break;
    const best = sorted.find(
      (c) => c.hits.length > 1 && c.hits.includes(t) && free(c),
    );
    if (best) take(best);
  }
  for (const c of sorted) {
    if (taken.length >= MAX_EXCERPTS) break;
    if (free(c)) take(c);
  }
  return taken.sort(byRank);
}

interface ScanState {
  df: number[];
  lines: number;
  cands: Candidate[];
}

function scanPage(
  page: string,
  md: string,
  stems: string[],
  books: BookIndex,
  requireSource: boolean,
  st: ScanState,
): void {
  const lines = md.split('\n');
  let fromPage: CoachSource[] | null = null;
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i]!.trim();
    if (text.length < MIN_LINE_CHARS) continue;
    st.lines++;
    const low = text.toLowerCase();
    const hits: number[] = [];
    stems.forEach((s, ti) => {
      if (low.includes(s)) {
        hits.push(ti);
        st.df[ti]!++;
      }
    });
    if (hits.length === 0) continue;
    fromPage ??= parseSourcesSection(md, books.byWork, (n) =>
      books.byLink.get(n),
    );
    const sources = sourcesFor(page, text, books, fromPage);
    if (requireSource && sources.length === 0) continue; // before any cap
    const inline = /\]\([^)]*\.pdf/i.test(text);
    st.cands.push({ page, line: i + 1, text, hits, sources, inline, score: 0 });
    if (st.cands.length > MAX_CANDIDATES) trim(st);
  }
}

/** Keep the best KEEP_CANDIDATES by hit count so far (scores need the final idf). */
function trim(st: ScanState): void {
  st.cands.sort(
    (a, b) =>
      b.hits.length - a.hits.length ||
      Number(b.inline) - Number(a.inline) ||
      byRank(a, b),
  );
  st.cands.length = KEEP_CANDIDATES;
}

export async function rankExcerpts(
  terms: string[],
  books: BookIndex,
  requireSource: boolean,
): Promise<VaultExcerpt[]> {
  const stems = searchStems(terms);
  if (stems.length === 0) return [];
  const root = vaultRoot();
  const pages = (await walk(path.join(root, 'wiki'), root)).sort();
  const st: ScanState = { df: stems.map(() => 0), lines: 0, cands: [] };
  for (let i = 0; i < pages.length; i += READ_CONCURRENCY) {
    const batch = pages.slice(i, i + READ_CONCURRENCY);
    const texts = await Promise.all(
      batch.map((p) => fs.readFile(path.join(root, p), 'utf8')),
    );
    batch.forEach((p, k) =>
      scanPage(p, texts[k]!, stems, books, requireSource, st),
    );
  }
  const idf = st.df.map((d) => Math.log((st.lines + 1) / (d + 1)));
  for (const c of st.cands)
    c.score =
      c.hits.reduce((sum, t) => sum + idf[t]!, 0) +
      pageBonus(c.page) +
      (c.inline ? INLINE_BONUS : 0);
  const termOrder = stems.map((_, i) => i).sort((a, b) => idf[b]! - idf[a]!);
  return selectBest(st.cands, termOrder).map((c) => ({
    page: c.page,
    text: c.text,
    sources: c.sources,
  }));
}
