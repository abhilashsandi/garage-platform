# What running this taught

What building and running Garage showed about the design. The list of changes to the architecture document is kept outside the repos.

- **Hive Gateway** (since replaced by [Apollo Router](apollo-router-migration.md)) joined two Apollo subgraphs, checked tokens against a remote key list and limited requests per person. An invalid token came back as 400, so a small wrapper checks first. It has no depth setting, so a plugin limits depth, fields and aliases.
- **`layout: JSON!`** held the whole screen. New components, new layouts and changed text never touched the GraphQL schema.
- **A screen needs `params`** to say which record it shows.
- **A refused request must not be remembered under its idempotency key.** The corrected form was refused as the old answer.
- **A flag nobody has set is off.** After "never set" the service must not keep the last value.
- **Reads from the page carry no Origin header.** Check Origin only for calls that change something.
- **A preview acts as another person, so it may only read.** The first version ran any query, a mutation included, as the chosen person.
- **Team component definitions are checked on publish:** a core name, a bad or too-new `since`, or a fallback that is not a core component would break or replace components for every team.
- **Claim the idempotency key before running, not after.** Two presses at the same moment both ran when the key was stored only afterwards.
- **An empty namespace may publish nothing.** A token without the claim used to be allowed everything.
- **A rollout share is 1 to 100.** A share of 0 used to publish to everyone.
- **Only published versions run actions**, never drafts.
- **A team with two modules** needs a namespace that allows a list.
- **Two teams sharing a type** must mark it `@shareable`.
- **A screen may use data from another team** in one query, through the gateway. If that team's service fails, the page still comes back and the part says "Not available right now".
