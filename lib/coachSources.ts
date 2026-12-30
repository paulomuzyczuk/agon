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
  /** "5th" for a fifth edition; null when the work has none or it is not recorded. */
  edition?: string | null;
  /** Page labels as the page wrote them ("580-585", "39"), without duplicates. */
  pages: string[];
}

export interface BookInfo {
  work: string;
  title: string;
  authors: string | null;
  year: number | null;
  edition: string | null;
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
/** ", 5th Edition" or ", 2nd Edition (v2.0)" at the end of a title. */
const EDITION = /,?\s*(\d+(?:st|nd|rd|th))\s+edition(?:\s*\([^)]*\))?\s*$/i;
const DEGREE =
  /,?\s*\b(?:PhD|PhD\.|MD|MSc|MS|MA|DSc|CSCS\*?D?|RD|DrPH|FACSM)\b\.?/gi;

/** "G. Gregory Haff, PhD & N. Travis Triplett, PhD" -> "Haff & Triplett"; null when nothing usable. */
export function surnames(list: string): string | null {
  const names = list
    .replace(/\([^)]*\)/g, ' ')
    .replace(DEGREE, ' ')
    .replace(/\beds?\.?/gi, ' ')
    .split(/\s*(?:&|,|\band\b)\s*/)
    .map((n) => n.trim().split(/\s+/).pop() ?? '')
    .filter((n) => /\p{L}/u.test(n));
  if (names.length === 0) return null;
  if (names.length > 3) return `${names[0]} et al.`;
  return names.length === 1
    ? names[0]!
    : `${names.slice(0, -1).join(', ')} & ${names.at(-1)}`;
}

/** Authors and year of a book page: its title byline first, then the Editors/Authors and Publisher lines. */
function bookByline(
  md: string,
  frontTitle: string | null,
): { authors: string | null; year: number | null } {
  const byline = frontTitle?.match(TRAILING_BYLINE);
  if (byline) return { authors: surnames(byline[1]!), year: Number(byline[2]) };
  const people = md.match(/^\*\*(?:Editors|Authors|Author):\*\*\s*(.+)$/m)?.[1];
  const published = md.match(
    /^\*\*Publisher:\*\*[^\n]*?\b((?:19|20)\d{2})\b/m,
  )?.[1];
  return {
    authors: people ? surnames(clean(people)) : null,
    year: published ? Number(published) : null,
  };
}

/** Read a book's metadata page (wiki/entities/books/*.md); null when it names no PDF. */
export function parseBookPage(md: string): BookInfo | null {
  const pdf = md.match(
    /^\*\*(?:Source file|PDF):\*\*\s*`([^`]+?\.pdf)`/im,
  )?.[1];
  if (!pdf) return null;
  const front = md.match(/^title:\s*(.+)$/m)?.[1];
  const full = md.match(/^\*\*Full title:\*\*\s*(.+)$/m)?.[1];
  const frontTitle = front ? clean(front) : null;
  const rawTitle = clean(
    full ?? frontTitle?.replace(TRAILING_BYLINE, '') ?? '',
  );
  if (!rawTitle) return null;
  return {
    work: workKey(pdf),
    title: rawTitle.replace(EDITION, '').trim(),
    edition: rawTitle.match(EDITION)?.[1]?.toLowerCase() ?? null,
    ...bookByline(md, frontTitle),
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
    have.edition ??= s.edition;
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
    const book = books.get(work);
    // The work's own metadata page wins over the label of the link; the label fills a gap.
    out.push({
      work,
      authors: book?.authors ?? (clean(m[1]!) || null),
      year: book?.year ?? Number(m[2]),
      title: book?.title ?? null,
      edition: book?.edition ?? null,
      pages: pageLabels(m[4]),
    });
  }
  return mergeSources(out);
}

/**
 * The works a page lists in its own `## Sources` section: the inline-style links and the
 * `**Source entities:** [[x-book]]` line. Recorded provenance of the page, but a page cannot
 * tie a page number to one claim, so the works come WITHOUT pages. [] when there is no section.
 */
export function parseSourcesSection(
  md: string,
  books: ReadonlyMap<string, BookInfo>,
  byLink: (name: string) => BookInfo | undefined,
): CoachSource[] {
  const start = md.search(/^## Sources\s*$/m);
  if (start < 0) return [];
  const rest = md.slice(start).replace(/^## Sources\s*$/m, '');
  const end = rest.search(/^## /m);
  const section = end < 0 ? rest : rest.slice(0, end);
  const linked = [...section.matchAll(/\[\[([^\]|#]+?)(?:[|#][^\]]*)?\]\]/g)]
    .map((m) => byLink(m[1]!.trim()))
    .filter((b): b is BookInfo => b !== undefined)
    .map(bookSource);
  return mergeSources(
    [...parseCitations(section, books), ...linked].map((w) => ({
      ...w,
      pages: [],
    })),
  );
}

/** The book a metadata page describes, as a source with no pages. */
export const bookSource = (b: BookInfo): CoachSource => ({
  work: b.work,
  authors: b.authors,
  year: b.year,
  title: b.title,
  edition: b.edition,
  pages: [],
});

/** "Haff & Triplett (2027), NSCA Essentials of Strength Training and Conditioning, pp. 580-585". */
export function formatSource(s: CoachSource): string {
  const head = [
    s.authors && s.year ? `${s.authors} (${s.year})` : (s.authors ?? ''),
    s.title ?? '',
    s.edition && s.title ? `${s.edition} ed.` : '',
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
