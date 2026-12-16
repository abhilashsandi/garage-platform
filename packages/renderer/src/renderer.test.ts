import { describe, expect, it } from 'vitest';
import { problemFor, createBusy, createStore, initialState, isVisible, resolveProps, runActions, sanitize, type AppActions } from './index.js';

const layout = { root: 'a', elements: { a: { type: 'Stack', props: {}, children: ['b', 'c'] }, b: { type: 'Future', props: {}, fallback: { type: 'Text', props: { text: 'old' } } }, c: { type: 'Nope', props: {} } } };

describe('renderer', () => {
  it('draws a fallback for a component this app lacks, and leaves out one with none', () => {
    const safe = sanitize(layout as never, (t) => ['Stack', 'Text'].includes(t));
    expect(safe.elements.b?.type).toBe('Text');
    expect(safe.elements.a?.children).toEqual(['b']);
    expect(safe.elements.c).toBeUndefined();
  });
  it('stops loops', () => {
    const loop = { root: 'a', elements: { a: { type: 'Stack', props: {}, children: ['b'] }, b: { type: 'Stack', props: {}, children: ['a'] } } };
    expect(sanitize(loop as never, () => true).elements.b?.children).toEqual([]);
  });
  it('fills props from state, and keeps data apart from the form', () => {
    const state = initialState({ layout: { root: 'a', elements: {}, state: { form: { name: 'x' } } }, data: { vehicle: { name: 'Van' } }, params: { id: '7' }, problems: [{ path: '/vehicle/recalls', reason: 'UNAVAILABLE' }] });
    expect(resolveProps({ text: { $state: '/vehicle/name' }, id: { $state: '/params/id' } }, state)).toEqual({ text: 'Van', id: '7' });
    expect((state.problems as Record<string, string>).vehicle_recalls).toBe('UNAVAILABLE');
    expect(problemFor({ $state: '/vehicle/recalls' }, state)).toBe('UNAVAILABLE');
    expect(problemFor({ $state: '/vehicle/name' }, state)).toBeUndefined();
    const store = createStore(state);
    store.set('/form/name', 'y');
    expect((store.get().vehicle as { name: string }).name).toBe('Van');
    expect((store.get().form as { name: string }).name).toBe('y');
  });
  it('shows by one path', () => {
    const state = { a: 1, e: [] };
    expect(isVisible({ $state: '/a' }, state)).toBe(true);
    expect(isVisible({ $state: '/e', empty: true }, state)).toBe(true);
    expect(isVisible({ $state: '/a', eq: 2 }, state)).toBe(false);
  });
  it('sends the form once per key, shows problems under their fields, and moves on when it worked', async () => {
    const store = createStore(initialState({ layout: { root: 'a', elements: {}, state: { form: { vin: 'abc' } } }, params: {}, problems: [] }));
    const calls: string[] = [];
    let ok = false;
    const app: AppActions = {
      navigate: (screen) => void calls.push(`go ${screen}`), setParams: () => {}, refresh: () => {}, toast: (m) => void calls.push(`toast ${m}`),
      submit: async (name, input, key) => { calls.push(`${name} ${JSON.stringify(input)} ${key.length > 10}`); return ok ? { ok: true, fieldProblems: [], refresh: false, navigate: { screen: 'vehicles.list' }, message: 'Saved' } : { ok: false, fieldProblems: [{ field: 'vin', message: 'Too short' }], refresh: false }; },
    };
    await runActions({ action: 'submit', params: { name: 'add' } }, store, app);
    expect((store.get().errors as Record<string, string>).vin).toBe('Too short');
    ok = true;
    await runActions({ action: 'submit', params: { name: 'add' } }, store, app);
    expect(calls).toEqual(['add {"vin":"abc"} true', 'add {"vin":"abc"} true', 'toast Saved', 'go vehicles.list']);
  });
  it('shows skeletons only for a slow call, and tells at once when calls start', async () => {
    const shown: boolean[] = [];
    const running: boolean[] = [];
    const busy = createBusy((b) => shown.push(b), (r) => running.push(r));
    await busy.track(Promise.resolve(1));
    expect(shown).toEqual([]);
    expect(running).toEqual([true, false]);
    await busy.track(new Promise((r) => setTimeout(r, 220)));
    expect(shown).toEqual([true]);
  });
});
