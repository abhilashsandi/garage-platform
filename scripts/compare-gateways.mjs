// The same load on whichever gateway the stack is running, for a side by side on one computer:
//   RATE_LIMIT=10000000 npm run docker:up                       then  node scripts/compare-gateways.mjs
//   RATE_LIMIT=10000000 npm run docker:up -- --gateway=apollo   then  node scripts/compare-gateways.mjs
// The limit is raised because one person makes all the requests. A laptop result compares the two; it says
// nothing about what either does in production.
import { execFileSync } from 'node:child_process';

const GW = process.env.GATEWAY ?? 'http://127.0.0.1:5400/graphql';
const IDENTITY = process.env.IDENTITY ?? 'http://127.0.0.1:5430';
const REQUESTS = Number(process.env.REQUESTS ?? 1000);
const AT_ONCE = Number(process.env.AT_ONCE ?? 10);
const ctx = { app: 'garage-web', platform: 'web', rendererVersion: '1.1.0' };

const token = (await (await fetch(`${IDENTITY}/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person: 'dana' }) })).json()).token;
const engine = (await (await fetch(new URL('/health', GW))).json()).engine;

const SCREEN = 'query($id: ID!, $params: JSON, $ctx: ClientContext!) { screen(id: $id, params: $params, ctx: $ctx) { id version layout data problems { path reason } } }';
const ACTION = 'mutation($input: RunActionInput!, $ctx: ClientContext!) { runAction(input: $input, ctx: $ctx) { ok fieldProblems { field } } }';
const gql = async (query, variables) => {
  const r = await fetch(GW, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ query, variables }) });
  return { status: r.status, body: await r.json() };
};
const version = (await gql(SCREEN, { id: 'vehicles.add', ctx })).body.data.screen.version;

const scenarios = {
  'two teams, gateway only': () => gql('{ vehicle(id: "v1") { name driver { name } recalls(first: 3) { title } serviceRequests(first: 3) { title } } }'),
  'vehicles list page': () => gql(SCREEN, { id: 'vehicles.list', ctx }),
  'vehicle page, two teams': () => gql(SCREEN, { id: 'vehicles.detail', params: { id: 'v1' }, ctx }),
  // A VIN that is refused, so nothing is written: the whole path of a form all the same.
  'a form': () => gql(ACTION, { input: { screen: 'vehicles.add', variant: null, version, action: 'add', input: { vin: 'NOT-A-VIN' }, key: `load-${Math.random()}` }, ctx }),
};

async function run(send, count) {
  const times = [];
  let failed = 0;
  let next = 0;
  const started = Date.now();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next++ < count) {
      const from = performance.now();
      try {
        const r = await send();
        if (r.status !== 200 || r.body.errors) failed += 1;
      } catch {
        failed += 1;
      }
      times.push(performance.now() - from);
    }
  }));
  times.sort((a, b) => a - b);
  const at = (share) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * share))] * 10) / 10;
  return { median: at(0.5), p95: at(0.95), perSecond: Math.round(count / ((Date.now() - started) / 1000)), failed };
}

console.log(`gateway: ${engine}   ${REQUESTS} requests each, ${AT_ONCE} at once`);
for (const [name, send] of Object.entries(scenarios)) {
  await run(send, 200); // warm up
  const r = await run(send, REQUESTS);
  console.log(`${name.padEnd(26)} median ${String(r.median).padStart(6)} ms   95th ${String(r.p95).padStart(6)} ms   ${String(r.perSecond).padStart(4)}/s   failed ${r.failed}`);
}
const containers = ['garage-gateway-1', ...(engine === 'apollo' ? ['garage-router-1'] : [])];
console.log('memory after the load:', execFileSync('docker', ['stats', '--no-stream', '--format', '{{.Name}} {{.MemUsage}}', ...containers], { encoding: 'utf8' }).trim().replaceAll('\n', ' | '));
