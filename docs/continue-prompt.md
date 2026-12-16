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
(Hive Gateway) joins each team's subgraph (Apollo Server on Express). A screen service stores versioned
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


## 4a. Known gaps from the review

A line-by-line review (by a second model, against the spec) found these. They are **not fixed**. The serious ones that were found were fixed and have tests (a preview that could run mutations, team components that could replace core ones, an empty namespace that allowed everything, a rollout of 0% that published to everyone, a double press that could save twice, flag switching from another page, drafts running actions, the phone losing queued requests).

| Gap | Why it matters | Where |
| --- | --- | --- |
| A schema change is not compared with the old one for breaking changes | Removing a field no screen uses passes; the spec says only additions | `apps/screen-service/src/registry-api.ts`, `PUT /graph/:name` (use `findBreakingChanges`) |
| Every subgraph receives the caller's own token, with one audience for everything | A team's subgraph could replay it; narrower tokens are the answer | gateway `propagateHeaders`, `apps/identity-stub` |
| A team can extend another team's type with `@override` | Composition only checks that schemas join | the graph publish check |
| A service request can name another business's vehicle | The upkeep subgraph should check the vehicle through the graph first | `garage-upkeep/graph` |
| Drivers can list every vehicle of their business | The spec says "own vehicle"; needs a permission or a filter | `garage-vehicles` |
| `runAction` takes the variant from the client | It should come from the role, as `screen` does | `apps/screen-service/src/actions.ts` |
| Registry take-down and save can race | Conditional writes are missing on two META writes | `packages/registry/src/registry.ts` |
| The gateway's 1 MB limit trusts `Content-Length`; the limiter keys on the unverified header | Can be bypassed | `apps/gateway/src/server.ts` |
| The inner marker is an unsigned header | It only limits the caller who sets it | `packages/subgraph-kit`, gateway |
| Retiring a vehicle does not name the version it started from | Two managers can both retire | `vehicles.detail~manager.json` |
| The studio does not warn before leaving the page with unsaved text | Text is kept, but no `beforeunload` | `apps/studio/src/Editor.tsx` |
| The team repos have no tests of their own, and the tests call NHTSA unless `NHTSA_OFFLINE=1` | Spec section 20 says tests never call outside services | both team repos, `e2e/` |
| Missing from the spec: the `upkeep.booking` screen, `assignDriver`, a `sample` module, module-boundary lint, OpenAPI files, `garage publish --rollout`, tracing, token renewal while in use | Listed in the spec | see the spec |
| From weather-sdui, not carried over: ESLint module-boundary rules, the page-weight budget and screenshot tests, address tests for every app, a fake for the outside API, personas test, studio undo and unsaved-changes prompt | Useful hardening | `weather-sdui/e2e/tests`, `eslint.config.mjs` |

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
