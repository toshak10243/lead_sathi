import customers from './customers.js';
import sales from './sales.js';
import platform,{isSuperAdmin} from './platform.js';
import {plans,planSummary} from '../services/plan-usage.js';
import { Router } from '../middleware/router.js';
import { one, many, q, withTransaction } from '../db.js';
import { createHash, randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { requireAuth, requireOwner, requireOwnerOrManager } from './auth.js';
import * as meta from '../services/meta.js';
import { subscribe } from '../services/events.js';
import { saveMessage, deliver, handleInbound } from '../services/agent.js';
import { publish } from '../services/events.js';
import { settingsOf, merge } from '../settings.js';
import { fieldsFor, presetKey } from '../fields.js';
import bcrypt from 'bcryptjs';
import { logAudit } from '../services/audit.js';
import { normalizeIndianPhone, normalizeImportStatus, normalizeImportChannel } from '../lead-import.js';
import { pageSize, searchText, likePattern, filterKey, encodeCursor, decodeCursor } from '../pagination.js';

import { integrations } from './integrations.js';
import { loadConnection,connectionTarget } from '../services/connectors.js';
import { enqueueCrmSync } from '../services/crm.js';
import { webhookTarget } from '../services/webhook-http.js';
import {
  settingsSchema, createTeamMemberSchema, updateTeamMemberSchema, teamMonthSchema,
  salaryPaymentSchema, validate,
} from '../middleware/validator.js';
import media from './media.js';
import privacy from './privacy.js';
import { callingReady, e164, placeOwnerFirstCall } from '../services/calling.js';
import { channelHealth, failureInfo } from '../services/channel-health.js';
import { assignNewLead } from '../services/lead-assignment.js';

const r = Router();
r.use(requireAuth);
r.use((_req,res,next) => { res.set('Cache-Control','private, no-store'); next(); });
r.use('/platform',platform);
r.use('/customers',customers);
r.use('/sales',sales);
r.use('/integrations', requireOwnerOrManager, integrations);
r.use('/media', requireOwnerOrManager, media);
r.use('/privacy', requireOwner, privacy);

const assignedOnly = req => ['sales_executive','support'].includes(req.user.role);
const inviteHash = token => createHash('sha256').update(token).digest('hex');
const conversationScope = req => assignedOnly(req) ? ' AND c.assigned_to=$3' : '';
const scopedConversation = (req, id) => one(
  `SELECT c.id FROM conversations c WHERE c.id=$1 AND c.business_id=$2${conversationScope(req)}`,
  assignedOnly(req) ? [id, req.businessId, req.user.uid] : [id, req.businessId],
);

const LEAD_RANK = "CASE c.tag WHEN 'hot' THEN 0 WHEN 'new' THEN 1 WHEN 'warm' THEN 2 ELSE 3 END";
const CONV_SELECT = `
  SELECT c.id, c.channel_type, c.ai_enabled, c.tag, c.summary, c.lead_fields, c.owner_alert, c.ad_source,
         ${LEAD_RANK} AS sort_rank,
         to_char(c.last_message_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at,
         c.assigned_to, assigned.name AS assigned_name,
         c.followup_due_at, c.followup_note, c.followup_reminded_at,
         c.unread, c.last_message_at, c.created_at, c.crm_state,
         ct.name, ct.phone, (ct.external_id LIKE 'sample-%' OR ct.external_id LIKE 'test-%') AS is_test,
         (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_body,
         (SELECT sender FROM messages m WHERE m.conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_sender
  FROM conversations c JOIN contacts ct ON ct.id = c.contact_id
  LEFT JOIN users assigned ON assigned.id=c.assigned_to AND assigned.business_id=c.business_id`;

// ---------- Live updates (Server-Sent Events) ----------
r.get('/events', (req, res) => {
  if (assignedOnly(req)) return res.sendStatus(403);
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  res.write('event: ready\ndata: {}\n\n');
  const off = subscribe(req.businessId, res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { off(); clearInterval(ping); });
});

// ---------- Business ----------
const BIZ_FIELDS = 'id, name, industry, city, owner_name, owner_phone, owner_email, widget_key, plan, settings, created_at';

r.get('/me', async (req, res) => {
  const business = await one(`SELECT ${BIZ_FIELDS} FROM businesses WHERE id = $1`, [req.businessId]);
  business.settings = settingsOf(business);
  business.lead_fields = fieldsFor(business).map(([key, label]) => ({ key, label }));
  business.preset = presetKey(business.industry);
  const user = await one(`SELECT id, name, email, role FROM users WHERE id = $1`, [req.user.uid]);
  const memberId = assignedOnly(req) ? req.user.uid : null;
  const usage = await one(`SELECT count(*)::int AS conversations,
      (SELECT count(*)::int FROM messages m JOIN conversations c2 ON c2.id = m.conversation_id
        WHERE c2.business_id=$1 AND ($2::uuid IS NULL OR c2.assigned_to=$2) AND m.sender='ai'
          AND m.created_at > date_trunc('month', now())) AS ai_messages
    FROM conversations c WHERE c.business_id=$1 AND ($2::uuid IS NULL OR c.assigned_to=$2)
      AND c.created_at > date_trunc('month', now())`, [req.businessId,memberId]);
  const knowledge = await one('SELECT length(trim(content))>0 AS ready FROM knowledge_base WHERE business_id=$1',[req.businessId]);
  const customerChannel = await one("SELECT 1 FROM channels WHERE business_id=$1 AND status='connected' AND type<>'website'",[req.businessId]);
  const crmConnection=await loadConnection(req.businessId);
  const setup = { knowledge: !!knowledge?.ready, ai: !!(config.gemini.apiKey || config.anthropic.apiKey), channel: !!customerChannel, crm: crmConnection.config.enabled && !!connectionTarget(crmConnection.config) };
  if (assignedOnly(req)) {
    business.settings = {};
    delete business.widget_key;
    delete business.owner_email;
    delete business.owner_phone;
  } else if (req.user.role!=='owner') {
    business.settings.integrations={crm:business.settings.integrations.crm};
  }
  res.json({ business, user, superAdmin:isSuperAdmin(req.user), usage, setup, ai: { configured: !!(config.gemini.apiKey || config.anthropic.apiKey) }, meta: { appId: config.meta.appId, waConfigId: config.meta.waConfigId, graphVersion: config.meta.graph.split('/').pop() }, publicUrl: config.publicUrl });
});

r.get('/plan',requireOwner,async(req,res)=>{
  res.json(await planSummary(req.businessId));
});

r.put('/plan/request',requireOwner,async(req,res)=>{
  const target=req.body?.plan;
  if(!plans.some(p=>p.id===target&&p.monthlyInr>0))return res.status(400).json({error:'Choose Starter or Growth.'});
  const saved=await one(`INSERT INTO plan_requests(business_id,requested_by,plan)
    SELECT id,$2,$3 FROM businesses WHERE id=$1 AND plan<>$3
    ON CONFLICT(business_id) DO UPDATE SET requested_by=$2,plan=$3,requested_at=now(),request_id=gen_random_uuid()
    RETURNING plan`,[req.businessId,req.user.uid,target]);
  if(!saved)return res.status(409).json({error:'This plan is already active.'});
  res.json(await planSummary(req.businessId));
});

r.delete('/plan/request',requireOwner,async(req,res)=>{
  await q('DELETE FROM plan_requests WHERE business_id=$1',[req.businessId]);
  res.json(await planSummary(req.businessId));
});

/** Business profile + any part of the settings object (merged, so partial updates are fine). */
r.put('/settings', requireOwner, async (req, res) => {
  const { name, city, industry, owner_name, owner_phone, owner_email, settings } = req.body || {};
  const cur = await one(`SELECT settings FROM businesses WHERE id = $1`, [req.businessId]);
  const parsed = settingsSchema.safeParse(merge(settingsOf({ settings: cur.settings }), settings || {}));
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map(i => i.message).join(', ') });
  const next = parsed.data;
  if (next.integrations.webhook_url) {
    try { await webhookTarget(next.integrations.webhook_url); }
    catch (e) { return res.status(400).json({ error: e.message }); }
  }
  const b = await one(
    `UPDATE businesses SET name = COALESCE($2,name), city = COALESCE($3,city), industry = COALESCE($4,industry),
       owner_name = COALESCE($5,owner_name), owner_phone = COALESCE($6,owner_phone), owner_email = COALESCE($7,owner_email),
       settings = $8, ai_tone = COALESCE($9, ai_tone)
     WHERE id = $1 RETURNING ${BIZ_FIELDS}`,
    [req.businessId, name, city, industry, owner_name, owner_phone, owner_email, next, next.ai?.tone]);
  b.settings = settingsOf(b);
  b.lead_fields = fieldsFor(b).map(([key, label]) => ({ key, label }));
  b.preset = presetKey(b.industry);
  logAudit(req, { action: 'update_settings', entityType: 'business', entityId: req.businessId, details: { name, city, industry } });
  res.json(b);
});

