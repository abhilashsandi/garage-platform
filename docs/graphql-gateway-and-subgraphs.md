# How the GraphQL gateway and the subgraphs work

Every example here was run against the stack in Docker; long answers are shortened with `…`.

## The idea in one paragraph

Each team owns a **subgraph**: a small GraphQL server for its own types, backed by its own service and database. The **gateway** knows every subgraph's schema, joins them into one graph, and answers every question by asking the right subgraphs. An app sees **one** GraphQL API. A team can add a field, and another team's screen can use it, without either team deploying anything but its own subgraph.

```mermaid
flowchart LR
  app["Website, phone, studio"] -->|"one question, one token"| gw["Gateway (Apollo Router inside)"]
  gw -->|"screen, navigation, runAction"| plat["platform subgraph<br/>(the screen service)"]
  gw -->|"vehicle, vehicles, drivers"| veh["vehicles subgraph"]
  gw -->|"recalls, serviceRequests on Vehicle"| upk["upkeep subgraph"]
  veh --> vs["vehicles service + own DynamoDB"]
  upk --> us["upkeep service + own DynamoDB"]
```

There are three subgraphs in this project:

| Subgraph | Owner | Address | Owns |
| --- | --- | --- | --- |
| `platform` | Platform team | `screens:5410/graphql` | `screen`, `navigation`, `me`, `runAction` |
| `vehicles` | Vehicles team | `vehicles-graph:5500/graphql` | `Vehicle`, `Driver`, `vehicles`, `vehicle`, `drivers`, `addVehicle`, `retireVehicle` |
| `upkeep` | Upkeep team | `upkeep-graph:5600/graphql` | `ServiceRequest`, `Recall`, `requestService`; and **extra fields on `Vehicle`** |

## 1. A subgraph is an ordinary GraphQL server

The vehicles team's schema (`garage-vehicles/graph/schema.graphql`, shortened):

```graphql
extend schema @link(url: "https://specs.apollo.dev/federation/v2.5", import: ["@key", "@shareable"])

type Vehicle @key(fields: "id") {
  id: ID!
  name: String!
  vin: String!
  make: String!
  model: String!
  year: Int!
  odometer: Int
  "Cost per mile, for managers only. Empty for everyone else."
  costPerMile: Float
  driver: Driver
}

type Query {
  vehicles(search: String, status: VehicleStatus, first: Int!, after: String): VehiclePage!
  vehicle(id: ID!): Vehicle
}
```

Two things make it federated: the `@link` line at the top, and `@key(fields: "id")`, which says "a `Vehicle` is identified by its `id`, and any subgraph that knows an id may talk about this vehicle".

You can ask a subgraph directly, but not with your own token: a team's subgraph only accepts a token made for it (see section 5). Ask the sign-in stub to swap yours for one, then use it:

```text
POST http://127.0.0.1:5430/exchange   { "token": "<your token>", "audience": "garage:vehicles" }   →  { "token": "<valid for two minutes, for this subgraph only>" }
```

```graphql
# POST http://127.0.0.1:5500/graphql   (vehicles subgraph)
query ($id: ID!) { vehicle(id: $id) { id name vin odometer status driver { id name } } }
# variables: { "id": "v1" }
```
```json
{ "data": { "vehicle": { "id": "v1", "name": "2013 Ford F-150", "vin": "1FTFW1ET5DFC10312",
  "odometer": 98210, "status": "active", "driver": { "id": "d1", "name": "Lee Carter" } } } }
```

It answers only what it owns. It does not know recalls.

## 2. A second subgraph adds fields to the first team's type

The upkeep team knows about recalls and service requests, and wants them on a vehicle. It does **not** ask the vehicles team to add them. It declares the same type, with the same key, and adds its own fields (`garage-upkeep/graph/schema.graphql`, shortened):

```graphql
extend schema @link(url: "https://specs.apollo.dev/federation/v2.5", import: ["@key", "@external", "@requires", "@shareable"])

"Another team's type: we add what we know about a vehicle."
type Vehicle @key(fields: "id") {
  id: ID!
  make: String! @external
  model: String! @external
  year: Int! @external
  recalls(first: Int!): [Recall!] @requires(fields: "make model year")
  serviceRequests(first: Int!): [ServiceRequest!]
}
```

- `@key(fields: "id")`: the same key. The gateway can hand this subgraph a vehicle id and ask for more.
- `@external`: `make`, `model` and `year` belong to the vehicles team. Upkeep only *reads* them.
- `@requires(fields: "make model year")`: to find recalls, NHTSA needs make, model and year. The gateway fetches those from the vehicles subgraph **first** and passes them in.

What the gateway sends the upkeep subgraph is a call to the special `_entities` field, with "representations" of the vehicle:

