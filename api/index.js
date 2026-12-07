'use strict';
/* Vercel serverless entry point.
 *
 * vercel.json rewrites every request here, and Vercel preserves the original
 * req.url inside the function, so the Express app routes exactly as it does
 * locally (e.g. /api/auth/login stays /api/auth/login).
 *
 * Schema setup runs once per cold-started instance, lazily on the first
 * request, so a fresh database is ready without a separate migration step.
 * `npm run db:migrate` does the same thing up front if you prefer. */

const app = require('../server/app.js');
const db = require('../server/db.js');

let ready = null;

function prepare() {
  if (!ready) {
    ready = (async () => {
      await db.ensureSchema();
      await db.seedIfEmpty();
    })().catch((err) => {
      ready = null; // retry on the next request
      throw err;
    });
  }
  return ready;
}

module.exports = async (req, res) => {
  if (!process.env.DATABASE_URL) {
    console.error('[fatal] DATABASE_URL is not set for this deployment.');
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'DATABASE_URL is not configured for this deployment.' }));
    return;
  }
  try {
    await prepare();
  } catch (err) {
    console.error('[fatal] Database preparation failed:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Database unavailable.', code: err.code || 'UNKNOWN' }));
    return;
  }
  app(req, res);
};
