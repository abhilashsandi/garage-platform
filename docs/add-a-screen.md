# Add a screen

A screen is a JSON file in your team repo: a title, who may open it, its params, the GraphQL query that fills it, its actions, and a layout of components.

## With the generator

```
npm run page:new -- upkeep.history --kind list --field serviceRequests --columns title,status --permission upkeep:read --nav History
npm run check
npm run publish:local
```

Kinds: `static` (a page with no data), `list`, `detail` (needs `--field`, and an `id` param), `form` (needs `--mutation` and `--input`).

## In the studio

**New screen** makes a draft with a heading. Add components from the Outline, bind props to live data from the Data tab, save, publish. Then run `garage pull <screen>` in your repo to bring it back into a file, so the repo and the registry agree.

## By hand

```json
{
  "id": "vehicles.detail",
  "title": "Vehicle",
  "permission": "vehicles:read",
  "params": { "id": { "type": "id", "required": true } },
  "query": "query ($id: ID!) { vehicle(id: $id) { name odometer } }",
  "layout": {
    "root": "page",
    "elements": {
      "page": { "type": "Stack", "props": {}, "children": ["name", "miles"] },
      "name": { "type": "Heading", "props": { "text": { "$state": "/vehicle/name" } } },
      "miles": { "type": "Stat", "props": { "label": "Odometer", "value": { "$state": "/vehicle/odometer" }, "format": "distance" } }
    }
  }
}
```

List it in `module.json` (`screens`, and `nav` for a menu entry). `npm run check` runs checks on your computer: every prop against its component, every path against what the query returns, the names and flags. It does not ask the live graph. `npx garage check --remote` also checks every query and mutation against the live graph; the registry always does when you publish.

## Good to know

- **Values are raw.** The server sends no finished text. A component takes a `format` (`number`, `money`, `distance`, `date`, `dateTime`, `yesNo`). A sentence made of several fields is a field in your subgraph.
- **A whole screen behind a flag.** `"flag": "upkeep-online-booking"` at the top of the file (the flag must be listed in the module's `module.json`). While the flag is off the screen is "not found" for everyone, its actions are refused and its menu entry is hidden. `upkeep.booking` in `garage-upkeep` is the example. A single element can carry a `flag` too.
- **Params and their hint.** `"params": { "id": { "type": "id", "required": true, "example": "v1" } }`. `example` is a value that works in your starting data; the studio shows `id=v1` in its Params box, and the preview error uses it. Only your team knows which ids exist, so without an example the box shows `id=<id>`.
- **Hide parts by permission** with `requires` on an element: the server removes it, and the data only it used. `visible` is for looks only.
- **Variants.** A file named `vehicles.detail~manager.json` with `"variant": "manager"` is served to people whose role is `manager`.
- **A changed file becomes a draft.** `garage publish` makes new screens live, and changed ones drafts for someone to publish in the studio. `garage publish --live` makes changed screens live at once; `npm run docker:dev` uses it, so a saved file shows up on the page while you work. `garage publish --rollout 10` sends each changed screen to 10% of people first (1 to 99; widen or stop it in the studio). Studio edits are never overwritten.
- **Actions.** `"on": { "submit": { "action": "submit", "params": { "name": "add" } } }` runs the screen's `actions.add`: `{ "mutation": "...", "permission": "...", "then": { "navigate": { "screen": "...", "params": { "id": { "$result": "vehicle.id" } } } } }`. A mutation returns `problems { field message }`, which show under the fields. Mark an action `"offline": true` if it is safe to send later from a phone with no signal.
- **Ask the graph first (`check`).** An action may carry `"check": { "query": "query ($id: ID!) { vehicle(id: $id) { id } }", "variables": { "id": "vehicleId" }, "message": "That vehicle is not one of your business's." }`. Before the mutation runs, the screen service runs this query **as the person**; when the first field comes back empty, the action is refused and the message is shown under the first mapped form field. `variables` maps a variable of the query to a field of the form. Use it for "does this belong to me?" questions that another team's data answers. It is checked when the screen is published (it must be a query, valid against the graph, with the variables it names).
- **A form that must not overwrite someone else's change** starts a hidden field from the data: `"state": { "form": { "expectedVersion": { "$state": "/vehicle/version" } } }`, and the mutation takes `expectedVersion`. Data that only the starting values read is still sent.
