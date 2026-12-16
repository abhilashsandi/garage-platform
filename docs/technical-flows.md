# Technical flows, with requests and responses

Every payload here was captured from the stack running in Docker (long values are shortened with `…`). Addresses are on `127.0.0.1`. The ids and the people (Dana, Lee, Priya, Vera, Uma, Sam) are made up. For how the gateway and the subgraphs fit together, read [the GraphQL guide](graphql-gateway-and-subgraphs.md); for what each container is, [the containers](containers.md).

| # | Flow | Who talks to whom |
| --- | --- | --- |
| 1 | [Sign in](#1-sign-in) | Browser or phone, sign-in stub |
| 2 | [Open a page on the website](#2-open-a-page-on-the-website) | Browser, Next.js, gateway, screen service, subgraphs, backends |
| 3 | [Move around and refresh in the page](#3-move-around-and-refresh-in-the-page) | Browser, Next.js API route, gateway |
| 4 | [Press a button that saves](#4-press-a-button-that-saves) | Browser, gateway, screen service, subgraph, backend, team database |
| 5 | [The phone app](#5-the-phone-app) | Phone, gateway; offline copies and queue |
| 6 | [Different people, different answers](#6-different-people-different-answers) | Token, screen service |
| 7 | [Older apps and refusals](#7-older-apps-and-refusals) | App version, screen service |
| 8 | [A team's service is down](#8-a-teams-service-is-down) | Gateway, subgraph |
| 9 | [A team publishes (from code)](#9-a-team-publishes-from-code) | CLI or publish job, registry |
| 10 | [The studio: edit, preview, publish, roll back](#10-the-studio) | Studio, registry API |
| 11 | [Rollouts](#11-rollouts) | Registry, screen service |
| 12 | [Flags](#12-flags) | Screen service, flag service |
| 13 | [Where the data lives](#13-where-the-data-lives) | Registry and team databases |
| 14 | [Assigning a driver](#14-assigning-a-driver) | A change that touches two records, with a stale-version and a busy-driver answer |
| 15 | [A screen behind a flag](#15-a-screen-behind-a-flag) | `upkeep.booking`: not found, not in the menu, refused, until the flag is on |

---

## 1. Sign in

A made-up service stands in for a real sign-in provider. It signs a token that every other part checks the same way a real one would be.

```
POST http://127.0.0.1:5430/token          { "person": "dana" }
→ { "token": "eyJhbGciOiJSUzI1NiIsImtpZCI6ImdhcmFnZS0xIn0…" }
```

The token is a JWT, RS256, key id `garage-1`. Its claims:

```json
{ "sub": "dana", "name": "Dana", "tenant": "northside", "role": "manager",
  "permissions": ["vehicles:read", "vehicles:write", "drivers:read", "drivers:license",
                  "upkeep:read", "upkeep:request", "studio:view"],
  "ns": "", "iss": "garage-identity", "aud": "garage", "iat": 1797396480, "exp": 1797400080 }
```

- `tenant` is the business. It comes **only** from here.
- `permissions` decide which screens, parts and fields a person may have.
- `ns` is "namespace": which modules a team member may publish (`vehicles,drivers`; `*` for the platform team). Customers have none.
- The signing keys are public at `GET http://127.0.0.1:5430/jwks.json` (`{ "keys": [ { "kty": "RSA", "kid": "garage-1", "n": "…", "e": "AQAB" } ] }`). The gateway and every subgraph use them to check signatures.

**Website:** the form posts to the website, which asks the sign-in service for the token and keeps it in a cookie the page cannot read (`garage_token`, `HttpOnly`, `SameSite=Lax`, one hour). The browser never holds the token in JavaScript.

```
POST http://127.0.0.1:5200/api/auth/sign-in      (form: person=dana)   Origin: http://127.0.0.1:5200
→ 303 → /     Set-Cookie: garage_token=…; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600
```

A form posted from another site is refused (`403 Wrong origin`).

**Phone:** the app asks the sign-in service directly and keeps the token in the phone's secure storage.

---

## 2. Open a page on the website

Dana opens `http://127.0.0.1:5200/vehicles/detail?id=v1`. The address is the screen id (`vehicles.detail`) and its params.

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Website (Next.js server)
  participant G as Gateway
  participant S as Screen service
  participant V as vehicles subgraph
  participant U as upkeep subgraph
  B->>W: GET /vehicles/detail?id=v1  (cookie)
  W->>G: query Nav + query Screen  (Bearer token)
  G->>S: navigation, me, screen
  S->>G: the screen's own query (same token)
  G->>V: vehicle(id)
  G->>U: _entities (recalls, requests)
  G-->>S: data
  S-->>G: layout + data + problems
  G-->>W: answers
  W-->>B: finished HTML + JS
```

### 2.1 What the browser receives

A finished page: **about 17 KB of HTML** with the heading, the vehicle's facts and the recalls already in it, so it is readable before any JavaScript runs. Eight script files (**about 720 KB**, uncompressed, shared by every page) and one stylesheet (**about 11 KB**) load next, and React takes over the page. The screen's data and layout also travel inside the page (in the `self.__next_f` data) so the browser does not ask for them again.

```html
<main id="content" …><div aria-busy="false"><span class="sr-only" role="status"></span>
  <div class="flex min-w-0 flex-col gap-lg"><div>
    <h1 class="font-display text-xl …">2013 Ford F-150</h1><p class="mt-1 text-muted">1FTFW1ET5DFC10312</p>
```

The response has `Cache-Control: private, no-cache, no-store`, because it is for one person.

### 2.2 The two questions the website's server asks the gateway

Both use the cookie's token as `Authorization: Bearer …`.

**The menu and who this is** (`apps/web/src/gateway.ts`):

```graphql
query Nav($ctx: ClientContext!) {
  navigation(ctx: $ctx) { start items { label screen } }
  me { sub name tenant role permissions }
}
# variables
{ "ctx": { "app": "garage-web", "platform": "web", "rendererVersion": "1.1.0", "locale": "en-US", "timeZone": "UTC" } }
```
```json
{ "data": {
  "navigation": { "start": "vehicles.list", "items": [
    { "label": "Vehicles", "screen": "vehicles.list" }, { "label": "My vehicle", "screen": "vehicles.mine" },
    { "label": "Help", "screen": "vehicles.help" }, { "label": "Drivers", "screen": "drivers.list" },
    { "label": "Upkeep", "screen": "upkeep.list" }, { "label": "Recalls", "screen": "upkeep.recalls" } ] },
  "me": { "sub": "dana", "name": "Dana", "tenant": "northside", "role": "manager", "permissions": ["vehicles:read", "…"] } } }
```

The menu is built on the server from the modules the app's profile lists, the permission each entry needs, and the flags. `ctx` says which app and which version of the renderer this is.

**The screen:**

```graphql
query Screen($id: ID!, $params: JSON, $ctx: ClientContext!) {
  screen(id: $id, params: $params, ctx: $ctx) {
    id version variant title params layout data problems { path reason } maxAgeSec info
  }
}
# variables
{ "id": "vehicles.detail", "params": { "id": "v1" }, "ctx": { "app": "garage-web", "platform": "web", "rendererVersion": "1.1.0", … } }
```

### 2.3 What the screen service does

1. Reads the app's profile: is the `vehicles` module on for this app (and, for some modules, for this business)?
2. Checks the person's permission for the screen (`vehicles:read`).
3. Picks the **variant**: Dana is a manager, so `vehicles.detail~manager` is tried first; the default would be used if there were none.
4. Picks the **version**: a rollout she falls into, else the live version, else (for an app too old) an older one.
5. Reads the stored screen from the registry (see [13](#13-where-the-data-lives)).
6. Runs the screen's own stored query **through the gateway** with her token and an inner marker, so the two teams' subgraphs answer (on the way, the gateway swaps her token for a two-minute token made for each team's subgraph alone; only the screen service sees her own token) (see [the GraphQL guide](graphql-gateway-and-subgraphs.md#4-one-question-answered-by-three-subgraphs)).
7. Removes the parts she may not see and the data only those parts used.
8. Lists anything that failed under `problems`.

### 2.4 The answer

```json
{ "data": { "screen": {
  "id": "vehicles.detail", "version": 2, "variant": "manager", "title": "Vehicle",
  "params": { "id": "v1" },
  "layout": { "root": "page", "state": { "form": { "id": { "$state": "/params/id" } } },
    "elements": {
      "page":    { "type": "Stack", "props": { "gap": "lg" }, "children": ["head", "vin", "facts", "recalls", "requests", "actions"] },
      "head":    { "type": "Heading", "props": { "text": { "$state": "/vehicle/name" }, "subtitle": { "$state": "/vehicle/vin" } } },
      "vin":     { "type": "VinCard", "props": { "vin": { "$state": "/vehicle/vin" }, "make": { "$state": "/vehicle/make" }, "model": { "$state": "/vehicle/model" }, "year": { "$state": "/vehicle/year" } } },
      "odometer":{ "type": "Stat", "props": { "label": "Odometer", "format": "distance", "value": { "$state": "/vehicle/odometer" } } },
      "recalls": { "type": "DataList", "props": { "title": "Safety recalls", "rows": { "$state": "/vehicle/recalls" }, "primary": "title",
                    "secondary": { "field": "reportedOn", "format": "date" }, "empty": "No recalls for this vehicle." } },
      "retire":  { "type": "Form", "props": { "submitLabel": "Retire this vehicle" }, "on": { "submit": { "action": "submit", "params": { "name": "retire" } } } },
      "…": "…" } },
  "data": { "vehicle": { "id": "v1", "name": "2013 Ford F-150", "vin": "1FTFW1ET5DFC10312", "make": "Ford", "model": "F-150", "year": 2013,
    "status": "active", "odometer": 98210,
    "specs": { "bodyClass": "Pickup", "fuel": "Gasoline", "cylinders": "6", "drive": "4WD/4-Wheel Drive/4x4" },
    "driver": { "name": "Lee Carter" },
    "recalls": [ { "id": "19V075000", "title": "Power train › automatic transmission › control module (tcm/pcm/tecm)", "reportedOn": "2019-02-11" }, "…" ],
    "serviceRequests": [ { "id": "r1", "title": "Oil change", "status": "done", "requestedOn": "2026-11-03" } ] } },
  "problems": [],
  "maxAgeSec": 0,
  "info": { "hash": "sha256:93d75daa…", "minRenderer": "1.0.0", "status": "published", "rollout": false, "ms": 107, "queryMs": 69,
            "requestId": "80ca1883-be51-4b19-b497-6c183da72530", "offlineActions": [] } } } }
```

**What is mixed, and where:** the layout has no vehicle in it, only `{ "$state": "/vehicle/name" }`. The data has no layout in it. The **renderer** in the app joins them: it builds a state object (`vehicle` from `data`, plus `/form`, `/params`, `/me`, `/problems`), reads each `$state` path from it, and draws the component. `/vehicle/name` becomes "2013 Ford F-150".

`info` is for people building screens: the content hash, the oldest renderer that can draw it, how long the whole answer took (`ms`) and how long the query part took (`queryMs`).

The page showed the recall list because the upkeep team answered; see [8](#8-a-teams-service-is-down) for when they do not.

---

## 3. Move around and refresh in the page

After the first load, links and buttons do not reload the page. React asks for the next screen through the website's own API route, which adds the token from the cookie:

```
POST http://127.0.0.1:5200/api/graphql      Cookie: garage_token=…     Origin: http://127.0.0.1:5200
{ "query": "query Screen(…) { screen(…) { … } }", "variables": { "id": "upkeep.list", "params": {}, "ctx": { … } } }
→ the same shape as in 2.4
```

- The route refuses a request from another site (`403`), a body over 100 KB (`413`), and a request with no cookie (`401`, and the page goes to sign-in).
- The page's address is updated with `history.replaceState`, so back and reload work.
- Pagination and filters on a list are **params**: pressing "Next" is `{ "after": "20" }`, the search box is `{ "search": "ford" }`. The screen's query takes them as variables.

---

## 4. Press a button that saves

Priya (Harbor Florist) adds a vehicle on `vehicles.add`. The button names an action, **not a mutation**:

```json
"form": { "type": "Form", "props": { "submitLabel": "Add vehicle" },
          "on": { "submit": { "action": "submit", "params": { "name": "add" } } } }
```

The screen file holds the action:

```json
"actions": { "add": {
  "mutation": "mutation ($input: AddVehicleInput!) { addVehicle(input: $input) { vehicle { id } problems { field message } } }",
  "permission": "vehicles:write",
  "then": { "navigate": { "screen": "vehicles.detail", "params": { "id": { "$result": "vehicle.id" } } }, "message": "Vehicle added" } } }
```

### 4.1 The call the app makes

```graphql
mutation Run($input: RunActionInput!, $ctx: ClientContext!) {
  runAction(input: $input, ctx: $ctx) { ok message fieldProblems { field message } navigate { screen params } refresh }
}
# variables
{ "input": { "screen": "vehicles.add", "variant": null, "version": 1, "action": "add",
             "input": { "vin": "ABC", "name": "", "odometer": 0 }, "key": "7c1e8a52-…" }, "ctx": { … } }
# header:  Idempotency-Key: 7c1e8a52-…
```

The app sends the **action's name and the form's values** and a key. The key is made when the form is opened and stays the same if the button is pressed twice.

### 4.2 What happens

1. The screen service reads **that version** of the screen from the registry and finds `actions.add`. An action that is not in the published screen does nothing.
2. It checks the action's permission (`vehicles:write`) for this person.
3. It runs the stored mutation through the gateway as Priya, with the same `Idempotency-Key`.
4. The vehicles subgraph checks the token and permission again, then calls its service:

```
POST http://vehicles-service:5510/vehicles
x-garage-internal: <the shared internal secret>      x-garage-tenant: harbor      x-garage-sub: priya
idempotency-key: 7c1e8a52-…
{ "vin": "ABC", "name": "", "odometer": 0 }
→ 422 { "problems": [ { "field": "vin", "message": "A VIN is 17 letters and numbers, without I, O or Q." } ] }
```

5. The service checks every rule: a real VIN (17 characters, no I, O or Q), not already added for this business, odometer not negative, and that the VIN decodes (NHTSA, or a recorded answer).

### 4.3 The answers

**A mistake** (the form stays, the problem shows under the VIN field):

```json
{ "data": { "runAction": { "ok": false, "message": "Fix the problems below.",
  "fieldProblems": [ { "field": "vin", "message": "A VIN is 17 letters and numbers, without I, O or Q." } ],
  "navigate": null, "refresh": false } } }
```

**No permission** (Lee, a driver) is an answer, not a crash:

```json
{ "data": { "runAction": { "ok": false, "message": "You can't do that.", "fieldProblems": [], "navigate": null, "refresh": false } } }
```

**It worked** (the corrected VIN, same key):

```json
{ "data": { "runAction": { "ok": true, "message": "Vehicle added", "fieldProblems": [],
  "navigate": { "screen": "vehicles.detail", "params": { "id": "v1e2c0f" } }, "refresh": false } } }
```

The app then opens the new vehicle's page, with `id` from the reply. It does not decide where to go; the published screen does.

**Pressed twice, or sent again with the same key:** the same reply, and one vehicle. The backend stores what worked, keyed by business, path and key; the same key with **different** values is refused (`409 That key was used with different values.`). A refused request is **not** remembered, so a corrected form with the same key is accepted.

### 4.4 What is stored

In the vehicles team's own DynamoDB (`garage_vehicles`), added in one transaction so a VIN cannot be added twice by two people at once:

```
pk = T#harbor   sk = V#v1e2c0f      the vehicle (id, vin, name, make, model, year, status, odometer, version, costPerMile, seq …)
pk = T#harbor   sk = VIN#1FTFW1ET5DFC10312   vehicleId = v1e2c0f     the lock
pk = T#harbor#KEY#/vehicles   sk = 7c1e8a52-…   hash, status 201, body, ttl      the idempotency record
```

---

## 5. The phone app

The phone app asks the same questions as the website, but straight to the gateway, because it has no server of its own. It holds the token itself (secure storage) and sends it.

```
POST http://127.0.0.1:5400/graphql     Authorization: Bearer <token>     Content-Type: application/json
{ "query": "query Nav(…)" , "variables": { "ctx": { "app": "garage-driver", "platform": "ios", "rendererVersion": "1.1.0" } } }
```

The gateway allows the phone's browser build (`127.0.0.1:5250`) through CORS. It starts on `vehicles.mine` (the profile's `start`). Tabs come from the `navigation` answer.

### 5.1 Offline copies

After every successful screen call the app keeps a copy, per person and business:

```
cache:dana:northside:vehicles.detail:[["id","v1"]]   →   { "screen": { …the answer… }, "cachedAt": 1797396500000 }
```

With no signal, the app shows the copy with "Saved at 09:40 UTC". Signing out clears them.

### 5.2 The offline queue

An action marked offline is allowed to wait. The screen's `info.offlineActions` lists them (`["request"]` on the service request screen). With no signal, pressing it stores:

```
queue:dana:northside   →   [ { "screen": "upkeep.request", "variant": null, "version": 1, "action": "request",
                               "input": { "vehicleId": "v1", "title": "Brake pads" }, "key": "e4b1…", "at": 1797396600000 } ]
```

When the signal returns, each item is sent with `runAction` and its **same key**, so a request that did arrive but whose reply was lost is not made twice. A refusal is shown to the person, never hidden.

---

## 6. Different people, different answers

The same address, the same question, three people (`vehicles.detail`, vehicle `v1`):

| | Dana (manager, Northside) | Lee (driver, Northside) | Priya (manager, Harbor) |
| --- | --- | --- | --- |
| Variant | `manager` | none, the default | `manager` |
| `retire` form and `actions` | in the layout | **removed** from the layout | in the layout |
| `driver` | in layout and data | **removed** from layout and data | |
| `data` | the vehicle, driver, recalls, requests | the same, without `driver` | **`{}`**: `v1` is not Harbor's |
| `problems` | `[]` | `[]` | `[]` |

- **Removed** means the server takes out the element **and** the data only that element used. The app is never trusted to hide something, and the data is never sent.
- Priya asking for Northside's `v1` is not an error and not a leak: the backend's lookup is inside her business's partition (`T#harbor`), so nothing is found.
- Costs and license numbers are also hidden **in the graph**, by permission, in case a screen asks for them (`costPerMile` for managers only; `licenseNumber` needs `drivers:license`).

---

## 7. Older apps and refusals

`rendererVersion` in `ctx` is the version of the renderer built into the app. Each component says when it first appeared (`since`) and what an older app draws instead (`fallback`).

| Situation | Question | Answer |
| --- | --- | --- |
| Current app, renderer 1.1.0 | `screen(vehicles.detail)` | The full screen |
| App with renderer 1.0.0 | the same, `rendererVersion: "1.0.0"` | The screen, with each newer component replaced by its fallback (a `DataList` for a `DataTable`, text for a chart) |
| App with renderer 0.9.0, too old | the same | `{ "data": null, "errors": [ { "message": "Update the app to see this page.", "extensions": { "code": "UPDATE_REQUIRED" } } ] }` |
| No token | any | `401 { "errors": [ { "message": "Unauthenticated" } ] }` |
| A token that is not valid | any | `401 { "errors": [ { "message": "Sign in first.", "extensions": { "code": "SIGN_IN_REQUIRED" } } ] }` |
| Wrong permission for a screen | `screen(drivers.list)` as Lee | `{ "message": "You can't open this page.", "extensions": { "code": "FORBIDDEN", "needs": "drivers:read" } }` |
| A screen that does not exist | `screen(nope.x)` | `{ "message": "There is no screen \"nope.x\".", "extensions": { "code": "NOT_FOUND" } }` |
| A screen asked for without a param it needs | `screen(vehicles.detail)` with no `id` | `{ "message": "This page needs \"id\".", "extensions": { "code": "BAD_PARAMS" } }` |

The token checks happen in the gateway before anything else runs. They are `401`, not `400`.

---

## 8. A team's service is down

With the upkeep subgraph stopped (`docker stop garage-upkeep-graph-1`), the same page question returned (shortened):

```json
{ "data": { "screen": { "id": "vehicles.detail", "version": 2,
  "data": { "vehicle": { "id": "v1", "name": "2013 Ford F-150", "odometer": 98210,
            "driver": { "name": "Lee Carter" }, "recalls": null, "serviceRequests": null } },
  "problems": [ { "path": "/vehicle/recalls", "reason": "UNAVAILABLE" },
                { "path": "/vehicle/serviceRequests", "reason": "UNAVAILABLE" } ] } } }
```

The recall and request parts say "Not available right now"; everything else is the vehicle's own data, from the other team. The same happens for NHTSA: when it cannot be reached the upkeep service answers from a recorded copy and flags it (`recorded: true`), and `NHTSA_DOWN=1` makes it fail so you can see the problem path. See [the GraphQL guide](graphql-gateway-and-subgraphs.md#6-when-a-subgraph-is-down).

---

## 9. A team publishes (from code)

`npm run publish:local` (or the `*-publish` container) runs `garage publish`, which signs in as the **team**, not as a person:

```
POST http://127.0.0.1:5430/service-token    { "client": "team-vehicles", "secret": "<team secret>" }
→ { "token": "…" }      claims: ns = "vehicles,drivers", permissions include studio:publish
```

Then, in this order, because screens are checked against the schema:

| Call | Does |
| --- | --- |
| `PUT /registry/graph/vehicles` `{ "sdl": "…", "url": "http://vehicles-graph:5500/graphql" }` | Composes with the others; checks no published screen version would break. `422` with `problems` if either fails. Replies `{ "version": 2 }` |
| `PUT /registry/modules/vehicles` `{ "module": { … }, "components": [ … ] }` | Checks the module file; stores it and the team's components |
| `POST /registry/screens-from-file` `{ "file": { … } }` for each screen | Checks the screen; replies `{ "result": "created" }` (new: live), `"draft"` (changed: saved as a draft) or `"same"` |

The command prints, per screen:

```
✓ schema "vehicles" published (version 2)
✓ module vehicles published
· screens/vehicles/vehicles.list.json: unchanged
✓ screens/vehicles/vehicles.detail~manager.json: changed: saved as a draft, publish it in the studio
```

A team may publish only its own names:

```
POST /registry/screens/upkeep.list/save   (as Vera, vehicles team)
→ 403 { "code": "FORBIDDEN", "message": "You may publish for \"vehicles,drivers\" only." }
PUT  /registry/graph/platform             (as a team)
→ 403 { "message": "Only the platform team changes the platform part of the graph." }
```

---

## 10. The studio

The studio's page (`127.0.0.1:5300`) talks to its own server, which adds the signed-in person's token and calls the screen service's registry API. The browser never has the token. Reads (`GET`) need no `Origin`; anything that changes something must come from the studio's own address.

### 10.1 Reading

```
GET /registry/screens                      → [ { "key": "drivers.detail", "liveVersion": 1, "latestVersion": 1, "owner": "drivers", "title": "Driver", "updatedBy": "team-vehicles" }, … ]
GET /registry/screens/vehicles.help        → { "meta": { "liveVersion": 1, "latestVersion": 9, … },
                                               "versions": [ { "version": 9, "status": "published", "hash": "sha256:…", "minRenderer": "1.0.0",
                                                               "note": "Doc example: add a word", "source": "studio", "previous": 1, "file": { … } }, … ],
                                               "audit": [ { "action": "rollback", "by": "Vera", "version": 1, "note": "…", "at": "…" }, … ] }
```

### 10.2 Checking as you type

```
POST /registry/check   { "file": { …the screen… } }
→ { "problems": [] }
→ { "problems": [ "layout.elements.page.props: unknown component \"Nope\"",
                  "layout.elements.head: is not reachable from the root" ] }
```

The same checks run when a screen is saved: every prop against its component, every state path against what the query returns, the query against the live graph.

### 10.3 Preview as another person

The studio asks the sign-in stub for a token for the chosen person (the stub allows this; a real identity provider would need a proper token exchange), then:

```
POST /registry/preview   { "file": { … }, "asToken": "<Dana's token>", "params": { "id": "v1" }, "app": "garage-web", "rendererVersion": "1.1.0" }
→ the same answer as the website would get; nothing is saved
   A preview runs **queries only**: a screen whose query is a mutation is refused (`422 A preview runs queries only.`), because the preview acts as another person.
```

### 10.4 Save, publish, roll out, roll back

```
POST /registry/screens/vehicles.help/save     { "file": { … }, "baseVersion": 8, "note": "Doc example: add a word" }
→ 200 { "key": "vehicles.help", "version": 9, "file": { … } }            a draft; nobody sees it
POST … same, baseVersion 8 again
→ 409 { "code": "CONFLICT", "message": "Someone saved a newer version. Load it again." }

POST /registry/screens/vehicles.help/publish  { "version": 9, "percent": 10, "note": "10 percent" }
→ { "liveVersion": 1, "latestVersion": 9, "rolling": { "version": 9, "percent": 10 } }
POST /registry/screens/vehicles.help/stop-rollout   { "note": "stop" }
→ { "liveVersion": 1, "latestVersion": 9 }
POST /registry/screens/vehicles.help/publish  { "version": 9, "note": "publish" }
→ { "liveVersion": 9, "latestVersion": 9 }
POST /registry/screens/vehicles.help/publish  { "version": 1, "note": "roll back" }
→ { "liveVersion": 1, "latestVersion": 9 }
```

Publishing an older version **is** a roll back. Every step is in the audit log with who, when and why. The next question from any app gets the new live version; the website and the phone app are not touched.

---

## 11. Rollouts

`publish` with `percent`, optionally with `flag` and `tenants`, makes a version visible to some people only. The screen service decides per person:

```
share = sha256(person + screen) mod 100       →  in the rollout when share < percent
```

The same person always gets the same answer, so a page does not flip between visits. In the answer, `info.rollout` is `true` for people in the share and `info.status` says which kind of version they got. `flag` (a flag name) keeps the version off until the flag is on; `tenants` limits it to some businesses.

---

## 12. Flags

Flags are named on/off switches a team lists in its `module.json` and switches on the flag page (`127.0.0.1:5420`). The screen service asks through OpenFeature, whose provider speaks OFREP, the open flag protocol:

```
POST http://127.0.0.1:5420/ofrep/v1/evaluate/flags/upkeep-insights    { "context": { "targetingKey": "dana", "tenant": "northside", "role": "manager" } }
→ 404 { "key": "upkeep-insights", "errorCode": "FLAG_NOT_FOUND", "errorDetails": "Nobody has turned this flag on or off." }     → the flag is OFF
→ 200 { "key": "upkeep-insights", "value": true, "reason": "STATIC", "variant": "on" }                                       → ON
```

A flag nobody has set is **off**. A flag that is switched back to "never set" is off again. Only an unreachable flag service falls back to the last value known, then to off. A flag can hide a whole module from an app's profile, hold back a version's rollout, or hide one element of a screen (the server then removes the element and the data only it used): upkeep's chart sits behind `upkeep-insights`.

---

## 13. Where the data lives

| What | Where | Shape |
| --- | --- | --- |
| Screen versions, live pointers, rollouts, change log, module files, app profiles, each team's schema, team components | The platform's registry: DynamoDB on `127.0.0.1:5440`, one table | `pk = SCREEN#vehicles.help`, `sk = META` / `V#0000000009` / `AUDIT#<time>#<id>`. Modules, profiles, schemas and components: `pk = MODULE#vehicles` (or `PROFILE#garage-web`, `GRAPH#upkeep`, `COMPONENTS#vehicles`), `sk = META` / `V#0000000002` |
| Vehicles, drivers, VIN locks, idempotency records | The vehicles team's own DynamoDB, `127.0.0.1:5520`, table `garage_vehicles` | `pk = T#northside`, `sk = V#v1` / `D#d1` / `VIN#…` |
| Service requests, idempotency records | The upkeep team's own DynamoDB, `127.0.0.1:5620`, table `garage_upkeep` | `pk = T#northside`, `sk = R#r1` |
| Flags | The flag service's file, volume `flags-data` | key → on/off, and a log of who changed what |
| The last good composed schema | The gateway's volume `gateway-data` | `supergraph.graphql` |
| The sign-in token | The website: an `HttpOnly` cookie. The phone: secure storage | |
| Offline copies and queue | The phone's storage | `cache:…`, `queue:…` |

A vehicle, as stored by the vehicles team:

```json
{ "pk": "T#northside", "sk": "V#v1", "id": "v1", "tenant": "northside", "vin": "1FTFW1ET5DFC10312",
  "name": "2013 Ford F-150", "make": "Ford", "model": "F-150", "year": 2013, "status": "active",
  "odometer": 98210, "driverId": "d1", "version": 1, "costPerMile": 0.62, "seq": 1797396349979 }
```

A business's data is one partition, so one query reads a business's vehicles and can never return another's. Nobody but a team's own service touches its database; other teams go through its graph.

See also: [the containers](containers.md), [versions and rollout](versions-and-rollout.md), [profiles and flags](profiles-and-flags.md), [the studio](studio.md), [the phone app](mobile.md).

## 14. Assigning a driver

Dana opens a vehicle, presses **Assign a driver**, and the app asks for `vehicles.assign` with `id=v3`. The screen's own query lists the business's drivers with aliases, so the Select gets `{ value, label }` rows without a team writing a special field:

```graphql
query ($id: ID!) { vehicle(id: $id) { id version name driver { id name } } drivers(first: 50) { rows { value: id label: name } } }
```

```json
{ "vehicle": { "version": 3, "name": "2003 Honda Accord" },
  "drivers": { "rows": [ { "value": "d1", "label": "Lee Carter" }, { "value": "d2", "label": "Robin Park" } ] } }
```

The form starts with `vehicleId` from the page's params and `expectedVersion` from `/vehicle/version`, so what it sends is the vehicle, the version Dana saw and the chosen driver. `runAction(screen: "vehicles.assign", action: "assign", input: { vehicleId: "v3", expectedVersion: 3, driverId: "d1" })` runs the stored mutation `assignDriver(input: AssignDriverInput!)` as Dana. The vehicles subgraph needs `vehicles:write` and `drivers:read`, then calls `POST /vehicles/v3/assign` on its own service, which changes the vehicle, the driver, and the driver who had the vehicle before **in one DynamoDB transaction**. Lee already has a vehicle, so the answer is:

```json
{ "ok": false, "message": "Fix the problems below.",
  "fieldProblems": [ { "field": "driverId", "message": "Lee Carter already has a vehicle. Take them out of it first." } ],
  "navigate": null, "refresh": false }
```

A stale `expectedVersion` answers `Someone changed this. Load it again.`, a driver of another business answers `We could not find that driver.`, and a driver (no `vehicles:write`) gets `FORBIDDEN`. On success the action's `then` navigates back to `vehicles.detail` with the vehicle's id and shows "Driver assigned". **Take the driver out** on the detail page is a second form that runs `releaseDriver` with the same version rule.

## 15. A screen behind a flag

`upkeep.booking` has `"flag": "upkeep-online-booking"` at the top of its file. With the flag off (nobody has set it):

```text
screen(id: "upkeep.booking")  →  errors[0].extensions.code = "NOT_FOUND"   ("There is no screen "upkeep.booking".")
navigation                    →  no "Book a day" entry
runAction on it               →  NOT_FOUND ("That page is not available.")
```

A team member turns the flag on in the flag page (it is listed in `module.json`, so only the upkeep team may). The screen service asks the flag service through OFREP on each request, so the page appears in the menu on the next call. Booking sends `requestService(input: { vehicleId, title, preferredDay, booking: true })` after the action's `check` (is this vehicle the business's?). The upkeep service then applies the booking rules: a real date, from tomorrow to 60 days ahead, Monday to Friday, at most three bookings a day for a business. A refusal comes back per field:

```json
{ "ok": false, "message": "Fix the problems below.",
  "fieldProblems": [ { "field": "preferredDay", "message": "We book Monday to Friday." } ], "navigate": null, "refresh": false }
```

A booking is stored with `status: "scheduled"` and `scheduledFor: "<day>"`; the same mutation without `booking: true` stays a plain request.

