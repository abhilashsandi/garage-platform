import express from 'express';
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkAnswer, compareRoutes, routesInApp, routesInContract } from './contract.js';
import { startClientSpan, startServerSpan, startTracing, tracingMiddleware } from './tracing.js';

const PARENT = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';

describe('tracing', () => {
  startTracing('kit-test');
  it('continues the trace a caller started, with a span of its own', () => {
    const span = startServerSpan('GET /x', PARENT);
    expect(span.traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    expect(span.traceparent).toMatch(/^00-4bf92f3577b34da6a3ce929d0e0e4736-[0-9a-f]{16}-01$/);
    expect(span.traceparent).not.toContain('00f067aa0ba902b7');
    span.end();
  });

  it('starts a new trace when nobody sent one, and a client span stays in its parent\'s trace', () => {
    const fresh = startServerSpan('GET /x', undefined);
    expect(fresh.traceId).toMatch(/^[0-9a-f]{32}$/);
    const child = startClientSpan('GET /y', fresh.traceparent);
    expect(child.traceId).toBe(fresh.traceId);
    expect(child.traceparent).not.toBe(fresh.traceparent);
    child.end();
    fresh.end();
  });

  describe('the Express middleware', () => {
    let server: Server;
    let base = '';
    beforeAll(async () => {
      const app = express();
      app.use(tracingMiddleware('kit-test'));
      app.get('/x', (req, res) => void res.json({ trace: req.trace?.traceId }));
      app.get('/health', (req, res) => void res.json({ trace: req.trace?.traceId ?? null }));
      server = createServer(app);
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
      base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    });
    afterAll(() => void server.close());

    it('puts the caller\'s trace id on the response and in the request', async () => {
      const r = await fetch(`${base}/x`, { headers: { traceparent: PARENT } });
      expect(r.headers.get('x-trace-id')).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
      expect(((await r.json()) as { trace: string }).trace).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    });
    it('does not trace a health check', async () => {
      const r = await fetch(`${base}/health`);
      expect(r.headers.get('x-trace-id')).toBeNull();
    });
  });
});

describe('the contract helpers', () => {
  const doc = {
    paths: { '/things': { get: { responses: { '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } } } } }, '/things/{id}': { get: { responses: {} } } },
    components: { schemas: { Page: { type: 'object', required: ['rows'], properties: { rows: { type: 'array', items: { type: 'string' } } } } } },
  };
  const app = express();
  app.get('/things', () => undefined);
  app.get('/things/:id', () => undefined);

  it('reads the routes of the file and of the app in the same notation', () => {
    expect(routesInContract(doc as never)).toEqual(['GET /things', 'GET /things/{id}']);
    expect(routesInApp(app)).toEqual(['GET /things', 'GET /things/{id}']);
    expect(compareRoutes(app, doc as never)).toEqual([]);
  });
  it('names a route that is in only one of them', () => {
    const more = express();
    more.get('/things', () => undefined);
    more.get('/extra', () => undefined);
    expect(compareRoutes(more, doc as never)).toEqual(['GET /extra is in the service but not in the contract', 'GET /things/{id} is in the contract but not in the service']);
  });
  it('checks an answer against the schema, following references', () => {
    expect(checkAnswer(doc as never, 'get', '/things', 200, { rows: ['a'] })).toEqual([]);
    expect(checkAnswer(doc as never, 'get', '/things', 200, { rows: [1] })[0]).toContain('/rows/0 must be string');
    expect(checkAnswer(doc as never, 'get', '/things', 500, {})[0]).toContain('no 500 answer');
  });
});
