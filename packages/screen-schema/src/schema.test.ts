import { describe, expect, it } from 'vitest';
import { buildSchema } from 'graphql';
import { checkModuleFile, checkScreenFile, componentTable, components, CORE_TYPES, covered, formatValue, keepOnly, minRendererFor, propProblems, pruneLayout, queryShape, specFor, statePaths } from './index.js';

const base = {
  id: 'sample.detail', title: 'Item',
  params: { id: { type: 'id', required: true } },
  query: 'query ($id: ID!) { item(id: $id) { name notes(first: 5) { title } } }',
  layout: { root: 'page', elements: { page: { type: 'Stack', props: {}, children: ['t', 'list'] }, t: { type: 'Heading', props: { text: { $state: '/item/name' } } }, list: { type: 'DataList', props: { rows: { $state: '/item/notes' }, primary: 'title' } } } },
};
const module = { id: 'sample', owner: 'team-samples', screens: ['sample.detail'], nav: [], subgraph: 'sample', flags: ['sample-costs'] };
const graph = buildSchema('type Note { title: String } type Item { name: String notes(first: Int!): [Note!] } type Query { item(id: ID!): Item }');

describe('screen files', () => {
  it('pass when they are right', () => expect(checkScreenFile(base, { module, graph })).toEqual([]));
  it('say which component or prop is wrong', () => {
    const bad = structuredClone(base) as typeof base;
    bad.layout.elements.t.props = { txt: 'x' } as never;
    expect(checkScreenFile(bad).join('\n')).toMatch(/layout\.elements\.t\.props: .*text/);
  });
  it('refuse a path the query does not return', () => {
    const bad = structuredClone(base) as typeof base;
    bad.layout.elements.t.props = { text: { $state: '/item/nme' } } as never;
    expect(checkScreenFile(bad)).toContain('layout: /item/nme is not returned by the query');
  });
  it('refuse a query the graph does not answer, and a name outside the namespace, and an unlisted flag', () => {
    expect(checkScreenFile({ ...base, query: 'query ($id: ID!) { item(id: $id) { nope } }' }, { graph }).join()).toMatch(/nope/);
    expect(checkScreenFile({ ...base, id: 'other.detail' }, { module }).join()).toMatch(/outside the namespace/);
    const flagged = structuredClone(base) as typeof base & { layout: { elements: Record<string, unknown> } };
    (flagged.layout.elements.t as Record<string, unknown>).flag = 'samples-nope';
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
    expect(checkModuleFile({ ...module, nav: [{ label: 'x', screen: 'sample.other' }] }).join()).toMatch(/not in screens/);
    expect(checkModuleFile({ ...module, flags: ['other-x'] }).join()).toMatch(/must start with/);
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
    const layout = { root: 'a', elements: { a: { type: 'Stack', props: {}, children: ['b', 'c'] }, b: { type: 'Text', props: { text: 'x' }, requires: 'extras:license' }, c: { type: 'Text', props: { text: 'y' }, flag: 'sample-costs' } } } as never;
    const none = pruneLayout(layout, { permissions: [], flags: new Set() }) as { elements: Record<string, { children?: string[] }> };
    expect(Object.keys(none.elements)).toEqual(['a']);
    expect(none.elements.a!.children).toEqual([]);
    expect(Object.keys((pruneLayout(layout, { permissions: ['extras:license'], flags: new Set(['sample-costs']) }) as { elements: object }).elements)).toEqual(['a', 'b', 'c']);
  });
});

describe('state helpers', () => {
  it('find the paths a layout reads, and keep only the data they name', () => {
    expect(statePaths(base.layout.elements)).toEqual(['/item/name', '/item/notes']);
    const data = { item: { name: 'Van', notes: [{ title: 'a' }], secret: 1 }, other: 2 };
    expect(keepOnly(data, [['item', 'name']])).toEqual({ item: { name: 'Van' } });
    expect(covered('/item/notes/0/title', queryShape(base.query).shape)).toBe(true);
    expect(covered('/item/nope', queryShape(base.query).shape)).toBe(false);
  });
  it('format raw values the same on every platform', () => {
    expect(formatValue(98210, 'distance')).toBe('98,210 mi');
    expect(formatValue('2019-02-11', 'date')).toBe('Feb 11, 2019');
    expect(formatValue(0.62, 'money')).toBe('$0.62');
    expect(formatValue(null, 'number')).toBe('');
  });
});
