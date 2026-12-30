import { promises as fs } from 'fs';
import path from 'path';
import {
  bookSource,
  parseBookPage,
  parseCitations,
  parseSourcesSection,
  type BookInfo,
  type CoachSource,
} from '@/lib/coachSources';
import { readVaultPage, vaultRoot } from '@/services/mcp/vault';

// Reads the book metadata pages of the wiki once per question, so an excerpt's inline
// citations can be named by their work's full title. Vault content never leaves this
// process except as the short bibliographic lines the chat shows.

const BOOKS_DIR = 'wiki/entities/books';

export interface BookIndex {
  byWork: Map<string, BookInfo>;
  byPage: Map<string, BookInfo>;
  /** Wiki link name ("nsca-essentials-book") -> book. */
  byLink: Map<string, BookInfo>;
}

export async function loadBookIndex(): Promise<BookIndex> {
  const index: BookIndex = {
    byWork: new Map(),
    byPage: new Map(),
    byLink: new Map(),
  };
  const root = vaultRoot();
  let names: string[];
  try {
    names = await fs.readdir(path.join(root, BOOKS_DIR));
  } catch {
    return index; // no book pages: citations still name authors and year
  }
  for (const name of names.filter((n) => n.endsWith('.md'))) {
    const md = await fs.readFile(path.join(root, BOOKS_DIR, name), 'utf8');
    const info = parseBookPage(md);
    if (!info) continue;
    index.byWork.set(info.work, info);
    index.byPage.set(`${BOOKS_DIR}/${name}`, info);
    index.byLink.set(name.replace(/\.md$/, ''), info);
  }
  return index;
}

/** The works listed in the page's `## Sources` section, without pages; [] when it has none or cannot be read. */
export async function pageSources(
  page: string,
  index: BookIndex,
): Promise<CoachSource[]> {
  try {
    const md = await readVaultPage(page);
    return parseSourcesSection(md, index.byWork, (n) => index.byLink.get(n));
  } catch {
    return [];
  }
}

/**
 * The recorded sources behind one matched line of a wiki page, best first: its inline
 * citations (with their pages); on a book's own metadata page, that book; otherwise the
 * works the page lists in its Sources section (`fromPage`, no pages). [] when none is
 * recorded: such a line cannot be evidence.
 */
export function sourcesFor(
  page: string,
  line: string,
  index: BookIndex,
  fromPage: CoachSource[] = [],
): CoachSource[] {
  const cited = parseCitations(line, index.byWork);
  if (cited.length > 0) return cited;
  const book = index.byPage.get(page);
  return book ? [bookSource(book)] : fromPage;
}
