PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS calls(
 id TEXT PRIMARY KEY,
 caller TEXT NOT NULL DEFAULT 'Unknown caller',
 caller_name TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'ringing' CHECK(status IN ('ringing','active','completed','failed','declined')),
 language TEXT NOT NULL DEFAULT 'en-IN',
 support TEXT NOT NULL DEFAULT '',
 ticket_status TEXT NOT NULL DEFAULT 'open' CHECK(ticket_status IN ('open','resolved')),
 started_at TEXT NOT NULL,
 ended_at TEXT,
 stream_claimed INTEGER NOT NULL DEFAULT 0,
 mode TEXT NOT NULL DEFAULT 'live' CHECK(mode IN ('live','demo'))
);
CREATE TABLE IF NOT EXISTS messages(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 call_id TEXT NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
 role TEXT NOT NULL CHECK(role IN ('caller','assistant')),
 text TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_call_idx ON messages(call_id,id);
CREATE INDEX IF NOT EXISTS calls_started_idx ON calls(started_at DESC);
CREATE TABLE IF NOT EXISTS login_attempts(ip_hash TEXT PRIMARY KEY, n INTEGER NOT NULL, expires INTEGER NOT NULL);
