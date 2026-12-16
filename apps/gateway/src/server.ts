import { createGatewayRuntime } from '@graphql-hive/gateway';
import { createRemoteJwksSigningKeyProvider, useJWT } from '@graphql-mesh/plugin-jwt-auth';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { GraphQLError } from 'graphql';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { startServerSpan, startTracing } from '@garage/subgraph-kit';
import { createLimiter } from './limit.js';
import { limitsPlugin } from './limits.js';

const port = Number(process.env.PORT ?? 5400);
const supergraphUrl = process.env.SUPERGRAPH_URL ?? 'http://screens:5410/supergraph.graphql';
const jwksUri = process.env.IDENTITY_JWKS_URL ?? 'http://identity:5430/jwks.json';
const lastGood = process.env.SUPERGRAPH_FILE ?? '/data/supergraph.graphql';
const origins = (process.env.CORS_ORIGINS ?? '').split(',').filter(Boolean);
const production = process.env.NODE_ENV === 'production';
const say = (message: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ level: 'info', service: 'gateway', message, ...extra }));

startTracing('gateway');

let current: string | undefined = existsSync(lastGood) ? readFileSync(lastGood, 'utf8') : undefined;

/** The combined graph from the registry. When it cannot be read or does not load, the last good one stays. */
async function supergraph(): Promise<string> {
  try {
    const response = await fetch(supergraphUrl, { signal: AbortSignal.timeout(5000) });
    if (response.ok) {
      const text = await response.text();
      if (text !== current) {
        say('a new graph was loaded');
        current = text;
        try {
          mkdirSync(dirname(lastGood), { recursive: true });
          writeFileSync(lastGood, text);
        } catch { /* the copy on disk is a bonus */ }
      }
    }
  } catch (error) {
    say('could not read the graph; keeping the last good one', { reason: error instanceof Error ? error.message : String(error) });
  }
  if (!current) throw new Error('The graph is not available yet.');
  return current;
}

const gateway = createGatewayRuntime({
  supergraph,
  pollingInterval: Number(process.env.GRAPH_POLL_MS ?? 10_000),
  propagateHeaders: {
    async fromClientToSubgraphs({ request, subgraphName }) {
      const out: Record<string, string> = {};
      const key = request.headers.get('idempotency-key');
      if (key) out['idempotency-key'] = key;
      // The trace goes to every subgraph, so one page is one trace from here to the databases.
      const trace = request.headers.get('traceparent');
      if (trace) out['traceparent'] = trace;
      const authorization = request.headers.get('authorization');
      if (!authorization) return out;
      if (subgraphName === 'platform') {
        // The screen service acts for the person (it runs a screen's own query as them), so it gets their token.
        out['authorization'] = authorization;
        const inner = request.headers.get('x-garage-inner');
        if (inner) out['x-garage-inner'] = inner;
        return out;
      }
      // A team's subgraph gets a short token made for it alone. It cannot be replayed anywhere else.
      const narrow = await narrowFor(authorization, subgraphName);
      // Without it the subgraph would answer "sign in", and every app would send people to sign in. It is a service problem, so say so.
      if (!narrow) throw new GraphQLError('A service is not available right now. Try again in a moment.', { extensions: { code: 'UNAVAILABLE' } });
      out['authorization'] = `Bearer ${narrow}`;
      return out;
    },
  },
  plugins: () => [
    useJWT({
      signingKeyProviders: [createRemoteJwksSigningKeyProvider({ jwksUri })],
      tokenVerification: { issuer: 'garage-identity', audience: 'garage' },
      reject: { missingToken: true, invalidToken: true },
    }),
    limitsPlugin(),
  ] as never,
  upstreamTimeout: 7000,
  disableIntrospection: { disableIf: () => production },
  cors: origins.length > 0 ? { origin: origins, credentials: true, allowedHeaders: ['content-type', 'authorization', 'idempotency-key'] } : false,
  graphiql: false,
  healthCheckEndpoint: '/healthcheck',
  readinessCheckEndpoint: '/ready',
});

