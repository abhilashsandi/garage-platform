// Brings the team repos' own components into the apps that draw them. Run before a build (npm run docker:up does).
// Each repo keeps components/web/*.tsx and components/native/*.tsx; they are copied into src/team/<repo>/.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const projects = resolve(root, '..');
const repos = readdirSync(projects).filter((d) => d.startsWith('garage-') && d !== 'garage-platform');
const targets = [['web', join(root, 'apps/web/src/team'), '@garage/components-web'], ['web', join(root, 'apps/studio/src/team'), '@garage/components-web'], ['native', join(root, 'apps/mobile/src/team'), '@garage/components-native']];

for (const [kind, dir, pkg] of targets) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const imports = [];
  const calls = [];
  for (const repo of repos) {
    const from = join(projects, repo, 'components', kind);
    if (!existsSync(from)) continue;
    cpSync(from, join(dir, repo), { recursive: true });
    for (const file of readdirSync(from).filter((f) => f.endsWith('.tsx'))) {
      const name = file.replace('.tsx', '');
      imports.push(`import { ${name} } from './${repo}/${name}';`);
      calls.push(`registerComponent('${name}', ${name});`);
    }
  }
  writeFileSync(join(dir, 'index.ts'), `// Made by scripts/team-components.mjs from the team repos' components/ folders. Do not edit.\nimport { registerComponent } from '${pkg}';\n${imports.join('\n')}\n${calls.join('\n')}\nexport {};\n`);
  console.log(`${kind}: ${calls.length} team component${calls.length === 1 ? '' : 's'} in ${dir}`);
}
