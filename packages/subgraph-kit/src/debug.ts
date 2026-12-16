/**
 * A debug level that shows what services say to each other. It is off unless GARAGE_DEBUG names what to show:
 *
 *   graphql   every GraphQL operation a service sends (the website's server, the screen service's own queries and
 *             actions): the query, the variables, and the answer
 *   http      every call a service makes to a REST service or to the registry: the path, the status, the answer
 *   all       both
 *
 * `npm run docker:dev -- --debug` turns on graphql; `--debug=all` both. A server-rendered page makes its calls on the
 * server, where the browser's network tab cannot see them. This is where they show.
 *
 * It has no dependencies, so the Next.js apps can import it (`@garage/subgraph-kit/debug`) without the rest of the kit.
 * A token, password, secret or cookie in a value is hidden. Headers are never printed.
 */
export type DebugKind = 'graphql' | 'http';

const names = () => String(process.env['GARAGE_DEBUG'] ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
export const debugOn = (kind: DebugKind): boolean => {
  const on = names();
  return on.includes('all') || on.includes('1') || on.includes('true') || on.includes(kind);
};

const SECRET = /token|password|secret|authorization|cookie/i;
const MAX = () => Math.max(200, Number(process.env['GARAGE_DEBUG_MAX'] ?? 2000) || 2000);

const show = (value: unknown, limit: number): string => {
  let text: string;
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value, (key, v) => (SECRET.test(key) ? '«hidden»' : v)) ?? '';
  } catch {
    text = String(value);
  }
  return text.length > limit ? `${text.slice(0, limit)} … (${text.length - limit} more characters; GARAGE_DEBUG_MAX raises the limit)` : text;
};

const squash = (query: string) => query.replace(/\s+/g, ' ').trim();
const word = (status: number) => (status >= 500 ? `${status} FAILED` : status >= 400 ? `${status} refused` : String(status));

export interface GraphqlCall {
  /** Who sent it, and where to: 'web → gateway'. */
  route: string;
  query: string;
  variables?: unknown;
  status: number;
  ms: number;
  /** The whole answer: { data, errors }. */
  answer?: unknown;
  traceId?: string | undefined;
}

export function debugGraphql(call: GraphqlCall): void {
  if (!debugOn('graphql')) return;
  const limit = MAX();
  const errors = (call.answer as { errors?: { message: string }[] } | undefined)?.errors;
  const lines = [
    `┌ graphql  ${call.route}   ${word(call.status)}   ${call.ms} ms${call.traceId ? `   trace ${call.traceId}` : ''}`,
    `│ query      ${show(squash(call.query), limit)}`,
    `│ variables  ${show(call.variables ?? {}, limit)}`,
    ...(errors?.length ? [`│ errors     ${show(errors.map((e) => e.message), limit)}`] : []),
    `└ answer     ${show(call.answer ?? '(no answer)', limit)}`,
  ];
  console.log(lines.join('\n'));
}

export interface HttpCall {
  route: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  request?: unknown;
  answer?: unknown;
  traceId?: string | undefined;
}

export function debugHttp(call: HttpCall): void {
  if (!debugOn('http')) return;
  const limit = MAX();
  const lines = [
    `┌ http     ${call.route}   ${call.method} ${call.path}   ${word(call.status)}   ${call.ms} ms${call.traceId ? `   trace ${call.traceId}` : ''}`,
    ...(call.request === undefined ? [] : [`│ sent       ${show(call.request, limit)}`]),
    `└ answer     ${show(call.answer ?? '(no answer)', limit)}`,
  ];
  console.log(lines.join('\n'));
}
