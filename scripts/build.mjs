// Build/validation step for the Smart Parking app.
//
// The front end is intentionally build-free (classic scripts, no bundler), so
// "build" means: fail fast on syntax errors anywhere, confirm the database
// schema ships with the server, and stage the browser assets in public/ (the
// static output directory Vercel serves). This is what a bundler would catch,
// without adding one.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CLIENT_FILES = ['index.html', 'style.css', 'data.js', 'api.js', 'app.js', 'view.js'];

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

// Stage the browser assets as static output. Vercel serves public/ and routes
// /api/* to the serverless function; locally the Express app serves the same
// files straight from the project root.
const publicDir = path.join(root, 'public');
rmSync(publicDir, { recursive: true, force: true });
mkdirSync(publicDir, { recursive: true });
for (const name of CLIENT_FILES) {
  copyFileSync(path.join(root, name), path.join(publicDir, name));
  console.log(`staged   public/${name}`);
}

console.log('\nBuild passed: all scripts parse, the database schema is present and public/ is staged.');
