CREATE TABLE IF NOT EXISTS pending_subscriptions (
  id TEXT PRIMARY KEY,
  email_index TEXT NOT NULL UNIQUE,
  payload TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  unsubscribe_token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  email_index TEXT NOT NULL UNIQUE,
  payload TEXT NOT NULL,
  unsubscribe_token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  confirmed_at TEXT NOT NULL,
  last_activity_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS subscriptions_last_activity
  ON subscriptions(last_activity_at);

CREATE INDEX IF NOT EXISTS pending_subscriptions_expiry
  ON pending_subscriptions(expires_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (key, window_start)
);

CREATE INDEX IF NOT EXISTS rate_limits_window_start
  ON rate_limits(window_start);
