# AGENTS.md

Garage is a proof of concept for server-driven UI with team-owned slices. This repo is the platform team's. Two team repos sit next to it (`garage-vehicles`, `garage-upkeep`). People read README.md; this file is for coding agents.

## Commands

Node 24 to 26. pnpm comes through npx; install nothing globally.

| Task | Command |
| --- | --- |
| Install and build | `npm run setup` |
| Tests | `npm test` (each package runs Vitest) |
| Registry tests against a real DynamoDB | `DYNAMODB_ENDPOINT=http://127.0.0.1:5440 npx vitest run` in `packages/registry` (the stack must be running) |
| API tests against the running stack | `npm run e2e` |
| Browser tests against the running stack | `npm run e2e:browser` |
| Start everything | `npm run docker:up`, or `npm run docker:dev` for live changes |
| After changing a design token | `npm run tokens:update` |
| After changing `screen-schema`, `subgraph-kit` or `cli` | `npm run packages:pack`, so team repos get the new files |

## Map

```
apps/web/            Next.js: sign-in, menu, draws screens (Tailwind)
apps/mobile/         Expo: the same screens (React Native)
apps/studio/         Next.js: edit, preview, compare, publish, roll back
apps/gateway/        The gateway apps call: token check, limits, a token per team
apps/router/         Apollo Router settings and its script: joins the subgraphs, behind the gateway
apps/screen-service/ Apollo on Express: screen, navigation, runAction; the registry API; profiles
apps/flags/          Flag service: OFREP for OpenFeature, and its own page
apps/identity-stub/  Signs demo tokens for made-up people
packages/            screen-schema, renderer (no React), components-web, components-native (one file per component in
                     src/components/, forms in src/components/forms/, all listed in src/registry.tsx), design-tokens,
                     registry, subgraph-kit, cli
profiles/            Which modules each app shows
templates/domain/    What a new team repo starts from
```

## Rules that always apply

- **The platform knows no business.** No vehicle, driver or recall in platform code. A new platform feature must work with any module.
- **The screen schema is the source of truth.** Components and props are Zod schemas in `packages/screen-schema`. Never write a screen check anywhere else.
- **Old apps keep working.** A new component or prop raises `RENDERER_VERSION`, records `since`, and has a fallback. Never change what a prop means: add a new one. Never add a new allowed *value* to a prop.
- **`layout` is JSON.** Never make a GraphQL type per component.
- **The business comes from the token**, never from what the app sends. Hidden is not protected: what a person may not see is removed on the server, with the data only it used.
- **No React in `screen-schema`, `renderer`, `registry`.** The website (React 19.3.1) and the phone (19.3.0) have their own React; never share a hook.
- **Styles come from tokens.** Tailwind sees only the tokens (`--*: initial`). No brackets such as `p-[13px]`, no colours outside `packages/design-tokens/src/tokens.mjs`. Class names are written in full, never built from pieces.
- **Studio-only code stays out of the website.** The website's JavaScript must stay small.
- **Never read or print** `.env`, `*_key*`, or tokens in logs.
- **A published version is never edited.** Save a new one.
- **Keep the docs current**, in the same change.

## Definition of done

1. `npm run build` and `npm test` pass.
2. `npm run docker:up`, then `npm run e2e` passes.
3. Anything a person sees was opened in a browser, at `127.0.0.1`.
4. The docs and the right AGENTS.md are updated.
