// The works behind Leonidas's answers (MZY-667). A wiki page cites its source inline,
// `([Authors Year](path/work.pdf#page=N), pp. X-Y)`, and each book has a metadata page.
// Both are read on the SERVER into structured sources, so the model never writes a
// bibliographic detail: it only names an excerpt by a short id (E1, E2, ...) and the
// server maps the id to the works. Pure: no files, no database.

export interface CoachSource {
  /** Stable key of the work (the PDF's file name without extension): one work is shown once. */
  work: string;
  authors: string | null;
  year: number | null;
  title: string | null;
  /** Page labels as the page wrote them ("580-585", "39"), without duplicates. */
  pages: string[];
}

export interface BookInfo {
  work: string;
  title: string;
  authors: string | null;
  year: number | null;
}

const DASH = /[\u2010-\u2015\u2212]/g;
const clean = (s: string): string =>
  s
    .replace(DASH, '-')
    .replace(/[`*]/g, '')
    .replace(/^["']|["']$/g, '')
    .trim();

/** "path/to/Some%20Work.pdf" -> "some work". Lowercase so a case slip on the page still matches. */
function workKey(path: string): string {
  const base = path.split('/').pop() ?? path;
  let decoded = base;
  try {
    decoded = decodeURIComponent(base);
  } catch {
    // a stray % in a file name: keep it as written
  }
  return decoded.replace(/\.pdf$/i, '').toLowerCase();
}

/** "(Burke & Deakin 2006)" at the end of a title -> its authors and year. */
const TRAILING_BYLINE = /\s*\(([^()]*?)\s+((?:19|20)\d{2})[a-z]?\)\s*$/;

/** Read a book's metadata page (wiki/entities/books/*.md); null when it names no PDF. */
export function parseBookPage(md: string): BookInfo | null {
  const pdf = md.match(
    /^\*\*(?:Source file|PDF):\*\*\s*`([^`]+?\.pdf)`/im,
  )?.[1];
  if (!pdf) return null;
  const front = md.match(/^title:\s*(.+)$/m)?.[1];
  const full = md.match(/^\*\*Full title:\*\*\s*(.+)$/m)?.[1];
  const frontTitle = front ? clean(front) : null;
  const byline = frontTitle?.match(TRAILING_BYLINE);
  const title = clean(full ?? frontTitle?.replace(TRAILING_BYLINE, '') ?? '');
  if (!title) return null;
  return {
    work: workKey(pdf),
    title,
    authors: byline
      ? clean(byline[1]!.replace(/[,\s]*eds?\.?[,\s]*$/i, ''))
      : null,
    year: byline ? Number(byline[2]) : null,
  };
}

const PAGES = String.raw`\d+(?:\s*[-\u2010-\u2015\u2212]\s*\d+)?`;
// `[Authors Year](path.pdf#page=N)`, then optionally `, p. 39` / `, pp. 580-585, 590`.
const CITATION = new RegExp(
  String.raw`\[([^\]]+?)\s+((?:19|20)\d{2})[a-z]?\]\(([^)\s]+?\.pdf)(?:#page=\d+)?\)(?:,\s*pp?\.\s*(${PAGES}(?:\s*,\s*${PAGES})*))?`,
  'gi',
);

const pageLabels = (raw: string | undefined): string[] =>
  raw
    ? raw
        .split(',')
        .map((p) => p.replace(DASH, '-').replace(/\s+/g, ''))
        .filter(Boolean)
    : [];

/** Merge sources of the same work into one, keeping every page label once. */
export function mergeSources(list: CoachSource[]): CoachSource[] {
  const byWork = new Map<string, CoachSource>();
  for (const s of list) {
    const have = byWork.get(s.work);
    if (!have) {
      byWork.set(s.work, { ...s, pages: [...new Set(s.pages)] });
      continue;
    }
    have.authors ??= s.authors;
    have.year ??= s.year;
    have.title ??= s.title;
    for (const p of s.pages) if (!have.pages.includes(p)) have.pages.push(p);
  }
  return [...byWork.values()];
}

/** Inline citations of one line of a wiki page. A line with none returns []. */
export function parseCitations(
  line: string,
  books: ReadonlyMap<string, BookInfo>,
): CoachSource[] {
  const out: CoachSource[] = [];
  for (const m of line.matchAll(CITATION)) {
    const work = workKey(m[3]!);
    out.push({
      work,
      authors: clean(m[1]!) || null,
      year: Number(m[2]),
      title: books.get(work)?.title ?? null,
      pages: pageLabels(m[4]),
    });
  }
  return mergeSources(out);
}

/** The book a metadata page describes, as a source with no pages. */
export const bookSource = (b: BookInfo): CoachSource => ({
  work: b.work,
  authors: b.authors,
  year: b.year,
  title: b.title,
  pages: [],
});

/** "Haff & Triplett (2027), NSCA Essentials of Strength Training and Conditioning, pp. 580-585". */
export function formatSource(s: CoachSource): string {
  const head = [
    s.authors && s.year ? `${s.authors} (${s.year})` : (s.authors ?? ''),
    s.title ?? '',
  ].filter(Boolean);
  if (s.pages.length > 0) {
    const range = s.pages.length > 1 || s.pages[0]!.includes('-');
    head.push(`${range ? 'pp.' : 'p.'} ${s.pages.join(', ')}`);
  }
  return head.join(', ');
}

/** True when there is something to show: an excerpt whose source names neither author nor title is not evidence. */
export const isRecorded = (s: CoachSource): boolean =>
  Boolean(s.authors?.trim() || s.title?.trim());

/** Each work once, as the lines the screen shows. */
export const sourceLines = (list: CoachSource[]): string[] =>
  mergeSources(list).filter(isRecorded).map(formatSource);
