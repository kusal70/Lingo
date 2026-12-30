CREATE TABLE IF NOT EXISTS stable_trial_link (
 id INTEGER PRIMARY KEY CHECK(id=1),
 nonce TEXT NOT NULL,
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stable_trial_sessions (
 call_id TEXT PRIMARY KEY,
 link_nonce TEXT NOT NULL,
 session_nonce TEXT NOT NULL,
 provider_sid TEXT,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 UNIQUE(link_nonce,provider_sid)
);
CREATE INDEX IF NOT EXISTS stable_trial_sessions_created_idx ON stable_trial_sessions(created_at);
