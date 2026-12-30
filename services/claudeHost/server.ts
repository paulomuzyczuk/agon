import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import {
  completeReplySchema,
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

/** Parses and validates the POST body; returns the request or the error reply to send. */
async function readRequest(
  req: http.IncomingMessage,
): Promise<
  | { ok: true; data: ReturnType<typeof completeRequestSchema.parse> }
  | { ok: false; code: number; body: unknown }
> {
  if (!(req.headers['content-type'] ?? '').startsWith('application/json'))
    return {
      ok: false,
      code: 415,
      body: { error: 'content-type must be application/json' },
    };
  const raw = await readBody(req);
  if (raw === 'too_large')
    return { ok: false, code: 413, body: { error: 'body too large' } };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, code: 400, body: { error: 'body is not JSON' } };
  }
  const parsed = completeRequestSchema.safeParse(json);
  if (!parsed.success)
    return {
      ok: false,
      code: 400,
      body: {
        error: 'invalid request',
        fields: parsed.error.issues.map((i) => i.path.join('.')),
      },
    };
  return { ok: true, data: parsed.data };
}

export function createClaudeHostServer(deps: ClaudeHostDeps): http.Server {
  if (deps.secret.length < MIN_SECRET_CHARS)
    throw new Error(
      `claude host: AGON_CLAUDE_HOST_SECRET must be at least ${MIN_SECRET_CHARS} characters (openssl rand -hex 32)`,
    );
  let active = 0;
  const log = deps.log ?? (() => undefined);

  async function complete(
    res: http.ServerResponse,
    request: ReturnType<typeof completeRequestSchema.parse>,
  ): Promise<void> {
    if (active >= MAX_CONCURRENT)
      return send(res, 200, {
        ok: false,
        kind: 'busy',
        message: 'the Claude host is busy',
      } satisfies CompleteReply);
    const started = Date.now();
    active++;
    try {
      const reply = await deps.complete(request);
      log('completion', {
        model: request.model,
        systemChars: request.system.length,
        userChars: request.user.length,
        ok: reply.ok,
        kind: reply.ok ? null : reply.kind,
        durationMs: Date.now() - started,
      });
      // Re-parsed through the wire schema: whatever the runner returns, only the schema's
      // fields (text, the four token counts, the failure kind) can leave the service (MZY-764).
      return send(res, 200, completeReplySchema.parse(reply));
    } finally {
      active--;
    }
  }

  return http.createServer(async (req, res) => {
    try {
      // Auth first: an unauthenticated caller learns nothing, not even which routes exist.
      if (!secretMatches(req.headers.authorization, deps.secret))
        return send(res, 401, { error: 'unauthorized' });
      if (req.method === 'GET' && req.url === '/v1/status')
        return send(res, 200, await deps.status());
      if (req.method !== 'POST' || req.url !== '/v1/complete')
        return send(res, 404, { error: 'not found' });
      const request = await readRequest(req);
      if (!request.ok) return send(res, request.code, request.body);
      await complete(res, request.data);
    } catch (err) {
      log('error', { message: err instanceof Error ? err.message : 'error' });
      if (!res.headersSent) send(res, 500, { error: 'internal error' });
    }
  });
}
