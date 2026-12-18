ALTER TABLE users ADD COLUMN IF NOT EXISTS last_auto_assigned_at timestamptz;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS followup_due_at timestamptz;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS followup_note text NOT NULL DEFAULT '';
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS followup_reminded_at timestamptz;
CREATE INDEX IF NOT EXISTS conv_followup_due_idx ON conversations (business_id, followup_due_at)
  WHERE followup_due_at IS NOT NULL;
