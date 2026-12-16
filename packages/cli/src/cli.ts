#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { checkModuleFile, checkScreenFile, ModuleFile, registryKey, ScreenFile, type TeamComponent } from '@garage/screen-schema';

/** garage.config.json, in a team's repo. */
interface Config {
  team: string;
  /** The module files, one per module. */
  modules: string[];
  /** The screens folder. */
  screens: string;
  /** The team's schema, and where its subgraph answers. */
  graph?: { name: string; schema: string; url: string };
  /** Team components, as published definitions. */
  components?: string;
}

const env = process.env;
const screensUrl = env.GARAGE_SCREENS_URL ?? 'http://127.0.0.1:5410';
const identityUrl = env.GARAGE_IDENTITY_URL ?? 'http://127.0.0.1:5430';

const args = process.argv.slice(2);
const command = args[0];
const flag = (name: string) => args.includes(`--${name}`);
/** The value after a flag: --rollout 10 */
const valueOf = (name: string) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : undefined; };
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const say = (text: string) => console.log(text);
const fail = (text: string): never => {
  console.error(text);
  process.exit(1);
};

const config: Config = (() => {
  const path = join(process.cwd(), 'garage.config.json');
  if (!existsSync(path)) return fail('There is no garage.config.json here. Run garage from your team repo.');
  return JSON.parse(readFileSync(path, 'utf8')) as Config;
})();

function filesIn(dir: string, ext: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesIn(path, ext) : path.endsWith(ext) ? [path] : [];
  });
}
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as unknown;

function load() {
  const modules = config.modules.map((file) => ({ file, body: readJson(file) as { id: string; flags?: string[] } }));
  const screens = filesIn(config.screens, '.json').map((file) => ({ file, body: readJson(file) }));
  const components = config.components && existsSync(config.components) ? (readJson(config.components) as TeamComponent[]) : [];
  return { modules, screens, components };
}

