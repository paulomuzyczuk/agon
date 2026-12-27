import path from 'path';
import { resolveVaultPath } from '@/services/mcp/vault';

// The vault traversal guard — a model must not be able to read files outside the
// configured vault root through the vault tools.

const ROOT = '/home/athlete/agon-vault';

describe('resolveVaultPath', () => {
  it('resolves a plain page name and appends .md', () => {
    expect(resolveVaultPath(ROOT, 'vo2max')).toBe(path.join(ROOT, 'vo2max.md'));
  });

  it('keeps an explicit .md and allows subdirectories', () => {
    expect(resolveVaultPath(ROOT, 'running/vo2max.md')).toBe(
      path.join(ROOT, 'running/vo2max.md'),
    );
  });

  it('rejects parent-directory traversal', () => {
    for (const bad of [
      '../secrets',
      '../../etc/passwd',
      'running/../../escape',
      '..',
    ]) {
      expect(() => resolveVaultPath(ROOT, bad)).toThrow(
        /escapes the vault root/,
      );
    }
  });

  it('rejects an absolute path outside the root', () => {
    expect(() => resolveVaultPath(ROOT, '/etc/passwd')).toThrow(
      /escapes the vault root/,
    );
  });
});

// searchVault with a subdirectory (Ask Agon searches only the curated `wiki/`).
describe('searchVault subdir', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('fs') as typeof import('fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const os = require('os') as typeof import('os');
  let dir: string;
  const saved = process.env.AGON_VAULT_PATH;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-'));
    fs.mkdirSync(path.join(dir, 'wiki'));
    fs.mkdirSync(path.join(dir, 'raw-input'));
    fs.writeFileSync(
      path.join(dir, 'wiki', 'sleep.md'),
      'Sleep debt raises injury risk\n',
    );
    fs.writeFileSync(
      path.join(dir, 'raw-input', 'book.md'),
      'Sleep debt chapter, copyrighted\n',
    );
    process.env.AGON_VAULT_PATH = dir;
  });
  afterAll(() => {
    process.env.AGON_VAULT_PATH = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('finds matches only inside the subdir', async () => {
    const { searchVault } = await import('@/services/mcp/vault');
    const all = await searchVault('sleep debt');
    const wiki = await searchVault('sleep debt', 40, 'wiki');
    expect(all.map((m) => m.page).sort()).toEqual([
      path.join('raw-input', 'book.md'),
      path.join('wiki', 'sleep.md'),
    ]);
    expect(wiki.map((m) => m.page)).toEqual([path.join('wiki', 'sleep.md')]);
  });

  it('searches nothing for a missing or escaping subdir', async () => {
    const { searchVault } = await import('@/services/mcp/vault');
    expect(await searchVault('sleep', 40, 'nope')).toEqual([]);
    expect(await searchVault('sleep', 40, '../')).toEqual([]);
  });
});