// ---------- Team ----------
const teamSelect = `SELECT u.id,u.name,u.email,
    CASE WHEN u.role='owner' THEN COALESCE(NULLIF(b.owner_phone,''),u.phone,'') ELSE COALESCE(u.phone,'') END AS phone,
    u.role,u.account_status,u.invite_accepted,
    to_char(u.joining_date,'YYYY-MM-DD') AS joining_date,u.created_at,
    u.monthly_salary,u.monthly_incentive,u.monthly_deductions,
    COALESCE(p.status,'pending') AS payment_status,
    to_char(p.payment_date,'YYYY-MM-DD') AS payment_date,COALESCE(p.payment_mode,'') AS payment_mode,
    COALESCE(p.notes,'') AS payment_notes,
    (SELECT count(*)::int FROM conversations c WHERE c.business_id=u.business_id AND c.assigned_to=u.id) AS leads_assigned,
    (SELECT count(*)::int FROM conversations c WHERE c.business_id=u.business_id AND c.assigned_to=u.id
      AND c.crm_state->>'stage' IN ('booked','converted')) AS leads_converted,
    (SELECT count(*)::int FROM call_logs l WHERE l.business_id=u.business_id AND l.initiated_by=u.id) AS calls_made
  FROM users u JOIN businesses b ON b.id=u.business_id
  LEFT JOIN salary_payments p ON p.business_id=u.business_id AND p.user_id=u.id AND p.pay_month=$2
  WHERE u.business_id=$1 ORDER BY CASE u.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END,u.created_at`;

const payMonth = month => `${month}-01`;
const canViewPayroll = async req => {
  if (req.user.role === 'owner') return true;
  if (req.user.role !== 'manager') return false;
  const business = await one('SELECT settings FROM businesses WHERE id=$1', [req.businessId]);
  return settingsOf(business).teams.manager_can_view_payroll;
};
const payrollFields = ['monthly_salary','monthly_incentive','monthly_deductions',
  'payment_status','payment_date','payment_mode','payment_notes'];

r.get('/team', requireOwnerOrManager, validate(teamMonthSchema), async (req, res) => {
  const month = req.query.month || new Date().toISOString().slice(0, 7);
  const rows = await many(teamSelect, [req.businessId, payMonth(month)]);
  if (!await canViewPayroll(req)) for (const row of rows) for (const key of payrollFields) delete row[key];
  res.json(rows);
});

r.get('/team/payroll.csv', requireOwnerOrManager, validate(teamMonthSchema), async (req, res) => {
  if (!await canViewPayroll(req)) return res.sendStatus(403);
  const month = req.query.month || new Date().toISOString().slice(0, 7);
  const rows = await many(teamSelect, [req.businessId, payMonth(month)]);
  const cols = ['name','email','phone','role','account_status','month','monthly_salary','monthly_incentive','monthly_deductions','total_cost','payment_status','payment_date','payment_mode','payment_notes'];
  const esc = value => {
    let text = String(value ?? '');
    if (/^[=+@\\-\\t\\r]/.test(text)) text = "'" + text;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = '﻿' + [cols.join(','), ...rows.map(member => cols.map(key => esc(
    key === 'month' ? month : key === 'total_cost'
      ? Number(member.monthly_salary) + Number(member.monthly_incentive) - Number(member.monthly_deductions)
      : member[key],
  )).join(','))].join('\n');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="team-payroll-${month}.csv"` }).send(csv);
});

r.post('/team', requireOwner, validate(createTeamMemberSchema), async (req, res) => {
  const { name, email, phone, role, joining_date, monthly_salary, monthly_incentive, monthly_deductions } = req.body;
  if (await one(`SELECT 1 FROM users WHERE lower(email)=lower($1)`, [email])) {
    return res.status(409).json({ error: 'This email is already registered' });
  }
  const inviteToken = randomBytes(32).toString('base64url');
  const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
  const member = await one(`INSERT INTO users
      (business_id,name,email,password_hash,role,phone,joining_date,account_status,
         monthly_salary,monthly_incentive,monthly_deductions,invite_token_hash,invite_expires_at,invite_accepted,email_verified_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9,$10,$11,now()+interval '7 days',false,NULL)
    RETURNING id,name,email,phone,role,account_status,to_char(joining_date,'YYYY-MM-DD') AS joining_date,
      monthly_salary,monthly_incentive,monthly_deductions,invite_expires_at`,
  [req.businessId,name,email,passwordHash,role,phone,joining_date || null,monthly_salary,monthly_incentive,monthly_deductions,inviteHash(inviteToken)]);
  logAudit(req, { action: 'invite_team_member', entityType: 'team_member', entityId: member.id, details: { role } });
  res.status(201).json({ ...member, inviteToken });
});

r.post('/team/:id/invite', requireOwner, async (req, res) => {
  const inviteToken = randomBytes(32).toString('base64url');
  const member = await one(`UPDATE users SET account_status='pending',invite_token_hash=$3,
      invite_expires_at=now()+interval '7 days',token_version=token_version+1
    WHERE id=$1 AND business_id=$2
      AND (account_status='pending' OR (account_status='inactive' AND invite_accepted=false))
    RETURNING id,name,email,role,account_status,invite_expires_at`,
  [req.params.id,req.businessId,inviteHash(inviteToken)]);
  if (!member) return res.status(404).json({ error: 'Pending team member not found' });
  res.json({ ...member, inviteToken });
});

r.patch('/team/:id', requireOwner, validate(updateTeamMemberSchema), async (req, res) => {
  const { id } = req.params;
  const changes = req.body;
  const current = await one(`SELECT id,role,account_status,invite_accepted,monthly_salary,monthly_incentive,monthly_deductions
    FROM users WHERE id=$1 AND business_id=$2`, [id,req.businessId]);
  if (!current) return res.sendStatus(404);
  if (current.role === 'owner' && (changes.role || changes.account_status)) {
    return res.status(400).json({ error: 'The owner role and account cannot be changed here.' });
  }
  if (!current.invite_accepted && changes.account_status === 'active') {
    return res.status(400).json({ error: 'This member must accept an invitation before activation.' });
  }
  if (id === req.user.uid && changes.account_status === 'inactive') {
    return res.status(400).json({ error: 'You cannot deactivate your own account.' });
  }
  const salary = changes.monthly_salary ?? Number(current.monthly_salary);
  const incentive = changes.monthly_incentive ?? Number(current.monthly_incentive);
  const deductions = changes.monthly_deductions ?? Number(current.monthly_deductions);
  if (salary + incentive < deductions) return res.status(400).json({ error: 'Deductions cannot exceed salary plus incentives.' });
  const columns = {
    name: 'name', email: 'email', phone: 'phone', role: 'role', joining_date: 'joining_date',
    account_status: 'account_status', monthly_salary: 'monthly_salary',
    monthly_incentive: 'monthly_incentive', monthly_deductions: 'monthly_deductions',
  };
  const values = [id,req.businessId];
  const updates = [];
  for (const [key,column] of Object.entries(columns)) {
    if (changes[key] === undefined) continue;
    if (key === 'email' && await one('SELECT 1 FROM users WHERE lower(email)=lower($1) AND id<>$2',[changes.email,id])) {
      return res.status(409).json({ error: 'This email is already registered' });
    }
    values.push(changes[key]);
    updates.push(`${column}=$${values.length}`);
  }
  if (changes.role || changes.account_status) updates.push('token_version=token_version+1');
  if (changes.account_status === 'inactive') updates.push('invite_token_hash=NULL,invite_expires_at=NULL');
  const member = await one(`UPDATE users SET ${updates.join(',')}
    WHERE id=$1 AND business_id=$2
    RETURNING id,name,email,phone,role,account_status,invite_accepted,to_char(joining_date,'YYYY-MM-DD') AS joining_date,
      monthly_salary,monthly_incentive,monthly_deductions`, values);
  if (changes.account_status === 'inactive') {
    await q('UPDATE conversations SET assigned_to=NULL WHERE business_id=$1 AND assigned_to=$2',[req.businessId,id]);
    await q('UPDATE positive_customer_signals SET assigned_to=NULL WHERE business_id=$1 AND assigned_to=$2',[req.businessId,id]);
    publish(req.businessId,'conversation',{assignmentChanged:true});
  }
  if (current.role === 'owner' && ['name','email','phone'].some(key => changes[key] !== undefined)) {
    await q(`UPDATE businesses SET owner_name=COALESCE($2,owner_name),
      owner_email=COALESCE($3,owner_email), owner_phone=COALESCE($4,owner_phone)
      WHERE id=$1`, [req.businessId, changes.name ?? null, changes.email ?? null, changes.phone ?? null]);
  }
  logAudit(req, { action: 'update_team_member', entityType: 'team_member', entityId: id, details: { fields: Object.keys(changes) } });
  res.json(member);
});

r.put('/team/:id/payment', requireOwner, validate(salaryPaymentSchema), async (req, res) => {
  const { month, status, payment_date, payment_mode, notes } = req.body;
  const member = await one('SELECT id FROM users WHERE id=$1 AND business_id=$2',[req.params.id,req.businessId]);
  if (!member) return res.sendStatus(404);
  const payment = await one(`INSERT INTO salary_payments
      (business_id,user_id,pay_month,status,payment_date,payment_mode,notes,updated_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT (business_id,user_id,pay_month) DO UPDATE SET status=EXCLUDED.status,
      payment_date=EXCLUDED.payment_date,payment_mode=EXCLUDED.payment_mode,notes=EXCLUDED.notes,
      updated_by=EXCLUDED.updated_by,updated_at=now()
    RETURNING id,user_id,to_char(pay_month,'YYYY-MM') AS month,status,to_char(payment_date,'YYYY-MM-DD') AS payment_date,
      payment_mode,notes,updated_at`,
  [req.businessId,req.params.id,payMonth(month),status,status === 'paid' ? payment_date : null,payment_mode,notes,req.user.uid]);
  logAudit(req, { action: 'update_salary_payment', entityType: 'salary_payment', entityId: payment.id, details: { month, status, payment_mode } });
  res.json(payment);
});

r.delete('/team/:id', requireOwner, async (req, res) => {
  if (req.params.id === req.user.uid) return res.status(400).json({ error: 'You cannot deactivate your own account.' });
  const member = await one(`UPDATE users SET account_status='inactive',token_version=token_version+1,
      invite_token_hash=NULL,invite_expires_at=NULL
    WHERE id=$1 AND business_id=$2 AND role<>'owner'
    RETURNING id`, [req.params.id,req.businessId]);
  if (!member) return res.sendStatus(404);
  await q('UPDATE conversations SET assigned_to=NULL WHERE business_id=$1 AND assigned_to=$2',[req.businessId,member.id]);
  await q('UPDATE positive_customer_signals SET assigned_to=NULL WHERE business_id=$1 AND assigned_to=$2',[req.businessId,member.id]);
  publish(req.businessId,'conversation',{assignmentChanged:true});
  logAudit(req, { action: 'deactivate_team_member', entityType: 'team_member', entityId: member.id });
  res.sendStatus(204);
});

// ---------- Export ----------
r.get('/export.csv', requireOwnerOrManager, async (req, res) => {
  const biz = await one(`SELECT industry FROM businesses WHERE id = $1`, [req.businessId]);
  const standardFields = ['looking_for', 'budget', 'preferred_area'];
  const extraFields = [...new Set(fieldsFor(biz).map(f => f[0]))].filter(key => !standardFields.includes(key));
  const raw = await many(`
    SELECT ct.name, ct.phone, c.channel_type, c.tag, c.lead_fields, c.summary, c.created_at, c.last_message_at
    FROM conversations c JOIN contacts ct ON ct.id = c.contact_id WHERE c.business_id = $1 ORDER BY c.created_at DESC`, [req.businessId]);
  const rows = raw.map(r => ({
    name: r.name, phone: r.phone, status: r.tag, channel: r.channel_type,
    ...Object.fromEntries([...standardFields, ...extraFields].map(key => [key, r.lead_fields?.[key]])),
    notes: r.lead_fields?.notes || r.summary,
  }));
  const cols = ['name', 'phone', 'status', 'channel', ...standardFields, 'notes', ...extraFields];
  const esc = v => { let text = String(v ?? ''); if (/^[=+@\-\t\r]/.test(text)) text = "'" + text; return `"${text.replace(/"/g, '""')}"`; };
  const csv = '﻿' + [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c] instanceof Date ? r[c].toISOString() : r[c])).join(','))].join('\n');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="leads.csv"' }).send(csv);
});

