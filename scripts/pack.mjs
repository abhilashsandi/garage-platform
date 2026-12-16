// Makes the package files a team repo keeps under vendor/, and puts them there.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const projects = resolve(root, '..');
const only = process.argv[2];
const packages = ['screen-schema', 'subgraph-kit', 'cli'];
const targets = [
  ...readdirSync(projects).filter((d) => d.startsWith('garage-') && d !== 'garage-platform' && existsSync(join(projects, d, 'package.json'))).map((d) => join(projects, d)),
  join(root, 'templates', 'domain'),
].filter((dir) => !only || dir.endsWith(`garage-${only}`) || dir.endsWith(only));

const build = spawnSync('npx', ['-y', 'pnpm@12.26.0', '--filter', '@garage/screen-schema', '--filter', '@garage/subgraph-kit', '--filter', '@garage/cli', 'run', 'build'], { cwd: root, stdio: 'inherit', shell: true });
if (build.status !== 0) process.exit(build.status ?? 1);

/**
 * A repacked file can have other dependencies than the one before it (the kit gained OpenTelemetry), and npm
 * does not read them again while the lock file still describes the old file. So the lock forgets the vendored
 * entries, and `npm install` writes them again from the new files, with their hashes and dependencies.
 */
function refreshLock(target) {
  const lockPath = join(target, 'package-lock.json');
  if (!existsSync(lockPath)) return;
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    if (typeof entry.resolved === 'string' && /^file:vendor\/.+\.tgz$/.test(entry.resolved)) delete lock.packages[key];
  }
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  const install = spawnSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: target, stdio: 'inherit', shell: true });
  if (install.status !== 0) process.exit(install.status ?? 1);
}

for (const target of targets) {
  const vendor = join(target, 'vendor');
  mkdirSync(vendor, { recursive: true });
  for (const f of readdirSync(vendor)) if (f.endsWith('.tgz')) rmSync(join(vendor, f));
  for (const pkg of packages) {
    const r = spawnSync('npx', ['-y', 'pnpm@12.26.0', 'pack', '--pack-destination', vendor], { cwd: join(root, 'packages', pkg), stdio: 'inherit', shell: true });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
  refreshLock(target);
  console.log(`packages written to ${vendor}`);
}
