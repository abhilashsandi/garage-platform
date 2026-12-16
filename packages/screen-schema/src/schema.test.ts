import { describe, expect, it } from 'vitest';
import { buildSchema } from 'graphql';
import { checkModuleFile, checkScreenFile, componentTable, components, CORE_TYPES, covered, formatValue, keepOnly, minRendererFor, propProblems, pruneLayout, queryShape, specFor, statePaths } from './index.js';

const base = {
  id: 'vehicles.detail', title: 'Vehicle',
  params: { id: { type: 'id', required: true } },
  query: 'query ($id: ID!) { vehicle(id: $id) { name recalls(first: 5) { title } } }',
  layout: { root: 'page', elements: { page: { type: 'Stack', props: {}, children: ['t', 'list'] }, t: { type: 'Heading', props: { text: { $state: '/vehicle/name' } } }, list: { type: 'DataList', props: { rows: { $state: '/vehicle/recalls' }, primary: 'title' } } } },
};
const module = { id: 'vehicles', owner: 'team-vehicles', screens: ['vehicles.detail'], nav: [], subgraph: 'vehicles', flags: ['vehicles-costs'] };
const graph = buildSchema('type Recall { title: String } type Vehicle { name: String recalls(first: Int!): [Recall!] } type Query { vehicle(id: ID!): Vehicle }');

describe('screen files', () => {
  it('pass when they are right', () => expect(checkScreenFile(base, { module, graph })).toEqual([]));
  it('say which component or prop is wrong', () => {
    const bad = structuredClone(base) as typeof base;
    bad.layout.elements.t.props = { txt: 'x' } as never;
    expect(checkScreenFile(bad).join('\n')).toMatch(/layout\.elements\.t\.props: .*text/);
  });
  it('refuse a path the query does not return', () => {
    const bad = structuredClone(base) as typeof base;
    bad.layout.elements.t.props = { text: { $state: '/vehicle/nme' } } as never;
    expect(checkScreenFile(bad)).toContain('layout: /vehicle/nme is not returned by the query');
  });
  it('refuse a query the graph does not answer, and a name outside the namespace, and an unlisted flag', () => {
    expect(checkScreenFile({ ...base, query: 'query ($id: ID!) { vehicle(id: $id) { nope } }' }, { graph }).join()).toMatch(/nope/);
    expect(checkScreenFile({ ...base, id: 'upkeep.detail' }, { module }).join()).toMatch(/outside the namespace/);
    const flagged = structuredClone(base) as typeof base & { layout: { elements: Record<string, unknown> } };
    (flagged.layout.elements.t as Record<string, unknown>).flag = 'vehicles-nope';
    expect(checkScreenFile(flagged, { module }).join()).toMatch(/not listed in this module/);
  });
  it('refuse loops, orphans, deep queries and screens that load screens', () => {
    const loop = structuredClone(base) as typeof base;
    (loop.layout.elements.list as Record<string, unknown>).children = ['page'];
    expect(checkScreenFile(loop).join()).toMatch(/cannot have children|used twice/);
    expect(checkScreenFile({ ...base, query: '{ screen(id: "x", ctx: {app:"a"}) { id } }' }).join()).toMatch(/keeps/);
    expect(checkScreenFile({ ...base, query: `query ($id: ID!) { ${'a { '.repeat(9)}x${' }'.repeat(9)} }` }).join()).toMatch(/levels deep/);
  });
  it('know every component\'s example is valid', () => {
    for (const type of CORE_TYPES) expect(propProblems(type, components[type].example), type).toEqual([]);
  });
});

describe('module files', () => {
  it('need nav entries that name listed screens, and flags in the module namespace', () => {
    expect(checkModuleFile(module)).toEqual([]);
    expect(checkModuleFile({ ...module, nav: [{ label: 'x', screen: 'vehicles.other' }] }).join()).toMatch(/not in screens/);
    expect(checkModuleFile({ ...module, flags: ['upkeep-x'] }).join()).toMatch(/must start with/);
  });
});

describe('versions', () => {
  it('give a layout the oldest renderer along each fallback chain', () => {
    const table = componentTable();
    expect(minRendererFor({ elements: { a: { type: 'Stack', props: {} } } }, table)).toBe('1.0.0');
    expect(minRendererFor({ elements: { a: { type: 'Chart', props: { rows: { $state: '/x' }, label: 'a', value: 'b' } } } }, table)).toBe('1.0.0');
    expect(minRendererFor({ elements: { a: { type: 'Chart', props: { rows: { $state: '/x' }, label: 'a', value: 'b' }, fallback: undefined } } }, componentTable())).toBe('1.0.0');
  });
  it('swap in fallbacks for an older app, and keep the new component for a current one', () => {
    const layout = { root: 'a', elements: { a: { type: 'DataTable', props: { rows: { $state: '/r' }, columns: [{ field: 'x', label: 'X' }] } } } };
    expect(specFor(layout, '1.0.0').elements.a!.type).toBe('Text');
    expect(specFor(layout, '1.1.0').elements.a!.type).toBe('DataTable');
  });
});

describe('what a person may not have', () => {
  it('is removed with everything under it, and flags work the same way', () => {
    const layout = { root: 'a', elements: { a: { type: 'Stack', props: {}, children: ['b', 'c'] }, b: { type: 'Text', props: { text: 'x' }, requires: 'drivers:license' }, c: { type: 'Text', props: { text: 'y' }, flag: 'vehicles-costs' } } } as never;
    const none = pruneLayout(layout, { permissions: [], flags: new Set() }) as { elements: Record<string, { children?: string[] }> };
    expect(Object.keys(none.elements)).toEqual(['a']);
    expect(none.elements.a!.children).toEqual([]);
    expect(Object.keys((pruneLayout(layout, { permissions: ['drivers:license'], flags: new Set(['vehicles-costs']) }) as { elements: object }).elements)).toEqual(['a', 'b', 'c']);
  });
});

describe('state helpers', () => {
  it('find the paths a layout reads, and keep only the data they name', () => {
    expect(statePaths(base.layout.elements)).toEqual(['/vehicle/name', '/vehicle/recalls']);
    const data = { vehicle: { name: 'Van', recalls: [{ title: 'a' }], secret: 1 }, other: 2 };
    expect(keepOnly(data, [['vehicle', 'name']])).toEqual({ vehicle: { name: 'Van' } });
    expect(covered('/vehicle/recalls/0/title', queryShape(base.query).shape)).toBe(true);
    expect(covered('/vehicle/nope', queryShape(base.query).shape)).toBe(false);
  });
  it('format raw values the same on every platform', () => {
    expect(formatValue(98210, 'distance')).toBe('98,210 mi');
    expect(formatValue('2019-02-11', 'date')).toBe('Feb 11, 2019');
    expect(formatValue(0.62, 'money')).toBe('$0.62');
    expect(formatValue(null, 'number')).toBe('');
  });
});
