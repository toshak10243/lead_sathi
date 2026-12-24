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
