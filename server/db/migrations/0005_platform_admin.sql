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
