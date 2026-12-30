import {
  bookSource,
  parseSourcesSection,
  formatSource,
  mergeSources,
  parseBookPage,
  parseCitations,
  sourceLines,
  type BookInfo,
} from '@/lib/coachSources';

// Fictional works and page numbers: the real wiki is private (MZY-667).
const books = new Map<string, BookInfo>([
  [
    'zz-pacing',
    {
      work: 'zz-pacing',
      title: 'The Zz Book of Pacing',
      edition: '2nd',
      authors: 'Zz & Yy',
      year: 2001,
    },
  ],
]);
const cite = (label: string, work: string, page: number, pages = '') =>
  `([${label}](../../raw-input/books/${work}/${work}.pdf#page=${page})${pages ? `, ${pages}` : ''})`;

describe('parseCitations', () => {
  it('reads authors, year, work title and pages from one inline citation', () => {
    const line = `Easy days stay easy ${cite('Zz & Yy 2001', 'zz-pacing', 41, 'pp. 12-14')}.`;
    expect(parseCitations(line, books)).toEqual([
      {
        work: 'zz-pacing',
        authors: 'Zz & Yy',
        year: 2001,
        title: 'The Zz Book of Pacing',
        edition: '2nd',
        pages: ['12-14'],
      },
    ]);
  });

  it('reads a single page and a typographic dash, and several page ranges', () => {
    expect(
      parseCitations(
        `A ${cite('Zz & Yy 2001', 'zz-pacing', 1, 'p. 39')}.`,
        books,
      )[0]!.pages,
    ).toEqual(['39']);
    expect(
      parseCitations(
        `A ${cite('Zz & Yy 2001', 'zz-pacing', 1, 'pp. 12\u201314, 20')}.`,
        books,
      )[0]!.pages,
    ).toEqual(['12-14', '20']);
  });

  it('reads several citations in one excerpt, and merges the same work', () => {
    const line =
      `One ${cite('Zz & Yy 2001', 'zz-pacing', 41, 'p. 12')}. ` +
      `Two ${cite('Xx 1999', 'zz-other', 7, 'p. 7')}. ` +
      `Three ${cite('Zz & Yy 2001', 'zz-pacing', 43, 'pp. 14-15')}.`;
    const got = parseCitations(line, books);
    expect(got.map((s) => s.work)).toEqual(['zz-pacing', 'zz-other']);
    expect(got[0]!.pages).toEqual(['12', '14-15']);
    expect(got[1]).toMatchObject({ authors: 'Xx', year: 1999, title: null });
  });

  it('reads the second link of "; [Authors Year](...)" that has no pages of its own', () => {
    const line =
      `Claim ${cite('Zz & Yy 2001', 'zz-pacing', 41, 'p. 12').slice(0, -1)}; ` +
      `[Xx 1999](../../raw-input/books/zz-other/zz-other.pdf#page=9)).`;
    expect(parseCitations(line, books).map((s) => s.work)).toEqual([
      'zz-pacing',
      'zz-other',
    ]);
  });

  it('reads a path with an encoded space', () => {
    const line =
      'Claim ([Xx 1999](../raw%20input/books/zz-other/Zz%20Other.pdf#page=3), p. 2)';
    expect(parseCitations(line, books)[0]).toMatchObject({
      work: 'zz other',
      pages: ['2'],
    });
  });

  it('returns nothing for a line with no citation, a link that is not a PDF, or plain text in brackets', () => {
    expect(parseCitations('A sentence with no source.', books)).toEqual([]);
    expect(
      parseCitations('See [Zz 2001](https://example.org/page).', books),
    ).toEqual([]);
    expect(
      parseCitations('A claim (Zz 2001) in a bare byline.', books),
    ).toEqual([]);
  });
});

describe('parseBookPage', () => {
  it('reads the title, authors, year and PDF of a metadata page', () => {
    const md = [
      '---',
      'title: "Zz Training (Zz & Yy 2001)"',
      '---',
      '# Zz Training',
      '**Full title:** Zz Training, 3rd Edition',
      '**Source file:** `../../../raw-input/books/zz-training/zz-training.pdf`',
    ].join('\n');
    expect(parseBookPage(md)).toEqual({
      work: 'zz-training',
      title: 'Zz Training',
      edition: '3rd',
      authors: 'Zz & Yy',
      year: 2001,
    });
  });

  it('falls back to the front-matter title and the **PDF:** line, with no authors when the title has none', () => {
    const md = [
      '---',
      'title: Zz Handbook, 5th Edition',
      '---',
      '**PDF:** `zz-handbook.pdf` (100 pages)',
    ].join('\n');
    expect(parseBookPage(md)).toEqual({
      work: 'zz-handbook',
      title: 'Zz Handbook',
      edition: '5th',
      authors: null,
      year: null,
    });
  });

  it('returns null for a page that names no PDF', () => {
    expect(parseBookPage('---\ntitle: Zz\n---\nnothing')).toBeNull();
  });
});

