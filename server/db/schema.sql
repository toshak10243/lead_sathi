-- LeadSathi — PostgreSQL schema
-- Run: psql "$DATABASE_URL" -f db/schema.sql

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- One row per client business (solar installer, builder, clinic …)
CREATE TABLE IF NOT EXISTS businesses (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  industry        text NOT NULL DEFAULT 'solar',
  city            text,
  owner_name      text,
  owner_phone     text,                     -- alerts go here (WhatsApp / SMS)
  owner_email     text,
  widget_key      text UNIQUE NOT NULL DEFAULT encode(gen_random_bytes(12), 'hex'),
  office_hours    jsonb NOT NULL DEFAULT '{"start":"10:00","end":"19:00","closed":["sun"]}',
  ai_tone         text NOT NULL DEFAULT 'friendly',
  plan            text NOT NULL DEFAULT 'pilot',
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Dashboard logins (business owner + their staff, and DigiInk admins)
CREATE TABLE IF NOT EXISTS users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid REFERENCES businesses(id) ON DELETE CASCADE,
  name            text NOT NULL,
  email           text UNIQUE NOT NULL,
  password_hash   text NOT NULL,
  role            text NOT NULL DEFAULT 'owner',   -- owner | staff | digiink_admin
  created_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS joining_date date;
ALTER TABLE users ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active';
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version int NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS monthly_salary numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS monthly_incentive numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS monthly_deductions numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS invite_token_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS invite_expires_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS invite_accepted boolean NOT NULL DEFAULT true;
-- Existing accounts stay usable; new accounts explicitly start unverified.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz DEFAULT now();
CREATE TABLE IF NOT EXISTS auth_tokens (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('verify_email','reset_password')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind)
);
CREATE INDEX IF NOT EXISTS auth_tokens_expiry_idx ON auth_tokens(expires_at);
UPDATE users SET role = 'sales_executive' WHERE role = 'staff';
CREATE UNIQUE INDEX IF NOT EXISTS users_invite_token_hash_idx
  ON users(invite_token_hash) WHERE invite_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS users_business_status_idx ON users(business_id, account_status, role);

CREATE TABLE IF NOT EXISTS salary_payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pay_month       date NOT NULL CHECK (extract(day FROM pay_month) = 1),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid')),
  payment_date    date,
  payment_mode    text NOT NULL DEFAULT '',
  notes           text NOT NULL DEFAULT '',
  updated_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, user_id, pay_month)
);
CREATE INDEX IF NOT EXISTS salary_payments_month_idx ON salary_payments(business_id, pay_month);

-- Connected channels. Tokens come from Meta OAuth / Embedded Signup — never a password.
CREATE TABLE IF NOT EXISTS channels (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  type            text NOT NULL CHECK (type IN ('whatsapp','instagram','messenger','leadform','website')),
  status          text NOT NULL DEFAULT 'connected',  -- connected | pending | error | disconnected
  display_name    text,          -- "+91 98290 xxxxx" or "@suryaurja" or page name
  -- WhatsApp
  waba_id         text,
  phone_number_id text,
  -- Facebook page / Instagram
  page_id         text,
  ig_user_id      text,
  access_token    text,          -- encrypt at rest in production (see README)
  token_expires_at timestamptz,
  meta            jsonb NOT NULL DEFAULT '{}',
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, type)
);
CREATE INDEX IF NOT EXISTS channels_phone_idx ON channels(phone_number_id);
CREATE INDEX IF NOT EXISTS channels_page_idx  ON channels(page_id);
CREATE INDEX IF NOT EXISTS channels_ig_idx    ON channels(ig_user_id);
ALTER TABLE channels ADD COLUMN IF NOT EXISTS health_checked_at timestamptz;
ALTER TABLE channels ADD COLUMN IF NOT EXISTS last_success_at timestamptz;
ALTER TABLE channels ADD COLUMN IF NOT EXISTS last_error_at timestamptz;
ALTER TABLE channels ADD COLUMN IF NOT EXISTS last_error_code text;
ALTER TABLE channels ADD COLUMN IF NOT EXISTS last_error_reason text;
ALTER TABLE channels ADD COLUMN IF NOT EXISTS granted_permissions text[] NOT NULL DEFAULT '{}';
ALTER TABLE channels ADD COLUMN IF NOT EXISTS data_access_expires_at timestamptz;