// ---------- Import ----------
r.post('/leads/import', requireOwnerOrManager, async (req, res) => {
  const { rows, duplicateMode = 'skip' } = req.body || {};
  if (!Array.isArray(rows) || !rows.length) return res.status(400).json({ error: 'Choose a CSV with at least one data row.' });
  if (rows.length > 5000) return res.status(400).json({ error: 'A single import is limited to 5,000 rows.' });
  if (!['skip', 'update'].includes(duplicateMode)) return res.status(400).json({ error: 'Choose whether duplicate leads should be skipped or updated.' });

  const prepared = rows.map((row, index) => {
    const source = row && typeof row === 'object' && !Array.isArray(row) ? row : {};
    const phone = normalizeIndianPhone(source.phone);
    const status = normalizeImportStatus(source.status);
    const rawPhone = String(source.phone ?? '').trim();
    const name = String(source.name ?? '').trim().slice(0, 500);
    const notes = String(source.notes ?? '').trim().slice(0, 5000);
    const channel = normalizeImportChannel(source.channel);
    const leadFields = {};
    const errors = [];
    if (!phone) errors.push('Phone must be a valid 10-digit Indian number.');
    if (!status) errors.push('Status must be New, Hot, Warm, or Junk.');
    if (source.leadFields != null && (typeof source.leadFields !== 'object' || Array.isArray(source.leadFields))) {
      errors.push('Lead details are invalid.');
    } else {
      for (const [key, value] of Object.entries(source.leadFields || {})) {
        if (!/^[a-z][a-z0-9_]{0,49}$/i.test(key)) {
          errors.push('A mapped lead field has an invalid name.');
          break;
        }
        if (value == null || String(value).trim() === '') continue;
        leadFields[key] = String(value).trim().slice(0, 2000);
      }
    }
    if (notes) leadFields.notes = notes;
    return {
      rowNumber: Number.isSafeInteger(source.rowNumber) && source.rowNumber > 0 ? source.rowNumber : index + 2,
      rawPhone, phone, name, status, channel, notes, leadFields, errors,
    };
  });

  const summary = await withTransaction(async db => {
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`lead-import:${req.businessId}`]);
    const existingRows = await db.query(`
      SELECT ct.id AS contact_id, ct.phone, c.id AS conversation_id
      FROM contacts ct
      LEFT JOIN conversations c ON c.contact_id = ct.id AND c.business_id = ct.business_id
      WHERE ct.business_id = $1 AND ct.phone IS NOT NULL
      ORDER BY ct.created_at DESC`, [req.businessId]);
    const existingByPhone = new Map();
    for (const lead of existingRows.rows) {
      const phone = normalizeIndianPhone(lead.phone);
      if (phone && !existingByPhone.has(phone)) {
        existingByPhone.set(phone, { contactId: lead.contact_id, conversationId: lead.conversation_id });
      }
    }

    const result = { imported: 0, updated: 0, skipped: 0, errors: [] };
    for (const row of prepared) {
      if (row.errors.length) {
        result.skipped++;
        result.errors.push({ rowNumber: row.rowNumber, phone: row.rawPhone, reason: row.errors.join(' ') });
        continue;
      }
      const existing = existingByPhone.get(row.phone);
      if (existing && duplicateMode === 'skip') {
        result.skipped++;
        result.errors.push({ rowNumber: row.rowNumber, phone: row.rawPhone, reason: 'A lead with this phone number already exists.' });
        continue;
      }

      if (existing) {
        await db.query(
          `UPDATE contacts SET name = COALESCE(NULLIF($2, ''), name), phone = $3, channel_type = $4
           WHERE id = $1 AND business_id = $5`,
          [existing.contactId, row.name, row.phone, row.channel, req.businessId]);
        if (existing.conversationId) {
          await db.query(
            `UPDATE conversations SET channel_type = $2, tag = $3,
               lead_fields = lead_fields || $4::jsonb,
               summary = CASE WHEN $5 = '' THEN summary ELSE $5 END
             WHERE id = $1 AND business_id = $6`,
            [existing.conversationId, row.channel, row.status, JSON.stringify(row.leadFields), row.notes, req.businessId]);
        } else {
          const conversation = await db.query(
            `INSERT INTO conversations (business_id, contact_id, channel_type, tag, summary, lead_fields, ai_enabled, unread)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, false, false) RETURNING id`,
            [req.businessId, existing.contactId, row.channel, row.status, row.notes, JSON.stringify(row.leadFields)]);
          existing.conversationId = conversation.rows[0].id;
          await assignNewLead(db,req.businessId,existing.conversationId);
        }
        result.updated++;
      } else {
        const contact = await db.query(
          `INSERT INTO contacts (business_id, channel_type, external_id, name, phone)
           VALUES ($1, $2, $3, NULLIF($4, ''), $5) RETURNING id`,
          [req.businessId, row.channel, `import-${row.phone}`, row.name, row.phone]);
        const conversation = await db.query(
          `INSERT INTO conversations (business_id, contact_id, channel_type, tag, summary, lead_fields, ai_enabled, unread)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, false, false) RETURNING id`,
          [req.businessId, contact.rows[0].id, row.channel, row.status, row.notes, JSON.stringify(row.leadFields)]);
        existingByPhone.set(row.phone, { contactId: contact.rows[0].id, conversationId: conversation.rows[0].id });
        await assignNewLead(db,req.businessId,conversation.rows[0].id);
        result.imported++;
      }
    }
    return result;
  });

  await logAudit(req, {
    action: 'import_leads',
    entityType: 'lead',
    details: { imported: summary.imported, updated: summary.updated, skipped: summary.skipped },
  });
  publish(req.businessId, 'conversation', { imported: true });
  res.json(summary);
});

// Daily cohorts use the browser's time zone. A reply is measured from each
// incoming message to the next successful AI message on that conversation.
r.get('/overview', async (req,res)=>{
  const {start,end,zone='UTC'}=req.query;
  const validDate=value=>typeof value==='string' && /^20\d\d-\d\d-\d\d$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
  if (!validDate(start)||!validDate(end)||start>end||Date.parse(end)-Date.parse(start)>365*86400000||
      typeof zone!=='string'||zone.length>80||!await one('SELECT 1 FROM pg_timezone_names WHERE name=$1',[zone])) {
    return res.status(400).json({error:'Choose a valid time zone and a range of up to 366 days.'});
  }
  const rows=await many(`WITH cohort AS (
    SELECT c.id,c.channel_type,c.tag,to_char(c.created_at AT TIME ZONE $4,'YYYY-MM-DD') AS day
    FROM conversations c WHERE c.business_id=$1 AND ($5::uuid IS NULL OR c.assigned_to=$5)
      AND c.created_at >= ($2::date::timestamp AT TIME ZONE $4)
      AND c.created_at < (($3::date+1)::timestamp AT TIME ZONE $4)
  ), history AS (
    SELECT m.conversation_id,m.sender,m.created_at,
      min(m.created_at) FILTER (WHERE m.sender='ai' AND m.status IN ('sent','delivered','read','available'))
      OVER (PARTITION BY m.conversation_id ORDER BY m.created_at DESC) AS reply
    FROM messages m JOIN cohort c ON c.id=m.conversation_id
  ), metrics AS (
    SELECT conversation_id,bool_or(reply IS NOT NULL) AS handled,
      avg(extract(epoch FROM reply-created_at)) FILTER (WHERE sender='customer') AS seconds
    FROM history GROUP BY conversation_id
  )
  SELECT day,channel_type AS channel,count(*)::int AS n,
    count(*) FILTER(WHERE tag IN ('hot','warm'))::int AS qualified,
    count(*) FILTER(WHERE tag='hot')::int AS hot,count(*) FILTER(WHERE handled)::int AS handled,
    coalesce(sum(seconds),0)::float AS seconds,count(seconds)::int AS timed
  FROM cohort LEFT JOIN metrics ON conversation_id=id GROUP BY day,channel_type`,
  [req.businessId,start,end,zone,assignedOnly(req)?req.user.uid:null]);
  res.json(rows);
});

