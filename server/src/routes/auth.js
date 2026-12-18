import { Router } from '../middleware/router.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { one, q, withTransaction } from '../db.js';
import { emailReady, sendAccountEmail } from '../services/account-email.js';
import { authLimiter } from '../middleware/rateLimiter.js';
import { logger } from '../services/logger.js';
import {
  validate, loginSchema, signupSchema, acceptInviteSchema, inviteLookupSchema,
  accountEmailSchema, accountTokenSchema, resetPasswordSchema,
} from '../middleware/validator.js';

const r = Router();
r.use((_req,res,next) => { res.set('Cache-Control','private, no-store'); next(); });
r.use((req, res, next) => ['/session', '/logout'].includes(req.path) ? next() : authLimiter(req, res, next));
const hash = token => createHash('sha256').update(token).digest('hex');
const production = process.env.NODE_ENV === 'production';
const cookieName = production ? '__Host-ls_session' : 'ls_session';
const cookieBase = `${cookieName}=; Path=/; HttpOnly; SameSite=Lax${production ? '; Secure' : ''}`;
const sessionToken = user => jwt.sign({
  uid: user.id, bid: user.business_id, role: user.role, ver: user.token_version || 0,
}, config.jwtSecret, { expiresIn: '30d' });
const setSession = (res, user) => res.setHeader('Set-Cookie',
  `${cookieName}=${sessionToken(user)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${production ? '; Secure' : ''}`);
const clearSession = res => res.setHeader('Set-Cookie', `${cookieBase}; Max-Age=0`);
const cookieToken = req => {
  const pair = (req.get('cookie') || '').split(';').map(x => x.trim()).find(x => x.startsWith(`${cookieName}=`));
  return pair?.slice(cookieName.length + 1) || '';
};
const publicUser = user => ({ id: user.id, name: user.name, email: user.email, role: user.role });

export function browserWriteGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  const allowed = [config.clientUrl, config.publicUrl].map(url => new URL(url).origin);
  if (origin && !allowed.includes(origin)) return res.status(403).json({ error: 'Request origin is not allowed.' });
  if (!origin && !req.get('authorization') && req.get('x-requested-with') !== 'XMLHttpRequest') {
    return res.status(403).json({ error: 'Browser request header is required.' });
  }
  next();
}

async function issueEmailToken(user, kind) {
  const token = randomBytes(32).toString('base64url');
  await q('DELETE FROM auth_tokens WHERE expires_at<=now()');
  await q(`INSERT INTO auth_tokens(user_id,kind,token_hash,expires_at) VALUES ($1,$2,$3,now()+($4 * interval '1 hour'))
    ON CONFLICT(user_id,kind) DO UPDATE SET token_hash=EXCLUDED.token_hash,expires_at=EXCLUDED.expires_at,created_at=now()`,
  [user.id, kind, hash(token), kind === 'verify_email' ? 24 : 1]);
  try { await sendAccountEmail(user.email, kind, token); }
  catch (error) {
    await q('DELETE FROM auth_tokens WHERE user_id=$1 AND kind=$2 AND token_hash=$3', [user.id, kind, hash(token)]);
    throw error;
  }
}

r.post('/login', validate(loginSchema), async (req, res) => {
  const { email, password } = req.body;
  const user = await one(`SELECT * FROM users WHERE lower(email)=lower($1) AND account_status='active'`, [email]);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Wrong email or password' });
  }
  if (!user.email_verified_at) return res.status(403).json({ error: 'Verify your email before logging in.' });
  setSession(res, user);
  res.json({ user: publicUser(user) });
});

r.get('/session', requireAuth, (req, res) => res.json({ user: req.user }));
r.post('/logout', async (req, res) => {
  try {
    const payload = jwt.verify(cookieToken(req), config.jwtSecret);
    await q('UPDATE users SET token_version=token_version+1 WHERE id=$1 AND business_id=$2 AND token_version=$3',
      [payload.uid, payload.bid, payload.ver ?? 0]);
  } catch { /* An expired or missing cookie still needs to be cleared. */ }
  clearSession(res);
  res.status(204).end();
});

r.post('/invite/lookup', validate(inviteLookupSchema), async (req, res) => {
  const user = await one(`SELECT name,email,role,invite_expires_at FROM users
    WHERE invite_token_hash=$1 AND account_status='pending' AND invite_expires_at>now()`, [hash(req.body.token)]);
  if (!user) return res.status(404).json({ error: 'This invitation is invalid or has expired.' });
  res.json({ name: user.name, email: user.email, role: user.role, expires_at: user.invite_expires_at });
});

r.post('/invite', validate(acceptInviteSchema), async (req, res) => {
  if (!emailReady()) return res.status(503).json({ error: 'Account email is not configured.' });
  const user = await one(`UPDATE users SET password_hash=$2, account_status='active',invite_accepted=true,
      email_verified_at=NULL,invite_token_hash=NULL,invite_expires_at=NULL,token_version=token_version+1
    WHERE invite_token_hash=$1 AND account_status='pending' AND invite_expires_at>now()
    RETURNING id,business_id,name,email,role,token_version`,
  [hash(req.body.token), await bcrypt.hash(req.body.password, 10)]);
  if (!user) return res.status(400).json({ error: 'This invitation is invalid or has expired.' });
  try { await issueEmailToken(user, 'verify_email'); }
  catch { return res.status(503).json({ error: 'Invitation accepted, but verification email could not be sent. Use Resend verification email on the login screen.' }); }
  res.json({ verification_required: true });
});

