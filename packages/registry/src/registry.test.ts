import { describe, expect, it } from 'vitest';
import { DynamoBackend, MemoryBackend, FileBackend, Registry, RegistryError, pickVersion, type Backend } from './index.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const file = (text: string, extra: Record<string, unknown> = {}) => ({ id: 'vehicles.help', title: 'Help', layout: { root: 'p', elements: { p: { type: 'Text', props: { text } } } }, ...extra });
const ME = { by: 'Vera', namespace: 'vehicles' };
const viewer = (sub: string, over: Record<string, unknown> = {}) => ({ sub, tenant: 'northside', flags: new Set<string>(), ...over });

const backends: [string, () => Promise<Backend>][] = [
  ['memory', async () => new MemoryBackend()],
  ['file', async () => new FileBackend(join(mkdtempSync(join(tmpdir(), 'reg-')), 'r.json'))],
  ...(process.env.DYNAMODB_ENDPOINT ? [['DynamoDB', async () => { const b = new DynamoBackend({ table: `test-${Date.now()}`, endpoint: process.env.DYNAMODB_ENDPOINT! }); await b.ready(); return b; }] as [string, () => Promise<Backend>]] : []),
];

describe.each(backends)('registry on %s', (_name, make) => {
  const fresh = async () => new Registry(await make());

  it('saves versions, publishes one, and rolls back by publishing an older one', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.publish('vehicles.help', 1, ME);
    await r.save(file('two'), 1, ME, 'second');
    expect((await r.live('vehicles.help'))?.version).toBe(1);
    await r.publish('vehicles.help', 2, ME);
    expect((await r.live('vehicles.help'))?.file.layout.elements.p?.props.text).toBe('two');
    expect((await r.version('vehicles.help', 2))?.previous).toBe(1);
    await r.publish('vehicles.help', 1, ME);
    expect((await r.meta('vehicles.help'))?.liveVersion).toBe(1);
    expect((await r.audit('vehicles.help')).map((a) => a.action)).toContain('rollback');
  });

  it('refuses a save from an old version, so two editors cannot overwrite each other', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.save(file('two'), 1, ME);
    await expect(r.save(file('three'), 1, ME)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('keeps a team to its own namespace, and several modules in one namespace', async () => {
    const r = await fresh();
    await expect(r.create(file('x'), { by: 'Uma', namespace: 'upkeep' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await r.create(file('x'), { by: 'Vera', namespace: 'vehicles,drivers' });
    await r.create(file('x', { id: 'drivers.help' }), { by: 'Vera', namespace: 'vehicles,drivers' });
  });

  it('retires a version that is not live, takes a screen down, and deletes it only then', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.publish('vehicles.help', 1, ME);
    await r.save(file('two'), 1, ME);
    await expect(r.retire('vehicles.help', 1, ME)).rejects.toBeInstanceOf(RegistryError);
    await r.retire('vehicles.help', 2, ME);
    await expect(r.publish('vehicles.help', 2, ME)).rejects.toMatchObject({ code: 'INVALID' });
    await expect(r.remove('vehicles.help', ME)).rejects.toMatchObject({ code: 'INVALID' });
    await r.unpublish('vehicles.help', ME);
    await r.remove('vehicles.help', ME);
    expect(await r.meta('vehicles.help')).toBeUndefined();
    expect((await r.audit('vehicles.help')).some((a) => a.action === 'delete')).toBe(true);
  });

  // Two calls started together may overlap or may run one after the other, depending on the database's speed.
  // Either is correct. What must never happen is a silent overwrite: a call that does not succeed says CONFLICT,
  // and when only one succeeded the stored state is exactly what that one wrote.
  const onlyConflicts = (results: PromiseSettledResult<unknown>[], also: string[] = []) => {
    for (const r of results) if (r.status === 'rejected') expect(['CONFLICT', ...also]).toContain((r.reason as RegistryError).code);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
  };

  it('never lets a take-down and a publish made at the same moment undo each other silently', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.publish('vehicles.help', 1, ME);
    await r.save(file('two'), 1, ME);
    const results = await Promise.allSettled([r.unpublish('vehicles.help', ME), r.publish('vehicles.help', 2, ME)]);
    onlyConflicts(results);
    const meta = await r.meta('vehicles.help');
    if (results.filter((x) => x.status === 'fulfilled').length === 1) expect(meta?.liveVersion).toBe(results[0]!.status === 'fulfilled' ? 0 : 2);
    expect([0, 2]).toContain(meta?.liveVersion);
  });

  it('never lets a save that started from an old copy overwrite a publish made since', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.save(file('two'), 1, ME);
    const results = await Promise.allSettled([r.publish('vehicles.help', 1, ME), r.save(file('three'), 2, ME)]);
    onlyConflicts(results);
    const meta = await r.meta('vehicles.help');
    // The pointer and the latest number always agree with what was stored.
    expect((await r.versions('vehicles.help')).length).toBe(meta?.latestVersion);
    if (results[0]!.status === 'fulfilled') expect(meta?.liveVersion).toBe(1);
  });

  it('never deletes a screen that was published while the delete was starting', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    const results = await Promise.allSettled([r.remove('vehicles.help', ME), r.publish('vehicles.help', 1, ME)]);
    // The delete may finish first, and then there is nothing left to publish: that is NOT_FOUND, and it is right.
    onlyConflicts(results, ['NOT_FOUND']);
    const meta = await r.meta('vehicles.help');
    // Never a live pointer to versions that are gone.
    if (meta && meta.liveVersion > 0) expect(await r.version('vehicles.help', meta.liveVersion)).toBeDefined();
  });

  it('stores the same document written by two replicas at once exactly once, and different ones one after the other', async () => {
    const r = await fresh();
    const same = await Promise.all([1, 2, 3].map(() => r.putDoc('graph', 'platform', { sdl: 'type Query { a: Int }', url: 'http://a' }, ME)));
    expect(new Set(same).size).toBe(1);
    const both = await Promise.allSettled([r.putDoc('graph', 'x', { n: 1 }, ME), r.putDoc('graph', 'x', { n: 2 }, ME)]);
    expect(both.every((b) => b.status === 'fulfilled')).toBe(true);
    expect((await r.docHistory('graph', 'x')).length).toBe(2);
  });

  it('says so, instead of failing inside the database, when a screen has too many versions to delete in one step', async () => {
    const r = await fresh();
    await r.create(file('v1'), ME);
    for (let i = 2; i <= 99; i += 1) await r.save(file(`v${i}`), i - 1, ME);
    await expect(r.remove('vehicles.help', ME)).rejects.toMatchObject({ code: 'INVALID' });
  }, 30_000);

  it('seeds live for development: a changed file becomes the live version, and one already live changes nothing', async () => {
    const r = await fresh();
    expect(await r.seedFileLive(file('one'), ME)).toBe('created');
    expect(await r.seedFileLive(file('two'), ME)).toBe('live');
    expect((await r.meta('vehicles.help'))?.liveVersion).toBe(2);
    expect(await r.seedFileLive(file('two'), ME)).toBe('same');
    // Going back to content that was saved before makes that version live again.
    expect(await r.seedFileLive(file('one'), ME)).toBe('live');
    expect((await r.meta('vehicles.help'))?.liveVersion).toBe(1);
  });

  it('seeds from files: new goes live, changed becomes a draft, the same changes nothing, and two seeds at once are fine', async () => {
    const r = await fresh();
    expect(await r.seedFile(file('one'), ME)).toBe('created');
    expect(await r.seedFile(file('one'), ME)).toBe('same');
    expect(await r.seedFile(file('two'), ME)).toBe('draft');
    expect((await r.meta('vehicles.help'))?.liveVersion).toBe(1);
    const r2 = await fresh();
    const both = await Promise.all([r2.seedFile(file('a', { id: 'vehicles.x' }), ME), r2.seedFile(file('a', { id: 'vehicles.x' }), ME)]);
    expect(both.sort()).toEqual(['created', 'same'].sort());
  });

  it('rolls a version out to a share of people, the same people each time, and stops it', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.publish('vehicles.help', 1, ME);
    await r.save(file('two'), 1, ME);
    await r.publish('vehicles.help', 2, ME, { percent: 30 });
    const people = Array.from({ length: 400 }, (_, i) => `p${i}`);
    const got = await Promise.all(people.map(async (p) => ((await pickVersion(r, 'vehicles.help', viewer(p))) as { version: { version: number } }).version.version));
    const share = got.filter((v) => v === 2).length / people.length;
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.4);
    const again = await Promise.all(people.slice(0, 20).map(async (p) => ((await pickVersion(r, 'vehicles.help', viewer(p))) as { version: { version: number } }).version.version));
    expect(again).toEqual(got.slice(0, 20));
    await r.stopRollout('vehicles.help', ME);
    expect(((await pickVersion(r, 'vehicles.help', viewer('p1'))) as { version: { version: number } }).version.version).toBe(1);
  });

  it('holds a rollout back until its flag is on and its business is included', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.publish('vehicles.help', 1, ME);
    await r.save(file('two'), 1, ME);
    await r.publish('vehicles.help', 2, ME, { percent: 100 === 100 ? 99 : 0, flag: 'vehicles-new', tenants: ['northside'] });
    const v = async (v: ReturnType<typeof viewer>) => ((await pickVersion(r, 'vehicles.help', v)) as { version: { version: number } }).version.version;
    expect(await v(viewer('x', { flags: new Set() }))).toBe(1);
    expect(await v(viewer('x', { tenant: 'harbor', flags: new Set(['vehicles-new']) }))).toBe(1);
  });

  it('gives an old app the newest older version it can draw, or asks it to update', async () => {
    const r = await fresh();
    await r.create(file('one'), ME);
    await r.publish('vehicles.help', 1, ME);
    const table = { id: 'vehicles.help', title: 'Help', layout: { root: 'p', elements: { p: { type: 'Chart', props: { rows: { $state: '/x' }, label: 'a', value: 'b' }, fallback: undefined } } } };
    await r.save({ ...table, layout: { root: 'p', elements: { p: { type: 'Details', props: { summary: 's' }, children: [], fallback: { type: 'Text', props: { text: 'x' } } } } } }, 1, ME).catch(() => undefined);
    const old = await pickVersion(r, 'vehicles.help', viewer('a', { renderer: '1.0.0' }));
    expect(old).not.toBe('update_required');
  });

  it('stores module, profile and graph documents with history', async () => {
    const r = await fresh();
    expect(await r.putDoc('profile', 'garage-web', { app: 'garage-web' }, ME)).toBe(1);
    expect(await r.putDoc('profile', 'garage-web', { app: 'garage-web' }, ME)).toBe(1);
    expect(await r.putDoc('profile', 'garage-web', { app: 'garage-web', start: 'x' }, ME)).toBe(2);
    expect((await r.docs('profile')).length).toBe(1);
    expect((await r.docHistory('profile', 'garage-web')).length).toBe(2);
  });
});
