// Starts the platform and every team repo found next to it, as one Docker Compose project.
//   npm run docker:up        the finished build
//   npm run docker:dev       the same, with live changes
//   npm run docker:tools     adds the database page
//   npm run docker:platform  only the platform (run one domain from its own repo)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const projects = resolve(root, '..');
const [command = 'up', ...rest] = process.argv.slice(2);

// The team repos' own components are copied into the apps that draw them, before anything is built.
spawnSync('node', [join(root, 'scripts', 'team-components.mjs')], { stdio: 'inherit' });

const domains = command === 'platform' ? [] : readdirSync(projects).filter((d) => d.startsWith('garage-') && d !== 'garage-platform' && existsSync(join(projects, d, 'docker-compose.yml')));
const dev = command === 'dev';
const files = [join(root, dev ? 'docker-compose.dev.yml' : 'docker-compose.yml'), ...domains.map((d) => join(projects, d, dev && existsSync(join(projects, d, 'docker-compose.dev.yml')) ? 'docker-compose.dev.yml' : 'docker-compose.yml'))];

// Each file is read from its own folder, so build paths in each stay relative to its repo.
const generated = join(root, '.generated');
mkdirSync(generated, { recursive: true });
const compose = join(generated, 'compose.yml');
writeFileSync(compose, `name: garage\ninclude:\n${files.map((f) => `  - path: ${JSON.stringify(f.replaceAll('\\', '/'))}`).join('\n')}\n`);

const docker = (args, options = {}) => spawnSync('docker', ['compose', '-p', 'garage', '-f', compose, ...(command === 'tools' ? ['--profile', 'tools'] : []), ...args], { stdio: 'inherit', cwd: root, ...options });
const done = (r) => process.exit(r.status ?? 1);

console.log(domains.length ? `Starting the platform with: ${domains.join(', ')}` : 'Starting the platform only.');
switch (command) {
  case 'up':
  case 'tools':
  case 'platform':
    done(docker(['up', '-d', '--build', '--remove-orphans', ...rest]));
    break;
  case 'dev':
    done(docker(['up', '--build', '--watch', '--remove-orphans', ...rest]));
    break;
  case 'down':
    done(docker(['--profile', 'tools', 'down', '--remove-orphans', ...rest]));
    break;
  case 'reset':
    done(docker(['--profile', 'tools', 'down', '-v', '--remove-orphans']));
    break;
  case 'logs':
    done(docker(['logs', '-f', '--tail', '100', ...rest]));
    break;
  default:
    console.error(`Unknown command "${command}". Use up, dev, tools, platform, down, reset or logs.`);
    process.exit(1);
}