const keys = createRemoteJWKSet(new URL(jwksUri), { cooldownDuration: 2000 });
const identityUrl = process.env.IDENTITY_URL ?? new URL(jwksUri).origin;
const narrowCache = new Map<string, { token: string; until: number }>();
/** Swaps the person's token for one that only one team's subgraph accepts, kept for a minute. */
async function narrowFor(authorization: string, subgraph: string): Promise<string | undefined> {
  const id = `${createHash('sha256').update(authorization).digest('hex').slice(0, 24)}|${subgraph}`;
  const hit = narrowCache.get(id);
  if (hit && hit.until > Date.now()) return hit.token;
  try {
    const response = await fetch(`${identityUrl}/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-garage-exchange': process.env.EXCHANGE_SECRET ?? 'local-exchange-secret' },
      body: JSON.stringify({ token: authorization.replace(/^Bearer /, ''), audience: `garage:${subgraph}` }),
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return undefined;
    const { token } = (await response.json()) as { token: string };
    narrowCache.set(id, { token, until: Date.now() + 60_000 });
    if (narrowCache.size > 5000) narrowCache.clear();
    return token;
  } catch {
    return undefined;
  }
}
const good = new Map<string, { sub: string; until: number }>();
/** Who a good token belongs to, or nothing for one that is wrong or has run out. Good ones are remembered for 30 seconds. */
async function whoIs(header: string): Promise<string | undefined> {
  const hit = good.get(header);
  if (hit && hit.until > Date.now()) return hit.sub;
  try {
    const { payload } = await jwtVerify(header.replace(/^Bearer /, ''), keys, { issuer: 'garage-identity', audience: 'garage' });
    const sub = String(payload.sub ?? '');
    good.set(header, { sub, until: Date.now() + 30_000 });
    if (good.size > 5000) good.clear();
    return sub || undefined;
  } catch {
    return undefined;
  }
}

const perPerson = createLimiter(Number(process.env.RATE_LIMIT ?? 240));
const perAddress = createLimiter(Number(process.env.RATE_LIMIT_ADDRESS ?? 120));
const MAX_BODY = 1_000_000;
const hops = Number(process.env.TRUST_PROXY_HOPS ?? 0);

/** The caller's address. Behind a load balancer it is the Nth address from the right of X-Forwarded-For, never the first (that one is the caller's to write). */
function addressOf(req: import('node:http').IncomingMessage): string {
  if (hops > 0) {
    const parts = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const pick = parts[parts.length - hops];
    if (pick) return pick;
  }
  return req.socket.remoteAddress ?? '?';
}

const refuse = (res: import('node:http').ServerResponse, status: number, message: string, code: string, extra: Record<string, string> = {}) => {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  res.end(JSON.stringify({ errors: [{ message, extensions: { code } }] }));
};

createServer(async (req, res) => {
  if (req.url === '/health') {
    res.setHeader('content-type', 'application/json');
    return void res.end(JSON.stringify({ ok: true, service: 'gateway', graph: Boolean(current) }));
  }
  if (req.method === 'OPTIONS' || req.url === '/ready' || req.url === '/healthcheck') return void gateway(req, res);
  // One span for this call. Its header replaces the caller's, so Hive passes the gateway's own span on to the subgraphs.
  const traced = startServerSpan(`${req.method} ${req.url}`, typeof req.headers.traceparent === 'string' ? req.headers.traceparent : undefined, { 'http.method': req.method ?? '' });
  req.headers['traceparent'] = traced.traceparent;
  res.setHeader('x-trace-id', traced.traceId);
  res.on('finish', () => traced.end(res.statusCode >= 500 ? new Error(`HTTP ${res.statusCode}`) : undefined, { 'http.status_code': res.statusCode }));
  // A body must say how long it is, and the length is the one the server itself enforces. A body sent in
  // chunks has no length to trust, so it is refused.
  if (req.method === 'POST') {
    const length = req.headers['content-length'];
    if (length === undefined || !/^\d+$/.test(length)) return void refuse(res, 411, 'Say how long the request is.', 'LENGTH_REQUIRED');
    if (Number(length) > MAX_BODY) return void refuse(res, 413, 'That request is too large.', 'TOO_LARGE');
  }
  const address = addressOf(req);
  if (!req.headers.authorization) {
    if (!perAddress.allow(undefined, address)) return void refuse(res, 429, 'Too many requests. Try again in a moment.', 'RATE_LIMITED', { 'retry-after': '30' });
    return void gateway(req, res);
  }
  const sub = await whoIs(req.headers.authorization);
  if (!sub) {
    // A wrong token costs a check. Many of them from one address are limited, so changing the token does not help.
    if (!perAddress.allow(undefined, address)) return void refuse(res, 429, 'Too many requests. Try again in a moment.', 'RATE_LIMITED', { 'retry-after': '30' });
    return void refuse(res, 401, 'Sign in first.', 'SIGN_IN_REQUIRED');
  }
  // A good token is limited by the person it names. Anyone can send any header; only a signed token says who.
  if (!perPerson.allow(`sub:${sub}`, undefined)) return void refuse(res, 429, 'Too many requests. Try again in a moment.', 'RATE_LIMITED', { 'retry-after': '30' });
  return void gateway(req, res);
}).listen(port, '0.0.0.0', () => say('listening', { port }));
