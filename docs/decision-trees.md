# Decision trees

## Does this need a deploy?

| What changed | What ships |
| --- | --- |
| Order, wording, adding or removing existing components; a field already in the graph; a button | Publish a screen version. **No deploy** |
| Which modules an app shows | Publish the app profile |
| A flag | Switch it |
| A new field or a change in the graph | Deploy your subgraph (and service if needed). The gateway reloads by itself. The apps are not touched |
| A business rule or stored data | Deploy your service |
| A core component, web | Deploy the website |
| A core component, phone, JavaScript only | A new app build, or an over-the-air update (not set up here) |
| A team's own component | The next website deploy and phone build; until then an older app draws its fallback |
| A new native part (the camera) | A new app build and a store release |

## Component or prop?

- **A new kind of thing:** a new component, `since` the new renderer version, with a fallback an older app can draw.
- **A new option on a component:** a new optional prop, with the version it came in. Never change what a prop means, and never add a new *allowed value* to a prop: an older app would drop the whole element. Add a new prop or component.

## Where does it live?

| It is | Put it in |
| --- | --- |
| What a person sees and does | A screen (JSON) |
| A sentence made of several fields | A field in your subgraph |
| Which data a page needs | The screen's query |
| A rule, a permission, a stored fact | Your service, with the permission also checked in the graph |
| Something every team needs | A platform component or package |
| Something only your team needs | Your own component in `components/` |

## A screen has data from another team

Use their field in your query. Never call their service. If their field can fail, your component shows "Not available right now" and the rest of the page still comes back. Ask them to keep the field until no screen version that can be shown uses it.
