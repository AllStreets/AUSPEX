// Build the static site into dist/. Fails (exit 1) on a JS syntax error or a
// local file referenced by index.html that is missing. Run from the repo root.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const dist = join(process.cwd(), 'dist');
const errors = [];

// 1. Every shipped script must parse.
for (const dir of ['js', 'api', 'worker']) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir, { recursive: true })) {
    if (!/\.m?js$/.test(f) || f.includes('node_modules')) continue;
    try {
      execFileSync(process.execPath, ['--check', join(dir, f)], { stdio: 'pipe' });
    } catch (e) {
      errors.push(`syntax error in ${join(dir, f)}:\n${e.stderr}`);
    }
  }
}

// 2. Local assets named in index.html must exist (js/keys.local.js is optional by design).
const html = readFileSync('index.html', 'utf8');
for (const m of html.matchAll(/(?:src|href)="([^"#?]+)"/g)) {
  const p = m[1];
  if (/^(https?:|about:|data:|mailto:)|^\/\//.test(p) || p === 'js/keys.local.js') continue;
  if (!existsSync(p)) errors.push(`index.html references missing file: ${p}`);
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

// 3. Assemble dist/.
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
for (const p of ['index.html', 'favicon.svg', 'vercel.json', 'css', 'js', 'assets', 'data']) {
  if (existsSync(p)) cpSync(p, join(dist, p), { recursive: true });
}
console.log('built dist/');
