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
const [command = 'up', ...restWithDebug] = process.argv.slice(2);

// `--debug` shows what services say to each other (the GraphQL queries and their answers); `--debug=all` adds the REST
// calls; `--debug=graphql,http` picks. A page drawn on the server makes its calls where the browser cannot see them.
const debugFlag = restWithDebug.find((a) => a === '--debug' || a.startsWith('--debug='));
// `--gateway=apollo` runs Apollo Router behind the same edge instead of Hive. Hive is the default.
const gatewayFlag = restWithDebug.find((a) => a.startsWith('--gateway='));
const gateway = gatewayFlag?.split('=')[1] ?? 'hive';
if (!['hive', 'apollo'].includes(gateway)) {
  console.error(`--gateway is hive or apollo, not "${gateway}".`);
  process.exit(1);
}
const rest = restWithDebug.filter((a) => a !== debugFlag && a !== gatewayFlag);
if (debugFlag) process.env.GARAGE_DEBUG = debugFlag.includes('=') ? debugFlag.split('=')[1] : 'graphql';
if (process.env.GARAGE_DEBUG) console.log(`Debug output on: ${process.env.GARAGE_DEBUG}. The calls between services are printed in the log of the service that makes them.`);

// A company certificate file may be given as a relative path. Each repo's compose file reads it from its own folder,
// so a relative path would point at a different place in each repo and the build of a team's image would fail with
// SELF_SIGNED_CERT_IN_CHAIN. Make it absolute here, once, and check it is really there.
if (process.env.NODE_EXTRA_CA_CERTS) {
  process.env.NODE_EXTRA_CA_CERTS = resolve(process.cwd(), process.env.NODE_EXTRA_CA_CERTS);
  if (!existsSync(process.env.NODE_EXTRA_CA_CERTS)) {
    console.error(`NODE_EXTRA_CA_CERTS points at ${process.env.NODE_EXTRA_CA_CERTS}, and there is no such file. Fix the path, or unset it if your network does not inspect HTTPS.`);
    process.exit(1);
  }
}

// The team repos' own components are copied into the apps that draw them, before anything is built.
spawnSync('node', [join(root, 'scripts', 'team-components.mjs')], { stdio: 'inherit' });

const domains = command === 'platform' ? [] : readdirSync(projects).filter((d) => d.startsWith('garage-') && d !== 'garage-platform' && existsSync(join(projects, d, 'docker-compose.yml')));
const dev = command === 'dev';
const base = join(root, dev ? 'docker-compose.dev.yml' : 'docker-compose.yml');
// A list of files under one include is one compose file laid over the other.
const platform = gateway === 'apollo' ? [base, join(root, 'docker-compose.apollo.yml')] : [base];
const files = [platform, ...domains.map((d) => join(projects, d, dev && existsSync(join(projects, d, 'docker-compose.dev.yml')) ? 'docker-compose.dev.yml' : 'docker-compose.yml'))];

// Each file is read from its own folder, so build paths in each stay relative to its repo.
const generated = join(root, '.generated');
mkdirSync(generated, { recursive: true });
const compose = join(generated, 'compose.yml');
writeFileSync(compose, `name: garage\ninclude:\n${files.map((f) => `  - path: ${JSON.stringify([f].flat().map((p) => p.replaceAll('\\', '/')))}`).join('\n')}\n`);

const docker = (args, options = {}) => spawnSync('docker', ['compose', '-p', 'garage', '-f', compose, ...(command === 'tools' ? ['--profile', 'tools'] : []), ...args], { stdio: 'inherit', cwd: root, ...options });
const done = (r) => process.exit(r.status ?? 1);

/**
 * `up -d` returns when the long-running services are healthy. The jobs that publish each team's schema and
 * screens (and the profiles) run after that, and a team's screens may wait for another team's schema. So wait
 * for them to finish before saying the stack is ready: a test or a person that starts at once sees every page.
 */
async function jobsFinished(seconds = 240) {
  const jobs = () => {
    const out = spawnSync('docker', ['ps', '-a', '--filter', 'label=com.docker.compose.project=garage', '--format', '{{.Names}}|{{.Status}}'], { encoding: 'utf8' }).stdout ?? '';
    return out.split('\n').filter((l) => /(-publish-1|seed-1)\|/.test(l)).map((l) => l.split('|'));
  };
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    const now = jobs();
    const bad = now.filter(([, s]) => /Exited \((?!0\))/.test(s));
    if (bad.length > 0) {
      console.error(`A publish job failed: ${bad.map(([n]) => n).join(', ')}. See: npm run docker:logs`);
      return { status: 1 };
    }
    if (now.length > 0 && now.every(([, s]) => /Exited \(0\)/.test(s))) {
      console.log(`✓ The teams' schemas, modules and screens are published (${now.map(([n]) => n.replace(/^garage-|-1$/g, '')).join(', ')}).`);
      return { status: 0 };
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  console.error('The publish jobs did not finish in time. See: npm run docker:logs');
  return { status: 1 };
}

if (gateway === 'apollo') console.log('Gateway: Apollo Router behind the edge (Elastic License v2, no Apollo account).');
console.log(domains.length ? `Starting the platform with: ${domains.join(', ')}` : 'Starting the platform only.');

// Fail in seconds what would otherwise fail after a long build: a network that inspects HTTPS, a certificate that
// does not reach an image. GARAGE_SKIP_PREFLIGHT=1 skips it.
if (['up', 'dev', 'tools', 'platform'].includes(command) && process.env.GARAGE_SKIP_PREFLIGHT !== '1') {
  const { preflight } = await import('./preflight.mjs');
  const problems = preflight({ repos: [root, ...domains.map((d) => join(projects, d))], certFile: process.env.NODE_EXTRA_CA_CERTS, images: gateway === 'apollo' ? ['ghcr.io/apollographql/router:v2.19.2'] : [] });
  if (problems.length > 0) {
    for (const p of problems) console.error(`\n✗ ${p}`);
    console.error('\nStopped before building, so you do not wait for a build that cannot finish. Fix the above and run the same command again.');
    process.exit(1);
  }
  console.log('✓ Pre-flight: the npm registry is reachable from this computer and from a container' + (process.env.NODE_EXTRA_CA_CERTS ? ', and the company certificate reaches every image.' : '.'));
}
switch (command) {
  case 'up':
  case 'tools':
  case 'platform':
  {
    const up = docker(['up', '-d', '--build', '--remove-orphans', ...rest]);
    if (up.status !== 0) done(up);
    done(await jobsFinished());
  }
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
