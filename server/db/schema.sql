-- LeadSathi — PostgreSQL schema
-- Run: psql "$DATABASE_URL" -f db/schema.sql

CREATE EXTENSION IF NOT EXISTS pgcrypto;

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

-- Knowledge the AI answers from (price list, FAQ, offers)
CREATE TABLE IF NOT EXISTS knowledge_base (
  business_id     uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  content         text NOT NULL DEFAULT '',
  updated_at      timestamptz NOT NULL DEFAULT now()
);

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

CREATE TABLE IF NOT EXISTS conversations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  contact_id      uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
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

-- v2 additions (safe to re-run on an existing database)
ALTER TABLE businesses     ADD COLUMN IF NOT EXISTS settings   jsonb NOT NULL DEFAULT '{}';
ALTER TABLE knowledge_base ADD COLUMN IF NOT EXISTS structured jsonb NOT NULL DEFAULT '{}';
ALTER TABLE conversations  ADD COLUMN IF NOT EXISTS followups  int   NOT NULL DEFAULT 0;
ALTER TABLE conversations  ADD COLUMN IF NOT EXISTS ai_replies int   NOT NULL DEFAULT 0;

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
CREATE INDEX IF NOT EXISTS msg_provider_idx ON messages(provider_id) WHERE provider_id IS NOT NULL;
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
