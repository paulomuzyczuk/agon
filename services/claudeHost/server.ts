import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import {
  completeRequestSchema,
  MAX_BODY_BYTES,
  type CompleteReply,
  type StatusReply,
} from './protocol';

// The Claude host service's HTTP surface (MZY-668). Two routes, a bearer secret,
// a strict request schema, a concurrency cap. It never logs a prompt or a reply
// (health-adjacent text): only sizes, outcome and timing.

export const MIN_SECRET_CHARS = 32;
const MAX_CONCURRENT = 2;

export interface ClaudeHostDeps {
  secret: string;
  status(): Promise<StatusReply>;
  complete(
    req: ReturnType<typeof completeRequestSchema.parse>,
  ): Promise<CompleteReply>;
  log?(msg: string, ctx: Record<string, unknown>): void;
}

const digest = (s: string): Buffer => createHash('sha256').update(s).digest();

/** Constant-time compare of the bearer token; hashing first makes the lengths equal. */
export function secretMatches(
  header: string | undefined,
  secret: string,
): boolean {
  const m = /^Bearer (.+)$/.exec(header ?? '');
  return !!m && timingSafeEqual(digest(m[1]!), digest(secret));
}

function send(res: http.ServerResponse, code: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(code, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  });
  res.end(text);
}

function readBody(req: http.IncomingMessage): Promise<string | 'too_large'> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        resolve('too_large');
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createClaudeHostServer(deps: ClaudeHostDeps): http.Server {
  if (deps.secret.length < MIN_SECRET_CHARS)
    throw new Error(
      `claude host: AGON_CLAUDE_HOST_SECRET must be at least ${MIN_SECRET_CHARS} characters (openssl rand -hex 32)`,
    );
  let active = 0;
  const log = deps.log ?? (() => undefined);

  return http.createServer(async (req, res) => {
    const started = Date.now();
    try {
      // Auth first: an unauthenticated caller learns nothing, not even which routes exist.
      if (!secretMatches(req.headers.authorization, deps.secret))
        return send(res, 401, { error: 'unauthorized' });
      if (req.method === 'GET' && req.url === '/v1/status')
        return send(res, 200, await deps.status());
      if (req.method !== 'POST' || req.url !== '/v1/complete')
        return send(res, 404, { error: 'not found' });
      if (!(req.headers['content-type'] ?? '').startsWith('application/json'))
        return send(res, 415, {
          error: 'content-type must be application/json',
        });
      const raw = await readBody(req);
      if (raw === 'too_large')
        return send(res, 413, { error: 'body too large' });
      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        return send(res, 400, { error: 'body is not JSON' });
      }
      const parsed = completeRequestSchema.safeParse(json);
      if (!parsed.success)
        return send(res, 400, {
          error: 'invalid request',
          fields: parsed.error.issues.map((i) => i.path.join('.')),
        });
      if (active >= MAX_CONCURRENT)
        return send(res, 200, {
          ok: false,
          kind: 'busy',
          message: 'the Claude host is busy',
        } satisfies CompleteReply);
      active++;
      try {
        const reply = await deps.complete(parsed.data);
        log('completion', {
          model: parsed.data.model,
          systemChars: parsed.data.system.length,
          userChars: parsed.data.user.length,
          ok: reply.ok,
          kind: reply.ok ? null : reply.kind,
          durationMs: Date.now() - started,
        });
        return send(res, 200, reply);
      } finally {
        active--;
      }
    } catch (err) {
      log('error', { message: err instanceof Error ? err.message : 'error' });
      if (!res.headersSent) send(res, 500, { error: 'internal error' });
    }
  });
}
