import { GraphQLError, GraphQLScalarType, valueFromASTUntyped } from 'graphql';
import { backendFromEnv, Registry } from '@garage/registry';
import { createLogger, startSubgraph, type BaseContext } from '@garage/subgraph-kit';
import { buildScreen, checkContextFor, type ClientCtx, type Deps } from './build.js';
import { navigationFor, runAction, type RunActionInput } from './actions.js';
import { createFlags } from './flags.js';
import { createGraphCache } from './graph.js';
import { registryApi } from './registry-api.js';
import { sdl, typeDefs } from './schema.js';

const log = createLogger('screen-service');
const port = Number(process.env.PORT ?? 5410);
const jwksUrl = process.env.IDENTITY_JWKS_URL ?? 'http://identity:5430/jwks.json';

const backend = await backendFromEnv();
let deps: Deps;
const registry = new Registry(backend, () => checkContextFor(deps)());
const graphCache = createGraphCache(registry);
const flags = await createFlags(process.env.FLAGS_URL, log);
deps = { registry, graphs: graphCache, flags, gatewayUrl: process.env.GATEWAY_URL ?? 'http://gateway:5400/graphql' };

const JSONScalar = new GraphQLScalarType({ name: 'JSON', serialize: (v) => v, parseValue: (v) => v, parseLiteral: (ast, variables) => valueFromASTUntyped(ast, variables) });
const who = (ctx: BaseContext) => ({ principal: ctx.principal, token: ctx.token, requestId: ctx.requestId, traceparent: ctx.traceparent });
const reject = (ctx: BaseContext) => {
  if (ctx.inner) throw new GraphQLError("A screen's own query cannot load screens.", { extensions: { code: 'FORBIDDEN' } });
};

// The platform's own part of the graph is published like any team's.
await registry.putDoc('graph', 'platform', { sdl, url: process.env.SELF_URL ?? 'http://screens:5410/graphql' }, { by: 'screen-service', namespace: '*' });

const { app } = await startSubgraph({
  name: 'screen-service',
  // The screen service acts for the person, so it takes the person's own token.
  audience: 'garage',
  port,
  typeDefs,
  jwksUrl,
  ready: async () => (await registry.list(), true),
  resolvers: {
    JSON: JSONScalar,
    Query: {
      screen: async (_: unknown, args: { id: string; params?: Record<string, unknown>; ctx: ClientCtx }, ctx: BaseContext) => {
        reject(ctx);
        const built = await buildScreen(deps, args.id, args.params, who(ctx), args.ctx);
        ctx.log.info({ screen: args.id, version: built.version, ms: (built.info as { ms: number }).ms }, 'screen built');
        return built;
      },
      navigation: async (_: unknown, args: { ctx: ClientCtx }, ctx: BaseContext) => navigationFor(deps, who(ctx), args.ctx),
      me: async (_: unknown, __: unknown, ctx: BaseContext) => ({ ...ctx.principal, business: null }),
    },
    Mutation: {
      runAction: async (_: unknown, args: { input: RunActionInput; ctx: ClientCtx }, ctx: BaseContext) => {
        reject(ctx);
        return runAction(deps, args.input, who(ctx), args.ctx);
      },
    },
  },
});

app.get('/supergraph.graphql', async (_req, res) => {
  const composed = await deps.graphs.current();
  if (!composed.supergraph) return void res.status(503).json({ message: 'The graph does not compose.', errors: composed.errors });
  res.type('text/plain').send(composed.supergraph);
});
app.get('/graph-version', async (_req, res) => void res.json({ ok: (await deps.graphs.current()).ok }));
app.use('/registry', registryApi(deps, registry, jwksUrl, log));
log.info('screen-service ready');
