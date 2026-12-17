import { createGatewayRuntime } from '@graphql-hive/gateway';
import { createRemoteJwksSigningKeyProvider, useJWT } from '@graphql-mesh/plugin-jwt-auth';
import { GraphQLError } from 'graphql';
import type { Engine } from './engine.js';
import { limitsPlugin } from './limits.js';
import type { Narrow } from './narrow.js';
import type { SchemaSource } from './schema-file.js';

export function hiveEngine({ source, narrow, jwksUri, origins, production }: { source: SchemaSource; narrow: Narrow; jwksUri: string; origins: string[]; production: boolean }): Engine {
  const gateway = createGatewayRuntime({
    supergraph: () => source.refresh(),
    pollingInterval: Number(process.env.GRAPH_POLL_MS ?? 10_000),
    propagateHeaders: {
      async fromClientToSubgraphs({ request, subgraphName }) {
        const out: Record<string, string> = {};
        const key = request.headers.get('idempotency-key');
        if (key) out['idempotency-key'] = key;
        // The trace goes to every subgraph, so one page is one trace from here to the databases.
        const trace = request.headers.get('traceparent');
        if (trace) out['traceparent'] = trace;
        const authorization = request.headers.get('authorization');
        if (!authorization) return out;
        if (subgraphName === 'platform') {
          // The screen service acts for the person (it runs a screen's own query as them), so it gets their token.
          out['authorization'] = authorization;
          const inner = request.headers.get('x-garage-inner');
          if (inner) out['x-garage-inner'] = inner;
          return out;
        }
        // A team's subgraph gets a short token made for it alone. It cannot be replayed anywhere else.
        const token = await narrow(authorization, subgraphName);
        // Without it the subgraph would answer "sign in", and every app would send people to sign in. It is a service problem, so say so.
        if (!token) throw new GraphQLError('A service is not available right now. Try again in a moment.', { extensions: { code: 'UNAVAILABLE' } });
        out['authorization'] = `Bearer ${token}`;
        return out;
      },
    },
    plugins: () => [
      useJWT({
        signingKeyProviders: [createRemoteJwksSigningKeyProvider({ jwksUri })],
        tokenVerification: { issuer: 'garage-identity', audience: 'garage' },
        reject: { missingToken: true, invalidToken: true },
      }),
      limitsPlugin(),
    ] as never,
    upstreamTimeout: 7000,
    disableIntrospection: { disableIf: () => production },
    cors: origins.length > 0 ? { origin: origins, credentials: true, allowedHeaders: ['content-type', 'authorization', 'idempotency-key'] } : false,
    graphiql: false,
    healthCheckEndpoint: '/healthcheck',
    readinessCheckEndpoint: '/ready',
  });
  return { handle: (req, res) => gateway(req, res), hasGraph: () => Boolean(source.current()) };
}
