import { renderToStaticMarkup } from 'react-dom/server';
import { MessageList } from '@/components/coach/MessageList';
import { ModelPicker, kindLabel } from '@/components/coach/ModelPicker';
import { ThreadList } from '@/components/coach/ThreadList';
import { optimisticPair } from '@/components/coach/useCoach';
import { NO_SOURCE_REPLY, type CoachMessage } from '@/lib/coach';
import { CoachScreen } from '@/components/coach/CoachScreen';
import {
  EMPTY_STATE,
  NO_SOURCE_NOTE,
  SOURCES_HEADING,
  remoteWarning,
} from '@/lib/coachCopy';
import type { ModelStatus } from '@/lib/coachModels';
import type { CoachProposalView } from '@/lib/coachProposal';

// Static renders (MZY-661, MZY-667). Fictional text and model names.
const LINE = 'Zz & Yy (2001), The Zz Book of Pacing, 2nd ed., pp. 12-14';
// The words that mean something only to the owner must not reach the screen (MZY-667).
const INTERNAL = /vault|sports[- ]science/i;
const msg = (over: Partial<CoachMessage>): CoachMessage => ({
  id: 'zz-1',
  role: 'assistant',
  content: 'Keep easy runs easy.',
  outcome: 'answered',
  modelProvider: 'ollama',
  modelId: 'zz-local',
  remote: false,
  sources: ['Zz & Yy (2001), The Zz Book of Pacing, 2nd ed., pp. 12-14'],
  error: null,
  createdAt: '2031-06-01T10:00:00.000Z',
  proposal: null,
  ...over,
});

describe('MessageList', () => {
  it('shows the model that wrote an answer, local or remote, with the works it rests on under a Sources heading', () => {
    const local = renderToStaticMarkup(<MessageList messages={[msg({})]} />);
    expect(local).toContain('Leonidas · zz-local · local');
    expect(local).toContain('data-testid="source"');
    expect(local).toContain('>Sources<');
    expect(local).toContain(`>${LINE.replace('&', '&amp;')}<`);
    expect(local).not.toContain('zz/pacing');
    const remote = renderToStaticMarkup(
      <MessageList
        messages={[
          msg({
            remote: true,
            modelProvider: 'anthropic',
            modelId: 'zz-remote',
          }),
        ]}
      />,
    );
    expect(remote).toContain('Leonidas · zz-remote · remote (anthropic)');
  });
  it('says so when an answer cites no source', () => {
    const out = renderToStaticMarkup(
      <MessageList messages={[msg({ sources: [] })]} />,
    );
    expect(out).toContain('No source cited for this answer.');
    expect(out).not.toContain('>Sources<');
  });
  it('wraps a long source line instead of cutting it: one paragraph per work, no pills', () => {
    const out = renderToStaticMarkup(
      <MessageList messages={[msg({ sources: [LINE, 'Xx (1999), Notes'] })]} />,
    );
    expect(out.match(/data-testid="source"/g)).toHaveLength(2);
    expect(out).toContain('<p class="coach-source"');
  });
  it('says that no model was used when there was no source', () => {
    const out = renderToStaticMarkup(
      <MessageList
        messages={[
          msg({
            outcome: 'vault_empty',
            modelId: null,
            modelProvider: null,
            remote: null,
            sources: [],
            content: NO_SOURCE_REPLY,
          }),
        ]}
      />,
    );
    expect(out).toContain('no model used');
    expect(out).not.toContain('No source cited for this answer.');
    expect(out).toContain('I can&#x27;t find a reliable source for this');
  });
  it('shows a thinking state, and a failure with its reason', () => {
    expect(
      renderToStaticMarkup(
        <MessageList messages={[msg({ outcome: 'pending', content: '' })]} />,
      ),
    ).toContain('Thinking');
    const failed = renderToStaticMarkup(
      <MessageList
        messages={[
          msg({
            outcome: 'failed',
            content: '',
            error: 'the model is not reachable right now',
          }),
        ]}
      />,
    );
    expect(failed).toContain(
      'No answer: the model is not reachable right now.',
    );
  });
  it('renders the question and escapes markup in text', () => {
    const out = renderToStaticMarkup(
      <MessageList
        messages={[
          msg({ role: 'user', outcome: null, content: '<script>zz</script>' }),
        ]}
      />,
    );
    expect(out).toContain('data-testid="question"');
    expect(out).not.toContain('<script>');
  });
});