-- Knowledge the AI answers from (price list, FAQ, offers)
CREATE TABLE IF NOT EXISTS knowledge_base (
  business_id     uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  content         text NOT NULL DEFAULT '',
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS catalog_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name            text NOT NULL,
  category        text NOT NULL DEFAULT '',
  collection      text NOT NULL DEFAULT '',
  price_min       numeric(12,2),
  price_max       numeric(12,2),
  description     text NOT NULL DEFAULT '',
  tags            text[] NOT NULL DEFAULT '{}',
  stock_status    text NOT NULL DEFAULT 'in_stock' CHECK (stock_status IN ('in_stock','out_of_stock')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (price_min IS NULL OR price_min >= 0),
  CHECK (price_max IS NULL OR price_max >= 0),
  CHECK (price_min IS NULL OR price_max IS NULL OR price_max >= price_min),
  UNIQUE (business_id, id)
);
CREATE INDEX IF NOT EXISTS catalog_items_business_stock_idx ON catalog_items(business_id, stock_status, updated_at DESC);
ALTER TABLE catalog_items ADD COLUMN IF NOT EXISTS collection text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS catalog_media (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  item_id         uuid NOT NULL,
  storage_path    text NOT NULL UNIQUE,
  public_url      text NOT NULL,
  original_name   text NOT NULL,
  mime_type       text NOT NULL,
  media_type      text NOT NULL CHECK (media_type IN ('image','video','document')),
  size_bytes      bigint NOT NULL CHECK (size_bytes > 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, item_id) REFERENCES catalog_items(business_id, id) ON DELETE CASCADE,
  UNIQUE (business_id, id)
);
CREATE INDEX IF NOT EXISTS catalog_media_item_idx ON catalog_media(business_id, item_id, created_at);

-- The person who sent the inquiry
CREATE TABLE IF NOT EXISTS contacts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  channel_type    text NOT NULL,
  external_id     text NOT NULL,          -- WhatsApp wa_id, IGSID, PSID, leadgen id, widget visitor id
  name            text,
  phone           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, channel_type, external_id)
);
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS customer_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE INDEX IF NOT EXISTS contacts_customer_idx ON contacts(business_id, customer_id);

