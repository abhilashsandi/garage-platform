import { createGatewayRuntime } from '@graphql-hive/gateway';
import { createRemoteJwksSigningKeyProvider, useJWT } from '@graphql-mesh/plugin-jwt-auth';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { createLimiter } from './limit.js';
import { limitsPlugin } from './limits.js';

const port = Number(process.env.PORT ?? 5400);
const supergraphUrl = process.env.SUPERGRAPH_URL ?? 'http://screens:5410/supergraph.graphql';
const jwksUri = process.env.IDENTITY_JWKS_URL ?? 'http://identity:5430/jwks.json';
const lastGood = process.env.SUPERGRAPH_FILE ?? '/data/supergraph.graphql';
const origins = (process.env.CORS_ORIGINS ?? '').split(',').filter(Boolean);
const production = process.env.NODE_ENV === 'production';
const say = (message: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ level: 'info', service: 'gateway', message, ...extra }));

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
    fromClientToSubgraphs({ request }) {
      const out: Record<string, string> = {};
      for (const name of ['authorization', 'x-garage-inner', 'idempotency-key']) {
        const value = request.headers.get(name);
        if (value) out[name] = value;
      }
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
const good = new Map<string, number>();
/** A token that is wrong, or has run out, is a 401: the apps send people to sign in. Good ones are remembered for 30 seconds. */
async function tokenOk(header: string): Promise<boolean> {
  const hit = good.get(header);
  if (hit && hit > Date.now()) return true;
  try {
    await jwtVerify(header.replace(/^Bearer /, ''), keys, { issuer: 'garage-identity', audience: 'garage' });
    good.set(header, Date.now() + 30_000);
    if (good.size > 5000) good.clear();
    return true;
  } catch {
    return false;
  }
}

const limiter = createLimiter(Number(process.env.RATE_LIMIT ?? 240));
const MAX_BODY = 1_000_000;

createServer(async (req, res) => {
  if (req.url === '/health') {
    res.setHeader('content-type', 'application/json');
    return void res.end(JSON.stringify({ ok: true, service: 'gateway', graph: Boolean(current) }));
  }
  if (req.method === 'OPTIONS' || req.url === '/ready' || req.url === '/healthcheck') return void gateway(req, res);
  if (Number(req.headers['content-length'] ?? 0) > MAX_BODY) {
    res.statusCode = 413;
    return void res.end('Too large');
  }
  if (!limiter.allow(req.headers.authorization, req.socket.remoteAddress)) {
    res.statusCode = 429;
    res.setHeader('retry-after', '30');
    return void res.end(JSON.stringify({ errors: [{ message: 'Too many requests. Try again in a moment.', extensions: { code: 'RATE_LIMITED' } }] }));
  }
  if (req.headers.authorization && !(await tokenOk(req.headers.authorization))) {
    res.statusCode = 401;
    res.setHeader('content-type', 'application/json');
    return void res.end(JSON.stringify({ errors: [{ message: 'Sign in first.', extensions: { code: 'SIGN_IN_REQUIRED' } }] }));
  }
  return void gateway(req, res);
}).listen(port, '0.0.0.0', () => say('listening', { port }));
