// One-time database setup for hosted deployments (e.g. Vercel).
//
// The server also does this lazily on first request, but running it once ahead
// of time avoids paying for schema creation on a cold start:
//
//   DATABASE_URL=... npm run db:migrate
//
// Creates every table (idempotent) and seeds demo data if the database is empty.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const db = require('../server/db.js');

if (!process.env.DATABASE_URL) {
  console.error('[fatal] DATABASE_URL is not set.');
  process.exit(1);
}

try {
  await db.ensureSchema();
  const seeded = await db.seedIfEmpty();
  console.log('Schema ready' + (seeded ? ' (demo data seeded).' : '.'));
} finally {
  await db.pool.end();
}
