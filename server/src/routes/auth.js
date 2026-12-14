import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Router } from 'express';
import { errors, jwtVerify, SignJWT } from 'jose';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { User, presentUser } from '../models/User.js';
import { Session } from '../models/Session.js';

const router = Router();
const derive = promisify(scrypt);
const lifetimeSeconds = 7 * 24 * 60 * 60;
const cookie = 'reelmind_session';
const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: env.nodeEnv === 'production', path: '/' };
const issuer = 'reelmind';
const audience = 'reelmind-web';
const signingKey = new TextEncoder().encode(env.jwtSecret);

const normalizeEmail = (email) => typeof email === 'string' ? email.trim().toLowerCase() : '';
const validEmail = (email) => email.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email);
const validPassword = (password) => typeof password === 'string' && password.length >= 12 && password.length <= 128;
const adminEmail = normalizeEmail(process.env.ADMIN_EMAIL);

async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password, salt, 64);
  return `${salt}:${hash.toString('hex')}`;
}

export async function initializeAccounts() {
  if (signingKey.length < 32) throw new Error('Set JWT_SECRET to a random value of at least 32 bytes in server/.env');
  await Promise.all([User.init(), Session.init()]);
  const password = process.env.ADMIN_PASSWORD;
  if (!adminEmail && !password) return;
  if (!validEmail(adminEmail) || !validPassword(password)) {
    throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of 12–128 characters in server/.env');
  }
  const account = await User.findOneAndUpdate({ email: adminEmail }, {
    $setOnInsert: { passwordHash: await hashPassword(password), role: 'admin' },
  }, { upsert: true, new: true });
  if (account.role !== 'admin') throw new Error('ADMIN_EMAIL already belongs to a regular account. Use a different email.');
}

const hashToken = (value) => createHash('sha256').update(value).digest('hex');

function requestToken(req) {
  return req.get('cookie')?.split(';').map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${cookie}=`))?.slice(cookie.length + 1);
}

async function clearSession(req) {
  const token = requestToken(req);
  if (token) await Session.deleteOne({ tokenHash: hashToken(token) });
}

async function signIn(req, res, user, status) {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + lifetimeSeconds;
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject(user.id)
    .setJti(randomUUID())
    .setIssuedAt(now)
    .setExpirationTime(expiresAt)
    .sign(signingKey);
  await clearSession(req);
  await Session.create({ tokenHash: hashToken(token), user: user.id, expiresAt: new Date(expiresAt * 1000) });
  res.cookie(cookie, token, { ...cookieOptions, maxAge: lifetimeSeconds * 1000 });
  res.status(status).json(presentUser(user));
}

export function requireDatabase(_req, res, next) {
  if (mongoose.connection.readyState !== 1) return res.status(503).json({ error: 'Account database is unavailable.' });
  next();
}

export async function requireUser(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const token = requestToken(req);
  const unauthorized = () => res.status(401).json({ error: 'Sign in to continue.' });
  if (!token) return unauthorized();
  let payload;
  try {
    ({ payload } = await jwtVerify(token, signingKey, {
      algorithms: ['HS256'],
      typ: 'JWT',
      issuer,
      audience,
      requiredClaims: ['sub', 'iat', 'exp', 'jti'],
    }));
  } catch (error) {
    if (error instanceof errors.JOSEError) return unauthorized();
    throw error;
  }
  if (!mongoose.isObjectIdOrHexString(payload.sub)) return unauthorized();
  if (mongoose.connection.readyState !== 1) return requireDatabase(req, res, next);
  const session = await Session.findOne({
    tokenHash: hashToken(token),
    user: payload.sub,
    expiresAt: { $gt: new Date() },
  }).populate('user');
  if (!session?.user) return unauthorized();
  req.user = session.user;
  next();
}

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
  next();
}

// Limit password hashing work per client for the single-server demo.
const loginAttempts = new Map();
const windowMs = 60_000;
const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of loginAttempts) if (entry.expiresAt <= now) loginAttempts.delete(ip);
}, windowMs);
cleanup.unref();

function limitCredentials(req, res, next) {
  const now = Date.now();
  let entry = loginAttempts.get(req.ip);
  if (!entry || entry.expiresAt <= now) {
    entry = { expiresAt: now + windowMs, count: 0 };
    loginAttempts.set(req.ip, entry);
  }
  if (++entry.count > 10) return res.status(429).json({ error: 'Too many attempts. Try again in a minute.' });
  next();
}

router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.post('/signup', requireDatabase, limitCredentials, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const { password } = req.body ?? {};
  if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (!validPassword(password)) return res.status(400).json({ error: 'Password must contain 12–128 characters.' });
  if (email === adminEmail) return res.status(409).json({ error: 'An account already uses that email.' });
  let user;
  try {
    user = await User.create({ email, passwordHash: await hashPassword(password) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'An account already uses that email.' });
    throw error;
  }
  await signIn(req, res, user, 201);
});

router.post('/login', requireDatabase, limitCredentials, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const { password } = req.body ?? {};
  const invalid = () => res.status(401).json({ error: 'Email or password is incorrect.' });
  if (!validEmail(email) || !validPassword(password)) return invalid();
  const user = await User.findOne({ email }).select('+passwordHash');
  const [salt, expectedHash] = user?.passwordHash.split(':') ?? ['0'.repeat(32), '0'.repeat(128)];
  const hash = await derive(password, salt, 64);
  if (!timingSafeEqual(hash, Buffer.from(expectedHash, 'hex')) || !user) return invalid();
  await signIn(req, res, user, 200);
});

router.post('/logout', requireDatabase, async (req, res) => {
  await clearSession(req);
  res.clearCookie(cookie, cookieOptions).status(204).end();
});

router.get('/me', requireUser, (req, res) => res.json(presentUser(req.user)));

router.post('/upgrade', requireUser, async (req, res) => {
  const user = await User.findOneAndUpdate({ _id: req.user.id, role: 'standard' }, { role: 'premium' }, { new: true });
  res.json(presentUser(user ?? req.user));
});

router.get('/users', requireUser, requireAdmin, async (_req, res) => {
  const users = await User.find().sort({ email: 1 });
  res.json(users.map(presentUser));
});

router.patch('/users/:id', requireUser, requireAdmin, async (req, res) => {
  const { role } = req.body ?? {};
  if (!mongoose.isObjectIdOrHexString(req.params.id) || !['standard', 'premium'].includes(role)) {
    return res.status(400).json({ error: 'Choose a standard or premium account role.' });
  }
  const user = await User.findOneAndUpdate({ _id: req.params.id, role: { $ne: 'admin' } }, { role }, { new: true });
  if (!user) return res.status(404).json({ error: 'No editable account found.' });
  res.json(presentUser(user));
});

export default router;
