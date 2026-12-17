# Add a team repo

```
cd garage-platform
npm run domain:new -- fuel
cd ../garage-fuel
npm install
npm run check
cd ../garage-platform
npm run docker:up
```

`domain:new` makes `garage-fuel` next to the platform, with one module, one screen, a subgraph, a stub backend, the Docker files, the page generator, and the platform's package files in `vendor/`. `docker:up` finds it and starts it with the others, and its first page, `fuel.home`, appears at `/fuel/home` once the platform team adds `fuel` to an app's profile (in the studio's Profiles page as Sam; the files in `profiles/` only start a profile the first time, and never overwrite one that is already stored). The first page asks for no permission, so any signed-in person can open it; give your real screens a permission, and add it to the people who should have it. The team signs in to publish as `team-<name>`, with the namespace `<name>`, with no change to the sign-in stub.

Pick ports that nobody uses: `--graph-port 5700 --service-port 5710` are the defaults.

## What you get

```
module.json         what the module offers
screens/            JSON screens
graph/              the team's subgraph (schema.graphql, resolvers)
service/            the team's backend. The generated one keeps data in memory so it starts at once; for a database copy the pattern in garage-vehicles
contracts/          openapi.yaml: the service's API, for the real service to follow
components/         your own components (components.json, web/, native/)
vendor/             the platform's package files; update with npm run platform:update
docker-compose.yml  and docker-compose.dev.yml for live changes
```

## Rules between teams

- Never import another team's code. Meet only at contracts: the graph, `contracts/openapi.yaml`, events.
- A schema change may only add. The registry refuses one that does not join the other teams' schemas, or that would break a screen version that can still be shown (rollback included).
- Check permissions in the graph and again in the service. The business comes from the token (`x-garage-tenant` for your backend), never from what an app sends.
- The service is on your team's own Docker network; only your subgraph can reach it.

## Your own component

Put the definition in `components/components.json` (type, since, props, a fallback for older apps) and the drawing in `components/web/Name.tsx` and `components/native/Name.tsx`. `docker:up` copies them into the apps. An older app draws the fallback. See `garage-vehicles/components` for `VinCard`.

## Packages and the lock file

The image is built with `npm ci`, from `package-lock.json`, so a new release of a package cannot change or break a build on its own. So run `npm install` before the first build, and commit `package-lock.json` whenever you add or update a package.

## Giving your service its own database

`garage-vehicles` and `garage-upkeep` each have their own DynamoDB (DynamoDB Local in Docker, apart from the platform's registry). To do the same in a new repo:

1. `npm install @aws-sdk/client-dynamodb @aws-sdk/lib-dynamodb`.
2. Copy `service/src/db.ts` from `garage-vehicles`: the client, a table created on first start (`migrate()`, which also puts in starting data), and one function per thing the service needs. A business's data is one partition (`T#<business>`), so a list is one query.
3. In `docker-compose.yml` copy the `*-db` service (DynamoDB Local on your private network, with a volume), set `DYNAMO_ENDPOINT` on your service, and make the service wait for it.
4. Call `await migrate()` before the service starts listening.

Only your service uses the database. Another team never does; they go through your graph.

## Tests in your repo

Each team repo has its own tests (`npm test`, in `service/src/service.test.ts`). They start your service in-process against your own database, in a table of their own, and never call an outside service: set `NHTSA_OFFLINE=1`, or whatever switch your adapter has, and the recorded answers in `service/fixtures` are used. Start your database first (`docker compose up -d <name>-db`; the tests expect it on your published port). Test at least: a call without the internal secret is refused; one business never sees another's items; a repeated press with the same `Idempotency-Key` changes things once; and each rule your service owns.

Your CI (`.github/workflows/ci.yml`) starts DynamoDB Local as a service container on the same port and runs `npm test`, so the tests run on every pull request.

## Your subgraph's token

The gateway gives your subgraph a token made for it alone (`garage:<name>`, two minutes), not the person's own. `startSubgraph` from `@garage/subgraph-kit` checks that for you: name your graph `<name>-graph` and register it as `<name>`. If your subgraph needs to ask the graph a question as the person, do it as a screen `check` instead (see [add a screen](add-a-screen.md)).

## A driver sees their own vehicle only

If a role should see only what is theirs, filter in your subgraph, not in the screen: see `ownOnly` in `garage-vehicles/graph/src/server.ts` (list, lookup by id and entity reference all use it). A screen can hide a button; only the subgraph can stop a person asking for the data.

## Boundaries: `garage lint`

`npm run check` in a team repo runs `garage lint` before the screen checks. It reads every source file and refuses:

- **The graph importing the service, or the service importing the graph.** They meet over HTTP only; that is what keeps the team's database private to its service.
- **A relative import that leaves the repository** (`../../garage-platform/...`). Shared code comes from a platform package.
- **A platform package a team may not use.** A team takes `@garage/subgraph-kit`, `@garage/screen-schema`, `@garage/design-tokens` and `@garage/cli`, and nothing else.
- **One module importing another** when a repo keeps its modules in `modules/<id>/` folders. Modules meet in the graph, not in code.

The platform has the same idea for itself in `npm run lint` (`scripts/lint-boundaries.mjs`, part of `npm run check` and CI): apps do not import apps, packages do not import apps, the packages that run on a server import no UI library, the web components and the phone components stay apart, and the web code uses only design tokens (a bracket value such as `p-[13px]` or Tailwind's own `bg-red-500` is refused). The engine is `packages/cli/src/lint.ts`, with tests that break each rule on purpose.

## Changing who has what: `assignDriver`

`garage-vehicles` shows a change that touches two records and must not half-happen. A driver has one vehicle, so `assignDriver` writes the vehicle, the driver, and the driver who had the vehicle before in **one DynamoDB transaction** with conditions (the vehicle's version, and "this driver is free"). A driver who already has a vehicle is refused with the name, a stale version says "Someone changed this", and a second business's driver is not found. See `assignDriver` in `service/src/db.ts` and its tests.

## The contract: `contracts/<name>.openapi.json`

Your service's REST API is written down as an OpenAPI 3.1 file, and your tests hold the service to it. `compareRoutes(app, contract)` from `@garage/subgraph-kit` lists every route the service has that the file lacks, and every route in the file that the service lacks. `checkAnswer(contract, method, path, status, body)` checks one real answer against the schema the file promises for that status. Add a route, or change an answer, and the test fails until the file says so. The file also tells another reader what each call needs (the internal secret, the business) and what each answer means (`422` carries `problems`, a stale `expectedVersion` says "Someone changed this"). `garage-vehicles/contracts/vehicles.openapi.json` is the example; `npm run domain:new` writes a small one with its test.

Not done: a typed client generated from the file for the subgraph's calls (`openapi-typescript` would do it). The subgraph builds its paths by hand today, so the contract test is what keeps the two honest.

## Tracing in your repo

Pass the trace on in your subgraph (`callBackend(url, { trace: base.traceparent })`) and add `app.use(tracingMiddleware('<name>-service', { log: true }))` to your service. Your calls then show in Jaeger under the page that made them, and your service's log lines carry the trace id. See [tracing](tracing.md).

## The platform's own tests use a made-up module

`packages/sample` (`@garage/sample`) is the module the platform's tests are written against: `sample.help`, `sample.detail`, a flag, a schema. No platform test names a vehicle, so the platform builds and passes with no team repo next to it, and `npm run check` fails if a test names one (`scripts/no-business.mjs` reads tests too). Use `sampleScreen()` and `SAMPLE_PERSON` in a new platform test instead of inventing ids.

