// Build/validation step for the Smart Parking app.
//
// The front end is intentionally build-free (classic scripts, no bundler), so
// "build" means: fail fast on syntax errors anywhere and confirm the database
// schema ships with the server. This is what a bundler would catch, without
// adding one.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const files = [
  'data.js',
  'api.js',
  'app.js',
  'view.js',
  'server/index.js',
  'server/db.js',
  'server/auth.js',
  'server/passwords.js',
  'api/index.js',
  'scripts/build.mjs',
  'scripts/migrate.mjs',
];

const serverDir = path.join(root, 'server');
for (const name of readdirSync(serverDir)) {
  if (name.endsWith('.js') && !files.includes('server/' + name)) files.push('server/' + name);
}

let failures = 0;
for (const rel of files) {
  const abs = path.join(root, rel);
  if (!existsSync(abs)) {
    console.error(`MISSING  ${rel}`);
    failures++;
    continue;
  }
  try {
    execFileSync(process.execPath, ['--check', abs], { stdio: 'pipe' });
    console.log(`ok       ${rel}`);
  } catch (error) {
    failures++;
    const detail = (error.stderr || error.stdout || '').toString().trim();
    console.error(`SYNTAX   ${rel}\n${detail}`);
  }
}

const schema = path.join(root, 'server', 'schema.sql');
if (!existsSync(schema)) {
  console.error('MISSING  server/schema.sql');
  failures++;
} else {
  console.log('ok       server/schema.sql');
}

if (failures > 0) {
  console.error(`\nBuild failed: ${failures} problem(s).`);
  process.exit(1);
}
console.log('\nBuild passed: all scripts parse and the database schema is present.');
