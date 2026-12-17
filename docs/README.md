# Garage platform: documents

Start with **getting started**, then **create a new layout**.

| Read | When |
| --- | --- |
| [Getting started](getting-started.md) | The first time: run it, sign in as each person |
| [Create a new layout, end to end](new-layout-end-to-end.md) | You want a new page, from code or the studio |
| [Tracing](tracing.md) | One trace per page across every hop, how to read it in Jaeger, and what to use on AWS |
| [Architecture diagram (interactive)](architecture-diagram.html) | Open in a browser: pan, zoom, search, follow "when a page opens" and "when a team publishes" as guided views. Made from `architecture-diagram.json` with the archify skill; edit the JSON and deliver again to change it |
| [Architecture map](architecture-map.html) | Open in a browser: the three repos, every container and how a page and a publish travel through them |
| [How it works (illustrated)](how-it-works.html) | Open in a browser: animated request walk-through, versions, people |
| [Deep dive: publish and page load](deep-dive.html) | Open in a browser: how a schema reaches the gateway, and one page built from two teams, with diagrams |
| [Architecture](architecture.md) | How the parts fit; who owns what |
| [The Docker containers](containers.md) | What each container does, ports, networks, start order |
| [GraphQL gateway and subgraphs, with examples](graphql-gateway-and-subgraphs.md) | How teams' graphs join into one; entities, `@key`, `@requires`; composition checks |
| [Technical flows, with requests and responses](technical-flows.md) | Every flow: what loads, which GraphQL, which subgraph, real payloads |
| [Add a screen](add-a-screen.md) | The screen file, line by line |
| [Add a module](add-a-module.md) | The module file |
| [Add a team repo](add-a-domain-repo.md) | A new team with its own slice |
| [Connect an API](connect-an-api.md) | Calling an outside service from a backend |
| [Versions and rollout](versions-and-rollout.md) | Which version a person gets; rolling out and back |
| [Profiles and flags](profiles-and-flags.md) | Which modules each app shows; flags |
| [The studio](studio.md) | The browser editor |
| [The phone app](mobile.md) | Running it, offline, older apps |
| [Docker and the Mac](docker-and-mac.md) | `docker:up`, `docker:dev`, addresses, problems |
| [Decision trees](decision-trees.md) | Does this need a deploy? Where does it live? |
| [One page, start to finish](request-trace.html) | The vehicle page, with the real request and response at every hop |
| [From Hive to Apollo Router](apollo-router-migration.md) | Why and how the gateway moved to Apollo Router: design, test and load results. The Hive version is on the `hive` branch |
| [What running this taught](architecture-feedback.md) | Findings from building and testing |
| [Continue this project](continue-prompt.md) | A prompt for a new agent or a new computer |
