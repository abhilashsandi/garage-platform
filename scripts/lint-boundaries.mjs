// Who may import whom in the platform, and the Tailwind rules. Run after a build: it uses the CLI's lint engine.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const engine = join(root, 'packages', 'cli', 'dist', 'lint.js');
if (!existsSync(engine)) {
  console.error('Build first: node scripts/build.mjs (the lint uses the CLI package).');
  process.exit(1);
}
const { lint } = await import(`file://${engine.replace(/\\/g, '/')}`);

const dirs = (folder) => readdirSync(join(root, folder), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const apps = dirs('apps');
const packages = dirs('packages');
const appNames = apps.flatMap((a) => {
  const file = join(root, 'apps', a, 'package.json');
  return existsSync(file) ? [JSON.parse(readFileSync(file, 'utf8')).name] : [];
});
const starts = (target, folder) => target !== undefined && (target === folder || target.startsWith(`${folder}/`));
const deepInto = (spec) => /^@garage\/[^/]+\/(src|dist)\b/.test(spec);

const imports = [];
for (const a of apps) {
  for (const b of apps) {
    if (a !== b) imports.push({ name: 'apps-apart', in: `apps/${a}/`, check: (_s, target) => (starts(target, `apps/${b}`) ? `The app "${a}" does not import the app "${b}". Apps talk over HTTP; shared code goes in a package.` : undefined) });
  }
}
imports.push({
  name: 'packages-below-apps', in: 'packages/',
  check: (spec, target) => (starts(target, 'apps') || appNames.includes(spec) ? 'A package does not import an app. Apps use packages, not the other way round.' : undefined),
});
imports.push({ name: 'no-deep-imports', in: '', check: (spec) => (deepInto(spec) ? `${spec} reaches inside a package. Import its public entry.` : undefined) });
for (const p of packages) {
  imports.push({
    name: 'no-deep-imports', in: `packages/${p}/`,
    check: (_s, target) => (target && /^packages\/[^/]+\/(src|dist)\b/.test(target) && !target.startsWith(`packages/${p}/`) ? 'Import another package by its name, not by its folder.' : undefined),
  });
}
const NEUTRAL = ['screen-schema', 'registry', 'design-tokens', 'subgraph-kit', 'cli'];
const UI = /^(react|react-dom|react-native|expo|next)(\/|$)|^react-native-/;
for (const p of NEUTRAL.filter((n) => packages.includes(n))) {
  imports.push({ name: 'neutral-packages', in: `packages/${p}/`, check: (spec) => (UI.test(spec) ? `@garage/${p} runs on a server and in tools. It does not import ${spec}.` : undefined) });
}
imports.push({
  name: 'web-and-phone-apart', in: 'packages/components-web/',
  check: (spec) => (/^(react-native|expo)(\/|$)|^react-native-|^@garage\/components-native/.test(spec) ? 'The web components do not import the phone components or React Native.' : undefined),
});
imports.push({
  name: 'web-and-phone-apart', in: 'packages/components-native/',
  check: (spec) => (/^(next|react-dom)(\/|$)|^@garage\/components-web/.test(spec) ? 'The phone components do not import the web components, Next.js or react-dom.' : undefined),
});

// Tailwind: only the design tokens exist. A bracket value on a colour, a spacing or a text size is a value off the scale.
const OFF_SCALE = /(?:^|[\s"'`:])(?:[a-z0-9-]+:)*(?:p[xytblr]?|m[xytblr]?|gap(?:-[xy])?|space-[xy]|text|bg|border|ring|rounded|fill|stroke|from|to|via)-\[[^\]\s]+\]/;
const DEFAULT_COLOUR = /(?:^|[\s"'`:])(?:[a-z0-9-]+:)*(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|shadow|accent|caret|decoration)-(?:red|blue|green|gray|grey|slate|zinc|neutral|stone|orange|amber|yellow|lime|emerald|teal|cyan|sky|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/;
const text = [];
for (const where of ['apps/web/', 'apps/studio/', 'packages/components-web/']) {
  text.push({ name: 'tokens-only', in: where, extensions: ['.tsx'], pattern: OFF_SCALE, message: 'A bracket value is off the scale. Use a token (p-md, gap-sm, text-sm, bg-accent).' });
  text.push({ name: 'tokens-only', in: where, extensions: ['.tsx', '.css'], pattern: DEFAULT_COLOUR, message: "Tailwind's own colours are switched off. Use a token (bg-accent, text-muted)." });
}

const findings = lint(root, { imports, text });
for (const f of findings) console.error(`✗ ${f.file}:${f.line}  ${f.message}  (${f.rule})`);
if (findings.length > 0) {
  console.error(`\n${findings.length} boundary problem${findings.length === 1 ? '' : 's'}.`);
  process.exit(1);
}
console.log('✓ Boundaries hold: apps stay apart, packages stay below apps, neutral packages import no UI, web and phone stay apart, only design tokens are used.');
