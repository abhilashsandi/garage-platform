# Create a new layout, end to end

Two ways to make a screen: **from code** (a file in your team repo, with a generator) or **in the studio** (a browser editor). Both end in the same place: a versioned screen in the registry that the website and the phone app draw, with no deploy of either app.

The example adds a **Service history** page to the upkeep team: a table of a vehicle's service requests, in the website and the phone app.

## Before you start

```
cd garage-platform && npm run doctor && npm run docker:up     # the stack, in Docker
```

Open <http://127.0.0.1:5200> and sign in as Dana, and <http://127.0.0.1:5300> (the studio) as Uma, the upkeep team. Each is a made-up person; see [getting started](getting-started.md).

---

## Path A: from code

### 1. Generate the screen

In your team repo (`garage-upkeep`):

```
npm run page:new -- upkeep.history --kind list --field serviceRequests --columns title,status --permission upkeep:read --nav "History"
```

| Kind | For | Needs |
| --- | --- | --- |
| `static` | A page of text | Nothing |
| `list` | A table with a "next" button | `--field` (the graph field that returns rows), `--columns` |
| `detail` | One record, by id | `--field`, `--columns`; the page takes an `id` |
| `form` | A form that saves something | `--mutation`, `--input` (the mutation's input type), `--fields` |

The generator writes `screens/upkeep/upkeep.history.json` and lists it, and its menu entry, in `module.json`. You get a working page that you then change.

### 2. Read the file

```json
{
  "id": "upkeep.history",
  "title": "History",
  "permission": "upkeep:read",
  "params": { "after": { "type": "text" } },
  "query": "query ($after: String) { serviceRequests(first: 20, after: $after) { rows { id title status } next } }",
  "layout": {
    "root": "page",
    "elements": {
      "page":  { "type": "Stack", "props": { "gap": "lg" }, "children": ["head", "table", "pager"] },
      "head":  { "type": "Heading", "props": { "text": "History" } },
      "table": { "type": "DataTable", "props": { "rows": { "$state": "/serviceRequests/rows" }, "columns": [ { "field": "title", "label": "Title" }, { "field": "status", "label": "Status" } ] } },
      "pager": { "type": "Pager", "props": { "next": { "$state": "/serviceRequests/next" } }, "visible": { "$state": "/serviceRequests/next" } }
    }
  }
}
```

The parts:

- **`query`** asks the graph for the data. The answer is the page's **state**: the `serviceRequests` part above is read at `/serviceRequests/...`.
- **`layout`** is a tree of components: `root` names the top element; every element has a `type`, `props` and `children`.
- **`{ "$state": "/path" }`** reads a value from state; **`{ "$bindState": "/form/name" }`** reads and writes it (form fields).
- **`permission`** is who may open it; **`requires`** on one element hides that part; **`flag`** hides it until a flag is on.
- **`params`** are what the page is told: `id`, a number, a choice, a date.
- The list of components, with what each takes, is in the studio under **Components** (every prop, an example, and what an older app draws).

### 3. Change it, then check

Edit the layout. Then:

```
npm run check
```

It checks every prop against its component, every `$state` path against what the query returns, the query against your schema, the name against your namespace (`upkeep.*`), and flags against `module.json`. It says what is wrong and where.

### 4. Publish it

```
npm run publish:local
```

A **new** screen goes live at once. A **changed** screen is saved as a **draft** (nobody sees it) so someone can look at it in the studio and publish it.

### 5. See it

Open <http://127.0.0.1:5200/upkeep/history> as Dana, and <http://127.0.0.1:5250> for the phone app. The address is the screen id: `upkeep.history` is `/upkeep/history`. Uma sees it in the studio list; the menu entry shows if you gave `--nav`, and if the app's profile lists the module (see [profiles and flags](profiles-and-flags.md)).

### 6. Change it later

Edit the file, `npm run check`, `npm run publish:local`, then publish the draft in the studio. While you work, `npm run docker:dev` publishes every saved screen file live at once. Take the live version back to code any time: `npx garage pull upkeep.history`.

---

## Path B: in the studio

### 1. Make it

Studio, **New screen**: a title, a name (`upkeep.history`) and a module. It starts as a draft with one heading.

### 2. Build it

On the screen's page:

- **Outline** shows the layout as a list. **Add** a component (it comes with example props), move it, remove it. Pick a component to change its props in a form made from the component's own schema.
- **Data** shows every path the query returns, with real values. **Copy** gives you the binding (`/serviceRequests/rows`). A prop can be bound to any of them.
- **JSON** is the whole file. The checks run as you type, against the live graph. Use it for the query, the params and the actions.
- **Preview** draws the page with the app's own renderer, with real data, **as** Dana, Lee or Priya, at any app version, with params. Nothing is saved and buttons do not run.

### 3. Save and publish

1. Write a note ("added service history") and **Save as draft**. That makes version N. Nobody sees it.
2. **Roll out** to a share first if you want (a percentage of people, a flag, some businesses), or **Publish** to everyone.
3. Reload the website: the page is there. **Roll back** moves everyone to an older version in one click.

### 4. Bring it into code

So the repo and the registry agree, in your team repo:

```
npx garage pull upkeep.history
```

---

## Which path?

| | Code | Studio |
| --- | --- | --- |
| Good for | New pages, forms and actions, anything that goes through review | Fast changes to text, order and layout; looking at a page as someone else |
| Review | A pull request | The change log, who and why |
| Tests | `npm run check` in CI | The same checks, as you type |
| A new component | Add it in `components/` | Not here: it needs an app build |

Both end with versions in the registry. A published version is never edited: a change is a new version.

## When a layout needs more

| You want | Do |
| --- | --- |
| Data the graph does not have yet | Add a field to your subgraph (`graph/schema.graphql` and its resolver), `npm run docker:dev`, then use it |
| A button that saves | A `form` screen: an `actions` entry holds the mutation. See [add a screen](add-a-screen.md) |
| Different pages for managers and drivers | A variant: `upkeep.history~manager.json` |
| A part for a pilot only | A flag in `module.json`, and `flag` on the element |
| A new kind of thing | A new component: [add a team repo](add-a-domain-repo.md), "Your own component". Older apps draw its fallback until they are updated |

## When something is off

| You see | Because |
| --- | --- |
| "Not available right now" in a part | Another team's data failed; the rest of the page is fine |
| A blank page | The module is not in the app's profile, or the screen needs a flag that is off |
| "You can't open this page" | The person lacks the screen's permission |
| `npm run check` says a path is not in the query | The query does not return what a `$state` reads: change one |
| "A screen version that can still be shown would break" | A schema change removed a field an older screen still uses. Add fields, never remove |