async function token(): Promise<string> {
  const response = await fetch(`${identityUrl}/service-token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: config.team, secret: env.GARAGE_TEAM_SECRET ?? 'local-team-secret' }) }).catch(() => undefined);
  if (!response?.ok) return fail(`Could not sign in as ${config.team}. Is the platform running? (${identityUrl})`);
  return ((await response.json()) as { token: string }).token;
}

async function call(method: string, path: string, body: unknown, bearer: string) {
  const response = await fetch(`${screensUrl}/registry${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` }, ...(body !== undefined && { body: JSON.stringify(body) }) }).catch((e: Error) => fail(`Could not reach the screen service at ${screensUrl}: ${e.message}`));
  const json = (await response.json().catch(() => ({}))) as { message?: string; problems?: string[] };
  return { ok: response.ok, status: response.status, json };
}

/** Checks on this computer: no platform needed. */
function checkLocal(): string[] {
  const { modules, screens, components } = load();
  const problems: string[] = [];
  const parsedModules = new Map<string, ModuleFile>();
  for (const m of modules) {
    const found = checkModuleFile(m.body);
    for (const p of found) problems.push(`${m.file}: ${p}`);
    const parsed = ModuleFile.safeParse(m.body);
    if (parsed.success) parsedModules.set(parsed.data.id, parsed.data);
  }
  const seen = new Set<string>();
  for (const s of screens) {
    const parsed = ScreenFile.safeParse(s.body);
    const module = parsed.success ? parsedModules.get(parsed.data.id.split('.')[0]!) : undefined;
    for (const p of checkScreenFile(s.body, { ...(module && { module }), teamComponents: components })) problems.push(`${s.file}: ${p}`);
    if (parsed.success) {
      const key = registryKey(parsed.data);
      if (seen.has(key)) problems.push(`${s.file}: "${key}" is in two files`);
      seen.add(key);
    }
  }
  for (const module of parsedModules.values()) for (const screen of module.screens) if (!screens.some((s) => (s.body as { id?: string; variant?: string }).id === screen && !(s.body as { variant?: string }).variant)) problems.push(`module ${module.id}: screen "${screen}" has no file`);
  return problems;
}

async function checkRemote(): Promise<string[]> {
  const bearer = await token();
  const { modules, screens } = load();
  const problems: string[] = [];
  void modules;
  for (const s of screens) {
    const answer = await call('POST', '/check', { file: s.body }, bearer);
    if (!answer.ok) return [`The check failed: ${answer.json.message ?? answer.status}`];
    for (const p of (answer.json as { problems?: string[] }).problems ?? []) problems.push(`${s.file}: ${p}`);
  }
  return problems;
}

async function main() {
  if (command === 'check') {
    const problems = checkLocal();
    if (flag('remote')) problems.push(...(await checkRemote()));
    if (problems.length > 0) {
      for (const p of problems) console.error(`✗ ${p}`);
      return fail(`${problems.length} problem${problems.length === 1 ? '' : 's'}. Nothing was published.`);
    }
    return say(`✓ ${load().screens.length} screens and ${config.modules.length} module file${config.modules.length === 1 ? '' : 's'} pass${flag('remote') ? ', also against the live graph' : ''}.`);
  }

  if (command === 'publish') {
    const problems = checkLocal();
    if (problems.length > 0) {
      for (const p of problems) console.error(`✗ ${p}`);
      return fail('Fix these first. Nothing was published.');
    }
    const bearer = await token();
    const { modules, screens, components } = load();
    // With --rollout 10 a changed screen goes to 10% of people first, not to nobody (a draft) or everybody.
    const rollout = valueOf('rollout') === undefined ? undefined : Number(valueOf('rollout'));
    if (rollout !== undefined && (!Number.isInteger(rollout) || rollout < 1 || rollout > 99)) return fail('--rollout takes a share from 1 to 99, for example: garage publish --rollout 10');
    if (rollout && flag('live')) return fail('Use --live or --rollout, not both.');
    // The schema first (screens are checked against it), then the modules, then the screens.
    if (config.graph) {
      const sdl = readFileSync(config.graph.schema, 'utf8');
      const r = await call('PUT', `/graph/${config.graph.name}`, { sdl, url: config.graph.url }, bearer);
      if (!r.ok) return fail(`✗ schema: ${r.json.message}\n${(r.json.problems ?? []).map((p) => `  - ${p}`).join('\n')}`);
      say(`✓ schema "${config.graph.name}" published (version ${(r.json as { version?: number }).version})`);
    }
    for (const m of modules) {
      const r = await call('PUT', `/modules/${m.body.id}`, { module: m.body, ...(components.length > 0 && { components }) }, bearer);
      if (!r.ok) return fail(`✗ ${m.file}: ${r.json.message}\n${(r.json.problems ?? []).map((p) => `  - ${p}`).join('\n')}`);
      say(`✓ module ${m.body.id} published`);
    }
    let failed = 0;
    for (const s of screens) {
      // With --live (used while developing) a changed screen goes live at once instead of waiting as a draft.
      const r = await call('POST', '/screens-from-file', { file: s.body, ...(flag('live') && { live: true }), ...(rollout && { rollout }) }, bearer);
      if (!r.ok) {
        failed += 1;
        console.error(`✗ ${relative(process.cwd(), s.file)}: ${r.json.message}\n${(r.json.problems ?? []).map((p) => `  - ${p}`).join('\n')}`);
        continue;
      }
      const result = (r.json as { result: string }).result;
      say(`${result === 'same' ? '·' : '✓'} ${relative(process.cwd(), s.file)}: ${result === 'created' ? 'new, live' : result === 'live' ? 'changed: published, live' : result === 'rolling' ? `changed: rolling out to ${rollout}% of people` : result === 'draft' ? 'changed: saved as a draft, publish it in the studio' : 'unchanged'}`);
    }
    if (failed > 0) return fail(`${failed} screen${failed === 1 ? '' : 's'} could not be published. The rest were.`);
    return;
  }

  if (command === 'lint') {
    // Who may import whom in this team repo. No platform needed.
    const { lint, teamRules } = await import('./lint.js');
    const found = lint(process.cwd(), teamRules(process.cwd()));
    for (const f of found) console.error(`✗ ${f.file}:${f.line}  ${f.message}  (${f.rule})`);
    if (found.length > 0) return fail(`${found.length} boundary problem${found.length === 1 ? '' : 's'}.`);
    return say('✓ This repo keeps to its boundaries: its graph and service apart, its modules apart, and nothing taken from outside the repo or from other parts of the platform.');
  }

  if (command === 'pull') {
    const id = args[1];
    if (!id) return fail('Say which screen: garage pull orders.detail');
    const bearer = await token();
    const r = await call('GET', `/screens/${id}`, undefined, bearer);
    if (!r.ok) return fail(r.json.message ?? 'Not found');
    const { meta, versions } = r.json as unknown as { meta: { liveVersion: number }; versions: { version: number; file: unknown }[] };
    const live = versions.find((v) => v.version === meta.liveVersion);
    if (!live) return fail('Nothing is live for that screen.');
    const existing = filesIn(config.screens, '.json').find((f) => (readJson(f) as { id?: string; variant?: string }).id === id.split('~')[0] && ((readJson(f) as { variant?: string }).variant ?? '') === (id.split('~')[1] ?? ''));
    const target = existing ?? join(config.screens, id.split('.')[0]!, `${id}.json`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, `${JSON.stringify(live.file, null, 2)}\n`);
    return say(`✓ wrote version ${live.version} to ${target}`);
  }

  say('garage check [--remote]    check screens and module files; --remote also checks against the live graph\ngarage publish [--live | --rollout N]   publish the schema, modules and screens as this team; --live makes changes live, --rollout 10 sends them to 10% of people\ngarage lint                check who imports whom in this repo (graph and service apart, modules apart)\ngarage pull <screen>       write the live version back to the file');
  process.exit(command ? 1 : 0);
}

await main();