describe('parseBookPage: Editors/Authors and Publisher lines', () => {
  const page = (
    who: string,
    publisher: string,
    title = 'Zz Handbook, 5th Edition',
  ) =>
    [
      '---',
      `title: ${title}`,
      '---',
      who,
      publisher,
      '**PDF:** `zz-handbook.pdf`',
    ].join('\n');
  it('reads the surnames of editors with degrees and the publisher year, and the edition from the title', () => {
    expect(
      parseBookPage(
        page(
          '**Editors:** G. Gregory Haff, PhD & N. Travis Triplett, PhD',
          '**Publisher:** Human Kinetics, 2027',
        ),
      ),
    ).toMatchObject({
      authors: 'Haff & Triplett',
      year: 2027,
      edition: '5th',
      title: 'Zz Handbook',
    });
  });
  it('reads Authors, and editors with affiliations in brackets', () => {
    expect(
      parseBookPage(
        page(
          '**Authors:** Tudor O. Bompa & G. Gregory Haff',
          '**Publisher:** Human Kinetics, 2009',
        ),
      ),
    ).toMatchObject({ authors: 'Bompa & Haff', year: 2009 });
    expect(
      parseBookPage(
        page(
          '**Editors:** Christophe Hausswirth, PhD (INSEP) & Iñigo Mujika, PhD (University of the Basque Country)',
          '**Publisher:** Human Kinetics, 2013 (revised English edition of *X*, 2010)',
        ),
      ),
    ).toMatchObject({ authors: 'Hausswirth & Mujika', year: 2013 });
  });
  it('lets the title byline win over the Editors and Publisher lines', () => {
    expect(
      parseBookPage(
        page(
          '**Editors:** A. Other',
          '**Publisher:** X, 2020',
          '"Zz Handbook (Zz & Yy 2001)"',
        ),
      ),
    ).toMatchObject({ authors: 'Zz & Yy', year: 2001 });
  });
});

describe('formatSource and sourceLines', () => {
  const s = {
    work: 'w',
    authors: 'Zz & Yy',
    year: 2001,
    title: 'The Zz Book',
    pages: [],
  };
  it('formats authors (year), title, pages', () => {
    expect(formatSource({ ...s, pages: ['580-585'] })).toBe(
      'Zz & Yy (2001), The Zz Book, pp. 580-585',
    );
    expect(formatSource({ ...s, pages: ['39'] })).toBe(
      'Zz & Yy (2001), The Zz Book, p. 39',
    );
    expect(formatSource({ ...s, pages: ['4', '9'] })).toBe(
      'Zz & Yy (2001), The Zz Book, pp. 4, 9',
    );
    expect(formatSource(s)).toBe('Zz & Yy (2001), The Zz Book');
  });
  it('copes with a missing title or missing authors', () => {
    expect(formatSource({ ...s, title: null, pages: ['3'] })).toBe(
      'Zz & Yy (2001), p. 3',
    );
    expect(formatSource({ ...s, authors: null, year: null })).toBe(
      'The Zz Book',
    );
  });
  it('shows the same work once and drops a source that names neither authors nor title', () => {
    expect(
      sourceLines([
        { ...s, pages: ['1'] },
        { ...s, pages: ['2'] },
        { work: 'blank', authors: null, year: null, title: ' ', pages: [] },
      ]),
    ).toEqual(['Zz & Yy (2001), The Zz Book, pp. 1, 2']);
  });
  it('gives a book metadata page as a source with no pages', () => {
    expect(formatSource(bookSource(books.get('zz-pacing')!))).toBe(
      'Zz & Yy (2001), The Zz Book of Pacing, 2nd ed.',
    );
  });
  it('shows the edition after the title, before the pages', () => {
    expect(formatSource({ ...s, edition: '5th', pages: ['580-585'] })).toBe(
      'Zz & Yy (2001), The Zz Book, 5th ed., pp. 580-585',
    );
  });
  it('mergeSources fills a gap from another citation of the same work', () => {
    expect(
      mergeSources([
        { ...s, title: null },
        { ...s, authors: null, pages: ['5'] },
      ]),
    ).toEqual([{ ...s, pages: ['5'] }]);
  });
});

describe('parseSourcesSection', () => {
  const byLink = (n: string) => (n === 'zz-other-book' ? other : undefined);
  const other: BookInfo = {
    work: 'zz-other',
    title: 'Other Book',
    edition: null,
    authors: 'Xx',
    year: 1999,
  };
  const page = [
    '# Zz topic',
    'Body text with a claim.',
    '## Sources',
    '',
    `${cite('Zz & Yy 2001', 'zz-pacing', 41, 'pp. 12-14')}`,
    '',
    '**Source entities:** [[zz-pacing-book]], [[zz-other-book]]',
    '',
    '## Related',
    `${cite('Ww 2010', 'zz-unrelated', 3, 'p. 3')}`,
  ].join('\n');
  it('lists the works of the section without pages, from links and the entities line, and stops at the next heading', () => {
    expect(parseSourcesSection(page, books, byLink)).toEqual([
      {
        work: 'zz-pacing',
        authors: 'Zz & Yy',
        year: 2001,
        title: 'The Zz Book of Pacing',
        edition: '2nd',
        pages: [],
      },
      {
        work: 'zz-other',
        authors: 'Xx',
        year: 1999,
        title: 'Other Book',
        edition: null,
        pages: [],
      },
    ]);
  });
  it('returns nothing for a page with no Sources section', () => {
    expect(parseSourcesSection('# Zz\nBody.', books, byLink)).toEqual([]);
  });
});
