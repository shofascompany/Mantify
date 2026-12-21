// Mantify accounts. Sign in by typing your email (the first time creates the account), or with
// "Sign in with Google" when GOOGLE_CLIENT_ID is set in the .env file. Both lead to the same
// account when the email is the same.
// Accounts, sessions, libraries (playlists, Liked Songs, Downloads) and the list of saved song
// files are stored in a SQLite database (mantify/data/mantify.db); the song files themselves are
// kept next to it in mantify/data/users/<id>/audio, so every device that signs in gets them back.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';

const KEY_RE = /^[A-Za-z0-9:_-]{1,100}$/;
const MAX_UPLOAD = 400 * 1024 * 1024;
const SESSION_DAYS = 365;
const COLORS = ['#e8115b', '#1e3264', '#8d67ab', '#e1118c', '#148a08', '#bc5900', '#509bf5', '#477d95', '#af2896', '#d84000'];
const EXT = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/ogg': 'ogg',
  'audio/opus': 'opus',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/webm': 'webm',
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const nameFromEmail = (email) => {
  const base = email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\d+$/, '').trim() || email.split('@')[0];
  return base.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 60);
};
const emptyLibrary = () => ({ tracks: {}, playlists: {}, artists: {}, tombstones: {} });
const fileBase = (key) => key.replace(/:/g, '_');

// ---------- Google ID token check (signature, audience, issuer, expiry) ----------
let jwks = { keys: [], until: 0 };
async function googleKeys(force = false) {
  if (!force && jwks.until > Date.now() && jwks.keys.length) return jwks.keys;
  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error('Could not reach Google to check the sign-in.');
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1]) || 3600;
  jwks = { keys: (await res.json()).keys || [], until: Date.now() + maxAge * 1000 };
  return jwks.keys;
}

const b64url = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

async function verifyGoogleToken(idToken, clientId) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('Google sign-in failed. Please try again.');
  const header = JSON.parse(b64url(parts[0]).toString('utf8'));
  const payload = JSON.parse(b64url(parts[1]).toString('utf8'));
  if (header.alg !== 'RS256') throw new Error('Google sign-in failed. Please try again.');
  let jwk = (await googleKeys()).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await googleKeys(true)).find((k) => k.kid === header.kid); // Google rotated its keys
  if (!jwk) throw new Error('Google sign-in failed. Please try again.');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const ok = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, b64url(parts[2]));
  if (!ok) throw new Error('Google sign-in failed. Please try again.');
  if (payload.aud !== clientId) throw new Error('This Google sign-in was made for another app. Check GOOGLE_CLIENT_ID in the .env file.');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(payload.iss)) throw new Error('Google sign-in failed. Please try again.');
  if (!payload.exp || payload.exp * 1000 < Date.now() - 60e3) throw new Error('The Google sign-in expired. Please try again.');
  if (!payload.sub) throw new Error('Google sign-in failed. Please try again.');
  return payload;
}

