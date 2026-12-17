import { Router } from '../middleware/router.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { one, withTransaction } from '../db.js';

import { validate, loginSchema, signupSchema, acceptInviteSchema, inviteLookupSchema } from '../middleware/validator.js';

const r = Router();
const inviteHash = token => createHash('sha256').update(token).digest('hex');
const sessionToken = user => jwt.sign({
  uid: user.id, bid: user.business_id, role: user.role, ver: user.token_version || 0,
}, config.jwtSecret, { expiresIn: '30d' });

r.post('/login', validate(loginSchema), async (req, res) => {
  const { email, password } = req.body || {};
  const user = await one(`SELECT * FROM users WHERE lower(email) = lower($1) AND account_status='active'`, [email || '']);
  if (!user || !(await bcrypt.compare(password || '', user.password_hash))) {
    return res.status(401).json({ error: 'Wrong email or password' });
  }
  const token = sessionToken(user);
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

r.post('/invite/lookup', validate(inviteLookupSchema), async (req, res) => {
  const user = await one(`SELECT name,email,role,invite_expires_at FROM users
    WHERE invite_token_hash=$1 AND account_status='pending' AND invite_expires_at>now()`,
  [inviteHash(req.body.token)]);
  if (!user) return res.status(404).json({ error: 'This invitation is invalid or has expired.' });
  res.json({ name: user.name, email: user.email, role: user.role, expires_at: user.invite_expires_at });
});

r.post('/invite', validate(acceptInviteSchema), async (req, res) => {
  const { token, password } = req.body;
  const user = await one(`UPDATE users SET password_hash=$2, account_status='active',invite_accepted=true,
      invite_token_hash=NULL, invite_expires_at=NULL, token_version=token_version+1
    WHERE invite_token_hash=$1 AND account_status='pending' AND invite_expires_at>now()
    RETURNING id,business_id,name,email,role,token_version`,
  [inviteHash(token), await bcrypt.hash(password, 10)]);
  if (!user) return res.status(400).json({ error: 'This invitation is invalid or has expired.' });
  res.json({ token: sessionToken(user), user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

/** New business signs up (DigiInk admin can also do this for a client). */
r.post('/signup', validate(signupSchema), async (req, res) => {
  const { businessName, industry = 'solar', city, name, email, password, phone } = req.body || {};
  if (!businessName || !email || !password || password.length < 6) return res.status(400).json({ error: 'Business name, email and a password of 6+ characters are required' });
  const exists = await one(`SELECT 1 FROM users WHERE lower(email) = lower($1)`, [email]);
  if (exists) return res.status(409).json({ error: 'This email is already registered' });
  const { u, b } = await withTransaction(async db => {
    const txOne = async (sql,params) => (await db.query(sql,params)).rows[0];
  const b = await txOne(`INSERT INTO businesses (name, industry, city, owner_name, owner_phone, owner_email) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [businessName, industry, city, name, phone, email]);
  await txOne(`INSERT INTO knowledge_base (business_id, content) VALUES ($1,'') RETURNING business_id`, [b.id]);
  await txOne(`INSERT INTO channels (business_id, type, display_name) VALUES ($1,'website','Website chat') RETURNING id`, [b.id]);
  const u = await txOne(`INSERT INTO users (business_id, name, email, password_hash, phone) VALUES ($1,$2,$3,$4,$5) RETURNING id, name, email, role`,
    [b.id, name || businessName, email, await bcrypt.hash(password, 10), phone]);
    return { u, b };
  });
  const token = sessionToken({ ...u, business_id: b.id });
  res.json({ token, user: u });
});

export async function requireAuth(req, res, next) {
  const raw = req.get('authorization')?.replace(/^Bearer /, '') || req.query.token;
  let p;
  try { p = jwt.verify(raw, config.jwtSecret); }
  catch { return res.status(401).json({ error: 'Please log in' }); }
  try {
    const user = await one('SELECT id,business_id,role,account_status,token_version FROM users WHERE id=$1 AND business_id=$2',[p.uid,p.bid]);
    if (!user || user.account_status !== 'active' || (p.ver ?? 0) !== user.token_version) {
      return res.status(401).json({ error: 'Your access has been removed. Please log in.' });
    }
    req.user = { uid:user.id,bid:user.business_id,role:user.role }; req.businessId = user.business_id;
    next();
  } catch (err) { next(err); }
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
