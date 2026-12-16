# Profiles and flags

## App profiles

Each app has a profile listing the modules it shows (`profiles/*.json`, published to the registry, editable in the studio).

```json
{ "app": "garage-driver", "start": "vehicles.mine",
  "modules": [ { "id": "vehicles", "enabled": true },
               { "id": "upkeep", "enabled": true, "tenants": ["northside", "harbor"] } ] }
```

- Pilot with one customer: list their business in `tenants`.
- Keep the phone app small: list fewer modules.
- Pause a module: `enabled: false`. Its pages and menu entries disappear on the next request.
- A profile decides what an app **shows**, not what a person is **allowed** to do. Subgraphs and backends check permissions every time.

## Flags

A flag is on or off for everyone, and **off until someone turns it on**. Teams list their flags in `module.json`; they start with the module id. The flag page (<http://127.0.0.1:5420>) reads the list from the published module files, so it needs no deploy. A team switches only its own flags; the platform team switches all.

A flag can be used in three places:

| Where | While off |
| --- | --- |
| `flag` on a profile's module entry | The whole module is gone from that app |
| `rollout.flag` on a version | Nobody gets that version |
| `flag` on an element | The server removes that part, and the data only it used |

The screen service asks OpenFeature, whose provider speaks OFREP (the open protocol) to the flag service. Another provider can replace it without touching screens or modules. If the flag service does not answer, the last value known is used, then off.
