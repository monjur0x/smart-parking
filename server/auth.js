'use strict';
/* Opaque bearer-token sessions stored in Postgres. */

const crypto = require('crypto');
const { pool } = require('./db.js');
const Data = require('../data.js');

const TOKEN_DAYS = 7;

function mapUserRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    isActive: row.is_active,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await pool.query(
    `INSERT INTO auth_tokens (token, user_id, expires_at)
     VALUES ($1, $2, now() + ($3 || ' days')::interval)`,
    [token, userId, String(TOKEN_DAYS)]
  );
  return token;
}

async function revokeSession(token) {
  if (!token) return;
  await pool.query('DELETE FROM auth_tokens WHERE token = $1', [token]);
}

function bearerToken(req) {
  const header = req.headers.authorization || '';
  return header.indexOf('Bearer ') === 0 ? header.slice(7).trim() : null;
}

async function userForToken(token) {
  if (!token) return null;
  const { rows } = await pool.query(
    `SELECT u.* FROM auth_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token = $1 AND t.expires_at > now()`,
    [token]
  );
  return rows.length ? mapUserRow(rows[0]) : null;
}

// Populates req.user when a valid token is present (does not reject).
async function attachUser(req, res, next) {
  try {
    req.token = bearerToken(req);
    req.user = await userForToken(req.token);
    if (!req.user) req.token = null;
    next();
  } catch (e) {
    next(e);
  }
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
  if (!req.user.isActive) return res.status(403).json({ error: 'This account is deactivated.' });
  next();
}

function requireRole(roles) {
  const allowed = Array.isArray(roles) ? roles : [roles];
  return function (req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
    if (!req.user.isActive) return res.status(403).json({ error: 'This account is deactivated.' });
    if (allowed.indexOf(req.user.role) < 0) {
      return res.status(403).json({ error: 'Your role cannot perform this action.' });
    }
    next();
  };
}

function publicUser(user) {
  return Data.publicUser(user);
}

module.exports = {
  createSession,
  revokeSession,
  userForToken,
  attachUser,
  requireAuth,
  requireRole,
  publicUser,
  bearerToken,
  mapUserRow,
};