export function createAccounts(root, { googleClientId = '' } = {}) {
  const DATA = path.join(root, 'data');
  const USERS = path.join(DATA, 'users');
  fs.mkdirSync(USERS, { recursive: true });

  const db = new DatabaseSync(path.join(DATA, 'mantify.db'));
  db.exec('PRAGMA journal_mode = WAL;');
  // Early test databases required a Google account for every user; now the email is the key.
  const cols = db.prepare('PRAGMA table_info(users)').all();
  if (cols.some((c) => c.name === 'google_sub' && c.notnull)) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN;
      CREATE TABLE users_new (
        id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, google_sub TEXT UNIQUE, name TEXT, picture TEXT,
        color TEXT, created_at INTEGER NOT NULL, last_login INTEGER
      );
      INSERT OR IGNORE INTO users_new (id, email, google_sub, name, picture, color, created_at, last_login)
        SELECT id, LOWER(COALESCE(email, google_sub || '@google')), google_sub, name, picture, color, created_at, last_login FROM users;
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;
      DROP TABLE IF EXISTS link_codes;
      COMMIT;
    `);
  }
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      google_sub TEXT UNIQUE,
      name TEXT,
      picture TEXT,
      color TEXT,
      created_at INTEGER NOT NULL,
      last_login INTEGER
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device TEXT,
      created_at INTEGER NOT NULL,
      last_seen INTEGER
    );
    CREATE TABLE IF NOT EXISTS libraries (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      rev INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS files (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      path TEXT NOT NULL,
      type TEXT,
      size INTEGER,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, key)
    );
  `);

  const q = {
    userBySub: db.prepare('SELECT * FROM users WHERE google_sub = ?'),
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    userCount: db.prepare('SELECT COUNT(*) AS n FROM users'),
    insertUser: db.prepare('INSERT INTO users (id, email, google_sub, name, picture, color, created_at, last_login) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    googleLogin: db.prepare('UPDATE users SET google_sub = ?, name = ?, picture = ?, last_login = ? WHERE id = ?'),
    touchLogin: db.prepare('UPDATE users SET last_login = ? WHERE id = ?'),
    rename: db.prepare('UPDATE users SET name = ? WHERE id = ?'),
    setPicture: db.prepare('UPDATE users SET picture = ? WHERE id = ?'),
    insertSession: db.prepare('INSERT INTO sessions (token, user_id, device, created_at, last_seen) VALUES (?, ?, ?, ?, ?)'),
    session: db.prepare('SELECT * FROM sessions WHERE token = ?'),
    touchSession: db.prepare('UPDATE sessions SET last_seen = ? WHERE token = ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
    expireSessions: db.prepare('DELETE FROM sessions WHERE COALESCE(last_seen, created_at) < ?'),
    library: db.prepare('SELECT rev, data FROM libraries WHERE user_id = ?'),
    upsertLibrary: db.prepare(
      'INSERT INTO libraries (user_id, rev, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET rev = excluded.rev, data = excluded.data, updated_at = excluded.updated_at',
    ),
    files: db.prepare('SELECT key FROM files WHERE user_id = ?'),
    file: db.prepare('SELECT * FROM files WHERE user_id = ? AND key = ?'),
    upsertFile: db.prepare(
      'INSERT INTO files (user_id, key, path, type, size, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET path = excluded.path, type = excluded.type, size = excluded.size, created_at = excluded.created_at',
    ),
    deleteFile: db.prepare('DELETE FROM files WHERE user_id = ? AND key = ?'),
  };
  q.expireSessions.run(Date.now() - SESSION_DAYS * 86400e3);

  const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, picture: u.picture, color: u.color, google: !!u.google_sub, createdAt: u.created_at });

  function createUser({ email, name, sub = null, picture = null }) {
    const id = crypto.randomUUID();
    const now = Date.now();
    const color = COLORS[q.userCount.get().n % COLORS.length];
    q.insertUser.run(id, email, sub, name, picture, color, now, now);
    fs.mkdirSync(audioDir(id), { recursive: true });
    console.log(`[accounts] new account: ${email}`);
    return q.userById.get(id);
  }
  const audioDir = (userId) => path.join(USERS, userId, 'audio');

  function userFromToken(token) {
    if (!token || typeof token !== 'string') return null;
    const s = q.session.get(token);
    if (!s) return null;
    // Remember activity at most once an hour (keeps the database quiet).
    if (!s.last_seen || Date.now() - s.last_seen > 3600e3) q.touchSession.run(Date.now(), token);
    return q.userById.get(s.user_id) || null;
  }

  function tokenFrom(req) {
    const h = req.headers.authorization || '';
    if (h.startsWith('Bearer ')) return h.slice(7).trim();
    return typeof req.query.t === 'string' ? req.query.t : '';
  }

  function auth(req, res, next) {
    const token = tokenFrom(req);
    const user = userFromToken(token);
    if (!user) return res.status(401).json({ error: 'Please sign in again.' });
    req.user = user;
    req.token = token;
    next();
  }

  function newSession(user, req) {
    const token = crypto.randomBytes(32).toString('hex');
    const device = String(req.headers['user-agent'] || '').slice(0, 200);
    q.insertSession.run(token, user.id, device, Date.now(), Date.now());
    return token;
  }

  function readLibrary(userId) {
    const row = q.library.get(userId);
    if (!row) return { rev: 0, library: emptyLibrary() };
    try {
      return { rev: row.rev, library: { ...emptyLibrary(), ...JSON.parse(row.data) } };
    } catch {
      return { rev: row.rev, library: emptyLibrary() };
    }
  }

  function storedFile(userId, key) {
    const row = q.file.get(userId, key);
    if (row && fs.existsSync(row.path)) return row;
    if (row) q.deleteFile.run(userId, key); // the file was deleted from disk
    return null;
  }

  function removeFile(userId, key) {
    const row = q.file.get(userId, key);
    if (row) fs.rmSync(row.path, { force: true });
    q.deleteFile.run(userId, key);
  }

  /** Copies a freshly converted MP3 into the account (called by /api/convert). */
  function keepFile(token, key, src) {
    const user = userFromToken(token);
    if (!user || !KEY_RE.test(key || '')) return false;
    try {
      fs.mkdirSync(audioDir(user.id), { recursive: true });
      removeFile(user.id, key);
      const dest = path.join(audioDir(user.id), `${fileBase(key)}.mp3`);
      fs.copyFileSync(src, dest);
      q.upsertFile.run(user.id, key, dest, 'audio/mpeg', fs.statSync(dest).size, Date.now());
      return true;
    } catch (e) {
      console.warn('[accounts] could not keep file:', e.message);
      return false;
    }
  }

  const router = express.Router();
  const json = express.json({ limit: '40mb' });

  router.get('/config', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ googleClientId });
  });

  // Email sign-in, no password: the first time creates the account, after that it signs in.
  router.post('/email', json, (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (email.length > 254 || !EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    let user = q.userByEmail.get(email);
    const created = !user;
    if (user) q.touchLogin.run(Date.now(), user.id);
    else user = createUser({ email, name: nameFromEmail(email) });
    res.json({ token: newSession(user, req), user: publicUser(user), created });
  });

  // Sign in with Google (only when GOOGLE_CLIENT_ID is set): same account as the same email.
  router.post('/google', json, async (req, res) => {
    if (!googleClientId) return res.status(503).json({ error: 'Google sign-in is not set up. Sign in with your email instead.' });
    let g;
    try {
      g = await verifyGoogleToken(req.body?.credential, googleClientId);
    } catch (e) {
      return res.status(401).json({ error: e.message });
    }
    const email = String(g.email || '').toLowerCase();
    if (!email || g.email_verified === false) return res.status(401).json({ error: 'Your Google account has no confirmed email address.' });
    const name = String(g.name || g.given_name || nameFromEmail(email)).slice(0, 60);
    let user = q.userBySub.get(g.sub) || q.userByEmail.get(email);
    const created = !user;
    if (user) {
      q.googleLogin.run(g.sub, user.google_sub ? user.name : name, g.picture || user.picture || null, Date.now(), user.id);
      user = q.userById.get(user.id);
    } else {
      user = createUser({ email, name, sub: g.sub, picture: g.picture || null });
    }
    res.json({ token: newSession(user, req), user: publicUser(user), created });
  });

  router.post('/logout', auth, (req, res) => {
    q.deleteSession.run(req.token);
    res.json({ ok: true });
  });

  router.get('/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

  // Your name and/or profile photo (a small JPEG/PNG/WebP data URL, or null to remove it).
  router.patch('/me', json, auth, (req, res) => {
    const body = req.body || {};
    if ('name' in body) {
      const name = String(body.name || '').trim().slice(0, 60);
      if (!name) return res.status(400).json({ error: 'Enter a name.' });
      q.rename.run(name, req.user.id);
    }
    if ('picture' in body) {
      const pic = body.picture;
      if (pic !== null && !(typeof pic === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(pic) && pic.length <= 90000)) {
        return res.status(400).json({ error: 'That photo could not be used. Try another one.' });
      }
      q.setPicture.run(pic, req.user.id);
    }
    res.json({ user: publicUser(q.userById.get(req.user.id)) });
  });

  router.get('/library', auth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(readLibrary(req.user.id));
  });

  router.put('/library', json, auth, (req, res) => {
    const lib = req.body?.library;
    if (!lib || typeof lib !== 'object' || typeof lib.tracks !== 'object' || typeof lib.playlists !== 'object') {
      return res.status(400).json({ error: 'Bad library data.' });
    }
    const current = readLibrary(req.user.id);
    if (Number(req.body.baseRev) !== current.rev) return res.status(409).json(current);
    const rev = current.rev + 1;
    const artists = lib.artists && typeof lib.artists === 'object' && !Array.isArray(lib.artists) ? lib.artists : {};
    q.upsertLibrary.run(req.user.id, rev, JSON.stringify({ tracks: lib.tracks, playlists: lib.playlists, artists, tombstones: lib.tombstones || {} }), Date.now());
    res.json({ rev });
  });

  router.get('/files', auth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const keys = q.files.all(req.user.id).map((r) => r.key).filter((k) => storedFile(req.user.id, k));
    res.json({ keys });
  });

  router.get('/audio/:key', auth, (req, res) => {
    const { key } = req.params;
    if (!KEY_RE.test(key)) return res.status(400).end();
    const row = storedFile(req.user.id, key);
    if (!row) return res.status(404).json({ error: 'This song is not saved in your account.' });
    res.set('Cache-Control', 'private, max-age=3600');
    res.sendFile(row.path, { headers: row.type ? { 'Content-Type': row.type } : {} });
  });

  router.put('/audio/:key', auth, (req, res) => {
    const { key } = req.params;
    if (!KEY_RE.test(key)) return res.status(400).json({ error: 'Bad song id.' });
    const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const ext = EXT[type] || 'mp3';
    if (Number(req.headers['content-length'] || 0) > MAX_UPLOAD) return res.status(413).json({ error: 'This file is too big.' });
    const dir = audioDir(req.user.id);
    fs.mkdirSync(dir, { recursive: true });
    const final = path.join(dir, `${fileBase(key)}.${ext}`);
    const tmp = `${final}.${crypto.randomUUID()}.tmp`;
    const out = fs.createWriteStream(tmp);
    let got = 0;
    let failed = false;
    const fail = (status, error) => {
      if (failed) return;
      failed = true;
      out.destroy();
      fs.rmSync(tmp, { force: true });
      if (!res.headersSent) res.status(status).json({ error });
    };
    req.on('data', (chunk) => {
      got += chunk.length;
      if (got > MAX_UPLOAD) {
        fail(413, 'This file is too big.');
        req.destroy();
      }
    });
    req.on('aborted', () => fail(400, 'Upload cut off.'));
    out.on('error', (e) => fail(500, e.message));
    out.on('finish', () => {
      if (failed) return;
      if (!got) return fail(400, 'Empty file.');
      removeFile(req.user.id, key);
      fs.renameSync(tmp, final);
      q.upsertFile.run(req.user.id, key, final, EXT[type] ? type : 'audio/mpeg', got, Date.now());
      res.json({ ok: true, size: got });
    });
    req.pipe(out);
  });

  router.delete('/audio/:key', auth, (req, res) => {
    const { key } = req.params;
    if (!KEY_RE.test(key)) return res.status(400).end();
    removeFile(req.user.id, key);
    res.json({ ok: true });
  });

  return { router, userFromToken, keepFile };
}
