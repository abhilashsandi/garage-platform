# Continue this project: a handoff for a new agent or a new computer

## 1. Set up the computer

You need Docker (Desktop, or Colima on a Mac), Git and Node 24 to 26. The three repos go side by side in one folder:

```
git clone https://github.com/<owner>/garage-platform.git
git clone https://github.com/<owner>/garage-vehicles.git
git clone https://github.com/<owner>/garage-upkeep.git
cd garage-platform
npm run doctor        # says what to fix
npm run docker:up     # first build takes several minutes
npm run e2e           # 12 checks of the running stack, all should pass
```

Open <http://127.0.0.1:5200> and sign in as Dana. On a company network that inspects HTTPS, set `NODE_EXTRA_CA_CERTS` to the root certificate file first. [Docker and the Mac](docker-and-mac.md) lists known problems.

## 2. Paste this into the agent

Open the three repos in the agent, then paste:

```text
You are taking over Garage, a proof of concept for server-driven UI with team-owned slices. A gateway
(our gateway, with Apollo Router behind it) joins each team's subgraph (Apollo Server on Express). A screen service stores versioned
JSON screens in a registry (DynamoDB) and fills each from the screen's own GraphQL query. A website
(Next.js, Tailwind), a phone app (Expo) and a studio draw and edit the same screens. Three repos sit side
by side: garage-platform (the platform team), garage-vehicles and garage-upkeep (two teams).

Before changing anything:
1. Read garage-platform/AGENTS.md and README.md, then docs/README.md. Read docs/architecture.md and
   docs/new-layout-end-to-end.md in full; skim the rest.
2. Read the AGENTS.md of the repo you will change. The nearest one wins.
3. Run: cd garage-platform && npm run doctor && npm run docker:up && npm run e2e. All must pass before
   you start. If not, say so first and fix that before anything else.
4. In each repo run git status and git log --oneline -15. Do not touch work that is not committed.

How to work:
- Branch first. One subject per commit. Do not push or merge until the owner says so.
- Run it, do not assume. After a change run npm run check and npm run e2e, and look at every page a
  person sees in a browser at 127.0.0.1. Browser tests: PW_CHANNEL=msedge npm run e2e:browser
  (or chrome). The first run needs: cd e2e && npx playwright install chromium, unless you use an installed browser.
- The platform knows no business: no vehicle, driver or recall in platform code. npm run check enforces
  this with scripts/no-business.mjs.
- Teams meet only at contracts: the graph, openapi files, events. Never import another team's code.
- A schema change only adds. Remove nothing a published screen version could still use.
- This work may be public. No employer, client or internal project names, no tokens, no personal
  details.
- Plain English in the app, the docs and your messages. Short sentences.
- Change the docs and the right AGENTS.md in the same change as the code.

Start by telling me in a few lines: what state the repos are in, what you would do next and why, and
anything in the docs that does not match the code. Then wait for me.
```

## 3. What is built and what is not

**Built and run in Docker**: the registry (memory, files, DynamoDB), the gateway, the screen service, the flag service, the sign-in stub, the website, the studio, the phone app (as a web page), two team repos, the team repo generator (`npm run domain:new`), the page generator (`npm run page:new`), `doctor`, live changes (`docker:dev`), tests, CI files.

**Not tried**: the iOS simulator, the Android emulator, a real phone; `docker:up` and `docker:dev` on a Mac; the GitHub CI workflows.

**Not built**: over-the-air updates for the phone; OpenTelemetry tracing; AI help in the studio; a code editor in the studio (the JSON tab is a text box); a query picker and an action editor in the studio (use the JSON tab); events between teams; real production backends (the two team services are small and have their own DynamoDB databases) and a real sign-in provider; a second person approving a publish; separate test and live registries.

## 4. Likely next work, in order

