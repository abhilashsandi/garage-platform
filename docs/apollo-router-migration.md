# Spec: move the gateway from Hive to Apollo Router

Status: **done. Apollo Router is the gateway.** Hive was removed; the last version that ran on it is on the `hive` branch. The sections below are the plan as written while both existed, with the results in [section 6a](#6a-results).

```bash
npm run docker:up     # Apollo Router behind the gateway
```

## 1. Goal

Run the same platform with Apollo Router as the gateway and Apollo's library for composition, so the two gateways can be compared with the same tests.

**Must stay the same:** what apps send and receive, error codes, sign-in rules, limits, traces, and `garage publish`.

**Not in this work:** changes to screens, the studio, the apps, the team repos or the registry's checks; a cloud deployment; Apollo's cloud registry (an option for later, [section 9](#9-later-with-a-graphos-plan)).

## 2. What changes

| Part | Today | After |
| --- | --- | --- |
| Joining subgraphs | Hive Gateway, inside our Node process | Apollo Router, its own container |
| Token check, limits, trace id | Our Node code around Hive | The same Node code, called the **edge**, in front of Router |
| Query depth, fields and aliases | Our rule, as a Hive plugin | The same rule, run in the edge |
| A token for each team's subgraph | Hive hook asks identity | The edge asks identity; a Router script passes each token on |
| Getting the combined schema | Hive polls the screen service | The edge polls it and writes a file; Router watches the file |
| Composition | `@theguild/federation-composition` (MIT) | `@apollo/composition` (Elastic License v2) |

Nothing here needs an Apollo account or plan. Router's own token check, depth limits and coprocessors do, so this version does not use them.

## 3. Design

```text
apps, and the screen service's own queries
   │  POST /graphql, the person's token              (gateway:5400, unchanged)
   ▼
edge (Node, apps/gateway)
   │  checks the body size, the token, the limits and the query's size
   │  starts the trace; gets one short token per team subgraph
   ▼
router (Apollo, private, port 4000)
   │  plans the query, gives each subgraph only its own token
   ├─► platform (screen service): the person's own token
   ├─► vehicles: the token made for vehicles
   └─► upkeep:   the token made for upkeep

screen service ── combined schema, every 10 s ──► edge ── file on a shared volume ──► router
```

The address `gateway:5400` does not change, so no app needs a new setting. Router has no published port: nothing can go round the edge.

### 3.1 The edge

`apps/gateway/src/server.ts` is split into a shared front and two engines.

| File | Holds |
| --- | --- |
| `front.ts` | Body size (411, 413), token check (401), limits per person and address (429), trace and `x-trace-id`, `/health` |
| `narrow.ts` | The token swap and its cache |
| `schema-file.ts` | Polls the combined schema, keeps the last good one, writes the file |
| `engine-hive.ts` | Today's Hive setup, unchanged in behaviour |
| `engine-apollo.ts` | Checks the query's size, sets headers, forwards to Router |

`GATEWAY_ENGINE=hive` (default) or `apollo` chooses the engine.

In `engine-apollo.ts`, for each request:

1. **Remove** every incoming header starting with `x-garage-token-`, so a caller can never supply one.
2. Parse the query and run the existing `limitsRule`. Refuse with `QUERY_TOO_BIG` as today.
3. Read the subgraph names from the combined schema. Ask identity for a token for each, except `platform`. Cached for 60 seconds, as today.
4. Set `x-garage-token-<subgraph>` for each token received. If one cannot be had, leave it out: only the parts of the page that need that subgraph fail.
5. Forward the body and the headers Router needs, with a timeout. If Router does not answer, return `UNAVAILABLE`.

The edge also answers CORS for the phone app's browser version, for refused requests too.

### 3.2 Router

Image `ghcr.io/apollographql/router:v2.19.2`, pinned. Version 3 is in preview and not used.

The settings are in [`apps/router/router.yaml`](../apps/router/router.yaml). The ones that matter:

- **Headers:** only those listed reach a subgraph. A rule for one subgraph is added to the rule for all.
- **Errors:** subgraph errors are passed on (Router hides them by default); the edge removes the subgraph's name.
- **Timeouts:** a team's subgraph 5 seconds, the platform subgraph 8, a whole request 9. The platform needs longer because a screen's own query comes back through the gateway inside that call.
- **Traces:** to `ROUTER_TRACES_ENDPOINT`. Router refuses to start if the usual `OTEL_EXPORTER_OTLP_ENDPOINT` variable is set.

A small script, `apps/router/rhai/main.rhai`, runs for every subgraph except `platform`:

- it copies `x-garage-token-<this subgraph>` into that subgraph's `authorization` header
- if that token is missing, it fails the call with `UNAVAILABLE`

A script is used rather than a rule per subgraph in `router.yaml`, so a new team still needs **no gateway change**.

`deduplicate_query` (sharing one answer between identical queries in flight) is off, which is also Router's default. Apollo's docs say the comparison includes the authorization header, so it could be turned on later for speed. Test row 15 must pass with it on first: two people must never share an answer.

### 3.3 The schema file

1. The edge fetches `/supergraph.graphql` every 10 seconds, as today.
2. When it changes, the edge writes it beside the live file and renames it, so Router never reads half a file.
3. Router runs with `--hot-reload` and loads it. Apollo's docs say it keeps the previous schema if the new one is not valid.
4. Start order: the edge is healthy once the file exists, then Router starts, then the website and the phone app's browser version. The edge's `/ready` answers only when Router does.

Router 2 cannot do this itself: it reads a schema **address** once, at startup.

### 3.4 Composition

In `apps/screen-service/src/graph.ts`, replace the library with `@apollo/composition` 2.14.5. It has the same function name. The public schema is no longer returned ready-made, so it is made from the result.

Already tried with our three real schemas: both libraries combined them without errors, the public API was identical, and both refused a deliberate type conflict.

The registry's own checks stay: the graph only grows, `@override` is for the platform team only, and no published screen may break.

This step is separate from Router and can be undone on its own. Router should read either library's output.

### 3.5 Docker and commands

- A new `docker-compose.apollo.yml` adds `router` and sets `GATEWAY_ENGINE=apollo` on `gateway`.
- `npm run docker:up -- --gateway=apollo` includes it. Without the flag, everything runs on Hive as before. The same flag works for `docker:dev`.
- The preflight also checks that `ghcr.io` can be reached when the flag is used.

Only one gateway runs at a time. Side by side on two ports would give a half-true test, because the screen service's own queries would still go through the other one.

## 4. Behaviour that must not change

| # | Behaviour | Where it is checked |
| --- | --- | --- |
| 1 | No token or a bad token: 401 | API test |
| 2 | A team's subgraph refuses the person's own token, and accepts the gateway's | API test |
| 3 | A body with no length: 411. Over 1 MB: 413 | API test for 411; **add 413** |
| 4 | Too many requests: 429 with `retry-after` | **Add** |
| 5 | Query too deep, too many fields or aliases: `QUERY_TOO_BIG` | Unit test; **add** through the gateway |
| 6 | `FORBIDDEN`, `SIGN_IN_REQUIRED` and `UNAVAILABLE` codes reach the caller | API tests; **add** `UNAVAILABLE` |
| 7 | One team down: the rest of the page shows, and the missing parts are named by path | **Add**: stop the upkeep graph, expect `/vehicle/recalls` and `/vehicle/serviceRequests` |
| 8 | The main team down: "not available" | **Add** |
| 9 | A screen's own query cannot load another screen | **Add** through the gateway |
| 10 | The same form key twice saves once | API test |
| 11 | One trace from the gateway to each subgraph, with `x-trace-id` | API test |
| 12 | A published schema is in use within about 10 seconds, with no restart | **Add** |
| 13 | Screen service down: the gateway keeps the last good schema | **Add** |
| 14 | A caller's own `x-garage-token-…` header is ignored | **Add** |
| 15 | Two people asking the same thing at the same moment each get their own answer | **Add** |

The new tests are written first and must pass on Hive, so they describe today's behaviour and not Router's.

## 5. Risks

| Risk | Why it matters | Plan |
| --- | --- | --- |
| **Error paths differ** | The screen service turns an error's path into "this part is missing". If Router reports `vehicle` instead of `vehicle.recalls`, the wrong part is marked | Test in phase 0. If different, adapt in `fillScreen` |
| **File watching in Docker** | A renamed file on a shared volume might not be noticed | Test in phase 0, on Windows and Mac. Fallback: write in place, or restart Router on change |
| **Router passes on a header we did not list** | A token meant for one team could reach another | Test that each subgraph receives only its own token |
| **Header rules** | It is not clear from the docs whether a rule for one subgraph adds to the rules for all, or replaces them | Phase 0, with question 4 |
| **Trace settings** | Our trace id has to survive the edge and Router | Phase 0 |
| **More moving parts** | One more container and network hop | Measure in phase 4 |
| **License** | Router and `@apollo/composition` use the Elastic License v2: free for internal use, not for offering as a service | Legal confirms before any production use |
| **Company network** | The image comes from `ghcr.io`, which may be blocked | Preflight check |

## 6. Phases

Each phase ends in something that can be checked, and is its own commit or pull request.

### Phase 0: prove the unknowns
A throwaway trial with Router, our combined schema and the running subgraphs. Answer these five before writing anything permanent:

1. Does Router load our combined schema?
2. What path and code does an error carry when upkeep is stopped?
3. Does Router reload when the file is replaced on a Docker volume, and keep the old schema when the new one is broken?
4. Can the script give each subgraph its own token, with no other token passed on?
5. Is the trace joined up in Jaeger?

**Stop and decide** if 1 or 4 fails.

### Phase 1: tests and split, still on Hive
- Add the missing tests from section 4.
- Split `server.ts` into the front and the Hive engine.
- **Check:** all tests pass on Hive. This can be merged on its own.

### Phase 2: composition
- Swap the library in `graph.ts`, with a test that composes the fixtures and a conflict.
- **Check:** the public schema is the same before and after; all tests pass on Hive.

### Phase 3: Router
- Add `engine-apollo.ts`, `schema-file.ts`, `router.yaml`, the script, the compose file and the `--gateway=apollo` flag.
- **Check:** every test in section 4 passes on both gateways, plus all browser tests.

### Phase 4: compare
- Run the same load on each gateway in turn, on the same computer: the vehicles list, a vehicle page (two teams) and a form.
- Record median and 95th percentile times, errors, memory and start time.
- **Check:** results written in this document, with the machine and settings used. A laptop result compares the two; it does not predict production.

### Phase 5: decide
- Choose Hive or Apollo.
- If Apollo: make it the default, keep Hive for one release, then remove it. Update the docs listed below.
- If Hive: keep phases 1 and 2 if useful, and close the branch.

CI runs the API tests on both gateways from phase 3 until the decision.

**Docs to update if Apollo is chosen:** `AGENTS.md`, `architecture.md`, `architecture-map.html`, `architecture-diagram.json` and `.html`, `containers.md`, `deep-dive.html`, `graphql-gateway-and-subgraphs.md`, `how-it-works.html`, `technical-flows.md`, `tracing.md`, `docker-and-mac.md`.

## 6a. Results

### Phase 0: the five unknowns

| Question | Answer |
| --- | --- |
| Does Router load our combined schema? | Yes, with no license |
| What does an error carry when a team is down? | **Different from Hive.** Router names the object (`vehicle`), Hive the fields (`vehicle.recalls`). The edge rewrites them (`apps/gateway/src/errors.ts`) |
| Does Router reload a replaced file on a Docker volume? | Yes, in about 2 seconds. A broken file is rejected and the old schema stays. Tried on Windows only |
| Does each subgraph get only its own token? | Yes. Headers that are not listed are not passed on |
| Is the trace joined up? | Yes, one trace id from the gateway to the subgraphs, with Router's spans in Jaeger |

### What differs from the plan above

- **Composition** needed one extra step: `graphql` 17 has separate copies for `import` and `require`, so the public schema is printed with the library's copy (`graph.ts`). The public schema is identical to the one the old library made.
- **Timeouts** are 5, 8 and 9 seconds (the draft's 6 for every subgraph cut off a page whose own query was slow to fail).
- **Two tests in section 4** are not written: 413 is tested, but not "a team added with no gateway change", and not a restart while the screen service is down.

### Remaining differences between the two

| Case | Hive | Apollo Router |
| --- | --- | --- |
| Message when a team is down | `Unexpected error.`, code `INTERNAL_SERVER_ERROR` | A plain sentence, code `UNAVAILABLE` |
| A field published before its subgraph is deployed | The field is empty, with the subgraph's error | No data, with the subgraph's error and an `UNAVAILABLE` |
| A path other than `/graphql` | Hive's own answer | 404 from the edge |

### Phase 3: tests

On both gateways: 30 API tests, 12 gateway tests (`e2e/gateway.test.mjs`) and 27 browser tests pass. Unit tests and the boundary checks pass.

One gateway test (the screen service down) failed once on Router, straight after the API tests, and has passed in every run since. The cause was not found.

### Phase 4: load

One laptop (Intel i7-1165G7, 8 threads, Docker 28.4 with 7.6 GB, Windows), everything in containers on it. 1,000 requests of each kind, 10 at once, after 200 to warm up; two rounds each, alternated; outside services switched to recorded answers. Script: `scripts/compare-gateways.mjs`. Times are median / 95th percentile in milliseconds.

| Request | Hive, round 1 | Apollo, round 1 | Hive, round 2 | Apollo, round 2 |
| --- | --- | --- | --- | --- |
| Two teams, gateway only | 78 / 156 | 57 / 89 | 60 / 95 | 54 / 95 |
| Vehicles list page | 389 / 546 | 360 / 443 | 356 / 437 | 393 / 622 |
| Vehicle page, two teams | 393 / 471 | 381 / 478 | 380 / 461 | 405 / 497 |
| A form | 200 / 267 | 195 / 228 | 198 / 227 | 200 / 271 |

No request failed on either.

| | Hive | Apollo |
| --- | --- | --- |
| Memory after the load | 480 to 524 MB | 360 to 380 MB (edge about 228, Router 130 to 150) |
| Start to first answer | 2.1 to 2.3 s | 1.1 to 1.2 s |

**Reading it:** for pages and forms, the speed difference is smaller than the difference between one round and the next. Most of a page's time is outside the gateway. Apollo used less memory and started sooner. This says nothing about behaviour at production load.

### Found while removing Hive: Router keeps old addresses

Router caches the address of each subgraph for as long as the name server says, which is ten minutes in Docker, and version 2.19.2 has no setting to shorten it. A subgraph container that is replaced (a rebuild, a redeploy) gets a new address and is not found until the ten minutes are over. Hive did not do this. The gateway now tells Router to load the schema again when a subgraph cannot be reached, at most once in ten seconds, and Router asks for the addresses again. **The request that noticed still fails.** `e2e/gateway.test.mjs` moves a subgraph to prove it.

## 7. Going back

- **Gateway:** the `hive` branch holds the platform as it ran on Hive. No data differs: the registry and databases are the same for both. That branch gets none of the later changes by itself.
- **Composition:** published schemas are stored as the teams wrote them, so either library simply combines them again.

## 8. Done when

- [x] The five questions of phase 0 are answered in this document
- [ ] Every row of section 4 has a test, passing on both gateways (two are missing, see 6a)
- [x] All API and browser tests pass with `--gateway=apollo`
- [x] Both team repos are unchanged
- [ ] A new team repo from `npm run domain:new` works with no gateway change (the script uses the subgraph's name, but this was not tried)
- [ ] It has run on Windows and on a Mac (Windows only so far)
- [x] Load results are recorded
- [x] Going back to Hive has been tried

The choice (phase 5) was made: Apollo, with Hive removed at once and kept on the `hive` branch instead of for one release in the code.

## 9. Later, with a GraphOS plan

Not part of this work. With a paid plan or a trial:

| Change | Plan |
| --- | --- |
| Token check and depth limits move into `router.yaml` | Any plan; the free one allows only 60 requests a minute |
| The token per team moves into a coprocessor | Developer and up, or Enterprise: Apollo's pages disagree |
| Teams also publish to Apollo's registry, and Router reads from it | Any paid plan |

The edge would still be needed for limits per person, because Router's own limit counts everyone together. Our check that no published screen breaks stays too.

## 10. Decisions needed before coding

| # | Question | Proposed |
| --- | --- | --- |
| 1 | Keep our edge in front of Router? | Yes. It needs no plan, and limits per person need it in any case |
| 2 | Swap composition too? | Yes, as its own step |
| 3 | What result would make us choose Apollo? | Agree before phase 4, so the numbers do not decide the question |
| 4 | Is the Elastic License v2 acceptable? | Ask legal now; it can run alongside the work |

## Sources

Read in December 2026.

- [Schema reload](https://www.apollographql.com/docs/graphos/routing/configuration/hot-reload-schema) · [Removed polling of addresses](https://www.apollographql.com/docs/graphos/routing/upgrade/from-router-v1)
- [Headers](https://www.apollographql.com/docs/graphos/routing/header-propagation) · [Scripts](https://www.apollographql.com/docs/graphos/routing/customization/rhai/reference) · [Subgraph errors](https://www.apollographql.com/docs/graphos/routing/observability/subgraph-error-inclusion)
- [Timeouts and limits](https://www.apollographql.com/docs/graphos/routing/performance/traffic-shaping) · [Request limits](https://www.apollographql.com/docs/graphos/routing/security/request-limits) · [Health checks](https://www.apollographql.com/docs/graphos/routing/self-hosted/health-checks)
- [Federation and Router versions](https://www.apollographql.com/docs/graphos/reference/federation/versions) · [Licensing](https://www.apollographql.com/trust/licensing)
