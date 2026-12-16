# Versions and rollout

A saved version never changes. A change makes a new one. Publishing moves a pointer; rolling back is publishing an older version.

| What | Versioned as | Changed by | Store release? |
| --- | --- | --- | --- |
| Renderer and components | 1.1.0 style; each component says when it first drew | Platform team; a team for its own components | Only for a new native part |
| A screen | 1, 2, 3 and a hash of its content | The owning team | No |
| An app profile | 1, 2, 3 | Platform team | No |
| The GraphQL schema | Only additions | The owning team | No |

A version is `draft` when saved, `published` once it has been live or rolling out, and `retired` when someone takes it out of use for good. The live version cannot be retired.

## Which version does a person get?

1. Is the module on in this app's profile, for this business? If not, there is no such page.
2. May the person open it?
3. Is there a variant named for their role (`vehicles.detail~manager`)? Try it first, then the default.
4. Is a version rolling out, is its flag on, is their business included, and are they in the share? They get it. The share is worked out from the person and the screen, so the same person always gets the same answer.
5. Otherwise the live version.
6. If their app is too old for it, the newest older published version it can draw. If none: "Update the app".

Parts the app is too old for become their fallbacks first: each component names what an older app draws instead, at most three in a row.

## Rolling out and back

In the studio: choose a share (1 to 100 percent), optionally a flag and the businesses, and **Roll out**. Widen by publishing the same version to 100%. **Stop rollout** drops it. **Roll back** moves the live pointer to an older version. Everything is in the change log, with who and why.

From a team repo, `garage publish --rollout 10` does the first step for every changed screen file: it is saved and sent to 10% of people at once. Publishing and `--live` are different: `--live` is for development, because it makes the change live for everybody.

Changes made at the same moment do not overwrite each other. Saving, publishing, stopping a rollout, taking down, retiring and deleting all check that nobody changed the screen since it was read; the second one is told `CONFLICT` ("Someone changed this screen at the same moment. Load it again.") and nothing is written.

## Checks before a publish

The command and the registry both check: the layout against every component's props, every path against what the query returns, the query and mutations against the live graph, the name against the team's namespace, flags against `module.json`. A new schema must join the others, and every screen version that can still be shown must still validate against it.

## Saving

A save names the newest version the editor started from. If someone saved since, it is refused as a conflict and the editor's text stays put.
