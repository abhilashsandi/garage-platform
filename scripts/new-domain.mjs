// Makes a new team repo next to this one: npm run domain:new -- <name> [--service-port 5710] [--graph-port 5700]
// It starts with one module, one screen, a subgraph, a stub backend and the Docker files, so the first page works at once.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [name, ...rest] = process.argv.slice(2);
const opt = (n, d) => (rest.includes(`--${n}`) ? rest[rest.indexOf(`--${n}`) + 1] : d);
if (!name || !/^[a-z][a-z0-9]*$/.test(name)) {
  console.error('Give the new repo a short lowercase name, such as: npm run domain:new -- fuel');
  process.exit(1);
}
const dir = resolve(root, '..', `garage-${name}`);
if (existsSync(dir)) {
  console.error(`${dir} already exists.`);
  process.exit(1);
}
const gport = Number(opt('graph-port', 5700));
const sport = Number(opt('service-port', 5710));
const Cap = name[0].toUpperCase() + name.slice(1);
const put = (path, content) => {
  const full = join(dir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
};

put('package.json', {
  name: `garage-${name}`, version: '0.1.0', private: true, type: 'module',
  scripts: { build: 'tsc -p tsconfig.json', check: 'tsc -p tsconfig.json --noEmit && garage lint && garage check', 'publish:local': 'garage publish', 'platform:update': `node ../garage-platform/scripts/pack.mjs ${name}`, 'page:new': 'node scripts/page-new.mjs', 'docker:dev': 'node ../garage-platform/scripts/docker.mjs dev' },
  dependencies: { '@garage/subgraph-kit': 'file:vendor/garage-subgraph-kit-0.1.0.tgz', '@garage/screen-schema': 'file:vendor/garage-screen-schema-0.1.0.tgz', '@garage/cli': 'file:vendor/garage-cli-0.1.0.tgz', express: '^5.1.0', graphql: '^17.0.0', pino: '^9.9.0' },
  overrides: { '@garage/screen-schema': 'file:vendor/garage-screen-schema-0.1.0.tgz' },
  devDependencies: { typescript: '^5.9.3', tsx: '^4.20.0', '@types/node': '^24.0.0', '@types/express': '^5.0.0' },
});
put('tsconfig.json', { compilerOptions: { target: 'ES2023', module: 'NodeNext', moduleResolution: 'NodeNext', lib: ['ES2023', 'DOM'], strict: true, noUncheckedIndexedAccess: true, skipLibCheck: true, esModuleInterop: true, resolveJsonModule: true, outDir: 'dist', rootDir: '.', isolatedModules: true }, include: ['graph/src', 'service/src'] });
put('garage.config.json', { team: `team-${name}`, modules: ['module.json'], screens: 'screens', graph: { name, schema: 'graph/schema.graphql', url: `http://${name}-graph:${gport}/graphql` }, components: 'components/components.json' });
put('components/components.json', '[]\n');
put('module.json', { id: name, owner: `team-${name}`, screens: [`${name}.home`], nav: [{ label: Cap, screen: `${name}.home` }], subgraph: name, flags: [] });
put(`screens/${name}.home.json`, {
  id: `${name}.home`, title: Cap, params: { after: { type: 'text' } },
  query: 'query ($after: String) { items(first: 20, after: $after) { rows { id name } next } }',
  layout: { root: 'page', elements: {
    page: { type: 'Stack', props: { gap: 'lg' }, children: ['head', 'table', 'pager'] },
    head: { type: 'Heading', props: { text: Cap, subtitle: 'This is the first page of a new team. Change it, then publish.' } },
    table: { type: 'DataTable', props: { rows: { $state: '/items/rows' }, columns: [{ field: 'name', label: 'Name' }] } },
    pager: { type: 'Pager', props: { next: { $state: '/items/next' } }, visible: { $state: '/items/next' } },
  } },
});
put('graph/schema.graphql', `extend schema @link(url: "https://specs.apollo.dev/federation/v2.5", import: ["@key"])

type Item {
  id: ID!
  name: String!
}

type ItemPage {
  rows: [Item!]!
  next: String
}

type Query {
  items(first: Int!, after: String): ItemPage!
}
`);
put('graph/src/server.ts', `import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'graphql';
import { callBackend, requirePermission, startSubgraph, type BaseContext } from '@garage/subgraph-kit';

const service = process.env.${name.toUpperCase()}_SERVICE_URL ?? 'http://${name}-service:${sport}';
const secret = process.env.INTERNAL_SECRET ?? 'local-internal-secret';
const typeDefs = parse(readFileSync(join(process.cwd(), 'graph', 'schema.graphql'), 'utf8'));

await startSubgraph<BaseContext>({
  name: '${name}-graph',
  port: Number(process.env.PORT ?? ${gport}),
  typeDefs,
  ready: async () => (await fetch(\`\${service}/health\`)).ok,
  resolvers: {
    Query: {
      items: async (_: unknown, a: { first: number; after?: string }, ctx: BaseContext) => {
        requirePermission(ctx, '${name}:read');
        const out = await callBackend<{ rows: unknown[]; next: string | null }>(\`\${service}/items?first=\${Math.min(a.first, 50)}&after=\${a.after ?? 0}\`, { tenant: ctx.principal.tenant, headers: { 'x-garage-internal': secret } });
        if (!out.ok) throw new Error(out.message);
        return out.data;
      },
    },
  },
});
`);
put('service/src/server.ts', `import express from 'express';

const port = Number(process.env.PORT ?? ${sport});
const secret = process.env.INTERNAL_SECRET ?? 'local-internal-secret';
// Made-up data, apart by business. Replace it with your real service.
const items = [{ id: '1', tenant: 'northside', name: 'First item' }, { id: '2', tenant: 'northside', name: 'Second item' }, { id: '3', tenant: 'harbor', name: 'Harbor item' }];

const app = express();
app.get('/health', (_req, res) => void res.json({ ok: true }));
app.use((req, res, next) => (req.header('x-garage-internal') === secret && req.header('x-garage-tenant') ? next() : void res.status(401).json({ message: 'Not allowed.' })));
app.get('/items', (req, res) => {
  const mine = items.filter((i) => i.tenant === req.header('x-garage-tenant'));
  const start = Number(req.query.after ?? 0);
  const rows = mine.slice(start, start + Number(req.query.first ?? 20));
  res.json({ rows, next: start + rows.length < mine.length ? String(start + rows.length) : null });
});
app.listen(port, '0.0.0.0', () => console.log(JSON.stringify({ level: 'info', service: '${name}-service', message: 'listening', port })));
`);
put('contracts/openapi.yaml', `openapi: 3.1.0
info: { title: ${Cap} service, version: 0.1.0 }
paths:
  /items:
    get:
      summary: A page of items for one business (x-garage-tenant)
      parameters:
        - { name: first, in: query, schema: { type: integer } }
        - { name: after, in: query, schema: { type: string } }
      responses:
        '200': { description: A page of items }
`);
put('README.md', `# garage-${name}\n\nA team repo for the Garage platform. It owns the module \`${name}\`: its screens, its part of the graph and its backend.\n\n\`\`\`\nnpm install\nnpm run check          # types, screens and module file\nnpm run page:new       # add a screen\nnpm run docker:dev     # the whole stack, with this repo's changes live\nnpm run publish:local  # publish to a running platform\n\`\`\`\n\nStart with garage-platform/docs/add-a-domain-repo.md.\n`);
put('AGENTS.md', `# garage-${name}\n\nOne team's slice: screens, subgraph and a backend, for the module \`${name}\`.\n\n- Screens are JSON in \`screens/\`. Run \`npm run check\` after changing one. Never edit a published version: publish a new one.\n- \`module.json\` lists every screen, menu entry and flag. A flag a screen uses must be listed there.\n- The graph only adds: add fields, never remove or rename them. Old screen versions may still use them.\n- Business rules live in \`service/\`, never in the graph or a screen. Check permissions in the graph and again in the service.\n- Share nothing with other teams but contracts: the graph, \`contracts/openapi.yaml\` and events.\n- The platform's packages are in \`vendor/\`. Update them with \`npm run platform:update\`, never by hand.\n`);
put('.gitignore', 'node_modules/\ndist/\n.data/\n.env\n*_key*\n');
put('scripts/.keep', '');

// The Docker files and the page generator are the same for every team.
const py = spawnSync('python', [join(root, 'scripts', 'make-domain-files.py'), '--one', dir, name, String(sport), String(gport)], { stdio: 'inherit' });
if (py.status !== 0) process.exit(py.status ?? 1);
writeFileSync(join(dir, 'scripts', 'page-new.mjs'), readTemplate('scripts/page-new.mjs'));
function readTemplate(p) {
  return spawnSync('node', ['-e', `process.stdout.write(require('fs').readFileSync(${JSON.stringify(join(root, 'templates', 'domain', p))},'utf8'))`], { encoding: 'utf8' }).stdout;
}
spawnSync('git', ['init', '-q'], { cwd: dir });
spawnSync('node', [join(root, 'scripts', 'pack.mjs'), name], { stdio: 'inherit', shell: true });
console.log(`\nCreated ${dir}\nNext: cd ../garage-${name} && npm install && npm run check, then npm run docker:up in garage-platform.`);