describe('ModelPicker', () => {
  const m = (
    id: string,
    remote: boolean,
    available: boolean,
    reason: string | null = null,
  ): ModelStatus => {
    const [provider, ...rest] = id.split('/');
    return {
      id,
      provider: provider!,
      model: rest.join('/'),
      remote,
      available,
      reason,
      isDefault: !remote && available,
    };
  };
  const models = [
    m('ollama/zz-local', false, true),
    m(
      'anthropic/zz-remote',
      true,
      false,
      'no API key configured on the server',
    ),
  ];
  it('marks the selected model local and shows the monthly remote count', () => {
    const out = renderToStaticMarkup(
      <ModelPicker
        models={models}
        selectedId="ollama/zz-local"
        onSelect={() => {}}
        usage={{ month: 4, cap: 20 }}
      />,
    );
    expect(out).toContain('Local');
    expect(out).toContain('zz-local');
    expect(out).not.toContain('data-testid="remote-warning"');
  });
  it('warns that a selected remote model sends the question out', () => {
    const remote = { ...m('anthropic/zz-remote', true, true) };
    const out = renderToStaticMarkup(
      <ModelPicker
        models={[remote]}
        selectedId={remote.id}
        onSelect={() => {}}
        usage={{ month: 0, cap: null }}
      />,
    );
    expect(out).toContain('data-testid="remote-warning"');
    expect(out).toContain('go to anthropic for this answer only');
    expect(out).toContain('the passages he drew on');
    expect(out).not.toMatch(INTERNAL);
  });
  it('labels without choosing a model when none is selected', () => {
    expect(
      renderToStaticMarkup(
        <ModelPicker
          models={models}
          selectedId={null}
          onSelect={() => {}}
          usage={{ month: 0, cap: null }}
        />,
      ),
    ).toContain('Choose a model');
  });
  it('names local and remote kinds', () => {
    expect(kindLabel(models[0]!)).toBe('Local');
    expect(kindLabel(models[1]!)).toBe('Remote · anthropic');
  });
});

describe('ThreadList', () => {
  it('lists threads with a delete control, and says when there are none', () => {
    const out = renderToStaticMarkup(
      <ThreadList
        threads={[
          {
            id: 'zz-t',
            title: 'zz-First question',
            updatedAt: '2031-06-01T10:00:00.000Z',
          },
        ]}
        currentId="zz-t"
        onOpen={() => {}}
        onDelete={() => {}}
        onClose={() => {}}
      />,
    );
    expect(out).toContain('zz-First question');
    expect(out).toContain('Delete thread zz-First question');
    expect(
      renderToStaticMarkup(
        <ThreadList
          threads={[]}
          currentId={null}
          onOpen={() => {}}
          onDelete={() => {}}
          onClose={() => {}}
        />,
      ),
    ).toContain('No conversations yet.');
  });
});

const view = (
  over: Partial<CoachProposalView> = {},
  conflict: string | null = null,
): CoachProposalView => ({
  id: 'zz-prop',
  status: 'pending',
  decidedAt: null,
  proposal: {
    kind: 'plan_adjustment',
    session: {
      ref: 'S1',
      plannedSessionId: 'zz-p',
      kind: 'run',
      description: 'Long run',
    },
    from: { date: '2031-06-07', targetDistanceKm: 20 },
    to: { date: '2031-06-08', targetDistanceKm: 12 },
    patch: { date: '2031-06-08', targetDistanceKm: 12, note: 'Hold-back week' },
    reason: 'A hold-back week fits here.',
    sources: ['Zz & Yy (2001), The Zz Book of Pacing, 2nd ed., pp. 12-14'],
    conflict,
  },
  ...over,
});

