# The Docker containers

`npm run docker:up` starts 19 containers: eleven from the platform, and for each team a database, a backend service, a subgraph and a publish job. All ports are on `127.0.0.1`. The first block belongs to the platform repo; the second and third to the two team repos.

```
npm run docker:up        # everything below, except the table viewer
npm run docker:tools     # also the table viewer
docker ps                # see them
npm run docker:logs      # follow every container's log
```

## Platform

| Container | Port | What it does | Depends on | Stored data |
| --- | --- | --- | --- | --- |
| `dynamodb` | 5440 | DynamoDB Local. The **screen registry**: every screen version, the live pointer, rollouts, the change log, the module files, the app profiles and each team's schema | | Volume `dynamodb-data` |
| `jaeger` | 16686 | **Traces.** The gateway, the screen service and the team subgraphs send their spans here (OTLP over HTTP on 4318, inside the network), and the page at 16686 draws one page's trace as a tree. In memory: a restart clears it. The team services are on their teams' private networks and do not send spans; their log lines carry the trace id. See [tracing](tracing.md) |
| `dynamodb-admin` | 5441 | A table viewer for the registry. Only with `docker:tools` | `dynamodb` | |
| `identity` | 5430 | The **sign-in stub**. Knows the made-up people (Dana, Lee, Priya, Vera, Uma, Sam) and signs their tokens (RS256). Publishes its signing keys at `/jwks.json`. Also signs tokens for each team's publish job It also swaps a person's token for a short one made for a single subgraph (`/exchange`, for the gateway only). |
| `flags` | 5420 | The **flag service**. Speaks OFREP, the open flag protocol. Its web page lists every team's flags (from their module files) and lets each team switch its own | `identity` | Volume `flags-data` |
| `screens` | 5410 | The **screen service**: Apollo Server on Express. Answers `screen`, `navigation` and `runAction`; picks the version, runs the screen's own query back through the gateway, removes what the person may not see; hosts the registry API the studio uses; composes the teams' schemas | `dynamodb`, `identity`, `flags` | Reads and writes the registry |
| `gateway` | 5400 | The **gateway**, in front of everything: our own small Node service. Checks the token, limits each person, limits query depth, fields and size, and passes the query to `router`. Fetches the combined schema when a team publishes, and keeps the last good one if the screen service is away | `screens` | Volume `gateway-data` (last good schema) It gives each team's subgraph a token made for that subgraph alone. |
| `router` | | **Apollo Router**. Joins the subgraphs: plans each query, calls them, and merges the answers. Reads the schema file the gateway writes. No published port: only the gateway calls it. Elastic License v2, no Apollo account | `gateway` | Reads volume `gateway-data` |
| `web` | 5200 | The **website**: Next.js with Tailwind. Draws every screen on the server, then takes over in the browser. Keeps the signed token in a cookie the page cannot read | `router` | |
| `studio` | 5300 | The **studio**: Next.js. Edit, preview, save, publish, roll out, roll back | `screens` | |
| `mobile-web` | 5250 | The **phone app, built for the browser**, served by a tiny file server. For a quick look and for the browser tests. The simulator and emulator versions run on the computer itself | | |
| `seed` | | A **job** that publishes the app profiles, then ends | `screens` | |

## garage-vehicles

| Container | Port | What it does |
| --- | --- | --- |
| `vehicles-db` | 5520 | The vehicles team's **own DynamoDB** (DynamoDB Local): vehicles, drivers, one lock per VIN, and idempotency keys, in one table with a partition per business. On the team's private network. Only `vehicles-service` uses it; the port is published on `127.0.0.1` so you can look at it. Volume `vehicles-db-data` |
| `vehicles-service` | 5510 | The vehicles team's **backend**. Reads and writes its own database, and holds **every business rule**: a real VIN, no duplicates, odometer not negative, who may see which business's data. Looks up VINs at NHTSA, with a recorded copy when NHTSA cannot be reached. On the team's private Docker network |
| `vehicles-graph` | 5500 | The team's **subgraph**: types and resolvers for vehicles and drivers. Calls its own backend, never another team's. Checks the token again |
| `vehicles-publish` | | A **job**: publishes the team's schema, module files, screens and its own components, then ends. Waits and retries until the other teams' schemas are in |

## garage-upkeep

| Container | Port | What it does |
| --- | --- | --- |
| `upkeep-db` | 5620 | The upkeep team's **own DynamoDB**: service requests and idempotency keys. Private network; port published for looking. Only `upkeep-service` uses it. Volume `upkeep-db-data` |
| `upkeep-service` | 5610 | The upkeep team's **backend**: service requests in its own database (with a key against double presses) and safety recalls from NHTSA, with a recorded copy as a fallback. On the team's private network |
| `upkeep-graph` | 5600 | The team's **subgraph**. Adds `recalls` and `serviceRequests` to the `Vehicle` type the vehicles team owns |
| `upkeep-publish` | | A **job**: the same as for vehicles |

## The two images

- **`garage-platform`** is one image for `identity`, `flags`, `screens`, `gateway`, `web`, `studio` and `seed`. Each container runs its own start command. One image keeps the build to one install.
- **`garage-mobile-web`** is the phone app exported for the browser and served by a small file server.
- `router` is Apollo's own image from `ghcr.io`, and `dynamodb` and `jaeger` are theirs; none of the three is built here.
- Each team has its own image (`garage-vehicles`, `garage-upkeep`) used by its three containers.

## Networks and storage

- **`default`**: every container above, so they reach each other by name (`http://screens:5410`).
- **`vehicles-private`, `upkeep-private`**: a team's backend is on its own network with its own subgraph only. The other team's containers cannot call it by name. (The service's port is also published on `127.0.0.1` so you can look at it; a real deployment would not do that. The team databases are also published on `127.0.0.1` for looking at, like the registry's 5440. The tests use them to clean up after themselves.)
- **Volumes**: `dynamodb-data` (the registry), `flags-data`, `gateway-data`, and one per team database: `vehicles-db-data`, `upkeep-db-data`. Data survives a restart. `npm run docker:reset` deletes all of them.

## Start order

`dynamodb` and `identity` first (and each team's DynamoDB), then `flags`, then `screens` (healthy when it can reach the registry), then `gateway` and `studio`, then `web`. The `*-publish` jobs and `seed` start once `screens` is healthy and end when they are done. Each team's service waits for its own database, and creates its table and made-up starting data the first time. The team subgraphs start after their service; the gateway shows them once they are published.

## Health and readiness

Every container answers `/health` (the process is running). The screen service also answers `/ready` (it can reach the registry). Docker uses these for its status and for the start order. A job that has finished shows `Exited (0)`, which is correct.

## Live changes

`npm run docker:dev` starts the same containers with Docker's watch mode. A saved file in a service restarts it; a saved screen file is published live; a saved schema is published; the website and studio rebuild. The subgraphs compile with `tsc --watch` and restart on the compiled files.

## Ports at a glance

| Port | Container | | Port | Container |
| --- | --- | --- | --- | --- |
| 5200 | `web` | | 5440 | `dynamodb` (registry) |
| 5250 | `mobile-web` | | 5441 | `dynamodb-admin` (tools) |
| 5300 | `studio` | | 5500, 5510, 5520 | `vehicles-graph`, `vehicles-service`, `vehicles-db` |
| 5400 | `gateway` | | 5600, 5610, 5620 | `upkeep-graph`, `upkeep-service`, `upkeep-db` |
| 5410 | `screens` | | | |
| 5420 | `flags` | | | |
| 5430 | `identity` | | | |
