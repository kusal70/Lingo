ALTER TABLE calls ADD COLUMN sheets_notice INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS call_exports (
 call_id TEXT PRIMARY KEY REFERENCES calls(id) ON DELETE CASCADE,
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','sent','failed')),
 extracted_json TEXT,
 attempts INTEGER NOT NULL DEFAULT 0,
 lease_until INTEGER NOT NULL DEFAULT 0,
 last_error TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,
 sent_at TEXT
);
CREATE INDEX IF NOT EXISTS call_exports_pending_idx ON call_exports(status,lease_until,attempts);
