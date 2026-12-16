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
- **Hide parts by permission** with `requires` on an element: the server removes it, and the data only it used. `visible` is for looks only.
- **Variants.** A file named `vehicles.detail~manager.json` with `"variant": "manager"` is served to people whose role is `manager`.
- **A changed file becomes a draft.** `garage publish` makes new screens live, and changed ones drafts for someone to publish in the studio. `garage publish --live` makes changed screens live at once; `npm run docker:dev` uses it, so a saved file shows up on the page while you work. Studio edits are never overwritten.
- **Actions.** `"on": { "submit": { "action": "submit", "params": { "name": "add" } } }` runs the screen's `actions.add`: `{ "mutation": "...", "permission": "...", "then": { "navigate": { "screen": "...", "params": { "id": { "$result": "vehicle.id" } } } } }`. A mutation returns `problems { field message }`, which show under the fields. Mark an action `"offline": true` if it is safe to send later from a phone with no signal.