// ---------- Dashboard numbers ----------
r.get('/stats', async (req, res) => {
  const b = req.businessId;
  const memberId = assignedOnly(req) ? req.user.uid : null;
  const totals = await one(`
    SELECT count(*) FILTER (WHERE c.created_at > now() - interval '1 day')::int AS today,
           count(*) FILTER (WHERE c.tag = 'hot')::int AS hot,
           count(*) FILTER (WHERE c.tag IN ('hot','warm'))::int AS qualified,
           count(*)::int AS total,
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id=c.id AND m.sender='ai' AND m.status IN ('sent','delivered','read','available')))::int AS ai_handled,
           count(*) FILTER (WHERE c.lead_fields ? 'visit')::int AS visits
    FROM conversations c WHERE c.business_id = $1 AND ($2::uuid IS NULL OR c.assigned_to=$2)`, [b,memberId]);
  const byDay = await many(`
    SELECT to_char(d::date, 'YYYY-MM-DD') AS day, coalesce(c.channel_type, '') AS channel, count(c.id)::int AS n
    FROM generate_series(current_date - 6, current_date, interval '1 day') d
    LEFT JOIN conversations c ON c.business_id = $1 AND c.created_at::date = d::date
      AND ($2::uuid IS NULL OR c.assigned_to=$2)
    GROUP BY 1, 2 ORDER BY 1`, [b,memberId]);
  const reply = await one(`
    SELECT round(avg(extract(epoch FROM a.created_at - cm.created_at)))::int AS secs
    FROM messages cm
    JOIN LATERAL (SELECT created_at FROM messages x WHERE x.conversation_id = cm.conversation_id AND x.sender = 'ai' AND x.created_at > cm.created_at ORDER BY created_at LIMIT 1) a ON true
    JOIN conversations c ON c.id = cm.conversation_id
    WHERE c.business_id = $1 AND ($2::uuid IS NULL OR c.assigned_to=$2)
      AND cm.sender = 'customer' AND cm.created_at > now() - interval '7 days'`, [b,memberId]);
  res.json({ ...totals, avgReplySecs: reply?.secs ?? null, byDay });
});

// A due item belongs to the assigned teammate; unassigned items remain with the owner.
r.get('/follow-ups/due', async (req,res) => {
  const memberId=assignedOnly(req) ? req.user.uid : null;
  const rows=await many(`SELECT c.id,c.followup_due_at,c.followup_note,c.assigned_to,c.last_message_at,c.lead_fields,c.summary,
      COALESCE(u.name,'Owner') AS owner_name,ct.name,ct.phone,c.channel_type,c.tag
    FROM conversations c JOIN contacts ct ON ct.id=c.contact_id
    LEFT JOIN users u ON u.id=c.assigned_to AND u.business_id=c.business_id
    WHERE c.business_id=$1 AND c.followup_due_at IS NOT NULL AND c.followup_due_at<=now()
      AND ($2::uuid IS NULL OR c.assigned_to=$2)
    ORDER BY c.followup_due_at,c.id LIMIT 100`,[req.businessId,memberId]);
  res.json(rows);
});

r.get('/reports/conversions', async (req,res) => {
  const days=Number(req.query.days || 90);
  if (![30,90,365].includes(days)) return res.status(400).json({error:'Choose 30, 90, or 365 days.'});
  const memberId=assignedOnly(req) ? req.user.uid : null;
  const rows=await many(`WITH source AS (
    SELECT c.id,c.channel_type,
      left(COALESCE(NULLIF(c.ad_source->>'campaign',''),NULLIF(c.ad_source->>'campaign_name',''),
        NULLIF(c.ad_source->>'ad_name',''),'Unattributed'),100) AS campaign,
      (c.sold_on IS NOT NULL OR c.crm_state->>'stage' IN ('booked','converted') OR EXISTS (
        SELECT 1 FROM positive_customer_signals s WHERE s.conversation_id=c.id AND s.status='booked')) AS converted
    FROM conversations c WHERE c.business_id=$1 AND c.created_at>=now()-($2 * interval '1 day')
      AND ($3::uuid IS NULL OR c.assigned_to=$3)
  ) SELECT channel_type,campaign,count(*)::int AS inquiries,
      count(*) FILTER (WHERE converted)::int AS converted
    FROM source GROUP BY channel_type,campaign ORDER BY inquiries DESC,channel_type,campaign LIMIT 100`,
  [req.businessId,days,memberId]);
  res.json({days,rows});
});

// ---------- Conversations ----------
r.get('/workspace-counts', async (req,res)=>{
  const {unread}=await one(`SELECT count(*)::int AS unread FROM conversations
    WHERE business_id=$1 AND unread AND ($2::uuid IS NULL OR assigned_to=$2)`,
    [req.businessId,assignedOnly(req)?req.user.uid:null]);
  const failures=req.user.role==='owner' ? await one(`SELECT
    (SELECT count(*)::int FROM crm_deliveries WHERE business_id=$1 AND status='failed') AS crm,
    (SELECT count(*)::int FROM inbound_jobs WHERE business_id=$1 AND status='failed') AS inbound,
    (SELECT count(*)::int FROM intent_jobs WHERE business_id=$1 AND status='failed') AS intent`,[req.businessId]) : {};
  res.json({unread,failures});
});

// Page the three work lists independently of the Leads export and its priority order.
r.get('/work-list', async (req,res)=>{
  const {view,filter='all',sort='',unread='false'}=req.query;
  const orders=new Map([['name','ct.name'],['channel','c.channel_type'],['tag','c.tag'],['lastAt','c.last_message_at']]);
  if(!['queue','inbox','crm'].includes(view) || !['true','false'].includes(unread) ||
     !(view==='queue'?['all','hot','due']:['all','new','hot','warm','cold']).includes(filter) ||
     (sort!=='' && !orders.has(sort))) return res.status(400).json({error:'Invalid list filters.'});
  if(view==='crm' && req.user.role!=='owner')return res.sendStatus(403);
  const page=pageSize(req.query.page,1,Number.MAX_SAFE_INTEGER);
  const limit=pageSize(req.query.limit,25,100);
  if(!Number.isSafeInteger(page*limit))return res.sendStatus(400);
  const q=searchText(req.query.q),channel=searchText(req.query.channel);
  const params=[req.businessId];
  const bind=value=>{params.push(value);return '$'+params.length};
  const clauses=['c.business_id=$1'];
  if(assignedOnly(req)) clauses.push('c.assigned_to='+bind(req.user.uid));
  if(channel) clauses.push('c.channel_type='+bind(channel));
  const due='c.followup_due_at<=now()';
  if(view==='queue'){
    clauses.push(filter==='all'?`(c.tag='hot' OR ${due})`:filter==='due'?due:"c.tag='hot'");
  }else if(filter!=='all') clauses.push('c.tag='+bind(filter));
  if(view==='crm') clauses.push("ct.phone ~ '[0-9]'");
  if(q){
    const pattern=bind(likePattern(q));
    const fields=['ct.name','ct.phone'];
    if(view!=='crm') fields.push('c.summary','c.lead_fields::text','c.channel_type','c.followup_note');
    const matches=fields.map(field=>field+' ILIKE '+pattern);
    if(/^[+()\d -]+$/.test(q)&&/\d/.test(q))
      matches.push(`regexp_replace(ct.phone,'[^0-9]','','g') LIKE ${bind('%'+q.replace(/\D/g,'')+'%')}`);
    if(view==='inbox') matches.push(`EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id=c.id AND m.body ILIKE ${pattern})`);
    clauses.push('('+matches.join(' OR ')+')');
  }
  const where=clauses.join(' AND ');
  const onlyUnread=unread==='true';
  const order=orders.get(sort) || (view==='queue'?
    'CASE WHEN '+due+' THEN c.followup_due_at END ASC NULLS LAST,c.last_message_at DESC':'c.last_message_at DESC');
  const base=' FROM conversations c JOIN contacts ct ON ct.id=c.contact_id';
  const select=view==='crm'?'SELECT c.id,ct.name,ct.phone'+base:
    view==='queue'?`SELECT c.id,ct.name,ct.phone,c.channel_type,c.tag,c.summary,c.lead_fields,
      c.followup_due_at,c.followup_note,c.last_message_at`+base:CONV_SELECT;
  const [items,counts]=await Promise.all([
    many(`${select} WHERE ${where}${onlyUnread?' AND c.unread':''}
      ORDER BY ${order},c.id DESC LIMIT $${params.length+1} OFFSET $${params.length+2}`,[...params,limit,(page-1)*limit]),
    one(`SELECT count(*)::int AS total,count(*) FILTER(WHERE c.unread)::int AS unread
      FROM conversations c JOIN contacts ct ON ct.id=c.contact_id WHERE ${where}`,params)
  ]);
  res.json({items,total:onlyUnread?counts.unread:counts.total,unread:counts.unread});
});

