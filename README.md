# garage-platform

A proof of concept for server-driven UI with team-owned slices. A small platform team owns how a screen is stored, checked, delivered and drawn. Each team owns what its screens say, the data they show, and the rules behind them.

The example is a small business keeping track of its vehicles, drivers and upkeep. It uses two free public APIs from the US safety agency (NHTSA): a VIN decoder and safety recalls. Vehicles, drivers and service requests are made up.

**New here?** Open [docs/how-it-works.html](docs/how-it-works.html) in a browser for an illustrated tour, then [docs/getting-started.md](docs/getting-started.md) to run it.

| Repo | Owner | Holds |
| --- | --- | --- |
| `garage-platform` (this one) | Platform team | Web, phone app, studio, gateway, screen service, flags, sign-in stub, shared packages |
| `garage-vehicles` | Vehicles team | Modules `vehicles` and `drivers`: screens, subgraph, backend with its own DynamoDB, the `VinCard` component |
| `garage-upkeep` | Upkeep team | Module `upkeep`: recalls and service requests, with its own DynamoDB |

Clone all three into one folder.

## Run it

You need Docker with Compose 2.24 or newer, and Node 24 to 26 for the npm commands. Nothing is installed globally.

```
cd garage-platform
npm run doctor          # checks this computer, and says how to fix what is wrong
npm run docker:up       # builds and starts everything
```

Open the website at <http://127.0.0.1:5200> and sign in as Dana, Lee or Priya. The studio is at <http://127.0.0.1:5300> (sign in as Sam, Vera or Uma). Use `127.0.0.1`: a VPN can take over the name `localhost`.

| What | Address |
| --- | --- |
| Website | http://127.0.0.1:5200 |
| Phone app, in a browser | http://127.0.0.1:5250 |
| Studio | http://127.0.0.1:5300 |
| Gateway (GraphQL) | http://127.0.0.1:5400/graphql |
| Screen service | http://127.0.0.1:5410 |
| Flag switchboard | http://127.0.0.1:5420 |
| Sign-in stub | http://127.0.0.1:5430 |
| DynamoDB Local | http://127.0.0.1:5440 |
| Database page (with `docker:tools`) | http://127.0.0.1:5441 |

The ports do not overlap with weather-sdui, so both can run at once.

## Commands

| Command | Does |
| --- | --- |
| `npm run doctor` | Checks Docker, Compose, ports, certificates, addresses and the three repos |
| `npm run docker:up` | Builds and starts the platform and every team repo found next to it |
| `npm run docker:dev` | The same, with live changes: save a file and it shows |
| `npm run docker:tools` | Adds the database page |
| `npm run docker:platform` | Only the platform, to run one team from its own repo |
| `npm run docker:down`, `docker:reset` | Stop; stop and delete the stored screens and flags |
| `npm run docker:logs` | Follow the logs |
| `npm run setup`, `build`, `check`, `test` | Without Docker |
| `npm run e2e` | API tests against the running stack |
| `npm run e2e:browser` | Browser tests: sign-in, forms, studio, flags, phone app, accessibility. Set `PW_CHANNEL=msedge` or `chrome` to use an installed browser |
| `npm run tokens:update` | Makes the Tailwind theme, CSS variables and phone values from the design tokens |
| `npm run packages:pack` | Makes the package files team repos keep in `vendor/` |
| `npm run domain:new -- <name>` | Makes a new team repo |

The phone app runs in a simulator or emulator on the computer itself (Docker cannot run them): see [docs/mobile.md](docs/mobile.md).

## Read next

- [Getting started](docs/getting-started.md) and [architecture](docs/architecture.md)
- Add a [screen](docs/add-a-screen.md), a [module](docs/add-a-module.md), a [team repo](docs/add-a-domain-repo.md), or [connect an API](docs/connect-an-api.md)
- [Versions and rollout](docs/versions-and-rollout.md), [profiles and flags](docs/profiles-and-flags.md), the [studio](docs/studio.md)
- [Docker and the Mac](docs/docker-and-mac.md), [decision trees](docs/decision-trees.md)
- [What the build learned for the architecture document](docs/architecture-feedback.md)
- [Where it stands, and how to continue](docs/continue-prompt.md)

## Making a page

In a team repo (`garage-vehicles`, `garage-upkeep`, or one made with `npm run domain:new`):

```
npm run page:new -- upkeep.history --kind list --field serviceRequests --columns title,status --nav History
npm run check
npm run publish:local
```

`page:new` writes a working screen (kinds: `static`, `list`, `detail`, `form`) and lists it in the module file. The same page can be built in the studio. [Create a new layout, end to end](docs/new-layout-end-to-end.md) walks through both ways. All documents are listed in [docs/README.md](docs/README.md).
