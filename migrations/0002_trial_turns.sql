CREATE TABLE IF NOT EXISTS trial_turns (
 call_id TEXT NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
 turn INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','ready','failed','declined')),
 reply_id INTEGER,
 end_call INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL,
 PRIMARY KEY(call_id,turn)
);
