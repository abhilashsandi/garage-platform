# The studio

<http://127.0.0.1:5300>. Sign in as a team member: **Vera** (vehicles and drivers), **Uma** (upkeep), **Sam** (everything), or **Dana** (a manager: she can open the studio's pages to look, but cannot preview or change anything).

| Page | Does |
| --- | --- |
| Screens | Every screen by module: live version, rolling out, newest, last change. Variants are their own rows |
| A screen | The editor, below |
| New screen | A title, a name and a module; it starts as a draft with a heading |
| Profiles | Which modules each app shows, to which businesses, behind which flag. Platform team only |
| Graph | Every team's types, who owns them |
| Components | Every component with its example, the app version that first drew it, and what an older app draws instead |
| Flags | Opens the flag page |

## The editor

- **Outline**: the layout as a list. Move, remove, add a component (with example props), pick one to change its props in a form made from the component's schema. A prop can be bound to live data.
- **JSON**: the whole screen. Checks run as you type, with the same checks as the registry, against the live graph.
- **Data**: every path the query returns, with its value, and Copy for the binding.
- **Preview**: the app's own renderer, with real data, as Dana, Lee or Priya, at any supported app version, with params. It needs the permission to publish, and runs queries only, never a mutation. Nothing is saved, and buttons do not run.
- **Save as draft** makes the next version; **Publish**, **Roll out** to a share (with a flag and businesses), **Stop rollout**, **Roll back**, **Retire**, **Take down**, **Delete**. Everything is in the change log.
- **Versions** with status, the app version each needs, who saved it and why, and a line-by-line **Compare** against the editor.

Rules: a published version is never edited; a team edits only its own namespace; unsaved text is never lost (it asks before leaving a version, and typing during a save is kept).

`garage pull <screen>` writes the live version back to your repo's file, so the repo and the studio agree.