r.get('/conversations', async (req, res) => {
  const tag = req.query.tag || 'all';
  if (!['all','hot','new','warm','cold'].includes(tag)) return res.status(400).json({ error: 'Invalid lead status.' });
  const qText = searchText(req.query.q);
  const limit = pageSize(req.query.limit, 100);
  const memberId = assignedOnly(req) ? req.user.uid : null;
  const channel=searchText(req.query.channel);
  const {since,until,sort='priority'}=req.query;
  if (![since,until].every(v=>!v||(typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v)) ||
      !['priority','recent','oldest'].includes(sort)) return res.status(400).json({error:'Invalid lead filters.'});
  const key = filterKey(['leads',tag,qText,memberId,channel,since,until,sort]);
  const cursor = decodeCursor(req.query.cursor, key, true);
  const values = [req.businessId,memberId,tag === 'all' ? null : tag,qText ? likePattern(qText) : null,channel||null,since||null,until||null];
  const where = `c.business_id=$1 AND ($2::uuid IS NULL OR c.assigned_to=$2)
    AND ($3::text IS NULL OR c.tag=$3) AND ($5::text IS NULL OR c.channel_type=$5)
    AND ($6::timestamptz IS NULL OR c.created_at >= $6) AND ($7::timestamptz IS NULL OR c.created_at < $7)
    AND ($4::text IS NULL OR ct.name ILIKE $4 ESCAPE E'\\\\' OR ct.phone ILIKE $4 ESCAPE E'\\\\'
      OR c.summary ILIKE $4 ESCAPE E'\\\\' OR c.lead_fields::text ILIKE $4 ESCAPE E'\\\\')`;
  const pageValues = [...values];
  let pageWhere = where;
  const rank=sort==='priority'?LEAD_RANK:'(0::int)';
  const direction=sort==='oldest'?'ASC':'DESC';
  if (cursor) {
    pageValues.push(cursor.rank,cursor.at,cursor.id);
    pageWhere += ` AND (${rank}>$8 OR (${rank}=$8 AND
      (c.last_message_at,c.id)${sort==='oldest'?'>':'<'}($9::timestamptz,$10::uuid)))`;
  }
  pageValues.push(limit+1);
  const [rows, totalRow, grouped] = await Promise.all([
    many(`${CONV_SELECT} WHERE ${pageWhere} ORDER BY ${rank},c.last_message_at ${direction},c.id ${direction}
      LIMIT $${pageValues.length}`, pageValues),
    one(`SELECT count(*)::int AS n FROM conversations c JOIN contacts ct ON ct.id=c.contact_id
      WHERE ${where}`, values),
    many(`SELECT tag,count(*)::int AS n FROM conversations c
      WHERE c.business_id=$1 AND ($2::uuid IS NULL OR c.assigned_to=$2) GROUP BY tag`, [req.businessId,memberId]),
  ]);
  const items = rows.slice(0,limit);
  const last = items.at(-1);
  const counts = { all:0,hot:0,new:0,warm:0,cold:0 };
  for (const row of grouped) { counts[row.tag]=row.n; counts.all+=row.n; }
  res.json({ items, total:totalRow.n, counts, nextCursor:rows.length>limit
    ? encodeCursor({ at:last.cursor_at,id:last.id,rank:sort==='priority'?last.sort_rank:0,filter:key }) : null });
});

r.get('/conversations/:id', async (req, res) => {
  const conv = await one(`${CONV_SELECT} WHERE c.id = $1 AND c.business_id = $2${conversationScope(req)}`,
    assignedOnly(req) ? [req.params.id,req.businessId,req.user.uid] : [req.params.id,req.businessId]);
  if (!conv) return res.sendStatus(404);
  const messages = await many(`SELECT id, sender, body, status, error, media, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at`, [conv.id]);
  res.json({ ...conv, messages });
});

r.post('/conversations/:id/read', async (req, res) => {
  const conv = await scopedConversation(req, req.params.id);
  if (!conv) return res.sendStatus(404);
  const changed = await one('UPDATE conversations SET unread=false WHERE id=$1 AND business_id=$2 AND unread=true RETURNING id', [conv.id, req.businessId]);
  if (changed) publish(req.businessId, 'conversation', { conversationId: conv.id });
  res.sendStatus(204);
});

import {
  updateConversationSchema, sendMessageSchema, updatePositiveCustomerSchema,
  callLogsSchema, createCallLogSchema, updateCallLogSchema,
} from '../middleware/validator.js';

/** Owner types a reply (AI is paused for this chat). */
r.post('/conversations/:id/messages', validate(sendMessageSchema), async (req, res) => {
  const conv = await one(`SELECT c.*, ct.external_id FROM conversations c JOIN contacts ct ON ct.id = c.contact_id
    WHERE c.id = $1 AND c.business_id = $2${conversationScope(req)}`,
  assignedOnly(req) ? [req.params.id,req.businessId,req.user.uid] : [req.params.id,req.businessId]);
  if (!conv) return res.sendStatus(404);
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Message is empty' });
  if (['whatsapp', 'instagram', 'messenger'].includes(conv.channel_type) && conv.last_customer_at && Date.now() - new Date(conv.last_customer_at) > 24 * 3600e3) {
    return res.status(409).json({ error: 'The 24-hour window has closed. Only an approved template can be sent now.' });
  }
  await q('UPDATE conversations SET ai_enabled=false,automation_version=automation_version+1 WHERE id=$1',[conv.id]);
  let delivery;
  try { delivery = await deliver(null, conv, text); }
  catch (error) { delivery = { status:'failed', error:failureInfo(error).reason }; }
  const msg = await saveMessage(conv.id, 'owner', text, null, delivery);
  publish(req.businessId, 'message', { conversationId: conv.id, message: msg });
  publish(req.businessId, 'conversation', { conversationId: conv.id });
  if (delivery.status === 'failed') return res.status(502).json({ error: delivery.error });
  res.json(msg);
});

r.get('/conversations/:id/calls', validate(callLogsSchema), async (req, res) => {
  const conversation = await scopedConversation(req, req.params.id);
  if (!conversation) return res.sendStatus(404);
  const rows = await many(`SELECT l.id, l.conversation_id, l.phone, l.via, l.status, l.duration_seconds,
      l.started_at, l.ended_at, l.caller_name, l.initiated_by
    FROM call_logs l
    WHERE l.business_id=$1 AND l.conversation_id=$2
    ORDER BY l.started_at DESC, l.id DESC LIMIT 50 OFFSET $3`, [req.businessId, conversation.id, req.query.offset]);
  res.json(rows);
});

r.post('/conversations/:id/calls', validate(createCallLogSchema), async (req, res) => {
  const conversation = await one(`SELECT c.id, ct.phone FROM conversations c
    JOIN contacts ct ON ct.id=c.contact_id WHERE c.id=$1 AND c.business_id=$2${conversationScope(req)}`,
  assignedOnly(req) ? [req.params.id,req.businessId,req.user.uid] : [req.params.id,req.businessId]);
  if (!conversation) return res.sendStatus(404);
  const digits = String(conversation.phone || '').replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return res.status(400).json({ error: 'This lead does not have a callable phone number' });
  const caller = await one(`SELECT u.name, COALESCE(
    CASE WHEN u.role='owner' THEN NULLIF(b.owner_phone,'') END, NULLIF(u.phone,'')) AS phone
    FROM users u JOIN businesses b ON b.id=u.business_id
    WHERE u.id=$1 AND u.business_id=$2`, [req.user.uid, req.businessId]);
  if (!caller) return res.sendStatus(403);
  const provider = req.body.via === 'auto' && callingReady();
  if (provider && (!e164(caller.phone) || !e164(conversation.phone))) {
    return res.status(400).json({ error: 'Add a valid phone number to your team profile before using click-to-call' });
  }
  const via = req.body.via === 'auto' ? (provider ? 'twilio' : 'whatsapp') : req.body.via;
  const call = await one(`INSERT INTO call_logs
      (business_id, conversation_id, initiated_by, caller_name, phone, via)
    VALUES ($1,$2,$3,$4,$5,$6)
    RETURNING id, conversation_id, phone, via, status, duration_seconds, started_at, ended_at, caller_name, initiated_by`,
  [req.businessId, conversation.id, req.user.uid, caller.name, conversation.phone, via]);
  if (provider) {
    try {
      const sid = await placeOwnerFirstCall({ callId: call.id, ownerPhone: caller.phone, customerPhone: conversation.phone });
      await q('UPDATE call_logs SET provider_sid=$2 WHERE id=$1', [call.id, sid]);
    } catch (error) {
      await q("UPDATE call_logs SET status='no_answer', ended_at=now(), updated_at=now() WHERE id=$1", [call.id]);
      publish(req.businessId, 'call-log', { conversationId: conversation.id, callId: call.id });
      return res.status(502).json({ error: `Call provider could not start the call: ${error.message}` });
    }
  }
  logAudit(req, { action: 'start_call', entityType: 'conversation', entityId: conversation.id, details: { callId: call.id, via: call.via } });
  publish(req.businessId, 'call-log', { conversationId: conversation.id, callId: call.id });
  res.status(201).json({ ...call, handoff: provider ? 'provider' : via });
});

