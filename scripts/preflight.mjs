// Checks that fail in seconds what would otherwise fail after a long build: can the build reach the npm
// registry over HTTPS (a company proxy that inspects HTTPS breaks this), and does the company certificate
// really reach every image (a secret asked for under one name and passed under another is silently ignored).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const URL_TO_TRY = process.env.GARAGE_PREFLIGHT_URL ?? 'https://registry.npmjs.org/';
const PROBE = `fetch(${JSON.stringify(URL_TO_TRY)}, { signal: AbortSignal.timeout(10000) }).then(() => process.exit(0), (e) => { console.error(e.cause?.code || e.code || e.name); process.exit(2); })`;
const CERT_CODES = /SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|DEPTH_ZERO_SELF_SIGNED_CERT|UNABLE_TO_GET_ISSUER_CERT|CERT_/;

const MAC_STEPS = [
  'Put your company certificates in one PEM file. On a Mac:',
  '    security find-certificate -a -p /Library/Keychains/System.keychain > "$HOME/corp-ca.pem"',
  'Then, in this same terminal:',
  '    export NODE_EXTRA_CA_CERTS="$HOME/corp-ca.pem"',
  'and run this command again. More: docs/docker-and-mac.md',
];

/** What the probe says, as a short word: 'ok', a certificate error, or another failure. */
function probe(run) {
  const r = run();
  if (r.status === 0) return { ok: true };
  // The probe itself exits with 2 when the request failed. Anything else (Docker not running, a timeout) is not a verdict on the network.
  const asked = r.status === 2;
  const code = asked ? String(r.stderr ?? '').trim().split('\n').pop() ?? '' : '';
  return { ok: false, asked, code, cert: CERT_CODES.test(code) };
}

/** Which secret ids a Dockerfile asks for, and which names its compose file passes to the build. */
export function secretMismatches(dir, dockerfiles = ['Dockerfile'], composeFile = 'docker-compose.yml') {
  const compose = join(dir, composeFile);
  if (!existsSync(compose)) return [];
  const passed = new Set([...readFileSync(compose, 'utf8').matchAll(/secrets:\s*\[([^\]]*)\]/g)].flatMap((m) => m[1].split(',').map((s) => s.trim()).filter(Boolean)));
  const problems = [];
  for (const file of dockerfiles) {
    const path = join(dir, file);
    if (!existsSync(path)) continue;
    for (const [, id] of readFileSync(path, 'utf8').matchAll(/--mount=type=secret,id=([A-Za-z0-9_-]+)/g)) {
      if (!passed.has(id)) problems.push(`${file} in ${dir} asks for the secret "${id}", but its compose file passes ${[...passed].map((p) => `"${p}"`).join(', ') || 'none'}. The company certificate would be ignored.`);
    }
  }
  return problems;
}

/**
 * Returns what is wrong, in words, each with what to do. An empty list means the build can go on.
 * `repos` are the folders that build an image: the platform and every team repo.
 */
export function preflight({ repos, certFile, images = [] }) {
  const problems = [];

  // Images that come from somewhere other than the usual registry: fetch them now, so a blocked address is said
  // at once rather than after the build.
  for (const image of images) {
    if (spawnSync('docker', ['image', 'inspect', image], { encoding: 'utf8' }).status === 0) continue;
    console.log(`Fetching ${image} ...`);
    if (spawnSync('docker', ['pull', image], { stdio: 'inherit', timeout: 600000 }).status !== 0) problems.push(`The image ${image} could not be fetched. The network may block its registry. Run without --gateway=apollo, or allow the address.`);
  }

  if (certFile) {
    for (const dir of repos) {
      const extra = dir.endsWith('garage-platform') ? ['Dockerfile', join('apps', 'mobile', 'Dockerfile')] : ['Dockerfile'];
      problems.push(...secretMismatches(dir, extra));
    }
  }

  // From this computer: with the company certificate if there is one. Quick, and needs no image.
  const here = probe(() => spawnSync(process.execPath, ['-e', PROBE], { encoding: 'utf8', env: process.env, timeout: 20000 }));
  if (!here.ok) {
    if (here.cert) {
      problems.push(certFile
        ? `This computer cannot verify ${URL_TO_TRY} even with ${certFile} (${here.code}). The file does not contain the certificate your proxy uses. Export the proxy's root certificate from Keychain Access as PEM and add it to the file.`
        : `This network inspects HTTPS: ${URL_TO_TRY} fails with ${here.code}. The build would stop at its first install, after a long wait.\n    ${MAC_STEPS.join('\n    ')}`);
    } else if (here.asked) {
      problems.push(`${URL_TO_TRY} cannot be reached (${here.code || 'no answer'}). The build needs the npm registry. Check the network or VPN. To go on anyway: GARAGE_SKIP_PREFLIGHT=1`);
    }
    return problems;
  }

  // From inside a container, the way the build will see it. The base image is pulled anyway.
  const docker = (args) => spawnSync('docker', args, { encoding: 'utf8', timeout: 120000 });
  const mount = certFile ? ['-v', `${certFile}:/ca.pem:ro`, '-e', 'NODE_EXTRA_CA_CERTS=/ca.pem'] : [];
  const inside = probe(() => docker(['run', '--rm', ...mount, 'node:24-alpine', 'node', '-e', PROBE]));
  if (!inside.ok) {
    if (inside.cert) {
      problems.push(certFile
        ? `A container cannot verify ${URL_TO_TRY} with ${certFile} (${inside.code}), although this computer can. The file is missing the certificate the proxy uses inside Docker. Add it to the PEM file.`
        : `A container cannot verify ${URL_TO_TRY} (${inside.code}), although this computer can. Docker needs the company certificate.\n    ${MAC_STEPS.join('\n    ')}`);
    } else if (inside.asked && inside.code) {
      problems.push(`A container cannot reach ${URL_TO_TRY} (${inside.code}). Check Docker's network settings and the VPN.`);
    }
  }
  return problems;
}
