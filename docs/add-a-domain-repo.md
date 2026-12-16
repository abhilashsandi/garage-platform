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
