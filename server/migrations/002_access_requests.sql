CREATE TABLE access_requests (
  id          serial PRIMARY KEY,
  name        text NOT NULL,
  email       text NOT NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied')),
  user_id     int REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at  timestamptz DEFAULT now(),
  UNIQUE (email, status)  -- one pending request per email
);
CREATE INDEX idx_access_requests_status ON access_requests (status, created_at DESC);
