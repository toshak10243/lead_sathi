ALTER TABLE channels ADD COLUMN IF NOT EXISTS health_checked_at timestamptz;
ALTER TABLE channels ADD COLUMN IF NOT EXISTS last_success_at timestamptz;
ALTER TABLE channels ADD COLUMN IF NOT EXISTS last_error_at timestamptz;
ALTER TABLE channels ADD COLUMN IF NOT EXISTS last_error_code text;
ALTER TABLE channels ADD COLUMN IF NOT EXISTS last_error_reason text;
ALTER TABLE channels ADD COLUMN IF NOT EXISTS granted_permissions text[] NOT NULL DEFAULT '{}';
ALTER TABLE channels ADD COLUMN IF NOT EXISTS data_access_expires_at timestamptz;
ALTER TABLE inbound_jobs ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES businesses(id) ON DELETE SET NULL;
ALTER TABLE inbound_jobs ADD COLUMN IF NOT EXISTS source_type text;
CREATE INDEX IF NOT EXISTS inbound_failed_business_idx ON inbound_jobs(business_id, created_at DESC)
  WHERE status='failed';
CREATE INDEX IF NOT EXISTS messages_failed_created_idx ON messages(created_at DESC)
  WHERE status='failed';
