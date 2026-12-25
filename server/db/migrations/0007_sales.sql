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
