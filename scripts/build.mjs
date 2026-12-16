import { spawnSync } from 'node:child_process';
spawnSync('node', ['scripts/team-components.mjs'], { stdio: 'inherit' });
const r = spawnSync('npx', ['-y', 'pnpm@12.26.0', '-r', '--workspace-concurrency=2', 'run', 'build'], { stdio: 'inherit', shell: true });
process.exit(r.status ?? 1);