```graphql
# POST http://127.0.0.1:5600/graphql   (upkeep subgraph)
query ($r: [_Any!]!) { _entities(representations: $r) { ... on Vehicle {
  id recalls(first: 2) { id title } serviceRequests(first: 2) { id title status } } } }
# variables:
{ "r": [ { "__typename": "Vehicle", "id": "v1", "make": "Ford", "model": "F-150", "year": 2013 } ] }
```
```json
{ "data": { "_entities": [ { "id": "v1",
  "recalls": [ { "id": "19V075000", "title": "Power train › automatic transmission › control module (tcm/pcm/tecm)" },
               { "id": "19V433000", "title": "Power train › automatic transmission" } ],
  "serviceRequests": [ { "id": "r1", "title": "Oil change", "status": "done" } ] } ] } }
```

`make`, `model` and `year` in the representation were put there by the gateway, because of `@requires`.

Only one team may resolve a field unless it is marked `@shareable`. Both teams return a `Problem { field message }` type for form errors, so both mark it `@shareable`. Without that, composing the graph is refused.

## 3. Composition: how the schemas become one graph

The gateway does not read the subgraphs' files. Each team **publishes** its schema to the registry (`npm run publish:local`, or the publish job in Docker):

```
PUT /registry/graph/upkeep   { "sdl": "…", "url": "http://upkeep-graph:5600/graphql" }
```

The screen service then **composes** all published schemas into one (the *supergraph*) with `@theguild/federation-composition`. If composition fails, the publish is refused and the old schema stays. A team that publishes a schema which clashes with another team's gets this, for real:

```json
{ "code": "INVALID", "message": "This schema does not join the other teams' schemas.",
  "problems": [ "Type of field \"Vehicle.odometer\" is incompatible across subgraphs: it has type \"String\" in subgraph \"upkeep\" but type \"Int\" in subgraph \"vehicles\"",
                "Non-shareable field \"Vehicle.odometer\" is resolved from multiple subgraphs: …" ] }
```

There is a second check. The screens in the registry hold GraphQL queries. A schema change is also refused if it would break any screen version that could still be shown, a rollback included:

```json
{ "code": "INVALID", "message": "A screen version that can still be shown would break.",
  "problems": [ "vehicles.detail version 2, query: Cannot query field \"serviceRequests\" on type \"Vehicle\".",
                "vehicles.detail~manager version 1, query: Cannot query field \"serviceRequests\" on type \"Vehicle\"." ] }
```

So a team can **add** fields freely, but cannot remove or rename one that a published screen still uses.

The gateway polls the screen service for the composed schema and writes it to a file, which Apollo Router watches and reloads. That file is the last good copy on disk (`gateway-data` volume) so a restart works even if the screen service is away.

## 4. One question, answered by three subgraphs

The vehicle page's stored query (in `garage-vehicles/screens/vehicles/vehicles.detail.json`):

```graphql
query ($id: ID!) {
  vehicle(id: $id) {
    id version name vin make model year status odometer
    specs { bodyClass fuel cylinders drive recorded }
    driver { id name }
    recalls(first: 5) { id title component reportedOn }
    serviceRequests(first: 5) { id title status requestedOn }
  }
}
```

Fields from two teams in one query. The gateway makes a plan:

```mermaid
sequenceDiagram
  participant S as Screen service
  participant G as Gateway
  participant V as vehicles subgraph
  participant U as upkeep subgraph
  S->>G: the query above, with the person's token
  G->>V: vehicle(id) { name vin make model year … driver { … } }
  V-->>G: the vehicle (with make, model, year)
  G->>U: _entities [ Vehicle v1 + make model year ] { recalls serviceRequests }
  U-->>G: recalls and requests
  G-->>S: one answer, fields in place
```

1. The vehicles subgraph owns `vehicle`, so it is asked first. It also returns `make`, `model` and `year`, which the next step needs.
2. The upkeep subgraph is asked for `recalls` and `serviceRequests`, given the vehicle's key and the fields `@requires` asked for.
3. The gateway puts both answers together. The screen service receives one JSON object:

```json
{ "vehicle": { "id": "v1", "name": "2013 Ford F-150", "vin": "1FTFW1ET5DFC10312", "make": "Ford", "model": "F-150", "year": 2013,
  "status": "active", "odometer": 98210,
  "specs": { "bodyClass": "Pickup", "fuel": "Gasoline", "cylinders": "6", "drive": "4WD/4-Wheel Drive/4x4" },
  "driver": { "name": "Lee Carter" },
  "recalls": [ { "id": "19V075000", "title": "Power train › automatic transmission › …", "reportedOn": "2019-02-11" }, … ],
  "serviceRequests": [ { "id": "r1", "title": "Oil change", "status": "done", "requestedOn": "2026-11-03" } ] } }
```

Neither team knew the other's code. The vehicles team never heard of recalls; the upkeep team never saw the vehicle service.

## 5. Who may see what

| Where | What is checked |
| --- | --- |
| **Gateway** | The token's signature (RS256, keys from the sign-in service's `/jwks.json`) and expiry; a limit per person (keyed on the person the signed token names, never on a header the caller writes) and a limit per address for guests and for wrong tokens; query depth, number of fields and aliases; a request body must say its length and be under 1 MB (`411`, `413`). No token: `401`. See "Tokens for subgraphs" below |
| **Subgraph** | The token is checked **again**, and it must be the one made for this subgraph. Each resolver asks for a permission (`vehicles:read`, `drivers:license`) and hides fields a person may not have, such as `costPerMile` for non-managers and `licenseNumber` without `drivers:license` |
| **Team service** | Every business rule, and the business (tenant) from the token passed as `x-garage-tenant`. A request without the shared internal secret is refused (`401 Not allowed.`) |
| **The database** | One partition per business (`T#northside`), so a query for one business cannot return another's items |