| # | What | Why |
| --- | --- | --- |
| 1 | Run the Mac steps in section 1 and fix what breaks | Never run on a Mac |
| 2 | Run the phone app in a simulator and an emulator (`apps/mobile`, see [the phone app](mobile.md)) | Only the browser build was run |
| 3 | A query picker and an actions form in the studio | They still need the JSON tab |
| 4 | Tracing from app to backend (OpenTelemetry) | A request id is logged everywhere, but there is no timeline |
| 5 | A second person approving a publish | Anyone with the right namespace can publish now |
| 6 | Separate test and live registries | One live version per screen |


## 4a. Review findings: fixed, and what is still open

Two line-by-line reviews by a second model (against the spec, then against the fixes of the first) found real defects. Everything below under "Fixed" has a test; the second review's report is `private/opus-review-2.md` in the owner's notes folder, not in a repo.

**Fixed**

| Was wrong | Now | Where |
| --- | --- | --- |
| A schema change was not compared with the old one | The graph may only grow. Removing something marked `@deprecated` is allowed, because every screen version still in use is also validated against the new graph (checks of actions included) | `apps/screen-service/src/schema-rules.ts`, `registry-api.ts` |
| A team could take another team's field with `@override` | Refused for every team but the platform, also under a namespace (`@federation__override`) and under an import that renames it | `schema-rules.ts` |
| Every subgraph received the person's own token | The gateway swaps it for a two-minute token with the audience `garage:<subgraph>` (`POST /exchange` on the sign-in stub, protected by `EXCHANGE_SECRET`, never longer than the person's token has left). Only the platform subgraph gets the person's own token. If the swap fails the call is `UNAVAILABLE`, not "sign in" | `apps/gateway/src/server.ts`, `apps/identity-stub`, `packages/subgraph-kit` |
| The inner marker was an unsigned header | It only restricts the caller who sends it, so a signature adds nothing; it now goes to the platform subgraph only | gateway |
| The gateway's size limit trusted `Content-Length`; the limiter keyed on a header | A POST must carry a numeric `Content-Length` of at most 1 MB (`411`, `413`); the limit per person is keyed on the verified token's `sub`; wrong tokens and guests are limited per address (`TRUST_PROXY_HOPS` for a load balancer) | gateway |
| A service request could name another business's vehicle | The action's `check` asks the graph, as the person, whether the vehicle is theirs before the mutation runs. A check that cannot be answered says so, and is not read as "no" | `packages/screen-schema` (`check`), `actions.ts`, `garage-upkeep/screens/upkeep.request.json` |
| Drivers could list every vehicle and every service request of their business | A person without `drivers:read` sees only their own vehicle (list with its filters, by id, entity reference); a person without `upkeep:manage` sees the requests they made, and an empty `requestStats` | `garage-vehicles/graph`, `garage-upkeep/graph`, `garage-upkeep/service` |
| `runAction` took the variant from the client; a variant could be named as a screen id | The variant must be the person's role, and `a.b~role` is not a screen id, for `screen` and for `runAction` | `actions.ts`, `build.ts` |
| Registry take-down, save, retire and delete could race | Every one checks that the screen did not change since it was read; the second is told `CONFLICT`. Documents (graph, module) retry on a clash. A screen with more than 97 versions cannot be deleted in one step and says so | `packages/registry` |
| Retiring a vehicle did not name the version | The form starts `expectedVersion` from the data; data that only the starting state reads is kept | `vehicles.detail~manager.json`, `build.ts` |
| The studio did not warn before leaving with unsaved text | `beforeunload` | `apps/studio/src/Editor.tsx` |
| `upkeep.booking`, `assignDriver` and the boundary lint were missing | `upkeep.booking` is a whole screen behind the flag `upkeep-online-booking` (a screen can now carry a `flag`; weekdays only, from tomorrow to 60 days, three a day). `assignDriver` (and `releaseDriver`) moves a driver in one transaction. `npm run lint` in the platform and `garage lint` in a team repo check who imports whom, and that only design tokens are used | `packages/cli/src/lint.ts`, `scripts/lint-boundaries.mjs`, `garage-vehicles/service/src/db.ts`, `garage-upkeep/screens/upkeep.booking.json` |
| A preview with a missing param said "Something went wrong" | A screen that cannot be filled now says why (`This page needs "id". Type it in the Params box, for example id=d1.`) | `registry-api.ts` |
| The `sample` module, the OpenAPI files and tracing were missing | `packages/sample` is the made-up module the platform's tests use (and the naming guard now reads tests too). Each team's service has `contracts/<name>.openapi.json`, held to its routes and answers by tests (`compareRoutes`, `checkAnswer` in the kit). One trace follows a page through the gateway, the screen service and the team subgraphs into Jaeger | `packages/sample`, `packages/subgraph-kit/src/{tracing,contract}.ts`, `garage-*/contracts` |
| Forms had few hints | `placeholder` on text, text area and number fields; the studio's Params box shows the params the screen declares; the new-screen form and the save and rollout boxes have examples | `packages/screen-schema/src/components.ts`, `apps/studio/src` |
| `garage publish --rollout N` was missing | Sends each changed screen file (also one that is already a saved draft) to N% of people | `packages/cli`, `registry-api.ts` |
| The team repos had no tests, and tests could call NHTSA | `npm test` in each, against their own database with the recorded answers; CI starts DynamoDB Local; the platform's CI says out loud when it could not run the stack test | team repos, `.github/workflows` |