describe('ProposalCard in the transcript (MZY-663)', () => {
  it('shows the exact change, the reason, the evidence and Apply / Not now while it is pending', () => {
    const out = renderToStaticMarkup(
      <MessageList
        messages={[msg({ proposal: view() })]}
        onDecide={() => undefined}
      />,
    );
    expect(out).toContain('Proposed change · Long run · 2031-06-07');
    expect(out).toContain('Day: 2031-06-07 → 2031-06-08');
    expect(out).toContain('Distance: 20 km → 12 km');
    expect(out).toContain('Note: Hold-back week');
    expect(out).toContain('A hold-back week fits here.');
    expect(out).toContain('data-testid="proposal-source"');
    expect(out).toContain('>Apply<');
    expect(out).toContain('>Not now<');
    expect(out).not.toContain('data-testid="proposal-conflict"');
  });

  it('shows the conflict note when the server set one', () => {
    const out = renderToStaticMarkup(
      <MessageList
        messages={[
          msg({
            proposal: view(
              {},
              'Open: flu since 2031-06-01 (active). This change does not lower the load, so it conflicts with it.',
            ),
          }),
        ]}
      />,
    );
    expect(out).toContain('data-testid="proposal-conflict"');
    expect(out).toContain('flu since 2031-06-01');
  });

  it.each([
    ['applied', 'Applied. The calendar follows on the next sync.'],
    ['dismissed', 'Not now. Nothing was changed.'],
    ['stale', 'This changed after it was proposed. Nothing was written.'],
  ] as const)(
    'a %s card has no buttons and says what happened',
    (status, text) => {
      const out = renderToStaticMarkup(
        <MessageList
          messages={[
            msg({
              proposal: view({ status, decidedAt: '2031-06-01T10:00:00.000Z' }),
            }),
          ]}
        />,
      );
      expect(out).toContain(text);
      expect(out).not.toContain('>Apply<');
    },
  );

  it('disables the buttons while a decision is on its way', () => {
    const out = renderToStaticMarkup(
      <MessageList
        messages={[msg({ proposal: view() })]}
        deciding="zz-prop"
        onDecide={() => undefined}
      />,
    );
    expect(out.match(/disabled=""/g)?.length).toBe(2);
  });
});

describe('ProposalCard for goals and meals (MZY-662)', () => {
  const goal: CoachProposalView = {
    id: 'zz-goal',
    status: 'pending',
    decidedAt: null,
    proposal: {
      kind: 'nutrition_goal',
      goalKey: 'zz_kcal_min',
      unit: 'kcal',
      from: 2400,
      to: 2500,
      reason: 'More energy in a heavy week.',
      sources: ['Zz & Yy (2001), The Zz Book of Pacing, 2nd ed., pp. 12-14'],
      conflict:
        'This touches your health records (medication: zz-med). This is a log and a coach, not medical advice; check with a professional before changing it.',
    },
  };
  const swap: CoachProposalView = {
    id: 'zz-meal',
    status: 'pending',
    decidedAt: null,
    proposal: {
      kind: 'meal_item',
      action: 'swap',
      item: {
        ref: 'M1',
        itemId: 'zz-i',
        templateId: 'zz-t',
        templateName: 'Training day',
        slot: 'breakfast',
      },
      from: { foodId: 'zz-a', foodName: 'Egg', quantity: 3 },
      to: { foodId: 'zz-b', foodName: 'Oats', quantity: 2 },
      reason: 'Oats at breakfast.',
      sources: ['Zz & Yy (2001), The Zz Book of Pacing, 2nd ed., pp. 12-14'],
      conflict: null,
    },
  };

  it('shows a goal change as before and after in its unit, with the health note', () => {
    const out = renderToStaticMarkup(
      <MessageList
        messages={[msg({ proposal: goal })]}
        onDecide={() => undefined}
      />,
    );
    expect(out).toContain('Proposed goal · zz_kcal_min');
    expect(out).toContain('zz_kcal_min: 2400 kcal → 2500 kcal');
    expect(out).toContain('data-testid="proposal-conflict"');
    expect(out).toContain('check with a professional');
    expect(out).toContain('>Apply<');
  });

  it('shows a swap and an add, and says an applied meal change leaves the Meals calendar alone', () => {
    const sw = renderToStaticMarkup(
      <MessageList messages={[msg({ proposal: swap })]} />,
    );
    expect(sw).toContain('Proposed meal change · Training day · breakfast');
    expect(sw).toContain('Swap: Egg × 3 → Oats × 2');
    const add = {
      ...swap,
      proposal: { ...swap.proposal, action: 'add' as const, from: null },
    } as CoachProposalView;
    expect(
      renderToStaticMarkup(<MessageList messages={[msg({ proposal: add })]} />),
    ).toContain('Add: Oats × 2');
    const done = renderToStaticMarkup(
      <MessageList
        messages={[
          msg({
            proposal: {
              ...swap,
              status: 'applied',
              decidedAt: '2031-06-01T10:00:00.000Z',
            },
          }),
        ]}
      />,
    );
    expect(done).toContain('The Agon Meals calendar is not changed.');
    expect(done).not.toContain('>Apply<');
  });

  it('says a re-seed will not undo an applied goal', () => {
    const done = renderToStaticMarkup(
      <MessageList
        messages={[
          msg({
            proposal: {
              ...goal,
              status: 'applied',
              decidedAt: '2031-06-01T10:00:00.000Z',
            },
          }),
        ]}
      />,
    );
    expect(done).toContain('a re-seed of the goals file will not undo it');
  });
});