The business always comes from the token. An app cannot ask for another business's vehicles: Priya (Harbor) asking for Northside's `v1` gets `{}`, not an error and not the data.

### Tokens for subgraphs

The person's own token (audience `garage`) is **not** passed to a team's subgraph. For each call the gateway asks the sign-in stub (`POST /exchange`) to swap it for a token with the audience `garage:<subgraph>` that runs out in two minutes (kept for a minute so one page does not ask five times). A team's subgraph therefore holds nothing that works at the gateway, at another team's subgraph or at the studio's API. The platform's own subgraph (the screen service) gets the person's own token, because it runs a screen's query as that person. A subgraph checks its audience in `packages/subgraph-kit` (`audience` option, default `garage:<name without -graph>`).

The `x-garage-inner` header, which tells the screen service "this call is a screen's own query, do not load screens", is passed to the platform subgraph only. It only restricts the caller who sends it, so it needs no signature.

### The graph only grows

When a team publishes its schema, the platform composes it with the others and then compares the result with the graph that is live (`apps/screen-service/src/schema-rules.ts`). Removing a field, changing its type, adding a required argument or removing an enum value is refused (`The graph may only grow`). A field that was marked `@deprecated` may be removed, and the second check still applies: every screen version that can still be shown must validate against the new graph. `@override`, which takes a field from another team, is for the platform team only.

## 6. When a subgraph is down

A field that may fail is **nullable** in the schema. When the upkeep subgraph is stopped, the gateway still answers, with `null` for the fields it owns and an error for them. The screen service turns each into a `problem`, and the page still comes back (a real answer, with `docker stop garage-upkeep-graph-1`):

```json
{ "data": { "screen": { "id": "vehicles.detail", "version": 2,
  "data": { "vehicle": { "id": "v1", "name": "2013 Ford F-150", "odometer": 98210,
            "driver": { "name": "Lee Carter" }, "recalls": null, "serviceRequests": null } },
  "problems": [ { "path": "/vehicle/recalls", "reason": "UNAVAILABLE" },
                { "path": "/vehicle/serviceRequests", "reason": "UNAVAILABLE" } ] } } }
```

The component that shows recalls says "Not available right now". The vehicle, its driver and its odometer are still there. A field that is `!` (non-null) would make the whole `vehicle` null when it fails, so fields from another team should be nullable.

## 7. Mutations go the same way

A button does not hold a mutation. It names an action; the screen service finds the action's mutation in the published screen and runs it through the gateway as the person:

```graphql
mutation ($input: AddVehicleInput!) {
  addVehicle(input: $input) { vehicle { id } problems { field message } }
}
# variables: { "input": { "vin": "ABC", "name": "", "odometer": 0 } }
```
```json
{ "data": { "addVehicle": { "vehicle": null,
  "problems": [ { "field": "vin", "message": "A VIN is 17 letters and numbers, without I, O or Q." } ] } } }
```

`problems { field message }` is how every team reports form errors, which is why both teams share that type. The screen service turns them into field errors under the form (see [technical flows](technical-flows.md)).

## 8. Add a field, step by step

Example: show a vehicle's colour.

1. Vehicles team: add `color: String` to `Vehicle` in `graph/schema.graphql`; return it from the resolver (and the service).
2. `npm run check`. `npm run publish:local` publishes the schema. It joins the others, no published screen breaks, so it is accepted.
3. Any team: use it in a screen's query, `vehicle(id: $id) { … color }`, and in a component. `npm run check` now knows `color` exists (`garage check --remote` asks the live graph).
4. Publish the screen. No app, gateway or other team was deployed.

To add a field to **another team's** type, as upkeep did: declare the type with the same `@key`, add only your fields, and mark the ones you read as `@external`.

## 9. Looking at it yourself

```
# The composed, public schema, as the studio's Graph page shows it
GET  http://127.0.0.1:5410/registry/graph        (as a platform person)

# A subgraph's own schema
POST http://127.0.0.1:5500/graphql   { "query": "{ _service { sdl } }" }

# The gateway, with a token from the sign-in stub
POST http://127.0.0.1:5430/token     { "person": "dana" }      → { "token": "…" }
POST http://127.0.0.1:5400/graphql   Authorization: Bearer <token>
```

The gateway is two containers. `apps/gateway` is our own code: it checks the token first (so a bad token is `401`), adds the per-person limit and the depth, field and alias limits, gets a token for each team, and keeps the last good schema. Behind it, Apollo Router (settings in `apps/router`) plans each query and calls the subgraphs.

See also: [technical flows](technical-flows.md), [architecture](architecture.md), [add a module](add-a-module.md).
