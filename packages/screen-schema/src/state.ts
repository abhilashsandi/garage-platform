import { z } from 'zod';

const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor']);

/** A place in a screen's state, as a JSON Pointer such as `/order/name`. Plain names only. */
export const StatePath = z
  .string()
  .regex(/^(\/[A-Za-z0-9_-]+)+$/, 'must look like /order/name')
  .refine((path) => !path.split('/').some((part) => FORBIDDEN.has(part)), 'must not name a prototype property');

export const StateRef = z.strictObject({ $state: StatePath });
export const BindRef = z.strictObject({ $bindState: StatePath });

/** Fixed text, or read from state when the screen is drawn. */
export const textOrState = (text: z.ZodType<string>) => z.union([text, StateRef]);

const Scalar = z.union([z.string(), z.number(), z.boolean()]);

/** When an element shows: one state path, truthy, not, equal, not equal, empty, not empty. For looks only. */
export const Visible = z.union([
  z.boolean(),
  z.strictObject({ $state: StatePath, not: z.literal(true).optional() }),
  z.strictObject({ $state: StatePath, eq: Scalar }),
  z.strictObject({ $state: StatePath, neq: Scalar }),
  z.strictObject({ $state: StatePath, empty: z.boolean() }),
]);
export type Visible = z.infer<typeof Visible>;

/** Reads a JSON Pointer such as `/order/lines/0/title` from state. */
export function readState(state: unknown, path: string): unknown {
  let value = state;
  for (const part of path.split('/').slice(1)) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, part)) return undefined;
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}

/** Writes a value at a path, copying what it passes through. Used for form fields. */
export function writeState<T extends Record<string, unknown>>(state: T, path: string, value: unknown): T {
  const parts = path.split('/').slice(1);
  if (parts.some((part) => FORBIDDEN.has(part))) return state;
  const copy = (node: unknown, rest: string[]): unknown => {
    const [head, ...tail] = rest;
    const base = typeof node === 'object' && node !== null && !Array.isArray(node) ? { ...(node as Record<string, unknown>) } : {};
    base[head!] = tail.length === 0 ? value : copy(base[head!], tail);
    return base;
  };
  return copy(state, parts) as T;
}

/** Every `$state` and `$bindState` path an element tree reads. */
export function statePaths(value: unknown): string[] {
  const found = new Set<string>();
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const item = stack.pop();
    if (typeof item !== 'object' || item === null) continue;
    for (const [key, inner] of Object.entries(item)) {
      if ((key === '$state' || key === '$bindState') && typeof inner === 'string') found.add(inner);
      else stack.push(inner);
    }
  }
  return [...found].sort();
}

/**
 * A copy of `value` with only what the paths name (each path is the steps below `value`). An empty
 * path keeps everything below it. List items no path names become null so the others keep their index.
 */
export function keepOnly(value: unknown, paths: readonly (readonly string[])[]): unknown {
  if (paths.length === 0) return undefined;
  if (paths.some((path) => path.length === 0)) return value;
  const below = (step: string) => paths.filter((path) => path[0] === step).map((path) => path.slice(1));
  if (Array.isArray(value)) {
    // A number step names one row; a path that skips the index (for a row prop) applies to every row.
    const kept = value.map((item, index) => keepOnly(item, [...below(String(index)), ...below('*')]) ?? null);
    while (kept.length > 0 && kept[kept.length - 1] === null) kept.pop();
    return kept.length > 0 ? kept : undefined;
  }
  if (value && typeof value === 'object') {
    const kept = Object.fromEntries(
      Object.entries(value)
        .map(([key, inner]) => [key, keepOnly(inner, below(key))] as const)
        .filter(([, inner]) => inner !== undefined),
    );
    return Object.keys(kept).length > 0 ? kept : undefined;
  }
  return undefined;
}
