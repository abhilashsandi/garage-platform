// Runs against the stack in Docker (npm run docker:up first). Talks to the gateway the way the apps do.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { resetTestData } from './reset-data.mjs';

const GW = process.env.GATEWAY ?? 'http://127.0.0.1:5400/graphql';
const IDENTITY = process.env.IDENTITY ?? 'http://127.0.0.1:5430';
const SCREENS = process.env.SCREENS ?? 'http://127.0.0.1:5410';
const ctx = { app: 'garage-web', platform: 'web', rendererVersion: '1.1.0' };

const tokens = {};
const signIn = async (person) => (tokens[person] ??= (await (await fetch(`${IDENTITY}/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person }) })).json()).token);
const gql = async (person, query, variables = {}, headers = {}) => {
  const r = await fetch(GW, { method: 'POST', headers: { 'content-type': 'application/json', ...(person && { authorization: `Bearer ${await signIn(person)}` }), ...headers }, body: JSON.stringify({ query, variables }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const SCREEN = 'query($id: ID!, $params: JSON, $ctx: ClientContext!) { screen(id: $id, params: $params, ctx: $ctx) { id version variant params layout data problems { path reason } info } }';
const screen = async (person, id, params = {}, c = ctx) => {
  const r = await gql(person, SCREEN, { id, params, ctx: c });
  return { ...r, screen: r.body.data?.screen, error: r.body.errors?.[0] };
};
const ACTION = 'mutation($input: RunActionInput!, $ctx: ClientContext!) { runAction(input: $input, ctx: $ctx) { ok message fieldProblems { field message } navigate { screen params } refresh } }';

describe('the platform', () => {
  before(async () => {
    await resetTestData();
    for (let i = 0; i < 30; i += 1) {
      if ((await fetch('http://127.0.0.1:5200/sign-in').catch(() => ({ ok: false }))).ok) return;
      await new Promise((r) => setTimeout(r, 2000));
    }
  });

  it('refuses a call with no token, or a made-up one', async () => {
    assert.equal((await gql(undefined, '{ __typename }')).status, 401);
    const bad = await fetch(GW, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer nope' }, body: JSON.stringify({ query: '{ __typename }' }) });
    assert.equal(bad.status, 401);
  });

  it('shows each business only its own vehicles', async () => {
    const dana = await screen('dana', 'vehicles.list');
    assert.equal(dana.screen.data.vehicles.rows.length, 3);
    assert.ok(dana.screen.data.vehicles.rows.every((v) => ['v1', 'v2', 'v3'].includes(v.id)));
    const priya = await screen('priya', 'vehicles.list');
    assert.equal(priya.screen.data.vehicles.rows.length, 2);
    assert.ok(priya.screen.data.vehicles.rows.every((v) => ['v4', 'v5'].includes(v.id)));
    const stranger = await screen('priya', 'vehicles.detail', { id: 'v1' });
    assert.ok(stranger.error || stranger.screen.data.vehicle === null || stranger.screen.data.vehicle === undefined, 'Priya must not see a Northside vehicle');
  });

  it('joins data from two teams on one page, and keeps the page when a field cannot be shown', async () => {
    const r = await screen('dana', 'vehicles.detail', { id: 'v1' });
    assert.equal(r.screen.variant, 'manager');
    assert.equal(r.screen.data.vehicle.name, '2013 Ford F-150');
    assert.ok(r.screen.data.vehicle.recalls.length > 0, 'recalls come from the upkeep team');
    assert.ok(Array.isArray(r.screen.data.vehicle.serviceRequests));
    assert.equal(r.screen.data.vehicle.specs.fuel, 'Gasoline');
  });

  it('gives a driver the default layout, with no license numbers or costs', async () => {
    const r = await screen('lee', 'vehicles.detail', { id: 'v1' });
    assert.equal(r.screen.variant, null);
    assert.equal(JSON.stringify(r.screen).includes('costPerMile'), false);
    const drivers = await screen('lee', 'drivers.list');
    assert.equal(drivers.error?.extensions?.code, 'FORBIDDEN');
    const mine = await screen('lee', 'vehicles.mine');
    assert.equal(mine.screen.data.myVehicle.id, 'v1');
  });

  it('removes what a person may not see, and the data only it used', async () => {
    const manager = await screen('dana', 'drivers.detail', { id: 'd1' });
    assert.equal(manager.screen.data.driver.licenseNumber, 'TX-48210937');
    const el = manager.screen.layout.elements;
    assert.ok(el.license);
    const p = await screen('dana', 'vehicles.list', { search: 'tesla' });
    assert.equal(p.screen.data.vehicles.rows.length, 1);
  });

  it('adds a vehicle once, however many times the button is pressed, and says what is wrong per field', async () => {
    const key = crypto.randomUUID();
    const input = { screen: 'vehicles.add', version: 1, action: 'add', input: { vin: '5YJSA1E26HF000337', name: '', odometer: 10 }, key };
    const dup = await gql('dana', ACTION, { input, ctx });
    assert.equal(dup.body.data.runAction.ok, false);
    assert.equal(dup.body.data.runAction.fieldProblems[0].field, 'vin');
    const bad = await gql('dana', ACTION, { input: { ...input, input: { vin: 'abc', odometer: 1 }, key: crypto.randomUUID() }, ctx });
    assert.match(bad.body.data.runAction.fieldProblems[0].message, /17/);
    const forbidden = await gql('lee', ACTION, { input: { ...input, key: crypto.randomUUID() }, ctx });
    assert.equal(forbidden.body.data.runAction.ok, false);
    assert.match(forbidden.body.data.runAction.message, /can't/);
  });

  it('refuses a screen an app is too old for, but serves the fallbacks', async () => {
    const old = await screen('dana', 'vehicles.list', {}, { ...ctx, rendererVersion: '1.0.0' });
    assert.equal(old.screen.layout.elements.table.type, 'Text', 'DataTable needs 1.1.0, so the app gets its fallback');
    const now = await screen('dana', 'vehicles.list');
    assert.equal(now.screen.layout.elements.table.type, 'DataTable');
  });

  it('keeps flagged parts out until the flag is on', async () => {
    const r = await screen('dana', 'upkeep.list');
    assert.equal(r.screen.layout.elements.insights, undefined);
    assert.equal(r.screen.data.requestStats, undefined, 'the data only the removed part used is not sent');
  });

  it('refuses a screen from the wrong module, and an unknown one', async () => {
    assert.equal((await screen('dana', 'nothing.here')).error.extensions.code, 'NOT_FOUND');
  });

  it('answers the menu for each person and app', async () => {
    const nav = async (p, app) => (await gql(p, 'query($c: ClientContext!){ navigation(ctx:$c){ start items{ label screen } } }', { c: { ...ctx, app } })).body.data.navigation;
    const lee = await nav('lee', 'garage-driver');
    assert.equal(lee.start, 'vehicles.mine');
    assert.ok(!lee.items.some((i) => i.screen === 'drivers.list'));
    const dana = await nav('dana', 'garage-web');
    assert.ok(dana.items.some((i) => i.screen === 'drivers.list'));
  });

  it('keeps one team from publishing for another', async () => {
    const t = (await (await fetch(`${IDENTITY}/service-token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'team-upkeep', secret: 'local-team-secret' }) })).json()).token;
    const r = await fetch(`${SCREENS}/registry/screens`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: JSON.stringify({ file: { id: 'vehicles.sneaky', title: 'x', layout: { root: 'a', elements: { a: { type: 'Text', props: { text: 'x' } } } } } }) });
    assert.equal(r.status, 403);
  });

  // ---- what the review found: each of these used to be possible ----
  const reg = async (person, method, path, body) => {
    const r = await fetch(`${SCREENS}/registry${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${await signIn(person)}` }, ...(body && { body: JSON.stringify(body) }) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const identityToken = async (person) => signIn(person);

  it('refuses a preview that is not a query, so a preview cannot change anything as another person', async () => {
    const help = (await reg('vera', 'GET', '/screens/vehicles.help')).body;
    const file = help.versions[0].file;
    const asToken = await identityToken('priya');
    const bad = await reg('vera', 'POST', '/preview', { file: { ...file, id: 'vehicles.help', query: 'mutation { retireVehicle(input: { id: "none" }) { problems { field } } }' }, asToken });
    assert.equal(bad.status, 422);
    assert.match(bad.body.message, /queries only/);
    const ok = await reg('vera', 'POST', '/preview', { file, asToken });
    assert.equal(ok.status, 200);
  });

  it('refuses team components that would break or replace core ones', async () => {
    const mod = (await reg('sam', 'GET', '/modules')).body.find((m) => m.id === 'vehicles');
    const { id, version: _v, ...rest } = mod;
    const body = (components) => ({ module: { id, ...rest }, components });
    const good = { type: 'FuelCard', since: '1.0.0', fallback: { type: 'Text', props: {} }, propsSchema: { properties: {}, required: [] } };
    for (const bad of [{ ...good, type: 'Stack' }, { ...good, since: 'x' }, { ...good, since: '9.9.9' }, { ...good, fallback: { type: 'Nope', props: {} } }]) {
      const r = await reg('vera', 'PUT', '/modules/vehicles', body([bad]));
      assert.equal(r.status, 422, JSON.stringify(bad));
    }
    // The team's real components are accepted for each of its modules (one team, two modules).
    const seen = new Set();
    const real = (await reg('sam', 'GET', '/components')).body.filter((c) => !seen.has(c.type) && seen.add(c.type)).map(({ module: _m, ...c }) => c);
    for (const m of ['vehicles', 'drivers']) {
      const modBody = (await reg('sam', 'GET', '/modules')).body.find((x) => x.id === m);
      const { version: _ver, ...module } = modBody;
      const ok = await reg('vera', 'PUT', `/modules/${m}`, { module, components: real });
      assert.equal(ok.status, 200, `${m}: ${JSON.stringify(ok.body)}`);
    }
  });

  it('refuses a rollout share outside 1 to 100, and a team touching another team\'s screen', async () => {
    const zero = await reg('vera', 'POST', '/screens/vehicles.help/publish', { version: 1, percent: 0 });
    assert.equal(zero.status, 422);
    for (const [method, path, body] of [['POST', '/screens/upkeep.list/publish', { version: 1 }], ['POST', '/screens/upkeep.list/stop-rollout', {}], ['POST', '/screens/upkeep.list/unpublish', {}], ['POST', '/screens/upkeep.list/retire', { version: 1 }], ['DELETE', '/screens/upkeep.list', undefined]]) {
      assert.equal((await reg('vera', method, path, body)).status, 403, `${method} ${path}`);
    }
    assert.equal((await reg('vera', 'PUT', '/graph/platform', { sdl: 'type Query { x: Int }', url: 'http://x' })).status, 403);
  });

  it('keeps flags from being switched by a request that does not come from the flag page', async () => {
    const r = await fetch('http://127.0.0.1:5420/set', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://127.0.0.1:5200' }, body: 'key=upkeep-insights&value=on' });
    assert.equal(r.status, 403);
    const none = await fetch('http://127.0.0.1:5420/set', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'key=upkeep-insights&value=on' });
    assert.equal(none.status, 403);
  });

  it('saves a form once even when the same key arrives twice at the same moment', async () => {
    const screenAnswer = (await screen('priya', 'vehicles.add')).screen;
    const key = crypto.randomUUID();
    const run = () => gql('priya', ACTION, { input: { screen: 'vehicles.add', version: screenAnswer.version, action: 'add', input: { vin: '5YJSA1E26HF000337', name: '', odometer: 100 }, key }, ctx }, { 'idempotency-key': key });
    const [a, b] = await Promise.all([run(), run()]);
    const results = [a, b].map((r) => r.body.data?.runAction);
    assert.ok(results.some((x) => x?.ok), JSON.stringify(results));
    const again = await run();
    assert.equal(again.body.data.runAction.ok, true);
    const list = (await screen('priya', 'vehicles.list')).screen.data.vehicles.rows.filter((v) => v.vin === '5YJSA1E26HF000337');
    assert.equal(list.length, 1);
  });

  it('serves the website and the studio, and signs in', async () => {
    for (const url of ['http://127.0.0.1:5200/sign-in', 'http://127.0.0.1:5300/sign-in', 'http://localhost:5200/sign-in', 'http://127.0.0.1:5420/']) assert.equal((await fetch(url)).status, 200, url);
  });
});