r.post('/signup', validate(signupSchema), async (req, res) => {
  if (!emailReady()) return res.status(503).json({ error: 'Account email is not configured.' });
  const { businessName, industry = 'solar', city, name, email, password, phone } = req.body;
  if (await one('SELECT 1 FROM users WHERE lower(email)=lower($1)', [email])) {
    return res.status(409).json({ error: 'This email is already registered' });
  }
  const user = await withTransaction(async db => {
    const txOne = async (sql, params) => (await db.query(sql, params)).rows[0];
    const business = await txOne(`INSERT INTO businesses (name,industry,city,owner_name,owner_phone,owner_email)
      VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [businessName, industry, city, name, phone, email]);
    await db.query("INSERT INTO knowledge_base(business_id,content) VALUES ($1,'')", [business.id]);
    await db.query("INSERT INTO channels(business_id,type,display_name) VALUES ($1,'website','Website chat')", [business.id]);
    return txOne(`INSERT INTO users(business_id,name,email,password_hash,phone,email_verified_at)
      VALUES ($1,$2,$3,$4,$5,NULL) RETURNING id,business_id,name,email,role,token_version`,
    [business.id, name || businessName, email, await bcrypt.hash(password, 10), phone]);
  });
  try { await issueEmailToken(user, 'verify_email'); }
  catch { return res.status(503).json({ error: 'Account created, but verification email could not be sent. Use Resend verification email on the login screen.' }); }
  res.status(201).json({ verification_required: true });
});

r.post('/verify-email', validate(accountTokenSchema), async (req, res) => {
  const user = await withTransaction(async db => {
    const token = (await db.query(`DELETE FROM auth_tokens WHERE kind='verify_email' AND token_hash=$1
      AND expires_at>now() RETURNING user_id`, [hash(req.body.token)])).rows[0];
    if (!token) return null;
    return (await db.query(`UPDATE users SET email_verified_at=now(),token_version=token_version+1
      WHERE id=$1 AND account_status='active' RETURNING id,business_id,name,email,role,token_version`, [token.user_id])).rows[0];
  });
  if (!user) return res.status(400).json({ error: 'Verification link is invalid or expired.' });
  setSession(res, user);
  res.json({ user: publicUser(user) });
});

r.post('/resend-verification', validate(accountEmailSchema), async (req, res) => {
  if (!emailReady()) return res.status(503).json({ error: 'Account email is not configured.' });
  const user = await one(`SELECT id,email FROM users WHERE lower(email)=lower($1)
    AND account_status='active' AND email_verified_at IS NULL`, [req.body.email]);
  if (user) {
    const recent = await one(`SELECT 1 FROM auth_tokens WHERE user_id=$1 AND kind='verify_email'
      AND created_at>now()-interval '1 minute'`, [user.id]);
    if (!recent) await issueEmailToken(user, 'verify_email').catch(() => logger.error('Verification email delivery failed'));
  }
  res.json({ message: 'If this account needs verification, an email will arrive shortly.' });
});

r.post('/forgot-password', validate(accountEmailSchema), async (req, res) => {
  if (!emailReady()) return res.status(503).json({ error: 'Account email is not configured.' });
  const user = await one(`SELECT id,email FROM users WHERE lower(email)=lower($1)
    AND account_status='active' AND email_verified_at IS NOT NULL`, [req.body.email]);
  if (user) {
    const recent = await one(`SELECT 1 FROM auth_tokens WHERE user_id=$1 AND kind='reset_password'
      AND created_at>now()-interval '1 minute'`, [user.id]);
    if (!recent) await issueEmailToken(user, 'reset_password').catch(() => logger.error('Password reset email delivery failed'));
  }
  res.json({ message: 'If this account exists, a password reset email will arrive shortly.' });
});

r.post('/reset-password', validate(resetPasswordSchema), async (req, res) => {
  const updated = await withTransaction(async db => {
    const token = (await db.query(`DELETE FROM auth_tokens WHERE kind='reset_password' AND token_hash=$1
      AND expires_at>now() RETURNING user_id`, [hash(req.body.token)])).rows[0];
    if (!token) return null;
    return (await db.query(`UPDATE users SET password_hash=$2,token_version=token_version+1
      WHERE id=$1 AND account_status='active' RETURNING id`,
    [token.user_id, await bcrypt.hash(req.body.password, 10)])).rows[0];
  });
  if (!updated) return res.status(400).json({ error: 'Reset link is invalid or expired.' });
  clearSession(res);
  res.json({ message: 'Password changed. Please log in.' });
});

export async function requireAuth(req, res, next) {
  const bearer = req.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  const raw = bearer || cookieToken(req);
  let payload;
  try { payload = jwt.verify(raw, config.jwtSecret); }
  catch { return res.status(401).json({ error: 'Please log in' }); }
  try {
    const user = await one(`SELECT id,business_id,role,account_status,token_version,email_verified_at
      FROM users WHERE id=$1 AND business_id=$2`, [payload.uid, payload.bid]);
    if (!user || user.account_status !== 'active' || !user.email_verified_at ||
      (payload.ver ?? 0) !== user.token_version) {
      return res.status(401).json({ error: 'Your access has been removed. Please log in.' });
    }
    req.user = { uid:user.id,bid:user.business_id,role:user.role };
    req.businessId = user.business_id;
    next();
  } catch (error) { next(error); }
}

export function requireOwner(req,res,next) {
  if (req.user.role !== 'owner') return res.status(403).json({ error: 'Only the owner can change this setting.' });
  next();
}
export function requireOwnerOrManager(req,res,next) {
  if (!['owner','manager'].includes(req.user.role)) return res.status(403).json({ error: 'Only the owner or a manager can access this.' });
  next();
}
export default r;
