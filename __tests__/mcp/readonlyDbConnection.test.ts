import { readConnectionString } from '@/services/mcp/readonlyDb';

describe('readConnectionString', () => {
  it('prefers the dedicated read-only URL', () => {
    expect(
      readConnectionString({
        MCP_DATABASE_URL: 'postgres://ro',
        DATABASE_URL: 'postgres://rw',
      }),
    ).toBe('postgres://ro');
  });
  it('falls back to DATABASE_URL when the read-only URL is missing or EMPTY (blank line in .env)', () => {
    expect(readConnectionString({ DATABASE_URL: 'postgres://rw' })).toBe(
      'postgres://rw',
    );
    expect(
      readConnectionString({
        MCP_DATABASE_URL: '',
        DATABASE_URL: 'postgres://rw',
      }),
    ).toBe('postgres://rw');
    expect(
      readConnectionString({
        MCP_DATABASE_URL: '  ',
        DATABASE_URL: 'postgres://rw',
      }),
    ).toBe('postgres://rw');
  });
  it('names what is missing when neither is set', () => {
    expect(() => readConnectionString({ MCP_DATABASE_URL: '' })).toThrow(
      /MCP_DATABASE_URL or DATABASE_URL/,
    );
  });
});
