import {
  NO_SOURCE_REASON,
  NO_SOURCE_REPLY,
  numbersReason,
  withheldReply,
} from '@/lib/coach';
import { proposalDroppedNote, restNote } from '@/lib/coachProposal';
import { leonidasPrompt } from '@/services/llm/prompts';

// MZY-667 item 3: "vault" and "sports-science" mean something only to the owner. Nothing the
// athlete reads, and nothing the model is told to repeat, may contain them. Internal names
// (AGON_VAULT_PATH, the `vault_empty` outcome, file names) stay out of this check on purpose.
// The screen's own strings are checked in the component test.
const BANNED = /vault|sports[- ]science/i;

describe('user-facing copy has no internal names', () => {
  const strings: Record<string, string> = {
    'no-source reply': NO_SOURCE_REPLY,
    'withheld (one number)': withheldReply(['12']),
    'withheld (two numbers)': withheldReply(['12', '7.5']),
    'dropped: no source': proposalDroppedNote(NO_SOURCE_REASON),
    'dropped: one number': proposalDroppedNote(numbersReason(['14'])),
    'dropped: numbers': proposalDroppedNote(numbersReason(['14', '15'])),
    'rest note (server-written)': restNote('2031-06-03'),
    'prompt system text': leonidasPrompt.system,
  };

  it.each(Object.entries(strings))('%s', (_name, text) => {
    expect(text).not.toMatch(BANNED);
  });

  it('keeps the approved wording', () => {
    expect(NO_SOURCE_REPLY).toBe(
      "I can't find a reliable source for this, so I won't guess. Try asking it another way.",
    );
    expect(proposalDroppedNote(NO_SOURCE_REASON)).toBe(
      'No suggestion attached: it names no source that was used.',
    );
    expect(proposalDroppedNote(numbersReason(['14']))).toBe(
      'No suggestion attached: it uses a number that is in neither your data nor the sources (14).',
    );
  });

  it('tells the model to cite by id and never to write a bibliographic detail', () => {
    expect(leonidasPrompt.system).toMatch(/ids exactly as written/);
    expect(leonidasPrompt.system).toMatch(
      /Never write an author, title or page yourself/,
    );
  });
});