**Still open**

| Gap | Why it matters |
| --- | --- |
| A direct GraphQL call to `requestService` can name any vehicle id (the `check` runs on the screen path) | The request is stored under the caller's own business only, so no data crosses; it can point at a vehicle that is not theirs. A real fix needs a service-to-service call to the vehicles team with a delegated token |
| `/exchange` is protected by a shared secret | A real provider authenticates the gateway as a client |
| `TRUST_PROXY_HOPS` must match the load balancer, and the gateway must be reachable only through it | Otherwise the address in the limiter can be written by the caller |
| One screen load spends two or three of a person's rate-limit units (the screen service's own calls count) | Raise `RATE_LIMIT` or exempt the screen service when load testing |
| The platform's CI runs the stack and the API tests (the team repos are public, so it can clone them), but not the browser tests | Add `npx playwright install` and `npm run e2e:browser` to the workflow to run them. If the team repos are made private again, the stack step says out loud that it was skipped, and the secret `TEAM_REPOS_TOKEN` (read access to both) brings it back |
| Not built from the spec: token renewal while the app is in use; a typed client generated from each service's OpenAPI file | Listed in the spec |
| Tracing covers the gateway, the screen service, the team subgraphs and the calls to the services, but not the apps (no trace starts in a browser or a phone), and a team's service spans stay local (its network is private) | On AWS use a collector next to each service; see [tracing](tracing.md) |
| From weather-sdui, not carried over: ESLint module-boundary rules, the page-weight budget and screenshot tests, address tests for every app, a fake for the outside API, a personas test, studio undo | Useful hardening |
| Never run: a Mac, the iOS simulator, the Android emulator, a real phone, GitHub CI on a fresh clone with the token | The docs say what to run |

## 5. Where things are

| To change | Look in |
| --- | --- |
| What a component draws | `packages/components-web/src/components/<Name>.tsx` and `packages/components-native/src/components/<Name>.tsx` (forms in `components/forms/`; the list is `registry.tsx`) |
| What a component accepts | `packages/screen-schema/src/components.ts` |
| How a screen is built and checked | `apps/screen-service/src/build.ts`, `packages/screen-schema/src/check.ts` |
| Versions, rollout, saving | `packages/registry/src` |
| Tokens (colours, sizes, type) | `packages/design-tokens/tokens.mjs`, then `npm run tokens:update` |
| The gateway's rules | `apps/gateway/src` |
| Team screens, graph, backend | `garage-vehicles`, `garage-upkeep` |
| Commands | `package.json` in each repo; `scripts/docker.mjs` |
