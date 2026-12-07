'use strict';
/* Local entry point: boots the Express app from ./app.js and listens.
 * On Vercel the same app is exported by ../api/index.js instead, so this file
 * is never loaded there. */

const app = require('./app.js');
const db = require('./db.js');

const PORT = process.env.PORT || 3000;

async function start() {
  if (!process.env.DATABASE_URL) {
    console.error('\n[fatal] DATABASE_URL is not set.');
    console.error('Create a .env file with your Neon connection string, then restart:');
    console.error('  DATABASE_URL=postgresql://user:pass@ep-xxx.region.aws.neon.tech/neondb?sslmode=require\n');
    process.exit(1);
  }
  await db.ensureSchema();
  const seeded = await db.seedIfEmpty();
  app.listen(PORT, () => {
    console.log('Smart Parking running on http://localhost:' + PORT);
    console.log('Neon schema ready' + (seeded ? ' (demo data seeded)' : '') + '.');
  });
}

start().catch((err) => {
  console.error('[fatal] Failed to start:', err.message);
  process.exit(1);
});
