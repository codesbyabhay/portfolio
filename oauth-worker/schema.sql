-- Private D1 database, never exported into the public portfolio repository.
CREATE TABLE IF NOT EXISTS messages (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 email TEXT NOT NULL,
 message TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','read','replied','archived')),
 notes TEXT NOT NULL DEFAULT '',
 source TEXT NOT NULL DEFAULT 'website' CHECK(source IN ('website','manual')),
 email_status TEXT NOT NULL DEFAULT 'pending' CHECK(email_status IN ('pending','sending','accepted','failed','not_requested')),
 email_updated_at INTEGER NOT NULL DEFAULT 0,
 provider_id TEXT
);
CREATE INDEX IF NOT EXISTS messages_created_idx ON messages(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS messages_status_idx ON messages(status,created_at DESC);
CREATE INDEX IF NOT EXISTS messages_email_idx ON messages(email,created_at DESC);
CREATE TABLE IF NOT EXISTS inbox_sessions (
 token_hash TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS inbox_sessions_expiry_idx ON inbox_sessions(expires_at);
