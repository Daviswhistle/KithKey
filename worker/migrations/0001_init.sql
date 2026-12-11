CREATE TABLE IF NOT EXISTS auth_nonces (
  nonce_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS watchers (
  owner_address TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('allowance', 'safe')),
  contract_address TEXT NOT NULL,
  notify_email TEXT,
  notify_telegram TEXT,
  tier TEXT NOT NULL DEFAULT 'free' CHECK (tier IN ('free', 'pro')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_address TEXT NOT NULL,
  event_type TEXT NOT NULL,
  sent_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alert_log_owner_event ON alert_log(owner_address, event_type, sent_at);
