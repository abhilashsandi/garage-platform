# Getting started

1. Clone `garage-platform`, `garage-vehicles` and `garage-upkeep` into one folder.
2. `cd garage-platform`, then `npm run doctor`. It checks Docker, Compose, ports, certificates, and that every address works at `127.0.0.1` and at `localhost`. Fix what it says.
3. `npm run docker:up`. The first build takes a few minutes. When it ends, three jobs publish the teams' schemas, module files, screens and the app profiles. They retry until the other teams' schemas are in, so wait about 30 seconds.
4. Open <http://127.0.0.1:5200> and sign in as **Dana** (manager at Northside Bakery). Open a vehicle: the page joins data from two teams.
5. Sign out and sign in as **Lee** (a driver). He gets the default layout, no license numbers, no costs, and no Drivers page.
6. Sign in as **Priya** (a manager at Harbor Florist). She sees none of Northside's vehicles.
7. Open the studio, <http://127.0.0.1:5300>, as **Vera** (vehicles team). Open `vehicles.help`, change the text in the Outline, save a draft, publish it, and reload the website: it changed with no deploy. Roll it back.

## What each person can do

| Person | Business | Can |
| --- | --- | --- |
| Dana | Northside Bakery | Everything at Northside, license numbers included |
| Lee | Northside Bakery | Look at Northside's vehicles, open his own vehicle, ask for service. No costs or license numbers |
| Priya | Harbor Florist | Everything at Harbor, nothing at Northside |
| Sam | Platform team | Publish anything in the studio |
| Vera | Vehicles team | Publish `vehicles.*` and `drivers.*` screens |
| Uma | Upkeep team | Publish `upkeep.*` screens |

## When something does not start

- `npm run docker:logs` follows every container. `docker ps` shows which are healthy.
- A team job that keeps failing says why in its log: `docker logs garage-vehicles-publish-1`.
- **Without the internet:** `NHTSA_OFFLINE=1 npm run docker:up` (PowerShell: `$env:NHTSA_OFFLINE = '1'; npm run docker:up`) makes both team services use their recorded VIN and recall answers, and say so on the page. CI and the tests run this way, because tests never call an outside service.
- **A changed screen file after the first start is a draft:** `docker:up` publishes new screens live and changed ones as drafts (so a studio edit is never overwritten). To see a changed file at once, use `npm run docker:dev` (it publishes live while you work) or run `npx garage publish --live` in the team repo.
- **See the GraphQL calls:** `npm run docker:dev -- --debug` prints every query and its answer from the website's server and the screen service, which the browser cannot show. `--debug=all` adds the REST calls. See [Docker and the Mac](docker-and-mac.md).
- **Traces:** open http://127.0.0.1:16686 (Jaeger), choose the service `gateway`, press Find Traces. The gateway also answers every call with `x-trace-id`. See [tracing](tracing.md).
- **Checks:** `npm run check` (names, build, boundaries, unit tests), `npm run lint` (who imports whom, tokens only), `npm run e2e` (API tests through the gateway) and `npm run e2e:browser` (every page of every app, the illustrated docs on a laptop and a phone, accessibility, and the main flows). A team repo has `npm run check` (types, `garage lint`, screens) and `npm test`.
- `npm run docker:reset` deletes everything stored (screens, flags, and each team's DynamoDB). Run `npm run docker:up` after it to start fresh.