r.patch('/calls/:id', validate(updateCallLogSchema), async (req, res) => {
  const { status, duration_seconds } = req.body;
  const call = await one(`UPDATE call_logs SET status=$3,
      duration_seconds=$4, ended_at=now(), updated_at=now()
    WHERE id=$1 AND business_id=$2 AND via<>'twilio'
      AND ($5::uuid IS NULL OR EXISTS (
        SELECT 1 FROM conversations c WHERE c.id=call_logs.conversation_id AND c.assigned_to=$5
      ))
    RETURNING id, conversation_id, phone, via, status, duration_seconds, started_at, ended_at, caller_name, initiated_by`,
  [req.params.id, req.businessId, status, status === 'connected' ? duration_seconds : null, assignedOnly(req) ? req.user.uid : null]);
  if (!call) return res.sendStatus(404);
  logAudit(req, { action: 'update_call_log', entityType: 'call_log', entityId: call.id, details: { status, duration_seconds: call.duration_seconds } });
  publish(req.businessId, 'call-log', { conversationId: call.conversation_id, callId: call.id });
  res.json(call);
});

r.patch('/conversations/:id', validate(updateConversationSchema), async (req, res) => {
  const { ai_enabled, tag, assigned_to } = req.body || {};
  if (assigned_to !== undefined && !['owner','manager'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Only the owner or a manager can assign leads.' });
  }
  if (assigned_to) {
    const member = await one(`SELECT id FROM users WHERE id=$1 AND business_id=$2 AND account_status='active'`,
    [assigned_to,req.businessId]);
    if (!member) return res.status(400).json({ error: 'Choose an active team member in this business.' });
  }
  const updates = [];
  const vals = [req.params.id, req.businessId];

  if (ai_enabled===true) {
    const current=await one('SELECT crm_state FROM conversations WHERE id=$1 AND business_id=$2',[req.params.id,req.businessId]);
    if (['booked','lost','opted_out'].includes(current?.crm_state?.stage)) return res.status(409).json({error:'Reopen this lead in the CRM before resuming AI.'});
  }
  if (typeof ai_enabled === 'boolean') {
    vals.push(ai_enabled);
    updates.push(`ai_enabled = $${vals.length}, automation_version = automation_version + 1`);
  }
  if (typeof tag === 'string') {
    vals.push(tag);
    updates.push(`tag = $${vals.length}`);
  }
  if (assigned_to !== undefined) {
    vals.push(assigned_to);
    updates.push(`assigned_to=$${vals.length}`);
  }

  if (!updates.length) return res.status(400).json({ error: 'No fields to update' });

  let scope = '';
  if (assignedOnly(req)) {
    vals.push(req.user.uid);
    scope = `AND assigned_to=$${vals.length}`;
  }
  const conv = await one(
    `UPDATE conversations SET ${updates.join(', ')} WHERE id = $1 AND business_id = $2
      ${scope}
      RETURNING *`,
    vals
  );
  if (!conv) return res.sendStatus(404);
  if (assigned_to !== undefined) {
    await q('UPDATE positive_customer_signals SET assigned_to=$3,updated_at=now() WHERE business_id=$1 AND conversation_id=$2',
      [req.businessId,conv.id,assigned_to]);
  }
  if (typeof ai_enabled === 'boolean') {
    const m = await saveMessage(conv.id, 'system', ai_enabled ? 'AI agent took the chat back' : 'You took over this chat. AI is paused.');
    publish(req.businessId, 'message', { conversationId: conv.id, message: m });
  }
  logAudit(req, { action: 'update_conversation', entityType: 'conversation', entityId: conv.id, details: { ai_enabled, tag } });
  await enqueueCrmSync(req.businessId,conv.id,'tag_updated');
  publish(req.businessId,'conversation',{conversationId:conv.id});
  res.json(conv);
});

r.patch('/conversations/:id/follow-up', async (req,res) => {
  const due=req.body?.due_at;
  const note=req.body?.note;
  if (due !== null && (typeof due !== 'string' ||
    !/^20\d\d-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(due) ||
    !Number.isFinite(Date.parse(due)))) return res.status(400).json({error:'Choose a valid follow-up date and time, or clear it.'});
  if (note !== undefined && (typeof note !== 'string' || note.length>500)) return res.status(400).json({error:'Follow-up note must be under 500 characters.'});
  const values=[req.params.id,req.businessId,due,note?.trim() || '',assignedOnly(req) ? req.user.uid : null];
  const row=await one(`UPDATE conversations SET followup_due_at=$3,followup_note=$4,
    followup_reminded_at=NULL WHERE id=$1 AND business_id=$2
      AND ($5::uuid IS NULL OR assigned_to=$5)
    RETURNING id,followup_due_at,followup_note,followup_reminded_at`,values);
  if (!row) return res.sendStatus(404);
  logAudit(req,{action:due ? 'schedule_followup':'complete_followup',entityType:'conversation',entityId:row.id});
  publish(req.businessId,'conversation',{conversationId:row.id});
  res.json(row);
});

// ---------- Positive Customers ----------
r.get('/positive-customers/count', async (req, res) => {
  const result = await one(`SELECT count(*)::int AS count FROM positive_customer_signals
    WHERE business_id=$1 AND status='new' AND ($2::uuid IS NULL OR assigned_to=$2)`,
  [req.businessId,assignedOnly(req) ? req.user.uid : null]);
  res.json({ count: result.count });
});

r.get('/positive-customers', async (req, res) => {
  const theme = req.query.theme || 'all';
  const status = req.query.status || 'all';
  const scoreFilter = req.query.score || 'all';
  if (typeof theme !== 'string' || (theme !== 'all' && !/^[a-z0-9][a-z0-9-]{0,59}$/.test(theme)) ||
    !['all','new','done','booked','not_interested'].includes(status) || !['all','positive'].includes(scoreFilter)) {
    return res.status(400).json({ error: 'Invalid positive customer filter.' });
  }
  const qText = searchText(req.query.q);
  const limit = pageSize(req.query.limit, 25, 100);
  const memberId = assignedOnly(req) ? req.user.uid : null;
  const business = await one('SELECT settings FROM businesses WHERE id=$1', [req.businessId]);
  const threshold = settingsOf(business).positive_customers.positive_score_threshold;
  const key = filterKey(['positive-customers',theme,status,scoreFilter,qText,memberId,threshold]);
  const cursor = decodeCursor(req.query.cursor, key);
  const cte = `WITH theme_scores AS (
      SELECT conversation_id,theme_id,max(score) AS theme_score FROM positive_customer_signals
      WHERE business_id=$1 GROUP BY conversation_id,theme_id
    ), scores AS (
      SELECT conversation_id,sum(theme_score)::int AS total_score FROM theme_scores GROUP BY conversation_id
    )`;
  const from = `FROM positive_customer_signals s
    JOIN conversations c ON c.id=s.conversation_id AND c.business_id=s.business_id
    JOIN contacts ct ON ct.id=c.contact_id
    JOIN scores sc ON sc.conversation_id=s.conversation_id`;
  const scope = `s.business_id=$1 AND ($2::uuid IS NULL OR (s.assigned_to=$2 AND c.assigned_to=$2))`;
  const where = `${scope} AND ($3::text IS NULL OR s.theme_id=$3)
    AND ($4::text IS NULL OR s.status=$4)
    AND ($5::boolean=false OR sc.total_score >= $6)
    AND ($7::text IS NULL OR ct.name ILIKE $7 ESCAPE E'\\\\' OR ct.phone ILIKE $7 ESCAPE E'\\\\'
      OR s.reason ILIKE $7 ESCAPE E'\\\\' OR s.trigger_message ILIKE $7 ESCAPE E'\\\\'
      OR s.theme_name ILIKE $7 ESCAPE E'\\\\')`;
  const values = [req.businessId,memberId,theme === 'all' ? null : theme,
    status === 'all' ? null : status,scoreFilter === 'positive',threshold,qText ? likePattern(qText) : null];
  const pageValues = [...values];
  let pageWhere = where;
  if (cursor) {
    pageValues.push(cursor.at,cursor.id);
    pageWhere += ` AND (s.detected_at,s.id)<($8::timestamptz,$9::uuid)`;
  }
  pageValues.push(limit+1);
  const [rows,totalRow,groups] = await Promise.all([
    many(`${cte} SELECT s.id,s.conversation_id,s.theme_id,s.theme_name,s.reason,s.confidence,
      s.trigger_message,s.score,sc.total_score,s.status,s.assigned_to,u.name AS assigned_name,
      s.detected_at,to_char(s.detected_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at,
      c.channel_type AS channel,c.summary,c.last_message_at,c.followup_due_at,ct.name,ct.phone ${from}
      LEFT JOIN users u ON u.id=s.assigned_to AND u.business_id=s.business_id
      WHERE ${pageWhere} ORDER BY s.detected_at DESC,s.id DESC LIMIT $${pageValues.length}`,pageValues),
    one(`${cte} SELECT count(*)::int AS n ${from} WHERE ${where}`,values),
    many(`${cte} SELECT s.status,s.theme_id,count(*)::int AS n,
      count(*) FILTER (WHERE sc.total_score >= $3)::int AS positive_n
      ${from} WHERE ${scope} GROUP BY s.status,s.theme_id`,
    [req.businessId,memberId,threshold]),
  ]);
  const items = rows.slice(0,limit);
  const last = items.at(-1);
  const counts = { all:0,new:0,positive:0,themes:{} };
  for (const group of groups) {
    counts.all+=group.n;
    if (group.status === 'new') counts.new+=group.n;
    counts.positive+=group.positive_n;
    counts.themes[group.theme_id]=(counts.themes[group.theme_id] || 0)+group.n;
  }
  res.json({ items,total:totalRow.n,counts,nextCursor:rows.length>limit
    ? encodeCursor({ at:last.cursor_at,id:last.id,filter:key }) : null });
});

r.patch('/positive-customers/:id', validate(updatePositiveCustomerSchema), async (req, res) => {
  const { status, theme_id, assigned_to } = req.body;
  if ((theme_id !== undefined || assigned_to !== undefined) && !['owner','manager'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Only the owner or a manager can change intent routing.' });
  }
  const current = await one(`SELECT id, conversation_id, trigger_message_id, theme_id, score, theme_points FROM positive_customer_signals
    WHERE id=$1 AND business_id=$2 AND ($3::uuid IS NULL OR assigned_to=$3)`,
  [req.params.id,req.businessId,assignedOnly(req) ? req.user.uid : null]);
  if (!current) return res.sendStatus(404);

  const updates = [];
  const values = [req.params.id, req.businessId];
  if (status !== undefined) {
    values.push(status);
    updates.push(`status=$${values.length}`);
  }
  if (theme_id !== undefined) {
    const business = await one('SELECT settings FROM businesses WHERE id=$1', [req.businessId]);
    const theme = settingsOf(business).positive_customers.themes.find(item => item.id === theme_id && item.enabled);
    if (!theme) return res.status(400).json({ error: 'Choose an enabled theme' });
    const previousTheme = settingsOf(business).positive_customers.themes.find(item => item.id === current.theme_id);
    const duplicate = await one(`SELECT 1 FROM positive_customer_signals
      WHERE business_id=$1 AND conversation_id=$2 AND trigger_message_id=$3 AND theme_id=$4 AND id<>$5`,
    [req.businessId, current.conversation_id, current.trigger_message_id, theme_id, current.id]);
    if (duplicate) return res.status(409).json({ error: 'This message already has an entry in that theme' });
    values.push(theme.id, theme.name, current.theme_points || previousTheme?.points || 0, theme.points);
    updates.push(`theme_id=$${values.length - 3}`, `theme_name=$${values.length - 2}`,
      `score=GREATEST(0,score-$${values.length - 1}+$${values.length})`, `theme_points=$${values.length}`);
  }
  if (assigned_to !== undefined) {
    if (assigned_to !== null) {
      const member = await one(`SELECT id FROM users WHERE id=$1 AND business_id=$2 AND account_status='active'`,
      [assigned_to,req.businessId]);
      if (!member) return res.status(400).json({ error: 'Choose an active team member in this business' });
    }
    values.push(assigned_to);
    updates.push(`assigned_to=$${values.length}`);
  }
  updates.push('updated_at=now()');
  const signal = await one(`UPDATE positive_customer_signals SET ${updates.join(', ')}
    WHERE id=$1 AND business_id=$2
      AND ($${values.length + 1}::uuid IS NULL OR assigned_to=$${values.length + 1})
    RETURNING id, conversation_id, theme_id, theme_name, score, status, assigned_to`,
  [...values,assignedOnly(req) ? req.user.uid : null]);
  if (!signal) return res.sendStatus(404);
  if (signal.status==='booked') {
    await q("UPDATE conversations SET reminder_steps='{}',sales_due_at=NULL WHERE id=$1 AND business_id=$2",
      [signal.conversation_id,req.businessId]);
  }
  if (assigned_to !== undefined) {
    await q('UPDATE conversations SET assigned_to=$3 WHERE id=$1 AND business_id=$2',
      [current.conversation_id,req.businessId,assigned_to]);
  }
  logAudit(req, { action: 'update_positive_customer', entityType: 'positive_customer', entityId: signal.id, details: { status, theme_id, assigned_to } });
  publish(req.businessId, 'positive-customer', { conversationId: signal.conversation_id, updated: true });
  res.json(signal);
});

/** Sample / test chats only: type as the customer to see the AI reply (real chats come from Meta). */
r.post('/conversations/:id/customer', async (req, res) => {
  const conv = await one(`SELECT c.*, ct.external_id, ct.name, ct.phone FROM conversations c JOIN contacts ct ON ct.id = c.contact_id
    WHERE c.id = $1 AND c.business_id = $2${conversationScope(req)}`,
  assignedOnly(req) ? [req.params.id,req.businessId,req.user.uid] : [req.params.id,req.businessId]);
  if (!conv) return res.sendStatus(404);
  if (!/^(sample|test)-/.test(conv.external_id)) return res.status(403).json({ error: 'Only sample or test chats can be simulated' });
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Message is empty' });
  const out = await handleInbound({ channel: { business_id: req.businessId, type: conv.channel_type, status: 'test' }, externalId: conv.external_id, name: conv.name, phone: conv.phone, text });
  res.json({ reply: out?.reply || null });
});

/** "Test karo" — chat with your own agent from the dashboard before connecting anything. */
r.post('/test-chat', requireOwnerOrManager, async (req, res) => {
  const channel = await one(`SELECT * FROM channels WHERE business_id = $1 AND type = 'website'`, [req.businessId]);
  const text = String(req.body?.text || '').trim();
  if (!text || text.length > 2000) return res.status(400).json({ error: 'Enter a message between 1 and 2000 characters.' });
  if (!channel) return res.status(409).json({ error: 'Website channel is missing.' });
  const out = await handleInbound({ channel: { ...channel, status: 'test' }, externalId: `test-${req.user.uid}`, text });
  res.json(out);
});

// ---------- Knowledge ----------
// `structured` = the sections the owner fills (products, FAQs, offers…); `content` = the text the AI reads,
// compiled from those sections by the dashboard so both always match.
r.get('/knowledge', requireOwnerOrManager, async (req, res) => {
  res.json(await one(`SELECT content, structured, updated_at FROM knowledge_base WHERE business_id = $1`, [req.businessId]) || { content: '', structured: {} });
});
r.put('/knowledge', requireOwner, async (req, res) => {
  const row = await one(
    `INSERT INTO knowledge_base (business_id, content, structured, updated_at) VALUES ($1,$2,$3,now())
     ON CONFLICT (business_id) DO UPDATE SET content = EXCLUDED.content, structured = EXCLUDED.structured, updated_at = now()
     RETURNING content, structured, updated_at`,
    [req.businessId, String(req.body?.content || ''), req.body?.structured || {}]);
  res.json(row);
});

// ---------- Notifications ----------
r.get('/notifications', async (req, res) => {
  if (assignedOnly(req)) return res.json([]);
  res.json(await many(`SELECT * FROM notifications WHERE business_id = $1 ORDER BY created_at DESC LIMIT 50`, [req.businessId]));
});
r.post('/notifications/read', async (req, res) => {
  if (assignedOnly(req)) return res.sendStatus(204);
  await q(`UPDATE notifications SET read = true WHERE business_id = $1`, [req.businessId]);
  res.sendStatus(204);
});

// ---------- CRM delivery status ----------
r.get('/integrations/deliveries', requireOwner, async (req,res) => {
  const page=pageSize(req.query.page,1,Math.floor(Number.MAX_SAFE_INTEGER/30));
  const rows = await many(`SELECT d.id,d.conversation_id,d.status,d.attempts,d.last_error,d.response_status,d.remote_lead_id,
    d.created_at,d.delivered_at,ct.name,ct.phone FROM crm_deliveries d
    JOIN conversations c ON c.id=d.conversation_id JOIN contacts ct ON ct.id=c.contact_id
    WHERE d.business_id=$1 AND (NOT $2::boolean OR d.status='failed')
    ORDER BY d.created_at DESC,d.id DESC LIMIT 30 OFFSET $3`,[req.businessId,req.query.failed==='true',(page-1)*30]);
  res.json(rows);
});
r.post('/integrations/deliveries/:id/retry', requireOwner, async (req,res) => {
  const current=await loadConnection(req.businessId);
  const existing=await one('SELECT connection_version FROM crm_deliveries WHERE id=$1 AND business_id=$2',[req.params.id,req.businessId]);
  if(existing && existing.connection_version!==current.version) return res.status(409).json({error:'Connector settings changed. Send this lead to CRM again using the saved connection.'});
  const job = await one(`UPDATE crm_deliveries SET status='pending',attempts=0,next_attempt_at=now(),last_error=NULL
    WHERE id=$1 AND business_id=$2 AND status='failed' RETURNING id`,[req.params.id,req.businessId]);
  if (!job) return res.status(404).json({ error: 'Failed delivery not found' });
  res.json(job);
});
r.post('/integrations/sync/:id', requireOwner, async (req,res) => {
  const conv = await one(`SELECT c.id,ct.phone,b.settings FROM conversations c JOIN contacts ct ON ct.id=c.contact_id
    JOIN businesses b ON b.id=c.business_id WHERE c.id=$1 AND c.business_id=$2`,[req.params.id,req.businessId]);
  if (!conv) return res.sendStatus(404);
  if (!conv.phone) return res.status(400).json({ error: 'Collect a phone number before sending this lead.' });
  const connection=await loadConnection(req.businessId);
  if (!connection.config.enabled || !connectionTarget(connection.config)) return res.status(400).json({ error: 'Save an enabled CRM connector first.' });
  const id = await enqueueCrmSync(req.businessId,conv.id,'manual_sync');
  res.status(202).json({ id, message: id ? 'Lead queued for CRM delivery' : 'These details are already queued or synced. Retry a failed delivery below.' });
});

// ---------- Channels ----------
r.get('/channels', requireOwnerOrManager, async (req, res) => {
  const rows = await many(`SELECT id,type,status,display_name,page_id,phone_number_id,waba_id,ig_user_id,
    meta,created_at,token_expires_at,data_access_expires_at,health_checked_at,last_success_at,
    last_error_at,last_error_code,last_error_reason,granted_permissions,
    access_token IS NOT NULL AS has_token,
    (SELECT count(*)::int FROM conversations c JOIN messages m ON m.conversation_id=c.id
      WHERE c.business_id=channels.business_id AND c.channel_type=channels.type
        AND m.status='failed' AND m.created_at>now()-interval '30 days') AS failed_messages
    FROM channels WHERE business_id=$1 ORDER BY type`,[req.businessId]);
  res.json(rows.map(row => ({ ...row, health:channelHealth(row) })));
});

r.get('/channels/operations', requireOwner, async (req,res) => {
  const [jobs,messages] = await Promise.all([
    many(`SELECT id,source_type,attempts,last_error,created_at,body<>'{}'::jsonb AS replayable
      FROM inbound_jobs WHERE business_id=$1 AND status='failed' ORDER BY created_at DESC LIMIT 50`,[req.businessId]),
    many(`SELECT m.id,m.conversation_id,m.sender,m.error,m.created_at,c.channel_type,ct.name
      FROM messages m JOIN conversations c ON c.id=m.conversation_id JOIN contacts ct ON ct.id=c.contact_id
      WHERE c.business_id=$1 AND m.status='failed' AND m.created_at>now()-interval '30 days'
      ORDER BY m.created_at DESC,m.id DESC LIMIT 50`,[req.businessId]),
  ]);
  res.json({ jobs,messages });
});

r.post('/channels/inbound/:id/replay', requireOwner, async (req,res) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) return res.status(400).json({ error:'Invalid job ID.' });
  const job = await one(`UPDATE inbound_jobs SET status='pending',attempts=0,next_attempt_at=now(),
    locked_at=NULL,last_error=NULL WHERE id=$1 AND business_id=$2 AND status='failed'
      AND body<>'{}'::jsonb RETURNING id,status`,[req.params.id,req.businessId]);
  if (!job) return res.status(404).json({ error:'Replayable failed job not found.' });
  logAudit(req,{ action:'replay_inbound_job',entityType:'inbound_job',entityId:job.id });
  res.status(202).json(job);
});

