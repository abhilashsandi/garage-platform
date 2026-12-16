// The platform knows no business. This fails when platform code names the example's business words.
// Demo people, the phone app's name and the generated team components are allowed to. Tests are not: they use the made-up module in packages/sample.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const words = /vehicle|driver|recall|upkeep|\bvin\b|fleet/i;
const allowed = [/people\.ts$/, /[\\/]team[\\/]/, /mobile[\\/]src[\\/]App\.tsx$/, /mobile[\\/]app\.json$/, /mobile[\\/]Dockerfile$/];
const skip = new Set(['node_modules', 'dist', '.next', 'dist-web', '.generated', '.data', 'e2e']);
const bad = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(ts|tsx|mjs|css|json)$/.test(name) && !allowed.some((a) => a.test(path))) {
      readFileSync(path, 'utf8').split('\n').forEach((line, i) => { if (words.test(line)) bad.push(`${relative(root, path)}:${i + 1}: ${line.trim().slice(0, 100)}`); });
    }
  }
})(join(root, 'apps'));
for (const dir of ['packages']) (function walk(d) { for (const n of readdirSync(d)) { if (skip.has(n)) continue; const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx|mjs|css)$/.test(n) && !allowed.some((a) => a.test(p))) readFileSync(p, 'utf8').split('\n').forEach((l, i) => { if (words.test(l)) bad.push(`${relative(root, p)}:${i + 1}: ${l.trim().slice(0, 100)}`); }); } })(join(root, dir));
if (bad.length) {
  console.error(`The platform names the example's business in ${bad.length} place${bad.length === 1 ? '' : 's'}:\n${bad.join('\n')}`);
  process.exit(1);
}
console.log('✓ The platform names no business.');