CREATE TABLE IF NOT EXISTS conversations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  contact_id      uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  assigned_to     uuid REFERENCES users(id) ON DELETE SET NULL,
  channel_type    text NOT NULL,
  ai_enabled      boolean NOT NULL DEFAULT true,
  tag             text NOT NULL DEFAULT 'new' CHECK (tag IN ('new','hot','warm','cold')),
  summary         text NOT NULL DEFAULT '',
  lead_fields     jsonb NOT NULL DEFAULT '{}',   -- {city,bill,roof,timeline,capacity}
  owner_alert     text,
  ad_source       jsonb,                         -- ad id / campaign from referral data
  unread          boolean NOT NULL DEFAULT true,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  last_customer_at timestamptz,                  -- for the 24-hour messaging window
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contact_id)
);
CREATE INDEX IF NOT EXISTS conv_business_idx ON conversations(business_id, last_message_at DESC);
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_auto_assigned_at timestamptz;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS followup_due_at timestamptz;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS followup_note text NOT NULL DEFAULT '';
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS followup_reminded_at timestamptz;
CREATE INDEX IF NOT EXISTS conv_followup_due_idx ON conversations (business_id, followup_due_at)
  WHERE followup_due_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS conv_business_rank_time_idx ON conversations
  (business_id, tag, last_message_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS conv_summary_trgm_idx ON conversations USING gin (summary gin_trgm_ops);
CREATE INDEX IF NOT EXISTS conv_lead_text_trgm_idx ON conversations USING gin ((lead_fields::text) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS contacts_name_trgm_idx ON contacts USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS contacts_phone_trgm_idx ON contacts USING gin (phone gin_trgm_ops);

CREATE TABLE IF NOT EXISTS messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender          text NOT NULL CHECK (sender IN ('customer','ai','owner','system')),
  body            text NOT NULL,
  external_id     text,                  -- Meta message id (dedupe)
  status          text NOT NULL DEFAULT 'sent',
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS msg_conv_idx ON messages(conversation_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS msg_ext_uniq ON messages(external_id) WHERE external_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS positive_customer_signals (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id         uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  conversation_id     uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  theme_id            text NOT NULL,
  theme_name          text NOT NULL,
  reason              text NOT NULL,
  confidence          int NOT NULL CHECK (confidence BETWEEN 0 AND 100),
  trigger_message_id  uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  trigger_message     text NOT NULL,
  score               int NOT NULL DEFAULT 0 CHECK (score >= 0),
  theme_points        int NOT NULL DEFAULT 0 CHECK (theme_points >= 0),
  status              text NOT NULL DEFAULT 'new' CHECK (status IN ('new','done','booked','not_interested')),
  assigned_to         uuid REFERENCES users(id) ON DELETE SET NULL,
  detected_at         timestamptz NOT NULL DEFAULT now(),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, conversation_id, trigger_message_id, theme_id)
);
CREATE INDEX IF NOT EXISTS positive_signals_business_status_idx
  ON positive_customer_signals(business_id, status, detected_at DESC);
CREATE INDEX IF NOT EXISTS positive_signals_business_theme_idx
  ON positive_customer_signals(business_id, theme_id, detected_at DESC);
CREATE INDEX IF NOT EXISTS positive_signals_business_page_idx
  ON positive_customer_signals(business_id, detected_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS positive_reason_trgm_idx ON positive_customer_signals USING gin (reason gin_trgm_ops);
CREATE INDEX IF NOT EXISTS positive_trigger_trgm_idx ON positive_customer_signals USING gin (trigger_message gin_trgm_ops);
ALTER TABLE positive_customer_signals ADD COLUMN IF NOT EXISTS theme_points int NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS intent_jobs (
  message_id uuid PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','done','failed')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS intent_jobs_pending_idx ON intent_jobs(next_attempt_at) WHERE status IN ('pending','processing');

CREATE TABLE IF NOT EXISTS call_logs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id         uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  conversation_id     uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  initiated_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  caller_name         text NOT NULL,
  phone               text NOT NULL,
  via                 text NOT NULL CHECK (via IN ('phone','whatsapp','twilio')),
  provider_sid        text,
  status              text NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated','connected','missed','no_answer')),
  duration_seconds    int CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 0 AND 86400),
  started_at          timestamptz NOT NULL DEFAULT now(),
  ended_at            timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS call_logs_business_conversation_idx
  ON call_logs(business_id, conversation_id, started_at DESC);
ALTER TABLE call_logs ADD COLUMN IF NOT EXISTS provider_sid text;
ALTER TABLE call_logs DROP CONSTRAINT IF EXISTS call_logs_via_check;
ALTER TABLE call_logs ADD CONSTRAINT call_logs_via_check CHECK (via IN ('phone','whatsapp','twilio'));
CREATE UNIQUE INDEX IF NOT EXISTS call_logs_provider_sid_idx ON call_logs(provider_sid) WHERE provider_sid IS NOT NULL;

-- v2 additions (safe to re-run on an existing database)
ALTER TABLE businesses     ADD COLUMN IF NOT EXISTS settings   jsonb NOT NULL DEFAULT '{}';
ALTER TABLE knowledge_base ADD COLUMN IF NOT EXISTS structured jsonb NOT NULL DEFAULT '{}';
ALTER TABLE conversations  ADD COLUMN IF NOT EXISTS followups  int   NOT NULL DEFAULT 0;
ALTER TABLE conversations  ADD COLUMN IF NOT EXISTS ai_replies int   NOT NULL DEFAULT 0;
ALTER TABLE conversations  ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS conv_assignee_idx ON conversations(business_id, assigned_to, last_message_at DESC);

-- Owner alerts (hot lead, needs call, unknown question)
CREATE TABLE IF NOT EXISTS notifications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES conversations(id) ON DELETE CASCADE,
  kind            text NOT NULL,          -- hot_lead | owner_needed | new_lead
  body            text NOT NULL,
  read            boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- =========================================================================
-- Phase 3: Enterprise Audit Trail & High-Performance Indexes
-- =========================================================================

-- Audit log for compliance & staff activity tracking
CREATE TABLE IF NOT EXISTS audit_logs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id         uuid REFERENCES users(id) ON DELETE SET NULL,
  action          text NOT NULL,          -- e.g. 'toggle_ai', 'update_tag', 'reply_message', 'update_settings'
  entity_type     text NOT NULL,          -- 'conversation', 'channel', 'settings'
  entity_id       text,
  details         jsonb NOT NULL DEFAULT '{}',
  ip_address      text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Enterprise High-Velocity Query Indexes (Index-Only Scans)
CREATE INDEX IF NOT EXISTS idx_audit_business_created ON audit_logs(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_conv_tag_business      ON conversations(business_id, tag, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conv_lead_gin          ON conversations USING gin (lead_fields);
CREATE INDEX IF NOT EXISTS idx_contacts_biz_phone     ON contacts(business_id, phone);
CREATE INDEX IF NOT EXISTS idx_notif_biz_unread       ON notifications(business_id, read) WHERE read = false;

-- Durable CRM outbox: records survive restarts and expose delivery/retry state.
CREATE TABLE IF NOT EXISTS crm_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  target_url text NOT NULL,
  payload jsonb NOT NULL,
  fingerprint text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','delivered','failed','cancelled')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  response_status int,
  remote_lead_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  UNIQUE (business_id,fingerprint)
);
CREATE INDEX IF NOT EXISTS crm_pending_idx ON crm_deliveries(next_attempt_at) WHERE status='pending';
CREATE INDEX IF NOT EXISTS crm_business_idx ON crm_deliveries(business_id,created_at DESC);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS provider_id text;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS error text;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS media jsonb NOT NULL DEFAULT '[]';
CREATE INDEX IF NOT EXISTS msg_provider_idx ON messages(provider_id) WHERE provider_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_failed_created_idx ON messages(created_at DESC) WHERE status='failed';
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS automation_version int NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS inbound_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fingerprint text UNIQUE NOT NULL,
  body jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','done','failed')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inbound_pending_idx ON inbound_jobs(next_attempt_at) WHERE status IN ('pending','processing');
ALTER TABLE inbound_jobs ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES businesses(id) ON DELETE SET NULL;
ALTER TABLE inbound_jobs ADD COLUMN IF NOT EXISTS source_type text;
CREATE INDEX IF NOT EXISTS inbound_failed_business_idx ON inbound_jobs(business_id, created_at DESC) WHERE status='failed';

CREATE TABLE IF NOT EXISTS crm_connections (
  business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  config jsonb NOT NULL,
  auth_secret text,
  callback_secret text,
  version int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_test_at timestamptz,
  last_test_ok boolean
);
ALTER TABLE crm_deliveries ADD COLUMN IF NOT EXISTS connection_version int NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS crm_record_links (
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  connection_version int NOT NULL,
  dedupe_key text NOT NULL,
  remote_id text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(business_id,connection_version,dedupe_key)
);
CREATE TABLE IF NOT EXISTS crm_callback_events (
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  event_id text NOT NULL,
  kind text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(business_id,event_id)
);
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS crm_state jsonb NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS crm_catalog (
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  external_id text NOT NULL,
  content jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(business_id,external_id)
);
CREATE TABLE IF NOT EXISTS ops_alert_state (
  job_type text PRIMARY KEY,
  last_count int NOT NULL DEFAULT 0,
  last_sent_at timestamptz
);

CREATE TABLE IF NOT EXISTS ai_usage_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  provider text NOT NULL,
  model text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('reply','intent')),
  input_tokens bigint CHECK (input_tokens >= 0),
  output_tokens bigint CHECK (output_tokens >= 0),
  estimated_usd numeric(20,10) CHECK (estimated_usd >= 0)
);
CREATE INDEX IF NOT EXISTS ai_usage_month_idx ON ai_usage_events (business_id,created_at);

CREATE TABLE IF NOT EXISTS plan_requests (
  business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  plan text NOT NULL CHECK (plan IN ('starter','growth')),
  requested_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE plan_requests ADD COLUMN IF NOT EXISTS request_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE TABLE IF NOT EXISTS plan_decisions (
  request_id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  previous_plan text NOT NULL,
  requested_plan text NOT NULL,
  approved boolean NOT NULL,
  decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plan_decisions_business_idx ON plan_decisions(business_id,decided_at DESC);

CREATE TABLE IF NOT EXISTS manual_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  reference text NOT NULL,
  amount_paise bigint NOT NULL CHECK(amount_paise>0),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS manual_receipt_reference_idx ON manual_receipts(lower(reference));
CREATE INDEX IF NOT EXISTS manual_receipts_business_idx ON manual_receipts(business_id,recorded_at DESC);

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS sale_amount numeric(14,2) CHECK (sale_amount > 0),
  ADD COLUMN IF NOT EXISTS sold_on date,
  ADD COLUMN IF NOT EXISTS reminder_steps timestamptz[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS sales_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS attended_at timestamptz,
  ADD COLUMN IF NOT EXISTS escalated_at timestamptz;

CREATE TABLE IF NOT EXISTS sales_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  host_id uuid REFERENCES users(id) ON DELETE SET NULL,
  title text NOT NULL,
  starts_at timestamptz NOT NULL,
  minutes int NOT NULL CHECK (minutes BETWEEN 5 AND 480),
  reminded_at timestamptz,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','completed','cancelled'))
);
CREATE INDEX IF NOT EXISTS meetings_host_time ON sales_meetings(host_id,starts_at);
CREATE INDEX IF NOT EXISTS meetings_conversation ON sales_meetings(conversation_id,starts_at);
CREATE INDEX IF NOT EXISTS meetings_pending ON sales_meetings(starts_at) WHERE status='scheduled' AND reminded_at IS NULL;

CREATE TABLE IF NOT EXISTS campaign_spend (
  business_id uuid REFERENCES businesses(id) ON DELETE CASCADE,
  month date NOT NULL,
  campaign text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK(amount>=0),
  PRIMARY KEY (business_id,month,campaign)
);

CREATE INDEX IF NOT EXISTS messages_response ON messages(conversation_id,created_at DESC)
  WHERE sender='owner' AND status<>'failed';
CREATE INDEX IF NOT EXISTS messages_inquiry ON messages(conversation_id,created_at) WHERE sender='customer';
CREATE INDEX IF NOT EXISTS conv_reminder_due ON conversations((reminder_steps[1])) WHERE reminder_steps[1] IS NOT NULL;

CREATE INDEX IF NOT EXISTS notifications_sales_idx ON notifications(business_id,created_at DESC) WHERE kind IN ('sales_reminder','meeting_due','lead_escalated');

-- An AI response does not reset the human response clock.
CREATE OR REPLACE VIEW sales_activity AS
SELECT c.id,c.business_id,c.assigned_to,c.created_at,c.sold_on,c.sale_amount,c.tag,c.channel_type,
  ct.name,ct.phone,c.lead_fields,c.last_message_at,c.escalated_at,c.reminder_steps,c.sales_due_at,
  left(coalesce(nullif(trim(c.ad_source->>'campaign'),''),nullif(trim(c.ad_source->>'campaign_name'),''),
    nullif(trim(c.ad_source->>'ad_name'),''),'Unattributed'),100) AS campaign,
  (c.sold_on IS NOT NULL OR coalesce(c.crm_state->>'stage','') IN ('booked','converted','lost','opted_out')
    OR EXISTS(SELECT FROM positive_customer_signals s WHERE s.conversation_id=c.id AND s.status='booked')) AS closed,
  CASE WHEN (ct.external_id LIKE 'import-%' OR c.channel_type='leadform') AND c.created_at>reply.handled
    THEN c.created_at ELSE (SELECT min(m.created_at) FROM messages m WHERE m.conversation_id=c.id
      AND m.sender='customer' AND m.created_at>reply.handled) END AS waiting_since
FROM conversations c JOIN contacts ct ON ct.id=c.contact_id AND ct.business_id=c.business_id
CROSS JOIN LATERAL (SELECT greatest(coalesce(c.attended_at,'-infinity'::timestamptz),
  (SELECT max(r.created_at) FROM messages r WHERE r.conversation_id=c.id AND r.sender='owner' AND r.status<>'failed'),
  (SELECT max(l.started_at) FROM call_logs l WHERE l.conversation_id=c.id AND l.status='connected')) AS handled) reply;