r.post('/channels/:type/check', requireOwner, async (req,res) => {
  if (!['whatsapp','instagram','messenger','leadform'].includes(req.params.type)) return res.status(400).json({ error:'Choose a Meta channel.' });
  const channel = await one('SELECT id,access_token,last_error_code,last_error_reason FROM channels WHERE business_id=$1 AND type=$2 AND status=$3',
    [req.businessId,req.params.type,'connected']);
  if (!channel) return res.sendStatus(404);
  if (!channel.access_token) return res.status(409).json({ error:'Reconnect this channel to add a token.' });
  if (!config.meta.appId || !config.meta.appSecret) return res.status(503).json({ error:'Meta app credentials are not configured.' });
  try {
    const inspected = await meta.inspectToken(channel.access_token);
    const valid = inspected.is_valid === true && (!inspected.app_id || String(inspected.app_id)===String(config.meta.appId));
    const expires = seconds => Number(seconds)>0 ? new Date(Number(seconds)*1000) : null;
    // Token validity alone cannot prove a channel-specific delivery permission is granted.
    const info = valid ? channel.last_error_code === 'permission_denied'
      ? { code:'permission_denied',reason:channel.last_error_reason } : null
      : failureInfo({ meta:{ code:190 } });
    await q(`UPDATE channels SET health_checked_at=now(),token_expires_at=$2,data_access_expires_at=$3,
      granted_permissions=$4,last_error_at=CASE WHEN $5 THEN NULL ELSE COALESCE(last_error_at,now()) END,
      last_error_code=$6,last_error_reason=$7 WHERE id=$1`,
    [channel.id,expires(inspected.expires_at),expires(inspected.data_access_expires_at),
      Array.isArray(inspected.scopes) ? inspected.scopes.filter(scope=>typeof scope==='string').slice(0,100) : [],
      valid && !info,info?.code || null,info?.reason || null]);
    res.json({ valid,token_expires_at:expires(inspected.expires_at),
      data_access_expires_at:expires(inspected.data_access_expires_at),permissions:inspected.scopes || [] });
  } catch (error) {
    const info = failureInfo(error);
    await q(`UPDATE channels SET health_checked_at=now(),last_error_at=now(),last_error_code=$2,
      last_error_reason=$3 WHERE id=$1`,[channel.id,info.code==='delivery_failed'?'check_failed':info.code,
      info.code==='delivery_failed'?'Could not verify token. Retry the health check.':info.reason]);
    res.status(502).json({ error:'Token check failed. See channel health for details.' });
  }
});

