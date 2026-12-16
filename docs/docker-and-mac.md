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

## Live changes

`npm run docker:dev` starts the same containers with Compose's watch mode: save a file and the service restarts, a page redraws, a shared package is rebuilt inside its container, and a saved screen in a team repo is published again. It does not check types. It uses the same ports and stored data, so it runs one or the other.

## Memory

The images need about 6 GB while building. Docker Desktop: Settings, Resources, Memory.
