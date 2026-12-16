import express from 'express';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { PEOPLE, TEAMS } from './people.js';

const port = Number(process.env.PORT ?? 5430);
const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
const jwk = { ...(await exportJWK(publicKey)), kid: 'garage-1', alg: 'RS256', use: 'sig' };

const sign = (claims: Record<string, unknown>, sub: string, minutes = 60) =>
  new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'garage-1' }).setSubject(sub).setIssuer('garage-identity').setAudience('garage').setIssuedAt().setExpirationTime(`${minutes}m`).sign(privateKey);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));
// The phone app's browser version asks from another address, so it is allowed to read these answers.
const origins = (process.env.CORS_ORIGINS ?? 'http://127.0.0.1:5250,http://localhost:5250').split(',');
app.use((req, res, next) => {
  const origin = req.header('origin');
  if (origin && origins.includes(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('access-control-allow-headers', 'content-type');
    res.setHeader('access-control-allow-methods', 'GET,POST');
    res.setHeader('vary', 'origin');
  }
  if (req.method === 'OPTIONS') return void res.status(204).end();
  next();
});
app.get('/health', (_req, res) => void res.json({ ok: true }));
app.get('/jwks.json', (_req, res) => void res.json({ keys: [jwk] }));
app.get('/people', (_req, res) => void res.json(PEOPLE.map(({ permissions: _p, ...rest }) => rest)));

app.post('/token', async (req, res) => {
  const person = PEOPLE.find((p) => p.id === req.body?.person);
  if (!person) return void res.status(400).json({ message: 'Unknown person.' });
  const token = await sign({ name: person.name, tenant: person.tenant, role: person.role, permissions: person.permissions, ns: person.ns }, person.id);
  res.json({ token, me: { sub: person.id, name: person.name, tenant: person.tenant, business: person.business, role: person.role, permissions: person.permissions, ns: person.ns } });
});

/** A team's command line: its own namespace, and the permission to publish there. */
app.post('/service-token', async (req, res) => {
  // Any team repo made by npm run domain:new signs in as team-<name>, with the namespace <name>. A real provider would list teams.
  const named = /^team-([a-z][a-z0-9]*)$/.exec(String(req.body?.client));
  const team = TEAMS[String(req.body?.client)] ?? (named ? { ns: named[1]! } : undefined);
  if (!team || req.body?.secret !== (process.env.TEAM_SECRET ?? 'local-team-secret')) return void res.status(401).json({ message: 'Unknown team or wrong secret.' });
  const token = await sign({ name: req.body.client, tenant: 'platform', role: 'service', permissions: ['studio:publish'], ns: team.ns }, req.body.client, 30);
  res.json({ token });
});

app.listen(port, '0.0.0.0', () => console.log(`identity-stub listening on ${port}`));