/**
 * WhatsApp — Embedded Signup.
 * The browser runs FB.login({config_id}) → the owner logs into THEIR Facebook, picks/creates
 * a WhatsApp Business Account, enters the phone number and the OTP. We only receive a code + ids.
 */
import { encryptToken } from '../services/crypto.js';

r.post('/channels/whatsapp/connect', requireOwner, async (req, res) => {
  const { code, waba_id, phone_number_id } = req.body || {};
  if (!code || !waba_id || !phone_number_id) return res.status(400).json({ error: 'code, waba_id and phone_number_id are required' });
  try {
    const token = await meta.exchangeCode(code);
    const info = await meta.setupWhatsAppNumber({ token, wabaId: waba_id, phoneNumberId: phone_number_id });
    const encryptedToken = encryptToken(token);
    const ch = await one(
      `INSERT INTO channels (business_id, type, status, display_name, waba_id, phone_number_id, access_token, meta)
       VALUES ($1,'whatsapp','connected',$2,$3,$4,$5,$6)
       ON CONFLICT (business_id, type) DO UPDATE SET status='connected', display_name=EXCLUDED.display_name, waba_id=EXCLUDED.waba_id,
         phone_number_id=EXCLUDED.phone_number_id, access_token=EXCLUDED.access_token, meta=EXCLUDED.meta,
         token_expires_at=NULL,data_access_expires_at=NULL,health_checked_at=NULL,last_error_at=NULL,
         last_error_code=NULL,last_error_reason=NULL,granted_permissions='{}'
       RETURNING id, type, status, display_name`,
      [req.businessId, info.display_phone_number, waba_id, phone_number_id, encryptedToken, { verified_name: info.verified_name, quality: info.quality_rating }]);
    res.json(ch);
  } catch (e) {
    res.status(502).json({ error: 'WhatsApp could not be connected: ' + e.message });
  }
});

/** Step 1 for Instagram / Messenger / Lead Ads: Facebook Login gives a user token → list their Pages. */
r.post('/channels/pages', requireOwner, async (req, res) => {
  try {
    const long = await meta.longLivedUserToken(req.body?.userAccessToken);
    const pages = await meta.listPages(long);
    res.json(pages.map(p => ({ id: p.id, name: p.name, instagram: p.instagram_business_account || null })));
    // Page tokens are fetched again in step 2 so they never travel to the browser.
    pendingTokens.set(req.businessId, { long, at: Date.now() });
  } catch (e) {
    res.status(502).json({ error: 'Could not load Facebook pages: ' + e.message });
  }
});
const pendingTokens = new Map();

/** Step 2: owner picks the Page; we subscribe it and save Messenger / Instagram / Lead Ads channels. */
r.post('/channels/pages/connect', requireOwner, async (req, res) => {
  const { pageId, types = ['messenger', 'instagram', 'leadform'] } = req.body || {};
  const pending = pendingTokens.get(req.businessId);
  if (!Array.isArray(types) || !types.length || types.some(t => !['messenger','instagram','leadform'].includes(t))) return res.status(400).json({ error: 'Choose valid page channels' });
  if (!pending || Date.now()-pending.at > 10*60e3) return res.status(400).json({ error: 'Log in with Facebook first' });
  try {
    const page = (await meta.listPages(pending.long)).find(p => p.id === pageId);
    if (!page) return res.status(404).json({ error: 'Page not found' });
    await meta.subscribePage(page);
    const saved = [];
    for (const type of types) {
      if (type === 'instagram' && !page.instagram_business_account) continue;
      const display = type === 'instagram' ? '@' + page.instagram_business_account.username : page.name;
      const encryptedToken = encryptToken(page.access_token);
      saved.push(await one(
        `INSERT INTO channels (business_id, type, status, display_name, page_id, ig_user_id, access_token)
         VALUES ($1,$2,'connected',$3,$4,$5,$6)
         ON CONFLICT (business_id, type) DO UPDATE SET status='connected', display_name=EXCLUDED.display_name, page_id=EXCLUDED.page_id,
           ig_user_id=EXCLUDED.ig_user_id, access_token=EXCLUDED.access_token,
           token_expires_at=NULL,data_access_expires_at=NULL,health_checked_at=NULL,last_error_at=NULL,
           last_error_code=NULL,last_error_reason=NULL,granted_permissions='{}'
         RETURNING id, type, status, display_name`,
        [req.businessId, type, display, page.id, page.instagram_business_account?.id || null, encryptedToken]));
    }
    pendingTokens.delete(req.businessId);
    res.json(saved);
  } catch (e) {
    res.status(502).json({ error: 'Page could not be connected: ' + e.message });
  }
});

r.post('/channels/website/connect', requireOwner, async (req,res) => {
  const channel = await one(`INSERT INTO channels (business_id,type,status,display_name) VALUES ($1,'website','connected','Website chat') ON CONFLICT (business_id,type) DO UPDATE SET status='connected' RETURNING id,type,status`,[req.businessId]);
  res.json(channel);
});

r.delete('/channels/:type', requireOwner, async (req, res) => {
  await q(`UPDATE channels SET status = 'disconnected', access_token = NULL WHERE business_id = $1 AND type = $2`, [req.businessId, req.params.type]);
  res.sendStatus(204);
});

export default r;
