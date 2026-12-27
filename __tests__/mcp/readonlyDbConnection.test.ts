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

  it('derives the mcp_reader login from DATABASE_URL when only the password is set, keeping the host', () => {
    expect(
      readConnectionString({
        DATABASE_URL: 'postgresql://agon:agon@127.0.0.1:5432/agon',
        MCP_READER_PASSWORD: 'p4ss',
      }),
    ).toBe('postgresql://mcp_reader:p4ss@127.0.0.1:5432/agon');
    expect(
      readConnectionString({
        DATABASE_URL: 'postgresql://agon:agon@db:5432/agon',
        MCP_DATABASE_URL: '',
        MCP_READER_PASSWORD: 'p4ss',
      }),
    ).toBe('postgresql://mcp_reader:p4ss@db:5432/agon');
  });

  it('percent-encodes a password with special characters', () => {
    const url = readConnectionString({
      DATABASE_URL: 'postgresql://agon:agon@db:5432/agon',
      MCP_READER_PASSWORD: 'a b/c@d',
    });
    expect(new URL(url).password).toBe('a%20b%2Fc%40d');
  });

  it('an explicit MCP_DATABASE_URL still wins, and a blank password changes nothing', () => {
    expect(
      readConnectionString({
        MCP_DATABASE_URL: 'postgres://ro',
        DATABASE_URL: 'postgresql://agon:agon@db:5432/agon',
        MCP_READER_PASSWORD: 'p4ss',
      }),
    ).toBe('postgres://ro');
    expect(
      readConnectionString({
        DATABASE_URL: 'postgresql://agon:agon@db:5432/agon',
        MCP_READER_PASSWORD: '  ',
      }),
    ).toBe('postgresql://agon:agon@db:5432/agon');
  });
});
