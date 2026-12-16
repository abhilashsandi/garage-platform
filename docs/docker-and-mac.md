# Docker and the Mac

`npm run doctor` checks all of this and says what to fix.

| Problem | What this repo does |
| --- | --- |
| "Wrong origin" at `127.0.0.1`, because Next.js calls itself `localhost` | The same origin check in the web app and the studio (`src/origin.ts`): both names work, other sites are refused |
| No sign-in box from a managed browser | Every page has its own sign-in form, never the browser's box |
| Signed in as the wrong person | Browsers share cookies between ports on one address. Every cookie here starts with `garage_` |
| Signed in at `localhost` but not `127.0.0.1` | They are different sites to a browser. Every printed link uses `127.0.0.1` |
| Live updates blocked at `127.0.0.1` | `allowedDevOrigins` in each Next.js config |
| The phone's browser version refused | The gateway and the sign-in stub allow `127.0.0.1:5250` and `localhost:5250` |
| A VPN takes over `localhost` | `127.0.0.1` keeps working; containers call each other by name |
| A company proxy | Set `NODE_EXTRA_CA_CERTS` to its root certificate file; it goes into every build and container |
| NHTSA blocked by the VPN | The stubs answer from recorded real copies, and say so |
| Apple silicon | Checked: every image used has an arm64 build |
| No Docker Desktop | Colima works: `brew install colima docker docker-compose`, then `colima start`. Compose must be 2.24 or newer |
| Node 27 | Not supported by Next.js 16.5. Use 24 to 26, or Docker |

On the Mac, after `git pull`: `npm run doctor`, then `npm run docker:up`.

## A network that inspects HTTPS (SELF_SIGNED_CERT_IN_CHAIN)

A build that stops with `npm error code SELF_SIGNED_CERT_IN_CHAIN` is on a network whose proxy replaces the certificates of every site. Docker has to be told to trust the proxy's root certificate while it builds.

1. **Put the company certificates in one PEM file.** On a Mac, the ones your company installed are in the System keychain:
   ```bash
   security find-certificate -a -p /Library/Keychains/System.keychain > "$HOME/corp-ca.pem"
   ```
   (Or export the proxy's root certificate from Keychain Access as PEM.) The build adds this file to the certificates the image already has, so it only needs the company ones.
2. **Set the variable in the same terminal, with the full path,** then run the check:
   ```bash
   export NODE_EXTRA_CA_CERTS="$HOME/corp-ca.pem"
   npm run doctor
   ```
   `doctor` says how many certificates it found and fails if the file is missing or is not PEM. `docker:up` and `docker:dev` make the path absolute, so every repo reads the same file.
3. **Try it before a long build** (this must print 200; if it prints a certificate error the file is the wrong one):
   ```bash
   docker run --rm -v "$NODE_EXTRA_CA_CERTS":/ca.pem:ro -e NODE_EXTRA_CA_CERTS=/ca.pem node:24-alpine node -e "fetch('https://registry.npmjs.org/').then(r=>console.log(r.status))"
   ```
4. **You no longer have to wait to find out.** `docker:up`, `docker:dev` and `npm run doctor` run a pre-flight check first, in a few seconds. It tries the npm registry from this computer and from a container, with your certificate file, and checks that every Dockerfile's certificate secret has the name its compose file passes. If something is wrong it stops with what to do, before any build starts. `GARAGE_SKIP_PREFLIGHT=1` skips it.
5. **Run `npm run docker:dev` or `docker:up` again** in that terminal. The variable does not carry to another terminal or to VS Code's, so export it again there, or put the line in `~/.zshrc`.

Pulling base images (`node:24-alpine`, DynamoDB, Jaeger) uses Docker Desktop's own trust of the Mac's keychain, so it usually works without this.

## Live changes

`npm run docker:dev` starts the same containers with Compose's watch mode: save a file and the service restarts, a page redraws, a shared package is rebuilt inside its container, and a saved screen in a team repo is published again. It does not check types. It uses the same ports and stored data, so it runs one or the other.

## Seeing the GraphQL calls (debug level)

A page is drawn on the **server**: the website's Next.js server asks the gateway, and the screen service asks the gateway again for the screen's own query. The browser's network tab sees none of that. Switch on the debug level and the calls are printed in the log of the service that makes them:

```bash
npm run docker:dev -- --debug          # GraphQL: queries, variables and answers
npm run docker:dev -- --debug=all      # also the REST calls (studio to the registry, a subgraph to its service)
npm run docker:debug                   # the same as --debug
```

(`GARAGE_DEBUG=graphql npm run docker:dev` does the same. `GARAGE_DEBUG_MAX=6000` shows longer answers; the default cuts each at 2000 characters.)

What you see, for one page open (shortened):

```text
web-1      | ┌ graphql  web → gateway   200   124 ms   trace 5ead3d5819dd84319a130bbab2f4d462
web-1      | │ query      query Screen($id: ID!, $params: JSON, $ctx: ClientContext!) { screen(id: $id, params: $params, ctx: $ctx) { id version … } }
web-1      | │ variables  {"id":"vehicles.detail","params":{"id":"v1"},"ctx":{"app":"garage-web","platform":"web", …}}
web-1      | └ answer     {"data":{"screen":{"id":"vehicles.detail","version":3,"layout":{…},"data":{"vehicle":{…}}}}}
screens-1  | ┌ graphql  screen service → gateway (the screen's own query)   200   55 ms   trace 5ead…
screens-1  | │ query      query ($id: ID!) { vehicle(id: $id) { id version name … recalls(first: 5) { … } } }
screens-1  | │ variables  {"id":"v1"}
screens-1  | └ answer     {"data":{"vehicle":{"id":"v1", …}}}
vehicles-graph-1 | ┌ http     subgraph → service   GET /vehicles/v1   200   7 ms   trace 5ead…   (with --debug=all)
```

- **Who prints what:** `web` prints its own queries and the browser's calls to `/api/graphql` (an action, a form). `screens` prints each screen's stored query, its `check` and its mutation. With `--debug=all`, `studio` prints its registry calls and each team's graph prints its calls to its service.
- **Follow one page:** every block has the trace id. Search for it in the logs, or paste it into Jaeger (http://127.0.0.1:16686).
- **What is hidden:** headers are never printed, and a value under a key named like `token`, `password`, `secret` or `cookie` shows as `«hidden»`. Everything else in a query's variables and answers is printed, licence numbers included, so use it on your own computer only.
- **What is not shown:** the gateway's own work between the subgraphs (see the trace for that).

## Memory

The images need about 6 GB while building. Docker Desktop: Settings, Resources, Memory.
