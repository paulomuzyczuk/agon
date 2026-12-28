import { renderToStaticMarkup } from 'react-dom/server';
import { MessageList } from '@/components/coach/MessageList';
import { ModelPicker, kindLabel } from '@/components/coach/ModelPicker';
import { ThreadList } from '@/components/coach/ThreadList';
import type { CoachMessage } from '@/lib/coach';
import type { ModelStatus } from '@/lib/coachModels';

// Static renders (MZY-661). Fictional text and model names.
const msg = (over: Partial<CoachMessage>): CoachMessage => ({
  id: 'zz-1',
  role: 'assistant',
  content: 'Keep easy runs easy.',
  outcome: 'answered',
  modelProvider: 'ollama',
  modelId: 'zz-local',
  remote: false,
  sources: ['zz/pacing'],
  error: null,
  createdAt: '2031-06-01T10:00:00.000Z',
  ...over,
});

describe('MessageList', () => {
  it('shows the model that wrote an answer, local or remote, with its citations as chips', () => {
    const local = renderToStaticMarkup(<MessageList messages={[msg({})]} />);
    expect(local).toContain('Leonidas · zz-local · local');
    expect(local).toContain('data-testid="source"');
    expect(local).toContain('zz/pacing');
    const remote = renderToStaticMarkup(
      <MessageList messages={[msg({ remote: true, modelProvider: 'anthropic', modelId: 'zz-remote' })]} />,
    );
    expect(remote).toContain('Leonidas · zz-remote · remote (anthropic)');
  });
  it('says so when an answer cites no page', () => {
    expect(renderToStaticMarkup(<MessageList messages={[msg({ sources: [] })]} />)).toContain('No vault page is cited');
  });
  it('says that no model was used when the vault had nothing', () => {
    const out = renderToStaticMarkup(
      <MessageList messages={[msg({ outcome: 'vault_empty', modelId: null, modelProvider: null, remote: null, sources: [], content: 'The vault has nothing on this.' })]} />,
    );
    expect(out).toContain('no model used');
    expect(out).not.toContain('No vault page is cited');
  });
  it('shows a thinking state, and a failure with its reason', () => {
    expect(renderToStaticMarkup(<MessageList messages={[msg({ outcome: 'pending', content: '' })]} />)).toContain('Thinking');
    const failed = renderToStaticMarkup(
      <MessageList messages={[msg({ outcome: 'failed', content: '', error: 'the model is not reachable right now' })]} />,
    );
    expect(failed).toContain('No answer: the model is not reachable right now.');
  });
  it('renders the question and escapes markup in text', () => {
    const out = renderToStaticMarkup(
      <MessageList messages={[msg({ role: 'user', outcome: null, content: '<script>zz</script>' })]} />,
    );
    expect(out).toContain('data-testid="question"');
    expect(out).not.toContain('<script>');
  });
});

describe('ModelPicker', () => {
  const m = (id: string, remote: boolean, available: boolean, reason: string | null = null): ModelStatus => {
    const [provider, ...rest] = id.split('/');
    return { id, provider: provider!, model: rest.join('/'), remote, available, reason, isDefault: !remote && available };
  };
  const models = [m('ollama/zz-local', false, true), m('anthropic/zz-remote', true, false, 'no API key configured on the server')];
  it('marks the selected model local and shows the monthly remote count', () => {
    const out = renderToStaticMarkup(
      <ModelPicker models={models} selectedId="ollama/zz-local" onSelect={() => {}} usage={{ month: 4, cap: 20 }} />,
    );
    expect(out).toContain('Local');
    expect(out).toContain('zz-local');
    expect(out).not.toContain('data-testid="remote-warning"');
  });
  it('warns that a selected remote model sends the question out', () => {
    const remote = { ...m('anthropic/zz-remote', true, true) };
    const out = renderToStaticMarkup(
      <ModelPicker models={[remote]} selectedId={remote.id} onSelect={() => {}} usage={{ month: 0, cap: null }} />,
    );
    expect(out).toContain('data-testid="remote-warning"');
    expect(out).toContain('go to anthropic for this answer only');
  });
  it('labels without choosing a model when none is selected', () => {
    expect(
      renderToStaticMarkup(<ModelPicker models={models} selectedId={null} onSelect={() => {}} usage={{ month: 0, cap: null }} />),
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
        threads={[{ id: 'zz-t', title: 'zz-First question', updatedAt: '2031-06-01T10:00:00.000Z' }]}
        currentId="zz-t"
        onOpen={() => {}}
        onDelete={() => {}}
        onClose={() => {}}
      />,
    );
    expect(out).toContain('zz-First question');
    expect(out).toContain('Delete thread zz-First question');
    expect(
      renderToStaticMarkup(<ThreadList threads={[]} currentId={null} onOpen={() => {}} onDelete={() => {}} onClose={() => {}} />),
    ).toContain('No conversations yet.');
  });
});
