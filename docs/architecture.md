# Architecture

One gateway serves every app. Each team owns a slice: its screens (JSON), its part of the graph, and its backend. The platform team owns how a screen is stored, checked, delivered and drawn.

```mermaid
flowchart LR
  subgraph platform["garage-platform"]
    web["Web, Next.js"]
    mobile["Phone, Expo"]
    studio["Studio"]
    gateway["Gateway<br/>+ Apollo Router"]
    screens["Screen service<br/>Apollo on Express"]
    registry[("Registry, DynamoDB")]
    flags["Flag service"]
    identity["Sign-in stub"]
  end
  subgraph vehicles["garage-vehicles"]
    vGraph["Subgraph"] --> vStub["Backend stub"]
  end
  subgraph upkeep["garage-upkeep"]
    uGraph["Subgraph"] --> uStub["Backend stub"]
  end
  web -->|token| gateway
  mobile -->|token| gateway
  gateway -->|screen, navigation, runAction| screens
  screens -->|the screen's own query| gateway
  gateway --> vGraph
  gateway --> uGraph
  screens --> registry
  screens -->|reads| flags
  studio -->|registry API| screens
  vStub --> nhtsa["NHTSA public APIs"]
  uStub --> nhtsa
```

## Who owns what

| Layer | The team | The platform team |
| --- | --- | --- |
| Screens | Its JSON screens, the query in each, its menu entries | The renderer, core components, the schema screens are checked against |
| Components | Its own, such as `VinCard` | The core set, design tokens, accessibility, the renderer version |
| Graph | Its types and resolvers, deployed as its own subgraph | The gateway, token and limit checks, `screen`, `navigation`, `runAction` |
| Backend | Its service, its data, every business rule | The shared start of a service (`subgraph-kit`), never a rule |
| Picking | `module.json`: what the module offers | App profiles: what each app shows, to whom |
| Versions | Publishing, rolling out and back its own screens | The registry |
| Flags | Naming them, switching its own | The flag service |
| People | Which permission each screen and field needs | Sign-in, tokens, roles |

How it is enforced: separate repos; a team publishes only its own namespace (`vehicles.*`); a schema change must join the others and only add, and every screen version that could still be shown must still work; each backend is on its team's own Docker network; `scripts/no-business.mjs` fails if platform code names the example's business.

## Opening a page

```mermaid
sequenceDiagram
  participant App as Web or phone
  participant GW as Gateway + Router
  participant SS as Screen service
  participant V as Vehicles subgraph
  participant U as Upkeep subgraph
  App->>GW: screen vehicles.detail, id v1, with token
  GW->>GW: check token and limits
  GW->>SS: screen
  SS->>SS: profile, permission, variant, version
  SS->>GW: the stored query, with the person's own token
  GW->>V: the vehicle and its driver
  GW->>U: recalls and requests
  GW-->>SS: one answer
  SS->>SS: take out what this person may not have, and its data
  SS-->>App: layout and data
```

The screen service calls back through the gateway so two teams' data is joined in one place. The call carries a marker, and a screen's own query may not ask for `screen` or `runAction`, so a screen cannot load itself.

## The screen contract

`screen(id, params, ctx)` answers `layout: JSON!` and `data: JSON`, kept apart. The app builds its state from both: starting values, then the data, then `/form` (what a person types), `/params`, `/problems` and `/me`. Refreshing the data never wipes a form.

A part of the data that could not be fetched is listed in `problems` by its path; the component that shows it says "Not available right now". A missing number is never shown as zero.

A button names an action. The app sends the action's name and the form's values; the screen service finds that action in that published version, checks the permission, runs the action's `check` query first when it has one (for example "is this vehicle one of this business's?"), and then runs the mutation stored there as the signed-in person. The variant must be the person's own role. The app never holds a mutation.

See [versions and rollout](versions-and-rollout.md), [profiles and flags](profiles-and-flags.md).

## Not built

The phone's over-the-air updates, OpenTelemetry tracing, AI help in the studio, events between teams, real production backends (each team's service is small, but has its own DynamoDB), a real sign-in provider, a second person approving a publish, separate test and live environments. Everything in front of the backends is real.
