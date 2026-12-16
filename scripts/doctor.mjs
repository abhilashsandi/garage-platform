// Checks that this computer can run the stack, and says how to fix what is wrong: npm run doctor
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const projects = resolve(root, '..');
let bad = 0;
const ok = (m) => console.log(`✓ ${m}`);
const warn = (m, fix) => console.log(`! ${m}${fix ? `\n    ${fix}` : ''}`);
const fail = (m, fix) => { bad += 1; console.log(`✗ ${m}${fix ? `\n    ${fix}` : ''}`); };
const run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32' });
const version = (s) => s?.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number);
const atLeast = (v, min) => v && (v[0] > min[0] || (v[0] === min[0] && (v[1] > min[1] || (v[1] === min[1] && v[2] >= min[2]))));

// Node
const node = version(process.version);
if (node[0] >= 24 && node[0] <= 26) ok(`Node ${process.version}`);
else if (node[0] >= 27) fail(`Node ${process.version} is too new: Next.js 16 does not run on it`, 'Use Node 24 to 26 for npm commands, or run everything in Docker.');
else fail(`Node ${process.version} is too old`, 'Install Node 24 to 26.');

// Docker and Compose
const docker = run('docker', ['version', '--format', '{{.Server.Version}}']);
if (docker.status === 0) ok(`Docker ${docker.stdout.trim()}`);
else fail('Docker is not running', 'Start Docker Desktop (or Colima: brew install colima docker docker-compose && colima start).');
const compose = run('docker', ['compose', 'version']);
const cv = version(compose.stdout);
if (compose.status !== 0) fail('Docker Compose is missing', 'Install the Compose plugin: on a Mac without Docker Desktop, brew install docker-compose and add its folder to ~/.docker/config.json as cliPluginsExtraDirs.');
else if (!atLeast(cv, [2, 24, 0])) fail(`Docker Compose ${cv?.join('.')} is too old`, 'This needs Compose 2.24 or newer (include files and live changes).');
else ok(`Docker Compose ${cv.join('.')}`);
if (docker.status === 0) {
  const arch = run('docker', ['version', '--format', '{{.Server.Arch}}']).stdout.trim();
  ok(`Docker runs ${arch} images${arch === 'arm64' ? ' (Apple silicon: every image used here has an arm64 build)' : ''}`);
  const mem = Number(run('docker', ['info', '--format', '{{.MemTotal}}']).stdout.trim());
  if (mem && mem < 5.5 * 1024 ** 3) warn(`Docker has ${(mem / 1024 ** 3).toFixed(1)} GB of memory`, 'Building the images needs about 6 GB. In Docker Desktop: Settings, Resources, Memory.');
  else if (mem) ok(`Docker has ${(mem / 1024 ** 3).toFixed(1)} GB of memory`);
}

// The repos next to this one
const repos = readdirSync(projects).filter((d) => d.startsWith('garage-') && d !== 'garage-platform');
if (repos.length === 0) warn('No team repos found next to garage-platform', 'Clone garage-vehicles and garage-upkeep into the same folder.');
for (const repo of repos) {
  const dir = join(projects, repo);
  if (!existsSync(join(dir, 'docker-compose.yml'))) warn(`${repo} has no docker-compose.yml, so it is left out`);
  else if (!existsSync(join(dir, 'vendor')) || readdirSync(join(dir, 'vendor')).filter((f) => f.endsWith('.tgz')).length < 3) fail(`${repo} has no package files in vendor/`, 'Run npm run packages:pack in garage-platform.');
  else ok(`${repo} is ready`);
}

// Certificates behind a company proxy
if (process.env.NODE_EXTRA_CA_CERTS) {
  const file = resolve(process.env.NODE_EXTRA_CA_CERTS);
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (!existsSync(file)) fail(`NODE_EXTRA_CA_CERTS points at ${file}, and there is no such file`, 'Give the full path of a PEM file, for example export NODE_EXTRA_CA_CERTS="$HOME/corp-ca.pem"');
  else if (!text.includes('BEGIN CERTIFICATE')) fail(`${file} is not a PEM certificate file`, 'It must contain lines like -----BEGIN CERTIFICATE-----. On a Mac: security find-certificate -a -p /Library/Keychains/System.keychain > "$HOME/corp-ca.pem"');
  else ok(`Company certificates will be used: ${file} (${(text.match(/BEGIN CERTIFICATE/g) ?? []).length} certificates)`);
}
else warn('NODE_EXTRA_CA_CERTS is not set', 'Only needed on a network that inspects HTTPS. If a build stops with SELF_SIGNED_CERT_IN_CHAIN, set it to your company root certificate file.');

// The same quick checks docker:up makes before a long build.
if (process.env.GARAGE_SKIP_PREFLIGHT !== '1') {
  const { preflight } = await import('./preflight.mjs');
  const repos = [root, ...readdirSync(projects).filter((d) => d.startsWith('garage-') && d !== 'garage-platform' && existsSync(join(projects, d, 'docker-compose.yml'))).map((d) => join(projects, d))];
  const problems = preflight({ repos, certFile: process.env.NODE_EXTRA_CA_CERTS });
  if (problems.length === 0) ok('A build can reach the npm registry, from this computer and from a container');
  for (const p of problems) fail(p.split('\n')[0], p.split('\n').slice(1).join('\n    ').trim() || undefined);
}

// Ports: free, or already ours
const ports = [[5200, 'web'], [5250, 'phone app in a browser'], [5300, 'studio'], [5400, 'gateway'], [5410, 'screen service'], [5420, 'flags'], [5430, 'sign-in'], [5440, 'DynamoDB'], [16686, 'Jaeger (traces)'], [5520, 'vehicles database'], [5620, 'upkeep database'], [5500, 'vehicles graph'], [5510, 'vehicles service'], [5600, 'upkeep graph'], [5610, 'upkeep service']];
const ours = docker.status === 0 ? run('docker', ['ps', '--filter', 'name=garage-', '--format', '{{.Ports}}']).stdout : '';
const taken = (port) => new Promise((res) => { const s = connect({ port, host: '127.0.0.1' }); s.once('connect', () => { s.destroy(); res(true); }); s.once('error', () => res(false)); });
for (const [port, name] of ports) {
  if (!(await taken(port))) continue;
  if (ours.includes(`:${port}->`)) ok(`Port ${port} (${name}) is this stack, already running`);
  else fail(`Port ${port} (${name}) is used by something else`, process.platform === 'darwin' ? `Find it with: lsof -i :${port}` : `Find it with: netstat -ano | findstr :${port}`);
}

// Addresses: 127.0.0.1 and localhost, for each app that is running
for (const [url, name] of [['5200/sign-in', 'web'], ['5300/sign-in', 'studio'], ['5420/', 'flags']]) {
  const results = await Promise.all(['127.0.0.1', 'localhost'].map((h) => fetch(`http://${h}:${url}`, { signal: AbortSignal.timeout(2500) }).then((r) => r.status, () => 0)));
  if (results.every((s) => s === 0)) continue;
  if (results.every((s) => s === 200)) ok(`${name} answers at 127.0.0.1 and at localhost`);
  else fail(`${name} answers at only one of 127.0.0.1 and localhost (${results.join(', ')})`, 'Open it at 127.0.0.1. A VPN can take over the name localhost.');
}

console.log(bad ? `\n${bad} problem${bad === 1 ? '' : 's'} to fix.` : '\nAll good.');
process.exit(bad ? 1 : 0);