describe('the first answer in flight (found on the phone: a blank screen for over a minute)', () => {
  const model = {
    id: 'ollama/zz-local',
    provider: 'ollama',
    model: 'zz-local',
    remote: false,
  } as ModelStatus;

  it('shows the question and a pending reply that names the model picked', () => {
    const out = renderToStaticMarkup(
      <MessageList
        messages={optimisticPair('How hard are easy runs?', model)}
      />,
    );
    expect(out).toContain('How hard are easy runs?');
    expect(out).toContain('data-testid="reply-pending"');
    expect(out).toContain('Thinking…');
    expect(out).toContain('Leonidas · zz-local · local');
  });

  it('marks a remote model as remote while it thinks', () => {
    const out = renderToStaticMarkup(
      <MessageList
        messages={optimisticPair('Q here', {
          ...model,
          provider: 'anthropic',
          model: 'zz-remote',
          remote: true,
        })}
      />,
    );
    expect(out).toContain('Leonidas · zz-remote · remote (anthropic)');
  });

  it('keeps line breaks in an answer, so a dropped-proposal note sits on its own line', () => {
    const out = renderToStaticMarkup(
      <MessageList
        messages={[
          msg({
            content:
              'An answer.\n\nNo suggestion attached: it names no source that was used.',
          }),
        ]}
      />,
    );
    expect(out).toContain('class="coach-text"');
  });
});

describe('Coach copy for people who are not the owner (MZY-667)', () => {
  it('draws the approved empty state, with no internal names', () => {
    const out = renderToStaticMarkup(<CoachScreen />);
    expect(out).toContain('Ask about your training, recovery or food.');
    expect(out).toContain('textbooks and research papers and names them');
    expect(out).toContain('nothing changes until you tap Apply.');
    expect(out).not.toMatch(INTERNAL);
  });

  it('shows the works on a proposal card under a Sources heading, never a page name', () => {
    const out = renderToStaticMarkup(
      <MessageList messages={[msg({ proposal: view() })]} />,
    );
    expect(out).toContain('data-testid="proposal-source"');
    expect(out).toContain(`>${LINE.replace('&', '&amp;')}<`);
    expect(out.match(/>Sources</g)).toHaveLength(2); // the answer and the card
    expect(out).not.toContain('zz/deload');
  });

  it('keeps every screen string free of the internal names', () => {
    for (const text of [
      EMPTY_STATE,
      SOURCES_HEADING,
      NO_SOURCE_NOTE,
      NO_SOURCE_REPLY,
      remoteWarning('claude-cli'),
    ])
      expect(text).not.toMatch(INTERNAL);
    expect(
      renderToStaticMarkup(
        <MessageList
          messages={[
            msg({ proposal: view() }),
            msg({ id: 'zz-2', sources: [] }),
          ]}
        />,
      ),
    ).not.toMatch(INTERNAL);
  });
});
