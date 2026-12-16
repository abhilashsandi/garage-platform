# Add a module

A module is one capability, with its own screens and data. A team repo may hold several (`garage-vehicles` holds `vehicles` and `drivers`).

`module.json` describes it, with no logic:

```json
{
  "id": "upkeep",
  "owner": "team-upkeep",
  "screens": ["upkeep.list", "upkeep.recalls", "upkeep.request"],
  "nav": [{ "label": "Upkeep", "screen": "upkeep.list", "permission": "upkeep:read" }],
  "subgraph": "upkeep",
  "flags": ["upkeep-online-booking", "upkeep-insights"]
}
```

- The id is the **namespace**: the module may publish `upkeep.*` and nothing else.
- Every screen is listed; every `nav` entry names a listed screen; every flag a screen uses is listed, and starts with the module id.
- List the module in `garage.config.json` (`modules`). Several modules may share one subgraph.
- A team's identity may cover several modules (`team-vehicles` publishes `vehicles` and `drivers`). That is set in the sign-in stub's `TEAMS`.
- To show the module in an app, the platform team adds it to the app's profile: [profiles and flags](profiles-and-flags.md).
