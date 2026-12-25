ALTER TABLE contacts ADD COLUMN IF NOT EXISTS customer_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE INDEX IF NOT EXISTS contacts_customer_idx ON contacts(business_id, customer_id);
